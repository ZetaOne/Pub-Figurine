//! Scientific image decoding and multichannel compositing.

use std::io::Cursor;

use tiff::decoder::{Decoder, DecodingResult, Limits};
use tiff::tags::Tag;
use tiff::ColorType;
use wasm_bindgen::prelude::*;

/// A decoded TIFF: every page and every sample becomes one 16-bit "plane".
/// Planes are stored back to back in `data` (plane-major, row-major).
#[wasm_bindgen(getter_with_clone)]
pub struct Stack {
    pub width: u32,
    pub height: u32,
    /// Number of planes in `data`.
    pub planes: u32,
    /// Samples per page (1 = grey, 3 = RGB).
    pub samples: u32,
    /// Original bit depth (8, 16, or 32 for float — floats are rescaled to 16-bit).
    pub bits: u32,
    /// ImageDescription of the first page (ImageJ/OME metadata lives here).
    pub description: String,
    /// X resolution as (pixels per unit, unit) — unit 2 = inch, 3 = cm, 1 = none.
    pub x_resolution: f64,
    pub resolution_unit: u32,
    pub data: Vec<u16>,
}

fn to_u16(r: DecodingResult) -> Result<(Vec<u16>, u32), String> {
    Ok(match r {
        DecodingResult::U8(v) => (v.into_iter().map(u16::from).collect(), 8),
        DecodingResult::U16(v) => (v, 16),
        DecodingResult::U32(v) => (v.into_iter().map(|x| (x >> 16) as u16).collect(), 32),
        DecodingResult::I8(v) => (v.into_iter().map(|x| (x as i16 + 128) as u16).collect(), 8),
        DecodingResult::I16(v) => (v.into_iter().map(|x| (x as i32 + 32768) as u16).collect(), 16),
        DecodingResult::F32(v) => {
            let (mut lo, mut hi) = (f32::MAX, f32::MIN);
            for &x in &v {
                if x.is_finite() {
                    lo = lo.min(x);
                    hi = hi.max(x);
                }
            }
            let span = if hi > lo { hi - lo } else { 1.0 };
            (
                v.into_iter()
                    .map(|x| (((x - lo) / span).clamp(0.0, 1.0) * 65535.0) as u16)
                    .collect(),
                32,
            )
        }
        _ => return Err("unsupported TIFF sample format".into()),
    })
}

/// Decode a (possibly multi-page, 8/16-bit) TIFF into planes.
#[wasm_bindgen(js_name = decodeTiff)]
pub fn decode_tiff(bytes: &[u8]) -> Result<Stack, JsValue> {
    decode_tiff_core(bytes).map_err(|e| JsValue::from_str(&e))
}

pub fn decode_tiff_core(bytes: &[u8]) -> Result<Stack, String> {
    let mut limits = Limits::default();
    limits.decoding_buffer_size = 1 << 30;
    limits.intermediate_buffer_size = 1 << 30;
    let mut dec = Decoder::new(Cursor::new(bytes))
        .map_err(|e| e.to_string())?
        .with_limits(limits);
    let (width, height) = dec.dimensions().map_err(|e| e.to_string())?;
    let description = dec.get_tag_ascii_string(Tag::ImageDescription).unwrap_or_default();
    let resolution_unit = dec
        .get_tag_u32(Tag::ResolutionUnit)
        .unwrap_or(1);
    let x_resolution = dec
        .get_tag_u32_vec(Tag::XResolution)
        .ok()
        .and_then(|v| (v.len() == 2 && v[1] != 0).then(|| v[0] as f64 / v[1] as f64))
        .unwrap_or(0.0);

    let mut data: Vec<u16> = Vec::new();
    let mut planes = 0u32;
    let mut samples = 1u32;
    let mut bits = 8u32;
    let px = (width as usize) * (height as usize);
    loop {
        let (w, h) = dec.dimensions().map_err(|e| e.to_string())?;
        if (w, h) == (width, height) {
            let ct = dec.colortype().map_err(|e| e.to_string())?;
            let spp = match ct {
                ColorType::Gray(_) => 1,
                ColorType::GrayA(_) => 2,
                ColorType::RGB(_) => 3,
                ColorType::RGBA(_) => 4,
                ColorType::CMYK(_) => 4,
                other => return Err(format!("unsupported TIFF colour type {other:?}")),
            };
            let keep = match ct {
                ColorType::GrayA(_) => 1,
                ColorType::RGBA(_) => 3,
                _ => spp,
            };
            let (v, b) = to_u16(dec.read_image().map_err(|e| e.to_string())?)?;
            bits = b;
            samples = keep as u32;
            if v.len() < px * spp {
                return Err("truncated TIFF page".into());
            }
            // De-interleave samples into planes.
            for s in 0..keep {
                data.extend(v.iter().skip(s).step_by(spp).take(px));
                planes += 1;
            }
        }
        // Pages with other sizes (thumbnails, pyramids) are skipped.
        if !dec.more_images() {
            break;
        }
        dec.next_image().map_err(|e| e.to_string())?;
    }
    Ok(Stack {
        width,
        height,
        planes,
        samples,
        bits,
        description,
        x_resolution,
        resolution_unit,
        data,
    })
}

/// Percentile-based auto contrast for one plane: returns `[min, max]`.
/// `lo`/`hi` are fractions, e.g. 0.001 and 0.999.
#[wasm_bindgen(js_name = autoRange)]
pub fn auto_range(plane: &[u16], lo: f64, hi: f64) -> Vec<u16> {
    if plane.is_empty() {
        return vec![0, 1];
    }
    let mut hist = vec![0u32; 65536];
    for &v in plane {
        hist[v as usize] += 1;
    }
    let n = plane.len() as f64;
    let find = |frac: f64| -> u16 {
        // index (in sorted order) of the requested percentile
        let target = (frac * (n - 1.0)).round() as u64;
        let mut acc = 0u64;
        for (i, &c) in hist.iter().enumerate() {
            acc += c as u64;
            if acc > target {
                return i as u16;
            }
        }
        65535
    };
    let a = find(lo.clamp(0.0, 1.0));
    let b = find(hi.clamp(0.0, 1.0)).max(a.saturating_add(1));
    vec![a, b]
}

/// Additively composite `n` planes (each `w*h`) into straight RGBA8.
///
/// * `colors` — `n*3` bytes, the LUT end colour per channel (e.g. 0,255,0 for green)
/// * `ranges` — `n*2` display min/max per channel
/// * `gammas` — `n` gamma values (1.0 = linear)
/// * `enabled` — `n` flags; disabled channels are skipped
/// * `invert` — composite on white with subtractive inversion (for "inverted LUT" panels)
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn composite(
    planes: &[u16],
    w: u32,
    h: u32,
    colors: &[u8],
    ranges: &[f32],
    gammas: &[f32],
    enabled: &[u8],
    invert: bool,
    step: u32,
) -> Result<Vec<u8>, JsValue> {
    composite_core(planes, w, h, colors, ranges, gammas, enabled, invert, step).map_err(|e| JsValue::from_str(&e))
}

#[allow(clippy::too_many_arguments)]
pub fn composite_core(
    planes: &[u16],
    w: u32,
    h: u32,
    colors: &[u8],
    ranges: &[f32],
    gammas: &[f32],
    enabled: &[u8],
    invert: bool,
    step: u32,
) -> Result<Vec<u8>, String> {
    let px = (w as usize) * (h as usize);
    // `step` > 1 samples every step-th pixel (nearest) for fast previews.
    let step = step.max(1) as usize;
    let (ow, oh) = ((w as usize).div_ceil(step), (h as usize).div_ceil(step));
    let opx = ow * oh;
    let n = enabled.len();
    if planes.len() < px * n || colors.len() < n * 3 || ranges.len() < n * 2 || gammas.len() < n {
        return Err("composite: argument lengths do not match".into());
    }
    let mut acc = vec![0f32; opx * 3];
    for c in 0..n {
        if enabled[c] == 0 {
            continue;
        }
        let lo = ranges[c * 2];
        let hi = ranges[c * 2 + 1];
        let span = if hi > lo { hi - lo } else { 1.0 };
        let g = if gammas[c] > 0.0 { gammas[c] } else { 1.0 };
        // 16-bit lookup table: value → 0..1 intensity.
        let lut: Vec<f32> = (0..=65535u32)
            .map(|v| {
                let t = ((v as f32 - lo) / span).clamp(0.0, 1.0);
                if g == 1.0 { t } else { t.powf(1.0 / g) }
            })
            .collect();
        let col = [
            colors[c * 3] as f32,
            colors[c * 3 + 1] as f32,
            colors[c * 3 + 2] as f32,
        ];
        let plane = &planes[c * px..(c + 1) * px];
        for oy in 0..oh {
            let row = &plane[oy * step * w as usize..];
            for ox in 0..ow {
                let t = lut[row[ox * step] as usize];
                if t > 0.0 {
                    let o = (oy * ow + ox) * 3;
                    acc[o] += t * col[0];
                    acc[o + 1] += t * col[1];
                    acc[o + 2] += t * col[2];
                }
            }
        }
    }
    let mut out = vec![255u8; opx * 4];
    for i in 0..opx {
        for k in 0..3 {
            let v = acc[i * 3 + k].min(255.0);
            out[i * 4 + k] = if invert { (255.0 - v) as u8 } else { v as u8 };
        }
    }
    Ok(out)
}

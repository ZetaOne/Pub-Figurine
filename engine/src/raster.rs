//! Rasterisation (resvg) streamed in horizontal strips, so a full page at
//! 1200 dpi never needs one giant RGBA buffer, plus PNG/TIFF encoding with DPI
//! metadata, ICC-based CMYK and embedded ICC profiles.

use std::io::Write;

use resvg::tiny_skia;

use crate::color::{rgb_to_cmyk, Transform};

pub fn pixel_size(tree: &usvg::Tree, dpi: f32) -> (u32, u32) {
    let scale = dpi / 96.0;
    let w = (tree.size().width() * scale).round().max(1.0) as u32;
    let h = (tree.size().height() * scale).round().max(1.0) as u32;
    (w, h)
}

/// Bytes per output pixel for each colour mode.
fn channels(color: &str) -> usize {
    match color {
        "gray" => 1,
        "rgb" => 3,
        _ => 4,
    }
}

/// Upper bound for the encoded result (uncompressed) — keeps wasm32 under its 4 GB.
const MAX_OUTPUT_BYTES: u64 = 1_800_000_000;
/// Target size of one rendering strip.
const STRIP_BYTES: u64 = 24 << 20;

pub struct Options<'a> {
    pub dpi: f32,
    pub format: &'a str,
    pub color: &'a str,
    pub compression: &'a str,
    pub cmyk: Option<Transform>,
    pub cmyk_icc: Option<&'a [u8]>,
}

/// Render rows `y0..y0+rows` into straight RGBA8.
fn render_strip(tree: &usvg::Tree, w: u32, y0: u32, rows: u32, scale: f32) -> Result<Vec<u8>, String> {
    let mut pm = tiny_skia::Pixmap::new(w, rows).ok_or("could not allocate strip")?;
    resvg::render(
        tree,
        tiny_skia::Transform::from_row(scale, 0.0, 0.0, scale, 0.0, -(y0 as f32)),
        &mut pm.as_mut(),
    );
    let mut data = pm.take();
    for px in data.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a != 0 && a != 255 {
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    Ok(data)
}

/// Straight RGBA → output samples for the colour mode (composited on white unless rgba).
fn convert(rgba: &[u8], color: &str, cmyk: Option<&Transform>) -> Result<Vec<u8>, String> {
    if color == "rgba" {
        return Ok(rgba.to_vec());
    }
    let mut rgb = Vec::with_capacity(rgba.len() / 4 * 3);
    for px in rgba.chunks_exact(4) {
        let a = px[3] as u32;
        for &c in &px[..3] {
            rgb.push(((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8);
        }
    }
    match color {
        "rgb" => Ok(rgb),
        "gray" => Ok(rgb
            .chunks_exact(3)
            .map(|p| (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32).round() as u8)
            .collect()),
        "cmyk" => rgb_to_cmyk(&rgb, cmyk),
        other => Err(format!("unknown colour mode {other}")),
    }
}

pub fn export(tree: &usvg::Tree, o: &Options) -> Result<Vec<u8>, String> {
    if !(o.dpi.is_finite() && o.dpi > 0.0) {
        return Err("DPI must be positive".into());
    }
    let (w, h) = pixel_size(tree, o.dpi);
    let ch = channels(o.color) as u64;
    let raw = w as u64 * h as u64 * ch;
    if raw > MAX_OUTPUT_BYTES && (o.compression == "none" || o.format == "png" && raw > MAX_OUTPUT_BYTES * 2) {
        return Err(format!(
            "{w}×{h} px ({:.1} GB uncompressed) is too large for the browser — lower the DPI or use LZW/ZIP compression",
            raw as f64 / 1e9
        ));
    }
    if w as u64 * h as u64 > 1_500_000_000 {
        return Err(format!("{w}×{h} px is beyond what the browser can render — lower the DPI"));
    }
    let rows = ((STRIP_BYTES / (w as u64 * 4)).clamp(8, 4096) as u32).min(h);
    let scale = o.dpi / 96.0;
    match o.format {
        "png" => encode_png(tree, o, w, h, rows, scale),
        "tiff" => encode_tiff(tree, o, w, h, rows, scale),
        other => Err(format!("unknown raster format {other}")),
    }
}

fn encode_png(tree: &usvg::Tree, o: &Options, w: u32, h: u32, rows: u32, scale: f32) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut buf, w, h);
        let ppm = (o.dpi / 0.0254).round() as u32;
        enc.set_pixel_dims(Some(png::PixelDimensions { xppu: ppm, yppu: ppm, unit: png::Unit::Meter }));
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::High);
        enc.set_color(match o.color {
            "rgba" => png::ColorType::Rgba,
            "gray" => png::ColorType::Grayscale,
            "rgb" => png::ColorType::Rgb,
            other => return Err(format!("PNG does not support colour mode {other}")),
        });
        if o.color != "gray" {
            enc.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
        }
        let mut writer = enc.write_header().map_err(|e| e.to_string())?;
        let mut stream = writer.stream_writer().map_err(|e| e.to_string())?;
        let mut y = 0;
        while y < h {
            let n = rows.min(h - y);
            let strip = render_strip(tree, w, y, n, scale)?;
            stream.write_all(&convert(&strip, o.color, None)?).map_err(|e| e.to_string())?;
            y += n;
        }
        stream.finish().map_err(|e| e.to_string())?;
    }
    Ok(buf)
}

fn encode_tiff(tree: &usvg::Tree, o: &Options, w: u32, h: u32, rows: u32, scale: f32) -> Result<Vec<u8>, String> {
    use crate::tiffw::{Compression, Kind, Writer};
    let kind = match o.color {
        "rgb" => Kind::Rgb,
        "rgba" => Kind::Rgba,
        "gray" => Kind::Gray,
        "cmyk" => Kind::Cmyk,
        other => return Err(format!("unknown colour mode {other}")),
    };
    let cmyk = o.cmyk.as_ref();
    let icc = if o.color == "cmyk" && cmyk.is_some() { o.cmyk_icc } else { None };
    let mut tw = Writer::new(w, h, kind, Compression::parse(o.compression)?, rows, o.dpi, icc);
    let mut y = 0;
    while y < h {
        let n = rows.min(h - y);
        let strip = render_strip(tree, w, y, n, scale)?;
        tw.write_strip(&convert(&strip, o.color, cmyk)?)?;
        y += n;
    }
    tw.finish()
}

//! Rasterisation (resvg) and PNG/TIFF encoding with DPI metadata.

use std::io::Cursor;

use usvg;
use resvg::tiny_skia;

pub struct Rgba {
    pub width: u32,
    pub height: u32,
    /// Straight (non-premultiplied) RGBA8.
    pub data: Vec<u8>,
}

/// Largest raster we are willing to allocate (≈ 1.2 GB RGBA would be too much
/// for wasm32's 4 GB address space once encoders run as well).
const MAX_PIXELS: u64 = 160_000_000;

pub fn pixel_size(tree: &usvg::Tree, dpi: f32) -> (u32, u32) {
    let scale = dpi / 96.0;
    let w = (tree.size().width() * scale).round().max(1.0) as u32;
    let h = (tree.size().height() * scale).round().max(1.0) as u32;
    (w, h)
}

pub fn render(tree: &usvg::Tree, dpi: f32) -> Result<Rgba, String> {
    if !(dpi.is_finite() && dpi > 0.0) {
        return Err("DPI must be positive".into());
    }
    let (w, h) = pixel_size(tree, dpi);
    if (w as u64) * (h as u64) > MAX_PIXELS {
        return Err(format!(
            "{w}×{h} px is too large to render in the browser; lower the DPI"
        ));
    }
    let mut pixmap = tiny_skia::Pixmap::new(w, h).ok_or("could not allocate image")?;
    let scale = dpi / 96.0;
    resvg::render(
        tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    // Demultiply into straight RGBA.
    let mut data = pixmap.take();
    for px in data.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a != 0 && a != 255 {
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    Ok(Rgba { width: w, height: h, data })
}

/// Composite straight RGBA onto white and drop alpha.
fn flatten_rgb(img: &Rgba) -> Vec<u8> {
    let mut out = Vec::with_capacity((img.width * img.height * 3) as usize);
    for px in img.data.chunks_exact(4) {
        let a = px[3] as u32;
        for &c in &px[..3] {
            out.push(((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8);
        }
    }
    out
}

fn to_gray(rgb: &[u8]) -> Vec<u8> {
    // Rec. 709 luma on gamma-encoded values (what most journals' checkers do).
    rgb.chunks_exact(3)
        .map(|p| {
            (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32).round() as u8
        })
        .collect()
}

/// Naive (profile-less) RGB → CMYK with full GCR. Good enough for previews and
/// journals that merely *require* CMYK TIFFs; ICC-based conversion is planned.
fn to_cmyk(rgb: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(rgb.len() / 3 * 4);
    for p in rgb.chunks_exact(3) {
        let r = p[0] as f32 / 255.0;
        let g = p[1] as f32 / 255.0;
        let b = p[2] as f32 / 255.0;
        let k = 1.0 - r.max(g).max(b);
        let (c, m, y) = if k >= 1.0 {
            (0.0, 0.0, 0.0)
        } else {
            (
                (1.0 - r - k) / (1.0 - k),
                (1.0 - g - k) / (1.0 - k),
                (1.0 - b - k) / (1.0 - k),
            )
        };
        for v in [c, m, y, k] {
            out.push((v * 255.0).round().clamp(0.0, 255.0) as u8);
        }
    }
    out
}

pub fn encode_png(img: &Rgba, dpi: f32, color: &str) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut buf, img.width, img.height);
        let ppm = (dpi / 0.0254).round() as u32;
        enc.set_pixel_dims(Some(png::PixelDimensions {
            xppu: ppm,
            yppu: ppm,
            unit: png::Unit::Meter,
        }));
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::High);
        let data: Vec<u8> = match color {
            "rgba" => {
                enc.set_color(png::ColorType::Rgba);
                img.data.clone()
            }
            "gray" => {
                enc.set_color(png::ColorType::Grayscale);
                to_gray(&flatten_rgb(img))
            }
            "rgb" => {
                enc.set_color(png::ColorType::Rgb);
                flatten_rgb(img)
            }
            other => return Err(format!("PNG does not support colour mode {other}")),
        };
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(&data).map_err(|e| e.to_string())?;
    }
    Ok(buf)
}

pub fn encode_tiff(img: &Rgba, dpi: f32, color: &str, compression: &str) -> Result<Vec<u8>, String> {
    use tiff::encoder::{colortype, compression::DeflateLevel, Compression, Rational, TiffEncoder};
    use tiff::tags::ResolutionUnit;

    let comp = match compression {
        "none" => Compression::Uncompressed,
        "lzw" => Compression::Lzw,
        "deflate" => Compression::Deflate(DeflateLevel::Balanced),
        "packbits" => Compression::Packbits,
        other => return Err(format!("unknown TIFF compression {other}")),
    };
    let mut cur = Cursor::new(Vec::new());
    let mut enc = TiffEncoder::new(&mut cur)
        .map_err(|e| e.to_string())?
        .with_compression(comp);
    let res = Rational { n: (dpi * 100.0).round() as u32, d: 100 };
    macro_rules! write {
        ($ct:ty, $data:expr) => {{
            let mut im = enc
                .new_image::<$ct>(img.width, img.height)
                .map_err(|e| e.to_string())?;
            im.resolution(ResolutionUnit::Inch, res);
            im.write_data(&$data).map_err(|e| e.to_string())?;
        }};
    }
    match color {
        "rgb" => write!(colortype::RGB8, flatten_rgb(img)),
        "rgba" => write!(colortype::RGBA8, img.data),
        "gray" => write!(colortype::Gray8, to_gray(&flatten_rgb(img))),
        "cmyk" => write!(colortype::CMYK8, to_cmyk(&flatten_rgb(img))),
        other => return Err(format!("unknown colour mode {other}")),
    }
    Ok(cur.into_inner())
}

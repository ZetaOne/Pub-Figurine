//! Native smoke tests for the export pipeline (run with `cargo test`).

use pubfig_engine::{auto_range, composite_core as composite, process_core, Engine, PdfOptions};

fn engine() -> Engine {
    let mut e = Engine::new();
    let font = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../web/public/fonts/Arimo-Regular.ttf"
    ))
    .expect("font present");
    assert_eq!(e.add_font(font), 1);
    e.set_generic_families("Arimo", "Arimo", "Arimo");
    e
}

// 89 mm × 50 mm page (Nature single column), mm user units.
const SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="89mm" height="50mm" viewBox="0 0 89 50">
  <rect width="89" height="50" fill="#fff"/>
  <rect x="5" y="5" width="30" height="20" fill="#1f77b4"/>
  <text x="2" y="4" font-family="Arimo" font-size="2.822" font-weight="bold">A</text>
  <text x="40" y="20" font-family="Arimo" font-size="2.47">Hello µm 10 μm</text>
</svg>"##;

#[test]
fn pdf_has_page_size_and_embedded_font() {
    let pdf = engine().to_pdf_core(&[SVG.into(), SVG.into()], "t", &PdfOptions::default()).unwrap();
    assert!(pdf.starts_with(b"%PDF-"));
    let s = String::from_utf8_lossy(&pdf);
    // 89 mm = 252.28 pt
    assert!(s.contains("252.28"), "media box width");
    assert!(s.contains("FontFile2") || s.contains("FontFile3"), "font embedded");
}

#[test]
fn pdf_a_validates() {
    let pdf = engine().to_pdf_core(&[SVG.into()], "t", &PdfOptions { pdfa: true, date_utc: vec![2026, 12, 7, 17, 30, 0], ..Default::default() }).unwrap();
    assert!(pdf.starts_with(b"%PDF-"));
}

#[test]
fn raster_sizes_follow_dpi() {
    let e = engine();
    // 89 mm at 300 dpi = 1051 px
    assert_eq!(e.raster_size_core(SVG, 300.0).unwrap(), vec![1051, 591]);
    for (fmt, col, comp) in [
        ("png", "rgb", "none"),
        ("png", "gray", "none"),
        ("tiff", "rgb", "lzw"),
        ("tiff", "cmyk", "deflate"),
        ("tiff", "gray", "packbits"),
    ] {
        let out = e.to_raster_core(SVG, 300.0, fmt, col, comp).unwrap();
        assert!(out.len() > 100, "{fmt} {col}");
    }
}

#[test]
fn outline_svg_has_no_text() {
    let s = engine().outline_svg_core(SVG).unwrap();
    assert!(!s.contains("<text"));
    assert!(s.contains("<path"));
}

#[test]
fn composite_two_channels() {
    let planes: Vec<u16> = vec![0, 1000, 2000, 4000, /* ch2 */ 4000, 0, 0, 4000];
    let rgba = composite(
        &planes,
        2,
        2,
        &[255, 0, 255, 0, 255, 0],
        &[0.0, 4000.0, 0.0, 4000.0],
        &[1.0, 1.0],
        &[1, 1],
        false,
        1,
    )
    .unwrap();
    assert_eq!(&rgba[0..4], &[0, 255, 0, 255]); // only green channel is on
    assert_eq!(&rgba[12..16], &[255, 255, 255, 255]); // magenta + green = white
    assert_eq!(auto_range(&planes[..4], 0.0, 1.0), vec![0, 4000]);
}

/// The app's export SVG shape: nested <svg> crop window + plain `href` data URI.
#[test]
fn nested_crop_with_data_uri_image() {
    // 2×2 PNG: red, green / blue, white
    let png = {
        let mut buf = Vec::new();
        let mut enc = png::Encoder::new(&mut buf, 2, 2);
        enc.set_color(png::ColorType::Rgb);
        let mut w = enc.write_header().unwrap();
        w.write_image_data(&[255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]).unwrap();
        drop(w);
        buf
    };
    use base64_lite::encode;
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm" viewBox="0 0 20 20">
        <svg x="0" y="0" width="20" height="20" viewBox="1 0 1 1" preserveAspectRatio="none" overflow="hidden">
        <image x="0" y="0" width="2" height="2" preserveAspectRatio="none" image-rendering="optimizeSpeed" href="data:image/png;base64,{}"/></svg></svg>"#,
        encode(&png)
    );
    let e = engine();
    // Crop shows only the top-right (green) pixel.
    let out = e.to_raster_core(&svg, 96.0, "png", "rgb", "none").unwrap();
    let dec = png::Decoder::new(std::io::Cursor::new(out));
    let mut r = dec.read_info().unwrap();
    let mut px = vec![0; r.output_buffer_size().unwrap()];
    r.next_frame(&mut px).unwrap();
    let mid = (37 * 75 + 37) * 3;
    assert_eq!(&px[mid..mid + 3], &[0, 255, 0], "cropped to green pixel");
    let pdf = e.to_pdf_core(&[svg], "t", &PdfOptions::default()).unwrap();
    assert!(String::from_utf8_lossy(&pdf).contains("/Image"), "image embedded in PDF");
}

mod base64_lite {
    pub fn encode(b: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut s = String::new();
        for c in b.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            for i in 0..4 {
                if i <= c.len() { s.push(T[(n >> (18 - 6 * i) & 63) as usize] as char) } else { s.push('=') }
            }
        }
        s
    }
}

fn fogra39() -> Vec<u8> {
    std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/public/icc/FOGRA39L_coated.icc")).expect("icc present")
}

#[test]
fn cmyk_tiff_uses_icc_and_embeds_profile() {
    let mut e = engine();
    let desc = e.set_cmyk_profile_core(fogra39()).unwrap();
    assert!(!desc.is_empty());
    let tif = e.to_raster_core(SVG, 72.0, "tiff", "cmyk", "lzw").unwrap();
    // ICC tag 34675 = 0x8773 (little-endian tag id in IFD)
    assert!(tif.windows(2).any(|w| w == [0x73, 0x87]), "ICC tag present");
    let icc = fogra39();
    assert!(tif.windows(64).any(|w| w == &icc[128..192]), "profile bytes embedded");
}

#[test]
fn rgb_profile_rejected_as_cmyk() {
    let mut e = engine();
    let mut fake = fogra39();
    fake[16..20].copy_from_slice(b"RGB ");
    assert!(e.set_cmyk_profile_core(fake).is_err());
}

#[test]
fn pdfx4_has_output_intent_and_metadata() {
    let mut e = engine();
    e.set_cmyk_profile_core(fogra39()).unwrap();
    let o = PdfOptions { pdfx: true, date_utc: vec![2026, 12, 7, 17, 30, 0], output_condition: "FOGRA39".into(), ..Default::default() };
    let pdf = e.to_pdf_core(&[SVG.into()], "fig", &o).unwrap();
    let s = String::from_utf8_lossy(&pdf);
    assert!(s.starts_with("%PDF-1.6"));
    for needle in ["GTS_PDFX", "OutputIntents", "pdfxid:GTS_PDFXVersion>PDF/X-4", "TrimBox", "/Trapped"] {
        assert!(s.contains(needle), "missing {needle}");
    }
    assert!(!s.contains("/DeviceRGB"), "no device colour spaces");
    // PDF/X without a profile is an error
    assert!(engine().to_pdf_core(&[SVG.into()], "fig", &o).is_err());
}

#[test]
fn large_raster_streams_in_strips() {
    // 180 × 180 mm page at 600 dpi ≈ 4252² px: many strips.
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="180mm" height="180mm" viewBox="0 0 180 180">
      <rect width="180" height="180" fill="#fff"/><rect x="0" y="170" width="180" height="10" fill="#f00"/></svg>"##;
    let t = std::time::Instant::now();
    let tif = engine().to_raster_core(svg, 600.0, "tiff", "rgb", "deflate").unwrap();
    eprintln!("600 dpi TIFF: {} bytes in {:?}", tif.len(), t.elapsed());
    let mut d = tiff::decoder::Decoder::new(std::io::Cursor::new(tif)).unwrap();
    let (w, h) = d.dimensions().unwrap();
    assert_eq!((w, h), (4252, 4252));
    let tiff::decoder::DecodingResult::U8(px) = d.read_image().unwrap() else { panic!() };
    let last = &px[(h as usize - 1) * w as usize * 3..][..3];
    assert_eq!(last, [255, 0, 0], "bottom strip rendered at the right offset");
    let first = &px[..3];
    assert_eq!(first, [255, 255, 255]);
}

#[test]
fn image_ops_pipeline() {
    // 2×1: pure green and white; remove green, invert, rotate.
    let rgba = vec![0, 255, 0, 255, 255, 255, 255, 255];
    let out = process_core(rgba.clone(), 2, 1, r#"[{"op":"remove_color","color":[0,255,0],"tolerance":10,"feather":0}]"#, 1.0).unwrap();
    assert_eq!(out.data[3], 0);
    assert_eq!(out.data[7], 255);
    let out = process_core(rgba.clone(), 2, 1, r#"[{"op":"invert"},{"op":"rotate","turns":1}]"#, 1.0).unwrap();
    assert_eq!((out.width, out.height), (1, 2));
    let out = process_core(rgba, 2, 1, r#"[{"op":"levels","black":0,"white":255,"gamma":1,"out_black":0,"out_white":255},{"op":"gaussian_blur","sigma":0}]"#, 1.0).unwrap();
    assert_eq!(&out.data[..4], &[0, 255, 0, 255]);
    assert!(process_core(vec![0; 4], 1, 1, r#"[{"op":"nope"}]"#, 1.0).is_err());
}

#[test]
fn tiff_roundtrip_all_compressions_and_modes() {
    fn bytes(r: tiff::decoder::DecodingResult) -> Vec<u8> {
        match r {
            tiff::decoder::DecodingResult::U8(v) => v,
            _ => panic!("expected 8-bit"),
        }
    }
    let mut e = engine();
    e.set_cmyk_profile_core(fogra39()).unwrap();
    let reference = {
        let t = e.to_raster_core(SVG, 150.0, "tiff", "rgb", "none").unwrap();
        let mut d = tiff::decoder::Decoder::new(std::io::Cursor::new(t)).unwrap();
        bytes(d.read_image().unwrap())
    };
    for color in ["rgb", "rgba", "gray", "cmyk"] {
        let mut first: Option<Vec<u8>> = None;
        for comp in ["none", "lzw", "deflate", "packbits"] {
            let t = e.to_raster_core(SVG, 150.0, "tiff", color, comp).unwrap();
            let mut d = tiff::decoder::Decoder::new(std::io::Cursor::new(t)).unwrap();
            let img = bytes(d.read_image().unwrap_or_else(|err| panic!("{color}/{comp}: {err}")));
            if let Some(f) = &first {
                assert!(*f == img, "{color}/{comp} differs from uncompressed");
            } else {
                first = Some(img);
            }
        }
        if color == "rgb" {
            assert!(first.unwrap() == reference);
        }
    }
}

fn b64(d: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::new();
    for c in d.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}

/// A page with everything the EPS writer handles: shapes, dashes, text, clip,
/// PNG and JPEG images, a semi-transparent box, a gradient and a nested SVG.
fn eps_page() -> String {
    let mut png = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut png, 64, 48);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().unwrap();
        let px: Vec<u8> = (0..64 * 48).flat_map(|i| { let (x, y) = (i % 64, i / 64); [(x * 4) as u8, (y * 5) as u8, 128] }).collect();
        w.write_image_data(&px).unwrap();
    }
    let jpg = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/public/samples/histology-he.jpg")).unwrap();
    let plot = r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"><rect width="40" height="30" fill="#fff"/><polyline points="2,28 10,10 20,20 38,2" fill="none" stroke="#d62728" stroke-width="1.2"/><circle cx="20" cy="20" r="3" fill="#2ca02c"/></svg>"##;
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="89mm" height="60mm" viewBox="0 0 89 60">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#440154"/><stop offset="1" stop-color="#fde725"/></linearGradient>
  <clipPath id="c"><circle cx="70" cy="15" r="10"/></clipPath></defs>
  <rect width="89" height="60" fill="#fff"/>
  <image x="3" y="3" width="30" height="22.5" preserveAspectRatio="none" href="data:image/png;base64,{}"/>
  <rect x="5" y="15" width="20" height="8" fill="#000" fill-opacity="0.4"/>
  <image x="36" y="3" width="24" height="18" preserveAspectRatio="none" href="data:image/jpeg;base64,{}"/>
  <g clip-path="url(#c)"><rect x="55" y="0" width="30" height="30" fill="#1f77b4"/><path d="M55 5 L85 25" stroke="#fff" stroke-width="2"/></g>
  <line x1="3" y1="30" x2="60" y2="30" stroke="#e377c2" stroke-width="0.6" stroke-dasharray="2 1"/>
  <rect x="3" y="33" width="30" height="4" fill="url(#g)"/>
  <polygon points="40,33 55,33 50,45" fill="#ff7f0e" stroke="#000" stroke-width="0.4" stroke-linejoin="round"/>
  <image x="60" y="30" width="26" height="19.5" href="data:image/svg+xml;base64,{}"/>
  <text x="3" y="45" font-family="Arimo" font-size="4">EPS µm α 10</text>
  <g transform="rotate(-20 20 52)"><text x="10" y="55" font-family="Arimo" font-size="3" fill="#9467bd">rotated</text></g>
</svg>"##,
        b64(&png),
        b64(&jpg),
        b64(plot.as_bytes())
    )
}

#[test]
fn eps_is_vector_postscript() {
    let e = engine();
    let svg = eps_page();
    let eps = e.to_eps_core(&svg, "test (figure)", 300.0).unwrap();
    let s = String::from_utf8_lossy(&eps);
    assert!(s.starts_with("%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 253 171\n"), "{}", &s[..120]);
    assert!(s.contains("/DCTDecode filter"), "JPEG passed through");
    assert!(s.contains("/FlateDecode filter"), "PNG written");
    assert!(s.contains("setdash"), "dashed line");
    assert!(s.contains("clip newpath"), "clip path");
    assert_eq!(s.matches("% flattened transparency").count(), 2, "translucent box and gradient flattened");
    assert!(!s.contains("NaN") && !s.contains("inf"));
    assert!(s.trim_end().ends_with("%%EOF"));
    // For a visual check against Ghostscript: EPS_OUT=dir cargo test eps
    if let Ok(dir) = std::env::var("EPS_OUT") {
        std::fs::write(format!("{dir}/page.eps"), &eps).unwrap();
        std::fs::write(format!("{dir}/page.png"), e.to_raster_core(&svg, 150.0, "png", "rgb", "none").unwrap()).unwrap();
    }
}

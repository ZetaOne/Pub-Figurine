//! Pub-Figurine WebAssembly engine.
//!
//! The UI produces a self-contained "export SVG" per page (physical size in mm,
//! images embedded as data URIs). This engine turns those SVGs into
//! publication-grade files entirely in the browser:
//!
//! * PDF  — vector, fonts embedded & subset (krilla + krilla-svg), PDF/A-2b or PDF/X-4
//! * PNG  — any DPI, pHYs + sRGB (resvg, streamed in strips)
//! * TIFF — any DPI, RGB / CMYK (ICC via moxcms, profile embedded) / Gray,
//!   LZW / Deflate / PackBits / none, streamed in strips
//! * SVG  — text converted to outlines (usvg writer)
//!
//! Plus scientific TIFF decoding, multichannel compositing and GIMP-style
//! image operations (levels, curves, colour-to-alpha, blur, …).
//!
//! Every function has a plain-Rust core (`*_core`, `Result<_, String>`) so it
//! can be tested natively, and a thin `#[wasm_bindgen]` wrapper.

pub mod color;
pub mod eps;
pub mod imageops;
mod microscopy;
pub mod pdfx;
mod raster;
mod tiffw;

use std::sync::Arc;

use krilla::geom::{Rect, Size};
use krilla::page::PageSettings;
use krilla::Document;
use krilla_svg::{SurfaceExt, SvgSettings};
use usvg::fontdb;
use wasm_bindgen::prelude::*;

pub use microscopy::*;

pub type R<T> = Result<T, String>;

fn js(e: String) -> JsValue {
    JsValue::from_str(&e)
}

/// Default font family; the UI ships Arimo (metric-compatible with Arial).
pub const DEFAULT_FAMILY: &str = "Arimo";

/// Library version, for the About box and provenance.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").into()
}

/// PDF options beyond the page list.
#[derive(Default, Clone)]
pub struct PdfOptions {
    pub outline_text: bool,
    pub pdfa: bool,
    pub pdfx: bool,
    /// [year, month(1-12), day, hour, minute, second] UTC; required for PDF/A and PDF/X.
    pub date_utc: Vec<u16>,
    pub output_condition: String,
}

/// Holds fonts and the CMYK profile shared by every export.
#[wasm_bindgen]
pub struct Engine {
    fontdb: Arc<fontdb::Database>,
    cmyk: Option<color::CmykProfile>,
    intent: String,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

/// Glyph fallback that first looks in other faces of the *same* family.
/// Web fonts arrive split by script (Latin, Greek, maths…), each a separate
/// face with the same family name; a Greek letter in Roboto text should come
/// from Roboto's Greek file, not from whichever font happens to be loaded first.
fn same_family_fallback(c: char, used: &[fontdb::ID], dbm: &mut Arc<fontdb::Database>) -> Option<fontdb::ID> {
    let db: &fontdb::Database = dbm;
    let base = db.face(*used.first()?)?;
    let family = base.families.first().map(|f| f.0.as_str());
    let same = |f: &fontdb::FaceInfo| family.is_some_and(|n| f.families.iter().any(|x| x.0 == n));
    for exact in [true, false] {
        for face in db.faces() {
            if used.contains(&face.id) || !same(face) {
                continue;
            }
            if exact && (face.style != base.style || face.weight != base.weight) {
                continue;
            }
            if db.with_face_data(face.id, |d, i| ttf_parser::Face::parse(d, i).ok().and_then(|f| f.glyph_index(c)).is_some()) == Some(true) {
                return Some(face.id);
            }
        }
    }
    (usvg::FontResolver::default_fallback_selector())(c, used, dbm)
}

// ---------- plain Rust core ----------
impl Engine {
    fn parse(&self, svg: &str) -> R<usvg::Tree> {
        let opt = usvg::Options {
            fontdb: self.fontdb.clone(),
            font_family: DEFAULT_FAMILY.into(),
            font_resolver: usvg::FontResolver {
                select_font: usvg::FontResolver::default_font_selector(),
                select_fallback: Box::new(same_family_fallback),
            },
            ..Default::default()
        };
        let svg = self.replace_uncovered(svg);
        usvg::Tree::from_str(&svg, &opt).map_err(|e| e.to_string())
    }

    /// usvg stops resolving fallbacks at the first character *no* font has,
    /// leaving every later glyph of that line as a missing box. So replace
    /// such characters in text content with □ first (and drop invisible
    /// format characters such as zero-width spaces and variation selectors).
    fn replace_uncovered<'a>(&self, svg: &'a str) -> std::borrow::Cow<'a, str> {
        if svg.is_ascii() {
            return svg.into();
        }
        let covered = |c: char| {
            self.fontdb.faces().any(|f| {
                self.fontdb
                    .with_face_data(f.id, |d, i| ttf_parser::Face::parse(d, i).ok().and_then(|ff| ff.glyph_index(c)).is_some())
                    .unwrap_or(false)
            })
        };
        let invisible = |c: char| matches!(c, '\u{200B}'..='\u{200F}' | '\u{2060}'..='\u{206F}' | '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}');
        let mut verdict: std::collections::HashMap<char, Option<char>> = std::collections::HashMap::new();
        let mut in_tag = false;
        let mut changed = false;
        let mut out = String::with_capacity(svg.len());
        for c in svg.chars() {
            match c {
                '<' => in_tag = true,
                '>' => in_tag = false,
                _ => {}
            }
            if in_tag || c.is_ascii() || c.is_whitespace() {
                out.push(c);
                continue;
            }
            let r = *verdict.entry(c).or_insert_with(|| {
                if invisible(c) {
                    None
                } else if covered(c) {
                    Some(c)
                } else {
                    Some(if covered('□') { '□' } else { '?' })
                }
            });
            if r != Some(c) {
                changed = true;
            }
            if let Some(r) = r {
                out.push(r);
            }
        }
        if changed { out.into() } else { svg.into() }
    }

    pub fn set_cmyk_profile_core(&mut self, icc: Vec<u8>) -> R<String> {
        let p = color::CmykProfile::from_icc(icc)?;
        let d = p.description.clone();
        self.cmyk = Some(p);
        Ok(d)
    }

    pub fn to_pdf_core(&self, pages: &[String], title: &str, o: &PdfOptions) -> R<Vec<u8>> {
        if o.pdfa && o.pdfx {
            return Err("choose either PDF/A or PDF/X, not both".into());
        }
        if (o.pdfa || o.pdfx) && o.date_utc.len() < 6 {
            return Err("PDF/A and PDF/X need a creation date".into());
        }
        let cmyk = if o.pdfx {
            Some(self.cmyk.as_ref().ok_or("PDF/X needs a CMYK output profile — choose one under Colour")?)
        } else {
            None
        };
        let mut settings = krilla::SerializeSettings::default();
        if o.pdfa {
            settings.configuration = krilla::configure::ConfigurationBuilder::new()
                .with_archival_validator(krilla::configure::Archival::A2_B)
                .finish()
                .map_err(|e| format!("{e:?}"))?;
        }
        if o.pdfx {
            // Device-independent (ICC-based) colour, as PDF/X-4 requires with RGB content.
            settings.no_device_cs = true;
            settings.configuration = krilla::configure::ConfigurationBuilder::new()
                .with_version(krilla::configure::PdfVersion::Pdf16)
                .finish()
                .map_err(|e| format!("{e:?}"))?;
        }
        let mut doc = Document::new_with(settings);
        for svg in pages {
            let tree = self.parse(svg)?;
            // usvg works in CSS px (96/in); PDF works in pt (72/in).
            let w = tree.size().width() * 0.75;
            let h = tree.size().height() * 0.75;
            let size = Size::from_wh(w, h).ok_or("page has zero size")?;
            let trim = Rect::from_xywh(0.0, 0.0, w, h);
            let mut page = doc.start_page_with(PageSettings::new(size).with_trim_box(trim));
            let mut surface = page.surface();
            surface.draw_svg(&tree, size, SvgSettings { embed_text: !o.outline_text, filter_scale: 4.0 });
            surface.finish();
            page.finish();
        }
        let mut meta = krilla::metadata::Metadata::new();
        if let [y, mo, d, h, mi, sec, ..] = o.date_utc[..] {
            let dt = krilla::metadata::DateTime::new(y)
                .month(mo as u8)
                .day(d as u8)
                .hour(h as u8)
                .minute(mi as u8)
                .second(sec as u8)
                .utc_offset_hour(0)
                .utc_offset_minute(0);
            meta = meta.creation_date(dt);
        }
        let meta = meta
            .title(title.to_string())
            .creator("Pub-Figurine".to_string())
            .producer(format!("Pub-Figurine engine {}", env!("CARGO_PKG_VERSION")));
        doc.set_metadata(meta);
        let pdf = doc.finish().map_err(|e| format!("PDF export failed: {e:?}"))?;
        match cmyk {
            Some(p) => {
                let d = &o.date_utc;
                pdfx::make_pdfx4(
                    &pdf,
                    &pdfx::Info {
                        title,
                        date: [d[0], d[1], d[2], d[3], d[4], d[5]],
                        output_condition: if o.output_condition.is_empty() { "Custom" } else { &o.output_condition },
                        icc: &p.icc,
                        icc_description: &p.description,
                    },
                )
            }
            None => Ok(pdf),
        }
    }

    pub fn to_raster_core(&self, svg: &str, dpi: f32, format: &str, color: &str, compression: &str) -> R<Vec<u8>> {
        let tree = self.parse(svg)?;
        let transform = match (&self.cmyk, color) {
            (Some(p), "cmyk") => Some(p.transform(&self.intent)?),
            _ => None,
        };
        raster::export(
            &tree,
            &raster::Options {
                dpi,
                format,
                color,
                compression,
                cmyk_icc: self.cmyk.as_ref().map(|p| p.icc.as_slice()),
                cmyk: transform,
            },
        )
    }

    pub fn raster_size_core(&self, svg: &str, dpi: f32) -> R<Vec<u32>> {
        let tree = self.parse(svg)?;
        let (w, h) = raster::pixel_size(&tree, dpi);
        Ok(vec![w, h])
    }

    pub fn to_eps_core(&self, svg: &str, title: &str, patch_dpi: f32) -> R<Vec<u8>> {
        let tree = self.parse(svg)?;
        eps::to_eps(&tree, &eps::EpsOptions { title, patch_dpi })
    }

    pub fn outline_svg_core(&self, svg: &str) -> R<String> {
        let tree = self.parse(svg)?;
        Ok(tree.to_string(&usvg::WriteOptions::default()))
    }

    /// Soft-proof: sRGB → CMYK → sRGB through the loaded profile.
    pub fn soft_proof_core(&self, rgba: &mut [u8]) -> R<()> {
        let p = self.cmyk.as_ref().ok_or("no CMYK profile loaded")?;
        let rgb: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        let cmyk = color::rgb_to_cmyk(&rgb, Some(&p.transform(&self.intent)?))?;
        let back = p.to_srgb()?;
        let mut out = vec![0u8; rgb.len()];
        back.transform(&cmyk, &mut out).map_err(|e| format!("{e:?}"))?;
        for (px, o) in rgba.chunks_exact_mut(4).zip(out.chunks_exact(3)) {
            px[..3].copy_from_slice(o);
        }
        Ok(())
    }
}

// ---------- wasm API ----------
#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Engine {
        Engine { fontdb: Arc::new(fontdb::Database::new()), cmyk: None, intent: "relative".into() }
    }

    /// Register a TTF/OTF font (bytes). Returns the number of faces loaded.
    #[wasm_bindgen(js_name = addFont)]
    pub fn add_font(&mut self, bytes: Vec<u8>) -> usize {
        let db = Arc::make_mut(&mut self.fontdb);
        let before = db.len();
        db.load_font_data(bytes);
        db.len() - before
    }

    /// Set the families used for the generic `sans-serif` / `serif` / `monospace` names.
    #[wasm_bindgen(js_name = setGenericFamilies)]
    pub fn set_generic_families(&mut self, sans: &str, serif: &str, mono: &str) {
        let db = Arc::make_mut(&mut self.fontdb);
        db.set_sans_serif_family(sans);
        db.set_serif_family(serif);
        db.set_monospace_family(mono);
    }

    /// List loaded font families (deduplicated).
    #[wasm_bindgen(js_name = fontFamilies)]
    pub fn font_families(&self) -> Vec<String> {
        let mut v: Vec<String> = self.fontdb.faces().flat_map(|f| f.families.iter().map(|(n, _)| n.clone())).collect();
        v.sort();
        v.dedup();
        v
    }

    /// Load a CMYK output ICC profile; returns its description.
    #[wasm_bindgen(js_name = setCmykProfile)]
    pub fn set_cmyk_profile(&mut self, icc: Vec<u8>) -> Result<String, JsValue> {
        self.set_cmyk_profile_core(icc).map_err(js)
    }

    #[wasm_bindgen(js_name = clearCmykProfile)]
    pub fn clear_cmyk_profile(&mut self) {
        self.cmyk = None;
    }

    /// perceptual | relative | saturation | absolute
    #[wasm_bindgen(js_name = setRenderingIntent)]
    pub fn set_rendering_intent(&mut self, intent: &str) {
        self.intent = intent.into();
    }

    /// Convert one SVG per page into a single vector PDF.
    #[wasm_bindgen(js_name = toPdf)]
    #[allow(clippy::too_many_arguments)]
    pub fn to_pdf(
        &self,
        pages: Vec<String>,
        title: &str,
        outline_text: bool,
        pdfa: bool,
        date_utc: Vec<u16>,
        pdfx: bool,
        output_condition: &str,
    ) -> Result<Vec<u8>, JsValue> {
        let o = PdfOptions { outline_text, pdfa, pdfx, date_utc, output_condition: output_condition.into() };
        self.to_pdf_core(&pages, title, &o).map_err(js)
    }

    /// Rasterise an SVG page. `format`: png|tiff; `color`: rgb|rgba|cmyk|gray;
    /// `compression` (TIFF): none|lzw|deflate|packbits.
    #[wasm_bindgen(js_name = toRaster)]
    pub fn to_raster(&self, svg: &str, dpi: f32, format: &str, color: &str, compression: &str) -> Result<Vec<u8>, JsValue> {
        self.to_raster_core(svg, dpi, format, color, compression).map_err(js)
    }

    /// Pixel size a page would have at a DPI: `[width, height]`.
    #[wasm_bindgen(js_name = rasterSize)]
    pub fn raster_size(&self, svg: &str, dpi: f32) -> Result<Vec<u32>, JsValue> {
        self.raster_size_core(svg, dpi).map_err(js)
    }

    /// Re-serialise an SVG with text converted to outlines (paths).
    /// One page as EPS (vector; transparent regions flattened at `patch_dpi`).
    #[wasm_bindgen(js_name = toEps)]
    pub fn to_eps(&self, svg: &str, title: &str, patch_dpi: f32) -> Result<Vec<u8>, JsValue> {
        self.to_eps_core(svg, title, patch_dpi).map_err(js)
    }

    #[wasm_bindgen(js_name = outlineSvg)]
    pub fn outline_svg(&self, svg: &str) -> Result<String, JsValue> {
        self.outline_svg_core(svg).map_err(js)
    }

    /// Simulate print colours in place (RGBA8).
    #[wasm_bindgen(js_name = softProof)]
    pub fn soft_proof(&self, mut rgba: Vec<u8>) -> Result<Vec<u8>, JsValue> {
        self.soft_proof_core(&mut rgba).map_err(js)?;
        Ok(rgba)
    }
}

// ---------- image operations (free functions) ----------

#[wasm_bindgen(getter_with_clone)]
pub struct Processed {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

/// Apply a JSON list of operations to straight RGBA8. `scale` multiplies
/// pixel-sized parameters (blur radius…) for downsampled previews.
pub fn process_core(rgba: Vec<u8>, w: u32, h: u32, ops_json: &str, scale: f32) -> R<Processed> {
    if rgba.len() != (w as usize) * (h as usize) * 4 {
        return Err("process: buffer size does not match dimensions".into());
    }
    let ops: Vec<imageops::Op> = imageops::parse_ops(ops_json)?.iter().map(|o| o.scaled(scale)).collect();
    let img = imageops::apply(imageops::Image { w, h, data: rgba }, &ops)?;
    Ok(Processed { width: img.w, height: img.h, data: img.data })
}

#[wasm_bindgen(js_name = processImage)]
pub fn process_image(rgba: Vec<u8>, w: u32, h: u32, ops_json: &str, scale: f32) -> Result<Processed, JsValue> {
    process_core(rgba, w, h, ops_json, scale).map_err(js)
}

#[wasm_bindgen(js_name = whiteBalanceGains)]
pub fn white_balance_gains(rgba: &[u8]) -> Vec<f32> {
    imageops::white_balance_gains(rgba).to_vec()
}

#[wasm_bindgen(js_name = autoLevels)]
pub fn auto_levels(rgba: &[u8], clip: f32) -> Vec<f32> {
    imageops::auto_levels(rgba, clip).to_vec()
}

#[wasm_bindgen(js_name = trimBounds)]
pub fn trim_bounds(rgba: &[u8], w: u32, h: u32, tolerance: u8) -> Vec<u32> {
    imageops::trim_bounds(rgba, w, h, tolerance).to_vec()
}

/// Describe an ICC profile: `[class, colour space, description]`.
#[wasm_bindgen(js_name = iccInfo)]
pub fn icc_info(icc: &[u8]) -> Vec<String> {
    if icc.len() < 132 {
        return vec![];
    }
    vec![
        String::from_utf8_lossy(&icc[12..16]).trim().to_string(),
        String::from_utf8_lossy(&icc[16..20]).trim().to_string(),
        color::icc_description(icc),
    ]
}

#[cfg(test)]
mod font_tests {
    use super::*;

    fn engine() -> Engine {
        let mut e = Engine::new();
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../web/public/fonts/");
        for f in ["Arimo-Regular.ttf", "NotoSansMath-Regular.ttf"] {
            e.add_font(std::fs::read(format!("{dir}{f}")).unwrap());
        }
        e
    }

    #[test]
    fn uncovered_chars_are_replaced_only_in_text() {
        let e = engine();
        let svg = "<svg font-family=\"Ünïcode\"><text>|0⟩ ≈ ħω \u{1F600} a\u{200B}b</text></svg>";
        let out = e.replace_uncovered(svg);
        // ⟩ and ≈ come from the maths font, ħ from Arimo; the emoji has no font.
        assert_eq!(out, "<svg font-family=\"Ünïcode\"><text>|0⟩ ≈ ħω □ ab</text></svg>");
        assert!(matches!(e.replace_uncovered("<svg><text>plain</text></svg>"), std::borrow::Cow::Borrowed(_)));
    }

    #[test]
    fn same_family_fallback_prefers_matching_family() {
        let e = engine();
        let mut db = e.fontdb.clone();
        let arimo = db.faces().find(|f| f.families[0].0 == "Arimo").unwrap().id;
        let id = same_family_fallback('⟩', &[arimo], &mut db).unwrap();
        assert_eq!(db.face(id).unwrap().families[0].0, "Noto Sans Math");
    }
}

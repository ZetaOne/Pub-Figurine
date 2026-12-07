//! Pub-Figurine WebAssembly engine.
//!
//! The UI produces a self-contained "export SVG" per page (physical size in mm,
//! images embedded as data URIs). This engine turns those SVGs into
//! publication-grade files entirely in the browser:
//!
//! * PDF  — vector, fonts embedded & subset (krilla + krilla-svg), optional PDF/A-2b
//! * PNG  — any DPI, pHYs metadata (resvg)
//! * TIFF — any DPI, RGB / CMYK / Gray, LZW / Deflate / PackBits / none
//! * SVG  — text converted to outlines (usvg writer)
//!
//! It also decodes scientific TIFFs (8/16-bit, multi-page, multi-sample) and
//! composites multichannel microscopy images with per-channel LUTs.
//!
//! Every function has a plain-Rust core (`*_core`, `Result<_, String>`) so it
//! can be tested natively, and a thin `#[wasm_bindgen]` wrapper.

mod microscopy;
mod raster;

use std::sync::Arc;

use krilla::geom::Size;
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

/// Holds the font database shared by every export.
#[wasm_bindgen]
pub struct Engine {
    fontdb: Arc<fontdb::Database>,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

// ---------- plain Rust core ----------
impl Engine {
    fn parse(&self, svg: &str) -> R<usvg::Tree> {
        let opt = usvg::Options {
            fontdb: self.fontdb.clone(),
            font_family: DEFAULT_FAMILY.into(),
            ..Default::default()
        };
        usvg::Tree::from_str(svg, &opt).map_err(|e| e.to_string())
    }

    pub fn to_pdf_core(&self, pages: &[String], title: &str, outline_text: bool, pdfa: bool, date_utc: &[u16]) -> R<Vec<u8>> {
        let mut settings = krilla::SerializeSettings::default();
        if pdfa {
            settings.configuration = krilla::configure::ConfigurationBuilder::new()
                .with_archival_validator(krilla::configure::Archival::A2_B)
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
            let mut page = doc.start_page_with(PageSettings::new(size));
            let mut surface = page.surface();
            surface.draw_svg(
                &tree,
                size,
                SvgSettings {
                    embed_text: !outline_text,
                    filter_scale: 4.0,
                },
            );
            surface.finish();
            page.finish();
        }
        let mut meta = krilla::metadata::Metadata::new();
        if let [y, mo, d, h, mi, sec, ..] = *date_utc {
            meta = meta.creation_date(
                krilla::metadata::DateTime::new(y)
                    .month(mo as u8)
                    .day(d as u8)
                    .hour(h as u8)
                    .minute(mi as u8)
                    .second(sec as u8)
                    .utc_offset_hour(0)
                    .utc_offset_minute(0),
            );
        }
        let meta = meta
            .title(title.to_string())
            .creator("Pub-Figurine".to_string())
            .producer(format!("Pub-Figurine engine {}", env!("CARGO_PKG_VERSION")));
        doc.set_metadata(meta);
        doc.finish().map_err(|e| format!("PDF export failed: {e:?}"))
    }

    pub fn to_raster_core(&self, svg: &str, dpi: f32, format: &str, color: &str, compression: &str) -> R<Vec<u8>> {
        let tree = self.parse(svg)?;
        let rgba = raster::render(&tree, dpi)?;
        match format {
            "png" => raster::encode_png(&rgba, dpi, color),
            "tiff" => raster::encode_tiff(&rgba, dpi, color, compression),
            other => Err(format!("unknown raster format {other}")),
        }
    }

    pub fn raster_size_core(&self, svg: &str, dpi: f32) -> R<Vec<u32>> {
        let tree = self.parse(svg)?;
        let (w, h) = raster::pixel_size(&tree, dpi);
        Ok(vec![w, h])
    }

    pub fn outline_svg_core(&self, svg: &str) -> R<String> {
        let tree = self.parse(svg)?;
        Ok(tree.to_string(&usvg::WriteOptions::default()))
    }
}

// ---------- wasm API ----------
#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Engine {
        Engine {
            fontdb: Arc::new(fontdb::Database::new()),
        }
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
        let mut v: Vec<String> = self
            .fontdb
            .faces()
            .flat_map(|f| f.families.iter().map(|(n, _)| n.clone()))
            .collect();
        v.sort();
        v.dedup();
        v
    }

    /// Convert one SVG per page into a single vector PDF.
    /// `outline_text` draws text as paths; `pdfa` writes PDF/A-2b.
    /// `date_utc` = [year, month(1-12), day, hour, minute, second] (empty to omit;
    /// required for PDF/A).
    #[wasm_bindgen(js_name = toPdf)]
    pub fn to_pdf(&self, pages: Vec<String>, title: &str, outline_text: bool, pdfa: bool, date_utc: Vec<u16>) -> Result<Vec<u8>, JsValue> {
        self.to_pdf_core(&pages, title, outline_text, pdfa, &date_utc).map_err(js)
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
    #[wasm_bindgen(js_name = outlineSvg)]
    pub fn outline_svg(&self, svg: &str) -> Result<String, JsValue> {
        self.outline_svg_core(svg).map_err(js)
    }
}

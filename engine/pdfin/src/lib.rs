//! PDF pages as vector panels. Each page becomes an SVG (paths, glyph
//! outlines, embedded images) that the UI places like any SVG plot; the
//! main engine then writes it back out as vectors. A separate WASM module
//! so the ~4 MB PDF interpreter only downloads when someone imports a PDF.

use hayro_svg::hayro_interpret::InterpreterSettings;
use hayro_svg::hayro_syntax::Pdf;
use hayro_svg::{convert, RenderCache, SvgRenderSettings};
use wasm_bindgen::prelude::*;

fn open(bytes: &[u8]) -> Result<Pdf, String> {
    Pdf::new(bytes.to_vec()).map_err(|e| format!("cannot read PDF: {e:?}"))
}

/// Number of pages.
pub fn page_count_core(bytes: &[u8]) -> Result<u32, String> {
    Ok(open(bytes)?.pages().len() as u32)
}

/// Page `index` (0-based) as an SVG document; the viewBox is in PDF points.
pub fn page_svg_core(bytes: &[u8], index: u32) -> Result<String, String> {
    let pdf = open(bytes)?;
    let pages = pdf.pages();
    let page = pages
        .get(index as usize)
        .ok_or_else(|| format!("page {} does not exist (the PDF has {})", index + 1, pages.len()))?;
    let cache = RenderCache::new();
    Ok(convert(page, &cache, &InterpreterSettings::default(), &SvgRenderSettings::default()))
}

#[wasm_bindgen(js_name = pageCount)]
pub fn page_count(bytes: &[u8]) -> Result<u32, JsValue> {
    page_count_core(bytes).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen(js_name = pageSvg)]
pub fn page_svg(bytes: &[u8], index: u32) -> Result<String, JsValue> {
    page_svg_core(bytes, index).map_err(|e| JsValue::from_str(&e))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal one-page PDF (100×50 pt) with a red rectangle and Helvetica text.
    fn tiny_pdf() -> Vec<u8> {
        let content = "1 0 0 rg 10 10 30 20 re f BT /F1 12 Tf 50 20 Td (Hi) Tj ET";
        let objs = [
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 50] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>".to_string(),
            format!("<< /Length {} >>\nstream\n{}\nendstream", content.len(), content),
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
        ];
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offs = vec![];
        for (i, o) in objs.iter().enumerate() {
            offs.push(out.len());
            out.extend(format!("{} 0 obj\n{}\nendobj\n", i + 1, o).bytes());
        }
        let xref = out.len();
        out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).bytes());
        for o in offs {
            out.extend(format!("{o:010} 00000 n \n").bytes());
        }
        out.extend(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n", objs.len() + 1, xref).bytes());
        out
    }

    #[test]
    fn page_to_svg() {
        let pdf = tiny_pdf();
        assert_eq!(page_count_core(&pdf).unwrap(), 1);
        let svg = page_svg_core(&pdf, 0).unwrap();
        assert!(svg.starts_with("<svg"));
        assert!(svg.contains(r#"viewBox="0 0 100 50""#), "{svg}");
        assert!(svg.contains("#ff0000"), "{svg}");
        // Helvetica comes from the bundled standard fonts, drawn as glyph outlines.
        assert!(svg.matches("<path").count() >= 2, "{svg}");
        assert!(page_svg_core(&pdf, 1).is_err());
        assert!(page_count_core(b"not a pdf").is_err());
    }
}

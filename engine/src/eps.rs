//! EPS (PostScript Level 3) export.
//!
//! Walks the usvg tree and writes vector PostScript: paths, strokes, dashes,
//! clip paths and text as outlines (usvg's flattened glyphs). JPEG images pass
//! through unchanged (DCTDecode); other images are written as Flate-compressed RGB.
//!
//! PostScript has no transparency. Whatever needs it (opacity, masks, filters,
//! gradients, patterns, images with an alpha channel) is "flattened" the way
//! illustration programs do it: the region is rendered with resvg, everything
//! underneath included, and placed as an image at that point of the drawing
//! order; later content is drawn over it as vectors again.

use std::fmt::Write as _;
use std::io::Write as _;

use resvg::tiny_skia;
use usvg::tiny_skia_path::PathSegment;
use usvg::{Group, Node, Paint, Rect, Transform, Tree};

use crate::R;

pub struct EpsOptions<'a> {
    pub title: &'a str,
    /// Resolution of flattened (transparent) regions.
    pub patch_dpi: f32,
}

/// Fixed-point number for PostScript (no exponent form, trimmed zeros).
fn f(v: f32) -> String {
    let v = if v.abs() < 1e-6 { 0.0 } else { v };
    let s = format!("{:.4}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

fn ps_string(s: &str) -> String {
    let mut o = String::from("(");
    for c in s.chars() {
        match c {
            '(' | ')' | '\\' => {
                o.push('\\');
                o.push(c);
            }
            c if c.is_ascii() && !c.is_ascii_control() => o.push(c),
            '\u{2010}'..='\u{2015}' | '\u{2212}' => o.push('-'),
            '\u{2018}' | '\u{2019}' => o.push('\''),
            '\u{201C}' | '\u{201D}' => o.push('"'),
            'µ' | 'μ' => o.push('u'),
            _ => o.push('?'),
        }
    }
    o.push(')');
    o
}

/// ASCII85 with 80-column lines, terminated by `~>`.
fn ascii85(data: &[u8], out: &mut Vec<u8>) {
    let mut col = 0;
    let mut push = |out: &mut Vec<u8>, b: &[u8]| {
        for &c in b {
            out.push(c);
            col += 1;
            if col == 79 {
                out.push(b'\n');
                col = 0;
            }
        }
    };
    for chunk in data.chunks(4) {
        let mut w = [0u8; 4];
        w[..chunk.len()].copy_from_slice(chunk);
        let mut n = u32::from_be_bytes(w);
        if chunk.len() == 4 && n == 0 {
            push(out, b"z");
            continue;
        }
        let mut d = [0u8; 5];
        for i in (0..5).rev() {
            d[i] = (n % 85) as u8 + b'!';
            n /= 85;
        }
        push(out, &d[..chunk.len() + 1]);
    }
    out.extend_from_slice(b"~>\n");
}

fn deflate(data: &[u8]) -> Vec<u8> {
    let mut e = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::new(9));
    e.write_all(data).expect("in-memory write");
    e.finish().expect("in-memory write")
}

/// Number of colour components of a baseline / progressive JPEG (SOF marker).
fn jpeg_components(d: &[u8]) -> Option<(u32, u32, u8)> {
    if d.len() < 4 || d[0] != 0xFF || d[1] != 0xD8 {
        return None;
    }
    let mut i = 2;
    while i + 9 < d.len() {
        if d[i] != 0xFF {
            i += 1;
            continue;
        }
        let m = d[i + 1];
        let len = u16::from_be_bytes([d[i + 2], d[i + 3]]) as usize;
        if matches!(m, 0xC0 | 0xC1 | 0xC2) {
            let h = u16::from_be_bytes([d[i + 5], d[i + 6]]) as u32;
            let w = u16::from_be_bytes([d[i + 7], d[i + 8]]) as u32;
            return Some((w, h, d[i + 9]));
        }
        if m == 0xD8 || (0xD0..=0xD7).contains(&m) || m == 0x01 {
            i += 2;
        } else {
            i += 2 + len;
        }
    }
    None
}

/// RGB pixels of an opaque PNG (None when it has any transparency).
fn png_rgb(data: &[u8]) -> Option<(u32, u32, Vec<u8>, bool)> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(data));
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut r = dec.read_info().ok()?;
    let mut buf = vec![0u8; r.output_buffer_size()?];
    let info = r.next_frame(&mut buf).ok()?;
    let (w, h) = (info.width, info.height);
    let px = (w * h) as usize;
    let buf = &buf[..info.buffer_size()];
    match info.color_type {
        png::ColorType::Rgb => Some((w, h, buf.to_vec(), false)),
        png::ColorType::Grayscale => Some((w, h, buf.to_vec(), true)),
        png::ColorType::Rgba => {
            if buf.chunks_exact(4).any(|p| p[3] != 255) {
                return None;
            }
            Some((w, h, buf.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect(), false))
        }
        png::ColorType::GrayscaleAlpha => {
            if buf.chunks_exact(2).any(|p| p[1] != 255) {
                return None;
            }
            Some((w, h, buf.chunks_exact(2).map(|p| p[0]).collect(), true))
        }
        png::ColorType::Indexed => {
            let _ = px;
            None
        }
    }
}

struct Writer<'a> {
    tree: &'a Tree,
    out: Vec<u8>,
    dpi: f32,
    /// Patches already placed (identical regions are not repeated).
    patches: Vec<[i64; 4]>,
}

impl<'a> Writer<'a> {
    fn s(&mut self, t: &str) {
        self.out.extend_from_slice(t.as_bytes());
    }

    fn matrix(ts: &Transform) -> String {
        format!("[{} {} {} {} {} {}]", f(ts.sx), f(ts.ky), f(ts.kx), f(ts.sy), f(ts.tx), f(ts.ty))
    }

    fn path_ops(p: &usvg::tiny_skia_path::Path) -> String {
        let mut o = String::new();
        let mut last = (0.0f32, 0.0f32);
        for seg in p.segments() {
            match seg {
                PathSegment::MoveTo(a) => {
                    let _ = write!(o, "{} {} m ", f(a.x), f(a.y));
                    last = (a.x, a.y);
                }
                PathSegment::LineTo(a) => {
                    let _ = write!(o, "{} {} l ", f(a.x), f(a.y));
                    last = (a.x, a.y);
                }
                PathSegment::QuadTo(c, a) => {
                    // Quadratic → cubic.
                    let c1 = (last.0 + 2.0 / 3.0 * (c.x - last.0), last.1 + 2.0 / 3.0 * (c.y - last.1));
                    let c2 = (a.x + 2.0 / 3.0 * (c.x - a.x), a.y + 2.0 / 3.0 * (c.y - a.y));
                    let _ = write!(o, "{} {} {} {} {} {} c ", f(c1.0), f(c1.1), f(c2.0), f(c2.1), f(a.x), f(a.y));
                    last = (a.x, a.y);
                }
                PathSegment::CubicTo(c1, c2, a) => {
                    let _ = write!(o, "{} {} {} {} {} {} c ", f(c1.x), f(c1.y), f(c2.x), f(c2.y), f(a.x), f(a.y));
                    last = (a.x, a.y);
                }
                PathSegment::Close => o.push_str("h "),
            }
        }
        o.push('\n');
        o
    }

    /// Does this group need transparency (so must be flattened)?
    fn group_needs_patch(g: &Group) -> bool {
        g.opacity().get() < 0.999 || g.mask().is_some() || !g.filters().is_empty() || g.blend_mode() != usvg::BlendMode::Normal
    }

    fn paint_is_plain(p: &Paint, opacity: f32) -> bool {
        matches!(p, Paint::Color(_)) && opacity >= 0.999
    }

    /// Render the page region `r` (page px) and place it as an image.
    fn patch(&mut self, r: Option<Rect>) {
        let Some(r) = r else { return };
        let (pw, ph) = (self.tree.size().width(), self.tree.size().height());
        let k = self.dpi / 96.0;
        // Snap to the patch pixel grid, one pixel of margin, clamped to the page.
        let x0 = ((r.left().max(0.0) * k).floor() - 1.0).max(0.0) as i64;
        let y0 = ((r.top().max(0.0) * k).floor() - 1.0).max(0.0) as i64;
        let x1 = ((r.right().min(pw) * k).ceil() + 1.0).min((pw * k).ceil()) as i64;
        let y1 = ((r.bottom().min(ph) * k).ceil() + 1.0).min((ph * k).ceil()) as i64;
        if x1 <= x0 || y1 <= y0 {
            return;
        }
        let key = [x0, y0, x1, y1];
        if self.patches.contains(&key) {
            return;
        }
        self.patches.push(key);
        let (w, h) = ((x1 - x0) as u32, (y1 - y0) as u32);
        // Keep a single patch within ~40 MP (lower its resolution if needed).
        let shrink = ((w as f64 * h as f64) / 40e6).sqrt().max(1.0) as f32;
        let (sw, sh) = (((w as f32) / shrink).ceil() as u32, ((h as f32) / shrink).ceil() as u32);
        let Some(mut pm) = tiny_skia::Pixmap::new(sw.max(1), sh.max(1)) else { return };
        pm.fill(tiny_skia::Color::WHITE);
        let ks = k / shrink;
        let ts = tiny_skia::Transform::from_row(ks, 0.0, 0.0, ks, -(x0 as f32) / shrink, -(y0 as f32) / shrink);
        resvg::render(self.tree, ts, &mut pm.as_mut());
        let rgb: Vec<u8> = pm.data().chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        let (px, py, pw2, ph2) = (x0 as f32 / k, y0 as f32 / k, w as f32 / k, h as f32 / k);
        let t = Transform::from_row(pw2, 0.0, 0.0, ph2, px, py);
        self.s("% flattened transparency\n");
        self.image_rgb(&t, pm.width(), pm.height(), &rgb, false, true);
    }

    /// Draw w × h pixels into the unit square of `unit` (page px), rows top-down.
    fn image_rgb(&mut self, unit: &Transform, w: u32, h: u32, pixels: &[u8], gray: bool, interpolate: bool) {
        let cs = if gray { "/DeviceGray setcolorspace" } else { "/DeviceRGB setcolorspace" };
        let dec = if gray { "[0 1]" } else { "[0 1 0 1 0 1]" };
        let head = format!(
            "gsave {} concat {cs}\n<< /ImageType 1 /Width {w} /Height {h} /BitsPerComponent 8 /Decode {dec} /ImageMatrix [{w} 0 0 {h} 0 0] /Interpolate {} /DataSource currentfile /ASCII85Decode filter /FlateDecode filter >> image\n",
            Self::matrix(unit),
            interpolate
        );
        self.s(&head);
        let z = deflate(pixels);
        ascii85(&z, &mut self.out);
        self.s("grestore\n");
    }

    fn image(&mut self, img: &usvg::Image, ts: Transform, base: Transform) {
        if !img.is_visible() {
            return;
        }
        match img.kind() {
            usvg::ImageKind::SVG(t) => {
                // A nested SVG (e.g. a plot): stays vector.
                self.group(t.root(), ts, ts);
            }
            usvg::ImageKind::JPEG(d) => match jpeg_components(d) {
                Some((w, h, n @ (1 | 3))) => {
                    let unit = ts.pre_concat(Transform::from_scale(w as f32, h as f32));
                    let (cs, dec) = if n == 1 { ("/DeviceGray", "[0 1]") } else { ("/DeviceRGB", "[0 1 0 1 0 1]") };
                    let head = format!(
                        "gsave {} concat {cs} setcolorspace\n<< /ImageType 1 /Width {w} /Height {h} /BitsPerComponent 8 /Decode {dec} /ImageMatrix [{w} 0 0 {h} 0 0] /DataSource currentfile /ASCII85Decode filter /DCTDecode filter >> image\n",
                        Self::matrix(&unit)
                    );
                    self.s(&head);
                    ascii85(d, &mut self.out);
                    self.s("grestore\n");
                }
                _ => self.patch(img.abs_bounding_box().transform(base)),
            },
            usvg::ImageKind::PNG(d) => match png_rgb(d) {
                Some((w, h, px, gray)) => {
                    let unit = ts.pre_concat(Transform::from_scale(w as f32, h as f32));
                    let smooth = !matches!(img.rendering_mode(), usvg::ImageRendering::OptimizeSpeed | usvg::ImageRendering::CrispEdges | usvg::ImageRendering::Pixelated);
                    self.image_rgb(&unit, w, h, &px, gray, smooth);
                }
                None => self.patch(img.abs_bounding_box().transform(base)),
            },
            _ => self.patch(img.abs_bounding_box().transform(base)),
        }
    }

    fn path(&mut self, p: &usvg::Path, ts: Transform, base: Transform) {
        if !p.is_visible() {
            return;
        }
        let plain_fill = p.fill().map(|fl| Self::paint_is_plain(fl.paint(), fl.opacity().get())).unwrap_or(true);
        let plain_stroke = p.stroke().map(|s| Self::paint_is_plain(s.paint(), s.opacity().get())).unwrap_or(true);
        if !plain_fill || !plain_stroke {
            let bb = if p.stroke().is_some() { p.abs_stroke_bounding_box() } else { p.abs_bounding_box() };
            self.patch(bb.transform(base));
            return;
        }
        let ops = Self::path_ops(p.data());
        let fill = |w: &mut Self| {
            if let Some(fl) = p.fill() {
                if let Paint::Color(c) = fl.paint() {
                    let op = if fl.rule() == usvg::FillRule::EvenOdd { "eofill" } else { "fill" };
                    let t = format!("gsave {} {} {} setrgbcolor {ops}{op} grestore\n", f(c.red as f32 / 255.0), f(c.green as f32 / 255.0), f(c.blue as f32 / 255.0));
                    w.s(&t);
                }
            }
        };
        let stroke = |w: &mut Self| {
            if let Some(s) = p.stroke() {
                if let Paint::Color(c) = s.paint() {
                    let cap = match s.linecap() {
                        usvg::LineCap::Butt => 0,
                        usvg::LineCap::Round => 1,
                        usvg::LineCap::Square => 2,
                    };
                    let join = match s.linejoin() {
                        usvg::LineJoin::Miter | usvg::LineJoin::MiterClip => 0,
                        usvg::LineJoin::Round => 1,
                        usvg::LineJoin::Bevel => 2,
                    };
                    let dash = match s.dasharray() {
                        Some(d) => format!("[{}] {} setdash ", d.iter().map(|v| f(*v)).collect::<Vec<_>>().join(" "), f(s.dashoffset())),
                        None => String::new(),
                    };
                    let t = format!(
                        "gsave {} {} {} setrgbcolor {} setlinewidth {cap} setlinecap {join} setlinejoin {} setmiterlimit {dash}{ops}stroke grestore\n",
                        f(c.red as f32 / 255.0),
                        f(c.green as f32 / 255.0),
                        f(c.blue as f32 / 255.0),
                        f(s.width().get()),
                        f(s.miterlimit().get().max(1.0))
                    );
                    w.s(&t);
                }
            }
        };
        self.s(&format!("gsave {} concat\n", Self::matrix(&ts)));
        if p.paint_order() == usvg::PaintOrder::StrokeAndFill {
            stroke(self);
            fill(self);
        } else {
            fill(self);
            stroke(self);
        }
        self.s("grestore\n");
    }

    /// Append a clip path's outlines (in device space, each with its own transform) and clip.
    fn clip(&mut self, cp: &usvg::ClipPath, ts: Transform) -> bool {
        let ts = ts.pre_concat(cp.transform());
        let mut ops = String::new();
        let mut even_odd = false;
        let mut simple = true;
        fn collect(g: &Group, ts: Transform, ops: &mut String, eo: &mut bool, simple: &mut bool) {
            for n in g.children() {
                match n {
                    Node::Path(p) if p.is_visible() => {
                        if p.fill().map(|f| f.rule() == usvg::FillRule::EvenOdd).unwrap_or(false) {
                            *eo = true;
                        }
                        let _ = write!(ops, "{} concat {}M setmatrix\n", Writer::matrix(&ts), Writer::path_ops(p.data()));
                    }
                    Node::Group(g2) => {
                        if g2.clip_path().is_some() {
                            *simple = false;
                        }
                        collect(g2, ts.pre_concat(g2.transform()), ops, eo, simple);
                    }
                    Node::Text(t) => collect(t.flattened(), ts, ops, eo, simple),
                    _ => {}
                }
            }
        }
        collect(cp.root(), ts, &mut ops, &mut even_odd, &mut simple);
        if cp.clip_path().is_some() {
            simple = false;
        }
        if ops.is_empty() {
            // An empty clip path hides everything.
            self.s("newpath 0 0 m eoclip newpath\n");
            return true;
        }
        self.s("/M matrix currentmatrix def newpath\n");
        self.s(&ops);
        self.s(if even_odd { "eoclip newpath\n" } else { "clip newpath\n" });
        simple
    }

    fn group(&mut self, g: &Group, parent: Transform, base: Transform) {
        let ts = parent.pre_concat(g.transform());
        if Self::group_needs_patch(g) {
            let bb = g.abs_layer_bounding_box();
            self.patch(Some(bb.to_rect()).and_then(|r| r.transform(base)));
            return;
        }
        let clipped = g.clip_path().is_some();
        if clipped {
            self.s("gsave\n");
            let simple = self.clip(g.clip_path().expect("checked"), ts);
            if !simple {
                // Nested clip paths: flatten this group instead.
                self.s("grestore\n");
                self.patch(Some(g.abs_layer_bounding_box().to_rect()).and_then(|r| r.transform(base)));
                return;
            }
        }
        for n in g.children() {
            self.node(n, ts, base);
        }
        if clipped {
            self.s("grestore\n");
        }
    }

    fn node(&mut self, n: &Node, ts: Transform, base: Transform) {
        match n {
            Node::Group(g) => self.group(g, ts, base),
            Node::Path(p) => self.path(p, ts, base),
            Node::Image(i) => self.image(i, ts, base),
            Node::Text(t) => self.group(t.flattened(), ts, base),
        }
    }
}

/// One page as an EPS file.
pub fn to_eps(tree: &Tree, o: &EpsOptions) -> R<Vec<u8>> {
    let (w, h) = (tree.size().width(), tree.size().height());
    // usvg works in CSS px (96/in); PostScript in pt (72/in).
    let (wpt, hpt) = (w * 0.75, h * 0.75);
    let mut wr = Writer { tree, out: Vec::new(), dpi: o.patch_dpi.clamp(72.0, 2400.0), patches: Vec::new() };
    let head = format!(
        "%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 {} {}\n%%HiResBoundingBox: 0 0 {} {}\n%%Title: {}\n%%Creator: Pub-Figurine engine {}\n%%LanguageLevel: 3\n%%Pages: 1\n%%EndComments\n%%BeginProlog\n/pubfig 8 dict def pubfig begin\n/m {{moveto}} bind def /l {{lineto}} bind def /c {{curveto}} bind def /h {{closepath}} bind def\nend\n%%EndProlog\n%%Page: 1 1\npubfig begin\nsave\n0 {} translate 0.75 -0.75 scale\n",
        wpt.ceil() as i64,
        hpt.ceil() as i64,
        f(wpt),
        f(hpt),
        ps_string(o.title),
        env!("CARGO_PKG_VERSION"),
        f(hpt)
    );
    wr.s(&head);
    // Clip to the page.
    wr.s(&format!("0 0 m {} 0 l {} {} l 0 {} l h clip newpath\n", f(w), f(w), f(h), f(h)));
    wr.group(tree.root(), Transform::default(), Transform::default());
    wr.s("restore\nend\nshowpage\n%%EOF\n");
    Ok(wr.out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ascii85_roundtrip_shape() {
        let mut o = Vec::new();
        ascii85(b"Man ", &mut o);
        assert_eq!(&o, b"9jqo^~>\n");
        let mut o = Vec::new();
        ascii85(&[0, 0, 0, 0, 1], &mut o);
        assert_eq!(&o, b"z!<~>\n");
    }

    #[test]
    fn numbers_are_plain() {
        assert_eq!(f(1.0), "1");
        assert_eq!(f(-0.00001), "0");
        assert_eq!(f(2.5), "2.5");
        assert_eq!(f(1e-7), "0");
        assert_eq!(f(123456.0), "123456");
    }

    #[test]
    fn titles_are_plain_ascii() {
        assert_eq!(ps_string("Fig 1 — a (b) \\ 5 µm"), "(Fig 1 - a \\(b\\) \\\\ 5 um)");
    }
}

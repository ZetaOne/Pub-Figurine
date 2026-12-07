//! Non-destructive image operations (GIMP-style), applied in order to straight
//! RGBA8. Written from the published maths of each operation — no GPL code.

use serde::Deserialize;

pub struct Image {
    pub w: u32,
    pub h: u32,
    pub data: Vec<u8>,
}

fn w255() -> f32 {
    255.0
}
fn one() -> f32 {
    1.0
}

#[derive(Deserialize, Debug, Clone)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Op {
    /// Input black/white points and gamma, output range (0–255).
    Levels {
        black: f32,
        #[serde(default = "w255")]
        white: f32,
        #[serde(default = "one")]
        gamma: f32,
        #[serde(default)]
        out_black: f32,
        #[serde(default = "w255")]
        out_white: f32,
    },
    /// Tone curve through control points (0–255), monotone cubic.
    Curves { points: Vec<[f32; 2]> },
    /// −100…100 each.
    BrightnessContrast { brightness: f32, contrast: f32 },
    /// Per-channel gains (e.g. from `white_balance_gains`).
    WhiteBalance { r: f32, g: f32, b: f32 },
    /// −100 (grey) … 100.
    Saturation { amount: f32 },
    Grayscale,
    Invert,
    Threshold { level: f32 },
    /// Clockwise quarter turns.
    Rotate { turns: i32 },
    Flip { horizontal: bool },
    /// Remove a colour by making it transparent while keeping blends (Color to Alpha).
    ColorToAlpha {
        color: [u8; 3],
        #[serde(default)]
        transparency: f32,
        #[serde(default = "one")]
        opacity: f32,
    },
    /// Make pixels within `tolerance` of a colour transparent, with a soft `feather` edge.
    RemoveColor { color: [u8; 3], tolerance: f32, #[serde(default)] feather: f32 },
    GaussianBlur { sigma: f32 },
    Unsharp { sigma: f32, amount: f32, #[serde(default)] threshold: f32 },
    Median { radius: u32 },
}

impl Op {
    /// Scale pixel-sized parameters (for fast low-resolution previews).
    pub fn scaled(&self, k: f32) -> Op {
        match self.clone() {
            Op::GaussianBlur { sigma } => Op::GaussianBlur { sigma: sigma * k },
            Op::Unsharp { sigma, amount, threshold } => Op::Unsharp { sigma: sigma * k, amount, threshold },
            Op::Median { radius } => Op::Median { radius: ((radius as f32 * k).round() as u32).max(if radius > 0 { 1 } else { 0 }) },
            o => o,
        }
    }
}

pub fn parse_ops(json: &str) -> Result<Vec<Op>, String> {
    serde_json::from_str(json).map_err(|e| format!("bad operation list: {e}"))
}

pub fn apply(mut img: Image, ops: &[Op]) -> Result<Image, String> {
    for op in ops {
        img = apply_one(img, op)?;
    }
    Ok(img)
}

fn lut_rgb(img: &mut Image, lut: &[u8; 256]) {
    for px in img.data.chunks_exact_mut(4) {
        px[0] = lut[px[0] as usize];
        px[1] = lut[px[1] as usize];
        px[2] = lut[px[2] as usize];
    }
}

fn make_lut(f: impl Fn(f32) -> f32) -> [u8; 256] {
    let mut l = [0u8; 256];
    for (i, v) in l.iter_mut().enumerate() {
        *v = (f(i as f32 / 255.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    }
    l
}

/// Fritsch–Carlson monotone cubic through sorted points (x,y in 0..1).
fn monotone_curve(pts: &[[f32; 2]]) -> impl Fn(f32) -> f32 + '_ {
    let n = pts.len();
    let mut m = vec![0f32; n];
    let d: Vec<f32> = (0..n.saturating_sub(1))
        .map(|i| (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]).max(1e-6))
        .collect();
    for i in 0..n {
        m[i] = if i == 0 {
            d.first().copied().unwrap_or(0.0)
        } else if i == n - 1 {
            d[n - 2]
        } else if d[i - 1] * d[i] <= 0.0 {
            0.0
        } else {
            (d[i - 1] + d[i]) / 2.0
        };
    }
    for i in 0..n.saturating_sub(1) {
        if d[i] == 0.0 {
            m[i] = 0.0;
            m[i + 1] = 0.0;
        } else {
            let a = m[i] / d[i];
            let b = m[i + 1] / d[i];
            let s = a * a + b * b;
            if s > 9.0 {
                let t = 3.0 / s.sqrt();
                m[i] = t * a * d[i];
                m[i + 1] = t * b * d[i];
            }
        }
    }
    move |x: f32| {
        if n == 0 {
            return x;
        }
        if x <= pts[0][0] {
            return pts[0][1];
        }
        if x >= pts[n - 1][0] {
            return pts[n - 1][1];
        }
        let i = pts.windows(2).position(|w| x >= w[0][0] && x <= w[1][0]).unwrap_or(0);
        let (x0, y0, x1, y1) = (pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        let h = (x1 - x0).max(1e-6);
        let t = (x - x0) / h;
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * y0 + (t3 - 2.0 * t2 + t) * h * m[i] + (-2.0 * t3 + 3.0 * t2) * y1 + (t3 - t2) * h * m[i + 1]
    }
}

fn apply_one(mut img: Image, op: &Op) -> Result<Image, String> {
    match op {
        Op::Levels { black, white, gamma, out_black, out_white } => {
            let (b, wt) = (*black / 255.0, (*white / 255.0).max(*black / 255.0 + 1e-3));
            let g = if *gamma > 0.0 { *gamma } else { 1.0 };
            let (ob, ow) = (*out_black / 255.0, *out_white / 255.0);
            let lut = make_lut(|v| {
                let t = ((v - b) / (wt - b)).clamp(0.0, 1.0).powf(1.0 / g);
                ob + t * (ow - ob)
            });
            lut_rgb(&mut img, &lut);
        }
        Op::Curves { points } => {
            let mut p: Vec<[f32; 2]> = points.iter().map(|q| [q[0] / 255.0, q[1] / 255.0]).collect();
            p.sort_by(|a, b| a[0].total_cmp(&b[0]));
            p.dedup_by(|a, b| (a[0] - b[0]).abs() < 1e-6);
            let f = monotone_curve(&p);
            let lut = make_lut(|v| f(v).clamp(0.0, 1.0));
            lut_rgb(&mut img, &lut);
        }
        Op::BrightnessContrast { brightness, contrast } => {
            let b = brightness / 200.0;
            let c = (contrast / 100.0).clamp(-0.999, 0.999);
            let slope = ((c + 1.0) * std::f32::consts::FRAC_PI_4).tan();
            let lut = make_lut(|v| (v - 0.5) * slope + 0.5 + b);
            lut_rgb(&mut img, &lut);
        }
        Op::WhiteBalance { r, g, b } => {
            let gains = [*r, *g, *b];
            for px in img.data.chunks_exact_mut(4) {
                for k in 0..3 {
                    px[k] = (px[k] as f32 * gains[k]).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
        Op::Saturation { amount } => {
            let s = 1.0 + amount / 100.0;
            for px in img.data.chunks_exact_mut(4) {
                let l = 0.2126 * px[0] as f32 + 0.7152 * px[1] as f32 + 0.0722 * px[2] as f32;
                for k in 0..3 {
                    px[k] = (l + (px[k] as f32 - l) * s).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
        Op::Grayscale => {
            for px in img.data.chunks_exact_mut(4) {
                let l = (0.2126 * px[0] as f32 + 0.7152 * px[1] as f32 + 0.0722 * px[2] as f32).round() as u8;
                px[0] = l;
                px[1] = l;
                px[2] = l;
            }
        }
        Op::Invert => {
            for px in img.data.chunks_exact_mut(4) {
                for k in 0..3 {
                    px[k] = 255 - px[k];
                }
            }
        }
        Op::Threshold { level } => {
            for px in img.data.chunks_exact_mut(4) {
                let l = 0.2126 * px[0] as f32 + 0.7152 * px[1] as f32 + 0.0722 * px[2] as f32;
                let v = if l >= *level { 255 } else { 0 };
                px[0] = v;
                px[1] = v;
                px[2] = v;
            }
        }
        Op::Rotate { turns } => img = rotate(img, turns.rem_euclid(4)),
        Op::Flip { horizontal } => flip(&mut img, *horizontal),
        Op::ColorToAlpha { color, transparency, opacity } => color_to_alpha(&mut img, *color, *transparency, *opacity),
        Op::RemoveColor { color, tolerance, feather } => remove_color(&mut img, *color, *tolerance, *feather),
        Op::GaussianBlur { sigma } => {
            if *sigma > 0.05 {
                img = gaussian(&img, *sigma);
            }
        }
        Op::Unsharp { sigma, amount, threshold } => {
            if *sigma > 0.05 {
                let blur = gaussian(&img, *sigma);
                for (p, b) in img.data.chunks_exact_mut(4).zip(blur.data.chunks_exact(4)) {
                    for k in 0..3 {
                        let d = p[k] as f32 - b[k] as f32;
                        if d.abs() >= *threshold {
                            p[k] = (p[k] as f32 + amount * d).round().clamp(0.0, 255.0) as u8;
                        }
                    }
                }
            }
        }
        Op::Median { radius } => {
            if *radius > 0 {
                img = median(&img, (*radius).min(8));
            }
        }
    }
    Ok(img)
}

fn rotate(img: Image, turns: i32) -> Image {
    if turns == 0 {
        return img;
    }
    let (w, h) = (img.w as usize, img.h as usize);
    let (nw, nh) = if turns % 2 == 1 { (h, w) } else { (w, h) };
    let mut out = vec![0u8; img.data.len()];
    for y in 0..h {
        for x in 0..w {
            let (nx, ny) = match turns {
                1 => (h - 1 - y, x),
                2 => (w - 1 - x, h - 1 - y),
                _ => (y, w - 1 - x),
            };
            let s = (y * w + x) * 4;
            let d = (ny * nw + nx) * 4;
            out[d..d + 4].copy_from_slice(&img.data[s..s + 4]);
        }
    }
    Image { w: nw as u32, h: nh as u32, data: out }
}

fn flip(img: &mut Image, horizontal: bool) {
    let (w, h) = (img.w as usize, img.h as usize);
    if horizontal {
        for y in 0..h {
            let row = &mut img.data[y * w * 4..(y + 1) * w * 4];
            for x in 0..w / 2 {
                for k in 0..4 {
                    row.swap(x * 4 + k, (w - 1 - x) * 4 + k);
                }
            }
        }
    } else {
        for y in 0..h / 2 {
            let (a, b) = img.data.split_at_mut((h - 1 - y) * w * 4);
            a[y * w * 4..(y + 1) * w * 4].swap_with_slice(&mut b[..w * 4]);
        }
    }
}

/// Colour-to-alpha: find the smallest alpha such that the pixel is the
/// given colour blended over a foreground; thresholds remap that alpha.
fn color_to_alpha(img: &mut Image, color: [u8; 3], t_lo: f32, t_hi: f32) {
    let c = [color[0] as f32 / 255.0, color[1] as f32 / 255.0, color[2] as f32 / 255.0];
    let (lo, hi) = (t_lo.clamp(0.0, 1.0), t_hi.clamp(0.0, 1.0).max(t_lo + 1e-3));
    for px in img.data.chunks_exact_mut(4) {
        let p = [px[0] as f32 / 255.0, px[1] as f32 / 255.0, px[2] as f32 / 255.0];
        let mut a = 0f32;
        for k in 0..3 {
            let ak = if p[k] > c[k] {
                if c[k] < 1.0 { (p[k] - c[k]) / (1.0 - c[k]) } else { 0.0 }
            } else if p[k] < c[k] {
                if c[k] > 0.0 { (c[k] - p[k]) / c[k] } else { 0.0 }
            } else {
                0.0
            };
            a = a.max(ak);
        }
        let a2 = ((a - lo) / (hi - lo)).clamp(0.0, 1.0);
        if a2 <= 0.0 {
            px[3] = 0;
            continue;
        }
        for k in 0..3 {
            let v = (p[k] - c[k]) / a2 + c[k];
            px[k] = (v.clamp(0.0, 1.0) * 255.0).round() as u8;
        }
        px[3] = (px[3] as f32 * a2).round() as u8;
    }
}

fn remove_color(img: &mut Image, color: [u8; 3], tol: f32, feather: f32) {
    let c = [color[0] as f32, color[1] as f32, color[2] as f32];
    for px in img.data.chunks_exact_mut(4) {
        let d = (((px[0] as f32 - c[0]).powi(2) + (px[1] as f32 - c[1]).powi(2) + (px[2] as f32 - c[2]).powi(2)) / 3.0).sqrt();
        let a = if d <= tol {
            0.0
        } else if feather > 0.0 && d < tol + feather {
            (d - tol) / feather
        } else {
            1.0
        };
        px[3] = (px[3] as f32 * a).round() as u8;
    }
}

/// Separable Gaussian blur on premultiplied RGBA (no halos at transparent edges).
pub fn gaussian(img: &Image, sigma: f32) -> Image {
    let r = (sigma * 3.0).ceil() as i32;
    let k: Vec<f32> = (-r..=r).map(|i| (-(i * i) as f32 / (2.0 * sigma * sigma)).exp()).collect();
    let ks: f32 = k.iter().sum();
    let k: Vec<f32> = k.iter().map(|v| v / ks).collect();
    let (w, h) = (img.w as i32, img.h as i32);
    // premultiply into f32
    let mut a: Vec<f32> = Vec::with_capacity(img.data.len());
    for px in img.data.chunks_exact(4) {
        let al = px[3] as f32 / 255.0;
        a.extend_from_slice(&[px[0] as f32 * al, px[1] as f32 * al, px[2] as f32 * al, px[3] as f32]);
    }
    let mut tmp = vec![0f32; a.len()];
    for y in 0..h {
        for x in 0..w {
            let mut s = [0f32; 4];
            for (j, kv) in k.iter().enumerate() {
                let xx = (x + j as i32 - r).clamp(0, w - 1);
                let o = ((y * w + xx) * 4) as usize;
                for c in 0..4 {
                    s[c] += a[o + c] * kv;
                }
            }
            tmp[((y * w + x) * 4) as usize..][..4].copy_from_slice(&s);
        }
    }
    let mut out = vec![0u8; img.data.len()];
    for y in 0..h {
        for x in 0..w {
            let mut s = [0f32; 4];
            for (j, kv) in k.iter().enumerate() {
                let yy = (y + j as i32 - r).clamp(0, h - 1);
                let o = ((yy * w + x) * 4) as usize;
                for c in 0..4 {
                    s[c] += tmp[o + c] * kv;
                }
            }
            let o = ((y * w + x) * 4) as usize;
            let al = s[3] / 255.0;
            for c in 0..3 {
                out[o + c] = if al > 0.0 { (s[c] / al).round().clamp(0.0, 255.0) as u8 } else { 0 };
            }
            out[o + 3] = s[3].round().clamp(0.0, 255.0) as u8;
        }
    }
    Image { w: img.w, h: img.h, data: out }
}

/// Median filter per channel using a sliding 256-bin histogram (Huang).
fn median(img: &Image, r: u32) -> Image {
    let (w, h, r) = (img.w as i32, img.h as i32, r as i32);
    let mut out = img.data.clone();
    let n = ((2 * r + 1) * (2 * r + 1)) as u32;
    for c in 0..3 {
        for y in 0..h {
            let mut hist = [0u32; 256];
            for dy in -r..=r {
                for dx in -r..=r {
                    let yy = (y + dy).clamp(0, h - 1);
                    let xx = dx.clamp(0, w - 1);
                    hist[img.data[((yy * w + xx) * 4 + c) as usize] as usize] += 1;
                }
            }
            for x in 0..w {
                if x > 0 {
                    let xo = (x - r - 1).clamp(0, w - 1);
                    let xi = (x + r).clamp(0, w - 1);
                    for dy in -r..=r {
                        let yy = (y + dy).clamp(0, h - 1);
                        hist[img.data[((yy * w + xo) * 4 + c) as usize] as usize] -= 1;
                        hist[img.data[((yy * w + xi) * 4 + c) as usize] as usize] += 1;
                    }
                }
                let mut acc = 0;
                let mut m = 0;
                for (i, &v) in hist.iter().enumerate() {
                    acc += v;
                    if acc * 2 > n {
                        m = i;
                        break;
                    }
                }
                out[((y * w + x) * 4 + c) as usize] = m as u8;
            }
        }
    }
    Image { w: img.w, h: img.h, data: out }
}

/// Grey-world white balance: gains that make the image's average neutral.
pub fn white_balance_gains(rgba: &[u8]) -> [f32; 3] {
    let mut s = [0f64; 3];
    let mut n = 0f64;
    for px in rgba.chunks_exact(4) {
        if px[3] < 128 || px[..3].iter().any(|&v| v >= 250) {
            continue;
        }
        for k in 0..3 {
            s[k] += px[k] as f64;
        }
        n += 1.0;
    }
    if n == 0.0 {
        return [1.0; 3];
    }
    let m = [s[0] / n, s[1] / n, s[2] / n];
    let g = (m[0] + m[1] + m[2]) / 3.0;
    [(g / m[0].max(1.0)) as f32, (g / m[1].max(1.0)) as f32, (g / m[2].max(1.0)) as f32]
}

/// Luminance percentiles for auto-levels: `[black, white]` (0–255).
pub fn auto_levels(rgba: &[u8], clip: f32) -> [f32; 2] {
    let mut hist = [0u64; 256];
    let mut n = 0u64;
    for px in rgba.chunks_exact(4) {
        if px[3] == 0 {
            continue;
        }
        let l = (0.2126 * px[0] as f32 + 0.7152 * px[1] as f32 + 0.0722 * px[2] as f32).round() as usize;
        hist[l.min(255)] += 1;
        n += 1;
    }
    let pick = |frac: f32| {
        let target = (frac.clamp(0.0, 1.0) * n as f32) as u64;
        let mut acc = 0;
        for (i, &c) in hist.iter().enumerate() {
            acc += c;
            if acc > target {
                return i as f32;
            }
        }
        255.0
    };
    let b = pick(clip);
    let w = pick(1.0 - clip).max(b + 1.0);
    [b, w]
}

/// Bounding box of content that differs from the corner (background) colour.
pub fn trim_bounds(rgba: &[u8], w: u32, h: u32, tol: u8) -> [u32; 4] {
    let (w, h) = (w as usize, h as usize);
    if w == 0 || h == 0 {
        return [0, 0, w as u32, h as u32];
    }
    let bg = [rgba[0], rgba[1], rgba[2], rgba[3]];
    let differs = |i: usize| {
        let p = &rgba[i * 4..i * 4 + 4];
        if bg[3] < 16 {
            return p[3] > tol;
        }
        p.iter().zip(bg.iter()).take(3).any(|(a, b)| a.abs_diff(*b) > tol) || p[3].abs_diff(bg[3]) > tol
    };
    let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0usize, 0usize);
    for y in 0..h {
        for x in 0..w {
            if differs(y * w + x) {
                x0 = x0.min(x);
                y0 = y0.min(y);
                x1 = x1.max(x);
                y1 = y1.max(y);
            }
        }
    }
    if x0 > x1 {
        return [0, 0, w as u32, h as u32];
    }
    [x0 as u32, y0 as u32, (x1 - x0 + 1) as u32, (y1 - y0 + 1) as u32]
}

//! ICC colour management (moxcms): sRGB → CMYK through a printer profile.

use std::sync::Arc;

use moxcms::{ColorProfile, Layout, RenderingIntent, TransformExecutor, TransformOptions};

/// A loaded CMYK output profile.
#[derive(Clone)]
pub struct CmykProfile {
    pub icc: Arc<Vec<u8>>,
    pub description: String,
    profile: Arc<ColorProfile>,
}

pub type Transform = Arc<dyn TransformExecutor<u8> + Send + Sync>;

fn be32(b: &[u8], o: usize) -> Option<u32> {
    b.get(o..o + 4).map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

/// Read the profile description from a v2 `desc` or v4 `mluc` tag.
pub fn icc_description(icc: &[u8]) -> String {
    let n = be32(icc, 128).unwrap_or(0) as usize;
    for i in 0..n.min(100) {
        let e = 132 + 12 * i;
        if icc.get(e..e + 4) != Some(b"desc") {
            continue;
        }
        let (Some(off), Some(len)) = (be32(icc, e + 4), be32(icc, e + 8)) else { break };
        let Some(t) = icc.get(off as usize..(off + len) as usize) else { break };
        if t.starts_with(b"desc") {
            let count = be32(t, 8).unwrap_or(0) as usize;
            if let Some(s) = t.get(12..12 + count) {
                return String::from_utf8_lossy(s).trim_end_matches('\0').trim().to_string();
            }
        } else if t.starts_with(b"mluc") {
            let (Some(rec_len), Some(rec_off)) = (be32(t, 20), be32(t, 24)) else { break };
            if let Some(s) = t.get(rec_off as usize..(rec_off + rec_len) as usize) {
                let u: Vec<u16> = s.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
                return String::from_utf16_lossy(&u).trim_end_matches('\0').trim().to_string();
            }
        }
    }
    String::new()
}

impl CmykProfile {
    pub fn from_icc(bytes: Vec<u8>) -> Result<Self, String> {
        if bytes.len() < 132 {
            return Err("not an ICC profile (too short)".into());
        }
        if &bytes[16..20] != b"CMYK" {
            return Err(format!(
                "this ICC profile describes {} data, not CMYK",
                String::from_utf8_lossy(&bytes[16..20]).trim()
            ));
        }
        let profile = ColorProfile::new_from_slice(&bytes).map_err(|e| format!("invalid ICC profile: {e:?}"))?;
        // Must be able to convert *to* CMYK.
        let p = CmykProfile {
            description: icc_description(&bytes),
            icc: Arc::new(bytes),
            profile: Arc::new(profile),
        };
        p.transform("relative").map_err(|e| format!("profile cannot convert RGB → CMYK: {e}"))?;
        Ok(p)
    }

    pub fn is_output_class(&self) -> bool {
        self.icc.get(12..16) == Some(b"prtr")
    }

    /// sRGB (RGB8) → CMYK (4 × u8) transform. `intent`: perceptual | relative | saturation | absolute.
    pub fn transform(&self, intent: &str) -> Result<Transform, String> {
        let rendering_intent = match intent {
            "perceptual" => RenderingIntent::Perceptual,
            "saturation" => RenderingIntent::Saturation,
            "absolute" => RenderingIntent::AbsoluteColorimetric,
            _ => RenderingIntent::RelativeColorimetric,
        };
        let t = ColorProfile::new_srgb()
            .create_transform_8bit(
                Layout::Rgb,
                &self.profile,
                Layout::Rgba,
                TransformOptions { rendering_intent, ..Default::default() },
            )
            .map_err(|e| format!("{e:?}"))?;
        Ok(t)
    }

    /// CMYK (4 × u8) → sRGB (RGB8), for soft-proofing.
    pub fn to_srgb(&self) -> Result<Transform, String> {
        let t = self
            .profile
            .create_transform_8bit(Layout::Rgba, &ColorProfile::new_srgb(), Layout::Rgb, TransformOptions::default())
            .map_err(|e| format!("{e:?}"))?;
        Ok(t)
    }
}

/// Convert packed RGB8 to CMYK8, via ICC if available, else the naive formula.
pub fn rgb_to_cmyk(rgb: &[u8], t: Option<&Transform>) -> Result<Vec<u8>, String> {
    let mut out = vec![0u8; rgb.len() / 3 * 4];
    match t {
        Some(t) => t.transform(rgb, &mut out).map_err(|e| format!("{e:?}"))?,
        None => {
            for (p, o) in rgb.chunks_exact(3).zip(out.chunks_exact_mut(4)) {
                let r = p[0] as f32 / 255.0;
                let g = p[1] as f32 / 255.0;
                let b = p[2] as f32 / 255.0;
                let k = 1.0 - r.max(g).max(b);
                let (c, m, y) = if k >= 1.0 {
                    (0.0, 0.0, 0.0)
                } else {
                    ((1.0 - r - k) / (1.0 - k), (1.0 - g - k) / (1.0 - k), (1.0 - b - k) / (1.0 - k))
                };
                for (i, v) in [c, m, y, k].into_iter().enumerate() {
                    o[i] = (v * 255.0).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
    Ok(out)
}

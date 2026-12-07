//! Minimal streaming baseline-TIFF writer (little-endian, chunky, 8-bit,
//! strips). Written here because strip-wise writing in the `tiff` crate does
//! not apply compression. Strips are compressed one at a time, so memory use
//! stays at one strip plus the compressed output.

use std::io::Write;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Compression {
    None,
    Lzw,
    Deflate,
    PackBits,
}

impl Compression {
    pub fn parse(s: &str) -> Result<Self, String> {
        Ok(match s {
            "none" => Self::None,
            "lzw" => Self::Lzw,
            "deflate" => Self::Deflate,
            "packbits" => Self::PackBits,
            o => return Err(format!("unknown TIFF compression {o}")),
        })
    }
    fn code(self) -> u16 {
        match self {
            Self::None => 1,
            Self::Lzw => 5,
            Self::Deflate => 8,
            Self::PackBits => 32773,
        }
    }
    fn predictor(self) -> bool {
        matches!(self, Self::Lzw | Self::Deflate)
    }
}

/// Photometric interpretation of the samples.
#[derive(Clone, Copy)]
pub enum Kind {
    Gray,
    Rgb,
    Rgba,
    Cmyk,
}

impl Kind {
    pub fn samples(self) -> usize {
        match self {
            Kind::Gray => 1,
            Kind::Rgb => 3,
            Kind::Rgba | Kind::Cmyk => 4,
        }
    }
}

pub struct Writer<'a> {
    out: Vec<u8>,
    w: u32,
    h: u32,
    kind: Kind,
    comp: Compression,
    rows_per_strip: u32,
    dpi: f32,
    icc: Option<&'a [u8]>,
    offsets: Vec<u32>,
    counts: Vec<u32>,
    rows_written: u32,
}

fn packbits(src: &[u8], out: &mut Vec<u8>) {
    let mut i = 0;
    while i < src.len() {
        // run length at i
        let mut run = 1;
        while i + run < src.len() && run < 128 && src[i + run] == src[i] {
            run += 1;
        }
        if run >= 3 {
            out.push((1i16 - run as i16) as i8 as u8);
            out.push(src[i]);
            i += run;
            continue;
        }
        // literal stretch until a run of 3 starts
        let start = i;
        while i < src.len() && i - start < 128 {
            if i + 2 < src.len() && src[i] == src[i + 1] && src[i] == src[i + 2] {
                break;
            }
            i += 1;
        }
        out.push((i - start - 1) as u8);
        out.extend_from_slice(&src[start..i]);
    }
}

impl<'a> Writer<'a> {
    pub fn new(w: u32, h: u32, kind: Kind, comp: Compression, rows_per_strip: u32, dpi: f32, icc: Option<&'a [u8]>) -> Self {
        let mut out = Vec::with_capacity(1 << 20);
        out.extend_from_slice(b"II*\0");
        out.extend_from_slice(&0u32.to_le_bytes()); // IFD offset, patched in finish()
        Writer { out, w, h, kind, comp, rows_per_strip: rows_per_strip.max(1), dpi, icc, offsets: vec![], counts: vec![], rows_written: 0 }
    }

    /// Append one strip of `rows` rows of samples.
    pub fn write_strip(&mut self, data: &[u8]) -> Result<(), String> {
        let row = self.w as usize * self.kind.samples();
        if data.len() % row != 0 {
            return Err("TIFF strip is not a whole number of rows".into());
        }
        let rows = (data.len() / row) as u32;
        if rows == 0 || self.rows_written + rows > self.h || (rows != self.rows_per_strip && self.rows_written + rows != self.h) {
            return Err("TIFF strip has the wrong number of rows".into());
        }
        let mut pred;
        let src: &[u8] = if self.comp.predictor() {
            pred = data.to_vec();
            let s = self.kind.samples();
            for r in pred.chunks_exact_mut(row) {
                for i in (s..r.len()).rev() {
                    r[i] = r[i].wrapping_sub(r[i - s]);
                }
            }
            &pred
        } else {
            pred = Vec::new();
            let _ = &pred;
            data
        };
        if self.out.len() % 2 == 1 {
            self.out.push(0);
        }
        let start = self.out.len();
        match self.comp {
            Compression::None => self.out.extend_from_slice(src),
            Compression::PackBits => {
                for r in src.chunks_exact(row) {
                    packbits(r, &mut self.out);
                }
            }
            Compression::Deflate => {
                let mut z = flate2::write::ZlibEncoder::new(&mut self.out, flate2::Compression::new(6));
                z.write_all(src).map_err(|e| e.to_string())?;
                z.finish().map_err(|e| e.to_string())?;
            }
            Compression::Lzw => {
                let mut enc = weezl::encode::Encoder::with_tiff_size_switch(weezl::BitOrder::Msb, 8);
                let r = enc.into_vec(&mut self.out).encode_all(src);
                r.status.map_err(|e| format!("LZW: {e}"))?;
            }
        }
        if self.out.len() > u32::MAX as usize - (1 << 20) {
            return Err("TIFF output exceeds 4 GB".into());
        }
        self.offsets.push(start as u32);
        self.counts.push((self.out.len() - start) as u32);
        self.rows_written += rows;
        Ok(())
    }

    pub fn finish(mut self) -> Result<Vec<u8>, String> {
        if self.rows_written != self.h {
            return Err("TIFF image incomplete".into());
        }
        let s = self.kind.samples() as u16;
        // (tag, type, count, payload bytes)
        let mut tags: Vec<(u16, u16, u32, Vec<u8>)> = Vec::new();
        let short = |v: &[u16]| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>();
        let long = |v: &[u32]| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>();
        let res = {
            let mut b = ((self.dpi * 100.0).round() as u32).to_le_bytes().to_vec();
            b.extend_from_slice(&100u32.to_le_bytes());
            b
        };
        tags.push((256, 4, 1, long(&[self.w])));
        tags.push((257, 4, 1, long(&[self.h])));
        tags.push((258, 3, s as u32, short(&vec![8; s as usize])));
        tags.push((259, 3, 1, short(&[self.comp.code()])));
        let photometric = match self.kind {
            Kind::Gray => 1,
            Kind::Rgb | Kind::Rgba => 2,
            Kind::Cmyk => 5,
        };
        tags.push((262, 3, 1, short(&[photometric])));
        tags.push((273, 4, self.offsets.len() as u32, long(&self.offsets)));
        tags.push((277, 3, 1, short(&[s])));
        tags.push((278, 4, 1, long(&[self.rows_per_strip.min(self.h)])));
        tags.push((279, 4, self.counts.len() as u32, long(&self.counts)));
        tags.push((282, 5, 1, res.clone()));
        tags.push((283, 5, 1, res));
        tags.push((284, 3, 1, short(&[1])));
        tags.push((296, 3, 1, short(&[2])));
        let mut sw = b"Pub-Figurine".to_vec();
        sw.push(0);
        tags.push((305, 2, sw.len() as u32, sw));
        if self.comp.predictor() {
            tags.push((317, 3, 1, short(&[2])));
        }
        if let Kind::Rgba = self.kind {
            tags.push((338, 3, 1, short(&[2]))); // unassociated alpha
        }
        if let Some(icc) = self.icc {
            tags.push((34675, 7, icc.len() as u32, icc.to_vec()));
        }
        // Out-of-line values first, then the IFD.
        let mut entries = Vec::with_capacity(tags.len());
        for (tag, ty, count, data) in tags {
            if data.len() <= 4 {
                let mut v = data;
                v.resize(4, 0);
                entries.push((tag, ty, count, v));
            } else {
                if self.out.len() % 2 == 1 {
                    self.out.push(0);
                }
                let off = self.out.len() as u32;
                self.out.extend_from_slice(&data);
                entries.push((tag, ty, count, off.to_le_bytes().to_vec()));
            }
        }
        if self.out.len() % 2 == 1 {
            self.out.push(0);
        }
        let ifd = self.out.len() as u32;
        self.out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
        for (tag, ty, count, v) in entries {
            self.out.extend_from_slice(&tag.to_le_bytes());
            self.out.extend_from_slice(&ty.to_le_bytes());
            self.out.extend_from_slice(&count.to_le_bytes());
            self.out.extend_from_slice(&v);
        }
        self.out.extend_from_slice(&0u32.to_le_bytes());
        self.out[4..8].copy_from_slice(&ifd.to_le_bytes());
        Ok(self.out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unpackbits(mut s: &[u8]) -> Vec<u8> {
        let mut o = vec![];
        while let [n, rest @ ..] = s {
            let n = *n as i8;
            if n >= 0 {
                let k = n as usize + 1;
                o.extend_from_slice(&rest[..k]);
                s = &rest[k..];
            } else if n != -128 {
                o.extend(std::iter::repeat(rest[0]).take((1 - n as isize) as usize));
                s = &rest[1..];
            } else {
                s = rest;
            }
        }
        o
    }

    #[test]
    fn packbits_roundtrip() {
        let mut data = vec![1u8, 2, 3, 3, 3, 3, 4];
        data.extend(std::iter::repeat(9).take(300));
        data.extend((0..=255u8).cycle().take(400));
        let mut out = vec![];
        packbits(&data, &mut out);
        assert_eq!(unpackbits(&out), data);
    }
}

//! Decompression for tiles of pyramidal TIFFs (LZW, Deflate, PackBits) and
//! chunks of OME-Zarr arrays (Blosc, Zstandard, LZ4, zlib, gzip). A separate
//! WASM module that only downloads when someone opens a slide or a Zarr.
//!
//! Blosc 1 frames are parsed from the format description in the c-blosc
//! README_HEADER; the inner codecs come from MIT crates.

use std::io::Read;
use wasm_bindgen::prelude::*;

type R<T> = Result<T, String>;

fn zstd(src: &[u8]) -> R<Vec<u8>> {
    let mut out = Vec::new();
    let mut d = ruzstd::decoding::StreamingDecoder::new(src).map_err(|e| format!("zstd: {e}"))?;
    d.read_to_end(&mut out).map_err(|e| format!("zstd: {e}"))?;
    Ok(out)
}

fn zlib(src: &[u8]) -> R<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::ZlibDecoder::new(src).read_to_end(&mut out).map_err(|e| format!("zlib: {e}"))?;
    Ok(out)
}

fn gzip(src: &[u8]) -> R<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::MultiGzDecoder::new(src).read_to_end(&mut out).map_err(|e| format!("gzip: {e}"))?;
    Ok(out)
}

fn raw_deflate(src: &[u8]) -> R<Vec<u8>> {
    let mut out = Vec::new();
    flate2::read::DeflateDecoder::new(src).read_to_end(&mut out).map_err(|e| format!("deflate: {e}"))?;
    Ok(out)
}

/// TIFF LZW (MSB-first codes, with the early code-size switch TIFF writers use).
fn tiff_lzw(src: &[u8]) -> R<Vec<u8>> {
    let mut d = weezl::decode::Decoder::with_tiff_size_switch(weezl::BitOrder::Msb, 8);
    let mut out = Vec::new();
    let r = d.into_stream(&mut out).decode_all(src);
    // Many writers omit the end-of-information code; keep what was decoded.
    match r.status {
        Ok(_) => Ok(out),
        Err(e) if !out.is_empty() => {
            let _ = e;
            Ok(out)
        }
        Err(e) => Err(format!("lzw: {e}")),
    }
}

fn packbits(src: &[u8], expected: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(expected);
    let mut i = 0;
    while i < src.len() && out.len() < expected.max(1) * 2 {
        let n = src[i] as i8;
        i += 1;
        if n >= 0 {
            let k = n as usize + 1;
            out.extend_from_slice(&src[i..(i + k).min(src.len())]);
            i += k;
        } else if n != -128 {
            if i < src.len() {
                out.extend(std::iter::repeat(src[i]).take(1 - n as isize as usize));
            }
            i += 1;
        }
    }
    out
}

/// numcodecs LZ4: 4-byte little-endian size, then one LZ4 block.
fn lz4_framed(src: &[u8]) -> R<Vec<u8>> {
    if src.len() < 4 {
        return Err("lz4: truncated".into());
    }
    let n = u32::from_le_bytes([src[0], src[1], src[2], src[3]]) as usize;
    lz4_flex::block::decompress(&src[4..], n).map_err(|e| format!("lz4: {e}"))
}

// ---------- Blosc 1 ----------

const DOSHUFFLE: u8 = 0x1;
const MEMCPYED: u8 = 0x2;
const DOBITSHUFFLE: u8 = 0x4;
const DONT_SPLIT: u8 = 0x10;

fn le32(b: &[u8], at: usize) -> R<usize> {
    b.get(at..at + 4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]) as usize).ok_or_else(|| "blosc: truncated".to_string())
}

/// Undo byte shuffling: byte j of element i was stored at j * n + i.
fn unshuffle(ts: usize, src: &[u8]) -> Vec<u8> {
    let n = src.len() / ts;
    let mut out = vec![0u8; src.len()];
    for j in 0..ts {
        let row = &src[j * n..(j + 1) * n];
        for (i, &b) in row.iter().enumerate() {
            out[i * ts + j] = b;
        }
    }
    out[n * ts..].copy_from_slice(&src[n * ts..]);
    out
}

/// Undo bit shuffling: bit b (byte b / 8, bit b % 8) of every element is stored
/// as one row of n bits, least significant bit first.
fn bitunshuffle(ts: usize, src: &[u8]) -> Vec<u8> {
    let mut out = src.to_vec();
    // Blocks whose element count is not a multiple of 8 are stored unshuffled.
    if src.len() % (8 * ts) != 0 {
        return out;
    }
    let n = src.len() / ts;
    let nbits = ts * 8;
    for v in out[..n * ts].iter_mut() {
        *v = 0;
    }
    for b in 0..nbits {
        let row = &src[b * n / 8..(b + 1) * n / 8];
        for i in 0..n {
            if row[i / 8] >> (i % 8) & 1 == 1 {
                out[i * ts + b / 8] |= 1 << (b % 8);
            }
        }
    }
    out
}

fn blosc_inner(code: u8, src: &[u8], n: usize) -> R<Vec<u8>> {
    let v = match code {
        1 => lz4_flex::block::decompress(src, n).map_err(|e| format!("blosc lz4: {e}"))?,
        3 => zlib(src)?,
        4 => zstd(src)?,
        0 => return Err("Blosc with the BloscLZ compressor is not supported; re-save the Zarr with lz4 or zstd".into()),
        2 => return Err("Blosc with the Snappy compressor is not supported".into()),
        c => return Err(format!("unknown Blosc compressor {c}")),
    };
    if v.len() != n {
        return Err(format!("blosc: block decoded to {} bytes, expected {n}", v.len()));
    }
    Ok(v)
}

pub fn blosc(src: &[u8]) -> R<Vec<u8>> {
    if src.len() < 16 {
        return Err("blosc: truncated header".into());
    }
    let flags = src[2];
    let ts = (src[3] as usize).max(1);
    let nbytes = le32(src, 4)?;
    let blocksize = le32(src, 8)?;
    let cbytes = le32(src, 12)?;
    if cbytes > src.len() {
        return Err("blosc: truncated".into());
    }
    if flags & MEMCPYED != 0 {
        return src.get(16..16 + nbytes).map(|s| s.to_vec()).ok_or_else(|| "blosc: truncated".into());
    }
    if blocksize == 0 {
        return Ok(Vec::new());
    }
    let code = (flags >> 5) & 0x7;
    let nblocks = nbytes.div_ceil(blocksize);
    let mut out = Vec::with_capacity(nbytes);
    for k in 0..nblocks {
        let start = le32(src, 16 + 4 * k)?;
        let bsize = if k == nblocks - 1 && nbytes % blocksize != 0 { nbytes % blocksize } else { blocksize };
        // The writer records in the header whether blocks were split into one stream per byte of the type.
        let split = flags & DONT_SPLIT == 0 && ts <= 16 && blocksize / ts >= 128 && k < nbytes / blocksize;
        let nsplits = if split { ts } else { 1 };
        let neblock = bsize / nsplits;
        let mut block = Vec::with_capacity(bsize);
        let mut at = start;
        for _ in 0..nsplits {
            let cb = le32(src, at)?;
            at += 4;
            let chunk = src.get(at..at + cb).ok_or("blosc: truncated stream")?;
            if cb == neblock {
                block.extend_from_slice(chunk);
            } else {
                block.extend(blosc_inner(code, chunk, neblock)?);
            }
            at += cb;
        }
        if flags & DOSHUFFLE != 0 && ts > 1 {
            block = unshuffle(ts, &block);
        } else if flags & DOBITSHUFFLE != 0 {
            block = bitunshuffle(ts, &block);
        }
        out.extend(block);
    }
    Ok(out)
}

/// Decode one tile / chunk. `codec`: blosc, zstd, lz4, zlib, gzip, deflate, lzw, packbits, raw.
pub fn decode_core(codec: &str, src: &[u8], expected: usize) -> R<Vec<u8>> {
    match codec {
        "blosc" => blosc(src),
        "zstd" => zstd(src),
        "lz4" => lz4_framed(src),
        "zlib" => zlib(src),
        "gzip" => gzip(src),
        // TIFF "Deflate" is a zlib stream; fall back to raw deflate for odd writers.
        "deflate" => zlib(src).or_else(|_| raw_deflate(src)),
        "lzw" => tiff_lzw(src),
        "packbits" => Ok(packbits(src, expected)),
        "raw" | "" => Ok(src.to_vec()),
        c => Err(format!("unsupported compression: {c}")),
    }
}

#[wasm_bindgen]
pub fn decode(codec: &str, src: &[u8], expected: u32) -> Result<Vec<u8>, JsValue> {
    decode_core(codec, src, expected as usize).map_err(|e| JsValue::from_str(&e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shuffles_roundtrip() {
        // 3 u16 elements + 1 odd byte.
        let data = [1u8, 2, 3, 4, 5, 6, 7];
        let shuffled = [1u8, 3, 5, 2, 4, 6, 7];
        assert_eq!(unshuffle(2, &shuffled), data);
        // Bitshuffle of 8 single-byte elements: element i bit b -> row b, bit i.
        let el: Vec<u8> = (0..8).map(|i| 1u8 << i).collect();
        let mut rows = vec![0u8; 8];
        for (i, v) in el.iter().enumerate() {
            for b in 0..8 {
                if v >> b & 1 == 1 {
                    rows[b] |= 1 << i;
                }
            }
        }
        assert_eq!(bitunshuffle(1, &rows), el);
    }

    #[test]
    fn simple_codecs() {
        assert_eq!(packbits(&[0xFE, 0xAA, 0x02, 1, 2, 3], 6), vec![0xAA, 0xAA, 0xAA, 1, 2, 3]);
        let lz = lz4_flex::block::compress(b"hello hello hello hello");
        let mut framed = (23u32).to_le_bytes().to_vec();
        framed.extend(lz);
        assert_eq!(decode_core("lz4", &framed, 0).unwrap(), b"hello hello hello hello");
        // A memcpyed Blosc frame.
        let mut f = vec![2u8, 1, MEMCPYED, 1];
        for v in [3u32, 3, 19] {
            f.extend(v.to_le_bytes());
        }
        f.extend(b"abc");
        assert_eq!(blosc(&f).unwrap(), b"abc");
        assert!(decode_core("jpeg2000", &[], 0).is_err());
    }

    /// Frames written by numcodecs (the reference implementation): <name>.bin decodes to <name>.raw.
    /// tests/fixtures is checked in; CODEC_FIXTURES=dir runs a larger local set.
    #[test]
    fn numcodecs_fixtures() {
        let dir = std::env::var("CODEC_FIXTURES").unwrap_or_else(|_| concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures").into());
        let mut n = 0;
        let mut bad = vec![];
        for e in std::fs::read_dir(&dir).unwrap() {
            let p = e.unwrap().path();
            if p.extension().and_then(|x| x.to_str()) != Some("bin") {
                continue;
            }
            let stem = p.file_stem().unwrap().to_str().unwrap().to_string();
            let codec = stem.split('-').next().unwrap();
            let want = std::fs::read(p.with_extension("raw")).unwrap();
            match decode_core(codec, &std::fs::read(&p).unwrap(), want.len()) {
                Ok(got) if got == want => n += 1,
                Ok(got) => bad.push(format!("{stem}: mismatch ({} vs {} bytes)", got.len(), want.len())),
                Err(e) => bad.push(format!("{stem}: {e}")),
            }
        }
        bad.sort();
        assert!(bad.is_empty(), "{n} ok, {} failed:\n{}", bad.len(), bad.join("\n"));
        eprintln!("{n} fixtures ok");
    }
}

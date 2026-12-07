# Pub-Figurine — Decisions (2026-12-07)

| Topic | Decision |
|---|---|
| Licence | **MIT OR Apache-2.0** (dual). Code may be borrowed from MIT/Apache references (with notices); GPL/AGPL/unlicensed repos are ideas only. |
| Architecture | **Rust → WASM engine** (document model, rendering, all exports: krilla PDF/PDF-X/CMYK, resvg PNG/TIFF, moxcms colour) + **TypeScript web UI** drawing an SVG scene. Fully client-side. |
| UI framework | **Svelte 5 + Vite**. |
| Hosting / testing | Repo https://github.com/ZetaOne/Pub-Figurine; build & deploy via GitHub Actions to GitHub Pages; verify against the online version. |
| Work start | User asked to begin implementation at **11:02 PM IST, 2026-12-07**. |

## MVP scope (all four selected)
1. **Layout core** — mm canvas, journal presets, grid w/ gutters & merged cells, snap/align, auto A/B/C labels, text.
2. **Images + scale bars** — PNG/JPEG/TIFF panels, non-destructive crop, calibrated scale bars, effective-DPI warning.
3. **Export + project file** — WASM export to PDF (embedded fonts), SVG, PNG, TIFF at chosen DPI, RGB/CMYK; `.zip` project file; IndexedDB autosave.
4. **Microscopy channels** — multichannel/16-bit TIFF, per-channel LUT & display range, split+merge, insets.

## Round 2 (2026-12-07)

GIMP and Inkscape are cloned (read-only) in `reference-repos/` as references. Both are GPL, so we take ideas only and reimplement everything in Rust/TS.

| Topic | Decision |
|---|---|
| CMYK | Real ICC-based conversion (moxcms). Users can upload any `.icc` (journal/printer profile), which is remembered. A permissively licensed generic CMYK profile is bundled as the default; if none can be found, the simple conversion stays as a clearly labelled fallback. ICC embedded in CMYK TIFFs. |
| PDF/X | **PDF/X-4 post-processor** in Rust: krilla PDF (ICC-based colour) + OutputIntent (CMYK ICC), TrimBox, PDF/X keys & XMP. Labelled best-effort until verified with veraPDF/Acrobat. |
| Image tools | Colour → transparency (Color-to-Alpha, select-by-colour with tolerance); adjustments (levels, curves, brightness/contrast, white balance, grayscale, invert, threshold, rotate/flip); filters (Gaussian blur, unsharp mask, median denoise, auto-crop margins). Non-destructive, recorded per panel, in WASM. |
| Scripting | **Python via Pyodide** (in a Web Worker, loaded on demand) with a figure API, plus extras it enables (scikit-image processing, matplotlib → vector SVG panels, CSV data). |
| Also | Sub/superscript text, rotating panels, large-export memory fix (strip rendering), timing pass on large multichannel images. |

### Round 2 implementation notes

- **Default CMYK profiles:** colord's FOGRA39L, FOGRA29L, GRACoL TR006 and SWOP TR005 profiles (CC0; CGATS/NPES source data credited in `web/public/icc/README.txt`). They are fetched only when CMYK or PDF/X is used.
- **TIFF writer:** the `tiff` crate's strip-wise API (`write_strip`) silently skips compression, which produced corrupt LZW/ZIP files. Pub-Figurine now uses its own small streaming baseline-TIFF writer (`engine/src/tiffw.rs`: strips, LZW via weezl, Deflate via flate2, PackBits, horizontal predictor, ICC tag). A round-trip test covers every mode × compression. The `tiff` crate is still used for *reading* microscopy files.
- **Pyodide:** version 314.0.8 from jsDelivr, loaded on demand in a worker. Nothing about the user is sent; only the Pyodide runtime and packages are downloaded.
- **Logo:** an original porcelain-style figurine (not a reproduction of any trademarked figurine design) in the centre of the three-panel mark.

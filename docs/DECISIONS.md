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

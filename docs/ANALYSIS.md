# Pub-Figurine — Analysis of existing figure tools (2026-12-07)

21 repos cloned to `reference-repos/` (not committed) and read (not run).

## Licences — what we may reuse code from
| Licence | Repos | Code reuse in an MIT/Apache project |
|---|---|---|
| MIT | JustFig, FigureLab, ForThePlot, polish-sci-figures, figurefirst, svg_utils, Group_Figure_Composer | Yes (keep notice) |
| Apache-2.0 | FigureIDE, BioCraft, superbench, BenchFig, QuickFigures | Yes (keep notice/NOTICE) |
| GPL-3 / AGPL-3 | omero-figure, Tavotto, ScieFig, pylustrator, Figure_Studio_app | **Ideas only** |
| None | web_figure_editor, FigureComposer (closed exe), figure-composer, figurej | **Ideas only** |

## Key findings
- **No browser tool does publication-grade export fully client-side.** Vector PDF with embedded fonts needs a server (ForThePlot, omero-figure, Cathyhjj) or the print dialog (BenchFig, Figure_Studio); JustFig's jsPDF+svg2pdf is the best JS attempt.
- **No browser tool does CMYK, PDF/X, or EPS.** Only FigureIDE (Rust desktop/egui, krilla + moxcms) does — and its crates compile to wasm32.
- **WASM is barely used**: FigureIDE (whole egui app), Tavotto (path-boolean kernel), superbench (PDFium for import), polish-sci (Pyodide prototype, hundreds of MB).
- Best JS reference architecture: **JustFig** (React/TS, own SVG renderer, content-hashed deterministic `.jfig` JSON, IndexedDB autosave, journal presets, golden-image tests, MIT).
- Best domain reference: **QuickFigures / FigureJ / omero-figure** (microscopy channels, LUTs, insets, scale bars, provenance).

## Ranked must-have features (from all tools)
1. Physical-units canvas (mm/pt) with DPI separate; journal presets (Nature 89/120/183 mm, Cell 85/114/174 mm, Science, PNAS, eLife…, max height).
2. Grid layout with merged cells + gutters, plus free placement; snap, align/distribute; align inner plot frames.
3. Auto panel labels (A/a/1/I, (a)), anchored to panel, auto re-letter by reading order.
4. Non-destructive image panels (crop/rotate/resample from original), effective-DPI warning.
5. Calibrated scale bars (from metadata or µm/px), synced across panels.
6. Multichannel microscopy: split + merge, per-channel LUT & display range, matched across images, 16-bit TIFF.
7. Insets/zoom panels linked to ROI box.
8. Global style sync (font, min size, line width, palette).
9. Vector passthrough: SVG/PDF import stays vector; export vector PDF/SVG/EPS with embedded or outlined fonts.
10. Raster export TIFF (LZW/Deflate) & PNG at 300/600/1200 dpi, DPI metadata; RGB/CMYK/grey.
11. Self-contained versioned project file: zip of JSON + content-hashed original assets; IndexedDB autosave; undo/redo.
12. Preflight: min font pt at final size, min image DPI, column width, colour-blind preview — with one-click fixes.
13. Provenance log per panel (source, channel, crop, display range) → methods text.
14. Text (sub/sup, Greek), arrows attached to objects, shapes, legends.
15. Templates / lab style presets.
16. Blot/gel mode (lane labels, +/- rows, MW markers).
17. Licence/attribution report for icons.

## Ideas worth stealing
- Effective-DPI + min-font-size preflight with one-click fixes (Cathyhjj, ForThePlot, Tavotto, BenchFig).
- Hashed asset store; source-file "stale" detection + relink keeping crop (loveyou5405, Cathyhjj).
- Declarative export catalogue (format × scope × renderer) (superbench).
- Command registry: every action is a command → UI, CLI, and automation share one engine (FigureIDE).
- Tiled export for huge rasters (JustFig). Golden-image tests (JustFig).
- Journal profile JSON shared by engine and UI (Tavotto, ScieFig).

## Candidate WASM engine crates (pure Rust, wasm32-OK)
`usvg`/`resvg` + `tiny-skia` (SVG raster), `krilla` + `subsetter` (PDF, PDF/X, CMYK, font subsetting), `svg2pdf`/`pdf-writer` (simpler PDF), `moxcms` (ICC/CMYK), `tiff`, `png`, `image`, `jpeg-encoder`, `zune-jpeg`, `hayro` (PDF import/render), `skrifa`/`harfrust` (fonts), `kurbo` (geometry), `linesweeper` (booleans), `flate2`, `zip`, `serde_json`. Load fonts from bytes (no `system-fonts` in browser).

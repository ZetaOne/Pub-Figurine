# Pub-Figurine

**Build publication figures in your browser.** Arrange images and plots into multi-panel figures sized for your journal, then export print-ready **PDF, TIFF, PNG and SVG** at any resolution. Everything runs locally: a Rust → WebAssembly engine writes the files, so your images are never uploaded.

**▶ Open the app: https://zetaone.github.io/Pub-Figurine/**

## Features

- **Journal-sized pages:** presets for Nature, Science, Cell Press, PNAS, PLOS, Elsevier, ACS, IEEE and Frontiers, plus A4/Letter, slides and posters. All geometry is in mm and type is in pt.
- **Layout:** panel grids with gutters and merged cells, snapping and guides, align/distribute/match size, and arrange in reading order.
- **Automatic panel labels:** a/A/(a)/A./1/i/I, in reading order, placed inside or outside the panel, with per-panel overrides.
- **Images:** PNG, JPEG, WebP, GIF, BMP, TIFF and SVG.
  - SVG plots, for example from matplotlib, ggplot2 or Prism, **stay vector** in PDF.
  - Crops are non-destructive: pan and zoom, or edit numbers.
  - The editor shows an effective-DPI warning when an image is too low-resolution for its size.
- **Microscopy:** 8/16-bit, multi-page and multichannel TIFF, including ImageJ hyperstacks and OME-TIFF.
  - Per-channel LUT colour, display range, gamma and histogram, with Z/T selection.
  - Split channels plus merge in one click, and copy display ranges across panels.
  - Zoom insets with a linked region box.
  - **Calibrated scale bars** read from the file metadata (or entered by hand).
- **Export (WebAssembly):**
  - **PDF:** vector, with fonts embedded and subset or converted to outlines. Optional PDF/A-2b.
  - **TIFF:** RGB, CMYK or grayscale, with LZW, ZIP, PackBits or no compression, and DPI tags.
  - **PNG:** RGB, grayscale or transparent, with DPI written into the file.
  - **SVG:** editable, or with text outlined.
  - Any resolution from 72 to 2400 dpi.
- **Preflight:** checks minimum font size, image resolution, page height, items off the page, uncalibrated scale bars, and red/green merges.
- **Projects:** a `.pubfig` file is a ZIP of plain JSON plus your untouched originals, named by SHA-256. Work is also autosaved in the browser (IndexedDB), with full undo/redo.

## Architecture

```
web/      Svelte 5 + TypeScript UI. One render path draws the page as SVG in mm,
          used for both the on-screen editor and every export.
engine/   Rust crate compiled to wasm32 (wasm-bindgen):
            krilla + krilla-svg → PDF / PDF/A with font subsetting
            resvg / tiny-skia   → rasterisation
            tiff, png           → encoders with DPI metadata, CMYK, compression
            tiff                → decoding scientific TIFFs; channel compositing
```

The export runs in a Web Worker, so the page stays responsive.

## Development

Requirements: Rust (stable) with the `wasm32-unknown-unknown` target, `wasm-bindgen-cli` 0.2.130, and Node 22+.

```sh
cd engine && cargo test --release          # engine tests
cd web && npm install && npm run wasm      # build engine → web/src/pkg
npm run dev                                # http://localhost:5173/Pub-Figurine/
npm run check && npm test && npm run build
```

Every push to `main` is built, tested and deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Licence

Dual-licensed under **MIT OR Apache-2.0**, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.

The bundled fonts (Arimo, Tinos, Cousine) are under the SIL Open Font License; see `web/public/fonts/OFL-*.txt`.

Design research and prior art are summarised in `docs/ANALYSIS.md`. No code from GPL, AGPL or unlicensed projects was used.

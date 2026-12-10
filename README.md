# Pub-Figurine

**Publication figures in your browser. Nothing leaves your local computer.**

Arrange microscopy images and plots into multi-panel figures sized for your journal, then export print-ready **PDF, TIFF, PNG and SVG** at any resolution. A Rust → WebAssembly engine does the heavy work on your machine, so your images are never uploaded.

**▶ Open the app: https://zetaone.github.io/Pub-Figurine/** (no install, no account)

![Tour: templates, example images, Google Fonts and export](docs/media/tour.gif)

## Contents

- [Quick start](#quick-start)
- [Linked folder: figures that follow your analysis](#linked-folder-figures-that-follow-your-analysis)
- [Features](#features)
- [Browser support](#browser-support)
- [Privacy](#privacy)
- [Development](#development)
- [Licence](#licence)

## Quick start

1. Open the app and pick a **template** (38 of them, in six categories), or a **blank figure** at a journal size.
2. Drop images onto the panels. Use PNG, JPEG, TIFF (including 16-bit multichannel stacks) or SVG plots from matplotlib, ggplot2 or Prism.
3. Adjust the labels, scale bars, crops and fonts. **Preflight** flags small text, low-resolution images and red/green merges.
4. Click **Export**: vector PDF (or EPS) for the journal, CMYK TIFF for print, PNG or SVG for slides.

Work is autosaved in the browser. **Save** writes a `.pubfig` file that you can reopen anywhere.

## Linked folder: figures that follow your analysis

Link a folder on your computer, such as the one your Python or R scripts save plots to. Once its files are placed in a figure, the figure follows them:

- **Same file:** when a script overwrites `fig3/c.svg`, panel c updates within about 2 seconds.
- **Newer version:** when `b_v2.svg` (or `b-v3.svg`, `b v4.svg`) appears next to `b.svg`, the panel switches to the highest version.
- **Panel letters:** **Fill panels by letter** puts `a.png`, `panel_b.tif`, `fig1c.svg`, `(d).jpg` … into panels (a), (b), (c), (d). New files keep filling empty panels after that.
- **Channel grid:** for a folder of microscope channels (`Field01_DAPI.tif`, Fiji `C1-…`, MetaMorph `…_w1DAPI…`, `…_ch2…`, `…_488…`), **Make channel grid** builds one row per field of view and one column per channel, plus a colour merge. Each channel gets the same display range in every row. Channel and field names become headers, and you choose which channels go into the merge and their colours. When a channel file changes, its merge is rebuilt.

![Linked folder: fill panels by letter, then live updates when files change](docs/media/linked-folder.gif)

How it behaves:

- **Updates keep your layout.** The panel keeps its size, label, scale bar and adjustments. The crop moves to the same region of the new image, trimmed to the panel's shape.
- **Every update can be undone.** Each one is a single undo step: press Ctrl+Z to go back.
- **Placing files from the folder.** Open the **Folder** tab and browse the tree, which has thumbnails and a filter. Click a file to fill the next empty panel, or the selected panel. You can also drag a file onto any panel.
- **Linked panels are marked.** They show a link icon in **Layers**. The Inspector shows the file a panel follows, with an **Unlink** button.
- **The folder is remembered per figure.** When you reopen the figure it reconnects; if the browser asks, one click on **Reconnect** grants access again. `.pubfig` files still embed every image, so they open without the folder.
- **Access is read-only.** The app only reads the folder and never writes to it.

## Features

### Pages and templates

- **Journal sizes:** Nature, Science, Cell Press, PNAS, PLOS, Elsevier, ACS, IEEE, Frontiers, Physical Review (APS), AIP, SIAM and J. Neurosci.
- **Other sizes:** book and thesis text widths (including margin figures), A4/Letter, 16:9 and 4:3 slides, and A0 posters.
- **Units:** all geometry is in mm and type is in pt.
- **Start page:** your recent figures, plus **38 templates**:

  | Category | Examples |
  |---|---|
  | Biology | channel split + merge, imaging + quantification, tissue overview with zooms, western blot, time-lapse, EM |
  | Physics & maths | phase diagrams, pattern formation, bifurcations, synchronisation, criticality |
  | Quantum | orbitals, qubit characterisation, Wigner functions, band structures, dynamics |
  | Neuroscience | calcium imaging, odour coding, electrophysiology, place cells, spike sorting, navigation, network models |
  | Books & theses | text-width, margin and full-page figures |
  | Slides | title slide, image + plot result, three-step story, data grid + bullets, key number, methods, comparison |

  Each template opens as empty panels, or filled with synthetic example images. Those images are simulated by the scripts in `tools/` (Ising model, Gray–Scott, Ginzburg–Landau, Kuramoto, hydrogen orbitals, Rabi chevrons, calcium imaging, Izhikevich neurons, place cells and more).
- **My templates:** **Save layout as my template** (Page section) keeps a page's panels, text, shapes and style, without the images, under **My templates** on the start page.

### Layout and text

![Annotation tools: blot labels with lanes, treatments and kDa markers; groups; LaTeX maths; the icon library; ROIs with names, fills and areas](docs/media/annotation-tools.gif)

- Panel grids with gutters and merged cells.
- **Layout strings:** type `AAB/CCD` (or one row per line) to get panels that span cells: repeat a letter to merge, `.` leaves a gap.
- Snapping with guides, align, distribute and match size.
- Arrange panels in reading order.
- **Format painter:** copy a panel's style (label, border, scale bar, adjustments, channels) or a text or shape style, and paste it onto others (Ctrl+Alt+C / Ctrl+Alt+V). Paste size, width or height, and swap two panels.
- **Blot labels:** select a blot and open **Blot labels**. Give the lane names (horizontal, angled or vertical), treatment rows such as `Drug: + − +`, and marker sizes in kDa. Lanes are found in the image when they are clear and spaced evenly otherwise. Choose the ladder lane and the markers are placed on its bands. Everything is grouped with the blot, and the panel letter moves to the top-left of the labelled block.
- **Groups:** select a panel and its annotations and press Ctrl+G. Groups can be nested. A click selects the whole group, and each further click goes one level in, down to a single item. Drag a group's corner handles to scale it (text keeps its size). Align, distribute, match size, arrange in grid and swap treat each group as one unit. Channel names, depth/time stamps and montage stamps are grouped with their panel automatically.
- **Layers:** hide any item with the eye icon; hidden items are skipped in labels, export and checks.
- **Lines and arrows:** filled, open, stealth, bar and dot heads at either end, with a size multiplier.
- **Significance brackets:** `*`, `**`, `***`, `n.s.` or any p-value over a bar with end ticks; select two bars or panels first and the bracket spans them.
- **Row and column headers:** select a grid of panels and type the column and row titles (e.g. `Control, KO, Rescue`).
- **Command palette:** Ctrl+K finds any action by name.
- **Colour swatches:** every colour field has colour-blind-safe palettes (Okabe–Ito, Paul Tol, ColorBrewer) and the colours already in your figure.
- **Automatic panel labels:** a, A, (a), A., 1, i or I, inside or outside the panel, with per-panel overrides.
- Superscripts and subscripts in text: `µm^2`, `Ca^{2+}`, `H_{2}O`.
- **LaTeX maths:** tick **LaTeX** on a text item and type `\Delta F/F_0 = \frac{F-F_0}{F_0}`, or text with inline maths such as `$\alpha$-tubulin` or `$\ce{Ca^2+}$`. It is typeset with MathJax (loaded on first use), stays editable, and exports as vector outlines.
- **Icon library:** the **Icons** tab has 776 Health Icons (outline and filled, CC0 public domain): microscopes, cells, viruses, DNA, organs, lab equipment. Icons are vector shapes you can recolour and resize.
- Rotate anything with the handle (Shift snaps to 15°) or a number field.
- **Fonts:**
  - Arimo, Tinos and Cousine are built in (metric-compatible with Arial, Times and Courier).
  - A searchable picker offers all ~1,970 Google Fonts. Fonts used in the figure and recently used fonts are listed first.
  - Chosen fonts are cached in the browser and embedded in exports.
  - Noto Sans Math covers kets, arrows and operators.

### Images and microscopy

![Microscopy tools: Z projection, channel names, montage with depth stamps, headers, colour map and colour bar, significance brackets, plot fonts](docs/media/microscopy-tools.gif)

- PNG, JPEG, WebP, GIF, BMP, TIFF and SVG. SVG plots **stay vector** in PDF.
- Non-destructive crops.
- An effective-DPI warning when an image is too small for its panel.
- **Scientific TIFF:** 8/16-bit, multi-page and multichannel, including ImageJ hyperstacks and OME-TIFF.
  - Per-channel LUTs, display range, gamma and histogram.
  - Z/T selection.
  - Split channels plus merge in one click.
- **Colour maps:** viridis, magma, inferno, plasma, cividis, batlow, CMasher, Turbo, ImageJ Fire and diverging maps on any image or single channel, plus a **colour bar** element with round ticks and a title that matches the panel's map and display range.
- **Stacks:** maximum or mean Z projection, a **montage** of Z slices or time points in one click, and channel names, time stamps and Z depths as labels (read from ImageJ and OME metadata).
- **SVG plots:** see the printed size of a plot's text and switch its font to the figure font (matplotlib needs `svg.fonttype = 'none'`).
- **Edit plots:** click inside an imported SVG plot to change its tick labels, axis titles and legend text, or click a line, bar or point to recolour that series everywhere. matplotlib's outlined text is redrawn as real text. The original file is kept, so you can restore it at any time.
- **Line up plot frames:** select several plots and line up their axes boxes rather than their panel edges, as patchwork and cowplot do in R, so plots with wider tick labels still align. You can move the plots only, or also shrink them slightly so both edges of each frame match.
- **Charts from data:** paste columns from Excel, Prism, R or a CSV file and get a bar chart with every value as a dot (mean ± SEM, SD or 95% CI), a box plot (Tukey whiskers), a violin plot or a scatter plot with a linear fit and R². The chart has physical size, uses real text in the figure font, and keeps its data, so you can reopen it to change the numbers, type, labels or colours. The flash message gives a sentence for the legend saying what the bars and whiskers show.
- **PDF pages as vector panels:** drop a PDF (from matplotlib, R, Prism, Illustrator…) and each page becomes a panel at its printed size. Lines, shapes and images stay vectors in the exported PDF and SVG. Text comes in as outlines. The PDF reader (hayro, MIT/Apache) downloads only when you first import a PDF.
- **Whole-slide images and OME-Zarr:** open Aperio SVS, pyramidal TIFF / BigTIFF and OME-TIFF files of any size, or OME-Zarr images (Zarr v2 and v3, including sharded arrays) from a folder or a URL. Drag a region on the overview and choose the panel's pixel size. Only the tiles you need are read, so a 5 GB slide opens in a second. The region arrives with its µm/px for the scale bar, and fluorescence channels keep their names, colours and display ranges.
- **Microscope files:** Zeiss CZI (mosaics, scenes and pyramids; uncompressed, Zstd or JPEG), Nikon ND2 (NIS-Elements 4 and later) and Leica LIF open in the same region picker. Choose the image, z-plane, time point and channels; channel names, colours and pixel size come from the file. Older JPEG 2000 ND2 files and JPEG XR CZI files are not supported: re-save them, or export OME-TIFF.
- **Connectors:** drag an arrow or line end onto a panel, text or shape and it stays attached when that item moves, resizes or rotates. Near the outline the end sticks to that spot (corners and edge midpoints snap); dropped inside, it meets the outline automatically on the facing side. Select two items and click **Connect with arrow**. Hold Alt to place an end without attaching.
- **Posters:** **Poster** makes a conference poster at A0, A1, 36 × 48 in or 48 × 36 in: a column layout (title banner with logo slots, 2–4 columns of sections) or a big-takeaway layout (one central sentence for passers-by, details at the sides). Eight colour themes (one colour-blind safe, one dark, one for greyscale printing) recolour the banner, headings, boxes and text in one click. Edit the colours, keep your own, or save and share them as small `.theme.json` files, for example your institution's colours.
- **QR codes:** insert one from Shapes or the poster dialog and edit its link in the inspector; it stays a sharp vector in every export.
- **Shortcut window:** **Keys** (bottom of the left rail, or "Shortcut window" in Ctrl+K) opens every keyboard shortcut, mouse gesture and command in a window outside the browser window. It follows what you do: select an arrow, crop an image, draw an ROI or type text, and **Right now** shows the tricks for that, while the full list scrolls to the matching section. Search it (press /), click a row to do it, and keys pressed in it act on the figure. Key names match your system (⌘ ⌥ ⇧ on a Mac, Ctrl / Alt / Shift elsewhere), with a Mac / Win switch in its header; the Ctrl+K palette follows the same setting.
  - **📌 On top:** in Chrome and Edge the window stays above every other window, other apps included, using the browser's own Picture-in-Picture window (the same feature "always on top" extensions use), so nothing else covers it. Click 📌 to turn it into a normal window instead; the choice is remembered. Safari cannot keep a page window on top, so there 📌 floats a small live picture of **Right now** above everything. Firefox has neither, so the window opens as a normal window.
- **PowerPoint export:** one slide per page, at the page size. Text (with super- and subscripts), panel letters, boxes, ellipses, lines and arrows are native PowerPoint objects you can edit. Panels, plots, icons and colour bars are pictures; plots and icons also carry an SVG copy, so PowerPoint 2016 or later draws them as vectors.
- **Calibrated scale bars** read from the file metadata, or entered by hand. Units nm, µm, mm, Å or px, an **Auto** round length, horizontal or vertical, text above or below, and an optional background box.
- Zoom insets with a linked region box.
- **ROIs:** draw polygon, freehand, rectangle, oval, line, segmented-line or point regions on a panel, or import them from ImageJ / Fiji (a `.roi` file or the ROI Manager's `RoiSet.zip`). Each ROI has a colour, an optional name and fill, and shows its area or length (in µm² / µm when the pixel size is known). ROIs are stored in image pixels, so they follow the panel's crop and size.
- **Image tools:** all non-destructive and run in WebAssembly.
  - Levels, curves, white balance, colour → transparency.
  - Blur, unsharp mask, despeckle, trim margins.
  - Non-linear operations are listed in a ready-to-paste methods sentence.
- **Python (Pyodide):**
  - numpy, scipy, scikit-image, pandas, matplotlib and OpenCV, loaded on demand.
  - Scripts read the selected panel and add results to the figure. matplotlib plots stay vector.

### Export

![Channel grid from file names, the reused-panel check (copies and enlarged, rotated crops) and EPS export](docs/media/channels-checks-eps.gif)

- **PDF:** vector, with fonts subset and embedded or converted to outlines. Optional PDF/A-2b, or PDF/X-4 with a CMYK output intent (best effort, not certified).
- **TIFF:**
  - RGB, ICC-managed **CMYK** or grayscale.
  - LZW, ZIP or PackBits compression, with DPI tags.
  - Rendered in strips, so 1200 dpi exports stay within memory.
- **Colour profiles:** FOGRA39, FOGRA29, GRACoL and SWOP are bundled, or load your own `.icc`. Soft proofing is available in the export dialog.
- **PNG:** RGB, grayscale or transparent.
- **SVG:** editable, or with text outlined.
- **EPS:** vector PostScript 3 for journals that still ask for it. Text becomes outlines; JPEGs are embedded unchanged. PostScript has no transparency, so translucent parts (boxes, fills, gradients) are flattened to images at 300 or 600 dpi.
- 72–2400 dpi.
- **Copy image** (Ctrl+Shift+C) puts a 300 dpi PNG of the page on the clipboard for slides and chat.
- **Figure legend:** a draft with one line per panel, the scale bars, the statistics key and the image-processing methods (display ranges, gamma, filters), ready to edit and copy into the manuscript.
- **Provenance (CSV/JSON):** every panel's file, SHA-256, crop, stack position, display range, colour map and adjustments, for reviewers and data-integrity checks.
- **Panel sizes (JSON):** each panel's size in mm, inches and pixels, so plotting scripts can save each plot at its final size (also in the Folder tab).

### Checks and projects

![Checks and write-up: layout strings, Ctrl+K command palette, colour-blind preview, drafted figure legend, snapshots, export extras](docs/media/checks-and-writeup.gif)

- **Preflight:** minimum font size, image resolution, page height, items off the page, uncalibrated scale bars, red/green merges, lines under 0.25 pt, panels that are almost but not quite aligned, mixed fonts and JPEG plots.
- **Duplicate panels:** preflight warns when two panels, on any page, show the same image. It also catches copies that are mirrored, recoloured or rescaled, and copies rotated by right angles or any other angle. It also flags a panel that is an enlarged part of another panel, even from a different file. Arbitrary angles and enlarged parts are searched in the background. Zoom insets, different slices or frames of one stack, and split channels are not flagged, and a copied page gets one summary line.
- **Vision check:** preview the figure as seen with protanopia, deuteranopia or tritanopia, in grayscale or blurred (toolbar eye menu; preview only, never exported).
- **Projects:** a `.pubfig` file is a ZIP of plain JSON plus your untouched originals, named by SHA-256.
- Autosave (IndexedDB), with full undo and redo.
- **Snapshots:** save named versions (“Submitted”, “Revision 1”) and restore any of them.

## Browser support

| | Chrome, Edge, Opera | Firefox | Safari |
|---|---|---|---|
| Editor and every export | ✓ | ✓ | ✓ |
| Linked folder, live updates | ✓ | snapshot + **Rescan** | snapshot + **Rescan** |

Firefox and Safari can't watch a folder. Linking a folder there loads a copy of it, and **Rescan** reads it again after your files change.

## Privacy

Images, plots and projects stay on your computer. The app is a static page: it has no server and does no tracking. The only network requests are:

- the app itself;
- Pyodide packages from jsDelivr, only if you open the Python panel;
- Google Fonts files from jsDelivr, only for a font you pick.

## Development

```
web/      Svelte 5 + TypeScript UI. One render path draws the page as SVG in mm,
          used for both the on-screen editor and every export.
engine/   Rust crate compiled to wasm32 (wasm-bindgen):
            krilla + krilla-svg → PDF / PDF/A with font subsetting
            resvg / tiny-skia   → rasterisation
            tiff, png           → encoders with DPI metadata, CMYK, compression;
                                  decoding scientific TIFFs, channel compositing
tools/    Sample-image generators for the templates, font-list builder.
```

Exports run in a Web Worker, so the page stays responsive.

Requirements: Rust (stable) with the `wasm32-unknown-unknown` target, `wasm-bindgen-cli` 0.2.130, and Node 22+.

```sh
cd engine && cargo test --release          # engine tests
cd web && npm install && npm run wasm      # build engine → web/src/pkg
npm run dev                                # http://localhost:5173/Pub-Figurine/
npm run check && npm test && npm run build
```

Template example images are regenerated with `python tools/make_samples*.py web/public/samples` (numpy and Pillow). Every push to `main` is built, tested and deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Licence

Dual-licensed under **MIT OR Apache-2.0**, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.

The bundled fonts (Arimo, Tinos, Cousine, Noto Sans Math) are under the SIL Open Font License; see `web/public/fonts/OFL-*.txt`.

The icon library is [Health Icons](https://healthicons.org) (CC0 1.0, public domain), rebuilt with `python3 tools/build_icons.py`. LaTeX is typeset with [MathJax](https://www.mathjax.org) (Apache-2.0).

Design research and prior art are summarised in `docs/ANALYSIS.md`. No code from GPL, AGPL or unlicensed projects was used.

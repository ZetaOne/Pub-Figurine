// Higher-level editing operations used by the inspector and menus.

import { attachable, routeConnectors } from './connectors';
import { qrItem } from './poster';
import { angledBox, bandSignal, ladderBands, laneCentres, type Signal } from './blot';
import { pathOf, setPath } from './groups';
import { mathSize, texOf, typeset } from './math';
import { getAsset, plotFrameOf, registerAsset, renderPixels, sourceSize } from './assets';
import { renderChart, type ChartSpec } from './chart';
import { alignFrames, type FramePanel } from './plotalign';
import { ensureFont, noteRecent } from './fonts.svelte';
import { arrangeInGrid, gridCells, makePlaceholders, readingOrder, unionBox, type GridSpec, layoutCells, type LayoutArea } from './layout';
import { PT_TO_MM, uid, type IconItem, type ImageItem, type Item, type PlaceholderItem, type ShapeItem, type TextItem } from './model';
import { presetById } from './presets';
import { measureText } from './render';
import { editor } from './store.svelte';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function newText(text = 'Text', at = { x: 10, y: 10 }, sizePt?: number): TextItem {
  const st = editor.project.style;
  const it: TextItem = {
    id: uid(), type: 'text', text, x: at.x, y: at.y, w: 10, h: 3,
    sizePt: sizePt ?? st.textSizePt, color: '#000000', bold: false, italic: false, align: 'start', vertical: false,
  };
  fitText(it);
  return it;
}

/** Resize a text box to its content (keeping the anchor edge fixed). */
export function fitText(it: TextItem) {
  const m = it.latex && it.math && it.math.tex === texOf(it) ? mathSize(it.math, it.sizePt * PT_TO_MM) : measureText(it, editor.project.style.fontFamily);
  if (it.vertical) {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    it.w = m.h; it.h = m.w;
    it.x = cx - it.w / 2; it.y = cy - it.h / 2;
    return;
  }
  const right = it.x + it.w, mid = it.x + it.w / 2;
  it.w = m.w; it.h = m.h;
  if (it.align === 'end') it.x = right - it.w;
  if (it.align === 'middle') it.x = mid - it.w / 2;
}

export function addShape(type: 'rect' | 'ellipse' | 'line' | 'arrow') {
  const pg = editor.page;
  const cx = pg.widthMm / 2, cy = pg.heightMm / 2;
  const line = type === 'line' || type === 'arrow';
  editor.addItems([{
    id: uid(), type, x: line ? cx - 10 : cx - 10, y: line ? cy : cy - 7, w: 20, h: line ? 0 : 14,
    stroke: line ? '#000000' : '#ffffff', strokePt: line ? 1 : 0.75, fill: 'none', dashed: false,
  }]);
}

/** Add a QR code (edit its link in the inspector). */
export function addQr(text = 'https://doi.org/') {
  const pg = editor.page;
  const size = Math.max(20, Math.round(Math.min(pg.widthMm, pg.heightMm) * 0.12));
  editor.addItems([qrItem(text, 'M', (pg.widthMm - size) / 2, (pg.heightMm - size) / 2, size)]);
}

/** Join the two selected items with an arrow whose ends stay attached to them. */
export function connectSelected(type: 'arrow' | 'line' = 'arrow') {
  const [a, b] = editor.selected.filter(attachable);
  if (!a || !b) return;
  const it: ShapeItem = {
    id: uid(), type, x: a.x + a.w / 2, y: a.y + a.h / 2, w: b.x + b.w / 2 - (a.x + a.w / 2), h: b.y + b.h / 2 - (a.y + a.h / 2),
    stroke: '#000000', strokePt: 1, fill: 'none', dashed: false,
    from: { id: a.id, fx: 0.5, fy: 0.5, auto: true }, to: { id: b.id, fx: 0.5, fy: 0.5, auto: true },
  };
  editor.page.items.push(it);
  routeConnectors(editor.page);
  editor.select([it.id]);
  editor.commit();
}

/** Apply a journal preset to the current page (and its rules to the style). */
export function applyPreset(id: string) {
  const p = presetById(id);
  if (!p) return;
  const pg = editor.page;
  pg.presetId = id;
  if (id !== 'custom') {
    const scale = p.widthMm / pg.widthMm;
    if (Math.abs(scale - 1) > 1e-6 && pg.items.length) {
      for (const it of pg.items) { it.x *= scale; it.y *= scale; it.w *= scale; it.h *= scale; }
      pg.heightMm = Math.min(pg.heightMm * scale, p.maxHeightMm ?? Infinity);
    } else if (!pg.items.length) pg.heightMm = p.heightMm;
    pg.widthMm = p.widthMm;
  }
  const st = editor.project.style;
  if (p.minFontPt) st.minFontPt = p.minFontPt;
  if (p.labelFormat) st.labelFormat = p.labelFormat;
  if (p.labelSizePt) st.labelSizePt = p.labelSizePt;
  if (p.minDpi) st.minDpi = p.minDpi;
  editor.commit();
}

export function createGrid(g: GridSpec, fitHeight: boolean, replace: boolean, layout?: LayoutArea[]) {
  const pg = editor.page;
  const { cells: plain, height } = gridCells(pg.widthMm, g);
  const cells = layout ? layoutCells(pg.widthMm, g, layout) : plain;
  if (replace) pg.items = pg.items.filter((i) => i.type !== 'placeholder');
  const holders = makePlaceholders(cells);
  pg.items.push(...holders);
  if (fitHeight) pg.heightMm = Math.max(10, +height.toFixed(2));
  editor.selection = holders.map((h) => h.id);
  editor.commit();
}

export function fitPageHeight(marginMm = 2) {
  const pg = editor.page;
  if (!pg.items.length) return;
  const u = unionBox(pg.items);
  pg.heightMm = +(u.y + u.h + marginMm).toFixed(2);
  editor.commit();
}

export function arrangeSelected(cols: number, gutter: number) {
  const items = editor.selected;
  if (!items.length) return;
  const pg = editor.page;
  const u = unionBox(items);
  const st = editor.project.style;
  const labelSpace = st.labelPosition === 'outside' ? st.labelSizePt * PT_TO_MM + 1.5 : 0;
  const width = pg.widthMm - 2 * Math.max(0, Math.min(u.x, 5));
  const cellW = (width - (cols - 1) * gutter) / cols;
  arrangeInGrid(items, cols, { x: Math.max(0, Math.min(u.x, 5)), y: Math.max(0, u.y - labelSpace) }, cellW, gutter, labelSpace);
  editor.commit();
}

/** Merge selected placeholders/panels into one placeholder spanning them. */
export function mergeCells() {
  const items = editor.selected;
  if (items.length < 2) return;
  const u = unionBox(items);
  const ids = new Set(items.map((i) => i.id));
  const ph: PlaceholderItem = { id: uid(), type: 'placeholder', ...u, label: { enabled: true, text: '' } };
  const pg = editor.page;
  const first = pg.items.findIndex((i) => ids.has(i.id));
  pg.items = pg.items.filter((i) => !ids.has(i.id));
  pg.items.splice(first, 0, ph);
  editor.selection = [ph.id];
  editor.commit();
}

/** Turn an image panel back into an empty placeholder. */
export function clearPanel(it: ImageItem) {
  const pg = editor.page;
  const ph: PlaceholderItem = { id: it.id, type: 'placeholder', x: it.x, y: it.y, w: it.w, h: it.h, label: it.label };
  pg.items[pg.items.indexOf(it)] = ph;
  editor.commit();
}

/** Split a multichannel image into one panel per channel (+ the merge). */
export function splitChannels(it: ImageItem, opts: { grayscale: boolean; names: boolean; gutterMm: number }) {
  const meta = getAsset(it.assetId)?.meta;
  if (!it.channels || !meta) return;
  const pg = editor.page;
  const chans = it.channels.channels.filter((c) => c.enabled);
  const n = chans.length + 1;
  // Fit the channel row plus the merge inside the original panel's width.
  const box = { x: it.x, y: it.y, w: it.w };
  const w = (box.w - (n - 1) * opts.gutterMm) / n;
  const h = w * (it.h / it.w);
  const created: Item[] = [];
  const nameSize = Math.max(editor.project.style.minFontPt, editor.project.style.textSizePt);
  chans.forEach((c, k) => {
    const panel = clone(it) as ImageItem;
    panel.id = uid();
    panel.x = box.x + k * (w + opts.gutterMm);
    panel.w = w;
    panel.h = h;
    panel.label = { enabled: k === 0 && it.label.enabled, text: '' };
    panel.scaleBar.enabled = false;
    panel.channels!.channels = panel.channels!.channels.map((cc) => ({
      ...cc,
      enabled: cc.index === c.index,
      color: cc.index === c.index && opts.grayscale ? [255, 255, 255] : cc.color,
    }));
    created.push(panel);
    if (opts.names) {
      const t = newText(c.name, { x: panel.x, y: panel.y }, nameSize);
      t.align = 'middle';
      t.color = opts.grayscale ? '#000000' : `rgb(${c.color.join(',')})`;
      t.x = panel.x + w / 2 - t.w / 2;
      t.y = panel.y - t.h - 0.3;
      created.push(t);
    }
  });
  // The original becomes the merge panel at the end of the row.
  it.x = box.x + chans.length * (w + opts.gutterMm);
  it.w = w;
  it.h = h;
  it.label = { enabled: false, text: '' };
  if (opts.names) {
    const t = newText('Merge', { x: it.x, y: it.y }, nameSize);
    t.x = it.x + w / 2 - t.w / 2;
    t.y = it.y - t.h - 0.3;
    created.push(t);
  }
  pg.items.push(...created);
  editor.selection = [...created.filter((c) => c.type === 'image').map((c) => c.id), it.id];
  editor.commit();
}

/** Create a zoom inset of the central quarter of an image panel. */
export function addInset(it: ImageItem) {
  const inset = clone(it) as ImageItem;
  inset.id = uid();
  inset.insetOf = it.id;
  inset.crop = { x: it.crop.x + it.crop.w * 0.375, y: it.crop.y + it.crop.h * 0.375, w: it.crop.w * 0.25, h: it.crop.h * 0.25 };
  inset.w = it.w / 2;
  inset.h = it.h / 2;
  inset.x = Math.min(it.x + it.w + 2, editor.page.widthMm - inset.w);
  inset.y = it.y;
  inset.label = { enabled: false, text: '' };
  inset.scaleBar.enabled = false;
  inset.border = { show: true, color: it.insetBox.color === '#ffffff' ? '#000000' : it.insetBox.color, widthPt: 0.75 };
  inset.pixelated = true;
  editor.addItems([inset]);
}

/** Fit the panel's aspect ratio to its crop (keeping width). */
export function fitToCrop(it: ImageItem) {
  it.h = it.w * (it.crop.h / it.crop.w);
  editor.commit();
}

export function resetCrop(it: ImageItem) {
  const meta = sourceSize(it);
  if (!meta) return;
  it.crop = { x: 0, y: 0, w: meta.width, h: meta.height };
  it.h = it.w * (meta.height / meta.width);
  editor.commit();
}

/** Sort items so the DOM order follows reading order (nice for screen readers & PDF text order). */
export function sortReadingOrder() {
  const pg = editor.page;
  pg.items = readingOrder(pg.items);
  editor.commit();
}

/** Switch the figure font (downloads it first), refitting text that uses it. */
export async function setFigureFont(family: string) {
  const ok = await ensureFont(family);
  if (!ok) {
    editor.flash(`Could not load “${family}” — check your connection. Keeping ${editor.project.style.fontFamily}.`);
    return;
  }
  editor.project.style.fontFamily = family;
  for (const pg of editor.project.pages) for (const it of pg.items) if (it.type === 'text' && !it.fontFamily) fitText(it);
  noteRecent(family);
  editor.commit();
}

/** Give one text box its own font (undefined = back to the figure font). */
export async function setTextFont(it: TextItem, family: string | undefined) {
  if (family && !(await ensureFont(family))) {
    editor.flash(`Could not load “${family}” — check your connection.`);
    return;
  }
  if (family === editor.project.style.fontFamily) family = undefined;
  if (family) it.fontFamily = family;
  else delete it.fontFamily;
  fitText(it);
  if (family) noteRecent(family);
  editor.commit();
}

// ---------- Tier 2: brackets, colour bars, montages, metadata labels ----------

/** Significance bracket; with two items selected it spans their centres, just above both. */
export function addBracket(text = '***') {
  const st = editor.project.style;
  const fs = Math.max(st.minFontPt, st.textSizePt);
  const sel = editor.selected;
  let x: number, y: number, w: number;
  if (sel.length === 2) {
    const [a, b] = [...sel].sort((p, q) => p.x + p.w / 2 - (q.x + q.w / 2));
    x = a.x + a.w / 2;
    w = Math.max(1, b.x + b.w / 2 - x);
    y = Math.min(a.y, b.y) - 4;
  } else {
    const pg = editor.page;
    x = pg.widthMm / 2 - 10;
    y = pg.heightMm / 2 - 3;
    w = 20;
  }
  editor.addItems([{ id: uid(), type: 'bracket', x, y, w, h: 3.2, stroke: '#000000', strokePt: 0.6, fill: 'none', dashed: false, text, fontPt: fs }]);
}

/** Display range of a panel's single (or first enabled) channel, else 0–255. */
function displayRange(it: ImageItem): [number, number] {
  const c = it.channels?.channels.find((c) => c.enabled);
  return c ? [c.min, c.max] : [0, 255];
}

/** Colour bar for a panel's colour map (beside it), or a free-standing one. */
export function addColorbar(from?: ImageItem) {
  const st = editor.project.style;
  const fs = Math.max(st.minFontPt, st.textSizePt - 1);
  const base = { id: uid(), type: 'colorbar' as const, reverse: false, ticks: 3, fontPt: fs, color: '#000000', outlinePt: 0 };
  if (from) {
    const [min, max] = displayRange(from);
    const h = Math.max(8, from.h * 0.8);
    const w = 11;
    const y = from.y + (from.h - h) / 2;
    // Beside the panel if that is free, else after the last item in its row, else beside anyway.
    const pg = editor.page;
    const free = (x: number) => x + w <= pg.widthMm && !pg.items.some((i) => !i.hidden && i.id !== from.id && i.x < x + w && i.x + i.w > x && i.y < y + h && i.y + i.h > y);
    const rowEnd = Math.max(...pg.items.filter((i) => !i.hidden && i.y < from.y + from.h && i.y + i.h > from.y).map((i) => i.x + i.w)) + 1.2;
    const x = [from.x + from.w + 1.2, rowEnd].find(free);
    const common = { ...base, cmap: from.lut?.id ?? 'gray', reverse: !!from.lut?.reverse, min, max, label: 'Intensity (a.u.)' };
    if (x !== undefined) {
      editor.addItems([{ ...common, vertical: true, x, y, w, h }]);
      return;
    }
    // No room in the row: a horizontal bar under everything, aligned with the panel (page grows if needed).
    const bottom = Math.max(...pg.items.filter((i) => !i.hidden).map((i) => i.y + i.h)) + 2;
    const bw = Math.min(Math.max(from.w, 25), pg.widthMm - from.x - 1);
    if (bottom + 9 > pg.heightMm) pg.heightMm = Math.ceil(bottom + 10);
    editor.addItems([{ ...common, vertical: false, x: from.x, y: bottom, w: bw, h: 8 }]);
    return;
  }
  const pg = editor.page;
  editor.addItems([{ ...base, cmap: 'viridis', min: 0, max: 1, label: 'Value', vertical: false, x: pg.widthMm / 2 - 15, y: pg.heightMm / 2 - 4, w: 30, h: 8 }]);
}

/** "z = 1.5 µm" / "t = 12 s" for a stack position (index when the file has no step). */
export function stampText(meta: { stack?: { zStepUm?: number; frameS?: number } } | undefined, axis: 'z' | 't', i: number): string {
  const s = meta?.stack;
  if (axis === 'z') return s?.zStepUm ? `z = ${+(i * s.zStepUm).toFixed(2)} µm` : `z ${i + 1}`;
  if (!s?.frameS) return `t ${i + 1}`;
  const sec = i * s.frameS;
  return sec >= 120 ? `${+(sec / 60).toFixed(1)} min` : `${+sec.toFixed(sec < 10 ? 2 : 1)} s`;
}

/** Text placed inside a panel's top-left (or top-right) corner. */
function cornerText(it: ImageItem, text: string, color: string, right = false, row = 0): TextItem {
  const st = editor.project.style;
  const t = newText(text, { x: 0, y: 0 }, Math.max(st.minFontPt, st.textSizePt));
  t.color = color;
  const pad = 1;
  const top = st.labelPosition === 'inside' && !right ? st.labelSizePt * PT_TO_MM + 1.6 : 0;
  t.y = it.y + pad + top + row * t.h;
  if (right) { t.align = 'end'; t.x = it.x + it.w - pad - t.w; } else t.x = it.x + pad;
  return t;
}

/** Put annotations in their panel's group (making one if the panel has none). */
export function joinGroup(panel: Item, items: Item[]) {
  let p = pathOf(panel);
  if (!p.length) {
    p = [uid()];
    setPath(panel, p);
  }
  for (const it of items) setPath(it, [...p]);
}

const hex = (c: [number, number, number]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Channel names in their own colours, stacked in the panel's top-left corner. */
export function addChannelLabels(it: ImageItem) {
  const meta = getAsset(it.assetId)?.meta;
  const chans = it.channels?.channels.filter((c) => c.enabled) ?? [];
  if (!chans.length) return;
  const names = chans.map((c) => c.name || meta?.stack?.channelNames[c.index] || `Ch ${c.index + 1}`);
  const made = chans.map((c, i) => cornerText(it, names[i], hex(c.color), false, i));
  joinGroup(it, made);
  editor.addItems(made);
}

/** Time or depth of the panel's current stack position, top-right. */
export function addStamp(it: ImageItem, axis: 'z' | 't') {
  const meta = getAsset(it.assetId)?.meta;
  const ch = it.channels;
  if (!ch) return;
  const text = axis === 'z' && ch.zProject ? `${ch.zProject === 'max' ? 'Max' : 'Mean'} projection` : stampText(meta, axis, axis === 'z' ? ch.z : ch.t);
  const t = cornerText(it, text, '#ffffff', true);
  joinGroup(it, [t]);
  editor.addItems([t]);
}

export interface MontageOpts {
  axis: 'z' | 't';
  from: number;
  to: number;
  every: number;
  cols: number;
  gutterMm: number;
  stamps: boolean;
}

/** Replace a stack panel by a grid of panels, one per Z slice or time point, within its width. */
export function montage(it: ImageItem, o: MontageOpts) {
  const meta = getAsset(it.assetId)?.meta;
  if (!it.channels || !meta?.stack) return;
  const n = o.axis === 'z' ? meta.stack.slices : meta.stack.frames;
  const idx: number[] = [];
  for (let i = Math.max(0, o.from); i <= Math.min(n - 1, o.to); i += Math.max(1, o.every)) idx.push(i);
  if (idx.length < 2) return;
  const cols = Math.max(1, Math.min(o.cols, idx.length));
  const w = (it.w - (cols - 1) * o.gutterMm) / cols;
  const h = w * (it.h / it.w);
  const pg = editor.page;
  const at = pg.items.indexOf(it);
  const made: Item[] = [];
  const panels: ImageItem[] = idx.map((v, k) => {
    const p = clone(it) as ImageItem;
    p.id = k === 0 ? it.id : uid();
    p.x = it.x + (k % cols) * (w + o.gutterMm);
    p.y = it.y + Math.floor(k / cols) * (h + o.gutterMm);
    p.w = w;
    p.h = h;
    if (o.axis === 'z') { p.channels!.z = v; p.channels!.zProject = undefined; } else p.channels!.t = v;
    p.label = { enabled: k === 0 && it.label.enabled, text: k === 0 ? it.label.text : '' };
    p.scaleBar = { ...p.scaleBar, enabled: it.scaleBar.enabled && k === idx.length - 1 };
    return p;
  });
  for (const p of panels.slice(1)) made.push(p);
  if (o.stamps)
    panels.forEach((p, k) => {
      const t = cornerText(p, stampText(meta, o.axis, idx[k]), '#ffffff', k === 0 && it.label.enabled && editor.project.style.labelPosition === 'inside');
      // Each slice keeps its own stamp: panel + stamp form a group (inside the panel's group, if any).
      const inner = uid();
      setPath(p, [...pathOf(p), inner]);
      setPath(t, pathOf(p));
      made.push(t);
    });
  pg.items.splice(at, 1, panels[0]);
  pg.items.push(...made);
  editor.selection = panels.map((p) => p.id);
  editor.commit();
}

/** Group panels into columns / rows by their centres. */
function bands(items: Item[], axis: 'x' | 'y'): Item[][] {
  const key = (i: Item) => (axis === 'x' ? i.x + i.w / 2 : i.y + i.h / 2);
  const size = (i: Item) => (axis === 'x' ? i.w : i.h);
  const out: Item[][] = [];
  for (const it of [...items].sort((a, b) => key(a) - key(b))) {
    const last = out[out.length - 1];
    if (last && Math.abs(key(it) - key(last[0])) < Math.min(size(it), size(last[0])) / 2) last.push(it);
    else out.push([it]);
  }
  return out;
}

/** Column titles above, row titles (vertical) left of a grid of selected panels. */
export function addHeaders(items: Item[], colNames: string[], rowNames: string[]) {
  const st = editor.project.style;
  const size = Math.max(st.minFontPt, st.textSizePt);
  const labelGap = st.labelPosition === 'outside' ? st.labelSizePt * PT_TO_MM + 1.2 : 0.8;
  const made: TextItem[] = [];
  bands(items, 'x').forEach((col, i) => {
    const name = colNames[i]?.trim();
    if (!name) return;
    const b = unionBox(col);
    const t = newText(name, { x: 0, y: 0 }, size);
    t.align = 'middle';
    t.x = b.x + b.w / 2 - t.w / 2;
    t.y = b.y - labelGap - t.h;
    made.push(t);
  });
  bands(items, 'y').forEach((row, i) => {
    const name = rowNames[i]?.trim();
    if (!name) return;
    const b = unionBox(row);
    const t = newText(name, { x: 0, y: 0 }, size);
    t.vertical = true;
    fitText(t);
    t.x = b.x - t.w - 1;
    t.y = b.y + b.h / 2 - t.h / 2;
    made.push(t);
  });
  if (made.length) editor.addItems(made);
}

export const columnCount = (items: Item[]) => bands(items, 'x').length;
export const rowCount = (items: Item[]) => bands(items, 'y').length;

// ---------- blot mode ----------

export interface BlotOpts {
  /** Number of lanes (raised to the number of labels / marks given). */
  lanes: number;
  labels: string[];
  style: 'horizontal' | 'angled' | 'vertical';
  /** Treatment rows above the blot (e.g. Drug + − +). */
  rows: { name: string; marks: string[] }[];
  /** Molecular-weight markers in kDa, largest first. */
  markers: number[];
  /** Ladder lane (1-based) to put the markers on its bands; 0 = spread evenly. */
  ladderLane: number;
  side: 'left' | 'right';
  /** Find the lanes in the image (else evenly spaced). */
  detect: boolean;
}

/** Lane labels, treatment rows and kDa markers around a blot panel. Returns a note on what was detected. */
export function addBlotLabels(it: ImageItem, o: BlotOpts): string {
  const st = editor.project.style;
  const fs = Math.max(st.minFontPt, st.textSizePt);
  const n = Math.max(o.lanes, o.labels.length, ...o.rows.map((r) => r.marks.length), 1);
  // The blot's pixels (as shown, crop included), for lanes and ladder bands.
  let sig: Signal | null = null;
  try {
    const meta = getAsset(it.assetId)?.meta;
    if (meta && meta.kind !== 'svg') {
      const step = Math.max(1, Math.ceil(Math.max(meta.width, meta.height) / 1200));
      const px = renderPixels(it, step);
      sig = bandSignal(px.data, px.w, px.h, { x: it.crop.x / step, y: it.crop.y / step, w: it.crop.w / step, h: it.crop.h / step });
    }
  } catch {
    sig = null;
  }
  const lanes = laneCentres(o.detect ? sig : null, n);
  const laneX = lanes.at.map((f) => it.x + f * it.w);
  const made: Item[] = [];
  /** Marker group of each tick and value. */
  const markerOf = new Map<Item, string>();
  const text = (t: string, size = fs) => newText(t, { x: 0, y: 0 }, size);

  // Above the blot, bottom-up: treatment rows (last row nearest the blot), then lane labels.
  let y = it.y - 0.8;
  for (const row of [...o.rows].reverse()) {
    let th = 0;
    row.marks.forEach((m, i) => {
      if (i >= n) return;
      const t = text(m);
      t.align = 'middle';
      t.x = laneX[i] - t.w / 2;
      t.y = y - t.h;
      th = Math.max(th, t.h);
      made.push(t);
    });
    if (row.name) {
      const t = text(row.name);
      t.align = 'end';
      t.x = it.x - 1.2 - t.w;
      t.y = y - t.h;
      th = Math.max(th, t.h);
      made.push(t);
    }
    y -= th + 0.3;
  }
  o.labels.forEach((l, i) => {
    if (i >= n || !l) return;
    const t = text(l);
    if (o.style === 'vertical') {
      t.vertical = true;
      fitText(t);
      t.x = laneX[i] - t.w / 2;
      t.y = y - t.h;
    } else if (o.style === 'angled') {
      Object.assign(t, angledBox(laneX[i] - 0.4, y - 0.4, t.w, t.h, -45));
      t.rotation = -45;
    } else {
      t.align = 'middle';
      t.x = laneX[i] - t.w / 2;
      t.y = y - t.h;
    }
    made.push(t);
  });

  // Markers: a tick at the edge and the value beside it; the top one carries the unit.
  let bands: number[] | null = null;
  if (o.markers.length) {
    if (o.ladderLane > 0 && o.ladderLane <= n && sig) bands = ladderBands(sig, lanes.at[o.ladderLane - 1], 1 / n, o.markers.length);
    const ys = bands ?? o.markers.map((_, k) => (o.markers.length === 1 ? 0.5 : 0.1 + (0.8 * k) / (o.markers.length - 1)));
    const right = o.side === 'right';
    o.markers.forEach((v, k) => {
      const my = it.y + ys[k] * it.h;
      const x0 = right ? it.x + it.w : it.x - 1.5;
      const tick: ShapeItem = { id: uid(), type: 'line', x: x0, y: my, w: 1.5, h: 0, stroke: '#000000', strokePt: 0.5, fill: 'none', dashed: false };
      const t = text(k === 0 ? `${v} kDa` : `${v}`, Math.max(st.minFontPt, fs - 1));
      t.align = right ? 'start' : 'end';
      t.x = right ? it.x + it.w + 2 : it.x - 2 - t.w;
      t.y = my - t.h / 2;
      // Each marker (tick + value) moves as one, inside the blot's group.
      const g = uid();
      made.push(tick, t);
      markerOf.set(tick, g);
      markerOf.set(t, g);
    });
  }

  // The blot and its labels form one group; each marker is a group inside it.
  joinGroup(it, made);
  // The panel letter goes at the top-left of the labelled blot, not of the bare image.
  it.label.block = true;
  for (const [m, g] of markerOf) setPath(m, [...pathOf(m), g]);

  // Make room: move everything right/down when the labels run off the page.
  const pg = editor.page;
  const u = unionBox(made);
  const dx = Math.max(0, 0.5 - u.x), dy = Math.max(0, 0.5 - u.y);
  if (dx || dy) {
    for (const i of [...pg.items, ...made]) {
      i.x += dx;
      i.y += dy;
    }
    pg.heightMm = +(pg.heightMm + dy).toFixed(2);
  }
  editor.addItems(made);
  editor.select(editor.withGroups([it.id]));
  const notes = [
    lanes.detected ? `${n} lanes found in the image` : `${n} lanes spaced evenly${o.detect ? ' (the image did not show them clearly)' : ''}`,
    o.markers.length ? (bands ? 'markers placed on the ladder bands' : 'markers spaced evenly: drag each into place (click twice to pick one)') : '',
  ].filter(Boolean);
  return notes.join('; ');
}

// ---------- icons ----------

/** Add a library icon (10 mm, centred on the page, or beside the selected item). */
export function addIcon(name: string, paths: string[]) {
  const pg = editor.page;
  const sel = editor.selected[0];
  const size = 10;
  const at = sel ? { x: Math.min(pg.widthMm - size, sel.x + sel.w + 2), y: sel.y } : { x: pg.widthMm / 2 - size / 2, y: pg.heightMm / 2 - size / 2 };
  const it: IconItem = { id: uid(), type: 'icon', name, paths: [...paths], color: '#1f2937', x: at.x, y: at.y, w: size, h: size };
  editor.addItems([it]);
  editor.select([it.id]);
}

/** SVG plot panels among `items` (free to move: not locked or rotated). */
export const plotPanels = (items: Item[]): ImageItem[] =>
  items.filter((i): i is ImageItem => i.type === 'image' && getAsset(i.assetId)?.meta.kind === 'svg' && !i.locked && !i.rotation);

/** Line up the plotting frames of the selected SVG plots (see plotalign.ts). Returns how many were aligned and how many had no frame. */
export function alignPlotFrames(items: Item[], mode: 'move' | 'fit'): { aligned: number; missing: number } {
  const its: ImageItem[] = [], ps: FramePanel[] = [];
  let missing = 0;
  for (const it of plotPanels(items)) {
    const frame = plotFrameOf(it.assetId);
    if (!frame) {
      missing++;
      continue;
    }
    its.push(it);
    ps.push({ x: it.x, y: it.y, w: it.w, h: it.h, crop: { ...it.crop }, frame });
  }
  if (ps.length < 2) return { aligned: 0, missing };
  alignFrames(ps, mode);
  its.forEach((it, i) => Object.assign(it, { x: ps[i].x, y: ps[i].y, w: ps[i].w, h: ps[i].h }));
  editor.commit();
  return { aligned: ps.length, missing };
}

// ---------- plot builder ----------

async function chartAsset(spec: ChartSpec) {
  const { svg } = renderChart(spec);
  const meta = await registerAsset(new TextEncoder().encode(svg), `${spec.title || spec.yLabel || 'chart'} (${spec.kind}).svg`);
  editor.project.assets[meta.id] = meta;
  return meta;
}

/** Place a new chart at its physical size, or fill the selected placeholder. */
export async function insertChart(spec: ChartSpec): Promise<ImageItem> {
  const meta = await chartAsset(spec);
  const page = editor.page;
  const holder = editor.selected.length === 1 && editor.selected[0].type === 'placeholder' ? (editor.selected[0] as PlaceholderItem) : undefined;
  const at = holder ?? { x: 10, y: 10, w: Math.min(spec.widthMm, page.widthMm - 20) };
  const img = editor.imageItemFor(meta, holder ? { x: holder.x, y: holder.y, w: holder.w } : at);
  img.chart = structuredClone(spec);
  img.plotFont = true;
  if (holder) {
    img.label = holder.label;
    page.items[page.items.indexOf(holder)] = img;
  } else page.items.push(img);
  editor.selection = [img.id];
  editor.commit();
  return page.items.find((i) => i.id === img.id) as ImageItem;
}

/** Redraw an existing chart panel from changed data or settings; keeps its place and width. */
export async function updateChart(item: ImageItem, spec: ChartSpec) {
  const meta = await chartAsset(spec);
  const sized = item.chart && (item.chart.widthMm !== spec.widthMm || item.chart.heightMm !== spec.heightMm);
  item.assetId = meta.id;
  item.crop = { x: 0, y: 0, w: meta.width, h: meta.height };
  if (sized) item.w = spec.widthMm;
  item.h = (item.w * meta.height) / meta.width;
  item.chart = structuredClone(spec);
  // Text indices may have changed; the builder now holds the labels.
  item.plotEdits = undefined;
  editor.commit();
}

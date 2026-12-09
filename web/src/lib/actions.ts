// Higher-level editing operations used by the inspector and menus.

import { getAsset, sourceSize } from './assets';
import { ensureFont, noteRecent } from './fonts.svelte';
import { arrangeInGrid, gridCells, makePlaceholders, readingOrder, unionBox, type GridSpec, layoutCells, type LayoutArea } from './layout';
import { PT_TO_MM, uid, type ImageItem, type Item, type PlaceholderItem, type TextItem } from './model';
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
  const m = measureText(it, editor.project.style.fontFamily);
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

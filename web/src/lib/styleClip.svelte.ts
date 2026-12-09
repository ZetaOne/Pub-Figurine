// Format painter: copy one item's look (not its content or position) and apply
// it to other items; swap two panels; paste a size.

import { follow, mainOf, units } from './groups';
import { sourceSize } from './assets';
import { coverCrop } from './layout';
import type { ImageItem, Item, ShapeItem, TextItem } from './model';
import { editor } from './store.svelte';

type Kind = 'image' | 'text' | 'shape' | 'icon';
const kindOf = (it: Item): Kind | null =>
  it.type === 'image' || it.type === 'placeholder' ? 'image' : it.type === 'text' ? 'text' : it.type === 'rect' || it.type === 'ellipse' || it.type === 'line' || it.type === 'arrow' || it.type === 'bracket' ? 'shape' : it.type === 'icon' ? 'icon' : null;

interface Clip {
  kind: Kind;
  item: Item;
  size: { w: number; h: number };
}

class ClipHolder {
  /** Raw (not proxied): the copied item stays plain data that structuredClone accepts. */
  value = $state.raw<Clip | null>(null);
}
export const clip = new ClipHolder();

export function copyStyle(it: Item) {
  const kind = kindOf(it);
  if (!kind) return;
  clip.value = { kind, item: structuredClone($state.snapshot(it)) as Item, size: { w: it.w, h: it.h } };
  editor.flash(`Style copied from ${it.type === 'image' ? 'the image panel' : it.type} — select items and use Paste style (Ctrl+Alt+V)`);
}

export const canPaste = (items: Item[]) => !!clip.value && items.some((i) => kindOf(i) === clip.value!.kind);

function pasteImage(src: ImageItem | Item, it: Item) {
  if (it.type === 'placeholder' || src.type !== 'image') {
    if (src.type === 'image' || src.type === 'placeholder') (it as ImageItem).label.enabled = src.label.enabled;
    return;
  }
  if (it.type !== 'image') return;
  it.label.enabled = src.label.enabled;
  it.border = { ...src.border };
  it.pixelated = src.pixelated;
  it.insetBox = { ...src.insetBox };
  const { enabled, lengthUm, ...look } = src.scaleBar;
  it.scaleBar = { ...it.scaleBar, ...structuredClone(look), enabled: enabled && (it.scaleBar.enabled || !it.insetOf) };
  if ((src.scaleBar.unit ?? 'µm') === (it.scaleBar.unit ?? 'µm')) it.scaleBar.lengthUm = lengthUm;
  it.adjust = src.adjust ? structuredClone(src.adjust) : undefined;
  // Display settings only between stacks with the same channels.
  if (src.channels && it.channels && src.channels.channels.length === it.channels.channels.length) {
    it.channels.invert = src.channels.invert;
    src.channels.channels.forEach((c, k) => Object.assign(it.channels!.channels[k], { color: [...c.color], min: c.min, max: c.max, gamma: c.gamma, enabled: c.enabled }));
  }
}

function pasteText(src: TextItem, it: TextItem) {
  Object.assign(it, { sizePt: src.sizePt, color: src.color, bold: src.bold, italic: src.italic, align: src.align, vertical: src.vertical, fontFamily: src.fontFamily, latex: src.latex });
}

function pasteShape(src: ShapeItem, it: ShapeItem) {
  Object.assign(it, { stroke: src.stroke, strokePt: src.strokePt, dashed: src.dashed });
  const box = (t: string) => t === 'rect' || t === 'ellipse';
  if (box(src.type) && box(it.type)) it.fill = src.fill;
  if (!box(src.type) && !box(it.type)) Object.assign(it, { head: src.head, tail: src.tail, headScale: src.headScale });
}

export function pasteStyle(items: Item[]) {
  const c = clip.value;
  if (!c) return;
  let n = 0;
  for (const it of items) {
    if (kindOf(it) !== c.kind || it.id === c.item.id) continue;
    if (c.kind === 'image') pasteImage(c.item, it);
    else if (c.kind === 'text') pasteText(c.item as TextItem, it as TextItem);
    else if (c.kind === 'icon' && it.type === 'icon' && c.item.type === 'icon') it.color = c.item.color;
    else pasteShape(c.item as ShapeItem, it as ShapeItem);
    n++;
  }
  if (n) {
    editor.assetVersion++;
    editor.commit();
    editor.flash(`Style pasted to ${n} item(s)`);
  }
}

function refit(it: Item) {
  if (it.type !== 'image') return;
  const s = sourceSize(it);
  const base = s ? { x: 0, y: 0, w: s.width, h: s.height } : it.crop;
  // Keep the current centre of interest: grow the crop back towards the full image, then cover-fit.
  const cx = it.crop.x + it.crop.w / 2, cy = it.crop.y + it.crop.h / 2;
  let c = coverCrop(base, it.w, it.h);
  const scale = Math.min(1, Math.max(it.crop.w / c.w, it.crop.h / c.h));
  c = { w: c.w * scale, h: c.h * scale, x: 0, y: 0 };
  c.x = Math.min(Math.max(cx - c.w / 2, base.x), base.x + base.w - c.w);
  c.y = Math.min(Math.max(cy - c.h / 2, base.y), base.y + base.h - c.h);
  it.crop = c;
}

/** Exchange the places (and sizes) of two items; images re-crop to their new box shape. */
export function swapItems(a: Item, b: Item, ua: Item[] = [a], ub: Item[] = [b]) {
  const box = (i: Item) => ({ x: i.x, y: i.y, w: i.w, h: i.h, rotation: i.rotation });
  const ba = box(a), bb = box(b);
  Object.assign(a, bb);
  Object.assign(b, ba);
  refit(a);
  refit(b);
  // The rest of each group goes with its panel.
  follow(ua, a, ba);
  follow(ub, b, bb);
  editor.commit();
}

/** Swap two selected panels, or two selected groups (by their main panels). */
export function swapSelected(items: Item[]) {
  const us = units(items);
  if (us.length !== 2) return;
  swapItems(mainOf(us[0]), mainOf(us[1]), us[0], us[1]);
}

/** Give the items the copied item's width and height (keeping their top-left corner). */
export function pasteSize(items: Item[]) {
  const c = clip.value;
  if (!c) return;
  for (const it of items) {
    if (it.locked) continue;
    it.w = c.size.w;
    it.h = c.size.h;
    refit(it);
  }
  editor.commit();
}

export const pasteWidth = (items: Item[]) => pasteDim(items, 'w');
export const pasteHeight = (items: Item[]) => pasteDim(items, 'h');
function pasteDim(items: Item[], d: 'w' | 'h') {
  const c = clip.value;
  if (!c) return;
  for (const it of items) {
    if (it.locked) continue;
    it[d] = c.size[d];
    refit(it);
  }
  editor.commit();
}

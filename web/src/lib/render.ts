// One render path for both the on-screen editor and every export format
// (preview = object URLs, export = self-contained data URIs). The output is a
// plain SVG in millimetre user units, which the WASM engine converts to
// PDF / PNG / TIFF.

import type { ImageSource } from './assets';
import { computeLabels } from './layout';
import { CAP_HEIGHT, PT_TO_MM, type ImageItem, type Item, type Page, type Project, type ShapeItem, type TextItem } from './model';

export interface RenderOptions {
  mode: 'preview' | 'export';
  source: (item: ImageItem) => ImageSource | null;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

export const TEXT_ASCENT = 0.905; // Arimo ascender / em
export const LINE_HEIGHT = 1.2;

export function umPerPxOf(item: ImageItem, project: Project): number | undefined {
  return item.umPerPx ?? project.assets[item.assetId]?.umPerPx;
}

function fontAttrs(family: string, sizePt: number, bold: boolean, italic: boolean) {
  return `font-family="${esc(family)}" font-size="${n(sizePt * PT_TO_MM)}"${bold ? ' font-weight="bold"' : ''}${italic ? ' font-style="italic"' : ''}`;
}

function renderImage(it: ImageItem, project: Project, page: Page, opts: RenderOptions): string {
  const src = opts.source(it);
  const c = it.crop;
  let out = '';
  if (src) {
    const smooth = it.pixelated ? ' image-rendering="optimizeSpeed" style="image-rendering:pixelated"' : '';
    out += `<svg x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" viewBox="${n(c.x)} ${n(c.y)} ${n(c.w)} ${n(c.h)}" preserveAspectRatio="none" overflow="hidden">`;
    out += `<image x="${n(src.x)}" y="${n(src.y)}" width="${n(src.w)}" height="${n(src.h)}" preserveAspectRatio="none"${smooth} href="${esc(src.href)}"/>`;
    out += `</svg>`;
  } else if (opts.mode === 'preview') {
    out += `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="#e5e7eb"/>`;
  }

  // Boxes for zoom insets taken from this panel.
  for (const ins of page.items) {
    if (ins.type !== 'image' || ins.insetOf !== it.id || !ins.insetBox.show) continue;
    const sx = it.w / c.w, sy = it.h / c.h;
    let x1 = it.x + (ins.crop.x - c.x) * sx, y1 = it.y + (ins.crop.y - c.y) * sy;
    let x2 = x1 + ins.crop.w * sx, y2 = y1 + ins.crop.h * sy;
    x1 = Math.max(x1, it.x); y1 = Math.max(y1, it.y);
    x2 = Math.min(x2, it.x + it.w); y2 = Math.min(y2, it.y + it.h);
    if (x2 <= x1 || y2 <= y1) continue;
    const sw = ins.insetBox.widthPt * PT_TO_MM;
    out += `<rect x="${n(x1 + sw / 2)}" y="${n(y1 + sw / 2)}" width="${n(Math.max(0, x2 - x1 - sw))}" height="${n(Math.max(0, y2 - y1 - sw))}" fill="none" stroke="${esc(ins.insetBox.color)}" stroke-width="${n(sw)}"/>`;
  }

  if (it.border.show) {
    const sw = it.border.widthPt * PT_TO_MM;
    out += `<rect x="${n(it.x + sw / 2)}" y="${n(it.y + sw / 2)}" width="${n(it.w - sw)}" height="${n(it.h - sw)}" fill="none" stroke="${esc(it.border.color)}" stroke-width="${n(sw)}"/>`;
  }

  const sb = it.scaleBar;
  const um = umPerPxOf(it, project);
  if (sb.enabled && um && um > 0) {
    const len = (sb.lengthUm / um) * (it.w / c.w);
    const th = sb.thicknessMm;
    const right = sb.position.endsWith('r');
    const bottom = sb.position.startsWith('b');
    const x = right ? it.x + it.w - sb.marginMm - len : it.x + sb.marginMm;
    const fs = sb.fontPt * PT_TO_MM;
    const textH = sb.showText ? fs * CAP_HEIGHT + 0.6 : 0;
    const y = bottom ? it.y + it.h - sb.marginMm - th : it.y + sb.marginMm + textH;
    out += `<rect x="${n(x)}" y="${n(y)}" width="${n(len)}" height="${n(th)}" fill="${esc(sb.color)}"/>`;
    if (sb.showText) {
      const label = sb.text.trim() || formatLength(sb.lengthUm);
      out += `<text x="${n(x + len / 2)}" y="${n(y - 0.6)}" text-anchor="middle" fill="${esc(sb.color)}" ${fontAttrs(project.style.fontFamily, sb.fontPt, false, false)}>${esc(label)}</text>`;
    }
  }
  return out;
}

export function formatLength(um: number): string {
  if (um >= 1000) return `${+(um / 1000).toFixed(3)} mm`;
  if (um < 1) return `${+(um * 1000).toFixed(1)} nm`;
  return `${+um.toFixed(3)} µm`;
}

function renderText(it: TextItem, project: Project): string {
  const fs = it.sizePt * PT_TO_MM;
  const lines = it.text.split('\n');
  const attrs = `${fontAttrs(project.style.fontFamily, it.sizePt, it.bold, it.italic)} fill="${esc(it.color)}" text-anchor="${it.align}"`;
  if (it.vertical) {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    const total = lines.length * fs * LINE_HEIGHT;
    const tsp = lines
      .map((l, i) => `<tspan x="${n(cx)}" y="${n(cy - total / 2 + fs * TEXT_ASCENT + i * fs * LINE_HEIGHT)}">${esc(l) || ' '}</tspan>`)
      .join('');
    return `<text transform="rotate(-90 ${n(cx)} ${n(cy)})" ${attrs.replace(/text-anchor="[^"]*"/, 'text-anchor="middle"')}>${tsp}</text>`;
  }
  const ax = it.align === 'start' ? it.x : it.align === 'middle' ? it.x + it.w / 2 : it.x + it.w;
  const tsp = lines
    .map((l, i) => `<tspan x="${n(ax)}" y="${n(it.y + fs * TEXT_ASCENT + i * fs * LINE_HEIGHT)}">${esc(l) || ' '}</tspan>`)
    .join('');
  return `<text ${attrs}>${tsp}</text>`;
}

function renderShape(it: ShapeItem): string {
  const sw = it.strokePt * PT_TO_MM;
  const dash = it.dashed ? ` stroke-dasharray="${n(sw * 4)} ${n(sw * 3)}"` : '';
  const stroke = `stroke="${esc(it.stroke)}" stroke-width="${n(sw)}"${dash}`;
  switch (it.type) {
    case 'rect':
      return `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="${esc(it.fill)}" ${stroke}/>`;
    case 'ellipse':
      return `<ellipse cx="${n(it.x + it.w / 2)}" cy="${n(it.y + it.h / 2)}" rx="${n(Math.abs(it.w / 2))}" ry="${n(Math.abs(it.h / 2))}" fill="${esc(it.fill)}" ${stroke}/>`;
    case 'line':
      return `<line x1="${n(it.x)}" y1="${n(it.y)}" x2="${n(it.x + it.w)}" y2="${n(it.y + it.h)}" stroke-linecap="round" ${stroke}/>`;
    case 'arrow': {
      const x2 = it.x + it.w, y2 = it.y + it.h;
      const L = Math.hypot(it.w, it.h) || 1;
      const ux = it.w / L, uy = it.h / L;
      const head = Math.min(L * 0.6, Math.max(1.4, sw * 5));
      const half = head * 0.45;
      const bx = x2 - ux * head, by = y2 - uy * head;
      const p = `${n(x2)},${n(y2)} ${n(bx - uy * half)},${n(by + ux * half)} ${n(bx + uy * half)},${n(by - ux * half)}`;
      return `<line x1="${n(it.x)}" y1="${n(it.y)}" x2="${n(bx + ux * 0.01)}" y2="${n(by + uy * 0.01)}" ${stroke}/><polygon points="${p}" fill="${esc(it.stroke)}"/>`;
    }
  }
}

export function renderItem(it: Item, project: Project, page: Page, opts: RenderOptions): string {
  switch (it.type) {
    case 'image':
      return renderImage(it, project, page, opts);
    case 'text':
      return renderText(it, project);
    case 'placeholder':
      return opts.mode === 'preview'
        ? `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="#f3f4f6" stroke="#9ca3af" stroke-width="0.25" stroke-dasharray="1 1"/>` +
            `<text x="${n(it.x + it.w / 2)}" y="${n(it.y + it.h / 2 + 1)}" text-anchor="middle" font-family="Arimo" font-size="3" fill="#9ca3af">Drop image</text>`
        : '';
    default:
      return renderShape(it);
  }
}

export function renderLabels(page: Page, project: Project, mode: RenderOptions['mode'] = 'preview'): string {
  const st = project.style;
  const labels = computeLabels(page, st.labelFormat);
  const fs = st.labelSizePt * PT_TO_MM;
  let out = '';
  for (const it of page.items) {
    const text = labels.get(it.id);
    if (!text) continue;
    // Empty placeholders keep their letter (so lettering is stable) but print nothing.
    if (mode === 'export' && it.type === 'placeholder') continue;
    let x: number, y: number, color: string;
    if (st.labelPosition === 'inside') {
      x = it.x + 1.2 + st.labelOffsetMm.x;
      y = it.y + 1.2 + fs * CAP_HEIGHT + st.labelOffsetMm.y;
      color = st.labelInsideColor;
    } else {
      x = it.x + st.labelOffsetMm.x;
      y = it.y - 1.0 + st.labelOffsetMm.y;
      color = st.labelColor;
    }
    out += `<text x="${n(x)}" y="${n(y)}" fill="${esc(color)}" ${fontAttrs(st.fontFamily, st.labelSizePt, st.labelBold, false)}>${esc(text)}</text>`;
  }
  return out;
}

/** Inner SVG content of a page (no root element). */
export function renderPageBody(page: Page, project: Project, opts: RenderOptions): string {
  let out = '';
  if (page.background && page.background !== 'none')
    out += `<rect width="${n(page.widthMm)}" height="${n(page.heightMm)}" fill="${esc(page.background)}"/>`;
  for (const it of page.items) out += renderItem(it, project, page, opts);
  out += renderLabels(page, project, opts.mode);
  return out;
}

export function renderPage(page: Page, project: Project, opts: RenderOptions): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(page.widthMm)}mm" height="${n(page.heightMm)}mm" viewBox="0 0 ${n(page.widthMm)} ${n(page.heightMm)}">` +
    renderPageBody(page, project, opts) +
    `</svg>`
  );
}

/** Approximate text box size (mm) using the loaded web font. */
let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
export function measureText(it: Pick<TextItem, 'text' | 'sizePt' | 'bold' | 'italic'>, family: string): { w: number; h: number } {
  measureCtx ??= new OffscreenCanvas(1, 1).getContext('2d');
  const px = 100;
  const lines = it.text.split('\n');
  let w = 0;
  if (measureCtx) {
    measureCtx.font = `${it.italic ? 'italic ' : ''}${it.bold ? 'bold ' : ''}${px}px '${family}'`;
    for (const l of lines) w = Math.max(w, measureCtx.measureText(l).width);
  } else {
    w = Math.max(...lines.map((l) => l.length)) * px * 0.55;
  }
  const fs = it.sizePt * PT_TO_MM;
  return { w: (w / px) * fs, h: fs * (TEXT_ASCENT + 0.25 + (lines.length - 1) * LINE_HEIGHT) };
}

// One render path for both the on-screen editor and every export format
// (preview = object URLs, export = self-contained data URIs). The output is a
// plain SVG in millimetre user units, which the WASM engine converts to
// PDF / PNG / TIFF.

import type { ImageSource } from './assets';
import type { Rect } from './model';
import { pathOf } from './groups';
import { mathSize, mathSvg, texOf } from './math';
import { isArea, outline, toPage } from './rois';
import { bbox, computeLabels, unionBox } from './layout';
import { colorAt, niceTicks } from './colormaps';
import { CAP_HEIGHT, isLabelled, PT_TO_MM, UNIT_UM, type ArrowHead, type ColorbarItem, type IconItem, type ImageItem, type Item, type Page, type Project, type ScaleUnit, type ShapeItem, type TextItem } from './model';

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

/** Quoted family with Arimo, then the maths symbol font, as fallbacks (same order as the exporter). */
export const familyList = (family: string) =>
  `${family === 'Arimo' ? 'Arimo' : `'${family.replace(/['"\\]/g, '')}', Arimo`}, 'Noto Sans Math'`;

function fontAttrs(family: string, sizePt: number, bold: boolean, italic: boolean) {
  return `font-family="${esc(familyList(family))}" font-size="${n(sizePt * PT_TO_MM)}"${bold ? ' font-weight="bold"' : ''}${italic ? ' font-style="italic"' : ''}`;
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

  if (it.rois?.length) out += renderRois(it, project);

  if (it.border.show) {
    const sw = it.border.widthPt * PT_TO_MM;
    out += `<rect x="${n(it.x + sw / 2)}" y="${n(it.y + sw / 2)}" width="${n(it.w - sw)}" height="${n(it.h - sw)}" fill="none" stroke="${esc(it.border.color)}" stroke-width="${n(sw)}"/>`;
  }

  out += renderScaleBar(it, project);
  return out;
}

/** Scale-bar label: µm switches to nm / mm automatically; other units are kept as chosen. */
export function formatLength(um: number, unit: ScaleUnit = 'µm'): string {
  if (unit === 'µm') {
    if (um >= 1000) return `${+(um / 1000).toFixed(3)} mm`;
    if (um < 1) return `${+(um * 1000).toFixed(1)} nm`;
    return `${+um.toFixed(3)} µm`;
  }
  return `${+(um / UNIT_UM[unit]).toPrecision(4)} ${unit}`;
}

/** Source pixels per scale-bar length unit: physical units need a calibration, px does not. */
function srcPerUm(it: ImageItem, project: Project): number | undefined {
  if ((it.scaleBar.unit ?? 'µm') === 'px') return 1;
  const um = umPerPxOf(it, project);
  return um && um > 0 ? 1 / um : undefined;
}

/** A "nice" bar length (1, 2 or 5 × 10ⁿ in the chosen unit) about a fifth of the visible panel. */
export function niceScaleLength(it: ImageItem, project: Project): number | undefined {
  const k = srcPerUm(it, project);
  if (!k) return undefined;
  const unit = it.scaleBar.unit ?? 'µm';
  const span = (it.scaleBar.vertical ? it.crop.h : it.crop.w) / k / UNIT_UM[unit];
  const target = span / 5;
  const p = 10 ** Math.floor(Math.log10(target));
  const m = target / p;
  const nice = (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  return +(nice * UNIT_UM[unit]).toPrecision(6);
}

function renderScaleBar(it: ImageItem, project: Project): string {
  const sb = it.scaleBar;
  const k = srcPerUm(it, project);
  if (!sb.enabled || !k) return '';
  const c = it.crop;
  const unit = sb.unit ?? 'µm';
  const len = sb.lengthUm * k * (sb.vertical ? it.h / c.h : it.w / c.w);
  const th = sb.thicknessMm;
  const m = sb.marginMm;
  const gap = 0.6;
  const right = sb.position.endsWith('r');
  const bottom = sb.position.startsWith('b');
  const fs = sb.fontPt * PT_TO_MM;
  const cap = fs * CAP_HEIGHT;
  const label = sb.text.trim() || formatLength(sb.lengthUm, unit);
  const font = fontAttrs(project.style.fontFamily, sb.fontPt, false, false);
  const tw = sb.showText && sb.box ? measureText({ text: label, sizePt: sb.fontPt, bold: false, italic: false }, project.style.fontFamily).w : 0;
  let bar: { x: number; y: number; w: number; h: number };
  let text = '';
  let box: { x: number; y: number; w: number; h: number };
  if (!sb.vertical) {
    const textH = sb.showText ? cap + gap : 0;
    const x = right ? it.x + it.w - m - len : it.x + m;
    let barY: number, base: number;
    if (bottom) {
      const edge = it.y + it.h - m;
      if (sb.textBelow) { barY = edge - textH - th; base = edge; }
      else { barY = edge - th; base = barY - gap; }
    } else {
      const edge = it.y + m;
      if (sb.textBelow) { barY = edge; base = edge + th + gap + cap; }
      else { base = edge + cap; barY = edge + textH; }
    }
    bar = { x, y: barY, w: len, h: th };
    const top = Math.min(barY, sb.showText ? base - cap : barY);
    const bot = Math.max(barY + th, sb.showText ? base : barY + th);
    const w = Math.max(len, tw);
    box = { x: x + len / 2 - w / 2, y: top, w, h: bot - top };
    if (sb.showText) text = `<text x="${n(x + len / 2)}" y="${n(base)}" text-anchor="middle" fill="${esc(sb.color)}" ${font}>${esc(label)}</text>`;
  } else {
    const x = right ? it.x + it.w - m - th : it.x + m;
    const y = bottom ? it.y + it.h - m - len : it.y + m;
    bar = { x, y, w: th, h: len };
    // Label reads bottom-to-top on the inner side of the bar.
    const bx = right ? x - gap : x + th + gap + cap;
    const cy = y + len / 2;
    if (sb.showText) text = `<text transform="translate(${n(bx)} ${n(cy)}) rotate(-90)" text-anchor="middle" fill="${esc(sb.color)}" ${font}>${esc(label)}</text>`;
    const left = right ? (sb.showText ? bx - cap : x) : x;
    const rgt = right ? x + th : sb.showText ? bx : x + th;
    const h = Math.max(len, tw);
    box = { x: left, y: cy - h / 2, w: rgt - left, h };
  }
  let out = '';
  if (sb.box) {
    const p = 0.6;
    out += `<rect x="${n(box.x - p)}" y="${n(box.y - p)}" width="${n(box.w + 2 * p)}" height="${n(box.h + 2 * p)}" rx="${n(p / 2)}" fill="${esc(sb.box.color)}" fill-opacity="${n(sb.box.opacity)}"/>`;
  }
  out += `<rect x="${n(bar.x)}" y="${n(bar.y)}" width="${n(bar.w)}" height="${n(bar.h)}" fill="${esc(sb.color)}"/>` + text;
  return out;
}

// ---------- rich text: x^2, Ca^{2+}, H_{2}O, \\^ and \\_ for literals ----------

export interface Run {
  text: string;
  script: 0 | 1 | -1; // 0 normal, 1 superscript, -1 subscript
}

/** Split a line into normal / superscript / subscript runs. */
export function parseRich(line: string): Run[] {
  const runs: Run[] = [];
  let cur = '';
  const push = (text: string, script: Run['script']) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.script === script) last.text += text;
    else runs.push({ text, script });
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && (line[i + 1] === '^' || line[i + 1] === '_')) {
      cur += line[++i];
      continue;
    }
    if ((ch === '^' || ch === '_') && line[i + 1] === '{') {
      const end = line.indexOf('}', i + 2);
      if (end > 0) {
        push(cur, 0);
        cur = '';
        push(line.slice(i + 2, end), ch === '^' ? 1 : -1);
        i = end;
        continue;
      }
    }
    if (ch === '^') {
      const m = /^[0-9+\-−]+/.exec(line.slice(i + 1));
      if (m) {
        push(cur, 0);
        cur = '';
        push(m[0], 1);
        i += m[0].length;
        continue;
      }
    }
    cur += ch;
  }
  push(cur, 0);
  return runs;
}

export const SCRIPT_SCALE = 0.7;
const SUP_SHIFT = 0.33;
const SUB_SHIFT = 0.18;

/** Text runs as SVG tspans (inside a positioned line tspan). */
function richSpans(line: string, fsMm: number): string {
  const runs = parseRich(line);
  if (!runs.length) return ' ';
  let shift = 0;
  let out = '';
  for (const r of runs) {
    const target = r.script === 1 ? -SUP_SHIFT * fsMm : r.script === -1 ? SUB_SHIFT * fsMm : 0;
    const dy = target - shift;
    shift = target;
    const size = r.script ? ` font-size="${n(fsMm * SCRIPT_SCALE)}"` : '';
    if (!dy && !size) out += esc(r.text);
    else out += `<tspan${dy ? ` dy="${n(dy)}"` : ''}${size}>${esc(r.text)}</tspan>`;
  }
  return out;
}

/** Text with markup removed (for accessibility / search). */
export const plainText = (s: string) => s.split('\n').map((l) => parseRich(l).map((r) => r.text).join('')).join('\n');

function renderText(it: TextItem, project: Project): string {
  const fs = it.sizePt * PT_TO_MM;
  // LaTeX: typeset paths (a stale or missing render shows the source until it is typeset).
  if (it.latex && it.math && it.math.tex === texOf(it)) {
    const { w, h } = mathSize(it.math, fs);
    if (it.vertical) {
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      return `<g transform="rotate(-90 ${n(cx)} ${n(cy)})">${mathSvg(it.math, cx - w / 2, cy - h / 2, fs, esc(it.color))}</g>`;
    }
    const x = it.align === 'start' ? it.x : it.align === 'middle' ? it.x + it.w / 2 - w / 2 : it.x + it.w - w;
    return mathSvg(it.math, x, it.y, fs, esc(it.color));
  }
  const lines = it.text.split('\n');
  const attrs = `${fontAttrs(it.fontFamily ?? project.style.fontFamily, it.sizePt, it.bold, it.italic)} fill="${esc(it.color)}" text-anchor="${it.align}"`;
  if (it.vertical) {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    const total = lines.length * fs * LINE_HEIGHT;
    const tsp = lines
      .map((l, i) => `<tspan x="${n(cx)}" y="${n(cy - total / 2 + fs * TEXT_ASCENT + i * fs * LINE_HEIGHT)}">${richSpans(l, fs)}</tspan>`)
      .join('');
    return `<text transform="rotate(-90 ${n(cx)} ${n(cy)})" ${attrs.replace(/text-anchor="[^"]*"/, 'text-anchor="middle"')}>${tsp}</text>`;
  }
  const ax = it.align === 'start' ? it.x : it.align === 'middle' ? it.x + it.w / 2 : it.x + it.w;
  const tsp = lines
    .map((l, i) => `<tspan x="${n(ax)}" y="${n(it.y + fs * TEXT_ASCENT + i * fs * LINE_HEIGHT)}">${richSpans(l, fs)}</tspan>`)
    .join('');
  return `<text ${attrs}>${tsp}</text>`;
}

/** ROIs of a panel, clipped to it; names (optional) at the top-left of each. */
export function renderRois(it: ImageItem, project: Project): string {
  let body = '', names = '';
  const fsPt = Math.max(project.style.minFontPt, project.style.textSizePt - 1);
  for (const r of it.rois ?? []) {
    const sw = r.widthPt * PT_TO_MM;
    const dash = r.dashed ? ` stroke-dasharray="${n(sw * 4)} ${n(sw * 3)}"` : '';
    const stroke = `stroke="${esc(r.color)}" stroke-width="${n(sw)}" stroke-linejoin="round" stroke-linecap="round"${dash}`;
    const p = outline(r).map((q) => toPage(it, q));
    if (!p.length) continue;
    if (r.kind === 'point') {
      const rad = Math.max(0.5, sw * 1.6);
      for (const [x, y] of p) body += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(rad)}" fill="${esc(r.fill ?? r.color)}" stroke="#ffffff" stroke-width="${n(rad * 0.35)}"/>`;
    } else {
      const pts = p.map(([x, y]) => `${n(x)},${n(y)}`).join(' ');
      const fill = r.fill && isArea(r.kind) ? `fill="${esc(r.fill)}" fill-opacity="0.3"` : 'fill="none"';
      body += isArea(r.kind) ? `<polygon points="${pts}" ${fill} ${stroke}/>` : `<polyline points="${pts}" fill="none" ${stroke}/>`;
    }
    if (it.roiNames && r.name) {
      const x = Math.min(...p.map((q) => q[0])), y = Math.min(...p.map((q) => q[1]));
      names += `<text x="${n(x)}" y="${n(Math.max(it.y + fsPt * PT_TO_MM * CAP_HEIGHT + 0.4, y - 0.6))}" fill="${esc(r.color)}" ${fontAttrs(project.style.fontFamily, fsPt, false, false)}>${esc(r.name)}</text>`;
    }
  }
  return `<svg x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" viewBox="${n(it.x)} ${n(it.y)} ${n(it.w)} ${n(it.h)}" overflow="hidden">${body}${names}</svg>`;
}

/** Library icon: uniformly scaled to fit its box, centred. */
export function renderIcon(it: IconItem): string {
  const s = Math.min(it.w, it.h) / 48;
  const x = it.x + (it.w - 48 * s) / 2, y = it.y + (it.h - 48 * s) / 2;
  const paths = it.paths.map((d) => (d[0] === '!' ? `<path fill-rule="evenodd" d="${esc(d.slice(1))}"/>` : `<path d="${esc(d)}"/>`)).join('');
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${+s.toFixed(5)})" fill="${esc(it.color)}">${paths}</g>`;
}

/** Significance bracket: text centred above a bar with down-ticks at both ends. */
function renderBracket(it: ShapeItem, project: Project, sw: number, stroke: string): string {
  const fsPt = it.fontPt ?? project.style.textSizePt;
  const fs = fsPt * PT_TO_MM;
  const cap = fs * CAP_HEIGHT;
  const text = (it.text ?? '').trim();
  const top = it.y + (text ? cap + 0.7 : 0);
  const bot = Math.max(top, it.y + it.h);
  const x1 = it.x, x2 = it.x + it.w;
  let out = `<polyline points="${n(x1)},${n(bot)} ${n(x1)},${n(top)} ${n(x2)},${n(top)} ${n(x2)},${n(bot)}" fill="none" stroke-linejoin="miter" ${stroke}/>`;
  if (text)
    out += `<text x="${n((x1 + x2) / 2)}" y="${n(it.y + cap)}" text-anchor="middle" fill="${esc(it.stroke)}" ${fontAttrs(project.style.fontFamily, fsPt, false, false)}>${richSpans(text, fs)}</text>`;
  return out;
}

/** Tick label: as many decimals as the tick step needs, typographic minus. */
export function formatTick(v: number, step: number): string {
  const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(Math.abs(step) || 1) + 1e-9)));
  const s = Math.abs(v) < 1e-12 ? '0' : Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(1) : v.toFixed(d);
  return s.replace('-', '−');
}

export function colorbarTicks(it: ColorbarItem): { v: number; t: number; label: string }[] {
  const lo = Math.min(it.min, it.max), hi = Math.max(it.min, it.max);
  const span = it.max - it.min || 1;
  const vals = it.ticks > 1 ? niceTicks(lo, hi, it.ticks) : [it.min, it.max];
  const step = vals.length > 1 ? Math.abs(vals[1] - vals[0]) : Math.abs(span);
  return vals.map((v) => ({ v, t: (v - it.min) / span, label: formatTick(v, step) }));
}

function renderColorbar(it: ColorbarItem, project: Project): string {
  const fs = it.fontPt * PT_TO_MM;
  const cap = fs * CAP_HEIGHT;
  const tick = 0.8, gap = 0.5;
  const ticks = colorbarTicks(it).filter((k) => k.t >= -1e-9 && k.t <= 1 + 1e-9);
  const font = fontAttrs(project.style.fontFamily, it.fontPt, false, false);
  const sw = Math.max(0.1, it.outlinePt) * PT_TO_MM;
  const gid = `cb-${it.id}`;
  const stops = Array.from({ length: 17 }, (_, i) => `<stop offset="${n(i / 16)}" stop-color="${colorAt(it.cmap, i / 16, it.reverse)}"/>`).join('');
  let bar: Rect;
  let out = '';
  if (!it.vertical) {
    const titleH = it.label ? cap + gap * 1.6 : 0;
    const by = it.y + titleH;
    const bh = Math.max(0.5, it.h - titleH - (ticks.length ? tick + gap + cap : 0));
    bar = { x: it.x, y: by, w: it.w, h: bh };
    out += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient></defs>`;
    if (it.label) out += `<text x="${n(it.x + it.w / 2)}" y="${n(it.y + cap)}" text-anchor="middle" fill="${esc(it.color)}" ${font}>${richSpans(it.label, fs)}</text>`;
    for (const k of ticks) {
      const x = it.x + k.t * it.w;
      out += `<line x1="${n(x)}" y1="${n(by + bh)}" x2="${n(x)}" y2="${n(by + bh + tick)}" stroke="${esc(it.color)}" stroke-width="${n(sw)}"/>`;
      const anchor = k.t < 0.02 ? 'start' : k.t > 0.98 ? 'end' : 'middle';
      out += `<text x="${n(x)}" y="${n(by + bh + tick + gap + cap)}" text-anchor="${anchor}" fill="${esc(it.color)}" ${font}>${esc(k.label)}</text>`;
    }
  } else {
    const labelW = Math.max(0, ...ticks.map((k) => measureText({ text: k.label, sizePt: it.fontPt, bold: false, italic: false }, project.style.fontFamily).w));
    const titleW = it.label ? cap + gap * 1.6 : 0;
    const bw = Math.max(0.8, it.w - titleW - (ticks.length ? tick + gap + labelW : 0));
    bar = { x: it.x, y: it.y, w: bw, h: it.h };
    out += `<defs><linearGradient id="${gid}" x1="0" y1="1" x2="0" y2="0">${stops}</linearGradient></defs>`;
    for (const k of ticks) {
      const y = it.y + it.h - k.t * it.h;
      out += `<line x1="${n(it.x + bw)}" y1="${n(y)}" x2="${n(it.x + bw + tick)}" y2="${n(y)}" stroke="${esc(it.color)}" stroke-width="${n(sw)}"/>`;
      const base = k.t < 0.02 ? y : k.t > 0.98 ? y + cap : y + cap / 2;
      out += `<text x="${n(it.x + bw + tick + gap)}" y="${n(base)}" fill="${esc(it.color)}" ${font}>${esc(k.label)}</text>`;
    }
    if (it.label) {
      const cx = it.x + it.w, cy = it.y + it.h / 2;
      out += `<text transform="translate(${n(cx)} ${n(cy)}) rotate(-90)" text-anchor="middle" fill="${esc(it.color)}" ${font}>${richSpans(it.label, fs)}</text>`;
    }
  }
  out += `<rect x="${n(bar.x)}" y="${n(bar.y)}" width="${n(bar.w)}" height="${n(bar.h)}" fill="url(#${gid})"${it.outlinePt > 0 ? ` stroke="${esc(it.color)}" stroke-width="${n(it.outlinePt * PT_TO_MM)}"` : ''}/>`;
  return out;
}

function renderShape(it: ShapeItem, project: Project): string {
  const sw = it.strokePt * PT_TO_MM;
  const dash = it.dashed ? ` stroke-dasharray="${n(sw * 4)} ${n(sw * 3)}"` : '';
  const stroke = `stroke="${esc(it.stroke)}" stroke-width="${n(sw)}"${dash}`;
  switch (it.type) {
    case 'rect':
      return `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="${esc(it.fill)}" ${stroke}/>`;
    case 'ellipse':
      return `<ellipse cx="${n(it.x + it.w / 2)}" cy="${n(it.y + it.h / 2)}" rx="${n(Math.abs(it.w / 2))}" ry="${n(Math.abs(it.h / 2))}" fill="${esc(it.fill)}" ${stroke}/>`;
    case 'line':
    case 'arrow':
      return renderLine(it, sw, stroke);
    case 'bracket':
      return renderBracket(it, project, sw, stroke);
  }
}

/** Head geometry at tip (x, y) pointing along (ux, uy); returns SVG and how far to pull the line back. */
function arrowHead(kind: ArrowHead, x: number, y: number, ux: number, uy: number, size: number, sw: number, color: string): { svg: string; inset: number } {
  const nx = -uy, ny = ux;
  const half = size * 0.45;
  const bx = x - ux * size, by = y - uy * size;
  const pt = (px: number, py: number) => `${n(px)},${n(py)}`;
  switch (kind) {
    case 'filled':
      return { svg: `<polygon points="${pt(x, y)} ${pt(bx + nx * half, by + ny * half)} ${pt(bx - nx * half, by - ny * half)}" fill="${esc(color)}"/>`, inset: size * 0.9 };
    case 'stealth': {
      const kx = x - ux * size * 0.62, ky = y - uy * size * 0.62;
      return { svg: `<polygon points="${pt(x, y)} ${pt(bx + nx * half, by + ny * half)} ${pt(kx, ky)} ${pt(bx - nx * half, by - ny * half)}" fill="${esc(color)}"/>`, inset: size * 0.6 };
    }
    case 'open':
      return { svg: `<polyline points="${pt(bx + nx * half, by + ny * half)} ${pt(x, y)} ${pt(bx - nx * half, by - ny * half)}" fill="none" stroke="${esc(color)}" stroke-width="${n(sw)}" stroke-linejoin="miter" stroke-linecap="round"/>`, inset: 0 };
    case 'bar':
      return { svg: `<line x1="${n(x + nx * half)}" y1="${n(y + ny * half)}" x2="${n(x - nx * half)}" y2="${n(y - ny * half)}" stroke="${esc(color)}" stroke-width="${n(sw)}"/>`, inset: 0 };
    case 'dot': {
      const r = size * 0.32;
      return { svg: `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${esc(color)}"/>`, inset: r };
    }
    default:
      return { svg: '', inset: 0 };
  }
}

function renderLine(it: ShapeItem, sw: number, stroke: string): string {
  const x1 = it.x, y1 = it.y, x2 = it.x + it.w, y2 = it.y + it.h;
  const L = Math.hypot(it.w, it.h) || 1;
  const ux = it.w / L, uy = it.h / L;
  const headK: ArrowHead = it.head ?? (it.type === 'arrow' ? 'filled' : 'none');
  const tailK: ArrowHead = it.tail ?? 'none';
  const both = headK !== 'none' && tailK !== 'none';
  const size = Math.min(L * (both ? 0.4 : 0.6), Math.max(1.4, sw * 5) * (it.headScale ?? 1));
  const h = arrowHead(headK, x2, y2, ux, uy, size, sw, it.stroke);
  const t = arrowHead(tailK, x1, y1, -ux, -uy, size, sw, it.stroke);
  const cap = headK === 'none' && tailK === 'none' ? ' stroke-linecap="round"' : '';
  const line = `<line x1="${n(x1 + ux * t.inset)}" y1="${n(y1 + uy * t.inset)}" x2="${n(x2 - ux * h.inset)}" y2="${n(y2 - uy * h.inset)}"${cap} ${stroke}/>`;
  return line + h.svg + t.svg;
}

export function renderItem(it: Item, project: Project, page: Page, opts: RenderOptions): string {
  const body = renderItemBody(it, project, page, opts);
  const deg = it.rotation ?? 0;
  if (!deg || !body) return body;
  return `<g transform="rotate(${n(deg)} ${n(it.x + it.w / 2)} ${n(it.y + it.h / 2)})">${body}</g>`;
}

function renderItemBody(it: Item, project: Project, page: Page, opts: RenderOptions): string {
  switch (it.type) {
    case 'image':
      return renderImage(it, project, page, opts);
    case 'text':
      return renderText(it, project);
    case 'placeholder':
      return opts.mode === 'preview'
        ? `<rect x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}" fill="#f3f4f6" stroke="#9ca3af" stroke-width="0.25" stroke-dasharray="1 1"/>` +
            `<text x="${n(it.x + it.w / 2)}" y="${n(it.y + it.h / 2 + 1)}" text-anchor="middle" font-family="Arimo" font-size="3" fill="#9ca3af">Click or drop image</text>`
        : '';
    case 'colorbar':
      return renderColorbar(it, project);
    case 'icon':
      return renderIcon(it);
    default:
      return renderShape(it, project);
  }
}

export interface LabelPos {
  id: string;
  text: string;
  /** Baseline start, mm. */
  x: number;
  y: number;
  color: string;
}

/** Where each panel letter goes (baseline start), as drawn by renderLabels. */
export function labelPositions(page: Page, project: Project, mode: RenderOptions['mode'] = 'preview'): LabelPos[] {
  const st = project.style;
  const labels = computeLabels(page, st.labelFormat);
  const fs = st.labelSizePt * PT_TO_MM;
  const out: LabelPos[] = [];
  for (const it of page.items) {
    const text = labels.get(it.id);
    if (!text || it.hidden) continue;
    // Empty placeholders keep their letter (so lettering is stable) but print nothing.
    if (mode === 'export' && it.type === 'placeholder') continue;
    let b = bbox(it);
    // A blot and its lane labels / markers: the letter goes at the top-left of the whole block.
    if (st.labelPosition !== 'inside' && isLabelled(it) && it.label.block) {
      const p = pathOf(it);
      const block = p.length ? page.items.filter((i) => !i.hidden && i.type !== 'image' && i.type !== 'placeholder' && p.every((g, k) => pathOf(i)[k] === g)) : [];
      if (block.length) b = unionBox([it, ...block]);
    }
    if (st.labelPosition === 'inside')
      out.push({ id: it.id, text, x: b.x + 1.2 + st.labelOffsetMm.x, y: b.y + 1.2 + fs * CAP_HEIGHT + st.labelOffsetMm.y, color: st.labelInsideColor });
    else out.push({ id: it.id, text, x: b.x + st.labelOffsetMm.x, y: b.y - 1.0 + st.labelOffsetMm.y, color: st.labelColor });
  }
  return out;
}

export function renderLabels(page: Page, project: Project, mode: RenderOptions['mode'] = 'preview'): string {
  const st = project.style;
  return labelPositions(page, project, mode)
    .map((l) => `<text x="${n(l.x)}" y="${n(l.y)}" fill="${esc(l.color)}" ${fontAttrs(st.fontFamily, st.labelSizePt, st.labelBold, false)}>${esc(l.text)}</text>`)
    .join('');
}

/** Inner SVG content of a page (no root element). */
export function renderPageBody(page: Page, project: Project, opts: RenderOptions): string {
  let out = '';
  if (page.background && page.background !== 'none')
    out += `<rect width="${n(page.widthMm)}" height="${n(page.heightMm)}" fill="${esc(page.background)}"/>`;
  for (const it of page.items) if (!it.hidden) out += renderItem(it, project, page, opts);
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
export function measureText(it: Pick<TextItem, 'text' | 'sizePt' | 'bold' | 'italic'> & { fontFamily?: string }, family: string): { w: number; h: number } {
  family = it.fontFamily ?? family;
  if (!measureCtx && typeof OffscreenCanvas !== 'undefined') measureCtx = new OffscreenCanvas(1, 1).getContext('2d');
  const px = 100;
  const lines = it.text.split('\n');
  let w = 0;
  if (measureCtx) {
    measureCtx.font = `${it.italic ? 'italic ' : ''}${it.bold ? 'bold ' : ''}${px}px ${familyList(family)}`;
    for (const l of lines) {
      let lw = 0;
      for (const r of parseRich(l)) lw += measureCtx.measureText(r.text).width * (r.script ? SCRIPT_SCALE : 1);
      w = Math.max(w, lw);
    }
  } else {
    w = Math.max(...lines.map((l) => plainText(l).length)) * px * 0.55;
  }
  const fs = it.sizePt * PT_TO_MM;
  return { w: (w / px) * fs, h: fs * (TEXT_ASCENT + 0.25 + (lines.length - 1) * LINE_HEIGHT) };
}

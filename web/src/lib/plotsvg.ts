// Imported SVG plots (matplotlib, R, ggplot2, Inkscape…): find the plotting frame (the axes box)
// and apply text and colour edits. Edits are always applied to the original file, so they can be undone
// or changed later. The geometry helpers here are pure; the DOM helpers need a browser.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A text change. Outlined text (matplotlib's default) is redrawn as real text at x, y (the unit's own coordinates). */
export interface TextEdit {
  text: string;
  x?: number;
  y?: number;
  size?: number;
  /** Degrees; -90 for a y-axis title. */
  rotate?: number;
  fill?: string;
  /** Which end of the text sits at x (default the middle). */
  anchor?: 'start' | 'end';
}
export interface PlotEdits {
  /** Keyed by the text's index in document order (see textUnits). */
  texts?: Record<string, TextEdit>;
  /** Original colour (#rrggbb) → new colour. */
  colors?: Record<string, string>;
}

export const hasEdits = (e?: PlotEdits): boolean => !!e && (Object.keys(e.texts ?? {}).length > 0 || Object.keys(e.colors ?? {}).length > 0);

// ---------- colours ----------

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080',
  orange: '#ffa500', purple: '#800080', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', darkgray: '#a9a9a9', darkgrey: '#a9a9a9',
  lightgray: '#d3d3d3', lightgrey: '#d3d3d3', navy: '#000080', darkred: '#8b0000', darkblue: '#00008b', darkgreen: '#006400', brown: '#a52a2a', pink: '#ffc0cb',
};
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** Any CSS colour this module understands, as #rrggbb (alpha dropped); null for none, gradients and unknown names. */
export function normColor(v: string): string | null {
  const s = v.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    const h = m[1];
    if (h.length === 3 || h.length === 4) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    if (h.length === 6 || h.length === 8) return `#${h.slice(0, 6)}`;
    return null;
  }
  m = s.match(/^rgba?\(\s*([\d.]+)(%?)[\s,]+([\d.]+)(%?)[\s,]+([\d.]+)(%?)/);
  if (m) {
    const c = (v: string, pct: string) => (pct ? (Number(v) * 255) / 100 : Number(v));
    return `#${hex2(c(m[1], m[2]))}${hex2(c(m[3], m[4]))}${hex2(c(m[5], m[6]))}`;
  }
  return NAMED[s] ?? null;
}

// fill="…", stroke: …, stop-color… in attributes, style attributes and <style> sheets.
const COLOR_RE = /(\b(?:fill|stroke|stop-color|flood-color|lighting-color|color)\s*(?:=\s*["']\s*|:\s*))(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|[a-zA-Z]+)/g;

/** Colours used in the plot, most used first. */
export function plotColors(svg: string): { color: string; count: number }[] {
  const n = new Map<string, number>();
  for (const m of svg.matchAll(COLOR_RE)) {
    const c = normColor(m[2]);
    if (c) n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count);
}

/** Replace colours everywhere (map keys and values are #rrggbb). */
export function recolor(svg: string, map: Record<string, string>): string {
  if (!Object.keys(map).length) return svg;
  return svg.replace(COLOR_RE, (all, pre: string, val: string) => {
    const c = normColor(val);
    const to = c ? map[c] : undefined;
    return to && to !== c ? pre + to : all;
  });
}

/** Grey, black and white (often axes and text) — listed after the series colours. */
export function isNeutral(c: string): boolean {
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) < 12;
}

// ---------- geometry ----------

/** Straight segments of a path (M, L, H, V, Z); null when it has curves or arcs. */
export function pathSegments(d: string): Seg[] | null {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!toks) return [];
  const segs: Seg[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) {
      cmd = toks[i++];
      if (!/[MmLlHhVvZz]/.test(cmd)) return null;
      if (cmd === 'Z' || cmd === 'z') {
        if (x !== sx || y !== sy) segs.push({ x1: x, y1: y, x2: sx, y2: sy });
        x = sx;
        y = sy;
        continue;
      }
    }
    if (!cmd || cmd === 'Z' || cmd === 'z') return null;
    const rel = cmd === cmd.toLowerCase();
    let nx = x, ny = y;
    switch (cmd.toUpperCase()) {
      case 'M':
      case 'L': {
        const a = num(), b = num();
        nx = rel ? x + a : a;
        ny = rel ? y + b : b;
        break;
      }
      case 'H': {
        const a = num();
        nx = rel ? x + a : a;
        break;
      }
      case 'V': {
        const a = num();
        ny = rel ? y + a : a;
        break;
      }
    }
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
    if (cmd === 'M' || cmd === 'm') {
      sx = nx;
      sy = ny;
      cmd = cmd === 'M' ? 'L' : 'l'; // further pairs are line-tos
    } else segs.push({ x1: x, y1: y, x2: nx, y2: ny });
    x = nx;
    y = ny;
  }
  return segs;
}

export interface FramePrims {
  /** Axis-aligned segments, in root coordinates. */
  segs: Seg[];
  /** Rectangles drawn (rect elements and closed rectangular paths). */
  rects: Box[];
  /** Clip rectangles that something is clipped to. */
  clips: Box[];
}

const union = (bs: Box[]): Box => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};

/**
 * The plotting frame of a plot `W` × `H` (root units): the data clip box (matplotlib, ggplot2), else the box
 * spanned by the longest horizontal and vertical lines (the axes), else the largest inner rectangle.
 */
export function pickFrame(p: FramePrims, W: number, H: number): Box | null {
  const A = W * H;
  const sized = (b: Box) => b.w > 0.15 * W && b.h > 0.15 * H && b.w * b.h <= 0.97 * A;
  const seen = new Set<string>();
  const clips = p.clips.filter((b) => {
    const k = [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 2)).join();
    if (seen.has(k) || !sized(b)) return false;
    seen.add(k);
    return true;
  });
  if (clips.length) {
    const big = Math.max(...clips.map((b) => b.w * b.h));
    // Facets / subplots of similar size together; a colour bar or an inset is much smaller.
    return union(clips.filter((b) => b.w * b.h >= 0.45 * big));
  }

  // Lines along the canvas border are the page background (matplotlib's figure patch), not axes.
  const edgeY = (y: number) => y < 0.01 * H || y > 0.99 * H, edgeX = (x: number) => x < 0.01 * W || x > 0.99 * W;
  const hs = p.segs.filter((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) >= 0.3 * W && !edgeY(s.y1));
  const vs = p.segs.filter((s) => Math.abs(s.x1 - s.x2) < 0.5 && Math.abs(s.y2 - s.y1) >= 0.3 * H && !edgeX(s.x1));
  if (hs.length && vs.length) {
    const len = (s: Seg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    const hMax = Math.max(...hs.map(len)), vMax = Math.max(...vs.map(len));
    // The x axis is the lowest of the longest horizontals, the y axis the leftmost of the longest verticals.
    const h = hs.filter((s) => len(s) >= 0.97 * hMax).sort((a, b) => b.y1 - a.y1)[0];
    const v = vs.filter((s) => len(s) >= 0.97 * vMax).sort((a, b) => a.x1 - b.x1)[0];
    const x = Math.min(v.x1, h.x1, h.x2), r = Math.max(h.x1, h.x2);
    const y = Math.min(v.y1, v.y2), b = Math.max(v.y1, v.y2, h.y1);
    const f = { x, y, w: r - x, h: b - y };
    if (sized(f)) return f;
  }

  const rs = p.rects.filter((b) => sized(b) && b.w * b.h <= 0.9 * A).sort((a, b) => b.w * b.h - a.w * a.h);
  return rs[0] ?? null;
}

/** A closed path of four axis-aligned sides, as a box. */
export function segsRect(segs: Seg[]): Box | null {
  if (segs.length !== 4 || !segs.every((s) => Math.abs(s.x1 - s.x2) < 0.01 || Math.abs(s.y1 - s.y2) < 0.01)) return null;
  const xs = segs.flatMap((s) => [s.x1, s.x2]), ys = segs.flatMap((s) => [s.y1, s.y2]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// ---------- text units (DOM) ----------

const HIDDEN = 'defs, clipPath, mask, pattern, marker, symbol';
const hasComment = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 8 && (n.textContent ?? '').trim());

/**
 * Editable texts in document order: each `<text>`, and each matplotlib text group (a `<g>` whose comment
 * holds the text, drawn as glyph outlines or as `<text>`). Indices key `PlotEdits.texts`.
 */
export function textUnits(root: Element): Element[] {
  const out: Element[] = [];
  for (const el of root.querySelectorAll('text, g')) {
    if (el.closest(HIDDEN)) continue;
    const last = out[out.length - 1];
    if (last && last.contains(el)) continue;
    if (el.localName === 'text') out.push(el);
    else if (hasComment(el) && el.querySelector('use, path, text')) out.push(el);
  }
  return out;
}

/** What a unit says. */
export function unitText(u: Element): string {
  if (u.localName === 'text') return (u.textContent ?? '').trim();
  const t = u.querySelector('text');
  if (t) return (t.textContent ?? '').trim();
  const c = [...u.childNodes].find((n) => n.nodeType === 8);
  return (c?.textContent ?? '').trim().replace(/^\$(.*)\$$/, '$1');
}

const SVGNS = 'http://www.w3.org/2000/svg';

/** Apply text edits (on a parsed document) to the units found in it. */
function editTexts(doc: Document, texts: Record<string, TextEdit>) {
  const units = textUnits(doc.documentElement);
  for (const [k, e] of Object.entries(texts)) {
    const u = units[Number(k)];
    if (!u) continue;
    const t = u.localName === 'text' ? u : u.querySelector('text');
    if (t) {
      t.textContent = e.text;
      continue;
    }
    if (e.size == null || e.x == null || e.y == null) continue;
    for (const n of [...u.childNodes]) if (n.nodeType !== 8) n.remove();
    const nt = doc.createElementNS(SVGNS, 'text');
    nt.setAttribute('x', String(+e.x.toFixed(3)));
    nt.setAttribute('y', String(+(e.y + 0.35 * e.size).toFixed(3)));
    nt.setAttribute('font-size', String(+e.size.toFixed(3)));
    nt.setAttribute('text-anchor', e.anchor ?? 'middle');
    nt.setAttribute('font-family', "'DejaVu Sans', Arimo, Arial, sans-serif");
    nt.setAttribute('fill', e.fill ?? '#000000');
    if (e.rotate) nt.setAttribute('transform', `rotate(${e.rotate} ${+e.x.toFixed(3)} ${+e.y.toFixed(3)})`);
    nt.textContent = e.text;
    u.appendChild(nt);
  }
}

/** The SVG with the edits applied (browser only when there are text edits). */
export function applyPlotEdits(svg: string, edits?: PlotEdits): string {
  if (!edits || !hasEdits(edits)) return svg;
  let s = svg;
  if (Object.keys(edits.texts ?? {}).length) {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (!doc.querySelector('parsererror')) {
      editTexts(doc, edits.texts!);
      s = new XMLSerializer().serializeToString(doc);
    }
  }
  return recolor(s, edits.colors ?? {});
}

// ---------- measuring in a live (hidden) document ----------

/** Run `fn` with the SVG placed in the page (hidden, in a shadow root so its CSS stays inside) at `W` × `H` px. */
export function withMounted<T>(svg: string, W: number, H: number, fn: (el: SVGSVGElement) => T): T | null {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') return null;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${W}px;height:${H}px;visibility:hidden;pointer-events:none`;
  const shadow = host.attachShadow({ mode: 'open' });
  const el = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  el.setAttribute('width', String(W));
  el.setAttribute('height', String(H));
  el.style.display = 'block';
  shadow.appendChild(el);
  document.body.appendChild(host);
  try {
    return fn(el);
  } finally {
    host.remove();
  }
}

type M = DOMMatrix;
const pt = (m: M, x: number, y: number) => new DOMPoint(x, y).matrixTransform(m);

/** Transform from an element's user space to the root SVG's user space (viewBox units). */
export function toRoot(root: SVGSVGElement, el: SVGGraphicsElement): M | null {
  const r = root.getScreenCTM(), e = el.getScreenCTM();
  return r && e ? DOMMatrix.fromMatrix(r).inverse().multiply(DOMMatrix.fromMatrix(e)) : null;
}

/** Axis-aligned bounding box of a local box after `m`. */
export function boxThrough(m: M, b: Box): Box {
  const ps = [pt(m, b.x, b.y), pt(m, b.x + b.w, b.y), pt(m, b.x, b.y + b.h), pt(m, b.x + b.w, b.y + b.h)];
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function primsOf(root: SVGSVGElement): FramePrims {
  const segs: Seg[] = [], rects: Box[] = [], clips: Box[] = [];
  const clipBox = new Map<string, Box | null>();
  for (const el of root.querySelectorAll<SVGGraphicsElement>('path, line, polyline, polygon, rect')) {
    if (el.closest(HIDDEN)) continue;
    const m = toRoot(root, el);
    if (!m) continue;
    let local: Seg[] | null = null;
    if (el.localName === 'path') local = pathSegments(el.getAttribute('d') ?? '');
    else if (el.localName === 'line') {
      const a = (k: string) => Number(el.getAttribute(k) ?? 0);
      local = [{ x1: a('x1'), y1: a('y1'), x2: a('x2'), y2: a('y2') }];
    } else if (el.localName === 'rect') {
      const b = (el as SVGRectElement).getBBox();
      if (b.width > 0 && b.height > 0) rects.push(boxThrough(m, { x: b.x, y: b.y, w: b.width, h: b.height }));
    } else {
      const ps = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      local = [];
      for (let i = 2; i + 1 < ps.length; i += 2) local.push({ x1: ps[i - 2], y1: ps[i - 1], x2: ps[i], y2: ps[i + 1] });
    }
    if (!local) continue;
    const r = segsRect(local);
    if (r) rects.push(boxThrough(m, r));
    for (const s of local) {
      const a = pt(m, s.x1, s.y1), b = pt(m, s.x2, s.y2);
      if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }
  for (const el of root.querySelectorAll<SVGGraphicsElement>('[clip-path]')) {
    if (el.closest(HIDDEN)) continue;
    const id = (el.getAttribute('clip-path') ?? '').match(/url\(\s*['"]?#([^'")]+)/)?.[1];
    if (!id) continue;
    if (!clipBox.has(id)) {
      const cp = root.querySelector(`clipPath[id="${CSS.escape(id)}"]`);
      const shape = cp?.querySelector('rect, path');
      let b: Box | null = null;
      if (shape?.localName === 'rect') {
        const g = (shape as SVGRectElement).getBBox();
        b = { x: g.x, y: g.y, w: g.width, h: g.height };
      } else if (shape) {
        const s = pathSegments(shape.getAttribute('d') ?? '');
        b = s ? segsRect(s.filter((q) => q.x1 !== q.x2 || q.y1 !== q.y2)) : null;
      }
      clipBox.set(id, b);
    }
    const b = clipBox.get(id);
    const m = b && toRoot(root, el);
    if (b && m) clips.push(boxThrough(m, b));
  }
  return { segs, rects, clips };
}

/** The plotting frame in source units (the asset is `W` × `H`), or null if none was found. */
export function findFrame(svg: string, W: number, H: number): Box | null {
  return withMounted(svg, W, H, (root) => {
    const vb = root.viewBox.baseVal;
    const vw = vb && vb.width ? vb.width : W, vh = vb && vb.height ? vb.height : H;
    const f = pickFrame(primsOf(root), vw, vh);
    if (!f) return null;
    const kx = W / vw, ky = H / vh, ox = vb && vb.width ? vb.x : 0, oy = vb && vb.height ? vb.y : 0;
    return { x: (f.x - ox) * kx, y: (f.y - oy) * ky, w: f.w * kx, h: f.h * ky };
  });
}

/**
 * Where to redraw an outlined (glyph) text as real text, from its box in its own coordinates. `anchor`: keep the
 * text's start (legend entries) or end (y tick labels) where it was, so longer text grows the right way.
 */
export function outlineGeometry(label: string, local: Box, rotated: boolean, anchor?: 'start' | 'end'): Pick<TextEdit, 'x' | 'y' | 'size' | 'rotate' | 'anchor'> {
  const span = rotated ? local.w : local.h;
  const ratio = /[gjpqy()[\]{},;]/.test(label) ? 0.95 : /[A-Z0-9bdfhklt%]/.test(label) ? 0.73 : 0.53;
  const a = rotated ? undefined : anchor;
  const x = a === 'start' ? local.x : a === 'end' ? local.x + local.w : local.x + local.w / 2;
  return { x, y: local.y + local.h / 2, size: Math.max(1, span / ratio), rotate: rotated ? -90 : undefined, ...(a ? { anchor: a } : {}) };
}

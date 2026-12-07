import { isLabelled, uid, type Item, type LabelFormat, type Labelled, type Page, type PlaceholderItem, type Rect } from './model';

// ---------- panel labels ----------

const roman = (n: number): string => {
  const t: [number, string][] = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return s;
};

const letters = (n: number): string => {
  // 0 → a, 25 → z, 26 → aa …
  let s = '';
  n += 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(97 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

export function formatLabel(i: number, f: LabelFormat): string {
  switch (f) {
    case 'A': return letters(i).toUpperCase();
    case 'a': return letters(i);
    case '(A)': return `(${letters(i).toUpperCase()})`;
    case '(a)': return `(${letters(i)})`;
    case 'A.': return `${letters(i).toUpperCase()}.`;
    case 'a.': return `${letters(i)}.`;
    case '1': return String(i + 1);
    case 'i': return roman(i + 1);
    case 'I': return roman(i + 1).toUpperCase();
  }
}

/** Items in reading order: rows (by vertical overlap), then left → right. */
export function readingOrder<T extends Rect>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row) {
      const top = Math.min(...row.map((r) => r.y));
      const minH = Math.min(...row.map((r) => r.h));
      if (it.y < top + minH * 0.5) { row.push(it); continue; }
    }
    rows.push([it]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}

/** Map item id → label text for every labelled panel on a page. Insets are skipped. */
export function computeLabels(page: Page, format: LabelFormat): Map<string, string> {
  const panels = page.items.filter(
    (it): it is Labelled => isLabelled(it) && it.label.enabled && !(it.type === 'image' && it.insetOf),
  );
  const out = new Map<string, string>();
  let n = 0;
  for (const it of readingOrder(panels)) {
    out.set(it.id, it.label.text.trim() || formatLabel(n, format));
    if (!it.label.text.trim()) n++;
  }
  return out;
}

// ---------- snapping ----------

export interface Guide { axis: 'x' | 'y'; pos: number }

function edges(r: Rect) {
  return { x: [r.x, r.x + r.w / 2, r.x + r.w], y: [r.y, r.y + r.h / 2, r.y + r.h] };
}

/**
 * Snap a moving rectangle to page edges/centre and other items' edges/centres.
 * Returns the offset to apply and the guides to draw.
 */
export function snapRect(r: Rect, page: Page, exclude: Set<string>, tol: number): { dx: number; dy: number; guides: Guide[] } {
  const xs: number[] = [0, page.widthMm / 2, page.widthMm];
  const ys: number[] = [0, page.heightMm / 2, page.heightMm];
  for (const it of page.items) {
    if (exclude.has(it.id)) continue;
    const b = bbox(it);
    const e = edges(b);
    xs.push(...e.x);
    ys.push(...e.y);
  }
  const me = edges(r);
  const best = (mine: number[], cands: number[]) => {
    let d = Infinity, at = 0;
    for (const m of mine) for (const c of cands) {
      const dd = c - m;
      if (Math.abs(dd) < Math.abs(d)) { d = dd; at = c; }
    }
    return Math.abs(d) <= tol ? { d, at } : null;
  };
  const bx = best(me.x, xs);
  const by = best(me.y, ys);
  const guides: Guide[] = [];
  if (bx) guides.push({ axis: 'x', pos: bx.at });
  if (by) guides.push({ axis: 'y', pos: by.at });
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, guides };
}

/** Snap a single coordinate (used while resizing an edge). */
export function snapValue(v: number, axis: 'x' | 'y', page: Page, exclude: Set<string>, tol: number): { v: number; guide?: Guide } {
  const cands = axis === 'x' ? [0, page.widthMm / 2, page.widthMm] : [0, page.heightMm / 2, page.heightMm];
  for (const it of page.items) {
    if (exclude.has(it.id)) continue;
    const e = edges(bbox(it));
    cands.push(...(axis === 'x' ? e.x : e.y));
  }
  let best = v, d = tol + 1;
  for (const c of cands) if (Math.abs(c - v) < d) { d = Math.abs(c - v); best = c; }
  return d <= tol ? { v: best, guide: { axis, pos: best } } : { v };
}

/** Normalised bounding box (lines/arrows may have negative w/h). */
/** Axis-aligned bounding box, including the item's rotation (if any). */
export function bbox(it: Rect & { rotation?: number }): Rect {
  const x = Math.min(it.x, it.x + it.w);
  const y = Math.min(it.y, it.y + it.h);
  const w = Math.abs(it.w), h = Math.abs(it.h);
  const deg = it.rotation ?? 0;
  if (!deg) return { x, y, w, h };
  const a = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const rw = w * c + h * s, rh = w * s + h * c;
  return { x: x + w / 2 - rw / 2, y: y + h / 2 - rh / 2, w: rw, h: rh };
}

/** Rotate point (px, py) by `deg` (clockwise, SVG convention) about (cx, cy). */
export function rotatePoint(px: number, py: number, cx: number, cy: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const dx = px - cx, dy = py - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}

export function unionBox(rs: Rect[]): Rect {
  const bs = rs.map(bbox);
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  const x2 = Math.max(...bs.map((b) => b.x + b.w));
  const y2 = Math.max(...bs.map((b) => b.y + b.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

// ---------- align / distribute ----------

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export function align(items: Item[], op: AlignOp) {
  if (items.length < 2) return;
  const u = unionBox(items);
  for (const it of items) {
    const b = bbox(it);
    let dx = 0, dy = 0;
    if (op === 'left') dx = u.x - b.x;
    if (op === 'right') dx = u.x + u.w - (b.x + b.w);
    if (op === 'hcenter') dx = u.x + u.w / 2 - (b.x + b.w / 2);
    if (op === 'top') dy = u.y - b.y;
    if (op === 'bottom') dy = u.y + u.h - (b.y + b.h);
    if (op === 'vcenter') dy = u.y + u.h / 2 - (b.y + b.h / 2);
    it.x += dx;
    it.y += dy;
  }
}

/** Equal gaps between items along an axis. */
export function distribute(items: Item[], axis: 'x' | 'y') {
  if (items.length < 3) return;
  const key = axis === 'x' ? 'x' : 'y';
  const size = axis === 'x' ? 'w' : 'h';
  const s = [...items].sort((a, b) => bbox(a)[key] - bbox(b)[key]);
  const first = bbox(s[0]);
  const last = bbox(s[s.length - 1]);
  const total = s.reduce((acc, it) => acc + bbox(it)[size], 0);
  const gap = (last[key] + last[size] - first[key] - total) / (s.length - 1);
  let pos = first[key];
  for (const it of s) {
    const b = bbox(it);
    it[key] += pos - b[key];
    pos += b[size] + gap;
  }
}

export function matchSize(items: Item[], dim: 'w' | 'h' | 'both') {
  if (items.length < 2) return;
  const ref = items[0];
  for (const it of items.slice(1)) {
    if (dim !== 'h') it.w = ref.w;
    if (dim !== 'w') it.h = ref.h;
  }
}

// ---------- grids ----------

export interface GridSpec {
  rows: number;
  cols: number;
  gutterMm: number;
  marginMm: number;
  /** Extra room above each row for outside labels. */
  labelSpaceMm: number;
  /** Cell aspect ratio w/h. */
  aspect: number;
}

/** Cells for a grid filling the page width; returns the cells and the height needed. */
export function gridCells(pageWidth: number, g: GridSpec): { cells: Rect[]; height: number } {
  const usable = pageWidth - 2 * g.marginMm - (g.cols - 1) * g.gutterMm;
  const cw = usable / g.cols;
  const ch = cw / g.aspect;
  const cells: Rect[] = [];
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.cols; c++)
      cells.push({
        x: g.marginMm + c * (cw + g.gutterMm),
        y: g.marginMm + g.labelSpaceMm + r * (ch + g.gutterMm + g.labelSpaceMm),
        w: cw,
        h: ch,
      });
  const height = 2 * g.marginMm + g.rows * (ch + g.labelSpaceMm) + (g.rows - 1) * g.gutterMm;
  return { cells, height };
}

export function makePlaceholders(cells: Rect[]): PlaceholderItem[] {
  return cells.map((c) => ({ id: uid(), type: 'placeholder', ...c, label: { enabled: true, text: '' } }));
}

/**
 * Arrange items into rows×cols (reading order), each cell `cellW` wide, keeping each
 * item's aspect ratio; each row is as tall as its tallest item.
 */
export function arrangeInGrid(items: Item[], cols: number, origin: { x: number; y: number }, cellW: number, gutter: number, labelSpace: number) {
  const ordered = readingOrder(items);
  let y = origin.y + labelSpace;
  for (let i = 0; i < ordered.length; i += cols) {
    const row = ordered.slice(i, i + cols);
    let rowH = 0;
    row.forEach((it, j) => {
      const aspect = it.w / it.h || 1;
      it.x = origin.x + j * (cellW + gutter);
      it.y = y;
      it.w = cellW;
      it.h = cellW / aspect;
      rowH = Math.max(rowH, it.h);
    });
    y += rowH + gutter + labelSpace;
  }
}

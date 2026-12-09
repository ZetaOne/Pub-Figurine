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
    (it): it is Labelled => isLabelled(it) && !it.hidden && it.label.enabled && !(it.type === 'image' && it.insetOf),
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

/** Items split into units that move together: each group is one unit, every other item its own. */
export function units(items: Item[]): Item[][] {
  const out: Item[][] = [];
  const byGroup = new Map<string, Item[]>();
  for (const it of items) {
    if (!it.group) out.push([it]);
    else if (byGroup.has(it.group)) byGroup.get(it.group)!.push(it);
    else {
      const u = [it];
      byGroup.set(it.group, u);
      out.push(u);
    }
  }
  return out;
}

const shift = (u: Item[], dx: number, dy: number) => {
  for (const it of u) {
    it.x += dx;
    it.y += dy;
  }
};

/** The unit's main item: its largest panel (or largest item). */
const mainOf = (u: Item[]) =>
  [...u].sort((a, b) => Number(b.type === 'image' || b.type === 'placeholder') - Number(a.type === 'image' || a.type === 'placeholder') || b.w * b.h - a.w * a.h)[0];

export function align(items: Item[], op: AlignOp) {
  const us = units(items);
  if (us.length < 2) return;
  const u = unionBox(items);
  for (const un of us) {
    const b = unionBox(un);
    let dx = 0, dy = 0;
    if (op === 'left') dx = u.x - b.x;
    if (op === 'right') dx = u.x + u.w - (b.x + b.w);
    if (op === 'hcenter') dx = u.x + u.w / 2 - (b.x + b.w / 2);
    if (op === 'top') dy = u.y - b.y;
    if (op === 'bottom') dy = u.y + u.h - (b.y + b.h);
    if (op === 'vcenter') dy = u.y + u.h / 2 - (b.y + b.h / 2);
    shift(un, dx, dy);
  }
}

/** Equal gaps between items along an axis. */
export function distribute(items: Item[], axis: 'x' | 'y') {
  const us = units(items);
  if (us.length < 3) return;
  const key = axis === 'x' ? 'x' : 'y';
  const size = axis === 'x' ? 'w' : 'h';
  const s = us.map((u) => ({ u, b: unionBox(u) })).sort((a, b) => a.b[key] - b.b[key]);
  const first = s[0].b;
  const last = s[s.length - 1].b;
  const total = s.reduce((acc, e) => acc + e.b[size], 0);
  const gap = (last[key] + last[size] - first[key] - total) / (s.length - 1);
  let pos = first[key];
  for (const { u, b } of s) {
    const d = pos - b[key];
    shift(u, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
    pos += b[size] + gap;
  }
}

export function matchSize(items: Item[], dim: 'w' | 'h' | 'both') {
  // In a group only its main panel is resized; its annotations keep their size.
  const mains = units(items).map(mainOf);
  if (mains.length < 2) return;
  const ref = mains[0];
  for (const it of mains.slice(1)) {
    if (dim !== 'h') it.w = ref.w;
    if (dim !== 'w') it.h = ref.h;
  }
}

/** Shrink a crop around its centre to the aspect of a w×h box (cover fit, no stretching). */
export function coverCrop(c: Rect, w: number, h: number): Rect {
  const target = w / h;
  if (c.w / c.h > target) {
    const nw = c.h * target;
    return { ...c, x: c.x + (c.w - nw) / 2, w: nw };
  }
  const nh = c.w / target;
  return { ...c, y: c.y + (c.h - nh) / 2, h: nh };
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

export interface LayoutArea {
  key: string;
  r: number;
  c: number;
  rs: number;
  cs: number;
}

/**
 * patchwork-style layout string: one row per line (or '/'), one character per cell,
 * repeated characters merge cells, '.' or '#' leaves a cell empty. E.g. "AAB/CCD".
 */
export function parseLayout(src: string): { rows: number; cols: number; areas: LayoutArea[] } | { error: string } {
  const rows = src.split(/[\n/;|]+/).map((r) => r.replace(/\s+/g, '')).filter(Boolean);
  if (!rows.length) return { error: 'Type one row per line or separate rows with /' };
  const cols = rows[0].length;
  if (rows.some((r) => [...r].length !== cols)) return { error: 'Every row needs the same number of cells' };
  if (rows.length > 20 || cols > 20) return { error: 'At most 20 × 20 cells' };
  const seen = new Map<string, { r0: number; r1: number; c0: number; c1: number; n: number }>();
  const order: string[] = [];
  rows.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (ch === '.' || ch === '#') return;
      const a = seen.get(ch);
      if (!a) {
        seen.set(ch, { r0: r, r1: r, c0: c, c1: c, n: 1 });
        order.push(ch);
      } else {
        a.r0 = Math.min(a.r0, r); a.r1 = Math.max(a.r1, r);
        a.c0 = Math.min(a.c0, c); a.c1 = Math.max(a.c1, c);
        a.n++;
      }
    }),
  );
  const areas: LayoutArea[] = [];
  for (const k of order) {
    const a = seen.get(k)!;
    const rs = a.r1 - a.r0 + 1, cs = a.c1 - a.c0 + 1;
    if (rs * cs !== a.n) return { error: `“${k}” must cover a rectangle of cells` };
    areas.push({ key: k, r: a.r0, c: a.c0, rs, cs });
  }
  if (!areas.length) return { error: 'No panels in the layout' };
  return { rows: rows.length, cols, areas };
}

/** Panel rectangles for a parsed layout, using the grid's gaps, margin, label space and cell aspect. */
export function layoutCells(pageWidth: number, g: GridSpec, areas: LayoutArea[]): Rect[] {
  const usable = pageWidth - 2 * g.marginMm - (g.cols - 1) * g.gutterMm;
  const cw = usable / g.cols;
  const ch = cw / g.aspect;
  return areas.map((a) => ({
    x: g.marginMm + a.c * (cw + g.gutterMm),
    y: g.marginMm + g.labelSpaceMm + a.r * (ch + g.gutterMm + g.labelSpaceMm),
    w: a.cs * cw + (a.cs - 1) * g.gutterMm,
    h: a.rs * ch + (a.rs - 1) * (g.gutterMm + g.labelSpaceMm),
  }));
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

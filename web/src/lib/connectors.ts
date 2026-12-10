// Connectors: line and arrow ends attached to other items, so they follow
// when panels move, resize or rotate. An anchor is either a fixed point on
// the target (fractions of its unrotated box) or "auto": the point where the
// line towards the other end leaves the target's box.

import type { Anchor, Item, Page, ShapeItem } from './model';

type Pt = { x: number; y: number };

export const isConnector = (it: Item): it is ShapeItem => it.type === 'line' || it.type === 'arrow';
/** Items a connector end can attach to. */
export const attachable = (it: Item) => !isConnector(it) && !it.hidden;

function rotate(p: Pt, c: Pt, deg: number): Pt {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180, s = Math.sin(a), k = Math.cos(a);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * k - dy * s, y: c.y + dx * s + dy * k };
}
const centre = (t: Item): Pt => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 });

/** A fixed anchor's point on the page. */
export function fixedPoint(t: Item, fx: number, fy: number): Pt {
  return rotate({ x: t.x + fx * t.w, y: t.y + fy * t.h }, centre(t), t.rotation ?? 0);
}

/** Where the ray from the target's centre towards `toward` leaves its box, plus a small gap. */
export function edgePoint(t: Item, toward: Pt, gap = 0.6): Pt {
  const c = centre(t), deg = t.rotation ?? 0;
  const q = rotate(toward, c, -deg);
  const dx = q.x - c.x, dy = q.y - c.y;
  if (!dx && !dy) return c;
  const hw = Math.abs(t.w) / 2 + gap, hh = Math.abs(t.h) / 2 + gap;
  const k = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  // The other end is inside the box: stay at the centre.
  if (k >= 1) return rotate(q, c, deg);
  return rotate({ x: c.x + dx * k, y: c.y + dy * k }, c, deg);
}

/** Move attached ends to their targets; drops anchors whose target is gone. True if anything changed. */
export function routeConnectors(page: Page): boolean {
  const byId = new Map(page.items.map((i) => [i.id, i]));
  let changed = false;
  for (const it of page.items) {
    if (!isConnector(it) || (!it.from && !it.to)) continue;
    const ft = it.from && byId.get(it.from.id), tt = it.to && byId.get(it.to.id);
    if (it.from && (!ft || !attachable(ft))) { delete it.from; changed = true; }
    if (it.to && (!tt || !attachable(tt))) { delete it.to; changed = true; }
    let a: Pt = { x: it.x, y: it.y }, b: Pt = { x: it.x + it.w, y: it.y + it.h };
    // Fixed anchors first: auto anchors aim at the other end.
    const fixed = (an: Anchor | undefined, t: Item | undefined) => (an && t && !an.auto ? fixedPoint(t, an.fx, an.fy) : null);
    a = fixed(it.from, ft) ?? a;
    b = fixed(it.to, tt) ?? b;
    const fa = it.from?.auto && ft, ta = it.to?.auto && tt;
    if (fa && ta) {
      const ca = centre(ft), cb = centre(tt);
      a = edgePoint(ft, cb);
      b = edgePoint(tt, ca);
    } else if (fa) a = edgePoint(ft, b);
    else if (ta) b = edgePoint(tt, a);
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const nx = r(a.x), ny = r(a.y), nw = r(b.x - a.x), nh = r(b.y - a.y);
    if (nx !== it.x || ny !== it.y || nw !== it.w || nh !== it.h) {
      Object.assign(it, { x: nx, y: ny, w: nw, h: nh });
      changed = true;
    }
  }
  return changed;
}

/**
 * The anchor for a connector end dropped at `p`, or null. Near the target's
 * outline (within `tol` mm) the end sticks to that spot, snapping to corners
 * and edge midpoints; well inside, it becomes an automatic edge anchor.
 */
export function findAnchor(page: Page, p: Pt, exclude: Set<string>, tol: number): { anchor: Anchor; target: Item } | null {
  // Topmost first.
  for (const t of [...page.items].reverse()) {
    if (exclude.has(t.id) || !attachable(t) || t.w <= 0 || t.h <= 0) continue;
    const c = centre(t);
    const q = rotate(p, c, -(t.rotation ?? 0));
    const fx = (q.x - t.x) / t.w, fy = (q.y - t.y) / t.h;
    const dx = Math.max(t.x - q.x, 0, q.x - (t.x + t.w)), dy = Math.max(t.y - q.y, 0, q.y - (t.y + t.h));
    if (Math.hypot(dx, dy) > tol) continue;
    // Distance to the outline, from inside.
    const inside = Math.min(q.x - t.x, t.x + t.w - q.x, q.y - t.y, t.y + t.h - q.y);
    if (inside > tol) return { anchor: { id: t.id, fx: 0.5, fy: 0.5, auto: true }, target: t };
    // On the outline: project to the nearest edge, snap to the 8 standard points.
    let sx = Math.min(1, Math.max(0, fx)), sy = Math.min(1, Math.max(0, fy));
    const edges = [Math.abs(q.x - t.x), Math.abs(t.x + t.w - q.x), Math.abs(q.y - t.y), Math.abs(t.y + t.h - q.y)];
    const e = edges.indexOf(Math.min(...edges));
    if (e === 0) sx = 0;
    else if (e === 1) sx = 1;
    else if (e === 2) sy = 0;
    else sy = 1;
    for (const s of [0, 0.5, 1]) {
      if (Math.abs((sx - s) * t.w) <= tol) sx = s;
      if (Math.abs((sy - s) * t.h) <= tol) sy = s;
    }
    return { anchor: { id: t.id, fx: sx, fy: sy }, target: t };
  }
  return null;
}

/** After copying items: anchors follow copied targets, and are dropped for targets left behind. */
export function remapAnchors(copies: Item[], idMap: Map<string, string>) {
  for (const c of copies) {
    if (!isConnector(c)) continue;
    for (const k of ['from', 'to'] as const) {
      const a = c[k];
      if (!a) continue;
      const n = idMap.get(a.id);
      if (n) c[k] = { ...a, id: n };
      else delete c[k];
    }
  }
}

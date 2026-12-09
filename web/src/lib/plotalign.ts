// Line up the plotting frames (axes boxes) of SVG plot panels, as patchwork / cowplot do for R plots:
// panels in a column share the frame's left (and right) edge, panels in a row its top (and bottom) edge.

import type { Box } from './plotsvg';

export interface FramePanel {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Visible region of the plot, source units. */
  crop: Box;
  /** The plot's frame, source units. */
  frame: Box;
}

/** The frame on the page (mm): left, top, right, bottom. */
export function pageFrame(p: FramePanel) {
  const kx = p.w / p.crop.w, ky = p.h / p.crop.h;
  const L = p.x + (p.frame.x - p.crop.x) * kx, T = p.y + (p.frame.y - p.crop.y) * ky;
  return { L, T, R: L + p.frame.w * kx, B: T + p.frame.h * ky };
}

/** Groups of panels that overlap by more than half along x (columns) or y (rows); only groups of two or more. */
export function bands(ps: FramePanel[], axis: 'x' | 'y'): number[][] {
  const lo = (p: FramePanel) => (axis === 'x' ? p.x : p.y), len = (p: FramePanel) => (axis === 'x' ? p.w : p.h);
  const parent = ps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      const ov = Math.min(lo(a) + len(a), lo(b) + len(b)) - Math.max(lo(a), lo(b));
      if (ov > 0.5 * Math.min(len(a), len(b))) parent[find(i)] = find(j);
    }
  const g = new Map<number, number[]>();
  ps.forEach((_, i) => g.set(find(i), [...(g.get(find(i)) ?? []), i]));
  return [...g.values()].filter((b) => b.length > 1);
}

/**
 * Align the frames in place. `move`: shift panels so frame left edges (columns) and top edges (rows) line up.
 * `fit`: also scale panels down (keeping their proportions) so each frame fits between the shared edges of its
 * column and row; panels only shrink, so they stay inside the space they had. In a single column (or row) both
 * edges then match exactly; in a grid the left and top edges do, and the far edges as far as proportions allow.
 */
export function alignFrames(ps: FramePanel[], mode: 'move' | 'fit'): void {
  const cols = bands(ps, 'x'), rows = bands(ps, 'y');
  // One pass: repeating it would let row and column limits shrink each other again and again.
  {
    const f = ps.map(pageFrame);
    const targetL = new Map<number, number>(), targetT = new Map<number, number>();
    const s = ps.map(() => 1);
    for (const c of cols) {
      const L = Math.max(...c.map((i) => f[i].L)), R = Math.min(...c.map((i) => f[i].R));
      for (const i of c) {
        targetL.set(i, L);
        if (mode === 'fit' && R > L) s[i] = Math.min(s[i], (R - L) / (f[i].R - f[i].L));
      }
    }
    for (const row of rows) {
      const T = Math.max(...row.map((i) => f[i].T)), B = Math.min(...row.map((i) => f[i].B));
      for (const i of row) {
        targetT.set(i, T);
        if (mode === 'fit' && B > T) s[i] = Math.min(s[i], (B - T) / (f[i].B - f[i].T));
      }
    }
    ps.forEach((p, i) => {
      if (s[i] < 1) {
        p.w *= s[i];
        p.h *= s[i];
      }
      const g = pageFrame(p);
      if (targetL.has(i)) p.x += targetL.get(i)! - g.L;
      if (targetT.has(i)) p.y += targetT.get(i)! - g.T;
    });
  }
}

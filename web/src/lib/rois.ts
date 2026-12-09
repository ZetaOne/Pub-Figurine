// Regions of interest on image panels: geometry, measurements and ImageJ .roi / RoiSet.zip import.
// Points are in source pixels, so ROIs follow the panel's crop and size.

import { unzipSync } from 'fflate';
import type { ImageItem, Roi, RoiKind } from './model';

export const ROI_KINDS: [RoiKind, string][] = [
  ['polygon', 'Polygon'],
  ['freehand', 'Freehand'],
  ['rect', 'Rectangle'],
  ['oval', 'Oval'],
  ['line', 'Line'],
  ['polyline', 'Segmented line'],
  ['point', 'Points'],
];

/** Source pixel → page mm for a panel (ignores rotation, like inset boxes). */
export function toPage(it: Pick<ImageItem, 'x' | 'y' | 'w' | 'h' | 'crop'>, [px, py]: [number, number]): [number, number] {
  const c = it.crop;
  return [it.x + ((px - c.x) * it.w) / c.w, it.y + ((py - c.y) * it.h) / c.h];
}

/** Page mm → source pixel. */
export function toSource(it: Pick<ImageItem, 'x' | 'y' | 'w' | 'h' | 'crop'>, [x, y]: [number, number]): [number, number] {
  const c = it.crop;
  return [c.x + ((x - it.x) * c.w) / it.w, c.y + ((y - it.y) * c.h) / it.h];
}

/** Outline of an ROI as points (rect / oval expanded), in its own coordinates. */
export function outline(r: Pick<Roi, 'kind' | 'pts'>): [number, number][] {
  if (r.kind === 'rect' || r.kind === 'oval') {
    const [[x1, y1], [x2, y2]] = r.pts;
    const [x, y, w, h] = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
    if (r.kind === 'rect') return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    return Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * 2 * Math.PI;
      return [x + w / 2 + (w / 2) * Math.cos(a), y + h / 2 + (h / 2) * Math.sin(a)] as [number, number];
    });
  }
  return r.pts;
}

export const isArea = (k: RoiKind) => k === 'polygon' || k === 'freehand' || k === 'rect' || k === 'oval';

/** Area (px²) of an area ROI; length (px) of a line; count of points. */
export function measure(r: Pick<Roi, 'kind' | 'pts'>): { area?: number; length?: number; count?: number } {
  if (r.kind === 'point') return { count: r.pts.length };
  const p = outline(r);
  if (r.kind === 'oval') {
    const [[x1, y1], [x2, y2]] = r.pts;
    return { area: (Math.PI * Math.abs(x2 - x1) * Math.abs(y2 - y1)) / 4 };
  }
  if (isArea(r.kind)) {
    let a = 0;
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
      a += x1 * y2 - x2 * y1;
    }
    return { area: Math.abs(a) / 2 };
  }
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return { length: l };
}

/** Measurement text, calibrated when µm/px is known. */
export function measureText(r: Roi, umPerPx?: number): string {
  const m = measure(r);
  const f = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toPrecision(2));
  if (m.count !== undefined) return `${m.count} point${m.count === 1 ? '' : 's'}`;
  if (m.area !== undefined) return umPerPx ? `${f(m.area * umPerPx * umPerPx)} µm²` : `${f(m.area)} px²`;
  return umPerPx ? `${f(m.length! * umPerPx)} µm` : `${f(m.length!)} px`;
}

/** Drop points closer than `tol` to the previous kept one (freehand drawing). */
export function thin(p: [number, number][], tol: number): [number, number][] {
  const out: [number, number][] = [];
  for (const q of p) if (!out.length || Math.hypot(q[0] - out[out.length - 1][0], q[1] - out[out.length - 1][1]) >= tol) out.push(q);
  return out;
}

// ---------- ImageJ ----------

const IJ_TYPES: Record<number, RoiKind | undefined> = { 0: 'polygon', 1: 'rect', 2: 'oval', 3: 'line', 4: 'polyline', 5: 'polyline', 7: 'freehand', 8: 'polygon', 9: 'polyline', 10: 'point' };

const hex = (argb: number) => (argb === 0 ? null : '#' + (argb & 0xffffff).toString(16).padStart(6, '0'));

/**
 * One ImageJ .roi file (format: ij/io/RoiDecoder). Returns null for kinds without a
 * plain outline (composite shapes, text, ellipse with rotation…).
 */
export function parseImageJRoi(buf: Uint8Array, fallbackName = ''): Omit<Roi, 'id'> | null {
  if (buf.length < 64 || String.fromCharCode(...buf.subarray(0, 4)) !== 'Iout') return null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const version = v.getInt16(4);
  const kind = IJ_TYPES[v.getUint8(6)];
  const top = v.getInt16(8), left = v.getInt16(10), bottom = v.getInt16(12), right = v.getInt16(14);
  const n = v.getUint16(16);
  const strokeWidth = v.getInt16(34);
  const shapeSize = v.getInt32(36);
  const stroke = hex(v.getInt32(40));
  const fill = hex(v.getInt32(44));
  const subtype = v.getInt16(48);
  const options = v.getInt16(50);
  const header2 = v.getInt32(60);
  if (!kind || shapeSize > 0 || subtype === 3 /* ellipse */ || subtype === 1 /* text */) return null;

  let name = fallbackName.replace(/\.roi$/i, '');
  if (header2 > 0 && header2 + 24 <= buf.length) {
    const off = v.getInt32(header2 + 16), len = v.getInt32(header2 + 20);
    if (off > 0 && len > 0 && off + len * 2 <= buf.length) name = Array.from({ length: len }, (_, i) => String.fromCharCode(v.getUint16(off + i * 2))).join('');
  }

  let pts: [number, number][];
  if (kind === 'rect' || kind === 'oval') pts = [[left, top], [right, bottom]];
  else if (kind === 'line' && v.getUint8(6) === 3) pts = [[v.getFloat32(18), v.getFloat32(22)], [v.getFloat32(26), v.getFloat32(30)]];
  else {
    const sub = version >= 222 && (options & 128) !== 0; // SUB_PIXEL_RESOLUTION
    pts = [];
    for (let i = 0; i < n; i++) {
      if (sub) pts.push([v.getFloat32(64 + 4 * n + 4 * i), v.getFloat32(64 + 8 * n + 4 * i)]);
      else pts.push([left + v.getInt16(64 + 2 * i), top + v.getInt16(64 + 2 * n + 2 * i)]);
    }
    if (pts.length < (kind === 'point' ? 1 : 2)) return null;
  }
  // ImageJ pixel coordinates count pixel corners from the top-left, like ours.
  return { kind, pts, name, color: stroke ?? '#ffff00', widthPt: strokeWidth > 0 ? Math.min(3, strokeWidth * 0.5) : 0.75, fill: fill ?? undefined };
}

/** A .roi file or a RoiSet .zip → ROIs (and the number skipped). */
export function readImageJRois(name: string, buf: Uint8Array): { rois: Omit<Roi, 'id'>[]; skipped: number } {
  const files: [string, Uint8Array][] = /\.zip$/i.test(name) ? Object.entries(unzipSync(buf)).filter(([n]) => /\.roi$/i.test(n)) : [[name, buf]];
  const rois: Omit<Roi, 'id'>[] = [];
  let skipped = 0;
  for (const [n, b] of files) {
    const r = parseImageJRoi(b, n.split('/').pop() ?? n);
    if (r) rois.push(r);
    else skipped++;
  }
  return { rois, skipped };
}

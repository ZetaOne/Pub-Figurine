// Duplicate-panel detection, pure part: small normalised fingerprints of a
// panel's visible pixels, compared under the 8 right-angle rotations/mirrors.

import type { Rect } from './model';

/** Fingerprint grid size (FP × FP cells). */
export const FP = 24;

export interface Fingerprint {
  /** Zero-mean, unit-length intensities, row-major FP × FP. */
  v: Float32Array;
  /** Width / height of the region it was taken from. */
  aspect: number;
}

/**
 * Fingerprint of `crop` (in pixel coordinates of the w × h RGBA image):
 * area-averaged brightest-channel intensity, so recolouring a channel does not hide a copy.
 * Returns null for nearly flat regions, which match everything.
 */
export function fingerprint(data: Uint8Array | Uint8ClampedArray, w: number, h: number, crop: Rect): Fingerprint | null {
  const x0 = Math.max(0, Math.floor(crop.x)), y0 = Math.max(0, Math.floor(crop.y));
  const x1 = Math.min(w, Math.ceil(crop.x + crop.w)), y1 = Math.min(h, Math.ceil(crop.y + crop.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const sum = new Float64Array(FP * FP);
  const n = new Float64Array(FP * FP);
  const sx = FP / (x1 - x0), sy = FP / (y1 - y0);
  for (let y = y0; y < y1; y++) {
    const by = Math.min(FP - 1, Math.floor((y - y0) * sy)) * FP;
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const a = data[i + 3] / 255;
      const v = Math.max(data[i], data[i + 1], data[i + 2]) * a + 255 * (1 - a);
      const b = by + Math.min(FP - 1, Math.floor((x - x0) * sx));
      sum[b] += v;
      n[b]++;
    }
  }
  const v = new Float32Array(FP * FP);
  let mean = 0;
  for (let i = 0; i < v.length; i++) mean += v[i] = n[i] ? sum[i] / n[i] : 0;
  mean /= v.length;
  let ss = 0;
  for (let i = 0; i < v.length; i++) ss += (v[i] -= mean) ** 2;
  // Standard deviation under ~2 grey levels: blank or nearly uniform.
  if (Math.sqrt(ss / v.length) < 2) return null;
  const k = 1 / Math.sqrt(ss);
  for (let i = 0; i < v.length; i++) v[i] *= k;
  return { v, aspect: (x1 - x0) / (y1 - y0) };
}

/** The 8 symmetries of the square: where cell (x, y) of A is read from in B. */
const T: ((x: number, y: number) => number)[] = [
  (x, y) => y * FP + x,
  (x, y) => (FP - 1 - x) * FP + y,
  (x, y) => (FP - 1 - y) * FP + (FP - 1 - x),
  (x, y) => x * FP + (FP - 1 - y),
  (x, y) => y * FP + (FP - 1 - x),
  (x, y) => (FP - 1 - y) * FP + x,
  (x, y) => x * FP + y,
  (x, y) => (FP - 1 - x) * FP + (FP - 1 - y),
];
/** Transforms that swap width and height. */
const SWAPS = new Set([1, 3, 6, 7]);
export const TRANSFORM_NAMES = ['', 'rotated 90°', 'rotated 180°', 'rotated 90°', 'mirrored left–right', 'flipped upside down', 'rotated and mirrored', 'rotated and mirrored'];

const sameAspect = (a: number, b: number) => Math.max(a / b, b / a) < 1.15;

/** Best correlation (−1…1) of A with B under the 8 symmetries, and which one. */
export function compare(a: Fingerprint, b: Fingerprint): { r: number; t: number } {
  let best = { r: -2, t: 0 };
  for (let t = 0; t < 8; t++) {
    if (!sameAspect(a.aspect, SWAPS.has(t) ? 1 / b.aspect : b.aspect)) continue;
    const f = T[t];
    let r = 0;
    for (let y = 0; y < FP; y++) for (let x = 0; x < FP; x++) r += a.v[y * FP + x] * b.v[f(x, y)];
    if (r > best.r) best = { r, t };
  }
  return best;
}

/** Correlation above which two panels are reported as the same image. */
export const SAME = 0.97;

/** Fraction of the smaller rectangle covered by the overlap of two crops. */
export function overlapFraction(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h);
}

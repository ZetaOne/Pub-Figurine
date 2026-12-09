// Blot mode, pure part: find lanes and ladder bands in a blot image, parse the
// label spec, and place angled labels. No browser APIs (unit-tested).

export interface Signal {
  /** Band signal 0…1 (bands bright), row-major. */
  v: Float32Array;
  w: number;
  h: number;
}

/**
 * Band signal of the RGBA region `crop`: dark bands on a light film are inverted,
 * so bands are always the bright part.
 */
export function bandSignal(data: Uint8Array | Uint8ClampedArray, w: number, h: number, crop: { x: number; y: number; w: number; h: number }): Signal {
  const x0 = Math.max(0, Math.floor(crop.x)), y0 = Math.max(0, Math.floor(crop.y));
  const x1 = Math.min(w, Math.ceil(crop.x + crop.w)), y1 = Math.min(h, Math.ceil(crop.y + crop.h));
  const cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
  const v = new Float32Array(cw * ch);
  let sum = 0;
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = ((y + y0) * w + x + x0) * 4;
      const g = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
      v[y * cw + x] = g;
      sum += g;
    }
  // Mostly light: a film or a chemiluminescence scan shown dark-on-light.
  if (sum / v.length > 0.5) for (let i = 0; i < v.length; i++) v[i] = 1 - v[i];
  return { v, w: cw, h: ch };
}

/** Mean signal of each column (or, with `rows`, of each row between columns x0…x1). */
export function profile(s: Signal, axis: 'cols' | 'rows', x0 = 0, x1 = s.w): Float32Array {
  if (axis === 'cols') {
    const p = new Float32Array(s.w);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) p[x] += s.v[y * s.w + x] / s.h;
    return p;
  }
  const a = Math.max(0, Math.floor(x0)), b = Math.min(s.w, Math.ceil(x1));
  const p = new Float32Array(s.h);
  for (let y = 0; y < s.h; y++) {
    let t = 0;
    for (let x = a; x < b; x++) t += s.v[y * s.w + x];
    p[y] = t / Math.max(1, b - a);
  }
  return p;
}

function smooth(p: Float32Array, r: number): Float32Array {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) {
    let t = 0, n = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(p.length - 1, i + r); k++, n++) t += p[k];
    out[i] = t / n;
  }
  return out;
}

/**
 * The `n` most prominent peaks of a profile, at least `minDist` apart, in position order.
 * Prominence: height above the higher of the two minima on either side.
 */
export function findPeaks(p: Float32Array, n: number, minDist: number): number[] {
  const s = smooth(p, Math.max(1, Math.round(minDist / 6)));
  const cand: { i: number; prom: number }[] = [];
  for (let i = 1; i < s.length - 1; i++) {
    if (!(s[i] >= s[i - 1] && s[i] > s[i + 1])) continue;
    let l = s[i], r = s[i];
    for (let k = i - 1; k >= 0 && s[k] <= s[i]; k--) l = Math.min(l, s[k]);
    for (let k = i + 1; k < s.length && s[k] <= s[i]; k++) r = Math.min(r, s[k]);
    cand.push({ i, prom: s[i] - Math.max(l, r) });
  }
  cand.sort((a, b) => b.prom - a.prom);
  const kept: number[] = [];
  for (const c of cand) {
    if (kept.length >= n) break;
    if (c.prom <= 1e-4) break;
    if (kept.every((k) => Math.abs(k - c.i) >= minDist)) kept.push(c.i);
  }
  // Smoothing can shift a peak onto a plateau edge: move each to the raw maximum nearby.
  const r = Math.max(1, Math.round(minDist / 6));
  return kept
    .map((i) => {
      let best = i;
      for (let k = Math.max(0, i - r); k <= Math.min(p.length - 1, i + r); k++) if (p[k] > p[best]) best = k;
      return best;
    })
    .sort((a, b) => a - b);
}

/** Lane centres (fractions 0…1 of the width): detected when the lanes are clear, else evenly spaced. */
export function laneCentres(s: Signal | null, n: number): { at: number[]; detected: boolean } {
  const even = Array.from({ length: n }, (_, i) => (i + 0.5) / n);
  if (!s || n < 1) return { at: even, detected: false };
  const pk = findPeaks(profile(s, 'cols'), n, (0.55 * s.w) / n);
  if (pk.length !== n) return { at: even, detected: false };
  return { at: pk.map((x) => (x + 0.5) / s.w), detected: true };
}

/** Positions (fractions of the height) of the `n` strongest ladder bands in the lane around `centre`. */
export function ladderBands(s: Signal, centre: number, laneWidth: number, n: number): number[] | null {
  const cx = centre * s.w, half = (laneWidth * s.w) / 2;
  const pk = findPeaks(profile(s, 'rows', cx - half * 0.6, cx + half * 0.6), n, s.h / (n * 3));
  return pk.length === n ? pk.map((y) => (y + 0.5) / s.h) : null;
}

/** "a, b, c" → ['a', 'b', 'c'] (empty parts dropped). */
export const parseList = (t: string) =>
  t
    .split(/[,;\t]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Treatment rows: "Drug: + − +" or "Drug + - +" → name and one mark per lane (- becomes −). */
export function parseRows(text: string): { name: string; marks: string[] }[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(.*?)[:|]\s*(.*)$/) ?? l.match(/^(.*?)\s+((?:[+\-−–]\s*)+)$/);
      const [name, rest] = m ? [m[1].trim(), m[2]] : ['', l];
      const marks = rest
        .split(/\s+|,/)
        .filter(Boolean)
        .map((x) => (x === '-' || x === '–' ? '−' : x));
      return { name, marks };
    });
}

/** Marker values "250, 130 kDa, 70" → numbers (largest first, as they run down the blot). */
export const parseMarkers = (t: string) =>
  parseList(t.replace(/kda/gi, ''))
    .map(Number)
    .filter((v) => v > 0)
    .sort((a, b) => b - a);

/**
 * Box (x, y, w, h, before rotation) of a label w × h rotated by `deg` (negative = rising to the right)
 * about its centre, so that its start (left end of the baseline) sits at (ax, ay).
 */
export function angledBox(ax: number, ay: number, w: number, h: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  const ox = -w / 2, oy = h / 2;
  const rx = ox * Math.cos(a) - oy * Math.sin(a), ry = ox * Math.sin(a) + oy * Math.cos(a);
  const cx = ax - rx, cy = ay - ry;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

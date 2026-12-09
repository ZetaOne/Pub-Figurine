// Duplicate search, second stage: is panel A (any angle, mirrored or not, any
// scale) a copy of part of panel B? Works on small grey images.
//
// 1. A's central disc is sampled in polar form (rings × angles) and turned into a
//    rotation-invariant descriptor (ring means + angular Fourier magnitudes).
// 2. Discs in B, over a grid of positions and radii, get the same descriptor;
//    the closest few are candidates.
// 3. Each candidate is verified: the best angle (and mirror) is found by circular
//    correlation, positions and radii are refined, and the polar samples must
//    correlate above a strict threshold.

export interface Gray {
  /** Intensities, row-major. */
  v: Float32Array;
  w: number;
  h: number;
}

/** Longest side of the grey images the search works on. */
export const SEARCH_SIZE = 256;
const RINGS = 8;
const ANGLES = 32;
const HARM = 3;
const FINE_RINGS = 12;
const FINE_ANGLES = 64;
/** Smallest disc radius (px of the search image) worth comparing. */
const MIN_R = 12;
/** Verified correlation needed to report a copy. */
export const SEARCH_SAME = 0.99;

function sample(g: Gray, x: number, y: number): number {
  const x0 = Math.max(0, Math.min(g.w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(g.h - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const i = y0 * g.w + x0;
  const a = g.v[i], b = g.v[i + 1], c = g.v[i + g.w], d = g.v[i + g.w + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

const COS = (n: number) => Float32Array.from({ length: n }, (_, k) => Math.cos((2 * Math.PI * k) / n));
const SIN = (n: number) => Float32Array.from({ length: n }, (_, k) => Math.sin((2 * Math.PI * k) / n));
const C1 = COS(ANGLES), S1 = SIN(ANGLES), C2 = COS(FINE_ANGLES), S2 = SIN(FINE_ANGLES);

/** Polar samples of the disc (cx, cy, r): rings (inner → outer) × angles, zero-mean unit-length. */
export function polar(g: Gray, cx: number, cy: number, r: number, rings: number, angles: number): Float32Array | null {
  const out = new Float32Array(rings * angles);
  const c = angles === ANGLES ? C1 : angles === FINE_ANGLES ? C2 : COS(angles);
  const s = angles === ANGLES ? S1 : angles === FINE_ANGLES ? S2 : SIN(angles);
  let mean = 0;
  for (let k = 0; k < rings; k++) {
    const rr = (r * (k + 0.5)) / rings;
    for (let a = 0; a < angles; a++) mean += out[k * angles + a] = sample(g, cx + rr * c[a], cy + rr * s[a]);
  }
  mean /= out.length;
  let ss = 0;
  for (let i = 0; i < out.length; i++) ss += (out[i] -= mean) ** 2;
  if (ss < 1e-6) return null;
  const n = 1 / Math.sqrt(ss);
  for (let i = 0; i < out.length; i++) out[i] *= n;
  return out;
}

/** Distinct bright features (local maxima clearly above the disc's mean) inside a disc. */
export function peaks(g: Gray, cx: number, cy: number, r: number): number {
  let mean = 0, ss = 0, n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(g.h, cy + r); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(g.w, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const v = g.v[y * g.w + x];
        mean += v;
        ss += v * v;
        n++;
      }
  if (!n) return 0;
  mean /= n;
  const sd = Math.sqrt(Math.max(0, ss / n - mean * mean));
  let count = 0;
  for (let y = Math.max(1, Math.ceil(cy - r)); y < Math.min(g.h - 1, cy + r); y++)
    for (let x = Math.max(1, Math.ceil(cx - r)); x < Math.min(g.w - 1, cx + r); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const i = y * g.w + x, v = g.v[i];
      if (v < mean + 0.5 * sd) continue;
      if (v > g.v[i - 1] && v >= g.v[i + 1] && v > g.v[i - g.w] && v >= g.v[i + g.w] && v > g.v[i - g.w - 1] && v >= g.v[i + g.w + 1] && v > g.v[i - g.w + 1] && v >= g.v[i + g.w - 1]) count++;
    }
  return count;
}

/** Share of a polar pattern's energy that varies around the rings (0 = only round shapes). */
export function angularShare(p: Float32Array, rings: number, angles: number): number {
  let ang = 0;
  for (let k = 0; k < rings; k++) {
    let m = 0;
    for (let a = 0; a < angles; a++) m += p[k * angles + a];
    m /= angles;
    for (let a = 0; a < angles; a++) ang += (p[k * angles + a] - m) ** 2;
  }
  return ang; // p has unit length, so this is already a fraction
}

/** Rotation- and mirror-invariant descriptor of coarse polar samples. */
function describe(p: Float32Array): Float32Array {
  const d = new Float32Array(RINGS * (1 + HARM));
  for (let k = 0; k < RINGS; k++) {
    let m = 0;
    for (let a = 0; a < ANGLES; a++) m += p[k * ANGLES + a];
    d[k] = m / Math.sqrt(ANGLES);
    for (let h = 1; h <= HARM; h++) {
      let re = 0, im = 0;
      for (let a = 0; a < ANGLES; a++) {
        const j = (h * a) % ANGLES;
        re += p[k * ANGLES + a] * C1[j];
        im += p[k * ANGLES + a] * S1[j];
      }
      d[RINGS + k * HARM + h - 1] = Math.hypot(re, im) / Math.sqrt(ANGLES / 2);
    }
  }
  return d;
}

interface Disc {
  x: number;
  y: number;
  r: number;
  d: Float32Array;
}

/** Descriptors of discs over B: radii from MIN_R up, positions on a grid. Cache per image. */
export function discs(g: Gray): Disc[] {
  const out: Disc[] = [];
  const pyr = pyramid(g);
  const rMax = Math.min(g.w, g.h) / 2 - 1;
  for (let r = MIN_R; r <= rMax; r *= 1.12) {
    // Sample from a level whose pixels are about as coarse as the descriptor's rings (no aliasing).
    const L = coarseLevel(pyr, r);
    const step = Math.max(2, Math.round(r / 6));
    for (let y = r; y <= g.h - r; y += step)
      for (let x = r; x <= g.w - r; x += step) {
        const p = polar(L.g, x / L.k, y / L.k, r / L.k, RINGS, ANGLES);
        if (p) out.push({ x, y, r, d: describe(p) });
      }
  }
  return out;
}

/** Image pyramid: the image, then halves (up to 1/16). */
function pyramid(g: Gray): { g: Gray; k: number }[] {
  const out = [{ g, k: 1 }];
  while (out.length < 5 && Math.min(out[out.length - 1].g.w, out[out.length - 1].g.h) >= 16)
    out.push({ g: halve(out[out.length - 1].g), k: out[out.length - 1].k * 2 });
  return out;
}

/** Coarsest level on which a disc of radius r still spans COARSE_R pixels. */
const COARSE_R = 12;
function coarseLevel(pyr: { g: Gray; k: number }[], r: number) {
  let L = pyr[0];
  for (const l of pyr) if (r / l.k >= COARSE_R) L = l;
  return L;
}

/** Best circular-shift correlation of two fine polar patterns (B against A, A possibly mirrored). */
function bestShift(pa: Float32Array, pb: Float32Array): { r: number; angle: number; mirror: boolean } {
  let best = { r: -2, angle: 0, mirror: false };
  for (const mirror of [false, true])
    for (let sh = 0; sh < FINE_ANGLES; sh++) {
      let r = 0;
      for (let k = 0; k < FINE_RINGS; k++) {
        const row = k * FINE_ANGLES;
        for (let a = 0; a < FINE_ANGLES; a++) {
          const aa = mirror ? (FINE_ANGLES - a) % FINE_ANGLES : a;
          r += pa[row + aa] * pb[row + ((a + sh) % FINE_ANGLES)];
        }
      }
      if (r > best.r) best = { r, angle: (sh * 360) / FINE_ANGLES, mirror };
    }
  return best;
}

export interface Found {
  r: number;
  /** Angle (degrees) and mirroring of A inside B. */
  angle: number;
  mirror: boolean;
  /** A's size relative to B's search image (1 = same scale). */
  scale: number;
}

/**
 * Look for A's central disc anywhere in B. `bDiscs` is `discs(b)` (cache it).
 * Returns the verified match, or null.
 */
export function findIn(a: Gray, b: Gray, bDiscs: Disc[]): Found | null {
  const m = searchScores(a, b, bDiscs);
  return m && m.real.r >= SEARCH_SAME && m.parts >= PARTS_SAME && m.features >= MIN_FEATURES ? m.real : null;
}

/** Each of the four part checks must correlate at least this well. */
export const PARTS_SAME = 0.93;
/** A matched region needs this many distinct features to count as evidence (2–3 blobs can be lined up by chance). */
export const MIN_FEATURES = 3;

/** Half-size grey image (2 × 2 box average). */
function halve(g: Gray): Gray {
  const w = Math.max(1, g.w >> 1), h = Math.max(1, g.h >> 1);
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.w + 2 * x;
      v[y * w + x] = (g.v[i] + g.v[i + 1] + g.v[i + g.w] + g.v[i + g.w + 1]) / 4;
    }
  return { v, w, h };
}

/**
 * Best match of A's central disc in B, and the worst of four part checks:
 * the match's transform must also carry four off-centre discs of A onto B.
 */
export function searchScores(a: Gray, b: Gray, bDiscs: Disc[]): { real: Found; parts: number; features: number } | null {
  const ra = Math.min(a.w, a.h) / 2 - 1;
  if (ra < MIN_R) return null;
  const cx = a.w / 2, cy = a.h / 2;
  const LA = coarseLevel(pyramid(a), ra);
  const pc = polar(LA.g, cx / LA.k, cy / LA.k, ra / LA.k, RINGS, ANGLES);
  if (!pc) return null;
  // A pyramid, so A is compared at about B's resolution for the candidate's scale.
  const levels: { g: Gray; k: number; pf: Float32Array | null }[] = [];
  for (let g = a, k = 1; levels.length < 4 && Math.min(g.w, g.h) / 2 - 1 >= MIN_R / 2; g = halve(g), k *= 2)
    levels.push({ g, k, pf: polar(g, g.w / 2, g.h / 2, Math.min(g.w, g.h) / 2 - 1, FINE_RINGS, FINE_ANGLES) });
  const pf0 = levels[0].pf;
  if (!pf0) return null;
  // Round, featureless centres (one round cell) match too many places: not testable.
  if (angularShare(pf0, FINE_RINGS, FINE_ANGLES) < 0.25) return null;
  const real = search(pc, levels, ra, b, bDiscs);
  if (!real) return null;
  if (real.r < SEARCH_SAME) return { real, parts: -1, features: 0 };
  return { real, parts: partScore(levels, ra, b, real), features: peaks(b, real.bx, real.by, real.scale * ra) };
}

const levelFor = (levels: { k: number }[], s: number) => {
  let best = 0;
  for (let i = 1; i < levels.length; i++) if (levels[i].k <= 1 / s + 1e-9) best = i;
  return best;
};

/** Map a point given relative to A's centre (in A pixels) into B with the found transform. */
function mapToB(f: Found & { bx: number; by: number }, ra: number, dx: number, dy: number): [number, number] {
  const s = f.scale;
  const rho = Math.hypot(dx, dy), phi = Math.atan2(dy, dx);
  const t = ((f.mirror ? -phi : phi) + (f.angle * Math.PI) / 180);
  void ra;
  return [f.bx + s * rho * Math.cos(t), f.by + s * rho * Math.sin(t)];
}

/** Worst correlation of four off-centre discs of A with where the transform puts them in B. */
function partScore(levels: { g: Gray; k: number }[], ra: number, b: Gray, f: Found & { bx?: number; by?: number }): number {
  const ff = f as Found & { bx: number; by: number };
  const L = levels[levelFor(levels, f.scale)];
  const g = L.g, k = L.k;
  const cx = g.w / 2, cy = g.h / 2, h = ra / 2 / k, q = (ra * 0.45) / k;
  let worst = 2;
  for (const [ox, oy] of [[h, 0], [-h, 0], [0, h], [0, -h]]) {
    const n = 6 * 32;
    const pa = new Float32Array(n), pb = new Float32Array(n);
    let i = 0;
    for (let r = 0; r < 6; r++)
      for (let a = 0; a < 32; a++, i++) {
        const rr = (q * (r + 0.5)) / 6, th = (2 * Math.PI * a) / 32;
        const x = cx + ox + rr * Math.cos(th), y = cy + oy + rr * Math.sin(th);
        pa[i] = sample(g, x, y);
        // Back to level-0 A pixels relative to the centre, then into B.
        const [bx, by] = mapToB(ff, ra, (x - cx) * k, (y - cy) * k);
        if (bx < 0 || by < 0 || bx > b.w - 1 || by > b.h - 1) return -1;
        pb[i] = sample(b, bx, by);
      }
    worst = Math.min(worst, pearson(pa, pb));
  }
  return worst;
}

function pearson(x: Float32Array, y: Float32Array): number {
  let mx = 0, my = 0;
  for (let i = 0; i < x.length; i++) { mx += x[i]; my += y[i]; }
  mx /= x.length; my /= y.length;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i] - mx, c = y[i] - my;
    xy += a * c; xx += a * a; yy += c * c;
  }
  return xx > 1e-9 && yy > 1e-9 ? xy / Math.sqrt(xx * yy) : 0;
}

type Match = Found & { bx: number; by: number };

/** B's fine polar samples at (x, y, r), turned by `deg` and optionally mirrored, to line up with A's. */
function polarB(b: Gray, x: number, y: number, r: number, deg: number, mirror: boolean): Float32Array | null {
  const out = new Float32Array(FINE_RINGS * FINE_ANGLES);
  const t0 = (deg * Math.PI) / 180;
  let mean = 0;
  for (let k = 0; k < FINE_RINGS; k++) {
    const rr = (r * (k + 0.5)) / FINE_RINGS;
    for (let a = 0; a < FINE_ANGLES; a++) {
      const th = (mirror ? -1 : 1) * ((2 * Math.PI * a) / FINE_ANGLES) + t0;
      mean += out[k * FINE_ANGLES + a] = sample(b, x + rr * Math.cos(th), y + rr * Math.sin(th));
    }
  }
  mean /= out.length;
  let ss = 0;
  for (let i = 0; i < out.length; i++) ss += (out[i] -= mean) ** 2;
  if (ss < 1e-6) return null;
  const n = 1 / Math.sqrt(ss);
  for (let i = 0; i < out.length; i++) out[i] *= n;
  return out;
}

const dot = (x: Float32Array, y: Float32Array) => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * y[i];
  return s;
};

/** Continuous refinement of a match (position, radius, angle) by coordinate descent. */
function refine(m: Match, levels: { k: number; pf: Float32Array | null }[], ra: number, b: Gray): Match {
  let cur = { ...m };
  const score = (c: Match) => {
    if (c.bx - c.scale * ra < 0 || c.by - c.scale * ra < 0 || c.bx + c.scale * ra > b.w || c.by + c.scale * ra > b.h) return -2;
    const pf = levels[levelFor(levels, c.scale)].pf;
    const pb = pf && polarB(b, c.bx, c.by, c.scale * ra, c.angle, c.mirror);
    return pf && pb ? dot(pf, pb) : -2;
  };
  cur.r = score(cur);
  for (const [dp, ds, da] of [[1, 0.02, 2], [0.5, 0.01, 1], [0.25, 0.005, 0.5], [0.12, 0.0025, 0.25]])
    for (let round = 0; round < 6; round++) {
      let improved = false;
      const tries: Partial<Match>[] = [
        { bx: cur.bx + dp }, { bx: cur.bx - dp }, { by: cur.by + dp }, { by: cur.by - dp },
        { scale: cur.scale * (1 + ds) }, { scale: cur.scale * (1 - ds) },
        { angle: cur.angle + da }, { angle: cur.angle - da },
      ];
      for (const t of tries) {
        const c = { ...cur, ...t };
        const r = score(c);
        if (r > cur.r + 1e-6) {
          cur = { ...c, r };
          improved = true;
        }
      }
      if (!improved) break;
    }
  return cur;
}

/** Nearest descriptors kept, how many of those get the fine check, and how many are refined. */
const CANDIDATES = 1000;
const FINE = 16;
const REFINE = 16;

/** Best circular-shift correlation of two coarse polar patterns (either mirroring). */
function coarseShift(pa: Float32Array, pb: Float32Array): number {
  let best = -2;
  for (const mirror of [false, true])
    for (let sh = 0; sh < ANGLES; sh++) {
      let r = 0;
      for (let k = 0; k < RINGS; k++) {
        const row = k * ANGLES;
        for (let a = 0; a < ANGLES; a++) r += pa[row + (mirror ? (ANGLES - a) % ANGLES : a)] * pb[row + ((a + sh) % ANGLES)];
      }
      if (r > best) best = r;
    }
  return best;
}

function search(pc: Float32Array, levels: { k: number; pf: Float32Array | null }[], ra: number, b: Gray, bDiscs: Disc[]): Match | null {
  const da = describe(pc);
  // 1. Nearest descriptors (a partial selection: keep the CANDIDATES smallest distances).
  const dist = new Float32Array(bDiscs.length);
  bDiscs.forEach((dsc, k) => {
    let d = 0;
    for (let i = 0; i < da.length; i++) d += (da[i] - dsc.d[i]) ** 2;
    dist[k] = d;
  });
  const order = Array.from(dist.keys());
  const cut = order.length > CANDIDATES ? Float32Array.from(dist).sort()[CANDIDATES - 1] : Infinity;
  const near = order.filter((k) => dist[k] <= cut).slice(0, CANDIDATES * 2);

  // 2. Coarse rotational correlation for each (cheap), on the same smoothed levels as the descriptors.
  const pyr = pyramid(b);
  const coarse = near
    .map((k) => {
      const c = bDiscs[k];
      const L = coarseLevel(pyr, c.r);
      const pb = polar(L.g, c.x / L.k, c.y / L.k, c.r / L.k, RINGS, ANGLES);
      return { k, r: pb ? coarseShift(pc, pb) : -2 };
    })
    .sort((x, y) => y.r - x.r)
    .slice(0, FINE);

  // 3. Fine check (best angle and mirroring) on the best of those.
  const scored: Match[] = [];
  for (const { k } of coarse) {
    const c = bDiscs[k];
    const pf = levels[levelFor(levels, c.r / ra)].pf;
    const pb = pf && polar(b, c.x, c.y, c.r, FINE_RINGS, FINE_ANGLES);
    if (!pf || !pb) continue;
    const m = bestShift(pf, pb);
    scored.push({ r: m.r, angle: m.angle, mirror: m.mirror, scale: c.r / ra, bx: c.x, by: c.y });
  }
  scored.sort((x, y) => y.r - x.r);

  // 4. Search around the best few and fine-tune them.
  let best: Match | null = null;
  for (const c0 of scored.slice(0, REFINE)) {
    const r0 = c0.scale * ra;
    const pf = levels[levelFor(levels, c0.scale)].pf!;
    let local = c0;
    const st = Math.max(1, Math.round(r0 / 12));
    for (const dr of [0.94, 1, 1.06])
      for (let dy = -st; dy <= st; dy += st)
        for (let dx = -st; dx <= st; dx += st) {
          const r = r0 * dr, x = c0.bx + dx, y = c0.by + dy;
          if (x - r < 0 || y - r < 0 || x + r > b.w || y + r > b.h) continue;
          const pb = polar(b, x, y, r, FINE_RINGS, FINE_ANGLES);
          if (!pb) continue;
          const m = bestShift(pf, pb);
          if (m.r > local.r) local = { r: m.r, angle: m.angle, mirror: m.mirror, scale: r / ra, bx: x, by: y };
        }
    const f = refine(local, levels, ra, b);
    if (!best || f.r > best.r) best = f;
  }
  return best;
}

/** Grey image of the RGBA region `crop`, longest side ≤ SEARCH_SIZE (brightest channel, area-averaged). */
export function grayOf(data: Uint8Array | Uint8ClampedArray, w: number, h: number, crop: { x: number; y: number; w: number; h: number }): Gray | null {
  const x0 = Math.max(0, Math.floor(crop.x)), y0 = Math.max(0, Math.floor(crop.y));
  const x1 = Math.min(w, Math.ceil(crop.x + crop.w)), y1 = Math.min(h, Math.ceil(crop.y + crop.h));
  const cw = x1 - x0, ch = y1 - y0;
  if (cw < 8 || ch < 8) return null;
  const k = Math.min(1, SEARCH_SIZE / Math.max(cw, ch));
  const gw = Math.max(1, Math.round(cw * k)), gh = Math.max(1, Math.round(ch * k));
  const sum = new Float32Array(gw * gh), n = new Float32Array(gw * gh);
  for (let y = y0; y < y1; y++) {
    const by = Math.min(gh - 1, Math.floor((y - y0) * k)) * gw;
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      const al = data[i + 3] / 255;
      const b = by + Math.min(gw - 1, Math.floor((x - x0) * k));
      sum[b] += Math.max(data[i], data[i + 1], data[i + 2]) * al + 255 * (1 - al);
      n[b]++;
    }
  }
  for (let i = 0; i < sum.length; i++) sum[i] = n[i] ? sum[i] / n[i] : 0;
  return { v: sum, w: gw, h: gh };
}

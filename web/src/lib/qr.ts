// QR code encoder (ISO/IEC 18004, model 2), written from the standard:
// byte mode, versions 1–15, error correction L/M/Q/H, automatic mask.

export type Ecc = 'L' | 'M' | 'Q' | 'H';

// Per version: [ec codewords per block, blocks in group 1, data per block, blocks in group 2] for L, M, Q, H.
// Group-2 blocks hold one more data codeword than group-1 blocks.
const EC: Record<Ecc, [number, number, number, number][]> = {
  L: [[7, 1, 19, 0], [10, 1, 34, 0], [15, 1, 55, 0], [20, 1, 80, 0], [26, 1, 108, 0], [18, 2, 68, 0], [20, 2, 78, 0], [24, 2, 97, 0], [30, 2, 116, 0], [18, 2, 68, 2], [20, 4, 81, 0], [24, 2, 92, 2], [26, 4, 107, 0], [30, 3, 115, 1], [22, 5, 87, 1]],
  M: [[10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0], [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1], [30, 1, 50, 4], [22, 6, 36, 2], [22, 8, 37, 1], [24, 4, 40, 5], [24, 5, 41, 5]],
  Q: [[13, 1, 13, 0], [22, 1, 22, 0], [18, 2, 17, 0], [26, 2, 24, 0], [18, 2, 15, 2], [24, 4, 19, 0], [18, 2, 14, 4], [22, 4, 18, 2], [20, 4, 16, 4], [24, 6, 19, 2], [28, 4, 22, 4], [26, 4, 20, 6], [24, 8, 20, 4], [20, 11, 16, 5], [30, 5, 24, 7]],
  H: [[17, 1, 9, 0], [28, 1, 16, 0], [22, 2, 13, 0], [16, 4, 9, 0], [22, 2, 11, 2], [28, 4, 15, 0], [26, 4, 13, 1], [26, 4, 14, 2], [24, 4, 12, 4], [28, 6, 15, 2], [24, 3, 12, 8], [28, 7, 14, 4], [22, 12, 11, 4], [24, 11, 12, 5], [24, 11, 12, 7]],
};
export const MAX_VERSION = 15;
const ECC_BITS: Record<Ecc, number> = { L: 1, M: 0, Q: 3, H: 2 };

/** Codewords (data + EC) a version holds. */
export function totalCodewords(v: number): number {
  let bits = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const n = Math.floor(v / 7) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (v >= 7) bits -= 36;
  }
  return Math.floor(bits / 8);
}
export function dataCodewords(v: number, ecc: Ecc): number {
  const [, b1, d1, b2] = EC[ecc][v - 1];
  return b1 * d1 + b2 * (d1 + 1);
}

/** Error-correction codewords of a version and level (all blocks). */
export function ecCodewords(v: number, ecc: Ecc): number {
  const [ec, b1, , b2] = EC[ecc][v - 1];
  return ec * (b1 + b2);
}

// ---------- Reed–Solomon over GF(256), polynomial 0x11D ----------
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function generator(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= mul(g[j], EXP[i]);
    }
    g = next;
  }
  return g;
}
export function rsRemainder(data: number[], n: number): number[] {
  const g = generator(n);
  const r = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const c = r[i];
    if (c) for (let j = 0; j < g.length; j++) r[i + j] ^= mul(g[j], c);
  }
  return r.slice(data.length);
}

// ---------- data ----------
function encodeData(bytes: Uint8Array, v: number, ecc: Ecc): number[] {
  const cap = dataCodewords(v, ecc) * 8;
  const bits: number[] = [];
  const put = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let p = 0; out.length < cap / 8; p++) out.push(p % 2 ? 0x11 : 0xec);
  return out;
}

function interleave(data: number[], v: number, ecc: Ecc): number[] {
  const [ecn, b1, d1, b2] = EC[ecc][v - 1];
  const blocks: number[][] = [];
  let o = 0;
  for (let i = 0; i < b1 + b2; i++) {
    const len = i < b1 ? d1 : d1 + 1;
    blocks.push(data.slice(o, o + len));
    o += len;
  }
  const ecs = blocks.map((b) => rsRemainder(b, ecn));
  const out: number[] = [];
  for (let i = 0; i <= d1; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecn; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

// ---------- matrix ----------
export function alignmentPositions(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, size = 17 + 4 * v;
  const step = Math.ceil((size - 13) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = size - 7; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

const bch = (data: number, gen: number, genBits: number, dataBits: number) => {
  let r = data << (genBits - 1);
  for (let i = dataBits + genBits - 2; i >= genBits - 1; i--) if ((r >>> i) & 1) r ^= gen << (i - genBits + 1);
  return (data << (genBits - 1)) | r;
};
export const formatBits = (ecc: Ecc, mask: number) => bch((ECC_BITS[ecc] << 3) | mask, 0x537, 11, 5) ^ 0x5412;
export const versionBits = (v: number) => bch(v, 0x1f25, 13, 6);

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

class Grid {
  dark: Uint8Array;
  fn: Uint8Array;
  constructor(public size: number) {
    this.dark = new Uint8Array(size * size);
    this.fn = new Uint8Array(size * size);
  }
  set(x: number, y: number, d: boolean, fn = true) {
    this.dark[y * this.size + x] = d ? 1 : 0;
    if (fn) this.fn[y * this.size + x] = 1;
  }
  get(x: number, y: number) {
    return this.dark[y * this.size + x] === 1;
  }
}

function functionPatterns(g: Grid, v: number) {
  const s = g.size;
  for (let i = 0; i < s; i++) {
    g.set(6, i, i % 2 === 0);
    g.set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [s - 4, 3], [3, s - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= s || y >= s) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        g.set(x, y, d !== 2 && d !== 4);
      }
  const al = alignmentPositions(v);
  for (const ay of al)
    for (const ax of al) {
      if ((ax === 6 && ay === 6) || (ax === 6 && ay === s - 7) || (ax === s - 7 && ay === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) g.set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  // Reserve the format areas (written later).
  drawFormat(g, 0);
  if (v >= 7) {
    const b = versionBits(v);
    for (let i = 0; i < 18; i++) {
      const d = ((b >>> i) & 1) === 1, a = s - 11 + (i % 3), c = Math.floor(i / 3);
      g.set(a, c, d);
      g.set(c, a, d);
    }
  }
}

function drawFormat(g: Grid, bits: number) {
  const s = g.size, bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) g.set(8, i, bit(i));
  g.set(8, 7, bit(6));
  g.set(8, 8, bit(7));
  g.set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) g.set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) g.set(s - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) g.set(8, s - 15 + i, bit(i));
  g.set(8, s - 8, true);
}

function placeData(g: Grid, cw: number[]) {
  const s = g.size;
  let i = 0;
  const total = cw.length * 8;
  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < s; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? s - 1 - vert : vert;
        if (g.fn[y * s + x]) continue;
        const d = i < total && ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        g.set(x, y, d, false);
        i++;
      }
  }
}

function applyMask(g: Grid, m: number) {
  const s = g.size;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (!g.fn[y * s + x] && MASKS[m](x, y)) g.dark[y * s + x] ^= 1;
}

/** Penalty score of a finished symbol (lower is better). */
export function penalty(g: { size: number; get(x: number, y: number): boolean }): number {
  const s = g.size;
  let p = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= s; i++) {
      if (i < s && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) p += 3 + run - 5;
        run = 1;
      }
    }
    // Finder-like 1:1:3:1:1 with four light modules on one side.
    for (let i = 0; i + 11 <= s; i++) {
      const pat = [1, 0, 1, 1, 1, 0, 1];
      const isPat = (o: number) => pat.every((b, k) => get(o + k) === (b === 1));
      const light = (o: number) => [0, 1, 2, 3].every((k) => !get(o + k));
      if ((isPat(i) && light(i + 7)) || (light(i) && isPat(i + 4))) p += 40;
    }
  };
  for (let y = 0; y < s; y++) line((x) => g.get(x, y));
  for (let x = 0; x < s; x++) line((y) => g.get(x, y));
  for (let y = 0; y < s - 1; y++)
    for (let x = 0; x < s - 1; x++) {
      const c = g.get(x, y);
      if (c === g.get(x + 1, y) && c === g.get(x, y + 1) && c === g.get(x + 1, y + 1)) p += 3;
    }
  let dark = 0;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (g.get(x, y)) dark++;
  p += Math.floor(Math.abs(dark * 20 - s * s * 10) / (s * s)) * 10;
  return p;
}

export interface QrCode {
  size: number;
  version: number;
  mask: number;
  /** Row-major, 1 = dark. */
  modules: Uint8Array;
}

/** Encode text (UTF-8) as a QR code. `mask` forces a mask pattern (0–7). */
export function encodeQr(text: string, ecc: Ecc = 'M', mask?: number): QrCode {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= MAX_VERSION && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataCodewords(v, ecc) * 8) v++;
  if (v > MAX_VERSION) throw new Error(`Too long for a QR code at level ${ecc} (${bytes.length} bytes; at most ${dataCodewords(MAX_VERSION, ecc) - 3}). Use a shorter link.`);
  const cw = interleave(encodeData(bytes, v, ecc), v, ecc);
  const size = 17 + 4 * v;
  let best: Grid | null = null, bestMask = 0, bestP = Infinity;
  for (const m of mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
    const g = new Grid(size);
    functionPatterns(g, v);
    placeData(g, cw);
    applyMask(g, m);
    drawFormat(g, formatBits(ecc, m));
    const p = mask === undefined ? penalty(g) : 0;
    if (p < bestP) [best, bestMask, bestP] = [g, m, p];
  }
  return { size, version: v, mask: bestMask, modules: best!.dark };
}

/** SVG path of the dark modules in a 48-unit box (as icons use), with a 2-module quiet zone. */
export function qrPath(q: QrCode, box = 48, quiet = 2): string {
  const k = box / (q.size + quiet * 2);
  const f = (v: number) => +v.toFixed(3);
  let d = '';
  for (let y = 0; y < q.size; y++) {
    let x = 0;
    while (x < q.size) {
      if (!q.modules[y * q.size + x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < q.size && q.modules[y * q.size + e]) e++;
      // Slight overlap hides hairline seams between modules.
      d += `M${f((x + quiet) * k)} ${f((y + quiet) * k)}h${f((e - x) * k)}v${f(k + 0.01)}h${f(-(e - x) * k)}z`;
      x = e;
    }
  }
  return d;
}

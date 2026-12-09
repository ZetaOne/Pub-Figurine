// Synthetic images for the duplicate-search tests.

/** Field of blobs and ring-shaped "cells", RGBA. */
export function field(w: number, h: number, seed: number, rings = false, puncta = 150): Uint8Array {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const blobs = Array.from({ length: 16 }, () => [rnd() * w, rnd() * h, 6 + rnd() * 18, 60 + rnd() * 160]);
  const dots = Array.from({ length: puncta }, () => [rnd() * w, rnd() * h, 1.5 + rnd() * 2.5, 40 + rnd() * 120]);
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 10;
      for (const [bx, by, r, a] of blobs) {
        const q = Math.hypot(x - bx, y - by);
        v += rings ? a * Math.exp(-((q - r) ** 2) / 8) : a * Math.exp(-(q * q) / (2 * r * r));
      }
      for (const [bx, by, r, a] of dots) {
        const q2 = (x - bx) ** 2 + (y - by) ** 2;
        if (q2 < 100) v += a * Math.exp(-q2 / (2 * r * r));
      }
      const i = (y * w + x) * 4;
      d[i] = d[i + 2] = Math.min(255, v);
      d[i + 1] = Math.min(255, v * 0.4);
      d[i + 3] = 255;
    }
  return d;
}

/** Region of `src` (w × h) seen through a rotation/mirror/scale: an out × out RGBA image. */
export function warp(src: Uint8Array, w: number, h: number, cx: number, cy: number, size: number, deg: number, mirror: boolean, out: number): Uint8Array {
  const o = new Uint8Array(out * out * 4);
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  // 3 × 3 supersampling, like a real resampler (no aliasing of small spots).
  for (let y = 0; y < out; y++)
    for (let x = 0; x < out; x++) {
      const acc = [0, 0, 0, 0];
      let n = 0;
      for (let j = 0; j < 3; j++)
        for (let i2 = 0; i2 < 3; i2++) {
          let u = ((x + (i2 + 0.5) / 3) / out - 0.5) * size, v = ((y + (j + 0.5) / 3) / out - 0.5) * size;
          if (mirror) u = -u;
          const sx = Math.round(cx + u * c - v * s), sy = Math.round(cy + u * s + v * c);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          for (let q = 0; q < 4; q++) acc[q] += src[(sy * w + sx) * 4 + q];
          n++;
        }
      if (n) o.set(acc.map((t) => t / n), (y * out + x) * 4);
    }
  return o;
}


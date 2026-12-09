import { describe, expect, it } from 'vitest';
import { compare, fingerprint, FP, overlapFraction, SAME } from './dupcheck';
import { commonPrefix, pathOf, scaleAbout } from './groups';
import { align, distribute, matchSize, units } from './layout';
import type { Item } from './model';

/** Random-ish blob image, RGBA, w × h. */
function img(w: number, h: number, seed: number): Uint8Array {
  const d = new Uint8Array(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const blobs = Array.from({ length: 12 }, () => [rnd() * w, rnd() * h, 4 + rnd() * 12, 80 + rnd() * 175]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 10;
      for (const [bx, by, r, a] of blobs) v += a * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * r * r));
      const i = (y * w + x) * 4;
      d[i] = Math.min(255, v);
      d[i + 1] = Math.min(255, v * 0.3);
      d[i + 2] = Math.min(255, v);
      d[i + 3] = 255;
    }
  return d;
}

/** Apply one of the 8 square symmetries to a w × h RGBA image. */
function transform(d: Uint8Array, w: number, h: number, t: number): { d: Uint8Array; w: number; h: number } {
  const swap = t === 1 || t === 3 || t === 6 || t === 7;
  const W = swap ? h : w, H = swap ? w : h;
  const o = new Uint8Array(d.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [X, Y] = [
        [x, y], [h - 1 - y, x], [w - 1 - x, h - 1 - y], [y, w - 1 - x],
        [w - 1 - x, y], [x, h - 1 - y], [y, x], [h - 1 - y, w - 1 - x],
      ][t];
      o.set(d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (Y * W + X) * 4);
    }
  return { d: o, w: W, h: H };
}

describe('duplicate fingerprints', () => {
  const w = 160, h = 120;
  const a = img(w, h, 7);
  const fa = fingerprint(a, w, h, { x: 0, y: 0, w, h })!;

  it('finds a copy under every rotation and mirror', () => {
    for (let t = 0; t < 8; t++) {
      const b = transform(a, w, h, t);
      const fb = fingerprint(b.d, b.w, b.h, { x: 0, y: 0, w: b.w, h: b.h })!;
      expect(compare(fa, fb).r, `transform ${t}`).toBeGreaterThan(0.99);
    }
  });

  it('finds a recoloured, rescaled copy', () => {
    const half = new Uint8Array((w / 2) * (h / 2) * 4);
    for (let y = 0; y < h / 2; y++)
      for (let x = 0; x < w / 2; x++) {
        const i = ((y * 2) * w + x * 2) * 4, o = (y * (w / 2) + x) * 4;
        half[o] = 0; half[o + 1] = a[i]; half[o + 2] = 0; half[o + 3] = 255; // magenta → green
      }
    const fb = fingerprint(half, w / 2, h / 2, { x: 0, y: 0, w: w / 2, h: h / 2 })!;
    expect(compare(fa, fb).r).toBeGreaterThan(SAME);
  });

  it('does not match a different field of view', () => {
    for (const seed of [8, 9, 10, 11]) {
      const fb = fingerprint(img(w, h, seed), w, h, { x: 0, y: 0, w, h })!;
      expect(compare(fa, fb).r).toBeLessThan(SAME);
    }
  });

  it('ignores flat regions and tiny crops', () => {
    const flat = new Uint8Array(40 * 40 * 4).fill(128);
    expect(fingerprint(flat, 40, 40, { x: 0, y: 0, w: 40, h: 40 })).toBeNull();
    expect(fingerprint(a, w, h, { x: 0, y: 0, w: 2, h: 2 })).toBeNull();
    expect(fa.v.length).toBe(FP * FP);
  });

  it('measures crop overlap', () => {
    expect(overlapFraction({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 })).toBeCloseTo(0.5);
    expect(overlapFraction({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 })).toBe(0);
  });
});

describe('groups', () => {
  const rect = (id: string, x: number, y: number, w: number, h: number, group?: string): Item =>
    ({ id, type: 'rect', x, y, w, h, group, stroke: '#000', strokePt: 1, fill: 'none' }) as unknown as Item;

  it('treats a group as one unit when aligning', () => {
    const items = [rect('p', 10, 10, 20, 20, 'g'), rect('t', 12, 12, 4, 2, 'g'), rect('q', 50, 30, 20, 20)];
    expect(units(items).length).toBe(2);
    align(items, 'top');
    // The group moved down by 0 (it is the top); q moves up to 10; the label kept its offset.
    expect(items.map((i) => i.y)).toEqual([10, 12, 10]);
    align(items, 'right');
    expect(items[0].x + items[0].w).toBe(70);
    expect(items[1].x - items[0].x).toBe(2);
  });

  it('distributes groups and resizes only their main item', () => {
    const items = [rect('a', 0, 0, 10, 10), rect('b', 30, 0, 10, 10, 'g'), rect('c', 31, 1, 2, 2, 'g'), rect('d', 90, 0, 10, 10)];
    distribute(items, 'x');
    expect(items[1].x).toBe(45);
    expect(items[2].x).toBe(46);
    matchSize([rect('r', 0, 0, 30, 30), ...items.slice(1, 3)], 'both');
    // Shapes in the group scale with their panel (text would keep its size).
    expect([items[1].w, items[2].w]).toEqual([30, 6]);
    expect(items[2].x - items[1].x).toBeCloseTo(3);
  });

  it('nests groups and splits units one level below what is shared', () => {
    const a = rect('a', 0, 0, 10, 10), b = rect('b', 20, 0, 10, 10), c = rect('c', 40, 0, 10, 10);
    a.groups = ['G', 'H'];
    b.groups = ['G', 'H'];
    c.groups = ['G'];
    expect(commonPrefix([a, b, c])).toEqual(['G']);
    expect(units([a, b, c]).map((u) => u.map((i) => i.id))).toEqual([['a', 'b'], ['c']]);
    expect(units([a, b]).length).toBe(2);
    expect(pathOf({ ...c, groups: undefined, group: 'old' } as Item)).toEqual(['old']);
  });

  it('scales items about a corner, keeping text size', () => {
    const r = rect('r', 10, 10, 20, 10);
    scaleAbout(r, { x: 10, y: 10, w: 20, h: 10 }, 10, 10, 2);
    expect([r.x, r.y, r.w, r.h]).toEqual([10, 10, 40, 20]);
    const t = { id: 't', type: 'text', x: 20, y: 12, w: 8, h: 3, align: 'end', vertical: false } as unknown as Item;
    scaleAbout(t, { x: 20, y: 12, w: 8, h: 3 }, 10, 10, 2);
    // Right edge (28 → 46) and middle (13.5 → 17) follow; size does not.
    expect([t.x + t.w, t.y + t.h / 2, t.w]).toEqual([46, 17, 8]);
  });
});

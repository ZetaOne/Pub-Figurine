import { describe, expect, it } from 'vitest';
import { discs, findIn, grayOf, type Gray } from './dupsearch';
import { field, warp } from './dupsearch.test.helpers';

const full = (d: Uint8Array, w: number, h: number): Gray => grayOf(d, w, h, { x: 0, y: 0, w, h })!;

describe('duplicate search at any angle and scale', () => {
  const W = 480, H = 360;
  const src = field(W, H, 5);
  const b = full(src, W, H);
  const bd = discs(b);

  for (const [deg, mirror, size] of [[17, false, 200], [123, true, 160], [0, false, 300], [251, false, 120]] as [number, boolean, number][])
    it(`finds a ${size}px crop rotated ${deg}°${mirror ? ', mirrored' : ''}`, () => {
      const a = full(warp(src, W, H, 250, 170, size, deg, mirror, 220), 220, 220);
      const f = findIn(a, b, bd);
      expect(f, 'no match').not.toBeNull();
      expect(f!.mirror).toBe(mirror);
    });

  it('stays quiet for different fields (blobs and ring cells)', () => {
    let worst = -1;
    for (const [rings, puncta] of [[false, 150], [true, 150], [false, 0], [true, 0]] as [boolean, number][]) {
      const B = full(field(W, H, 99, rings, puncta), W, H);
      const BD = discs(B);
      for (let seed = 200; seed < 212; seed++) {
        const other = field(W, H, seed, rings, puncta);
        const a = full(warp(other, W, H, 240, 180, 200, seed * 7, false, 200), 200, 200);
        const f = findIn(a, B, BD);
        worst = Math.max(worst, f ? f.r : -1);
      }
    }
    expect(worst).toBe(-1);
  }, 120_000);
});

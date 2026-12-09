import { describe, expect, it } from 'vitest';
import { angledBox, bandSignal, findPeaks, ladderBands, laneCentres, parseMarkers, parseRows, profile } from './blot';

/** A light film with dark bands: lanes at given x centres, ladder bands in lane 0. */
function blot(w: number, h: number, lanes: number[], ladder: number[]): Uint8Array {
  const d = new Uint8Array(w * h * 4).fill(235);
  const dark = (x: number, y: number, k: number) => {
    const i = (y * w + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, d[i] - k);
  };
  lanes.forEach((cx, li) => {
    const bands = li === 0 ? ladder : [0.45 + (li % 2) * 0.1];
    for (const by of bands)
      for (let y = Math.round(by * h) - 3; y <= Math.round(by * h) + 3; y++)
        for (let x = Math.round(cx * w) - 14; x <= Math.round(cx * w) + 14; x++) dark(x, y, 150);
  });
  return d;
}

describe('blot mode', () => {
  const W = 400, H = 160;
  const lanes = [0.08, 0.22, 0.35, 0.5, 0.63, 0.78, 0.92];
  const ladder = [0.12, 0.25, 0.4, 0.6, 0.82];
  const s = bandSignal(blot(W, H, lanes, ladder), W, H, { x: 0, y: 0, w: W, h: H });

  it('treats dark bands on a light film as signal', () => {
    expect(s.v[Math.round(0.55 * H) * W + Math.round(0.22 * W)]).toBeGreaterThan(0.5);
    expect(s.v[5 * W + 5]).toBeLessThan(0.2);
  });

  it('finds the lanes (uneven spacing too)', () => {
    const c = laneCentres(s, 7);
    expect(c.detected).toBe(true);
    c.at.forEach((x, i) => expect(Math.abs(x - lanes[i])).toBeLessThan(0.03));
  });

  it('falls back to even spacing when the count does not fit', () => {
    const c = laneCentres(s, 12);
    expect(c.detected).toBe(false);
    expect(c.at[0]).toBeCloseTo(1 / 24);
  });

  it('finds the ladder bands top to bottom', () => {
    const b = ladderBands(s, lanes[0], 1 / 7, 5)!;
    b.forEach((y, i) => expect(Math.abs(y - ladder[i])).toBeLessThan(0.02));
  });

  it('picks the most prominent peaks, apart', () => {
    const p = Float32Array.from([0, 1, 0, 0, 5, 0, 0, 3, 2.9, 0, 0]);
    expect(findPeaks(p, 2, 2)).toEqual([4, 7]);
    expect(profile(s, 'cols').length).toBe(W);
  });

  it('parses treatment rows and markers', () => {
    expect(parseRows('Drug: + - +\nsiRNA − + +\n')).toEqual([
      { name: 'Drug', marks: ['+', '−', '+'] },
      { name: 'siRNA', marks: ['−', '+', '+'] },
    ]);
    expect(parseMarkers('70, 250 kDa, 130; x, 35')).toEqual([250, 130, 70, 35]);
  });

  it('puts the start of an angled label on its anchor', () => {
    const b = angledBox(10, 20, 8, 2, -45);
    // Start of the baseline = centre + rotate(-w/2, h/2) by -45°.
    const a = (-45 * Math.PI) / 180, cx = b.x + 4, cy = b.y + 1;
    expect(cx + -4 * Math.cos(a) - 1 * Math.sin(a)).toBeCloseTo(10);
    expect(cy + -4 * Math.sin(a) + 1 * Math.cos(a)).toBeCloseTo(20);
  });
});

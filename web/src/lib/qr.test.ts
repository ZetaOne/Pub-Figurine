import { describe, expect, it } from 'vitest';
import { alignmentPositions, dataCodewords, ecCodewords, encodeQr, formatBits, MAX_VERSION, qrPath, totalCodewords, versionBits, type Ecc } from './qr';

// The module grids were checked against segno (all masks, versions 1–13) and decoded with OpenCV.
describe('QR encoder', () => {
  it('block table adds up to each version’s capacity', () => {
    const EC_TOTAL: Record<number, number> = { 1: 26, 7: 196, 10: 346, 15: 655 };
    for (const [v, t] of Object.entries(EC_TOTAL)) expect(totalCodewords(+v)).toBe(t);
    for (let v = 1; v <= MAX_VERSION; v++) for (const e of ['L', 'M', 'Q', 'H'] as Ecc[]) expect(dataCodewords(v, e) + ecCodewords(v, e)).toBe(totalCodewords(v));
    expect([dataCodewords(1, 'M'), dataCodewords(10, 'Q'), dataCodewords(15, 'H')]).toEqual([16, 154, 223]);
  });
  it('format and version bits', () => {
    expect(formatBits('M', 0)).toBe(0x5412);
    expect(formatBits('L', 0)).toBe(0x77c4);
    expect(formatBits('H', 7)).toBe(0x083b);
    expect(versionBits(7)).toBe(0x07c94);
  });
  it('alignment pattern centres', () => {
    expect(alignmentPositions(2)).toEqual([6, 18]);
    expect(alignmentPositions(7)).toEqual([6, 22, 38]);
    expect(alignmentPositions(15)).toEqual([6, 26, 48, 70]);
  });
  it('picks the smallest version and draws finder patterns', () => {
    const q = encodeQr('https://doi.org/10.1038/s41586-020-2649-2', 'M');
    expect([q.version, q.size]).toEqual([3, 29]);
    const at = (x: number, y: number) => q.modules[y * q.size + x];
    // Finder: dark ring, light ring, dark centre; timing pattern alternates.
    expect([at(0, 0), at(1, 1), at(3, 3), at(6, 6), at(7, 7)]).toEqual([1, 0, 1, 1, 0]);
    expect([at(8, 6), at(9, 6), at(10, 6)]).toEqual([1, 0, 1]);
    expect(at(8, q.size - 8)).toBe(1);
    expect(() => encodeQr('x'.repeat(500), 'H')).toThrow(/Too long/);
  });
  it('draws a path in the icon box', () => {
    const d = qrPath(encodeQr('A', 'L'));
    expect(d.startsWith('M')).toBe(true);
    expect(d).not.toMatch(/NaN/);
  });
});

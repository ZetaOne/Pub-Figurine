import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { measure, measureText, outline, parseImageJRoi, readImageJRois, thin, toPage, toSource } from './rois';

/** A minimal ImageJ .roi (version 228): type, bounds, integer coordinates, optional name. */
function ijRoi(type: number, b: [number, number, number, number], xs: number[] = [], ys: number[] = [], name = '', stroke = 0xffff0000) {
  const n = xs.length;
  const nameOff = 64 + 4 * n + 64;
  const buf = new Uint8Array(nameOff + name.length * 2);
  const v = new DataView(buf.buffer);
  buf.set([73, 111, 117, 116]); // Iout
  v.setInt16(4, 228);
  v.setUint8(6, type);
  v.setInt16(8, b[0]); v.setInt16(10, b[1]); v.setInt16(12, b[2]); v.setInt16(14, b[3]);
  v.setUint16(16, n);
  v.setInt16(34, 2);
  v.setInt32(40, stroke);
  xs.forEach((x, i) => v.setInt16(64 + 2 * i, x - b[1]));
  ys.forEach((y, i) => v.setInt16(64 + 2 * n + 2 * i, y - b[0]));
  const h2 = 64 + 4 * n;
  v.setInt32(60, h2);
  if (name) {
    v.setInt32(h2 + 16, nameOff);
    v.setInt32(h2 + 20, name.length);
    [...name].forEach((c, i) => v.setUint16(nameOff + 2 * i, c.charCodeAt(0)));
  }
  return buf;
}

describe('ROIs', () => {
  const panel = { x: 10, y: 20, w: 50, h: 25, crop: { x: 100, y: 0, w: 200, h: 100 } };

  it('maps source pixels to the page and back', () => {
    expect(toPage(panel, [200, 50])).toEqual([35, 32.5]);
    expect(toSource(panel, [35, 32.5])).toEqual([200, 50]);
  });

  it('measures areas, lengths and counts', () => {
    expect(measure({ kind: 'rect', pts: [[0, 0], [10, 4]] }).area).toBeCloseTo(40);
    expect(measure({ kind: 'polygon', pts: [[0, 0], [4, 0], [0, 3]] }).area).toBeCloseTo(6);
    expect(measure({ kind: 'oval', pts: [[0, 0], [2, 2]] }).area).toBeCloseTo(Math.PI);
    expect(measure({ kind: 'polyline', pts: [[0, 0], [3, 4], [3, 10]] }).length).toBeCloseTo(11);
    expect(measureText({ id: '', kind: 'rect', pts: [[0, 0], [10, 10]], color: '', widthPt: 1 }, 0.5)).toBe('25.0 µm²');
    expect(outline({ kind: 'oval', pts: [[0, 0], [4, 2]] }).length).toBe(72);
    expect(thin([[0, 0], [0.1, 0], [1, 0], [1.2, 0], [3, 0]], 1)).toEqual([[0, 0], [1, 0], [3, 0]]);
  });

  it('reads ImageJ .roi files and RoiSet zips', () => {
    const poly = parseImageJRoi(ijRoi(0, [5, 10, 30, 40], [10, 40, 25], [5, 5, 30], 'nucleus'))!;
    expect(poly.kind).toBe('polygon');
    expect(poly.pts).toEqual([[10, 5], [40, 5], [25, 30]]);
    expect(poly.name).toBe('nucleus');
    expect(poly.color).toBe('#ff0000');
    const rect = parseImageJRoi(ijRoi(1, [2, 3, 12, 23]), '0001-0002.roi')!;
    expect(rect.pts).toEqual([[3, 2], [23, 12]]);
    expect(rect.name).toBe('0001-0002');
    expect(parseImageJRoi(new Uint8Array(80))).toBeNull();
    const set = readImageJRois('RoiSet.zip', zipSync({ 'a.roi': ijRoi(2, [0, 0, 10, 10]), 'b.roi': ijRoi(7, [0, 0, 5, 5], [0, 5, 5], [0, 0, 5]), 'junk.roi': new Uint8Array(10) }));
    expect(set.rois.map((r) => r.kind)).toEqual(['oval', 'freehand']);
    expect(set.skipped).toBe(1);
  });
});

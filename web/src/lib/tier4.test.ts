import { describe, expect, it } from 'vitest';
import { alignFrames, bands, pageFrame, type FramePanel } from './plotalign';
import { hasEdits, normColor, outlineGeometry, pathSegments, pickFrame, plotColors, recolor, segsRect } from './plotsvg';

describe('plot colours', () => {
  it('normalises CSS colours', () => {
    expect(normColor('#1F77B4')).toBe('#1f77b4');
    expect(normColor('#abc')).toBe('#aabbcc');
    expect(normColor('#11223380')).toBe('#112233');
    expect(normColor('rgb(31, 119, 180)')).toBe('#1f77b4');
    expect(normColor('rgb(0%, 50%, 100%)')).toBe('#0080ff');
    expect(normColor('black')).toBe('#000000');
    expect(normColor('none')).toBeNull();
    expect(normColor('url(#g)')).toBeNull();
  });
  it('lists and replaces colours in attributes, styles and sheets', () => {
    const svg = `<svg><style>.a{fill:#1f77b4}</style><path style="fill: #1F77B4; stroke: rgb(255,127,14); stroke-width: 2"/><circle fill="#ff7f0e" fill-opacity="0.5"/><rect fill="url(#g)" stroke="none"/></svg>`;
    const cs = plotColors(svg);
    expect(cs).toEqual([{ color: '#1f77b4', count: 2 }, { color: '#ff7f0e', count: 2 }]);
    const out = recolor(svg, { '#1f77b4': '#d62728' });
    expect(out).toContain('.a{fill:#d62728}');
    expect(out).toContain('fill: #d62728; stroke: rgb(255,127,14); stroke-width: 2');
    expect(out).toContain('fill-opacity="0.5"');
    expect(plotColors(out).find((c) => c.color === '#1f77b4')).toBeUndefined();
  });
  it('knows when there are edits', () => {
    expect(hasEdits(undefined)).toBe(false);
    expect(hasEdits({ texts: {}, colors: {} })).toBe(false);
    expect(hasEdits({ colors: { '#000000': '#111111' } })).toBe(true);
  });
});

describe('plot frame', () => {
  it('reads straight path segments and skips curves', () => {
    expect(pathSegments('M56 18 V194 H282')).toEqual([
      { x1: 56, y1: 18, x2: 56, y2: 194 },
      { x1: 56, y1: 194, x2: 282, y2: 194 },
    ]);
    expect(pathSegments('m 10 10 l 5 0 0 5 z')).toHaveLength(3);
    expect(pathSegments('M0 0 C 1 1 2 2 3 3')).toBeNull();
    expect(segsRect(pathSegments('M 0 0 L 10 0 L 10 5 L 0 5 Z')!)).toEqual({ x: 0, y: 0, w: 10, h: 5 });
  });
  it('prefers the data clip box, joining facets but not a colour bar', () => {
    const f = pickFrame({ segs: [], rects: [], clips: [{ x: 0, y: 0, w: 400, h: 300 }, { x: 50, y: 10, w: 150, h: 200 }, { x: 210, y: 10, w: 150, h: 200 }, { x: 370, y: 10, w: 10, h: 200 }] }, 400, 300);
    expect(f).toEqual({ x: 50, y: 10, w: 310, h: 200 });
  });
  it('uses the axis lines (an L-shaped spine or a full box)', () => {
    const segs = pathSegments('M56 18 V194 H282')!.concat(pathSegments('M52 135 H56 M120 40 V194')!);
    expect(pickFrame({ segs, rects: [], clips: [] }, 300, 240)).toEqual({ x: 56, y: 18, w: 226, h: 176 });
    const box = pathSegments('M 60 20 L 280 20 L 280 180 L 60 180 Z')!.concat(pathSegments('M 0 0 L 300 0 L 300 240 L 0 240 Z')!);
    expect(pickFrame({ segs: box, rects: [], clips: [] }, 300, 240)).toEqual({ x: 60, y: 20, w: 220, h: 160 });
  });
  it('falls back to the largest inner rectangle, ignoring the background', () => {
    expect(pickFrame({ segs: [], rects: [{ x: 0, y: 0, w: 300, h: 240 }, { x: 40, y: 20, w: 200, h: 180 }, { x: 60, y: 100, w: 10, h: 80 }], clips: [] }, 300, 240)).toEqual({ x: 40, y: 20, w: 200, h: 180 });
    expect(pickFrame({ segs: [], rects: [], clips: [] }, 300, 240)).toBeNull();
  });
  it('places redrawn outline text over the outlines', () => {
    expect(outlineGeometry('10', { x: 0, y: 0, w: 12, h: 7.3 }, false)).toEqual({ x: 6, y: 3.65, size: 10, rotate: undefined });
    const g = outlineGeometry('Response', { x: 0, y: 0, w: 9.5, h: 60 }, true);
    expect(g.rotate).toBe(-90);
    expect(g.size).toBeCloseTo(10);
    expect(outlineGeometry('WT', { x: 5, y: 0, w: 12, h: 7.3 }, false, 'start')).toMatchObject({ x: 5, anchor: 'start' });
    expect(outlineGeometry('0.5', { x: 5, y: 0, w: 12, h: 7.3 }, false, 'end')).toMatchObject({ x: 17, anchor: 'end' });
  });
});

describe('aligning plot frames', () => {
  // Two plots in a column; the lower one has wider tick labels, so its frame starts further right.
  const col = (): FramePanel[] => [
    { x: 10, y: 10, w: 60, h: 45, crop: { x: 0, y: 0, w: 320, h: 240 }, frame: { x: 40, y: 10, w: 270, h: 200 } },
    { x: 10, y: 60, w: 60, h: 45, crop: { x: 0, y: 0, w: 320, h: 240 }, frame: { x: 70, y: 10, w: 240, h: 200 } },
  ];
  it('groups panels into columns and rows', () => {
    expect(bands(col(), 'x')).toEqual([[0, 1]]);
    expect(bands(col(), 'y')).toEqual([]);
  });
  it('moves panels so the frames share their left edge', () => {
    const ps = col();
    alignFrames(ps, 'move');
    expect(pageFrame(ps[0]).L).toBeCloseTo(pageFrame(ps[1]).L);
    expect(ps[1].x).toBe(10);
    expect(ps[0].w).toBe(60);
  });
  it('scales panels so both frame edges match, staying inside their space', () => {
    const ps = col();
    const before = ps.map((p) => ({ ...p }));
    alignFrames(ps, 'fit');
    const a = pageFrame(ps[0]), b = pageFrame(ps[1]);
    expect(a.L).toBeCloseTo(b.L, 4);
    expect(a.R).toBeCloseTo(b.R, 4);
    ps.forEach((p, i) => {
      expect(p.x).toBeGreaterThanOrEqual(before[i].x - 1e-9);
      expect(p.x + p.w).toBeLessThanOrEqual(before[i].x + before[i].w + 1e-9);
    });
  });
  it('aligns a 2 × 2 grid\'s left and top edges without growing', () => {
    const mk = (x: number, y: number, fx: number, fy: number): FramePanel => ({ x, y, w: 50, h: 40, crop: { x: 0, y: 0, w: 250, h: 200 }, frame: { x: fx, y: fy, w: 220 - fx, h: 170 - fy } });
    const ps = [mk(0, 0, 30, 10), mk(55, 0, 45, 20), mk(0, 45, 50, 5), mk(55, 45, 35, 15)];
    alignFrames(ps, 'fit');
    const f = ps.map(pageFrame);
    expect(f[0].L).toBeCloseTo(f[2].L, 2);
    expect(f[1].L).toBeCloseTo(f[3].L, 2);
    expect(f[0].T).toBeCloseTo(f[1].T, 2);
    expect(f[2].T).toBeCloseTo(f[3].T, 2);
    ps.forEach((p) => expect(p.w).toBeLessThanOrEqual(50));
    expect(Math.min(...ps.map((p) => p.w))).toBeGreaterThan(40);
  });
});

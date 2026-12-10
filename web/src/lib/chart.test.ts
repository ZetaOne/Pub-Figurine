import { describe, expect, it } from 'vitest';
import { boxStats, defaultSpec, errorOf, EXAMPLE_SCATTER, groupsOf, linearFit, niceTicks, parseTable, quantile, renderChart, seriesOf, swarm, t95 } from './chart';
import { sizeInPoints } from './pdfimport';

describe('chart data', () => {
  it('reads wide tables with ragged columns and a header', () => {
    const t = parseTable('A,B\n1,2\n3,\n5,6\n');
    expect(t.header).toEqual(['A', 'B']);
    expect(groupsOf(t)).toEqual([{ name: 'A', values: [1, 3, 5] }, { name: 'B', values: [2, 6] }]);
  });
  it('reads long format (group, value) and decimal commas', () => {
    const t = parseTable('group;value\nwt;1,5\nko;2\nwt;2,5\n');
    expect(groupsOf(t)).toEqual([{ name: 'wt', values: [1.5, 2.5] }, { name: 'ko', values: [2] }]);
  });
  it('reads headerless numbers', () => {
    const t = parseTable('1\t2\n3\t4');
    expect(t.header).toEqual(['Column 1', 'Column 2']);
    expect(t.rows.length).toBe(2);
  });
  it('builds scatter series, wide and long', () => {
    expect(seriesOf(parseTable('x,y1,y2\n1,2,3\n2,4,5'))).toEqual([
      { name: 'y1', points: [[1, 2], [2, 4]] },
      { name: 'y2', points: [[1, 3], [2, 5]] },
    ]);
    expect(seriesOf(parseTable('x,y,g\n1,2,a\n2,3,b\n3,4,a')).map((s) => s.name)).toEqual(['a', 'b']);
  });
});

describe('chart statistics', () => {
  it('matches R for quantiles, Tukey boxes and t', () => {
    const s = [1, 2, 3, 4, 100];
    expect(quantile(s, 0.25)).toBe(2);
    const b = boxStats(s);
    expect(b.median).toBe(3);
    expect(b.hi).toBe(4);
    expect(b.outliers).toEqual([100]);
    expect(t95(4)).toBeCloseTo(2.776, 3);
    expect(t95(60)).toBeCloseTo(2.0, 2);
    expect(errorOf([2, 4, 4, 4, 5, 5, 7, 9], 'sd')).toBeCloseTo(2.138, 3);
    expect(errorOf([2, 4], 'sem')).toBeCloseTo(1, 6);
  });
  it('fits lines and picks nice ticks', () => {
    const f = linearFit([[0, 1], [1, 3], [2, 5]])!;
    expect(f.b).toBeCloseTo(2);
    expect(f.r2).toBeCloseTo(1);
    expect(niceTicks(0, 9.3).ticks).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(0.013, 0.047).ticks[0]).toBeCloseTo(0.01);
  });
  it('spreads equal values sideways without overlap', () => {
    const off = swarm([10, 10, 10], 1, 50);
    expect(new Set(off).size).toBe(3);
    expect(Math.max(...off.map(Math.abs))).toBeLessThanOrEqual(2);
  });
});

describe('chart rendering', () => {
  it('draws every kind with real text at physical size', () => {
    for (const kind of ['bar', 'box', 'violin'] as const) {
      const { svg, note } = renderChart({ ...defaultSpec(), kind });
      expect(svg).toMatch(/^<svg[^>]*width="60mm" height="50mm"/);
      expect(svg).toContain('>Drug A</text>');
      expect(svg).not.toContain('NaN');
      expect(note).toContain('n = 6, 6, 6');
    }
    const sc = renderChart({ ...defaultSpec(), kind: 'scatter', data: EXAMPLE_SCATTER, xLabel: 'Dose' });
    expect(sc.svg).toContain('R² = 0.99');
    expect(sc.svg).toContain('id="xlabel"');
    expect(sc.svg).not.toContain('NaN');
  });
  it('explains empty data', () => {
    expect(renderChart({ ...defaultSpec(), data: 'a,b\nx,y' }).note).toMatch(/Paste numbers/);
  });
});

describe('PDF pages', () => {
  it('sizes the page root in points', () => {
    const r = sizeInPoints('<svg viewBox="0 0 216 158.4" width="216" height="158.4" xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(r.wPt).toBe(216);
    expect(r.svg.startsWith('<svg width="216pt" height="158.4pt" viewBox="0 0 216 158.4" xmlns')).toBe(true);
  });
});

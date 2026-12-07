import { describe, expect, it } from 'vitest';
import { parseStackMeta, planeIndex } from './assets';
import { computeLabels, formatLabel, gridCells, readingOrder } from './layout';
import { newPage, type PlaceholderItem } from './model';
import { renderPage } from './render';
import { newProject } from './model';

const ph = (id: string, x: number, y: number, w = 10, h = 10): PlaceholderItem => ({ id, type: 'placeholder', x, y, w, h, label: { enabled: true, text: '' } });

describe('labels', () => {
  it('formats', () => {
    expect([0, 1, 25, 26].map((i) => formatLabel(i, 'a'))).toEqual(['a', 'b', 'z', 'aa']);
    expect(formatLabel(2, '(A)')).toBe('(C)');
    expect(formatLabel(3, 'i')).toBe('iv');
    expect(formatLabel(8, 'I')).toBe('IX');
  });

  it('orders by rows then columns, tolerating small misalignment', () => {
    const items = [ph('c', 0, 20), ph('b', 20, 1), ph('a', 0, 0), ph('d', 20, 21)];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('skips disabled labels and keeps overrides', () => {
    const page = newPage();
    page.items = [ph('a', 0, 0), { ...ph('b', 20, 0), label: { enabled: false, text: '' } }, { ...ph('c', 40, 0), label: { enabled: true, text: "a'" } }, ph('d', 60, 0)];
    const m = computeLabels(page, 'A');
    expect([...m.entries()]).toEqual([['a', 'A'], ['c', "a'"], ['d', 'B']]);
  });
});

describe('grid', () => {
  it('fills the page width exactly', () => {
    const { cells, height } = gridCells(183, { rows: 2, cols: 3, gutterMm: 3, marginMm: 1, labelSpaceMm: 4, aspect: 1 });
    expect(cells).toHaveLength(6);
    const last = cells[5];
    expect(last.x + last.w).toBeCloseTo(182);
    expect(height).toBeCloseTo(last.y + last.h + 1);
  });
});

describe('TIFF metadata', () => {
  it('reads ImageJ hyperstacks and calibration', () => {
    const r = parseStackMeta('ImageJ=1.54f\nimages=30\nchannels=3\nslices=10\nhyperstack=true\nunit=micron\n', 30, 1, 16, 4.0, 1);
    expect(r.stack).toMatchObject({ channels: 3, slices: 10, frames: 1, order: 'czt' });
    expect(r.umPerPx).toBeCloseTo(0.25);
    expect(planeIndex(r.stack, 1, 2, 0)).toBe(1 + 3 * 2);
  });

  it('reads OME-XML with ZCT order', () => {
    const ome = '<OME><Image><Pixels DimensionOrder="XYZCT" SizeC="2" SizeZ="5" SizeT="1" PhysicalSizeX="0.1" PhysicalSizeXUnit="µm"><Channel Name="DAPI"/><Channel Name="GFP"/></Pixels></Image></OME>';
    const r = parseStackMeta(ome, 10, 1, 16, 0, 1);
    expect(r.stack).toMatchObject({ channels: 2, slices: 5, order: 'zct', channelNames: ['DAPI', 'GFP'] });
    expect(r.umPerPx).toBeCloseTo(0.1);
    expect(planeIndex(r.stack, 1, 3, 0)).toBe(3 + 5 * 1);
  });

  it('treats a plain RGB TIFF as three channels', () => {
    const r = parseStackMeta('', 3, 3, 8, 300, 2);
    expect(r.stack).toMatchObject({ channels: 3, slices: 1, frames: 1 });
    expect(r.umPerPx).toBeUndefined();
  });
});

describe('render', () => {
  it('produces a millimetre SVG with labels', () => {
    const p = newProject();
    p.pages[0].items = [ph('a', 5, 10)];
    const preview = renderPage(p.pages[0], p, { mode: 'preview', source: () => null });
    expect(preview).toContain('width="183mm"');
    expect(preview).toContain('viewBox="0 0 183 120"');
    expect(preview).toMatch(/<text[^>]*font-weight="bold"[^>]*>a<\/text>/);
    // Empty placeholders vanish from exports, label included.
    const exp = renderPage(p.pages[0], p, { mode: 'export', source: () => null });
    expect(exp).not.toContain('drop image');
    expect(exp).not.toMatch(/>a<\/text>/);
  });
});

describe('outlined SVG units', async () => {
  const { withMmSize } = await import('./exporter');
  it('rewrites px root size to mm with a viewBox', () => {
    const out = withMmSize('<svg width="691.65" height="379.84" xmlns="http://www.w3.org/2000/svg"><g/></svg>', { widthMm: 183, heightMm: 100.5 } as never);
    expect(out).toContain('width="183mm"');
    expect(out).toContain('height="100.5mm"');
    expect(out).toContain('viewBox="0 0 691.65 379.84"');
  });
});

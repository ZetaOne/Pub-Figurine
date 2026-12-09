import { describe, expect, it } from 'vitest';
import { parseStackMeta } from './assets';
import { applyLut, colorAt, lut, niceTicks } from './colormaps';
import { score } from '../components/CommandPalette.svelte';
import { draftLegend, legendHtml, legendPlain, provenance, provenanceCsv } from './legend';
import { newProject, type ImageItem, defaultScaleBar } from './model';
import { colorbarTicks, formatTick, renderPage } from './render';
import { printedSizes, svgTextInfo, unifySvgFont } from './svgfont';

describe('colour maps', () => {
  it('builds 256-entry tables and recolours by intensity', () => {
    expect(lut('viridis').length).toBe(768);
    expect(colorAt('gray', 0)).toBe('#000000');
    expect(colorAt('gray', 1)).toBe('#ffffff');
    expect(colorAt('gray', 0, true)).toBe('#ffffff');
    const px = new Uint8Array([0, 0, 0, 255, 0, 255, 0, 128]);
    applyLut(px, 'viridis');
    expect(colorAt('viridis', 0)).toBe(`#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    expect(px[7]).toBe(128);
  });
  it('picks round ticks', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(-1, 1, 3)).toEqual([-1, 0, 1]);
    expect(formatTick(-0.5, 0.5)).toBe('−0.5');
    expect(formatTick(1200, 500)).toBe('1200');
  });
});

describe('colour bar and bracket rendering', () => {
  it('renders gradient, ticks, title and bracket text', () => {
    const p = newProject();
    p.pages[0].items = [
      { id: 'cb', type: 'colorbar', x: 10, y: 10, w: 30, h: 8, cmap: 'magma', min: 0, max: 100, label: 'ΔF/F_{0}', vertical: false, ticks: 3, fontPt: 6, color: '#000000', outlinePt: 0 },
      { id: 'br', type: 'bracket', x: 10, y: 30, w: 20, h: 3, stroke: '#000', strokePt: 0.6, fill: 'none', dashed: false, text: '**' },
    ];
    const svg = renderPage(p.pages[0], p, { mode: 'export', source: () => null });
    expect(svg).toContain('linearGradient id="cb-cb"');
    expect(svg).toContain('fill="url(#cb-cb)"');
    expect(svg).toContain('>50<');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('>**<');
    expect(colorbarTicks(p.pages[0].items[0] as never).map((t) => t.label)).toEqual(['0', '50', '100']);
  });
});

describe('SVG plot fonts', () => {
  const mpl = `<svg xmlns="http://www.w3.org/2000/svg" width="460.8pt" height="345.6pt" viewBox="0 0 460.8 345.6"><g><text style="font: 10px 'DejaVu Sans'; text-anchor: middle">x</text><text style="font-family:DejaVu Sans;font-size:12px">y</text><text font-family="Helvetica" font-size="8">z</text></g></svg>`;
  it('reads sizes and families', () => {
    const t = svgTextInfo(mpl, 614.4);
    expect(t.texts).toBe(3);
    expect(t.sizes.sort()).toEqual([10, 12, 8].sort());
    expect(t.families).toContain('DejaVu Sans');
    expect(t.unitsPerSource).toBeCloseTo(0.75);
    // 614.4 source units shown 89 mm wide: 10 user units → 10/0.75 source → mm → pt
    const ps = printedSizes(t, 614.4, 89)!;
    expect(ps.max).toBeCloseTo(((12 * 89) / 460.8) * (72 / 25.4), 3);
  });
  it('replaces every family', () => {
    const out = unifySvgFont(mpl, "'Inter', Arimo");
    expect(out).not.toContain('DejaVu');
    expect(out).not.toContain('Helvetica');
    expect(out).toContain("font: 10px 'Inter', Arimo");
    expect(out).toContain(`font-family="'Inter', Arimo"`);
  });
});

describe('stack metadata', () => {
  it('reads Z step and frame interval', () => {
    const ij = parseStackMeta('ImageJ=1.54\nimages=20\nslices=5\nframes=4\nunit=micron\nspacing=0.5\nfinterval=2.5\n', 20, 1, 16, 10, 1);
    expect(ij.stack.zStepUm).toBe(0.5);
    expect(ij.stack.frameS).toBe(2.5);
    const ome = parseStackMeta('<OME><Image><Pixels DimensionOrder="XYZCT" SizeC="1" SizeZ="3" SizeT="2" PhysicalSizeX="0.1" PhysicalSizeZ="300" PhysicalSizeZUnit="nm" TimeIncrement="500" TimeIncrementUnit="ms"></Pixels></Image></OME>', 6, 1, 16, 0, 1);
    expect(ome.stack.zStepUm).toBeCloseTo(0.3);
    expect(ome.stack.frameS).toBeCloseTo(0.5);
  });
});

describe('legend and provenance', () => {
  const p = newProject();
  p.assets.abc = { id: 'abc', name: 'cells_dapi-gfp.tif', mime: 'image/tiff', kind: 'stack', width: 100, height: 100, bytes: 1, umPerPx: 0.2, stack: { planes: 2, samples: 1, bits: 16, channels: 2, slices: 1, frames: 1, order: 'czt', channelNames: ['DAPI', 'GFP'] } };
  const img: ImageItem = {
    id: 'i1', type: 'image', assetId: 'abc', x: 2, y: 5, w: 40, h: 40, crop: { x: 0, y: 0, w: 100, h: 100 }, label: { enabled: true, text: '' },
    scaleBar: { ...defaultScaleBar(), enabled: true, lengthUm: 5 }, insetBox: { show: true, color: '#fff', widthPt: 0.5 }, border: { show: false, color: '#000', widthPt: 0.5 }, pixelated: false,
    channels: { z: 0, t: 0, invert: false, channels: [
      { index: 0, name: '', color: [0, 0, 255], min: 10, max: 900, gamma: 1, enabled: true },
      { index: 1, name: '', color: [0, 255, 0], min: 5, max: 400, gamma: 0.7, enabled: true },
    ] },
    adjust: [{ op: 'levels', black: 0, white: 200, gamma: 1, out_black: 0, out_white: 255 }],
  };
  p.pages[0].items = [img, { id: 'b', type: 'bracket', x: 0, y: 0, w: 5, h: 2, stroke: '#000', strokePt: 0.5, fill: 'none', dashed: false, text: '***' }];
  it('drafts panel lines, scale bar, stats key and methods', () => {
    const d = draftLegend(p, 0);
    expect(d).toContain('**(a)** Cells dapi gfp: DAPI (blue), GFP (green).');
    expect(d).toContain('Scale bar, 5 µm.');
    expect(d).toContain('\\*\\*\\*P < 0.001');
    expect(legendPlain(d)).toContain('***P < 0.001');
    expect(legendHtml(d)).toContain('***P &lt; 0.001');
    expect(d).toContain('*Image processing.*');
    expect(d).toContain('γ = 0.7 (GFP)');
    expect(legendPlain('**a** *b*')).toBe('a b');
    expect(legendHtml('**a** <x>')).toBe('<p><b>a</b> &lt;x&gt;</p>');
  });
  it('records provenance per panel', () => {
    const rows = provenance(p);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'a', sha256: 'abc', scale_bar: '5 µm', nonlinear: true, effective_dpi: 63 });
    const csv = provenanceCsv(rows);
    expect(csv.split('\n')[0]).toContain('sha256');
    expect(csv).toContain(',DAPI [0 0 255] 10-900 gamma 1; GFP [0 255 0] 5-400 gamma 0.7,');
  });
});

describe('command palette matching', () => {
  it('ranks word starts and rejects non-matches', () => {
    expect(score('leg', 'Figure legend…')).toBeGreaterThan(score('leg', 'Toggle linked folder'));
    expect(score('xyz', 'Export…')).toBe(-1);
    expect(score('deut', 'Vision check: Deuteranopia')).toBeGreaterThan(0);
  });
});

describe('legend scale-bar line', () => {
  it('lists panels without doubled brackets', () => {
    const p = newProject();
    p.assets.x = { id: 'x', name: 'a.png', mime: 'image/png', kind: 'raster', width: 100, height: 100, bytes: 1, umPerPx: 0.5 };
    const mk = (id: string, x: number, len: number, insetOf?: string): ImageItem => ({
      id, type: 'image', assetId: 'x', x, y: 5, w: 30, h: 30, crop: { x: 0, y: 0, w: 100, h: 100 }, label: { enabled: true, text: '' }, insetOf,
      scaleBar: { ...defaultScaleBar(), enabled: true, lengthUm: len }, insetBox: { show: true, color: '#fff', widthPt: 0.5 }, border: { show: false, color: '#000', widthPt: 0.5 }, pixelated: false,
    });
    p.pages[0].items = [mk('a', 2, 20), mk('b', 40, 20), mk('i', 80, 5, 'a')];
    expect(draftLegend(p, 0)).toContain('Scale bars: 20 µm (a, b); 5 µm (a inset).');
  });
});

import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildPptx, emu, hex6, isNative, officeFont, picture, shape, textBox, textItem, type Slide } from './pptx';
import { newProject, type ShapeItem, type TextItem } from './model';

// A 1×1 transparent PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

const shp = (o: Partial<ShapeItem>): ShapeItem => ({ id: 's', type: 'arrow', x: 10, y: 10, w: 20, h: -10, stroke: '#ff0000', strokePt: 1, fill: 'none', dashed: false, ...o }) as ShapeItem;

export function sampleDeck(): Uint8Array {
  const project = newProject();
  const t: TextItem = { id: 't', type: 'text', x: 20, y: 30, w: 40, h: 5, text: 'Ca^{2+} influx\nH_{2}O & <tag>', sizePt: 9, color: '#123456', bold: true, italic: false, align: 'middle', vertical: false };
  const v: TextItem = { ...t, id: 'v', x: 5, y: 40, w: 4, h: 30, text: 'Intensity (a.u.)', vertical: true, bold: false, align: 'middle' };
  const slide: Slide = {
    shapes: [
      textItem(2, t, project),
      textItem(3, v, project),
      shape(4, shp({})),
      shape(5, shp({ type: 'rect', x: 60, y: 40, w: 30, h: 20, fill: '#00ff00', dashed: true })),
      shape(6, shp({ type: 'ellipse', x: 100, y: 40, w: 20, h: 20, rotation: 30 })),
      shape(7, shp({ type: 'line', x: 20, y: 80, w: 60, h: 0, head: 'stealth', tail: 'dot' })),
      picture(8, 'Panel', 'micrograph.tif', { x: 100, y: 70, w: 30, h: 20 }, 'rId2', 'rId3'),
      textBox(9, 'Label a', { x: 2, y: 2, w: 5, h: 4 }, 'a', { family: 'Arimo', sizePt: 8, bold: true, italic: false, color: '#000' }),
    ],
    background: '#fafafa',
    rels: new Map([
      ['rId2', 'image1.png'],
      ['rId3', 'image1.svg'],
    ]),
  };
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="30mm" height="20mm" viewBox="0 0 30 20"><rect width="30" height="20" fill="#36c"/></svg>');
  return buildPptx([slide, { shapes: [], rels: new Map() }], new Map([['image1.png', PNG], ['image1.svg', svg]]), { widthMm: 183, heightMm: 120 }, 'Test & deck', new Date(Date.UTC(2026, 0, 2)));
}

describe('PowerPoint export', () => {
  it('maps units, colours and fonts', () => {
    expect(emu(25.4)).toBe(914400);
    expect(hex6('#abc')).toBe('AABBCC');
    expect(hex6('rgb(1,2,3)')).toBe('000000');
    expect(officeFont('Arimo')).toBe('Arial');
    expect(officeFont('Inter')).toBe('Inter');
  });
  it('keeps text editable with super/subscripts, escaping and vertical text', () => {
    const p = newProject();
    const x = textItem(2, { id: 't', type: 'text', x: 0, y: 0, w: 10, h: 5, text: 'Ca^{2+} & <b>', sizePt: 8, color: '#000000', bold: false, italic: true, align: 'end', vertical: true }, p);
    expect(x).toContain('baseline="30000"');
    expect(x).toContain('&amp; &lt;b&gt;');
    expect(x).toContain('vert="vert270"');
    expect(x).toContain('algn="r"');
    expect(x).toContain('sz="800"');
    expect(x).toContain('i="1"');
  });
  it('flips lines drawn up or left and maps arrow heads', () => {
    const x = shape(4, shp({ w: -20, h: 10 }));
    expect(x).toContain('flipH="1"');
    expect(x).not.toContain('flipV');
    expect(x).toContain('<a:tailEnd type="triangle"');
    expect(x).toContain('<a:headEnd type="none"/>');
    expect(isNative(shp({ head: 'bar' }))).toBe(false);
    expect(isNative(shp({ type: 'bracket' }))).toBe(false);
  });
  it('writes a complete package', () => {
    const files = unzipSync(sampleDeck());
    for (const f of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/_rels/slide1.xml.rels', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/theme/theme1.xml', 'ppt/media/image1.png', 'ppt/media/image1.svg', 'docProps/core.xml'])
      expect(files[f], f).toBeDefined();
    expect(strFromU8(files['ppt/presentation.xml'])).toContain(`<p:sldSz cx="${emu(183)}" cy="${emu(120)}"/>`);
    expect(strFromU8(files['ppt/slides/_rels/slide1.xml.rels'])).toContain('Target="../media/image1.svg"');
    expect(strFromU8(files['docProps/core.xml'])).toContain('Test &amp; deck');
  });
});


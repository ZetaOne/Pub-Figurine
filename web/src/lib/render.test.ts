import { describe, expect, it } from 'vitest';
import { bbox, rotatePoint } from './layout';
import { parseRich, plainText } from './render';

describe('rich text', () => {
  it('parses superscripts and subscripts', () => {
    expect(parseRich('µm^2')).toEqual([{ text: 'µm', script: 0 }, { text: '2', script: 1 }]);
    expect(parseRich('Ca^{2+} in H_{2}O')).toEqual([
      { text: 'Ca', script: 0 },
      { text: '2+', script: 1 },
      { text: ' in H', script: 0 },
      { text: '2', script: -1 },
      { text: 'O', script: 0 },
    ]);
    expect(parseRich('10^-3 M')).toEqual([{ text: '10', script: 0 }, { text: '-3', script: 1 }, { text: ' M', script: 0 }]);
  });
  it('keeps plain underscores, carets and escapes', () => {
    expect(plainText('file_name.tif')).toBe('file_name.tif');
    expect(plainText('a^b')).toBe('a^b');
    expect(plainText('\\^{x}')).toBe('^{x}');
    expect(plainText('x_{unclosed')).toBe('x_{unclosed');
  });
});

describe('rotation', () => {
  it('bbox of a 90° rotated item swaps width and height about the centre', () => {
    const b = bbox({ x: 0, y: 0, w: 20, h: 10, rotation: 90 });
    expect(b.w).toBeCloseTo(10);
    expect(b.h).toBeCloseTo(20);
    expect(b.x).toBeCloseTo(5);
    expect(b.y).toBeCloseTo(-5);
  });
  it('rotatePoint is clockwise in SVG coordinates', () => {
    const [x, y] = rotatePoint(1, 0, 0, 0, 90);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1);
  });
});

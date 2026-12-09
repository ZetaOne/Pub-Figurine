import { describe, expect, it } from 'vitest';
import { familyKey, labelLetter, letterOf, lettersIn, resolveLink, splitPath } from './folderMatch';

const f = (path: string, modified = 0) => ({ path, name: path.split('/').pop()!, size: 1, modified });

describe('folder matching', () => {
  it('splits versions', () => {
    expect(splitPath('fig2/raster_v3.png')).toEqual({ dir: 'fig2', base: 'raster', ext: 'png', version: 3 });
    expect(splitPath('raster.png').version).toBe(0);
    expect(splitPath('v2.png')).toEqual({ dir: '', base: 'v2', ext: 'png', version: 0 });
    expect(familyKey('a/Raster-v2.JPEG')).toBe(familyKey('a/raster.jpg'));
    expect(familyKey('raster.png')).not.toBe(familyKey('raster.svg'));
  });

  it('follows the newest version', () => {
    const files = [f('raster.png', 50), f('raster_v2.png', 10), f('raster v3.png', 5), f('other_v9.png'), f('raster.svg', 99)];
    expect(resolveLink('raster.png', files)?.path).toBe('raster v3.png');
    expect(resolveLink('raster_v2.png', files)?.path).toBe('raster v3.png');
    expect(resolveLink('gone.png', files)).toBeUndefined();
    expect(resolveLink('x.png', [f('x.png', 1), f('x.png', 2)])?.modified).toBe(2);
  });

  it('reads panel letters', () => {
    for (const n of ['a.png', 'A.tif', 'panel_a.svg', 'PanelA.png', 'fig1a.png', 'figure 2_a.jpg', '(a).png', 'a_v2.png']) expect(letterOf(n)).toBe('a');
    for (const n of ['ab.png', 'raster.png', 'panel.png', 'fig1.png']) expect(letterOf(n)).toBeNull();
    expect(labelLetter('(B)')).toBe('b');
    expect(labelLetter('ii')).toBeNull();
    const m = lettersIn([f('d/a.png'), f('d/a_v2.png'), f('d/b.svg'), f('c.png')], 'd');
    expect([...m.keys()].sort()).toEqual(['a', 'b']);
    expect(m.get('a')?.path).toBe('d/a_v2.png');
  });
});

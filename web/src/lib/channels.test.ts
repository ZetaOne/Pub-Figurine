import { describe, expect, it } from 'vitest';
import { channelOf, channelSets, type FileEntry } from './folderMatch';

const f = (path: string, modified = 1): FileEntry => ({ path, name: path.split('/').pop()!, size: 1, modified });

describe('channels from file names', () => {
  it('reads markers, wavelengths, Fiji and MetaMorph names', () => {
    expect(channelOf('Field01_DAPI')).toMatchObject({ field: 'Field01', channel: { name: 'DAPI', order: 405 } });
    expect(channelOf('ctrl-02 GFP')).toMatchObject({ field: 'ctrl-02', channel: { name: 'GFP' } });
    expect(channelOf('img_561_t0')).toMatchObject({ field: 'img_t0', channel: { name: '561', order: 561 } });
    expect(channelOf('C2-cells')).toMatchObject({ field: 'cells', channel: { name: 'C2' } });
    expect(channelOf('A01_w1DAPI')).toMatchObject({ field: 'A01', channel: { name: 'DAPI' } });
    expect(channelOf('stack_ch1')).toMatchObject({ field: 'stack', channel: { name: 'ch1' } });
    expect(channelOf('BF_pos3')?.channel.transmitted).toBe(true);
    expect(channelOf('figure_panel')).toBeNull();
    expect(channelOf('a')).toBeNull();
  });

  it('groups a folder into fields × channels, blue to far red', () => {
    const files = [
      f('x/Field02_mCherry.tif'), f('x/Field01_GFP.tif'), f('x/Field01_DAPI.tif'), f('x/Field01_mCherry.tif'),
      f('x/Field02_DAPI.tif'), f('x/Field02_GFP.tif'), f('x/Field10_DAPI.tif'), f('x/Field10_GFP.tif'),
      f('x/Field01_GFP_v2.tif', 5), f('x/notes.png'), f('y/Field03_DAPI.tif'),
    ];
    const s = channelSets(files, 'x')!;
    expect(s.channels.map((c) => c.name)).toEqual(['DAPI', 'GFP', 'mCherry']);
    expect(s.fields.map((x) => x.field)).toEqual(['Field01', 'Field02', 'Field10']);
    // Newest version wins; missing channels are simply absent.
    expect(s.fields[0].files.get('GFP')!.path).toBe('x/Field01_GFP_v2.tif');
    expect(s.fields[2].files.has('mCherry')).toBe(false);
  });

  it('needs at least two channels of one field', () => {
    expect(channelSets([f('Field01_DAPI.tif'), f('Field02_DAPI.tif')], '')).toBeNull();
    expect(channelSets([f('a.png'), f('b.png')], '')).toBeNull();
  });
});

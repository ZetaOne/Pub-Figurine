// @vitest-environment node
import { describe, expect, it, beforeAll } from 'vitest';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore node modules in a node-only test
import { readFileSync, statSync } from 'node:fs';
import { autoWindow, hyperstackTiff, joinJpegTables, levelFor, loadCodecs, markRgbJpeg, openTiff, openTiffSlide, type ByteSource, type Slide } from './slide';
import { openZarr, parseV2, type Store } from './zarr';

const FIX = decodeURIComponent(new URL('./__fixtures__/', import.meta.url).pathname);
const fileSrc = (name: string): ByteSource => {
  const b: Uint8Array = readFileSync(FIX + name);
  return { name, size: b.length, read: async (o, n) => b.slice(o, o + n) };
};
const dirStore = (dir: string): Store => {
  const root = FIX + dir + '/';
  const has = (k: string) => {
    try {
      return statSync(root + k).isFile();
    } catch {
      return false;
    }
  };
  return {
    name: dir,
    get: async (k) => (has(k) ? new Uint8Array(readFileSync(root + k)) : null),
    getRange: async (k, o, n) => {
      if (!has(k)) return null;
      const b: Uint8Array = readFileSync(root + k);
      const s = o < 0 ? b.length + o : o;
      return b.slice(s, s + n);
    },
  };
};
// Expected values: channel c, level-0 pixel (y, x) = c*1000 + y*4 + x%4.
const v0 = (c: number, y: number, x: number) => c * 1000 + y * 4 + (x % 4);

beforeAll(async () => {
  const wasm = decodeURIComponent(new URL('../pkg-codecs/pubfig_codecs_bg.wasm', import.meta.url).pathname);
  await loadCodecs(readFileSync(wasm));
});

async function checkSlide(s: Slide) {
  expect(s.levels.map((l) => [l.width, l.height])).toEqual([[80, 96], [40, 48], [20, 24]].slice(0, s.levels.length));
  expect(s.channels.map((c) => c.name)).toEqual(['DAPI', 'GFP']);
  expect(s.umPerPx).toBeCloseTo(0.5);
  // A region across tile borders, both channels.
  const r = await s.levels[0].read(25, 30, 20, 10, { z: 0, t: 0, channels: [0, 1] });
  expect(r.w).toBe(20);
  for (const [y, x] of [[30, 25], [39, 44], [32, 33]]) {
    expect(r.planes![0][(y - 30) * 20 + (x - 25)]).toBe(v0(0, y, x));
    expect(r.planes![1][(y - 30) * 20 + (x - 25)]).toBe(v0(1, y, x));
  }
  // Level 1 is every second pixel.
  const r1 = await s.levels[1].read(10, 12, 5, 5, { z: 0, t: 0, channels: [1] });
  expect(r1.planes![0][0]).toBe(v0(1, 24, 20));
  expect(s.levels[1].downsample).toBe(2);
}

describe('pyramidal TIFF', () => {
  it('reads an OME-TIFF SubIFD pyramid (deflate + predictor)', async () => {
    await checkSlide(await openTiffSlide(fileSrc('ome_deflate.ome.tif')));
  });
  it('reads a BigTIFF OME pyramid (LZW)', async () => {
    const s = await openTiffSlide(fileSrc('ome_lzw.ome.tif'));
    expect(s.format).toBe('OME-TIFF');
    await checkSlide(s);
    expect((await openTiff(fileSrc('ome_lzw.ome.tif'))).big).toBe(true);
  });
  it('rejects non-TIFF data', async () => {
    const b = new TextEncoder().encode('hello world, not a tiff');
    await expect(openTiffSlide({ name: 'x', size: b.length, read: async (o, n) => b.slice(o, o + n) })).rejects.toThrow(/not a TIFF/);
  });
});

describe('OME-Zarr', () => {
  it('reads Zarr v2 with Blosc and omero channel colours', async () => {
    const s = await openZarr(dirStore('v2.zarr'));
    expect(s.channels[1]).toEqual({ name: 'GFP', color: '#00FF00', window: [1000, 1400] });
    await checkSlide(s);
  });
  it('reads sharded Zarr v3 with zstd (OME-Zarr 0.5)', async () => {
    const s = await openZarr(dirStore('v3.zarr'));
    expect(s.format).toContain('Zarr v3');
    await checkSlide(s);
  });
  it('parses v2 metadata keys and big-endian types', () => {
    const m = parseV2({ shape: [10, 10], chunks: [5, 5], dtype: '>u2', compressor: null, dimension_separator: '/' }, '0');
    expect(m.key([1, 0])).toBe('0/1/0');
    expect(m.littleEndian).toBe(false);
  });
});

describe('slide helpers', () => {
  it('picks the coarsest level that still gives the requested size', async () => {
    const s = await openZarr(dirStore('v2.zarr'));
    expect(levelFor(s, 80, 96, 40)).toBe(1);
    expect(levelFor(s, 80, 96, 90)).toBe(0);
    expect(levelFor(s, 80, 96, 10)).toBe(2);
  });
  it('joins JPEG tables and marks RGB', () => {
    const tables = Uint8Array.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
    const tile = Uint8Array.from([0xff, 0xd8, 9, 9, 0xff, 0xd9]);
    expect([...joinJpegTables(tables, tile)]).toEqual([0xff, 0xd8, 1, 2, 9, 9, 0xff, 0xd9]);
    expect([...markRgbJpeg(tile).subarray(0, 6)]).toEqual([0xff, 0xd8, 0xff, 0xee, 0, 14]);
  });
  it('writes a readable ImageJ hyperstack', async () => {
    const t = hyperstackTiff([Uint16Array.from([1, 2, 3, 4]), Uint16Array.from([5, 6, 7, 8])], 2, 2, 0.25);
    const f = await openTiff({ name: 't', size: t.length, read: async (o, n) => t.slice(o, o + n) });
    expect(f.ifds.length).toBe(2);
    expect(String(f.ifds[0].tags.get(270))).toContain('channels=2');
    expect(autoWindow(Uint16Array.from([0, 10, 20, 30]), 0, 1)).toEqual([0, 30]);
  });
});

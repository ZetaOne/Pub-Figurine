// @vitest-environment node
import { describe, expect, it, beforeAll } from 'vitest';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore node modules in a node-only test
import { readFileSync } from 'node:fs';
import { loadCodecs, type ByteSource } from './slide';
import { openCzi, unpackHiLo } from './czi';
import { openLif } from './lif';
import { openNd2 } from './nd2';

const FIX = decodeURIComponent(new URL('./__fixtures__/', import.meta.url).pathname);
const src = (name: string): ByteSource => {
  const b: Uint8Array = readFileSync(FIX + name);
  return { name, size: b.length, read: async (o, n) => b.slice(o, o + n) };
};
beforeAll(async () => {
  await loadCodecs(readFileSync(decodeURIComponent(new URL('../pkg-codecs/pubfig_codecs_bg.wasm', import.meta.url).pathname)));
});
const all = (n: number) => Array.from({ length: n }, (_, i) => i);

// Reference values come from Zeiss's pylibCZIrw, the nd2 package and readlif.
describe('Zeiss CZI', () => {
  it('reads channels and z planes with zstd hi/lo packing', async () => {
    const [s] = await openCzi(src('multi_zstd.czi'));
    expect([s.levels[0].width, s.levels[0].height, s.sizeZ, s.sizeT, s.dtype]).toEqual([150, 120, 3, 1, 'u16']);
    expect(s.channels.map((c) => c.name)).toEqual(['DAPI', 'GFP']);
    expect(s.umPerPx).toBeCloseTo(0.2);
    // Pixel = c·10000 + z·1000 + y·5 + x mod 7.
    const r = await s.levels[0].read(10, 5, 40, 30, { z: 2, t: 0, channels: [0, 1] });
    expect(r.planes![1][0]).toBe(10000 + 2000 + 5 * 5 + (10 % 7));
    expect(r.planes![0][29 * 40 + 39]).toBe(2000 + 34 * 5 + (49 % 7));
  });
  it('stitches a mosaic', async () => {
    const [s] = await openCzi(src('mosaic_raw.czi'));
    expect([s.levels[0].width, s.levels[0].height]).toEqual([128, 128]);
    const r = await s.levels[0].read(60, 60, 8, 8, { z: 0, t: 0, channels: [0] });
    for (const [y, x] of [[0, 0], [7, 7], [3, 5]]) expect(r.planes![0][y * 8 + x]).toBe((60 + y + 60 + x) % 251);
  });
  it('reads BGR colour as RGB', async () => {
    const [s] = await openCzi(src('rgb_zstd0.czi'));
    expect(s.rgb).toBe(true);
    const r = await s.levels[0].read(0, 0, 70, 50, { z: 0, t: 0, channels: [0] });
    const i = (10 * 70 + 20) * 4;
    expect([...r.rgba!.slice(i, i + 3)]).toEqual([60, 50, 60]);
  });
  it('unpacks hi/lo bytes', () => {
    expect([...unpackHiLo(new Uint8Array([1, 2, 3, 10, 20, 30]))]).toEqual([1, 10, 2, 20, 3, 30]);
  });
});

describe('Nikon ND2', () => {
  it('reads a 16-bit plane with calibration and channel', async () => {
    const [s] = await openNd2(src('BF007.nd2'));
    expect([s.levels[0].width, s.levels[0].height, s.dtype]).toEqual([164, 156, 'u16']);
    expect(s.umPerPx).toBeCloseTo(0.158389678930686, 9);
    expect(s.channels[0].name).toBe('405/488/561/633nm');
    const r = await s.levels[0].read(0, 0, 164, 156, { z: 0, t: 0, channels: [0] });
    for (const [y, x, v] of [[0, 0, 43744], [78, 54, 42508], [155, 163, 37267], [7, 11, 38287]]) expect(r.planes![0][y * 164 + x]).toBe(v);
  });
});

describe('Leica LIF', () => {
  it('lists mosaic tiles and reads z, channels and tiles by stride', async () => {
    const ss = await openLif(src('PR2729_frameOrderCombinedScanTypes.lif'));
    expect(ss.map((s) => s.name)).toEqual([1, 2, 3, 4].map((k) => `TileScan_001 · tile ${k}`));
    const s = ss[0];
    expect([s.levels[0].width, s.sizeZ, s.sizeT, s.channels.map((c) => c.color)]).toEqual([64, 3, 2, ['#00ff00', '#ff0000']]);
    const r = await s.levels[0].read(0, 0, 64, 64, { z: 0, t: 0, channels: all(2) });
    expect([r.planes![0][0], r.planes![0][32 * 64 + 21], r.planes![0][63 * 64 + 63], r.planes![1][32 * 64 + 21]]).toEqual([0, 53, 126, 53]);
    const r2 = await ss[1].levels[0].read(0, 0, 64, 64, { z: 0, t: 0, channels: [0] });
    expect(r2.planes![0][0]).toBe(126);
  });
});

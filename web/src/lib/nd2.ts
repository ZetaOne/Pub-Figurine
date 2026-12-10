// Nikon ND2 (version 3 files, NIS-Elements 4 and later), written from the
// chunk-map layout of the format (no code from Bio-Formats or the nd2
// package). The chunk map at the end of the file lists every chunk; images are
// "ImageDataSeq|n!" chunks, one per frame, with the channels interleaved as
// components. Metadata is in Nikon's binary "lite variant" (LV) encoding.
// Older JPEG 2000 based ND2 files are not supported.

import { decompress, makePlane, viewAs, type ByteSource, type ChannelInfo, type DType, type Level, type Region, type Slide } from './slide';

const MAGIC = 0x0abeceda;
const MAP_SIG = 'ND2 CHUNK MAP SIGNATURE 0000001!';

export type LV = { [k: string]: LVValue };
export type LVValue = number | bigint | string | boolean | Uint8Array | LV | LVValue[];

/** Decode a lite-variant block into a plain object (repeated names become arrays). */
export function parseLV(b: Uint8Array, start = 0, end = b.length, count = Infinity): { value: LV; end: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.length);
  const out: LV = {};
  let o = start;
  let n = 0;
  const put = (k: string, v: LVValue) => {
    if (k in out) {
      const cur = out[k];
      out[k] = Array.isArray(cur) && (cur as LVValue[] & { __multi?: boolean }).__multi ? [...(cur as LVValue[]), v] : Object.assign([cur, v], { __multi: true });
    } else out[k] = v;
  };
  while (o < end && n < count) {
    const type = b[o];
    const nameLen = b[o + 1];
    o += 2;
    const name = new TextDecoder('utf-16le').decode(b.subarray(o, o + nameLen * 2)).replace(/\0+$/, '');
    o += nameLen * 2;
    let v: LVValue;
    switch (type) {
      case 1: v = b[o] !== 0; o += 1; break;
      case 2: v = dv.getInt32(o, true); o += 4; break;
      case 3: v = dv.getUint32(o, true); o += 4; break;
      case 4: v = Number(dv.getBigInt64(o, true)); o += 8; break;
      case 5: v = Number(dv.getBigUint64(o, true)); o += 8; break;
      case 6: v = dv.getFloat64(o, true); o += 8; break;
      case 7: v = Number(dv.getBigUint64(o, true)); o += 8; break;
      case 8: {
        let e = o;
        while (e + 1 < end && (b[e] | b[e + 1]) !== 0) e += 2;
        v = new TextDecoder('utf-16le').decode(b.subarray(o, e));
        o = e + 2;
        break;
      }
      case 9: {
        const len = Number(dv.getBigUint64(o, true));
        o += 8;
        v = b.subarray(o, o + len);
        o += len;
        break;
      }
      case 11: {
        const items = dv.getUint32(o, true);
        const len = Number(dv.getBigUint64(o + 4, true));
        // `len` counts from the start of this item's header to its offset table.
        const itemStart = o - 2 - nameLen * 2;
        o += 12;
        const inner = parseLV(b, o, itemStart + len, items);
        v = inner.value;
        o = itemStart + len + items * 8;
        break;
      }
      default:
        throw new Error(`ND2: unknown metadata type ${type}`);
    }
    put(name, v);
    n++;
  }
  return { value: out, end: o };
}

const ascii = (b: Uint8Array) => String.fromCharCode(...b);

/** Chunk name → [offset of the chunk header, size]. */
async function chunkMap(src: ByteSource): Promise<Map<string, [number, number]>> {
  const tail = await src.read(src.size - 40, 40);
  if (ascii(tail.subarray(0, 32)) !== MAP_SIG) {
    const head = await src.read(0, 12);
    if (head[4] === 0x6a && head[5] === 0x50) throw new Error(`${src.name}: an old (JPEG 2000) ND2 file. Open it in NIS-Elements and save it again, or export OME-TIFF.`);
    throw new Error(`${src.name}: not an ND2 file (no chunk map)`);
  }
  const at = Number(new DataView(tail.buffer, tail.byteOffset + 32, 8).getBigUint64(0, true));
  const h = await src.read(at, 16);
  const hv = new DataView(h.buffer, h.byteOffset, 16);
  if (hv.getUint32(0, true) !== MAGIC) throw new Error(`${src.name}: damaged ND2 chunk map`);
  const nameLen = hv.getUint32(4, true);
  const dataLen = Number(hv.getBigUint64(8, true));
  const data = await src.read(at + 16 + nameLen, dataLen);
  const dv = new DataView(data.buffer, data.byteOffset, data.length);
  const map = new Map<string, [number, number]>();
  let o = 0;
  while (o < data.length) {
    const e = data.indexOf(0x21, o); // '!'
    if (e < 0) break;
    const name = ascii(data.subarray(o, e + 1));
    o = e + 1;
    if (name === MAP_SIG) break;
    map.set(name, [Number(dv.getBigUint64(o, true)), Number(dv.getBigUint64(o + 8, true))]);
    o += 16;
  }
  return map;
}

/** The data of a chunk (after its header and name). */
async function chunk(src: ByteSource, pos: number): Promise<Uint8Array> {
  const h = await src.read(pos, 16);
  const dv = new DataView(h.buffer, h.byteOffset, 16);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('ND2: bad chunk');
  const nameLen = dv.getUint32(4, true);
  const len = Number(dv.getBigUint64(8, true));
  return src.read(pos + 16 + nameLen, len);
}

const get = (o: LVValue | undefined, ...path: string[]): LVValue | undefined => {
  let v: LVValue | undefined = o;
  for (const p of path) v = v && typeof v === 'object' && !(v instanceof Uint8Array) && !Array.isArray(v) ? (v as LV)[p] : undefined;
  return v;
};
const lv = async (src: ByteSource, map: Map<string, [number, number]>, name: string): Promise<LV | undefined> => {
  const e = map.get(name);
  if (!e) return undefined;
  try {
    return parseLV(await chunk(src, e[0])).value;
  } catch {
    return undefined;
  }
};

interface Loop {
  kind: 't' | 'xy' | 'z' | 'other';
  count: number;
}

/** Experiment loops, outermost first. */
export function loopsOf(exp: LVValue | undefined): Loop[] {
  const loops: Loop[] = [];
  let cur = get(exp, 'SLxExperiment') ?? exp;
  for (let guard = 0; cur && guard < 10; guard++) {
    const type = Number(get(cur, 'uiLoopType') ?? get(cur, 'eType') ?? 0);
    const count = Number(get(cur, 'uLoopPars', 'uiCount') ?? 1);
    const kind = type === 1 || type === 8 ? 't' : type === 2 ? 'xy' : type === 4 ? 'z' : 'other';
    if (count > 0 && type) loops.push({ kind, count });
    const next = get(cur, 'ppNextLevelEx');
    cur = next && typeof next === 'object' ? (get(next, 'i0000000000') ?? get(next, '') ?? Object.values(next as LV)[0]) : undefined;
  }
  return loops;
}

class Nd2Level implements Level {
  width: number;
  height: number;
  downsample = 1;
  private cache = new Map<number, Promise<Uint8Array>>();
  constructor(
    private src: ByteSource,
    private map: Map<string, [number, number]>,
    private a: { width: number; widthBytes: number; height: number; comp: number; bytes: number; compressed: boolean },
    private dtype: DType,
    private rgb: boolean,
    private seqIndex: (z: number, t: number) => number,
  ) {
    this.width = a.width;
    this.height = a.height;
  }
  private frame(i: number): Promise<Uint8Array> {
    let p = this.cache.get(i);
    if (!p) {
      p = (async () => {
        const e = this.map.get(`ImageDataSeq|${i}!`);
        if (!e) throw new Error(`ND2: frame ${i} is missing`);
        const d = await chunk(this.src, e[0]);
        const px = d.subarray(8); // a timestamp comes first
        return this.a.compressed ? decompress('zlib', px, this.a.widthBytes * this.a.height) : px;
      })();
      this.cache.set(i, p);
      if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }
  async read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }): Promise<Region> {
    x = Math.max(0, Math.floor(x));
    y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(this.width - x, Math.round(w)));
    h = Math.max(1, Math.min(this.height - y, Math.round(h)));
    const raw = await this.frame(this.seqIndex(at.z, at.t));
    const { comp, bytes, widthBytes } = this.a;
    const rowEl = widthBytes / bytes;
    const all = viewAs(this.dtype, raw, true);
    if (this.rgb) {
      const rgba = new Uint8ClampedArray(w * h * 4);
      const k = bytes === 2 ? 1 / 257 : 1;
      for (let r = 0; r < h; r++)
        for (let q = 0; q < w; q++) {
          const s = (y + r) * rowEl + (x + q) * comp, d = (r * w + q) * 4;
          rgba[d] = all[s] * k;
          rgba[d + 1] = all[s + 1] * k;
          rgba[d + 2] = all[s + 2] * k;
          rgba[d + 3] = 255;
        }
      return { w, h, rgba };
    }
    const planes = at.channels.map((c) => {
      const p = makePlane(this.dtype, w * h);
      for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) p[r * w + q] = all[(y + r) * rowEl + (x + q) * comp + c];
      return p;
    });
    return { w, h, planes };
  }
}

const bgrColor = (v: number | undefined) =>
  v === undefined ? undefined : '#' + [v & 255, (v >> 8) & 255, (v >> 16) & 255].map((c) => c.toString(16).padStart(2, '0')).join('');

/** Open an ND2 file: one Slide per stage position. */
export async function openNd2(src: ByteSource): Promise<Slide[]> {
  const map = await chunkMap(src);
  const attrs = get(await lv(src, map, 'ImageAttributesLV!'), 'SLxImageAttributes');
  if (!attrs) throw new Error(`${src.name}: no image attributes`);
  const width = Number(get(attrs, 'uiWidth'));
  const height = Number(get(attrs, 'uiHeight'));
  const comp = Number(get(attrs, 'uiComp') ?? 1);
  const bpc = Number(get(attrs, 'uiBpcInMemory') ?? 16);
  const bytes = bpc / 8;
  const widthBytes = Number(get(attrs, 'uiWidthBytes') ?? width * comp * bytes);
  const seqCount = Number(get(attrs, 'uiSequenceCount') ?? 1);
  const compression = Number(get(attrs, 'eCompression') ?? 2);
  if (compression === 1) throw new Error(`${src.name}: lossy-compressed ND2 is not supported`);
  if (get(attrs, 'uiTileWidth') && Number(get(attrs, 'uiTileWidth')) !== width) throw new Error(`${src.name}: tiled ND2 is not supported yet`);
  const pixelType = Number(get(attrs, 'ePixelType') ?? 1);
  const dtype: DType = pixelType === 2 ? 'f32' : bytes === 1 ? 'u8' : bytes === 4 ? 'u32' : 'u16';

  // Channels and calibration.
  const pic = get(await lv(src, map, 'ImageMetadataSeqLV|0!'), 'SLxPictureMetadata');
  const planes = get(pic, 'sPicturePlanes', 'sPlaneNew') as LV | undefined;
  const planeList = planes ? Object.keys(planes).sort().map((k) => planes[k] as LV) : [];
  const um = Number(get(pic, 'dCalibration'));
  const calibrated = get(pic, 'bCalibrated') !== false;
  const nChan = Math.max(1, planeList.length || comp);
  const rgb = comp === 3 && nChan === 1 && bytes === 1;
  const channels: ChannelInfo[] = rgb
    ? [{ name: String(get(planeList[0], 'sDescription') ?? 'RGB') }]
    : Array.from({ length: comp }, (_, i) => ({ name: String(get(planeList[i], 'sDescription') ?? `Channel ${i + 1}`), color: bgrColor(get(planeList[i], 'uiColor') as number | undefined) }));

  // Loops → (position, z, t) for each frame.
  const loops = loopsOf(await lv(src, map, 'ImageMetadataLV!')).filter((l) => l.count > 1);
  const total = loops.reduce((p, l) => p * l.count, 1);
  const useLoops = total === seqCount ? loops : [{ kind: 't' as const, count: seqCount }];
  const size = (k: Loop['kind']) => useLoops.filter((l) => l.kind === k).reduce((p, l) => p * l.count, 1);
  const P = size('xy'), Z = size('z'), T = size('t') * size('other');
  const strides = useLoops.map((_, i) => useLoops.slice(i + 1).reduce((p, l) => p * l.count, 1));
  const seq = (p: number, z: number, t: number) =>
    useLoops.reduce((s, l, i) => s + (l.kind === 'xy' ? p : l.kind === 'z' ? z : t) * strides[i], 0);

  const a = { width, widthBytes, height, comp, bytes, compressed: compression === 0 };
  return Array.from({ length: P }, (_, p) => ({
    name: P > 1 ? `${src.name} · position ${p + 1}` : src.name,
    format: 'Nikon ND2',
    levels: [new Nd2Level(src, map, a, dtype, rgb, (z, t) => Math.min(seqCount - 1, seq(p, z, t)))],
    rgb,
    dtype,
    channels,
    sizeZ: Z,
    sizeT: T,
    umPerPx: calibrated && um > 0 ? um : undefined,
  }));
}

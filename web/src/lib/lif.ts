// Leica LIF, written from Leica's published LIF format description (no code
// from Bio-Formats or readlif). A LIF file is an XML description followed by
// uncompressed memory blocks; each image element names its block and gives a
// byte increment per dimension, so any pixel can be read directly.

import { makePlane, viewAs, type ByteSource, type ChannelInfo, type DType, type Level, type Region, type Slide } from './slide';

interface DimDesc {
  id: number;
  n: number;
  bytesInc: number;
  length: number;
  unit: string;
}
interface ChanDesc {
  bytesInc: number;
  resolution: number;
  lut: string;
}
export interface LifImage {
  name: string;
  blockId: string;
  size: number;
  dims: DimDesc[];
  channels: ChanDesc[];
}

const LUT: Record<string, string> = { red: '#ff0000', green: '#00ff00', blue: '#0000ff', cyan: '#00ffff', magenta: '#ff00ff', yellow: '#ffff00', gray: '#ffffff', grey: '#ffffff' };

async function u32(src: ByteSource, o: number) {
  const b = await src.read(o, 4);
  return new DataView(b.buffer, b.byteOffset, 4).getUint32(0, true);
}

/** The XML header and where the memory blocks start. */
export async function lifHeader(src: ByteSource): Promise<{ xml: string; blocksAt: number }> {
  const h = await src.read(0, 13);
  const dv = new DataView(h.buffer, h.byteOffset, 13);
  if (dv.getUint32(0, true) !== 0x70 || h[8] !== 0x2a) throw new Error(`${src.name}: not a Leica LIF file`);
  const nChars = dv.getUint32(9, true);
  const xmlBytes = await src.read(13, nChars * 2);
  return { xml: new TextDecoder('utf-16le').decode(xmlBytes), blocksAt: 13 + nChars * 2 };
}

const attr = (tag: string, a: string) => tag.match(new RegExp(`\\b${a}="([^"]*)"`))?.[1];

/** Image elements with their full names (parent/child), in document order. */
export function lifImages(xml: string): LifImage[] {
  const out: LifImage[] = [];
  // Walk <Element> open/close tags to keep the name path.
  const path: string[] = [];
  const re = /<Element\b([^>]*)>|<\/Element>/g;
  let m: RegExpExecArray | null;
  const starts: { name: string; at: number; open: number; kids: [number, number][] }[] = [];
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('</')) {
      const s = starts.pop();
      path.pop();
      if (!s) continue;
      // The element's own text: nested elements (in <Children> or <Data>) cut out.
      let own = '';
      let p0 = s.at;
      for (const [a, b] of s.kids) {
        own += xml.slice(p0, a);
        p0 = b;
      }
      own += xml.slice(p0, m.index);
      starts.at(-1)?.kids.push([s.open, m.index + m[0].length]);
      const mem = own.match(/<Memory\b([^>]*)>/)?.[1];
      const desc = own.match(/<ImageDescription>([\s\S]*?)<\/ImageDescription>/)?.[1];
      if (!mem || !desc) continue;
      const size = Number(attr(mem, 'Size') ?? 0);
      if (!size) continue;
      const channels = [...desc.matchAll(/<ChannelDescription\b([^>]*)\/?>/g)].map((c) => ({
        bytesInc: Number(attr(c[1], 'BytesInc') ?? 0),
        resolution: Number(attr(c[1], 'Resolution') ?? 8),
        lut: attr(c[1], 'LUTName') ?? '',
      }));
      const dims = [...desc.matchAll(/<DimensionDescription\b([^>]*)\/?>/g)].map((d) => ({
        id: Number(attr(d[1], 'DimID')),
        n: Number(attr(d[1], 'NumberOfElements') ?? 1),
        bytesInc: Number(attr(d[1], 'BytesInc') ?? 0),
        length: Number(attr(d[1], 'Length') ?? 0),
        unit: attr(d[1], 'Unit') ?? 'm',
      }));
      out.push({ name: s.name, blockId: attr(mem, 'MemoryBlockID') ?? '', size, dims, channels });
    } else {
      const name = attr(m[1], 'Name') ?? '';
      // The root element (the project) is not part of image names.
      const full = starts.length ? [...path.slice(1), name].join('/') : name;
      path.push(name);
      starts.push({ name: full, at: m.index + m[0].length, open: m.index, kids: [] });
    }
  }
  return out;
}

/** Offsets of the memory blocks, by id (headers only are read). */
async function lifBlocks(src: ByteSource, at: number, version: number): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  let o = at;
  while (o + 9 < src.size) {
    const h = await src.read(o, 9 + 8 + 1 + 4);
    const dv = new DataView(h.buffer, h.byteOffset, h.length);
    if (dv.getUint32(0, true) !== 0x70 || h[8] !== 0x2a) break;
    let p = 9;
    const mem = version >= 2 ? Number(dv.getBigUint64(p, true)) : dv.getUint32(p, true);
    p += version >= 2 ? 8 : 4;
    if (h[p] !== 0x2a) break;
    const nChars = dv.getUint32(p + 1, true);
    const idAt = o + p + 5;
    const id = new TextDecoder('utf-16le').decode(await src.read(idAt, nChars * 2));
    const dataAt = idAt + nChars * 2;
    map.set(id, dataAt);
    o = dataAt + mem;
  }
  return map;
}

class LifLevel implements Level {
  width: number;
  height: number;
  downsample = 1;
  constructor(
    private src: ByteSource,
    private img: LifImage,
    private dataAt: number,
    private dtype: DType,
    private tile: number,
  ) {
    this.width = this.dim(1)?.n ?? 1;
    this.height = this.dim(2)?.n ?? 1;
  }
  dim(id: number) {
    return this.img.dims.find((d) => d.id === id);
  }
  async read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }): Promise<Region> {
    x = Math.max(0, Math.floor(x));
    y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(this.width - x, Math.round(w)));
    h = Math.max(1, Math.min(this.height - y, Math.round(h)));
    const bps = this.dtype === 'u8' ? 1 : 2;
    const X = this.dim(1)!, Y = this.dim(2);
    const base = (this.dim(3)?.bytesInc ?? 0) * at.z + (this.dim(4)?.bytesInc ?? 0) * at.t + (this.dim(10)?.bytesInc ?? 0) * this.tile;
    const planes = at.channels.map(() => makePlane(this.dtype, w * h));
    for (const [ci, c] of at.channels.entries()) {
      const ch = this.img.channels[c];
      const start = this.dataAt + base + ch.bytesInc + y * (Y?.bytesInc ?? 0) + x * X.bytesInc;
      const span = (h - 1) * (Y?.bytesInc ?? 0) + (w - 1) * X.bytesInc + bps;
      const raw = viewAs(this.dtype, await this.src.read(start, span), true);
      const xs = X.bytesInc / bps, ys = (Y?.bytesInc ?? 0) / bps;
      if (bps === 2 && (X.bytesInc % 2 || (Y?.bytesInc ?? 0) % 2)) throw new Error('LIF: unaligned 16-bit data');
      const dst = planes[ci];
      for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) dst[r * w + q] = raw[r * ys + q * xs];
    }
    return { w, h, planes };
  }
}

/** Open a LIF file: one Slide per image (and per mosaic tile). */
export async function openLif(src: ByteSource): Promise<Slide[]> {
  const { xml, blocksAt } = await lifHeader(src);
  const version = Number(xml.match(/<LMSDataContainerHeader\b[^>]*\bVersion="(\d+)"/)?.[1] ?? 2);
  const images = lifImages(xml);
  if (!images.length) throw new Error(`${src.name}: no images in this LIF file`);
  const blocks = await lifBlocks(src, blocksAt, version);
  const slides: Slide[] = [];
  for (const img of images) {
    const at = blocks.get(img.blockId);
    if (at === undefined || !img.channels.length) continue;
    const X = img.dims.find((d) => d.id === 1);
    if (!X) continue;
    const bytes = X.bytesInc % 2 === 0 && img.channels.every((c) => c.resolution > 8) ? 2 : 1;
    const dtype: DType = bytes === 2 ? 'u16' : 'u8';
    // Pixel size: Leica gives the length between the first and last pixel centres.
    const um = X.length > 0 && X.n > 1 ? (X.length / (X.n - 1)) * ({ m: 1e6, um: 1, 'µm': 1, mm: 1000, nm: 1e-3 } as Record<string, number>)[X.unit] || undefined : undefined;
    const channels: ChannelInfo[] = img.channels.map((c, i) => ({ name: c.lut ? `${c.lut}` : `Channel ${i + 1}`, color: LUT[c.lut.toLowerCase()] }));
    const tiles = img.dims.find((d) => d.id === 10)?.n ?? 1;
    for (let k = 0; k < tiles; k++) {
      const level = new LifLevel(src, img, at, dtype, k);
      slides.push({
        name: tiles > 1 ? `${img.name} · tile ${k + 1}` : img.name,
        format: 'Leica LIF',
        levels: [level],
        rgb: false,
        dtype,
        channels,
        sizeZ: img.dims.find((d) => d.id === 3)?.n ?? 1,
        sizeT: img.dims.find((d) => d.id === 4)?.n ?? 1,
        umPerPx: um,
      });
    }
  }
  return slides;
}

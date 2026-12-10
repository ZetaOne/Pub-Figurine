// Zeiss CZI, written from Zeiss's published CZI file format description (no
// code from libCZI or Bio-Formats). Reads the subblock directory once, then
// only the subblocks a region needs: mosaics are stitched, pyramid levels are
// used for overviews, scenes become separate series. Pixel data: uncompressed,
// Zstandard (zstd0, zstd1 with hi/lo byte packing) and JPEG; JPEG XR is not
// readable in a browser and is reported.

import { decompress, makePlane, viewAs, type ByteSource, type ChannelInfo, type DType, type Level, type Plane, type Region, type Slide } from './slide';

interface Dim {
  start: number;
  size: number;
  stored: number;
}
interface Entry {
  pixelType: number;
  pos: number;
  compression: number;
  dims: Map<string, Dim>;
}

const PIXEL: Record<number, { dtype: DType; spp: number; rgb?: boolean }> = {
  0: { dtype: 'u8', spp: 1 },
  1: { dtype: 'u16', spp: 1 },
  2: { dtype: 'f32', spp: 1 },
  3: { dtype: 'u8', spp: 3, rgb: true },
  4: { dtype: 'u16', spp: 3, rgb: true },
  8: { dtype: 'f32', spp: 3, rgb: true },
  9: { dtype: 'u8', spp: 4, rgb: true },
  12: { dtype: 'i32', spp: 1 },
};
const COMPRESSION_NAME: Record<number, string> = { 2: 'LZW', 4: 'JPEG XR' };

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n)).replace(/\0.*$/s, '');

function parseEntry(dv: DataView, b: Uint8Array, o: number): { e: Entry; size: number } {
  if (ascii(b, o, 2) !== 'DV') throw new Error('CZI: unexpected directory entry');
  const n = dv.getInt32(o + 28, true);
  const dims = new Map<string, Dim>();
  for (let k = 0; k < n; k++) {
    const p = o + 32 + k * 20;
    dims.set(ascii(b, p, 4), { start: dv.getInt32(p + 4, true), size: dv.getInt32(p + 8, true), stored: dv.getInt32(p + 16, true) });
  }
  return { e: { pixelType: dv.getInt32(o + 2, true), pos: Number(dv.getBigInt64(o + 6, true)), compression: dv.getInt32(o + 18, true), dims }, size: 32 + n * 20 };
}

/** zstd1: a small header (its own size first; chunk 1 = hi/lo byte packing flag), then a zstd frame. */
export function parseZstd1(b: Uint8Array): { data: Uint8Array; hiLo: boolean } {
  const hs = b[0];
  let hiLo = false;
  for (let i = 1; i < hs; ) {
    const type = b[i];
    if (type === 1) {
      hiLo = (b[i + 1] & 1) === 1;
      i += 2;
    } else break;
  }
  return { data: b.subarray(hs), hiLo };
}
/** Hi/lo packing stores all low bytes, then all high bytes, of 16-bit pixels. */
export function unpackHiLo(b: Uint8Array): Uint8Array {
  const n = b.length >> 1;
  const out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    out[2 * i] = b[i];
    out[2 * i + 1] = b[n + i];
  }
  return out;
}

class CziLevel implements Level {
  width: number;
  height: number;
  private cache = new Map<number, Promise<Plane[] | Uint8ClampedArray>>();
  constructor(
    private src: ByteSource,
    private entries: Entry[],
    private box: { x: number; y: number; w: number; h: number },
    public downsample: number,
    private rgb: boolean,
    private dtype: DType,
  ) {
    this.width = Math.ceil(box.w / downsample);
    this.height = Math.ceil(box.h / downsample);
  }

  private block(e: Entry): Promise<Plane[] | Uint8ClampedArray> {
    let p = this.cache.get(e.pos);
    if (!p) {
      p = this.decode(e);
      this.cache.set(e.pos, p);
      if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }

  private async decode(e: Entry): Promise<Plane[] | Uint8ClampedArray> {
    const head = await this.src.read(e.pos, 32 + 16 + 32 + e.dims.size * 20);
    const dv = new DataView(head.buffer, head.byteOffset, head.length);
    const metaSize = dv.getInt32(32, true);
    const dataSize = Number(dv.getBigInt64(40, true));
    const entrySize = 32 + e.dims.size * 20;
    const dataAt = e.pos + 32 + Math.max(256, 16 + entrySize) + metaSize;
    let raw = await this.src.read(dataAt, dataSize);
    const px = PIXEL[e.pixelType];
    if (!px) throw new Error(`CZI pixel type ${e.pixelType} is not supported`);
    const w = e.dims.get('X')!.stored, h = e.dims.get('Y')!.stored;
    if (e.compression === 1) {
      const bmp = await createImageBitmap(new Blob([raw as BlobPart], { type: 'image/jpeg' }));
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const rgba = g.getImageData(0, 0, w, h).data;
      if (this.rgb) return rgba;
      const q = new Uint8Array(w * h);
      for (let i = 0; i < q.length; i++) q[i] = rgba[i * 4];
      return [q];
    }
    if (e.compression === 5) raw = await decompress('zstd', raw);
    else if (e.compression === 6) {
      const z = parseZstd1(raw);
      raw = await decompress('zstd', z.data);
      if (z.hiLo) raw = unpackHiLo(raw);
    } else if (e.compression !== 0) {
      throw new Error(`This CZI is compressed with ${COMPRESSION_NAME[e.compression] ?? `method ${e.compression}`}, which a browser cannot decode. In ZEN, save a copy with Zstd or no compression (or export OME-TIFF).`);
    }
    const all = viewAs(px.dtype, raw, true);
    if (px.rgb) {
      // BGR(A) → RGBA, 16-bit and float scaled to 8 bits.
      const out = new Uint8ClampedArray(w * h * 4);
      const k = px.dtype === 'u16' ? 1 / 257 : px.dtype === 'f32' ? 255 : 1;
      for (let i = 0; i < w * h; i++) {
        out[i * 4] = all[i * px.spp + 2] * k;
        out[i * 4 + 1] = all[i * px.spp + 1] * k;
        out[i * 4 + 2] = all[i * px.spp] * k;
        out[i * 4 + 3] = 255;
      }
      return out;
    }
    return [all];
  }

  async read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }, signal?: AbortSignal): Promise<Region> {
    x = Math.max(0, Math.floor(x));
    y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(this.width - x, Math.round(w)));
    h = Math.max(1, Math.min(this.height - y, Math.round(h)));
    const d = this.downsample;
    // Region in level-0 coordinates.
    const X0 = this.box.x + x * d, Y0 = this.box.y + y * d, X1 = X0 + w * d, Y1 = Y0 + h * d;
    const out: Region = { w, h };
    if (this.rgb) out.rgba = new Uint8ClampedArray(w * h * 4);
    else out.planes = at.channels.map(() => makePlane(this.dtype, w * h));
    const idx = (e: Entry, k: string) => e.dims.get(k)?.start ?? 0;
    const chans = this.rgb ? [idx(this.entries[0], 'C')] : at.channels;
    for (const [ci, c] of chans.entries()) {
      const blocks = this.entries.filter((e) => {
        if (idx(e, 'Z') !== at.z || idx(e, 'T') !== at.t || (!this.rgb && idx(e, 'C') !== c)) return false;
        const ex = e.dims.get('X')!, ey = e.dims.get('Y')!;
        return ex.start < X1 && ex.start + ex.size > X0 && ey.start < Y1 && ey.start + ey.size > Y0;
      });
      // Tiles in M order: later tiles on top.
      blocks.sort((a, b) => idx(a, 'M') - idx(b, 'M'));
      const decoded = await Promise.all(blocks.map((e) => this.block(e)));
      if (signal?.aborted) return out;
      blocks.forEach((e, k) => {
        const ex = e.dims.get('X')!, ey = e.dims.get('Y')!;
        const sw = ex.stored, sh = ey.stored;
        // Stored pixels of this block cover ex.size × ey.size level-0 pixels.
        const sx = ex.size / sw, sy = ey.size / sh;
        const data = decoded[k];
        // Only the output rows / columns this block covers.
        const r0 = Math.max(0, Math.floor((ey.start - Y0) / d - 1)), r1 = Math.min(h, Math.ceil((ey.start + ey.size - Y0) / d + 1));
        const q0 = Math.max(0, Math.floor((ex.start - X0) / d - 1)), q1 = Math.min(w, Math.ceil((ex.start + ex.size - X0) / d + 1));
        for (let r = r0; r < r1; r++) {
          const gy = Y0 + (r + 0.5) * d;
          const by = Math.floor((gy - ey.start) / sy);
          if (by < 0 || by >= sh) continue;
          for (let q = q0; q < q1; q++) {
            const gx = X0 + (q + 0.5) * d;
            const bx = Math.floor((gx - ex.start) / sx);
            if (bx < 0 || bx >= sw) continue;
            const si = by * sw + bx, di = r * w + q;
            if (this.rgb) {
              const s = data as Uint8ClampedArray;
              out.rgba![di * 4] = s[si * 4];
              out.rgba![di * 4 + 1] = s[si * 4 + 1];
              out.rgba![di * 4 + 2] = s[si * 4 + 2];
              out.rgba![di * 4 + 3] = 255;
            } else out.planes![ci][di] = (data as Plane[])[0][si];
          }
        }
      });
    }
    return out;
  }
}

/** Open a CZI file: one Slide per scene. */
export async function openCzi(src: ByteSource): Promise<Slide[]> {
  const fh = await src.read(0, 112);
  if (ascii(fh, 0, 16) !== 'ZISRAWFILE') throw new Error(`${src.name}: not a CZI file`);
  const fdv = new DataView(fh.buffer, fh.byteOffset, fh.length);
  const dirPos = Number(fdv.getBigInt64(84, true));
  const metaPos = Number(fdv.getBigInt64(92, true));
  // Directory.
  const dh = await src.read(dirPos, 64);
  if (ascii(dh, 0, 16) !== 'ZISRAWDIRECTORY') throw new Error(`${src.name}: CZI directory not found`);
  const used = Number(new DataView(dh.buffer, dh.byteOffset).getBigInt64(24, true));
  const dir = await src.read(dirPos, 32 + used);
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.length);
  const count = dv.getInt32(32, true);
  const entries: Entry[] = [];
  let o = 32 + 128;
  for (let i = 0; i < count; i++) {
    const { e, size } = parseEntry(dv, dir, o);
    entries.push(e);
    o += size;
  }
  if (!entries.length) throw new Error(`${src.name}: the CZI has no image data`);

  // Metadata XML.
  let xml = '';
  if (metaPos > 0) {
    const mh = await src.read(metaPos, 40);
    if (ascii(mh, 0, 16) === 'ZISRAWMETADATA') {
      const xs = new DataView(mh.buffer, mh.byteOffset).getInt32(32, true);
      xml = new TextDecoder().decode(await src.read(metaPos + 32 + 256, xs));
    }
  }
  const dist = (id: string) => Number(xml.match(new RegExp(`<Distance Id="${id}">\\s*<Value>([^<]+)</Value>`))?.[1]);
  const mx = dist('X');
  const umPerPx = mx > 0 ? mx * 1e6 : undefined;
  const chXml = xml.match(/<Dimensions>[\s\S]*?<Channels>([\s\S]*?)<\/Channels>/)?.[1] ?? '';
  const chMeta = [...chXml.matchAll(/<Channel\b([^>]*)>([\s\S]*?)<\/Channel>/g)].map((m) => ({
    name: m[1].match(/\bName="([^"]*)"/)?.[1] ?? '',
    color: m[2].match(/<Color>#?(?:[0-9A-Fa-f]{2})?([0-9A-Fa-f]{6})<\/Color>/)?.[1],
  }));

  const px = PIXEL[entries[0].pixelType];
  if (!px) throw new Error(`${src.name}: CZI pixel type ${entries[0].pixelType} is not supported`);
  const rgb = !!px.rgb;
  const max = (k: string) => Math.max(0, ...entries.map((e) => (e.dims.get(k)?.start ?? 0) + 1));
  const C = max('C'), Z = max('Z'), T = max('T');
  const scenes = [...new Set(entries.map((e) => e.dims.get('S')?.start ?? 0))].sort((a, b) => a - b);

  return scenes.map((s) => {
    const es = entries.filter((e) => (e.dims.get('S')?.start ?? 0) === s);
    const base = es.filter((e) => e.dims.get('X')!.size === e.dims.get('X')!.stored);
    const ref = base.length ? base : es;
    const x0 = Math.min(...ref.map((e) => e.dims.get('X')!.start)), y0 = Math.min(...ref.map((e) => e.dims.get('Y')!.start));
    const x1 = Math.max(...ref.map((e) => e.dims.get('X')!.start + e.dims.get('X')!.size)), y1 = Math.max(...ref.map((e) => e.dims.get('Y')!.start + e.dims.get('Y')!.size));
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    // Pyramid levels by stored/actual ratio (1, 2, 4… or 1, 3, 9…).
    const ratio = (e: Entry) => Math.max(1, Math.round(e.dims.get('X')!.size / Math.max(1, e.dims.get('X')!.stored)));
    const ratios = [...new Set(es.map(ratio))].sort((a, b) => a - b);
    const levels = ratios.map((r) => new CziLevel(src, es.filter((e) => ratio(e) === r), box, r, rgb, px.dtype));
    const channels: ChannelInfo[] = rgb
      ? [{ name: 'RGB' }]
      : Array.from({ length: C }, (_, i) => ({ name: chMeta[i]?.name || `Channel ${i + 1}`, color: chMeta[i]?.color ? `#${chMeta[i].color!.toLowerCase()}` : undefined }));
    const name = scenes.length > 1 ? `${src.name} · scene ${s + 1}` : src.name;
    return { name, format: 'Zeiss CZI', levels, rgb, dtype: px.dtype, channels, sizeZ: Z, sizeT: T, umPerPx } satisfies Slide;
  });
}

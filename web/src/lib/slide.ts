// Whole-slide images and other huge pyramids: pyramidal TIFF / BigTIFF,
// OME-TIFF (SubIFD pyramids), Aperio SVS, and OME-Zarr (see zarr.ts). Files
// are never read whole: only the IFDs and the tiles of the region you pick, so
// multi-gigabyte slides open in a second. Written from the TIFF 6.0, BigTIFF,
// OME-TIFF and Aperio format descriptions.

export type DType = 'u8' | 'u16' | 'u32' | 'i8' | 'i16' | 'i32' | 'f32' | 'f64';
export type Plane = Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array | Float32Array | Float64Array;

export interface Region {
  w: number;
  h: number;
  /** RGB slides: premultiplied-free RGBA. */
  rgba?: Uint8ClampedArray;
  /** Fluorescence / multichannel: one plane per channel. */
  planes?: Plane[];
}

export interface Level {
  width: number;
  height: number;
  /** Level-0 pixels per pixel of this level. */
  downsample: number;
  /** Read a rectangle (this level's pixels) of the given channels at z, t. */
  read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }, signal?: AbortSignal): Promise<Region>;
}

export interface ChannelInfo {
  name: string;
  /** '#rrggbb' when the file says. */
  color?: string;
  window?: [number, number];
}

export interface Slide {
  name: string;
  format: string;
  levels: Level[];
  rgb: boolean;
  dtype: DType;
  channels: ChannelInfo[];
  sizeZ: number;
  sizeT: number;
  /** Level-0 pixel size. */
  umPerPx?: number;
  /** Small picture for the overview when no pyramid level is small enough (SVS thumbnail). */
  thumbnail?: Level;
}

export const BYTES: Record<DType, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f64: 8 };
export function makePlane(dtype: DType, n: number): Plane {
  switch (dtype) {
    case 'u8': return new Uint8Array(n);
    case 'i8': return new Int8Array(n);
    case 'u16': return new Uint16Array(n);
    case 'i16': return new Int16Array(n);
    case 'u32': return new Uint32Array(n);
    case 'i32': return new Int32Array(n);
    case 'f32': return new Float32Array(n);
    case 'f64': return new Float64Array(n);
  }
}
/** View little/big-endian bytes as a typed array (copying, and swapping when needed). */
export function viewAs(dtype: DType, bytes: Uint8Array, littleEndian: boolean): Plane {
  const k = BYTES[dtype];
  const n = Math.floor(bytes.length / k);
  const out = makePlane(dtype, n);
  if (k === 1) {
    (out as Uint8Array).set(bytes.subarray(0, n));
    return out;
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, n * k);
  const get = {
    u16: (i: number) => dv.getUint16(i * 2, littleEndian),
    i16: (i: number) => dv.getInt16(i * 2, littleEndian),
    u32: (i: number) => dv.getUint32(i * 4, littleEndian),
    i32: (i: number) => dv.getInt32(i * 4, littleEndian),
    f32: (i: number) => dv.getFloat32(i * 4, littleEndian),
    f64: (i: number) => dv.getFloat64(i * 8, littleEndian),
  }[dtype as 'u16']!;
  for (let i = 0; i < n; i++) out[i] = get(i);
  return out;
}

// ---------- byte sources ----------

export interface ByteSource {
  name: string;
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export function fileSource(f: File): ByteSource {
  return {
    name: f.name,
    size: f.size,
    read: async (o, n) => new Uint8Array(await f.slice(o, o + n).arrayBuffer()),
  };
}

// ---------- codecs (on-demand WASM) ----------

type Codecs = typeof import('../pkg-codecs/pubfig_codecs.js');
let codecs: Promise<Codecs> | null = null;
/** `wasm`: the module bytes, for tests outside a browser. */
export function loadCodecs(wasm?: BufferSource): Promise<Codecs> {
  codecs ??= import('../pkg-codecs/pubfig_codecs.js').then(async (m) => {
    await m.default(wasm ? { module_or_path: wasm } : undefined);
    return m;
  });
  return codecs;
}
export async function decompress(codec: string, bytes: Uint8Array, expected = 0): Promise<Uint8Array> {
  if (codec === 'raw') return bytes;
  const m = await loadCodecs();
  try {
    return m.decode(codec, bytes, expected);
  } catch (e) {
    throw new Error(String(e));
  }
}

// ---------- TIFF structure ----------

const T = {
  NewSubfileType: 254, Width: 256, Height: 257, Bits: 258, Compression: 259, Photometric: 262, Description: 270,
  StripOffsets: 273, Samples: 277, RowsPerStrip: 278, StripByteCounts: 279, XResolution: 282, Planar: 284, ResolutionUnit: 296,
  Predictor: 317, TileWidth: 322, TileLength: 323, TileOffsets: 324, TileByteCounts: 325, SubIFDs: 330, SampleFormat: 339, JPEGTables: 347,
} as const;

export interface Ifd {
  offset: number;
  tags: Map<number, number[] | string | Uint8Array>;
}

export interface TiffFile {
  src: ByteSource;
  le: boolean;
  big: boolean;
  ifds: Ifd[];
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8, 13: 4 };

async function readIfd(src: ByteSource, off: number, le: boolean, big: boolean): Promise<{ ifd: Ifd; next: number }> {
  const head = await src.read(off, big ? 8 : 2);
  const hv = new DataView(head.buffer, head.byteOffset, head.length);
  const count = big ? Number(hv.getBigUint64(0, le)) : hv.getUint16(0, le);
  if (count > 10000) throw new Error('not a valid TIFF directory');
  const esz = big ? 20 : 12;
  const base = off + (big ? 8 : 2);
  const body = await src.read(base, count * esz + (big ? 8 : 4));
  const dv = new DataView(body.buffer, body.byteOffset, body.length);
  const tags = new Map<number, number[] | string | Uint8Array>();
  const pending: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const e = i * esz;
    const tag = dv.getUint16(e, le);
    const type = dv.getUint16(e + 2, le);
    const n = big ? Number(dv.getBigUint64(e + 4, le)) : dv.getUint32(e + 4, le);
    const tsz = TYPE_SIZE[type] ?? 1;
    const bytes = n * tsz;
    const inline = bytes <= (big ? 8 : 4);
    const valOff = e + (big ? 12 : 8);
    const decode = (b: Uint8Array) => {
      const v = new DataView(b.buffer, b.byteOffset, b.length);
      if (type === 2) return new TextDecoder('latin1').decode(b).replace(/\0+$/, '');
      if (type === 7 || type === 1 || type === 6) return tag === T.JPEGTables ? b.slice() : Array.from(b);
      const out: number[] = [];
      for (let k = 0; k < n; k++) {
        const p = k * tsz;
        out.push(
          type === 3 ? v.getUint16(p, le)
          : type === 8 ? v.getInt16(p, le)
          : type === 4 || type === 13 ? v.getUint32(p, le)
          : type === 9 ? v.getInt32(p, le)
          : type === 5 ? v.getUint32(p, le) / (v.getUint32(p + 4, le) || 1)
          : type === 10 ? v.getInt32(p, le) / (v.getInt32(p + 4, le) || 1)
          : type === 11 ? v.getFloat32(p, le)
          : type === 12 ? v.getFloat64(p, le)
          : Number(v.getBigUint64(p, le)),
        );
      }
      return out;
    };
    if (inline) tags.set(tag, decode(body.subarray(valOff, valOff + bytes)));
    else {
      const at = big ? Number(dv.getBigUint64(valOff, le)) : dv.getUint32(valOff, le);
      // Skip huge private blobs we never use.
      if (bytes > 64e6 && tag !== T.TileOffsets && tag !== T.TileByteCounts) continue;
      pending.push(src.read(at, bytes).then((b) => void tags.set(tag, decode(b))));
    }
  }
  await Promise.all(pending);
  const no = count * esz;
  const next = big ? Number(dv.getBigUint64(no, le)) : dv.getUint32(no, le);
  return { ifd: { offset: off, tags }, next };
}

export async function openTiff(src: ByteSource, maxIfds = 4096): Promise<TiffFile> {
  const h = await src.read(0, 16);
  const le = h[0] === 0x49;
  if (!(le || h[0] === 0x4d) || h[0] !== h[1]) throw new Error(`${src.name}: not a TIFF file`);
  const dv = new DataView(h.buffer, h.byteOffset, 16);
  const magic = dv.getUint16(2, le);
  const big = magic === 43;
  if (!big && magic !== 42) throw new Error(`${src.name}: not a TIFF file`);
  let off = big ? Number(dv.getBigUint64(8, le)) : dv.getUint32(4, le);
  const ifds: Ifd[] = [];
  const seen = new Set<number>();
  while (off && !seen.has(off) && ifds.length < maxIfds && off < src.size) {
    seen.add(off);
    const { ifd, next } = await readIfd(src, off, le, big);
    ifds.push(ifd);
    off = next;
  }
  return { src, le, big, ifds };
}

const num = (ifd: Ifd, tag: number, d = 0) => {
  const v = ifd.tags.get(tag);
  return Array.isArray(v) ? (v[0] ?? d) : d;
};
const arr = (ifd: Ifd, tag: number) => {
  const v = ifd.tags.get(tag);
  return Array.isArray(v) ? v : [];
};
const str = (ifd: Ifd, tag: number) => {
  const v = ifd.tags.get(tag);
  return typeof v === 'string' ? v : '';
};

const COMPRESSION: Record<number, string> = { 1: 'raw', 5: 'lzw', 8: 'deflate', 32946: 'deflate', 32773: 'packbits', 50000: 'zstd', 7: 'jpeg', 34892: 'jpeg' };
const UNSUPPORTED: Record<number, string> = { 33003: 'JPEG 2000', 33005: 'JPEG 2000', 34712: 'JPEG 2000', 6: 'old-style JPEG', 34887: 'LERC', 50001: 'WebP', 34933: 'PNG' };

export function dtypeOf(bits: number, format: number): DType {
  if (format === 3) return bits === 64 ? 'f64' : 'f32';
  if (format === 2) return bits === 8 ? 'i8' : bits === 16 ? 'i16' : 'i32';
  return bits <= 8 ? 'u8' : bits <= 16 ? 'u16' : 'u32';
}

/** Insert an Adobe APP14 marker (transform 0) so decoders keep RGB-coded JPEG as RGB. */
export function markRgbJpeg(jpeg: Uint8Array): Uint8Array {
  const app14 = [0xff, 0xee, 0x00, 0x0e, 0x41, 0x64, 0x6f, 0x62, 0x65, 0x00, 0x64, 0x00, 0x00, 0x00, 0x00, 0x00];
  const out = new Uint8Array(jpeg.length + app14.length);
  out.set(jpeg.subarray(0, 2));
  out.set(app14, 2);
  out.set(jpeg.subarray(2), 2 + app14.length);
  return out;
}
/** Abbreviated tile stream + shared JPEGTables → a complete JPEG. */
export function joinJpegTables(tables: Uint8Array | undefined, tile: Uint8Array): Uint8Array {
  if (!tables || tables.length < 4) return tile;
  const t = tables.subarray(0, tables.length - 2); // drop EOI
  const out = new Uint8Array(t.length + tile.length - 2);
  out.set(t);
  out.set(tile.subarray(2), t.length); // drop SOI
  return out;
}

async function decodeJpeg(bytes: Uint8Array, w: number, h: number): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return g.getImageData(0, 0, w, h).data;
}

/** Undo TIFF horizontal differencing (predictor 2) in place. */
export function undoPredictor(p: Plane, rowLen: number, spp: number) {
  const rows = Math.floor(p.length / (rowLen * spp));
  for (let r = 0; r < rows; r++) {
    const o = r * rowLen * spp;
    for (let i = spp; i < rowLen * spp; i++) p[o + i] = (p[o + i] + p[o + i - spp]) as never;
  }
}

/** One level of a TIFF image (tiled or stripped), across the IFDs of its channels. */
class TiffLevel implements Level {
  width: number;
  height: number;
  downsample = 1;
  tw: number;
  th: number;
  private cache = new Map<string, Promise<Plane[] | Uint8ClampedArray>>();
  constructor(
    private f: TiffFile,
    /** IFD per channel plane (OME-TIFF), or one IFD with all samples. */
    private planeIfd: (c: number, z: number, t: number) => Ifd,
    private rgb: boolean,
    private dtype: DType,
    first: Ifd,
  ) {
    this.width = num(first, T.Width);
    this.height = num(first, T.Height);
    const tiled = first.tags.has(T.TileOffsets);
    this.tw = tiled ? num(first, T.TileWidth) : this.width;
    this.th = tiled ? num(first, T.TileLength) : Math.min(this.height, num(first, T.RowsPerStrip, this.height) || this.height);
    const comp = num(first, T.Compression, 1);
    if (UNSUPPORTED[comp]) throw new Error(`This slide is compressed with ${UNSUPPORTED[comp]}, which Pub-Figurine cannot read yet. Convert it with QuPath or bfconvert to an OME-TIFF with JPEG or LZW compression.`);
    if (!COMPRESSION[comp]) throw new Error(`Unknown TIFF compression ${comp}`);
  }

  /** Decode tile (tx, ty) of an IFD: RGBA for RGB levels, else one plane per sample. */
  private tile(ifd: Ifd, tx: number, ty: number): Promise<Plane[] | Uint8ClampedArray> {
    const key = `${ifd.offset}:${tx}:${ty}`;
    let p = this.cache.get(key);
    if (!p) {
      p = this.decodeTile(ifd, tx, ty);
      this.cache.set(key, p);
      if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }

  private async decodeTile(ifd: Ifd, tx: number, ty: number): Promise<Plane[] | Uint8ClampedArray> {
    const tiled = ifd.tags.has(T.TileOffsets);
    const offs = arr(ifd, tiled ? T.TileOffsets : T.StripOffsets);
    const lens = arr(ifd, tiled ? T.TileByteCounts : T.StripByteCounts);
    const across = Math.ceil(this.width / this.tw);
    const down = Math.ceil(this.height / this.th);
    const spp = num(ifd, T.Samples, 1);
    const planar = num(ifd, T.Planar, 1);
    const comp = COMPRESSION[num(ifd, T.Compression, 1)];
    const photometric = num(ifd, T.Photometric, 1);
    const tw = this.tw;
    // Strips at the bottom may be shorter.
    const th = tiled ? this.th : Math.min(this.th, this.height - ty * this.th);
    const per = across * down;
    const samples = planar === 2 ? spp : 1;
    const results: Uint8Array[] = [];
    for (let s = 0; s < samples; s++) {
      const i = s * per + ty * across + tx;
      const len = lens[i] ?? 0;
      results.push(len ? await this.f.src.read(offs[i], len) : new Uint8Array(0));
    }
    if (comp === 'jpeg') {
      let j = joinJpegTables(ifd.tags.get(T.JPEGTables) as Uint8Array | undefined, results[0]);
      if (photometric === 2) j = markRgbJpeg(j);
      const rgba = await decodeJpeg(j, tw, th);
      if (this.rgb) return rgba;
      const g = new Uint8Array(tw * th);
      for (let k = 0; k < g.length; k++) g[k] = rgba[k * 4];
      return [g];
    }
    const k = BYTES[this.dtype];
    const planes: Plane[] = [];
    for (let s = 0; s < samples; s++) {
      const n = tw * th * k * (planar === 2 ? 1 : spp);
      let raw = results[s].length ? await decompress(comp, results[s], n) : new Uint8Array(n);
      if (raw.length < n) {
        const pad = new Uint8Array(n);
        pad.set(raw);
        raw = pad;
      }
      const p = viewAs(this.dtype, raw, this.f.le);
      if (num(ifd, T.Predictor, 1) === 2) undoPredictor(p, tw, planar === 2 ? 1 : spp);
      planes.push(p);
    }
    if (planar === 2 || spp === 1) {
      if (this.rgb) return toRgba(planes, tw * th, 1);
      return planes;
    }
    // Chunky samples.
    if (this.rgb) return toRgba(planes, tw * th, spp, photometric === 1 || photometric === 0);
    const out: Plane[] = [];
    for (let s = 0; s < spp; s++) {
      const q = makePlane(this.dtype, tw * th);
      for (let i = 0; i < tw * th; i++) q[i] = planes[0][i * spp + s];
      out.push(q);
    }
    return out;
  }

  async read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }, signal?: AbortSignal): Promise<Region> {
    x = Math.max(0, Math.floor(x));
    y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(this.width - x, Math.round(w)));
    h = Math.max(1, Math.min(this.height - y, Math.round(h)));
    const tx0 = Math.floor(x / this.tw), tx1 = Math.floor((x + w - 1) / this.tw);
    const ty0 = Math.floor(y / this.th), ty1 = Math.floor((y + h - 1) / this.th);
    const out: Region = { w, h };
    if (this.rgb) out.rgba = new Uint8ClampedArray(w * h * 4);
    else out.planes = at.channels.map(() => makePlane(this.dtype, w * h));
    const jobs: Promise<void>[] = [];
    const ifd0 = this.planeIfd(at.channels[0] ?? 0, at.z, at.t);
    const sharedIfd = this.rgb || ifd0 === this.planeIfd(at.channels[1] ?? at.channels[0] ?? 0, at.z, at.t);
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        jobs.push(
          (async () => {
            if (signal?.aborted) return;
            const ox = tx * this.tw, oy = ty * this.th;
            const ax = Math.max(x, ox), ay = Math.max(y, oy);
            const bx = Math.min(x + w, ox + this.tw), by = Math.min(y + h, oy + this.th, this.height);
            if (this.rgb) {
              const t = (await this.tile(ifd0, tx, ty)) as Uint8ClampedArray;
              for (let r = ay; r < by; r++) {
                const src = ((r - oy) * this.tw + (ax - ox)) * 4;
                out.rgba!.set(t.subarray(src, src + (bx - ax) * 4), ((r - y) * w + (ax - x)) * 4);
              }
              return;
            }
            for (const [ci, c] of at.channels.entries()) {
              const ifd = sharedIfd ? ifd0 : this.planeIfd(c, at.z, at.t);
              const planes = (await this.tile(ifd, tx, ty)) as Plane[];
              const src = sharedIfd ? planes[c] ?? planes[0] : planes[0];
              const dst = out.planes![ci];
              for (let r = ay; r < by; r++) {
                const s = (r - oy) * this.tw + (ax - ox);
                dst.set(src.subarray(s, s + (bx - ax)) as never, (r - y) * w + (ax - x));
              }
            }
          })(),
        );
        // Keep the number of reads in flight bounded.
        if (jobs.length >= 16) await Promise.all(jobs.splice(0));
      }
    await Promise.all(jobs);
    return out;
  }
}

function toRgba(planes: Plane[], n: number, spp: number, gray = false): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * 4);
  const sep = planes.length >= 3;
  for (let i = 0; i < n; i++) {
    const r = sep ? planes[0][i] : planes[0][i * spp];
    const g = gray ? r : sep ? planes[1][i] : planes[0][i * spp + 1];
    const b = gray ? r : sep ? planes[2][i] : planes[0][i * spp + 2];
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

function omeColor(c: string | undefined): string | undefined {
  if (!c) return undefined;
  const v = Number(c) >>> 0; // OME stores RGBA as a signed 32-bit integer
  return '#' + [24, 16, 8].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('');
}

/** Open a pyramidal TIFF / OME-TIFF / SVS as a Slide. */
export async function openTiffSlide(src: ByteSource): Promise<Slide> {
  const f = await openTiff(src);
  const first = f.ifds[0];
  if (!first) throw new Error(`${src.name}: empty TIFF`);
  const desc = str(first, T.Description);
  const bits = num(first, T.Bits, 8);
  const spp = num(first, T.Samples, 1);
  const photometric = num(first, T.Photometric, 1);
  const dtype = dtypeOf(bits, num(first, T.SampleFormat, 1));
  const rgb = spp >= 3 && bits === 8 && (photometric === 2 || photometric === 6);
  let format = f.big ? 'BigTIFF' : 'TIFF';
  let umPerPx: number | undefined;
  let channels: ChannelInfo[] = rgb ? [{ name: 'RGB' }] : Array.from({ length: spp }, (_, i) => ({ name: `Channel ${i + 1}` }));
  let sizeZ = 1, sizeT = 1;
  let planeIfds: Ifd[] = [first];
  let order = 'czt';
  let sizeC = rgb ? 1 : spp;
  let levelIfds: Ifd[][] = [];
  let thumbnail: Level | undefined;

  if (desc.includes('<OME')) {
    format = 'OME-TIFF';
    const g = (a: string) => desc.match(new RegExp(`<Pixels[^>]*\\b${a}="([^"]+)"`))?.[1];
    sizeC = Number(g('SizeC') ?? 1);
    sizeZ = Number(g('SizeZ') ?? 1);
    sizeT = Number(g('SizeT') ?? 1);
    order = (g('DimensionOrder') ?? 'XYCZT').toLowerCase().slice(2);
    const px = Number(g('PhysicalSizeX'));
    const unit = g('PhysicalSizeXUnit') ?? 'µm';
    if (px > 0) umPerPx = px * ({ nm: 1e-3, mm: 1000, cm: 1e4, m: 1e6 } as Record<string, number>)[unit] || px;
    const chans = [...desc.matchAll(/<Channel\b([^>]*)>?/g)].map((m) => ({ name: m[1].match(/\bName="([^"]*)"/)?.[1] ?? '', color: omeColor(m[1].match(/\bColor="([^"]*)"/)?.[1]), spp: Number(m[1].match(/\bSamplesPerPixel="(\d+)"/)?.[1] ?? 1) }));
    if (rgb) sizeC = 1;
    else if (spp > 1) sizeC = Math.max(1, Math.round(sizeC / spp));
    channels = rgb ? [{ name: 'RGB' }] : Array.from({ length: sizeC * (spp > 1 ? spp : 1) }, (_, i) => ({ name: chans[i]?.name || `Channel ${i + 1}`, color: chans[i]?.color }));
    planeIfds = f.ifds.slice(0, sizeC * sizeZ * sizeT);
    // Pyramid levels: SubIFDs of each plane (OME-TIFF 6+).
    const subs = arr(first, T.SubIFDs);
    if (subs.length) {
      const lv: Ifd[][] = [planeIfds];
      const perPlane = await Promise.all(planeIfds.map((p) => Promise.all(arr(p, T.SubIFDs).map((o) => readIfd(src, o, f.le, f.big).then((r) => r.ifd)))));
      for (let k = 0; k < subs.length; k++) lv.push(perPlane.map((s) => s[k] ?? s[s.length - 1]));
      levelIfds = lv;
    } else levelIfds = [planeIfds];
  } else {
    if (/^Aperio/i.test(desc)) {
      format = 'Aperio SVS';
      const mpp = desc.match(/MPP\s*=\s*([\d.]+)/i)?.[1];
      if (mpp) umPerPx = Number(mpp);
    }
    // Levels: tiled top-level IFDs with the same aspect, largest first; plus SubIFDs of the first.
    const W = num(first, T.Width), H = num(first, T.Height);
    const cands = f.ifds.filter((d) => d.tags.has(T.TileOffsets) && Math.abs(num(d, T.Width) / num(d, T.Height) - W / H) < 0.02 * (W / H) + 2 / Math.min(num(d, T.Width), num(d, T.Height)));
    const subs = arr(first, T.SubIFDs);
    const subIfds = subs.length ? await Promise.all(subs.map((o) => readIfd(src, o, f.le, f.big).then((r) => r.ifd))) : [];
    const all = [first, ...cands.filter((d) => d !== first), ...subIfds];
    const uniq = [...new Map(all.map((d) => [num(d, T.Width), d])).values()].sort((a, b) => num(b, T.Width) - num(a, T.Width));
    levelIfds = uniq.map((d) => [d]);
    // SVS: the second IFD is a small stripped thumbnail of the whole slide.
    const th = f.ifds[1];
    if (format === 'Aperio SVS' && th && !th.tags.has(T.TileOffsets)) {
      try {
        thumbnail = new TiffLevel(f, () => th, rgb, dtype, th);
      } catch {
        /* unsupported thumbnail compression */
      }
    }
    if (!rgb && spp === 1 && f.ifds.length > 1 && !cands.length) {
      // Plain multi-page TIFF: pages are channels.
      sizeC = Math.min(f.ifds.length, 16);
      channels = Array.from({ length: sizeC }, (_, i) => ({ name: `Page ${i + 1}` }));
      planeIfds = f.ifds.slice(0, sizeC);
      levelIfds = [planeIfds];
    }
    if (!umPerPx) {
      const xr = num(first, T.XResolution);
      const unit = num(first, T.ResolutionUnit, 2);
      if (xr > 0 && unit === 3) umPerPx = 1e4 / xr;
      else if (xr > 0 && unit === 2 && xr > 1000) umPerPx = 25400 / xr;
    }
  }

  const planeIndex = (c: number, z: number, t: number) => {
    const dims: Record<string, [number, number]> = { c: [c, sizeC], z: [z, sizeZ], t: [t, sizeT] };
    let idx = 0, stride = 1;
    for (const d of order) {
      idx += dims[d][0] * stride;
      stride *= dims[d][1];
    }
    return idx;
  };
  const W0 = num(levelIfds[0][0], T.Width);
  const levels: Level[] = levelIfds.map((ifds) => {
    const pick = (c: number, z: number, t: number) => {
      if (ifds.length === 1) return ifds[0];
      const cc = spp > 1 && !rgb ? Math.floor(c / spp) : c;
      return ifds[Math.min(ifds.length - 1, planeIndex(cc, z, t))];
    };
    const lv = new TiffLevel(f, pick, rgb, dtype, ifds[0]);
    lv.downsample = W0 / lv.width;
    return lv;
  });
  return { name: src.name, format, levels, rgb, dtype, channels, sizeZ, sizeT, umPerPx, thumbnail };
}

// ---------- regions → figure assets ----------

/** The level to read for an output of about `targetPx` on its long side. */
export function levelFor(slide: Slide, regionW0: number, regionH0: number, maxPx: number): number {
  let best = slide.levels.length - 1;
  for (let i = slide.levels.length - 1; i >= 0; i--) {
    const d = slide.levels[i].downsample;
    best = i;
    if (Math.max(regionW0, regionH0) / d >= maxPx) break;
  }
  return best;
}

/** Percentile display range of a plane (ignoring zeros-only padding). */
export function autoWindow(p: Plane, lo = 0.001, hi = 0.999): [number, number] {
  const step = Math.max(1, Math.floor(p.length / 200000));
  const s: number[] = [];
  for (let i = 0; i < p.length; i += step) s.push(p[i]);
  s.sort((a, b) => a - b);
  const a = s[Math.floor(lo * (s.length - 1))] ?? 0;
  const b = s[Math.floor(hi * (s.length - 1))] ?? 1;
  return [a, b > a ? b : a + 1];
}

const DEFAULT_COLORS = ['#00ff00', '#ff00ff', '#00ffff', '#ff0000', '#0000ff', '#ffff00', '#ffffff'];
export const channelColor = (slide: Slide, i: number) => slide.channels[i]?.color ?? (slide.channels.length === 1 ? '#ffffff' : DEFAULT_COLORS[i % DEFAULT_COLORS.length]);

/** Additive colour composite of channel planes, for overviews. */
export function composite(r: Region, colors: string[], windows: [number, number][]): Uint8ClampedArray {
  if (r.rgba) return r.rgba;
  const n = r.w * r.h;
  const out = new Uint8ClampedArray(n * 4);
  const acc = new Float32Array(n * 3);
  r.planes!.forEach((p, ci) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(colors[ci] ?? '#ffffff');
    const rgb = m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16) / 255) : [1, 1, 1];
    const [a, b] = windows[ci] ?? autoWindow(p);
    const k = 1 / (b - a);
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, Math.min(1, (p[i] - a) * k));
      acc[i * 3] += v * rgb[0];
      acc[i * 3 + 1] += v * rgb[1];
      acc[i * 3 + 2] += v * rgb[2];
    }
  });
  for (let i = 0; i < n; i++) {
    out[i * 4] = acc[i * 3] * 255;
    out[i * 4 + 1] = acc[i * 3 + 1] * 255;
    out[i * 4 + 2] = acc[i * 3 + 2] * 255;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * A multichannel ImageJ hyperstack TIFF (uncompressed, little-endian) so the
 * region opens as an ordinary stack panel with per-channel colours and ranges.
 * Float and 32-bit data are scaled to 16 bits.
 */
export function hyperstackTiff(planes: Plane[], w: number, h: number, umPerPx?: number): Uint8Array {
  const to16 = (p: Plane): Uint16Array | Uint8Array => {
    if (p instanceof Uint8Array || p instanceof Uint16Array) return p;
    const [a, b] = autoWindow(p, 0, 1);
    const k = 65535 / (b - a || 1);
    const q = new Uint16Array(p.length);
    for (let i = 0; i < p.length; i++) q[i] = Math.max(0, Math.min(65535, Math.round((p[i] - a) * k)));
    return q;
  };
  const data = planes.map(to16);
  const bits = data.every((d) => d instanceof Uint8Array) ? 8 : 16;
  const norm = data.map((d) => (bits === 16 && d instanceof Uint8Array ? Uint16Array.from(d) : d));
  const C = norm.length;
  const desc = `ImageJ=1.11a\nimages=${C}\nchannels=${C}\nslices=1\nframes=1\nhyperstack=true\nmode=composite\n${umPerPx ? 'unit=micron\n' : ''}\0`;
  const descBytes = new TextEncoder().encode(desc);
  const planeBytes = w * h * (bits / 8);
  const nTags = 12;
  const ifdSize = 2 + nTags * 12 + 4;
  const headerEnd = 8;
  const descAt = headerEnd;
  const resAt = descAt + descBytes.length + (descBytes.length % 2);
  const ifdStart = resAt + 8;
  const dataStart = ifdStart + C * ifdSize + ((ifdStart + C * ifdSize) % 2);
  const total = dataStart + C * planeBytes;
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint16(0, 0x4949);
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdStart, true);
  u8.set(descBytes, descAt);
  // XResolution = pixels per micron, as a rational.
  const ppm = umPerPx ? 1 / umPerPx : 1;
  dv.setUint32(resAt, Math.round(ppm * 1e6), true);
  dv.setUint32(resAt + 4, 1e6, true);
  for (let c = 0; c < C; c++) {
    let o = ifdStart + c * ifdSize;
    dv.setUint16(o, nTags, true);
    o += 2;
    const tag = (t: number, type: number, n: number, v: number) => {
      dv.setUint16(o, t, true);
      dv.setUint16(o + 2, type, true);
      dv.setUint32(o + 4, n, true);
      if (type === 3 && n === 1) dv.setUint16(o + 8, v, true);
      else dv.setUint32(o + 8, v, true);
      o += 12;
    };
    tag(254, 4, 1, 0);
    tag(256, 4, 1, w);
    tag(257, 4, 1, h);
    tag(258, 3, 1, bits);
    tag(259, 3, 1, 1);
    tag(262, 3, 1, 1);
    tag(270, 2, c === 0 ? descBytes.length : 1, c === 0 ? descAt : 0);
    tag(273, 4, 1, dataStart + c * planeBytes);
    tag(277, 3, 1, 1);
    tag(278, 4, 1, h);
    tag(279, 4, 1, planeBytes);
    tag(282, 5, 1, resAt);
    dv.setUint32(o, c < C - 1 ? ifdStart + (c + 1) * ifdSize : 0, true);
    const d = norm[c];
    const at = dataStart + c * planeBytes;
    if (bits === 8) u8.set(d as Uint8Array, at);
    else for (let i = 0; i < d.length; i++) dv.setUint16(at + i * 2, d[i], true);
  }
  return u8;
}

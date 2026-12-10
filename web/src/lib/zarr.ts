// OME-Zarr (NGFF 0.1–0.5) as a Slide: multiscale pyramids in Zarr v2 or v3
// (including sharded arrays), from a local folder or an http(s) URL. Only the
// chunks of the region you look at are fetched. Written from the OME-NGFF and
// Zarr v2 / v3 specifications.

import { decompress, makePlane, viewAs, BYTES, type ChannelInfo, type DType, type Level, type Plane, type Region, type Slide } from './slide';

export interface Store {
  name: string;
  /** Whole object, or null when it does not exist. */
  get(key: string): Promise<Uint8Array | null>;
  /** Byte range; a negative offset counts from the end (suffix). */
  getRange(key: string, offset: number, length: number): Promise<Uint8Array | null>;
}

/** A folder picked with <input webkitdirectory>: files keyed by path inside the .zarr. */
export function folderStore(files: File[]): Store {
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  // Find the root: the shortest directory holding .zattrs / zarr.json.
  const roots = files.map(rel).filter((p) => /(^|\/)(\.zattrs|zarr\.json|\.zgroup)$/.test(p)).map((p) => p.replace(/(^|\/)?(\.zattrs|zarr\.json|\.zgroup)$/, ''));
  const root = roots.sort((a, b) => a.length - b.length)[0] ?? '';
  const map = new Map<string, File>();
  for (const f of files) {
    const p = rel(f);
    if (root && !p.startsWith(root + '/')) continue;
    map.set(root ? p.slice(root.length + 1) : p, f);
  }
  const name = (root.split('/').pop() || files[0]?.name || 'OME-Zarr').replace(/\/$/, '');
  return {
    name,
    get: async (k) => {
      const f = map.get(k);
      return f ? new Uint8Array(await f.arrayBuffer()) : null;
    },
    getRange: async (k, o, n) => {
      const f = map.get(k);
      if (!f) return null;
      const start = o < 0 ? f.size + o : o;
      return new Uint8Array(await f.slice(start, start + n).arrayBuffer());
    },
  };
}

export function urlStore(url: string): Store {
  const base = url.replace(/\/+$/, '');
  const get = async (k: string, headers?: HeadersInit) => {
    const r = await fetch(`${base}/${k}`, { headers });
    if (r.status === 404 || r.status === 403) return null;
    if (!r.ok) throw new Error(`${k}: HTTP ${r.status}`);
    // A web page instead of a missing chunk (single-page-app hosting).
    if ((r.headers.get('content-type') ?? '').includes('text/html')) return null;
    return new Uint8Array(await r.arrayBuffer());
  };
  const slice = (b: Uint8Array, o: number, n: number) => {
    const s0 = o < 0 ? b.length + o : o;
    return b.subarray(s0, s0 + n);
  };
  return {
    name: base.split('/').pop() || base,
    get: (k) => get(k),
    getRange: async (k, o, n) => {
      const r = await fetch(`${base}/${k}`, { headers: { Range: o < 0 ? `bytes=${o}` : `bytes=${o}-${o + n - 1}` } });
      if (r.status === 404 || r.status === 403) return null;
      if (r.status === 206) {
        // Trust a partial response only if it is the range asked for (some servers mangle suffix ranges).
        const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(r.headers.get('content-range') ?? '');
        const body = new Uint8Array(await r.arrayBuffer());
        if (m && Number(m[1]) === (o < 0 ? Number(m[3]) + o : o)) return body;
        if (!m && o >= 0 && body.length === n) return body;
        const all = await get(k);
        return all ? slice(all, o, n) : null;
      }
      // Servers without (suffix) range support: read the whole object.
      if (r.ok) return slice(new Uint8Array(await r.arrayBuffer()), o, n);
      const all = await get(k);
      return all ? slice(all, o, n) : null;
    },
  };
}

/** Metadata document, or null if missing (or not JSON: some hosts answer missing files with an HTML page). */
const json = async (s: Store, k: string) => {
  const b = await s.get(k);
  if (!b) return null;
  try {
    return JSON.parse(new TextDecoder().decode(b));
  } catch {
    return null;
  }
};

// ---------- array metadata ----------

interface Codec {
  name: string;
  configuration?: Record<string, unknown>;
}

export interface ArrayMeta {
  shape: number[];
  chunks: number[];
  dtype: DType;
  littleEndian: boolean;
  fill: number;
  /** Key of the chunk (or shard) at chunk coordinates. */
  key: (idx: number[]) => string;
  /** Decode a stored chunk to raw little/big-endian bytes. */
  codecs: Codec[];
  /** Zarr v3 sharding: inner chunk shape and codecs. */
  shard?: { inner: number[]; codecs: Codec[]; indexCodecs: Codec[]; indexAtEnd: boolean };
  order: 'C' | 'F';
}

const V2_DTYPE: Record<string, DType> = { u1: 'u8', i1: 'i8', u2: 'u16', i2: 'i16', u4: 'u32', i4: 'i32', f4: 'f32', f8: 'f64' };
const V3_DTYPE: Record<string, DType> = { uint8: 'u8', int8: 'i8', uint16: 'u16', int16: 'i16', uint32: 'u32', int32: 'i32', float32: 'f32', float64: 'f64' };

export function parseV2(z: Record<string, any>, path: string): ArrayMeta {
  const m = /^([<>|])([uif]\d)$/.exec(z.dtype ?? '');
  const dtype = m && V2_DTYPE[m[2]];
  if (!dtype) throw new Error(`Unsupported Zarr data type ${z.dtype}`);
  if (z.filters?.length) throw new Error(`Zarr filters (${z.filters.map((f: { id: string }) => f.id).join(', ')}) are not supported`);
  const sep = z.dimension_separator ?? '.';
  const comp = z.compressor ? [{ name: String(z.compressor.id) }] : [];
  return {
    shape: z.shape,
    chunks: z.chunks,
    dtype,
    littleEndian: m![1] !== '>',
    fill: Number(z.fill_value ?? 0) || 0,
    key: (idx) => `${path}/${idx.join(sep)}`,
    codecs: comp,
    order: z.order === 'F' ? 'F' : 'C',
  };
}

export function parseV3(z: Record<string, any>, path: string): ArrayMeta {
  const dtype = V3_DTYPE[z.data_type];
  if (!dtype) throw new Error(`Unsupported Zarr data type ${z.data_type}`);
  const enc = z.chunk_key_encoding ?? { name: 'default' };
  const sep = enc.configuration?.separator ?? (enc.name === 'v2' ? '.' : '/');
  const key = enc.name === 'v2' ? (idx: number[]) => `${path}/${idx.join(sep)}` : (idx: number[]) => `${path}/c${sep}${idx.join(sep)}`;
  let codecs: Codec[] = z.codecs ?? [];
  let shard: ArrayMeta['shard'];
  const sh = codecs.find((c) => c.name === 'sharding_indexed');
  if (sh) {
    const cfg = sh.configuration as Record<string, any>;
    shard = { inner: cfg.chunk_shape, codecs: cfg.codecs ?? [], indexCodecs: cfg.index_codecs ?? [], indexAtEnd: (cfg.index_location ?? 'end') === 'end' };
    codecs = [];
  }
  const endian = [...codecs, ...(shard?.codecs ?? [])].find((c) => c.name === 'bytes')?.configuration?.endian;
  for (const c of [...codecs, ...(shard?.codecs ?? [])]) if (c.name === 'transpose') throw new Error('Zarr "transpose" codec is not supported');
  return {
    shape: z.shape,
    chunks: z.chunk_grid?.configuration?.chunk_shape ?? z.shape,
    dtype,
    littleEndian: endian !== 'big',
    fill: Number(z.fill_value ?? 0) || 0,
    key,
    codecs,
    shard,
    order: 'C',
  };
}

/** Run the byte-to-byte codecs of a chain backwards (bytes/crc32c handled here). */
async function decodeChain(codecs: Codec[], data: Uint8Array, expected: number): Promise<Uint8Array> {
  let d = data;
  for (const c of [...codecs].reverse()) {
    const n = c.name;
    if (n === 'bytes' || n === 'endian') continue;
    if (n === 'crc32c') d = d.subarray(0, d.length - 4);
    else if (n === 'blosc' || n === 'zstd' || n === 'lz4' || n === 'zlib' || n === 'gzip') d = await decompress(n, d, expected);
    else if (n === 'raw') continue;
    else throw new Error(`Zarr codec "${n}" is not supported`);
  }
  return d;
}

/** One chunk as a typed array of its full chunk shape (fill value where missing). */
export async function readChunk(s: Store, a: ArrayMeta, idx: number[]): Promise<Plane> {
  const inner = a.shard?.inner ?? a.chunks;
  const n = inner.reduce((x, y) => x * y, 1);
  const fillPlane = () => {
    const p = makePlane(a.dtype, n);
    if (a.fill) p.fill(a.fill as never);
    return p;
  };
  if (!a.shard) {
    const b = await s.get(a.key(idx));
    if (!b) return fillPlane();
    return viewAs(a.dtype, await decodeChain(a.codecs, b, n * BYTES[a.dtype]), a.littleEndian);
  }
  // Sharded: find the shard, then the inner chunk through the shard index.
  const per = a.chunks.map((c, i) => c / inner[i]);
  const shardIdx = idx.map((v, i) => Math.floor(v / per[i]));
  const within = idx.map((v, i) => v % per[i]);
  const nInner = per.reduce((x, y) => x * y, 1);
  const indexBytes = nInner * 16 + (a.shard.indexCodecs.some((c) => c.name === 'crc32c') ? 4 : 0);
  const key = a.key(shardIdx);
  const index = await s.getRange(key, a.shard.indexAtEnd ? -indexBytes : 0, indexBytes);
  if (!index || index.length < nInner * 16) return fillPlane();
  let lin = 0;
  for (let i = 0; i < within.length; i++) lin = lin * per[i] + within[i];
  const dv = new DataView(index.buffer, index.byteOffset, index.length);
  const offB = dv.getBigUint64(lin * 16, true);
  const lenB = dv.getBigUint64(lin * 16 + 8, true);
  // An empty inner chunk has offset and length 2^64 - 1.
  if (offB === 0xffffffffffffffffn || lenB === 0xffffffffffffffffn) return fillPlane();
  const off = Number(offB);
  const len = Number(lenB);
  const b = await s.getRange(key, off, len);
  if (!b) return fillPlane();
  return viewAs(a.dtype, await decodeChain(a.shard.codecs, b, n * BYTES[a.dtype]), a.littleEndian);
}

// ---------- OME multiscales ----------

interface Axis {
  name: string;
  type?: string;
  unit?: string;
}

const UNIT_UM: Record<string, number> = { micrometer: 1, micron: 1, 'µm': 1, um: 1, nanometer: 1e-3, nm: 1e-3, millimeter: 1000, mm: 1000, centimeter: 1e4, meter: 1e6 };

class ZarrLevel implements Level {
  width: number;
  height: number;
  downsample = 1;
  private cache = new Map<string, Promise<Plane>>();
  constructor(
    private s: Store,
    private a: ArrayMeta,
    private axes: string[],
  ) {
    this.width = a.shape[axes.indexOf('x')];
    this.height = a.shape[axes.indexOf('y')];
  }
  private chunk(idx: number[]) {
    const k = idx.join(',');
    let p = this.cache.get(k);
    if (!p) {
      p = readChunk(this.s, this.a, idx);
      this.cache.set(k, p);
      if (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }
  async read(x: number, y: number, w: number, h: number, at: { z: number; t: number; channels: number[] }, signal?: AbortSignal): Promise<Region> {
    x = Math.max(0, Math.floor(x));
    y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(this.width - x, Math.round(w)));
    h = Math.max(1, Math.min(this.height - y, Math.round(h)));
    const ax = this.axes;
    const inner = this.a.shard?.inner ?? this.a.chunks;
    const iy = ax.indexOf('y'), ix = ax.indexOf('x');
    const cy = inner[iy], cx = inner[ix];
    const planes = at.channels.map(() => makePlane(this.a.dtype, w * h));
    // Strides of an inner chunk (C order).
    const strides = inner.map((_, i) => inner.slice(i + 1).reduce((p, q) => p * q, 1));
    const jobs: Promise<void>[] = [];
    for (const [ci, c] of at.channels.entries())
      for (let ty = Math.floor(y / cy); ty <= Math.floor((y + h - 1) / cy); ty++)
        for (let tx = Math.floor(x / cx); tx <= Math.floor((x + w - 1) / cx); tx++) {
          const pos: Record<string, number> = { t: at.t, c, z: at.z };
          const idx = ax.map((d, i) => (d === 'y' ? ty : d === 'x' ? tx : Math.floor((pos[d] ?? 0) / inner[i])));
          const offs = ax.map((d, i) => (d === 'y' || d === 'x' ? 0 : (pos[d] ?? 0) % inner[i]));
          jobs.push(
            this.chunk(idx).then((p) => {
              if (signal?.aborted) return;
              let base = 0;
              for (let i = 0; i < ax.length; i++) base += offs[i] * strides[i];
              const oy = ty * cy, ox = tx * cx;
              const y0 = Math.max(y, oy), y1 = Math.min(y + h, oy + cy);
              const x0 = Math.max(x, ox), x1 = Math.min(x + w, ox + cx);
              const dst = planes[ci];
              for (let r = y0; r < y1; r++) {
                const s0 = base + (r - oy) * strides[iy] + (x0 - ox) * strides[ix];
                if (strides[ix] === 1) dst.set(p.subarray(s0, s0 + (x1 - x0)) as never, (r - y) * w + (x0 - x));
                else for (let q = x0; q < x1; q++) dst[(r - y) * w + (q - x)] = p[s0 + (q - x0) * strides[ix]];
              }
            }),
          );
          if (jobs.length >= 12) await Promise.all(jobs.splice(0));
        }
    await Promise.all(jobs);
    return { w, h, planes };
  }
}

export async function openZarr(s: Store): Promise<Slide> {
  let attrs: Record<string, any> | null = null;
  let v3 = false;
  const z3 = await json(s, 'zarr.json');
  if (z3) {
    v3 = true;
    attrs = z3.attributes ?? {};
  } else attrs = await json(s, '.zattrs');
  if (!attrs) throw new Error(`${s.name}: no .zattrs or zarr.json — pick the image's .zarr folder (the one that contains it)`);
  const ome = attrs.ome ?? attrs;
  let ms = ome.multiscales?.[0];
  if (!ms) {
    // A plate / bioformats2raw container: use the first image inside.
    const first = (await json(s, v3 ? '0/zarr.json' : '0/.zattrs')) ?? null;
    if (first) {
      const sub: Store = { name: s.name, get: (k) => s.get(`0/${k}`), getRange: (k, o, n) => s.getRange(`0/${k}`, o, n) };
      return openZarr(sub);
    }
    throw new Error(`${s.name}: no OME multiscales metadata`);
  }
  const axes: string[] = (ms.axes ?? ['t', 'c', 'z', 'y', 'x']).map((a: Axis | string) => (typeof a === 'string' ? a : a.name).toLowerCase());
  const xAxis = (ms.axes ?? []).find((a: Axis | string) => typeof a !== 'string' && a.name.toLowerCase() === 'x') as Axis | undefined;
  const levels: ZarrLevel[] = [];
  const metas: ArrayMeta[] = [];
  for (const ds of ms.datasets ?? []) {
    const path = String(ds.path);
    const m = v3 ? parseV3(await json(s, `${path}/zarr.json`), path) : parseV2(await json(s, `${path}/.zarray`), path);
    metas.push(m);
    levels.push(new ZarrLevel(s, m, axes));
  }
  if (!levels.length) throw new Error(`${s.name}: the multiscales list no datasets`);
  if (!axes.includes('x') || !axes.includes('y')) throw new Error(`${s.name}: no x / y axes`);
  for (const l of levels) l.downsample = levels[0].width / l.width;
  const shape = metas[0].shape;
  const size = (d: string) => (axes.includes(d) ? shape[axes.indexOf(d)] : 1);
  const scale = ms.datasets[0]?.coordinateTransformations?.find((t: { type: string }) => t.type === 'scale')?.scale as number[] | undefined;
  const xi = axes.indexOf('x');
  const k = UNIT_UM[(xAxis?.unit ?? 'micrometer').toLowerCase()] ?? 1;
  const umPerPx = scale && scale[xi] > 0 && (xAxis?.unit || scale[xi] !== 1) ? scale[xi] * k : undefined;
  const C = size('c');
  const omero = ome.omero ?? attrs.omero;
  const channels: ChannelInfo[] = Array.from({ length: C }, (_, i) => {
    const o = omero?.channels?.[i];
    const w = o?.window;
    return {
      name: o?.label || `Channel ${i + 1}`,
      color: o?.color && /^[0-9a-f]{6}$/i.test(o.color) ? `#${o.color}` : C === 3 && metas[0].dtype === 'u8' ? ['#ff0000', '#00ff00', '#0000ff'][i] : undefined,
      window: w && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start ? [w.start, w.end] : undefined,
    };
  });
  const rgb = false;
  return { name: s.name, format: `OME-Zarr ${ome.version ?? ms.version ?? ''} (Zarr v${v3 ? 3 : 2})`.replace('  ', ' '), levels, rgb, dtype: metas[0].dtype, channels, sizeZ: size('z'), sizeT: size('t'), umPerPx };
}

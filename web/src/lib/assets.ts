// Runtime asset store. Project JSON only holds AssetMeta; the original bytes
// live here (and in IndexedDB / the project zip), keyed by SHA-256.

import { autoRange, composite, decodeTiff, loadEngine } from './engine';
import type { AssetMeta, Channel, ChannelState, ImageItem, Rect, StackInfo } from './model';

interface Runtime {
  meta: AssetMeta;
  bytes: Uint8Array;
  /** Object URL usable directly by <image> (raster & SVG). */
  url?: string;
  bitmap?: ImageBitmap;
  /** 16-bit planes for stacks, plane-major. */
  planes?: Uint16Array;
}

const store = new Map<string, Runtime>();
let onChange: () => void = () => {};
export function onAssetsChanged(fn: () => void) {
  onChange = fn;
}

export const getAsset = (id: string) => store.get(id);
export const assetBytes = (id: string) => store.get(id)?.bytes;
export const allAssetIds = () => [...store.keys()];

export async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function sniffMime(b: Uint8Array, name = ''): string | null {
  const s = (o: number, sig: number[]) => sig.every((v, i) => b[o + i] === v);
  if (s(0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (s(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (s(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (s(0, [0x52, 0x49, 0x46, 0x46]) && s(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  if (s(0, [0x42, 0x4d])) return 'image/bmp';
  if (s(0, [0x49, 0x49, 0x2a, 0x00]) || s(0, [0x4d, 0x4d, 0x00, 0x2a]) || s(0, [0x49, 0x49, 0x2b, 0x00]) || s(0, [0x4d, 0x4d, 0x00, 0x2b]))
    return 'image/tiff';
  const head = new TextDecoder().decode(b.subarray(0, 2048)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) || name.toLowerCase().endsWith('.svg'))
    return 'image/svg+xml';
  if (s(0, [0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  return null;
}

// ---------- TIFF metadata (ImageJ & OME) ----------

const DEFAULT_COLORS: [number, number, number][] = [
  [255, 0, 255], // magenta
  [0, 255, 0], // green
  [0, 128, 255], // azure
  [255, 255, 0],
  [0, 255, 255],
  [255, 0, 0],
];

function unitToUm(unit: string): number | null {
  const u = unit.trim().toLowerCase().replace('\\u00b5', 'µ').replace('μ', 'µ');
  if (['micron', 'microns', 'µm', 'um', 'micrometer', 'micrometre'].includes(u)) return 1;
  if (['nm', 'nanometer', 'nanometre'].includes(u)) return 1e-3;
  if (['mm', 'millimeter', 'millimetre'].includes(u)) return 1e3;
  if (['cm', 'centimeter'].includes(u)) return 1e4;
  if (['m', 'meter', 'metre'].includes(u)) return 1e6;
  return null;
}

export function parseStackMeta(
  desc: string,
  planes: number,
  samples: number,
  bits: number,
  xRes: number,
  resUnit: number,
): { stack: StackInfo; umPerPx?: number } {
  let channels = samples > 1 ? samples : 1;
  let slices = 1, frames = 1, order = 'czt';
  let umPerPx: number | undefined;
  let names: string[] = [];
  const num = (re: RegExp) => { const m = desc.match(re); return m ? Number(m[1]) : undefined; };

  if (desc.startsWith('ImageJ=')) {
    const c = num(/channels=(\d+)/), z = num(/slices=(\d+)/), t = num(/frames=(\d+)/);
    if (samples === 1) {
      channels = c ?? 1;
      slices = z ?? 1;
      frames = t ?? (c || z ? 1 : planes);
      if (!c && !z && !t) { channels = 1; slices = planes; frames = 1; }
    }
    const unit = desc.match(/unit=(\S+)/)?.[1];
    const k = unit ? unitToUm(unit) : null;
    if (k && xRes > 0) umPerPx = k / xRes;
  } else if (desc.includes('<OME')) {
    const g = (a: string) => desc.match(new RegExp(`<Pixels[^>]*\\b${a}="([^"]+)"`))?.[1];
    channels = Number(g('SizeC') ?? channels);
    slices = Number(g('SizeZ') ?? 1);
    frames = Number(g('SizeT') ?? 1);
    const dim = (g('DimensionOrder') ?? 'XYCZT').toLowerCase().slice(2);
    order = dim;
    const px = Number(g('PhysicalSizeX'));
    const unit = g('PhysicalSizeXUnit') ?? 'µm';
    const k = unitToUm(unit);
    if (px > 0 && k) umPerPx = px * k;
    names = [...desc.matchAll(/<Channel[^>]*\bName="([^"]*)"/g)].map((m) => m[1]);
    if (samples > 1) channels = samples;
  } else if (samples === 1) {
    slices = planes;
  }
  // Generic TIFF resolution: unit 3 = cm.
  if (umPerPx === undefined && xRes > 0 && resUnit === 3 && !desc.startsWith('ImageJ=')) umPerPx = 1e4 / xRes;
  // Fix inconsistent metadata.
  if (channels * slices * frames !== planes) {
    channels = samples > 1 ? samples : Math.max(1, Math.min(channels, planes));
    slices = Math.max(1, Math.floor(planes / channels));
    frames = 1;
    order = 'czt';
  }
  return {
    stack: { planes, samples, bits, channels, slices, frames, order, channelNames: names },
    umPerPx,
  };
}

/** Plane index for channel c, slice z, frame t. */
export function planeIndex(s: StackInfo, c: number, z: number, t: number): number {
  const dims: Record<string, [number, number]> = { c: [c, s.channels], z: [z, s.slices], t: [t, s.frames] };
  let idx = 0, mul = 1;
  for (const d of s.order) {
    const [v, n] = dims[d];
    idx += v * mul;
    mul *= n;
  }
  return idx;
}

// ---------- registration ----------

async function svgSize(text: string): Promise<{ w: number; h: number }> {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  const vb = svg.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  const len = (v: string | null) => {
    if (!v) return NaN;
    const m = v.match(/^([\d.]+)\s*(px|pt|mm|cm|in)?$/);
    if (!m) return NaN;
    const k = { px: 1, pt: 96 / 72, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[m[2] ?? 'px'] ?? 1;
    return Number(m[1]) * k;
  };
  let w = len(svg.getAttribute('width'));
  let h = len(svg.getAttribute('height'));
  if (vb && vb.length === 4) {
    if (!(w > 0)) w = vb[2];
    if (!(h > 0)) h = vb[3];
  }
  return { w: w > 0 ? w : 300, h: h > 0 ? h : 150 };
}

/** Register bytes (from a file, a project zip or IndexedDB). Returns metadata. */
export async function registerAsset(bytes: Uint8Array, name: string, known?: AssetMeta): Promise<AssetMeta> {
  const id = known?.id ?? (await sha256(bytes));
  const existing = store.get(id);
  if (existing) return existing.meta;
  const mime = known?.mime ?? sniffMime(bytes, name);
  if (!mime) throw new Error(`${name}: unsupported file type`);
  if (mime === 'application/pdf') throw new Error(`${name}: PDF import is not supported yet — export the plot as SVG instead.`);
  const rt: Runtime = { meta: { id, name, mime, kind: 'raster', width: 0, height: 0, bytes: bytes.length }, bytes };

  if (mime === 'image/tiff') {
    await loadEngine();
    const st = decodeTiff(bytes);
    try {
      rt.planes = st.data;
      const parsed = parseStackMeta(st.description, st.planes, st.samples, st.bits, st.x_resolution, st.resolution_unit);
      rt.meta = { ...rt.meta, kind: 'stack', width: st.width, height: st.height, stack: parsed.stack, umPerPx: parsed.umPerPx };
    } finally {
      st.free();
    }
  } else if (mime === 'image/svg+xml') {
    const text = new TextDecoder().decode(bytes);
    const { w, h } = await svgSize(text);
    rt.meta = { ...rt.meta, kind: 'svg', width: w, height: h };
    rt.url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  } else {
    const blob = new Blob([bytes as BlobPart], { type: mime });
    rt.bitmap = await createImageBitmap(blob);
    rt.meta = { ...rt.meta, width: rt.bitmap.width, height: rt.bitmap.height };
    rt.url = URL.createObjectURL(blob);
  }
  if (known) rt.meta = { ...rt.meta, ...known, kind: rt.meta.kind, stack: rt.meta.stack ?? known.stack };
  store.set(id, rt);
  return rt.meta;
}

export function clearAssets() {
  for (const rt of store.values()) {
    if (rt.url) URL.revokeObjectURL(rt.url);
    rt.bitmap?.close();
  }
  store.clear();
  composites.forEach((c) => URL.revokeObjectURL(c.url));
  composites.clear();
}

// ---------- channels ----------

export function defaultChannels(meta: AssetMeta): ChannelState | undefined {
  const s = meta.stack;
  const rt = store.get(meta.id);
  if (!s || !rt?.planes) return undefined;
  const px = meta.width * meta.height;
  const rgb = s.samples === 3 && s.channels === 3;
  const z = Math.floor(s.slices / 2);
  const chans: Channel[] = [];
  for (let c = 0; c < s.channels; c++) {
    const p = planeIndex(s, c, z, 0);
    const plane = rt.planes.subarray(p * px, (p + 1) * px);
    const full = s.bits === 8 ? [0, 255] : Array.from(autoRange(plane, 0.0005, 0.9995));
    const range = rgb ? [0, 255] : s.bits === 8 ? Array.from(autoRange(plane, 0, 1)) : full;
    chans.push({
      index: c,
      name: s.channelNames[c] || (rgb ? ['Red', 'Green', 'Blue'][c] : `Ch${c + 1}`),
      color: rgb
        ? ([[255, 0, 0], [0, 255, 0], [0, 0, 255]][c] as [number, number, number])
        : s.channels === 1
          ? [255, 255, 255]
          : DEFAULT_COLORS[c % DEFAULT_COLORS.length],
      min: range[0],
      max: Math.max(range[1], range[0] + 1),
      gamma: 1,
      enabled: true,
    });
  }
  return { channels: chans, z, t: 0, invert: false };
}

export function autoContrast(meta: AssetMeta, ch: ChannelState, c: number, saturated = 0.001): [number, number] {
  const rt = store.get(meta.id);
  const s = meta.stack!;
  const px = meta.width * meta.height;
  const p = planeIndex(s, ch.channels[c].index, ch.z, ch.t);
  const plane = rt!.planes!.subarray(p * px, (p + 1) * px);
  const r = autoRange(plane, saturated, 1 - saturated);
  return [r[0], r[1]];
}

/** Histogram (256 bins over the full bit range) for the channel editor. */
export function histogram(meta: AssetMeta, ch: ChannelState, c: number): Uint32Array {
  const rt = store.get(meta.id);
  const s = meta.stack!;
  const px = meta.width * meta.height;
  const p = planeIndex(s, ch.channels[c].index, ch.z, ch.t);
  const plane = rt!.planes!.subarray(p * px, (p + 1) * px);
  const shift = s.bits === 8 ? 0 : 8;
  const h = new Uint32Array(256);
  for (let i = 0; i < plane.length; i += 4) h[Math.min(255, plane[i] >> shift)]++;
  return h;
}

interface Composite { url: string; canvas: OffscreenCanvas; key: string }
const composites = new Map<string, Composite>();
const inflight = new Set<string>();
const MAX_CACHE = 40;

const compositeKey = (id: string, ch: ChannelState) => id + JSON.stringify(ch);

function compositeCanvas(meta: AssetMeta, ch: ChannelState): OffscreenCanvas {
  const rt = store.get(meta.id)!;
  const s = meta.stack!;
  const px = meta.width * meta.height;
  const n = ch.channels.length;
  const buf = new Uint16Array(px * n);
  ch.channels.forEach((c, i) => {
    const p = planeIndex(s, c.index, Math.min(ch.z, s.slices - 1), Math.min(ch.t, s.frames - 1));
    buf.set(rt.planes!.subarray(p * px, (p + 1) * px), i * px);
  });
  const rgba = composite(
    buf,
    meta.width,
    meta.height,
    new Uint8Array(ch.channels.flatMap((c) => c.color)),
    new Float32Array(ch.channels.flatMap((c) => [c.min, c.max])),
    new Float32Array(ch.channels.map((c) => c.gamma)),
    new Uint8Array(ch.channels.map((c) => (c.enabled ? 1 : 0))),
    ch.invert,
  );
  const canvas = new OffscreenCanvas(meta.width, meta.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer), meta.width, meta.height), 0, 0);
  return canvas;
}

async function ensureComposite(meta: AssetMeta, ch: ChannelState): Promise<Composite> {
  const key = compositeKey(meta.id, ch);
  const hit = composites.get(key);
  if (hit) return hit;
  const canvas = compositeCanvas(meta, ch);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const c = { url: URL.createObjectURL(blob), canvas, key };
  composites.set(key, c);
  if (composites.size > MAX_CACHE) {
    const oldest = composites.keys().next().value!;
    URL.revokeObjectURL(composites.get(oldest)!.url);
    composites.delete(oldest);
  }
  return c;
}

// ---------- hrefs ----------

export interface ImageSource {
  href: string;
  /** Where the image sits in source coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Synchronous preview href; kicks off compositing in the background if needed. */
export function previewSource(item: ImageItem): ImageSource | null {
  const rt = store.get(item.assetId);
  if (!rt) return null;
  const { width: w, height: h } = rt.meta;
  if (rt.meta.kind !== 'stack') return rt.url ? { href: rt.url, x: 0, y: 0, w, h } : null;
  if (!item.channels) return null;
  const key = compositeKey(rt.meta.id, item.channels);
  const hit = composites.get(key);
  if (hit) return { href: hit.url, x: 0, y: 0, w, h };
  if (!inflight.has(key)) {
    inflight.add(key);
    const snapshot = JSON.parse(JSON.stringify(item.channels)) as ChannelState;
    // Defer so rapid slider changes coalesce.
    setTimeout(() => {
      ensureComposite(rt.meta, snapshot)
        .then(() => onChange())
        .catch((e) => console.error(e))
        .finally(() => inflight.delete(key));
    }, 0);
  }
  // Show the last composite for this asset while the new one renders.
  for (const c of [...composites.values()].reverse()) if (c.key.startsWith(rt.meta.id)) return { href: c.url, x: 0, y: 0, w, h };
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

async function canvasToDataUri(c: OffscreenCanvas): Promise<string> {
  const blob = await c.convertToBlob({ type: 'image/png' });
  return `data:image/png;base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

/** Integer pixel bounds covering a crop, clamped to the image. */
function cropBounds(crop: Rect, w: number, h: number): Rect {
  const x = Math.max(0, Math.floor(crop.x));
  const y = Math.max(0, Math.floor(crop.y));
  const x2 = Math.min(w, Math.ceil(crop.x + crop.w));
  const y2 = Math.min(h, Math.ceil(crop.y + crop.h));
  return { x, y, w: Math.max(1, x2 - x), h: Math.max(1, y2 - y) };
}

/** Self-contained (data URI) source for export, pre-cropped for small files. */
export async function exportSource(item: ImageItem): Promise<ImageSource | null> {
  const rt = store.get(item.assetId);
  if (!rt) return null;
  const { width: W, height: H, mime } = rt.meta;
  if (rt.meta.kind === 'svg') {
    return { href: `data:image/svg+xml;base64,${toBase64(rt.bytes)}`, x: 0, y: 0, w: W, h: H };
  }
  const b = cropBounds(item.crop, W, H);
  const full = b.x === 0 && b.y === 0 && b.w === W && b.h === H;
  if (rt.meta.kind === 'raster' && full && (mime === 'image/png' || mime === 'image/jpeg')) {
    return { href: `data:${mime};base64,${toBase64(rt.bytes)}`, x: 0, y: 0, w: W, h: H };
  }
  let src: OffscreenCanvas | ImageBitmap;
  if (rt.meta.kind === 'stack') {
    if (!item.channels) return null;
    src = (await ensureComposite(rt.meta, item.channels)).canvas;
  } else {
    src = rt.bitmap!;
  }
  const c = new OffscreenCanvas(b.w, b.h);
  c.getContext('2d')!.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return { href: await canvasToDataUri(c), ...b };
}

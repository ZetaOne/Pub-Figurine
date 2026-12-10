// Runtime asset store. Project JSON only holds AssetMeta; the original bytes
// live here (and in IndexedDB / the project zip), keyed by SHA-256.

import { processedDims } from './adjust';
import { applyLut } from './colormaps';
import { svgTextInfo, unifySvgFont, type SvgTextInfo } from './svgfont';
import { applyPlotEdits, findFrame, hasEdits, type Box } from './plotsvg';
import { embeddedFaceCss } from './fonts.svelte';
import { familyList } from './render';
import { autoRange, composite, decodeTiff, loadEngine, processImage } from './engine';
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
/** Pixel size of the panel's source after its adjustments (rotations swap w/h). */
export function sourceSize(item: ImageItem): { width: number; height: number } | undefined {
  const meta = store.get(item.assetId)?.meta;
  if (!meta) return undefined;
  const [width, height] = processedDims(meta, item.adjust);
  return { width, height };
}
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
  let zStepUm: number | undefined, frameS: number | undefined;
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
    const sp = num(/spacing=([\d.eE+-]+)/);
    if (sp && sp > 0) zStepUm = sp * (k ?? 1);
    const fi = num(/finterval=([\d.eE+-]+)/);
    if (fi && fi > 0) frameS = fi;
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
    const pz = Number(g('PhysicalSizeZ'));
    const kz = unitToUm(g('PhysicalSizeZUnit') ?? 'µm');
    if (pz > 0 && kz) zStepUm = pz * kz;
    const ti = Number(g('TimeIncrement'));
    const tu = (g('TimeIncrementUnit') ?? 's').toLowerCase();
    if (ti > 0) frameS = ti * ({ ms: 1e-3, min: 60, h: 3600 } as Record<string, number>)[tu] || ti;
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
    stack: { planes, samples, bits, channels, slices, frames, order, channelNames: names, ...(zStepUm ? { zStepUm } : {}), ...(frameS ? { frameS } : {}) },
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
  if (mime === 'application/pdf') throw new Error(`${name}: PDF pages are imported as SVG — use the import button or drop the file on the canvas.`);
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
  previews.forEach((c) => URL.revokeObjectURL(c.url));
  previews.clear();
  shown.clear();
  queue.clear();
  histCache.clear();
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

/** Histogram (256 bins over the full bit range) for the channel editor; memoised per plane. */
const histCache = new Map<string, Uint32Array>();
export function histogram(meta: AssetMeta, ch: ChannelState, c: number): Uint32Array {
  const s = meta.stack!;
  const p = planeIndex(s, ch.channels[c].index, Math.min(ch.z, s.slices - 1), Math.min(ch.t, s.frames - 1));
  const key = `${meta.id}:${p}`;
  const hit = histCache.get(key);
  if (hit) return hit;
  const rt = store.get(meta.id);
  const px = meta.width * meta.height;
  const plane = rt!.planes!.subarray(p * px, (p + 1) * px);
  const shift = s.bits === 8 ? 0 : 8;
  const h = new Uint32Array(256);
  // Subsample large planes: ~1M samples is plenty for a 256-bin display histogram.
  const stride = Math.max(1, Math.floor(plane.length / 1_000_000));
  for (let i = 0; i < plane.length; i += stride) h[Math.min(255, plane[i] >> shift)]++;
  histCache.set(key, h);
  if (histCache.size > 256) histCache.delete(histCache.keys().next().value!);
  return h;
}

// ---------- pixel pipeline: channels → adjustments ----------

/** Longest side of on-screen previews; exports always use full resolution. */
export const PREVIEW_MAX = 1600;

interface Pixels {
  data: Uint8Array;
  w: number;
  h: number;
}

/** Timings of the last pipeline runs (ms), for diagnostics: `pubfigTimings` in the console. */
export const timings: { what: string; ms: number; w: number; h: number }[] = [];
function timed<T>(what: string, w: number, h: number, f: () => T): T {
  const t0 = performance.now();
  const r = f();
  timings.push({ what, ms: Math.round(performance.now() - t0), w, h });
  if (timings.length > 50) timings.shift();
  return r;
}
(globalThis as Record<string, unknown>).pubfigTimings = timings;

/** Does this panel need the WASM pipeline (vs. showing the file directly)? */
export function needsPipeline(item: ImageItem): boolean {
  const rt = store.get(item.assetId);
  if (!rt) return false;
  if (rt.meta.kind === 'stack') return true;
  return rt.meta.kind === 'raster' && (!!item.adjust?.length || !!item.lut);
}

export const previewStep = (meta: AssetMeta) => Math.max(1, Math.ceil(Math.max(meta.width, meta.height) / PREVIEW_MAX));

function basePixels(rt: Runtime, ch: ChannelState | undefined, step: number): Pixels {
  const meta = rt.meta;
  const W = meta.width;
  const H = meta.height;
  const w = Math.ceil(W / step);
  const h = Math.ceil(H / step);
  if (meta.kind === 'stack') {
    if (!ch) throw new Error('no channel settings');
    const s = meta.stack!;
    const px = W * H;
    const n = ch.channels.length;
    const buf = new Uint16Array(px * n);
    const t = Math.min(ch.t, s.frames - 1);
    ch.channels.forEach((c, i) => {
      if (ch.zProject && s.slices > 1) {
        buf.set(projectZ(rt.planes!, s, c.index, t, px, ch.zProject), i * px);
        return;
      }
      const p = planeIndex(s, c.index, Math.min(ch.z, s.slices - 1), t);
      buf.set(rt.planes!.subarray(p * px, (p + 1) * px), i * px);
    });
    const data = timed('composite', w, h, () =>
      composite(
        buf,
        W,
        H,
        new Uint8Array(ch.channels.flatMap((c) => c.color)),
        new Float32Array(ch.channels.flatMap((c) => [c.min, c.max])),
        new Float32Array(ch.channels.map((c) => c.gamma)),
        new Uint8Array(ch.channels.map((c) => (c.enabled ? 1 : 0))),
        ch.invert,
        step,
      ),
    );
    return { data, w, h };
  }
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rt.bitmap!, 0, 0, w, h);
  return { data: new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer), w, h };
}

const projections = new WeakMap<Uint16Array, Map<string, Uint16Array>>();

/** Maximum- or mean-intensity projection of one channel over all Z slices at frame t (cached). */
function projectZ(planes: Uint16Array, s: StackInfo, c: number, t: number, px: number, mode: 'max' | 'mean'): Uint16Array {
  const key = `${c}:${t}:${mode}`;
  let cache = projections.get(planes);
  if (!cache) projections.set(planes, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const out = new Uint16Array(px);
  if (mode === 'max') {
    for (let z = 0; z < s.slices; z++) {
      const p = planeIndex(s, c, z, t) * px;
      for (let i = 0; i < px; i++) { const v = planes[p + i]; if (v > out[i]) out[i] = v; }
    }
  } else {
    const acc = new Float64Array(px);
    for (let z = 0; z < s.slices; z++) {
      const p = planeIndex(s, c, z, t) * px;
      for (let i = 0; i < px; i++) acc[i] += planes[p + i];
    }
    for (let i = 0; i < px; i++) out[i] = Math.round(acc[i] / s.slices);
  }
  cache.set(key, out);
  if (cache.size > 16) cache.delete(cache.keys().next().value!);
  return out;
}

/** Channels composite + adjustments + colour map at 1/step resolution. */
export function renderPixels(item: ImageItem, step: number): Pixels {
  const rt = store.get(item.assetId);
  if (!rt) throw new Error('image data missing');
  let px = basePixels(rt, item.channels, step);
  if (item.adjust?.length) {
    const r = timed('adjust', px.w, px.h, () => processImage(px.data, px.w, px.h, JSON.stringify(item.adjust), 1 / step));
    px = { data: r.data, w: r.width, h: r.height };
    r.free();
  }
  if (item.lut) applyLut(px.data, item.lut.id, item.lut.reverse);
  return px;
}

function toCanvas(p: Pixels): OffscreenCanvas {
  const c = new OffscreenCanvas(p.w, p.h);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.length), p.w, p.h), 0, 0);
  return c;
}

interface Preview {
  url: string;
  key: string;
}
const previews = new Map<string, Preview>();
/** Last preview shown per panel, so a panel keeps its image while a new one renders. */
const shown = new Map<string, Preview>();
/** Pending work, one entry per panel: a newer request replaces an older one (latest wins). */
const queue = new Map<string, { item: ImageItem; key: string; step: number }>();
let pumping = false;
const MAX_CACHE = 40;

const pipelineKey = (item: ImageItem, step: number) =>
  `${item.assetId}|${step}|${JSON.stringify(item.channels ?? null)}|${JSON.stringify(item.adjust ?? null)}|${JSON.stringify(item.lut ?? null)}`;

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.size) {
      const [itemId, job] = queue.entries().next().value!;
      queue.delete(itemId);
      if (!previews.has(job.key)) {
        try {
          const px = renderPixels(job.item, job.step);
          const canvas = toCanvas(px);
          const blob = await (async () => {
            const t0 = performance.now();
            const b = await canvas.convertToBlob({ type: 'image/png' });
            timings.push({ what: 'encode', ms: Math.round(performance.now() - t0), w: px.w, h: px.h });
            return b;
          })();
          previews.set(job.key, { url: URL.createObjectURL(blob), key: job.key });
          while (previews.size > MAX_CACHE) {
            const oldest = previews.keys().next().value!;
            if ([...shown.values()].some((p) => p.key === oldest)) {
              // keep displayed previews: move to the end
              const v = previews.get(oldest)!;
              previews.delete(oldest);
              previews.set(oldest, v);
              if (previews.size > MAX_CACHE * 2) break;
              continue;
            }
            URL.revokeObjectURL(previews.get(oldest)!.url);
            previews.delete(oldest);
          }
        } catch (e) {
          console.error('preview failed', e);
          continue;
        }
      }
      shown.set(itemId, previews.get(job.key)!);
      onChange();
      // Let the UI breathe (and newer slider values arrive) between jobs.
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    pumping = false;
  }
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

const svgInfos = new Map<string, SvgTextInfo>();
const fontedUrls = new Map<string, string>();
const fontedPending = new Set<string>();
const svgText = (rt: Runtime) => new TextDecoder().decode(rt.bytes);

/** Text in an SVG asset: count, sizes and fonts (cached). */
export function svgInfo(assetId: string): SvgTextInfo | null {
  const rt = store.get(assetId);
  if (!rt || rt.meta.kind !== 'svg') return null;
  let i = svgInfos.get(assetId);
  if (!i) svgInfos.set(assetId, (i = svgTextInfo(svgText(rt), rt.meta.width)));
  return i;
}

/** The plot's original SVG text (null if the asset is not an SVG). */
export function svgSource(assetId: string): string | null {
  const rt = store.get(assetId);
  return rt && rt.meta.kind === 'svg' ? svgText(rt) : null;
}

const frames = new Map<string, Box | null>();
/** The plotting frame (axes box) of an SVG plot, in source units; null if none was found. */
export function plotFrameOf(assetId: string): Box | null {
  if (!frames.has(assetId)) {
    const rt = store.get(assetId);
    frames.set(assetId, rt && rt.meta.kind === 'svg' ? findFrame(svgText(rt), rt.meta.width, rt.meta.height) : null);
  }
  return frames.get(assetId) ?? null;
}

/** Whether an SVG panel is drawn from a changed copy (figure font or edits). */
const svgChanged = (item: ImageItem, family?: string) => (!!item.plotFont && !!family) || hasEdits(item.plotEdits);

/** The SVG with its edits applied and (for plots set to use it) its fonts replaced by `family`, as bytes; `faceCss` embeds the font (for on-screen previews). */
function fontedSvg(rt: Runtime, item: ImageItem, family: string | undefined, faceCss = ''): Uint8Array {
  let s = applyPlotEdits(svgText(rt), item.plotEdits);
  if (!item.plotFont || !family) return new TextEncoder().encode(s);
  s = unifySvgFont(s, familyList(family));
  if (faceCss) s = s.replace(/<svg\b[^>]*>/, (open) => `${open}<style>${faceCss}</style>`);
  return new TextEncoder().encode(s);
}

/** Synchronous preview href; queues pipeline work in the background if needed. `family` = figure font list, for plots set to use it. */
export function previewSource(item: ImageItem, family?: string): ImageSource | null {
  const rt = store.get(item.assetId);
  if (!rt) return null;
  const [w, h] = processedDims(rt.meta, item.adjust);
  if (rt.meta.kind === 'svg' && svgChanged(item, family)) {
    const key = `${item.assetId}|${item.plotFont ? family : ''}|${JSON.stringify(item.plotEdits ?? {})}`;
    const url = fontedUrls.get(key);
    if (url) return { href: url, x: 0, y: 0, w, h };
    if (!fontedPending.has(key)) {
      fontedPending.add(key);
      const snap = JSON.parse(JSON.stringify(item)) as ImageItem;
      (item.plotFont && family ? embeddedFaceCss(family) : Promise.resolve(''))
        .catch(() => '')
        .then((css) => {
          fontedUrls.set(key, URL.createObjectURL(new Blob([fontedSvg(rt, snap, family, css) as BlobPart], { type: 'image/svg+xml' })));
          fontedPending.delete(key);
          onChange();
        });
    }
  }
  if (!needsPipeline(item)) return rt.url ? { href: rt.url, x: 0, y: 0, w, h } : null;
  if (rt.meta.kind === 'stack' && !item.channels) return null;
  const step = previewStep(rt.meta);
  const key = pipelineKey(item, step);
  const hit = previews.get(key);
  if (hit) {
    shown.set(item.id, hit);
    return { href: hit.url, x: 0, y: 0, w, h };
  }
  queue.set(item.id, { item: JSON.parse(JSON.stringify(item)) as ImageItem, key, step });
  setTimeout(pump, 0);
  const last = shown.get(item.id);
  if (last) return { href: last.url, x: 0, y: 0, w, h };
  if (rt.meta.kind === 'raster' && rt.url) return { href: rt.url, x: 0, y: 0, w, h };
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

/** Self-contained (data URI) source for export, full resolution, pre-cropped for small files. */
export async function exportSource(item: ImageItem, family?: string): Promise<ImageSource | null> {
  const rt = store.get(item.assetId);
  if (!rt) return null;
  const { mime } = rt.meta;
  const [W, H] = processedDims(rt.meta, item.adjust);
  if (rt.meta.kind === 'svg') {
    const bytes = svgChanged(item, family) ? fontedSvg(rt, item, family) : rt.bytes;
    return { href: `data:image/svg+xml;base64,${toBase64(bytes)}`, x: 0, y: 0, w: W, h: H };
  }
  const b = cropBounds(item.crop, W, H);
  const full = b.x === 0 && b.y === 0 && b.w === W && b.h === H;
  const pipeline = needsPipeline(item);
  if (!pipeline && full && (mime === 'image/png' || mime === 'image/jpeg')) {
    return { href: `data:${mime};base64,${toBase64(rt.bytes)}`, x: 0, y: 0, w: W, h: H };
  }
  if (rt.meta.kind === 'stack' && !item.channels) return null;
  const src: OffscreenCanvas | ImageBitmap = pipeline ? toCanvas(renderPixels(item, 1)) : rt.bitmap!;
  const c = new OffscreenCanvas(b.w, b.h);
  c.getContext('2d')!.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return { href: await canvasToDataUri(c), ...b };
}

// ---------- single-channel intensities (channel grids from separate files) ----------

/** Raw intensities of a file: a TIFF's first channel (middle slice), or a picture's brightest of R, G, B. */
export function intensityOf(id: string): { data: Uint16Array | Uint8Array; w: number; h: number; maxValue: number } | null {
  const rt = store.get(id);
  if (!rt) return null;
  const { width: w, height: h } = rt.meta;
  if (rt.meta.kind === 'stack' && rt.planes && rt.meta.stack) {
    const s = rt.meta.stack;
    const p = planeIndex(s, 0, Math.floor(s.slices / 2), 0) * w * h;
    return { data: rt.planes.subarray(p, p + w * h), w, h, maxValue: s.bits === 8 ? 255 : s.bits >= 16 ? 65535 : (1 << s.bits) - 1 };
  }
  if (!rt.bitmap) return null;
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(rt.bitmap, 0, 0);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return { data: out, w, h, maxValue: 255 };
}

/** Low and high percentiles (fractions) of intensities. */
export function percentiles(data: Uint16Array | Uint8Array, lo: number, hi: number): [number, number] {
  const hist = new Uint32Array(65536);
  const stride = Math.max(1, Math.floor(data.length / 2_000_000));
  let n = 0;
  for (let i = 0; i < data.length; i += stride, n++) hist[data[i]]++;
  const pick = (q: number) => {
    let acc = 0;
    for (let v = 0; v < hist.length; v++) if ((acc += hist[v]) >= q * n) return v;
    return 65535;
  };
  return [pick(lo), pick(hi)];
}

/** PNG of single-channel files merged in colour (additive), each scaled by its display range. */
export async function mergePng(sources: { id: string; color: [number, number, number]; min: number; max: number }[]): Promise<Uint8Array | null> {
  const chans = sources.map((s) => ({ ...s, px: intensityOf(s.id) }));
  const first = chans[0]?.px;
  if (!first || chans.some((c) => !c.px || c.px.w !== first.w || c.px.h !== first.h)) return null;
  const { w, h } = first;
  const acc = new Float32Array(w * h * 3);
  for (const c of chans) {
    const k = 1 / Math.max(1, c.max - c.min);
    const d = c.px!.data;
    const [r, g, b] = c.color;
    for (let i = 0; i < d.length; i++) {
      const v = Math.min(1, Math.max(0, (d[i] - c.min) * k));
      if (!v) continue;
      acc[i * 3] += v * r;
      acc[i * 3 + 1] += v * g;
      acc[i * 3 + 2] += v * b;
    }
  }
  const img = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = Math.min(255, acc[i * 3]);
    img.data[i * 4 + 1] = Math.min(255, acc[i * 3 + 1]);
    img.data[i * 4 + 2] = Math.min(255, acc[i * 3 + 2]);
    img.data[i * 4 + 3] = 255;
  }
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(img, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

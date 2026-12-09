// Loads the Rust/WASM engine on the main thread (TIFF decoding, channel
// compositing) and drives a Web Worker that does the heavy exports, so the UI
// never freezes while a 1200-dpi TIFF is being written.

import init, { autoLevels, autoRange, composite, decodeTiff, iccInfo, processImage, trimBounds, version, whiteBalanceGains } from '../pkg/pubfig_engine.js';

let ready: Promise<void> | null = null;
export function loadEngine(): Promise<void> {
  ready ??= init().then(() => undefined);
  return ready;
}
export { autoLevels, autoRange, composite, decodeTiff, iccInfo, processImage, trimBounds, version, whiteBalanceGains };

export const FONT_FAMILIES = ['Arimo', 'Tinos', 'Cousine'] as const;
const FONT_STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
/** Symbol fallback (kets, arrows, operators), SIL OFL, subset to the maths blocks. */
const MATH_FONT_URL = `${import.meta.env.BASE_URL}fonts/NotoSansMath-Regular.ttf`;
export const FONT_URLS = [
  ...FONT_FAMILIES.flatMap((f) => FONT_STYLES.map((s) => `${import.meta.env.BASE_URL}fonts/${f}-${s}.ttf`)),
  MATH_FONT_URL,
];

/** Register the bundled fonts with the browser (so on-screen = exported). */
export async function loadWebFonts(): Promise<void> {
  const css = FONT_FAMILIES.flatMap((f) =>
    FONT_STYLES.map((s) => {
      const weight = s.includes('Bold') ? 700 : 400;
      const style = s.includes('Italic') ? 'italic' : 'normal';
      return `@font-face{font-family:'${f}';src:url('${import.meta.env.BASE_URL}fonts/${f}-${s}.ttf') format('truetype');font-weight:${weight};font-style:${style};font-display:block}`;
    }),
  )
    .concat(`@font-face{font-family:'Noto Sans Math';src:url('${MATH_FONT_URL}') format('truetype');font-display:swap}`)
    .join('\n');
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
  await Promise.all(
    FONT_FAMILIES.flatMap((f) => [
      document.fonts.load(`10px '${f}'`),
      document.fonts.load(`bold 10px '${f}'`),
      document.fonts.load(`italic 10px '${f}'`),
    ]),
  );
}

// ---------- export worker ----------

export type ExportRequest =
  | { op: 'pdf'; pages: string[]; title: string; outlineText: boolean; pdfa: boolean; pdfx: boolean; outputCondition: string; date: number[] }
  | { op: 'cmyk'; icc: Uint8Array | null; intent: string }
  | { op: 'proof'; svg: string; dpi: number }
  | { op: 'raster'; svg: string; dpi: number; format: 'png' | 'tiff'; color: string; compression: string }
  | { op: 'outline'; svg: string }
  | { op: 'eps'; svg: string; title: string; dpi: number }
  | { op: 'size'; svg: string; dpi: number };

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent) => {
    const { id, ok, result, error } = ev.data;
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (ok) p.resolve(result);
    else p.reject(new Error(error));
  };
  worker.onerror = (ev) => {
    for (const p of pending.values()) p.reject(new Error(ev.message || 'export worker crashed'));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  worker.postMessage({ id: -1, op: 'init', fonts: FONT_URLS });
  for (const bytes of extraFonts) worker.postMessage({ id: -2, op: 'font', bytes });
  return worker;
}

/** Fonts downloaded at run time; replayed if the worker is restarted. */
const extraFonts: Uint8Array[] = [];
export function addExportFont(bytes: Uint8Array) {
  extraFonts.push(bytes);
  worker?.postMessage({ id: -2, op: 'font', bytes });
}

export function runExport<T = Uint8Array>(req: ExportRequest): Promise<T> {
  const w = getWorker();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    const transfer = 'icc' in req && req.icc ? [req.icc.buffer] : [];
    w.postMessage({ id, ...req }, transfer as Transferable[]);
  });
}

/** Start the worker early so the first export is fast. */
export function warmUpExporter() {
  getWorker();
}

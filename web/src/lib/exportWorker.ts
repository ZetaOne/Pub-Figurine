/// <reference lib="webworker" />
// Runs the WASM engine off the main thread for PDF / PNG / TIFF / SVG export.

import init, { Engine } from '../pkg/pubfig_engine.js';

let engine: Engine | null = null;
let ready: Promise<void> | null = null;

async function setup(fontUrls: string[]) {
  await init();
  const e = new Engine();
  for (const url of fontUrls) {
    const res = await fetch(url);
    if (res.ok) e.addFont(new Uint8Array(await res.arrayBuffer()));
  }
  e.setGenericFamilies('Arimo', 'Tinos', 'Cousine');
  engine = e;
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  if (msg.op === 'init') {
    ready = setup(msg.fonts);
    return;
  }
  if (msg.op === 'font') {
    await ready;
    engine?.addFont(msg.bytes);
    return;
  }
  try {
    await ready;
    if (!engine) throw new Error('engine not initialised');
    let result: unknown;
    switch (msg.op) {
      case 'pdf':
        result = engine.toPdf(msg.pages, msg.title, msg.outlineText, msg.pdfa, new Uint16Array(msg.date), msg.pdfx, msg.outputCondition);
        break;
      case 'cmyk':
        engine.setRenderingIntent(msg.intent);
        if (msg.icc) result = engine.setCmykProfile(msg.icc);
        else {
          engine.clearCmykProfile();
          result = '';
        }
        break;
      case 'proof': {
        // Render, convert to CMYK and back through the profile, return a PNG blob.
        const png = engine.toRaster(msg.svg, msg.dpi, 'png', 'rgb', 'none');
        const before = new Blob([png as BlobPart], { type: 'image/png' });
        const bmp = await createImageBitmap(before);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const ctx = c.getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
        img.data.set(engine.softProof(new Uint8Array(img.data.buffer)));
        ctx.putImageData(img, 0, 0);
        result = { before, after: await c.convertToBlob({ type: 'image/png' }) };
        break;
      }
      case 'raster':
        result = engine.toRaster(msg.svg, msg.dpi, msg.format, msg.color, msg.compression);
        break;
      case 'eps':
        result = engine.toEps(msg.svg, msg.title, msg.dpi);
        break;
      case 'outline':
        result = engine.outlineSvg(msg.svg);
        break;
      case 'size':
        result = engine.rasterSize(msg.svg, msg.dpi);
        break;
      default:
        throw new Error(`unknown op ${msg.op}`);
    }
    const transfer = result instanceof Uint8Array ? [result.buffer] : [];
    (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result }, transfer as Transferable[]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id: msg.id, ok: false, error: String((e as Error)?.message ?? e) });
  }
};

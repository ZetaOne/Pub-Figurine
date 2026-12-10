// Export orchestration: build self-contained page SVGs on the main thread, then
// hand them to the WASM worker for PDF / PNG / TIFF / outlined SVG.

import { zipSync, type Zippable } from 'fflate';
import { exportSource, type ImageSource } from './assets';
import { colour } from './colour.svelte';
import { runExport } from './engine';
import { bbox, computeLabels, readingOrder } from './layout';
import { MM_PER_IN, type ImageItem, type Page, type Project } from './model';
import { download, safeName } from './project';
import { provenance, provenanceCsv } from './legend';
import { labelPositions, renderItem, renderPage } from './render';
import { buildPptx, isNative, labelBox, picture, pictureBox, shape, textItem, type Slide } from './pptx';
import { ensureMath } from './mathState.svelte';

export type ExportFormat = 'pdf' | 'png' | 'tiff' | 'svg' | 'svg-outlined' | 'eps' | 'pptx';

export interface ExportOptions {
  format: ExportFormat;
  pages: 'current' | 'all';
  dpi: number;
  color: 'rgb' | 'rgba' | 'cmyk' | 'gray';
  compression: 'none' | 'lzw' | 'deflate' | 'packbits';
  outlineText: boolean;
  pdfa: boolean;
  /** PDF/X-4 with the CMYK output intent from Colour settings */
  pdfx: boolean;
}

export const defaultExportOptions = (): ExportOptions => ({
  format: 'pdf',
  pages: 'current',
  dpi: 600,
  color: 'rgb',
  compression: 'lzw',
  outlineText: false,
  pdfa: false,
  pdfx: false,
});

export async function exportSvgFor(page: Page, project: Project): Promise<string> {
  await ensureMath(page.items);
  const sources = new Map<string, ImageSource | null>();
  for (const it of page.items) if (it.type === 'image') sources.set(it.id, await exportSource(it, project.style.fontFamily));
  return renderPage(page, project, { mode: 'export', source: (it: ImageItem) => sources.get(it.id) ?? null });
}

export function pixelSize(page: Page, dpi: number): [number, number] {
  return [Math.round((page.widthMm / 25.4) * dpi), Math.round((page.heightMm / 25.4) * dpi)];
}

/** usvg writes the root size in px; restore physical mm units (with a matching viewBox). */
export function withMmSize(svg: string, page: Page): string {
  return svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const w = attrs.match(/\bwidth="([\d.]+)"/)?.[1];
    const h = attrs.match(/\bheight="([\d.]+)"/)?.[1];
    if (!w || !h) return `<svg${attrs}>`;
    let a = attrs.replace(/\bwidth="[^"]*"/, `width="${+page.widthMm.toFixed(3)}mm"`).replace(/\bheight="[^"]*"/, `height="${+page.heightMm.toFixed(3)}mm"`);
    if (!/\bviewBox=/.test(a)) a += ` viewBox="0 0 ${w} ${h}"`;
    return `<svg${a}>`;
  });
}

const MIME: Record<ExportFormat, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
  'svg-outlined': 'image/svg+xml',
  eps: 'application/postscript',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const EXT: Record<ExportFormat, string> = { pdf: 'pdf', png: 'png', tiff: 'tif', svg: 'svg', 'svg-outlined': 'svg', eps: 'eps', pptx: 'pptx' };

export async function runExportJob(project: Project, pageIndex: number, o: ExportOptions, progress: (msg: string) => void): Promise<void> {
  const pages = o.pages === 'all' ? project.pages : [project.pages[pageIndex]];
  const base = safeName(project.name);
  progress('Preparing images…');
  const svgs: string[] = [];
  for (const p of pages) svgs.push(await exportSvgFor(p, project));

  if (o.format === 'pptx') {
    const data = await exportPptx(project, pages, Math.min(o.dpi, 600), progress);
    download(data, `${base}.pptx`, MIME.pptx);
    return;
  }

  if (o.format === 'pdf') {
    progress('Writing PDF (WebAssembly)…');
    const d = new Date();
    const date = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
    if (o.pdfx) {
      progress('Loading colour profile…');
      await colour.apply();
    }
    const pdf = await runExport({
      op: 'pdf',
      pages: svgs,
      title: project.name,
      outlineText: o.outlineText,
      pdfa: o.pdfa && !o.pdfx,
      pdfx: o.pdfx,
      outputCondition: colour.condition,
      date,
    });
    download(pdf, `${base}.pdf`, MIME.pdf);
    return;
  }

  const outputs: { name: string; data: Uint8Array | string }[] = [];
  for (let i = 0; i < pages.length; i++) {
    const name = pages.length > 1 ? `${base}-${safeName(pages[i].name)}.${EXT[o.format]}` : `${base}.${EXT[o.format]}`;
    progress(`Rendering ${pages[i].name} (${i + 1}/${pages.length})…`);
    if (o.format === 'svg') outputs.push({ name, data: svgs[i] });
    else if (o.format === 'svg-outlined') {
      const out = await runExport<string>({ op: 'outline', svg: svgs[i] });
      outputs.push({ name, data: withMmSize(out, pages[i]) });
    } else if (o.format === 'eps') {
      outputs.push({ name, data: await runExport<Uint8Array>({ op: 'eps', svg: svgs[i], title: `${project.name} — ${pages[i].name}`, dpi: Math.min(1200, o.dpi) }) });
    }
    else {
      const color = o.format === 'png' && o.color === 'cmyk' ? 'rgb' : o.color;
      if (color === 'cmyk') await colour.apply();
      const data = await runExport({ op: 'raster', svg: svgs[i], dpi: o.dpi, format: o.format, color, compression: o.compression });
      outputs.push({ name, data });
    }
  }
  if (outputs.length === 1) {
    download(outputs[0].data, outputs[0].name, MIME[o.format]);
  } else {
    const z: Zippable = {};
    for (const f of outputs) z[f.name] = typeof f.data === 'string' ? new TextEncoder().encode(f.data) : [f.data, { level: 0 }];
    download(zipSync(z), `${base}-${o.format}.zip`, 'application/zip');
  }
}

/** Render a page through the CMYK profile and back, for an on-screen proof. */
export async function softProof(page: Page, project: Project, dpi = 110): Promise<{ before: string; after: string }> {
  await colour.apply();
  const svg = await exportSvgFor(page, project);
  const r = await runExport<{ before: Blob; after: Blob }>({ op: 'proof', svg, dpi });
  return { before: URL.createObjectURL(r.before), after: URL.createObjectURL(r.after) };
}

/** Copy the page to the clipboard as a 300 dpi PNG (the ClipboardItem gets a promise, so the user gesture is kept). */
export async function copyPageImage(project: Project, pageIndex: number, dpi = 300): Promise<void> {
  const page = project.pages[pageIndex];
  const png = (async () => {
    const svg = await exportSvgFor(page, project);
    const data = await runExport<Uint8Array>({ op: 'raster', svg, dpi, format: 'png', color: 'rgb', compression: 'deflate' });
    return new Blob([data as BlobPart], { type: 'image/png' });
  })();
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot copy images to the clipboard — export a PNG instead.');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

/**
 * Panel sizes for plotting scripts: save each plot at exactly its final size
 * (e.g. matplotlib figsize = (w_in, h_in)) so text keeps its point size in the figure.
 */
export function layoutSpec(project: Project, pageIndex: number) {
  const page = project.pages[pageIndex];
  const labels = computeLabels(page, project.style.labelFormat);
  const r = (v: number, d = 3) => +v.toFixed(d);
  const panels = readingOrder(page.items.filter((i) => (i.type === 'image' || i.type === 'placeholder') && !i.hidden)).map((it) => ({
    label: labels.get(it.id) ?? null,
    x_mm: r(it.x),
    y_mm: r(it.y),
    w_mm: r(it.w),
    h_mm: r(it.h),
    w_in: r(it.w / MM_PER_IN, 4),
    h_in: r(it.h / MM_PER_IN, 4),
    px_at_300dpi: [Math.round((it.w / MM_PER_IN) * 300), Math.round((it.h / MM_PER_IN) * 300)],
    file: it.type === 'image' ? (it.link?.path ?? project.assets[it.assetId]?.name ?? null) : null,
  }));
  return {
    figure: page.name,
    page_mm: [r(page.widthMm), r(page.heightMm)],
    font: project.style.fontFamily,
    text_pt: project.style.textSizePt,
    panels,
    usage: 'matplotlib: fig = plt.figure(figsize=(p["w_in"], p["h_in"])); fig.savefig(p["file"] or f"{p[\'label\']}.svg"). R: ggsave(file, width = w_mm, height = h_mm, units = "mm").',
  };
}

export function downloadLayout(project: Project, pageIndex: number) {
  const spec = layoutSpec(project, pageIndex);
  download(JSON.stringify(spec, null, 2), `${safeName(project.name)}-panels.json`, 'application/json');
}

/** Per-panel record of files, hashes, crops and processing: CSV for reviewers, JSON for scripts. */
export function downloadProvenance(project: Project, format: 'csv' | 'json') {
  const rows = provenance(project);
  if (format === 'csv') download(provenanceCsv(rows), `${safeName(project.name)}-provenance.csv`, 'text/csv');
  else download(JSON.stringify({ figure: project.name, generated: new Date().toISOString(), generator: 'Pub-Figurine', panels: rows }, null, 2), `${safeName(project.name)}-provenance.json`, 'application/json');
}

// ---------- PowerPoint ----------

/** Measure what an SVG fragment really covers (tick labels, titles…), in mm. */
function measureFragment(body: string, page: Page): { x: number; y: number; w: number; h: number } | null {
  if (typeof document === 'undefined') return null;
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  host.setAttribute('viewBox', `0 0 ${page.widthMm} ${page.heightMm}`);
  host.setAttribute('style', 'position:fixed;left:-99999px;top:0;width:1000px;height:1000px;visibility:hidden');
  host.innerHTML = `<g>${body}</g>`;
  document.body.appendChild(host);
  try {
    const b = (host.firstElementChild as SVGGElement).getBBox();
    return b.width || b.height ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
  } catch {
    return null;
  } finally {
    host.remove();
  }
}

const union = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number } | null) => {
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

async function exportPptx(project: Project, pages: Page[], dpi: number, progress: (msg: string) => void): Promise<Uint8Array> {
  const media = new Map<string, Uint8Array>();
  const slides: Slide[] = [];
  let nImg = 0;
  for (const [pi, page] of pages.entries()) {
    progress(`Building slide ${pi + 1}/${pages.length}…`);
    await ensureMath(page.items);
    const opts = { mode: 'export' as const, source: (_: ImageItem) => null as ImageSource | null };
    const sources = new Map<string, ImageSource | null>();
    for (const it of page.items) if (it.type === 'image' && !it.hidden) sources.set(it.id, await exportSource(it, project.style.fontFamily));
    opts.source = (it: ImageItem) => sources.get(it.id) ?? null;
    const slide: Slide = { shapes: [], background: page.background && page.background !== '#ffffff' ? page.background : undefined, rels: new Map() };
    let id = 2;
    for (const it of page.items) {
      if (it.hidden || it.type === 'placeholder') continue;
      if (isNative(it)) {
        slide.shapes.push(it.type === 'text' ? textItem(id, it, project) : shape(id, it as never));
        id++;
        continue;
      }
      const body = renderItem(it, project, page, opts);
      if (!body) continue;
      let box = bbox(it);
      if (it.type !== 'image') box = union(box, measureFragment(body, page));
      box = pictureBox(it, box);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${box.w}mm" height="${box.h}mm" viewBox="${box.x} ${box.y} ${box.w} ${box.h}">${body}</svg>`;
      progress(`Slide ${pi + 1}: rendering ${it.type === 'image' ? project.assets[it.assetId]?.name ?? 'image' : it.type}…`);
      const png = await runExport({ op: 'raster', svg, dpi, format: 'png', color: 'rgba', compression: 'deflate' });
      const k = ++nImg;
      media.set(`image${k}.png`, png);
      const pngRel = `rId${slide.rels.size + 2}`;
      slide.rels.set(pngRel, `image${k}.png`);
      // Vector copy for everything that is not a photo/micrograph.
      const vector = it.type !== 'image' || project.assets[it.assetId]?.kind === 'svg';
      let svgRel: string | undefined;
      if (vector) {
        try {
          const outlined = await runExport<string>({ op: 'outline', svg });
          media.set(`image${k}.svg`, new TextEncoder().encode(outlined));
          svgRel = `rId${slide.rels.size + 2}`;
          slide.rels.set(svgRel, `image${k}.svg`);
        } catch (e) {
          console.warn('No SVG copy for', it.type, e);
        }
      }
      const name = it.type === 'image' ? project.assets[it.assetId]?.name ?? 'Image' : it.type === 'text' ? 'Equation' : it.type[0].toUpperCase() + it.type.slice(1);
      slide.shapes.push(picture(id, `${name} ${id}`, it.type === 'image' ? name : it.type === 'text' ? it.text : name, box, pngRel, svgRel));
      id++;
    }
    for (const l of labelPositions(page, project, 'export')) slide.shapes.push(labelBox(id++, l, project));
    slides.push(slide);
  }
  progress('Writing PowerPoint file…');
  return buildPptx(slides, media, pages[0], project.name);
}

// Export orchestration: build self-contained page SVGs on the main thread, then
// hand them to the WASM worker for PDF / PNG / TIFF / outlined SVG.

import { zipSync, type Zippable } from 'fflate';
import { exportSource, type ImageSource } from './assets';
import { colour } from './colour.svelte';
import { runExport } from './engine';
import type { ImageItem, Page, Project } from './model';
import { download, safeName } from './project';
import { renderPage } from './render';

export type ExportFormat = 'pdf' | 'png' | 'tiff' | 'svg' | 'svg-outlined';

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
  const sources = new Map<string, ImageSource | null>();
  for (const it of page.items) if (it.type === 'image') sources.set(it.id, await exportSource(it));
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
};
const EXT: Record<ExportFormat, string> = { pdf: 'pdf', png: 'png', tiff: 'tif', svg: 'svg', 'svg-outlined': 'svg' };

export async function runExportJob(project: Project, pageIndex: number, o: ExportOptions, progress: (msg: string) => void): Promise<void> {
  const pages = o.pages === 'all' ? project.pages : [project.pages[pageIndex]];
  const base = safeName(project.name);
  progress('Preparing images…');
  const svgs: string[] = [];
  for (const p of pages) svgs.push(await exportSvgFor(p, project));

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

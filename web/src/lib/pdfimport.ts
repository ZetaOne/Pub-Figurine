// PDF pages → vector panels. The PDF interpreter (hayro, MIT/Apache) lives in
// its own WASM module that only downloads when a PDF is imported. Each page is
// turned into an SVG once, at import, and stored as an ordinary SVG asset, so
// projects reopen without it and export writes the page back out as vectors.

type PdfMod = typeof import('../pkg-pdf/pubfig_pdfin.js');
let mod: Promise<PdfMod> | null = null;
function load(): Promise<PdfMod> {
  mod ??= import('../pkg-pdf/pubfig_pdfin.js').then(async (m) => {
    await m.default();
    return m;
  });
  return mod;
}

export const PDF_MAX_PAGES = 30;

export interface PdfPage {
  bytes: Uint8Array;
  name: string;
  /** Natural page size in mm. */
  widthMm: number;
  heightMm: number;
}

/** Give the root explicit point units so the page keeps its printed size. */
export function sizeInPoints(svg: string): { svg: string; wPt: number; hPt: number } {
  const m = /<svg\b[^>]*>/.exec(svg);
  if (!m) throw new Error('not an SVG');
  const tag = m[0];
  const vb = /viewBox="([^"]+)"/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
  const wPt = vb && vb.length === 4 ? vb[2] : Number(/\bwidth="([\d.]+)"/.exec(tag)?.[1] ?? 0);
  const hPt = vb && vb.length === 4 ? vb[3] : Number(/\bheight="([\d.]+)"/.exec(tag)?.[1] ?? 0);
  if (!(wPt > 0 && hPt > 0)) throw new Error('page has no size');
  const fixed = tag
    .replace(/\swidth="[^"]*"/, '')
    .replace(/\sheight="[^"]*"/, '')
    .replace(/^<svg\b/, `<svg width="${wPt}pt" height="${hPt}pt"`);
  return { svg: svg.slice(0, m.index) + fixed + svg.slice(m.index + tag.length), wPt, hPt };
}

export const baseName = (name: string) => name.replace(/\.pdf$/i, '');

/** Convert pages of a PDF (all by default, at most PDF_MAX_PAGES) to SVG assets. */
export async function pdfPages(bytes: Uint8Array, name: string, only?: number[]): Promise<{ pages: PdfPage[]; total: number }> {
  const m = await load();
  let total: number;
  try {
    total = m.pageCount(bytes);
  } catch (e) {
    throw new Error(`${name}: ${String(e)}`);
  }
  const want = (only ?? [...Array(total).keys()]).filter((i) => i >= 0 && i < total).slice(0, PDF_MAX_PAGES);
  const enc = new TextEncoder();
  const pages: PdfPage[] = [];
  for (const i of want) {
    const { svg, wPt, hPt } = sizeInPoints(m.pageSvg(bytes, i));
    pages.push({
      bytes: enc.encode(svg),
      name: total > 1 ? `${baseName(name)} p${i + 1}.svg` : `${baseName(name)}.svg`,
      widthMm: (wPt * 25.4) / 72,
      heightMm: (hPt * 25.4) / 72,
    });
  }
  return { pages, total };
}

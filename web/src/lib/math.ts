// LaTeX maths in text items: TeX → SVG paths with MathJax (loaded on first use).
// The result is stored in the item, so pages render and export without MathJax.

import type { TextItem } from './model';

/** Typeset form of a text item: inner SVG (MathJax units, 1000 per em) and its viewBox. */
export interface MathRender {
  /** The TeX this was made from (stale when it differs from texOf(item)). */
  tex: string;
  svg: string;
  vb: [number, number, number, number];
}

/**
 * TeX for a text item. A line with `$…$` is text with inline maths; a line without is all maths.
 * Several lines become a one-column array aligned like the item.
 */
export function texOf(it: Pick<TextItem, 'text' | 'align' | 'bold'>): string {
  const lines = it.text.split('\n').map((l) => l.trim()).filter((l, i, a) => l || a.length === 1);
  const one = (l: string) => {
    const t = /(^|[^\\])\$/.test(l) ? `\\text{${escapeText(l)}}` : escapePercent(l);
    return it.bold ? `\\boldsymbol{${t}}` : t;
  };
  if (lines.length <= 1) return one(lines[0] ?? '');
  const col = it.align === 'start' ? 'l' : it.align === 'end' ? 'r' : 'c';
  return `\\begin{array}{${col}}${lines.map(one).join(' \\\\ ')}\\end{array}`;
}

/** `%` starts a TeX comment (silently dropping the rest of the line): make it a literal. */
const escapePercent = (s: string) => s.replace(/(^|[^\\])%/g, '$1\\%').replace(/(^|[^\\])%/g, '$1\\%');

/** Text with $…$ maths: `%`, `&` and `#` outside the maths are literal characters. */
function escapeText(l: string): string {
  return l
    .split(/(?<!\\)\$/)
    .map((part, i) => (i % 2 ? escapePercent(part) : part.replace(/(^|[^\\])([%&#])/g, '$1\\$2').replace(/(^|[^\\])([%&#])/g, '$1\\$2')))
    .join('$');
}

/** Size (mm) of typeset maths at a font size in mm. */
export const mathSize = (m: MathRender, fsMm: number) => ({ w: (m.vb[2] / 1000) * fsMm, h: (m.vb[3] / 1000) * fsMm });

/** SVG for typeset maths with its box's top-left at (x, y). */
export function mathSvg(m: MathRender, x: number, y: number, fsMm: number, color: string): string {
  const s = fsMm / 1000;
  const r = (v: number) => +v.toFixed(4);
  return `<g transform="translate(${r(x - m.vb[0] * s)} ${r(y - m.vb[1] * s)}) scale(${r(s)})">${m.svg.replaceAll('currentColor', color)}</g>`;
}

type Convert = (tex: string) => string;
let convert: Convert | null = null;
let loading: Promise<Convert> | null = null;

/** Load MathJax (once) and return the TeX → SVG converter. */
export function loadMath(): Promise<Convert> {
  if (convert) return Promise.resolve(convert);
  loading ??= (async () => {
    const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }] = await Promise.all([
      import('mathjax-full/js/mathjax.js'),
      import('mathjax-full/js/input/tex.js'),
      import('mathjax-full/js/output/svg.js'),
      import('mathjax-full/js/adaptors/liteAdaptor.js'),
      import('mathjax-full/js/handlers/html.js'),
      import('mathjax-full/js/input/tex/AllPackages.js'),
    ]);
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const packages = ['base', 'ams', 'newcommand', 'noundefined', 'boldsymbol', 'textmacros', 'mhchem', 'physics', 'cancel', 'braket', 'gensymb', 'color', 'mathtools', 'upgreek'];
    const doc = mathjax.document('', {
      InputJax: new TeX({ packages, formatError: (_j: unknown, e: Error) => { throw e; } }),
      OutputJax: new SVG({ fontCache: 'none' }),
    });
    convert = (tex: string) => adaptor.outerHTML(doc.convert(tex, { display: false }));
    return convert;
  })();
  return loading;
}

/** Split MathJax's <svg> into its viewBox and content. */
export function parseMathSvg(html: string, tex: string): MathRender {
  const vb = html.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);
  const inner = html.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, '');
  if (!vb || vb.length !== 4 || vb.some((v) => !isFinite(v))) throw new Error('MathJax returned no picture');
  return { tex, svg: inner.replace(/ data-[\w-]+="[^"]*"/g, '').replace(/<defs><\/defs>/g, ''), vb: vb as MathRender['vb'] };
}

/** Typeset a text item's maths; throws a readable TeX error. */
export async function typeset(it: TextItem): Promise<MathRender> {
  const tex = texOf(it);
  const c = await loadMath();
  try {
    return parseMathSvg(c(tex), tex);
  } catch (e) {
    throw new Error(`LaTeX: ${(e as Error).message ?? e}`);
  }
}

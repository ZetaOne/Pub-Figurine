// Imported SVG plots (matplotlib, R/ggplot2, Inkscape…): read their text sizes
// and swap their fonts for the figure font, so plots and labels match.

export interface SvgTextInfo {
  /** <text> elements (0 = text drawn as outlines, e.g. matplotlib's default svg.fonttype = 'path'). */
  texts: number;
  /** Font sizes in SVG user units (one per text run that sets a size). */
  sizes: number[];
  families: string[];
  /** SVG user units per source unit (the image's width units), to convert sizes to the page. */
  unitsPerSource: number;
}

const PT = 4 / 3;

function sizeToUser(v: string): number | null {
  const m = v.trim().match(/^([\d.]+)\s*(px|pt|em|%)?$/);
  if (!m) return null;
  const k = m[2] === 'pt' ? PT : m[2] === 'em' ? 16 : m[2] === '%' ? 0.16 : 1;
  return Number(m[1]) * k;
}

/** Text statistics of an SVG; `sourceWidth` is the asset's width in its own units. */
export function svgTextInfo(svg: string, sourceWidth: number): SvgTextInfo {
  const texts = (svg.match(/<text\b/g) ?? []).length;
  const sizes: number[] = [];
  const families = new Set<string>();
  for (const m of svg.matchAll(/font-size\s*[=:]\s*["']?([\d.]+\s*(?:px|pt|em|%)?)/g)) {
    const v = sizeToUser(m[1]);
    if (v) sizes.push(v);
  }
  for (const m of svg.matchAll(/\bfont\s*:\s*([^;"}]+)/g)) {
    const s = m[1].match(/([\d.]+(?:px|pt|em|%)?)(?:\/\S+)?\s+(.+)$/);
    if (!s) continue;
    const v = sizeToUser(s[1]);
    if (v) sizes.push(v);
    families.add(s[2].trim().replace(/['"]/g, ''));
  }
  for (const m of svg.matchAll(/font-family\s*[=:]\s*("([^"]*)"|'([^']*)'|([^;"}]+))/g)) families.add((m[2] ?? m[3] ?? m[4] ?? '').trim().replace(/['"]/g, ''));
  const vb = svg.match(/<svg\b[^>]*\bviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)/i);
  const unitsPerSource = vb && sourceWidth > 0 ? Number(vb[1]) / sourceWidth : 1;
  return { texts, sizes, families: [...families].filter(Boolean), unitsPerSource };
}

/** Replace every font family in the SVG (attributes, style attributes, CSS and `font:` shorthands). */
export function unifySvgFont(svg: string, familyCss: string): string {
  const fam = familyCss.replace(/"/g, "'");
  return svg
    .replace(/font-family\s*=\s*"[^"]*"/g, `font-family="${fam}"`)
    .replace(/font-family\s*=\s*'[^']*'/g, `font-family="${fam}"`)
    .replace(/font-family\s*:\s*[^;"}]+/g, `font-family: ${fam}`)
    .replace(/(\bfont\s*:\s*)([^;"}]+)/g, (all, pre: string, val: string) => {
      const s = val.match(/^(.*?[\d.]+(?:px|pt|em|%)?(?:\/\S+)?\s+)(.+)$/);
      return s ? `${pre}${s[1]}${fam}` : all;
    });
}

/** Smallest and largest text size as printed (pt), for a panel showing `cropW` source units across `panelWmm`. */
export function printedSizes(info: SvgTextInfo, cropW: number, panelWmm: number): { min: number; max: number } | null {
  if (!info.sizes.length || !(cropW > 0)) return null;
  const mmPerUser = panelWmm / cropW / info.unitsPerSource;
  const pts = info.sizes.map((s) => (s * mmPerUser * 72) / 25.4);
  return { min: Math.min(...pts), max: Math.max(...pts) };
}

// Poster mode: column posters and a "big takeaway" poster (one central
// sentence for passers-by, details at the sides), built from ordinary items
// tagged with a role, so a colour theme can restyle the whole poster.

import { encodeQr, qrPath, type Ecc } from './qr';
import { uid, type IconItem, type Item, type Page, type PlaceholderItem, type PosterRole, type PosterTheme, type ShapeItem, type TextItem } from './model';
import { measureText } from './render';
import { presetById } from './presets';

export const THEMES: PosterTheme[] = [
  { name: 'Navy and amber', background: '#ffffff', banner: '#1f3a5f', bannerText: '#ffffff', bannerSub: '#c9d6e8', box: '#f3f6fa', headingBar: '#e8a33d', headingText: '#1f2a3a', body: '#1f2933', takeaway: '#1f3a5f', takeawayText: '#ffffff' },
  { name: 'Forest', background: '#fbfbf7', banner: '#2f5d50', bannerText: '#ffffff', bannerSub: '#cfe3da', box: '#eef4f0', headingBar: '#2f5d50', headingText: '#ffffff', body: '#1d2b26', takeaway: '#2f5d50', takeawayText: '#ffffff' },
  { name: 'Crimson', background: '#ffffff', banner: '#8c1c2b', bannerText: '#ffffff', bannerSub: '#f1c9cf', box: '#f8f1f2', headingBar: '#8c1c2b', headingText: '#ffffff', body: '#2a1a1c', takeaway: '#8c1c2b', takeawayText: '#ffffff' },
  { name: 'Teal', background: '#f4f8f9', banner: '#0f6e7a', bannerText: '#ffffff', bannerSub: '#c3e4e8', box: '#ffffff', headingBar: '#d5ecef', headingText: '#0b4f58', body: '#16282b', takeaway: '#0f6e7a', takeawayText: '#ffffff' },
  { name: 'Colour-blind safe', background: '#ffffff', banner: '#0072b2', bannerText: '#ffffff', bannerSub: '#cfe6f5', box: '#f4f8fb', headingBar: '#e69f00', headingText: '#000000', body: '#111111', takeaway: '#0072b2', takeawayText: '#ffffff' },
  { name: 'Sunrise', background: '#fffdfa', banner: '#5b2a86', bannerText: '#ffffff', bannerSub: '#e2d3f0', box: '#faf5ff', headingBar: '#f28f3b', headingText: '#ffffff', body: '#2a1140', takeaway: '#f28f3b', takeawayText: '#2a1140' },
  { name: 'Charcoal (dark)', background: '#1e2126', banner: '#2b3038', bannerText: '#ffffff', bannerSub: '#aab2bf', box: '#272b31', headingBar: '#f2b134', headingText: '#1e2126', body: '#e6e8eb', takeaway: '#f2b134', takeawayText: '#1e2126' },
  { name: 'Print (greyscale)', background: '#ffffff', banner: '#000000', bannerText: '#ffffff', bannerSub: '#d9d9d9', box: '#ffffff', headingBar: '#e6e6e6', headingText: '#000000', body: '#000000', takeaway: '#000000', takeawayText: '#ffffff' },
];
export const THEME_KEYS = ['background', 'banner', 'bannerText', 'bannerSub', 'box', 'headingBar', 'headingText', 'body', 'takeaway', 'takeawayText'] as const;
export const THEME_LABELS: Record<(typeof THEME_KEYS)[number], string> = {
  background: 'Page', banner: 'Title banner', bannerText: 'Title', bannerSub: 'Authors & affiliations', box: 'Section boxes',
  headingBar: 'Heading bars', headingText: 'Headings', body: 'Body text', takeaway: 'Takeaway area', takeawayText: 'Takeaway text',
};

/** Recolour a page's poster parts (items with a role) with a theme. */
export function applyTheme(page: Page, t: PosterTheme) {
  page.background = t.background;
  page.theme = { ...t };
  const fill: Partial<Record<PosterRole, string>> = { banner: t.banner, box: t.box, 'heading-bar': t.headingBar, 'takeaway-bg': t.takeaway };
  const text: Partial<Record<PosterRole, string>> = { title: t.bannerText, authors: t.bannerSub, affil: t.bannerSub, heading: t.headingText, body: t.body, takeaway: t.takeawayText };
  for (const it of page.items) {
    if (!it.role) continue;
    if (it.role in fill && (it.type === 'rect' || it.type === 'ellipse')) it.fill = fill[it.role]!;
    if (it.role in text && it.type === 'text') it.color = text[it.role]!;
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
/** A theme as a small JSON file. */
export const themeFile = (t: PosterTheme) => JSON.stringify({ pubFigurineTheme: 1, ...t }, null, 2);
export function parseTheme(json: string): PosterTheme {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error('Not a theme file (not JSON).');
  }
  if (!o || typeof o !== 'object') throw new Error('Not a theme file.');
  const t = { name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : 'Imported theme' } as PosterTheme;
  for (const k of THEME_KEYS) {
    const v = o[k];
    if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`Theme colour “${k}” must be a #rrggbb colour.`);
    t[k] = v.toLowerCase();
  }
  return t;
}

/** A QR code icon item. */
export function qrItem(text: string, ecc: Ecc, x: number, y: number, size: number): IconItem {
  return { id: uid(), type: 'icon', name: 'QR code', paths: [qrPath(encodeQr(text, ecc))], color: '#000000', x, y, w: size, h: size, qr: { text, ecc } };
}

export type PosterLayout = 'columns' | 'takeaway';
export interface PosterOptions {
  layout: PosterLayout;
  presetId: string;
  columns: number;
  theme: PosterTheme;
  title: string;
  authors: string;
  affiliations: string;
  takeaway: string;
  qr: string;
  family: string;
}

const PT = 0.3528;

/** Text sizes for a poster of this width (A0 portrait = 841 mm). */
export function posterSizes(widthMm: number, heightMm: number) {
  const k = Math.min(widthMm, heightMm) / 841;
  const r = (v: number) => Math.round(v * k);
  return { title: r(88), authors: r(40), affil: r(30), heading: r(44), body: r(28), takeaway: r(96), small: r(24) };
}

export function buildPoster(o: PosterOptions): Page {
  const pr = presetById(o.presetId)!;
  const W = pr.widthMm, H = pr.heightMm;
  const S = posterSizes(W, H);
  const items: Item[] = [];
  const t = o.theme;
  const m = Math.round(Math.min(W, H) * 0.03);
  const gap = Math.round(m * 0.8);

  const rect = (x: number, y: number, w: number, h: number, role: PosterRole, fill: string): ShapeItem => {
    const r: ShapeItem = { id: uid(), type: 'rect', x, y, w, h, stroke: 'none', strokePt: 0, fill, dashed: false, role };
    items.push(r);
    return r;
  };
  const text = (s: string, x: number, y: number, sizePt: number, role: PosterRole, color: string, opt: { bold?: boolean; align?: TextItem['align']; italic?: boolean } = {}): TextItem => {
    // Never below the poster size's minimum font.
    sizePt = Math.max(sizePt, pr.minFontPt ?? 0);
    const it: TextItem = { id: uid(), type: 'text', text: s, x, y, w: 10, h: 3, sizePt, color, bold: !!opt.bold, italic: !!opt.italic, align: opt.align ?? 'start', vertical: false, role };
    const mm = measureText(it, o.family);
    it.w = mm.w;
    it.h = mm.h;
    if (it.align === 'middle') it.x = x - mm.w / 2;
    if (it.align === 'end') it.x = x - mm.w;
    items.push(it);
    return it;
  };
  /** Shrink a text (down to the minimum font) until it is at most `maxW` wide; centred ones stay centred. */
  const fit = (it: TextItem, maxW: number) => {
    if (it.w <= maxW) return it;
    const cx = it.x + it.w / 2;
    const width = (txt: string) => measureText({ ...it, text: txt }, o.family).w;
    const wrap = (txt: string) => {
      const lines: string[] = [];
      let line = '';
      for (const w of txt.split(' ')) {
        const next = line ? `${line} ${w}` : w;
        if (line && width(next) > maxW) {
          lines.push(line);
          line = w;
        } else line = next;
      }
      return [...lines, line].join('\n');
    };
    // Wrap first when the text would get much smaller; then shrink what is left.
    if (width(it.text) > maxW * 1.4) it.text = it.text.split('\n').map(wrap).join('\n');
    const w0 = width(it.text);
    if (w0 > maxW) it.sizePt = Math.max(pr.minFontPt ?? 0, Math.floor(it.sizePt * (maxW / w0)));
    // Still too wide at the minimum size: wrap at that size.
    if (width(it.text) > maxW) it.text = wrap(it.text.replace(/\n/g, ' '));
    const mm = measureText(it, o.family);
    it.w = mm.w;
    it.h = mm.h;
    if (it.align === 'middle') it.x = cx - mm.w / 2;
    return it;
  };
  const panel = (x: number, y: number, w: number, h: number, label = true): PlaceholderItem => {
    const p: PlaceholderItem = { id: uid(), type: 'placeholder', x, y, w, h, label: { enabled: label, text: '' } };
    items.push(p);
    return p;
  };
  /** A section: heading bar, a few lines of text and (optionally) a figure filling the rest. */
  const section = (x: number, y: number, w: number, h: number, heading: string, body: string, figure: boolean) => {
    const pad = Math.round(m * 0.5);
    rect(x, y, w, h, 'box', t.box);
    const hh = S.heading * PT * 1.9;
    rect(x, y, w, hh, 'heading-bar', t.headingBar);
    text(heading, x + pad, y + (hh - S.heading * PT * 1.15) / 2, S.heading, 'heading', t.headingText, { bold: true });
    const b = text(body, x + pad, y + hh + pad, S.body, 'body', t.body);
    if (figure) {
      const fy = b.y + b.h + pad;
      if (y + h - pad - fy > 20) panel(x + pad, fy, w - 2 * pad, y + h - pad - fy);
    }
  };
  const qrBlock = (x: number, y: number, size: number, caption: string, role: PosterRole, color: string) => {
    if (!o.qr.trim()) return 0;
    const q = qrItem(o.qr.trim(), 'M', x, y, size);
    // A white square behind keeps the code scannable on dark themes.
    items.push({ id: uid(), type: 'rect', x, y, w: size, h: size, stroke: 'none', strokePt: 0, fill: '#ffffff', dashed: false });
    items.push(q);
    text(caption, x + size / 2, y + size + 3, S.small, role, color, { align: 'middle' });
    return size + 3 + S.small * PT * 1.3;
  };

  if (o.layout === 'columns') {
    // Banner: logo – title, authors, affiliations – logo.
    const bh = Math.round(H * 0.12);
    rect(0, 0, W, bh, 'banner', t.banner);
    const logo = bh - 2 * m * 0.6;
    panel(m, (bh - logo) / 2, logo, logo, false);
    panel(W - m - logo, (bh - logo) / 2, logo, logo, false);
    const room = W - 2 * (m + logo + m);
    const ti = fit(text(o.title, W / 2, bh * 0.16, S.title, 'title', t.bannerText, { bold: true, align: 'middle' }), room);
    const au = fit(text(o.authors, W / 2, ti.y + ti.h + bh * 0.04, S.authors, 'authors', t.bannerSub, { align: 'middle' }), room);
    const af = fit(text(o.affiliations, W / 2, au.y + au.h + bh * 0.02, S.affil, 'affil', t.bannerSub, { align: 'middle', italic: true }), room);
    // A tall title block makes the banner taller.
    const banner = items.find((i) => i.role === 'banner')!;
    banner.h = Math.max(bh, af.y + af.h + bh * 0.12);
    // Columns of sections.
    const n = Math.max(2, Math.min(4, o.columns));
    const top = banner.h + m, bottom = H - m;
    const cw = (W - 2 * m - (n - 1) * gap) / n;
    const plan: [string, string, boolean, number][][] = [
      [['Introduction', 'Why this question matters, in two\nor three short sentences. Say what\nwas not known before.', false, 0.35], ['Methods', 'The approach in one line, then a\nschematic or workflow figure.', true, 0.65]],
      [['Results', 'The main finding, stated plainly.\nOne figure per claim.', true, 0.55], ['Results', 'The second finding, with\nthe key number and its n.', true, 0.45]],
      [['Results', 'A third finding or a control.', true, 0.5], ['Conclusions', '1. The first conclusion.\n2. The second conclusion.\n3. What comes next.', false, 0.5]],
      [['Outlook', 'Open questions and next\nexperiments.', true, 0.6], ['References', '1. Author A. et al. Journal (2025).\n2. Author B. et al. Journal (2024).', false, 0.4]],
    ];
    const cols = n === 2 ? [[...plan[0], plan[1][0]], [plan[1][1], ...plan[2]]] : n === 3 ? plan.slice(0, 3) : plan;
    cols.forEach((secs, c) => {
      const x = m + c * (cw + gap);
      const last = c === cols.length - 1;
      // Room for the QR code at the foot of the last column.
      const qrSize = last && o.qr.trim() ? Math.min(cw * 0.35, 120) : 0;
      const avail = bottom - top - (qrSize ? qrSize + S.small * PT * 1.3 + 3 + gap : 0) - (secs.length - 1) * gap;
      const total = secs.reduce((a, s) => a + s[3], 0);
      let y = top;
      for (const [hd, body, fig, wgt] of secs) {
        const h = (avail * wgt) / total;
        section(x, y, cw, h, hd, body, fig);
        y += h + gap;
      }
      if (qrSize) qrBlock(x + (cw - qrSize) / 2, y, qrSize, 'Paper, data and code', 'body', t.body);
    });
  } else {
    // Big takeaway: details left, the one sentence in the middle, extras right.
    const side = (W - 2 * m - 2 * gap) * 0.27;
    const mid = W - 2 * m - 2 * gap - 2 * side;
    const mx = m + side + gap;
    rect(mx, 0, mid, H, 'takeaway-bg', t.takeaway);
    const tk = text(o.takeaway, mx + mid / 2, H * 0.3, S.takeaway, 'takeaway', t.takeawayText, { bold: true, align: 'middle' });
    // Keep the sentence inside its column.
    if (tk.w > mid - 2 * m) {
      const k = (mid - 2 * m) / tk.w;
      tk.sizePt = Math.max(S.body, pr.minFontPt ?? 0, Math.floor(tk.sizePt * k));
      const mm = measureText(tk, o.family);
      tk.x = mx + mid / 2 - mm.w / 2;
      tk.w = mm.w;
      tk.h = mm.h;
    }
    panel(mx + m, tk.y + tk.h + m, mid - 2 * m, H * 0.3, false);
    const qs = Math.min(mid * 0.22, 130);
    if (o.qr.trim()) qrBlock(mx + (mid - qs) / 2, H - m - qs - S.small * PT * 1.3 - 3, qs, 'Scan for the paper', 'takeaway', t.takeawayText);
    // Left: title banner then sections.
    const banner = rect(m, m, side, 10, 'banner', t.banner);
    const pad = Math.round(m * 0.5);
    const titleSize = Math.round(S.title * 0.6);
    const ti = text(o.title, m + pad, m + pad, titleSize, 'title', t.bannerText, { bold: true });
    fit(ti, side - 2 * pad);
    const au = fit(text(o.authors, m + pad, ti.y + ti.h + pad * 0.6, Math.round(S.authors * 0.7), 'authors', t.bannerSub), side - 2 * pad);
    const af = fit(text(o.affiliations, m + pad, au.y + au.h + pad * 0.3, Math.round(S.affil * 0.7), 'affil', t.bannerSub, { italic: true }), side - 2 * pad);
    // The banner hugs its text.
    banner.h = af.y + af.h + pad - m;
    let y = m + banner.h + gap;
    const lh = H - m - y - 2 * gap;
    for (const [hd, body, fig, f] of [
      ['Introduction', 'The question, in two sentences.', false, 0.22],
      ['Methods', 'The approach, with a schematic.', true, 0.39],
      ['Results', 'The evidence behind the\ntakeaway.', true, 0.39],
    ] as const) {
      section(m, y, side, lh * f, hd, body, fig);
      y += lh * f + gap;
    }
    // Right: extra figures and references.
    const rx = mx + mid + gap;
    y = m;
    const rh = H - 2 * m - 2 * gap;
    for (const [hd, body, fig, f] of [
      ['More results', 'Supporting data and controls.', true, 0.42],
      ['More results', 'Statistics and replicates.', true, 0.36],
      ['References', '1. Author A. et al. (2025)\n2. Author B. et al. (2024)', false, 0.22],
    ] as const) {
      section(rx, y, side, rh * f, hd, body, fig);
      y += rh * f + gap;
    }
  }
  return { id: uid(), name: 'Poster', widthMm: W, heightMm: H, presetId: o.presetId, background: t.background, items, theme: { ...t } };
}

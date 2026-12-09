// Fonts: three bundled families (metric-compatible with Arial / Times /
// Courier) plus every Google Fonts family, fetched on first use from
// Fontsource's jsDelivr mirror as TTF (the export engine needs TrueType) and
// kept in the browser's Cache Storage. Only font files are downloaded — the
// figure itself never leaves the computer.

import { addExportFont } from './engine';
import type { Project } from './model';

export type FontCat = 's' | 'r' | 'd' | 'h' | 'm';
export const CAT_NAMES: Record<FontCat, string> = { s: 'Sans serif', r: 'Serif', d: 'Display', h: 'Handwriting', m: 'Monospace' };

export interface FontEntry {
  family: string;
  /** Fontsource id; empty for bundled fonts. */
  id: string;
  cat: FontCat;
  weights: number[];
  italic: boolean;
  subsets: string[];
  note?: string;
}

export const BUNDLED: FontEntry[] = [
  { family: 'Arimo', id: '', cat: 's', weights: [400, 700], italic: true, subsets: [], note: 'Arial / Helvetica metrics · built in' },
  { family: 'Tinos', id: '', cat: 'r', weights: [400, 700], italic: true, subsets: [], note: 'Times metrics · built in' },
  { family: 'Cousine', id: '', cat: 'm', weights: [400, 700], italic: true, subsets: [], note: 'Courier metrics · built in' },
];

/** Common choices for papers, books and slides, shown at the top of the picker. */
export const POPULAR = [
  'Inter',
  'Roboto',
  'Open Sans',
  'Lato',
  'Source Sans 3',
  'Noto Sans',
  'IBM Plex Sans',
  'Fira Sans',
  'Atkinson Hyperlegible',
  'Montserrat',
  'STIX Two Text',
  'Source Serif 4',
  'Noto Serif',
  'Libertinus Serif',
  'EB Garamond',
  'Merriweather',
  'Crimson Pro',
  'PT Serif',
  'JetBrains Mono',
  'Fira Code',
];

interface Catalog {
  ranges: Record<string, string>;
  fonts: FontEntry[];
  byFamily: Map<string, FontEntry>;
}

let catalogP: Promise<Catalog> | null = null;

/** The Google Fonts list (loaded once, ~150 KB). */
export function catalog(): Promise<Catalog> {
  catalogP ??= fetch(`${import.meta.env.BASE_URL}fonts/google-fonts.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`font list: HTTP ${r.status}`);
      return r.json();
    })
    .then((j: { ranges: Record<string, string>; fonts: [string, string, FontCat, number[], number, string[]][] }) => {
      const fonts = j.fonts.map(([family, id, cat, weights, italic, subsets]) => ({ family, id, cat, weights, italic: !!italic, subsets }));
      return { ranges: j.ranges, fonts, byFamily: new Map(fonts.map((f) => [f.family, f])) };
    })
    .catch((e) => {
      catalogP = null;
      throw e;
    });
  return catalogP;
}

const RECENT_KEY = 'pubfig.fonts.recent';

class FontState {
  /** Load state per family. */
  status = $state<Record<string, 'loading' | 'ready' | 'error'>>({ Arimo: 'ready', Tinos: 'ready', Cousine: 'ready' });
  recent = $state<string[]>(readRecent());
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 12) : [];
  } catch {
    return [];
  }
}

export const fonts = new FontState();

export function noteRecent(family: string) {
  fonts.recent = [family, ...fonts.recent.filter((f) => f !== family)].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(fonts.recent));
  } catch {
    /* private mode */
  }
}

/** Families a project uses (figure font first). */
export function usedFonts(p: Project): string[] {
  const s = new Set<string>([p.style.fontFamily]);
  for (const pg of p.pages) for (const it of pg.items) if (it.type === 'text' && it.fontFamily) s.add(it.fontFamily);
  return [...s];
}

const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts';
const CACHE = 'pubfig-fonts-v1';

async function fetchCached(url: string): Promise<ArrayBuffer | null> {
  const store = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await store?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) return null;
  await store?.put(url, res.clone()).catch(() => {});
  return res.arrayBuffer();
}

/** Upright regular/bold font files per family, for embedding in SVG previews (SVG images cannot see page fonts). */
const faceBytes = new Map<string, { buf: ArrayBuffer; weight: string }[]>();
const BUNDLED_FILES: Record<string, string> = { Arimo: 'Arimo', Tinos: 'Tinos', Cousine: 'Cousine' };

function b64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

const faceCssCache = new Map<string, Promise<string>>();
/** @font-face rules (data URLs) for `family`, regular and bold, for use inside an SVG image. */
export function embeddedFaceCss(family: string): Promise<string> {
  let p = faceCssCache.get(family);
  if (p) return p;
  p = (async () => {
    let faces = faceBytes.get(family);
    if (!faces && BUNDLED_FILES[family]) {
      faces = [];
      for (const [s, w] of [['Regular', '400'], ['Bold', '700']]) {
        const res = await fetch(`${import.meta.env.BASE_URL}fonts/${BUNDLED_FILES[family]}-${s}.ttf`);
        if (res.ok) faces.push({ buf: await res.arrayBuffer(), weight: w });
      }
    }
    const name = family.replace(/['"\\]/g, '');
    return (faces ?? []).map((f) => `@font-face{font-family:'${name}';font-weight:${f.weight};src:url(data:font/ttf;base64,${b64(f.buf)}) format('truetype')}`).join('');
  })();
  faceCssCache.set(family, p);
  return p;
}

const nearest = (ws: number[], target: number) => ws.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a), ws[0]);
const inflight = new Map<string, Promise<boolean>>();

/**
 * Make a family available to the on-screen preview and to the exporter.
 * Resolves false if it cannot be fetched (offline, unknown family).
 */
export function ensureFont(family: string): Promise<boolean> {
  if (fonts.status[family] === 'ready') return Promise.resolve(true);
  const running = inflight.get(family);
  if (running) return running;
  const job = (async () => {
    fonts.status[family] = 'loading';
    try {
      const cat = await catalog();
      const f = cat.byFamily.get(family);
      if (!f) throw new Error(`Unknown font “${family}”`);
      const regular = nearest(f.weights, 400);
      const bold = nearest(f.weights, 700);
      const variants: [number, string, string][] = [[regular, '400', 'normal']];
      if (bold !== regular) variants.push([bold, '700', 'normal']);
      if (f.italic) {
        variants.push([regular, '400', 'italic']);
        if (bold !== regular) variants.push([bold, '700', 'italic']);
      }
      const jobs = variants.flatMap(([w, css, style]) =>
        f.subsets.map(async (sub) => {
          const buf = await fetchCached(`${CDN}/${f.id}@latest/${sub}-${w}-${style}.ttf`);
          if (!buf) return 0;
          const face = new FontFace(family, buf, { weight: css, style, unicodeRange: cat.ranges[sub] });
          await face.load();
          document.fonts.add(face);
          addExportFont(new Uint8Array(buf));
          if (style === 'normal') {
            const list = faceBytes.get(family) ?? [];
            list.push({ buf, weight: css });
            faceBytes.set(family, list);
            faceCssCache.delete(family);
          }
          return 1;
        }),
      );
      const got = (await Promise.all(jobs)).reduce<number>((a, b) => a + b, 0);
      if (!got) throw new Error(`Could not download “${family}”`);
      fonts.status[family] = 'ready';
      return true;
    } catch (e) {
      console.warn(e);
      fonts.status[family] = 'error';
      return false;
    } finally {
      inflight.delete(family);
    }
  })();
  inflight.set(family, job);
  return job;
}

/** CSS family for a picker-row preview: a small Latin woff2, loaded once. */
const previewed = new Set<string>();
export function previewFamily(f: FontEntry): string {
  if (!f.id) return f.family;
  const name = `pfp-${f.id}`;
  if (!previewed.has(f.id)) {
    previewed.add(f.id);
    const sub = f.subsets.includes('latin') ? 'latin' : f.subsets[0];
    const w = nearest(f.weights, 400);
    const face = new FontFace(name, `url(${CDN}/${f.id}@latest/${sub}-${w}-normal.woff2)`);
    face.load().then((ff) => document.fonts.add(ff)).catch(() => {});
  }
  return name;
}

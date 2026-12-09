// Start-page templates: ready-made journal layouts. Each panel names a
// synthetic example image (web/public/samples, made by tools/make_samples.py)
// so the gallery shows realistic previews; a template opens either as empty
// panels or with the example images filled in.

import type { ImageSource } from './assets';
import {
  defaultScaleBar,
  newProject,
  uid,
  type ImageItem,
  type Item,
  type Page,
  type PlaceholderItem,
  type Project,
  type Rect,
  type TextItem,
} from './model';
import { measureText, renderPage } from './render';

export const SAMPLES: Record<string, { w: number; h: number; um?: number }> = {
  'fluo-dapi.jpg': { w: 640, h: 640, um: 0.108 },
  'fluo-actin.jpg': { w: 640, h: 640, um: 0.108 },
  'fluo-mito.jpg': { w: 640, h: 640, um: 0.108 },
  'fluo-merge.jpg': { w: 640, h: 640, um: 0.108 },
  'histology-he.jpg': { w: 720, h: 540, um: 0.5 },
  'western.png': { w: 720, h: 300 },
  'tem.jpg': { w: 600, h: 600, um: 0.004 },
  'neuron.jpg': { w: 720, h: 720, um: 0.2 },
  'plot-bars.svg': { w: 300, h: 240 },
  'plot-timecourse.svg': { w: 320, h: 240 },
  'plot-dose.svg': { w: 300, h: 240 },
  'plot-umap.svg': { w: 280, h: 260 },
};

export const sampleUrl = (name: string) => `${import.meta.env.BASE_URL}samples/${name}`;

interface TPanel {
  x: number;
  y: number;
  w: number;
  h: number;
  sample: string;
  /** Crop as fractions of the image [x, y, w, h]; default = centred cover crop. */
  crop?: [number, number, number, number];
  /** Show a scale bar of this length (µm) when filled with the example. */
  bar?: number;
  /** Index of the panel this one zooms into (draws a region box). */
  insetOf?: number;
  /** Panel label on/off (default on). */
  label?: boolean;
}

interface TText {
  text: string;
  x: number;
  y: number;
  size?: number;
  bold?: boolean;
  align?: 'start' | 'middle' | 'end';
  color?: string;
  vertical?: boolean;
}

export interface Template {
  id: string;
  name: string;
  blurb: string;
  tags: string[];
  presetId: string;
  widthMm: number;
  heightMm: number;
  panels: TPanel[];
  texts?: TText[];
  labelPosition?: 'outside' | 'inside';
}

const row = (n: number, x0: number, width: number, gap: number) => {
  const w = (width - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), w }));
};

const split = row(4, 1, 181, 2);
const three = row(3, 1, 181, 3);
const five = row(5, 1, 181, 1.5);

export const TEMPLATES: Template[] = [
  {
    id: 'channels',
    name: 'Channel split + merge',
    blurb: 'Separate fluorescence channels next to the merge, with a scale bar.',
    tags: ['Microscopy', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: 52,
    panels: [
      { ...split[0], y: 6.5, h: split[0].w, sample: 'fluo-dapi.jpg' },
      { ...split[1], y: 6.5, h: split[1].w, sample: 'fluo-actin.jpg' },
      { ...split[2], y: 6.5, h: split[2].w, sample: 'fluo-mito.jpg' },
      { ...split[3], y: 6.5, h: split[3].w, sample: 'fluo-merge.jpg', bar: 10 },
    ],
    texts: [
      { text: 'DAPI', x: split[0].x + split[0].w / 2, y: 2.2, align: 'middle' },
      { text: 'Phalloidin', x: split[1].x + split[1].w / 2, y: 2.2, align: 'middle' },
      { text: 'MitoTracker', x: split[2].x + split[2].w / 2, y: 2.2, align: 'middle' },
      { text: 'Merge', x: split[3].x + split[3].w / 2, y: 2.2, align: 'middle' },
    ],
  },
  {
    id: 'imaging-quant',
    name: 'Imaging + quantification',
    blurb: 'Representative images on top, statistics below — the classic results figure.',
    tags: ['Mixed', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: 110,
    panels: [
      { ...three[0], y: 5, h: 46, sample: 'fluo-merge.jpg', bar: 20 },
      { ...three[1], y: 5, h: 46, sample: 'fluo-merge.jpg', crop: [0.25, 0.3, 0.42, 0.33], insetOf: 0, bar: 5 },
      { ...three[2], y: 5, h: 46, sample: 'neuron.jpg', crop: [0.1, 0.15, 0.8, 0.64], bar: 20 },
      { ...three[0], y: 59, h: 46.6, sample: 'plot-bars.svg' },
      { ...three[1], y: 59, h: 46.6, sample: 'plot-timecourse.svg' },
      { ...three[2], y: 59, h: 46.6, sample: 'plot-dose.svg' },
    ],
  },
  {
    id: 'histology',
    name: 'Tissue overview + zooms',
    blurb: 'A large overview with two magnified regions marked on it.',
    tags: ['Histology', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: 86,
    panels: [
      { x: 1, y: 5, w: 106, h: 79.5, sample: 'histology-he.jpg', bar: 100 },
      { x: 111, y: 5, w: 71, h: 37.5, sample: 'histology-he.jpg', crop: [0.08, 0.1, 0.34, 0.24], insetOf: 0, bar: 25 },
      { x: 111, y: 47, w: 71, h: 37.5, sample: 'histology-he.jpg', crop: [0.55, 0.55, 0.34, 0.24], insetOf: 0, bar: 25 },
    ],
  },
  {
    id: 'western',
    name: 'Western blot + bars',
    blurb: 'Blot with lane and marker labels, quantified underneath.',
    tags: ['Biochemistry', 'Nature · single column'],
    presetId: 'nature-single',
    widthMm: 89,
    heightMm: 92,
    panels: [
      { x: 20, y: 11, w: 67, h: 27.9, sample: 'western.png', crop: [0, 0, 1, 1] },
      { x: 12, y: 44, w: 60, h: 48, sample: 'plot-bars.svg' },
    ],
    texts: [
      // Lane centres of the example blot: 8 lanes, groups of 3 / 3 / 2.
      ...(
        [
          ['Ctrl', 1],
          ['KO', 4],
          ['Rescue', 6.5],
        ] as const
      ).map(([t, lane]) => ({ text: t, x: 20 + (67 / 8.6) * (lane + 0.8), y: 5.8, align: 'middle' as const })),
      { text: 'Target', x: 18.5, y: 15, align: 'end' as const },
      { text: '52 kDa', x: 18.5, y: 18, align: 'end' as const, size: 5.5, color: '#555555' },
      { text: 'β-actin', x: 18.5, y: 31.5, align: 'end' as const },
      { text: '42 kDa', x: 18.5, y: 34.5, align: 'end' as const, size: 5.5, color: '#555555' },
    ],
  },
  {
    id: 'timelapse',
    name: 'Time-lapse strip',
    blurb: 'Five time points of the same field, with time stamps inside the panels.',
    tags: ['Live imaging', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: 41,
    labelPosition: 'outside',
    panels: five.map((c, i) => ({ ...c, y: 5, h: c.w, sample: 'neuron.jpg', crop: [0.12 + i * 0.05, 0.22 + i * 0.03, 0.45, 0.45] as [number, number, number, number], label: i === 0, bar: i === 4 ? 20 : undefined })),
    texts: five.map((c, i) => ({ text: `${i * 5} min`, x: c.x + 1.2, y: 6.3, color: '#ffffff', size: 6 })),
  },
  {
    id: 'em',
    name: 'Electron micrograph',
    blurb: 'TEM overview with two zoomed details — great for ultrastructure.',
    tags: ['EM', 'Nature · single column'],
    presetId: 'nature-single',
    widthMm: 89,
    heightMm: 60,
    panels: [
      { x: 1, y: 5, w: 54, h: 54, sample: 'tem.jpg', bar: 0.5 },
      { x: 58, y: 5, w: 30, h: 25.5, sample: 'tem.jpg', crop: [0.18, 0.08, 0.3, 0.25], insetOf: 0, bar: 0.2 },
      { x: 58, y: 33.5, w: 30, h: 25.5, sample: 'tem.jpg', crop: [0.55, 0.55, 0.3, 0.25], insetOf: 0, bar: 0.2 },
    ],
  },
  {
    id: 'data',
    name: 'Data panels',
    blurb: 'Three vector plots side by side — clustering, dose–response, kinetics.',
    tags: ['Plots', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: 56,
    panels: [
      { ...three[0], y: 5, h: 50, sample: 'plot-umap.svg' },
      { ...three[1], y: 5, h: 50, sample: 'plot-dose.svg' },
      { ...three[2], y: 5, h: 50, sample: 'plot-timecourse.svg' },
    ],
  },
  {
    id: 'slide',
    name: 'Talk slide',
    blurb: '16:9 slide with a title, a hero image and two supporting plots.',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: [
      { x: 14, y: 40, w: 140, h: 140, sample: 'fluo-merge.jpg', bar: 10, label: false },
      { x: 168, y: 40, w: 157, h: 66, sample: 'plot-timecourse.svg', label: false },
      { x: 168, y: 114, w: 80, h: 66, sample: 'plot-bars.svg', label: false },
      { x: 254, y: 114, w: 71, h: 66, sample: 'neuron.jpg', bar: 20, label: false },
    ],
    texts: [
      { text: 'Calcium signalling is enhanced in knockout cells', x: 14, y: 12, size: 26, bold: true },
      { text: 'Live imaging, n = 8 cells per condition', x: 14, y: 26, size: 16, color: '#555555' },
    ],
  },
];

function coverCrop(sw: number, sh: number, w: number, h: number): Rect {
  const a = sw / sh, t = w / h;
  if (t > a) {
    const ch = sw / t;
    return { x: 0, y: (sh - ch) / 2, w: sw, h: ch };
  }
  const cw = sh * t;
  return { x: (sw - cw) / 2, y: 0, w: cw, h: sh };
}

function textItem(t: TText, family: string): TextItem {
  const it: TextItem = {
    id: uid(),
    type: 'text',
    text: t.text,
    x: t.x,
    y: t.y,
    w: 10,
    h: 3,
    sizePt: t.size ?? 7,
    color: t.color ?? '#000000',
    bold: t.bold ?? false,
    italic: false,
    align: t.align ?? 'start',
    vertical: !!t.vertical,
  };
  const m = measureText(it, family);
  it.w = m.w;
  it.h = m.h;
  if (it.align === 'middle') it.x = t.x - m.w / 2;
  if (it.align === 'end') it.x = t.x - m.w;
  return it;
}

/**
 * Build a page for a template. `asset(sample)` returns the asset id to use
 * for a panel's example image, or null to leave an empty placeholder.
 */
export function buildPage(t: Template, family: string, asset: (sample: string) => string | null): Page {
  const items: Item[] = [];
  const ids: string[] = [];
  for (const p of t.panels) {
    const id = uid();
    ids.push(id);
    const aid = asset(p.sample);
    const label = { enabled: p.label ?? true, text: '' };
    if (!aid) {
      items.push({ id, type: 'placeholder', x: p.x, y: p.y, w: p.w, h: p.h, label } satisfies PlaceholderItem);
      continue;
    }
    const s = SAMPLES[p.sample];
    const crop = p.crop
      ? { x: p.crop[0] * s.w, y: p.crop[1] * s.h, w: p.crop[2] * s.w, h: p.crop[3] * s.h }
      : coverCrop(s.w, s.h, p.w, p.h);
    const img: ImageItem = {
      id,
      type: 'image',
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      assetId: aid,
      crop,
      label,
      scaleBar: { ...defaultScaleBar(), enabled: !!(p.bar && s.um), lengthUm: p.bar ?? 10 },
      umPerPx: s.um,
      insetBox: { show: true, color: '#ffffff', widthPt: 0.75 },
      border: { show: false, color: '#000000', widthPt: 0.5 },
      pixelated: false,
    };
    if (p.insetOf !== undefined) img.insetOf = ids[p.insetOf];
    items.push(img);
  }
  for (const tx of t.texts ?? []) items.push(textItem(tx, family));
  return { id: uid(), name: 'Figure 1', widthMm: t.widthMm, heightMm: t.heightMm, presetId: t.presetId, background: '#ffffff', items };
}

export function templateProject(t: Template, asset: (sample: string) => string | null): Project {
  const p = newProject(t.name);
  if (t.labelPosition) p.style.labelPosition = t.labelPosition;
  if (t.presetId === 'slide-169') {
    p.style.minFontPt = 14;
    p.style.labelSizePt = 18;
    p.style.textSizePt = 18;
  }
  p.pages = [buildPage(t, p.style.fontFamily, asset)];
  return p;
}

/** SVG preview of a template filled with its example images. */
export function templatePreview(t: Template): string {
  const p = templateProject(t, (s) => `sample:${s}`);
  // Scale bars on previews are tiny; keep them but drop font min checks etc.
  const source = (it: ImageItem): ImageSource | null => {
    const name = it.assetId.slice(7);
    const s = SAMPLES[name];
    return s ? { href: sampleUrl(name), x: 0, y: 0, w: s.w, h: s.h } : null;
  };
  return renderPage(p.pages[0], p, { mode: 'export', source });
}

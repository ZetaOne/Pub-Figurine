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
  type Style,
  type TextItem,
} from './model';
import { measureText, renderPage } from './render';
import { presetById } from './presets';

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
  // Physics / dynamical systems / computational neuroscience (tools/make_samples_physics.py)
  'ising-low.png': { w: 192, h: 192 },
  'ising-crit.png': { w: 192, h: 192 },
  'ising-high.png': { w: 192, h: 192 },
  'turing-1.jpg': { w: 192, h: 192 },
  'turing-2.jpg': { w: 192, h: 192 },
  'turing-3.jpg': { w: 192, h: 192 },
  'plot-magnetisation.svg': { w: 320, h: 250 },
  'plot-kymograph.svg': { w: 340, h: 250 },
  'plot-bifurcation.svg': { w: 340, h: 250 },
  'plot-arnold.svg': { w: 340, h: 230 },
  'plot-phase.svg': { w: 300, h: 250 },
  'plot-kuramoto.svg': { w: 300, h: 240 },
  'plot-avalanche.svg': { w: 300, h: 250 },
  'plot-raster.svg': { w: 340, h: 260 },
  'plot-trajectories.svg': { w: 300, h: 250 },
  'schematic-ei.svg': { w: 300, h: 220 },
  // Quantum mechanics (tools/make_samples_quantum.py)
  'orbital-3s.png': { w: 360, h: 360 },
  'orbital-2p.png': { w: 360, h: 360 },
  'orbital-3d.png': { w: 360, h: 360 },
  'orbital-4f.png': { w: 360, h: 360 },
  'plot-qho.svg': { w: 300, h: 260 },
  'plot-radial.svg': { w: 300, h: 250 },
  'plot-tunnel.svg': { w: 340, h: 250 },
  'plot-wigner.svg': { w: 320, h: 260 },
  'plot-density.svg': { w: 260, h: 250 },
  'plot-chevron.svg': { w: 330, h: 250 },
  'plot-rabi.svg': { w: 300, h: 240 },
  'plot-bands.svg': { w: 240, h: 250 },
  'plot-dos.svg': { w: 140, h: 250 },
  'plot-crossing.svg': { w: 300, h: 240 },
  // Neuroscience (tools/make_samples_neuro.py)
  'calcium-fov.jpg': { w: 512, h: 512, um: 0.8 },
  'calcium-rois.jpg': { w: 512, h: 512, um: 0.8 },
  'plot-dff-traces.svg': { w: 320, h: 275 },
  'plot-dff-heatmap.svg': { w: 320, h: 250 },
  'plot-odor-matrix.svg': { w: 260, h: 300 },
  'plot-decoding.svg': { w: 300, h: 240 },
  'plot-psth.svg': { w: 300, h: 260 },
  'plot-ephys.svg': { w: 340, h: 290 },
  'plot-fi.svg': { w: 300, h: 240 },
  'plot-waveforms.svg': { w: 320, h: 248 },
  'plot-acg.svg': { w: 320, h: 120 },
  'plot-place-traj.svg': { w: 260, h: 260 },
  'plot-ratemaps.svg': { w: 300, h: 300 },
  'plot-place-sorted.svg': { w: 300, h: 250 },
  'plot-tracks.svg': { w: 340, h: 220 },
  'schematic-olfaction.svg': { w: 340, h: 210 },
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
  /** Nearest-neighbour display (lattice / simulation images). */
  pixelated?: boolean;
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
  category: Category;
  tags: string[];
  presetId: string;
  widthMm: number;
  heightMm: number;
  panels: TPanel[];
  texts?: TText[];
  labelPosition?: 'outside' | 'inside';
  /** Page colour (default white). */
  background?: string;
  /** Filled rectangles drawn behind everything (slide banners, accent bars). */
  shapes?: { x: number; y: number; w: number; h: number; fill: string }[];
  /** Style overrides on top of the preset (e.g. plain "(a)" labels for physics). */
  style?: Partial<Pick<Style, 'labelBold' | 'labelSizePt' | 'labelFormat' | 'textSizePt'>>;
}

export const CATEGORIES = ['Biology', 'Physics & maths', 'Quantum', 'Neuroscience', 'Books & theses', 'Slides'] as const;
export type Category = (typeof CATEGORIES)[number];

const aspect = (sample: string) => SAMPLES[sample].w / SAMPLES[sample].h;

/**
 * Lay a row of panels out at one common height so that, side by side, they
 * exactly fill `width` — each keeps its image's aspect ratio (no axis cropped).
 */
function fitRow(
  samples: (string | (Omit<TPanel, 'x' | 'y' | 'w' | 'h'> & { sample: string }))[],
  y: number,
  width: number,
  x0 = 1,
  gap = 3,
): TPanel[] {
  const ps = samples.map((s) => (typeof s === 'string' ? { sample: s } : s));
  const h = (width - gap * (ps.length - 1)) / ps.reduce((a, p) => a + aspect(p.sample), 0);
  let x = x0;
  return ps.map((p) => {
    const w = h * aspect(p.sample);
    const out = { ...p, x, y, w, h };
    x += w + gap;
    return out;
  });
}
const bottom = (ps: TPanel[]) => Math.max(...ps.map((p) => p.y + p.h));
const plain = { labelBold: false } as const;

const row = (n: number, x0: number, width: number, gap: number) => {
  const w = (width - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), w }));
};

const split = row(4, 1, 181, 2);
const three = row(3, 1, 181, 3);
const five = row(5, 1, 181, 1.5);

// ---- physics, neuroscience and book layouts (rows sized by fitRow) ----
const dyn1 = fitRow(['plot-phase.svg', 'plot-bifurcation.svg'], 4, 176, 1, 4);
const dyn2 = fitRow(['plot-arnold.svg', 'plot-kymograph.svg'], bottom(dyn1) + 5, 176, 1, 4);
const isingRow = fitRow(
  [
    { sample: 'ising-low.png', pixelated: true },
    { sample: 'ising-crit.png', pixelated: true, label: false },
    { sample: 'ising-high.png', pixelated: true, label: false },
    'plot-magnetisation.svg',
  ],
  7,
  176,
);
const patRow = fitRow(
  [
    { sample: 'turing-1.jpg' },
    { sample: 'turing-2.jpg', label: false },
    { sample: 'turing-3.jpg', label: false },
    'plot-kymograph.svg',
  ],
  7,
  168,
);
const siamRow = fitRow(['plot-phase.svg', 'plot-bifurcation.svg'], 4, 128, 1, 4);
const net1 = fitRow(['schematic-ei.svg', 'plot-raster.svg', 'plot-trajectories.svg'], 5, 174);
const net2 = fitRow(['plot-phase.svg', 'plot-kuramoto.svg', 'plot-avalanche.svg'], bottom(net1) + 6, 174);
const bookRow = fitRow(['plot-phase.svg', 'plot-bifurcation.svg'], 4, 115, 1, 4);
const textbookRow = fitRow(['schematic-ei.svg', 'plot-raster.svg', 'plot-avalanche.svg'], 5, 138);
const thesis1 = fitRow([{ sample: 'fluo-merge.jpg', bar: 10 }, 'plot-bars.svg', 'plot-timecourse.svg'], 5, 148);
const thesis2 = fitRow(['plot-phase.svg', 'plot-raster.svg', 'plot-trajectories.svg'], bottom(thesis1) + 6, 148);
const slideR1 = fitRow([{ sample: 'plot-phase.svg', label: false }, { sample: 'plot-kuramoto.svg', label: false }], 44, 149, 176, 6);
const slideR2 = fitRow([{ sample: 'plot-avalanche.svg', label: false }, { sample: 'plot-magnetisation.svg', label: false }], bottom(slideR1) + 6, 149, 176, 6);
const orbRow = fitRow(
  ['orbital-3s.png', { sample: 'orbital-2p.png', label: false }, { sample: 'orbital-3d.png', label: false }, { sample: 'orbital-4f.png', label: false }, 'plot-radial.svg'],
  7,
  176,
);
const qubitRow = fitRow(['plot-chevron.svg', 'plot-rabi.svg', 'plot-density.svg'], 4, 176);
const bandRow = fitRow(['plot-bands.svg', { sample: 'plot-dos.svg', label: false }], 4, 84, 1, 0.5);
const qdynRow = fitRow(['plot-tunnel.svg', 'plot-qho.svg', 'plot-crossing.svg'], 4, 168);
const qbookRow = fitRow(['plot-qho.svg', 'plot-crossing.svg'], 4, 138, 1, 4);
const ca1 = fitRow([{ sample: 'calcium-fov.jpg', bar: 100 }, { sample: 'calcium-rois.jpg', bar: 100 }, 'plot-dff-traces.svg'], 5, 172);
const ca2 = fitRow(['plot-dff-heatmap.svg', 'plot-odor-matrix.svg', 'plot-decoding.svg'], bottom(ca1) + 6, 172);
const od1 = fitRow(['schematic-olfaction.svg', 'plot-psth.svg'], 5, 172);
const od2 = fitRow(['plot-odor-matrix.svg', 'plot-trajectories.svg', 'plot-decoding.svg'], bottom(od1) + 6, 172);
const ep1 = fitRow(['plot-ephys.svg'], 5, 114);
const ep2 = fitRow(['plot-fi.svg', 'plot-waveforms.svg'], bottom(ep1) + 6, 114);
const plRow = fitRow(['plot-place-traj.svg', 'plot-ratemaps.svg', 'plot-place-sorted.svg'], 5, 181);
const ssRow1 = fitRow(['plot-waveforms.svg'], 5, 83);
const ssRow2 = fitRow(['plot-acg.svg'], bottom(ssRow1) + 6, 83);
const navRow = fitRow(['plot-tracks.svg', 'plot-psth.svg', 'plot-decoding.svg'], 5, 174);
// slides (16:9 page 338.67 × 190.5 mm, 14 mm margins)
const sl3 = fitRow([{ sample: 'calcium-fov.jpg', bar: 100, label: false }, { sample: 'plot-dff-heatmap.svg', label: false }, { sample: 'plot-decoding.svg', label: false }], 40, 310.67, 14, 10);
const slG1 = fitRow([{ sample: 'plot-psth.svg', label: false }, { sample: 'plot-fi.svg', label: false }], 34, 170, 14, 6);
const slG2 = fitRow([{ sample: 'plot-ratemaps.svg', label: false }, { sample: 'plot-decoding.svg', label: false }], bottom(slG1) + 6, 170, 14, 6);
const NO_LABEL = { label: false } as const;
const PRL_K = 84 / 320; // plot-magnetisation px -> mm in the PRL template

export const TEMPLATES: Template[] = [
  {
    id: 'channels',
    name: 'Channel split + merge',
    blurb: 'Separate fluorescence channels next to the merge, with a scale bar.',
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Biology',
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
    category: 'Slides',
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
  {
    id: 'prl-inset',
    name: 'Letter: stacked plots with inset',
    blurb: 'Physical Review single column — order parameter with a lattice snapshot inset, scaling law below.',
    category: 'Physics & maths',
    tags: ['Statistical physics', 'APS · single column'],
    presetId: 'aps-1',
    widthMm: 86,
    heightMm: 146,
    style: plain,
    panels: [
      { x: 1, y: 4, w: 84, h: 84 / 1.28, sample: 'plot-magnetisation.svg' },
      { x: 1 + 232 * PRL_K, y: 4 + 85 * PRL_K, w: 66 * PRL_K, h: 66 * PRL_K, sample: 'ising-crit.png', label: false, pixelated: true },
      { x: 1, y: 74.6, w: 84, h: 70, sample: 'plot-avalanche.svg' },
    ],
  },
  {
    id: 'dynamics-2x2',
    name: 'Dynamical systems 2 × 2',
    blurb: 'Phase plane, bifurcation diagram, Arnold tongues and a space–time plot, each at its own aspect ratio.',
    category: 'Physics & maths',
    tags: ['Nonlinear dynamics', 'APS · double column'],
    presetId: 'aps-2',
    widthMm: 178,
    heightMm: bottom(dyn2) + 1,
    style: plain,
    panels: [...dyn1, ...dyn2],
  },
  {
    id: 'ising',
    name: 'Snapshots + order parameter',
    blurb: 'Lattice configurations below, at and above the critical point next to the phase transition curve.',
    category: 'Physics & maths',
    tags: ['Phase transitions', 'APS · double column'],
    presetId: 'aps-2',
    widthMm: 178,
    heightMm: bottom(isingRow) + 1,
    style: plain,
    panels: isingRow,
    texts: [
      { text: 'T < T_{c}', x: isingRow[0].x + isingRow[0].w / 2, y: 1.8, align: 'middle' },
      { text: 'T = T_{c}', x: isingRow[1].x + isingRow[1].w / 2, y: 1.8, align: 'middle' },
      { text: 'T > T_{c}', x: isingRow[2].x + isingRow[2].w / 2, y: 1.8, align: 'middle' },
    ],
  },
  {
    id: 'patterns',
    name: 'Pattern formation',
    blurb: 'Reaction–diffusion snapshots through time plus a space–time (kymograph) panel with colour bar.',
    category: 'Physics & maths',
    tags: ['Pattern formation', 'AIP Chaos · double column'],
    presetId: 'aip-2',
    widthMm: 170,
    heightMm: bottom(patRow) + 1,
    style: plain,
    panels: patRow,
    texts: [
      { text: 't = 600', x: patRow[0].x + patRow[0].w / 2, y: 1.8, align: 'middle' },
      { text: 't = 2500', x: patRow[1].x + patRow[1].w / 2, y: 1.8, align: 'middle' },
      { text: 't = 16000', x: patRow[2].x + patRow[2].w / 2, y: 1.8, align: 'middle' },
    ],
  },
  {
    id: 'siam',
    name: 'Phase plane + bifurcation',
    blurb: 'Two analysis panels at SIAM text width — vector field, nullclines and limit cycle beside a bifurcation diagram.',
    category: 'Physics & maths',
    tags: ['Applied maths', 'SIAM · text width'],
    presetId: 'siam',
    widthMm: 130,
    heightMm: bottom(siamRow) + 1,
    style: plain,
    panels: siamRow,
  },
  {
    id: 'qm-orbitals',
    name: 'Hydrogen orbitals',
    blurb: 'Probability densities of 3s, 2p, 3d and 4f states next to the radial distributions.',
    category: 'Quantum',
    tags: ['Atomic physics', 'APS · double column'],
    presetId: 'aps-2',
    widthMm: 178,
    heightMm: bottom(orbRow) + 1,
    style: plain,
    panels: orbRow,
    texts: (['3s', '2p_{z}', '3d_{z²}', '4f_{z³}'] as const).map((t, i) => ({ text: t, x: orbRow[i].x + orbRow[i].w / 2, y: 1.8, align: 'middle' as const })),
  },
  {
    id: 'qm-qubit',
    name: 'Qubit characterisation',
    blurb: 'Rabi chevron, damped Rabi oscillations with fit, and the reconstructed two-qubit density matrix.',
    category: 'Quantum',
    tags: ['Quantum information', 'APS · double column'],
    presetId: 'aps-2',
    widthMm: 178,
    heightMm: bottom(qubitRow) + 1,
    style: plain,
    panels: qubitRow,
  },
  {
    id: 'qm-wigner',
    name: 'Wigner function + tomography',
    blurb: 'Single-column quantum-optics figure: cat-state Wigner function above a density-matrix plot.',
    category: 'Quantum',
    tags: ['Quantum optics', 'APS · single column'],
    presetId: 'aps-1',
    widthMm: 86,
    heightMm: 4 + 84 / (320 / 260) + 5 + 70 / (260 / 250) + 1,
    style: plain,
    panels: [
      { x: 1, y: 4, w: 84, h: 84 / (320 / 260), sample: 'plot-wigner.svg' },
      { x: 8, y: 4 + 84 / (320 / 260) + 5, w: 70, h: 70 / (260 / 250), sample: 'plot-density.svg' },
    ],
  },
  {
    id: 'qm-bands',
    name: 'Band structure + DOS',
    blurb: 'Dispersion along high-symmetry lines with the density of states sharing its energy axis.',
    category: 'Quantum',
    tags: ['Condensed matter', 'APS · single column'],
    presetId: 'aps-1',
    widthMm: 86,
    heightMm: bottom(bandRow) + 1,
    style: plain,
    panels: bandRow,
  },
  {
    id: 'qm-dynamics',
    name: 'Quantum dynamics',
    blurb: 'Wave-packet tunnelling in space–time, oscillator eigenstates and an avoided crossing.',
    category: 'Quantum',
    tags: ['Quantum mechanics', 'AIP · double column'],
    presetId: 'aip-2',
    widthMm: 170,
    heightMm: bottom(qdynRow) + 1,
    style: plain,
    panels: qdynRow,
  },
  {
    id: 'qm-textbook',
    name: 'Textbook: oscillator & two-level system',
    blurb: 'A lecture-notes figure with eigenstates in the potential and an avoided crossing, captioned.',
    category: 'Books & theses',
    tags: ['Textbook', '7 × 10 in · 140 mm'],
    presetId: 'book-7x10',
    widthMm: 140,
    heightMm: bottom(qbookRow) + 13,
    style: plain,
    panels: qbookRow,
    texts: [
      {
        text: 'Figure 2.5  (a) The first six harmonic-oscillator eigenstates drawn at their energies\nE_{n} = (n + ½)ℏω. (b) Coupling g_{0} turns the crossing of two levels into an avoided crossing.',
        x: 1,
        y: bottom(qbookRow) + 3,
        size: 8,
      },
    ],
  },
  {
    id: 'calcium-imaging',
    name: 'Calcium imaging',
    blurb: 'Field of view with ROIs and ΔF/F traces, over a sorted population heatmap, odour tuning and decoding.',
    category: 'Neuroscience',
    tags: ['Two-photon imaging', 'Cell Press · full width'],
    presetId: 'cell-2',
    widthMm: 174,
    heightMm: bottom(ca2) + 1,
    panels: [...ca1, ...ca2],
  },
  {
    id: 'odor-coding',
    name: 'Odour coding',
    blurb: 'Circuit schematic and single-cell responses, then the population view: tuning matrix, trajectories, decoding.',
    category: 'Neuroscience',
    tags: ['Olfaction', 'Cell Press · full width'],
    presetId: 'cell-2',
    widthMm: 174,
    heightMm: bottom(od2) + 1,
    panels: [...od1, ...od2],
  },
  {
    id: 'ephys',
    name: 'Electrophysiology',
    blurb: 'Current-clamp traces with the step protocol, f–I curves by cell type and sorted unit waveforms.',
    category: 'Neuroscience',
    tags: ['Patch clamp', 'J. Neurosci. · 1.5 columns'],
    presetId: 'jneurosci-15',
    widthMm: 116,
    heightMm: bottom(ep2) + 1,
    panels: [...ep1, ...ep2],
  },
  {
    id: 'place-cells',
    name: 'Place cells',
    blurb: 'Trajectory with spikes, rate maps with peak rates, and the sorted population tiling a linear track.',
    category: 'Neuroscience',
    tags: ['Hippocampus', 'Nature · double column'],
    presetId: 'nature-double',
    widthMm: 183,
    heightMm: bottom(plRow) + 1,
    panels: plRow,
  },
  {
    id: 'spike-sorting',
    name: 'Spike sorting',
    blurb: 'Single-column unit quality figure: tetrode waveforms per channel with autocorrelograms below.',
    category: 'Neuroscience',
    tags: ['Extracellular', 'Cell Press · 1 column'],
    presetId: 'cell-1',
    widthMm: 85,
    heightMm: bottom(ssRow2) + 1,
    panels: [...ssRow1, ...ssRow2],
  },
  {
    id: 'navigation',
    name: 'Odour-guided navigation',
    blurb: 'Behavioural tracks in a plume next to neural responses and decoding — behaviour meets physiology.',
    category: 'Neuroscience',
    tags: ['Behaviour', 'J. Neurosci. · 2 columns'],
    presetId: 'jneurosci-2',
    widthMm: 176,
    heightMm: bottom(navRow) + 1,
    panels: navRow,
  },
  {
    id: 'network-model',
    name: 'Network model',
    blurb: 'Circuit schematic, spike raster and population trajectories over single-neuron and population analyses.',
    category: 'Neuroscience',
    tags: ['Computational', 'J. Neurosci. · 2 columns'],
    presetId: 'jneurosci-2',
    widthMm: 176,
    heightMm: bottom(net2) + 1,
    panels: [...net1, ...net2],
  },
  {
    id: 'book-wide',
    name: 'Book figure with caption',
    blurb: 'Two panels across a monograph text block with a numbered caption underneath.',
    category: 'Books & theses',
    tags: ['Monograph', 'Springer · 117 mm'],
    presetId: 'book-springer',
    widthMm: 117,
    heightMm: bottom(bookRow) + 16,
    style: plain,
    panels: bookRow,
    texts: [
      {
        text: 'Figure 3.2  (a) Phase plane of the FitzHugh–Nagumo model: both\nnullclines and the stable limit cycle. (b) Bifurcation diagram of the\nlogistic map; the dashed line marks the onset of chaos at r_{∞}.',
        x: 1,
        y: bottom(bookRow) + 3,
        size: 8,
      },
    ],
  },
  {
    id: 'book-margin',
    name: 'Margin figure',
    blurb: 'A small figure for the wide outer margin of a textbook, with its own short caption.',
    category: 'Books & theses',
    tags: ['Textbook', 'Margin · 50 mm'],
    presetId: 'book-margin',
    widthMm: 50,
    heightMm: 59,
    style: plain,
    panels: [{ x: 1, y: 1, w: 48, h: 38.4, sample: 'plot-kuramoto.svg', label: false }],
    texts: [{ text: 'Figure 1.4  Onset of\nsynchrony in the Kuramoto\nmodel: theory (line) and\nsimulation (dots).', x: 1, y: 42, size: 7 }],
  },
  {
    id: 'textbook',
    name: 'Textbook concept figure',
    blurb: 'Model → activity → statistics: three panels that walk a reader through one idea, with caption.',
    category: 'Books & theses',
    tags: ['Textbook', '7 × 10 in · 140 mm'],
    presetId: 'book-7x10',
    widthMm: 140,
    heightMm: bottom(textbookRow) + 13,
    style: plain,
    panels: textbookRow,
    texts: [
      {
        text: 'Figure 7.1  A balanced excitatory–inhibitory network (a) fires irregularly (b);\nnear the critical point its avalanche sizes follow a power law (c).',
        x: 1,
        y: bottom(textbookRow) + 3,
        size: 8,
      },
    ],
  },
  {
    id: 'thesis',
    name: 'Thesis chapter figure',
    blurb: 'Experiment on top, model below — a 2 × 3 summary figure at A4 thesis text width.',
    category: 'Books & theses',
    tags: ['Thesis', 'A4 · 150 mm'],
    presetId: 'thesis-a4',
    widthMm: 150,
    heightMm: bottom(thesis2) + 1,
    panels: [...thesis1, ...thesis2],
  },
  {
    id: 'slide-title',
    name: 'Title slide',
    blurb: 'Dark title slide with an accent bar, author line and a full-bleed image on the right.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    background: '#16193a',
    shapes: [{ x: 14, y: 56, w: 3, h: 46, fill: '#d0346b' }],
    panels: [{ x: 196, y: 0, w: 142.67, h: 190.5, sample: 'calcium-fov.jpg', ...NO_LABEL }],
    texts: [
      { text: 'Odour coding in the\nolfactory bulb', x: 24, y: 55, size: 36, bold: true, color: '#ffffff' },
      { text: 'Population dynamics across sniff cycles', x: 24, y: 89, size: 18, color: '#c8cbe0' },
      { text: 'A. Author · B. Author · C. Author', x: 24, y: 150, size: 16, color: '#ffffff' },
      { text: 'Institute of Neuroscience · Lab meeting, 2026', x: 24, y: 160, size: 14, color: '#9aa0c0' },
    ],
  },
  {
    id: 'slide-two-col',
    name: 'Result slide: image + plot',
    blurb: 'Headline, an image with scale bar beside its quantification, and a key-result banner.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    shapes: [{ x: 14, y: 163, w: 310.67, h: 16, fill: '#fdeef4' }],
    panels: [
      { x: 14, y: 36, w: 120, h: 120, sample: 'calcium-rois.jpg', bar: 100, ...NO_LABEL },
      { x: 150, y: 36, w: 120 * (320 / 275), h: 120, sample: 'plot-dff-traces.svg', ...NO_LABEL },
    ],
    texts: [
      { text: 'Mitral cells respond sparsely to odours', x: 14, y: 12, size: 28, bold: true },
      { text: 'Key result: each odour activates a distinct subset of cells', x: 20, y: 166.5, size: 16, bold: true, color: '#b42a5b' },
    ],
  },
  {
    id: 'slide-three',
    name: 'Three-step story',
    blurb: 'Headline over three equal-height panels, each with a short caption — data → analysis → result.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: sl3,
    texts: [
      { text: 'From images to odour identity', x: 14, y: 12, size: 28, bold: true },
      ...(['1 · Image the bulb', '2 · Extract responses', '3 · Decode the odour'] as const).map((t, i) => ({ text: t, x: sl3[i].x + sl3[i].w / 2, y: bottom(sl3) + 6, size: 16, bold: true, align: 'middle' as const })),
      ...(['GCaMP field of view, 410 µm', '120 neurons sorted by latency', 'Population beats single cells'] as const).map((t, i) => ({ text: t, x: sl3[i].x + sl3[i].w / 2, y: bottom(sl3) + 15, size: 14, color: '#555555', align: 'middle' as const })),
    ],
  },
  {
    id: 'slide-grid',
    name: 'Data grid + bullets',
    blurb: 'Four plots in a 2 × 2 grid with the take-home points listed beside them.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: [...slG1, ...slG2],
    texts: [
      { text: 'Summary of results', x: 14, y: 12, size: 28, bold: true },
      {
        text: '• Odour responses are fast\n   and sparse\n\n• Fast-spiking cells reach\n   higher rates\n\n• Place fields tile the arena\n\n• The population decodes\n   odour within 1 s',
        x: 198,
        y: 40,
        size: 18,
      },
    ],
  },
  {
    id: 'slide-key',
    name: 'Key number',
    blurb: 'One plot and one big number — for the single result the audience should remember.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    shapes: [{ x: 200, y: 44, w: 2.5, h: 96, fill: '#d0346b' }],
    panels: [{ x: 14, y: 36, w: 175, h: 140, sample: 'plot-decoding.svg', ...NO_LABEL }],
    texts: [
      { text: 'Decoding is fast', x: 14, y: 12, size: 28, bold: true },
      { text: '6.6×', x: 210, y: 44, size: 80, bold: true, color: '#d0346b' },
      { text: 'above chance at identifying\nthe odour within 1 s', x: 210, y: 82, size: 20 },
      { text: 'n = 120 neurons · 8 odours · 3 mice', x: 210, y: 128, size: 14, color: '#666666' },
    ],
  },
  {
    id: 'slide-methods',
    name: 'Methods overview',
    blurb: 'A large schematic with numbered steps — how the experiment works, in one slide.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: [{ x: 14, y: 40, w: 186, h: 186 * (210 / 340), sample: 'schematic-olfaction.svg', ...NO_LABEL }],
    texts: [
      { text: 'How we measured it', x: 14, y: 12, size: 28, bold: true },
      { text: '1   Present 8 odours in random order\n\n2   Image GCaMP in mitral cells\n\n3   Extract ROIs and ΔF/F\n\n4   Decode odour identity', x: 212, y: 48, size: 18 },
    ],
  },
  {
    id: 'slide-compare-43',
    name: 'Side-by-side comparison (4:3)',
    blurb: 'Two conditions next to each other with headers and a caption, on a 4:3 slide.',
    category: 'Slides',
    tags: ['Slides', '4:3'],
    presetId: 'slide-43',
    widthMm: 254,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: [
      { x: 14, y: 44, w: 108, h: 108, sample: 'histology-he.jpg', crop: [0.05, 0.05, 0.5, 0.667], bar: 50, ...NO_LABEL },
      { x: 132, y: 44, w: 108, h: 108, sample: 'histology-he.jpg', crop: [0.45, 0.3, 0.5, 0.667], bar: 50, ...NO_LABEL },
    ],
    texts: [
      { text: 'Control vs lesion', x: 14, y: 12, size: 28, bold: true },
      { text: 'Control', x: 68, y: 34, size: 18, bold: true, align: 'middle', color: '#2b4fc7' },
      { text: 'Lesion', x: 186, y: 34, size: 18, bold: true, align: 'middle', color: '#d0346b' },
      { text: 'H&E, same magnification · gland density is reduced after lesion', x: 127, y: 160, size: 14, align: 'middle', color: '#555555' },
    ],
  },
  {
    id: 'slide-physics',
    name: 'Physics talk slide',
    blurb: '16:9 slide: a large space–time plot with four supporting results.',
    category: 'Slides',
    tags: ['Slides', '16:9'],
    presetId: 'slide-169',
    widthMm: 338.67,
    heightMm: 190.5,
    labelPosition: 'inside',
    panels: [{ x: 14, y: 44, w: 150, h: 150 / 1.36, sample: 'plot-kymograph.svg', label: false }, ...slideR1, ...slideR2],
    texts: [
      { text: 'Defect turbulence in the complex Ginzburg–Landau equation', x: 14, y: 12, size: 26, bold: true },
      { text: 'Pseudo-spectral simulation, periodic domain L = 160', x: 14, y: 26, size: 16, color: '#555555' },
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
  const items: Item[] = (t.shapes ?? []).map((r) => ({
    id: uid(),
    type: 'rect' as const,
    ...r,
    stroke: 'none',
    strokePt: 0,
    dashed: false,
  }));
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
      pixelated: !!p.pixelated,
    };
    if (p.insetOf !== undefined) img.insetOf = ids[p.insetOf];
    items.push(img);
  }
  for (const tx of t.texts ?? []) items.push(textItem(tx, family));
  return { id: uid(), name: 'Figure 1', widthMm: t.widthMm, heightMm: t.heightMm, presetId: t.presetId, background: t.background ?? '#ffffff', items };
}

export function templateProject(t: Template, asset: (sample: string) => string | null): Project {
  const p = newProject(t.name);
  const pr = presetById(t.presetId);
  if (pr?.minFontPt) p.style.minFontPt = pr.minFontPt;
  if (pr?.labelFormat) p.style.labelFormat = pr.labelFormat;
  if (pr?.labelSizePt) p.style.labelSizePt = pr.labelSizePt;
  if (pr?.minDpi) p.style.minDpi = pr.minDpi;
  if (t.labelPosition) p.style.labelPosition = t.labelPosition;
  if (t.presetId.startsWith('slide')) {
    p.style.minFontPt = 14;
    p.style.labelSizePt = 18;
    p.style.textSizePt = 18;
  }
  Object.assign(p.style, t.style ?? {});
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

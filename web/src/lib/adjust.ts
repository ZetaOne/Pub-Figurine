// Non-destructive per-panel image operations (GIMP-style). The list is stored
// on the panel (`ImageItem.adjust`) and applied by the WASM engine, in order,
// to the original pixels — the asset bytes are never changed.

import type { AssetMeta } from './model';

export type AdjustOp = { op: string; [k: string]: unknown };

export interface Field {
  key: string;
  label: string;
  kind: 'range' | 'color' | 'bool';
  min?: number;
  max?: number;
  step?: number;
}

export interface OpSpec {
  op: string;
  label: string;
  group: 'Colour → transparency' | 'Adjust' | 'Filters' | 'Transform';
  /** Changes pixel values non-linearly — worth disclosing in a figure legend. */
  disclose: boolean;
  defaults: () => AdjustOp;
  fields: Field[];
  hint?: string;
}

const r = (key: string, label: string, min: number, max: number, step = 1): Field => ({ key, label, kind: 'range', min, max, step });

export const OPS: OpSpec[] = [
  {
    op: 'remove_color',
    label: 'Remove colour',
    group: 'Colour → transparency',
    disclose: false,
    defaults: () => ({ op: 'remove_color', color: [255, 255, 255], tolerance: 12, feather: 6 }),
    fields: [{ key: 'color', label: 'Colour', kind: 'color' }, r('tolerance', 'Tolerance', 0, 100), r('feather', 'Feather', 0, 50)],
    hint: 'Pixels close to the colour become transparent, e.g. a white background.',
  },
  {
    op: 'color_to_alpha',
    label: 'Colour to alpha',
    group: 'Colour → transparency',
    disclose: false,
    defaults: () => ({ op: 'color_to_alpha', color: [255, 255, 255], transparency: 0, opacity: 1 }),
    fields: [{ key: 'color', label: 'Colour', kind: 'color' }, r('transparency', 'Fully clear within', 0, 1, 0.01), r('opacity', 'Opaque beyond', 0.01, 1, 0.01)],
    hint: 'Removes a colour but keeps anti-aliased edges and blends (like GIMP’s Color to Alpha).',
  },
  {
    op: 'levels',
    label: 'Levels',
    group: 'Adjust',
    disclose: true,
    defaults: () => ({ op: 'levels', black: 0, white: 255, gamma: 1, out_black: 0, out_white: 255 }),
    fields: [r('black', 'Black', 0, 254), r('white', 'White', 1, 255), r('gamma', 'Gamma', 0.1, 5, 0.01), r('out_black', 'Out black', 0, 255), r('out_white', 'Out white', 0, 255)],
  },
  {
    op: 'curves',
    label: 'Curves',
    group: 'Adjust',
    disclose: true,
    defaults: () => ({ op: 'curves', points: [[0, 0], [64, 64], [192, 192], [255, 255]] }),
    fields: [],
    hint: 'Drag the points of the tone curve.',
  },
  {
    op: 'brightness_contrast',
    label: 'Brightness / contrast',
    group: 'Adjust',
    disclose: false,
    defaults: () => ({ op: 'brightness_contrast', brightness: 0, contrast: 0 }),
    fields: [r('brightness', 'Brightness', -100, 100), r('contrast', 'Contrast', -100, 100)],
  },
  {
    op: 'white_balance',
    label: 'White balance',
    group: 'Adjust',
    disclose: false,
    defaults: () => ({ op: 'white_balance', r: 1, g: 1, b: 1 }),
    fields: [r('r', 'Red gain', 0.2, 3, 0.01), r('g', 'Green gain', 0.2, 3, 0.01), r('b', 'Blue gain', 0.2, 3, 0.01)],
  },
  {
    op: 'saturation',
    label: 'Saturation',
    group: 'Adjust',
    disclose: false,
    defaults: () => ({ op: 'saturation', amount: 0 }),
    fields: [r('amount', 'Amount', -100, 100)],
  },
  { op: 'grayscale', label: 'Grayscale', group: 'Adjust', disclose: false, defaults: () => ({ op: 'grayscale' }), fields: [] },
  { op: 'invert', label: 'Invert', group: 'Adjust', disclose: false, defaults: () => ({ op: 'invert' }), fields: [] },
  {
    op: 'threshold',
    label: 'Threshold',
    group: 'Adjust',
    disclose: true,
    defaults: () => ({ op: 'threshold', level: 128 }),
    fields: [r('level', 'Level', 0, 255)],
  },
  {
    op: 'gaussian_blur',
    label: 'Gaussian blur',
    group: 'Filters',
    disclose: true,
    defaults: () => ({ op: 'gaussian_blur', sigma: 1 }),
    fields: [r('sigma', 'Sigma (px)', 0, 20, 0.1)],
  },
  {
    op: 'unsharp',
    label: 'Unsharp mask',
    group: 'Filters',
    disclose: true,
    defaults: () => ({ op: 'unsharp', sigma: 1.5, amount: 0.6, threshold: 0 }),
    fields: [r('sigma', 'Radius (px)', 0.3, 20, 0.1), r('amount', 'Amount', 0, 3, 0.05), r('threshold', 'Threshold', 0, 64)],
  },
  {
    op: 'median',
    label: 'Median (despeckle)',
    group: 'Filters',
    disclose: true,
    defaults: () => ({ op: 'median', radius: 1 }),
    fields: [r('radius', 'Radius (px)', 1, 10)],
  },
  { op: 'rotate', label: 'Rotate 90°', group: 'Transform', disclose: false, defaults: () => ({ op: 'rotate', turns: 1 }), fields: [r('turns', 'Quarter turns', 1, 3)] },
  {
    op: 'flip',
    label: 'Flip',
    group: 'Transform',
    disclose: false,
    defaults: () => ({ op: 'flip', horizontal: true }),
    fields: [{ key: 'horizontal', label: 'Horizontal', kind: 'bool' }],
  },
];

export const specFor = (op: string) => OPS.find((s) => s.op === op);

/** Pixel dimensions after the operations (quarter turns swap width and height). */
export function processedDims(meta: Pick<AssetMeta, 'width' | 'height' | 'kind'>, ops: AdjustOp[] | undefined): [number, number] {
  if (meta.kind === 'svg' || !ops?.length) return [meta.width, meta.height];
  const turns = ops.reduce((t, o) => (o.op === 'rotate' ? t + Number(o.turns ?? 0) : t), 0);
  return ((turns % 2) + 2) % 2 ? [meta.height, meta.width] : [meta.width, meta.height];
}

/** One-line provenance for the methods section, e.g. "Levels (0–200, γ 1.2); median r=1". */
export function describeOps(ops: AdjustOp[] | undefined): string {
  if (!ops?.length) return '';
  return ops
    .map((o) => {
      const s = specFor(o.op);
      if (!s) return o.op;
      const parts = s.fields.filter((f) => f.kind === 'range').map((f) => `${f.key}=${o[f.key]}`);
      return parts.length ? `${s.label} (${parts.join(', ')})` : s.label;
    })
    .join('; ');
}

export const needsDisclosure = (ops: AdjustOp[] | undefined) => !!ops?.some((o) => specFor(o.op)?.disclose);

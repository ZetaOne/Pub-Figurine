// Pub-Figurine document model. All geometry is in millimetres; font sizes in
// points. The project is plain JSON (assets are stored separately, keyed by the
// SHA-256 of their bytes), so it is deterministic, diffable and versioned.

import type { PlotEdits } from './plotsvg';
import type { ChartSpec } from './chart';
import type { AdjustOp } from './adjust';
import type { MathRender } from './math';

export const FORMAT = 'pub-figurine';
export const FORMAT_VERSION = 1;

export type Id = string;

export type LabelFormat = 'A' | 'a' | '(A)' | '(a)' | 'A.' | 'a.' | '1' | 'i' | 'I';

export interface Style {
  fontFamily: string;
  labelFormat: LabelFormat;
  labelSizePt: number;
  labelBold: boolean;
  /** 'outside' = in the gutter above-left of the panel; 'inside' = on the image. */
  labelPosition: 'outside' | 'inside';
  labelColor: string;
  labelInsideColor: string;
  labelOffsetMm: { x: number; y: number };
  textSizePt: number;
  /** Preflight thresholds (from the journal preset). */
  minFontPt: number;
  minDpi: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ScaleUnit = 'nm' | 'µm' | 'mm' | 'Å' | 'px';
export const UNIT_UM: Record<ScaleUnit, number> = { nm: 1e-3, 'µm': 1, mm: 1000, 'Å': 1e-4, px: 1 };

export interface ScaleBar {
  enabled: boolean;
  /** Bar length in micrometres (for unit 'px': in pixels). */
  lengthUm: number;
  /** Unit shown in the label; 'px' needs no calibration. Default µm. */
  unit?: ScaleUnit;
  /** Vertical bar (e.g. a z or intensity calibration on kymographs). */
  vertical?: boolean;
  /** Label below (or, for vertical bars, left of) the bar instead of above. */
  textBelow?: boolean;
  /** Box behind bar and label for legibility on busy images. */
  box?: { color: string; opacity: number };
  position: 'br' | 'bl' | 'tr' | 'tl';
  color: string;
  thicknessMm: number;
  marginMm: number;
  showText: boolean;
  /** Custom text; default "<length> µm". */
  text: string;
  fontPt: number;
}

export interface Channel {
  /** Index along the channel axis of the stack. */
  index: number;
  name: string;
  color: [number, number, number];
  min: number;
  max: number;
  gamma: number;
  enabled: boolean;
}

export interface ChannelState {
  channels: Channel[];
  z: number;
  t: number;
  invert: boolean;
  /** Project all Z slices (at the current T) instead of showing slice z. */
  zProject?: 'max' | 'mean';
}

interface Base {
  id: Id;
  x: number;
  y: number;
  w: number;
  h: number;
  locked?: boolean;
  /** Clockwise rotation in degrees about the item's centre. */
  rotation?: number;
  /** Hidden items are neither shown nor exported. */
  hidden?: boolean;
  /** Group ids, outermost first: items sharing a group are selected, moved and aligned as one. */
  groups?: string[];
  /** Older single-level form of `groups` (read, never written). */
  group?: string;
  /** Poster part (banner, title, heading…): poster themes recolour items by role. */
  role?: PosterRole;
}

export type PosterRole = 'banner' | 'title' | 'authors' | 'affil' | 'box' | 'heading-bar' | 'heading' | 'body' | 'takeaway-bg' | 'takeaway';

/** Poster colour theme: one colour per role (saved as a small .json file). */
export interface PosterTheme {
  name: string;
  background: string;
  banner: string;
  bannerText: string;
  bannerSub: string;
  box: string;
  headingBar: string;
  headingText: string;
  body: string;
  takeaway: string;
  takeawayText: string;
}

export interface ImageItem extends Base {
  type: 'image';
  assetId: string;
  /** Visible region in source units (pixels, or SVG user units). */
  crop: Rect;
  /** `block`: letter the panel together with its group's annotations (top-left of the whole block). */
  label: { enabled: boolean; text: string; block?: boolean };
  scaleBar: ScaleBar;
  /** Only for stack (TIFF) assets. */
  channels?: ChannelState;
  /** If set, this panel is a zoom inset of another image panel. */
  insetOf?: Id;
  /** Draw this inset's region as a box on its parent. */
  insetBox: { show: boolean; color: string; widthPt: number };
  border: { show: boolean; color: string; widthPt: number };
  pixelated: boolean;
  /** Override pixel size in µm/px (else taken from asset metadata). */
  umPerPx?: number;
  /** Non-destructive image operations, applied in order (see adjust.ts). */
  adjust?: AdjustOp[];
  /** Source file in the linked folder; the panel follows changes to it (see folder.svelte.ts). */
  link?: FileLink;
  /** A colour merge built from single-channel files of the linked folder (rebuilt when they change). */
  merge?: { sources: { path: string; link: FileLink; color: [number, number, number]; min: number; max: number }[] };
  /** SVG plots: draw their text in the figure font (see svgfont.ts). */
  plotFont?: boolean;
  /** SVG plots: changed texts and colours (see plotsvg.ts). */
  plotEdits?: PlotEdits;
  /** Charts made in the plot builder: the data and settings, to edit it again (see chart.ts). */
  chart?: ChartSpec;
  /** Colour map applied to the panel's intensity (see colormaps.ts). */
  lut?: { id: string; reverse?: boolean };
  /** Regions of interest drawn on the panel (see rois.ts). */
  rois?: Roi[];
  /** Show each ROI's name next to it. */
  roiNames?: boolean;
}

export type RoiKind = 'polygon' | 'freehand' | 'rect' | 'oval' | 'line' | 'polyline' | 'point';

export interface Roi {
  id: Id;
  kind: RoiKind;
  /** Source pixels; rect / oval: two opposite corners. */
  pts: [number, number][];
  name?: string;
  color: string;
  widthPt: number;
  /** Fill colour (drawn at 30 % opacity); unset = outline only. */
  fill?: string;
  dashed?: boolean;
}

/** A file in the linked folder, as last loaded: path relative to the folder root. */
export interface FileLink {
  path: string;
  size: number;
  modified: number;
}

export interface PlaceholderItem extends Base {
  type: 'placeholder';
  /** `block`: letter the panel together with its group's annotations (top-left of the whole block). */
  label: { enabled: boolean; text: string; block?: boolean };
}

export interface TextItem extends Base {
  type: 'text';
  text: string;
  sizePt: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'start' | 'middle' | 'end';
  /** Rotate by -90° (vertical axis-style label). */
  vertical: boolean;
  /** Own font; unset = the figure font. */
  fontFamily?: string;
  /** Typeset as LaTeX (lines with $…$ are text with inline maths). */
  latex?: boolean;
  /** The typeset maths (see math.ts), kept so pages render and export without MathJax. */
  math?: MathRender;
}

export interface ShapeItem extends Base {
  type: 'rect' | 'ellipse' | 'line' | 'arrow' | 'bracket';
  stroke: string;
  strokePt: number;
  fill: string; // 'none' allowed
  dashed: boolean;
  /** Arrow heads (arrows/lines): end defaults to 'filled' for arrows, 'none' for lines. */
  head?: ArrowHead;
  tail?: ArrowHead;
  /** Head size multiplier (1 = default). */
  headScale?: number;
  /** Bracket: text above the bar (e.g. ***, n.s., p = 0.003) and its size. */
  text?: string;
  fontPt?: number;
  /** Lines and arrows: ends attached to other items (start, end). */
  from?: Anchor;
  to?: Anchor;
}

/** A connector end attached to an item: a point on it as fractions of its box, or `auto` (where the line meets its outline). */
export interface Anchor {
  id: Id;
  fx: number;
  fy: number;
  auto?: boolean;
}

/** A colour scale: gradient bar with ticks, range and a title. */
export interface ColorbarItem extends Base {
  type: 'colorbar';
  cmap: string;
  reverse?: boolean;
  min: number;
  max: number;
  /** Title, e.g. "ΔF/F_{0}" or "Intensity (a.u.)". */
  label: string;
  vertical: boolean;
  /** Number of ticks (about; values are rounded); 0 = only min and max. */
  ticks: number;
  fontPt: number;
  color: string;
  /** Outline around the bar (0 = none). */
  outlinePt: number;
}

export type ArrowHead = 'none' | 'filled' | 'open' | 'stealth' | 'bar' | 'dot';

/** A vector icon from the bundled library (see icons.ts), drawn on a 48 × 48 grid, scaled to fit its box. */
export interface IconItem extends Base {
  type: 'icon';
  name: string;
  /** Path data; a leading "!" means the even-odd fill rule. */
  paths: string[];
  color: string;
  /** QR code: the encoded text and error-correction level (paths are regenerated from it). */
  qr?: { text: string; ecc: 'L' | 'M' | 'Q' | 'H' };
}

export type Item = ImageItem | PlaceholderItem | TextItem | ShapeItem | ColorbarItem | IconItem;
export type Labelled = ImageItem | PlaceholderItem;

export interface Page {
  id: Id;
  name: string;
  widthMm: number;
  heightMm: number;
  presetId: string;
  background: string;
  items: Item[];
  /** Folder path ('' = root) whose a.png, panel_b.svg… files fill this page's panels by letter. */
  folderFill?: string;
  /** Poster colour theme last applied to this page. */
  theme?: PosterTheme;
  /** Figure legend (Markdown-ish: **bold**, *italic*), for the manuscript, not drawn on the page. */
  legend?: string;
}

export interface StackInfo {
  planes: number;
  samples: number;
  bits: number;
  channels: number;
  slices: number;
  frames: number;
  /** Dimension order of planes, e.g. 'czt' (ImageJ) or 'zct'. */
  order: string;
  channelNames: string[];
  /** Z step in µm and frame interval in seconds, when the file records them. */
  zStepUm?: number;
  frameS?: number;
}

export interface AssetMeta {
  id: string;
  name: string;
  mime: string;
  kind: 'raster' | 'stack' | 'svg';
  width: number;
  height: number;
  bytes: number;
  umPerPx?: number;
  stack?: StackInfo;
}

export interface Project {
  format: typeof FORMAT;
  /** Stable id (for the recent-figures list). */
  id?: string;
  version: number;
  name: string;
  created: string;
  modified: string;
  style: Style;
  pages: Page[];
  assets: Record<string, AssetMeta>;
  /** Name of the linked local folder (the folder itself is remembered by the browser). */
  folder?: { name: string };
}

export const uid = (): Id => Math.random().toString(36).slice(2, 10);

export const PT_TO_MM = 25.4 / 72;
export const MM_PER_IN = 25.4;
/** Arimo / Arial cap height as a fraction of the em size. */
export const CAP_HEIGHT = 0.716;

export function defaultStyle(): Style {
  return {
    fontFamily: 'Arimo',
    labelFormat: 'a',
    labelSizePt: 8,
    labelBold: true,
    labelPosition: 'outside',
    labelColor: '#000000',
    labelInsideColor: '#ffffff',
    labelOffsetMm: { x: 0, y: 0 },
    textSizePt: 7,
    minFontPt: 5,
    minDpi: 300,
  };
}

export function defaultScaleBar(): ScaleBar {
  return {
    enabled: false,
    lengthUm: 10,
    position: 'br',
    color: '#ffffff',
    thicknessMm: 0.6,
    marginMm: 1.2,
    showText: true,
    text: '',
    fontPt: 6,
  };
}

export function newPage(widthMm = 183, heightMm = 120, presetId = 'nature-double'): Page {
  return { id: uid(), name: 'Figure 1', widthMm, heightMm, presetId, background: '#ffffff', items: [] };
}

export function newProject(name = 'Untitled figure'): Project {
  const now = new Date().toISOString();
  return {
    format: FORMAT,
    id: uid(),
    version: FORMAT_VERSION,
    name,
    created: now,
    modified: now,
    style: defaultStyle(),
    pages: [newPage()],
    assets: {},
  };
}

export function isLabelled(it: Item): it is Labelled {
  return it.type === 'image' || it.type === 'placeholder';
}

/** Throw on anything that is not a project we understand; migrate older versions. */
export function validateProject(p: unknown): Project {
  const o = p as Project;
  if (!o || o.format !== FORMAT) throw new Error('Not a Pub-Figurine project file.');
  if (typeof o.version !== 'number' || o.version > FORMAT_VERSION)
    throw new Error(`Project version ${o.version} is newer than this app supports (${FORMAT_VERSION}).`);
  o.style = { ...defaultStyle(), ...o.style };
  o.id ??= uid();
  for (const pg of o.pages) {
    for (const it of pg.items) {
      if (it.type === 'image') {
        it.scaleBar = { ...defaultScaleBar(), ...it.scaleBar };
        it.insetBox ??= { show: true, color: '#ffffff', widthPt: 0.75 };
        it.border ??= { show: false, color: '#000000', widthPt: 0.5 };
      }
    }
  }
  return o;
}

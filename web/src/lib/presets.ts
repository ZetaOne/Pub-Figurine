import type { LabelFormat } from './model';

export interface Preset {
  id: string;
  group: string;
  name: string;
  widthMm: number;
  /** Suggested starting height. */
  heightMm: number;
  /** Maximum allowed height (preflight warns above it). */
  maxHeightMm?: number;
  minFontPt?: number;
  labelFormat?: LabelFormat;
  labelSizePt?: number;
  minDpi?: number;
}

// Widths come from each publisher's author guidelines as of 2026. Journals
// change these, so the UI always says "check the current guidelines".
export const PRESETS: Preset[] = [
  { id: 'nature-single', group: 'Nature', name: 'Single column (89 mm)', widthMm: 89, heightMm: 80, maxHeightMm: 247, minFontPt: 5, labelFormat: 'a', labelSizePt: 8, minDpi: 300 },
  { id: 'nature-onehalf', group: 'Nature', name: '1.5 column (120 mm)', widthMm: 120, heightMm: 100, maxHeightMm: 247, minFontPt: 5, labelFormat: 'a', labelSizePt: 8, minDpi: 300 },
  { id: 'nature-double', group: 'Nature', name: 'Double column (183 mm)', widthMm: 183, heightMm: 120, maxHeightMm: 247, minFontPt: 5, labelFormat: 'a', labelSizePt: 8, minDpi: 300 },
  { id: 'science-1', group: 'Science', name: '1 column (55 mm)', widthMm: 55, heightMm: 60, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'science-2', group: 'Science', name: '2 columns (120 mm)', widthMm: 120, heightMm: 100, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'science-3', group: 'Science', name: '3 columns (183 mm)', widthMm: 183, heightMm: 120, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'cell-1', group: 'Cell Press', name: '1 column (85 mm)', widthMm: 85, heightMm: 80, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'cell-15', group: 'Cell Press', name: '1.5 column (114 mm)', widthMm: 114, heightMm: 100, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'cell-2', group: 'Cell Press', name: 'Full width (174 mm)', widthMm: 174, heightMm: 120, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'pnas-1', group: 'PNAS', name: '1 column (87 mm)', widthMm: 87, heightMm: 80, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'pnas-15', group: 'PNAS', name: '1.5 column (114 mm)', widthMm: 114, heightMm: 100, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'pnas-2', group: 'PNAS', name: '2 columns (178 mm)', widthMm: 178, heightMm: 120, maxHeightMm: 225, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'plos-1', group: 'PLOS', name: 'Column (132 mm)', widthMm: 132, heightMm: 100, maxHeightMm: 222, minFontPt: 8, labelFormat: 'A', labelSizePt: 10, minDpi: 300 },
  { id: 'plos-2', group: 'PLOS', name: 'Page width (190.5 mm)', widthMm: 190.5, heightMm: 120, maxHeightMm: 222, minFontPt: 8, labelFormat: 'A', labelSizePt: 10, minDpi: 300 },
  { id: 'elsevier-1', group: 'Elsevier', name: 'Single column (90 mm)', widthMm: 90, heightMm: 80, maxHeightMm: 240, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'elsevier-15', group: 'Elsevier', name: '1.5 column (140 mm)', widthMm: 140, heightMm: 100, maxHeightMm: 240, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'elsevier-2', group: 'Elsevier', name: 'Double column (190 mm)', widthMm: 190, heightMm: 120, maxHeightMm: 240, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'acs-1', group: 'ACS', name: 'Single column (82.5 mm)', widthMm: 82.5, heightMm: 80, maxHeightMm: 235, minFontPt: 4.5, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'acs-2', group: 'ACS', name: 'Double column (177.8 mm)', widthMm: 177.8, heightMm: 120, maxHeightMm: 235, minFontPt: 4.5, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'ieee-1', group: 'IEEE', name: 'Single column (88.9 mm)', widthMm: 88.9, heightMm: 70, maxHeightMm: 235, minFontPt: 8, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'ieee-2', group: 'IEEE', name: 'Double column (181.9 mm)', widthMm: 181.9, heightMm: 110, maxHeightMm: 235, minFontPt: 8, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'frontiers-1', group: 'Frontiers', name: 'Single column (85 mm)', widthMm: 85, heightMm: 80, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'frontiers-2', group: 'Frontiers', name: 'Double column (180 mm)', widthMm: 180, heightMm: 120, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'a4', group: 'Paper & slides', name: 'A4 portrait', widthMm: 210, heightMm: 297 },
  { id: 'letter', group: 'Paper & slides', name: 'US Letter portrait', widthMm: 215.9, heightMm: 279.4 },
  { id: 'slide-169', group: 'Paper & slides', name: 'Slide 16:9 (13.33 × 7.5 in)', widthMm: 338.67, heightMm: 190.5, minFontPt: 14 },
  { id: 'poster-a0', group: 'Paper & slides', name: 'Poster A0 portrait', widthMm: 841, heightMm: 1189, minFontPt: 24 },
  { id: 'custom', group: 'Custom', name: 'Custom size', widthMm: 150, heightMm: 100 },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);

export const PRESET_GROUPS = [...new Set(PRESETS.map((p) => p.group))];

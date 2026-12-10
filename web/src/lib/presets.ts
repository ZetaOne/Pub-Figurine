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
  { id: 'aps-1', group: 'APS (Physical Review)', name: 'Single column (86 mm)', widthMm: 86, heightMm: 65, maxHeightMm: 240, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'aps-2', group: 'APS (Physical Review)', name: 'Double column (178 mm)', widthMm: 178, heightMm: 90, maxHeightMm: 240, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'aip-1', group: 'AIP (Chaos, JCP, APL)', name: 'Single column (85 mm)', widthMm: 85, heightMm: 65, maxHeightMm: 230, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'aip-2', group: 'AIP (Chaos, JCP, APL)', name: 'Double column (170 mm)', widthMm: 170, heightMm: 90, maxHeightMm: 230, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'siam', group: 'SIAM', name: 'Text width (~130 mm)', widthMm: 130, heightMm: 90, maxHeightMm: 200, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'jneurosci-1', group: 'J. Neurosci.', name: '1 column (85 mm)', widthMm: 85, heightMm: 80, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'jneurosci-15', group: 'J. Neurosci.', name: '1.5 column (116 mm)', widthMm: 116, heightMm: 100, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'jneurosci-2', group: 'J. Neurosci.', name: '2 columns (176 mm)', widthMm: 176, heightMm: 120, maxHeightMm: 230, minFontPt: 6, labelFormat: 'A', labelSizePt: 8, minDpi: 300 },
  { id: 'book-springer', group: 'Books & theses', name: 'Springer monograph (117 mm text)', widthMm: 117, heightMm: 80, maxHeightMm: 190, minFontPt: 7, labelFormat: '(a)', labelSizePt: 9, minDpi: 300 },
  { id: 'book-6x9', group: 'Books & theses', name: '6 × 9 in book (114 mm text)', widthMm: 114, heightMm: 80, maxHeightMm: 185, minFontPt: 7, labelFormat: '(a)', labelSizePt: 9, minDpi: 300 },
  { id: 'book-7x10', group: 'Books & theses', name: '7 × 10 in textbook (140 mm text)', widthMm: 140, heightMm: 95, maxHeightMm: 210, minFontPt: 7, labelFormat: '(a)', labelSizePt: 9, minDpi: 300 },
  { id: 'book-margin', group: 'Books & theses', name: 'Margin figure (50 mm)', widthMm: 50, heightMm: 45, maxHeightMm: 120, minFontPt: 6, labelFormat: '(a)', labelSizePt: 8, minDpi: 300 },
  { id: 'thesis-a4', group: 'Books & theses', name: 'Thesis, A4 (150 mm text)', widthMm: 150, heightMm: 100, maxHeightMm: 230, minFontPt: 8, labelFormat: '(a)', labelSizePt: 10, minDpi: 300 },
  { id: 'thesis-letter', group: 'Books & theses', name: 'Thesis, US Letter (165 mm text)', widthMm: 165, heightMm: 110, maxHeightMm: 220, minFontPt: 8, labelFormat: '(a)', labelSizePt: 10, minDpi: 300 },
  { id: 'a4', group: 'Paper & slides', name: 'A4 portrait', widthMm: 210, heightMm: 297 },
  { id: 'letter', group: 'Paper & slides', name: 'US Letter portrait', widthMm: 215.9, heightMm: 279.4 },
  { id: 'slide-169', group: 'Paper & slides', name: 'Slide 16:9 (13.33 × 7.5 in)', widthMm: 338.67, heightMm: 190.5, minFontPt: 14 },
  { id: 'slide-43', group: 'Paper & slides', name: 'Slide 4:3 (10 × 7.5 in)', widthMm: 254, heightMm: 190.5, minFontPt: 14 },
  { id: 'poster-a0', group: 'Paper & slides', name: 'Poster A0 portrait', widthMm: 841, heightMm: 1189, minFontPt: 24 },
  { id: 'poster-a0-land', group: 'Paper & slides', name: 'Poster A0 landscape', widthMm: 1189, heightMm: 841, minFontPt: 24 },
  { id: 'poster-a1', group: 'Paper & slides', name: 'Poster A1 portrait', widthMm: 594, heightMm: 841, minFontPt: 18 },
  { id: 'poster-48x36', group: 'Paper & slides', name: 'Poster 48 × 36 in landscape', widthMm: 1219.2, heightMm: 914.4, minFontPt: 24 },
  { id: 'poster-36x48', group: 'Paper & slides', name: 'Poster 36 × 48 in portrait', widthMm: 914.4, heightMm: 1219.2, minFontPt: 24 },
  { id: 'custom', group: 'Custom', name: 'Custom size', widthMm: 150, heightMm: 100 },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);

export const PRESET_GROUPS = [...new Set(PRESETS.map((p) => p.group))];

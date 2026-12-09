// Colour palettes for annotations, text and shapes. Colours are plain data:
// Okabe & Ito (2008), Paul Tol (personal.sron.nl/~pault), ColorBrewer (Cynthia Brewer).

import type { Project } from './model';

export interface Palette {
  name: string;
  note: string;
  colors: string[];
}

export const PALETTES: Palette[] = [
  { name: 'Okabe–Ito', note: 'Colour-blind safe', colors: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#000000'] },
  { name: 'Tol bright', note: 'Colour-blind safe', colors: ['#4477AA', '#EE6677', '#228833', '#CCBB44', '#66CCEE', '#AA3377', '#BBBBBB'] },
  { name: 'Tol muted', note: 'Colour-blind safe', colors: ['#332288', '#88CCEE', '#44AA99', '#117733', '#999933', '#DDCC77', '#CC6677', '#882255', '#AA4499'] },
  { name: 'Tol high contrast', note: 'Also readable in grayscale', colors: ['#004488', '#DDAA33', '#BB5566', '#000000', '#FFFFFF'] },
  { name: 'Brewer Dark2', note: 'ColorBrewer', colors: ['#1B9E77', '#D95F02', '#7570B3', '#E7298A', '#66A61E', '#E6AB02', '#A6761D', '#666666'] },
  { name: 'Brewer Set1', note: 'ColorBrewer', colors: ['#E41A1C', '#377EB8', '#4DAF4A', '#984EA3', '#FF7F00', '#FFFF33', '#A65628', '#F781BF', '#999999'] },
  { name: 'Fluorescence', note: 'Pure LUT colours; magenta/green for merges', colors: ['#FF00FF', '#00FF00', '#00FFFF', '#FFFF00', '#FF0000', '#0000FF', '#FFFFFF'] },
  { name: 'Greys', note: '', colors: ['#000000', '#333333', '#666666', '#999999', '#CCCCCC', '#FFFFFF'] },
];

/** Colours already used in the figure (text, shapes, borders, scale bars), most frequent first. */
export function usedColors(project: Project, limit = 12): string[] {
  const count = new Map<string, number>();
  const add = (c?: string) => {
    if (!c || c === 'none' || !/^#[0-9a-f]{6}$/i.test(c)) return;
    const k = c.toUpperCase();
    count.set(k, (count.get(k) ?? 0) + 1);
  };
  for (const p of project.pages)
    for (const it of p.items) {
      if (it.type === 'text') add(it.color);
      else if (it.type === 'image') {
        if (it.border.show) add(it.border.color);
        if (it.scaleBar.enabled) add(it.scaleBar.color);
      } else if (it.type === 'colorbar') add(it.color);
      else if (it.type === 'icon') add(it.color);
      else if (it.type !== 'placeholder') {
        add(it.stroke);
        add(it.fill);
      }
    }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c);
}

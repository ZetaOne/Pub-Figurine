// Pre-submission checks (journal rules) — run continuously, shown in the sidebar.

import { describeOps, needsDisclosure } from './adjust';
import { bbox } from './layout';
import { MM_PER_IN, type Page, type Project } from './model';
import { presetById } from './presets';
import { umPerPxOf } from './render';

export interface Issue {
  level: 'error' | 'warn' | 'info';
  message: string;
  pageIndex: number;
  itemId?: string;
}

export function effectiveDpi(cropPx: number, sizeMm: number): number {
  return cropPx / (sizeMm / MM_PER_IN);
}

export function preflight(project: Project): Issue[] {
  const out: Issue[] = [];
  const st = project.style;
  project.pages.forEach((page: Page, pi) => {
    const preset = presetById(page.presetId);
    if (preset?.maxHeightMm && page.heightMm > preset.maxHeightMm + 0.01)
      out.push({ level: 'error', pageIndex: pi, message: `${page.name}: height ${page.heightMm.toFixed(1)} mm exceeds ${preset.group} maximum ${preset.maxHeightMm} mm.` });
    if (st.labelSizePt < st.minFontPt)
      out.push({ level: 'error', pageIndex: pi, message: `Panel labels (${st.labelSizePt} pt) are below the minimum ${st.minFontPt} pt.` });

    for (const it of page.items) {
      const b = bbox(it);
      if (b.x < -0.01 || b.y < -0.01 || b.x + b.w > page.widthMm + 0.01 || b.y + b.h > page.heightMm + 0.01)
        out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: `${kind(it.type)} extends beyond the page edge.` });
      if (it.type === 'text' && it.sizePt < st.minFontPt)
        out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: `Text "${short(it.text)}" is ${it.sizePt} pt (minimum ${st.minFontPt} pt).` });
      if (it.type === 'placeholder')
        out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: 'Empty panel placeholder (it will not be exported).' });
      if (it.type === 'image') {
        const meta = project.assets[it.assetId];
        if (!meta) {
          out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: 'Image file is missing from the project.' });
          continue;
        }
        const example = meta.name.startsWith('example-');
        if (example) {
          if (!out.some((o) => o.message.startsWith('Example images')))
            out.push({ level: 'info', pageIndex: pi, itemId: it.id, message: 'Example images are synthetic placeholders — drop your own images onto those panels before publishing.' });
        } else if (meta.kind !== 'svg') {
          const dpi = Math.min(effectiveDpi(it.crop.w, it.w), effectiveDpi(it.crop.h, it.h));
          if (dpi < st.minDpi)
            out.push({ level: dpi < st.minDpi / 2 ? 'error' : 'warn', pageIndex: pi, itemId: it.id, message: `${meta.name}: effective resolution ${Math.round(dpi)} dpi (needs ≥ ${st.minDpi}). Make the panel smaller or use a larger image.` });
        }
        if (it.scaleBar.enabled) {
          if (!umPerPxOf(it, project))
            out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: `${meta.name}: scale bar needs the pixel size (µm/px) — set it in the Image section.` });
          else if (it.scaleBar.showText && it.scaleBar.fontPt < st.minFontPt)
            out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: `Scale-bar text is ${it.scaleBar.fontPt} pt (minimum ${st.minFontPt} pt).` });
        }
        if (needsDisclosure(it.adjust))
          out.push({ level: 'info', pageIndex: pi, itemId: it.id, message: `${meta.name}: non-linear processing (${short(describeOps(it.adjust), 60)}) — describe it in the legend or methods.` });
        if (it.rotation && it.rotation % 90 !== 0 && meta.kind !== 'svg')
          out.push({ level: 'info', pageIndex: pi, itemId: it.id, message: `${meta.name}: rotated by ${it.rotation}° — raster exports resample the pixels.` });
        if (meta.kind === 'stack' && it.channels) {
          const on = it.channels.channels.filter((c) => c.enabled);
          const hasRed = on.some((c) => c.color[0] > 200 && c.color[1] < 80 && c.color[2] < 80);
          const hasGreen = on.some((c) => c.color[1] > 200 && c.color[0] < 80 && c.color[2] < 80);
          if (hasRed && hasGreen)
            out.push({ level: 'info', pageIndex: pi, itemId: it.id, message: `${meta.name}: red/green merge is hard to read for colour-blind readers — consider magenta/green.` });
        }
      }
    }
  });
  return out;
}

const kind = (t: string) => ({ image: 'Image panel', text: 'Text', placeholder: 'Placeholder' })[t] ?? 'Shape';
const short = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 2) + '…' : s);

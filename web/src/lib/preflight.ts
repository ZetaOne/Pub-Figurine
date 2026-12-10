// Pre-submission checks (journal rules) — run continuously, shown in the sidebar.

import { describeOps, needsDisclosure } from './adjust';
import { bbox, computeLabels } from './layout';
import { MM_PER_IN, PT_TO_MM, type Page, type Project } from './model';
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

    const labels = computeLabels(page, st.labelFormat);
    alignmentIssues(page, labels, project).forEach((m) => out.push({ level: 'warn', pageIndex: pi, itemId: m.id, message: m.message }));
    const fontsUsed = new Set([st.fontFamily, ...page.items.flatMap((i) => (i.type === 'text' && !i.hidden && i.fontFamily ? [i.fontFamily] : []))]);
    if (fontsUsed.size > 1)
      out.push({ level: 'info', pageIndex: pi, message: `${page.name} uses ${fontsUsed.size} fonts (${[...fontsUsed].join(', ')}) — most journals want one sans-serif font throughout.` });

    for (const it of page.items) {
      if (it.hidden) continue;
      const b = bbox(it);
      const thin = (pt: number) => pt < HAIRLINE_PT;
      if (it.type === 'colorbar' && it.fontPt < st.minFontPt)
        out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: `Colour-bar text is ${it.fontPt} pt — below the ${st.minFontPt} pt minimum.` });
      if (it.type === 'colorbar' && it.min === it.max)
        out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: 'Colour bar has the same minimum and maximum.' });
      if (it.type === 'bracket' && it.text && (it.fontPt ?? st.textSizePt) < st.minFontPt)
        out.push({ level: 'error', pageIndex: pi, itemId: it.id, message: `Bracket text is ${it.fontPt} pt — below the ${st.minFontPt} pt minimum.` });
      if ((it.type === 'rect' || it.type === 'ellipse' || it.type === 'line' || it.type === 'arrow' || it.type === 'bracket') && it.stroke !== 'none' && thin(it.strokePt))
        out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: `${kind(it.type)} line is ${it.strokePt} pt — lines under ${HAIRLINE_PT} pt can vanish in print.` });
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
        if (it.border.show && it.border.widthPt < HAIRLINE_PT)
          out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: `${meta.name}: border is ${it.border.widthPt} pt — lines under ${HAIRLINE_PT} pt can vanish in print.` });
        if (it.scaleBar.enabled && it.scaleBar.thicknessMm < HAIRLINE_PT * PT_TO_MM)
          out.push({ level: 'warn', pageIndex: pi, itemId: it.id, message: `${meta.name}: scale bar is thinner than ${HAIRLINE_PT} pt.` });
        if (meta.mime === 'image/jpeg' && /plot|chart|graph|curve|scatter|histogram|bar|heatmap|diagram/i.test(meta.name))
          out.push({ level: 'info', pageIndex: pi, itemId: it.id, message: `${meta.name}: JPEG blurs lines and text in plots — export the plot as SVG or PNG instead.` });
        if (it.scaleBar.enabled) {
          if ((it.scaleBar.unit ?? 'µm') !== 'px' && !umPerPxOf(it, project))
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

/** Thinnest line most journals accept (Nature, Cell, Science ask for ≥ 0.25 pt). */
const HAIRLINE_PT = 0.25;

/** Panels that are almost, but not exactly, lined up: their labels and edges look ragged. */
function alignmentIssues(page: Page, labels: Map<string, string>, project?: Project): { id: string; message: string }[] {
  // SVG plots are lined up by their axes boxes (Plot frames), so their outer edges may differ on purpose.
  const isPlot = (it: Page['items'][number]) => it.type === 'image' && project?.assets[it.assetId]?.kind === 'svg';
  const panels = page.items.filter((i) => (i.type === 'image' || i.type === 'placeholder') && !i.hidden && !(i.type === 'image' && i.insetOf));
  const out: { id: string; message: string }[] = [];
  const name = (id: string) => (labels.get(id) ? `(${labels.get(id)})` : 'panel');
  const seen = new Set<string>();
  for (let i = 0; i < panels.length; i++)
    for (let j = i + 1; j < panels.length; j++) {
      if (isPlot(panels[i]) && isPlot(panels[j])) continue;
      const a = bbox(panels[i]), b = bbox(panels[j]);
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const checks: [number, boolean, string][] = [
        [Math.abs(a.y - b.y), overlapY > 0 && overlapX <= 0, 'tops'],
        [Math.abs(a.x - b.x), overlapX > 0 && overlapY <= 0, 'left edges'],
      ];
      for (const [d, sameRow, what] of checks) {
        if (!sameRow || d < 0.05 || d > 1.5) continue;
        const key = `${panels[j].id}:${what}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ id: panels[j].id, message: `${name(panels[i].id)} and ${name(panels[j].id)}: ${what} differ by ${d.toFixed(2)} mm — align them (select both → Align) so labels line up.` });
      }
    }
  return out;
}

const kind = (t: string) => ({ image: 'Image panel', text: 'Text', placeholder: 'Placeholder' })[t] ?? 'Shape';
const short = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 2) + '…' : s);

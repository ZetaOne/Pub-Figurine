// Figure legends and provenance: a draft legend (panel lines, scale bars,
// statistics key, image-processing methods) and a per-panel record of what was
// done to each image, for reviewers and data-integrity checks.

import { describeOps, needsDisclosure } from './adjust';
import { COLORMAPS } from './colormaps';
import { computeLabels, readingOrder } from './layout';
import { MM_PER_IN, type Channel, type ImageItem, type Item, type Page, type Project } from './model';
import { formatLength, umPerPxOf } from './render';

const COLOR_NAMES: [string, [number, number, number]][] = [
  ['red', [255, 0, 0]], ['green', [0, 255, 0]], ['blue', [0, 0, 255]], ['cyan', [0, 255, 255]],
  ['magenta', [255, 0, 255]], ['yellow', [255, 255, 0]], ['grey', [255, 255, 255]], ['orange', [255, 128, 0]], ['azure', [0, 128, 255]],
];

export function colorName(c: [number, number, number]): string {
  let best = 'grey', d0 = Infinity;
  const m = Math.max(...c, 1);
  const n = c.map((v) => (v / m) * 255);
  for (const [name, ref] of COLOR_NAMES) {
    const d = ref.reduce((s, v, i) => s + (v - n[i]) ** 2, 0);
    if (d < d0) { d0 = d; best = name; }
  }
  return best;
}

const stem = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').replace(/^example-/, '').replace(/[_-]+/g, ' ').trim();
const chName = (c: Channel, it: ImageItem, p: Project) => c.name || p.assets[it.assetId]?.stack?.channelNames[c.index] || `channel ${c.index + 1}`;
const cmapName = (id: string) => COLORMAPS.find((c) => c.id === id)?.name ?? id;

/** A labelled stack panel plus the unlabelled panels made from it (a montage). */
function montageSiblings(it: ImageItem, page: Page, p: Project): ImageItem[] {
  const labels = computeLabels(page, p.style.labelFormat);
  return [it, ...page.items.filter((i): i is ImageItem => i.type === 'image' && i !== it && !i.hidden && !i.insetOf && i.assetId === it.assetId && !labels.has(i.id))];
}

function seriesOf(it: ImageItem, page: Page, p: Project): string {
  const s = p.assets[it.assetId]?.stack;
  const sib = montageSiblings(it, page, p);
  if (!s || sib.length < 2) return '';
  const zs = [...new Set(sib.map((i) => i.channels?.z ?? 0))].sort((a, b) => a - b);
  const ts = [...new Set(sib.map((i) => i.channels?.t ?? 0))].sort((a, b) => a - b);
  if (zs.length > 1) {
    const r = s.zStepUm ? ` (z = ${+(zs[0] * s.zStepUm).toFixed(2)}–${+(zs[zs.length - 1] * s.zStepUm).toFixed(2)} µm)` : ` (${zs[0] + 1}–${zs[zs.length - 1] + 1} of ${s.slices})`;
    return `montage of ${zs.length} optical sections${r}`;
  }
  if (ts.length > 1) {
    const r = s.frameS ? ` (t = ${+(ts[0] * s.frameS).toFixed(1)}–${+(ts[ts.length - 1] * s.frameS).toFixed(1)} s)` : ` (frames ${ts[0] + 1}–${ts[ts.length - 1] + 1} of ${s.frames})`;
    return `time series of ${ts.length} frames${r}`;
  }
  return '';
}

function panelLine(it: Item, p: Project, page: Page): string {
  if (it.type === 'placeholder') return '…';
  if (it.type !== 'image') return '';
  const meta = p.assets[it.assetId];
  const parts: string[] = [];
  let what = meta ? stem(meta.name) : 'Image';
  what = what.charAt(0).toUpperCase() + what.slice(1);
  const on = it.channels?.channels.filter((c) => c.enabled) ?? [];
  if (on.length > 1) parts.push(`${what}: ${on.map((c) => `${chName(c, it, p)} (${colorName(c.color)})`).join(', ')}`);
  else if (on.length === 1) parts.push(`${what}: ${chName(on[0], it, p)}`);
  else parts.push(what);
  const s = meta?.stack;
  if (s && it.channels) {
    const multi = montageSiblings(it, page, p).length > 1;
    if (multi) { /* described by seriesOf */ }
    else if (it.channels.zProject && s.slices > 1) parts.push(`${it.channels.zProject === 'max' ? 'maximum' : 'mean'}-intensity projection of ${s.slices} optical sections${s.zStepUm ? ` (${+(s.zStepUm * (s.slices - 1)).toFixed(2)} µm)` : ''}`);
    else if (s.slices > 1) parts.push(s.zStepUm ? `single optical section at z = ${+(it.channels.z * s.zStepUm).toFixed(2)} µm` : `optical section ${it.channels.z + 1} of ${s.slices}`);
    if (s.frames > 1 && !multi) parts.push(s.frameS ? `t = ${+(it.channels.t * s.frameS).toFixed(1)} s` : `frame ${it.channels.t + 1} of ${s.frames}`);
  }
  const series = seriesOf(it, page, p);
  if (series) parts.push(series);
  if (it.lut) parts.push(`shown with the ${cmapName(it.lut.id)} colour map${it.lut.reverse ? ' (reversed)' : ''}`);
  if (page.items.some((x) => x.type === 'image' && x.insetOf === it.id)) parts.push('boxed region enlarged in the inset');
  return parts.join('; ');
}

/** Draft legend in Markdown-ish text (**bold**, *italic*). */
export function draftLegend(p: Project, pageIndex: number): string {
  const page = p.pages[pageIndex];
  const labels = computeLabels(page, 'a');
  const panels = readingOrder(page.items.filter((i) => labels.has(i.id) && !i.hidden));
  const fmt = p.style.labelFormat;
  const shown = computeLabels(page, fmt);
  const lines: string[] = [`**Figure ${pageIndex + 1} | ${page.name !== `Figure ${pageIndex + 1}` ? page.name : 'Title in one sentence.'}** Summary sentence of what the figure shows.`];
  const bars = new Map<string, string[]>();
  for (const it of panels) {
    const l = shown.get(it.id) ?? '';
    const tag = /^\(.*\)$/.test(l) ? l : `(${l.replace(/\.$/, '')})`;
    lines.push(`**${tag}** ${panelLine(it, p, page)}.`);
    if (it.type === 'image') {
      for (const x of [it, ...page.items.filter((i): i is ImageItem => i.type === 'image' && i.insetOf === it.id)]) {
        if (!x.scaleBar.enabled || !umPerPxOf(x, p)) continue;
        const len = x.scaleBar.text.trim() || formatLength(x.scaleBar.lengthUm, x.scaleBar.unit ?? 'µm');
        bars.set(len, [...(bars.get(len) ?? []), x === it ? tag : `${tag} inset`]);
      }
    }
  }
  if (bars.size === 1) lines.push(`Scale bar${[...bars.values()][0].length > 1 ? 's' : ''}, ${[...bars.keys()][0]}.`);
  else if (bars.size > 1) lines.push(`Scale bars: ${[...bars].map(([len, where]) => `${len} (${where.map((t) => t.replace(/^\((.*)\)/, '$1')).join(', ')})`).join('; ')}.`);
  const brackets = page.items.filter((i) => i.type === 'bracket' && !i.hidden && i.text);
  if (brackets.some((b) => b.type === 'bracket' && /\*/.test(b.text ?? '')))
    lines.push('Mean ± s.e.m.; \\*P < 0.05, \\*\\*P < 0.01, \\*\\*\\*P < 0.001 (state the test, n and what n is).');
  const methods = methodsText(p, pageIndex);
  return lines.join('\n') + (methods ? `\n\n*Image processing.* ${methods}` : '');
}

/** One paragraph on display adjustments, per panel, for the methods or legend. */
export function methodsText(p: Project, pageIndex: number): string {
  const page = p.pages[pageIndex];
  const labels = computeLabels(page, p.style.labelFormat);
  const groups = new Map<string, string[]>();
  const nonlinear: string[] = [];
  const owner = (it: ImageItem) =>
    labels.get(it.id) ??
    (it.insetOf ? `inset of ${labels.get(it.insetOf) ?? 'a panel'}` : (() => {
      const host = page.items.find((h): h is ImageItem => h.type === 'image' && h.assetId === it.assetId && labels.has(h.id));
      return host ? `${labels.get(host.id)} series` : 'unlabelled panel';
    })());
  for (const it of readingOrder(page.items.filter((i): i is ImageItem => i.type === 'image' && !i.hidden))) {
    const tag = owner(it);
    const bits: string[] = [];
    const on = it.channels?.channels.filter((c) => c.enabled) ?? [];
    if (on.length) bits.push(`display range ${on.map((c) => `${chName(c, it, p)} ${+c.min.toFixed(1)}–${+c.max.toFixed(1)}`).join(', ')}`);
    const g = on.filter((c) => Math.abs(c.gamma - 1) > 1e-3);
    const gl = `${tag}: γ = ${g.map((c) => `${+c.gamma.toFixed(2)} (${chName(c, it, p)})`).join(', ')}`;
    if (g.length && !nonlinear.includes(gl)) nonlinear.push(gl);
    if (it.adjust?.length) {
      bits.push(describeOps(it.adjust));
      const nl = `${tag}: ${describeOps(it.adjust.filter((o) => o.op === 'levels' || o.op === 'curves'))}`;
      if (needsDisclosure(it.adjust) && !nonlinear.includes(nl)) nonlinear.push(nl);
    }
    if (bits.length) {
      const k = bits.join('; ');
      const tags = groups.get(k) ?? [];
      if (!tags.includes(tag)) tags.push(tag);
      groups.set(k, tags);
    }
  }
  const notes = [...groups].map(([k, tags]) => `${tags.join(', ')}: ${k}`);
  if (!notes.length && !nonlinear.length) return '';
  let s = 'Figure assembled in Pub-Figurine; brightness and contrast were set linearly over the whole image';
  s += notes.length ? ` (${notes.join(' · ')}).` : '.';
  if (nonlinear.length) s += ` Non-linear adjustments: ${nonlinear.join('; ')}.`;
  return s;
}

/** Plain text from the Markdown-ish legend. */
const STAR = '\u0000';
export const legendPlain = (md: string) =>
  md.replace(/\\\*/g, STAR).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replaceAll(STAR, '*');

/** Safe HTML from the Markdown-ish legend (paragraphs, bold, italic, ^sup^ / _{sub}). */
export function legendHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return md
    .replace(/\\\*/g, STAR)
    .split(/\n{2,}/)
    .map((para) => `<p>${esc(para).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/\^\{(.+?)\}/g, '<sup>$1</sup>').replace(/_\{(.+?)\}/g, '<sub>$1</sub>').replace(/\n/g, '<br>')}</p>`)
    .join('')
    .replaceAll(STAR, '*');
}

// ---------- provenance ----------

export interface ProvenanceRow {
  page: string;
  label: string;
  file: string;
  sha256: string;
  linked_path: string;
  format: string;
  source_px: string;
  crop_px: string;
  panel_mm: string;
  effective_dpi: number | '';
  um_per_px: number | '';
  scale_bar: string;
  stack_position: string;
  channels: string;
  colour_map: string;
  adjustments: string;
  nonlinear: boolean;
}

export function provenance(p: Project): ProvenanceRow[] {
  const rows: ProvenanceRow[] = [];
  for (const page of p.pages) {
    const labels = computeLabels(page, p.style.labelFormat);
    for (const it of readingOrder(page.items.filter((i): i is ImageItem => i.type === 'image'))) {
      const meta = p.assets[it.assetId];
      const ch = it.channels;
      const on = ch?.channels.filter((c) => c.enabled) ?? [];
      const um = umPerPxOf(it, p);
      const dpi = meta?.kind === 'svg' ? '' : Math.round(Math.min(it.crop.w / (it.w / MM_PER_IN), it.crop.h / (it.h / MM_PER_IN)));
      rows.push({
        page: page.name,
        label:
          labels.get(it.id) ??
          (it.insetOf
            ? `inset of ${labels.get(it.insetOf) ?? '?'}`
            : (() => {
                const host = page.items.find((h) => h.type === 'image' && h.assetId === it.assetId && labels.has(h.id));
                return host ? `${labels.get(host.id)} series` : '';
              })()),
        file: meta?.name ?? '',
        sha256: it.assetId,
        linked_path: it.link?.path ?? '',
        format: meta ? `${meta.mime}${meta.stack ? ` ${meta.stack.bits}-bit C${meta.stack.channels}Z${meta.stack.slices}T${meta.stack.frames}` : ''}` : '',
        source_px: meta ? `${+meta.width.toFixed(1)}x${+meta.height.toFixed(1)}` : '',
        crop_px: `${+it.crop.x.toFixed(1)},${+it.crop.y.toFixed(1)},${+it.crop.w.toFixed(1)}x${+it.crop.h.toFixed(1)}`,
        panel_mm: `${+it.w.toFixed(2)}x${+it.h.toFixed(2)}`,
        effective_dpi: dpi,
        um_per_px: um ? +um.toPrecision(6) : '',
        scale_bar: it.scaleBar.enabled ? formatLength(it.scaleBar.lengthUm, it.scaleBar.unit ?? 'µm') : '',
        stack_position: ch && meta?.stack ? (ch.zProject ? `${ch.zProject} projection, t=${ch.t + 1}` : `z=${ch.z + 1}, t=${ch.t + 1}`) : '',
        channels: on.map((c) => `${chName(c, it, p)} [${c.color.join(' ')}] ${c.min}-${c.max} gamma ${c.gamma}`).join('; '),
        colour_map: it.lut ? cmapName(it.lut.id) + (it.lut.reverse ? ' (reversed)' : '') : '',
        adjustments: describeOps(it.adjust),
        nonlinear: needsDisclosure(it.adjust) || on.some((c) => Math.abs(c.gamma - 1) > 1e-3),
      });
    }
  }
  return rows;
}

export function provenanceCsv(rows: ProvenanceRow[]): string {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]) as (keyof ProvenanceRow)[];
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n') + '\n';
}

// Plot builder: pasted CSV / TSV → a publication-style SVG chart (bar with
// dots, box, violin, scatter). The SVG uses real <text>, so the figure font,
// the plot editor and PDF text all work on it like on any imported plot.
// Sizes are physical: the viewBox is in points, the root is sized in mm.

export type ChartKind = 'bar' | 'box' | 'violin' | 'scatter';
export type ErrorKind = 'sd' | 'sem' | 'ci95' | 'none';

export interface ChartSpec {
  kind: ChartKind;
  data: string;
  title: string;
  xLabel: string;
  yLabel: string;
  widthMm: number;
  heightMm: number;
  fontPt: number;
  colors: string[];
  /** Show every value as a dot (bar / box / violin). */
  dots: boolean;
  error: ErrorKind;
  /** Start the value axis at zero (bars always do). */
  zero: boolean;
  /** Scatter: least-squares line with R². */
  fit: boolean;
}

export const CHART_KINDS: { id: ChartKind; label: string }[] = [
  { id: 'bar', label: 'Bar + dots' },
  { id: 'box', label: 'Box' },
  { id: 'violin', label: 'Violin' },
  { id: 'scatter', label: 'Scatter' },
];

export const EXAMPLE_DATA = `Control\tDrug A\tDrug B
4.1\t6.2\t8.8
3.8\t5.9\t9.4
4.6\t7.1\t7.9
4.0\t6.6\t10.2
3.5\t5.4\t8.1
4.3\t6.9\t9.0`;

export const EXAMPLE_SCATTER = `Dose\tResponse
0.5\t1.2
1\t2.1
1.5\t2.8
2\t4.2
2.5\t4.6
3\t6.1
3.5\t6.8
4\t8.3`;

export function defaultSpec(): ChartSpec {
  return {
    kind: 'bar',
    data: EXAMPLE_DATA,
    title: '',
    xLabel: '',
    yLabel: 'Value',
    widthMm: 60,
    heightMm: 50,
    fontPt: 7,
    colors: ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#CC79A7', '#56B4E9', '#F0E442', '#000000'],
    dots: true,
    error: 'sem',
    zero: false,
    fit: true,
  };
}

// ---------- data ----------

export interface Table {
  header: string[];
  rows: string[][];
}

const num = (s: string | undefined): number => {
  if (s == null) return NaN;
  const t = s.trim().replace(/^"(.*)"$/, '$1');
  if (!t || /^(na|nan|n\/a|-|null)$/i.test(t)) return NaN;
  // Accept a decimal comma when there is no other separator in the number.
  return Number(/^-?\d+,\d+$/.test(t) ? t.replace(',', '.') : t);
};

/** Parse pasted text: tab, semicolon or comma separated; header row optional. */
export function parseTable(text: string): Table {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (!lines.length) return { header: [], rows: [] };
  const first = lines[0];
  const delim = first.includes('\t') ? '\t' : first.includes(';') ? ';' : first.includes(',') ? ',' : /\s{2,}| /.test(first.trim()) ? /\s+/ : '\t';
  const split = (l: string) => (typeof delim === 'string' ? l.split(delim) : l.trim().split(delim)).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  const cells = lines.map(split);
  const width = Math.max(...cells.map((r) => r.length));
  const rows = cells.map((r) => [...r, ...Array(width - r.length).fill('')]);
  const head = rows[0];
  const hasHeader = head.some((c) => c && Number.isNaN(num(c)));
  const header = hasHeader ? head.map((h, i) => h || `Column ${i + 1}`) : head.map((_, i) => `Column ${i + 1}`);
  return { header, rows: hasHeader ? rows.slice(1) : rows };
}

export interface Group {
  name: string;
  values: number[];
}

const mostlyText = (col: string[]) => {
  const filled = col.filter((c) => c.trim());
  return filled.length > 0 && filled.filter((c) => Number.isNaN(num(c))).length > filled.length / 2;
};

/** Groups for bar / box / violin: one per column, or long format (label, value). */
export function groupsOf(t: Table): Group[] {
  const col = (i: number) => t.rows.map((r) => r[i] ?? '');
  if (t.header.length === 2 && mostlyText(col(0)) && !mostlyText(col(1))) {
    const m = new Map<string, number[]>();
    for (const r of t.rows) {
      const v = num(r[1]);
      if (!r[0].trim() || !Number.isFinite(v)) continue;
      if (!m.has(r[0])) m.set(r[0], []);
      m.get(r[0])!.push(v);
    }
    return [...m].map(([name, values]) => ({ name, values }));
  }
  return t.header
    .map((name, i) => ({ name, values: col(i).map(num).filter(Number.isFinite) }))
    .filter((g) => g.values.length);
}

export interface Series {
  name: string;
  points: [number, number][];
}

/** Scatter series: x in the first numeric column, one series per other numeric column. */
export function seriesOf(t: Table): Series[] {
  const numeric = t.header.map((_, i) => !mostlyText(t.rows.map((r) => r[i] ?? '')));
  const xi = numeric.indexOf(true);
  if (xi < 0) return [];
  // Long format (x, y, group) when a text column is present.
  const gi = numeric.indexOf(false);
  const yis = numeric.map((n, i) => (n && i !== xi ? i : -1)).filter((i) => i >= 0);
  if (gi >= 0 && yis.length === 1) {
    const m = new Map<string, [number, number][]>();
    for (const r of t.rows) {
      const x = num(r[xi]);
      const y = num(r[yis[0]]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const g = r[gi] || '—';
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push([x, y]);
    }
    return [...m].map(([name, points]) => ({ name, points }));
  }
  return yis
    .map((yi) => ({
      name: t.header[yi],
      points: t.rows.map((r) => [num(r[xi]), num(r[yi])] as [number, number]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)),
    }))
    .filter((s) => s.points.length);
}

// ---------- statistics ----------

export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
export function sd(v: number[]): number {
  if (v.length < 2) return 0;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}
/** Two-sided 95 % Student t quantile for `df` degrees of freedom. */
export function t95(df: number): number {
  const T = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
  if (df < 1) return NaN;
  if (df <= 30) return T[df - 1];
  return 1.96 + 2.4 / df; // within 0.002 of the exact value above 30
}
export function errorOf(v: number[], kind: ErrorKind): number {
  if (kind === 'none' || v.length < 2) return 0;
  const s = sd(v);
  if (kind === 'sd') return s;
  const se = s / Math.sqrt(v.length);
  return kind === 'sem' ? se : se * t95(v.length - 1);
}
/** Quantile with linear interpolation (R type 7, the default in R and NumPy). */
export function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[Math.min(lo + 1, sorted.length - 1)] ?? sorted[lo]) - sorted[lo]);
}
export interface BoxStats {
  q1: number;
  median: number;
  q3: number;
  lo: number;
  hi: number;
  outliers: number[];
}
/** Tukey box: whiskers to the furthest values within 1.5 × IQR. */
export function boxStats(v: number[]): BoxStats {
  const s = [...v].sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const iqr = q3 - q1;
  const inside = s.filter((x) => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
  return { q1, median: quantile(s, 0.5), q3, lo: inside[0] ?? q1, hi: inside[inside.length - 1] ?? q3, outliers: s.filter((x) => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr) };
}
/** Gaussian kernel density on `n` points between lo and hi (Silverman bandwidth). */
export function kde(v: number[], lo: number, hi: number, n = 64): [number, number][] {
  const s = sd(v);
  const sorted = [...v].sort((a, b) => a - b);
  const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
  const spread = Math.min(s, iqr / 1.34) || s || Math.abs(mean(v)) * 0.1 || 1;
  const bw = 0.9 * spread * v.length ** -0.2;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const y = lo + ((hi - lo) * i) / (n - 1);
    let d = 0;
    for (const x of v) d += Math.exp(-0.5 * ((y - x) / bw) ** 2);
    out.push([y, d / (v.length * bw * Math.sqrt(2 * Math.PI))]);
  }
  return out;
}
export function linearFit(p: [number, number][]): { a: number; b: number; r2: number } | null {
  if (p.length < 3) return null;
  const mx = mean(p.map((q) => q[0]));
  const my = mean(p.map((q) => q[1]));
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of p) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  if (!sxx) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}

// ---------- axes ----------

/** "Nice" ticks (1, 2, 2.5, 5 × 10^k) covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, target = 5): { ticks: number[]; lo: number; hi: number } {
  if (!(hi > lo)) {
    const d = Math.abs(lo) * 0.1 || 1;
    lo -= d;
    hi += d;
  }
  const raw = (hi - lo) / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const a = Math.floor(lo / step + 1e-9) * step;
  const b = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return { ticks, lo: a, hi: b };
}
export function fmtTick(v: number, ticks: number[]): string {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const dec = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9) + (String(step / 10 ** Math.floor(Math.log10(step))).includes('.') ? 1 : 0)));
  return v.toFixed(dec).replace('-', '−');
}

// ---------- drawing ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n: number) => String(Math.round(n * 100) / 100);
/** Rough text width in pt for a sans font (average advance ≈ 0.55 em). */
const textW = (s: string, pt: number) => [...s].reduce((a, c) => a + (/[il.,:;|' ]/.test(c) ? 0.28 : /[mwMW]/.test(c) ? 0.85 : /[A-Z0-9]/.test(c) ? 0.64 : 0.53), 0) * pt;

export function mix(hex: string, t: number, to = '#ffffff'): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000');
  const b = p(to);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Non-overlapping horizontal offsets for dots at values `ys` (screen units), within ±max. */
export function swarm(ys: number[], r: number, max: number): number[] {
  const order = ys.map((y, i) => [y, i] as const).sort((a, b) => a[0] - b[0]);
  const placed: [number, number][] = [];
  const out = new Array<number>(ys.length).fill(0);
  const d2 = (2 * r) ** 2 * 0.98;
  for (const [y, i] of order) {
    let best = 0;
    for (let k = 0; k < 400; k++) {
      const x = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * r * 0.5;
      if (placed.every(([px, py]) => (px - x) ** 2 + (py - y) ** 2 >= d2 || Math.abs(py - y) > 2 * r)) {
        best = x;
        break;
      }
    }
    best = Math.max(-max, Math.min(max, best));
    placed.push([best, y]);
    out[i] = best;
  }
  return out;
}

export interface ChartOut {
  svg: string;
  /** Problems with the data, shown under the preview. */
  note: string;
}

export function renderChart(spec: ChartSpec): ChartOut {
  const table = parseTable(spec.data);
  const W = (spec.widthMm * 72) / 25.4;
  const H = (spec.heightMm * 72) / 25.4;
  const fs = spec.fontPt;
  const lw = 0.75;
  const tick = 3;
  const color = (i: number) => spec.colors[i % spec.colors.length] || '#000000';
  const parts: string[] = [];
  const text = (x: number, y: number, s: string, o: { anchor?: string; size?: number; rot?: boolean; weight?: string; id?: string } = {}) =>
    `<text${o.id ? ` id="${o.id}"` : ''} x="${f(x)}" y="${f(y)}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''} font-size="${f(o.size ?? fs)}"${o.weight ? ` font-weight="${o.weight}"` : ''}${o.rot ? ` transform="rotate(-90 ${f(x)} ${f(y)})"` : ''}>${esc(s)}</text>`;

  const isScatter = spec.kind === 'scatter';
  const groups = isScatter ? [] : groupsOf(table);
  const series = isScatter ? seriesOf(table) : [];
  if (isScatter ? !series.length : !groups.length) {
    return { svg: empty(W, H, spec), note: isScatter ? 'Paste at least two numeric columns: x, then y (one column per series, or x, y, group).' : 'Paste numbers: one column per group with a header row, or two columns (group, value).' };
  }

  // Value range.
  let vlo = Infinity;
  let vhi = -Infinity;
  const see = (v: number) => {
    if (Number.isFinite(v)) {
      vlo = Math.min(vlo, v);
      vhi = Math.max(vhi, v);
    }
  };
  let xlo = Infinity;
  let xhi = -Infinity;
  if (isScatter) {
    for (const s of series)
      for (const [x, y] of s.points) {
        see(y);
        xlo = Math.min(xlo, x);
        xhi = Math.max(xhi, x);
      }
  } else
    for (const g of groups) {
      if (spec.kind === 'bar') {
        const m = mean(g.values);
        const e = errorOf(g.values, spec.error);
        see(m + e);
        see(m - e);
        if (spec.dots) g.values.forEach(see);
      } else g.values.forEach(see);
    }
  if (spec.kind === 'violin') {
    // The density tails reach a little past the data.
    const pad = (vhi - vlo) * 0.08;
    vlo -= pad;
    vhi += pad;
  }
  if (spec.kind === 'bar' || spec.zero) {
    vlo = Math.min(0, vlo);
    vhi = Math.max(0, vhi);
  }
  const Y = niceTicks(vlo, vhi, Math.max(3, Math.min(6, Math.round(H / (fs * 4)))));
  const X = isScatter ? niceTicks(xlo, xhi, Math.max(3, Math.min(6, Math.round(W / (fs * 5))))) : null;
  const ylabs = Y.ticks.map((v) => fmtTick(v, Y.ticks));
  const xlabs = X ? X.ticks.map((v) => fmtTick(v, X.ticks)) : groups.map((g) => g.name);

  // Margins.
  const gap = fs * 0.4;
  let left = (spec.yLabel ? fs * 1.25 + gap : 0) + Math.max(...ylabs.map((s) => textW(s, fs))) + tick + gap + lw;
  const top = (spec.title ? fs * 1.15 * 1.3 + gap : fs * 0.6) + (isScatter && series.length > 1 ? 0 : 0);
  const right = isScatter ? Math.max(fs * 0.8, textW(xlabs[xlabs.length - 1] ?? '', fs) / 2) : fs * 0.4;
  let band = isScatter ? 0 : (W - left - right) / groups.length;
  const widest = Math.max(...xlabs.map((s) => textW(s, fs)));
  const tilt = !isScatter && widest > band * 0.92;
  if (tilt) {
    // The first tilted label must not run off the left edge.
    const reach = textW(xlabs[0], fs) * 0.71 + fs * 0.5;
    const need = reach - band / 2;
    if (need > left) {
      left = Math.min(need, W * 0.45);
      band = (W - left - right) / groups.length;
    }
  }
  const xLabH = tilt ? widest * 0.71 + fs * 0.71 : fs;
  const bottom = tick + gap + xLabH + (spec.xLabel ? gap + fs * 1.2 : 0) + lw;
  const px0 = left;
  const px1 = W - right;
  const py0 = top;
  const py1 = H - bottom;
  if (px1 - px0 < 10 || py1 - py0 < 10) return { svg: empty(W, H, spec), note: 'The chart is too small for this font size.' };
  const sy = (v: number) => py1 - ((v - Y.lo) / (Y.hi - Y.lo)) * (py1 - py0);
  const sx = (v: number) => px0 + ((v - X!.lo) / (X!.hi - X!.lo)) * (px1 - px0);
  const cx = (i: number) => px0 + band * (i + 0.5);

  // Axes.
  const ax: string[] = [];
  ax.push(`<path d="M${f(px0)} ${f(py0)}V${f(py1)}${isScatter ? `H${f(px1)}` : `H${f(px1)}`}" fill="none" stroke="#000000" stroke-width="${lw}" stroke-linecap="square"/>`);
  const yt = Y.ticks.map((v) => `M${f(px0)} ${f(sy(v))}h${-tick}`).join('');
  ax.push(`<path d="${yt}" stroke="#000000" stroke-width="${lw}"/>`);
  Y.ticks.forEach((v, i) => ax.push(text(px0 - tick - gap, sy(v) + fs * 0.35, ylabs[i], { anchor: 'end' })));
  if (X) {
    ax.push(`<path d="${X.ticks.map((v) => `M${f(sx(v))} ${f(py1)}v${tick}`).join('')}" stroke="#000000" stroke-width="${lw}"/>`);
    X.ticks.forEach((v, i) => ax.push(text(sx(v), py1 + tick + gap + fs * 0.75, xlabs[i], { anchor: 'middle' })));
  } else {
    ax.push(`<path d="${groups.map((_, i) => `M${f(cx(i))} ${f(py1)}v${tick}`).join('')}" stroke="#000000" stroke-width="${lw}"/>`);
    groups.forEach((g, i) => {
      if (tilt) {
        const x = cx(i);
        const y = py1 + tick + gap * 0.6;
        ax.push(`<text x="${f(x)}" y="${f(y + fs * 0.7)}" text-anchor="end" font-size="${f(fs)}" transform="rotate(-45 ${f(x)} ${f(y)})">${esc(g.name)}</text>`);
      } else ax.push(text(cx(i), py1 + tick + gap + fs * 0.75, g.name, { anchor: 'middle' }));
    });
  }
  if (spec.yLabel) ax.push(text(fs * 0.95, (py0 + py1) / 2, spec.yLabel, { anchor: 'middle', rot: true, id: 'ylabel' }));
  if (spec.xLabel) ax.push(text((px0 + px1) / 2, H - fs * 0.3, spec.xLabel, { anchor: 'middle', id: 'xlabel' }));
  if (spec.title) ax.push(text((px0 + px1) / 2, fs * 1.15, spec.title, { anchor: 'middle', size: fs * 1.15, weight: 'bold', id: 'title' }));

  const r = Math.max(1, fs * 0.22);
  const dot = (x: number, y: number, c: string) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}" stroke="${mix(c, 0.45, '#000000')}" stroke-width="0.3"/>`;
  const dotsFor = (g: Group, i: number, c: string, halfW: number) => {
    const ys = g.values.map(sy);
    const off = swarm(ys, r, halfW);
    return `<g>${ys.map((y, k) => dot(cx(i) + off[k], y, c)).join('')}</g>`;
  };

  if (spec.kind === 'bar') {
    groups.forEach((g, i) => {
      const c = color(i);
      const m = mean(g.values);
      const e = errorOf(g.values, spec.error);
      const bw = band * 0.62;
      const y0 = sy(Math.max(Y.lo, Math.min(Y.hi, 0)));
      const ym = sy(m);
      parts.push(`<rect x="${f(cx(i) - bw / 2)}" y="${f(Math.min(y0, ym))}" width="${f(bw)}" height="${f(Math.abs(y0 - ym))}" fill="${spec.dots ? mix(c, 0.6) : c}" stroke="${c}" stroke-width="${lw}"/>`);
      if (spec.dots) parts.push(dotsFor(g, i, c, bw * 0.38));
      if (e > 0) {
        const cap = bw * 0.18;
        parts.push(`<path d="M${f(cx(i))} ${f(sy(m - e))}V${f(sy(m + e))}M${f(cx(i) - cap)} ${f(sy(m + e))}h${f(2 * cap)}M${f(cx(i) - cap)} ${f(sy(m - e))}h${f(2 * cap)}" stroke="#000000" stroke-width="${lw}" fill="none"/>`);
      }
    });
  } else if (spec.kind === 'box') {
    groups.forEach((g, i) => {
      const c = color(i);
      const b = boxStats(g.values);
      const bw = band * 0.55;
      const x0 = cx(i) - bw / 2;
      const ink = mix(c, 0.35, '#000000');
      parts.push(`<path d="M${f(cx(i))} ${f(sy(b.q3))}V${f(sy(b.hi))}M${f(cx(i))} ${f(sy(b.q1))}V${f(sy(b.lo))}M${f(cx(i) - bw / 4)} ${f(sy(b.hi))}h${f(bw / 2)}M${f(cx(i) - bw / 4)} ${f(sy(b.lo))}h${f(bw / 2)}" stroke="${ink}" stroke-width="${lw}" fill="none"/>`);
      parts.push(`<rect x="${f(x0)}" y="${f(sy(b.q3))}" width="${f(bw)}" height="${f(Math.max(0.1, sy(b.q1) - sy(b.q3)))}" fill="${mix(c, 0.55)}" stroke="${ink}" stroke-width="${lw}"/>`);
      parts.push(`<path d="M${f(x0)} ${f(sy(b.median))}h${f(bw)}" stroke="${ink}" stroke-width="${lw * 2}"/>`);
      if (spec.dots) parts.push(dotsFor(g, i, c, bw * 0.42));
      else if (b.outliers.length) parts.push(`<g>${b.outliers.map((v) => `<circle cx="${f(cx(i))}" cy="${f(sy(v))}" r="${f(r)}" fill="none" stroke="${ink}" stroke-width="0.5"/>`).join('')}</g>`);
    });
  } else if (spec.kind === 'violin') {
    const dens = groups.map((g) => kde(g.values, Y.lo, Y.hi));
    // Same scale for every violin: area reflects density, not group size.
    const dmax = Math.max(...dens.flat().map((d) => d[1]));
    groups.forEach((g, i) => {
      const c = color(i);
      const ink = mix(c, 0.35, '#000000');
      const half = band * 0.42;
      const lo = Math.min(...g.values);
      const hi = Math.max(...g.values);
      const span = (hi - lo) * 0.25 || 1;
      // Trim the tails a little past the data.
      const pts = dens[i].filter(([y]) => y >= lo - span && y <= hi + span);
      if (pts.length < 2) return;
      const rightSide = pts.map(([y, d]) => `${f(cx(i) + (d / dmax) * half)} ${f(sy(y))}`);
      const leftSide = pts.map(([y, d]) => `${f(cx(i) - (d / dmax) * half)} ${f(sy(y))}`).reverse();
      parts.push(`<path d="M${rightSide.join('L')}L${leftSide.join('L')}Z" fill="${mix(c, 0.55)}" stroke="${ink}" stroke-width="${lw}" stroke-linejoin="round"/>`);
      const b = boxStats(g.values);
      if (spec.dots) parts.push(dotsFor(g, i, c, half * 0.5));
      parts.push(`<path d="M${f(cx(i))} ${f(sy(b.q3))}V${f(sy(b.q1))}" stroke="#000000" stroke-width="${lw * 2.4}"/>`);
      parts.push(`<circle cx="${f(cx(i))}" cy="${f(sy(b.median))}" r="${f(Math.max(0.9, lw * 1.3))}" fill="#ffffff" stroke="#000000" stroke-width="0.4"/>`);
    });
  } else {
    series.forEach((s, i) => {
      const c = color(i);
      parts.push(`<g>${s.points.map(([x, y]) => dot(sx(x), sy(y), c)).join('')}</g>`);
      const fit = spec.fit ? linearFit(s.points) : null;
      if (fit) {
        const xs = s.points.map((p) => p[0]);
        const a = Math.min(...xs);
        const b = Math.max(...xs);
        parts.push(`<path d="M${f(sx(a))} ${f(sy(fit.a + fit.b * a))}L${f(sx(b))} ${f(sy(fit.a + fit.b * b))}" stroke="${c}" stroke-width="${lw}" fill="none"/>`);
      }
    });
    // Legend (several series) and R².
    const lines: string[] = [];
    series.forEach((s, i) => {
      const fit = spec.fit ? linearFit(s.points) : null;
      const r2 = fit ? `R² = ${fit.r2.toFixed(2)}` : '';
      const label = series.length > 1 ? `${s.name}${r2 ? `  ${r2}` : ''}` : r2;
      if (!label) return;
      const y = py0 + fs * (0.9 + 1.2 * lines.length);
      lines.push(series.length > 1 ? dot(px0 + fs * 0.9, y - fs * 0.33, color(i)) + text(px0 + fs * 1.5, y, label) : text(px0 + fs * 0.6, y, label));
    });
    parts.push(...lines);
  }

  const n = isScatter ? series.map((s) => s.points.length) : groups.map((g) => g.values.length);
  const note = isScatter
    ? `${series.length} series, ${n.reduce((a, b) => a + b, 0)} points`
    : `${groups.length} groups, n = ${n.join(', ')}${spec.kind === 'bar' && spec.error !== 'none' ? ` · bars: mean ± ${spec.error === 'ci95' ? '95% CI' : spec.error.toUpperCase()}` : spec.kind === 'box' ? ' · box: quartiles, whiskers 1.5 × IQR' : spec.kind === 'violin' ? ' · line: quartiles, dot: median' : ''}`;
  return { svg: wrap(W, H, spec, parts.join('') + ax.join('')), note };
}

function wrap(W: number, H: number, spec: ChartSpec, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(spec.widthMm)}mm" height="${f(spec.heightMm)}mm" viewBox="0 0 ${f(W)} ${f(H)}" font-family="Arimo, Arial, Helvetica, sans-serif" fill="#000000">${body}</svg>`;
}
const empty = (W: number, H: number, spec: ChartSpec) => wrap(W, H, spec, `<rect width="${f(W)}" height="${f(H)}" fill="#f5f5f5"/>`);

/** Short legend sentence describing what the chart shows. */
export function chartLegend(spec: ChartSpec): string {
  if (spec.kind === 'bar') return spec.error === 'none' ? 'Bars show the mean; dots are individual values.' : `Bars show mean ± ${spec.error === 'ci95' ? '95% confidence interval' : spec.error === 'sd' ? 'SD' : 'SEM'}${spec.dots ? '; dots are individual values' : ''}.`;
  if (spec.kind === 'box') return 'Boxes show the median and quartiles; whiskers extend to the furthest values within 1.5 × IQR.';
  if (spec.kind === 'violin') return 'Violins show the kernel density (Gaussian, Silverman bandwidth); the bar marks the quartiles and the dot the median.';
  return spec.fit ? 'Lines are least-squares fits.' : '';
}

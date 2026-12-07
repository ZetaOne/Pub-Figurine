<script lang="ts">
  // Per-panel non-destructive image operations (GIMP-style), run by the WASM engine.
  import { resetCrop } from '../lib/actions';
  import { OPS, describeOps, needsDisclosure, processedDims, specFor, type AdjustOp, type Field } from '../lib/adjust';
  import { getAsset, previewStep, renderPixels } from '../lib/assets';
  import { autoLevels, trimBounds, whiteBalanceGains } from '../lib/engine';
  import type { ImageItem } from '../lib/model';
  import { editor } from '../lib/store.svelte';

  let { item }: { item: ImageItem } = $props();

  const ops = $derived(item.adjust ?? []);
  const groups = [...new Set(OPS.map((o) => o.group))];
  let open = $state<number | null>(null);
  let msg = $state('');

  const dims = () => {
    const meta = getAsset(item.assetId)?.meta;
    return meta ? processedDims(meta, item.adjust).join('x') : '';
  };
  /** Commit; if a rotation changed the source dimensions, reset the crop. */
  function change(before: string) {
    if (dims() !== before) resetCrop(item);
    else editor.commit();
  }

  function add(op: string) {
    const spec = specFor(op);
    if (!spec) return;
    const before = dims();
    item.adjust = [...ops, spec.defaults()];
    open = item.adjust.length - 1;
    change(before);
  }
  function remove(i: number) {
    const before = dims();
    item.adjust = ops.filter((_, j) => j !== i);
    if (!item.adjust.length) item.adjust = undefined;
    open = null;
    change(before);
  }
  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= ops.length) return;
    const a = [...ops];
    [a[i], a[j]] = [a[j], a[i]];
    item.adjust = a;
    open = j;
    editor.commit();
  }

  const hex = (c: unknown) => '#' + (c as number[]).map((v) => v.toString(16).padStart(2, '0')).join('');
  const fromHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

  function setField(op: AdjustOp, f: Field, v: unknown, commit: boolean) {
    const before = commit ? dims() : '';
    op[f.key] = v;
    if (commit) change(before);
  }

  /** Pixels of this panel *before* the operation at index i (preview resolution). */
  function pixelsBefore(i: number) {
    const meta = getAsset(item.assetId)?.meta;
    if (!meta) return null;
    const step = previewStep(meta);
    const snap = { ...($state.snapshot(item) as ImageItem), adjust: ops.slice(0, i).map((o) => ({ ...o })) };
    return { ...renderPixels(snap, step), step };
  }

  async function pickColour(op: AdjustOp) {
    const ED = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!ED) {
      msg = 'Your browser has no eyedropper — use “Corner colour” or the colour box.';
      return;
    }
    try {
      const r = await new ED().open();
      op.color = fromHex(r.sRGBHex);
      editor.commit();
    } catch {
      /* cancelled */
    }
  }
  function cornerColour(op: AdjustOp, i: number) {
    const px = pixelsBefore(i);
    if (!px) return;
    op.color = [px.data[0], px.data[1], px.data[2]];
    editor.commit();
  }
  function autoLevelsOp(op: AdjustOp, i: number) {
    const px = pixelsBefore(i);
    if (!px) return;
    const [lo, hi] = autoLevels(px.data, 0.001);
    op.black = Math.round(lo);
    op.white = Math.round(hi);
    editor.commit();
  }
  function autoWb(op: AdjustOp, i: number) {
    const px = pixelsBefore(i);
    if (!px) return;
    const [r, g, b] = whiteBalanceGains(px.data);
    Object.assign(op, { r: +r.toFixed(3), g: +g.toFixed(3), b: +b.toFixed(3) });
    editor.commit();
  }
  function trim() {
    const px = pixelsBefore(ops.length);
    if (!px) return;
    const [x, y, w, h] = trimBounds(px.data, px.w, px.h, 12);
    if (!w || !h) {
      msg = 'Nothing to trim.';
      return;
    }
    const k = px.step;
    const meta = getAsset(item.assetId)!.meta;
    const [W, H] = processedDims(meta, item.adjust);
    item.crop = { x: x * k, y: y * k, w: Math.min(W - x * k, w * k), h: Math.min(H - y * k, h * k) };
    item.h = item.w * (item.crop.h / item.crop.w);
    editor.commit();
    msg = 'Cropped to content.';
  }

  // ---- curves editor ----
  let dragPt: { op: AdjustOp; i: number } | null = null;
  function curvePath(pts: number[][]) {
    // Draw the polyline through the points (engine uses a smooth monotone curve).
    return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x / 255) * 120},${120 - (y / 255) * 120}`).join(' ');
  }
  function curveMove(e: PointerEvent) {
    if (!dragPt) return;
    const svg = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const pts = dragPt.op.points as number[][];
    const i = dragPt.i;
    const lo = i === 0 ? 0 : pts[i - 1][0] + 1;
    const hi = i === pts.length - 1 ? 255 : pts[i + 1][0] - 1;
    const x = Math.max(lo, Math.min(hi, Math.round(((e.clientX - svg.left) / svg.width) * 255)));
    const y = Math.max(0, Math.min(255, Math.round((1 - (e.clientY - svg.top) / svg.height) * 255)));
    pts[i] = [x, y];
  }
  function curveAdd(e: MouseEvent, op: AdjustOp) {
    if (dragPt) return;
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * 255);
    const y = Math.round((1 - (e.clientY - r.top) / r.height) * 255);
    const pts = op.points as number[][];
    if (pts.some((p) => Math.abs(p[0] - x) < 6)) return;
    op.points = [...pts, [x, y]].sort((a, b) => a[0] - b[0]);
    editor.commit();
  }

  const provenance = $derived(describeOps(item.adjust));
</script>

<div class="adjust">
  <select
    value=""
    onchange={(e) => {
      add(e.currentTarget.value);
      e.currentTarget.value = '';
    }}
    aria-label="Add an image operation"
  >
    <option value="" disabled>+ Add operation…</option>
    {#each groups as g (g)}
      <optgroup label={g}>
        {#each OPS.filter((o) => o.group === g) as o (o.op)}<option value={o.op}>{o.label}</option>{/each}
      </optgroup>
    {/each}
  </select>
  <button class="small" onclick={trim} title="Crop away uniform margins (after the operations)">Trim margins</button>

  {#each ops as op, i (i)}
    {@const spec = specFor(op.op)}
    <div class="op" class:open={open === i}>
      <div class="head">
        <button class="name" onclick={() => (open = open === i ? null : i)}>{open === i ? '▾' : '▸'} {spec?.label ?? op.op}</button>
        <button class="icon" title="Move up" disabled={i === 0} onclick={() => move(i, -1)}>↑</button>
        <button class="icon" title="Move down" disabled={i === ops.length - 1} onclick={() => move(i, 1)}>↓</button>
        <button class="icon" title="Remove" onclick={() => remove(i)}>✕</button>
      </div>
      {#if open === i && spec}
        {#if spec.hint}<p class="note">{spec.hint}</p>{/if}
        {#each spec.fields as f (f.key)}
          {#if f.kind === 'range'}
            <label class="range">
              <span>{f.label}</span>
              <input
                type="range"
                min={f.min}
                max={f.max}
                step={f.step}
                value={op[f.key] as number}
                oninput={(e) => setField(op, f, +e.currentTarget.value, false)}
                onchange={(e) => setField(op, f, +e.currentTarget.value, true)}
              />
              <input
                class="num"
                type="number"
                min={f.min}
                max={f.max}
                step={f.step}
                value={op[f.key] as number}
                onchange={(e) => setField(op, f, +e.currentTarget.value, true)}
              />
            </label>
          {:else if f.kind === 'color'}
            <div class="row">
              <span>{f.label}</span>
              <input type="color" value={hex(op.color)} onchange={(e) => setField(op, f, fromHex(e.currentTarget.value), true)} />
              <button class="small" onclick={() => pickColour(op)} title="Pick a colour from the screen">Pick</button>
              <button class="small" onclick={() => cornerColour(op, i)} title="Use the top-left pixel (usually the background)">Corner colour</button>
            </div>
          {:else if f.kind === 'bool'}
            <label class="check"><input type="checkbox" checked={!!op[f.key]} onchange={(e) => setField(op, f, e.currentTarget.checked, true)} /> {f.label}</label>
          {/if}
        {/each}
        {#if op.op === 'levels'}<button class="small" onclick={() => autoLevelsOp(op, i)}>Auto levels</button>{/if}
        {#if op.op === 'white_balance'}<button class="small" onclick={() => autoWb(op, i)}>Auto (grey world)</button>{/if}
        {#if op.op === 'curves'}
          <svg
            class="curve"
            viewBox="0 0 120 120"
            role="presentation"
            onpointermove={curveMove}
            onpointerup={() => {
              if (dragPt) editor.commit();
              dragPt = null;
            }}
            ondblclick={(e) => curveAdd(e, op)}
          >
            <path d="M0,120 L120,0" class="diag" />
            <path d={curvePath(op.points as number[][])} class="line" />
            {#each op.points as number[][] as p, pi (pi)}
              <circle
                cx={(p[0] / 255) * 120}
                cy={120 - (p[1] / 255) * 120}
                r="4"
                role="presentation"
                onpointerdown={(e) => {
                  (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                  dragPt = { op, i: pi };
                }}
              />
            {/each}
          </svg>
          <p class="note">Drag points; double-click to add one.</p>
        {/if}
      {/if}
    </div>
  {/each}

  {#if msg}<p class="note">{msg}</p>{/if}
  {#if needsDisclosure(item.adjust)}
    <p class="disclose">
      Non-linear processing — journals require it to be described in the legend/methods and applied equally to compared images:
      <code>{provenance}</code>
      <button class="small" onclick={() => navigator.clipboard?.writeText(provenance)}>Copy</button>
    </p>
  {/if}
</div>

<style>
  .adjust {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .op {
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 6px;
    padding: 4px 6px;
  }
  .head {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .name {
    flex: 1;
    text-align: left;
    border: none;
    background: none;
    font-weight: 600;
    padding: 2px;
  }
  .icon {
    padding: 0 6px;
  }
  .range {
    display: grid;
    grid-template-columns: 72px 1fr 58px;
    align-items: center;
    gap: 6px;
    font-size: 12px;
  }
  .num {
    width: 58px;
  }
  .row {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    flex-wrap: wrap;
  }
  .curve {
    width: 160px;
    height: 160px;
    background: #f9fafb;
    border: 1px solid var(--border, #e5e7eb);
    touch-action: none;
  }
  .curve .diag {
    stroke: #d1d5db;
    stroke-width: 0.5;
    fill: none;
  }
  .curve .line {
    stroke: var(--accent);
    stroke-width: 1.2;
    fill: none;
  }
  .curve circle {
    fill: white;
    stroke: var(--accent);
    cursor: grab;
  }
  .note {
    font-size: 11px;
    color: var(--muted);
    margin: 2px 0;
  }
  .disclose {
    font-size: 11px;
    color: #b45309;
  }
  .disclose code {
    display: block;
    color: var(--text, #111);
    margin: 4px 0;
    word-break: break-word;
  }
</style>

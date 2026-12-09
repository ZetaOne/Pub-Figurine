<svelte:options namespace="svg" />

<script lang="ts">
  // Drawing ROIs on an image panel. Polygon / segmented line / points: click to add,
  // double-click or Enter to finish (a click on the first point closes a polygon).
  // Freehand, rectangle, oval, line: drag. Esc stops drawing.
  import { uid, type ImageItem, type Roi } from '../lib/model';
  import { thin, toSource } from '../lib/rois';
  import { editor } from '../lib/store.svelte';

  let { item, toMm, scale }: { item: ImageItem; toMm: (e: { clientX: number; clientY: number }) => { x: number; y: number }; scale: number } = $props();
  const kind = $derived(editor.roiDraw!.kind);
  let pts = $state<[number, number][]>([]);
  let hover = $state<[number, number] | null>(null);
  let dragging = false;

  const COLORS = ['#ffff00', '#00ffff', '#ff00ff', '#00ff00', '#ff8800', '#ffffff'];

  function at(e: PointerEvent | MouseEvent): [number, number] {
    const p = toMm(e);
    return [Math.min(item.x + item.w, Math.max(item.x, p.x)), Math.min(item.y + item.h, Math.max(item.y, p.y))];
  }

  function finish(close = true) {
    let p = thin(pts, 0.4 / scale);
    pts = [];
    hover = null;
    const need = kind === 'point' ? 1 : kind === 'polygon' ? 3 : 2;
    if (p.length < need) return;
    if (kind === 'rect' || kind === 'oval' || kind === 'line') p = [p[0], p[p.length - 1]];
    if (kind === 'freehand' && close) p = thin(p, 1.2 / scale);
    // Assign, then read back: `??=` would return the plain array, not the reactive one.
    if (!item.rois) item.rois = [];
    const list = item.rois;
    const roi: Roi = {
      id: uid(),
      kind,
      pts: p.map((q) => toSource(item, q).map((v) => +v.toFixed(2)) as [number, number]),
      name: `${kind === 'point' ? 'Points' : 'ROI'} ${list.length + 1}`,
      color: COLORS[list.length % COLORS.length],
      widthPt: 0.75,
    };
    list.push(roi);
    editor.commit();
  }

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p = at(e);
    if (kind === 'polygon' || kind === 'polyline' || kind === 'point') {
      if (kind === 'polygon' && pts.length >= 3 && Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < 6 / scale) return finish();
      pts = [...pts, p];
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    dragging = true;
    pts = [p, p];
  }

  function move(e: PointerEvent) {
    const p = at(e);
    hover = p;
    if (!dragging) return;
    if (kind === 'freehand') pts = [...pts, p];
    else pts = [pts[0], p];
  }

  function up() {
    if (!dragging) return;
    dragging = false;
    finish();
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (pts.length && (kind === 'point' || kind === 'polyline' || kind === 'polygon')) finish();
      else editor.roiDraw = null;
      pts = [];
      e.stopImmediatePropagation();
      e.preventDefault();
    } else if (e.key === 'Enter') {
      finish();
      e.stopImmediatePropagation();
      e.preventDefault();
    } else if (e.key === 'Backspace' && pts.length) {
      pts = pts.slice(0, -1);
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }

  const preview = $derived.by(() => {
    const p = kind === 'polygon' || kind === 'polyline' ? (hover && pts.length ? [...pts, hover] : pts) : pts;
    if (kind === 'rect' && p.length === 2) {
      const [[x1, y1], [x2, y2]] = p;
      return { rect: { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) } };
    }
    if (kind === 'oval' && p.length === 2) {
      const [[x1, y1], [x2, y2]] = p;
      return { oval: { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, rx: Math.abs(x2 - x1) / 2, ry: Math.abs(y2 - y1) / 2 } };
    }
    return { line: p.map(([x, y]) => `${x},${y}`).join(' ') };
  });
</script>

<svelte:window onkeydowncapture={key} />

<rect
  class="roicapture"
  x="-1000"
  y="-1000"
  width="3000"
  height="3000"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  ondblclick={(e) => { e.stopPropagation(); finish(); }}
  role="presentation"
/>
<rect class="roitarget" x={item.x} y={item.y} width={item.w} height={item.h} stroke-width={1.5 / scale} stroke-dasharray="{5 / scale} {3 / scale}" />
<g class="roiprev" stroke-width={1.5 / scale}>
  {#if preview.rect}
    <rect x={preview.rect.x} y={preview.rect.y} width={preview.rect.w} height={preview.rect.h} />
  {:else if preview.oval}
    <ellipse cx={preview.oval.cx} cy={preview.oval.cy} rx={preview.oval.rx} ry={preview.oval.ry} />
  {:else if kind !== 'point'}
    <polyline points={preview.line} />
  {/if}
  {#if kind === 'point' || kind === 'polygon' || kind === 'polyline'}
    {#each pts as [x, y], i (i)}
      <circle cx={x} cy={y} r={3 / scale} class:first={i === 0 && kind === 'polygon'} />
    {/each}
  {/if}
</g>

<style>
  .roicapture {
    fill: transparent;
    cursor: crosshair;
  }
  .roitarget {
    fill: none;
    stroke: #db2777;
    pointer-events: none;
  }
  .roiprev {
    fill: none;
    stroke: #db2777;
    pointer-events: none;
  }
  .roiprev circle {
    fill: #db2777;
  }
  .roiprev circle.first {
    fill: #fff;
  }
</style>

<script lang="ts">
  import { getAsset, svgSource } from '../lib/assets';
  import type { ImageItem } from '../lib/model';
  import { applyPlotEdits, boxThrough, isNeutral, normColor, outlineGeometry, plotColors, textUnits, toRoot, unitText, type PlotEdits } from '../lib/plotsvg';
  import { editor } from '../lib/store.svelte';

  let { item, onclose }: { item: ImageItem; onclose: () => void } = $props();

  // The dialog is opened for one panel: its plot does not change while it is open.
  // svelte-ignore state_referenced_locally
  const original = svgSource(item.assetId) ?? '';
  // svelte-ignore state_referenced_locally
  const meta = getAsset(item.assetId)?.meta;
  const W = meta?.width ?? 400, H = meta?.height ?? 300;
  const k = Math.min(620 / W, 470 / H);
  const dispW = Math.round(W * k), dispH = Math.round(H * k);

  // The original texts and colours: edits are keyed by these.
  const origLabels = (() => {
    const doc = new DOMParser().parseFromString(original, 'image/svg+xml');
    return doc.querySelector('parsererror') ? [] : textUnits(doc.documentElement).map(unitText);
  })();
  const colors = plotColors(original).sort((a, b) => Number(isNeutral(a.color)) - Number(isNeutral(b.color)) || b.count - a.count);

  const edited = $derived(applyPlotEdits(original, $state.snapshot(item.plotEdits) as PlotEdits | undefined));
  let host = $state<HTMLDivElement | null>(null);
  let root: SVGSVGElement | null = null;
  let units: Element[] = [];
  let sel = $state<{ kind: 'text'; i: number } | { kind: 'color'; c: string } | null>(null);
  let textInput = $state<HTMLInputElement | null>(null);

  const edits = (): PlotEdits => {
    if (!item.plotEdits) item.plotEdits = {};
    return item.plotEdits;
  };
  const textOf = (i: number) => item.plotEdits?.texts?.[i]?.text ?? origLabels[i] ?? '';
  const colorOf = (c: string) => item.plotEdits?.colors?.[c] ?? c;

  $effect(() => {
    const svg = edited;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    shadow.replaceChildren();
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return;
    const el = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
    el.setAttribute('width', String(dispW));
    el.setAttribute('height', String(dispH));
    el.style.cssText = 'display:block;cursor:pointer;background:#fff';
    shadow.appendChild(el);
    root = el;
    units = textUnits(el);
    highlight();
  });
  $effect(() => {
    void sel;
    highlight();
  });

  function highlight() {
    if (!root) return;
    root.querySelector('#pf-hl')?.remove();
    if (sel?.kind !== 'text') return;
    const u = units[sel.i] as SVGGraphicsElement | undefined;
    const m = u && toRoot(root, u);
    if (!u || !m) return;
    const b = boxThrough(m, (({ x, y, width, height }) => ({ x, y, w: width, h: height }))(u.getBBox()));
    const vb = root.viewBox.baseVal;
    const pad = (vb && vb.width ? vb.width / dispW : 1) * 3;
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.id = 'pf-hl';
    for (const [a, v] of Object.entries({ x: b.x - pad, y: b.y - pad, width: b.w + 2 * pad, height: b.h + 2 * pad })) r.setAttribute(a, String(v));
    r.setAttribute('style', `fill:rgba(208,52,107,0.08);stroke:#d0346b;stroke-width:${pad / 2};pointer-events:none`);
    root.appendChild(r);
  }

  /** The text under the pointer: by its box, so clicks between glyph outlines count (smallest box wins). */
  function textAt(e: MouseEvent): number {
    const sc = root?.getScreenCTM();
    if (!root || !sc) return -1;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(sc.inverse());
    const vb = root.viewBox.baseVal;
    const pad = (vb && vb.width ? vb.width / dispW : 1) * 2;
    let best = -1, area = Infinity;
    units.forEach((u, i) => {
      const m = toRoot(root!, u as SVGGraphicsElement);
      if (!m) return;
      const g = (u as SVGGraphicsElement).getBBox();
      const b = boxThrough(m, { x: g.x, y: g.y, w: g.width, h: g.height });
      if (p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad && b.w * b.h < area) {
        best = i;
        area = b.w * b.h;
      }
    });
    return best;
  }

  /** The colour under the pointer, looking a few pixels around it so thin lines and small points are easy to hit. */
  function colorAt(e: MouseEvent): string | null {
    const sh = host?.shadowRoot;
    if (!sh || !root) return null;
    const offs = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [3, 3], [-3, -3], [3, -3], [-3, 3], [4, 0], [-4, 0], [0, 4], [0, -4]];
    let fallback: string | null = null;
    for (const [dx, dy] of offs) {
      const t = sh.elementFromPoint(e.clientX + dx, e.clientY + dy);
      if (!t || t === root || !root.contains(t) || t.id === 'pf-hl') continue;
      const cs = getComputedStyle(t);
      // A filled shape's fill, else (lines) its stroke.
      const c = normColor(cs.fill) ?? normColor(cs.stroke);
      if (!c) continue;
      if (c !== '#ffffff') return c;
      fallback ??= c;
    }
    return fallback;
  }

  function pick(e: MouseEvent) {
    if (!root) return;
    const i = textAt(e);
    if (i >= 0) {
      sel = { kind: 'text', i };
      queueMicrotask(() => textInput?.select());
      return;
    }
    const c = colorAt(e);
    if (!c) return (sel = null);
    // Back from the shown (possibly changed) colour to the original.
    const orig = Object.entries(item.plotEdits?.colors ?? {}).find(([, v]) => v === c)?.[0] ?? c;
    sel = { kind: 'color', c: orig };
  }

  function setText(i: number, value: string) {
    const ed = edits();
    if (!ed.texts) ed.texts = {};
    const texts = ed.texts;
    const prev = texts[i];
    if (value === origLabels[i]) delete texts[i];
    else if (prev) prev.text = value;
    else {
      const u = units[i] as SVGGraphicsElement | undefined;
      if (u && !u.querySelector('text') && u.localName !== 'text') {
        // Outlined text: redraw it as real text where the outlines were.
        const b = u.getBBox();
        // matplotlib: legend entries are left-aligned, y tick labels right-aligned, the rest centred.
        const anchor = u.closest('[id^="legend"]') ? 'start' : u.closest('[id^="ytick"]') ? 'end' : undefined;
        const g = outlineGeometry(origLabels[i], { x: b.x, y: b.y, w: b.width, h: b.height }, !!u.querySelector('[transform*="rotate"]'), anchor);
        const glyph = u.querySelector('use, path');
        const fill = (glyph && normColor(getComputedStyle(glyph).fill)) || '#000000';
        texts[i] = { text: value, ...g, fill };
      } else texts[i] = { text: value };
    }
    editor.commit();
  }

  function setColor(c: string, to: string) {
    const ed = edits();
    if (!ed.colors) ed.colors = {};
    if (to.toLowerCase() === c) delete ed.colors[c];
    else ed.colors[c] = to.toLowerCase();
    editor.commit();
  }

  function resetAll() {
    item.plotEdits = undefined;
    sel = null;
    editor.commit();
  }

  const nEdits = $derived(Object.keys(item.plotEdits?.texts ?? {}).length + Object.keys(item.plotEdits?.colors ?? {}).length);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dialog" role="dialog" aria-label="Edit plot">
    <div class="top">
      <h2>Edit plot</h2>
      <span class="hint">Click a label to change its text; click a line, bar or point to change that colour everywhere.</span>
    </div>
    <div class="body">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="view" style:width="{dispW}px" style:height="{dispH}px" bind:this={host} onclick={pick}></div>
      <div class="side">
        {#if sel?.kind === 'text'}
          {@const i = sel.i}
          <div class="selbox">
            <div class="cap">Selected text</div>
            <input bind:this={textInput} value={textOf(i)} onchange={(e) => setText(i, e.currentTarget.value)} />
            {#if textOf(i) !== origLabels[i]}<button class="small" onclick={() => setText(i, origLabels[i])}>Restore “{origLabels[i]}”</button>{/if}
          </div>
        {:else if sel?.kind === 'color'}
          {@const c = sel.c}
          <div class="selbox">
            <div class="cap">Selected colour</div>
            <div class="crow">
              <span class="sw" style:background={c}></span> →
              <input type="color" value={colorOf(c)} onchange={(e) => setColor(c, e.currentTarget.value)} />
              <code>{colorOf(c)}</code>
            </div>
          </div>
        {/if}

        <div class="cap">Colours ({colors.length})</div>
        <div class="colors">
          {#each colors as { color, count } (color)}
            <label class="crow" class:on={sel?.kind === 'color' && sel.c === color} title="{count} use{count === 1 ? '' : 's'}">
              <span class="sw" style:background={color}></span> →
              <input type="color" value={colorOf(color)} onchange={(e) => setColor(color, e.currentTarget.value)} />
              <code>{color}</code>
            </label>
          {/each}
        </div>

        <div class="cap">Texts ({origLabels.length})</div>
        {#if origLabels.length}
          <div class="texts">
            {#each origLabels as l, i (i)}
              <input class:on={sel?.kind === 'text' && sel.i === i} class:changed={textOf(i) !== l} value={textOf(i)} title={l} onfocus={() => (sel = { kind: 'text', i })} onchange={(e) => setText(i, e.currentTarget.value)} />
            {/each}
          </div>
        {:else}
          <p class="note">No texts found: this plot's text has no record of what it says (e.g. R's svg() device). Save it with text kept as text (svglite, or matplotlib with <code>svg.fonttype = 'none'</code>).</p>
        {/if}
      </div>
    </div>
    <div class="foot">
      <span class="note">Changes apply to this panel only and to the exported file; the original plot file is kept, so you can restore it at any time.</span>
      {#if nEdits}<button onclick={resetAll}>Restore original ({nEdits} change{nEdits === 1 ? '' : 's'})</button>{/if}
      <button class="primary" onclick={onclose}>Done</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.45);
    display: grid;
    place-items: center;
    z-index: 50;
  }
  .dialog {
    background: var(--panel);
    border-radius: 12px;
    padding: 18px 20px;
    width: min(1000px, 96vw);
    max-height: 94vh;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  .top {
    display: flex;
    align-items: baseline;
    gap: 14px;
  }
  h2 {
    margin: 0;
    font-size: 17px;
  }
  .hint,
  .note {
    font-size: 12px;
    color: var(--muted);
  }
  .body {
    display: flex;
    gap: 16px;
    min-height: 0;
  }
  .view {
    flex: none;
    border: 1px solid var(--line, #e5e7eb);
    border-radius: 6px;
    overflow: hidden;
    background: #fff;
  }
  .side {
    flex: 1;
    min-width: 230px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow: auto;
    max-height: 72vh;
  }
  .cap {
    font-size: 12px;
    font-weight: 600;
    color: var(--accent, #d0346b);
    margin-top: 4px;
  }
  .selbox {
    background: var(--hover, #fdf2f6);
    border-radius: 8px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .colors {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 200px;
    overflow: auto;
  }
  .crow {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    padding: 2px 4px;
    border-radius: 6px;
  }
  .crow.on {
    background: var(--hover, #fdf2f6);
    outline: 1px solid var(--accent, #d0346b);
  }
  .crow input[type='color'] {
    width: 34px;
    height: 22px;
    padding: 0;
    border: 1px solid #ccc;
    border-radius: 4px;
  }
  .sw {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    border: 1px solid rgba(0, 0, 0, 0.2);
    flex: none;
  }
  .texts {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .texts input {
    font-size: 12px;
    padding: 3px 6px;
  }
  .texts input.on {
    outline: 2px solid var(--accent, #d0346b);
  }
  .texts input.changed {
    font-weight: 600;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .foot .note {
    flex: 1;
  }
</style>

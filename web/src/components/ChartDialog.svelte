<script lang="ts">
  import { insertChart, updateChart } from '../lib/actions';
  import { CHART_KINDS, chartLegend, defaultSpec, EXAMPLE_DATA, EXAMPLE_SCATTER, groupsOf, parseTable, renderChart, seriesOf, type ChartSpec } from '../lib/chart';
  import type { ImageItem } from '../lib/model';
  import { PALETTES } from '../lib/palettes';
  import { editor } from '../lib/store.svelte';

  let { item, onclose }: { item?: ImageItem; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  const start: ChartSpec = item?.chart ? structuredClone($state.snapshot(item.chart) as ChartSpec) : { ...defaultSpec(), fontPt: editor.project.style.textSizePt || 7 };
  let spec = $state<ChartSpec>(start);
  const out = $derived(renderChart($state.snapshot(spec) as ChartSpec));
  const names = $derived.by(() => {
    const t = parseTable(spec.data);
    return spec.kind === 'scatter' ? seriesOf(t).map((s) => s.name) : groupsOf(t).map((g) => g.name);
  });
  let busy = $state(false);

  function setKind(k: ChartSpec['kind']) {
    // Swap in matching example data while the user has not pasted their own.
    if (k === 'scatter' && spec.data === EXAMPLE_DATA) spec.data = EXAMPLE_SCATTER;
    if (k !== 'scatter' && spec.data === EXAMPLE_SCATTER) spec.data = EXAMPLE_DATA;
    spec.kind = k;
  }
  function setPalette(name: string) {
    const p = PALETTES.find((q) => q.name === name);
    if (p) spec.colors = p.colors.filter((c) => c.toUpperCase() !== '#FFFFFF');
  }
  function setColor(i: number, c: string) {
    const cs = [...spec.colors];
    while (cs.length <= i) cs.push('#000000');
    cs[i] = c;
    spec.colors = cs;
  }
  async function done() {
    busy = true;
    try {
      const s = $state.snapshot(spec) as ChartSpec;
      if (item) await updateChart(item, s);
      else await insertChart(s);
      editor.flash(item ? 'Chart updated' : `Chart added · legend: ${chartLegend(s)}`, 6000);
      onclose();
    } catch (e) {
      editor.flash((e as Error).message, 8000);
    } finally {
      busy = false;
    }
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Plot builder">
    <div class="top">
      <h2>{item ? 'Edit chart' : 'New chart from data'}</h2>
      <div class="kinds" role="radiogroup" aria-label="Chart type">
        {#each CHART_KINDS as k (k.id)}
          <button role="radio" aria-checked={spec.kind === k.id} class:on={spec.kind === k.id} onclick={() => setKind(k.id)}>{k.label}</button>
        {/each}
      </div>
    </div>
    <div class="cols">
      <div class="form">
        <label class="data">
          <span>Data — paste from Excel, Prism, R or a CSV file</span>
          <textarea bind:value={spec.data} spellcheck="false" placeholder="One column per group with a header row, or two columns: group, value"></textarea>
        </label>
        <p class="hint">
          {#if spec.kind === 'scatter'}First numeric column is x; each other numeric column is a series (or x, y, group).{:else}One column per group (header = name), or long format: group, value.{/if}
        </p>
        <div class="grid">
          <label>Title<input bind:value={spec.title} placeholder="(none)" /></label>
          <label>Y axis<input bind:value={spec.yLabel} /></label>
          <label>X axis<input bind:value={spec.xLabel} placeholder="(none)" /></label>
          <label>Font (pt)<input type="number" min="4" max="24" step="0.5" bind:value={spec.fontPt} /></label>
          <label>Width (mm)<input type="number" min="15" max="400" step="1" bind:value={spec.widthMm} /></label>
          <label>Height (mm)<input type="number" min="15" max="400" step="1" bind:value={spec.heightMm} /></label>
        </div>
        <div class="row">
          {#if spec.kind === 'bar'}
            <label>Error bars
              <select bind:value={spec.error}>
                <option value="sem">Mean ± SEM</option>
                <option value="sd">Mean ± SD</option>
                <option value="ci95">Mean ± 95% CI</option>
                <option value="none">None</option>
              </select>
            </label>
          {/if}
          {#if spec.kind !== 'scatter'}
            <label class="check"><input type="checkbox" bind:checked={spec.dots} /> Show every value</label>
          {/if}
          {#if spec.kind === 'box' || spec.kind === 'violin' || spec.kind === 'scatter'}
            <label class="check"><input type="checkbox" bind:checked={spec.zero} /> Axis from 0</label>
          {/if}
          {#if spec.kind === 'scatter'}
            <label class="check"><input type="checkbox" bind:checked={spec.fit} /> Linear fit + R²</label>
          {/if}
        </div>
        <div class="row colours">
          <label>Palette
            <select onchange={(e) => setPalette(e.currentTarget.value)}>
              <option value="">Choose…</option>
              {#each PALETTES as p (p.name)}<option value={p.name}>{p.name}</option>{/each}
            </select>
          </label>
          {#each names as n, i (i)}
            <label class="sw" title={n}><input type="color" value={spec.colors[i % spec.colors.length] ?? '#000000'} oninput={(e) => setColor(i, e.currentTarget.value)} /><span>{n}</span></label>
          {/each}
        </div>
      </div>
      <div class="previewcol">
        <div class="preview" aria-label="Preview">{@html out.svg}</div>
        <p class="note">{out.note}</p>
        <p class="note">{chartLegend(spec)}</p>
      </div>
    </div>
    <div class="actions">
      <span class="muted">Vector chart with real text: it uses the figure font, and its texts and colours stay editable.</span>
      <span class="grow"></span>
      <button onclick={onclose}>Cancel</button>
      <button class="primary" onclick={done} disabled={busy || out.note.startsWith('Paste') || out.note.startsWith('The chart')}>{item ? 'Update chart' : 'Add to figure'}</button>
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
    padding: 18px 22px;
    width: min(1040px, 96vw);
    max-height: 94vh;
    overflow: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    flex: 1;
  }
  .kinds {
    display: flex;
    gap: 4px;
  }
  .kinds button.on {
    background: var(--accent, #2563eb);
    color: #fff;
    border-color: transparent;
  }
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 16px;
    margin-top: 12px;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
    color: var(--muted);
  }
  .data textarea {
    height: 170px;
    resize: vertical;
    font: 12px/1.45 'Cousine', monospace;
    color: var(--text, #111);
    tab-size: 12;
  }
  .hint {
    margin: -4px 0 0;
    font-size: 11.5px;
    color: var(--muted);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .grid input {
    min-width: 0;
  }
  .row {
    display: flex;
    gap: 12px;
    align-items: flex-end;
    flex-wrap: wrap;
  }
  label.check {
    flex-direction: row;
    align-items: center;
    gap: 5px;
    color: inherit;
    font-size: 12.5px;
  }
  .colours .sw {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    max-width: 120px;
  }
  .sw input {
    width: 26px;
    height: 22px;
    padding: 0;
    border: none;
    background: none;
  }
  .sw span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: inherit;
  }
  .previewcol {
    min-width: 0;
  }
  .preview {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #fff;
    padding: 12px;
    display: grid;
    place-items: center;
    height: 330px;
  }
  .preview :global(svg) {
    width: 100%;
    height: 100%;
  }
  .note {
    font-size: 12px;
    color: var(--muted);
    margin: 6px 2px 0;
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 14px;
    align-items: center;
  }
  .muted {
    color: var(--muted);
    font-size: 12px;
  }
  .grow {
    flex: 1;
  }
</style>

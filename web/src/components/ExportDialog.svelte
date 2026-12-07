<script lang="ts">
  import { defaultExportOptions, pixelSize, runExportJob, type ExportOptions } from '../lib/exporter';
  import { preflight } from '../lib/preflight';
  import { editor } from '../lib/store.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const saved = localStorage.getItem('pubfig.export');
  let o = $state<ExportOptions>({ ...defaultExportOptions(), ...(saved ? JSON.parse(saved) : {}) });
  let progress = $state('');
  let error = $state('');

  const raster = $derived(o.format === 'png' || o.format === 'tiff');
  const pages = $derived(o.pages === 'all' ? editor.project.pages : [editor.page]);
  const sizes = $derived(pages.map((p) => pixelSize(p, o.dpi)));
  const megapixels = $derived(Math.max(...sizes.map(([w, h]) => (w * h) / 1e6)));
  const errors = $derived(preflight(editor.project).filter((i) => i.level === 'error'));

  const DESCRIPTIONS: Record<string, string> = {
    pdf: 'Vector PDF. Text stays text with fonts embedded and subset; images kept at their native resolution.',
    png: 'Lossless raster at the chosen resolution, with DPI written into the file.',
    tiff: 'Raster TIFF with DPI tags — what most journals ask for in "final figure files".',
    svg: 'Editable vector SVG (for Illustrator/Inkscape). Uses the Arimo/Tinos fonts.',
    'svg-outlined': 'SVG with all text converted to paths — looks identical everywhere, text no longer editable.',
  };

  $effect(() => {
    if (o.format === 'png' && o.color === 'cmyk') o.color = 'rgb';
  });

  async function go() {
    error = '';
    localStorage.setItem('pubfig.export', JSON.stringify(o));
    try {
      await runExportJob($state.snapshot(editor.project) as typeof editor.project, editor.pageIndex, $state.snapshot(o), (m) => (progress = m));
      editor.flash('Export finished');
      onclose();
    } catch (e) {
      console.error(e);
      error = (e as Error).message;
    } finally {
      progress = '';
    }
  }
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && !progress && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Export">
    <h2>Export</h2>
    <div class="formats">
      {#each [['pdf', 'PDF'], ['tiff', 'TIFF'], ['png', 'PNG'], ['svg', 'SVG'], ['svg-outlined', 'SVG (outlined)']] as [v, l] (v)}
        <button class:active={o.format === v} onclick={() => (o.format = v as ExportOptions['format'])}>{l}</button>
      {/each}
    </div>
    <p class="desc">{DESCRIPTIONS[o.format]}</p>

    <div class="row">
      <span>Pages</span>
      <label><input type="radio" bind:group={o.pages} value="current" /> Current ({editor.page.name})</label>
      <label><input type="radio" bind:group={o.pages} value="all" /> All {editor.project.pages.length}</label>
    </div>

    {#if o.format === 'pdf'}
      <label class="row"><input type="checkbox" bind:checked={o.outlineText} /> Convert text to outlines</label>
      <label class="row"><input type="checkbox" bind:checked={o.pdfa} /> PDF/A-2b (archival)</label>
    {/if}

    {#if raster}
      <div class="row">
        <span>Resolution</span>
        {#each [300, 600, 1200] as d (d)}
          <label><input type="radio" bind:group={o.dpi} value={d} /> {d}</label>
        {/each}
        <input class="dpi" type="number" min="72" max="2400" step="50" bind:value={o.dpi} /> dpi
      </div>
      <div class="row">
        <span>Colour</span>
        <label><input type="radio" bind:group={o.color} value="rgb" /> RGB</label>
        {#if o.format === 'tiff'}<label><input type="radio" bind:group={o.color} value="cmyk" /> CMYK</label>{/if}
        <label><input type="radio" bind:group={o.color} value="gray" /> Grayscale</label>
        <label><input type="radio" bind:group={o.color} value="rgba" /> Transparent</label>
      </div>
      {#if o.format === 'tiff'}
        <div class="row">
          <span>Compression</span>
          <label><input type="radio" bind:group={o.compression} value="lzw" /> LZW</label>
          <label><input type="radio" bind:group={o.compression} value="deflate" /> ZIP</label>
          <label><input type="radio" bind:group={o.compression} value="packbits" /> PackBits</label>
          <label><input type="radio" bind:group={o.compression} value="none" /> None</label>
        </div>
      {/if}
      {#if o.color === 'cmyk'}
        <p class="note">CMYK uses a simple device conversion (no ICC profile). Colours, especially bright greens and blues, will shift — check the result.</p>
      {/if}
      <p class="size">
        {#each sizes as [w, h], i (i)}{w} × {h} px{i < sizes.length - 1 ? ', ' : ''}{/each}
        {#if megapixels > 100}<b class="warn"> — very large; may fail in the browser.</b>{/if}
      </p>
    {/if}

    {#if errors.length}
      <p class="warn">Preflight found {errors.length} problem(s) — see the left panel. You can still export.</p>
    {/if}
    {#if error}<p class="err">{error}</p>{/if}

    <div class="actions">
      {#if progress}<span class="progress">{progress}</span>{/if}
      <button onclick={onclose} disabled={!!progress}>Cancel</button>
      <button class="primary" onclick={go} disabled={!!progress}>Export</button>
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
    border-radius: 10px;
    padding: 20px 22px;
    width: min(560px, 92vw);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  h2 {
    margin: 0 0 12px;
    font-size: 18px;
  }
  .formats {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .formats button.active {
    background: var(--accent);
    color: white;
    border-color: var(--accent);
  }
  .desc {
    color: var(--muted);
    font-size: 12px;
    min-height: 32px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin: 8px 0;
    font-size: 13px;
  }
  .row > span:first-child {
    width: 88px;
    color: var(--muted);
  }
  .dpi {
    width: 72px;
  }
  .size {
    font-size: 12px;
    color: var(--muted);
  }
  .note {
    font-size: 12px;
    color: #b45309;
  }
  .warn {
    color: #b45309;
    font-size: 12px;
  }
  .err {
    color: #dc2626;
    font-size: 12px;
    white-space: pre-wrap;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
  }
  .progress {
    margin-right: auto;
    font-size: 12px;
    color: var(--muted);
  }
</style>

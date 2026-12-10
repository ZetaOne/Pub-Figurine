<script lang="ts">
  import { BUNDLED, colour, type Intent } from '../lib/colour.svelte';
  import { defaultExportOptions, pixelSize, runExportJob, softProof, type ExportOptions, copyPageImage, downloadLayout, downloadProvenance } from '../lib/exporter';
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
    pptx: 'PowerPoint, one slide per page at the page size. Text, panel letters, boxes, lines and arrows stay editable; panels, plots, icons and colour bars are pictures (plots and icons also as vectors in PowerPoint 2016 or later). Arimo/Tinos/Cousine become Arial/Times New Roman/Courier New, which have the same widths.',
    eps: 'Vector EPS (PostScript 3) for journals that still ask for it. Text becomes outlines; transparent parts (e.g. translucent boxes, gradients) are flattened to images at the resolution below.',
  };

  $effect(() => {
    if (o.format === 'png' && o.color === 'cmyk') o.color = 'rgb';
  });
  const usesCmyk = $derived((o.format === 'pdf' && o.pdfx) || (o.format === 'tiff' && o.color === 'cmyk'));

  let proofUrl = $state<{ before: string; after: string } | null>(null);
  let proofing = $state(false);
  let iccInput = $state<HTMLInputElement>();
  async function proof() {
    proofing = true;
    error = '';
    try {
      clearProof();
      proofUrl = await softProof($state.snapshot(editor.page) as typeof editor.page, $state.snapshot(editor.project) as typeof editor.project);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      proofing = false;
    }
  }
  function clearProof() {
    if (proofUrl) {
      URL.revokeObjectURL(proofUrl.before);
      URL.revokeObjectURL(proofUrl.after);
    }
    proofUrl = null;
  }
  async function uploadIcc(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    error = '';
    try {
      await colour.loadCustom(f);
      clearProof();
    } catch (err) {
      error = `That profile can't be used: ${(err as Error).message}`;
    }
    (e.currentTarget as HTMLInputElement).value = '';
  }
  function setProfile(id: string) {
    colour.set(id, colour.intent);
    clearProof();
  }
  function setIntent(i: Intent) {
    colour.set(colour.profile, i);
    clearProof();
  }

  async function copyImage() {
    error = '';
    progress = 'Rendering image…';
    try {
      await copyPageImage($state.snapshot(editor.project) as typeof editor.project, editor.pageIndex);
      editor.flash('Figure copied as an image — paste it into slides, documents or chat');
      onclose();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      progress = '';
    }
  }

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
      {#each [['pdf', 'PDF'], ['tiff', 'TIFF'], ['png', 'PNG'], ['svg', 'SVG'], ['svg-outlined', 'SVG (outlined)'], ['eps', 'EPS'], ['pptx', 'PowerPoint']] as [v, l] (v)}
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
      <div class="row">
        <span>Standard</span>
        <label><input type="radio" checked={!o.pdfa && !o.pdfx} onchange={() => ((o.pdfa = false), (o.pdfx = false))} /> Plain PDF</label>
        <label><input type="radio" checked={o.pdfa && !o.pdfx} onchange={() => ((o.pdfa = true), (o.pdfx = false))} /> PDF/A-2b (archival)</label>
        <label><input type="radio" checked={o.pdfx} onchange={() => ((o.pdfx = true), (o.pdfa = false))} /> PDF/X-4 (print)</label>
      </div>
      {#if o.pdfx}
        <p class="note">PDF/X-4: colours stay ICC-tagged sRGB and the print condition below is attached as the output intent; the printer converts to CMYK. Written to the PDF/X-4 rules, but not certified — run a preflight in Acrobat if your printer requires it.</p>
      {/if}
    {/if}

    {#if o.format === 'pptx'}
      <div class="row">
        <span>Pictures at</span>
        {#each [150, 300, 600] as d (d)}
          <label><input type="radio" bind:group={o.dpi} value={d} /> {d} dpi</label>
        {/each}
      </div>
    {/if}

    {#if o.format === 'eps'}
      <div class="row">
        <span>Flatten at</span>
        {#each [300, 600] as d (d)}
          <label><input type="radio" bind:group={o.dpi} value={d} /> {d} dpi</label>
        {/each}
      </div>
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

      <p class="size">
        {#each sizes as [w, h], i (i)}{w} × {h} px{i < sizes.length - 1 ? ', ' : ''}{/each}
        {#if megapixels > 100}<b class="warn"> — very large; may fail in the browser.</b>{/if}
      </p>
    {/if}

    {#if usesCmyk}
      <fieldset class="colour">
        <legend>CMYK colour profile</legend>
        <div class="row">
          <select value={colour.profile} onchange={(e) => setProfile((e.currentTarget as HTMLSelectElement).value)} aria-label="CMYK profile">
            {#each BUNDLED as b (b.id)}<option value={b.id}>{b.label}</option>{/each}
            {#if colour.hasCustom}<option value="custom">{colour.customName} (yours)</option>{/if}
          </select>
          <button onclick={() => iccInput?.click()} title="Use the .icc/.icm profile your printer or journal gave you">Load profile…</button>
          <input bind:this={iccInput} type="file" accept=".icc,.icm" hidden onchange={uploadIcc} />
        </div>
        <div class="row">
          <span>Intent</span>
          <select value={colour.intent} onchange={(e) => setIntent((e.currentTarget as HTMLSelectElement).value as Intent)} aria-label="Rendering intent">
            <option value="relative">Relative colorimetric (default)</option>
            <option value="perceptual">Perceptual</option>
            <option value="saturation">Saturation</option>
            <option value="absolute">Absolute colorimetric</option>
          </select>
          <button onclick={proof} disabled={proofing}>{proofing ? 'Proofing…' : 'Soft-proof page'}</button>
        </div>
        {#if colour.description}<p class="muted small">Loaded: {colour.description}</p>{/if}
        {#if colour.error}<p class="warn">{colour.error}</p>{/if}
        {#if proofUrl}
          <div class="proof">
            <figure><figcaption>Screen (sRGB)</figcaption><img src={proofUrl.before} alt="The page as shown on screen" /></figure>
            <figure><figcaption>Printed (simulated)</figcaption><img src={proofUrl.after} alt="Soft proof of the page in CMYK" /></figure>
          </div>
        {/if}
      </fieldset>
    {/if}

    {#if errors.length}
      <p class="warn">Preflight found {errors.length} problem(s) — see the left panel. You can still export.</p>
    {/if}
    {#if error}<p class="err">{error}</p>{/if}

    <div class="actions">
      {#if progress}<span class="progress">{progress}</span>{/if}
      <button class="side" onclick={copyImage} disabled={!!progress} title="Copy the current page as a 300 dpi PNG (Ctrl+Shift+C)">Copy image</button>
      <button class="side" onclick={() => downloadLayout(editor.project, editor.pageIndex)} disabled={!!progress} title="Panel sizes in mm and inches, so plotting scripts can save each plot at its final size">Panel sizes (JSON)</button>
      <button class="side" onclick={() => downloadProvenance($state.snapshot(editor.project) as typeof editor.project, 'csv')} disabled={!!progress} title="Every image's file, SHA-256, crop, display range and adjustments — for reviewers and data-integrity checks">Provenance (CSV)</button>
      <span class="grow"></span>
      <button onclick={onclose} disabled={!!progress}>Cancel</button>
      <button class="primary" onclick={go} disabled={!!progress}>Export</button>
    </div>
  </div>
</div>

<style>
  .grow {
    flex: 1;
  }
  .side {
    font-size: 12px;
  }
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
  .colour {
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 6px;
    margin: 10px 0;
    padding: 4px 10px 8px;
  }
  .colour legend {
    font-size: 12px;
    color: var(--muted);
  }
  .colour select {
    max-width: 330px;
  }
  .small {
    font-size: 11px;
    margin: 2px 0;
  }
  .proof {
    display: flex;
    gap: 8px;
  }
  .proof figure {
    margin: 0;
    flex: 1;
  }
  .proof figcaption {
    font-size: 11px;
    color: var(--muted);
  }
  .proof img {
    width: 100%;
    border: 1px solid var(--border, #e5e7eb);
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

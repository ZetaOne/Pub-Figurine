<script lang="ts">
  import { clearAssets } from '../lib/assets';
  import { newProject, type PosterTheme } from '../lib/model';
  import { applyTheme, buildPoster, parseTheme, posterSizes, THEME_KEYS, THEME_LABELS, THEMES, themeFile, type PosterLayout } from '../lib/poster';
  import { presetById } from '../lib/presets';
  import { download, safeName } from '../lib/project';
  import { renderPage } from '../lib/render';
  import { editor } from '../lib/store.svelte';
  import ColorField from './ColorField.svelte';

  let { onclose, tab: startTab = 'new' }: { onclose: () => void; tab?: 'new' | 'theme' } = $props();

  const CUSTOM_KEY = 'pubfig.posterThemes';
  const loadCustom = (): PosterTheme[] => {
    try {
      return (JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? '[]') as unknown[]).map((t) => parseTheme(JSON.stringify(t)));
    } catch {
      return [];
    }
  };
  let custom = $state<PosterTheme[]>(loadCustom());
  const allThemes = $derived([...THEMES, ...custom]);

  // svelte-ignore state_referenced_locally
  let tab = $state<'new' | 'theme'>(startTab);
  let layout = $state<PosterLayout>('columns');
  let presetId = $state('poster-a0');
  let columns = $state(3);
  let theme = $state<PosterTheme>({ ...(editor.page.theme ?? THEMES[0]) });
  let title = $state('A short, specific title that states the finding');
  let authors = $state('First Author¹, Second Author¹, Last Author²');
  let affiliations = $state('¹Department, University, City · ²Institute, City');
  let takeaway = $state('One sentence that a passer-by\nshould remember, with the\nkey result in plain words.');
  let qr = $state('https://doi.org/');
  let error = $state('');
  let themeInput = $state<HTMLInputElement>();

  const SIZES = ['poster-a0', 'poster-a0-land', 'poster-a1', 'poster-36x48', 'poster-48x36'];
  // The takeaway layout reads best in landscape.
  $effect(() => {
    if (layout === 'takeaway' && (presetById(presetId)?.widthMm ?? 0) < (presetById(presetId)?.heightMm ?? 0)) presetId = presetId === 'poster-36x48' ? 'poster-48x36' : 'poster-a0-land';
  });

  const opts = $derived({ layout, presetId, columns, theme, title, authors, affiliations, takeaway, qr, family: editor.project.style.fontFamily });
  const preview = $derived.by(() => {
    try {
      const p = newProject('preview');
      const page = buildPoster(opts);
      p.pages = [page];
      return renderPage(page, p, { mode: 'preview', source: () => null });
    } catch (e) {
      return `<p>${(e as Error).message}</p>`;
    }
  });
  const pagePreview = $derived.by(() => {
    if (tab !== 'theme') return '';
    const page = $state.snapshot(editor.page);
    applyTheme(page, theme);
    return renderPage(page, editor.project, { mode: 'preview', source: () => null });
  });
  const hasRoles = $derived(editor.page.items.some((i) => i.role));

  function create() {
    error = '';
    try {
      const page = buildPoster($state.snapshot(opts) as typeof opts);
      const pr = presetById(presetId)!;
      const S = posterSizes(pr.widthMm, pr.heightMm);
      const fresh = editor.project.pages.length === 1 && editor.page.items.length === 0;
      if (!fresh && !confirm('Start a new poster project? Your current figure is kept in Recent on the start page.')) return;
      if (!fresh) clearAssets();
      const p = newProject(title.split('\n')[0].slice(0, 60) || 'Poster');
      p.style.fontFamily = editor.project.style.fontFamily;
      p.pages = [page];
      p.style.minFontPt = pr.minFontPt ?? 24;
      p.style.textSizePt = S.body;
      p.style.labelSizePt = S.heading;
      p.style.minDpi = 150;
      editor.load(p);
      onclose();
    } catch (e) {
      error = (e as Error).message;
    }
  }

  function applyToPage() {
    applyTheme(editor.page, $state.snapshot(theme));
    editor.commit();
    onclose();
  }
  function saveTheme() {
    download(themeFile($state.snapshot(theme)), `${safeName(theme.name || 'theme')}.theme.json`, 'application/json');
  }
  function keepTheme() {
    const t = $state.snapshot(theme);
    custom = [...custom.filter((c) => c.name !== t.name), t];
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  }
  function removeTheme(t: PosterTheme) {
    custom = custom.filter((c) => c !== t);
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
  }
  async function importTheme(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = '';
    if (!f) return;
    error = '';
    try {
      theme = parseTheme(await f.text());
      keepTheme();
    } catch (err) {
      error = (err as Error).message;
    }
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Poster">
    <div class="top">
      <h2>Poster</h2>
      <div class="tabs">
        <button class:on={tab === 'new'} onclick={() => (tab = 'new')}>New poster</button>
        <button class:on={tab === 'theme'} onclick={() => (tab = 'theme')}>Theme of this page</button>
      </div>
    </div>
    <div class="cols">
      <div class="form">
        {#if tab === 'new'}
          <div class="layouts">
            <button class="card" class:on={layout === 'columns'} onclick={() => (layout = 'columns')}>
              <b>Columns</b><span>Title banner with logos, then sections in columns.</span>
            </button>
            <button class="card" class:on={layout === 'takeaway'} onclick={() => (layout = 'takeaway')}>
              <b>Big takeaway</b><span>One sentence in the middle for passers-by; details at the sides.</span>
            </button>
          </div>
          <div class="grid2">
            <label class="field">Size
              <select bind:value={presetId}>
                {#each SIZES as id (id)}<option value={id}>{presetById(id)?.name.replace('Poster ', '')}</option>{/each}
              </select>
            </label>
            {#if layout === 'columns'}
              <label class="field">Columns
                <select bind:value={columns}>{#each [2, 3, 4] as c (c)}<option value={c}>{c}</option>{/each}</select>
              </label>
            {/if}
          </div>
          <label class="field">Title<input bind:value={title} /></label>
          <label class="field">Authors<input bind:value={authors} /></label>
          <label class="field">Affiliations<input bind:value={affiliations} /></label>
          {#if layout === 'takeaway'}<label class="field">Takeaway (Enter for a new line)<textarea rows="3" bind:value={takeaway}></textarea></label>{/if}
          <label class="field">QR code link (empty: none)<input bind:value={qr} placeholder="https://doi.org/…" /></label>
        {/if}
        <h3>Theme</h3>
        <div class="themes">
          {#each allThemes as t, i (t.name + i)}
            <div class="sw-wrap">
              <button class="sw" class:on={theme.name === t.name} onclick={() => (theme = { ...t })} title={t.name}>
                <span style:background={t.background}><i style:background={t.banner}></i><i style:background={t.headingBar}></i><i style:background={t.takeaway}></i></span>
                {t.name}
              </button>
              {#if i >= THEMES.length}<button class="x" title="Remove this theme" onclick={() => removeTheme(t)}>×</button>{/if}
            </div>
          {/each}
        </div>
        <details>
          <summary>Edit colours</summary>
          <label class="field">Name<input bind:value={theme.name} /></label>
          <div class="colors">
            {#each THEME_KEYS as k (k)}
              <div class="field">{THEME_LABELS[k]}<ColorField bind:value={theme[k]} /></div>
            {/each}
          </div>
          <div class="btns">
            <button onclick={keepTheme} title="Keep in this browser's theme list">Keep theme</button>
            <button onclick={saveTheme} title="A small .json file to share, e.g. your institution's colours">Save theme file…</button>
            <button onclick={() => themeInput?.click()}>Open theme file…</button>
            <input bind:this={themeInput} type="file" accept=".json,application/json" hidden onchange={importTheme} />
          </div>
        </details>
        {#if error}<p class="error">{error}</p>{/if}
      </div>
      <div class="preview">
        {#if tab === 'new'}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html preview}
        {:else}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html pagePreview}
          {#if !hasRoles}<p class="note">This page has no poster parts, so only the page colour changes. Posters made here recolour their banner, headings, boxes and text.</p>{/if}
        {/if}
      </div>
    </div>
    <div class="actions">
      <button onclick={onclose}>Cancel</button>
      {#if tab === 'new'}
        <button class="primary" onclick={create}>Create poster</button>
      {:else}
        <button class="primary" onclick={applyToPage}>Apply to this page</button>
      {/if}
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
    width: min(1060px, 96vw);
    max-height: 94vh;
    overflow: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  h2 {
    margin: 0;
    font-size: 17px;
  }
  h3 {
    font-size: 13px;
    margin: 12px 0 6px;
  }
  .tabs {
    display: flex;
    gap: 4px;
  }
  .tabs button.on,
  .card.on,
  .sw.on {
    outline: 2px solid var(--accent);
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    margin-top: 14px;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .layouts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    gap: 2px;
    padding: 8px 10px;
    height: auto;
  }
  .card span {
    font-size: 11.5px;
    color: var(--muted);
    white-space: normal;
  }
  .grid2,
  .colors {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
  }
  .field input,
  .field textarea {
    width: 100%;
    box-sizing: border-box;
  }
  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 6px;
  }
  .sw-wrap {
    position: relative;
  }
  .sw {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    font-size: 12px;
    padding: 4px 6px;
    height: auto;
  }
  .sw span {
    display: flex;
    gap: 2px;
    padding: 3px;
    border: 1px solid #ccc;
    border-radius: 4px;
    flex: none;
  }
  .sw i {
    width: 9px;
    height: 14px;
    border-radius: 2px;
  }
  .x {
    position: absolute;
    right: -4px;
    top: -6px;
    padding: 0 5px;
    height: auto;
    border-radius: 50%;
  }
  details summary {
    cursor: pointer;
    font-size: 12.5px;
    margin: 4px 0;
  }
  .btns {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .preview {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    background: #e9ebef;
    border-radius: 8px;
    padding: 12px;
  }
  .preview :global(svg) {
    width: 100%;
    height: auto;
    max-height: 64vh;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
  }
  .note {
    font-size: 12px;
    color: var(--muted);
  }
  .error {
    color: #b91c1c;
    font-size: 12.5px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 14px;
  }
</style>

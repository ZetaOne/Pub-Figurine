<script lang="ts">
  import { onMount } from 'svelte';
  import { clearAssets, registerAsset } from '../lib/assets';
  import { newPage, newProject, type AssetMeta } from '../lib/model';
  import { PRESETS } from '../lib/presets';
  import { deleteRecent, listRecents, openRecent, type RecentEntry } from '../lib/project';
  import { editor } from '../lib/store.svelte';
  import { CATEGORIES, sampleUrl, TEMPLATES, templatePreview, templateProject, type Template } from '../lib/templates';
  import Icon from './Icon.svelte';
  import { deleteMine, listMine, minePreview, projectFromMine, type MyTemplate } from '../lib/myTemplates';

  let { onopen, onopenfile, hasCurrent }: { onopen: () => void; onopenfile: () => void; hasCurrent: boolean } = $props();

  let recents = $state<RecentEntry[]>([]);
  let busy = $state('');
  let blankPreset = $state('nature-double');
  let filter = $state('All');
  let mine = $state.raw<MyTemplate[]>(listMine());
  const minePreviews = $derived(new Map(mine.map((t) => [t.id, minePreview(t)])));

  function useMine(t: MyTemplate) {
    clearAssets();
    editor.load(projectFromMine(t));
    editor.flash(`“${t.name}” opened — drop images onto the panels`);
    onopen();
  }

  function removeMine(t: MyTemplate) {
    if (!confirm(`Delete your template “${t.name}”?`)) return;
    deleteMine(t.id);
    mine = listMine();
  }

  const previews = TEMPLATES.map((t) => templatePreview(t));
  const TAGS = ['All', ...CATEGORIES.filter((c) => TEMPLATES.some((t) => t.category === c))];

  onMount(async () => {
    recents = await listRecents().catch(() => []);
  });

  function blank() {
    const preset = PRESETS.find((p) => p.id === blankPreset)!;
    clearAssets();
    const p = newProject();
    p.pages = [newPage(preset.widthMm, preset.heightMm, preset.id)];
    if (preset.minFontPt) p.style.minFontPt = preset.minFontPt;
    if (preset.labelFormat) p.style.labelFormat = preset.labelFormat;
    if (preset.labelSizePt) p.style.labelSizePt = preset.labelSizePt;
    if (preset.minDpi) p.style.minDpi = preset.minDpi;
    editor.load(p, false);
    onopen();
  }

  async function useTemplate(t: Template, examples: boolean) {
    busy = t.id;
    try {
      clearAssets();
      const ids = new Map<string, string>();
      const assets: Record<string, AssetMeta> = {};
      if (examples) {
        for (const name of new Set(t.panels.map((p) => p.sample))) {
          const res = await fetch(sampleUrl(name));
          const meta = await registerAsset(new Uint8Array(await res.arrayBuffer()), `example-${name}`);
          ids.set(name, meta.id);
          assets[meta.id] = meta;
        }
      }
      const p = templateProject(t, (s) => ids.get(s) ?? null);
      p.assets = assets;
      editor.load(p);
      editor.flash(examples ? 'Template opened with example images — drop your own images onto panels to replace them' : 'Template opened — click or drop images onto the panels');
      onopen();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      busy = '';
    }
  }

  async function openR(r: RecentEntry) {
    busy = r.id;
    try {
      editor.load(await openRecent(r.id), false);
      onopen();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      busy = '';
    }
  }

  async function removeR(r: RecentEntry) {
    if (!confirm(`Remove “${r.name}” from this browser? Save a .pubfig first if you still need it.`)) return;
    await deleteRecent(r.id);
    recents = recents.filter((x) => x.id !== r.id);
  }

  function ago(iso: string): string {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
    return new Date(iso).toLocaleDateString();
  }

  const shown = $derived(TEMPLATES.map((t, i) => ({ t, svg: previews[i] })).filter(({ t }) => filter === 'All' || t.category === filter));
</script>

<div class="start">
  <section class="hero">
    <div class="hero-in">
      <div class="brand">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} width="56" height="56" alt="" />
        <div>
          <h1>Pub-Figurine</h1>
          <p>Publication figures in your browser. Nothing leaves your local computer.</p>
        </div>
      </div>
      <div class="actions">
        <div class="newbox">
          <select bind:value={blankPreset} aria-label="Page size for a blank figure">
            {#each PRESETS.filter((p) => p.id !== 'custom') as p (p.id)}<option value={p.id}>{p.group} · {p.name}</option>{/each}
          </select>
          <button class="primary big" onclick={blank}><Icon name="plus" size={18} /> Blank figure</button>
        </div>
        <button class="ghost big" onclick={onopenfile}><Icon name="open" size={18} /> Open .pubfig…</button>
        {#if hasCurrent}<button class="ghost big" onclick={onopen}><Icon name="redo" size={18} /> Back to editor</button>{/if}
      </div>
    </div>
  </section>

  <div class="body">
    {#if recents.length}
      <section>
        <h2>Recent figures <span class="muted">stored in this browser</span></h2>
        <div class="recents">
          {#each recents as r (r.id)}
            <div class="recent" class:busy={busy === r.id}>
              <button class="rthumb" onclick={() => openR(r)} title="Open {r.name}">
                {#if r.thumb}<img src={r.thumb} alt="" />{:else}<span class="nothumb"><Icon name="image" size={28} /></span>{/if}
              </button>
              <div class="rmeta">
                <button class="rname" onclick={() => openR(r)}>{r.name}</button>
                <small>{ago(r.modified)} · {r.size}{r.pages > 1 ? ` · ${r.pages} pages` : ''}</small>
              </div>
              <button class="rdel" title="Remove from this browser" aria-label="Remove {r.name}" onclick={() => removeR(r)}><Icon name="trash" size={14} /></button>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    {#if mine.length}
      <section>
        <h2>My templates</h2>
        <div class="grid">
          {#each mine as t (t.id)}
            <article class="card">
              <button class="preview" onclick={() => useMine(t)} title="Use this layout">
                <div class="paper" style:aspect-ratio="{t.page.widthMm} / {t.page.heightMm}" style:width="min(100%, {(186 * t.page.widthMm) / t.page.heightMm}px)">{@html minePreviews.get(t.id)}</div>
              </button>
              <div class="info">
                <h3>{t.name}</h3>
                <p>{+t.page.widthMm.toFixed(1)} × {+t.page.heightMm.toFixed(1)} mm · {t.page.items.filter((i) => i.type === 'placeholder').length} panels · saved {ago(t.saved)}</p>
                <div class="btns">
                  <button class="primary" onclick={() => useMine(t)}>Use layout</button>
                  <button onclick={() => removeMine(t)}>Delete</button>
                </div>
              </div>
            </article>
          {/each}
        </div>
      </section>
    {/if}

    <section>
      <h2>
        Start from a template
        <span class="chips">
          {#each TAGS as tag (tag)}<button class="chip" class:on={filter === tag} onclick={() => (filter = tag)}>{tag}</button>{/each}
        </span>
      </h2>
      <div class="grid">
        {#each shown as { t, svg } (t.id)}
          <article class="card" class:busy={busy === t.id}>
            <button class="preview" onclick={() => useTemplate(t, true)} title="Open with example images">
              <div class="paper" style:aspect-ratio="{t.widthMm} / {t.heightMm}" style:width="min(100%, {(186 * t.widthMm) / t.heightMm}px)">{@html svg}</div>
            </button>
            <div class="info">
              <h3>{t.name}</h3>
              <p>{t.blurb}</p>
              <div class="tags">{#each t.tags as tag (tag)}<span>{tag}</span>{/each}</div>
              <div class="btns">
                <button class="primary" onclick={() => useTemplate(t, false)} disabled={!!busy}>Use layout</button>
                <button onclick={() => useTemplate(t, true)} disabled={!!busy}>With example images</button>
              </div>
            </div>
          </article>
        {/each}
      </div>
      <p class="fine">Example images are synthetic (generated, not real data) — replace them before you publish.</p>
    </section>
  </div>
</div>

<style>
  .start {
    position: fixed;
    inset: 0;
    overflow: auto;
    background: #f6f6fa;
    z-index: 60;
  }
  .hero {
    background: var(--header);
    color: #fff;
    padding: 36px 0 30px;
  }
  .hero-in,
  .body {
    max-width: 1240px;
    margin: 0 auto;
    padding: 0 32px;
  }
  .brand {
    display: flex;
    gap: 18px;
    align-items: center;
  }
  .brand img {
    filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.3));
  }
  h1 {
    margin: 0;
    font-size: 30px;
    letter-spacing: -0.01em;
  }
  .brand p {
    margin: 4px 0 0;
    opacity: 0.88;
    font-size: 14.5px;
  }
  .actions {
    display: flex;
    gap: 12px;
    margin-top: 24px;
    flex-wrap: wrap;
    align-items: center;
  }
  .newbox {
    display: flex;
    background: rgba(255, 255, 255, 0.16);
    border-radius: 14px;
    padding: 5px;
    gap: 5px;
  }
  .newbox select {
    color: var(--fg);
    background: rgba(255, 255, 255, 0.95);
    border: none;
    border-radius: 10px;
    max-width: 300px;
  }
  .big {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 42px;
    padding: 0 18px;
    border-radius: 11px;
    font-size: 14px;
  }
  .hero .primary {
    background: #fff;
    color: var(--accent);
    border: none;
  }
  .hero .primary:hover:not(:disabled) {
    background: #fff5f9;
  }
  .ghost {
    background: rgba(255, 255, 255, 0.14);
    border: 1px solid rgba(255, 255, 255, 0.3);
    color: #fff;
  }
  .ghost:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.24);
    border-color: rgba(255, 255, 255, 0.5);
  }
  .body section {
    margin: 30px 0;
  }
  h2 {
    font-size: 19px;
    margin: 0 0 14px;
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .muted {
    font-size: 12.5px;
    font-weight: 400;
    color: var(--muted);
  }
  .recents {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 16px;
  }
  .recent {
    position: relative;
    background: #fff;
    border-radius: 14px;
    box-shadow: var(--shadow);
    overflow: hidden;
    transition: transform 0.15s, box-shadow 0.15s;
  }
  .recent:hover {
    transform: translateY(-2px);
    box-shadow: 0 10px 28px rgba(52, 40, 120, 0.14);
  }
  .rthumb {
    display: grid;
    place-items: center;
    width: 100%;
    height: 140px;
    border: none;
    border-radius: 0;
    background: #eeeef4;
    padding: 12px;
  }
  .rthumb img {
    max-width: 100%;
    max-height: 116px;
    box-shadow: 0 2px 8px rgba(22, 26, 43, 0.15);
    background: #fff;
  }
  .nothumb {
    color: #b4b2c6;
  }
  .rmeta {
    padding: 10px 14px 12px;
    display: flex;
    flex-direction: column;
  }
  .rname {
    border: none;
    background: none;
    padding: 0;
    text-align: left;
    font-weight: 700;
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .rname:hover {
    background: none;
    color: var(--accent);
    border: none;
  }
  small {
    color: var(--muted);
    font-size: 11.5px;
    margin-top: 2px;
  }
  .rdel {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 4px 6px;
    border-radius: 8px;
    opacity: 0;
    color: var(--muted);
  }
  .recent:hover .rdel {
    opacity: 1;
  }
  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .chip {
    font-size: 12px;
    font-weight: 400;
    border-radius: 16px;
    padding: 4px 12px;
  }
  .chip.on {
    background: var(--fg);
    color: #fff;
    border-color: var(--fg);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
    gap: 20px;
  }
  .card {
    background: #fff;
    border-radius: 16px;
    box-shadow: var(--shadow);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transition: transform 0.15s, box-shadow 0.15s;
  }
  .card:hover {
    transform: translateY(-3px);
    box-shadow: 0 14px 36px rgba(52, 40, 120, 0.16);
  }
  .busy {
    opacity: 0.6;
    pointer-events: none;
  }
  .preview {
    border: none;
    border-radius: 0;
    background: linear-gradient(160deg, #efeff6, #e7e6f1);
    padding: 22px;
    height: 230px;
    display: grid;
    place-items: center;
  }
  .preview:hover {
    background: linear-gradient(160deg, #f3eef5, #ebe4f0);
    border: none;
  }
  .paper {
    background: #fff;
    max-width: 100%;
    max-height: 186px;
    box-shadow: 0 2px 10px rgba(22, 26, 43, 0.14);
    border-radius: 2px;
    overflow: hidden;
  }
  .paper :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .info {
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
  }
  h3 {
    margin: 0;
    font-size: 15px;
  }
  .info p {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
  }
  .tags {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .tags span {
    font-size: 11px;
    background: var(--accent-soft);
    color: var(--accent-hover);
    border-radius: 8px;
    padding: 2px 8px;
  }
  .tags span + span {
    background: #eef1fb;
    color: var(--blue);
  }
  .btns {
    display: flex;
    gap: 8px;
    margin-top: auto;
    padding-top: 6px;
  }
  .fine {
    font-size: 12px;
    color: var(--muted);
    margin-top: 16px;
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import { BUNDLED, CAT_NAMES, catalog, fonts, POPULAR, previewFamily, usedFonts, type FontCat, type FontEntry } from '../lib/fonts.svelte';
  import { editor } from '../lib/store.svelte';

  let {
    value,
    onpick,
    defaultLabel,
  }: {
    /** Current family; undefined = "use the figure font" (only with defaultLabel). */
    value: string | undefined;
    onpick: (family: string | undefined) => void;
    /** When set, offers a first entry that clears the choice. */
    defaultLabel?: string;
  } = $props();

  let open = $state(false);
  let query = $state('');
  let cat = $state<FontCat | ''>('');
  let limit = $state(80);
  let all = $state<FontEntry[]>([]);
  let listError = $state('');
  let root: HTMLDivElement;
  let search = $state<HTMLInputElement>();

  // Bundled entries win over the Google copies of Arimo/Tinos/Cousine.
  const byFamily = $derived(new Map([...all, ...BUNDLED].map((f) => [f.family, f])));
  const total = $derived(byFamily.size);
  const entry = (family: string): FontEntry => byFamily.get(family) ?? { family, id: '', cat: 's', weights: [400], italic: false, subsets: [] };

  /** Popup is position:fixed so the scrolling inspector cannot clip it. */
  let pos = $state({ top: 0, left: 0, width: 320, maxList: 360 });
  function place() {
    const r = root.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const chrome = 150; // search, chips, footer
    if (below >= 380 || below >= above) pos = { top: r.bottom + 4, left, width, maxList: Math.max(120, Math.min(360, below - chrome)) };
    else {
      const maxList = Math.max(120, Math.min(360, above - chrome));
      pos = { top: r.top - 4 - (maxList + chrome), left, width, maxList };
    }
  }

  async function toggle() {
    open = !open;
    if (!open) return;
    place();
    query = '';
    limit = 80;
    setTimeout(() => search?.focus(), 0);
    if (!all.length)
      try {
        all = (await catalog()).fonts;
      } catch (e) {
        listError = `Google Fonts list unavailable (${(e as Error).message}). Built-in fonts still work.`;
      }
  }

  function pick(family: string | undefined) {
    open = false;
    onpick(family);
  }

  onMount(() => {
    const close = (e: PointerEvent) => {
      if (open && !root.contains(e.target as Node)) open = false;
    };
    // Close when anything outside the popup scrolls (the anchor would move away).
    const onScroll = (e: Event) => {
      if (open && !(e.target instanceof Node && root.contains(e.target))) open = false;
    };
    const onResize = () => open && place();
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  });

  const q = $derived(query.trim().toLowerCase());
  const match = (f: FontEntry) => (!q || f.family.toLowerCase().includes(q)) && (!cat || f.cat === cat);
  const used = $derived(usedFonts(editor.project).map(entry).filter(match));
  const recent = $derived(
    fonts.recent
      .filter((f) => !used.some((u) => u.family === f))
      .map(entry)
      .filter(match),
  );
  const shownAbove = $derived(new Set([...used, ...recent].map((f) => f.family)));
  const popular = $derived([...BUNDLED, ...POPULAR.map(entry)].filter((f) => !shownAbove.has(f.family) && match(f)));
  const rest = $derived.by(() => {
    const skip = new Set([...shownAbove, ...popular.map((f) => f.family)]);
    const list = all.filter((f) => !skip.has(f.family) && match(f));
    if (q) list.sort((a, b) => +!a.family.toLowerCase().startsWith(q) - +!b.family.toLowerCase().startsWith(q));
    return list;
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') open = false;
    if (e.key === 'Enter') {
      const first = [...used, ...recent, ...popular, ...rest][0];
      if (first) pick(first.family);
    }
  }

  /** Load a row's preview face only when it scrolls into view. */
  function lazyPreview(node: HTMLElement, f: FontEntry) {
    const io = new IntersectionObserver((es) => {
      if (es.some((x) => x.isIntersecting)) {
        node.style.fontFamily = `'${previewFamily(f)}', Arimo`;
        io.disconnect();
      }
    });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

{#snippet row(f: FontEntry)}
  <button class="row" class:sel={f.family === value} onclick={() => pick(f.family)} title={f.note ?? CAT_NAMES[f.cat]}>
    <span class="name" use:lazyPreview={f}>{f.family}</span>
    <small>
      {#if fonts.status[f.family] === 'loading'}downloading…{:else if fonts.status[f.family] === 'error'}unavailable{:else}{f.note ?? CAT_NAMES[f.cat]}{/if}
    </small>
  </button>
{/snippet}

{#snippet section(title: string, list: FontEntry[])}
  {#if list.length}
    <h4>{title}</h4>
    {#each list as f (f.family)}{@render row(f)}{/each}
  {/if}
{/snippet}

<div class="picker" bind:this={root}>
  <button class="current" onclick={toggle} aria-haspopup="listbox" aria-expanded={open}>
    <span style:font-family={value ? `'${value}', Arimo` : undefined}>{value ?? defaultLabel}</span>
    {#if value && fonts.status[value] === 'loading'}<small>downloading…</small>{/if}
    <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
  </button>
  {#if open}
    <div class="pop" role="listbox" tabindex="-1" onkeydown={onKey} style:top="{pos.top}px" style:left="{pos.left}px" style:width="{pos.width}px">
      <input bind:this={search} bind:value={query} placeholder="Search {all.length ? total : ''} fonts…" oninput={() => (limit = 80)} />
      <div class="cats">
        <button class:on={cat === ''} onclick={() => (cat = '')}>All</button>
        {#each Object.entries(CAT_NAMES) as [k, n] (k)}<button class:on={cat === k} onclick={() => (cat = k as FontCat)}>{n}</button>{/each}
      </div>
      <div class="list" style:max-height="{pos.maxList}px">
        {#if defaultLabel && !q}
          <button class="row" class:sel={value === undefined} onclick={() => pick(undefined)}><span class="name">{defaultLabel}</span><small>{editor.project.style.fontFamily}</small></button>
        {/if}
        {@render section('Used in this project', used)}
        {@render section('Recently used', recent)}
        {@render section('Popular', popular)}
        {#if rest.length}
          <h4>All Google Fonts</h4>
          {#each rest.slice(0, limit) as f (f.family)}{@render row(f)}{/each}
          {#if rest.length > limit}<button class="more" onclick={() => (limit += 120)}>Show more ({rest.length - limit} left)</button>{/if}
        {/if}
        {#if listError}<p class="err">{listError}</p>{/if}
        {#if !used.length && !recent.length && !popular.length && !rest.length && all.length}<p class="empty">No font matches “{query}”.</p>{/if}
      </div>
      <p class="foot">Google Fonts (SIL OFL / Apache) download from jsDelivr on first use and are embedded in exports. Your figure stays on this computer.</p>
    </div>
  {/if}
</div>

<style>
  .picker {
    position: relative;
  }
  .current {
    color: var(--fg);
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    height: 34px;
    font-weight: 400;
  }
  .current span {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 14px;
  }
  .current small {
    color: var(--muted);
    font-size: 11px;
  }
  .pop {
    position: fixed;
    z-index: 80;
    /* reset styles inherited from inspector field labels */
    color: var(--fg);
    font-weight: 400;
    font-size: 13px;
    text-transform: none;
    letter-spacing: normal;
    background: #fff;
    border-radius: 12px;
    box-shadow: 0 14px 40px rgba(22, 26, 43, 0.22);
    border: 1px solid var(--line);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pop input {
    width: 100%;
  }
  .cats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .cats button {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 12px;
    font-weight: 400;
  }
  .cats button.on {
    background: var(--fg);
    color: #fff;
    border-color: var(--fg);
  }
  .list {
    overflow: auto;
    margin: 0 -4px;
  }
  h4 {
    margin: 8px 6px 4px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    border: none;
    border-radius: 8px;
    padding: 5px 8px;
    background: none;
    text-align: left;
    font-weight: 400;
  }
  .row:hover {
    background: #f3f3f8;
    border: none;
  }
  .row.sel {
    background: var(--accent-soft);
  }
  .name {
    font-size: 16px;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .row small {
    font-size: 10.5px;
    color: var(--muted);
  }
  .more {
    width: 100%;
    margin-top: 6px;
    font-size: 12px;
  }
  .foot,
  .err,
  .empty {
    margin: 0;
    font-size: 10.5px;
    color: var(--muted);
    line-height: 1.4;
  }
  .err {
    color: #b42318;
    padding: 6px;
  }
  .empty {
    padding: 8px;
  }
</style>

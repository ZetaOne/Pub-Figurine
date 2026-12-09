<script lang="ts">
  import { addIcon } from '../lib/actions';
  import { ICON_SOURCE, iconThumb, loadIcons, searchIcons, type LibIcon } from '../lib/icons';

  let { onclose }: { onclose: () => void } = $props();
  let icons = $state<LibIcon[]>([]);
  let cats = $state<string[]>([]);
  let error = $state('');
  let q = $state('');
  let cat = $state('');
  let filled = $state(false);
  let limit = $state(120);

  loadIcons()
    .then((l) => {
      icons = l.icons;
      cats = l.cats;
    })
    .catch((e) => (error = String(e.message ?? e)));

  const found = $derived(searchIcons(icons, q, cat).filter((i) => (filled ? i.filled : i.outline)));
  const paths = (i: LibIcon) => (filled ? i.filled : i.outline) ?? i.outline ?? i.filled ?? [];
</script>

<div class="panel">
  <div class="head">
    <h3>Icons</h3>
    <button class="small" onclick={onclose}>Close</button>
  </div>
  <input class="search" placeholder="Search {icons.length || ''} icons: microscope, virus, DNA, cells, syringe…" bind:value={q} oninput={() => (limit = 120)} />
  <div class="row">
    <select bind:value={cat} onchange={() => (limit = 120)}>
      <option value="">All categories</option>
      {#each cats as c (c)}<option value={c}>{c[0].toUpperCase() + c.slice(1)}</option>{/each}
    </select>
    <label class="check"><input type="checkbox" bind:checked={filled} /> Filled</label>
  </div>
  {#if error}
    <p class="note bad">{error}</p>
  {:else if !icons.length}
    <p class="note">Loading the icon library…</p>
  {:else}
    <div class="grid">
      {#each found.slice(0, limit) as i (i.cat + i.name)}
        <button class="icon" title="{i.name} ({i.cat}) — click to add" onclick={() => addIcon(i.name, paths(i))}>
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html iconThumb(paths(i))}
        </button>
      {/each}
    </div>
    {#if found.length > limit}<button class="small more" onclick={() => (limit += 240)}>Show more ({found.length - limit})</button>{/if}
    {#if !found.length}<p class="note">No icon matches “{q}”.</p>{/if}
  {/if}
  <p class="note src">{ICON_SOURCE}. Icons are vector shapes: recolour and resize them in the inspector.</p>
</div>

<style>
  .panel {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h3 {
    margin: 0;
  }
  .search {
    width: 100%;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .row select {
    flex: 1;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 4px;
  }
  .icon {
    aspect-ratio: 1;
    padding: 5px;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    background: #fff;
    color: #1f2937;
    cursor: pointer;
  }
  .icon:hover {
    border-color: #db2777;
    color: #db2777;
  }
  .icon :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .more {
    align-self: center;
  }
  .note {
    font-size: 11.5px;
    color: #6b7280;
    margin: 0;
  }
  .note.bad {
    color: #b91c1c;
  }
  .src {
    margin-top: 6px;
  }
</style>

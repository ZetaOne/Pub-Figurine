<script lang="ts">
  // Colour input with a swatch drawer: colours used in the figure and colour-blind-safe palettes.
  import { PALETTES, usedColors } from '../lib/palettes';
  import { editor } from '../lib/store.svelte';

  let { value = $bindable(), onchange, title = 'Colour' }: { value: string; onchange?: () => void; title?: string } = $props();
  let open = $state(false);
  const used = $derived(open ? usedColors(editor.project) : []);

  function pick(c: string) {
    value = c;
    onchange?.();
  }
</script>

<span class="cf">
  <input type="color" {title} bind:value onchange={() => onchange?.()} />
  <button class="more" class:on={open} title="Palettes" aria-label="Colour palettes" aria-expanded={open} onclick={() => (open = !open)}>▾</button>
</span>
{#if open}
  <div class="drawer">
    {#if used.length}
      <div class="row">
        <span class="name">In this figure</span>
        <span class="sw">{#each used as c (c)}<button style:background={c} title={c} aria-label={c} onclick={() => pick(c)}></button>{/each}</span>
      </div>
    {/if}
    {#each PALETTES as p (p.name)}
      <div class="row" title={p.note}>
        <span class="name">{p.name}</span>
        <span class="sw">{#each p.colors as c (c)}<button class:cur={c.toLowerCase() === value?.toLowerCase()} style:background={c} title="{c} · {p.name}" aria-label={c} onclick={() => pick(c)}></button>{/each}</span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .cf {
    display: inline-flex;
    align-items: stretch;
    gap: 2px;
    min-width: 0;
  }
  .cf input {
    flex: 1;
    min-width: 34px;
  }
  .more {
    padding: 0 6px;
    font-size: 11px;
    color: var(--muted);
  }
  .more.on {
    background: var(--accent-soft);
    color: var(--accent-hover);
  }
  .drawer {
    grid-column: 1 / -1;
    margin: 4px 0 8px;
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #fff;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name {
    font-size: 10.5px;
    color: var(--muted);
    font-weight: 400;
    text-transform: none;
    letter-spacing: normal;
  }
  .sw {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .sw button {
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: 4px;
    border: 1px solid #0002;
  }
  .sw button.cur {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>

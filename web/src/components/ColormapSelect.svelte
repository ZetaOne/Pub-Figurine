<script lang="ts">
  import { COLORMAPS, cssGradient, RAINBOW } from '../lib/colormaps';

  let { value, reverse = false, allowNone = false, onpick }: { value: string | undefined; reverse?: boolean; allowNone?: boolean; onpick: (id: string | undefined) => void } = $props();
  let open = $state(false);
  const cur = $derived(COLORMAPS.find((c) => c.id === value));
</script>

<div class="cms">
  <button class="cur" onclick={() => (open = !open)} aria-expanded={open} title="Colour map">
    {#if cur}<span class="ramp" style:background={cssGradient(cur.id, reverse)}></span><span class="nm">{cur.name}</span>{:else}<span class="nm">None (original colours)</span>{/if}
    <span class="car">▾</span>
  </button>
  {#if open}
    <div class="drop" role="listbox">
      {#if allowNone}<button class="opt" class:on={!cur} onclick={() => { onpick(undefined); open = false; }}><span class="nm">None (original colours)</span></button>{/if}
      {#each ['seq', 'div'] as kind (kind)}
        <div class="grp">{kind === 'seq' ? 'Sequential' : 'Diverging (centred)'}</div>
        {#each COLORMAPS.filter((c) => c.kind === kind) as c (c.id)}
          <button class="opt" class:on={c.id === value} onclick={() => { onpick(c.id); open = false; }} title={c.source + (RAINBOW.has(c.id) ? ' · not perceptually uniform' : '')}>
            <span class="ramp" style:background={cssGradient(c.id, reverse)}></span>
            <span class="nm">{c.name}{#if RAINBOW.has(c.id)}<i> · not uniform</i>{/if}</span>
          </button>
        {/each}
      {/each}
    </div>
  {/if}
</div>

<style>
  .cms {
    position: relative;
    margin-bottom: 8px;
  }
  .cur,
  .opt {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    text-align: left;
  }
  .cur {
    height: 32px;
  }
  .ramp {
    flex: none;
    width: 72px;
    height: 12px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
  }
  .nm {
    flex: 1;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nm i {
    color: #8a8797;
    font-style: normal;
  }
  .car {
    color: #8a8797;
  }
  .drop {
    position: absolute;
    z-index: 30;
    left: 0;
    right: 0;
    top: 36px;
    max-height: 320px;
    overflow: auto;
    background: #fff;
    border: 1px solid var(--line);
    border-radius: 10px;
    box-shadow: 0 12px 30px rgba(20, 20, 50, 0.18);
    padding: 4px;
  }
  .grp {
    font-size: 10.5px;
    font-weight: 700;
    color: #8a8797;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 6px 6px 2px;
  }
  .opt {
    border: none;
    background: none;
    padding: 5px 6px;
    border-radius: 7px;
  }
  .opt:hover {
    background: #f3f2f8;
  }
  .opt.on {
    background: var(--accent-soft);
  }
</style>

<script lang="ts">
  import { autoContrast, getAsset, histogram } from '../lib/assets';
  import type { ImageItem } from '../lib/model';
  import { editor } from '../lib/store.svelte';

  let { item }: { item: ImageItem } = $props();

  const meta = $derived(getAsset(item.assetId)?.meta);
  const stack = $derived(meta?.stack);
  const maxVal = $derived(stack?.bits === 8 ? 255 : 65535);

  const SWATCHES: [string, [number, number, number]][] = [
    ['Gray', [255, 255, 255]],
    ['Red', [255, 0, 0]],
    ['Green', [0, 255, 0]],
    ['Blue', [0, 0, 255]],
    ['Magenta', [255, 0, 255]],
    ['Cyan', [0, 255, 255]],
    ['Yellow', [255, 255, 0]],
    ['Azure', [0, 128, 255]],
    ['Orange', [255, 128, 0]],
  ];

  const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const fromHex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

  function hist(ci: number): string {
    if (!meta || !item.channels) return '';
    const h = histogram(meta, item.channels, ci);
    const logs = Array.from(h, (v) => Math.log1p(v));
    const m = Math.max(...logs) || 1;
    return logs.map((v, i) => `${i},${32 - (v / m) * 32}`).join(' ');
  }

  function auto(ci: number) {
    if (!meta || !item.channels) return;
    const [lo, hi] = autoContrast(meta, item.channels, ci);
    item.channels.channels[ci].min = lo;
    item.channels.channels[ci].max = hi;
    editor.commit();
  }

  function applyToAll() {
    // Copy display settings to every panel showing the same image (keeps comparisons honest).
    if (!item.channels) return;
    for (const pg of editor.project.pages)
      for (const it of pg.items)
        if (it !== item && it.type === 'image' && it.assetId === item.assetId && it.channels)
          it.channels.channels.forEach((c) => {
            const src = item.channels!.channels.find((s) => s.index === c.index);
            if (src) Object.assign(c, { min: src.min, max: src.max, gamma: src.gamma });
          });
    editor.commit();
    editor.flash('Display ranges copied to all panels of this image');
  }
</script>

{#if item.channels && stack}
  <div class="dims">
    {stack.channels} ch · {stack.slices} z · {stack.frames} t · {stack.bits}-bit
  </div>
  {#if stack.slices > 1}
    <label class="row">Z <input type="range" min="0" max={stack.slices - 1} bind:value={item.channels.z} onchange={() => editor.commit()} /> <span>{item.channels.z + 1}/{stack.slices}</span></label>
  {/if}
  {#if stack.frames > 1}
    <label class="row">T <input type="range" min="0" max={stack.frames - 1} bind:value={item.channels.t} onchange={() => editor.commit()} /> <span>{item.channels.t + 1}/{stack.frames}</span></label>
  {/if}
  {#each item.channels.channels as ch, ci (ch.index)}
    <div class="chan" class:off={!ch.enabled}>
      <div class="head">
        <input type="checkbox" bind:checked={ch.enabled} onchange={() => editor.commit()} title="Show channel" />
        <input class="name" bind:value={ch.name} onchange={() => editor.commit()} />
        <input type="color" value={hex(ch.color)} oninput={(e) => (ch.color = fromHex(e.currentTarget.value))} onchange={() => editor.commit()} title="LUT colour" />
        <select
          value=""
          onchange={(e) => {
            const s = SWATCHES.find((s) => s[0] === e.currentTarget.value);
            if (s) { ch.color = [...s[1]]; editor.commit(); }
            e.currentTarget.value = '';
          }}
          title="LUT preset"
        >
          <option value="">LUT…</option>
          {#each SWATCHES as s (s[0])}<option>{s[0]}</option>{/each}
        </select>
      </div>
      <svg class="hist" viewBox="0 0 255 32" preserveAspectRatio="none">
        <polyline points={hist(ci)} fill="none" stroke={hex(ch.color) === '#ffffff' ? '#6b7280' : hex(ch.color)} stroke-width="1" />
        <rect x={(ch.min / maxVal) * 255} y="0" width={Math.max(0.5, ((ch.max - ch.min) / maxVal) * 255)} height="32" fill="rgba(0,0,0,0.06)" />
      </svg>
      <label class="row">min <input type="range" min="0" max={maxVal} bind:value={ch.min} onchange={() => editor.commit()} /> <input class="v" type="number" bind:value={ch.min} onchange={() => editor.commit()} /></label>
      <label class="row">max <input type="range" min="0" max={maxVal} bind:value={ch.max} onchange={() => editor.commit()} /> <input class="v" type="number" bind:value={ch.max} onchange={() => editor.commit()} /></label>
      <label class="row">γ <input type="range" min="0.2" max="3" step="0.05" bind:value={ch.gamma} onchange={() => editor.commit()} /> <span>{ch.gamma.toFixed(2)}</span></label>
      <button class="small" onclick={() => auto(ci)}>Auto (0.1 % sat.)</button>
    </div>
  {/each}
  <label class="row"><input type="checkbox" bind:checked={item.channels.invert} onchange={() => editor.commit()} /> Invert (dark on white)</label>
  <button class="small" onclick={applyToAll} title="Use the same min/max/γ on every panel of this image">Match display ranges across panels</button>
  {#if item.channels.channels.some((c) => c.gamma !== 1)}
    <p class="note">γ ≠ 1 is a non-linear adjustment — most journals require you to declare it in the legend.</p>
  {/if}
{/if}

<style>
  .dims {
    font-size: 11px;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .chan {
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 6px;
    margin: 6px 0;
  }
  .chan.off {
    opacity: 0.55;
  }
  .head {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  input[type='color'] {
    width: 28px;
    height: 22px;
    padding: 0;
    border: none;
  }
  .hist {
    width: 100%;
    height: 32px;
    background: #fafafa;
    border-radius: 3px;
    margin: 4px 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }
  .row input[type='range'] {
    flex: 1;
  }
  .v {
    width: 64px;
  }
  .note {
    font-size: 11px;
    color: #b45309;
  }
</style>

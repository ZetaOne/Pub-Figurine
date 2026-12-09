<script lang="ts">
  import { addChannelLabels, addStamp, montage, stampText, type MontageOpts } from '../lib/actions';
  import { getAsset } from '../lib/assets';
  import type { ImageItem } from '../lib/model';
  import { editor } from '../lib/store.svelte';
  import NumField from './NumField.svelte';

  let { item }: { item: ImageItem } = $props();
  const meta = $derived(getAsset(item.assetId)?.meta);
  const s = $derived(meta?.stack);
  let m = $state<MontageOpts>({ axis: 'z', from: 0, to: 0, every: 1, cols: 4, gutterMm: 1, stamps: true });
  let lastAsset = '';
  $effect(() => {
    if (!s || lastAsset === item.assetId) return;
    lastAsset = item.assetId;
    m.axis = s.slices > 1 ? 'z' : 't';
    m.to = (m.axis === 'z' ? s.slices : s.frames) - 1;
    m.every = Math.max(1, Math.ceil((m.to + 1) / 8));
  });
  const count = $derived.by(() => {
    let k = 0;
    for (let i = m.from; i <= m.to; i += Math.max(1, m.every)) k++;
    return k;
  });
  const n = $derived(s ? (m.axis === 'z' ? s.slices : s.frames) : 1);
</script>

{#if s && item.channels}
  {#if s.slices > 1}
    <label class="field"
      >Z ({s.slices} slices{s.zStepUm ? `, ${+s.zStepUm.toPrecision(3)} µm step` : ''})
      <select value={item.channels.zProject ?? 'none'} onchange={(e) => { const v = e.currentTarget.value; item.channels!.zProject = v === 'none' ? undefined : (v as 'max'); editor.commit(); }}>
        <option value="none">Single slice (choose in Channels)</option>
        <option value="max">Maximum-intensity projection</option>
        <option value="mean">Mean (average) projection</option>
      </select>
    </label>
  {/if}

  <div class="btns">
    <button class="small" onclick={() => addChannelLabels(item)} title="Channel names in their colours, top-left">Channel names</button>
    {#if s.slices > 1}<button class="small" onclick={() => addStamp(item, 'z')} title="Depth of this slice, top-right">Z depth</button>{/if}
    {#if s.frames > 1}<button class="small" onclick={() => addStamp(item, 't')} title="Time of this frame, top-right">Time stamp</button>{/if}
  </div>
  {#if (s.frames > 1 && !s.frameS) || (s.slices > 1 && !s.zStepUm)}
    <p class="note">The file has no {s.frames > 1 && !s.frameS ? 'frame interval' : 'Z step'}, so stamps show the index ({stampText(meta, s.frames > 1 && !s.frameS ? 't' : 'z', 2)}). Edit the text after adding.</p>
  {/if}

  {#if s.slices > 1 || s.frames > 1}
    <details class="montage">
      <summary>Montage (one panel per {m.axis === 'z' ? 'slice' : 'time point'})</summary>
      {#if s.slices > 1 && s.frames > 1}
        <label class="field"
          >Over
          <select bind:value={m.axis} onchange={() => { m.from = 0; m.to = n - 1; }}>
            <option value="z">Z (depth)</option><option value="t">T (time)</option>
          </select>
        </label>
      {/if}
      <div class="grid3">
        <NumField label="From" value={m.from + 1} min={1} max={n} step={1} digits={0} onset={(v) => (m.from = Math.max(0, Math.round(v) - 1))} />
        <NumField label="To" value={m.to + 1} min={1} max={n} step={1} digits={0} onset={(v) => (m.to = Math.min(n - 1, Math.round(v) - 1))} />
        <NumField label="Every" bind:value={m.every} min={1} max={n} step={1} digits={0} />
      </div>
      <div class="grid2">
        <NumField label="Columns" bind:value={m.cols} min={1} max={20} step={1} digits={0} />
        <NumField label="Gap" unit="mm" bind:value={m.gutterMm} min={0} step={0.5} />
      </div>
      <label class="check"><input type="checkbox" bind:checked={m.stamps} /> {m.axis === 'z' ? 'Depth' : 'Time'} stamp on each panel</label>
      <button class="primary" disabled={count < 2} onclick={() => montage(item, $state.snapshot(m))}>Make {count} panels</button>
      <p class="note">Panels share this panel's channels, crop and adjustments; the scale bar stays on the last one.</p>
    </details>
  {/if}
{/if}

<style>
  .montage {
    margin-top: 8px;
  }
  .montage summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    margin-bottom: 8px;
  }
</style>

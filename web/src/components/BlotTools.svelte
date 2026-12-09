<script lang="ts">
  import { addBlotLabels, type BlotOpts } from '../lib/actions';
  import { parseList, parseMarkers, parseRows } from '../lib/blot';
  import type { ImageItem } from '../lib/model';
  import { editor } from '../lib/store.svelte';
  import NumField from './NumField.svelte';

  let { item }: { item: ImageItem } = $props();
  let lanes = $state(6);
  let labels = $state('');
  let style = $state<BlotOpts['style']>('horizontal');
  let rows = $state('');
  let markers = $state('');
  let ladder = $state(0);
  let side = $state<BlotOpts['side']>('left');
  let detect = $state(true);
  const n = $derived(Math.max(lanes, parseList(labels).length, ...parseRows(rows).map((r) => r.marks.length)));

  function add() {
    const note = addBlotLabels(item, { lanes, labels: parseList(labels), style, rows: parseRows(rows), markers: parseMarkers(markers), ladderLane: ladder, side, detect });
    editor.flash(`Blot labels added: ${note}.`, 6000);
  }
</script>

<details class="blot">
  <summary>Blot labels (lanes, treatments, kDa markers)</summary>
  <div class="grid2">
    <NumField label="Lanes" bind:value={lanes} min={1} max={40} step={1} digits={0} />
    <label class="field"
      >Labels
      <select bind:value={style}>
        <option value="horizontal">Horizontal</option>
        <option value="angled">Angled 45°</option>
        <option value="vertical">Vertical</option>
      </select>
    </label>
  </div>
  <label class="field">Lane labels <input bind:value={labels} placeholder="e.g. Ctrl, KO, Rescue (comma-separated)" /></label>
  <label class="field"
    >Treatment rows
    <textarea rows="2" bind:value={rows} placeholder={'Drug: + − + −\nsiRNA: − − + +'}></textarea>
  </label>
  <label class="field">Markers (kDa) <input bind:value={markers} placeholder="e.g. 250, 130, 70, 55, 35" /></label>
  <div class="grid2">
    <label class="field"
      >On ladder lane
      <select bind:value={ladder}>
        <option value={0}>None (spread evenly)</option>
        {#each Array.from({ length: n }, (_, i) => i + 1) as k (k)}<option value={k}>Lane {k}</option>{/each}
      </select>
    </label>
    <label class="field"
      >Side
      <select bind:value={side}><option value="left">Left</option><option value="right">Right</option></select>
    </label>
  </div>
  <label class="check"><input type="checkbox" bind:checked={detect} /> Find the lanes in the image</label>
  <button class="primary" onclick={add}>Add blot labels</button>
  <p class="note">Labels, rows and markers are grouped with the blot. Markers sit on the ladder's bands when a ladder lane is chosen; otherwise drag each into place.</p>
</details>

<style>
  .blot summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    margin-bottom: 8px;
  }
  textarea {
    width: 100%;
    font: inherit;
    font-size: 12px;
    resize: vertical;
  }
</style>

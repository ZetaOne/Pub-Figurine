<script lang="ts">
  import { uid, type ImageItem, type RoiKind } from '../lib/model';
  import { umPerPxOf } from '../lib/render';
  import { measureText, readImageJRois, ROI_KINDS, isArea } from '../lib/rois';
  import { editor } from '../lib/store.svelte';
  import NumField from './NumField.svelte';

  let { item }: { item: ImageItem } = $props();
  let fileInput: HTMLInputElement;
  const drawing = $derived(editor.roiDraw?.itemId === item.id ? editor.roiDraw.kind : null);
  const um = $derived(umPerPxOf(item, editor.project));
  const rois = $derived(item.rois ?? []);

  function draw(kind: RoiKind) {
    editor.roiDraw = drawing === kind ? null : { itemId: item.id, kind };
  }

  async function importRois(e: Event) {
    const files = [...((e.currentTarget as HTMLInputElement).files ?? [])];
    (e.currentTarget as HTMLInputElement).value = '';
    let added = 0, skipped = 0;
    try {
      for (const f of files) {
        const r = readImageJRois(f.name, new Uint8Array(await f.arrayBuffer()));
        if (!item.rois) item.rois = [];
        item.rois.push(...r.rois.map((x) => ({ ...x, id: uid() })));
        added += r.rois.length;
        skipped += r.skipped;
      }
      editor.commit();
      editor.flash(`${added} ROI${added === 1 ? '' : 's'} imported${skipped ? `; ${skipped} skipped (composite, text or rotated shapes)` : ''}.`, 6000);
    } catch (err) {
      editor.flash(`Could not read ROIs: ${(err as Error).message}`, 6000);
    }
  }

  function setAll(f: (r: NonNullable<ImageItem['rois']>[number]) => void) {
    for (const r of rois) f(r);
    editor.commit();
  }
  function remove(id: string) {
    item.rois = rois.filter((r) => r.id !== id);
    if (!item.rois.length) delete item.rois;
    editor.commit();
  }
</script>

<div class="kinds">
  {#each ROI_KINDS as [k, l] (k)}
    <button class="small" class:on={drawing === k} onclick={() => draw(k)} title="Draw {l.toLowerCase()} ROIs on this panel">{l}</button>
  {/each}
</div>
{#if drawing}
  <p class="note drawing">
    {#if drawing === 'polygon' || drawing === 'polyline'}Click to add points; double-click or Enter to finish{drawing === 'polygon' ? ' (or click the first point)' : ''}. Backspace removes the last point.
    {:else if drawing === 'point'}Click to add points; Enter starts a new set.
    {:else}Drag on the panel.{/if}
    Esc stops drawing.
  </p>
{/if}
<button class="small" onclick={() => fileInput.click()} title="ImageJ / Fiji ROI Manager: More › Save… gives RoiSet.zip">Import ImageJ ROIs (.roi, RoiSet.zip)…</button>
<input bind:this={fileInput} type="file" accept=".roi,.zip" multiple hidden onchange={importRois} />

{#if rois.length}
  <ul class="rois">
    {#each rois as r (r.id)}
      <li>
        <input type="color" value={r.color} title="Colour" oninput={(e) => (r.color = e.currentTarget.value)} onchange={() => editor.commit()} />
        <input class="name" value={r.name ?? ''} placeholder={r.kind} oninput={(e) => (r.name = e.currentTarget.value || undefined)} onchange={() => editor.commit()} />
        <span class="m" title={um ? 'Calibrated with the panel’s pixel size' : 'No pixel size: in pixels'}>{measureText(r, um)}</span>
        {#if isArea(r.kind)}
          <label class="fill" title="Fill at 30 % opacity"><input type="checkbox" checked={!!r.fill} onchange={(e) => { r.fill = e.currentTarget.checked ? r.color : undefined; editor.commit(); }} />fill</label>
        {/if}
        <button class="x" title="Delete this ROI" onclick={() => remove(r.id)}>×</button>
      </li>
    {/each}
  </ul>
  <div class="grid2">
    <NumField label="Line" unit="pt" value={rois[0].widthPt} min={0.1} max={6} step={0.25} onset={(v) => setAll((r) => (r.widthPt = v))} />
    <label class="check"><input type="checkbox" checked={rois.every((r) => r.dashed)} onchange={(e) => setAll((r) => (r.dashed = e.currentTarget.checked || undefined))} /> Dashed</label>
  </div>
  <div class="btns">
    <label class="check"><input type="checkbox" checked={!!item.roiNames} onchange={(e) => { item.roiNames = e.currentTarget.checked || undefined; editor.commit(); }} /> Show names</label>
    <button class="small" onclick={() => { delete item.rois; editor.commit(); }}>Delete all</button>
  </div>
  <p class="note">ROIs are in image pixels: they follow the crop and size of the panel.{um ? '' : ' Set the pixel size (scale bar) for areas in µm².'}</p>
{/if}

<style>
  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
  }
  .kinds .on {
    background: #db2777;
    color: #fff;
    border-color: #db2777;
  }
  .drawing {
    color: #be185d;
  }
  .rois {
    list-style: none;
    padding: 0;
    margin: 8px 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 220px;
    overflow: auto;
  }
  .rois li {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
  }
  .rois input[type='color'] {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    background: none;
  }
  .rois .name {
    flex: 1;
    min-width: 0;
    font-size: 12px;
  }
  .m {
    color: #6b7280;
    white-space: nowrap;
  }
  .fill {
    display: flex;
    align-items: center;
    gap: 2px;
    color: #6b7280;
  }
  .x {
    border: none;
    background: none;
    cursor: pointer;
    color: #9ca3af;
    font-size: 15px;
  }
</style>

<script lang="ts">
  import {
    addInset, applyPreset, arrangeSelected, clearPanel, createGrid, fitPageHeight, fitText, fitToCrop, mergeCells, resetCrop, setFigureFont, setTextFont, splitChannels,
  } from '../lib/actions';
  import { getAsset } from '../lib/assets';
  import FontPicker from './FontPicker.svelte';
  import ColorField from './ColorField.svelte';
  import { canPaste, clip, copyStyle, pasteHeight, pasteSize, pasteStyle, pasteWidth, swapItems } from '../lib/styleClip.svelte';
  import { align, distribute, matchSize, parseLayout, type GridSpec } from '../lib/layout';
  import { PT_TO_MM, UNIT_UM, type ArrowHead, type ImageItem, type LabelFormat, type ScaleUnit } from '../lib/model';
  import { effectiveDpi } from '../lib/preflight';
  import { PRESET_GROUPS, PRESETS } from '../lib/presets';
  import { saveAsTemplate } from '../lib/myTemplates';
  import { niceScaleLength, umPerPxOf } from '../lib/render';
  import { editor } from '../lib/store.svelte';
  import AdjustEditor from './AdjustEditor.svelte';
  import ChannelEditor from './ChannelEditor.svelte';
  import NumField from './NumField.svelte';

  const page = $derived(editor.page);
  const st = $derived(editor.project.style);
  const items = $derived(editor.selected);
  const one = $derived(items.length === 1 ? items[0] : null);

  let grid = $state<GridSpec>({ rows: 2, cols: 3, gutterMm: 3, marginMm: 1, labelSpaceMm: 4, aspect: 4 / 3 });
  let gridFit = $state(true);
  let layoutText = $state('');
  const layout = $derived(layoutText.trim() ? parseLayout(layoutText) : null);
  $effect(() => {
    if (layout && !('error' in layout)) {
      grid.rows = layout.rows;
      grid.cols = layout.cols;
    }
  });
  let gridReplace = $state(true);
  let arrangeCols = $state(3);
  let arrangeGutter = $state(3);
  let split = $state({ grayscale: true, names: true, gutterMm: 1.5 });
  let textArea = $state<HTMLTextAreaElement | null>(null);

  $effect(() => {
    const h = () => textArea?.focus();
    window.addEventListener('pubfig:edit-text', h);
    return () => window.removeEventListener('pubfig:edit-text', h);
  });

  const LABEL_FORMATS: LabelFormat[] = ['A', 'a', '(A)', '(a)', 'A.', 'a.', '1', 'i', 'I'];
  const commit = () => editor.commit();

  function imgInfo(it: ImageItem) {
    const meta = getAsset(it.assetId)?.meta ?? editor.project.assets[it.assetId];
    if (!meta) return null;
    const dpi = meta.kind === 'svg' ? null : Math.round(Math.min(effectiveDpi(it.crop.w, it.w), effectiveDpi(it.crop.h, it.h)));
    return { meta, dpi };
  }

  function setUmPerPx(it: ImageItem, v: string) {
    const n = parseFloat(v);
    it.umPerPx = n > 0 ? n : undefined;
    commit();
  }

  const UNITS: ScaleUnit[] = ['nm', 'µm', 'mm', 'Å', 'px'];
  const HEADS: [ArrowHead, string][] = [['none', 'None'], ['filled', 'Triangle'], ['stealth', 'Stealth'], ['open', 'Open V'], ['bar', 'Bar ⊢'], ['dot', 'Dot']];

  function setUnit(it: ImageItem, u: ScaleUnit) {
    it.scaleBar.unit = u;
    it.scaleBar.lengthUm = niceScaleLength(it, editor.project) ?? (u === 'px' ? 100 : 10 * UNIT_UM[u]);
    commit();
  }

  function setLabelSpace() {
    grid.labelSpaceMm = st.labelPosition === 'outside' ? +(st.labelSizePt * PT_TO_MM + 1.5).toFixed(1) : 0;
  }
</script>

<div class="inspector">
  {#if items.length === 0}
    <section>
      <h3>Page</h3>
      <label class="field">Name <input bind:value={page.name} onchange={commit} /></label>
      <label class="field"
        >Size preset
        <select value={page.presetId} onchange={(e) => applyPreset(e.currentTarget.value)}>
          {#each PRESET_GROUPS as g (g)}
            <optgroup label={g}>
              {#each PRESETS.filter((p) => p.group === g) as p (p.id)}<option value={p.id}>{p.group === 'Custom' || p.group.startsWith('Paper') ? '' : g + ' — '}{p.name}</option>{/each}
            </optgroup>
          {/each}
        </select>
      </label>
      <div class="grid2">
        <NumField label="W" unit="mm" bind:value={page.widthMm} min={10} onset={(v) => { page.widthMm = v; page.presetId = 'custom'; }} />
        <NumField label="H" unit="mm" bind:value={page.heightMm} min={10} />
      </div>
      <div class="grid2">
        <div class="field">Background <ColorField bind:value={page.background} onchange={commit} /></div>
        <button onclick={() => fitPageHeight()}>Fit height to content</button>
      </div>
      <p class="note">Journal sizes change — always check the current author guidelines.</p>
      <button class="small" title="Keep this page's panels, text, shapes and style (without images) on the start page" onclick={() => {
        const name = prompt('Template name', editor.project.name || page.name)?.trim();
        if (!name) return;
        saveAsTemplate($state.snapshot(editor.project) as typeof editor.project, $state.snapshot(page) as typeof page, name);
        editor.flash(`Saved “${name}” — it is under My templates on the start page`);
      }}>Save layout as my template</button>
    </section>

    <section>
      <h3>Panel grid</h3>
      <div class="grid3">
        <NumField label="Rows" bind:value={grid.rows} step={1} min={1} max={20} digits={0} />
        <NumField label="Cols" bind:value={grid.cols} step={1} min={1} max={20} digits={0} />
        <NumField label="W/H" bind:value={grid.aspect} step={0.05} min={0.1} max={10} />
      </div>
      <div class="grid3">
        <NumField label="Gap" unit="mm" bind:value={grid.gutterMm} min={0} />
        <NumField label="Margin" unit="mm" bind:value={grid.marginMm} min={0} />
        <NumField label="Label" unit="mm" bind:value={grid.labelSpaceMm} min={0} title="Space above each row for outside labels" />
      </div>
      <label class="field" title="One row per line or separated by /; repeat a letter to merge cells; . leaves a gap"
        >Layout (optional)
        <input class="mono" placeholder="e.g. AAB/CCD or AB/AC" bind:value={layoutText} />
      </label>
      {#if layout && 'error' in layout}<p class="err">{layout.error}</p>{/if}
      <label class="check"><input type="checkbox" bind:checked={gridFit} /> Set page height to fit</label>
      <label class="check"><input type="checkbox" bind:checked={gridReplace} /> Replace existing placeholders</label>
      {#if layout && !('error' in layout)}
        <button class="primary" onclick={() => createGrid(grid, gridFit, gridReplace, layout.areas)}>Create {layout.areas.length} panels ({grid.rows}×{grid.cols} cells)</button>
      {:else}
        <button class="primary" disabled={!!layout} onclick={() => createGrid(grid, gridFit, gridReplace)}>Create {grid.rows}×{grid.cols} panels</button>
      {/if}
      <p class="note">Then drop images onto the placeholders (or select placeholders and use Add images). Select several placeholders → Merge to span cells.</p>
    </section>

    <section>
      <h3>Figure style</h3>
      <div class="field"
        >Font
        <FontPicker value={st.fontFamily} onpick={(f) => f && setFigureFont(f)} />
      </div>
      <div class="grid2">
        <label class="field"
          >Labels
          <select bind:value={st.labelFormat} onchange={commit}>
            {#each LABEL_FORMATS as f, i (f)}<option value={f}>{f === '1' ? '1, 2, 3' : f === 'i' ? 'i, ii, iii' : f === 'I' ? 'I, II, III' : `${f}, ${f.replace(/[Aa]/, (m) => String.fromCharCode(m.charCodeAt(0) + 1))}…`}</option>{/each}
          </select>
        </label>
        <NumField label="Size" unit="pt" bind:value={st.labelSizePt} min={4} step={0.5} />
      </div>
      <div class="grid2">
        <label class="field"
          >Position
          <select bind:value={st.labelPosition} onchange={() => { setLabelSpace(); commit(); }}>
            <option value="outside">Outside (above-left)</option>
            <option value="inside">Inside (on image)</option>
          </select>
        </label>
        <label class="check"><input type="checkbox" bind:checked={st.labelBold} onchange={commit} /> Bold</label>
      </div>
      <div class="grid2">
        <div class="field">Colour <ColorField bind:value={st.labelColor} onchange={commit} /></div>
        <div class="field">Inside colour <ColorField bind:value={st.labelInsideColor} onchange={commit} /></div>
      </div>
      <div class="grid2">
        <NumField label="Offset X" unit="mm" bind:value={st.labelOffsetMm.x} step={0.1} />
        <NumField label="Y" unit="mm" bind:value={st.labelOffsetMm.y} step={0.1} />
      </div>
      <div class="grid2">
        <NumField label="Text" unit="pt" bind:value={st.textSizePt} min={4} step={0.5} title="Default size for new text" />
        <NumField label="Min font" unit="pt" bind:value={st.minFontPt} min={1} step={0.5} title="Preflight minimum" />
      </div>
      <NumField label="Min image resolution" unit="dpi" bind:value={st.minDpi} min={50} step={50} digits={0} />
    </section>
  {:else if one}
    <section>
      <h3>{one.type === 'image' ? (one.insetOf ? 'Zoom inset' : 'Image panel') : one.type === 'placeholder' ? 'Placeholder' : one.type[0].toUpperCase() + one.type.slice(1)}</h3>
      <div class="grid2">
        <NumField label="X" unit="mm" bind:value={one.x} />
        <NumField label="Y" unit="mm" bind:value={one.y} />
        <NumField label="W" unit="mm" bind:value={one.w} min={one.type === 'line' || one.type === 'arrow' ? undefined : 0.5} />
        <NumField label="H" unit="mm" bind:value={one.h} min={one.type === 'line' || one.type === 'arrow' ? undefined : 0.5} />
      </div>
      {#if one.type !== 'line' && one.type !== 'arrow'}
        <div class="grid2">
          <NumField label="Rotate" unit="°" value={one.rotation ?? 0} min={-180} max={180} step={1} onset={(v) => (one.rotation = v || undefined)} title="Clockwise rotation about the centre (or drag the round handle)" />
          <div class="btns">
            <button class="small" title="Rotate 90° anticlockwise" onclick={() => { one.rotation = (((one.rotation ?? 0) - 90 + 540) % 360) - 180 || undefined; commit(); }}>⟲ 90°</button>
            <button class="small" title="Rotate 90° clockwise" onclick={() => { one.rotation = (((one.rotation ?? 0) + 90 + 540) % 360) - 180 || undefined; commit(); }}>⟳ 90°</button>
          </div>
        </div>
      {/if}
      <label class="check"><input type="checkbox" bind:checked={one.locked} onchange={commit} /> Lock position</label>
      <div class="btns">
        {#if one.type !== 'placeholder'}<button class="small" title="Copy this item's look: border, scale bar, channels and adjustments / font, size and colour / stroke and arrowheads (Ctrl+Alt+C)" onclick={() => copyStyle(one)}>Copy style</button>{/if}
        {#if canPaste([one])}<button class="small" title="Ctrl+Alt+V" onclick={() => pasteStyle([one])}>Paste style</button>{/if}
        {#if clip.value}<button class="small" title="Use the copied item's width and height" onclick={() => pasteSize([one])}>Paste size</button>{/if}
      </div>
    </section>

    {#if one.type === 'image' || one.type === 'placeholder'}
      {#if !(one.type === 'image' && one.insetOf)}
        <section>
          <h3>Panel label</h3>
          <label class="check"><input type="checkbox" bind:checked={one.label.enabled} onchange={commit} /> Show label</label>
          <label class="field">Override text <input placeholder="automatic" bind:value={one.label.text} onchange={commit} /></label>
        </section>
      {/if}
    {/if}

    {#if one.type === 'image'}
      {@const info = imgInfo(one)}
      {#if info}
        <section>
          <h3>Image</h3>
          <div class="meta">
            <div title={info.meta.name}>{info.meta.name}</div>
            {#if one.link}
              <div class="linkrow" title="This panel follows the file in the linked folder (Folder tab)">
                Follows <b>{one.link.path}</b>
                <button class="mini" onclick={() => { delete one.link; commit(); }}>Unlink</button>
              </div>
            {/if}
            <div>{+info.meta.width.toFixed(1)} × {+info.meta.height.toFixed(1)} {info.meta.kind === 'svg' ? 'units (vector)' : 'px'}</div>
            {#if info.dpi !== null}
              <div class:bad={info.dpi < st.minDpi}>Effective resolution: <b>{info.dpi} dpi</b></div>
            {/if}
          </div>
          <div class="btns">
            <button class:active={editor.cropMode} onclick={() => (editor.cropMode = !editor.cropMode)}>{editor.cropMode ? 'Done cropping' : 'Crop / pan'}</button>
            <button onclick={() => resetCrop(one)}>Reset crop</button>
            <button onclick={() => fitToCrop(one)}>Fit panel to crop</button>
          </div>
          <details>
            <summary>Crop (source px)</summary>
            <div class="grid2">
              <NumField label="X" bind:value={one.crop.x} min={0} />
              <NumField label="Y" bind:value={one.crop.y} min={0} />
              <NumField label="W" bind:value={one.crop.w} min={1} />
              <NumField label="H" bind:value={one.crop.h} min={1} />
            </div>
          </details>
          {#if info.meta.kind !== 'svg'}
            <label class="check"><input type="checkbox" bind:checked={one.pixelated} onchange={commit} /> Show pixels (no smoothing)</label>
          {/if}
          <label class="check"><input type="checkbox" bind:checked={one.border.show} onchange={commit} /> Border</label>
          {#if one.border.show}
            <div class="grid2">
              <ColorField bind:value={one.border.color} onchange={commit} />
              <NumField unit="pt" bind:value={one.border.widthPt} min={0.1} step={0.25} />
            </div>
          {/if}
          <div class="btns">
            {#if !one.insetOf}<button onclick={() => addInset(one)}>Add zoom inset</button>{/if}
            <button onclick={() => clearPanel(one)}>Replace image…</button>
          </div>
        </section>

        {#if one.insetOf}
          <section>
            <h3>Inset box on parent</h3>
            <label class="check"><input type="checkbox" bind:checked={one.insetBox.show} onchange={commit} /> Show region box</label>
            <div class="grid2">
              <ColorField bind:value={one.insetBox.color} onchange={commit} />
              <NumField unit="pt" bind:value={one.insetBox.widthPt} min={0.1} step={0.25} />
            </div>
            <p class="note">Select the inset and use Crop / pan to move the region.</p>
            <button onclick={() => { one.insetOf = undefined; commit(); }}>Detach from parent</button>
          </section>
        {/if}

        {#if info.meta.kind !== 'svg'}
          <section>
            <h3>Scale bar</h3>
            <label class="field"
              >Pixel size
              <span class="inline">
                <input type="number" step="0.001" placeholder={info.meta.umPerPx ? String(+info.meta.umPerPx.toPrecision(4)) : 'unknown'} value={one.umPerPx ?? ''} onchange={(e) => setUmPerPx(one, e.currentTarget.value)} />
                µm/px
              </span>
            </label>
            {#if !umPerPxOf(one, editor.project)}<p class="note">No calibration in the file — enter the pixel size from your microscope.</p>{/if}
            <label class="check"><input type="checkbox" bind:checked={one.scaleBar.enabled} onchange={() => { if (one.scaleBar.enabled && (one.scaleBar.unit ?? 'µm') === 'µm' && one.scaleBar.lengthUm === 10) one.scaleBar.lengthUm = niceScaleLength(one, editor.project) ?? 10; commit(); }} /> Show scale bar</label>
            {#if one.scaleBar.enabled}
              {@const unit = one.scaleBar.unit ?? 'µm'}
              <div class="lenrow">
                <NumField label="Length" value={+(one.scaleBar.lengthUm / UNIT_UM[unit]).toPrecision(6)} min={0.0001} step={1} digits={4} onset={(v) => (one.scaleBar.lengthUm = v * UNIT_UM[unit])} />
                <select class="unitsel" title="Unit" value={unit} onchange={(e) => setUnit(one, e.currentTarget.value as ScaleUnit)}>
                  {#each UNITS as u (u)}<option value={u}>{u === 'px' ? 'px (no calibration)' : u}</option>{/each}
                </select>
                <button class="mini" title="Pick a round length about a fifth of the panel" onclick={() => { const v = niceScaleLength(one, editor.project); if (v) { one.scaleBar.lengthUm = v; commit(); } }}>Auto</button>
              </div>
              <div class="grid2">
                <NumField label="Thick" unit="mm" bind:value={one.scaleBar.thicknessMm} min={0.1} step={0.1} />
                <NumField label="Margin" unit="mm" bind:value={one.scaleBar.marginMm} min={0} step={0.2} />
                <label class="field"
                  >Corner
                  <select bind:value={one.scaleBar.position} onchange={commit}>
                    <option value="br">Bottom right</option><option value="bl">Bottom left</option>
                    <option value="tr">Top right</option><option value="tl">Top left</option>
                  </select>
                </label>
                <label class="field"
                  >Direction
                  <select value={one.scaleBar.vertical ? 'v' : 'h'} onchange={(e) => { one.scaleBar.vertical = e.currentTarget.value === 'v' || undefined; commit(); }}>
                    <option value="h">Horizontal</option><option value="v">Vertical</option>
                  </select>
                </label>
              </div>
              <div class="grid2">
                <div class="field">Colour <ColorField bind:value={one.scaleBar.color} onchange={commit} /></div>
                <label class="check"><input type="checkbox" bind:checked={one.scaleBar.showText} onchange={commit} /> Text</label>
              </div>
              {#if one.scaleBar.showText}
                <div class="grid2">
                  <NumField label="Size" unit="pt" bind:value={one.scaleBar.fontPt} min={3} step={0.5} />
                  <input placeholder="auto (e.g. 10 µm)" bind:value={one.scaleBar.text} onchange={commit} />
                </div>
                {#if !one.scaleBar.vertical}
                  <label class="check"><input type="checkbox" checked={!!one.scaleBar.textBelow} onchange={(e) => { one.scaleBar.textBelow = e.currentTarget.checked || undefined; commit(); }} /> Text below the bar</label>
                {/if}
              {/if}
              <label class="check"><input type="checkbox" checked={!!one.scaleBar.box} onchange={(e) => { one.scaleBar.box = e.currentTarget.checked ? { color: one.scaleBar.color.toLowerCase() === '#ffffff' ? '#000000' : '#ffffff', opacity: 0.6 } : undefined; commit(); }} /> Background box</label>
              {#if one.scaleBar.box}
                <div class="grid2">
                  <ColorField bind:value={one.scaleBar.box.color} onchange={commit} />
                  <NumField label="Opacity" bind:value={one.scaleBar.box.opacity} min={0} max={1} step={0.1} />
                </div>
              {/if}
              <button class="small" onclick={() => {
                for (const pg of editor.project.pages) for (const it of pg.items)
                  if (it.type === 'image' && it !== one && umPerPxOf(it, editor.project)) it.scaleBar = { ...$state.snapshot(one.scaleBar), enabled: !it.insetOf || it.scaleBar.enabled };
                commit();
              }}>Use these scale-bar settings on all calibrated panels</button>
            {/if}
          </section>
        {/if}

        {#if info.meta.kind !== 'svg'}
          <section>
            <h3>Adjust &amp; filters</h3>
            <AdjustEditor item={one} />
          </section>
        {/if}

        {#if info.meta.kind === 'stack' && one.channels}
          <section>
            <h3>Channels</h3>
            <ChannelEditor item={one} />
            {#if one.channels.channels.length > 1}
              <div class="splitbox">
                <label class="check"><input type="checkbox" bind:checked={split.grayscale} /> Single channels in grayscale</label>
                <label class="check"><input type="checkbox" bind:checked={split.names} /> Channel names above</label>
                <NumField label="Gap" unit="mm" bind:value={split.gutterMm} min={0} />
                <button class="primary" onclick={() => splitChannels(one, split)}>Split channels + merge</button>
              </div>
            {/if}
          </section>
        {/if}
      {/if}
    {/if}

    {#if one.type === 'text'}
      <section>
        <h3>Text</h3>
        <textarea bind:this={textArea} rows="3" bind:value={one.text} oninput={() => fitText(one)} onchange={commit}></textarea>
        <div class="field"
          >Font
          <FontPicker value={one.fontFamily} defaultLabel="Figure font" onpick={(f) => setTextFont(one, f)} />
        </div>
        <p class="note">Superscript: <code>µm^2</code>, <code>Ca^&#123;2+&#125;</code> · subscript: <code>H_&#123;2&#125;O</code> · literal: <code>\^</code></p>
        <div class="grid2">
          <NumField label="Size" unit="pt" bind:value={one.sizePt} min={1} step={0.5} onset={(v) => { one.sizePt = v; fitText(one); }} />
          <ColorField bind:value={one.color} onchange={commit} />
        </div>
        <div class="btns">
          <label class="check"><input type="checkbox" bind:checked={one.bold} onchange={() => { fitText(one); commit(); }} /> Bold</label>
          <label class="check"><input type="checkbox" bind:checked={one.italic} onchange={() => { fitText(one); commit(); }} /> Italic</label>
          <label class="check"><input type="checkbox" bind:checked={one.vertical} onchange={() => { fitText(one); commit(); }} /> Vertical</label>
        </div>
        <label class="field"
          >Align
          <select bind:value={one.align} onchange={commit}>
            <option value="start">Left</option><option value="middle">Centre</option><option value="end">Right</option>
          </select>
        </label>
        <p class="note">Tip: type µ, α, β, ±, ° directly — the bundled fonts include them.</p>
      </section>
    {/if}

    {#if one.type === 'rect' || one.type === 'ellipse' || one.type === 'line' || one.type === 'arrow'}
      <section>
        <h3>Stroke & fill</h3>
        <div class="grid2">
          <div class="field">Stroke <ColorField bind:value={one.stroke} onchange={commit} /></div>
          <NumField label="Width" unit="pt" bind:value={one.strokePt} min={0.1} step={0.25} />
        </div>
        {#if one.type === 'rect' || one.type === 'ellipse'}
          <div class="grid2">
            <label class="check"><input type="checkbox" checked={one.fill !== 'none'} onchange={(e) => { one.fill = e.currentTarget.checked ? '#ffffff' : 'none'; commit(); }} /> Fill</label>
            {#if one.fill !== 'none'}<ColorField bind:value={one.fill} onchange={commit} />{/if}
          </div>
        {/if}
        <label class="check"><input type="checkbox" bind:checked={one.dashed} onchange={commit} /> Dashed</label>
        {#if one.type === 'line' || one.type === 'arrow'}
          {@const shape = one}
          <div class="grid2">
            <label class="field"
              >Start
              <select value={shape.tail ?? 'none'} onchange={(e) => { shape.tail = e.currentTarget.value as ArrowHead; commit(); }}>
                {#each HEADS as [k, l] (k)}<option value={k}>{l}</option>{/each}
              </select>
            </label>
            <label class="field"
              >End
              <select value={shape.head ?? (shape.type === 'arrow' ? 'filled' : 'none')} onchange={(e) => { shape.head = e.currentTarget.value as ArrowHead; commit(); }}>
                {#each HEADS as [k, l] (k)}<option value={k}>{l}</option>{/each}
              </select>
            </label>
          </div>
          <NumField label="Head size" unit="×" value={shape.headScale ?? 1} min={0.3} max={5} step={0.1} onset={(v) => (shape.headScale = v === 1 ? undefined : v)} />
        {/if}
      </section>
    {/if}
  {:else}
    <section>
      <h3>{items.length} selected</h3>
      <div class="btns">
        <button onclick={() => { align(items, 'left'); commit(); }} title="Align left">⇤ Left</button>
        <button onclick={() => { align(items, 'hcenter'); commit(); }} title="Align centres">↔ Centre</button>
        <button onclick={() => { align(items, 'right'); commit(); }} title="Align right">⇥ Right</button>
        <button onclick={() => { align(items, 'top'); commit(); }} title="Align top">⤒ Top</button>
        <button onclick={() => { align(items, 'vcenter'); commit(); }} title="Align middles">↕ Middle</button>
        <button onclick={() => { align(items, 'bottom'); commit(); }} title="Align bottom">⤓ Bottom</button>
      </div>
      <div class="btns">
        <button onclick={() => { distribute(items, 'x'); commit(); }} disabled={items.length < 3}>Distribute horizontally</button>
        <button onclick={() => { distribute(items, 'y'); commit(); }} disabled={items.length < 3}>Distribute vertically</button>
      </div>
      <div class="btns">
        <button onclick={() => { matchSize(items, 'w'); commit(); }}>Match width</button>
        <button onclick={() => { matchSize(items, 'h'); commit(); }}>Match height</button>
        <button onclick={() => { matchSize(items, 'both'); commit(); }}>Match size</button>
      </div>
      <p class="note">Sizes match the first-selected item.</p>
      <div class="btns">
        {#if items.length === 2}<button onclick={() => swapItems(items[0], items[1])} title="Exchange the two panels' places and sizes">Swap places</button>{/if}
        {#if canPaste(items)}<button onclick={() => pasteStyle(items)} title="Ctrl+Alt+V">Paste style</button>{/if}
        {#if clip.value}
          <button onclick={() => pasteSize(items)}>Paste size</button>
          <button onclick={() => pasteWidth(items)}>Paste width</button>
          <button onclick={() => pasteHeight(items)}>Paste height</button>
        {/if}
      </div>
      {#if !clip.value}<p class="note">Tip: select one panel → Copy style, then select others → Paste style / size.</p>{/if}
    </section>
    <section>
      <h3>Arrange</h3>
      <div class="grid2">
        <NumField label="Columns" bind:value={arrangeCols} step={1} min={1} max={20} digits={0} />
        <NumField label="Gap" unit="mm" bind:value={arrangeGutter} min={0} />
      </div>
      <button class="primary" onclick={() => arrangeSelected(arrangeCols, arrangeGutter)}>Arrange in grid (reading order)</button>
      <button onclick={mergeCells}>Merge into one placeholder</button>
    </section>
  {/if}
</div>

<style>
  .mono {
    font-family: 'Cousine', monospace;
    letter-spacing: 0.08em;
  }
  .err {
    color: #b3261e;
    font-size: 12px;
    margin: 0 0 6px;
  }
  .lenrow {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-bottom: 8px;
  }
  .unitsel {
    width: 74px;
    flex: none;
  }
  .grid2 > input:not([type='checkbox']) {
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .lenrow :global(.num) {
    flex: 1;
    min-width: 0;
  }
  .mini {
    padding: 2px 7px;
    font-size: 11px;
  }
  .linkrow {
    color: var(--accent-hover);
    display: flex;
    gap: 6px;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .linkrow .mini {
    padding: 1px 7px;
    font-size: 11px;
  }
  .inspector {
    padding: 4px 0 28px;
  }
  section {
    border-bottom: 1px solid #f2f1f6;
    padding: 14px 16px;
  }
  h3 {
    font-size: 13px;
    font-weight: 700;
    color: var(--fg);
    margin: 0 0 10px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    font-weight: 700;
    color: var(--accent-hover);
    margin-bottom: 8px;
  }
  .field :global(input:not([type='color'])),
  .field select {
    color: var(--fg);
    font-weight: 400;
  }
  .check {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12.5px;
    margin: 4px 10px 4px 0;
  }
  .grid2,
  .grid3 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    align-items: end;
    margin-bottom: 8px;
  }
  .grid3 {
    grid-template-columns: 1fr 1fr 1fr;
    gap: 6px;
  }
  .grid3 :global(.unit) {
    display: none;
  }
  .btns {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 8px 0;
  }
  .note {
    font-size: 11.5px;
    color: var(--muted);
    margin: 8px 0 0;
    line-height: 1.4;
  }
  .meta {
    font-size: 12px;
    margin-bottom: 8px;
    word-break: break-all;
    background: #f8f8fb;
    border-radius: 10px;
    padding: 8px 10px;
    line-height: 1.5;
  }
  .meta .bad {
    color: #c81e3a;
  }
  .inline {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  textarea {
    width: 100%;
    box-sizing: border-box;
    font-family: inherit;
  }
  .splitbox {
    margin-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: #f8f8fb;
    border-radius: 12px;
    padding: 10px;
  }
  section > button {
    margin-top: 8px;
    width: 100%;
  }
</style>

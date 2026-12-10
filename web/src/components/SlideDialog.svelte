<script lang="ts">
  import { registerAsset } from '../lib/assets';
  import { channelColor, autoWindow, composite, fileSource, hyperstackTiff, levelFor, openTiffSlide, type Level, type Region, type Slide } from '../lib/slide';
  import { folderStore, openZarr, urlStore } from '../lib/zarr';
  import { editor } from '../lib/store.svelte';
  import type { ImageItem } from '../lib/model';

  let { onclose }: { onclose: () => void } = $props();

  let slide = $state<Slide | null>(null);
  /** All series of the open file (scenes, positions, LIF images). */
  let series = $state<Slide[]>([]);
  let seriesIndex = $state(0);
  let error = $state('');
  let busy = $state('');
  let url = $state('');
  let fileInput = $state<HTMLInputElement>();
  let dirInput = $state<HTMLInputElement>();
  let canvas = $state<HTMLCanvasElement>();
  /** Overview: which level, and its scale to the canvas. */
  let ov = $state<{ level: Level; scale: number; w: number; h: number } | null>(null);
  /** Region in level-0 pixels. */
  let region = $state({ x: 0, y: 0, w: 0, h: 0 });
  let z = $state(0);
  let t = $state(0);
  let chans = $state<boolean[]>([]);
  let maxPx = $state(2000);
  let drag: { x0: number; y0: number } | null = null;

  const L0 = $derived(slide?.levels[0]);
  const li = $derived(slide && region.w ? levelFor(slide, region.w, region.h, maxPx) : 0);
  const outLevel = $derived(slide?.levels[li]);
  const outW = $derived(outLevel ? Math.round(region.w / outLevel.downsample) : 0);
  const outH = $derived(outLevel ? Math.round(region.h / outLevel.downsample) : 0);
  const outUm = $derived(slide?.umPerPx && outLevel ? slide.umPerPx * outLevel.downsample : undefined);
  const tooBig = $derived(outW * outH * Math.max(1, chans.filter(Boolean).length) > 120e6);

  /** Open a file by its type; the microscope readers load on demand. */
  async function openFile(f: File): Promise<Slide[]> {
    const src = fileSource(f);
    if (/\.czi$/i.test(f.name)) return (await import('../lib/czi')).openCzi(src);
    if (/\.nd2$/i.test(f.name)) return (await import('../lib/nd2')).openNd2(src);
    if (/\.lif$/i.test(f.name)) return (await import('../lib/lif')).openLif(src);
    return [await openTiffSlide(src)];
  }

  async function open(fn: () => Promise<Slide | Slide[]>) {
    error = '';
    busy = 'Reading…';
    slide = null;
    series = [];
    ov = null;
    try {
      const r = await fn();
      series = Array.isArray(r) ? r : [r];
      seriesIndex = 0;
      await show(series[0]);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = '';
    }
  }

  async function show(s: Slide) {
    slide = s;
    ov = null;
    chans = s.channels.map((_, i) => i < 6);
    z = Math.floor(s.sizeZ / 2);
    t = 0;
    const l0 = s.levels[0];
    // Start with the middle quarter of big slides, the whole of small ones.
    region = l0.width * l0.height > 16e6 ? { x: Math.round(l0.width * 0.375), y: Math.round(l0.height * 0.375), w: Math.round(l0.width / 4), h: Math.round(l0.height / 4) } : { x: 0, y: 0, w: l0.width, h: l0.height };
    await drawOverview();
  }
  async function pickSeries(i: number) {
    seriesIndex = i;
    error = '';
    busy = 'Reading…';
    try {
      await show(series[i]);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = '';
    }
  }

  // A slide dropped on the page arrives through the editor.
  $effect(() => {
    const f = editor.slideFile;
    if (f) {
      editor.slideFile = null;
      open(() => openFile(f));
    }
  });

  function pickFile(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) open(() => openFile(f));
  }
  function pickDir(e: Event) {
    const files = [...((e.currentTarget as HTMLInputElement).files ?? [])];
    if (files.length) open(() => openZarr(folderStore(files)));
  }
  function openUrl() {
    const u = url.trim();
    if (!/^https?:\/\//.test(u)) return (error = 'Enter an http(s) URL of an OME-Zarr image');
    open(() => openZarr(urlStore(u)));
  }

  const at = () => ({ z, t, channels: slide!.rgb ? [0] : chans.map((on, i) => (on ? i : -1)).filter((i) => i >= 0) });
  const windows = (r: Region, c: number[]) => c.map((ci, k) => slide!.channels[ci]?.window ?? autoWindow(r.planes![k]));

  async function drawOverview() {
    if (!slide) return;
    const s = slide;
    // Smallest level at least ~500 px, but never one bigger than ~4k.
    let level = s.levels[s.levels.length - 1];
    for (let i = s.levels.length - 1; i >= 0; i--) {
      level = s.levels[i];
      if (Math.max(level.width, level.height) >= 500) break;
    }
    if (Math.max(level.width, level.height) > 4096 && s.thumbnail) level = s.thumbnail;
    if (Math.max(level.width, level.height) > 4096) {
      ov = null;
      error = 'This image has no small pyramid level, so there is no overview: the region is the middle of the image. Set it with the numbers below.';
      return;
    }
    busy = 'Drawing overview…';
    const a = at();
    if (!a.channels.length) a.channels = [0];
    const r = await level.read(0, 0, level.width, level.height, a);
    const rgba = composite(r, a.channels.map((c) => channelColor(s, c)), s.rgb ? [] : windows(r, a.channels));
    const scale = Math.min(640 / level.width, 400 / level.height);
    const w = Math.max(1, Math.round(level.width * scale));
    const h = Math.max(1, Math.round(level.height * scale));
    ov = { level, scale: scale * (level.width / s.levels[0].width), w, h };
    await Promise.resolve();
    const c = canvas!;
    c.width = w;
    c.height = h;
    const tmp = new OffscreenCanvas(r.w, r.h);
    tmp.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(tmp, 0, 0, w, h);
    busy = '';
  }

  // Overview pointer → level-0 pixels.
  const toL0 = (e: PointerEvent) => {
    const b = canvas!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / ov!.scale, y: (e.clientY - b.top) / ov!.scale };
  };
  function down(e: PointerEvent) {
    if (!ov) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = toL0(e);
    drag = { x0: p.x, y0: p.y };
  }
  function move(e: PointerEvent) {
    if (!drag || !L0) return;
    const p = toL0(e);
    const x = Math.max(0, Math.min(drag.x0, p.x)), y = Math.max(0, Math.min(drag.y0, p.y));
    region = { x: Math.round(x), y: Math.round(y), w: Math.round(Math.min(L0.width, Math.max(drag.x0, p.x)) - x), h: Math.round(Math.min(L0.height, Math.max(drag.y0, p.y)) - y) };
  }
  function up() {
    drag = null;
    if (region.w < 4 || region.h < 4) region = { x: 0, y: 0, w: L0!.width, h: L0!.height };
  }

  async function add() {
    if (!slide || !outLevel) return;
    const s = slide;
    busy = `Reading ${outW} × ${outH} px…`;
    error = '';
    try {
      const a = at();
      const lv = outLevel;
      const r = await lv.read(region.x / lv.downsample, region.y / lv.downsample, outW, outH, a);
      const base = s.name.replace(/\.(ome\.)?(tiff?|svs|btf|zarr)$/i, '');
      const tag = `${base} x${Math.round(region.x)} y${Math.round(region.y)} ${r.w}×${r.h}`;
      let bytes: Uint8Array;
      let name: string;
      if (r.rgba) {
        const c = new OffscreenCanvas(r.w, r.h);
        c.getContext('2d')!.putImageData(new ImageData(r.rgba as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0);
        bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
        name = `${tag}.png`;
      } else {
        bytes = hyperstackTiff(r.planes!, r.w, r.h, outUm);
        name = `${tag}.tif`;
      }
      busy = 'Adding to the figure…';
      const meta = await registerAsset(bytes, name);
      editor.project.assets[meta.id] = meta;
      const placed = editor.placeAssets([meta]);
      const it = editor.page.items.find((i) => i.id === placed[0]?.id) as ImageItem | undefined;
      if (it && outUm) {
        it.umPerPx = outUm;
        editor.commit();
      }
      // Keep the file's channel names, colours and display ranges.
      if (it?.channels && !s.rgb && (s.dtype === 'u8' || s.dtype === 'u16')) {
        it.channels.channels.forEach((ch, k) => {
          const info = s.channels[a.channels[k]];
          if (!info) return;
          ch.name = info.name;
          const m = /^#([0-9a-f]{6})$/i.exec(channelColor(s, a.channels[k]));
          if (m) ch.color = [0, 2, 4].map((q) => parseInt(m[1].slice(q, q + 2), 16)) as [number, number, number];
          if (info.window) [ch.min, ch.max] = info.window;
        });
        editor.commit();
      }
      editor.flash(`Added ${r.w} × ${r.h} px from ${s.name}${outUm ? ` (${outUm.toPrecision(3)} µm/px)` : ''}`, 6000);
      onclose();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = '';
    }
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) onclose();
  }
  const fmt = (n: number) => n.toLocaleString('en-US');
</script>

<svelte:window onkeydown={keydown} />

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && !busy && onclose()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Slide, microscope file or OME-Zarr">
    <div class="top">
      <h2>Region from a slide, microscope file or OME-Zarr</h2>
    </div>
    <div class="sources">
      <button onclick={() => fileInput?.click()} title="Aperio .svs, pyramidal TIFF / BigTIFF, OME-TIFF, Zeiss .czi, Nikon .nd2, Leica .lif">Open image file…</button>
      <button onclick={() => dirInput?.click()} title="The image's .zarr folder (with .zattrs or zarr.json)">Open OME-Zarr folder…</button>
      <input class="url" bind:value={url} placeholder="…or an OME-Zarr URL (https://…/image.zarr)" onkeydown={(e) => e.key === 'Enter' && openUrl()} />
      <button onclick={openUrl} disabled={!url.trim()}>Open URL</button>
      <input bind:this={fileInput} type="file" accept=".svs,.tif,.tiff,.btf,.tf8,.tf2,.ome.tif,.ome.tiff,.czi,.nd2,.lif" hidden onchange={pickFile} />
      <input bind:this={dirInput} type="file" webkitdirectory hidden onchange={pickDir} />
    </div>

    {#if series.length > 1}
      <label class="series">
        Image
        <select value={seriesIndex} onchange={(e) => pickSeries(+e.currentTarget.value)}>
          {#each series as s, i (i)}<option value={i}>{i + 1}. {s.name}</option>{/each}
        </select>
        <span class="muted">{series.length} in this file</span>
      </label>
    {/if}
    {#if slide && L0}
      <p class="info">
        <b>{slide.name}</b> · {slide.format} · {fmt(L0.width)} × {fmt(L0.height)} px · {slide.levels.length} level{slide.levels.length === 1 ? '' : 's'}
        {#if slide.umPerPx}· {slide.umPerPx.toPrecision(3)} µm/px{/if}
        {#if !slide.rgb}· {slide.channels.length} channel{slide.channels.length === 1 ? '' : 's'} ({slide.dtype}){/if}
        {#if slide.sizeZ > 1}· {slide.sizeZ} z{/if}{#if slide.sizeT > 1} · {slide.sizeT} t{/if}
      </p>
      <div class="cols">
        <div class="overview">
          {#if ov}
            <div class="ovwrap" style:width="{ov.w}px" style:height="{ov.h}px">
              <canvas bind:this={canvas} onpointerdown={down} onpointermove={move} onpointerup={up} aria-label="Overview: drag to choose the region"></canvas>
              <div class="sel" style:left="{region.x * ov.scale}px" style:top="{region.y * ov.scale}px" style:width="{region.w * ov.scale}px" style:height="{region.h * ov.scale}px"></div>
            </div>
            <p class="hint">Drag on the overview to choose the region.</p>
          {:else}
            <canvas bind:this={canvas} hidden></canvas>
          {/if}
        </div>
        <div class="form">
          <div class="grid">
            <label>X<input type="number" min="0" max={L0.width} bind:value={region.x} /></label>
            <label>Y<input type="number" min="0" max={L0.height} bind:value={region.y} /></label>
            <label>Width<input type="number" min="1" max={L0.width} bind:value={region.w} /></label>
            <label>Height<input type="number" min="1" max={L0.height} bind:value={region.h} /></label>
          </div>
          <p class="hint">Full-resolution pixels.</p>
          {#if slide.sizeZ > 1}
            <label class="range">Z {z + 1} / {slide.sizeZ}<input type="range" min="0" max={slide.sizeZ - 1} bind:value={z} onchange={drawOverview} /></label>
          {/if}
          {#if slide.sizeT > 1}
            <label class="range">T {t + 1} / {slide.sizeT}<input type="range" min="0" max={slide.sizeT - 1} bind:value={t} onchange={drawOverview} /></label>
          {/if}
          {#if !slide.rgb}
            <div class="chans">
              {#each slide.channels as c, i (i)}
                <label class="check"><input type="checkbox" bind:checked={chans[i]} onchange={drawOverview} /><span class="dot" style:background={channelColor(slide, i)}></span>{c.name}</label>
              {/each}
            </div>
          {/if}
          <label>Long side of the panel image (px)
            <input type="number" min="64" max="16000" step="100" bind:value={maxPx} />
          </label>
          <p class="out" class:warn={tooBig}>
            Reads level {li + 1} of {slide.levels.length} (1/{outLevel ? +outLevel.downsample.toFixed(2) : 1} scale): <b>{fmt(outW)} × {fmt(outH)} px</b>{#if outUm}, {outUm.toPrecision(3)} µm/px{/if}
            {#if tooBig}<br />That is very large for a browser: choose a smaller region or size.{/if}
          </p>
        </div>
      </div>
    {:else if !busy && !error}
      <p class="hint big">Opens Aperio SVS, pyramidal TIFF / BigTIFF and OME-TIFF files of any size (only the tiles you pick are read), Zeiss CZI (mosaics and scenes; uncompressed, Zstd or JPEG), Nikon ND2 (NIS-Elements 4+) and Leica LIF files, and OME-Zarr images (Zarr v2 and v3, Blosc, Zstandard, LZ4, gzip) from a folder or a URL such as the Image Data Resource. Everything stays on your computer; URLs are read directly by your browser.</p>
    {/if}
    {#if error}<p class="error">{error}</p>{/if}
    <div class="actions">
      <span class="muted">{busy}</span>
      <span class="grow"></span>
      <button onclick={onclose} disabled={!!busy}>Cancel</button>
      <button class="primary" onclick={add} disabled={!slide || !!busy || !region.w || (!slide.rgb && !chans.some(Boolean))}>Add region to figure</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.45);
    display: grid;
    place-items: center;
    z-index: 50;
  }
  .dialog {
    background: var(--panel);
    border-radius: 12px;
    padding: 18px 22px;
    width: min(1060px, 96vw);
    max-height: 94vh;
    overflow: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }
  h2 {
    margin: 0;
    font-size: 17px;
  }
  .sources {
    display: flex;
    gap: 8px;
    margin: 12px 0 8px;
    flex-wrap: wrap;
  }
  .url {
    flex: 1;
    min-width: 220px;
  }
  .info {
    font-size: 12.5px;
    margin: 6px 0 10px;
  }
  .cols {
    display: grid;
    grid-template-columns: 660px minmax(0, 1fr);
    gap: 16px;
  }
  .overview {
    min-height: 120px;
  }
  .ovwrap {
    position: relative;
    overflow: hidden;
    background: #111;
    cursor: crosshair;
    user-select: none;
    touch-action: none;
  }
  .ovwrap canvas {
    display: block;
  }
  .sel {
    position: absolute;
    border: 2px solid #facc15;
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    box-sizing: border-box;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
    color: var(--muted);
  }
  label input {
    min-width: 0;
  }
  label.check {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    color: inherit;
    font-size: 12.5px;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1px solid #0003;
  }
  .chans {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }
  .hint {
    font-size: 11.5px;
    color: var(--muted);
    margin: 2px 0 0;
  }
  .hint.big {
    font-size: 13px;
    margin: 10px 0;
  }
  .out {
    font-size: 12.5px;
    margin: 4px 0 0;
  }
  .warn {
    color: #b3261e;
  }
  .error {
    color: #b3261e;
    font-size: 12.5px;
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 14px;
    align-items: center;
  }
  .muted {
    color: var(--muted);
    font-size: 12px;
  }
  .grow {
    flex: 1;
  }
  @media (max-width: 1000px) {
    .cols {
      grid-template-columns: 1fr;
    }
  }
  .dialog .series {
    display: flex;
    flex-direction: row;
    justify-content: flex-start;
    align-items: center;
    gap: 8px;
    margin: 8px 0 0;
  }
  .series select {
    max-width: 420px;
  }
</style>

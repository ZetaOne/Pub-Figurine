<script lang="ts">
  import { DRAG_TYPE, folder, liveSupported, type DirNode, type Entry } from '../lib/folder.svelte';
  import { channelSets, type RGB } from '../lib/folderMatch';
  import { editor } from '../lib/store.svelte';
  import { downloadLayout } from '../lib/exporter';
  import Icon from './Icon.svelte';

  let uploadInput: HTMLInputElement;
  let open = $state<Record<string, boolean>>({ '': true });
  /** Folder chosen for "fill panels by letter" ('' = root). */
  let current = $state('');
  let query = $state('');

  const used = $derived.by(() => {
    editor.project.pages;
    return folder.usedPaths;
  });
  const fillDir = $derived(editor.page.folderFill);
  const selImage = $derived(editor.selected.length === 1 && editor.selected[0].type === 'image' ? editor.selected[0] : null);
  const matches = $derived(query.trim() ? folder.files.filter((f) => f.path.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 200) : []);

  // Small previews: object URLs per file version, made when a row is shown.
  const urls = $state<Record<string, string>>({});
  const made = new Map<string, string>();
  const PREVIEWABLE = /\.(png|jpe?g|svg|webp|gif|bmp)$/i;
  function thumb(node: HTMLElement, e: Entry) {
    const key = `${e.path}|${e.modified}|${e.size}`;
    if (!PREVIEWABLE.test(e.name) || e.size > 25e6 || made.has(key)) return;
    made.set(key, '');
    const io = new IntersectionObserver(async ([x]) => {
      if (!x.isIntersecting) return;
      io.disconnect();
      const url = URL.createObjectURL(await e.file());
      made.set(key, url);
      urls[key] = url;
    });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
  // Channel grid: files like Field01_DAPI.tif, Field01_GFP.tif in the chosen folder.
  const chanSet = $derived.by(() => {
    folder.count;
    return folder.root ? channelSets(folder.files, current) : null;
  });
  let gridColors = $state<Record<string, string>>({});
  let gridIn = $state<Record<string, boolean>>({});
  let gridMerge = $state(true);
  let gridHeaders = $state(true);
  const hexOf = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const rgbOf = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
  function makeGrid() {
    const colors: Record<string, RGB> = {};
    for (const [k, v] of Object.entries(gridColors)) colors[k] = rgbOf(v);
    folder.channelGrid(current, { merge: gridMerge, headers: gridHeaders, colors, inMerge: { ...gridIn } });
  }

  const urlOf = (e: Entry) => urls[`${e.path}|${e.modified}|${e.size}`];

  function drag(ev: DragEvent, e: Entry) {
    ev.dataTransfer?.setData(DRAG_TYPE, JSON.stringify([e.path]));
    ev.dataTransfer!.effectAllowed = 'copy';
  }
  function pickDir(d: DirNode) {
    current = d.path;
    open[d.path] = !open[d.path] || d.path === '';
  }
  function upload(e: Event) {
    const t = e.target as HTMLInputElement;
    folder.fromUpload([...(t.files ?? [])]);
    t.value = '';
  }
  const kb = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);
  const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<input bind:this={uploadInput} type="file" webkitdirectory multiple hidden onchange={upload} />

<div class="side">
  <section>
    <h3><Icon name="folder" size={16} /> Linked folder</h3>
    {#if folder.mode === 'none'}
      <p class="note">
        Link a folder on this computer — for example where your analysis scripts save plots. Place its images on panels; when a file is overwritten, or a newer
        <code>_v2</code> appears, the panel updates by itself. Files named <code>a.png</code>, <code>panel_b.svg</code>… can fill panels (a), (b)… in one go.
      </p>
      {#if liveSupported}
        <button class="primary" onclick={() => folder.choose()}><Icon name="folder" size={15} /> Choose folder…</button>
        {#if editor.project.folder}<p class="note">This figure was linked to <b>{editor.project.folder.name}</b>.</p>{/if}
      {:else}
        <button class="primary" onclick={() => uploadInput.click()}><Icon name="folder" size={15} /> Choose folder…</button>
        <p class="note">This browser cannot watch folders: you get a copy of the folder, and <b>Rescan</b> picks it again to load changes. Chrome and Edge update automatically.</p>
      {/if}
    {:else if folder.mode === 'permission'}
      <p class="note">{folder.error || `Allow access to ${folder.name} again to keep linked panels up to date.`}</p>
      <button class="primary" onclick={() => folder.reconnect()}><Icon name="refresh" size={15} /> Reconnect “{folder.name}”</button>
      <button class="ghost" onclick={() => folder.disconnect()}>Forget folder</button>
    {:else}
      <div class="status">
        <span class="dot" class:snap={folder.mode === 'snapshot'}></span>
        <span><b>{folder.name}</b> · {folder.count} image{folder.count === 1 ? '' : 's'}<br /><small>{folder.mode === 'live' ? 'Watching for changes' : 'Copy — rescan to load changes'}</small></span>
      </div>
      <div class="row">
        {#if folder.mode === 'snapshot'}
          <button onclick={() => uploadInput.click()}><Icon name="refresh" size={14} /> Rescan</button>
        {:else}
          <button onclick={() => folder.choose()}>Change…</button>
        {/if}
        <button class="ghost" onclick={() => folder.disconnect()}>Unlink</button>
      </div>
      {#if folder.error}<p class="err">{folder.error}</p>{/if}
    {/if}
  </section>

  {#if folder.root}
    <section>
      <h3>Fill panels by letter</h3>
      {#if fillDir !== undefined}
        <p class="note">This page takes <code>a.png</code>, <code>b.svg</code>… from <b>{fillDir || folder.name}</b>; new files fill empty panels automatically.</p>
        <div class="row">
          <button onclick={() => folder.fillByLetter(current)}>Fill from “{current || folder.name}”</button>
          <button class="ghost" onclick={() => folder.stopLetterFill()}>Stop</button>
        </div>
        <button class="ghost" title="Panel sizes in mm and inches: save each plot at its final size from Python or R" onclick={() => downloadLayout(editor.project, editor.pageIndex)}>Panel sizes for scripts (JSON)</button>
      {:else}
        <p class="note">Puts <code>a.png</code>, <code>panel_b.tif</code>, <code>fig1c.svg</code>… into panels (a), (b), (c) of this page. Click a folder below to choose it.</p>
        <button onclick={() => folder.fillByLetter(current)}>Fill from “{current || folder.name}”</button>
      {/if}
    </section>

    {#if chanSet}
      <section>
        <h3>Channel grid</h3>
        <p class="note">
          “{current || folder.name}” has {chanSet.fields.length} field{chanSet.fields.length > 1 ? 's' : ''} of view × {chanSet.channels.length} channels. One row per field, one column per
          channel (same display range in every row), plus a merge.
        </p>
        <div class="chans">
          {#each chanSet.channels as ch (ch.name)}
            <label class="chan" title="Colour in the merge">
              <input type="checkbox" checked={gridIn[ch.name] ?? !ch.transmitted} onchange={(e) => (gridIn[ch.name] = e.currentTarget.checked)} disabled={!gridMerge} />
              <input type="color" value={gridColors[ch.name] ?? hexOf(ch.color)} oninput={(e) => (gridColors[ch.name] = e.currentTarget.value)} disabled={!gridMerge} />
              {ch.name}
            </label>
          {/each}
        </div>
        <label class="opt"><input type="checkbox" bind:checked={gridMerge} /> Merge column (ticked channels)</label>
        <label class="opt"><input type="checkbox" bind:checked={gridHeaders} /> Channel and field names as headers</label>
        <button onclick={makeGrid}>Make channel grid</button>
      </section>
    {/if}

    <section class="treesec">
      <input class="search" type="search" placeholder="Filter files…" bind:value={query} />
      {#if selImage}
        <p class="hint">Click a file to put it into the selected panel{selImage.link ? ` (now ${selImage.link.path})` : ''}.</p>
      {:else}
        <p class="hint">Click a file to fill the next empty panel, or drag it onto a panel.</p>
      {/if}
      <div class="tree" role="tree">
        {#if query.trim()}
          {#each matches as e (e.path + e.modified)}{@render file(e, 0, true)}{:else}<p class="note">No matching files.</p>{/each}
        {:else}
          {@render dir(folder.root, 0)}
        {/if}
      </div>
    </section>
  {/if}
</div>

{#snippet dir(d: DirNode, depth: number)}
  <button class="drow" class:cur={current === d.path} style:padding-left="{6 + depth * 14}px" onclick={() => pickDir(d)} title={d.path || d.name}>
    <span class="chev" class:open={open[d.path]}><Icon name="chevron" size={12} /></span>
    <Icon name="folder" size={15} />
    <span class="nm">{d.name}</span>
    {#if fillDir === d.path}<span class="tag">a, b, c…</span>{/if}
  </button>
  {#if open[d.path]}
    {#each d.dirs as c (c.path)}{@render dir(c, depth + 1)}{/each}
    {#each d.files as e (e.path + e.modified)}{@render file(e, depth + 1, false)}{/each}
    {#if !d.dirs.length && !d.files.length}<p class="empty" style:padding-left="{26 + depth * 14}px">No images</p>{/if}
  {/if}
{/snippet}

{#snippet file(e: Entry, depth: number, full: boolean)}
  <button
    class="frow"
    class:linked={used.has(e.path)}
    style:padding-left="{22 + depth * 14}px"
    draggable="true"
    ondragstart={(ev) => drag(ev, e)}
    onclick={() => (selImage ? folder.linkPanel(selImage, e.path) : folder.place([e.path]))}
    title="{e.path} · {kb(e.size)} · {when(e.modified)}"
  >
    <span class="th" use:thumb={e}>
      {#if urlOf(e)}<img src={urlOf(e)} alt="" />{:else}<Icon name="image" size={14} />{/if}
    </span>
    <span class="nm">{full ? e.path : e.name}<small>{kb(e.size)} · {when(e.modified)}</small></span>
    {#if used.has(e.path)}<span class="lk" title="Used in this figure"><Icon name="link" size={13} /></span>{/if}
  </button>
{/snippet}

<style>
  .chans {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 4px 0 6px;
  }
  .chan {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    border: 1px solid var(--line, #ddd);
    border-radius: 6px;
    padding: 2px 6px 2px 4px;
  }
  .chan input[type='color'] {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    background: none;
  }
  .opt {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    margin: 3px 0;
  }
  .side {
    padding: 6px 0;
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  section {
    padding: 12px 14px;
    border-bottom: 1px solid #f2f1f6;
  }
  h3 {
    font-size: 13px;
    font-weight: 700;
    margin: 0 0 8px;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .note,
  .hint {
    font-size: 12px;
    color: var(--muted);
    line-height: 1.45;
    margin: 0 0 8px;
  }
  .hint {
    margin: 6px 0;
  }
  code {
    font-size: 11px;
    background: #f3f1f6;
    padding: 0 3px;
    border-radius: 3px;
  }
  .primary {
    width: 100%;
    background: var(--accent);
    color: #fff;
    border: none;
    font-weight: 600;
    display: flex;
    gap: 6px;
    justify-content: center;
    align-items: center;
    margin-bottom: 8px;
  }
  .primary:hover {
    background: var(--accent-hover);
  }
  .ghost {
    background: transparent;
    border-color: transparent;
    color: var(--muted);
  }
  .row {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .row button {
    display: inline-flex;
    gap: 5px;
    align-items: center;
  }
  .status {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 12.5px;
    margin-bottom: 8px;
  }
  .status small {
    color: var(--muted);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #1aa36f;
    margin-top: 5px;
    flex: none;
    box-shadow: 0 0 0 3px #1aa36f22;
  }
  .dot.snap {
    background: #e3a018;
    box-shadow: 0 0 0 3px #e3a01822;
  }
  .err {
    color: #b3261e;
    font-size: 12px;
  }
  .treesec {
    flex: 1;
    min-height: 200px;
    display: flex;
    flex-direction: column;
    border-bottom: none;
  }
  .search {
    width: 100%;
    box-sizing: border-box;
  }
  .tree {
    flex: 1;
    overflow: auto;
    margin: 0 -8px;
  }
  .drow,
  .frow {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    text-align: left;
    padding-top: 4px;
    padding-bottom: 4px;
    padding-right: 6px;
    border-radius: 7px;
    font-size: 12.5px;
    color: var(--fg);
    font-weight: 400;
  }
  .drow:hover,
  .frow:hover {
    background: #f6f3f8;
  }
  .drow.cur {
    background: var(--accent-soft);
    color: var(--accent-hover);
    font-weight: 600;
  }
  .chev {
    display: inline-flex;
    transition: transform 0.12s;
    color: var(--muted);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: flex;
    flex-direction: column;
    flex: 1;
  }
  .nm small {
    font-size: 10.5px;
    color: var(--muted);
  }
  .frow {
    cursor: grab;
  }
  .th {
    width: 30px;
    height: 30px;
    flex: none;
    border-radius: 5px;
    background: #f3f1f6;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    color: var(--muted);
    box-shadow: 0 0 0 1px #ebeaf1;
  }
  .th img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #fff;
  }
  .frow.linked .th {
    box-shadow: 0 0 0 1.5px var(--accent);
  }
  .lk {
    color: var(--accent);
    display: inline-flex;
  }
  .tag {
    font-size: 10px;
    background: var(--accent);
    color: #fff;
    border-radius: 8px;
    padding: 1px 6px;
  }
  .empty {
    font-size: 11.5px;
    color: var(--muted);
    margin: 2px 0;
  }
</style>

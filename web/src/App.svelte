<script lang="ts">
  import { onMount } from 'svelte';
  import Canvas from './components/Canvas.svelte';
  import ExportDialog from './components/ExportDialog.svelte';
  import ScriptPanel from './components/ScriptPanel.svelte';
  import Inspector from './components/Inspector.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import { addShape, newText } from './lib/actions';
  import { clearAssets } from './lib/assets';
  import { loadEngine, loadWebFonts, version, warmUpExporter } from './lib/engine';
  import { newProject } from './lib/model';
  import { clearAutosave, download, loadProjectZip, restoreAutosave, safeName, saveProjectZip } from './lib/project';
  import { editor } from './lib/store.svelte';

  let ready = $state(false);
  let fatal = $state('');
  let showExport = $state(false);
  let showPython = $state(false);
  let showAbout = $state(false);
  let engineVersion = $state('');
  let canvas = $state<Canvas>();
  let fileInput: HTMLInputElement;
  let projectInput: HTMLInputElement;

  onMount(async () => {
    try {
      await Promise.all([loadEngine(), loadWebFonts()]);
      engineVersion = version();
      warmUpExporter();
      const restored = await restoreAutosave().catch((e) => {
        console.error(e);
        return null;
      });
      if (restored) {
        editor.load(restored);
        editor.flash('Restored your last session');
      }
      ready = true;
    } catch (e) {
      console.error(e);
      fatal = `Could not start: ${(e as Error).message}. This app needs a recent browser with WebAssembly.`;
    }
  });

  async function newFile() {
    if (!confirm('Start a new figure? Unsaved changes in this browser will be replaced (save a .pubfig first if you need them).')) return;
    clearAssets();
    await clearAutosave();
    editor.load(newProject());
  }

  async function openProject(f: File) {
    editor.busy = 'Opening project…';
    try {
      const p = await loadProjectZip(new Uint8Array(await f.arrayBuffer()));
      editor.load(p);
      editor.flash(`Opened ${p.name}`);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      editor.busy = '';
    }
  }

  function saveProject() {
    editor.pruneAssets();
    const data = saveProjectZip($state.snapshot(editor.project) as typeof editor.project);
    download(data, `${safeName(editor.project.name)}.pubfig`, 'application/zip');
    editor.flash('Project saved');
  }

  function isTyping(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); return; }
    if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); showExport = true; return; }
    if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); projectInput.click(); return; }
    if (isTyping(e)) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); editor.duplicateSelected(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); editor.select(editor.page.items.map((i) => i.id)); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); editor.deleteSelected(); return; }
    if (e.key === 'Escape') { editor.cropMode ? (editor.cropMode = false) : editor.select([]); return; }
    if (e.key === '0' && mod) { e.preventDefault(); canvas?.zoomToFit(); return; }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && editor.selection.length) {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 0.5;
      for (const it of editor.selected) if (!it.locked) { it.x += arrows[e.key][0] * step; it.y += arrows[e.key][1] * step; }
      editor.commit();
    }
  }

  async function onPaste(e: ClipboardEvent) {
    if (isTyping(e as unknown as KeyboardEvent)) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      await editor.importFiles(files.map((f, i) => new File([f], f.name || `pasted-${i + 1}.png`, { type: f.type })));
    }
  }

  function addText() {
    const pg = editor.page;
    editor.addItems([newText('Text', { x: pg.widthMm / 2 - 5, y: pg.heightMm / 2 })]);
    setTimeout(() => window.dispatchEvent(new CustomEvent('pubfig:edit-text')), 0);
  }
</script>

<svelte:window onkeydown={onKey} onpaste={onPaste} />

{#if fatal}
  <div class="fatal">{fatal}</div>
{:else if !ready}
  <div class="loading">Loading Pub-Figurine…</div>
{:else}
  <div class="app">
    <header>
      <div class="brand">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} width="26" height="26" alt="" />
        <input class="title" bind:value={editor.project.name} onchange={() => editor.commit()} aria-label="Figure name" />
      </div>
      <div class="group">
        <button onclick={newFile} title="New figure">New</button>
        <button onclick={() => projectInput.click()} title="Open a .pubfig project (Ctrl+O)">Open</button>
        <button onclick={saveProject} title="Download the project as a .pubfig file (Ctrl+S)">Save</button>
      </div>
      <div class="group">
        <button class="primary" onclick={() => fileInput.click()} title="PNG, JPEG, TIFF (incl. 16-bit / multichannel / ImageJ / OME), SVG">+ Images</button>
        <button onclick={addText} title="Add text">T Text</button>
        <button onclick={() => addShape('arrow')} title="Add arrow">→</button>
        <button onclick={() => addShape('line')} title="Add line">／</button>
        <button onclick={() => addShape('rect')} title="Add rectangle">▭</button>
        <button onclick={() => addShape('ellipse')} title="Add ellipse">◯</button>
      </div>
      <div class="group">
        <button onclick={() => editor.undo()} disabled={!editor.canUndo} title="Undo (Ctrl+Z)">↶</button>
        <button onclick={() => editor.redo()} disabled={!editor.canRedo} title="Redo (Ctrl+Shift+Z)">↷</button>
        <button onclick={() => editor.reorder('front')} disabled={!editor.selection.length} title="Bring to front">⬆</button>
        <button onclick={() => editor.reorder('back')} disabled={!editor.selection.length} title="Send to back">⬇</button>
      </div>
      <div class="group">
        <button onclick={() => (editor.zoom = Math.max(0.1, editor.zoom / 1.25))} title="Zoom out">−</button>
        <button class="zoom" onclick={() => canvas?.zoomToFit()} title="Fit (Ctrl+0)">{Math.round(editor.zoom * 100)}%</button>
        <button onclick={() => (editor.zoom = Math.min(8, editor.zoom * 1.25))} title="Zoom in">+</button>
      </div>
      <div class="spacer"></div>
      <span class="save {editor.saveState}" title="Your work is autosaved in this browser">{editor.saveState === 'saved' ? '✓ Saved locally' : editor.saveState === 'saving' ? 'Saving…' : '•'}</span>
      <button onclick={() => (showPython = !showPython)} class:active={showPython} title="Python scripting (numpy, scikit-image, matplotlib…)">Python</button>
      <button class="primary" onclick={() => (showExport = true)} title="Export (Ctrl+E)">Export</button>
      <button class="icon" onclick={() => (showAbout = true)} title="About">?</button>
    </header>

    <aside class="left"><Sidebar /></aside>
    <main><Canvas bind:this={canvas} /></main>
    <aside class="right"><Inspector /></aside>

    <footer>
      {#if editor.busy}<span>{editor.busy}</span>{:else if editor.status}<span>{editor.status}</span>{:else}<span class="muted">Drop images on the page or click a placeholder · Shift-click to multi-select · Alt disables snapping · Double-click an image to crop</span>{/if}
      <span class="muted right">Runs entirely in your browser — nothing is uploaded.</span>
    </footer>
  </div>
{/if}

<input
  bind:this={fileInput}
  type="file"
  multiple
  accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,.tif,.tiff,image/svg+xml,.svg"
  hidden
  onchange={(e) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (files.length) editor.importFiles(files);
  }}
/>
<input
  bind:this={projectInput}
  type="file"
  accept=".pubfig,application/zip"
  hidden
  onchange={(e) => {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (f) openProject(f);
  }}
/>

{#if showExport}<ExportDialog onclose={() => (showExport = false)} />{/if}
{#if showPython}<ScriptPanel onclose={() => (showPython = false)} />{/if}

{#if showAbout}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (showAbout = false)}>
    <div class="about" role="dialog" aria-modal="true" aria-label="About">
      <h2>Pub-Figurine</h2>
      <p>Lay out publication figures and export them as PDF, TIFF, PNG and SVG at any resolution, entirely in your browser. A Rust/WebAssembly engine (engine v{engineVersion}) writes the files; your images never leave your computer.</p>
      <ul>
        <li><b>Save</b> downloads a <code>.pubfig</code> project: a ZIP with your layout (JSON) and the untouched original images.</li>
        <li>Work is also autosaved in this browser. Clearing site data removes it, so save important projects.</li>
        <li>Fonts: Arimo, Tinos and Cousine (SIL OFL), metric-compatible with Arial, Times and Courier.</li>
      </ul>
      <p class="muted">Licensed MIT OR Apache-2.0 · <a href="https://github.com/ZetaOne/Pub-Figurine" target="_blank" rel="noreferrer">Source on GitHub</a></p>
      <button onclick={() => (showAbout = false)}>Close</button>
    </div>
  </div>
{/if}

<style>
  .app {
    display: grid;
    grid-template-columns: 210px 1fr 320px;
    grid-template-rows: auto 1fr auto;
    grid-template-areas: 'head head head' 'left main right' 'foot foot foot';
    height: 100vh;
  }
  header {
    grid-area: head;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
    flex-wrap: wrap;
    row-gap: 4px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .title {
    font-weight: 600;
    border: 1px solid transparent;
    background: transparent;
    width: 150px;
  }
  .title:hover,
  .title:focus {
    border-color: var(--line);
  }
  .group {
    display: flex;
    gap: 2px;
    padding-left: 6px;
    border-left: 1px solid var(--line);
  }
  .zoom {
    min-width: 56px;
  }
  .spacer {
    flex: 1;
  }
  .save {
    font-size: 12px;
    color: var(--muted);
  }
  .save.saved {
    color: #16a34a;
  }
  aside {
    overflow: auto;
    background: var(--panel);
  }
  .left {
    grid-area: left;
    border-right: 1px solid var(--line);
  }
  .right {
    grid-area: right;
    border-left: 1px solid var(--line);
  }
  main {
    grid-area: main;
    min-width: 0;
    min-height: 0;
  }
  footer {
    grid-area: foot;
    display: flex;
    justify-content: space-between;
    padding: 4px 10px;
    font-size: 12px;
    border-top: 1px solid var(--line);
    background: var(--panel);
  }
  .muted {
    color: var(--muted);
  }
  .loading,
  .fatal {
    display: grid;
    place-items: center;
    height: 100vh;
    color: var(--muted);
  }
  .fatal {
    color: #dc2626;
  }
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.45);
    display: grid;
    place-items: center;
    z-index: 50;
  }
  .about {
    background: var(--panel);
    border-radius: 10px;
    padding: 20px 24px;
    width: min(520px, 92vw);
    font-size: 14px;
    line-height: 1.5;
  }
</style>

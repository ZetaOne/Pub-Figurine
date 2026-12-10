<script lang="ts">
  import { mount, onMount, unmount } from 'svelte';
  import ShortcutWindow from './components/ShortcutWindow.svelte';
  import { openPopout, type Popout } from './lib/popout';
  import type { Situation } from './lib/shortcuts';
  import Canvas from './components/Canvas.svelte';
  import ExportDialog from './components/ExportDialog.svelte';
  import ScriptPanel from './components/ScriptPanel.svelte';
  import StartPage from './components/StartPage.svelte';
  import { ensureFont, fonts, usedFonts } from './lib/fonts.svelte';
  import Inspector from './components/Inspector.svelte';
  import Icon from './components/Icon.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import FolderPanel from './components/FolderPanel.svelte';
  import IconPanel from './components/IconPanel.svelte';
  import { folder } from './lib/folder.svelte';
  import { addBracket, addColorbar, addQr, addShape, connectSelected, newText } from './lib/actions';
  import CommandPalette, { type Command } from './components/CommandPalette.svelte';
  import LegendDialog from './components/LegendDialog.svelte';
  import ChartDialog from './components/ChartDialog.svelte';
  import SlideDialog from './components/SlideDialog.svelte';
  import PosterDialog from './components/PosterDialog.svelte';
  import SnapshotsDialog from './components/SnapshotsDialog.svelte';
  import { svgInfo } from './lib/assets';
  import { copyPageImage, downloadLayout, downloadProvenance } from './lib/exporter';
  import { copyStyle, pasteStyle } from './lib/styleClip.svelte';
  import { loadEngine, loadWebFonts, version, warmUpExporter } from './lib/engine';
  import { presetById } from './lib/presets';
  import { download, loadProjectZip, safeName, saveProjectZip } from './lib/project';
  import { editor, VIEW_MODES } from './lib/store.svelte';
  import { watchMath } from './lib/mathState.svelte';

  let ready = $state(false);
  let fatal = $state('');
  let showExport = $state(false);
  let showPython = $state(false);
  let showAbout = $state(false);
  let showShapes = $state(false);
  let showFolder = $state(false);
  let showIcons = $state(false);
  let showLegend = $state(false);
  let showChart = $state(false);
  let showSnaps = $state(false);
  let showPalette = $state(false);
  // ---------- shortcut window (outside the browser window) ----------
  let keysWin: Popout | null = null;
  let keysOpen = $state(false);
  /** Typing in a text field of the main window (for text hints). */
  let typing = $state(false);
  const situation = (): Situation => ({
    showStart,
    selected: editor.selected,
    pageItems: editor.page.items.length,
    cropMode: editor.cropMode,
    roi: !!editor.roiDraw,
    dialog: showExport || showLegend || showSnaps || showChart || showAbout || !!editor.slideOpen || !!editor.posterOpen,
    palette: showPalette,
    python: showPython,
    typing,
    poster: editor.page.items.some((i) => i.role),
  });
  /** Keep the shortcut window above other windows (remembered). */
  let keysOnTop = $state(localStorage.getItem('pubfig.keysOnTop') !== 'no');
  async function toggleKeys() {
    if (keysWin) {
      keysWin.close();
      return;
    }
    await openKeys();
  }
  /** Switch between the on-top window and a normal one (from the window's 📌 button). */
  async function setKeysOnTop(on: boolean): Promise<boolean> {
    keysOnTop = on;
    localStorage.setItem('pubfig.keysOnTop', on ? 'yes' : 'no');
    const old = keysWin;
    if (on) {
      // The floating window needs a click in this page; from the other window it may be refused.
      const ok = await openKeys('pip-only', true);
      if (ok) old?.close();
      return ok;
    }
    old?.close();
    return openKeys('popup');
  }
  async function openKeys(prefer: 'pip' | 'popup' | 'pip-only' = keysOnTop ? 'pip' : 'popup', quiet = false): Promise<boolean> {
    const p = await openPopout(
      'Pub-Figurine · shortcuts',
      { width: 380, height: 660 },
      (doc, _win, kind) => {
        const c = mount(ShortcutWindow, {
          target: doc.body,
          props: {
            kind,
            setOnTop: setKeysOnTop,
            getCommands: () => commands,
            getSituation: situation,
            forward: (e) => onKey(new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, cancelable: true })),
          },
        });
        return () => unmount(c);
      },
      () => {
        if (keysWin === p) {
          keysWin = null;
          keysOpen = false;
        }
      },
      prefer,
    );
    if (!p) {
      if (!quiet) editor.flash('The browser blocked the shortcut window. Allow pop-ups for this site and try again.', 6000);
      return false;
    }
    keysWin = p;
    keysOpen = true;
    return true;
  }
  $effect(() => {
    const open = () => (showLegend = true);
    window.addEventListener('pubfig:legend', open);
    return () => window.removeEventListener('pubfig:legend', open);
  });

  function copyImage() {
    copyPageImage($state.snapshot(editor.project) as typeof editor.project, editor.pageIndex).then(
      () => editor.flash('Figure copied as an image'),
      (err) => editor.flash((err as Error).message, 6000),
    );
  }

  const anySel = () => editor.selection.length > 0;
  const oneImage = () => editor.selected.length === 1 && editor.selected[0].type === 'image';
  const commands = $derived.by((): Command[] => {
    const c: Command[] = [
      { id: 'export', group: 'File', label: 'Export…', keys: 'Ctrl+E', run: () => (showExport = true) },
      { id: 'save', group: 'File', label: 'Save project (.pubfig)', keys: 'Ctrl+S', run: () => saveProject() },
      { id: 'open', group: 'File', label: 'Open project…', keys: 'Ctrl+O', run: () => projectInput.click() },
      { id: 'home', group: 'File', label: 'Start page: new figure, templates, recent', run: home },
      { id: 'copyimg', group: 'File', label: 'Copy page as image', keys: 'Ctrl+Shift+C', run: copyImage },
      { id: 'sizes', group: 'File', label: 'Download panel sizes (JSON)', run: () => downloadLayout(editor.project, editor.pageIndex) },
      { id: 'provcsv', group: 'File', label: 'Download provenance (CSV)', run: () => downloadProvenance($state.snapshot(editor.project) as typeof editor.project, 'csv') },
      { id: 'provjson', group: 'File', label: 'Download provenance (JSON)', run: () => downloadProvenance($state.snapshot(editor.project) as typeof editor.project, 'json') },
      { id: 'legend', group: 'Figure', label: 'Figure legend…', run: () => (showLegend = true) },
      { id: 'snaps', group: 'Figure', label: 'Snapshots (named versions)…', run: () => (showSnaps = true) },
      { id: 'images', group: 'Insert', label: 'Add images…', run: () => fileInput.click() },
      { id: 'poster', group: 'Insert', label: 'New poster (columns or big takeaway)…', run: () => (editor.posterOpen = 'new') },
      { id: 'poster-theme', group: 'Page', label: 'Poster colour theme…', run: () => (editor.posterOpen = 'theme') },
      { id: 'qr', group: 'Insert', label: 'QR code', run: () => addQr() },
      { id: 'connect', group: 'Arrange', label: 'Connect the two selected items with an arrow', run: () => connectSelected('arrow') },
      { id: 'slide', group: 'Insert', label: 'Region from a slide, microscope file (CZI, ND2, LIF) or OME-Zarr…', run: () => (editor.slideOpen = true) },
      { id: 'chart', group: 'Insert', label: 'Chart from data (bar, box, violin, scatter)…', run: () => (showChart = true) },
      { id: 'text', group: 'Insert', label: 'Text', run: addText },
      { id: 'arrow', group: 'Insert', label: 'Arrow', run: () => addShape('arrow') },
      { id: 'line', group: 'Insert', label: 'Line', run: () => addShape('line') },
      { id: 'rect', group: 'Insert', label: 'Box', run: () => addShape('rect') },
      { id: 'ellipse', group: 'Insert', label: 'Ellipse', run: () => addShape('ellipse') },
      { id: 'bracket', group: 'Insert', label: 'Significance bracket (*, **, ***)', run: () => addBracket() },
      { id: 'colorbar', group: 'Insert', label: 'Colour bar', run: () => addColorbar(oneImage() ? (editor.selected[0] as never) : undefined) },
      { id: 'page', group: 'Insert', label: 'New page', run: () => editor.addPage() },
      { id: 'dup-page', group: 'Insert', label: 'Duplicate this page', run: () => editor.addPage(editor.page) },
      { id: 'icons', group: 'Insert', label: showIcons ? 'Hide icon library' : 'Icon library', run: () => { showIcons = !showIcons; showFolder = false; } },
      { id: 'folder', group: 'Panels', label: showFolder ? 'Hide linked folder' : 'Linked folder', run: () => (showFolder = !showFolder) },
      { id: 'python', group: 'Panels', label: 'Python scripting', run: () => (showPython = true) },
      { id: 'undo', group: 'Edit', label: 'Undo', keys: 'Ctrl+Z', run: () => editor.undo(), when: () => editor.canUndo },
      { id: 'redo', group: 'Edit', label: 'Redo', keys: 'Ctrl+Shift+Z', run: () => editor.redo(), when: () => editor.canRedo },
      { id: 'all', group: 'Edit', label: 'Select all', keys: 'Ctrl+A', run: () => editor.select(editor.page.items.filter((i) => !i.hidden).map((i) => i.id)) },
      { id: 'dup', group: 'Edit', label: 'Duplicate selection', keys: 'Ctrl+D', run: () => editor.duplicateSelected(), when: anySel },
      { id: 'group', group: 'Edit', label: 'Group selection (move as one)', keys: 'Ctrl+G', run: () => editor.groupSelected(), when: () => editor.canGroup },
      { id: 'ungroup', group: 'Edit', label: 'Ungroup', keys: 'Ctrl+Shift+G', run: () => editor.ungroupSelected(), when: () => editor.canUngroup },
      { id: 'del', group: 'Edit', label: 'Delete selection', keys: 'Del', run: () => editor.deleteSelected(), when: anySel },
      { id: 'front', group: 'Edit', label: 'Bring to front', run: () => editor.reorder('front'), when: anySel },
      { id: 'back', group: 'Edit', label: 'Send to back', run: () => editor.reorder('back'), when: anySel },
      { id: 'copystyle', group: 'Edit', label: 'Copy style', keys: 'Ctrl+Alt+C', run: () => copyStyle(editor.selected[0]), when: () => editor.selected.length === 1 },
      { id: 'pastestyle', group: 'Edit', label: 'Paste style', keys: 'Ctrl+Alt+V', run: () => pasteStyle(editor.selected), when: anySel },
      { id: 'fit', group: 'View', label: 'Zoom to fit', keys: 'Ctrl+0', run: () => canvas?.zoomToFit() },
      ...VIEW_MODES.map(([k, l]) => ({ id: `view-${k}`, group: 'View', label: k === 'normal' ? 'Normal view' : `Vision check: ${l}`, run: () => (editor.view = k) })),
      { id: 'plotfont', group: 'Figure', label: 'Use the figure font in all SVG plots', run: () => {
        let n = 0;
        for (const pg of editor.project.pages) for (const it of pg.items) if (it.type === 'image' && svgInfo(it.assetId)?.texts) { it.plotFont = true; n++; }
        editor.commit();
        editor.flash(n ? `${n} plot${n === 1 ? '' : 's'} now use ${editor.project.style.fontFamily}` : 'No SVG plots with editable text on this figure');
      } },
      { id: 'help', group: 'Help', label: 'About and help', run: () => (showAbout = true) },
      { id: 'shortcuts', group: 'Help', label: keysOpen ? 'Close the shortcut window' : 'Shortcut window (opens outside the browser window)', run: toggleKeys },
    ];
    editor.project.pages.forEach((p, i) => c.push({ id: `goto-${p.id}`, group: 'Go to', label: `Page: ${p.name}`, run: () => { editor.pageIndex = i; editor.select([]); } }));
    return c;
  });
  // Reconnect the figure's linked folder whenever another figure is opened.
  $effect(() => {
    editor.project.id;
    folder.restore();
  });
  let showStart = $state(true);

  // Download any Google Font the open figure uses (cached after the first time).
  $effect(() => {
    for (const f of usedFonts(editor.project)) {
      const st = fonts.status[f];
      if (st !== 'ready' && st !== 'loading' && st !== 'error')
        ensureFont(f).then((ok) => {
          if (!ok) editor.flash(`Font “${f}” could not be downloaded — the preview and exports fall back to Arimo.`, 6000);
        });
    }
  });
  let started = $state(false);
  const presetLabel = $derived.by(() => {
    const p = presetById(editor.page.presetId);
    return p ? (p.group === 'Custom' ? 'Custom size' : `${p.group} · ${p.name}`) : 'Custom size';
  });
  let engineVersion = $state('');
  let canvas = $state<Canvas>();
  let fileInput: HTMLInputElement;
  let projectInput: HTMLInputElement;

  // LaTeX text: typeset items whose source changed.
  $effect(() => watchMath(editor.page.items));

  onMount(async () => {
    try {
      await Promise.all([loadEngine(), loadWebFonts()]);
      engineVersion = version();
      warmUpExporter();
      ready = true;
    } catch (e) {
      console.error(e);
      fatal = `Could not start: ${(e as Error).message}. This app needs a recent browser with WebAssembly.`;
    }
  });

  /** Back to the start page (the current figure stays in Recent figures). */
  function home() {
    showStart = true;
  }
  function enterEditor() {
    showStart = false;
    started = true;
    setTimeout(() => canvas?.zoomToFit(), 0);
  }

  async function openProject(f: File) {
    editor.busy = 'Opening project…';
    try {
      const p = await loadProjectZip(new Uint8Array(await f.arrayBuffer()));
      editor.load(p);
      editor.flash(`Opened ${p.name}`);
      enterEditor();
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
    // Keys forwarded from the shortcut window have no target.
    if (!(e.target instanceof Element)) return false;
    const t = e.target as HTMLElement;
    return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (showStart) {
      if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); projectInput.click(); }
      return;
    }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); showPalette = !showPalette; return; }
    if (showPalette || showLegend || showSnaps || showChart || editor.slideOpen || editor.posterOpen) return;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); return; }
    if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); showExport = true; return; }
    if (mod && e.altKey && e.code === 'KeyC' && editor.selected.length === 1) { e.preventDefault(); copyStyle(editor.selected[0]); return; }
    if (mod && e.altKey && e.code === 'KeyV' && editor.selected.length) { e.preventDefault(); pasteStyle(editor.selected); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copyImage();
      return;
    }
    if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); projectInput.click(); return; }
    if (isTyping(e)) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); editor.duplicateSelected(); return; }
    if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); e.shiftKey ? editor.ungroupSelected() : editor.groupSelected(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); editor.select(editor.page.items.filter((i) => !i.hidden).map((i) => i.id)); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); editor.deleteSelected(); return; }
    if (e.key === 'Escape' && editor.roiDraw) { editor.roiDraw = null; return; }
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
    if (showStart) return;
    if (isTyping(e as unknown as KeyboardEvent)) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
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

<svelte:window
  onkeydown={onKey}
  onpaste={onPaste}
  onfocusin={(e) => (typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text') || (e.target as HTMLElement).isContentEditable)}
  onfocusout={() => (typing = false)}
/>

{#if fatal}
  <div class="fatal">{fatal}</div>
{:else if !ready}
  <div class="loading">Loading Pub-Figurine…</div>
{:else}
  <div class="app">
    <header>
      <img class="logo" src={`${import.meta.env.BASE_URL}logo.svg`} width="34" height="34" alt="" />
      <div class="titles">
        <input class="title" bind:value={editor.project.name} onchange={() => editor.commit()} aria-label="Figure name" />
        <span class="sub">{presetLabel} · {+editor.page.widthMm.toFixed(1)} × {+editor.page.heightMm.toFixed(1)} mm</span>
      </div>
      <div class="hgroup">
        <button class="hbtn" onclick={home} title="Start page: new figure, templates, recent figures"><Icon name="file" size={16} /> New</button>
        <button class="hbtn" onclick={() => projectInput.click()} title="Open a .pubfig project (Ctrl+O)"><Icon name="open" size={16} /> Open</button>
        <button class="hbtn" onclick={saveProject} title="Download the project as a .pubfig file (Ctrl+S)"><Icon name="save" size={16} /> Save</button>
      </div>
      <div class="spacer"></div>
      <span class="save {editor.saveState}" title="Your work is autosaved in this browser">
        {#if editor.saveState === 'saved'}<Icon name="check" size={14} /> Saved{:else if editor.saveState === 'saving'}Saving…{:else}•{/if}
      </span>
      <button class="hbtn icon" onclick={() => (showPalette = true)} title="Command palette: every action by name (Ctrl+K)" aria-label="Command palette"><Icon name="command" size={17} /></button>
      <button class="hbtn icon" onclick={() => (showLegend = true)} title="Figure legend" aria-label="Figure legend"><Icon name="legend" size={17} /></button>
      <button class="hbtn icon" onclick={() => (showSnaps = true)} title="Snapshots: named versions of this figure" aria-label="Snapshots"><Icon name="history" size={17} /></button>
      <button class="hbtn icon" onclick={() => editor.undo()} disabled={!editor.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" size={17} /></button>
      <button class="hbtn icon" onclick={() => editor.redo()} disabled={!editor.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" size={17} /></button>
      <button class="hbtn" class:on={showPython} onclick={() => (showPython = !showPython)} title="Python scripting (numpy, scikit-image, matplotlib…)"><Icon name="python" size={17} /> Python</button>
      <button class="export" onclick={() => (showExport = true)} title="Export (Ctrl+E)"><Icon name="export" size={17} /> Export</button>
    </header>

    <nav class="rail" aria-label="Tools">
      <button class="tile" onclick={home} title="Start page: templates and recent figures"><Icon name="pages" size={22} />Home</button>
      <button class="tile" class:on={!editor.selection.length} onclick={() => editor.select([])} title="Page size, panel grid and figure style"><Icon name="grid" size={22} />Layout</button>
      <button class="tile" onclick={() => fileInput.click()} title="PNG, JPEG, TIFF (incl. 16-bit / multichannel / ImageJ / OME), SVG, PDF (pages as vectors)"><Icon name="image" size={22} />Images</button>
      <button class="tile" class:on={showFolder} onclick={() => { showFolder = !showFolder; showIcons = false; }} title="Link a folder on this computer: panels follow its files"><Icon name="folder" size={22} />Folder</button>
      <button class="tile" onclick={() => (editor.slideOpen = true)} title="Whole-slide images (SVS, pyramidal / OME-TIFF), Zeiss CZI, Nikon ND2, Leica LIF and OME-Zarr: pick a region, plane and channels"><Icon name="slide" size={22} />Slide</button>
      <button class="tile" onclick={() => (showChart = true)} title="Chart from pasted data: bar with dots, box, violin, scatter"><Icon name="chart" size={22} />Chart</button>
      <button class="tile" onclick={() => (editor.posterOpen = 'new')} title="Conference poster: columns or big-takeaway layout, colour themes, QR code"><Icon name="poster" size={22} />Poster</button>
      <button class="tile" onclick={addText} title="Add text (supports x^2, H_&#123;2&#125;O)"><Icon name="text" size={22} />Text</button>
      <div class="flywrap">
        <button class="tile" class:on={showShapes} onclick={() => (showShapes = !showShapes)} title="Arrows, lines and shapes"><Icon name="shapes" size={22} />Shapes</button>
        {#if showShapes}
          <div class="fly" role="menu">
            {#each [['arrow', 'Arrow'], ['line', 'Line'], ['rect', 'Box'], ['ellipse', 'Ellipse']] as [k, l] (k)}
              <button onclick={() => { addShape(k as 'arrow'); showShapes = false; }}><Icon name={k} size={18} /> {l}</button>
            {/each}
            <button onclick={() => { addBracket(); showShapes = false; }}><Icon name="bracket" size={18} /> Significance bracket</button>
            <button onclick={() => { addQr(); showShapes = false; }}><Icon name="qr" size={18} /> QR code</button>
            <button onclick={() => { addColorbar(oneImage() ? (editor.selected[0] as never) : undefined); showShapes = false; }}><Icon name="colorbar" size={18} /> Colour bar</button>
          </div>
        {/if}
      </div>
      <button class="tile" class:on={showIcons} onclick={() => { showIcons = !showIcons; showFolder = false; }} title="Icon library: 776 public-domain (CC0) science and health icons"><Icon name="icons" size={22} />Icons</button>
      <button class="tile" class:on={showPython} onclick={() => (showPython = !showPython)} title="Python scripting"><Icon name="python" size={22} />Python</button>
      <div class="grow"></div>
      <button class="tile" class:on={keysOpen} onclick={toggleKeys} title="Shortcut window: every shortcut and action, following what you do (opens outside the browser window)"><Icon name="keys" size={22} />Keys</button>
      <button class="tile" onclick={() => (showAbout = true)} title="About & help"><Icon name="help" size={22} />Help</button>
    </nav>

    <aside class="left">{#if showFolder}<FolderPanel />{:else if showIcons}<IconPanel onclose={() => (showIcons = false)} />{:else}<Sidebar />{/if}</aside>
    <main>
      <Canvas bind:this={canvas} />
      <div class="toolbar" role="toolbar" aria-label="Insert and arrange">
        <button class="tb on" title="Select / move" aria-label="Select"><Icon name="cursor" size={17} /></button>
        <span class="sep"></span>
        <button class="tb" onclick={() => fileInput.click()} title="Add images" aria-label="Add images"><Icon name="image" size={17} /></button>
        <button class="tb" onclick={addText} title="Add text" aria-label="Add text"><Icon name="text" size={17} /></button>
        <button class="tb" onclick={() => addShape('rect')} title="Box" aria-label="Box"><Icon name="rect" size={17} /></button>
        <button class="tb" onclick={() => addShape('ellipse')} title="Ellipse" aria-label="Ellipse"><Icon name="ellipse" size={17} /></button>
        <button class="tb" onclick={() => addShape('line')} title="Line" aria-label="Line"><Icon name="line" size={17} /></button>
        <button class="tb" onclick={() => addShape('arrow')} title="Arrow" aria-label="Arrow"><Icon name="arrow" size={17} /></button>
        <span class="sep"></span>
        <button class="tb" onclick={() => editor.reorder('front')} disabled={!editor.selection.length} title="Bring to front" aria-label="Bring to front"><Icon name="front" size={17} /></button>
        <button class="tb" onclick={() => editor.reorder('back')} disabled={!editor.selection.length} title="Send to back" aria-label="Send to back"><Icon name="back" size={17} /></button>
        <span class="sep"></span>
        <label class="tbview" class:on={editor.view !== 'normal'} title="Check the figure as colour-blind readers, grayscale print or a quick glance see it (preview only)">
          <Icon name="eye" size={16} />
          <select bind:value={editor.view} aria-label="Vision check">
            {#each VIEW_MODES as [k, l, d] (k)}<option value={k} title={d}>{l}</option>{/each}
          </select>
        </label>
        <span class="sep"></span>
        <button class="tb" onclick={() => (editor.zoom = Math.max(0.1, editor.zoom / 1.25))} title="Zoom out" aria-label="Zoom out"><Icon name="minus" size={16} /></button>
        <button class="tb zoom" onclick={() => canvas?.zoomToFit()} title="Fit to window (Ctrl+0)">{Math.round(editor.zoom * 100)}%</button>
        <button class="tb" onclick={() => (editor.zoom = Math.min(8, editor.zoom * 1.25))} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size={16} /></button>
      </div>
    </main>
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
  accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,.tif,.tiff,image/svg+xml,.svg,application/pdf,.pdf,.svs,.btf,.czi,.nd2,.lif"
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

{#if ready && showStart}<StartPage onopen={enterEditor} onopenfile={() => projectInput.click()} hasCurrent={started} />{/if}
{#if showExport}<ExportDialog onclose={() => (showExport = false)} />{/if}
{#if showPython}<ScriptPanel onclose={() => (showPython = false)} />{/if}
{#if showLegend}<LegendDialog onclose={() => (showLegend = false)} />{/if}
{#if showChart}<ChartDialog onclose={() => (showChart = false)} />{/if}
{#if editor.slideOpen}<SlideDialog onclose={() => (editor.slideOpen = false)} />{/if}
{#if editor.posterOpen}<PosterDialog tab={editor.posterOpen} onclose={() => (editor.posterOpen = '')} />{/if}
{#if showSnaps}<SnapshotsDialog onclose={() => (showSnaps = false)} />{/if}
{#if showPalette}<CommandPalette {commands} onclose={() => (showPalette = false)} />{/if}

{#if showAbout}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (showAbout = false)}>
    <div class="about" role="dialog" aria-modal="true" aria-label="About">
      <h2>Pub-Figurine</h2>
      <p>Lay out publication figures and export them as PDF, TIFF, PNG and SVG at any resolution, entirely in your browser. A Rust/WebAssembly engine (engine v{engineVersion}) writes the files; your images never leave your computer.</p>
      <ul>
        <li><b>Save</b> downloads a <code>.pubfig</code> project: a ZIP with your layout (JSON) and the untouched original images.</li>
        <li>Work is also autosaved in this browser. Clearing site data removes it, so save important projects.</li>
        <li>Fonts: Arimo, Tinos and Cousine (SIL OFL) are built in, metric-compatible with Arial, Times and Courier. Any Google Font (SIL OFL / Apache) can be picked; it downloads from jsDelivr (Fontsource) on first use and is embedded in exports.</li>
      </ul>
      <p class="muted">Licensed MIT OR Apache-2.0 · <a href="https://github.com/ZetaOne/Pub-Figurine" target="_blank" rel="noreferrer">Source on GitHub</a></p>
      <button onclick={() => (showAbout = false)}>Close</button>
    </div>
  </div>
{/if}

<style>
  .app {
    display: grid;
    grid-template-columns: 76px 244px 1fr 312px;
    grid-template-rows: 58px 1fr 28px;
    grid-template-areas: 'head head head head' 'rail left main right' 'foot foot foot foot';
    height: 100vh;
  }
  header {
    grid-area: head;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 14px 0 20px;
    background: var(--header);
    color: #fff;
    min-width: 0;
  }
  .logo {
    filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.3));
    margin-right: 6px;
  }
  .titles {
    display: flex;
    flex-direction: column;
    min-width: 0;
    margin-right: 10px;
  }
  .title {
    font-weight: 700;
    font-size: 15px;
    border: 1px solid transparent;
    background: transparent;
    color: #fff;
    width: 220px;
    padding: 1px 6px;
    margin-left: -6px;
  }
  .title:hover {
    border-color: rgba(255, 255, 255, 0.35);
  }
  .title:focus {
    background: rgba(255, 255, 255, 0.14);
    border-color: rgba(255, 255, 255, 0.6);
    box-shadow: none;
  }
  .sub {
    font-size: 11.5px;
    opacity: 0.8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hgroup {
    display: flex;
    gap: 4px;
  }
  .hbtn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    border-radius: 10px;
    border: none;
    background: rgba(255, 255, 255, 0.14);
    color: #fff;
  }
  .hbtn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.24);
    border: none;
  }
  .hbtn.icon {
    width: 38px;
    padding: 0;
    justify-content: center;
  }
  .hbtn.on {
    background: rgba(255, 255, 255, 0.3);
  }
  .export {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 16px;
    border-radius: 10px;
    border: none;
    background: #fff;
    color: var(--accent);
    font-weight: 700;
    box-shadow: 0 2px 8px rgba(20, 10, 60, 0.25);
  }
  .export:hover:not(:disabled) {
    background: #fff5f9;
    border: none;
  }
  .spacer {
    flex: 1;
  }
  .save {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    opacity: 0.85;
    margin-right: 6px;
  }
  .rail {
    grid-area: rail;
    background: #fbf8fb;
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 12px 0;
  }
  .grow {
    flex: 1;
  }
  .tile {
    width: 62px;
    padding: 8px 0 7px;
    border-radius: 12px;
    border: none;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    color: #4f5368;
  }
  .tile:hover:not(:disabled) {
    background: #f3edf4;
    border: none;
  }
  .tile.on {
    background: var(--accent-soft);
    color: var(--accent-hover);
    font-weight: 700;
  }
  .flywrap {
    position: relative;
  }
  .fly {
    position: absolute;
    left: 70px;
    top: 0;
    z-index: 30;
    background: #fff;
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: var(--shadow);
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 130px;
  }
  .fly button {
    display: flex;
    align-items: center;
    gap: 8px;
    border: none;
    text-align: left;
    background: transparent;
  }
  .fly button:hover {
    background: var(--accent-soft);
    border: none;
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
    position: relative;
  }
  .toolbar {
    position: absolute;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 5px;
    background: #fff;
    border-radius: 24px;
    box-shadow: 0 4px 18px rgba(22, 26, 43, 0.1), 0 0 0 1px rgba(22, 26, 43, 0.04);
    z-index: 10;
  }
  .tbview {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 4px 0 8px;
    height: 34px;
    border-radius: 17px;
    color: #4f5368;
  }
  .tbview.on {
    background: var(--accent-soft);
    color: var(--accent-hover);
  }
  .tbview select {
    border: none;
    background: transparent;
    font-size: 12px;
    color: inherit;
    padding: 2px;
    max-width: 112px;
  }
  .tb {
    width: 36px;
    height: 34px;
    padding: 0;
    border: none;
    border-radius: 17px;
    background: transparent;
    display: grid;
    place-items: center;
    color: #3e4256;
  }
  .tb:hover:not(:disabled) {
    background: #f3f2f8;
    border: none;
  }
  .tb.on {
    background: #1d2133;
    color: #fff;
  }
  .tb.zoom {
    width: auto;
    padding: 0 8px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .sep {
    width: 1px;
    height: 20px;
    background: var(--line);
    margin: 0 4px;
  }
  footer {
    grid-area: foot;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 12px;
    font-size: 11.5px;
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
    border-radius: 16px;
    box-shadow: 0 24px 60px rgba(22, 26, 43, 0.3);
    padding: 20px 24px;
    width: min(520px, 92vw);
    font-size: 14px;
    line-height: 1.5;
  }
</style>

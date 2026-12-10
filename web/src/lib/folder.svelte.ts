// Linked local folder: browse it as a tree, place its images, and keep panels
// in step with the files. Nothing is uploaded — the browser reads the folder
// on this computer.
//
// Chrome/Edge: File System Access API. The folder handle is kept in IndexedDB
// (per figure), and the folder is re-read every 2 s while the tab is visible;
// changed files are swapped into their panels automatically (one undo step).
// Firefox/Safari: a folder upload is a snapshot; "Rescan" picks it again.

import { processedDims } from './adjust';
import { addHeaders } from './actions';
import { defaultChannels, getAsset, intensityOf, mergePng, percentiles, registerAsset, sniffMime } from './assets';
import { pdfPages } from './pdfimport';
import { channelSets, IMAGE_RE, labelLetter, lettersIn, resolveLink, type FileEntry, type RGB } from './folderMatch';
import { computeLabels, coverCrop } from './layout';
import { PT_TO_MM, type AssetMeta, type FileLink, type ImageItem, type Item, type Page, type PlaceholderItem } from './model';
import { editor } from './store.svelte';

export interface Entry extends FileEntry {
  file(): Promise<File>;
}
export interface DirNode {
  name: string;
  path: string;
  dirs: DirNode[];
  files: Entry[];
}

const SKIP = /^(\.|node_modules$|__pycache__$|\$RECYCLE)/;
const MAX_FILES = 5000;
const MAX_DEPTH = 8;
const POLL_MS = 2000;

export const liveSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

// ---------- IndexedDB: folder handles per figure ----------

const DB = 'pub-figurine-folders';
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const r = fn(open.result.transaction('handles', mode).objectStore('handles'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    };
  });
}
const keyFor = () => editor.project.id ?? 'default';

// ---------- scanning ----------

type DirHandle = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };

async function scanHandle(dir: DirHandle, path: string, depth: number, count: { n: number }): Promise<DirNode> {
  const node: DirNode = { name: dir.name, path, dirs: [], files: [] };
  for await (const h of dir.values()) {
    if (SKIP.test(h.name) || count.n >= MAX_FILES) continue;
    const p = path ? `${path}/${h.name}` : h.name;
    if (h.kind === 'directory') {
      if (depth < MAX_DEPTH) node.dirs.push(await scanHandle(h as DirHandle, p, depth + 1, count));
    } else if (IMAGE_RE.test(h.name)) {
      const fh = h as FileSystemFileHandle;
      try {
        const f = await fh.getFile();
        count.n++;
        node.files.push({ path: p, name: h.name, size: f.size, modified: f.lastModified, file: () => fh.getFile() });
      } catch {
        /* removed while scanning */
      }
    }
  }
  sortNode(node);
  return node;
}

function sortNode(n: DirNode) {
  const cmp = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  n.dirs.sort(cmp);
  n.files.sort(cmp);
}

/** Tree from a folder upload (<input webkitdirectory>); the top folder is the root. */
function treeFromFiles(list: File[]): DirNode {
  const root: DirNode = { name: list[0]?.webkitRelativePath.split('/')[0] ?? 'Folder', path: '', dirs: [], files: [] };
  for (const f of list) {
    const parts = f.webkitRelativePath.split('/').slice(1);
    if (!IMAGE_RE.test(f.name) || parts.some((p) => SKIP.test(p))) continue;
    let node = root;
    for (const d of parts.slice(0, -1)) {
      let next = node.dirs.find((x) => x.name === d);
      if (!next) node.dirs.push((next = { name: d, path: node.path ? `${node.path}/${d}` : d, dirs: [], files: [] }));
      node = next;
    }
    node.files.push({ path: parts.join('/'), name: f.name, size: f.size, modified: f.lastModified, file: async () => f });
  }
  const sortAll = (n: DirNode) => (sortNode(n), n.dirs.forEach(sortAll));
  sortAll(root);
  return root;
}

function flatten(n: DirNode, out: Entry[] = []): Entry[] {
  out.push(...n.files);
  for (const d of n.dirs) flatten(d, out);
  return out;
}

// ---------- panel updates ----------

const linkOf = (e: Entry): FileLink => ({ path: e.path, size: e.size, modified: e.modified });
const same = (l: FileLink, e: Entry) => l.path === e.path && l.size === e.size && l.modified === e.modified;

/** Point an image panel at a new asset, keeping its box, label, scale bar and adjustments. */
function swapAsset(it: ImageItem, meta: AssetMeta) {
  const old = getAsset(it.assetId)?.meta ?? editor.project.assets[it.assetId];
  const [nw, nh] = processedDims(meta, it.adjust);
  // Same relative region of the new image, then trimmed to the panel's aspect (no stretching).
  let c = { x: 0, y: 0, w: nw, h: nh };
  if (old) {
    const [ow, oh] = processedDims(old, it.adjust);
    const sx = nw / ow, sy = nh / oh;
    c = { x: it.crop.x * sx, y: it.crop.y * sy, w: it.crop.w * sx, h: it.crop.h * sy };
  }
  it.crop = coverCrop(c, it.w, it.h);
  if (meta.kind === 'stack') {
    if (it.channels?.channels.length !== meta.stack?.channels) it.channels = defaultChannels(meta);
  } else it.channels = undefined;
  it.assetId = meta.id;
}

export interface ChannelGridOpts {
  merge: boolean;
  headers: boolean;
  /** Merge colour per channel name (default: the suggested colour). */
  colors: Record<string, RGB>;
  /** Channels in the merge (default: all but transmitted light). */
  inMerge: Record<string, boolean>;
}

class Folder {
  name = $state('');
  /** none: no folder · live: watched (Chrome/Edge) · snapshot: uploaded copy · permission: needs a click to reconnect */
  mode = $state<'none' | 'live' | 'snapshot' | 'permission'>('none');
  root = $state.raw<DirNode | null>(null);
  count = $state(0);
  error = $state('');
  files: Entry[] = [];

  #handle: DirHandle | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  #busy = false;
  #queue: Promise<unknown> = Promise.resolve();
  /** Run panel updates one at a time (the poll and button clicks can overlap). */
  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => {});
    return run;
  }
  #projectKey = '';

  /** Called when a figure is opened: reconnect its folder if the browser still allows it. */
  async restore() {
    const key = keyFor();
    if (key === this.#projectKey) return;
    this.#projectKey = key;
    this.#reset();
    if (!liveSupported) return;
    try {
      const h = (await idb('readonly', (s) => s.get(key))) as DirHandle | undefined;
      if (!h || keyFor() !== key) return;
      this.#handle = h;
      this.name = h.name;
      const perm = await (h as unknown as { queryPermission(o: object): Promise<PermissionState> }).queryPermission({ mode: 'read' });
      if (perm === 'granted') await this.#startLive();
      else this.mode = 'permission';
    } catch {
      /* no stored folder */
    }
  }

  #reset() {
    clearInterval(this.#timer);
    this.#handle = null;
    this.mode = 'none';
    this.name = '';
    this.root = null;
    this.files = [];
    this.count = 0;
    this.error = '';
  }

  /** Pick a folder (Chrome/Edge). */
  async choose() {
    try {
      const h = (await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ id: 'pubfig-folder', mode: 'read' })) as DirHandle;
      this.#reset();
      this.#handle = h;
      this.name = h.name;
      editor.project.folder = { name: h.name };
      await idb('readwrite', (s) => s.put(h, keyFor()));
      await this.#startLive();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.error = (e as Error).message;
    }
  }

  /** Re-grant access to the remembered folder (needs a click). */
  async reconnect() {
    if (!this.#handle) return this.choose();
    const perm = await (this.#handle as unknown as { requestPermission(o: object): Promise<PermissionState> }).requestPermission({ mode: 'read' });
    if (perm === 'granted') await this.#startLive();
  }

  /** Folder upload (Firefox/Safari, or as a one-off copy). */
  async fromUpload(list: File[]) {
    if (!list.length) return;
    this.#reset();
    this.root = treeFromFiles(list);
    this.files = flatten(this.root);
    this.count = this.files.length;
    this.name = this.root.name;
    this.mode = 'snapshot';
    editor.project.folder = { name: this.name };
    await this.sync();
  }

  async disconnect() {
    this.#reset();
    delete editor.project.folder;
    try {
      await idb('readwrite', (s) => s.delete(keyFor()));
    } catch {
      /* ignore */
    }
  }

  async #startLive() {
    this.mode = 'live';
    await this.rescan();
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      if (document.visibilityState === 'visible') this.rescan();
    }, this.count > 1500 ? POLL_MS * 3 : POLL_MS);
  }

  async rescan() {
    if (!this.#handle || this.mode !== 'live' || this.#busy) return;
    this.#busy = true;
    try {
      const root = await scanHandle(this.#handle, '', 0, { n: 0 });
      const files = flatten(root);
      const sig = (fs: Entry[]) => fs.map((f) => `${f.path}|${f.size}|${f.modified}`).join('\n');
      if (sig(files) !== sig(this.files)) {
        this.root = root;
        this.files = files;
        this.count = files.length;
      }
      this.error = '';
    } catch (e) {
      // Folder deleted/renamed or permission revoked.
      this.error = `Cannot read the folder: ${(e as Error).message}`;
      this.mode = 'permission';
      clearInterval(this.#timer);
    } finally {
      this.#busy = false;
    }
    await this.sync();
  }

  entry(path: string): Entry | undefined {
    return this.files.find((f) => f.path === path);
  }

  /** Which project panels use each path (for the "linked" marks in the tree). */
  get usedPaths(): Set<string> {
    const s = new Set<string>();
    for (const p of editor.project.pages) for (const i of p.items) if (i.type === 'image' && i.link) s.add(i.link.path);
    return s;
  }

  async #load(e: Entry, cache: Map<string, AssetMeta>): Promise<AssetMeta | null> {
    const hit = cache.get(e.path);
    if (hit) return hit;
    try {
      const f = await e.file();
      let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
      let name = f.name;
      if (sniffMime(bytes, name) === 'application/pdf') {
        // A linked PDF fills its panel with page 1, as vectors.
        const pg = (await pdfPages(bytes, name, [0])).pages[0];
        bytes = pg.bytes;
        name = pg.name;
      }
      const meta = await registerAsset(bytes, name);
      editor.project.assets[meta.id] = meta;
      cache.set(e.path, meta);
      return meta;
    } catch (err) {
      // Often a file that is still being written: try again on the next scan.
      console.warn('Linked file not loaded', e.path, err);
      return null;
    }
  }

  /** Bring linked panels up to date and fill empty panels by letter. */
  sync() {
    return this.#serial(() => this.#sync());
  }

  async #sync() {
    if (!this.files.length) return;
    const cache = new Map<string, AssetMeta>();
    const changed: string[] = [];
    for (const page of editor.project.pages) {
      for (const it of page.items) {
        if (it.type === 'image' && it.merge && (await this.#refreshMerge(it, cache))) changed.push(`${it.merge.sources.length}-channel merge`);
        if (it.type !== 'image' || !it.link) continue;
        const e = resolveLink(it.link.path, this.files);
        if (!e || same(it.link, e)) continue;
        const meta = await this.#load(e, cache);
        if (!meta) continue;
        if (meta.id !== it.assetId) swapAsset(it, meta);
        it.link = linkOf(e);
        changed.push(e.name);
      }
      if (page.folderFill !== undefined) changed.push(...(await this.#fillLetters(page, page.folderFill, cache, false)));
    }
    if (changed.length) {
      editor.pruneAssets();
      editor.commit();
      const names = [...new Set(changed)];
      editor.flash(`Updated from folder: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`);
    }
  }

  /** Put files a.png, panel_b.svg… into the panels labelled (a), (b)… of a page. */
  async #fillLetters(page: Page, dir: string, cache: Map<string, AssetMeta>, replace: boolean): Promise<string[]> {
    const byLetter = lettersIn(this.files, dir);
    if (!byLetter.size) return [];
    const labels = computeLabels(page, editor.project.style.labelFormat);
    const done: string[] = [];
    for (const [k, it] of page.items.entries()) {
      if (it.type !== 'placeholder' && it.type !== 'image') continue;
      const letter = labelLetter(labels.get(it.id) ?? '');
      const e = letter ? byLetter.get(letter) : undefined;
      if (!e) continue;
      // Automatic filling only takes empty panels; the button also replaces images.
      if (it.type === 'image' && (!replace || (it.link && resolveLink(it.link.path, this.files) === e))) continue;
      const meta = await this.#load(e, cache);
      if (!meta) continue;
      if (it.type === 'placeholder') {
        const img = editor.imageItemFor(meta, it);
        img.label = (it as PlaceholderItem).label;
        img.link = linkOf(e);
        page.items[k] = img as Item;
      } else {
        swapAsset(it, meta);
        it.link = linkOf(e);
      }
      done.push(e.name);
    }
    return done;
  }

  /** Rebuild a merge panel when one of its source files changed. Returns true when it did. */
  async #refreshMerge(it: ImageItem, cache: Map<string, AssetMeta>): Promise<boolean> {
    const srcs = it.merge!.sources;
    const now = srcs.map((s) => resolveLink(s.path, this.files));
    if (now.some((e) => !e) || now.every((e, k) => same(srcs[k].link, e!))) return false;
    const metas = await Promise.all(now.map((e) => this.#load(e!, cache)));
    if (metas.some((m) => !m)) return false;
    const bytes = await mergePng(srcs.map((s, k) => ({ id: metas[k]!.id, color: s.color, min: s.min, max: s.max })));
    if (!bytes) return false;
    const meta = await registerAsset(bytes, getAsset(it.assetId)?.meta.name ?? 'merge.png');
    editor.project.assets[meta.id] = meta;
    if (meta.id !== it.assetId) swapAsset(it, meta);
    srcs.forEach((s, k) => (s.link = linkOf(now[k]!)));
    return true;
  }

  /**
   * Build a channel grid from files such as Field01_DAPI.tif, Field01_GFP.tif …:
   * one row per field of view, one column per channel (same display range in every row), plus a colour merge.
   */
  channelGrid(dir: string, opts: ChannelGridOpts) {
    return this.#serial(() => this.#channelGrid(dir, opts));
  }

  async #channelGrid(dir: string, o: ChannelGridOpts) {
    const set = channelSets(this.files, dir);
    if (!set) return;
    editor.busy = 'Building the channel grid…';
    try {
      const cache = new Map<string, AssetMeta>();
      const metas = new Map<string, AssetMeta>();
      for (const f of set.fields) for (const e of f.files.values()) {
        const m = await this.#load(e, cache);
        if (m) metas.set(e.path, m);
      }
      // One display range per channel, wide enough for every field (rows stay comparable).
      const ranges = new Map<string, [number, number]>();
      for (const ch of set.channels) {
        let lo = Infinity, hi = -Infinity;
        for (const f of set.fields) {
          const e = f.files.get(ch.name);
          const px = e && metas.get(e.path) ? intensityOf(metas.get(e.path)!.id) : null;
          if (!px) continue;
          const [a, b] = percentiles(px.data, 0.001, 0.999);
          lo = Math.min(lo, a);
          hi = Math.max(hi, b);
        }
        if (hi > lo) ranges.set(ch.name, [lo, hi]);
      }
      const merged = set.channels.filter((c) => o.inMerge[c.name] ?? !c.transmitted);
      const withMerge = o.merge && merged.length >= 2;

      if (editor.page.items.length) editor.addPage();
      const pg = editor.page;
      const st = editor.project.style;
      const textMm = Math.max(st.minFontPt, st.textSizePt) * PT_TO_MM;
      const labelSpace = st.labelPosition === 'outside' ? st.labelSizePt * PT_TO_MM + 1.5 : 0;
      const gap = 1.2;
      const left = o.headers ? textMm + 2.5 : 1;
      const top = (o.headers ? textMm + 2 : 1) + labelSpace;
      const cols = set.channels.length + (withMerge ? 1 : 0);
      const w = (pg.widthMm - left - 1 - gap * (cols - 1)) / cols;
      const firstMeta = metas.values().next().value;
      const h = firstMeta ? (w * firstMeta.height) / firstMeta.width : w;

      const made: ImageItem[] = [];
      let y = top;
      for (const f of set.fields) {
        const row: ImageItem[] = [];
        set.channels.forEach((ch, c) => {
          const e = f.files.get(ch.name);
          const meta = e && metas.get(e.path);
          if (!e || !meta) return;
          const it = editor.imageItemFor(meta, { x: left + c * (w + gap), y, w, h });
          it.link = linkOf(e);
          const r = ranges.get(ch.name);
          if (r && meta.kind === 'stack' && it.channels?.channels.length === 1) {
            Object.assign(it.channels.channels[0], { min: r[0], max: r[1], color: [255, 255, 255], name: ch.name });
          } else if (r && meta.kind === 'raster' && (r[0] > 0 || r[1] < 255)) {
            it.adjust = [{ op: 'levels', black: r[0], white: r[1], gamma: 1, out_black: 0, out_white: 255 }];
          }
          row.push(it);
        });
        if (withMerge) {
          const srcs = merged.flatMap((ch) => {
            const e = f.files.get(ch.name);
            const meta = e && metas.get(e.path);
            const r = ranges.get(ch.name);
            return e && meta && r ? [{ e, meta, ch, r }] : [];
          });
          const color = (name: string, fallback: RGB) => o.colors[name] ?? fallback;
          const bytes = srcs.length >= 2 ? await mergePng(srcs.map((s) => ({ id: s.meta.id, color: color(s.ch.name, s.ch.color), min: s.r[0], max: s.r[1] }))) : null;
          if (bytes) {
            const meta = await registerAsset(bytes, `${f.field || 'image'} merge.png`);
            editor.project.assets[meta.id] = meta;
            const it = editor.imageItemFor(meta, { x: left + set.channels.length * (w + gap), y, w, h });
            it.merge = { sources: srcs.map((s) => ({ path: s.e.path, link: linkOf(s.e), color: color(s.ch.name, s.ch.color), min: s.r[0], max: s.r[1] })) };
            row.push(it);
          }
        }
        // One label per row (on its first panel).
        row.forEach((it, k) => (it.label = { enabled: k === 0, text: '' }));
        made.push(...row);
        y += h + gap + labelSpace;
      }
      if (!made.length) return;
      pg.items.push(...made);
      pg.heightMm = Math.max(10, +(y - gap - labelSpace + 1).toFixed(2));
      editor.commit();
      if (o.headers) {
        const named = set.fields.some((f) => f.field);
        addHeaders(made, [...set.channels.map((c) => c.name), ...(withMerge ? ['Merge'] : [])], named ? set.fields.map((f) => f.field) : []);
      }
      editor.flash(`Channel grid: ${set.fields.length} field(s) × ${set.channels.length} channel(s)${withMerge ? ' + merge' : ''}, same display range per channel in every row — it follows the folder.`);
    } finally {
      editor.busy = '';
    }
  }

  /** Fill (and keep filling) the current page's panels from a folder, by letter. */
  fillByLetter(dir: string) {
    return this.#serial(() => this.#fillByLetter(dir));
  }

  async #fillByLetter(dir: string) {
    const page = editor.page;
    page.folderFill = dir;
    const done = await this.#fillLetters(page, dir, new Map(), true);
    editor.pruneAssets();
    editor.commit();
    editor.flash(done.length ? `Filled ${done.length} panel(s) by letter — new files will fill in automatically` : 'No files named a.png, b.svg, panel_c.tif… match the panel labels here');
  }

  stopLetterFill() {
    delete editor.page.folderFill;
    editor.commit();
  }

  /** Place files from the tree: fills the target/selected placeholders, else adds panels. */
  async place(paths: string[], drop?: { x: number; y: number; targetId?: string }) {
    const es = paths.map((p) => this.entry(p)).filter((e): e is Entry => !!e);
    if (!es.length) return;
    const files = await Promise.all(es.map((e) => e.file()));
    await editor.importFiles(files, drop, es.map(linkOf));
  }

  /** Link an existing image panel to a file from the folder. */
  linkPanel(it: ImageItem, path: string) {
    return this.#serial(() => this.#linkPanel(it, path));
  }

  async #linkPanel(it: ImageItem, path: string) {
    const e = this.entry(path);
    if (!e) return;
    const meta = await this.#load(e, new Map());
    if (!meta) return;
    swapAsset(it, meta);
    it.link = linkOf(e);
    editor.pruneAssets();
    editor.commit();
  }
}

export const folder = new Folder();

/** Drag-and-drop type for files dragged from the folder tree. */
export const DRAG_TYPE = 'application/x-pubfig-paths';

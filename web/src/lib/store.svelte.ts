// Editor state (Svelte 5 runes) with snapshot-based undo/redo and autosave.

import { defaultChannels, onAssetsChanged, registerAsset, sniffMime } from './assets';
import { pdfPages } from './pdfimport';

/** Whole-slide formats, and TIFFs too large to decode whole in the browser. */
export const isSlideFile = (f: File) => /\.(svs|btf|tf8|tf2|bif|czi|nd2|lif)$/i.test(f.name) || (/\.(ome\.)?tiff?$/i.test(f.name) && f.size > 300e6);
import { commonPrefix, pathOf, setPath, units as groupUnits } from './groups';
import { readingOrder } from './layout';
import { defaultScaleBar, newPage, newProject, uid, type AssetMeta, type FileLink, type ImageItem, type Item, type Page, type PlaceholderItem, type Project, type RoiKind } from './model';
import { autosave } from './project';
import { remapAnchors, routeConnectors } from './connectors';
import { makeThumbnail } from './thumbs';

const MAX_HISTORY = 200;

export type ViewMode = 'normal' | 'protan' | 'deutan' | 'tritan' | 'gray' | 'blur';
export const VIEW_MODES: [ViewMode, string, string][] = [
  ['normal', 'Normal view', ''],
  ['deutan', 'Deuteranopia', 'green-blind, ~5% of men'],
  ['protan', 'Protanopia', 'red-blind, ~1% of men'],
  ['tritan', 'Tritanopia', 'blue-blind, rare'],
  ['gray', 'Grayscale', 'black-and-white print'],
  ['blur', 'Blurred', 'squint test: does the main result still stand out?'],
];

class Editor {
  project = $state<Project>(newProject());
  pageIndex = $state(0);
  selection = $state<string[]>([]);
  zoom = $state(1);
  /** Bumped when composites finish so the canvas re-renders. */
  assetVersion = $state(0);
  cropMode = $state(false);
  /** Drawing ROIs of this kind on this image panel (see RoiDraw.svelte). */
  roiDraw = $state<{ itemId: string; kind: RoiKind } | null>(null);
  /** On-screen vision check (never exported). */
  view = $state<ViewMode>('normal');
  status = $state('');
  busy = $state('');
  /** A whole-slide image waiting in the region picker (see SlideDialog). */
  slideFile = $state<File | null>(null);
  slideOpen = $state(false);
  /** Poster dialog: closed, or which tab. */
  posterOpen = $state<'' | 'new' | 'theme'>('');
  saveState = $state<'saved' | 'saving' | 'dirty'>('saved');

  #past: string[] = [];
  #future: string[] = [];
  #last = '';
  #saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.#last = JSON.stringify(this.project);
    onAssetsChanged(() => this.assetVersion++);
  }

  get page(): Page {
    return this.project.pages[Math.min(this.pageIndex, this.project.pages.length - 1)];
  }

  get selected(): Item[] {
    const ids = new Set(this.selection);
    return this.page.items.filter((i) => ids.has(i.id));
  }

  get canUndo() {
    return this.#past.length > 0;
  }
  get canRedo() {
    return this.#future.length > 0;
  }

  /** Record the current state as an undo step (call after a finished edit). */
  commit() {
    // Attached connectors follow whatever moved.
    for (const pg of this.project.pages) routeConnectors(pg);
    const now = JSON.stringify($state.snapshot(this.project));
    if (now === this.#last) return;
    this.#past.push(this.#last);
    if (this.#past.length > MAX_HISTORY) this.#past.shift();
    this.#future = [];
    this.#last = now;
    this.project.modified = new Date().toISOString();
    this.scheduleSave();
  }

  undo() {
    const prev = this.#past.pop();
    if (prev === undefined) return;
    this.#future.push(this.#last);
    this.#restore(prev);
  }

  redo() {
    const next = this.#future.pop();
    if (next === undefined) return;
    this.#past.push(this.#last);
    this.#restore(next);
  }

  #restore(json: string) {
    this.#last = json;
    this.project = JSON.parse(json);
    this.pageIndex = Math.min(this.pageIndex, this.project.pages.length - 1);
    const ids = new Set(this.page.items.map((i) => i.id));
    this.selection = this.selection.filter((id) => ids.has(id));
    this.scheduleSave();
  }

  /** Replace the whole project (open / new / restore). `save: false` for an untouched blank figure. */
  load(p: Project, save = true) {
    this.project = p;
    this.pageIndex = 0;
    this.selection = [];
    this.#past = [];
    this.#future = [];
    this.#last = JSON.stringify(p);
    this.assetVersion++;
    this.#thumbAt = 0;
    this.#thumb = undefined;
    if (save) this.scheduleSave();
    else this.saveState = 'saved';
  }

  #thumbAt = 0;
  #thumb: string | undefined;

  scheduleSave() {
    this.saveState = 'dirty';
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(async () => {
      this.saveState = 'saving';
      try {
        const snap = $state.snapshot(this.project) as Project;
        // Refresh the recent-figures thumbnail at most every 10 s.
        if (Date.now() - this.#thumbAt > 10_000) {
          this.#thumbAt = Date.now();
          this.#thumb = await makeThumbnail(snap).catch(() => this.#thumb);
        }
        await autosave(snap, this.#thumb);
        this.saveState = 'saved';
      } catch (e) {
        console.error(e);
        this.saveState = 'dirty';
        this.flash(`Autosave failed: ${(e as Error).message}`);
      }
    }, 800);
  }

  flash(msg: string, ms = 4000) {
    this.status = msg;
    setTimeout(() => {
      if (this.status === msg) this.status = '';
    }, ms);
  }

  item(id: string): Item | undefined {
    return this.page.items.find((i) => i.id === id);
  }

  select(ids: string[]) {
    this.selection = ids;
  }

  /** The ids plus every other member of their outermost groups. */
  withGroups(ids: string[]): string[] {
    const want = new Set(ids);
    const tops = new Set(this.page.items.filter((i) => want.has(i.id)).map((i) => pathOf(i)[0]).filter(Boolean));
    if (!tops.size) return ids;
    const extra = this.page.items.filter((i) => !want.has(i.id) && !i.hidden && tops.has(pathOf(i)[0])).map((i) => i.id);
    return [...ids, ...extra];
  }

  /** Visible members of the group whose path starts with `prefix`. */
  #members(prefix: string[]): Item[] {
    return this.page.items.filter((i) => !i.hidden && prefix.every((g, k) => pathOf(i)[k] === g));
  }

  /** Is the selection exactly one whole group? Returns its path. */
  get selectedGroup(): string[] | null {
    const s = this.selected;
    const c = commonPrefix(s);
    if (s.length < 2 || !c.length) return null;
    return this.#members(c).length === s.length ? c : null;
  }

  /**
   * A second click on an item of the selection: step one group level down
   * towards that item (or select just it).
   */
  narrowTo(id: string) {
    const it = this.item(id);
    if (!it) return;
    const g = this.selectedGroup;
    const p = pathOf(it);
    const level = g ? g.length : 0;
    // A multi-selection of separate things: pick the clicked item's outermost group first.
    const next = g ? p.slice(0, level + 1) : p.slice(0, 1);
    if (next.length > level && next.length <= p.length) {
      const m = this.#members(next);
      if (m.length > 1 && m.length < this.selection.length) {
        this.selection = m.map((i) => i.id);
        return;
      }
    }
    this.selection = [id];
  }

  get canGroup() {
    // Already exactly one group: grouping again would only add a layer.
    return groupUnits(this.selected).length > 1 && !this.selectedGroup;
  }
  get canUngroup() {
    return !!this.selectedGroup || this.selected.some((i) => pathOf(i).length > commonPrefix(this.selected).length);
  }

  /** Group the selection; inside an open group the new group nests in it. */
  groupSelected() {
    if (!this.canGroup) return;
    const sel = this.selected;
    const c = commonPrefix(sel);
    // Take whole sub-groups, so none is split.
    const subs = new Set(sel.map((i) => pathOf(i)[c.length]).filter(Boolean));
    const take = this.#members(c).filter((i) => this.selection.includes(i.id) || subs.has(pathOf(i)[c.length]));
    const g = uid();
    for (const it of take) {
      const p = pathOf(it);
      setPath(it, [...p.slice(0, c.length), g, ...p.slice(c.length)]);
    }
    this.selection = take.map((i) => i.id);
    this.commit();
    this.flash(`Grouped ${take.length} items — click once to pick the group, click again to go inside it.`);
  }

  /** Dissolve the selected group (or each group in the selection), one level. */
  ungroupSelected() {
    const g = this.selectedGroup;
    if (g) {
      for (const it of this.#members(g)) setPath(it, pathOf(it).filter((x, k) => !(k === g.length - 1 && x === g[g.length - 1])));
    } else {
      const level = commonPrefix(this.selected).length;
      const gs = new Set(this.selected.map((i) => pathOf(i)[level]).filter(Boolean));
      if (!gs.size) return;
      for (const it of this.page.items) {
        const p = pathOf(it);
        if (gs.has(p[level])) setPath(it, p.filter((_, k) => k !== level));
      }
    }
    this.commit();
  }

  // ---------- item creation ----------

  addItems(items: Item[]) {
    this.page.items.push(...items);
    this.selection = items.map((i) => i.id);
    this.commit();
  }

  deleteSelected() {
    const ids = new Set(this.selection);
    if (!ids.size) return;
    // Removing a parent also detaches its insets.
    for (const it of this.page.items) if (it.type === 'image' && it.insetOf && ids.has(it.insetOf)) it.insetOf = undefined;
    this.page.items = this.page.items.filter((i) => !ids.has(i.id));
    this.selection = [];
    this.commit();
  }

  duplicateSelected() {
    // Copies of a group form a new group of their own.
    const regroup = new Map<string, string>();
    const gid = (g: string) => regroup.get(g) ?? (regroup.set(g, uid()), regroup.get(g)!);
    const ids = new Map<string, string>();
    const copies = this.selected.map((it) => {
      const c = { ...structuredClone($state.snapshot(it)), id: uid(), x: it.x + 3, y: it.y + 3 } as Item;
      ids.set(it.id, c.id);
      setPath(c, pathOf(it).map(gid));
      return c;
    });
    remapAnchors(copies, ids);
    this.addItems(copies);
  }

  reorder(dir: 'front' | 'back') {
    const ids = new Set(this.selection);
    const sel = this.page.items.filter((i) => ids.has(i.id));
    const rest = this.page.items.filter((i) => !ids.has(i.id));
    this.page.items = dir === 'front' ? [...rest, ...sel] : [...sel, ...rest];
    this.commit();
  }

  /** Create an image panel for an asset, optionally filling a placeholder (cover-crop). */
  imageItemFor(meta: AssetMeta, at: { x: number; y: number; w: number; h?: number }): ImageItem {
    const aspect = meta.width / meta.height;
    const w = at.w;
    const h = at.h ?? w / aspect;
    // Cover-crop to the target aspect.
    let crop = { x: 0, y: 0, w: meta.width, h: meta.height };
    const target = w / h;
    if (Math.abs(target - aspect) > 1e-3) {
      if (target > aspect) {
        const ch = meta.width / target;
        crop = { x: 0, y: (meta.height - ch) / 2, w: meta.width, h: ch };
      } else {
        const cw = meta.height * target;
        crop = { x: (meta.width - cw) / 2, y: 0, w: cw, h: meta.height };
      }
    }
    return {
      id: uid(),
      type: 'image',
      x: at.x,
      y: at.y,
      w,
      h,
      assetId: meta.id,
      crop,
      label: { enabled: true, text: '' },
      scaleBar: { ...defaultScaleBar(), enabled: false },
      channels: defaultChannels(meta),
      insetBox: { show: true, color: '#ffffff', widthPt: 0.75 },
      border: { show: false, color: '#000000', widthPt: 0.5 },
      pixelated: meta.kind === 'stack',
    };
  }

  /** Import files: fill selected/hovered placeholders first, then place freely. */
  async importFiles(files: File[], drop?: { x: number; y: number; targetId?: string }, links?: FileLink[]): Promise<ImageItem[]> {
    const metas: AssetMeta[] = [];
    const metaLinks: (FileLink | undefined)[] = [];
    /** PDF pages keep their printed width when placed freely. */
    const natural = new Map<number, number>();
    this.busy = `Importing ${files.length} file(s)…`;
    try {
      for (const [k, f] of files.entries()) {
        try {
          if (isSlideFile(f)) {
            // Too big to load whole: pick a region and resolution first.
            this.slideFile = f;
            this.slideOpen = true;
            continue;
          }
          const bytes = new Uint8Array(await f.arrayBuffer());
          if (sniffMime(bytes, f.name) === 'application/pdf') {
            this.busy = `Reading ${f.name}…`;
            const { pages, total } = await pdfPages(bytes, f.name);
            if (total > pages.length) this.flash(`${f.name}: imported the first ${pages.length} of ${total} pages`, 6000);
            for (const pg of pages) {
              const meta = await registerAsset(pg.bytes, pg.name);
              this.project.assets[meta.id] = meta;
              metas.push(meta);
              metaLinks.push(undefined);
              natural.set(metas.length - 1, pg.widthMm);
            }
            continue;
          }
          const meta = await registerAsset(bytes, f.name);
          this.project.assets[meta.id] = meta;
          metas.push(meta);
          metaLinks.push(links?.[k]);
        } catch (e) {
          this.flash((e as Error).message, 8000);
        }
      }
    } finally {
      this.busy = '';
    }
    return this.placeAssets(metas, drop, metaLinks, natural);
  }

  /** Put registered assets on the page: into placeholders first, then freely. */
  placeAssets(metas: AssetMeta[], drop?: { x: number; y: number; targetId?: string }, metaLinks: (FileLink | undefined)[] = [], natural = new Map<number, number>()): ImageItem[] {
    if (!metas.length) return [];
    const page = this.page;
    let holders: PlaceholderItem[] = [];
    if (drop?.targetId) {
      const t = this.item(drop.targetId);
      if (t?.type === 'placeholder') holders = [t];
    }
    if (!holders.length) {
      const sel = this.selected.filter((i): i is PlaceholderItem => i.type === 'placeholder');
      holders = sel.length ? readingOrder(sel) : drop ? [] : readingOrder(page.items.filter((i): i is PlaceholderItem => i.type === 'placeholder'));
    }
    if (drop?.targetId && holders.length === 1) {
      // Dropping several files onto one holder: fill it, then continue with other empty holders.
      const rest = readingOrder(page.items.filter((i): i is PlaceholderItem => i.type === 'placeholder' && i.id !== holders[0].id));
      holders = [...holders, ...rest];
    }

    const created: ImageItem[] = [];
    let offset = 0;
    for (const [k, meta] of metas.entries()) {
      const holder = holders.shift();
      if (holder) {
        const img = this.imageItemFor(meta, holder);
        if (metaLinks[k]) img.link = metaLinks[k];
        img.label = holder.label;
        page.items[page.items.indexOf(holder)] = img;
        created.push(img);
      } else {
        const w = Math.min(natural.get(k) ?? 60, natural.has(k) ? page.widthMm - 20 : page.widthMm / 2);
        const x = drop ? drop.x - w / 2 + offset : 10 + offset;
        const y = drop ? drop.y - (w * meta.height) / meta.width / 2 + offset : 10 + offset;
        const img = this.imageItemFor(meta, { x, y, w });
        if (metaLinks[k]) img.link = metaLinks[k];
        page.items.push(img);
        created.push(img);
        offset += 5;
      }
    }
    this.selection = created.map((i) => i.id);
    this.commit();
    this.flash(`Added ${created.length} image(s)`);
    return created;
  }

  // ---------- pages ----------

  addPage(copyOf?: Page) {
    const base = copyOf ?? this.page;
    const p = newPage(base.widthMm, base.heightMm, base.presetId);
    p.name = `Figure ${this.project.pages.length + 1}`;
    if (copyOf) {
      const ids = new Map<string, string>();
      p.items = structuredClone($state.snapshot(copyOf.items)).map((i) => {
        const n = uid();
        ids.set(i.id, n);
        return { ...i, id: n } as Item;
      });
      remapAnchors(p.items, ids);
    }
    this.project.pages.push(p);
    this.pageIndex = this.project.pages.length - 1;
    this.selection = [];
    this.commit();
  }

  deletePage(i: number) {
    if (this.project.pages.length <= 1) return;
    this.project.pages.splice(i, 1);
    this.pageIndex = Math.max(0, Math.min(this.pageIndex, this.project.pages.length - 1));
    this.selection = [];
    this.commit();
  }

  /** Drop asset metadata no page references any more. */
  pruneAssets() {
    const used = new Set(this.project.pages.flatMap((p) => p.items.flatMap((i) => (i.type === 'image' ? [i.assetId] : []))));
    for (const id of Object.keys(this.project.assets)) if (!used.has(id)) delete this.project.assets[id];
  }
}

export const editor = new Editor();

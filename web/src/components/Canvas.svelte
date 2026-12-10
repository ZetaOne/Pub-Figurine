<script lang="ts">
  import { previewSource, sourceSize } from '../lib/assets';
  import { pathOf, scaleAbout } from '../lib/groups';
  import { bbox, rotatePoint, snapRect, snapValue, unionBox, type Guide } from '../lib/layout';
  import type { ImageItem, Item, Rect } from '../lib/model';
  import { renderPage } from '../lib/render';
  import { findAnchor, isConnector, routeConnectors } from '../lib/connectors';
  import RoiDraw from './RoiDraw.svelte';
  import { editor, VIEW_MODES } from '../lib/store.svelte';
  import { DRAG_TYPE, folder } from '../lib/folder.svelte';

  const PX_PER_MM = 96 / 25.4;

  let viewport: HTMLDivElement;
  let host: HTMLDivElement;
  let guides = $state<Guide[]>([]);
  let marquee = $state<Rect | null>(null);
  let dropTarget = $state<string | null>(null);
  /** While dragging a line end: the item it will attach to, and the anchor point. */
  let attachHint = $state<{ box: Rect; rot: number; pt: { x: number; y: number }; auto: boolean } | null>(null);

  const page = $derived(editor.page);
  const scale = $derived(editor.zoom * PX_PER_MM); // px per mm
  const sel = $derived(new Set(editor.selection));
  /** Outline of every group that has a selected member. */
  const groupBoxes = $derived.by(() => {
    const gs = new Map<string, number>();
    for (const i of editor.selected) pathOf(i).forEach((g, k) => gs.set(g, k));
    return [...gs].flatMap(([g, depth]) => {
      const m = page.items.filter((i) => !i.hidden && pathOf(i)[depth] === g);
      // Outer groups get the wider outline.
      return m.length > 1 ? [{ id: g, pad: Math.max(0.4, 1.6 - 0.6 * depth), ...unionBox(m) }] : [];
    });
  });
  /** Corner handles that scale a whole selected group. */
  const groupBox = $derived(editor.selection.length > 1 && editor.selectedGroup && !editor.selected.some((i) => i.locked) ? unionBox(editor.selected) : null);
  const handleMm = $derived(7 / scale);

  const body = $derived.by(() => {
    editor.assetVersion;
    return renderPage(page, editor.project, { mode: 'preview', source: (it) => previewSource(it, editor.project.style.fontFamily) });
  });

  $effect(() => {
    if (host) host.innerHTML = body;
  });

  // ---------- zoom ----------
  export function zoomToFit() {
    if (!viewport) return;
    const r = viewport.getBoundingClientRect();
    const z = Math.min((r.width - 80) / (page.widthMm * PX_PER_MM), (r.height - 120) / (page.heightMm * PX_PER_MM));
    editor.zoom = Math.max(0.1, Math.min(8, z));
  }
  // ROI drawing stops when its panel leaves the page (deleted, or another page shown).
  $effect(() => {
    const d = editor.roiDraw;
    if (d && !page.items.some((i) => i.id === d.itemId && i.type === 'image')) editor.roiDraw = null;
  });

  let lastPageId = '';
  $effect(() => {
    if (page.id !== lastPageId) {
      lastPageId = page.id;
      queueMicrotask(zoomToFit);
    }
  });

  // ---------- coordinates ----------
  let svgEl: SVGSVGElement;
  function toMm(e: { clientX: number; clientY: number }) {
    const r = svgEl.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }

  // ---------- interactions ----------
  type Drag =
    | { kind: 'move'; start: { x: number; y: number }; orig: Map<string, { x: number; y: number }>; moved: boolean; clicked: string; fresh: boolean }
    | { kind: 'gscale'; anchor: { x: number; y: number }; box: { x: number; y: number; w: number; h: number }; orig: Map<string, { x: number; y: number; w: number; h: number }>; moved: boolean }
    | { kind: 'resize'; id: string; handle: string; start: { x: number; y: number }; orig: Item; moved: boolean }
    | { kind: 'pan-crop'; id: string; start: { x: number; y: number }; orig: Rect; moved: boolean }
    | { kind: 'marquee'; start: { x: number; y: number }; additive: boolean; base: string[] }
    | { kind: 'rotate'; id: string; orig: number; moved: boolean };

  const rot = (it: Item) => (it.type === 'line' || it.type === 'arrow' ? 0 : (it.rotation ?? 0));
  const centre = (it: { x: number; y: number; w: number; h: number }) => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });
  /** SVG transform that rotates an item's local frame into page space. */
  const rotT = (it: Item) => {
    const d = rot(it);
    if (!d) return undefined;
    const c = centre(it);
    return `rotate(${d} ${c.x} ${c.y})`;
  };

  function onRotateDown(e: PointerEvent, it: Item) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag = { kind: 'rotate', id: it.id, orig: it.rotation ?? 0, moved: false };
  }
  let drag: Drag | null = null;

  function onItemDown(e: PointerEvent, it: Item) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const p = toMm(e);
    if (e.shiftKey) {
      // Shift-click adds or removes a whole group.
      const ids = new Set(editor.withGroups([it.id]));
      editor.select(sel.has(it.id) ? editor.selection.filter((i) => !ids.has(i)) : [...editor.selection, ...[...ids].filter((i) => !sel.has(i))]);
      return;
    }
    const fresh = !sel.has(it.id);
    if (fresh) editor.select(editor.withGroups([it.id]));
    if (editor.cropMode && it.type === 'image' && editor.selection.length === 1) {
      drag = { kind: 'pan-crop', id: it.id, start: p, orig: { ...it.crop }, moved: false };
      return;
    }
    const orig = new Map(editor.selected.filter((s) => !s.locked).map((s) => [s.id, { x: s.x, y: s.y }]));
    drag = { kind: 'move', start: p, orig, moved: false, clicked: it.id, fresh };
  }

  function onHandleDown(e: PointerEvent, it: Item, handle: string) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag = { kind: 'resize', id: it.id, handle, start: toMm(e), orig: $state.snapshot(it) as Item, moved: false };
  }

  function onGroupHandleDown(e: PointerEvent, corner: string) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const b = groupBox!;
    const anchor = { x: corner.includes('w') ? b.x + b.w : b.x, y: corner.includes('n') ? b.y + b.h : b.y };
    const orig = new Map(editor.selected.map((i) => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h }]));
    drag = { kind: 'gscale', anchor, box: { ...b }, orig, moved: false };
  }

  function onBackgroundDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const p = toMm(e);
    drag = { kind: 'marquee', start: p, additive: e.shiftKey, base: e.shiftKey ? [...editor.selection] : [] };
    if (!e.shiftKey) editor.select([]);
  }

  function onMove(e: PointerEvent) {
    if (!drag) return;
    const p = toMm(e);
    const tol = e.altKey ? -1 : 6 / scale;
    if (drag.kind === 'move') {
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) * scale < 3) return;
      drag.moved = true;
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      const items = page.items.filter((i) => drag!.kind === 'move' && drag!.orig.has(i.id));
      const moved = items.map((i) => {
        const o = (drag as Extract<Drag, { kind: 'move' }>).orig.get(i.id)!;
        return { ...bbox({ ...i, x: o.x + dx, y: o.y + dy }) };
      });
      const s = tol > 0 && moved.length ? snapRect(unionBox(moved), page, new Set(items.map((i) => i.id)), tol) : { dx: 0, dy: 0, guides: [] };
      guides = s.guides;
      for (const i of items) {
        const o = drag.orig.get(i.id)!;
        i.x = o.x + dx + s.dx;
        i.y = o.y + dy + s.dy;
        // A connector dragged away from items that stay put lets go of them.
        if (isConnector(i)) {
          if (i.from && !drag.orig.has(i.from.id)) delete i.from;
          if (i.to && !drag.orig.has(i.to.id)) delete i.to;
        }
      }
      routeConnectors(page);
    } else if (drag.kind === 'gscale') {
      drag.moved = true;
      const d = drag;
      // Uniform scale about the opposite corner (keeps every panel's aspect).
      const s = Math.max(0.1, Math.max(Math.abs(p.x - d.anchor.x) / d.box.w, Math.abs(p.y - d.anchor.y) / d.box.h));
      for (const i of page.items) {
        const o = d.orig.get(i.id);
        if (o) scaleAbout(i, o, d.anchor.x, d.anchor.y, s);
      }
      routeConnectors(page);
    } else if (drag.kind === 'resize') {
      drag.moved = true;
      resize(drag, p, tol, e.shiftKey);
      routeConnectors(page);
    } else if (drag.kind === 'pan-crop') {
      const it = editor.item(drag.id) as ImageItem | undefined;
      const meta = it && sourceSize(it);
      if (!it || !meta) return;
      drag.moved = true;
      const kx = drag.orig.w / it.w, ky = drag.orig.h / it.h;
      // Pointer movement in the panel's own (possibly rotated) frame.
      const [ddx, ddy] = rotatePoint(p.x - drag.start.x, p.y - drag.start.y, 0, 0, -rot(it));
      it.crop.x = clamp(drag.orig.x - ddx * kx, 0, meta.width - drag.orig.w);
      it.crop.y = clamp(drag.orig.y - ddy * ky, 0, meta.height - drag.orig.h);
    } else if (drag.kind === 'rotate') {
      const it = editor.item(drag.id);
      if (!it) return;
      drag.moved = true;
      const c = centre(it);
      let a = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
      a = e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a);
      // Snap gently to the right angles.
      for (const t of [-180, -90, 0, 90, 180, 270]) if (Math.abs(a - t) <= 2) a = t;
      a = ((((a + 180) % 360) + 360) % 360) - 180;
      it.rotation = a === -180 ? 180 : a;
      routeConnectors(page);
    } else if (drag.kind === 'marquee') {
      const r = { x: Math.min(p.x, drag.start.x), y: Math.min(p.y, drag.start.y), w: Math.abs(p.x - drag.start.x), h: Math.abs(p.y - drag.start.y) };
      marquee = r;
      const hit = page.items
        .filter((i) => {
          if (i.hidden) return false;
          const b = bbox(i);
          return b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y;
        })
        .map((i) => i.id);
      editor.select([...new Set([...drag.base, ...editor.withGroups(hit)])]);
    }
  }

  // ---------- click a placeholder to pick an image for it ----------
  let pickInput = $state<HTMLInputElement>();
  let pickTarget: string | null = null;
  function pickFor(id: string) {
    pickTarget = id;
    pickInput?.click();
  }
  async function onPicked(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    const t = pickTarget ? editor.item(pickTarget) : undefined;
    pickTarget = null;
    if (!files.length || !t) return;
    await editor.importFiles(files, { x: t.x + t.w / 2, y: t.y + t.h / 2, targetId: t.id });
  }

  function onUp() {
    // A plain click (no drag, no Shift) on a placeholder opens the file picker for it.
    if (drag?.kind === 'move' && !drag.moved && editor.item(drag.clicked)?.type === 'placeholder' && editor.selection.length <= 1)
      pickFor(drag.clicked);
    // A click (no drag) on a member of an existing multi-selection (or group) selects just that item.
    if (drag?.kind === 'move' && !drag.moved && !drag.fresh && editor.selection.length > 1) editor.narrowTo(drag.clicked);
    if (drag && drag.kind !== 'marquee' && drag.moved) editor.commit();
    drag = null;
    guides = [];
    marquee = null;
    attachHint = null;
  }

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  function resize(d: Extract<Drag, { kind: 'resize' }>, p: { x: number; y: number }, tol: number, shift: boolean) {
    const it = editor.item(d.id);
    if (!it) return;
    const o = d.orig;
    const ex = new Set([it.id]);
    const snap = (v: number, axis: 'x' | 'y') => {
      if (tol <= 0) return v;
      const s = snapValue(v, axis, page, ex, tol);
      if (s.guide) guides = [...guides.filter((g) => g.axis !== axis), s.guide];
      return s.v;
    };
    guides = [];
    if (it.type === 'line' || it.type === 'arrow') {
      // Over another item: attach this end to it (Alt: never).
      const end = d.handle === 'start' ? 'from' : 'to';
      const hit = tol > 0 ? findAnchor(page, p, new Set(page.items.filter(isConnector).map((i) => i.id)), Math.max(tol, 1.5)) : null;
      if (hit) {
        it[end] = hit.anchor;
        routeConnectors(page);
        const pt = d.handle === 'start' ? { x: it.x, y: it.y } : { x: it.x + it.w, y: it.y + it.h };
        attachHint = { box: { x: hit.target.x, y: hit.target.y, w: hit.target.w, h: hit.target.h }, rot: hit.target.rotation ?? 0, pt, auto: !!hit.anchor.auto };
        guides = [];
        return;
      }
      delete it[end];
      attachHint = null;
      const x = snap(p.x, 'x'), y = snap(p.y, 'y');
      if (d.handle === 'start') {
        it.x = x; it.y = y; it.w = o.x + o.w - x; it.h = o.y + o.h - y;
      } else {
        it.w = x - o.x; it.h = y - o.y;
      }
      routeConnectors(page);
      if (shift) {
        // Constrain to 0/45/90°.
        const a = Math.round(Math.atan2(it.h, it.w) / (Math.PI / 4)) * (Math.PI / 4);
        const L = Math.hypot(it.w, it.h);
        if (d.handle === 'start') {
          it.x = o.x + o.w - Math.cos(a) * L; it.y = o.y + o.h - Math.sin(a) * L;
          it.w = o.x + o.w - it.x; it.h = o.y + o.h - it.y;
        } else {
          it.w = Math.cos(a) * L; it.h = Math.sin(a) * L;
        }
      }
      return;
    }
    const deg = rot(o);
    if (deg) {
      // Work in the item's unrotated frame (no snapping); the opposite side stays put.
      const oc = centre(o);
      [p.x, p.y] = rotatePoint(p.x, p.y, oc.x, oc.y, -deg);
      tol = -1;
    }
    let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
    const h = d.handle;
    if (h.includes('w')) x1 = snap(p.x, 'x');
    if (h.includes('e')) x2 = snap(p.x, 'x');
    if (h.includes('n')) y1 = snap(p.y, 'y');
    if (h.includes('s')) y2 = snap(p.y, 'y');
    const min = 1;
    if (x2 - x1 < min) h.includes('w') ? (x1 = x2 - min) : (x2 = x1 + min);
    if (y2 - y1 < min) h.includes('n') ? (y1 = y2 - min) : (y2 = y1 + min);

    const corner = h.length === 2;
    const keepAspect = (it.type === 'image' && corner !== shift) || (it.type !== 'image' && corner && shift);
    if (keepAspect) {
      const aspect = o.w / o.h;
      const w = x2 - x1, hh = y2 - y1;
      if (w / hh > aspect) {
        const nw = hh * aspect;
        h.includes('w') ? (x1 = x2 - nw) : (x2 = x1 + nw);
      } else {
        const nh = w / aspect;
        h.includes('n') ? (y1 = y2 - nh) : (y2 = y1 + nh);
      }
    }
    if (it.type === 'image' && !keepAspect && o.type === 'image') {
      // Edge drag on an image = move the window edge (constant px per mm).
      const meta = sourceSize(it);
      if (meta) {
        const kx = o.crop.w / o.w, ky = o.crop.h / o.h;
        let cx = o.crop.x + (x1 - o.x) * kx;
        let cx2 = o.crop.x + o.crop.w + (x2 - (o.x + o.w)) * kx;
        let cy = o.crop.y + (y1 - o.y) * ky;
        let cy2 = o.crop.y + o.crop.h + (y2 - (o.y + o.h)) * ky;
        if (cx < 0) { x1 -= cx / kx; cx = 0; }
        if (cx2 > meta.width) { x2 -= (cx2 - meta.width) / kx; cx2 = meta.width; }
        if (cy < 0) { y1 -= cy / ky; cy = 0; }
        if (cy2 > meta.height) { y2 -= (cy2 - meta.height) / ky; cy2 = meta.height; }
        it.crop = { x: cx, y: cy, w: cx2 - cx, h: cy2 - cy };
      }
    }
    if (deg) {
      const oc = centre(o);
      const [cx, cy] = rotatePoint((x1 + x2) / 2, (y1 + y2) / 2, oc.x, oc.y, deg);
      const w = x2 - x1, hh = y2 - y1;
      x1 = cx - w / 2; y1 = cy - hh / 2; x2 = x1 + w; y2 = y1 + hh;
    }
    it.x = x1; it.y = y1; it.w = x2 - x1; it.h = y2 - y1;
    if (it.type === 'text') it.w = Math.max(it.w, 1);
  }

  function onWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      editor.zoom = clamp(editor.zoom * Math.exp(-e.deltaY * 0.0015), 0.1, 8);
      return;
    }
    if (editor.cropMode && editor.selection.length === 1) {
      const it = editor.selected[0];
      if (it?.type !== 'image') return;
      const meta = sourceSize(it);
      if (!meta) return;
      e.preventDefault();
      const p = toMm(e);
      if (it.rotation) {
        const c = centre(it);
        [p.x, p.y] = rotatePoint(p.x, p.y, c.x, c.y, -it.rotation);
      }
      const f = Math.exp(e.deltaY * 0.001);
      const c = it.crop;
      const maxF = Math.min(meta.width / c.w, meta.height / c.h);
      const k = Math.min(f, maxF);
      const fx = clamp((p.x - it.x) / it.w, 0, 1), fy = clamp((p.y - it.y) / it.h, 0, 1);
      const nw = Math.max(4, c.w * k), nh = Math.max(4, c.h * (nw / c.w));
      const sx = c.x + c.w * fx, sy = c.y + c.h * fy;
      it.crop = { x: clamp(sx - nw * fx, 0, meta.width - nw), y: clamp(sy - nh * fy, 0, meta.height - nh), w: nw, h: nh };
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => editor.commit(), 400);
    }
  }
  let wheelTimer: ReturnType<typeof setTimeout>;

  // ---------- file drop ----------
  function placeholderAt(p: { x: number; y: number }) {
    for (let i = page.items.length - 1; i >= 0; i--) {
      const it = page.items[i];
      if (it.type === 'placeholder' && !it.hidden && p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it.id;
    }
    return null;
  }
  function imageAt(p: { x: number; y: number }) {
    for (let i = page.items.length - 1; i >= 0; i--) {
      const it = page.items[i];
      if (it.type === 'image' && !it.hidden && p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
    }
    return undefined;
  }
  function onDragOver(e: DragEvent) {
    const types = e.dataTransfer?.types ?? [];
    if (!types.includes('Files') && !types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    dropTarget = svgEl ? placeholderAt(toMm(e)) : null;
  }
  async function onDrop(e: DragEvent) {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files ?? [])];
    const p = toMm(e);
    dropTarget = null;
    const linked = e.dataTransfer?.getData(DRAG_TYPE);
    if (linked) {
      const target = placeholderAt(p) ?? undefined;
      const img = !target ? imageAt(p) : undefined;
      const paths = JSON.parse(linked) as string[];
      if (img && paths.length === 1) await folder.linkPanel(img, paths[0]);
      else await folder.place(paths, { ...p, targetId: target });
      return;
    }
    if (files.length) await editor.importFiles(files, { ...p, targetId: placeholderAt(p) ?? undefined });
  }

  function handlesFor(it: Item): { id: string; x: number; y: number; cursor: string }[] {
    if (it.type === 'line' || it.type === 'arrow')
      return [
        { id: 'start', x: it.x, y: it.y, cursor: 'move' },
        { id: 'end', x: it.x + it.w, y: it.y + it.h, cursor: 'move' },
      ];
    const { x, y, w, h } = it;
    return [
      { id: 'nw', x, y, cursor: 'nwse-resize' },
      { id: 'n', x: x + w / 2, y, cursor: 'ns-resize' },
      { id: 'ne', x: x + w, y, cursor: 'nesw-resize' },
      { id: 'e', x: x + w, y: y + h / 2, cursor: 'ew-resize' },
      { id: 'se', x: x + w, y: y + h, cursor: 'nwse-resize' },
      { id: 's', x: x + w / 2, y: y + h, cursor: 'ns-resize' },
      { id: 'sw', x, y: y + h, cursor: 'nesw-resize' },
      { id: 'w', x, y: y + h / 2, cursor: 'ew-resize' },
    ];
  }

  function dblclick(it: Item) {
    if (it.type === 'text') window.dispatchEvent(new CustomEvent('pubfig:edit-text'));
    if (it.type === 'image') editor.cropMode = !editor.cropMode;
  }
</script>

<!-- Colour-vision simulation (Machado et al. 2009, severity 1, linear RGB) and luminance grayscale. -->
<svg class="defs" aria-hidden="true" width="0" height="0">
  <filter id="pf-view-protan" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.152286 1.052583 -0.204868 0 0  0.114503 0.786281 0.099216 0 0  -0.003882 -0.048116 1.051998 0 0  0 0 0 1 0" /></filter>
  <filter id="pf-view-deutan" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.367322 0.860646 -0.227968 0 0  0.280085 0.672501 0.047413 0 0  -0.011820 0.042940 0.968881 0 0  0 0 0 1 0" /></filter>
  <filter id="pf-view-tritan" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="1.255528 -0.076749 -0.178779 0 0  -0.078411 0.930809 0.147602 0 0  0.004733 0.691367 0.303900 0 0  0 0 0 1 0" /></filter>
  <filter id="pf-view-gray" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0" /></filter>
</svg>

<div
  class="viewport"
  bind:this={viewport}
  onwheel={onWheel}
  ondragover={onDragOver}
  ondrop={onDrop}
  ondragleave={() => (dropTarget = null)}
  role="application"
  aria-label="Figure canvas"
>
  {#if editor.view !== 'normal'}
    {@const v = VIEW_MODES.find((m) => m[0] === editor.view)}
    <div class="viewnote" role="status">Previewing <b>{v?.[1]}</b>{v?.[2] ? ` — ${v[2]}` : ''} · not exported <button onclick={() => (editor.view = 'normal')}>Back to normal</button></div>
  {/if}
  <div class="stage">
    <div class="paper" style:width="{page.widthMm * scale}px" style:height="{page.heightMm * scale}px">
      <div class="render" bind:this={host} style:filter={editor.view === 'normal' ? null : editor.view === 'blur' ? `blur(${Math.max(1.5, 0.9 * scale)}px)` : `url(#pf-view-${editor.view})`}></div>
      <svg
        bind:this={svgEl}
        class="overlay"
        viewBox="0 0 {page.widthMm} {page.heightMm}"
        width={page.widthMm * scale}
        height={page.heightMm * scale}
        onpointermove={onMove}
        onpointerup={onUp}
        onpointercancel={onUp}
        role="presentation"
      >
        <rect class="bg" x="-1000" y="-1000" width="3000" height="3000" onpointerdown={onBackgroundDown} role="presentation" />
        {#each page.items.filter((i) => !i.hidden) as it (it.id)}
          {@const b = bbox(it)}
          {#if it.type === 'line' || it.type === 'arrow'}
            <line
              class="hit"
              x1={it.x}
              y1={it.y}
              x2={it.x + it.w}
              y2={it.y + it.h}
              stroke-width={Math.max(8 / scale, 1)}
              onpointerdown={(e) => onItemDown(e, it)}
              ondblclick={() => dblclick(it)}
              role="presentation"
            />
          {:else}
            <rect
              class="hit"
              class:crop={editor.cropMode && sel.has(it.id) && it.type === 'image'}
              x={rot(it) ? it.x : b.x}
              y={rot(it) ? it.y : b.y}
              width={rot(it) ? it.w : b.w}
              height={rot(it) ? it.h : b.h}
              transform={rotT(it)}
              onpointerdown={(e) => onItemDown(e, it)}
              ondblclick={() => dblclick(it)}
              role="presentation"
            />
          {/if}
          {#if dropTarget === it.id}
            <rect class="drop" x={b.x} y={b.y} width={b.w} height={b.h} />
          {/if}
        {/each}
        {#each groupBoxes as g (g.id)}
          <rect class="group" x={g.x - g.pad} y={g.y - g.pad} width={g.w + 2 * g.pad} height={g.h + 2 * g.pad} stroke-width={1 / scale} stroke-dasharray="{4 / scale} {3 / scale}" />
        {/each}
        {#each editor.selected as it (it.id)}
          {@const b = bbox(it)}
          {#if rot(it)}
            <rect class="sel" x={it.x} y={it.y} width={it.w} height={it.h} transform={rotT(it)} stroke-width={1.5 / scale} />
            <rect class="sel faint" x={b.x} y={b.y} width={b.w} height={b.h} stroke-width={0.75 / scale} />
          {:else}
            <rect class="sel" x={b.x} y={b.y} width={b.w} height={b.h} stroke-width={1.5 / scale} />
          {/if}
          {#if editor.selection.length === 1 && !it.locked}
            {#if it.type !== 'line' && it.type !== 'arrow' && !editor.cropMode}
              <g transform={rotT(it)}>
                <line class="rotline" x1={it.x + it.w / 2} y1={it.y} x2={it.x + it.w / 2} y2={it.y - 18 / scale} stroke-width={1 / scale} />
                <circle
                  class="handle rot"
                  cx={it.x + it.w / 2}
                  cy={it.y - 18 / scale}
                  r={handleMm / 2}
                  stroke-width={1 / scale}
                  onpointerdown={(e) => onRotateDown(e, it)}
                  role="presentation"
                >
                  <title>Rotate (Shift: 15° steps)</title>
                </circle>
              </g>
            {/if}
            <g transform={rotT(it)}>
            {#each handlesFor(it) as h (h.id)}
              <rect
                class="handle"
                class:attached={isConnector(it) && ((h.id === 'start' && it.from) || (h.id === 'end' && it.to))}
                x={h.x - handleMm / 2}
                y={h.y - handleMm / 2}
                width={handleMm}
                height={handleMm}
                stroke-width={1 / scale}
                style:cursor={h.cursor}
                onpointerdown={(e) => onHandleDown(e, it, h.id)}
                role="presentation"
              />
            {/each}
            </g>
          {/if}
        {/each}
        {#if groupBox}
          {#each [['nw', groupBox.x, groupBox.y, 'nwse-resize'], ['ne', groupBox.x + groupBox.w, groupBox.y, 'nesw-resize'], ['se', groupBox.x + groupBox.w, groupBox.y + groupBox.h, 'nwse-resize'], ['sw', groupBox.x, groupBox.y + groupBox.h, 'nesw-resize']] as [id, hx, hy, cur] (id)}
            <rect
              class="handle"
              x={+hx - handleMm / 2}
              y={+hy - handleMm / 2}
              width={handleMm}
              height={handleMm}
              stroke-width={1 / scale}
              style:cursor={cur}
              onpointerdown={(e) => onGroupHandleDown(e, String(id))}
              role="presentation"
            ><title>Scale the group (text keeps its size)</title></rect>
          {/each}
        {/if}
        {#each guides as g, i (i)}
          {#if g.axis === 'x'}
            <line class="guide" x1={g.pos} y1={-500} x2={g.pos} y2={page.heightMm + 500} stroke-width={1 / scale} />
          {:else}
            <line class="guide" x1={-500} y1={g.pos} x2={page.widthMm + 500} y2={g.pos} stroke-width={1 / scale} />
          {/if}
        {/each}
        {#if editor.roiDraw}
          {@const target = page.items.find((i) => i.id === editor.roiDraw?.itemId)}
          {#if target?.type === 'image'}<RoiDraw item={target} {toMm} {scale} />{/if}
        {/if}
        {#if attachHint}
          {@const h = attachHint}
          <g transform="rotate({h.rot} {h.box.x + h.box.w / 2} {h.box.y + h.box.h / 2})">
            <rect class="attach" x={h.box.x} y={h.box.y} width={h.box.w} height={h.box.h} stroke-width={2 / scale} />
          </g>
          <circle class="attach-pt" cx={h.pt.x} cy={h.pt.y} r={4 / scale} stroke-width={1.5 / scale} />
        {/if}
        {#if marquee}
          <rect class="marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} stroke-width={1 / scale} />
        {/if}
      </svg>
    </div>
  </div>
  <input
    bind:this={pickInput}
    type="file"
    multiple
    hidden
    accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,.tif,.tiff,image/svg+xml,.svg,application/pdf,.pdf,.svs,.btf,.czi,.nd2,.lif"
    onchange={onPicked}
  />
  {#if editor.cropMode}
    <div class="hint">Crop mode — drag to pan, scroll to zoom the image. Double-click or Esc to finish.</div>
  {/if}
</div>

<style>
  .viewport {
    position: relative;
    overflow: auto;
    background-color: var(--canvas-bg);
    background-image: radial-gradient(#d9dae5 1px, transparent 1px);
    background-size: 20px 20px;
    height: 100%;
  }
  .stage {
    min-width: 100%;
    min-height: 100%;
    display: grid;
    place-items: center;
    padding: 74px 36px 36px;
    box-sizing: border-box;
    width: max-content;
    height: max-content;
  }
  .paper {
    position: relative;
    box-shadow: 0 1px 3px rgba(22, 26, 43, 0.12), 0 18px 48px rgba(52, 40, 120, 0.14);
    border-radius: 3px;
    background: white;
  }
  .defs {
    position: absolute;
    width: 0;
    height: 0;
  }
  .viewnote {
    position: sticky;
    top: 62px;
    margin: 0 auto;
    width: max-content;
    z-index: 5;
    background: #16193a;
    color: #fff;
    font-size: 12px;
    padding: 6px 8px 6px 14px;
    border-radius: 16px;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .viewnote button {
    border: none;
    color: #16193a;
    background: #fff;
    border-radius: 12px;
    padding: 3px 10px;
    font-size: 11.5px;
  }
  .render,
  .overlay {
    position: absolute;
    inset: 0;
  }
  .render :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .overlay {
    overflow: visible;
    touch-action: none;
  }
  .bg {
    fill: transparent;
  }
  .hit {
    fill: transparent;
    stroke: transparent;
    cursor: move;
  }
  .hit.crop {
    cursor: grab;
  }
  .sel {
    fill: none;
    stroke: var(--accent);
    pointer-events: none;
  }
  .handle {
    fill: white;
    stroke: var(--accent);
  }
  .handle.attached {
    fill: #2563eb;
    stroke: #fff;
  }
  .handle.rot {
    cursor: grab;
  }
  .sel.faint {
    stroke-dasharray: 2 2;
    opacity: 0.5;
  }
  .rotline {
    stroke: var(--accent);
    pointer-events: none;
  }
  .guide {
    stroke: #ec4899;
    pointer-events: none;
  }
  .group {
    fill: none;
    stroke: var(--accent);
    opacity: 0.7;
    pointer-events: none;
  }
  .marquee {
    fill: rgba(37, 99, 235, 0.08);
    stroke: var(--accent);
    stroke-dasharray: 2 2;
    pointer-events: none;
  }
  .drop {
    fill: rgba(37, 99, 235, 0.15);
    stroke: var(--accent);
    stroke-width: 0.6;
    pointer-events: none;
  }
  .hint {
    position: sticky;
    bottom: 12px;
    left: 0;
    margin: 0 auto;
    width: fit-content;
    background: #111827;
    color: white;
    padding: 6px 12px;
    border-radius: 6px;
    font-size: 12px;
  }
  .attach {
    fill: rgba(37, 99, 235, 0.06);
    stroke: #2563eb;
    pointer-events: none;
  }
  .attach-pt {
    fill: #2563eb;
    stroke: #fff;
    pointer-events: none;
  }
</style>

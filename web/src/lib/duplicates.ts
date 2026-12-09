// Duplicate / reused panel check (preflight): flags image panels that show the
// same picture, even rotated by a right angle, mirrored, recoloured or rescaled,
// across every page of the figure. Runs on small fingerprints, cached.

import { getAsset, renderPixels } from './assets';
import { compare, fingerprint, overlapFraction, SAME, TRANSFORM_NAMES, type Fingerprint } from './dupcheck';
import { grayOf, type Found, type Gray } from './dupsearch';
import { dupState } from './dupState.svelte';
import type { DupResult } from './dupWorker';
import { computeLabels } from './layout';
import type { ImageItem, Project } from './model';
import type { Issue } from './preflight';

/** Longest side of the pixels a fingerprint is taken from. */
const FP_SOURCE = 512;

const fps = new Map<string, Fingerprint | null>();
const grays = new Map<string, Gray | null>();

/** What a panel shows, independent of where it sits on the page. */
function contentKey(it: ImageItem): string {
  const c = it.channels;
  const ch = c && { z: c.zProject ? c.zProject : c.z, t: c.t, inv: c.invert, on: c.channels.map((k) => [k.index, k.enabled, k.color, k.min, k.max, k.gamma]) };
  return JSON.stringify([it.assetId, it.adjust ?? null, it.lut ?? null, ch ?? null, ...[it.crop.x, it.crop.y, it.crop.w, it.crop.h].map(Math.round)]);
}

function fingerprintOf(it: ImageItem): Fingerprint | null {
  const key = contentKey(it);
  if (fps.has(key)) return fps.get(key)!;
  let fp: Fingerprint | null = null;
  try {
    const meta = getAsset(it.assetId)?.meta;
    if (meta) {
      const step = Math.max(1, Math.ceil(Math.max(meta.width, meta.height) / FP_SOURCE));
      const px = renderPixels(it, step);
      const crop = { x: it.crop.x / step, y: it.crop.y / step, w: it.crop.w / step, h: it.crop.h / step };
      fp = fingerprint(px.data, px.w, px.h, crop);
      grays.set(key, fp ? grayOf(px.data, px.w, px.h, crop) : null);
    }
  } catch {
    fp = null; // pixels not available (yet): skip this panel
  }
  if (fps.size > 500) {
    const old = fps.keys().next().value!;
    fps.delete(old);
    grays.delete(old);
  }
  // Do not cache misses caused by data that has not loaded yet.
  if (fp || getAsset(it.assetId)) fps.set(key, fp);
  return fp;
}

/** Which plane a stack panel shows: same file but different slice/frame/channels is not a duplicate. */
const planeKey = (it: ImageItem) => {
  const c = it.channels;
  return c ? JSON.stringify([c.zProject ?? c.z, c.t, c.channels.filter((k) => k.enabled).map((k) => k.index)]) : '';
};

interface Entry {
  it: ImageItem;
  pageIndex: number;
}

// ---------- background search: copies at any angle, or parts of another panel ----------

/** Results per pair of panel contents ("keyA\nkeyB"); undefined = not searched yet. */
const searched = new Map<string, Found & { part: 'a' | 'b' } | null>();
const sentGrays = new Set<string>();
let worker: Worker | null = null;
const inFlight = new Set<string>();

function startSearch(pairs: [string, string][]) {
  if (typeof Worker === 'undefined') return;
  // Only pairs whose pixels are ready (a later preflight pass picks up the rest).
  const todo = pairs.filter(([a, b]) => grays.get(a) && grays.get(b) && !searched.has(`${a}\n${b}`) && !inFlight.has(`${a}\n${b}`));
  if (!todo.length) return;
  if (!worker) {
    worker = new Worker(new URL('./dupWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<DupResult>) => {
      if (!e.data.missing) searched.set(e.data.key, e.data.found);
      inFlight.delete(e.data.key);
      dupState.pending = inFlight.size;
      if (e.data.found || !inFlight.size) dupState.version++;
    };
  }
  const need = new Set(todo.flat().filter((k) => !sentGrays.has(k)));
  const send = [...need].flatMap((key) => {
    const gray = grays.get(key);
    return gray ? [{ key, gray }] : [];
  });
  send.forEach((g) => sentGrays.add(g.key));
  todo.forEach(([a, b]) => inFlight.add(`${a}\n${b}`));
  dupState.pending = inFlight.size;
  worker.postMessage({ grays: send, pairs: todo });
}

/** Last result, keyed by everything the check depends on. */
let last: { sig: string; pairs: { a: Entry; b: Entry; how: string; sameFile?: boolean; note?: string }[]; search: { a: Entry; b: Entry; ka: string; kb: string }[] } | null = null;

export function duplicateIssues(project: Project): Issue[] {
  const entries: Entry[] = [];
  project.pages.forEach((p, pageIndex) => {
    for (const it of p.items)
      if (it.type === 'image' && !it.hidden) {
        const meta = project.assets[it.assetId];
        if (meta && meta.kind !== 'svg' && !meta.name.startsWith('example-')) entries.push({ it, pageIndex });
      }
  });
  if (entries.length < 2) return [];

  const sig = entries.map((e) => `${e.pageIndex}|${e.it.id}|${e.it.insetOf ?? ''}|${contentKey(e.it)}|${getAsset(e.it.assetId) ? 1 : 0}`).join('\n');
  if (last?.sig !== sig) {
    const pairs: { a: Entry; b: Entry; how: string; sameFile?: boolean }[] = [];
    const search: { a: Entry; b: Entry; ka: string; kb: string }[] = [];
    const prints = entries.map((e) => fingerprintOf(e.it));
    const keys = entries.map((e) => contentKey(e.it));
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i].it, b = entries[j].it;
        // A zoom inset is meant to repeat part of its parent.
        if (a.insetOf === b.id || b.insetOf === a.id) continue;
        // A colour merge naturally resembles the channel files it is built from.
        const mergedFrom = (m: ImageItem, c: ImageItem) => !!c.link && !!m.merge?.sources.some((s) => s.path === c.link!.path);
        if (mergedFrom(a, b) || mergedFrom(b, a)) continue;
        if (a.assetId === b.assetId) {
          // Different slice, frame or channels of one file: legitimately different panels.
          if (planeKey(a) !== planeKey(b)) continue;
          const f = overlapFraction(a.crop, b.crop);
          if (f > 0.5) {
            pairs.push({ a: entries[i], b: entries[j], how: f > 0.98 ? 'shows the same region of the same file as' : 'overlaps the same file region as', sameFile: true });
            continue;
          }
          if (f > 0) continue;
        }
        const fa = prints[i], fb = prints[j];
        if (!fa || !fb) continue;
        const m = compare(fa, fb);
        if (m.r >= SAME) pairs.push({ a: entries[i], b: entries[j], how: `looks like the same image${TRANSFORM_NAMES[m.t] ? ` (${TRANSFORM_NAMES[m.t]})` : ''} as` });
        else if (keys[i] !== keys[j]) search.push({ a: entries[i], b: entries[j], ka: keys[i], kb: keys[j] });
      }
    last = { sig, pairs, search };
    // Called while the preflight list is being derived: start the worker afterwards.
    const todo = search.map((p) => [p.ka, p.kb] as [string, string]);
    queueMicrotask(() => startSearch(todo));
  }
  // Background results that have arrived.
  const found = last.search.flatMap((p) => {
    const f = searched.get(`${p.ka}\n${p.kb}`);
    if (!f) return [];
    const turn = Math.round(((f.angle % 360) + 360) % 360);
    const angle = Math.min(turn, 360 - turn);
    const how = [angle >= 2 ? `rotated ${angle}°` : '', f.mirror ? 'mirrored' : ''].filter(Boolean).join(', ');
    // part 'a': panel a lies inside b; part 'b': b inside a. Scale < 1 means the part is shown enlarged.
    const [part, whole] = f.part === 'a' ? [p.a, p.b] : [p.b, p.a];
    const sameSize = f.scale > 0.85;
    return [{ a: whole, b: part, sameFile: false, how: sameSize ? 'looks like the same image as' : 'looks like an enlarged part of', note: how }];
  });
  const all = [...last.pairs, ...found];
  if (!all.length) return [];

  const labels = project.pages.map((p) => computeLabels(p, project.style.labelFormat));
  const name = (e: Entry, other: Entry) => {
    const l = labels[e.pageIndex].get(e.it.id);
    const base = l ? `(${l})` : project.assets[e.it.assetId]?.name ?? 'a panel';
    return e.pageIndex === other.pageIndex ? base : `${project.pages[e.pageIndex].name} ${base}`;
  };
  // A copied page repeats every panel: one message per pair of pages instead of one per panel.
  const pagePairs = new Map<string, typeof all>();
  for (const p of all)
    if (p.sameFile && p.a.pageIndex !== p.b.pageIndex) {
      const k = `${p.a.pageIndex}:${p.b.pageIndex}`;
      pagePairs.set(k, [...(pagePairs.get(k) ?? []), p]);
    }
  const grouped = new Set([...pagePairs.values()].filter((v) => v.length >= 3).flat());
  const out: Issue[] = [...pagePairs.values()]
    .filter((v) => v.length >= 3)
    .map((v) => ({
      level: 'warn' as const,
      pageIndex: v[0].b.pageIndex,
      itemId: v[0].b.it.id,
      message: `${project.pages[v[0].b.pageIndex].name} repeats ${v.length} panels of ${project.pages[v[0].a.pageIndex].name} (same files and regions). Fine for a draft copy — replace them before submitting.`,
    }));
  for (const p of all)
    if (!grouped.has(p))
      out.push({
        level: 'warn',
        pageIndex: p.b.pageIndex,
        itemId: p.b.it.id,
        message: `Possible duplicate: ${name(p.b, p.a)} ${p.how} ${name(p.a, p.b)}${'note' in p && p.note ? `, ${p.note}` : ''}. Check it is intended and say so in the legend.`,
      });
  return out;
}

/** Diagnostics in the console: `pubfigDup`. */
(globalThis as Record<string, unknown>).pubfigDup = {
  searched,
  grays,
  get last() {
    return last;
  },
};

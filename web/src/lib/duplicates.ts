// Duplicate / reused panel check (preflight): flags image panels that show the
// same picture, even rotated by a right angle, mirrored, recoloured or rescaled,
// across every page of the figure. Runs on small fingerprints, cached.

import { getAsset, renderPixels } from './assets';
import { compare, fingerprint, overlapFraction, SAME, TRANSFORM_NAMES, type Fingerprint } from './dupcheck';
import { computeLabels } from './layout';
import type { ImageItem, Project } from './model';
import type { Issue } from './preflight';

/** Longest side of the pixels a fingerprint is taken from. */
const FP_SOURCE = 256;

const fps = new Map<string, Fingerprint | null>();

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
      fp = fingerprint(px.data, px.w, px.h, { x: it.crop.x / step, y: it.crop.y / step, w: it.crop.w / step, h: it.crop.h / step });
    }
  } catch {
    fp = null; // pixels not available (yet): skip this panel
  }
  if (fps.size > 500) fps.delete(fps.keys().next().value!);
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

/** Last result, keyed by everything the check depends on. */
let last: { sig: string; pairs: { a: Entry; b: Entry; how: string }[] } | null = null;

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
    const pairs: { a: Entry; b: Entry; how: string }[] = [];
    const prints = entries.map((e) => fingerprintOf(e.it));
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i].it, b = entries[j].it;
        // A zoom inset is meant to repeat part of its parent.
        if (a.insetOf === b.id || b.insetOf === a.id) continue;
        if (a.assetId === b.assetId) {
          // Different slice, frame or channels of one file: legitimately different panels.
          if (planeKey(a) !== planeKey(b)) continue;
          const f = overlapFraction(a.crop, b.crop);
          if (f > 0.5) {
            pairs.push({ a: entries[i], b: entries[j], how: f > 0.98 ? 'shows the same region of the same file as' : 'overlaps the same file region as' });
            continue;
          }
          if (f > 0) continue;
        }
        const fa = prints[i], fb = prints[j];
        if (!fa || !fb) continue;
        const m = compare(fa, fb);
        if (m.r >= SAME) pairs.push({ a: entries[i], b: entries[j], how: `looks like the same image${TRANSFORM_NAMES[m.t] ? ` (${TRANSFORM_NAMES[m.t]})` : ''} as` });
      }
    last = { sig, pairs };
  }
  if (!last.pairs.length) return [];

  const labels = project.pages.map((p) => computeLabels(p, project.style.labelFormat));
  const name = (e: Entry, other: Entry) => {
    const l = labels[e.pageIndex].get(e.it.id);
    const base = l ? `(${l})` : project.assets[e.it.assetId]?.name ?? 'a panel';
    return e.pageIndex === other.pageIndex ? base : `${project.pages[e.pageIndex].name} ${base}`;
  };
  return last.pairs.map(({ a, b, how }) => ({
    level: 'warn' as const,
    pageIndex: b.pageIndex,
    itemId: b.it.id,
    message: `Possible duplicate: ${name(b, a)} ${how} ${name(a, b)}. Check it is intended and say so in the legend.`,
  }));
}

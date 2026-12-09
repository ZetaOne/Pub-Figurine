// Groups, possibly nested: an item's `groups` lists its group ids, outermost first.

import type { Item } from './model';

/** The item's group path, outermost first (reads the older single `group` field too). */
export const pathOf = (it: Item): string[] => it.groups ?? (it.group ? [it.group] : []);

export function setPath(it: Item, p: string[]) {
  it.groups = p.length ? p : undefined;
  if (it.group !== undefined) delete it.group;
}

/** Longest group path shared by all the items. */
export function commonPrefix(items: Item[]): string[] {
  if (!items.length) return [];
  let pre = pathOf(items[0]);
  for (const it of items.slice(1)) {
    const p = pathOf(it);
    let k = 0;
    while (k < pre.length && k < p.length && pre[k] === p[k]) k++;
    pre = pre.slice(0, k);
  }
  return pre;
}

/**
 * The items split into units that move together, one level below what they share:
 * each group at that level is one unit, every other item its own.
 */
export function units(items: Item[]): Item[][] {
  const level = commonPrefix(items).length;
  const out: Item[][] = [];
  const byKey = new Map<string, Item[]>();
  for (const it of items) {
    const g = pathOf(it)[level];
    if (!g) out.push([it]);
    else if (byKey.has(g)) byKey.get(g)!.push(it);
    else {
      const u = [it];
      byKey.set(g, u);
      out.push(u);
    }
  }
  return out;
}

const isPanel = (i: Item) => i.type === 'image' || i.type === 'placeholder';

/** The unit's main item: its largest panel (or largest item). */
export const mainOf = (u: Item[]) => [...u].sort((a, b) => Number(isPanel(b)) - Number(isPanel(a)) || b.w * b.h - a.w * a.h)[0];

/**
 * Scale an item's place by `s` about (ax, ay), from its original box `o`.
 * Text keeps its size (only its anchor moves); other items grow with the scale.
 */
export function scaleAbout(it: Item, o: { x: number; y: number; w: number; h: number }, ax: number, ay: number, s: number) {
  if (it.type === 'text') {
    const fx = it.vertical ? 0.5 : it.align === 'end' ? 1 : it.align === 'middle' ? 0.5 : 0;
    const px = o.x + o.w * fx, py = o.y + o.h * 0.5;
    it.x = ax + (px - ax) * s - o.w * fx;
    it.y = ay + (py - ay) * s - o.h * 0.5;
    return;
  }
  it.x = ax + (o.x - ax) * s;
  it.y = ay + (o.y - ay) * s;
  it.w = o.w * s;
  it.h = o.h * s;
}

/**
 * After a unit's main item moved/resized from `before` to its current box,
 * carry the unit's other members along (their offsets scale with the main item's width).
 */
export function follow(unit: Item[], main: Item, before: { x: number; y: number; w: number; h: number }) {
  const s = before.w ? main.w / before.w : 1;
  for (const it of unit) {
    if (it === main) continue;
    const o = { x: it.x, y: it.y, w: it.w, h: it.h };
    // Place relative to the old main corner, then move to the new one.
    scaleAbout(it, o, before.x, before.y, s);
    it.x += main.x - before.x;
    it.y += main.y - before.y;
  }
}

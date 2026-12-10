import { describe, expect, it } from 'vitest';
import { edgePoint, findAnchor, remapAnchors, routeConnectors } from './connectors';
import type { Item, Page, ShapeItem } from './model';

const box = (id: string, x: number, y: number, w = 20, h = 10, rotation?: number): Item =>
  ({ id, type: 'rect', x, y, w, h, stroke: '#000', strokePt: 1, fill: 'none', dashed: false, rotation }) as Item;
const arrow = (from?: ShapeItem['from'], to?: ShapeItem['to']): ShapeItem =>
  ({ id: 'L', type: 'arrow', x: 0, y: 0, w: 1, h: 1, stroke: '#000', strokePt: 1, fill: 'none', dashed: false, from, to });
const page = (items: Item[]): Page => ({ id: 'p', name: '', widthMm: 200, heightMm: 200, presetId: 'custom', background: '#fff', items });

describe('connectors', () => {
  it('routes auto ends to the facing edges and follows a moved panel', () => {
    const a = box('a', 0, 0), b = box('b', 60, 0), l = arrow({ id: 'a', fx: 0.5, fy: 0.5, auto: true }, { id: 'b', fx: 0.5, fy: 0.5, auto: true });
    const pg = page([a, b, l]);
    expect(routeConnectors(pg)).toBe(true);
    // Right edge of a (+0.6 mm gap) to left edge of b.
    expect([l.x, l.y, l.x + l.w, l.y + l.h]).toEqual([20.6, 5, 59.4, 5]);
    b.y = 50;
    routeConnectors(pg);
    // Now it meets b's top edge (0.6 mm gap), between its sides.
    expect(l.y + l.h).toBeCloseTo(49.4);
    expect(l.x + l.w).toBeGreaterThan(60);
    expect(l.x + l.w).toBeLessThan(80);
    expect(routeConnectors(pg)).toBe(false);
  });
  it('keeps fixed anchors at their spot, including on rotated items', () => {
    const a = box('a', 0, 0), b = box('b', 50, 50, 20, 10, 90), l = arrow({ id: 'a', fx: 1, fy: 0.5 }, { id: 'b', fx: 0, fy: 0.5 });
    routeConnectors(page([a, b, l]));
    expect([l.x, l.y]).toEqual([20, 5]);
    // b's left-middle (50, 55) rotated 90° about its centre (60, 55) → (60, 45).
    expect([l.x + l.w, l.y + l.h]).toEqual([60, 45]);
  });
  it('drops anchors whose target was deleted', () => {
    const l = arrow({ id: 'gone', fx: 0, fy: 0 });
    routeConnectors(page([l]));
    expect(l.from).toBeUndefined();
  });
  it('finds edge, corner and automatic anchors', () => {
    const pg = page([box('a', 10, 10, 40, 20)]);
    expect(findAnchor(pg, { x: 30, y: 20 }, new Set(), 2)?.anchor).toEqual({ id: 'a', fx: 0.5, fy: 0.5, auto: true });
    expect(findAnchor(pg, { x: 50.5, y: 21 }, new Set(), 2)?.anchor).toEqual({ id: 'a', fx: 1, fy: 0.5 });
    expect(findAnchor(pg, { x: 9, y: 9.5 }, new Set(), 2)?.anchor).toEqual({ id: 'a', fx: 0, fy: 0 });
    expect(findAnchor(pg, { x: 30, y: 9.5 }, new Set(), 2)?.anchor).toEqual({ id: 'a', fx: 0.5, fy: 0 });
    expect(findAnchor(pg, { x: 70, y: 20 }, new Set(), 2)).toBeNull();
    expect(findAnchor(pg, { x: 30, y: 20 }, new Set(['a']), 2)).toBeNull();
  });
  it('edge point stays at the centre when the other end is inside', () => {
    expect(edgePoint(box('a', 0, 0), { x: 12, y: 5 })).toEqual({ x: 12, y: 5 });
  });
  it('remaps anchors of copies', () => {
    const l = arrow({ id: 'a', fx: 0, fy: 0 }, { id: 'b', fx: 1, fy: 1 });
    remapAnchors([l], new Map([['a', 'a2']]));
    expect(l.from?.id).toBe('a2');
    expect(l.to).toBeUndefined();
  });
});

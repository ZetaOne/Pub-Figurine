import { describe, expect, it } from 'vitest';
import { applyTheme, buildPoster, parseTheme, THEMES, themeFile, type PosterOptions } from './poster';
import { presetById } from './presets';
import type { Item } from './model';

const base: PosterOptions = {
  layout: 'columns', presetId: 'poster-a0', columns: 3, theme: THEMES[0], title: 'Title', authors: 'A, B', affiliations: 'Uni',
  takeaway: 'One sentence\nto remember.', qr: 'https://doi.org/10.1/x', family: 'Arimo',
};
const inside = (it: Item, W: number, H: number) => it.x >= -0.01 && it.y >= -0.01 && it.x + it.w <= W + 0.01 && it.y + it.h <= H + 0.01;

describe('posters', () => {
  for (const layout of ['columns', 'takeaway'] as const)
    for (const presetId of ['poster-a0', 'poster-a0-land', 'poster-a1', 'poster-48x36', 'poster-36x48'])
      for (const columns of layout === 'columns' ? [2, 3, 4] : [3]) {
        it(`${layout} ${presetId} ${columns} columns fits the page`, () => {
          const pg = buildPoster({ ...base, layout, presetId, columns });
          const pr = presetById(presetId)!;
          expect([pg.widthMm, pg.heightMm]).toEqual([pr.widthMm, pr.heightMm]);
          for (const it of pg.items) expect(inside(it, pr.widthMm, pr.heightMm), `${it.type} ${it.role ?? ''} at ${it.x},${it.y} ${it.w}×${it.h}`).toBe(true);
          expect(pg.items.filter((i) => i.type === 'icon' && i.qr)).toHaveLength(1);
          expect(pg.items.some((i) => i.role === 'heading')).toBe(true);
          expect(pg.items.filter((i) => i.type === 'placeholder').length).toBeGreaterThan(2);
          // No text below the size's minimum font.
          for (const t of pg.items) if (t.type === 'text') expect(t.sizePt, t.text).toBeGreaterThanOrEqual(pr.minFontPt ?? 0);
        });
      }
  it('keeps the takeaway QR caption readable on the takeaway colour', () => {
    const pg = buildPoster({ ...base, layout: 'takeaway', presetId: 'poster-a0-land' });
    const cap = pg.items.find((i) => i.type === 'text' && i.text === 'Scan for the paper');
    expect(cap?.role).toBe('takeaway');
    const banner = pg.items.find((i) => i.role === 'banner')!;
    const affil = pg.items.find((i) => i.role === 'affil')!;
    expect(banner.y + banner.h).toBeGreaterThan(affil.y + affil.h);
    expect(banner.y + banner.h - (affil.y + affil.h)).toBeLessThan(30);
  });
  it('fits a long title, authors list and affiliations', () => {
    const long = { title: 'A rather long poster title that keeps going well past the width of an ordinary banner line', authors: Array.from({ length: 14 }, (_, i) => `Author ${i + 1}`).join(', '), affiliations: 'Department of Something Long, University of Somewhere, City, Country · Another Institute, City' };
    for (const layout of ['columns', 'takeaway'] as const) {
      const pg = buildPoster({ ...base, ...long, layout, presetId: layout === 'columns' ? 'poster-a0' : 'poster-a0-land' });
      for (const it of pg.items) expect(inside(it, pg.widthMm, pg.heightMm), `${layout} ${it.role}`).toBe(true);
      const banner = pg.items.find((i) => i.role === 'banner')!;
      for (const r of ['title', 'authors', 'affil']) {
        const t = pg.items.find((i) => i.role === r)!;
        expect(t.x >= banner.x - 0.01 && t.x + t.w <= banner.x + banner.w + 0.01 && t.y + t.h <= banner.y + banner.h + 0.01, `${layout} ${r}`).toBe(true);
      }
    }
  });
  it('leaves the QR code out when no link is given', () => {
    expect(buildPoster({ ...base, qr: ' ' }).items.some((i) => i.type === 'icon')).toBe(false);
  });
  it('applies a theme by role', () => {
    const pg = buildPoster(base);
    const dark = THEMES.find((t) => t.name.startsWith('Charcoal'))!;
    applyTheme(pg, dark);
    expect(pg.background).toBe(dark.background);
    const banner = pg.items.find((i) => i.role === 'banner');
    const body = pg.items.find((i) => i.role === 'body');
    expect(banner?.type === 'rect' && banner.fill).toBe(dark.banner);
    expect(body?.type === 'text' && body.color).toBe(dark.body);
    // The QR code stays dark on its white square.
    expect(pg.items.find((i) => i.type === 'icon')?.type === 'icon' && (pg.items.find((i) => i.type === 'icon') as { color: string }).color).toBe('#000000');
    expect(pg.theme?.name).toBe(dark.name);
  });
  it('round-trips theme files and rejects bad ones', () => {
    expect(parseTheme(themeFile(THEMES[3]))).toEqual(THEMES[3]);
    expect(() => parseTheme('{"name":"x","banner":"red"}')).toThrow(/#rrggbb/);
    expect(() => parseTheme('nope')).toThrow(/JSON/);
  });
});

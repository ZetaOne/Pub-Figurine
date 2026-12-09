import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLES, TEMPLATES } from './templates';
import { presetById } from './presets';

describe('templates', () => {
  it('have unique ids and known presets', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) expect(presetById(t.presetId), t.id).toBeTruthy();
  });
  it('only use sample files that exist', () => {
    for (const name of Object.keys(SAMPLES)) expect(existsSync(`public/samples/${name}`), name).toBe(true);
    for (const t of TEMPLATES) for (const p of t.panels) expect(SAMPLES[p.sample], `${t.id}: ${p.sample}`).toBeTruthy();
  });
  it('keep every panel on the page', () => {
    for (const t of TEMPLATES)
      for (const p of t.panels) {
        expect(p.x, t.id).toBeGreaterThanOrEqual(0);
        expect(p.y, t.id).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w, t.id).toBeLessThanOrEqual(t.widthMm + 1e-6);
        expect(p.y + p.h, t.id).toBeLessThanOrEqual(t.heightMm + 1e-6);
      }
  });
});

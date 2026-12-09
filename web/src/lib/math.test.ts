import { describe, expect, it } from 'vitest';
import { loadMath, mathSize, mathSvg, parseMathSvg, texOf } from './math';

describe('LaTeX text', () => {
  it('builds TeX from the item text', () => {
    expect(texOf({ text: '\\Delta F/F_0', align: 'start', bold: false })).toBe('\\Delta F/F_0');
    expect(texOf({ text: '$\\alpha$-tubulin', align: 'start', bold: false })).toBe('\\text{$\\alpha$-tubulin}');
    expect(texOf({ text: 'costs \\$5', align: 'start', bold: false })).toBe('costs \\$5');
    // % would start a TeX comment and silently drop the rest.
    expect(texOf({ text: '$\\Delta F/F_0$ (%)', align: 'start', bold: false })).toBe('\\text{$\\Delta F/F_0$ (\\%)}');
    expect(texOf({ text: 'R&D #1 $50%%$', align: 'start', bold: false })).toBe('\\text{R\\&D \\#1 $50\\%\\%$}');
    expect(texOf({ text: '\\Delta F/F_0\\ (%)', align: 'start', bold: false })).toBe('\\Delta F/F_0\\ (\\%)');
    expect(texOf({ text: '10\\%', align: 'start', bold: false })).toBe('10\\%');
    expect(texOf({ text: 'a\nb', align: 'end', bold: true })).toBe('\\begin{array}{r}\\boldsymbol{a} \\\\ \\boldsymbol{b}\\end{array}');
  });

  it('typesets to paths with a viewBox, and reports TeX errors', async () => {
    const c = await loadMath();
    const m = parseMathSvg(c('\\frac{a}{b}'), '\\frac{a}{b}');
    expect(m.svg).toContain('<path');
    expect(m.svg).not.toContain('data-');
    expect(m.vb[2]).toBeGreaterThan(0);
    const s = mathSize(m, 2.5);
    expect(s.w).toBeCloseTo((m.vb[2] / 1000) * 2.5);
    const out = mathSvg(m, 10, 20, 2.5, '#ff0000');
    expect(out).toContain('#ff0000');
    expect(out).not.toContain('currentColor');
    expect(() => c('\\frac{a')).toThrow(/brace/i);
    // The escaped percent sign is typeset (more glyphs than without it).
    const pct = parseMathSvg(c(texOf({ text: '$x$ (%)', align: 'start', bold: false })), '');
    const bare = parseMathSvg(c(texOf({ text: '$x$ (', align: 'start', bold: false })), '');
    expect(pct.vb[2]).toBeGreaterThan(bare.vb[2] * 1.4);
  });
});

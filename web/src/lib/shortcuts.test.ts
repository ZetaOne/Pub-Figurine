// @vitest-environment node
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore node modules in a node-only test
import { readFileSync } from 'node:fs';
import { COMMAND_TAGS, contextOf, detectMac, ENTRIES, howFor, keyLabel, keysFor, match, near, relevance, searchText, type Situation, type Tag } from './shortcuts';
import type { Item } from './model';

const src = (p: string): string => readFileSync(decodeURIComponent(new URL(p, import.meta.url).pathname), 'utf8');
const APP = src('../App.svelte');
const CMD_IDS = new Set([...APP.matchAll(/\{ id: '([\w-]+)'/g)].map((m) => m[1]));

const it_ = (o: Partial<Item> & { type: Item['type'] }): Item => ({ id: Math.random().toString(36), x: 0, y: 0, w: 10, h: 10, ...o }) as Item;
const sit = (o: Partial<Situation> = {}): Situation => ({ selected: [], pageItems: 3, ...o });

describe('shortcut catalogue', () => {
  it('has unique ids and every row says how to do it', () => {
    expect(new Set(ENTRIES.map((e) => e.id)).size).toBe(ENTRIES.length);
    for (const e of ENTRIES) expect(e.keys?.length || e.how, e.id).toBeTruthy();
  });
  it('only runs commands that exist in the app', () => {
    for (const e of ENTRIES) if (e.cmd) expect(CMD_IDS.has(e.cmd), e.cmd).toBe(true);
    for (const k of Object.keys(COMMAND_TAGS)) expect(CMD_IDS.has(k), k).toBe(true);
  });
  it('documents only keys the app handles', () => {
    const KEY_HANDLERS: Record<string, RegExp> = {
      'Ctrl+K': /mod && e\.key\.toLowerCase\(\) === 'k'/, 'Ctrl+S': /=== 's'/, 'Ctrl+E': /=== 'e'/, 'Ctrl+O': /=== 'o'/,
      'Ctrl+Z': /=== 'z'/, 'Ctrl+Y': /=== 'y'/, 'Ctrl+D': /=== 'd'/, 'Ctrl+G': /=== 'g'/, 'Ctrl+A': /=== 'a'/, 'Ctrl+0': /e\.key === '0' && mod/,
      'Ctrl+Alt+C': /e\.altKey && e\.code === 'KeyC'/, 'Ctrl+Alt+V': /e\.altKey && e\.code === 'KeyV'/, 'Ctrl+Shift+C': /mod && e\.shiftKey && e\.key\.toLowerCase\(\) === 'c'/,
    };
    for (const e of ENTRIES) for (const k of e.keys ?? []) if (KEY_HANDLERS[k]) expect(KEY_HANDLERS[k].test(APP), k).toBe(true);
    // The palette lists the same keys as the catalogue.
    for (const e of ENTRIES)
      if (e.cmd && e.keys) {
        const m = APP.match(new RegExp(`\\{ id: '${e.cmd}',[^}]*keys: '([^']+)'`));
        if (m) expect(e.keys, e.cmd).toContain(m[1]);
      }
  });
  it('every tag a row uses can actually happen', () => {
    const seen = new Set<Tag>();
    const add = (s: Situation) => contextOf(s).tags.forEach((t) => seen.add(t));
    const g = ['g1'];
    for (const type of ['image', 'placeholder', 'text', 'rect', 'line', 'bracket', 'colorbar', 'icon'] as const) add(sit({ selected: [it_({ type, rotation: 30, locked: true })] }));
    add(sit({ selected: [it_({ type: 'icon', qr: { text: 'x', ecc: 'M' } } as Partial<Item> & { type: 'icon' })] }));
    add(sit({ selected: [it_({ type: 'arrow', from: { id: 'a', fx: 0, fy: 0 } } as Partial<Item> & { type: 'arrow' })] }));
    add(sit({ selected: [it_({ type: 'image', groups: g }), it_({ type: 'text', groups: g })] }));
    add(sit({ selected: [it_({ type: 'image' }), it_({ type: 'image' }), it_({ type: 'image' })] }));
    add(sit({ pageItems: 0 }));
    add(sit());
    add(sit({ showStart: true }));
    add(sit({ cropMode: true, roi: true, dialog: true, palette: true, python: true, typing: true, poster: true }));
    for (const e of ENTRIES) for (const t of e.tags ?? []) expect(seen.has(t), `${e.id}: ${t}`).toBe(true);
    for (const [k, ts] of Object.entries(COMMAND_TAGS)) for (const t of ts) expect(seen.has(t), `${k}: ${t}`).toBe(true);
  });
});

describe('context', () => {
  it('describes the situation', () => {
    expect(contextOf(sit({ pageItems: 0 })).summary).toBe('Empty page');
    expect(contextOf(sit()).summary).toBe('Nothing selected');
    expect(contextOf(sit({ selected: [it_({ type: 'image' })] })).summary).toBe('1 image panel selected');
    expect(contextOf(sit({ selected: [it_({ type: 'image' }), it_({ type: 'image' })] }))).toEqual({ tags: ['two', 'multi'], summary: '2 items selected (image panels)' });
    expect(contextOf(sit({ selected: [it_({ type: 'arrow', to: { id: 'b', fx: 0, fy: 0, auto: true } } as Partial<Item> & { type: 'arrow' })] })).summary).toBe('1 arrow selected (attached)');
    expect(contextOf(sit({ selected: [it_({ type: 'image' })], cropMode: true })).summary).toBe('Cropping an image');
    expect(contextOf(sit({ showStart: true })).tags).toEqual(['start']);
  });
  it('puts modes before the selection', () => {
    const c = contextOf(sit({ selected: [it_({ type: 'image' })], cropMode: true })).tags;
    expect(c.indexOf('crop')).toBeLessThan(c.indexOf('image'));
  });
});

describe('ranking', () => {
  const top = (s: Situation, n = 5) => {
    const ctx = contextOf(s).tags;
    return ENTRIES.map((e) => ({ id: e.id, r: relevance(e.tags, ctx) })).filter((x) => x.r > 0).sort((a, b) => b.r - a.r).slice(0, n).map((x) => x.id);
  };
  it('cropping shows the crop gestures first', () => {
    expect(top(sit({ selected: [it_({ type: 'image' })], cropMode: true }), 3).sort()).toEqual(['g-croppan', 'g-cropzoom', 'k-cropexit'].sort());
  });
  it('an ROI in progress shows Enter, Backspace and Esc', () => {
    expect(top(sit({ selected: [it_({ type: 'image' })], roi: true }), 3).sort()).toEqual(['k-roiback', 'k-roidone', 'k-roiesc']);
  });
  it('a selected line shows its end tricks', () => {
    expect(top(sit({ selected: [it_({ type: 'line' })] }), 3)).toEqual(expect.arrayContaining(['g-45', 'g-attach', 'g-noattach']));
  });
  it('typing shows the text tricks', () => {
    expect(top(sit({ selected: [it_({ type: 'text' })], typing: true }), 4)).toEqual(expect.arrayContaining(['t-sup', 't-sub', 't-latex']));
  });
  it('two items suggest connecting them; a group suggests ungrouping', () => {
    expect(top(sit({ selected: [it_({ type: 'image' }), it_({ type: 'image' })] }), 3)).toContain('g-connect');
    const g = ['g'];
    expect(top(sit({ selected: [it_({ type: 'image', groups: g }), it_({ type: 'image', groups: g }), it_({ type: 'text', groups: g })] }), 4)).toContain('k-ungroup');
  });
  it('an empty page suggests adding images', () => {
    expect(top(sit({ pageItems: 0 }), 4)).toEqual(expect.arrayContaining(['g-drop', 'k-paste']));
  });
  it('a selected text puts editing before rotating', () => {
    const t = top(sit({ selected: [it_({ type: 'text' })] }), 2);
    expect(t[0]).toBe('g-edittext');
  });
  it('a selected image puts its own gestures (crop, edges) first', () => {
    expect(top(sit({ selected: [it_({ type: 'image' })] }), 2).sort()).toEqual(['g-crop', 'g-edge']);
  });
  it('general rows never count as specific', () => {
    expect(relevance(undefined, ['image'])).toBe(0);
    expect(relevance(['crop'], ['image'])).toBe(0);
  });
});

describe('search', () => {
  const find = (q: string) =>
    ENTRIES.map((e) => ({ id: e.id, m: match(q, searchText(e)) })).filter((x) => x.m >= 0).sort((a, b) => b.m - a.m).map((x) => x.id);
  it('finds by words, keys and synonyms', () => {
    expect(find('undo')[0]).toBe('k-undo');
    expect(find('ctrl+d')[0]).toBe('k-dup');
    expect(find('superscript')[0]).toBe('t-sup');
    expect(find('equation')[0]).toBe('t-latex');
    expect(find('powerpoint')[0]).toBe('k-export');
    expect(find('glue')[0]).toBe('g-attach');
    expect(find('without snapping')[0]).toBe('g-nosnap');
  });
  it('does not match unrelated rows by scattered letters', () => {
    expect(find('ellipse')).not.toContain('g-nosnap');
    expect(find('ellipse')).not.toContain('t-latex');
    expect(find('qr')).not.toContain('t-latex');
    expect(find('udno')).toContain('k-undo');
    expect(find('crpo')).toContain('g-crop');
  });
  it('tolerates a missing letter and rejects nonsense', () => {
    expect(find('dupicate')).toContain('k-dup');
    expect(find('zzqx')).toEqual([]);
    expect(match('', 'anything')).toBe(0);
    expect([near('dupicate', 'duplicate'), near('undo', 'udno'), near('crop', 'crap'), near('crop', 'cropping')]).toEqual([true, true, true, false]);
  });
});

describe('Mac and Windows / Linux keys', () => {
  it('detects the system', () => {
    expect(detectMac({ platform: 'MacIntel' })).toBe(true);
    expect(detectMac({ userAgentData: { platform: 'macOS' } })).toBe(true);
    expect(detectMac({ platform: 'iPad' })).toBe(true);
    expect(detectMac({ platform: 'Win32' })).toBe(false);
    expect(detectMac({ userAgentData: { platform: 'Linux' }, platform: 'Linux x86_64' })).toBe(false);
    expect(detectMac(undefined)).toBe(false);
  });
  it('writes keys the Mac way, in Mac modifier order', () => {
    const mac = (k: string) => keyLabel(k, true);
    expect([mac('Ctrl+Z'), mac('Ctrl+Shift+Z'), mac('Ctrl+Alt+C'), mac('Ctrl+Shift+G'), mac('Ctrl+Enter'), mac('Shift+Arrows'), mac('Esc'), mac('Ctrl+0')]).toEqual(['⌘Z', '⇧⌘Z', '⌥⌘C', '⇧⌘G', '⌘Return', '⇧ Arrows', 'Esc', '⌘0']);
    expect(keyLabel('Ctrl+Shift+Z', false)).toBe('Ctrl+Shift+Z');
  });
  it('merges Delete and Backspace on a Mac and rewrites gestures', () => {
    expect(keysFor(['Del', 'Backspace'], true)).toEqual(['⌫']);
    expect(keysFor(['Del', 'Backspace'], false)).toEqual(['Del', 'Backspace']);
    expect(howFor('Hold Alt while dragging', true)).toBe('Hold ⌥ Option while dragging');
    expect(howFor('Ctrl + scroll', true)).toBe('⌘ + scroll');
    expect(howFor('Ctrl + scroll', false)).toBe('Ctrl + scroll');
  });
  it('every documented key has a Mac label without leftover Ctrl or Alt', () => {
    for (const e of ENTRIES) for (const k of keysFor(e.keys, true) ?? []) expect(k, e.id).not.toMatch(/Ctrl|Alt/);
    for (const e of ENTRIES) expect(howFor(e.how, true) ?? '', e.id).not.toMatch(/\bCtrl\b|\bAlt\b/);
  });
  it('finds Mac spellings too', () => {
    const find = (q: string) => ENTRIES.map((e) => ({ id: e.id, m: match(q, searchText(e)) })).filter((x) => x.m >= 0).sort((a, b) => b.m - a.m).map((x) => x.id);
    expect(find('cmd+d')[0]).toBe('k-dup');
    expect(find('⌘Z')[0]).toBe('k-undo');
    expect(find('option')).toContain('k-copystyle');
  });
});

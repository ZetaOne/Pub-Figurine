// The shortcut window's data: every keyboard shortcut, mouse gesture and
// command, each tagged with the situations it helps in, and a small context
// engine that reads the editor's state and ranks what fits right now.

import type { Item } from './model';

/** Situations the app can be in (several at once). */
export type Tag =
  | 'start' | 'empty' | 'none' | 'one' | 'multi' | 'two' | 'group'
  | 'image' | 'placeholder' | 'text' | 'typing' | 'shape' | 'line' | 'bracket' | 'colorbar' | 'icon' | 'qr' | 'poster'
  | 'crop' | 'roi' | 'dialog' | 'palette' | 'python' | 'locked' | 'rotated' | 'connector';

export interface Entry {
  id: string;
  title: string;
  group: string;
  /** Keys, each a chip ("Ctrl+Z"); alternatives as separate strings. */
  keys?: string[];
  /** A mouse or typing gesture, in words. */
  how?: string;
  /** Extra search words. */
  words?: string;
  /** Where it helps; an entry with no tags is general. */
  tags?: Tag[];
  /** Command (palette id) this row runs when clicked. */
  cmd?: string;
}

/** Keyboard shortcuts, gestures and typing tricks the app already has. */
export const ENTRIES: Entry[] = [
  // Everywhere
  { id: 'k-palette', title: 'Command palette: search every action', group: 'Everywhere', keys: ['Ctrl+K'], words: 'find run command search', tags: ['none', 'empty'] },
  { id: 'k-undo', title: 'Undo', group: 'Everywhere', keys: ['Ctrl+Z'], cmd: 'undo', tags: ['one', 'multi'] },
  { id: 'k-redo', title: 'Redo', group: 'Everywhere', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'], cmd: 'redo' },
  { id: 'k-save', title: 'Save project (.pubfig)', group: 'Everywhere', keys: ['Ctrl+S'], cmd: 'save' },
  { id: 'k-open', title: 'Open project', group: 'Everywhere', keys: ['Ctrl+O'], cmd: 'open', tags: ['start'] },
  { id: 'k-export', title: 'Export (PDF, TIFF, PNG, SVG, EPS, PowerPoint)', group: 'Everywhere', keys: ['Ctrl+E'], cmd: 'export', words: 'pdf tiff png svg eps pptx powerpoint' },
  { id: 'k-copyimg', title: 'Copy the page as an image', group: 'Everywhere', keys: ['Ctrl+Shift+C'], cmd: 'copyimg', words: 'clipboard' },
  { id: 'k-paste', title: 'Paste an image or PDF from the clipboard', group: 'Everywhere', keys: ['Ctrl+V'], words: 'screenshot clipboard', tags: ['empty', 'placeholder'] },
  { id: 'g-drop', title: 'Drop image files on the page (or on an empty panel to fill it)', group: 'Everywhere', how: 'Drag files from your computer', words: 'import add images', tags: ['empty', 'placeholder'] },
  // Selecting
  { id: 'k-all', title: 'Select everything on the page', group: 'Selecting', keys: ['Ctrl+A'], cmd: 'all', tags: ['none'] },
  { id: 'k-esc', title: 'Deselect (or leave crop mode)', group: 'Selecting', keys: ['Esc'], tags: ['one', 'multi'] },
  { id: 'g-shift', title: 'Add or remove an item (its whole group) from the selection', group: 'Selecting', how: 'Shift-click', tags: ['one', 'multi', 'none'] },
  { id: 'g-marquee', title: 'Select by dragging a box on empty canvas (Shift adds)', group: 'Selecting', how: 'Drag on the background', words: 'rubber band lasso', tags: ['none', 'multi'] },
  { id: 'g-narrow', title: 'Pick one item out of a group or selection', group: 'Selecting', how: 'Click it again (without dragging)', tags: ['group', 'multi'] },
  // Moving and sizing
  { id: 'k-nudge', title: 'Nudge by 0.5 mm', group: 'Moving & sizing', keys: ['← ↑ → ↓'], tags: ['one', 'multi'] },
  { id: 'k-nudge5', title: 'Nudge by 5 mm', group: 'Moving & sizing', keys: ['Shift+Arrows'], tags: ['one', 'multi'] },
  { id: 'g-axis', title: 'Move along one axis only', group: 'Moving & sizing', how: 'Hold Shift while dragging', tags: ['one', 'multi'] },
  { id: 'g-nosnap', title: 'Move or resize without snapping to edges and guides', group: 'Moving & sizing', how: 'Hold Alt while dragging', words: 'snap guides free', tags: ['one', 'multi'] },
  { id: 'g-aspect', title: 'Image corners keep the aspect ratio; Shift frees it (other items: Shift keeps it)', group: 'Moving & sizing', how: 'Drag a corner handle', words: 'proportion resize', tags: ['image', 'shape', 'one'] },
  { id: 'g-edge', title: 'Drag an image edge to show more or less of the picture', group: 'Moving & sizing', how: 'Drag a side handle', words: 'crop window', tags: ['image'] },
  { id: 'g-rotate', title: 'Rotate in 15° steps (snaps to 0° and 90°)', group: 'Moving & sizing', how: 'Shift while dragging the round handle', tags: ['one', 'rotated', 'image', 'text'] },
  { id: 'g-gscale', title: 'Scale a group or selection together (text keeps its size)', group: 'Moving & sizing', how: 'Drag a corner of the group outline', tags: ['group', 'multi'] },
  { id: 'k-dup', title: 'Duplicate', group: 'Moving & sizing', keys: ['Ctrl+D'], cmd: 'dup', tags: ['one', 'multi'] },
  { id: 'k-group', title: 'Group (select and move as one)', group: 'Moving & sizing', keys: ['Ctrl+G'], cmd: 'group', tags: ['multi'] },
  { id: 'k-ungroup', title: 'Ungroup', group: 'Moving & sizing', keys: ['Ctrl+Shift+G'], cmd: 'ungroup', tags: ['group'] },
  { id: 'k-del', title: 'Delete', group: 'Moving & sizing', keys: ['Del', 'Backspace'], cmd: 'del', tags: ['one', 'multi'] },
  // Style
  { id: 'k-copystyle', title: 'Copy style', group: 'Style', keys: ['Ctrl+Alt+C'], cmd: 'copystyle', tags: ['one'] },
  { id: 'k-pastestyle', title: 'Paste style onto the selection', group: 'Style', keys: ['Ctrl+Alt+V'], cmd: 'pastestyle', tags: ['one', 'multi'] },
  // Images
  { id: 'g-crop', title: 'Crop mode on / off', group: 'Image panels', how: 'Double-click the image', words: 'crop pan zoom', tags: ['image'] },
  { id: 'g-croppan', title: 'Pan the picture inside its frame', group: 'Image panels', how: 'Drag (in crop mode)', tags: ['crop'] },
  { id: 'g-cropzoom', title: 'Zoom the picture inside its frame', group: 'Image panels', how: 'Scroll (in crop mode)', tags: ['crop'] },
  { id: 'k-cropexit', title: 'Leave crop mode', group: 'Image panels', keys: ['Esc'], tags: ['crop'] },
  { id: 'g-fill', title: 'Fill an empty panel', group: 'Image panels', how: 'Click it, or drop a file on it', tags: ['placeholder'] },
  // Text
  { id: 'g-edittext', title: 'Edit the text', group: 'Text', how: 'Double-click the text', tags: ['text'] },
  { id: 't-sup', title: 'Superscript: x^2, Ca^{2+}', group: 'Text', how: 'Type ^ (braces for more than one character)', words: 'power exponent', tags: ['text', 'typing'] },
  { id: 't-sub', title: 'Subscript: H_{2}O, F_0', group: 'Text', how: 'Type _ (braces for more than one character)', words: 'index', tags: ['text', 'typing'] },
  { id: 't-lit', title: 'A literal ^ or _', group: 'Text', how: 'Type \\^ or \\_', tags: ['typing'] },
  { id: 't-latex', title: 'Maths with LaTeX: $\\alpha = \\frac{a}{b}$', group: 'Text', how: 'Tick LaTeX in the inspector; $…$ for inline maths', words: 'equation formula mathjax', tags: ['text', 'typing'] },
  // Lines and arrows
  { id: 'g-45', title: 'Keep a line at 0°, 45° or 90°', group: 'Lines & arrows', how: 'Shift while dragging an end', tags: ['line'] },
  { id: 'g-attach', title: 'Attach an end to a panel, text or shape (it follows when that moves)', group: 'Lines & arrows', how: 'Drag the end onto the item', words: 'connector glue link', tags: ['line', 'connector'] },
  { id: 'g-noattach', title: 'Place an end without attaching', group: 'Lines & arrows', how: 'Hold Alt while dragging the end', tags: ['line', 'connector'] },
  { id: 'g-connect', title: 'Arrow between two selected items', group: 'Lines & arrows', how: 'Select both, then Connect with arrow', cmd: 'connect', tags: ['two'] },
  // ROIs
  { id: 'k-roidone', title: 'Finish the ROI', group: 'Drawing ROIs', keys: ['Enter'], tags: ['roi'] },
  { id: 'k-roiback', title: 'Remove the last point', group: 'Drawing ROIs', keys: ['Backspace'], tags: ['roi'] },
  { id: 'k-roiesc', title: 'Cancel the ROI', group: 'Drawing ROIs', keys: ['Esc'], tags: ['roi'] },
  // View
  { id: 'k-fit', title: 'Zoom to fit the page', group: 'View', keys: ['Ctrl+0'], cmd: 'fit' },
  { id: 'g-zoom', title: 'Zoom in and out', group: 'View', how: 'Ctrl + scroll', words: 'magnify' },
  // Panels and dialogs
  { id: 'k-palnav', title: 'Move through the command palette', group: 'Dialogs & panels', keys: ['↑ ↓', 'Enter', 'Esc'], tags: ['palette'] },
  { id: 'k-pyrun', title: 'Run the Python script', group: 'Dialogs & panels', keys: ['Ctrl+Enter'], tags: ['python'] },
  { id: 'k-pytab', title: 'Indent in the Python editor', group: 'Dialogs & panels', keys: ['Tab'], tags: ['python'] },
  { id: 'k-dlgesc', title: 'Close a dialog', group: 'Dialogs & panels', keys: ['Esc'], tags: ['dialog'] },
];

/** Palette commands most useful in each situation (shown with the shortcuts above). */
export const COMMAND_TAGS: Record<string, Tag[]> = {
  images: ['empty', 'placeholder'], slide: ['empty', 'placeholder'], chart: ['empty', 'none'], text: ['empty', 'none'],
  arrow: ['none', 'image'], line: ['none'], rect: ['none', 'image'], ellipse: ['none'], bracket: ['multi', 'image'], colorbar: ['image'],
  qr: ['poster'], poster: ['empty'], 'poster-theme': ['poster'], connect: ['two'], front: ['one', 'multi'], back: ['one', 'multi'],
  legend: ['multi'], snaps: ['multi'], page: ['none'], 'dup-page': ['none'], icons: ['empty', 'none'], folder: ['empty'], python: ['none'],
};

export interface Situation {
  showStart?: boolean;
  selected: Item[];
  pageItems: number;
  cropMode?: boolean;
  roi?: boolean;
  dialog?: boolean;
  palette?: boolean;
  python?: boolean;
  typing?: boolean;
  poster?: boolean;
}

/** The tags that describe a situation, most specific first, and a one-line summary. */
export function contextOf(s: Situation): { tags: Tag[]; summary: string } {
  const t: Tag[] = [];
  if (s.showStart) return { tags: ['start'], summary: 'Start page' };
  if (s.palette) t.push('palette');
  if (s.dialog) t.push('dialog');
  if (s.roi) t.push('roi');
  if (s.cropMode) t.push('crop');
  if (s.typing) t.push('typing');
  if (s.python) t.push('python');
  const sel = s.selected;
  const kinds = new Set(sel.map((i) => i.type));
  if (sel.length === 1) {
    const it = sel[0];
    if (it.type === 'image') t.push('image');
    else if (it.type === 'placeholder') t.push('placeholder');
    else if (it.type === 'text') t.push('text');
    else if (it.type === 'line' || it.type === 'arrow') {
      t.push('line');
      if (it.from || it.to) t.push('connector');
    } else if (it.type === 'bracket') t.push('bracket');
    else if (it.type === 'colorbar') t.push('colorbar');
    else if (it.type === 'icon') t.push(it.qr ? 'qr' : 'icon');
    else t.push('shape');
    if (it.rotation) t.push('rotated');
    if (it.locked) t.push('locked');
    t.push('one');
  } else if (sel.length > 1) {
    if (sel.length === 2) t.push('two');
    const groups = new Set(sel.map((i) => (i.groups ?? [])[0] ?? ''));
    if (groups.size === 1 && !groups.has('')) t.push('group');
    t.push('multi');
  } else {
    t.push(s.pageItems ? 'none' : 'empty');
  }
  if (s.poster) t.push('poster');
  const name: Record<string, string> = { image: 'image panel', placeholder: 'empty panel', text: 'text', line: 'line', arrow: 'arrow', rect: 'box', ellipse: 'ellipse', bracket: 'bracket', colorbar: 'colour bar', icon: 'icon' };
  let summary: string;
  if (s.roi) summary = 'Drawing an ROI';
  else if (s.cropMode) summary = 'Cropping an image';
  else if (s.palette) summary = 'Command palette open';
  else if (s.typing) summary = 'Typing text';
  else if (sel.length === 1) summary = `1 ${sel[0].type === 'icon' && sel[0].qr ? 'QR code' : name[sel[0].type] ?? sel[0].type} selected${sel[0].type === 'line' || sel[0].type === 'arrow' ? (sel[0].from || sel[0].to ? ' (attached)' : '') : ''}`;
  else if (sel.length > 1) summary = t.includes('group') ? `A group of ${sel.length}` : `${sel.length} items selected${kinds.size === 1 ? ` (${name[[...kinds][0]] ?? [...kinds][0]}s)` : ''}`;
  else summary = s.pageItems ? 'Nothing selected' : 'Empty page';
  if (s.dialog && !s.palette) summary += ' · dialog open';
  return { tags: t, summary };
}

/** Selection-size tags: they only count when nothing more specific matches. */
const GENERIC = new Set<Tag>(['one', 'multi', 'none', 'empty']);

/**
 * How well an entry fits: each context tag weighs twice the next, so the most
 * specific one (a mode such as cropping) beats any mix of weaker ones. Rows
 * with fewer tags win ties (they are about this situation only). 0 = not specific to now.
 */
export function relevance(tags: Tag[] | undefined, ctx: Tag[]): number {
  if (!tags?.length) return 0;
  let specific = 0, generic = 0;
  ctx.forEach((c, i) => {
    if (!tags.includes(c)) return;
    const w = 2 ** (10 - Math.min(i, 10));
    if (GENERIC.has(c)) generic += w;
    else specific += w;
  });
  const s = specific || generic;
  return s ? s - tags.length * 0.01 : 0;
}

/** Within one edit (insert, delete, substitute or swap) of each other. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const tail = (x: string, y: string) => x === y;
  return (
    tail(a.slice(i + 1), b.slice(i + 1)) || // substitute
    tail(a.slice(i), b.slice(i + 1)) || // a misses a letter
    tail(a.slice(i + 1), b.slice(i)) || // a has an extra letter
    (a[i] === b[i + 1] && a[i + 1] === b[i] && tail(a.slice(i + 2), b.slice(i + 2))) // swap
  );
}

/** Search score (higher is better), or -1: every query word must appear (or nearly, with one typo). */
export function match(q: string, text: string): number {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const t = text.toLowerCase();
  let s = 0;
  for (const w of words) {
    const k = t.indexOf(w);
    if (k >= 0) {
      s += 10 + w.length + (k === 0 || /[\s+·(/-]/.test(t[k - 1]) ? 6 : 0);
      continue;
    }
    // One typo (a letter missing, extra, wrong or swapped) in a word of 4+ letters, worth less.
    if (w.length < 4 || !t.split(/[^\p{L}\p{N}+^_$]+/u).some((x) => near(w, x))) return -1;
    s += 2;
  }
  return s;
}
export const searchText = (e: { title: string; group: string; keys?: string[]; how?: string; words?: string }) =>
  [e.title, e.group, ...(e.keys ?? []), ...(e.keys ?? []).map((k) => keyLabel(k, true) + ' ' + k.replace(/Ctrl/g, 'Cmd').replace(/Alt/g, 'Option')), e.how ?? '', e.words ?? ''].join(' · ');

// ---------- Mac vs Windows / Linux key names ----------

/** True on macOS and iOS (from the browser's platform). */
export function detectMac(nav: { platform?: string; userAgentData?: { platform?: string } } | undefined = globalThis.navigator as never): boolean {
  const p = nav?.userAgentData?.platform || nav?.platform || '';
  return /mac|iphone|ipad|ipod/i.test(p);
}

const MAC_KEY: Record<string, string> = { Enter: 'Return', Esc: 'Esc', Tab: 'Tab', Backspace: '⌫', Del: '⌫', Delete: '⌫' };
/** A key chip as written on this system: Mac order ⌃⌥⇧⌘ and symbols, e.g. Ctrl+Shift+Z → ⇧⌘Z. */
export function keyLabel(k: string, mac: boolean): string {
  if (!mac) return k;
  const parts = k.split('+');
  const key = parts.pop()!;
  const mods = new Set(parts);
  const sym = (mods.has('Alt') ? '⌥' : '') + (mods.has('Shift') ? '⇧' : '') + (mods.has('Ctrl') ? '⌘' : '');
  const base = key === 'Arrows' ? ' Arrows' : (MAC_KEY[key] ?? key);
  return sym + base;
}
/** A row's keys on this system (Mac: Backspace and Delete are one key). */
export const keysFor = (keys: string[] | undefined, mac: boolean) => (keys ? [...new Set(keys.map((k) => keyLabel(k, mac)))] : undefined);
/** Gesture words on this system. */
export const howFor = (how: string | undefined, mac: boolean) =>
  how && mac ? how.replace(/\bCtrl\b/g, '⌘').replace(/\bAlt\b/g, '⌥ Option') : how;

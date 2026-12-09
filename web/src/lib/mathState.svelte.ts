// Typesetting state of LaTeX text items: errors by item id, and a watcher that
// re-typesets any LaTeX item whose source changed (after a short pause in typing).

import { fitText } from './actions';
import { texOf, typeset } from './math';
import type { Item, TextItem } from './model';

export const mathState = $state({ errors: {} as Record<string, string>, busy: 0 });

/** Typeset one item if its maths is missing or stale. */
export async function refreshMath(it: TextItem): Promise<void> {
  if (!it.latex || it.math?.tex === texOf(it)) return;
  mathState.busy++;
  try {
    const m = await typeset(it);
    if (texOf(it) !== m.tex) return; // edited meanwhile: the next pass handles it
    it.math = m;
    fitText(it);
    delete mathState.errors[it.id];
  } catch (e) {
    mathState.errors[it.id] = (e as Error).message;
  } finally {
    mathState.busy--;
  }
}

/** Typeset every stale LaTeX item (before export). */
export async function ensureMath(items: Item[]): Promise<void> {
  for (const it of items) if (it.type === 'text' && it.latex) await refreshMath(it);
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Call from an $effect: schedules typesetting of stale LaTeX items. Reads their text (tracked). */
export function watchMath(items: Item[]): void {
  for (const it of items) {
    if (it.type !== 'text' || !it.latex) continue;
    const tex = texOf(it);
    if (it.math?.tex === tex) continue;
    clearTimeout(timers.get(it.id));
    timers.set(it.id, setTimeout(() => { timers.delete(it.id); void refreshMath(it); }, 350));
  }
}

// Background search for copies at any angle / scale (see dupsearch.ts).

import { discs, findIn, type Found, type Gray } from './dupsearch';

const grays = new Map<string, Gray>();
const discCache = new Map<string, ReturnType<typeof discs>>();

function discsOf(key: string): ReturnType<typeof discs> {
  let d = discCache.get(key);
  if (!d) {
    d = discs(grays.get(key)!);
    discCache.set(key, d);
    if (discCache.size > 60) discCache.delete(discCache.keys().next().value!);
  }
  return d;
}

export interface DupRequest {
  grays: { key: string; gray: Gray }[];
  pairs: [string, string][];
}
export interface DupResult {
  key: string;
  /** Which panel was found inside which (a in b, or b in a), and how. */
  found: (Found & { part: 'a' | 'b' }) | null;
  /** The worker lacked one of the images: do not cache this answer. */
  missing?: boolean;
}

self.onmessage = (e: MessageEvent<DupRequest>) => {
  for (const g of e.data.grays) grays.set(g.key, g.gray);
  for (const [ka, kb] of e.data.pairs) {
    const a = grays.get(ka), b = grays.get(kb);
    let found: DupResult['found'] = null;
    if (a && b) {
      const ab = findIn(a, b, discsOf(kb));
      const ba = ab ? null : findIn(b, a, discsOf(ka));
      found = ab ? { ...ab, part: 'a' } : ba ? { ...ba, part: 'b' } : null;
    }
    (self as unknown as Worker).postMessage({ key: `${ka}\n${kb}`, found, missing: !a || !b } satisfies DupResult);
  }
};

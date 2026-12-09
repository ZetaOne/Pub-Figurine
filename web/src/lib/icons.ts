// Bundled icon library: Health Icons (CC0 1.0, public domain), fetched on first use.

export interface LibIcon {
  name: string;
  cat: string;
  outline: string[] | null;
  filled: string[] | null;
}

export const ICON_SOURCE = 'Health Icons (healthicons.org), CC0 1.0 — public domain, no attribution needed';

let lib: Promise<{ cats: string[]; icons: LibIcon[] }> | null = null;

export function loadIcons() {
  lib ??= fetch(`${import.meta.env.BASE_URL}icons/healthicons.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`icon library: HTTP ${r.status}`);
      return r.json();
    })
    .then((j: { cats: string[]; icons: [string, number, string[] | null, string[] | null][] }) => ({
      cats: j.cats,
      icons: j.icons.map(([name, c, outline, filled]) => ({ name, cat: j.cats[c], outline, filled })),
    }))
    .catch((e) => {
      lib = null;
      throw e;
    });
  return lib;
}

/** Icons whose name or category contains every word of the query (dashes count as spaces). */
export function searchIcons(icons: LibIcon[], q: string, cat = ''): LibIcon[] {
  const words = q.toLowerCase().split(/[\s-]+/).filter(Boolean);
  return icons.filter((i) => (!cat || i.cat === cat) && words.every((w) => i.name.includes(w) || i.cat.includes(w)));
}

/** Inline SVG of icon paths for a thumbnail. */
export const iconThumb = (paths: string[]) =>
  `<svg viewBox="0 0 48 48" fill="currentColor">${paths.map((d) => (d[0] === '!' ? `<path fill-rule="evenodd" d="${d.slice(1)}"/>` : `<path d="${d}"/>`)).join('')}</svg>`;

// Pure matching rules for the linked folder (no browser APIs, unit-tested).
//
//  * Same path:   a panel linked to fig2/raster.png follows that file.
//  * Versions:    raster_v2.png, raster-v3.png, "raster v4.png" are newer versions
//                 of raster.png; the highest version number wins (then the newest file).
//  * Letters:     a.png, B.tif, panel_c.svg, fig1d.png, (e).jpg fill panels (a)…(e).

export interface FileEntry {
  /** Path relative to the folder root, '/'-separated. */
  path: string;
  name: string;
  size: number;
  modified: number;
}

export const IMAGE_RE = /\.(png|jpe?g|tiff?|svg|webp|gif|bmp)$/i;

export interface PathParts {
  dir: string;
  /** File name without extension and without the version suffix. */
  base: string;
  ext: string;
  /** 0 when the name has no version suffix. */
  version: number;
}

export function splitPath(path: string): PathParts {
  const slash = path.lastIndexOf('/');
  const dir = slash < 0 ? '' : path.slice(0, slash);
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const m = stem.match(/^(.*?)[ _.-]?v(\d+)$/i);
  if (m && m[1]) return { dir, base: m[1], ext, version: +m[2] };
  return { dir, base: stem, ext, version: 0 };
}

/** Files that are versions of each other share this key (same folder, name and extension). */
export function familyKey(path: string): string {
  const p = splitPath(path);
  return `${p.dir}/${p.base}.${p.ext === 'jpeg' ? 'jpg' : p.ext === 'tiff' ? 'tif' : p.ext}`.toLowerCase();
}

/** Newest of several files: highest version number, then latest modification. */
export function newest<T extends FileEntry>(files: T[]): T | undefined {
  let best: T | undefined;
  let bv = -1;
  for (const f of files) {
    const v = splitPath(f.path).version;
    if (!best || v > bv || (v === bv && f.modified > best.modified)) {
      best = f;
      bv = v;
    }
  }
  return best;
}

/** The file a link should now show: its newest version (or undefined if the family is gone). */
export function resolveLink<T extends FileEntry>(path: string, files: T[]): T | undefined {
  const key = familyKey(path);
  return newest(files.filter((f) => familyKey(f.path) === key));
}

/** Panel letter a file name stands for ('a'…'z'), or null. */
export function letterOf(path: string): string | null {
  const { base } = splitPath(path);
  const m = base.match(/^(?:(?:panel|fig(?:ure)?[ _-]?\d*)[ _-]*)?\(?([a-z])\)?$/i);
  return m ? m[1].toLowerCase() : null;
}

/** Letter of a panel label such as 'a', '(B)', 'c.' — null for labels like 'i' + 'ii'. */
export function labelLetter(label: string): string | null {
  const t = label.replace(/[^a-z0-9]/gi, '');
  return /^[a-z]$/i.test(t) ? t.toLowerCase() : null;
}

/** Newest file for each letter in one folder. */
export function lettersIn<T extends FileEntry>(files: T[], dir: string): Map<string, T> {
  const by = new Map<string, T[]>();
  for (const f of files) {
    if (splitPath(f.path).dir !== dir) continue;
    const l = letterOf(f.path);
    if (l) by.set(l, [...(by.get(l) ?? []), f]);
  }
  const out = new Map<string, T>();
  for (const [l, fs] of by) out.set(l, newest(fs)!);
  return out;
}

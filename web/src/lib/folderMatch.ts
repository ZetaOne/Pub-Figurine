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

export const IMAGE_RE = /\.(png|jpe?g|tiff?|svg|pdf|webp|gif|bmp)$/i;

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

// ---------- channels from file names ----------
//
//  * Field01_DAPI.tif, Field01_GFP.tif …     marker or dye names
//  * img_405.tif, img_488.tif …              excitation wavelengths
//  * C1-cells.tif, C2-cells.tif              Fiji "Split Channels"
//  * well_w1DAPI.tif, well_w2GFP.tif         MetaMorph wavelength prefix
//  * cells_ch0.tif, cells_c1.tif             numbered channels

export type RGB = [number, number, number];

/** Merge colours: blue, green, magenta, cyan, then grey for transmitted light (not merged by default). */
const BLUE: RGB = [40, 110, 255], GREEN: RGB = [0, 230, 0], MAGENTA: RGB = [255, 0, 255], CYAN: RGB = [0, 220, 255], GREY: RGB = [200, 200, 200];

const KNOWN: [RegExp, RGB, number][] = [
  [/^(dapi|hoechst|h33342|hoechst33342|draq5blue|bfp|ebfp|cfw|blue|405|nuclei|nuc)$/i, BLUE, 405],
  [/^(gfp|egfp|yfp|eyfp|venus|fitc|af488|a488|alexa488|alexafluor488|488|green|cfp|ecfp|mneongreen|cy2)$/i, GREEN, 488],
  [/^(rfp|mcherry|tdtomato|mscarlet|dsred|cy3|tritc|af546|af555|af561|af568|af594|a555|a568|a594|alexa555|alexa568|alexa594|texasred|txred|phalloidin|555|561|568|594|red)$/i, MAGENTA, 561],
  [/^(cy5|af633|af647|a647|alexa647|647|640|633|farred|far-red|fred|ir|cy7|af750|750|draq5|sirdna|sir)$/i, CYAN, 640],
  [/^(bf|brightfield|bright|phase|ph|dic|trans|tl|transmitted|dodt)$/i, GREY, 9000],
];

export interface ChannelGuess {
  /** Channel name as written in the file (e.g. "DAPI", "488", "C2"). */
  name: string;
  /** Suggested merge colour. */
  color: RGB;
  /** Sort key: wavelength for known markers, else the channel number. */
  order: number;
  /** Transmitted light: shown, but left out of the merge by default. */
  transmitted: boolean;
}

function known(token: string): ChannelGuess | null {
  const t = token.replace(/[\s]/g, '');
  for (const [re, color, order] of KNOWN) if (re.test(t)) return { name: token, color, order, transmitted: order === 9000 };
  return null;
}

const NUMBERED: RGB[] = [MAGENTA, GREEN, BLUE, CYAN];

/** Split a file stem into the field-of-view part and the channel part, or null. */
export function channelOf(stem: string): { field: string; channel: ChannelGuess } | null {
  // Fiji "Split Channels": C1-name, C2-name …
  const fiji = stem.match(/^c(\d)-(.+)$/i);
  if (fiji) {
    const n = +fiji[1];
    return { field: fiji[2], channel: { name: `C${n}`, color: NUMBERED[(n - 1) % 4], order: 1000 + n, transmitted: false } };
  }
  const tokens = stem.split(/([ _.-]+)/);
  // The last token that names a channel (markers win over bare numbers).
  for (let i = tokens.length - 1; i >= 0; i -= 2) {
    const tok = tokens[i];
    if (!tok) continue;
    // MetaMorph: w1DAPI, w2 GFP …
    const mm = tok.match(/^w(\d)(.*)$/i);
    let ch = known(tok) ?? (mm && mm[2] ? known(mm[2]) : null);
    if (!ch && mm && !mm[2]) ch = { name: `w${mm[1]}`, color: NUMBERED[(+mm[1] - 1) % 4], order: 1000 + +mm[1], transmitted: false };
    const num = tok.match(/^(?:ch|c|channel)(\d{1,2})$/i);
    if (!ch && num) ch = { name: tok, color: NUMBERED[+num[1] % 4], order: 1000 + +num[1], transmitted: false };
    if (!ch) continue;
    if (mm && mm[2] && known(mm[2])) ch = { ...ch, name: mm[2] };
    const before = tokens.slice(0, Math.max(0, i - 1)).join(''), after = tokens.slice(i + 2).join('');
    // Keep one separator where the channel sat between two parts.
    const field = (before && after ? `${before}${tokens[i - 1]}${after}` : before || after).replace(/^[ _.-]+|[ _.-]+$/g, '');
    return { field, channel: ch };
  }
  return null;
}

export interface ChannelSet<T extends FileEntry> {
  /** Channel names, in display order (blue → far red, transmitted light last). */
  channels: ChannelGuess[];
  /** One per field of view, in natural name order; files by channel name. */
  fields: { field: string; files: Map<string, T> }[];
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Files in one folder that form channels × fields, or null when there is no such pattern. */
export function channelSets<T extends FileEntry>(files: T[], dir: string): ChannelSet<T> | null {
  const byField = new Map<string, Map<string, T[]>>();
  const guesses = new Map<string, ChannelGuess>();
  for (const f of files) {
    const p = splitPath(f.path);
    if (p.dir !== dir || !IMAGE_RE.test(f.path) || p.ext === 'svg') continue;
    const m = channelOf(p.base);
    if (!m) continue;
    const key = m.channel.name.toLowerCase();
    if (!guesses.has(key)) guesses.set(key, m.channel);
    const fld = byField.get(m.field) ?? new Map<string, T[]>();
    fld.set(key, [...(fld.get(key) ?? []), f]);
    byField.set(m.field, fld);
  }
  const fields = [...byField]
    .filter(([, chans]) => chans.size >= 2)
    .sort((a, b) => natural.compare(a[0], b[0]))
    .map(([field, chans]) => ({ field, files: new Map([...chans].map(([k, fs]) => [k, newest(fs)!])) }));
  if (!fields.length) return null;
  const used = new Set(fields.flatMap((f) => [...f.files.keys()]));
  const channels = [...guesses].filter(([k]) => used.has(k)).map(([, g]) => g).sort((a, b) => a.order - b.order || natural.compare(a.name, b.name));
  // Re-key the files by display name.
  for (const f of fields) f.files = new Map([...f.files].map(([k, v]) => [guesses.get(k)!.name, v]));
  return { channels, fields };
}

// Project persistence:
//  * `.pubfig` file = ZIP { project.json, assets/<sha256>.<ext>, README.txt }
//  * autosave = IndexedDB (project JSON + asset bytes)

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { assetBytes, clearAssets, registerAsset, getAsset } from './assets';
import { validateProject, type Project } from './model';

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/tiff': 'tif',
  'image/svg+xml': 'svg',
};

const README = `Pub-Figurine project
====================
Open this file at https://zetaone.github.io/Pub-Figurine/ (File → Open).

It is an ordinary ZIP archive:
  project.json   layout, panels, labels, channel settings (all sizes in mm)
  assets/        your original, unmodified image files, named by SHA-256
`;

export function saveProjectZip(project: Project): Uint8Array {
  const files: Zippable = {
    'project.json': strToU8(JSON.stringify(project, null, 2)),
    'README.txt': strToU8(README),
  };
  const assets: Zippable = {};
  for (const meta of Object.values(project.assets)) {
    const bytes = assetBytes(meta.id);
    if (!bytes) continue;
    // Already-compressed formats are stored, not deflated.
    const level = meta.mime === 'image/svg+xml' || meta.mime === 'image/tiff' || meta.mime === 'image/bmp' ? 6 : 0;
    assets[`${meta.id}.${EXT[meta.mime] ?? 'bin'}`] = [bytes, { level }];
  }
  files['assets'] = assets;
  return zipSync(files, { level: 6 });
}

export async function loadProjectZip(data: Uint8Array): Promise<Project> {
  const files = unzipSync(data);
  const json = files['project.json'];
  if (!json) throw new Error('This file has no project.json — is it a Pub-Figurine project?');
  const project = validateProject(JSON.parse(strFromU8(json)));
  clearAssets();
  const byId = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(files)) {
    const m = path.match(/^assets\/([0-9a-f]{64})\./);
    if (m) byId.set(m[1], bytes);
  }
  const missing: string[] = [];
  for (const meta of Object.values(project.assets)) {
    const bytes = byId.get(meta.id);
    if (!bytes) { missing.push(meta.name); continue; }
    await registerAsset(bytes, meta.name, meta);
  }
  if (missing.length) console.warn('Missing assets:', missing);
  return project;
}

// ---------- IndexedDB autosave ----------

const DB = 'pub-figurine';
const VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export interface RecentEntry {
  id: string;
  name: string;
  modified: string;
  pages: number;
  size: string;
  /** Small JPEG data URL of the first page. */
  thumb?: string;
  assets: string[];
}

const MAX_RECENTS = 12;

async function recentIndex(db: IDBDatabase): Promise<RecentEntry[]> {
  const idx = (await tx(db, 'kv', 'readonly', (s) => s.get('recents'))) as RecentEntry[] | undefined;
  if (idx) return idx;
  // Migrate the single autosave of older versions.
  const json = (await tx(db, 'kv', 'readonly', (s) => s.get('current'))) as string | undefined;
  if (!json) return [];
  try {
    const p = validateProject(JSON.parse(json));
    await tx(db, 'kv', 'readwrite', (s) => s.put(JSON.stringify(p), `recent:${p.id}`));
    const e = entryFor(p);
    await tx(db, 'kv', 'readwrite', (s) => s.put([e], 'recents'));
    return [e];
  } catch {
    return [];
  }
}

function entryFor(p: Project, thumb?: string): RecentEntry {
  const pg = p.pages[0];
  return {
    id: p.id!,
    name: p.name,
    modified: new Date().toISOString(),
    pages: p.pages.length,
    size: pg ? `${+pg.widthMm.toFixed(1)} × ${+pg.heightMm.toFixed(1)} mm` : '',
    thumb,
    assets: Object.keys(p.assets),
  };
}

/** Save the project to the browser: current session + recent-figures list. */
export async function autosave(project: Project, thumb?: string): Promise<void> {
  project.id ??= crypto.randomUUID();
  const db = await openDb();
  try {
    const have = new Set((await tx(db, 'assets', 'readonly', (s) => s.getAllKeys())) as string[]);
    for (const id of Object.keys(project.assets)) {
      if (have.has(id)) continue;
      const bytes = assetBytes(id);
      if (bytes) await tx(db, 'assets', 'readwrite', (s) => s.put(bytes, id));
    }
    const json = JSON.stringify(project);
    await tx(db, 'kv', 'readwrite', (s) => s.put(json, 'current'));
    await tx(db, 'kv', 'readwrite', (s) => s.put(json, `recent:${project.id}`));
    let idx = await recentIndex(db);
    const prev = idx.find((e) => e.id === project.id);
    idx = [entryFor(project, thumb ?? prev?.thumb), ...idx.filter((e) => e.id !== project.id)];
    for (const old of idx.slice(MAX_RECENTS)) await tx(db, 'kv', 'readwrite', (s) => s.delete(`recent:${old.id}`));
    idx = idx.slice(0, MAX_RECENTS);
    await tx(db, 'kv', 'readwrite', (s) => s.put(idx, 'recents'));
    // Drop asset bytes no recent figure (or snapshot) uses any more.
    const used = new Set([...idx.flatMap((e) => e.assets), ...(await snapshotAssets(db))]);
    for (const id of have) if (!used.has(id)) await tx(db, 'assets', 'readwrite', (s) => s.delete(id));
  } finally {
    db.close();
  }
}

export async function listRecents(): Promise<RecentEntry[]> {
  const db = await openDb();
  try {
    return await recentIndex(db);
  } finally {
    db.close();
  }
}

/** Load a recent figure (and its images) from the browser. */
export async function openRecent(id: string): Promise<Project> {
  const db = await openDb();
  try {
    const json = (await tx(db, 'kv', 'readonly', (s) => s.get(`recent:${id}`))) as string | undefined;
    if (!json) throw new Error('That figure is no longer stored in this browser.');
    const project = validateProject(JSON.parse(json));
    clearAssets();
    const missing: string[] = [];
    for (const meta of Object.values(project.assets)) {
      const bytes = (await tx(db, 'assets', 'readonly', (s) => s.get(meta.id))) as Uint8Array | undefined;
      if (bytes) await registerAsset(bytes, meta.name, meta);
      else missing.push(meta.name);
    }
    if (missing.length) console.warn('Missing images:', missing);
    return project;
  } finally {
    db.close();
  }
}

export async function deleteRecent(id: string): Promise<void> {
  const db = await openDb();
  try {
    const idx = (await recentIndex(db)).filter((e) => e.id !== id);
    await tx(db, 'kv', 'readwrite', (s) => s.delete(`recent:${id}`));
    await tx(db, 'kv', 'readwrite', (s) => s.delete(`snaps:${id}`));
    await tx(db, 'kv', 'readwrite', (s) => s.put(idx, 'recents'));
    const used = new Set([...idx.flatMap((e) => e.assets), ...(await snapshotAssets(db))]);
    const have = (await tx(db, 'assets', 'readonly', (s) => s.getAllKeys())) as string[];
    for (const a of have) if (!used.has(a)) await tx(db, 'assets', 'readwrite', (s) => s.delete(a));
  } finally {
    db.close();
  }
}

export async function restoreAutosave(): Promise<Project | null> {
  const db = await openDb();
  try {
    const json = (await tx(db, 'kv', 'readonly', (s) => s.get('current'))) as string | undefined;
    if (!json) return null;
    const project = validateProject(JSON.parse(json));
    for (const meta of Object.values(project.assets)) {
      const bytes = (await tx(db, 'assets', 'readonly', (s) => s.get(meta.id))) as Uint8Array | undefined;
      if (bytes) await registerAsset(bytes, meta.name, meta);
    }
    return project;
  } finally {
    db.close();
  }
}

/** Remove every figure and image stored in this browser. */
export async function clearAutosave(): Promise<void> {
  const db = await openDb();
  try {
    await tx(db, 'kv', 'readwrite', (s) => s.clear());
    await tx(db, 'assets', 'readwrite', (s) => s.clear());
  } finally {
    db.close();
  }
}

// ---------- named snapshots (versions of one figure, kept in this browser) ----------

export interface Snapshot {
  id: string;
  name: string;
  time: string;
  thumb?: string;
  pages: number;
  assets: string[];
  json: string;
}

async function snapshotAssets(db: IDBDatabase): Promise<string[]> {
  const keys = ((await tx(db, 'kv', 'readonly', (s) => s.getAllKeys())) as string[]).filter((k) => typeof k === 'string' && k.startsWith('snaps:'));
  const out: string[] = [];
  for (const k of keys) {
    const list = (await tx(db, 'kv', 'readonly', (s) => s.get(k))) as Snapshot[] | undefined;
    for (const sn of list ?? []) out.push(...sn.assets);
  }
  return out;
}

export async function listSnapshots(projectId: string): Promise<Snapshot[]> {
  const db = await openDb();
  try {
    return ((await tx(db, 'kv', 'readonly', (s) => s.get(`snaps:${projectId}`))) as Snapshot[] | undefined) ?? [];
  } finally {
    db.close();
  }
}

/** Store a named copy of the project (its image bytes are kept alongside the recent figures'). */
export async function saveSnapshot(project: Project, name: string, thumb?: string): Promise<Snapshot> {
  const db = await openDb();
  try {
    const have = new Set((await tx(db, 'assets', 'readonly', (s) => s.getAllKeys())) as string[]);
    for (const id of Object.keys(project.assets)) {
      if (have.has(id)) continue;
      const bytes = assetBytes(id);
      if (bytes) await tx(db, 'assets', 'readwrite', (s) => s.put(bytes, id));
    }
    const sn: Snapshot = { id: crypto.randomUUID(), name, time: new Date().toISOString(), thumb, pages: project.pages.length, assets: Object.keys(project.assets), json: JSON.stringify(project) };
    const key = `snaps:${project.id}`;
    const list = ((await tx(db, 'kv', 'readonly', (s) => s.get(key))) as Snapshot[] | undefined) ?? [];
    await tx(db, 'kv', 'readwrite', (s) => s.put([sn, ...list].slice(0, 50), key));
    return sn;
  } finally {
    db.close();
  }
}

export async function deleteSnapshot(projectId: string, id: string): Promise<void> {
  const db = await openDb();
  try {
    const key = `snaps:${projectId}`;
    const list = ((await tx(db, 'kv', 'readonly', (s) => s.get(key))) as Snapshot[] | undefined) ?? [];
    await tx(db, 'kv', 'readwrite', (s) => s.put(list.filter((x) => x.id !== id), key));
  } finally {
    db.close();
  }
}

/** The snapshot's project, with any images this session no longer holds loaded back from the browser. */
export async function snapshotProject(sn: Snapshot): Promise<Project> {
  const project = validateProject(JSON.parse(sn.json));
  const db = await openDb();
  try {
    for (const meta of Object.values(project.assets)) {
      if (getAsset(meta.id)) continue;
      const bytes = (await tx(db, 'assets', 'readonly', (s) => s.get(meta.id))) as Uint8Array | undefined;
      if (bytes) await registerAsset(bytes, meta.name, meta);
    }
  } finally {
    db.close();
  }
  return project;
}

export function download(data: Uint8Array | string | Blob, filename: string, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const safeName = (s: string) => s.replace(/[^\w.\- ]+/g, '_').trim() || 'figure';

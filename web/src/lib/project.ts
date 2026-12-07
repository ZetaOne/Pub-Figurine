// Project persistence:
//  * `.pubfig` file = ZIP { project.json, assets/<sha256>.<ext>, README.txt }
//  * autosave = IndexedDB (project JSON + asset bytes)

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { assetBytes, clearAssets, registerAsset } from './assets';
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

export async function autosave(project: Project): Promise<void> {
  const db = await openDb();
  try {
    const have = new Set((await tx(db, 'assets', 'readonly', (s) => s.getAllKeys())) as string[]);
    for (const id of Object.keys(project.assets)) {
      if (have.has(id)) continue;
      const bytes = assetBytes(id);
      if (bytes) await tx(db, 'assets', 'readwrite', (s) => s.put(bytes, id));
    }
    // Drop assets no longer referenced.
    for (const id of have) if (!project.assets[id]) await tx(db, 'assets', 'readwrite', (s) => s.delete(id));
    await tx(db, 'kv', 'readwrite', (s) => s.put(JSON.stringify(project), 'current'));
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

export async function clearAutosave(): Promise<void> {
  const db = await openDb();
  try {
    await tx(db, 'kv', 'readwrite', (s) => s.clear());
    await tx(db, 'assets', 'readwrite', (s) => s.clear());
  } finally {
    db.close();
  }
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

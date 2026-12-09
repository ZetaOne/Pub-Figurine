// "Save as my template": a figure's layout (page, panels, text, shapes, style)
// without its images, kept in this browser for the start page.

import { newProject, uid, type Item, type Page, type Project, type Style } from './model';
import { renderPage } from './render';

export interface MyTemplate {
  id: string;
  name: string;
  saved: string;
  style: Style;
  page: Page;
}

const KEY = 'pubfig.myTemplates';

export function listMine(): MyTemplate[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as MyTemplate[];
  } catch {
    return [];
  }
}

function store(list: MyTemplate[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

/** Images (and zoom insets) become empty panels with the same box and label. */
function layoutOnly(page: Page): Page {
  const items: Item[] = page.items.map((it) =>
    it.type === 'image'
      ? { id: it.id, type: 'placeholder', x: it.x, y: it.y, w: it.w, h: it.h, rotation: it.rotation, hidden: it.hidden, label: { ...it.label } }
      : clone(it),
  );
  const { folderFill: _f, ...rest } = page;
  return { ...clone(rest), items };
}

export function saveAsTemplate(project: Project, page: Page, name: string): MyTemplate {
  const t: MyTemplate = { id: uid(), name, saved: new Date().toISOString(), style: clone(project.style), page: layoutOnly(page) };
  store([t, ...listMine().filter((x) => x.name !== name)].slice(0, 60));
  return t;
}

export function deleteMine(id: string) {
  store(listMine().filter((t) => t.id !== id));
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function projectFromMine(t: MyTemplate): Project {
  const p = newProject(t.name);
  p.style = { ...p.style, ...clone(t.style) };
  const page = clone(t.page);
  p.pages = [{ ...page, id: uid(), items: page.items.map((i) => ({ ...i, id: uid() }) as Item) }];
  return p;
}

export function minePreview(t: MyTemplate): string {
  try {
    const p = projectFromMine(t);
    return renderPage(p.pages[0], p, { mode: 'preview', source: () => null });
  } catch {
    return '';
  }
}

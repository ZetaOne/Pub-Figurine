// Small JPEG thumbnail of a project's first page for the recent-figures list.
// Images are downscaled into data URIs first (an SVG drawn as an <img> may
// not load external or blob resources).

import { previewSource, type ImageSource } from './assets';
import type { ImageItem, Project } from './model';
import { renderPage } from './render';

const W = 360;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('thumbnail image failed'));
    im.src = src;
  });
}

export async function makeThumbnail(project: Project): Promise<string | undefined> {
  const page = project.pages[0];
  if (!page) return undefined;
  const scale = W / page.widthMm; // thumbnail px per mm
  const sources = new Map<string, ImageSource | null>();
  for (const it of page.items) {
    if (it.type !== 'image') continue;
    const src = previewSource(it, project.style.fontFamily);
    if (!src) continue;
    try {
      const im = await loadImage(src.href);
      // Enough pixels for the panel at thumbnail size, from the whole image.
      const k = Math.min(1, ((it.w * scale * 2) / it.crop.w) * (src.w / (im.naturalWidth || src.w)));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((im.naturalWidth || src.w) * k));
      c.height = Math.max(1, Math.round((im.naturalHeight || src.h) * k));
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; // JPEG has no alpha: transparent plots must not turn black
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(im, 0, 0, c.width, c.height);
      sources.set(it.id, { ...src, href: c.toDataURL('image/jpeg', 0.8) });
    } catch {
      sources.set(it.id, null);
    }
  }
  const svg = renderPage(page, project, { mode: 'preview', source: (it: ImageItem) => sources.get(it.id) ?? null });
  const im = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Math.max(1, Math.round(page.heightMm * scale));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

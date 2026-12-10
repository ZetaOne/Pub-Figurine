// The floating mini view: "Right now" drawn on a canvas, shown as a
// picture-in-picture video where a page window cannot stay on top (Safari).

import { howFor, keysFor, type Entry } from './shortcuts';

export function drawMiniView(c: HTMLCanvasElement, summary: string, rows: Entry[], mac: boolean) {
  const g = c.getContext('2d')!;
  const W = c.width, H = c.height;
  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#2b3a8c');
  grad.addColorStop(1, '#c2185b');
  g.fillStyle = '#fbfbfd';
  g.fillRect(0, 0, W, H);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, 64);
  g.fillStyle = '#fff';
  g.font = '600 26px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(`⌨  ${summary}`, 20, 33, W - 40);
  const rowH = (H - 76) / Math.max(4, Math.min(5, rows.length || 1));
  rows.slice(0, 5).forEach((r, i) => {
    const y = 76 + i * rowH;
    g.fillStyle = i % 2 ? '#fff' : '#fff0f6';
    g.fillRect(10, y, W - 20, rowH - 6);
    g.fillStyle = '#1f2937';
    g.font = '24px system-ui, sans-serif';
    g.fillText(r.title, 22, y + rowH * 0.32, W - 44);
    const keys = keysFor(r.keys, mac)?.join('  or  ') ?? howFor(r.how, mac) ?? '';
    g.fillStyle = keys && r.keys ? '#2b3a8c' : '#6b7280';
    g.font = `${r.keys ? '600 ' : 'italic '}21px ${r.keys ? 'ui-monospace, monospace' : 'system-ui, sans-serif'}`;
    g.fillText(keys, 22, y + rowH * 0.68, W - 44);
  });
  if (!rows.length) {
    g.fillStyle = '#6b7280';
    g.font = '24px system-ui, sans-serif';
    g.fillText('Select something to see its shortcuts.', 22, 120);
  }
}

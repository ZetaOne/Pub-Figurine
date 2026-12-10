// A window outside the browser window, rendered by this page (same JS, so it
// sees the editor's state live). Chrome and Edge give an always-on-top
// Document Picture-in-Picture window; other browsers a normal pop-up.

interface DocumentPip {
  requestWindow(o?: { width?: number; height?: number }): Promise<Window>;
  window: Window | null;
}
declare global {
  interface Window {
    documentPictureInPicture?: DocumentPip;
  }
}

/** Copy the page's styles (and root classes) so components look the same there. */
export function copyStyles(from: Document, to: Document) {
  for (const n of from.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    const c = n.cloneNode(true) as HTMLElement;
    if (c instanceof HTMLLinkElement) c.href = (n as HTMLLinkElement).href;
    to.head.append(c);
  }
  to.documentElement.className = from.documentElement.className;
  to.documentElement.style.cssText = from.documentElement.style.cssText;
}

/** Can this browser keep a page window on top of other windows? */
export const canPinWindow = () => !!window.documentPictureInPicture;
/** Can it float a video on top (Safari, Chrome): used for a mini view. */
export const canPinVideo = () => !!document.pictureInPictureEnabled && 'requestPictureInPicture' in HTMLVideoElement.prototype;

export interface Popout {
  win: Window;
  kind: 'pip' | 'popup';
  close(): void;
}

/**
 * Open (or, when already open, bring back) a pop-out window. `render` fills its
 * body and returns a cleanup; `onclosed` runs when the user closes the window.
 * Must be called from a click (browsers need a user gesture). Null when blocked.
 */
export async function openPopout(
  title: string,
  size: { width: number; height: number },
  render: (doc: Document, win: Window, kind: 'pip' | 'popup') => () => void,
  onclosed: () => void,
  prefer: 'pip' | 'popup' | 'pip-only' = 'pip',
): Promise<Popout | null> {
  let win: Window | null = null;
  let kind: Popout['kind'] = 'popup';
  const pip = window.documentPictureInPicture;
  if (prefer !== 'popup' && pip) {
    try {
      win = await pip.requestWindow(size);
      kind = 'pip';
    } catch {
      win = null;
    }
  }
  if (!win && prefer === 'pip-only') return null;
  if (!win) {
    win = window.open('', 'pubfig-shortcuts', `popup,width=${size.width},height=${size.height}`);
    if (!win) return null;
    kind = 'popup';
    // A pop-up left open from an earlier visit: start it afresh.
    win.document.body.replaceChildren();
    win.document.head.replaceChildren();
  }
  const doc = win.document;
  doc.title = title;
  copyStyles(document, doc);
  doc.body.style.margin = '0';
  const cleanup = render(doc, win, kind);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cleanup();
    window.removeEventListener('pagehide', closeIt);
    onclosed();
  };
  const closeIt = () => {
    finish();
    win!.close();
  };
  win.addEventListener('pagehide', finish);
  // The page going away takes its window with it.
  window.addEventListener('pagehide', closeIt);
  return { win, kind, close: closeIt };
}

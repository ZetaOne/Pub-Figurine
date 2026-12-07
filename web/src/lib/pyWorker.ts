/// <reference lib="webworker" />
// Python (Pyodide) in a Web Worker. Pyodide and its packages are fetched from
// the jsDelivr CDN on first use; the user's images and data never leave the
// browser.

import { PYODIDE_VERSION } from './pyVersion';
const INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

/* eslint-disable @typescript-eslint/no-explicit-any */
let py: any = null;
let loading: Promise<void> | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

const PRELUDE = String.raw`
import os, io, sys
os.environ.setdefault("MPLBACKEND", "Agg")
import numpy as _np

def _to_rgba8(arr):
    a = _np.asarray(arr)
    if a.dtype == bool:
        a = a.astype(_np.uint8) * 255
    elif a.dtype != _np.uint8:
        a = a.astype(_np.float64)
        finite = a[_np.isfinite(a)]
        lo, hi = (float(finite.min()), float(finite.max())) if finite.size else (0.0, 1.0)
        if lo >= 0 and hi <= 1.0:
            lo, hi = 0.0, 1.0
        a = _np.clip((a - lo) / ((hi - lo) or 1.0) * 255.0 + 0.5, 0, 255).astype(_np.uint8)
    if a.ndim == 2:
        a = _np.stack([a, a, a, _np.full_like(a, 255)], axis=-1)
    elif a.ndim == 3 and a.shape[2] == 1:
        a = _np.concatenate([a, a, a, _np.full_like(a, 255)], axis=-1)
    elif a.ndim == 3 and a.shape[2] == 3:
        a = _np.concatenate([a, _np.full(a.shape[:2] + (1,), 255, _np.uint8)], axis=-1)
    elif not (a.ndim == 3 and a.shape[2] == 4):
        raise ValueError(f"image must be HxW, HxWx3 or HxWx4, got shape {a.shape}")
    return _np.ascontiguousarray(a)

class PubFig:
    """Bridge between your script and the figure. See help(pubfig)."""

    def __init__(self, ctx):
        self._ctx = ctx
        self.outputs = []

    # ---- inputs ----
    def image(self):
        """Selected panel as an HxWx4 uint8 RGBA array (after its adjustments)."""
        im = self._ctx.image
        if im is None:
            raise RuntimeError("Select an image panel first.")
        return _np.asarray(im.rgba.to_py(), dtype=_np.uint8).reshape(im.h, im.w, 4).copy()

    def stack(self):
        """Raw microscopy stack of the selected panel as a (T, Z, C, Y, X) uint16 array."""
        st = self._ctx.stack
        if st is None:
            raise RuntimeError("The selected panel is not a multichannel/Z-stack TIFF.")
        shape = tuple(int(v) for v in st.shape.to_py())
        return _np.asarray(st.planes.to_py(), dtype=_np.uint16).reshape(shape).copy()

    @property
    def channel_names(self):
        st = self._ctx.stack
        return list(st.names.to_py()) if st is not None else []

    @property
    def pixel_size_um(self):
        """Pixel size in µm/px of the selected panel, or None."""
        return self._ctx.umPerPx

    @property
    def files(self):
        """Uploaded data files: {name: path}. Read them with open(), pandas, numpy…"""
        return {n: "/data/" + n for n in self._ctx.fileNames.to_py()}

    # ---- outputs ----
    def add_image(self, arr, name="python.png"):
        """Add an array (2-D, RGB or RGBA; any dtype) as a new image panel."""
        a = _to_rgba8(arr)
        self.outputs.append({"kind": "image", "mode": "add", "name": name, "w": a.shape[1], "h": a.shape[0], "data": a.reshape(-1)})

    def set_image(self, arr, name="python.png"):
        """Replace the selected panel's image with this array (position and size kept)."""
        a = _to_rgba8(arr)
        self.outputs.append({"kind": "image", "mode": "replace", "name": name, "w": a.shape[1], "h": a.shape[0], "data": a.reshape(-1)})

    def add_svg(self, svg, name="python.svg"):
        """Add SVG markup as a vector panel."""
        data = _np.frombuffer(svg.encode("utf-8") if isinstance(svg, str) else bytes(svg), dtype=_np.uint8)
        self.outputs.append({"kind": "svg", "mode": "add", "name": name, "w": 0, "h": 0, "data": data.copy()})

    def show(self, fig=None, name="plot.svg"):
        """Add a matplotlib figure (default: the current one) as a vector SVG panel."""
        import matplotlib.pyplot as plt
        fig = fig or plt.gcf()
        buf = io.BytesIO()
        fig.savefig(buf, format="svg", bbox_inches="tight", transparent=True)
        plt.close(fig)
        self.add_svg(buf.getvalue(), name)

    def add_text(self, text):
        """Print to the output console (same as print)."""
        print(text)
`;

async function setup() {
  post({ type: 'status', text: `Downloading Python ${PYODIDE_VERSION} (first time ≈ 10 MB)…` });
  const mod = await import(/* @vite-ignore */ `${INDEX_URL}pyodide.mjs`);
  py = await mod.loadPyodide({ indexURL: INDEX_URL });
  py.setStdout({ batched: (s: string) => post({ type: 'stdout', text: s }) });
  py.setStderr({ batched: (s: string) => post({ type: 'stderr', text: s }) });
  post({ type: 'status', text: 'Loading numpy…' });
  await py.loadPackage('numpy');
  py.FS.mkdirTree('/data');
  await py.runPythonAsync(PRELUDE);
  post({ type: 'status', text: 'Python ready' });
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    loading ??= setup();
    await loading;
    if (msg.op === 'init') {
      post({ type: 'ready' });
      return;
    }
    if (msg.op === 'run') {
      const ctx = msg.ctx;
      for (const [name, bytes] of Object.entries(ctx.files as Record<string, Uint8Array>)) py.FS.writeFile(`/data/${name}`, bytes);
      const jsCtx = { ...ctx, fileNames: Object.keys(ctx.files) };
      delete (jsCtx as Record<string, unknown>).files;
      post({ type: 'status', text: 'Loading packages used by the script…' });
      await py.loadPackagesFromImports(msg.code, { messageCallback: (m: string) => post({ type: 'status', text: m }) });
      post({ type: 'status', text: 'Running…' });
      // Missing values must be `undefined` (→ None), not null (→ jsnull).
      py.globals.set('_pubfig_ctx', jsCtx);
      await py.runPythonAsync('pubfig = PubFig(_pubfig_ctx)');
      const t0 = performance.now();
      await py.runPythonAsync(msg.code);
      const outs = py.globals.get('pubfig').outputs;
      const result: { kind: string; mode: string; name: string; w: number; h: number; data: Uint8Array }[] = [];
      for (const o of outs) {
        const buf = o.get('data').getBuffer('u8');
        result.push({ kind: o.get('kind'), mode: o.get('mode'), name: o.get('name'), w: o.get('w'), h: o.get('h'), data: (buf.data as Uint8Array).slice() });
        buf.release();
      }
      outs.destroy();
      post({ type: 'done', outputs: result, ms: Math.round(performance.now() - t0) }, result.map((r) => r.data.buffer));
    }
  } catch (e) {
    post({ type: 'error', text: String((e as Error)?.message ?? e) });
  }
};

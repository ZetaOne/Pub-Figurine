// Main-thread side of the Python (Pyodide) scripting panel: builds the context
// for a run (selected image, raw stack, data files) and turns the script's
// outputs into figure panels.

import { getAsset, planeIndex, registerAsset, renderPixels } from './assets';
import type { ImageItem } from './model';
import { umPerPxOf } from './render';
import { editor } from './store.svelte';

type Out = { kind: 'image' | 'svg'; mode: 'add' | 'replace'; name: string; w: number; h: number; data: Uint8Array };
type Msg =
  | { type: 'status' | 'stdout' | 'stderr' | 'error'; text: string }
  | { type: 'ready' }
  | { type: 'done'; outputs: Out[]; ms: number };

let worker: Worker | null = null;
let listener: ((m: Msg) => void) | null = null;

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./pyWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent<Msg>) => listener?.(ev.data);
  worker.onerror = (ev) => listener?.({ type: 'error', text: ev.message || 'Python worker crashed' });
  return worker;
}

/** Stop a running script (restarts Python; packages reload from the browser cache). */
export function stopPython() {
  worker?.terminate();
  worker = null;
}

function buildContext(files: Map<string, Uint8Array>) {
  const ctx: Record<string, unknown> = { files: Object.fromEntries(files) };
  const it = editor.selected.find((i): i is ImageItem => i.type === 'image');
  if (!it) return ctx;
  const rt = getAsset(it.assetId);
  if (!rt || rt.meta.kind === 'svg') return ctx;
  const px = renderPixels(JSON.parse(JSON.stringify(it)) as ImageItem, 1);
  ctx.image = { w: px.w, h: px.h, rgba: px.data };
  const um = umPerPxOf(it, editor.project);
  if (um) ctx.umPerPx = um;
  const s = rt.meta.stack;
  if (s && rt.planes) {
    // Reorder planes to T, Z, C, Y, X.
    const n = rt.meta.width * rt.meta.height;
    const out = new Uint16Array(s.frames * s.slices * s.channels * n);
    let k = 0;
    for (let t = 0; t < s.frames; t++)
      for (let z = 0; z < s.slices; z++)
        for (let c = 0; c < s.channels; c++) {
          const p = planeIndex(s, c, z, t);
          out.set(rt.planes.subarray(p * n, (p + 1) * n), k * n);
          k++;
        }
    ctx.stack = { planes: out, shape: [s.frames, s.slices, s.channels, rt.meta.height, rt.meta.width], names: s.channelNames };
  }
  return ctx;
}

async function toPng(o: Out): Promise<Uint8Array> {
  const c = new OffscreenCanvas(o.w, o.h);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(o.data.buffer as ArrayBuffer, o.data.byteOffset, o.data.length), o.w, o.h), 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

async function applyOutputs(outs: Out[]) {
  const adds: File[] = [];
  for (const o of outs) {
    const name = o.name || (o.kind === 'svg' ? 'python.svg' : 'python.png');
    const bytes = o.kind === 'svg' ? o.data : await toPng(o);
    if (o.mode === 'replace') {
      const target = editor.selected.find((i): i is ImageItem => i.type === 'image');
      if (target) {
        const meta = await registerAsset(bytes, name);
        editor.project.assets[meta.id] = meta;
        const fresh = editor.imageItemFor(meta, { x: target.x, y: target.y, w: target.w, h: target.h });
        Object.assign(target, { assetId: meta.id, crop: fresh.crop, channels: undefined, adjust: undefined });
        editor.commit();
        continue;
      }
    }
    adds.push(new File([bytes as BlobPart], name, { type: o.kind === 'svg' ? 'image/svg+xml' : 'image/png' }));
  }
  if (adds.length) await editor.importFiles(adds);
  editor.pruneAssets();
}

export function runPython(code: string, files: Map<string, Uint8Array>, on: (m: Msg) => void): Promise<void> {
  const w = getWorker();
  return new Promise((resolve) => {
    listener = async (m) => {
      if (m.type === 'done') {
        try {
          await applyOutputs(m.outputs);
          on({ type: 'status', text: `Finished in ${m.ms} ms${m.outputs.length ? ` — ${m.outputs.length} output(s) added` : ''}` });
        } catch (e) {
          on({ type: 'error', text: (e as Error).message });
        }
        resolve();
      } else {
        on(m);
        if (m.type === 'error') resolve();
      }
    };
    let ctx: Record<string, unknown>;
    try {
      ctx = buildContext(files);
    } catch (e) {
      on({ type: 'error', text: (e as Error).message });
      resolve();
      return;
    }
    const transfer: Transferable[] = [];
    const img = ctx.image as { rgba: Uint8Array } | undefined;
    if (img) transfer.push(img.rgba.buffer as ArrayBuffer);
    const st = ctx.stack as { planes: Uint16Array } | undefined;
    if (st) transfer.push(st.planes.buffer as ArrayBuffer);
    w.postMessage({ op: 'run', code, ctx }, transfer);
  });
}

export function warmPython(on: (m: Msg) => void) {
  listener = on;
  getWorker().postMessage({ op: 'init' });
}

export interface Snippet {
  name: string;
  code: string;
}

export const SNIPPETS: Snippet[] = [
  {
    name: 'Start here — the pubfig API',
    code: `# Select an image panel, then Run. Everything runs locally in your browser.
img = pubfig.image()            # HxWx4 uint8 RGBA of the selected panel
print(img.shape, img.dtype, "pixel size:", pubfig.pixel_size_um, "µm")
# pubfig.stack()      -> raw (T, Z, C, Y, X) uint16 stack (microscopy TIFFs)
# pubfig.files        -> {name: path} of uploaded data files
# pubfig.add_image(a) / pubfig.set_image(a)   -> new panel / replace panel
# pubfig.show()       -> current matplotlib figure as a vector SVG panel
gray = img[..., :3].mean(axis=2)
pubfig.add_image(255 - gray, "inverted.png")
`,
  },
  {
    name: 'Remove uneven background (rolling ball)',
    code: `from skimage.restoration import rolling_ball
import numpy as np
img = pubfig.image()[..., :3].astype(float)
out = np.empty_like(img)
for c in range(3):
    out[..., c] = img[..., c] - rolling_ball(img[..., c], radius=50)
pubfig.add_image(np.clip(out, 0, 255).astype(np.uint8), "background-subtracted.png")
`,
  },
  {
    name: 'Otsu threshold → mask outline',
    code: `from skimage.filters import threshold_otsu
from skimage.segmentation import find_boundaries
import numpy as np
img = pubfig.image()
gray = img[..., :3].mean(axis=2)
t = threshold_otsu(gray)
mask = gray > t
print(f"Otsu threshold = {t:.1f}; foreground = {mask.mean()*100:.1f}% of pixels")
edge = find_boundaries(mask, mode="outer")
over = img.copy()
over[edge] = [255, 255, 0, 255]
pubfig.add_image(over, "otsu-outline.png")
`,
  },
  {
    name: 'CLAHE (adaptive contrast)',
    code: `from skimage import exposure
import numpy as np
img = pubfig.image()[..., :3] / 255.0
out = exposure.equalize_adapthist(img, clip_limit=0.01)
pubfig.add_image(out, "clahe.png")
print("Remember to state CLAHE in the figure legend / methods.")
`,
  },
  {
    name: 'Non-local means denoise',
    code: `from skimage.restoration import denoise_nl_means, estimate_sigma
img = pubfig.image()[..., :3] / 255.0
sigma = estimate_sigma(img, channel_axis=-1, average_sigmas=True)
print(f"estimated noise sigma = {sigma:.4f}")
out = denoise_nl_means(img, h=0.8 * sigma, sigma=sigma, patch_size=5, patch_distance=6, channel_axis=-1, fast_mode=True)
pubfig.add_image(out, "denoised.png")
`,
  },
  {
    name: 'Max-intensity Z projection',
    code: `import numpy as np
st = pubfig.stack()                 # (T, Z, C, Y, X)
mip = st[0].max(axis=0)             # (C, Y, X)
colors = np.array([[255, 0, 255], [0, 255, 0], [0, 128, 255], [255, 255, 0]], float)
rgb = np.zeros(mip.shape[1:] + (3,))
for c in range(mip.shape[0]):
    ch = mip[c].astype(float)
    lo, hi = np.percentile(ch, [0.1, 99.9])
    ch = np.clip((ch - lo) / max(hi - lo, 1), 0, 1)
    rgb += ch[..., None] * colors[c % len(colors)] / 255
    print(pubfig.channel_names[c] if c < len(pubfig.channel_names) else f"C{c+1}", "range", lo, hi)
pubfig.add_image(np.clip(rgb, 0, 1), "max-projection.png")
`,
  },
  {
    name: 'Colocalisation (Pearson & Manders)',
    code: `import numpy as np
import matplotlib.pyplot as plt
from skimage.filters import threshold_otsu
st = pubfig.stack()
z = st.shape[1] // 2
a = st[0, z, 0].astype(float).ravel()
b = st[0, z, 1].astype(float).ravel()
r = np.corrcoef(a, b)[0, 1]
ta, tb = threshold_otsu(a), threshold_otsu(b)
m1 = a[b > tb].sum() / a.sum()
m2 = b[a > ta].sum() / b.sum()
print(f"Pearson r = {r:.3f}   Manders M1 = {m1:.3f}  M2 = {m2:.3f}  (z = {z})")
fig, ax = plt.subplots(figsize=(2.4, 2.4))
ax.hexbin(a, b, gridsize=60, bins="log", cmap="magma")
ax.set_xlabel("Channel 1"); ax.set_ylabel("Channel 2")
ax.set_title(f"r = {r:.2f}", fontsize=8)
pubfig.show(fig, "colocalisation.svg")
`,
  },
  {
    name: 'CSV → bar chart with points (vector)',
    code: `# Upload a CSV with one column per group (Data files ▸ Add), then Run.
import pandas as pd
import matplotlib.pyplot as plt
import numpy as np
plt.rcParams.update({"font.size": 7, "axes.spines.top": False, "axes.spines.right": False})
name, path = next(iter(pubfig.files.items()))
df = pd.read_csv(path)
print(df.describe())
fig, ax = plt.subplots(figsize=(2.6, 2.2))
means, sems = df.mean(), df.sem()
x = np.arange(len(df.columns))
ax.bar(x, means, yerr=sems, color="#cbd5e1", edgecolor="black", linewidth=0.6, capsize=3)
rng = np.random.default_rng(0)
for i, col in enumerate(df.columns):
    v = df[col].dropna()
    ax.scatter(i + rng.uniform(-0.15, 0.15, len(v)), v, s=6, color="black", zorder=3)
ax.set_xticks(x, df.columns)
ax.set_ylabel("Value")
pubfig.show(fig, name.rsplit(".", 1)[0] + ".svg")
`,
  },
  {
    name: 'Intensity line profile',
    code: `import numpy as np
import matplotlib.pyplot as plt
from skimage.measure import profile_line
img = pubfig.image()[..., :3].mean(axis=2)
h, w = img.shape
prof = profile_line(img, (h // 2, 0), (h // 2, w - 1), linewidth=3)
um = pubfig.pixel_size_um or 1
x = np.arange(len(prof)) * um
fig, ax = plt.subplots(figsize=(3, 1.6))
ax.plot(x, prof, lw=0.8, color="black")
ax.set_xlabel("Distance (µm)" if pubfig.pixel_size_um else "Distance (px)")
ax.set_ylabel("Intensity")
pubfig.show(fig, "profile.svg")
`,
  },
];

"""Neuroscience example images for the start-page templates: calcium imaging,
electrophysiology, place cells, olfactory coding and navigation. All of it is
simulated here (no recorded data). Needs numpy + Pillow.

    python tools/make_samples_neuro.py web/public/samples
"""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from make_samples import blur, noise_field  # noqa: E402
from make_samples_physics import C1, C2, C3, C4, DIV, FONT, INK, SEQ, frame, heat_svg, path, png_b64, save_png, svg, text, write  # noqa: E402

rng = np.random.default_rng(23)
I = lambda s: f"<tspan font-style='italic'>{s}</tspan>"  # noqa: E731
ODORS = ["Ethyl butyrate", "Isoamyl acetate", "2-Heptanone", "Hexanal", "Limonene", "Benzaldehyde", "1-Pentanol", "Methyl salicylate"]
OC = ["#2b4fc7", "#d0346b", "#0f9d76", "#e3a018", "#7b3fa0", "#5b7fd6", "#e0708f", "#2f7fa8"]
ROI_COLS = [(255, 92, 140), (90, 160, 255), (255, 200, 60), (120, 230, 170), (200, 130, 255), (255, 140, 70), (90, 220, 240), (240, 240, 120)]


def scalebars(x, y, wlen, wlab, hlen, hlab):
    s = f'<path d="M{x} {y} h{wlen} M{x} {y} v{-hlen}" stroke="{INK}" stroke-width="1.6" fill="none"/>'
    s += text(x + wlen / 2, y + 12, wlab, 9.5) + text(x - 4, y - hlen / 2 + 3, hlab, 9.5, "end")
    return s


def calcium_kernel(dt, tau_r=0.08, tau_d=1.0):
    t = np.arange(0, 6, dt)
    k = (1 - np.exp(-t / tau_r)) * np.exp(-t / tau_d)
    return k / k.max()


# ------------------------------------------------------------ calcium imaging
def calcium_fov():
    N = 512
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    img = 0.16 + 0.07 * noise_field(N, N, 10) + 0.05 * noise_field(N, N, 2)
    cells = []
    for _ in range(400):
        if len(cells) >= 70:
            break
        cx, cy, r = rng.uniform(15, N - 15), rng.uniform(15, N - 15), rng.uniform(6, 9)
        if any(math.hypot(cx - a, cy - b) < r + c + 3 for a, b, c in cells):
            continue
        cells.append((cx, cy, r))
    for cx, cy, r in cells:
        d = np.hypot(xx - cx, (yy - cy) * rng.uniform(0.85, 1.15)) / r
        b = rng.uniform(0.35, 1.0)
        img += b * (np.clip(1 - np.abs(d - 0.8) * 3.5, 0, 1) * 0.9 + 0.25 * (d < 0.6))
    vign = 1 - 0.35 * (np.hypot(xx - N / 2, yy - N / 2) / (N / 1.4)) ** 2
    img = blur(img * vign, 1.1)
    img = rng.poisson(np.clip(img, 0, None) * 140) / 140
    g = np.clip(img / np.percentile(img, 99.7), 0, 1) ** 0.85
    rgb = np.stack([g**1.6 * 0.55, g, g**1.6 * 0.5], -1)
    save_png(rgb, "calcium-fov.jpg")
    im = Image.fromarray((rgb * 0.75 * 255).astype(np.uint8))
    dr = ImageDraw.Draw(im)
    chosen = sorted(cells, key=lambda c: (c[1] // 128, c[0]))[::8][:8]
    for k, (cx, cy, r) in enumerate(chosen):
        dr.ellipse([cx - r - 1.5, cy - r - 1.5, cx + r + 1.5, cy + r + 1.5], outline=ROI_COLS[k], width=2)
        dr.text((cx + r + 3, cy - r - 6), str(k + 1), fill=ROI_COLS[k])
    im.save(Path(sys.argv[1] if len(sys.argv) > 1 else "web/public/samples") / "calcium-rois.jpg", quality=90)
    print("calcium-rois.jpg")


def dff_traces():
    dt, T = 0.1, 60
    t = np.arange(0, T, dt)
    k = calcium_kernel(dt)
    on = [10, 30, 50]
    W, H = 320, 275
    x0, w = 30, 280
    X = lambda v: x0 + v / T * w
    b = ""
    for j, s in enumerate(on):
        b += f'<rect x="{X(s):.1f}" y="20" width="{X(s + 2) - X(s):.1f}" height="222" fill="{OC[j]}" fill-opacity="0.13"/>'
        b += f'<rect x="{X(s):.1f}" y="16" width="{X(s + 2) - X(s):.1f}" height="4" fill="{OC[j]}"/>' + text(X(s) + 1, 12, ODORS[j], 8.5, "start", f'fill="{OC[j]}"')
    for n in range(8):
        drive = np.zeros_like(t)
        for j, s in enumerate(on):
            a = rng.choice([0, 0, 0.6, 1.0, 1.6])
            drive[(t >= s) & (t < s + 2)] += a * rng.uniform(0.6, 1.2)
        spikes = rng.poisson(np.clip(drive, 0, None) * dt * 6 + 0.02 * dt * 4)
        f = np.convolve(spikes, k)[: t.size] * 0.35 + rng.normal(0, 0.03, t.size)
        yb = 40 + n * 27
        c = "#%02x%02x%02x" % ROI_COLS[n] if n != 7 else "#b8b040"
        b += path([X(v) for v in t], [yb - min(v, 1.25) * 18 for v in f], c, 1.1)
        b += text(x0 - 6, yb + 3, str(n + 1), 9.5, "end", f'fill="{c}" font-weight="bold"')
    b = b.replace("#f0f078", "#b8b040")
    b += scalebars(280, 258, X(5) - X(0), "5 s", 18, f"1 Δ{I('F')}/{I('F')}")
    write("plot-dff-traces.svg", svg(W, H, b))


def dff_heatmap():
    n, dt = 120, 0.1
    t = np.arange(-5, 15, dt)
    k = calcium_kernel(dt)
    rows = []
    for i in range(n):
        kind = rng.random()
        lat = rng.uniform(0.2, 6) if kind < 0.65 else rng.uniform(0, 1)
        dur = rng.uniform(0.5, 3)
        amp = rng.uniform(0.6, 2.0) * (1 if kind < 0.75 else -0.5)
        drive = amp * ((t >= lat) & (t < lat + dur))
        r = np.convolve(drive, k)[: t.size] * 0.4 + rng.normal(0, 0.06, t.size)
        rows.append(r)
    rows = np.array(rows)
    peak = np.argmax(np.abs(blur(rows, 0) if False else rows), axis=1)
    order = np.lexsort((peak, rows.mean(1) < 0))
    a = rows[order]
    heat_svg(
        a, DIV, -1.2, 1.2, 320, 250, (-5, 15), (n, 1), [-5, 0, 5, 10, 15], [1, 60, 120], "Time from odour onset (s)", "Neuron (sorted)", f"Δ{I('F')}/{I('F')}", [-1, 0, 1], "plot-dff-heatmap.svg",
        origin_lower=False,
        overlay=lambda X, Y: f'<path d="M{X(0):.1f} {Y(n):.1f} V{Y(1):.1f}" stroke="#111" stroke-width="1" stroke-dasharray="3 2"/><path d="M{X(0):.1f} {Y(1) - 2:.1f} H{X(2):.1f}" stroke="{C4}" stroke-width="3"/>',
    )


def odor_matrix():
    n, m = 36, 8
    R = rng.normal(0, 0.08, (n, m))
    for i in range(n):
        for j in rng.choice(m, rng.integers(1, 4), replace=False):
            R[i, j] += rng.choice([1, 1, 1, -0.5]) * rng.uniform(0.4, 1.3)
    order = np.argsort(np.argmax(R, 1) + 0.01 * np.max(R, 1))
    R = R[order]
    big = np.kron(DIV((R / 2.6) + 0.5), np.ones((6, 6, 1)))
    W, H = 260, 300
    x0, y0, w, h = 48, 12, 150, 196
    b = f'<image x="{x0}" y="{y0}" width="{w}" height="{h}" preserveAspectRatio="none" href="data:image/png;base64,{png_b64(big)}"/>'
    b += f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}" fill="none" stroke="{INK}" stroke-width="0.8"/>'
    for j, o in enumerate(ODORS):
        cx = x0 + (j + 0.5) * w / m
        b += f'<text transform="translate({cx:.1f} {y0 + h + 6}) rotate(55)" font-size="9" {FONT}>{o}</text>'
    for v in [1, 18, 36]:
        b += text(x0 - 5, y0 + (v - 0.5) / n * h + 3, str(v), 9.5, "end")
    b += f'<text transform="translate({x0 - 26} {y0 + h / 2}) rotate(-90)" font-size="11" text-anchor="middle" {FONT}>Neuron</text>'
    from make_samples_physics import colorbar

    b += colorbar(x0 + w + 10, y0, 8, h, DIV, -1.3, 1.3, f"Δ{I('F')}/{I('F')}", [-1, 0, 1])
    write("plot-odor-matrix.svg", svg(W, H, b))


def decoding():
    W, H = 300, 240
    f, X, Y = frame(48, 12, 236, 186, (-2, 8), (0, 1), [-2, 0, 2, 4, 6, 8], [0, 0.25, 0.5, 0.75, 1], "Time from odour onset (s)", "Decoding accuracy", box=False)
    b = f'<rect x="{X(0):.1f}" y="12" width="{X(2) - X(0):.1f}" height="186" fill="{C4}" fill-opacity="0.15"/>' + f
    t = np.linspace(-2, 8, 101)
    for c, amp, tau, lab in [(C1, 0.82, 1.6, "Population (n = 120)"), (C2, 0.48, 1.2, "Best single cell")]:
        m = 0.125 + np.where(t > 0.15, amp * (1 - np.exp(-(t - 0.15) / 0.5)) * np.exp(-np.clip(t - 2, 0, None) / tau), 0)
        m = np.minimum(m, 0.97) + rng.normal(0, 0.012, t.size)
        sd = 0.03 + 0.05 * (m - 0.125)
        up, lo = [Y(v) for v in m + sd], [Y(v) for v in m - sd]
        xs = [X(v) for v in t]
        b += '<path d="M' + " L".join(f"{x:.1f} {y:.1f}" for x, y in zip(xs, up)) + " L" + " L".join(f"{x:.1f} {y:.1f}" for x, y in zip(xs[::-1], lo[::-1])) + f' Z" fill="{c}" fill-opacity="0.2"/>'
        b += path(xs, [Y(v) for v in m], c, 1.7)
    b += f'<path d="M48 {Y(0.125):.1f} H284" stroke="#888" stroke-dasharray="4 3" stroke-width="1"/>' + text(282, Y(0.125) - 4, "chance", 9, "end", 'fill="#777"')
    b += f'<g {FONT}><path d="M160 24 h14" stroke="{C1}" stroke-width="1.7"/>' + text(178, 27.5, "Population (n = 120)", 9.5, "start")
    b += f'<path d="M160 38 h14" stroke="{C2}" stroke-width="1.7"/>' + text(178, 41.5, "Best single cell", 9.5, "start") + "</g>"
    write("plot-decoding.svg", svg(W, H, b))


def psth():
    W, H = 300, 260
    x0, w = 48, 236
    T0, T1 = -1, 3
    X = lambda v: x0 + (v - T0) / (T1 - T0) * w
    b = f'<rect x="{X(0):.1f}" y="8" width="{X(1) - X(0):.1f}" height="200" fill="{C4}" fill-opacity="0.14"/>'
    y = 10
    all_sp = {0: [], 1: []}
    for o, c in [(0, C1), (1, C2)]:
        for tr in range(15):
            rate = lambda tt: 4 + (32 if o == 0 else 10) * np.exp(-((tt - (0.25 if o == 0 else 0.5)) ** 2) / (0.08 if o == 0 else 0.3)) * (tt > 0)
            tt = np.arange(T0, T1, 0.001)
            sp = tt[rng.random(tt.size) < rate(tt) * 0.001]
            all_sp[o] += list(sp)
            b += f'<path d="{"".join(f"M{X(s):.1f} {y:.1f}v3" for s in sp)}" stroke="{c}" stroke-width="1"/>'
            y += 4
        y += 4
    b += text(x0 - 6, 40, ODORS[0].split()[0], 9, "end", f'fill="{C1}"') + text(x0 - 6, 104, ODORS[3], 9, "end", f'fill="{C2}"')
    yr0, hh = 140, 68
    for o, c in [(0, C1), (1, C2)]:
        hist, e = np.histogram(all_sp[o], np.arange(T0, T1 + 0.05, 0.05))
        r = hist / 15 / 0.05
        r = np.convolve(r, np.ones(3) / 3, "same")
        b += path([X(v + 0.025) for v in e[:-1]], [yr0 + hh - min(v, 40) / 40 * hh for v in r], c, 1.6)
    b += f'<g stroke="{INK}" stroke-width="0.9" fill="none"><path d="M{x0} {yr0} V{yr0 + hh} H{x0 + w}"/>' + "".join(f'<path d="M{X(v):.1f} {yr0 + hh} v4"/>' for v in [-1, 0, 1, 2, 3]) + "</g>"
    b += "".join(text(X(v), yr0 + hh + 14, str(v), 10) for v in [-1, 0, 1, 2, 3])
    b += text(x0 - 6, yr0 + 4, "40", 10, "end") + text(x0 - 6, yr0 + hh + 3, "0", 10, "end")
    b += f'<text transform="translate({x0 - 30} {yr0 + hh / 2}) rotate(-90)" font-size="10.5" text-anchor="middle" {FONT}>Rate (Hz)</text>'
    b += text(x0 + w / 2, yr0 + hh + 30, "Time from odour onset (s)", 11)
    write("plot-psth.svg", svg(W, H, b))


# ------------------------------------------------------------ electrophysiology
def izh(I, a=0.02, b=0.2, c=-65, d=8, T=1000, dt=0.1):
    v, u = -65.0, b * -65.0
    out = []
    for k in range(int(T / dt)):
        t = k * dt
        Ii = I if 100 <= t < 900 else 0
        v += dt * (0.04 * v * v + 5 * v + 140 - u + Ii)
        u += dt * a * (b * v - u)
        if v >= 30:
            out.append(30.0)
            v, u = c, u + d
        else:
            out.append(v)
    return np.array(out)


def ephys():
    W, H = 340, 290
    x0, w = 20, 270
    T = 1000
    tt = np.arange(0, T, 0.1)
    X = lambda v: x0 + v / T * w
    b = ""
    for k, (I, c) in enumerate([(4, "#9aa0b3"), (7, "#5b6175"), (12, INK)]):
        v = izh(I)
        yb = 60 + k * 62
        ys = yb - (v + 65) * 0.55
        b += path([X(t) for t in tt[::3]], list(ys[::3]), c, 0.9)
        b += text(x0 + w + 2, yb + 3, f"{I * 25} pA", 9, "start", f'fill="{c}"')
    yp = 236
    for I, c in [(4, "#9aa0b3"), (7, "#5b6175"), (12, INK)]:
        b += f'<path d="M{X(0):.1f} {yp} H{X(100):.1f} V{yp - I * 1.6:.1f} H{X(900):.1f} V{yp} H{X(T):.1f}" fill="none" stroke="{c}" stroke-width="1"/>'
    b += scalebars(X(780), 274, X(200) - X(0), "200 ms", 20 * 0.55 * 2, "40 mV")
    b += text(X(500), 252, "Current step", 9.5, extra='fill="#666"')
    write("plot-ephys.svg", svg(W, H, b))


def fi_curve():
    W, H = 300, 240
    f, X, Y = frame(48, 12, 236, 186, (0, 400), (0, 300), [0, 100, 200, 300, 400], [0, 100, 200, 300], "Injected current (pA)", "Firing rate (Hz)", box=False)
    b = f
    Is = np.arange(0, 401, 40)
    for (lab, c, pars) in [("Regular spiking", C1, dict(a=0.02, b=0.2, c=-65, d=8)), ("Fast spiking", C2, dict(a=0.1, b=0.2, c=-65, d=2))]:
        means, sems = [], []
        for I in Is:
            rates = []
            for _ in range(5):
                p = {k: v * rng.uniform(0.92, 1.08) for k, v in pars.items()}
                v = izh(I / 25, T=1000, **p)
                rates.append(np.sum(v >= 30) / 0.8)
            means.append(np.mean(rates))
            sems.append(np.std(rates) / math.sqrt(5))
        b += path([X(i) for i in Is], [Y(m) for m in means], c, 1.5)
        for i, m, s in zip(Is, means, sems):
            b += f'<path d="M{X(i):.1f} {Y(m - s):.1f} V{Y(m + s):.1f}" stroke="{c}" stroke-width="1"/><circle cx="{X(i):.1f}" cy="{Y(m):.1f}" r="2.8" fill="{c}"/>'
    b += f'<g {FONT}><circle cx="66" cy="26" r="2.8" fill="{C2}"/>' + text(74, 29.5, "Fast spiking", 9.5, "start")
    b += f'<circle cx="66" cy="40" r="2.8" fill="{C1}"/>' + text(74, 43.5, "Regular spiking", 9.5, "start") + "</g>"
    write("plot-fi.svg", svg(W, H, b))


def waveforms():
    W, H = 320, 248
    t = np.linspace(-0.6, 1.2, 48)
    units = [(C1, [1.0, 0.6, 0.35, 0.2], 0.25), (C2, [0.3, 0.9, 0.5, 0.7], 0.35), (C3, [0.25, 0.3, 0.95, 0.55], 0.18)]
    b = ""
    cw, ch = 66, 46
    for u, (c, amps, wid) in enumerate(units):
        for chn in range(4):
            x0 = 30 + chn * (cw + 8)
            y0 = 20 + u * (ch + 22)
            tmpl = -np.exp(-(t**2) / (2 * (wid * 0.35) ** 2)) + 0.35 * np.exp(-((t - wid * 1.6) ** 2) / (2 * (wid * 0.9) ** 2))
            for _ in range(25):
                wv = amps[chn] * tmpl * rng.uniform(0.85, 1.15) + rng.normal(0, 0.05, t.size)
                b += path([x0 + (v + 0.6) / 1.8 * cw for v in t], [y0 + ch / 2 - v * ch * 0.45 for v in wv], c, 0.5, 'stroke-opacity="0.25"')
            b += path([x0 + (v + 0.6) / 1.8 * cw for v in t], [y0 + ch / 2 - v * ch * 0.45 for v in amps[chn] * tmpl], c, 1.6)
            if u == 0:
                b += text(x0 + cw / 2, 10, f"ch {chn + 1}", 9, extra='fill="#666"')
        b += text(20, 20 + u * (ch + 22) + ch / 2 + 3, f"U{u + 1}", 10, "end", f'fill="{c}" font-weight="bold"')
    b += scalebars(280, 228, 66 * 0.5 / 1.8, "0.5 ms", 20, "100 µV")
    write("plot-waveforms.svg", svg(W, H, b))


def acg():
    W, H = 320, 120
    b = ""
    for u, (c, ref, burst) in enumerate([(C1, 2.0, 0.6), (C2, 1.2, 0.0), (C3, 2.5, 1.2)]):
        x0 = 30 + u * 98
        lags = np.arange(-50, 51, 1)
        r = 1 - np.exp(-(np.abs(lags) / ref) ** 2) * 1.0
        r += burst * np.exp(-((np.abs(lags) - 5) ** 2) / 8)
        r = np.clip(r * 20 + rng.normal(0, 1.5, lags.size), 0, None)
        r[np.abs(lags) < ref * 0.8] = 0
        mx = r.max()
        bw = 80 / lags.size
        for lag, v in zip(lags, r):
            b += f'<rect x="{x0 + (lag + 50) * bw:.1f}" y="{90 - v / mx * 64:.1f}" width="{bw:.2f}" height="{v / mx * 64:.1f}" fill="{c}"/>'
        b += f'<path d="M{x0} 90 H{x0 + 80}" stroke="{INK}" stroke-width="0.9"/>'
        b += text(x0, 103, "−50", 9) + text(x0 + 40, 103, "0", 9) + text(x0 + 80, 103, "50", 9)
        b += text(x0 + 40, 18, f"U{u + 1}", 10, extra=f'fill="{c}" font-weight="bold"')
    b += text(160, 117, "Lag (ms)", 10.5)
    write("plot-acg.svg", svg(W, H, b))


# ------------------------------------------------------------ place cells
def trajectory(n=24000, L=50.0):
    pos = np.zeros((n, 2))
    p, v = np.array([25.0, 25.0]), np.zeros(2)
    for i in range(n):
        v = 0.92 * v + rng.normal(0, 0.12, 2)
        p = p + v * 0.5
        for k in range(2):
            if p[k] < 1 or p[k] > L - 1:
                v[k] *= -1
                p[k] = np.clip(p[k], 1, L - 1)
        pos[i] = p
    return pos


POS = None


def place_cells():
    global POS
    POS = trajectory()
    L = 50
    fields = [(14, 33, 6), (36, 36, 7), (30, 12, 5.5), (12, 12, 8)]

    def spikes(cx, cy, s, peak=15):
        r = peak * np.exp(-((POS[:, 0] - cx) ** 2 + (POS[:, 1] - cy) ** 2) / (2 * s * s)) + 0.2
        return rng.random(len(POS)) < r * 0.025

    W, H = 260, 260
    S = 220 / L
    b = f'<rect x="20" y="20" width="220" height="220" fill="none" stroke="{INK}" stroke-width="1.2"/>'
    b += path([20 + x * S for x in POS[::4, 0]], [240 - y * S for y in POS[::4, 1]], "#b8bcc8", 0.5)
    sp = spikes(*fields[0])
    b += "".join(f'<circle cx="{20 + x * S:.1f}" cy="{240 - y * S:.1f}" r="1.6" fill="{C2}"/>' for x, y in POS[sp][::2])
    b += f'<path d="M190 252 h{S * 20:.1f}" stroke="{INK}" stroke-width="1.6"/>' + text(190 + S * 10, 249, "20 cm", 9)
    write("plot-place-traj.svg", svg(W, H, b))
    # rate maps
    bins = 25
    occ, _, _ = np.histogram2d(POS[:, 1], POS[:, 0], bins=bins, range=[[0, L], [0, L]])
    W, H = 300, 300
    b = ""
    for k, f in enumerate(fields):
        sp = spikes(*f)
        cnt, _, _ = np.histogram2d(POS[sp, 1], POS[sp, 0], bins=bins, range=[[0, L], [0, L]])
        rate = blur(cnt, 1.0) / np.maximum(blur(occ, 1.0) * 0.025, 1e-6)
        rate[blur(occ, 1.0) < 0.5] = np.nan
        peak = np.nanmax(rate)
        rgb = SEQ(np.nan_to_num(rate / peak))[::-1]
        rgb[np.isnan(rate[::-1])] = 1
        big = np.kron(rgb, np.ones((5, 5, 1)))
        x0, y0 = 14 + (k % 2) * 144, 14 + (k // 2) * 144
        b += f'<image x="{x0}" y="{y0}" width="126" height="126" href="data:image/png;base64,{png_b64(big)}"/>'
        b += text(x0 + 126, y0 + 136, f"{peak:.1f} Hz", 9.5, "end")
        b += text(x0, y0 + 136, f"Cell {k + 1}", 9.5, "start", 'font-weight="bold"')
    write("plot-ratemaps.svg", svg(W, H, b))


def place_sorted():
    n, nb = 90, 100
    centres = rng.uniform(0, 200, n)
    x = np.linspace(0, 200, nb)
    R = np.exp(-((x[None, :] - centres[:, None]) ** 2) / (2 * rng.uniform(8, 16, n)[:, None] ** 2))
    R += rng.normal(0, 0.05, R.shape)
    R = R[np.argsort(centres)]
    R = R / R.max(1, keepdims=True)
    heat_svg(R, SEQ, 0, 1, 300, 250, (0, 200), (n, 1), [0, 50, 100, 150, 200], [1, 45, 90], "Position on track (cm)", "Cell (sorted)", "Norm. rate", [0, 0.5, 1], "plot-place-sorted.svg", origin_lower=False)


# ------------------------------------------------------------ navigation
def tracks():
    W, H = 340, 220
    b = f'<rect x="10" y="10" width="320" height="200" rx="6" fill="#f7f7fa" stroke="{INK}" stroke-width="1"/>'
    b += '<path d="M24 110 L330 40 L330 180 Z" fill="#e3a018" fill-opacity="0.16"/>'
    b += '<path d="M24 110 L330 70 L330 150 Z" fill="#e3a018" fill-opacity="0.16"/>'
    b += f'<path d="M262 198 h40" stroke="{INK}" stroke-width="1.3" marker-end="url(#w)"/>' + text(240, 201.5, "wind", 9.5)
    b = '<defs><marker id="w" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L6 3 L0 6 z" fill="#111"/></marker></defs>' + b
    cols = [C1, C2, C3, "#7b3fa0", "#2f7fa8", "#e0708f"]
    for k, c in enumerate(cols):
        x, y = rng.uniform(280, 320), rng.uniform(30, 190)
        pts = [(x, y)]
        heading = math.pi + rng.normal(0, 0.4)
        found = False
        for _ in range(700):
            in_plume = abs(y - 110) < (x - 24) * 0.23 + 4
            if in_plume:
                heading = 0.85 * heading + 0.15 * math.pi + rng.normal(0, 0.15)
                step = 1.3
            else:
                to_c = math.atan2(110 - y, 0.2) if rng.random() < 0.08 else heading + rng.choice([-1, 1]) * rng.uniform(0.3, 1.2)
                heading = to_c
                step = 0.9
            x += step * math.cos(heading)
            y += step * math.sin(heading)
            x, y = min(max(x, 14), 326), min(max(y, 14), 206)
            pts.append((x, y))
            if math.hypot(x - 24, y - 110) < 8:
                found = True
                break
        b += path([p[0] for p in pts], [p[1] for p in pts], c, 1.1, 'stroke-opacity="0.9"')
        b += f'<circle cx="{pts[0][0]:.1f}" cy="{pts[0][1]:.1f}" r="2.6" fill="#fff" stroke="{c}" stroke-width="1.3"/>'
    b += f'<path d="M24 102 l2.4 5 5.4 .8 -3.9 3.8 .9 5.4 -4.8-2.5 -4.8 2.5 .9-5.4 -3.9-3.8 5.4-.8z" fill="{C2}" stroke="#fff" stroke-width="0.6"/>'
    b += text(16, 142, "odour source", 9, "start", f'fill="{C2}" font-weight="bold"')
    write("plot-tracks.svg", svg(W, H, b))


def schematic_olfaction():
    W, H = 340, 210
    b = '<defs><marker id="ar" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L6 3 L0 6 z" fill="#555"/></marker></defs>'
    types = [C1, C2, C3, C4]
    b += f'<rect x="8" y="22" width="70" height="166" rx="8" fill="#f2eef8" stroke="#c9c0dc"/>' + text(43, 16, "Epithelium", 10, extra='font-weight="bold"')
    b += f'<rect x="118" y="22" width="90" height="166" rx="8" fill="#eef4f8" stroke="#bcd0dd"/>' + text(163, 16, "Olfactory bulb", 10, extra='font-weight="bold"')
    b += f'<rect x="248" y="22" width="84" height="166" rx="8" fill="#f8efe9" stroke="#e0c7b5"/>' + text(290, 16, "Piriform", 10, extra='font-weight="bold"')
    gly = {c: (150, 48 + i * 38) for i, c in enumerate(types)}
    for i in range(16):
        c = types[rng.integers(0, 4)]
        x, y = 30 + (i % 4) * 11, 34 + i * 9.5
        b += f'<path d="M{x + 4} {y} C 95 {y} 110 {gly[c][1]} {gly[c][0] - 13} {gly[c][1]}" fill="none" stroke="{c}" stroke-width="0.7" stroke-opacity="0.7"/>'
        b += f'<ellipse cx="{x}" cy="{y}" rx="4" ry="2.6" fill="{c}"/>'
    for c, (gx, gy) in gly.items():
        b += f'<circle cx="{gx}" cy="{gy}" r="12" fill="{c}" fill-opacity="0.25" stroke="{c}" stroke-width="1.4"/>'
        b += f'<path d="M{gx + 12} {gy} H{gx + 30}" stroke="{c}" stroke-width="1.2"/><path d="M{gx + 30} {gy - 6} l7 6 -7 6 z" fill="{c}"/>'
        for k in range(3):
            tx, ty = rng.uniform(262, 318), rng.uniform(36, 176)
            b += f'<path d="M{gx + 37} {gy} C 225 {gy} 235 {ty} {tx - 4} {ty}" fill="none" stroke="{c}" stroke-width="0.8" stroke-opacity="0.75" marker-end="url(#ar)"/>'
    for _ in range(26):
        tx, ty = rng.uniform(262, 320), rng.uniform(34, 180)
        b += f'<path d="M{tx} {ty - 4} l3.5 7 h-7 z" fill="#8a6a55" fill-opacity="0.65"/>'
    b += text(43, 202, "ORNs", 9.5, extra='fill="#666"') + text(163, 202, "glomeruli → M/T cells", 9.5, extra='fill="#666"') + text(290, 202, "distributed", 9.5, extra='fill="#666"')
    write("schematic-olfaction.svg", svg(W, H, b))


if __name__ == "__main__":
    for fn in [calcium_fov, dff_traces, dff_heatmap, odor_matrix, decoding, psth, ephys, fi_curve, waveforms, acg, place_cells, place_sorted, tracks, schematic_olfaction]:
        fn()

"""Physics / dynamical-systems / computational-neuroscience example images for
the start-page templates. Every image comes from a small simulation or a
closed-form result computed here (no third-party figures). Needs numpy + Pillow.

    python tools/make_samples_physics.py web/public/samples
"""
import base64
import zlib
import io
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from make_samples import FONT, OUT  # noqa: E402

rng = np.random.default_rng(11)
INK = "#111"
C1, C2, C3, C4 = "#2b4fc7", "#d0346b", "#0f9d76", "#f59e0b"


# ---------------------------------------------------------------- helpers
def ramp(stops):
    """Colour map from [(pos, '#rrggbb'), ...] -> f(array in [0,1]) -> RGB."""
    pos = np.array([p for p, _ in stops])
    cols = np.array([[int(c[i : i + 2], 16) / 255 for i in (1, 3, 5)] for _, c in stops])

    def f(a):
        a = np.clip(a, 0, 1)
        return np.stack([np.interp(a, pos, cols[:, k]) for k in range(3)], axis=-1)

    f.stops = stops
    return f


# Own maps: a dark-to-light sequential one and a blue-white-red diverging one.
SEQ = ramp([(0, "#0d0b2e"), (0.25, "#3b2a83"), (0.5, "#2f7fa8"), (0.75, "#4cc28e"), (1, "#f3e85c")])
DIV = ramp([(0, "#1f2f86"), (0.25, "#5b7fd6"), (0.5, "#f7f7f7"), (0.75, "#e0708f"), (1, "#8c1d40")])


def png_b64(rgb, mode="RGB"):
    im = Image.fromarray(np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8), mode if rgb.ndim == 3 else "L")
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return base64.b64encode(b.getvalue()).decode()


def save_png(rgb, name):
    im = Image.fromarray(np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8))
    p = OUT / name
    if name.endswith(".jpg"):
        im.save(p, quality=90, optimize=True)
    else:
        im.save(p, optimize=True)
    print(p, im.size, p.stat().st_size // 1024, "KB")


def text(x, y, s, size=10, anchor="middle", extra=""):
    return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" text-anchor="{anchor}" {FONT} {extra}>{s}</text>'


def frame(x0, y0, w, h, xr, yr, xt, yt, xlab, ylab, fmt=lambda v: f"{v:g}", box=True, xlog=False, ylog=False):
    """Axes with ticks; returns (svg, X(v), Y(v))."""

    def tx(v):
        v = math.log10(v) if xlog else v
        a, b = (math.log10(xr[0]), math.log10(xr[1])) if xlog else xr
        return x0 + (v - a) / (b - a) * w

    def ty(v):
        v = math.log10(v) if ylog else v
        a, b = (math.log10(yr[0]), math.log10(yr[1])) if ylog else yr
        return y0 + h - (v - a) / (b - a) * h

    s = f'<g stroke="{INK}" stroke-width="0.9" fill="none">'
    s += f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}"/>' if box else f'<path d="M{x0} {y0} V{y0 + h} H{x0 + w}"/>'
    for v in xt:
        s += f'<path d="M{tx(v):.1f} {y0 + h} v-4"/>' + (f'<path d="M{tx(v):.1f} {y0} v4"/>' if box else "")
    for v in yt:
        s += f'<path d="M{x0} {ty(v):.1f} h4"/>' + (f'<path d="M{x0 + w} {ty(v):.1f} h-4"/>' if box else "")
    s += "</g>"
    for v in xt:
        s += text(tx(v), y0 + h + 13, sup10(v) if xlog else fmt(v), 10)
    for v in yt:
        s += text(x0 - 6, ty(v) + 3.5, sup10(v) if ylog else fmt(v), 10, "end")
    s += text(x0 + w / 2, y0 + h + 30, xlab, 11.5, extra='font-style="italic"' if len(xlab) < 3 else "")
    s += f'<text transform="translate({x0 - 36:.1f} {y0 + h / 2:.1f}) rotate(-90)" font-size="11.5" text-anchor="middle" {FONT}{" font-style=" + chr(34) + "italic" + chr(34) if len(ylab) < 3 else ""}>{ylab}</text>'
    return s, tx, ty


def sup10(v):
    return f'10<tspan dy="-5" font-size="7.5">{int(round(math.log10(v)))}</tspan>'


def path(xs, ys, color, width=1.6, extra=""):
    pts = [f"{x:.1f} {y:.1f}" for x, y in zip(xs, ys) if np.isfinite(x) and np.isfinite(y)]
    return f'<path d="M{" L".join(pts)}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" {extra}/>'


def svg(w, h, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'


def write(name, s):
    p = OUT / name
    p.write_text(s)
    print(p, len(s) // 1024, "KB")


def colorbar(x, y, w, h, cmap, lo, hi, label, ticks):
    gid = f"cb{zlib.crc32(repr((x, y, label)).encode()) % 99999}"  # deterministic across runs
    stops = "".join(f'<stop offset="{p}" stop-color="{c}"/>' for p, c in cmap.stops)
    s = f'<defs><linearGradient id="{gid}" x1="0" y1="1" x2="0" y2="0">{stops}</linearGradient></defs>'
    s += f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="url(#{gid})" stroke="{INK}" stroke-width="0.8"/>'
    for t in ticks:
        yy = y + h - (t - lo) / (hi - lo) * h
        s += f'<path d="M{x + w} {yy:.1f} h3" stroke="{INK}" stroke-width="0.8"/>' + text(x + w + 5, yy + 3.5, f"{t:g}", 9.5, "start")
    s += f'<text transform="translate({x + w + 30} {y + h / 2}) rotate(-90)" font-size="11" text-anchor="middle" {FONT}>{label}</text>'
    return s


def heat_svg(a, cmap, lo, hi, W, H, xr, yr, xt, yt, xlab, ylab, cblabel, cbt, name, origin_lower=True, overlay=None):
    x0, y0, w, h = 48, 12, W - 48 - 64, H - 12 - 40
    rgb = cmap((a - lo) / (hi - lo))
    if origin_lower:
        rgb = rgb[::-1]
    b = f'<image x="{x0}" y="{y0}" width="{w}" height="{h}" preserveAspectRatio="none" href="data:image/png;base64,{png_b64(rgb)}"/>'
    f, X, Y = frame(x0, y0, w, h, xr, yr, xt, yt, xlab, ylab)
    b += (overlay(X, Y) if overlay else "") + f + colorbar(x0 + w + 10, y0, 9, h, cmap, lo, hi, cblabel, cbt)
    write(name, svg(W, H, b))


# ---------------------------------------------------------------- Ising
def ising_run(L, T, sweeps, s=None, r=rng):
    s = r.choice([-1, 1], (L, L)).astype(np.int8) if s is None else s
    ii, jj = np.indices((L, L))
    masks = [((ii + jj) % 2 == k) for k in (0, 1)]
    for _ in range(sweeps):
        for m in masks:
            nb = np.roll(s, 1, 0) + np.roll(s, -1, 0) + np.roll(s, 1, 1) + np.roll(s, -1, 1)
            dE = 2 * s * nb
            flip = m & (r.random((L, L)) < np.exp(-dE / T))
            s[flip] *= -1
    return s


def ising():
    up, dn = np.array([0.13, 0.15, 0.29]), np.array([0.95, 0.94, 0.91])
    for T, name in [(1.9, "ising-low.png"), (2.269, "ising-crit.png"), (3.0, "ising-high.png")]:
        s = ising_run(192, T, 900)
        rgb = np.where(s[..., None] > 0, up, dn)
        save_png(rgb, name)
    # magnetisation vs temperature: Onsager + finite-size simulation
    W, H = 320, 250
    f, X, Y = frame(52, 14, 250, 190, (1.0, 4.0), (0, 1.05), [1, 2, 3, 4], [0, 0.5, 1], "Temperature <tspan font-style='italic'>T</tspan>", "|<tspan font-style='italic'>m</tspan>|")
    b = f
    Tc = 2 / math.log(1 + math.sqrt(2))
    Ts = np.linspace(1.0, Tc - 1e-4, 200)
    m = (1 - np.sinh(2 / Ts) ** -4) ** 0.125
    b += path([X(t) for t in list(Ts) + [Tc, 4]], [Y(v) for v in list(m) + [0, 0]], INK, 1.4)
    b += f'<path d="M{X(Tc):.1f} 14 V204" stroke="#999" stroke-dasharray="3 3" stroke-width="0.9"/>' + text(X(Tc) + 4, 30, "<tspan font-style='italic'>T</tspan><tspan dy='3' font-size='8'>c</tspan>", 10.5, "start")
    for L, c, mk in [(12, C2, "c"), (32, C1, "s")]:
        for T in np.linspace(1.2, 3.9, 19):
            s = ising_run(L, T, 300, np.ones((L, L), np.int8) if T < 2 else None)
            acc = []
            for _ in range(60):
                s = ising_run(L, T, 5, s)
                acc.append(abs(s.mean()))
            v = float(np.mean(acc))
            if mk == "c":
                b += f'<circle cx="{X(T):.1f}" cy="{Y(v):.1f}" r="3" fill="#fff" stroke="{c}" stroke-width="1.3"/>'
            else:
                b += f'<rect x="{X(T) - 2.6:.1f}" y="{Y(v) - 2.6:.1f}" width="5.2" height="5.2" fill="{c}"/>'
    b += f'<g {FONT} font-size="10"><circle cx="210" cy="40" r="3" fill="#fff" stroke="{C2}" stroke-width="1.3"/>' + text(218, 43.5, "<tspan font-style='italic'>L</tspan> = 12", 10, "start")
    b += f'<rect x="207.4" y="53.4" width="5.2" height="5.2" fill="{C1}"/>' + text(218, 60, "<tspan font-style='italic'>L</tspan> = 32", 10, "start")
    b += f'<path d="M203 72 h14" stroke="{INK}" stroke-width="1.4"/>' + text(218, 75.5, "Onsager", 10, "start") + "</g>"
    write("plot-magnetisation.svg", svg(W, H, b))


# ---------------------------------------------------------------- Gray-Scott
def gray_scott():
    N = 192
    U = np.ones((N, N))
    V = np.zeros((N, N))
    for _ in range(40):
        cx, cy = rng.integers(8, N - 8, 2)
        U[cy - 4 : cy + 4, cx - 4 : cx + 4] = 0.5
        V[cy - 4 : cy + 4, cx - 4 : cx + 4] = 0.25 + 0.05 * rng.random((8, 8))
    Du, Dv, F, k = 0.16, 0.08, 0.0367, 0.0649
    lap = lambda Z: np.roll(Z, 1, 0) + np.roll(Z, -1, 0) + np.roll(Z, 1, 1) + np.roll(Z, -1, 1) - 4 * Z
    shots = {600: "turing-1.jpg", 2500: "turing-2.jpg", 16000: "turing-3.jpg"}
    for t in range(1, 16001):
        uvv = U * V * V
        U += Du * lap(U) - uvv + F * (1 - U)
        V += Dv * lap(V) + uvv - (F + k) * V
        if t in shots:
            save_png(SEQ(np.clip(V / 0.42, 0, 1)), shots[t])


# ---------------------------------------------------------------- CGLE kymograph
def cgle():
    N, Lx = 256, 160.0
    b_, c_ = 2.0, -1.6  # 1 + b c < 0: Benjamin-Feir unstable -> defect turbulence
    kx = 2 * np.pi * np.fft.fftfreq(N, Lx / N)
    dt = 0.05
    Lop = 1 - (1 + 1j * b_) * kx**2
    E = np.exp(Lop * dt)
    E2 = np.where(np.abs(Lop) > 1e-9, (E - 1) / Lop, dt)
    A = 1 + 0.01 * (rng.standard_normal(N) + 1j * rng.standard_normal(N))
    rows = []
    for step in range(int(320 / dt)):
        Ah = np.fft.fft(A)
        NL = np.fft.fft(-(1 + 1j * c_) * np.abs(A) ** 2 * A)
        A = np.fft.ifft(E * Ah + E2 * NL)
        if step * dt >= 120 and step % 8 == 0:
            rows.append(np.abs(A))
    a = np.array(rows)
    heat_svg(a, SEQ, 0, 1.3, 340, 250, (0, Lx), (0, 200), [0, 50, 100, 150], [0, 100, 200], "Space <tspan font-style='italic'>x</tspan>", "Time <tspan font-style='italic'>t</tspan>", "|<tspan font-style='italic'>A</tspan>|", [0, 0.5, 1], "plot-kymograph.svg")


# ---------------------------------------------------------------- logistic map
def bifurcation():
    W, H = 340, 250
    nr, ny = 900, 600
    r = np.linspace(2.8, 4.0, nr)
    x = np.full(nr, 0.4)
    for _ in range(800):
        x = r * x * (1 - x)
    hist = np.zeros((ny, nr))
    for _ in range(1200):
        x = r * x * (1 - x)
        hist[np.clip((x * (ny - 1)).astype(int), 0, ny - 1), np.arange(nr)] += 1
    d = np.log1p(hist) / np.log1p(hist.max())
    ink = 1 - np.clip(d * 1.7, 0, 1)
    rgb = np.stack([ink * 0.98 + (1 - ink) * 0.09, ink * 0.98 + (1 - ink) * 0.11, ink * 0.98 + (1 - ink) * 0.27], -1)[::-1]
    x0, y0, w, h = 48, 12, W - 60, H - 52
    b = f'<image x="{x0}" y="{y0}" width="{w}" height="{h}" preserveAspectRatio="none" href="data:image/png;base64,{png_b64(rgb)}"/>'
    f, X, Y = frame(x0, y0, w, h, (2.8, 4.0), (0, 1), [3.0, 3.2, 3.4, 3.6, 3.8, 4.0], [0, 0.5, 1], "Growth rate <tspan font-style='italic'>r</tspan>", "<tspan font-style='italic'>x</tspan><tspan dy='3' font-size='8'>∞</tspan>")
    b += f
    rinf = 3.5699456
    b += f'<path d="M{X(rinf):.1f} {y0} V{y0 + h}" stroke="{C2}" stroke-width="0.9" stroke-dasharray="3 3"/>' + text(X(rinf) - 3, y0 + h - 8, "<tspan font-style='italic'>r</tspan><tspan dy='3' font-size='8'>∞</tspan>", 10, "end", f'fill="{C2}"')
    write("plot-bifurcation.svg", svg(W, H, b))


# ---------------------------------------------------------------- Arnold tongues
def arnold():
    nO, nK = 560, 300
    Om = np.linspace(0, 1, nO)[None, :]
    K = np.linspace(0, 1, nK)[:, None]
    th = np.zeros((nK, nO))
    for _ in range(300):
        th = th + Om - K / (2 * np.pi) * np.sin(2 * np.pi * th)
    t0 = th.copy()
    n = 900
    for _ in range(n):
        th = th + Om - K / (2 * np.pi) * np.sin(2 * np.pi * th)
    rho = (th - t0) / n
    rgb = np.ones((nK, nO, 3)) * np.array([0.96, 0.96, 0.97])
    palette = {1: "#1f2f86", 2: "#d0346b", 3: "#2b8a6e", 4: "#e3a018", 5: "#7b3fa0", 6: "#5b7fd6"}
    for q in range(1, 7):
        for p in range(0, q + 1):
            if math.gcd(p, q) != 1:
                continue
            m = np.abs(rho - p / q) < 2e-4
            c = palette[q]
            rgb[m] = [int(c[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    rgb = rgb[::-1]
    W, H = 340, 230
    x0, y0, w, h = 48, 12, W - 62, H - 52
    b = f'<image x="{x0}" y="{y0}" width="{w}" height="{h}" preserveAspectRatio="none" href="data:image/png;base64,{png_b64(rgb)}"/>'
    f, X, Y = frame(x0, y0, w, h, (0, 1), (0, 1), [0, 0.25, 0.5, 0.75, 1], [0, 0.5, 1], "Bare frequency Ω", "Coupling <tspan font-style='italic'>K</tspan>")
    b += f
    for lab, om in [("0/1", 0.055), ("1/3", 1 / 3), ("1/2", 0.5), ("2/3", 2 / 3), ("1/1", 0.945)]:
        b += text(X(om), Y(0.9), lab, 9.5, extra='fill="#fff" font-weight="bold"' if lab in ("0/1", "1/1", "1/2") else 'font-weight="bold"')
    write("plot-arnold.svg", svg(W, H, b))


# ---------------------------------------------------------------- FitzHugh-Nagumo
def fhn():
    a, bb, eps, I = 0.7, 0.8, 0.08, 0.5
    fv = lambda v, w: v - v**3 / 3 - w + I
    fw = lambda v, w: eps * (v + a - bb * w)
    W, H = 300, 250
    f, X, Y = frame(48, 12, 236, 196, (-2.5, 2.5), (-1, 2.2), [-2, -1, 0, 1, 2], [-1, 0, 1, 2], "<tspan font-style='italic'>v</tspan>", "<tspan font-style='italic'>w</tspan>")
    b = f'<defs><clipPath id="fc"><rect x="48" y="12" width="236" height="196"/></clipPath><marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0 L6 3 L0 6 z" fill="#9aa0b3"/></marker></defs>' + f + '<g clip-path="url(#fc)">'
    for v in np.linspace(-2.3, 2.3, 14):
        for w in np.linspace(-0.85, 2.05, 11):
            dv, dw = fv(v, w), fw(v, w)
            sx, sy = dv * 236 / 5, -dw * 196 / 3.2
            n = math.hypot(sx, sy) + 1e-9
            L = 7
            b += f'<path d="M{X(v):.1f} {Y(w):.1f} l{sx / n * L:.1f} {sy / n * L:.1f}" stroke="#9aa0b3" stroke-width="0.8" marker-end="url(#ah)"/>'
    vs = np.linspace(-2.5, 2.5, 200)
    b += path([X(v) for v in vs], [Y(v - v**3 / 3 + I) for v in vs], C1, 1.6)
    b += path([X(v) for v in vs], [Y((v + a) / bb) for v in vs], C3, 1.6)

    def run(v, w, T, dt=0.02):
        out = [(v, w)]
        for _ in range(int(T / dt)):
            k1 = (fv(v, w), fw(v, w))
            k2 = (fv(v + dt / 2 * k1[0], w + dt / 2 * k1[1]), fw(v + dt / 2 * k1[0], w + dt / 2 * k1[1]))
            k3 = (fv(v + dt / 2 * k2[0], w + dt / 2 * k2[1]), fw(v + dt / 2 * k2[0], w + dt / 2 * k2[1]))
            k4 = (fv(v + dt * k3[0], w + dt * k3[1]), fw(v + dt * k3[0], w + dt * k3[1]))
            v += dt / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
            w += dt / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
            out.append((v, w))
        return out

    cyc = run(0, 0, 200)[-int(40 / 0.02) :]
    b += path([X(v) for v, _ in cyc], [Y(w) for _, w in cyc], C2, 2.2)
    for v0, w0 in [(-2.2, -0.6), (2.3, -0.85), (0.6, -0.9)]:
        tr = run(v0, w0, 12)
        b += path([X(v) for v, _ in tr], [Y(w) for _, w in tr], INK, 0.9, 'stroke-dasharray="2.5 2"')
        b += f'<circle cx="{X(v0):.1f}" cy="{Y(w0):.1f}" r="2.4" fill="{INK}"/>'
    b += "</g>"
    b += '<rect x="52" y="15" width="92" height="46" rx="3" fill="#fff" fill-opacity="0.92" stroke="#ccc" stroke-width="0.6"/>'
    b += f'<g {FONT} font-size="10"><path d="M58 22 h14" stroke="{C1}" stroke-width="1.6"/>' + text(76, 25.5, "<tspan font-style='italic'>v</tspan>-nullcline", 10, "start")
    b += f'<path d="M58 36 h14" stroke="{C3}" stroke-width="1.6"/>' + text(76, 39.5, "<tspan font-style='italic'>w</tspan>-nullcline", 10, "start")
    b += f'<path d="M58 50 h14" stroke="{C2}" stroke-width="2.2"/>' + text(76, 53.5, "limit cycle", 10, "start") + "</g>"
    write("plot-phase.svg", svg(W, H, b))


# ---------------------------------------------------------------- Kuramoto
def kuramoto():
    N, gam = 1500, 0.5
    q = (np.arange(N) + 0.5) / N
    om = gam * np.tan(np.pi * (q - 0.5))
    Ks = np.linspace(0.2, 3.0, 22)
    rs = []
    for K in Ks:
        th = rng.uniform(0, 2 * np.pi, N)
        dt, acc = 0.05, []
        for t in range(2400):
            z = np.exp(1j * th).mean()
            th += dt * (om + K * np.abs(z) * np.sin(np.angle(z) - th))
            if t > 1400:
                acc.append(abs(z))
        rs.append(np.mean(acc))
    W, H = 300, 240
    f, X, Y = frame(48, 12, 236, 186, (0, 3), (0, 1), [0, 1, 2, 3], [0, 0.5, 1], "Coupling <tspan font-style='italic'>K</tspan>", "Order parameter <tspan font-style='italic'>r</tspan>", box=False)
    b = f
    Kc = 2 * gam
    kk = np.linspace(Kc, 3, 200)
    b += path([X(0), X(Kc)] + [X(k) for k in kk], [Y(0), Y(0)] + [Y(math.sqrt(1 - Kc / k)) for k in kk], INK, 1.5)
    for K, r in zip(Ks, rs):
        b += f'<circle cx="{X(K):.1f}" cy="{Y(r):.1f}" r="3.2" fill="{C2}" fill-opacity="0.85"/>'
    b += text(X(Kc), Y(0) - 8, "<tspan font-style='italic'>K</tspan><tspan dy='3' font-size='8'>c</tspan>", 10.5)
    b += f'<g {FONT}><path d="M150 140 h14" stroke="{INK}" stroke-width="1.5"/>' + text(168, 143.5, "theory, <tspan font-style='italic'>N</tspan> → ∞", 10, "start")
    b += f'<circle cx="157" cy="156" r="3.2" fill="{C2}"/>' + text(168, 159.5, f"simulation, <tspan font-style='italic'>N</tspan> = {N}", 10, "start") + "</g>"
    write("plot-kuramoto.svg", svg(W, H, b))


# ---------------------------------------------------------------- avalanches
def avalanches():
    def sizes(sig, n, cap=200000):
        out = np.empty(n, int)
        for i in range(n):
            a, s = 1, 1
            while a and s < cap:
                a = rng.poisson(sig * a)
                s += a
            out[i] = s
        return out

    W, H = 300, 250
    f, X, Y = frame(54, 12, 230, 190, (1, 1e4), (1e-8, 1), [1, 10, 100, 1000, 1e4], [1e-8, 1e-6, 1e-4, 1e-2, 1], "Avalanche size <tspan font-style='italic'>s</tspan>", "<tspan font-style='italic'>P</tspan>(<tspan font-style='italic'>s</tspan>)", xlog=True, ylog=True)
    b = f
    edges = np.unique(np.logspace(0, 4.3, 28).astype(int))
    for sig, c, lab in [(1.0, C2, "σ = 1 (critical)"), (0.9, C1, "σ = 0.9"), (0.75, C3, "σ = 0.75")]:
        s = sizes(sig, 60000)
        hcount, _ = np.histogram(s, edges)
        p = hcount / np.diff(edges) / len(s)
        mid = np.sqrt(edges[:-1] * edges[1:])
        for m, v in zip(mid, p):
            if v > 0 and m <= 1e4:
                b += f'<circle cx="{X(m):.1f}" cy="{Y(v):.1f}" r="2.8" fill="{c}" fill-opacity="0.9"/>'
    ss = np.logspace(0, 4, 20)
    b += path([X(v) for v in ss], [Y(0.4 * v**-1.5) for v in ss], INK, 1.1, 'stroke-dasharray="4 3"')
    b += text(X(300), Y(0.4 * 300**-1.5) - 10, "∝ <tspan font-style='italic'>s</tspan><tspan dy='-5' font-size='8'>−3/2</tspan>", 11, "start")
    y = 28
    b += f"<g {FONT}>"
    for c, lab in [(C2, "σ = 1"), (C1, "σ = 0.9"), (C3, "σ = 0.75")]:
        b += f'<circle cx="212" cy="{y}" r="2.8" fill="{c}"/>' + text(220, y + 3.5, lab, 10, "start")
        y += 14
    b += "</g>"
    write("plot-avalanche.svg", svg(W, H, b))


# ---------------------------------------------------------------- raster + rate
def raster():
    W, H = 340, 260
    T, NE, NI = 500.0, 64, 16
    t = np.arange(0, T, 0.5)
    drive = 9 + 14 * (t > 150) + 13 * np.sin(2 * np.pi * 0.04 * t) * (t > 150)
    x0, y0, w = 44, 14, 280
    hr = 150
    b = ""
    X = lambda v: x0 + v / T * w
    allsp = []
    for n in range(NE + NI):
        rate_hz = drive * (1.8 if n >= NE else 1)
        sp = t[rng.random(t.size) < rate_hz * 0.0005]  # 0.5 ms bins
        allsp += list(sp)
        yy = y0 + n / (NE + NI) * hr
        c = C2 if n >= NE else C1
        b += f'<path d="{"".join(f"M{X(s):.1f} {yy:.1f}v1.5" for s in sp)}" stroke="{c}" stroke-width="1.1"/>'
    b += text(x0 - 6, y0 + hr * 0.4, "E", 10, "end", f'fill="{C1}" font-weight="bold"') + text(x0 - 6, y0 + hr * 0.9, "I", 10, "end", f'fill="{C2}" font-weight="bold"')
    b += f'<text transform="translate({x0 - 22} {y0 + hr / 2}) rotate(-90)" font-size="11" text-anchor="middle" {FONT}>Neuron</text>'
    b += f'<rect x="{X(150):.1f}" y="{y0 - 6}" width="{X(500) - X(150):.1f}" height="3" fill="{C4}"/>' + text(X(150) - 4, y0 - 2, "stimulus", 9, "end", f'fill="{C4}"')
    yr0, hrate = y0 + hr + 10, 56
    hist, e = np.histogram(allsp, np.arange(0, T + 5, 5))
    rate = hist / (NE + NI) / 0.005
    rmax = 60
    pts = "".join(f"L{X(e[i]):.1f} {yr0 + hrate - min(rate[i], rmax) / rmax * hrate:.1f}L{X(e[i + 1]):.1f} {yr0 + hrate - min(rate[i], rmax) / rmax * hrate:.1f}" for i in range(len(rate)))
    b += f'<path d="M{X(0)} {yr0 + hrate}{pts}L{X(T)} {yr0 + hrate}Z" fill="{C1}" fill-opacity="0.22" stroke="{C1}" stroke-width="1"/>'
    b += f'<g stroke="{INK}" stroke-width="0.9" fill="none"><path d="M{x0} {yr0} V{yr0 + hrate} H{x0 + w}"/>'
    for v in [0, 100, 200, 300, 400, 500]:
        b += f'<path d="M{X(v):.1f} {yr0 + hrate} v4"/>'
    b += f'<path d="M{x0} {yr0} h-4 M{x0} {yr0 + hrate} h-4"/></g>'
    for v in [0, 100, 200, 300, 400, 500]:
        b += text(X(v), yr0 + hrate + 14, str(v), 10)
    b += text(x0 - 6, yr0 + 4, str(rmax), 10, "end") + text(x0 - 6, yr0 + hrate + 3, "0", 10, "end")
    b += f'<text transform="translate({x0 - 22} {yr0 + hrate / 2}) rotate(-90)" font-size="10.5" text-anchor="middle" {FONT}>Rate (Hz)</text>'
    b += text(x0 + w / 2, yr0 + hrate + 30, "Time (ms)", 11)
    write("plot-raster.svg", svg(W, H, b))


# ---------------------------------------------------------------- RNN trajectories (PCA)
def trajectories():
    """Population activity = decaying rotations in random planes of an N-dim space
    (the linearised dynamics of a recurrent network), seen through PCA."""
    N = 200
    Q, _ = np.linalg.qr(rng.standard_normal((N, 6)))
    freqs, decay = [0.55, 1.05, 1.6], [0.12, 0.22, 0.35]
    t = np.linspace(0, 9, 400)
    conds = []
    for c in range(4):
        z = []
        for k in range(3):
            a, ph = rng.uniform(0.6, 1.4) / (k + 1), rng.uniform(0, 2 * np.pi)
            e = a * np.exp(-decay[k] * t)
            z += [e * np.cos(freqs[k] * t + ph), e * np.sin(freqs[k] * t + ph)]
        conds.append(np.array(z).T @ Q.T + 0.004 * rng.standard_normal((t.size, N)))
    allx = np.concatenate(conds)
    mu = allx.mean(0)
    _, _, Vt = np.linalg.svd(allx - mu, full_matrices=False)
    W, H = 300, 250
    cols = [C1, C2, C3, C4]
    P = [(c - mu) @ Vt[:2].T for c in conds]
    lo = np.min([p.min(0) for p in P], 0)
    hi = np.max([p.max(0) for p in P], 0)
    pad = (hi - lo) * 0.08
    lo, hi = lo - pad, hi + pad
    X = lambda v: 40 + (v - lo[0]) / (hi[0] - lo[0]) * 240
    Y = lambda v: 222 - (v - lo[1]) / (hi[1] - lo[1]) * 205
    b = f'<defs><marker id="ta" viewBox="0 0 6 6" refX="3" refY="3" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L6 3 L0 6 z" fill="{INK}"/></marker></defs>'
    for p, c in zip(P, cols):
        b += path([X(v) for v in p[:, 0]], [Y(v) for v in p[:, 1]], c, 1.8)
        b += f'<circle cx="{X(p[0, 0]):.1f}" cy="{Y(p[0, 1]):.1f}" r="3.5" fill="{c}" stroke="#fff" stroke-width="1"/>'
    b += f'<path d="M24 236 h38" stroke="{INK}" stroke-width="1" marker-end="url(#ta)"/><path d="M24 236 v-38" stroke="{INK}" stroke-width="1" marker-end="url(#ta)"/>'
    b += text(68, 239.5, "PC1", 10, "start") + f'<text transform="translate(20 192) rotate(-90)" font-size="10" text-anchor="start" {FONT}>PC2</text>'
    b += f"<g {FONT}>" + "".join(f'<path d="M226 {20 + i * 14} h12" stroke="{c}" stroke-width="1.8"/>' + text(242, 23.5 + i * 14, f"cond. {i + 1}", 10, "start") for i, c in enumerate(cols)) + "</g>"
    write("plot-trajectories.svg", svg(W, H, b))


# ---------------------------------------------------------------- E/I schematic
def schematic():
    W, H = 300, 220
    b = f"""<defs>
<marker id="ex" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="{INK}"/></marker>
<marker id="in" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6"><circle cx="4" cy="4" r="3.4" fill="{INK}"/></marker>
</defs>"""
    E, I = (105, 120), (215, 120)
    b += f'<path d="M48 120 H{E[0] - 36}" stroke="{C4}" stroke-width="2.2" marker-end="url(#ex)"/>' + text(30, 92, "External", 10.5) + text(30, 106, "input", 10.5)
    b += f'<path d="M30 112 V128" stroke="none"/>'
    b += f'<path d="M48 120 C 60 120 60 190 {I[0] - 26} 175" fill="none" stroke="{C4}" stroke-width="2.2" marker-end="url(#ex)"/>'
    b += f'<path d="M{E[0] + 33} 106 C 150 86 170 86 {I[0] - 33} 106" fill="none" stroke="{INK}" stroke-width="1.6" marker-end="url(#ex)"/>'
    b += f'<path d="M{I[0] - 33} 134 C 170 154 150 154 {E[0] + 36} 134" fill="none" stroke="{INK}" stroke-width="1.6" marker-end="url(#in)"/>'
    b += f'<path d="M{E[0] - 18} {E[1] - 28} C {E[0] - 40} 40 {E[0] + 40} 40 {E[0] + 16} {E[1] - 30}" fill="none" stroke="{INK}" stroke-width="1.6" marker-end="url(#ex)"/>'
    b += f'<path d="M{I[0] - 18} {I[1] - 28} C {I[0] - 40} 40 {I[0] + 40} 40 {I[0] + 16} {I[1] - 30}" fill="none" stroke="{INK}" stroke-width="1.6" marker-end="url(#in)"/>'
    for (cx, cy), lab, c in [(E, "E", C1), (I, "I", C2)]:
        b += f'<circle cx="{cx}" cy="{cy}" r="32" fill="{c}" fill-opacity="0.14" stroke="{c}" stroke-width="2"/>'
        for k in range(7):
            a = k / 7 * 2 * math.pi
            b += f'<circle cx="{cx + 22 * math.cos(a):.1f}" cy="{cy + 22 * math.sin(a):.1f}" r="3.4" fill="{c}"/>'
        b += text(cx, cy + 6, lab, 17, extra=f'font-weight="bold" fill="{c}"')
    b += text(E[0], 32, "<tspan font-style='italic'>J</tspan><tspan dy='3' font-size='8'>EE</tspan>", 10.5) + text(I[0], 32, "<tspan font-style='italic'>J</tspan><tspan dy='3' font-size='8'>II</tspan>", 10.5)
    b += text(160, 82, "<tspan font-style='italic'>J</tspan><tspan dy='3' font-size='8'>IE</tspan>", 10.5) + text(160, 167, "<tspan font-style='italic'>J</tspan><tspan dy='3' font-size='8'>EI</tspan>", 10.5)
    b += f'<path d="M248 120 H285" stroke="{INK}" stroke-width="1.2" stroke-dasharray="3 2" marker-end="url(#ex)"/>' + text(268, 108, "readout", 9.5)
    b += f'<g {FONT} font-size="9.5"><path d="M18 200 h20" stroke="{INK}" stroke-width="1.6" marker-end="url(#ex)"/>' + text(44, 203.5, "excitatory", 9.5, "start")
    b += f'<path d="M120 200 h20" stroke="{INK}" stroke-width="1.6" marker-end="url(#in)"/>' + text(146, 203.5, "inhibitory", 9.5, "start") + "</g>"
    write("schematic-ei.svg", svg(W, H, b))


if __name__ == "__main__":
    for fn in [ising, gray_scott, cgle, bifurcation, arnold, fhn, kuramoto, avalanches, raster, trajectories, schematic]:
        fn()

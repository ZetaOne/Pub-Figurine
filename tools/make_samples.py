"""Generate the synthetic example images used by the start-page templates.

Everything is procedurally generated (no real data, no third-party images), so
the outputs are free to ship under the project licence. Needs numpy + Pillow.

    python tools/make_samples.py web/public/samples
"""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "web/public/samples")
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)


def blur(a, s):
    """Gaussian blur via FFT (periodic edges are fine for these textures)."""
    if s <= 0:
        return a
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    k = np.exp(-2 * (math.pi * s) ** 2 * (fx**2 + fy**2))
    return np.fft.irfft2(np.fft.rfft2(a) * k, s=a.shape)


def norm(a, lo=None, hi=None):
    lo = np.percentile(a, 0.5) if lo is None else lo
    hi = np.percentile(a, 99.7) if hi is None else hi
    return np.clip((a - lo) / (hi - lo + 1e-9), 0, 1)


def noise_field(h, w, s, octaves=4):
    out = np.zeros((h, w))
    amp = 1.0
    for o in range(octaves):
        out += amp * blur(rng.standard_normal((h, w)), s / (2**o))
        amp *= 0.5
    return out / out.std()


def save_rgb(a, name, quality=None):
    img = Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8))
    p = OUT / name
    if name.endswith(".jpg"):
        img.save(p, quality=quality or 88, optimize=True)
    else:
        img.save(p, optimize=True)
    print(p, img.size, p.stat().st_size // 1024, "KB")


# ---------------- fluorescence: nuclei, actin, mitochondria ----------------
def fluorescence(N=640, cells=13):
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    dapi = np.zeros((N, N))
    actin = np.zeros((N, N))
    mito = np.zeros((N, N))
    placed = []
    for _ in range(cells * 20):
        if len(placed) >= cells:
            break
        cx, cy = rng.uniform(40, N - 40, 2)
        R = rng.uniform(55, 85)
        if any(math.hypot(cx - px, cy - py) < (R + pr) * 0.82 for px, py, pr in placed):
            continue
        placed.append((cx, cy, R))
    for cx, cy, R in placed:
        th = np.arctan2(yy - cy, xx - cx)
        rr = np.hypot(yy - cy, xx - cx)
        shape = np.ones_like(th)
        for k in range(2, 6):
            shape += rng.uniform(0.03, 0.14) / (k - 1) * np.cos(k * th + rng.uniform(0, 6.28))
        edge = R * shape
        cell = 1 / (1 + np.exp((rr - edge) / 2.0))
        # actin: cortex + stress fibres
        cortex = np.exp(-((rr - edge * 0.95) ** 2) / (2 * 2.2**2)) * cell
        cortex *= 0.55 + 0.45 * np.clip(1 + 0.6 * noise_field(N, N, 6), 0, 2) / 2
        fibres = np.zeros_like(rr)
        for fam in range(2):
            ang = rng.uniform(0, math.pi)
            u = (xx - cx) * math.cos(ang) + (yy - cy) * math.sin(ang)
            v = -(xx - cx) * math.sin(ang) + (yy - cy) * math.cos(ang)
            for off in rng.uniform(-R * 0.75, R * 0.75, rng.integers(3, 8)):
                bend = rng.normal(0, 0.0025) * u**2
                seg = np.exp(-((u - rng.uniform(-R * 0.3, R * 0.3)) ** 2) / (2 * (R * rng.uniform(0.3, 0.7)) ** 2))
                fibres += rng.uniform(0.25, 1) * seg * np.exp(-((v - off - bend) ** 2) / (2 * 1.1**2))
        fibres *= cell
        actin += 0.6 * cortex + 0.5 * fibres + 0.12 * cell * (1 + 0.5 * noise_field(N, N, 2.5))
        # nucleus: offset ellipse with chromatin texture
        nx, ny = cx + rng.uniform(-0.15, 0.15) * R, cy + rng.uniform(-0.15, 0.15) * R
        a, b, rot = R * rng.uniform(0.34, 0.42), R * rng.uniform(0.27, 0.34), rng.uniform(0, math.pi)
        X = (xx - nx) * math.cos(rot) + (yy - ny) * math.sin(rot)
        Y = -(xx - nx) * math.sin(rot) + (yy - ny) * math.cos(rot)
        d = (X / a) ** 2 + (Y / b) ** 2
        nuc = 1 / (1 + np.exp(np.clip((d - 1) * 14, -50, 50)))
        dapi += nuc * (0.75 + 0.25 * d)  # brighter rim
        # mitochondria: short tubules, perinuclear
        n_m = int(R * 2.4)
        img = Image.new("L", (N, N))
        dr = ImageDraw.Draw(img)
        for _ in range(n_m):
            t = rng.uniform(0, 6.28)
            rad = rng.uniform(0.38, 0.95) ** 1.6 * R
            px, py = nx + rad * math.cos(t), ny + rad * math.sin(t)
            L = rng.uniform(3, 11)
            phi = t + math.pi / 2 + rng.normal(0, 0.6)
            dr.line([(px, py), (px + L * math.cos(phi), py + L * math.sin(phi))], fill=int(rng.uniform(140, 255)), width=2)
        m = np.asarray(img, float) / 255 * cell * (1 - nuc)
        mito += m
    dapi = blur(dapi, 1.2) * (1 + 0.25 * noise_field(N, N, 2.5))
    actin = blur(actin, 1.1)
    mito = blur(mito, 0.9)

    def finish(a, bg=0.035, gain=1.0):
        a = norm(a) * gain + bg
        a = rng.poisson(a * 220) / 220 + rng.normal(0, 0.012, a.shape)
        return np.clip(a, 0, 1)

    dapi, actin, mito = finish(dapi, gain=0.95), finish(actin), finish(mito, gain=1.05)
    blue = np.array([0.25, 0.45, 1.0])
    green = np.array([0.15, 1.0, 0.3])
    mag = np.array([1.0, 0.15, 0.85])
    col = lambda a, c: a[..., None] * c
    save_rgb(col(dapi, blue), "fluo-dapi.jpg")
    save_rgb(col(actin, green), "fluo-actin.jpg")
    save_rgb(col(mito, mag), "fluo-mito.jpg")
    save_rgb(np.clip(col(dapi, blue) + col(actin, green) + col(mito, mag), 0, 1), "fluo-merge.jpg")


# ---------------- H&E histology ----------------
def histology(W=720, H=540):
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    # glands: lumens with nuclei along the rim
    eos = 0.55 + 0.25 * noise_field(H, W, 6) + 0.12 * noise_field(H, W, 1.5)
    hema = np.zeros((H, W))
    lumen = np.zeros((H, W))
    nimg = Image.new("L", (W, H))
    dr = ImageDraw.Draw(nimg)
    glands = []
    for _ in range(60):
        cx, cy, r = rng.uniform(0, W), rng.uniform(0, H), rng.uniform(35, 75)
        if any(math.hypot(cx - gx, cy - gy) < r + gr + 25 for gx, gy, gr in glands):
            continue
        glands.append((cx, cy, r))
        th = np.arctan2(yy - cy, xx - cx)
        shape = 1 + 0.18 * np.cos(2 * th + rng.uniform(0, 6)) + 0.08 * np.cos(3 * th + rng.uniform(0, 6))
        rr = np.hypot(xx - cx, yy - cy) / (r * shape)
        lumen = np.maximum(lumen, 1 / (1 + np.exp((rr - 0.62) * 30)))
        hema += 0.35 * np.exp(-((rr - 0.85) ** 2) / 0.012)
        for k in range(int(r * 0.9)):
            t = rng.uniform(0, 6.28)
            s = 1 + 0.18 * math.cos(2 * t) + 0.08 * math.cos(3 * t)
            rad = r * s * rng.uniform(0.7, 0.86)
            px, py = cx + rad * math.cos(t), cy + rad * math.sin(t)
            a, b = rng.uniform(3, 4.5), rng.uniform(5.5, 8)
            ang = t
            pts = [(px + a * math.cos(q) * math.cos(ang) - b * math.sin(q) * math.sin(ang), py + a * math.cos(q) * math.sin(ang) + b * math.sin(q) * math.cos(ang)) for q in np.linspace(0, 6.28, 14)]
            dr.polygon(pts, fill=int(rng.uniform(170, 255)))
    # stromal nuclei scattered, elongated
    for _ in range(900):
        px, py = rng.uniform(0, W), rng.uniform(0, H)
        if any(math.hypot(px - gx, py - gy) < gr * 1.05 for gx, gy, gr in glands):
            continue
        ang, a, b = rng.uniform(0, 6.28), rng.uniform(1.8, 3), rng.uniform(4, 9)
        pts = [(px + a * math.cos(q) * math.cos(ang) - b * math.sin(q) * math.sin(ang), py + a * math.cos(q) * math.sin(ang) + b * math.sin(q) * math.cos(ang)) for q in np.linspace(0, 6.28, 12)]
        dr.polygon(pts, fill=int(rng.uniform(120, 230)))
    nuc = blur(np.asarray(nimg, float) / 255, 0.9) * (0.8 + 0.3 * noise_field(H, W, 1))
    hema = hema + 1.6 * nuc
    eos = eos * (1 - lumen) * (1 - 0.6 * np.clip(nuc, 0, 1))
    hema = hema * (1 - lumen)
    # Beer–Lambert with Ruifrok H&E vectors
    Hv = np.array([0.65, 0.70, 0.29])
    Ev = np.array([0.07, 0.99, 0.11])
    od = hema[..., None] * Hv * 1.25 + np.clip(eos, 0, None)[..., None] * Ev * 0.75 + 0.03
    rgb = np.exp(-od)
    rgb = rgb * np.array([0.98, 0.96, 0.99]) + rng.normal(0, 0.008, rgb.shape)
    save_rgb(np.clip(rgb, 0, 1), "histology-he.jpg")


# ---------------- western blot ----------------
def western(W=720, H=300, lanes=8):
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    sig = np.zeros((H, W))
    lane_w = W / (lanes + 0.6)
    rows = [(70, 1.0, [1, 1.05, 0.95, 0.35, 0.28, 0.32, 0.85, 0.9]), (215, 0.8, [1, 0.97, 1.02, 0.99, 1.03, 0.96, 1.0, 0.98])]
    for y0, base, lv in rows:
        for i in range(lanes):
            cx = lane_w * (i + 0.8)
            amp = base * lv[i] * rng.uniform(0.9, 1.1)
            smile = 0.0009 * (xx - cx) ** 2
            prof_x = 1 / (1 + np.exp((np.abs(xx - cx) - lane_w * 0.36) / 2.5))
            prof_y = np.exp(-((yy - y0 - smile + rng.uniform(-1, 1)) ** 2) / (2 * (5.5 + 2 * amp) ** 2))
            sig += amp * prof_x * prof_y
            sig += 0.08 * amp * prof_x * np.exp(-((yy - y0 - 18) ** 2) / 200)  # faint smear
    sig = blur(sig, 1.2)
    bg = 0.08 + 0.03 * noise_field(H, W, 30) + 0.02 * (xx / W)
    film = 1 - np.clip(1 - np.exp(-2.2 * sig), 0, 1)  # darkening, saturating
    g = np.clip((film - bg) + rng.normal(0, 0.012, (H, W)), 0, 1)
    for _ in range(40):  # dust specks
        x, y = rng.integers(0, W), rng.integers(0, H)
        g[max(0, y - 1) : y + 1, max(0, x - 1) : x + 1] *= 0.7
    save_rgb(np.repeat(g[..., None], 3, axis=2), "western.png")


# ---------------- TEM (electron micrograph) ----------------
def tem(N=600):
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    img = 0.62 + 0.05 * noise_field(N, N, 12) + 0.04 * noise_field(N, N, 1.2)
    lay = Image.new("L", (N, N), 0)
    dr = ImageDraw.Draw(lay)
    mitos = []
    for _ in range(200):
        if len(mitos) >= 11:
            break
        cx, cy = rng.uniform(60, N - 60, 2)
        a, b, ang = rng.uniform(40, 80), rng.uniform(22, 36), rng.uniform(0, math.pi)
        if any(math.hypot(cx - mx, cy - my) < a + ma + 6 for mx, my, ma in mitos):
            continue
        mitos.append((cx, cy, a))
        X = (xx - cx) * math.cos(ang) + (yy - cy) * math.sin(ang)
        Y = -(xx - cx) * math.sin(ang) + (yy - cy) * math.cos(ang)
        d = np.sqrt((X / a) ** 2 + (Y / b) ** 2)
        inside = d < 1
        img = np.where(inside, img - 0.18, img)
        img -= 0.32 * np.exp(-((d - 1) ** 2) / 0.0012)  # double membrane
        img -= 0.22 * np.exp(-((d - 0.955) ** 2) / 0.0008)
        for k in range(int(a / 9)):
            t = (k + 0.5) / int(a / 9) * 2 - 1
            px = cx + t * a * 0.85 * math.cos(ang)
            py = cy + t * a * 0.85 * math.sin(ang)
            L = b * math.sqrt(max(0, 1 - t * t)) * 0.8
            q = ang + math.pi / 2 + rng.normal(0, 0.15)
            dr.line([(px - L * math.cos(q), py - L * math.sin(q)), (px + L * math.cos(q), py + L * math.sin(q))], fill=200, width=3)
    for _ in range(45):  # vesicles
        cx, cy, r = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(4, 11)
        d = np.hypot(xx - cx, yy - cy) / r
        img -= 0.25 * np.exp(-((d - 1) ** 2) / 0.02)
    cr = blur(np.asarray(lay, float) / 255, 1.0)
    img -= 0.3 * cr
    img = blur(img, 0.8) + rng.normal(0, 0.035, img.shape)
    g = norm(img, 0.12, 0.85)
    save_rgb(np.repeat(g[..., None], 3, axis=2), "tem.jpg")


# ---------------- neuron (dendrites + spines) ----------------
def neuron(N=720):
    lay = Image.new("L", (N, N), 0)
    dr = ImageDraw.Draw(lay)
    sx, sy = N * 0.42, N * 0.55

    def branch(x, y, ang, width, length, depth):
        for _ in range(int(length)):
            ang += rng.normal(0, 0.06)
            nx, ny = x + 2 * math.cos(ang), y + 2 * math.sin(ang)
            dr.line([(x, y), (nx, ny)], fill=255, width=max(1, int(round(width))))
            if width < 3.2 and rng.random() < 0.18:  # spine
                q = ang + rng.choice([-1, 1]) * rng.uniform(1.2, 1.9)
                L = rng.uniform(3, 7)
                ex, ey = nx + L * math.cos(q), ny + L * math.sin(q)
                dr.line([(nx, ny), (ex, ey)], fill=170, width=1)
                r = rng.uniform(1.2, 2.2)
                dr.ellipse([ex - r, ey - r, ex + r, ey + r], fill=230)
            x, y = nx, ny
            width = max(1.0, width * 0.996)
            if not (0 <= x < N and 0 <= y < N):
                return
        if depth < 4:
            for s in (-1, 1):
                branch(x, y, ang + s * rng.uniform(0.3, 0.7), width * 0.72, length * rng.uniform(0.55, 0.85), depth + 1)

    for k in range(6):
        branch(sx, sy, k * 6.28 / 6 + rng.uniform(-0.3, 0.3), 6.5, rng.uniform(70, 120), 0)
    dr.ellipse([sx - 22, sy - 18, sx + 22, sy + 18], fill=255)
    a = blur(np.asarray(lay, float) / 255, 1.4)
    a = blur(a, 0.6) + 0.04 + 0.03 * noise_field(N, N, 20)
    a = rng.poisson(np.clip(a, 0, None) * 160) / 160 + rng.normal(0, 0.01, a.shape)
    a = norm(a, 0.02, 0.9) ** 0.8
    fire = np.stack([np.clip(a * 1.9, 0, 1) * 0.25, np.clip(a * 1.3, 0, 1), np.clip(a * 1.6 - 0.15, 0, 1) * 0.55], axis=-1)
    save_rgb(fire, "neuron.jpg")


# ---------------- vector plots (hand-written SVG) ----------------
FONT = 'font-family="Arimo, Arial, sans-serif"'


def axes(x0, y0, w, h, xlab, ylab, yticks, ymax, xticks=None):
    s = f'<g stroke="#111" stroke-width="1" fill="none"><path d="M{x0} {y0} V{y0 + h} H{x0 + w}"/>'
    for v in yticks:
        y = y0 + h - v / ymax * h
        s += f'<path d="M{x0 - 4} {y:.1f} H{x0}"/>'
    s += "</g>"
    for v in yticks:
        y = y0 + h - v / ymax * h
        s += f'<text x="{x0 - 7}" y="{y + 3.5:.1f}" font-size="10" text-anchor="end" {FONT}>{v:g}</text>'
    s += f'<text transform="translate({x0 - 34} {y0 + h / 2}) rotate(-90)" font-size="11" text-anchor="middle" {FONT}>{ylab}</text>'
    s += f'<text x="{x0 + w / 2}" y="{y0 + h + 34}" font-size="11" text-anchor="middle" {FONT}>{xlab}</text>'
    return s


def svg(w, h, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'


def bar_points():
    W, H = 300, 240
    x0, y0, w, h = 56, 18, 226, 176
    groups = [("Ctrl", 1.0, "#9aa3b5"), ("KO", 2.3, "#d0346b"), ("Rescue", 1.35, "#2b4fc7")]
    b = axes(x0, y0, w, h, "", "Ca<tspan dy='-4' font-size='8'>2+</tspan><tspan dy='4'> response (a.u.)</tspan>", [0, 1, 2, 3], 3)
    bw = 44
    for i, (name, m, c) in enumerate(groups):
        cx = x0 + 40 + i * 72
        vals = rng.normal(m, 0.22 * m, 8)
        top = y0 + h - m / 3 * h
        b += f'<rect x="{cx - bw / 2}" y="{top:.1f}" width="{bw}" height="{y0 + h - top:.1f}" fill="{c}" fill-opacity="0.28" stroke="{c}" stroke-width="1.2"/>'
        sem = vals.std() / math.sqrt(len(vals)) / 3 * h
        b += f'<path d="M{cx} {top - sem:.1f} V{top + sem:.1f} M{cx - 7} {top - sem:.1f} H{cx + 7}" stroke="#111" stroke-width="1"/>'
        for v in vals:
            b += f'<circle cx="{cx + rng.uniform(-13, 13):.1f}" cy="{y0 + h - v / 3 * h:.1f}" r="2.6" fill="{c}" stroke="#fff" stroke-width="0.6"/>'
        b += f'<text x="{cx}" y="{y0 + h + 15}" font-size="11" text-anchor="middle" {FONT}>{name}</text>'
    b += f'<path d="M{x0 + 40} 22 H{x0 + 112}" stroke="#111" stroke-width="1"/><text x="{x0 + 76}" y="18" font-size="11" text-anchor="middle" {FONT}>***</text>'
    return svg(W, H, b)


def timecourse():
    W, H = 320, 240
    x0, y0, w, h = 56, 22, 246, 170
    b = axes(x0, y0, w, h, "Time (s)", "ΔF/F<tspan dy='3' font-size='8'>0</tspan>", [0, 0.5, 1, 1.5], 1.5)
    for v in [0, 20, 40, 60]:
        x = x0 + v / 60 * w
        b += f'<path d="M{x:.1f} {y0 + h} v4" stroke="#111"/><text x="{x:.1f}" y="{y0 + h + 16}" font-size="10" text-anchor="middle" {FONT}>{v}</text>'
    b += f'<rect x="{x0 + 10 / 60 * w:.1f}" y="{y0}" width="{2 / 60 * w:.1f}" height="{h}" fill="#f59e0b" fill-opacity="0.25"/>'
    for c, amp, tau, lab in [("#9aa3b5", 0.55, 9, "Ctrl"), ("#d0346b", 1.25, 14, "KO")]:
        t = np.linspace(0, 60, 240)
        mean = np.where(t > 10, amp * (1 - np.exp(-(t - 10) / 1.5)) * np.exp(-(t - 10) / tau), 0)
        sd = 0.06 + 0.12 * mean
        X = x0 + t / 60 * w
        up = y0 + h - (mean + sd) / 1.5 * h
        lo = y0 + h - (mean - sd) / 1.5 * h
        b += '<path d="M' + " L".join(f"{x:.1f} {y:.1f}" for x, y in zip(X, up)) + " L" + " L".join(f"{x:.1f} {y:.1f}" for x, y in zip(X[::-1], lo[::-1])) + f' Z" fill="{c}" fill-opacity="0.18"/>'
        b += '<path d="M' + " L".join(f"{x:.1f} {y0 + h - m / 1.5 * h:.1f}" for x, m in zip(X, mean)) + f'" fill="none" stroke="{c}" stroke-width="1.8"/>'
    b += f'<g {FONT} font-size="10"><rect x="{x0 + 160}" y="{y0 + 4}" width="10" height="3" fill="#9aa3b5"/><text x="{x0 + 175}" y="{y0 + 9}">Ctrl</text><rect x="{x0 + 160}" y="{y0 + 18}" width="10" height="3" fill="#d0346b"/><text x="{x0 + 175}" y="{y0 + 23}">KO</text></g>'
    return svg(W, H, b)


def dose_response():
    W, H = 300, 240
    x0, y0, w, h = 56, 18, 226, 176
    b = axes(x0, y0, w, h, "[Drug] (nM)", "Viability (%)", [0, 25, 50, 75, 100], 100)
    for k, v in enumerate([0.1, 1, 10, 100, 1000]):
        x = x0 + k / 4 * w
        b += f'<path d="M{x:.1f} {y0 + h} v4" stroke="#111"/><text x="{x:.1f}" y="{y0 + h + 16}" font-size="10" text-anchor="middle" {FONT}>10<tspan dy="-4" font-size="7">{int(round(math.log10(v)))}</tspan></text>'
    for c, ec50 in [("#2b4fc7", 8), ("#d0346b", 60)]:
        xs = np.linspace(-1, 3, 120)
        f = lambda lx: 100 / (1 + (10**lx / ec50) ** 1.2)
        b += '<path d="M' + " L".join(f"{x0 + (lx + 1) / 4 * w:.1f} {y0 + h - f(lx) / 100 * h:.1f}" for lx in xs) + f'" fill="none" stroke="{c}" stroke-width="1.8"/>'
        for lx in np.linspace(-1, 3, 9):
            v = f(lx) + rng.normal(0, 4)
            b += f'<circle cx="{x0 + (lx + 1) / 4 * w:.1f}" cy="{y0 + h - v / 100 * h:.1f}" r="3" fill="#fff" stroke="{c}" stroke-width="1.4"/>'
    return svg(W, H, b)


def scatter():
    W, H = 280, 260
    x0, y0, w, h = 56, 18, 206, 196
    b = axes(x0, y0, w, h, "UMAP 1", "UMAP 2", [], 1)
    cols = ["#2b4fc7", "#d0346b", "#0f9d76", "#f59e0b", "#8c2f8f"]
    for c in cols:
        cx, cy = rng.uniform(0.2, 0.8, 2)
        for p in rng.normal(0, 0.06, (70, 2)) + (cx, cy):
            if 0.02 < p[0] < 0.98 and 0.02 < p[1] < 0.98:
                b += f'<circle cx="{x0 + p[0] * w:.1f}" cy="{y0 + h - p[1] * h:.1f}" r="1.9" fill="{c}" fill-opacity="0.75"/>'
    return svg(W, H, b)



if __name__ == "__main__":
    fluorescence()
    histology()
    western()
    tem()
    neuron()
    for name, f in [("plot-bars.svg", bar_points), ("plot-timecourse.svg", timecourse), ("plot-dose.svg", dose_response), ("plot-umap.svg", scatter)]:
        (OUT / name).write_text(f())
        print(OUT / name)

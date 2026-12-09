"""Quantum-mechanics example images for the start-page templates, computed
from closed-form results or small simulations (hbar = m = a0 = 1).

    python tools/make_samples_quantum.py web/public/samples
"""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from make_samples_physics import (  # noqa: E402
    C1,
    C2,
    C3,
    C4,
    DIV,
    FONT,
    INK,
    SEQ,
    colorbar,
    frame,
    heat_svg,
    path,
    png_b64,
    save_png,
    svg,
    text,
    write,
)

rng = np.random.default_rng(5)
I = lambda s: f"<tspan font-style='italic'>{s}</tspan>"  # noqa: E731
SUB = lambda s: f"<tspan dy='3' font-size='8'>{s}</tspan><tspan dy='-3'> </tspan>"  # noqa: E731


def hermite_fns(n_max, x):
    """Normalised oscillator eigenfunctions psi_0..psi_n on x (stable recursion)."""
    out = [np.pi**-0.25 * np.exp(-(x**2) / 2)]
    out.append(math.sqrt(2) * x * out[0])
    for n in range(2, n_max + 1):
        out.append(math.sqrt(2 / n) * x * out[n - 1] - math.sqrt((n - 1) / n) * out[n - 2])
    return out


def qho():
    W, H = 300, 260
    f, X, Y = frame(48, 12, 236, 206, (-4.5, 4.5), (0, 6.6), [-4, -2, 0, 2, 4], [0, 2, 4, 6], f"Position {I('x')}", f"Energy {I('E')} (ℏω)", box=False)
    b = f'<defs><clipPath id="qc"><rect x="48" y="12" width="236" height="206"/></clipPath></defs>' + f + '<g clip-path="url(#qc)">'
    xs = np.linspace(-4.5, 4.5, 400)
    b += path([X(x) for x in xs], [Y(x * x / 2) for x in xs], INK, 1.4)
    psis = hermite_fns(5, xs)
    cols = [C1, C2, C3, C4, "#7b3fa0", "#5b7fd6"]
    for n, p in enumerate(psis):
        E = n + 0.5
        xt = math.sqrt(2 * E)
        b += f'<path d="M{X(-xt):.1f} {Y(E):.1f} H{X(xt):.1f}" stroke="#aaa" stroke-width="0.8" stroke-dasharray="3 2"/>'
        ys = E + 0.55 * p
        b += f'<path d="M{X(xs[0]):.1f} {Y(E):.1f} ' + " ".join(f"L{X(x):.1f} {Y(y):.1f}" for x, y in zip(xs, ys)) + f' L{X(xs[-1]):.1f} {Y(E):.1f} Z" fill="{cols[n]}" fill-opacity="0.16" stroke="none"/>'
        b += path([X(x) for x in xs], [Y(y) for y in ys], cols[n], 1.5)
        b += text(X(4.3), Y(E) - 3, f"{I('n')} = {n}", 9.5, "end", f'fill="{cols[n]}"')
    b += "</g>"
    write("plot-qho.svg", svg(W, H, b))


def laguerre(n, a, x):
    if n == 0:
        return np.ones_like(x)
    L0, L1 = np.ones_like(x), 1 + a - x
    for k in range(1, n):
        L0, L1 = L1, ((2 * k + 1 + a - x) * L1 - (k + a) * L0) / (k + 1)
    return L1


def legendre(l, x):
    P0, P1 = np.ones_like(x), x
    if l == 0:
        return P0
    for k in range(1, l):
        P0, P1 = P1, ((2 * k + 1) * x * P1 - k * P0) / (k + 1)
    return P1


def radial(n, l, r):
    rho = 2 * r / n
    R = rho**l * np.exp(-rho / 2) * laguerre(n - l - 1, 2 * l + 1, rho)
    norm = np.sqrt(np.trapezoid(R**2 * r**2, r)) if r.ndim == 1 else 1
    return R / norm


def orbitals():
    for n, l, name in [(3, 0, "orbital-3s.png"), (2, 1, "orbital-2p.png"), (3, 2, "orbital-3d.png"), (4, 3, "orbital-4f.png")]:
        ext = {1: 6, 2: 13, 3: 22, 4: 34}[n]
        N = 360
        x = np.linspace(-ext, ext, N)
        X, Z = np.meshgrid(x, -x)
        r = np.hypot(X, Z) + 1e-9
        psi = radial(n, l, r) * legendre(l, Z / r)
        d = psi**2
        d = (d / d.max()) ** 0.42
        save_png(SEQ(d), name)
    W, H = 300, 250
    f, Xf, Yf = frame(48, 12, 236, 196, (0, 25), (0, 0.55), [0, 5, 10, 15, 20, 25], [0, 0.25, 0.5], f"{I('r')} / {I('a')}{SUB('0')}", f"{I('r')}<tspan dy='-5' font-size='8'>2</tspan><tspan dy='5'>|{I('R')}</tspan>{SUB(I('nl'))}|<tspan dy='-5' font-size='8'>2</tspan>", box=False)
    b = f
    r = np.linspace(0, 25, 500)
    y = 26
    for (n, l, lab), c in zip([(1, 0, "1s"), (2, 0, "2s"), (2, 1, "2p"), (3, 0, "3s"), (3, 1, "3p"), (3, 2, "3d")], [INK, C1, C2, C3, C4, "#7b3fa0"]):
        R = radial(n, l, r)
        b += path([Xf(v) for v in r], [Yf(v) for v in r**2 * R**2], c, 1.5)
        b += f'<path d="M222 {y - 3} h12" stroke="{c}" stroke-width="1.5"/>' + text(238, y + 0.5, lab, 10, "start")
        y += 13
    write("plot-radial.svg", svg(W, H, b))


def tunnel():
    N, L = 1024, 240.0
    x = np.linspace(-L / 2, L / 2, N, endpoint=False)
    dx = x[1] - x[0]
    k = 2 * np.pi * np.fft.fftfreq(N, dx)
    V = np.where(np.abs(x) < 1.5, 0.9, 0.0)
    k0, s0, x0 = 1.25, 6.0, -40.0
    psi = np.exp(-((x - x0) ** 2) / (4 * s0**2) + 1j * k0 * x)
    psi /= np.sqrt(np.sum(np.abs(psi) ** 2) * dx)
    dt = 0.05
    half = np.exp(-0.5j * V * dt)
    kin = np.exp(-0.5j * k**2 * dt)
    rows = []
    for step in range(int(80 / dt)):
        psi = half * np.fft.ifft(kin * np.fft.fft(half * psi))
        if step % 4 == 0:
            rows.append(np.abs(psi) ** 2)
    a = np.array(rows)
    keep = (x > -80) & (x < 80)
    a = np.sqrt(a[:, keep] / a.max())
    heat_svg(a, SEQ, 0, 1, 340, 250, (-80, 80), (0, 80), [-80, -40, 0, 40, 80], [0, 40, 80], f"Position {I('x')}", f"Time {I('t')}", f"|{I('ψ')}|  (√ scale)", [0, 0.5, 1], "plot-tunnel.svg",
        overlay=lambda X, Y: f'<rect x="{X(-1.5):.1f}" y="{Y(80):.1f}" width="{X(1.5) - X(-1.5):.1f}" height="{Y(0) - Y(80):.1f}" fill="#fff" fill-opacity="0.35"/>'
        + text(X(0), Y(80) + 11, f"{I('V')}{SUB('0')}", 9.5, extra='fill="#fff"'))


def wigner():
    a = 2.0
    x0 = math.sqrt(2) * a
    xs = np.linspace(-5, 5, 400)
    Xg, P = np.meshgrid(xs, -xs)
    Wf = np.exp(-((Xg - x0) ** 2) - P**2) + np.exp(-((Xg + x0) ** 2) - P**2) + 2 * np.exp(-(Xg**2) - P**2) * np.cos(2 * P * x0)
    Wf /= np.pi * 2 * (1 + math.exp(-2 * a * a))
    m = np.abs(Wf).max()
    heat_svg(Wf[::-1], DIV, -m, m, 320, 260, (-5, 5), (-5, 5), [-4, -2, 0, 2, 4], [-4, -2, 0, 2, 4], I("x"), I("p"), f"{I('W')}({I('x')}, {I('p')})", [round(-m * 0.9, 2), 0, round(m * 0.9, 2)], "plot-wigner.svg")


def density():
    F = 0.93
    phi = np.array([1, 0, 0, 1]) / math.sqrt(2)
    rho = F * np.outer(phi, phi) + (1 - F) * np.eye(4) / 4
    rho = rho + 0.012 * rng.standard_normal((4, 4))
    rho = (rho + rho.T) / 2
    W, H = 260, 250
    x0, y0, cell = 62, 22, 44
    labs = ["|00⟩", "|01⟩", "|10⟩", "|11⟩"]
    b = text(x0 + 2 * cell, 14, f"Re {I('ρ')}  (fidelity {F:.2f})", 10.5)
    for i in range(4):
        b += text(x0 - 6, y0 + i * cell + cell / 2 + 3.5, labs[i], 10, "end")
        b += text(x0 + i * cell + cell / 2, y0 + 4 * cell + 14, labs[i], 10)
        for j in range(4):
            v = rho[i, j]
            c = DIV(np.array([0.5 + v]))[0]
            col = "#%02x%02x%02x" % tuple(int(255 * t) for t in c)
            s = max(4, math.sqrt(abs(v) / 0.5) * (cell - 6))
            cx, cy = x0 + j * cell + cell / 2, y0 + i * cell + cell / 2
            b += f'<rect x="{x0 + j * cell}" y="{y0 + i * cell}" width="{cell}" height="{cell}" fill="none" stroke="#ddd" stroke-width="0.8"/>'
            b += f'<rect x="{cx - s / 2:.1f}" y="{cy - s / 2:.1f}" width="{s:.1f}" height="{s:.1f}" fill="{col}" stroke="{INK}" stroke-width="0.5"/>'
            if abs(v) > 0.1:
                b += text(cx, cy + 3.5, f"{v:.2f}", 9, extra='fill="#fff"' if abs(v) > 0.3 else "")
    b += colorbar(x0 + 4 * cell + 10, y0, 8, 4 * cell, DIV, -0.5, 0.5, "", [-0.5, 0, 0.5])
    write("plot-density.svg", svg(W, H, b))


def chevron():
    Om = 2 * np.pi * 5.0  # MHz
    t = np.linspace(0, 0.6, 240)
    d = np.linspace(-20, 20, 200) * 2 * np.pi
    T, D = np.meshgrid(t, d)
    Oe = np.sqrt(Om**2 + D**2)
    P = Om**2 / Oe**2 * np.sin(Oe * T / 2) ** 2 * np.exp(-T / 1.5) + (1 - np.exp(-T / 1.5)) * 0.5 * Om**2 / Oe**2
    P = np.clip(P + 0.025 * rng.standard_normal(P.shape), 0, 1)
    heat_svg(P[::-1].T[::-1], SEQ, 0, 1, 330, 250, (-20, 20), (0, 0.6), [-20, -10, 0, 10, 20], [0, 0.2, 0.4, 0.6], f"Detuning {I('Δ')}/2π (MHz)", f"Pulse length (μs)", f"{I('P')}{SUB('e')}", [0, 0.5, 1], "plot-chevron.svg")


def rabi():
    W, H = 300, 240
    f, X, Y = frame(48, 12, 236, 186, (0, 2), (0, 1), [0, 0.5, 1, 1.5, 2], [0, 0.5, 1], "Pulse length (μs)", f"{I('P')}<tspan dy='3' font-size='8'>e</tspan>", box=False)
    b = f
    Om, T2 = 2 * np.pi * 2.5, 1.2
    tt = np.linspace(0, 2, 400)
    model = lambda t: 0.5 - 0.47 * np.exp(-t / T2) * np.cos(Om * t)
    b += path([X(v) for v in tt], [Y(v) for v in model(tt)], C2, 1.5)
    for tv in np.linspace(0, 2, 61):
        v = model(tv) + rng.normal(0, 0.025)
        b += f'<circle cx="{X(tv):.1f}" cy="{Y(v):.1f}" r="2.3" fill="#fff" stroke="{INK}" stroke-width="1"/>'
    b += path([X(v) for v in tt], [Y(0.5 + 0.47 * math.exp(-v / T2)) for v in tt], "#999", 0.9, 'stroke-dasharray="3 3"')
    b += f"<g {FONT}>" + text(200, 226 - 200, f"{I('T')}<tspan dy='3' font-size='8'>2</tspan><tspan dy='-3'> = 1.2 μs</tspan>", 10, "start") + "</g>"
    write("plot-rabi.svg", svg(W, H, b))


def bands():
    t_ = 2.8
    a = 1.0
    G = np.array([0, 0])
    K = np.array([4 * np.pi / (3 * math.sqrt(3) * a), 0])
    M = np.array([math.pi / (math.sqrt(3) * a), math.pi / (3 * a)])
    d = [np.array([0, a]), np.array([math.sqrt(3) / 2 * a, -a / 2]), np.array([-math.sqrt(3) / 2 * a, -a / 2])]

    def E(kx, ky):
        f = sum(np.exp(1j * (kx * v[0] + ky * v[1])) for v in d)
        return t_ * np.abs(f)

    pts = [G, K, M, G]
    seg = [np.linalg.norm(pts[i + 1] - pts[i]) for i in range(3)]
    tot = sum(seg)
    W, H = 240, 250
    f, X, Y = frame(48, 12, 176, 196, (0, tot), (-9, 9), [], [-8, -4, 0, 4, 8], "", f"{I('E')} (eV)")
    b = f
    s0 = 0
    for i in range(3):
        u = np.linspace(0, 1, 120)
        k = pts[i][None, :] + u[:, None] * (pts[i + 1] - pts[i])[None, :]
        e = E(k[:, 0], k[:, 1])
        ss = s0 + u * seg[i]
        b += path([X(v) for v in ss], [Y(v) for v in e], C2, 1.6) + path([X(v) for v in ss], [Y(-v) for v in e], C1, 1.6)
        s0 += seg[i]
    for s, lab in zip([0, seg[0], seg[0] + seg[1], tot], ["Γ", "K", "M", "Γ"]):
        b += f'<path d="M{X(s):.1f} 12 V208" stroke="#bbb" stroke-width="0.8"/>' + text(X(s), 222, lab, 11)
    b += f'<path d="M48 {Y(0):.1f} H224" stroke="#999" stroke-dasharray="3 3" stroke-width="0.8"/>' + text(218, Y(0) - 4, f"{I('E')}{SUB('F')}", 9.5, "end", 'fill="#777"')
    write("plot-bands.svg", svg(W, H, b))
    # density of states (energy vertical, shares the band plot's axis)
    n = 900
    kx, ky = np.meshgrid(np.linspace(-2 * np.pi, 2 * np.pi, n), np.linspace(-2 * np.pi, 2 * np.pi, n))
    e = E(kx, ky).ravel()
    h, edges = np.histogram(np.concatenate([e, -e]), bins=180, range=(-9, 9))
    h = h / h.max()
    mid = (edges[:-1] + edges[1:]) / 2
    W2 = 140
    f, X2, Y2 = frame(14, 12, 112, 196, (0, 1.05), (-9, 9), [0, 1], [], "DOS (arb.)", "")
    b2 = f
    b2 += f'<path d="M{X2(0):.1f} {Y2(mid[0]):.1f} ' + " ".join(f"L{X2(v):.1f} {Y2(m):.1f}" for v, m in zip(h, mid)) + f' L{X2(0):.1f} {Y2(mid[-1]):.1f} Z" fill="{C3}" fill-opacity="0.2" stroke="{C3}" stroke-width="1.2"/>'
    b2 += f'<path d="M14 {Y2(0):.1f} H126" stroke="#999" stroke-dasharray="3 3" stroke-width="0.8"/>'
    write("plot-dos.svg", svg(W2, H, b2))


def crossing():
    W, H = 300, 240
    g = 0.35
    f, X, Y = frame(48, 12, 236, 186, (-2, 2), (-2.2, 2.2), [-2, -1, 0, 1, 2], [-2, -1, 0, 1, 2], f"Detuning {I('Δ')} / {I('g')}{SUB('0')}", f"Energy {I('E')} / {I('g')}{SUB('0')}", box=False)
    b = f
    dd = np.linspace(-2, 2, 300)
    b += path([X(v) for v in dd], [Y(v) for v in dd], "#999", 1, 'stroke-dasharray="4 3"') + path([X(v) for v in dd], [Y(-v) for v in dd], "#999", 1, 'stroke-dasharray="4 3"')
    b += path([X(v) for v in dd], [Y(math.sqrt(v * v + 4 * g * g)) for v in dd], C2, 1.8) + path([X(v) for v in dd], [Y(-math.sqrt(v * v + 4 * g * g)) for v in dd], C1, 1.8)
    b += f'<path d="M{X(0):.1f} {Y(2 * g) + 2:.1f} V{Y(-2 * g) - 2:.1f}" stroke="{INK}" stroke-width="0.9" marker-start="url(#aa)" marker-end="url(#aa)"/>'
    b = '<defs><marker id="aa" viewBox="0 0 6 6" refX="3" refY="3" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L6 3 L0 6 z" fill="#111"/></marker></defs>' + b
    b += text(X(0) + 6, Y(0) + 4, f"2{I('g')}", 10.5, "start")
    b += text(X(1.6), Y(math.sqrt(1.6**2 + 4 * g * g)) + 16, "|+⟩", 10.5, extra=f'fill="{C2}"') + text(X(1.6), Y(-math.sqrt(1.6**2 + 4 * g * g)) - 8, "|−⟩", 10.5, extra=f'fill="{C1}"')
    write("plot-crossing.svg", svg(W, H, b))


if __name__ == "__main__":
    for fn in [qho, orbitals, tunnel, wigner, density, chevron, rabi, bands, crossing]:
        fn()

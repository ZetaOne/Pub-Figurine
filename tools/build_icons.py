#!/usr/bin/env python3
"""Build web/public/icons/healthicons.json from the Health Icons npm package (CC0 1.0).

Usage: npm pack healthicons && tar xzf healthicons-*.tgz
       python3 tools/build_icons.py package/public/icons/svg
Each icon: [name, category index, outline paths, filled paths]; a path starting
with "!" uses the even-odd fill rule. All icons are drawn on a 48 x 48 grid.
"""
import json, os, re, sys

src = sys.argv[1]
icons: dict[tuple[str, str], list] = {}
for style, slot in (("outline", 2), ("filled", 3)):
    for cat in sorted(os.listdir(os.path.join(src, style))):
        d = os.path.join(src, style, cat)
        for f in sorted(os.listdir(d)):
            if not f.endswith(".svg"):
                continue
            svg = open(os.path.join(d, f), encoding="utf-8").read()
            assert 'viewBox="0 0 48 48"' in svg, f
            paths = []
            for m in re.finditer(r"<path([^>]*)>", svg):
                a = m.group(1)
                dd = re.search(r'\bd="([^"]+)"', a).group(1)
                # 0.01 of a 48-unit grid is far below anything visible.
                dd = re.sub(r"-?\d*\.\d+", lambda m: f"{float(m.group()):.2f}".rstrip("0").rstrip(".").replace("0.", ".", 1) if abs(float(m.group())) < 1 else f"{float(m.group()):.2f}".rstrip("0").rstrip("."), dd)
                paths.append(("!" if 'fill-rule="evenodd"' in a else "") + dd)
            name = f[:-4].replace("_", "-")
            icons.setdefault((cat, name), [name, cat, None, None])[slot] = paths

cats = sorted({c for c, _ in icons})
out = {
    "source": "Health Icons, https://healthicons.org (CC0 1.0 Universal, public domain)",
    "grid": 48,
    "cats": cats,
    "icons": [[n, cats.index(c), o, f] for (c, _), (n, _, o, f) in sorted(icons.items(), key=lambda kv: (kv[0][0], kv[0][1]))],
}
dst = os.path.join(os.path.dirname(__file__), "..", "web", "public", "icons", "healthicons.json")
os.makedirs(os.path.dirname(dst), exist_ok=True)
with open(dst, "w", encoding="utf-8") as fh:
    json.dump(out, fh, separators=(",", ":"))
print(len(out["icons"]), "icons,", os.path.getsize(dst), "bytes")

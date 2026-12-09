"""Build web/public/fonts/google-fonts.json: every Google Fonts family listed by
Fontsource (https://fontsource.org), with what the app needs to fetch TTFs on
demand from jsDelivr. Re-run to pick up new families.

    python tools/make_font_list.py web/public/fonts/google-fonts.json
"""
import json
import sys
import urllib.request

API = "https://api.fontsource.org/v1/fonts"
# Subsets the app loads: Latin plus what scientific text needs (Greek, math, symbols).
SUBSETS = ["latin", "latin-ext", "greek", "greek-ext", "math", "symbols"]
CATS = {"sans-serif": "s", "serif": "r", "display": "d", "handwriting": "h", "monospace": "m"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "pub-figurine-font-list"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


fonts = [f for f in get(API) if f["type"] == "google" and f["category"] in CATS and any(s in f["subsets"] for s in SUBSETS)]
ranges = {}
for probe in ["roboto", "noto-sans-math", "noto-sans"]:
    ranges.update({k: v for k, v in get(f"{API}/{probe}")["unicodeRange"].items() if k in SUBSETS})
out = {
    "source": "Fontsource metadata of Google Fonts; files from cdn.jsdelivr.net/fontsource",
    "ranges": ranges,
    # [family, id, category, weights, has italic, subsets]
    "fonts": [
        [f["family"], f["id"], CATS[f["category"]], f["weights"], int("italic" in f["styles"]), [s for s in SUBSETS if s in f["subsets"]]]
        for f in sorted(fonts, key=lambda f: f["family"].lower())
    ],
}
path = sys.argv[1] if len(sys.argv) > 1 else "web/public/fonts/google-fonts.json"
with open(path, "w") as fh:
    json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
print(path, len(out["fonts"]), "families", sorted(ranges))

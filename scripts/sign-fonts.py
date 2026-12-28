"""The typefaces on the city's signs: free ones (OFL or Apache), cut down to the letters a sign needs, one
small file each. The game loads a face only when a shop that uses it comes near.

    pip install fonttools brotli
    python3 scripts/sign-fonts.py
"""
import concurrent.futures as cf
import io
import json
import os
import tarfile
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "fonts", "signs")
TEXT = "".join(chr(c) for c in range(32, 127)) + "\u00b7\u2019\u201c\u201d\u00e9\u00f1\u2116\u2014"
# name on Fontsource: weight
FACES = {
    "playfair-display": 900, "cinzel": 700, "abril-fatface": 400, "cormorant-garamond": 600,
    "dm-serif-display": 400, "limelight": 400, "poiret-one": 400, "ultra": 400, "alfa-slab-one": 400,
    "holtwood-one-sc": 400, "rye": 400, "bebas-neue": 400, "oswald": 600, "archivo-black": 400,
    "josefin-sans": 600, "montserrat": 300, "poppins": 600, "righteous": 400, "bungee": 400,
    "bungee-inline": 400, "fredoka": 600, "titan-one": 400, "chango": 400, "anton": 400, "staatliches": 400,
    "krona-one": 400, "syncopate": 700, "audiowide": 400, "special-elite": 400, "permanent-marker": 400,
    "amatic-sc": 700, "unifrakturcook": 700, "shrikhand": 400, "gravitas-one": 400, "vast-shadow": 400,
    "monoton": 400, "pacifico": 400, "yellowtail": 400, "kaushan-script": 400, "oleo-script": 700,
    "mr-dafoe": 400, "grand-hotel": 400, "playball": 400, "sacramento": 400, "lobster": 400,
    "space-mono": 700, "rubik-mono-one": 400, "big-shoulders-display": 800, "fascinate": 400,
    "fraunces": 600, "tilt-neon": 400, "libre-baskerville": 700,
    "bangers": 400,
}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "asset-fetch"}), timeout=60).read()


def fetch(name, weight):
    meta = json.loads(get(f"https://registry.npmjs.org/@fontsource/{name}/latest"))
    tar = tarfile.open(fileobj=io.BytesIO(get(meta["dist"]["tarball"])))
    src = next(n for n in tar.getnames() if n.endswith(f"{name}-latin-{weight}-normal.woff2"))
    font = TTFont(io.BytesIO(tar.extractfile(src).read()))
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.hinting = False
    opts.layout_features = ["kern", "liga", "calt"]
    cut = subset.Subsetter(opts)
    cut.populate(text=TEXT)
    cut.subset(font)
    # The licence asks that a changed copy doesn't go by a reserved name; the notice itself stays in the file.
    notice = str(font["name"].getDebugName(0) or "").strip()
    for rec in font["name"].names:
        if rec.nameID in (1, 3, 4, 6):
            rec.string = f"sign-{name}"
    font.flavor = "woff2"
    path = os.path.join(OUT, f"{name}.woff2")
    font.save(path)
    text = tar.extractfile(next(n for n in tar.getnames() if n.endswith("/LICENSE"))).read().decode()
    return name, os.path.getsize(path), meta["license"], notice, text


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    total = 0
    rows, texts = [], {}
    with cf.ThreadPoolExecutor(6) as pool:
        for name, size, licence, notice, text in pool.map(lambda e: fetch(*e), FACES.items()):
            total += size
            rows.append(f"{name}: {licence}. {notice}")
            # One copy of each licence, from its standard heading on (the notices are listed above it).
            start = text.find("SIL OPEN FONT LICENSE Version 1.1") if "OFL" in licence else 0
            texts.setdefault(licence, text[max(0, start):])
            print(f"{name:24} {size / 1024:5.1f} KB  {licence}")
    with open(os.path.join(OUT, "LICENSES.txt"), "w") as f:
        f.write("Typefaces on the game's signs, cut down to the letters used and renamed. By file:\n\n" + "\n".join(rows))
        for licence, text in sorted(texts.items()):
            f.write(f"\n\n{'=' * 80}\n{licence}\n{'=' * 80}\n\n{text.strip()}\n")
    print("total", total // 1024, "KB")

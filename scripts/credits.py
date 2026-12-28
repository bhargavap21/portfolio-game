"""Collect every Poly Haven asset the game ships into components/game/credits.json, with its authors
and licence (from the fetch cache's credits.json), and print the README table rows.

    python3 scripts/credits.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cache = json.load(open(os.path.join(ROOT, ".cache", "polyhaven", "credits.json")))
# A fresh clone's cache only holds what this machine fetched: fall back on the credits already shipped.
_shipped = os.path.join(ROOT, "components/game/credits.json")
if os.path.exists(_shipped):
    for c in json.load(open(_shipped)):
        cache.setdefault(c["id"], c)
read = lambda p: open(os.path.join(ROOT, p)).read()

used = []  # (id, used for)
for surf, src in re.findall(r'"(\w+)": \("([a-z0-9_]+)", \d+\)', read("blender/surfaces.py")):
    used.append((src, f"Ground: {surf}"))
for style, src in re.findall(r'"(\w+)": \("([a-z0-9_]+)", [\d.]+, \(', read("blender/facades.py")):
    used.append((src, f"Facade: {style}"))
used.append(("jacaranda_tree", "Street trees (baked leaf cards)"))
for src, what in [("tree_small_02", "Street trees and bushes (baked leaf cards)"), ("fir_sapling_medium", "Park conifers (baked leaf cards)"), ("flower_gazania", "Planter flowers")]:
    used.append((src, what))
# The house, its street and the closet: tiled textures (TEX in house.py) and the furniture it placed.
for key, src in re.findall(r'"(\w+)": \("([a-z0-9_]+)", [\d.]+\),', read("blender/house.py")):
    used.append((src, f"House: {key.replace('_', ' ')}"))
for src in read("blender/house-models.txt").split():
    used.append((src, "House furniture"))
props = json.load(open(os.path.join(ROOT, "components/game/street-props.json")))
by_src = {}
for name, p in props.items():
    by_src.setdefault(p["source"], []).append(name)
for src, names in by_src.items():
    used.append((src, "Prop: " + ", ".join(names)))
for name, p in json.load(open(os.path.join(ROOT, "components/game/wild-props.json"))).items():
    if p.get("source"):
        used.append((p["source"], f"Island: {name}"))
for surf, src in re.findall(r'"(\w+)": \("([a-zA-Z0-9_]+)", \d+\)', read("blender/interior_surfaces.py")):
    used.append((src, f"Interior: {surf}"))
for name, src in re.findall(r'"(\w+)": \("([a-zA-Z0-9_]+)", r"', read("blender/interior_props.py")):
    used.append((src, f"Interior furniture: {name}"))
# The ordinary buildings: facade scans, wall textures, the rooms behind their windows and the shops' goods
# are loaded by name all over these scripts, so take every scan name that appears in quotes.
for script, what in [("blender/city_kit.py", "Building facades"), ("scripts/wall-textures.py", "Building walls"),
                     ("blender/city_rooms.py", "Rooms behind windows"), ("blender/shop_kit.py", "Shop fittings and goods")]:
    for src in dict.fromkeys(re.findall(r'["\']([A-Za-z0-9_]+)["\']', read(script))):
        if src in cache:
            used.append((src, what))

seen = {}
for src, what in used:
    if src in seen and what not in seen[src]:
        seen[src] += "; " + what
    seen.setdefault(src, what)
used = list(seen.items())
out = []
for src, what in used:
    c = cache.get(src)
    if not c:
        raise SystemExit(f"no credit for {src}: fetch it with scripts/fetch-polyhaven.py")
    out.append({"id": src, "name": c["name"], "authors": c["authors"], "license": c["license"], "use": what,
                "url": f"https://polyhaven.com/a/{src}"})
# Cars: CC BY 4.0 from Sketchfab, listed in blender/cars.py (attribution is required).
for cid, uid, title in re.findall(r'\("(\w+)", "([0-9a-f]{32})", "([^"]+)"\)', read("blender/cars.py")):
    out.append({"id": cid, "name": title, "authors": ["Daniel Zhabotinsky"], "license": "CC BY 4.0",
                "use": "Car", "url": f"https://sketchfab.com/3d-models/{uid}"})
json.dump(out, open(os.path.join(ROOT, "components/game/credits.json"), "w"), indent=1)
for o in out:
    site = "Sketchfab" if "sketchfab" in o["url"] else "Poly Haven"
    print(f"| {o['use']} | [{o['name']}]({o['url']}) by {', '.join(o['authors'])}, {site} | {o['license']} |")

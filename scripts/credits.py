"""Collect every Poly Haven asset the game ships into components/game/credits.json, with its authors
and licence (from the fetch cache's credits.json), and print the README table rows.

    python3 scripts/credits.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cache = json.load(open(os.path.join(ROOT, ".cache", "polyhaven", "credits.json")))
# A fresh checkout's cache holds only what was fetched there; fall back to the credits already recorded.
for c in json.load(open(os.path.join(ROOT, "components/game/credits.json"))):
    cache.setdefault(c["id"], {"name": c["name"], "authors": c["authors"], "license": c["license"]})
read = lambda p: open(os.path.join(ROOT, p)).read()

used = []  # (id, used for)
for mode, src in re.findall(r'"(day|sunset|night)": \("([a-z0-9_]+)"', read("blender/sky.py")):
    used.append((src, f"Sky and light, {mode}"))
for surf, src in re.findall(r'"(\w+)": \("([a-z0-9_]+)", \d+\)', read("blender/surfaces.py")):
    used.append((src, f"Ground: {surf}"))
for style, src in re.findall(r'"(\w+)": \("([a-z0-9_]+)", [\d.]+, \(', read("blender/facades.py")):
    used.append((src, f"Facade: {style}"))
used.append(("jacaranda_tree", "Street trees (baked leaf cards)"))
props = json.load(open(os.path.join(ROOT, "components/game/street-props.json")))
by_src = {}
for name, p in props.items():
    by_src.setdefault(p["source"], []).append(name)
for src, names in by_src.items():
    used.append((src, "Prop: " + ", ".join(names)))
for surf, src in re.findall(r'"(\w+)": \("([a-zA-Z0-9_]+)", \d+\)', read("blender/interior_surfaces.py")):
    used.append((src, f"Interior: {surf}"))
for name, src in re.findall(r'"(\w+)": \("([a-zA-Z0-9_]+)", r"', read("blender/interior_props.py")):
    used.append((src, f"Interior furniture: {name}"))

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

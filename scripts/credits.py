"""Collect every Poly Haven asset the game ships into components/game/credits.json, with its authors
and licence (from the fetch cache's credits.json), and print the README table rows.

    python3 scripts/credits.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cache = json.load(open(os.path.join(ROOT, ".cache", "polyhaven", "credits.json")))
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

out = []
for src, what in used:
    c = cache.get(src)
    if not c:
        raise SystemExit(f"no credit for {src}: fetch it with scripts/fetch-polyhaven.py")
    out.append({"id": src, "name": c["name"], "authors": c["authors"], "license": c["license"], "use": what,
                "url": f"https://polyhaven.com/a/{src}"})
json.dump(out, open(os.path.join(ROOT, "components/game/credits.json"), "w"), indent=1)
for o in out:
    print(f"| {o['use']} | [{o['name']}]({o['url']}) by {', '.join(o['authors'])}, Poly Haven | {o['license']} |")

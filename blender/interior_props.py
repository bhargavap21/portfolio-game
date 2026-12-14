"""Furniture for the landmark interiors, from Poly Haven scans (CC0), cut down for the browser the
same way as the street furniture (blender/street_props.py: full-quality scan in, decimated mesh and
small textures out, one root node per piece). Interiors.tsx draws them through Props as instances.

    python3 scripts/fetch-polyhaven.py models 2k <ids below>
    python3 -I blender/interior_props.py   (then gltf-transform: meshopt geometry, WebP textures)
"""
import json
import os
import subprocess
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import street_props as sp  # noqa: E402

ROOT = sp.ROOT
OUT = os.path.join(ROOT, "public", "models", "interior.glb")
INFO = os.path.join(ROOT, "components", "game", "interior-props.json")

# name: (poly haven id, objects to keep (regex), triangle budget, texture px, options)
PROPS = {
    "Desk": ("metal_office_desk", r".", 3000, 512, {}),
    "Armchair": ("modern_arm_chair_01", r".", 3000, 512, {}),
    "Sofa": ("sofa_02", r".", 2700, 512, {}),
    "CoffeeTable": ("modern_coffee_table_01", r".", 2000, 512, {}),
    "Bookshelf": ("wooden_bookshelf_worn", r".", 3000, 512, {}),
    "SchoolDesk": ("SchoolDesk_01", r".", 1500, 512, {}),
    "SchoolChair": ("SchoolChair_01", r".", 1500, 512, {}),
    "Table": ("dining_table", r"^dining_table$", 1000, 512, {}),
    "Chair": ("dining_chair_02", r".", 2500, 512, {}),
    "ToolCart": ("tool_cart", r".", 3500, 512, {}),
    "Microscope": ("industrial_microscope", r".", 2500, 512, {}),
    "Shelves": ("steel_frame_shelves_03", r".", 2500, 512, {}),
    "Cabinet": ("drawer_cabinet", r".", 2500, 512, {}),
    "Stool": ("metal_stool_01", r".", 1500, 512, {}),
}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    info = {}
    for name, (src, keep, budget, tex, opt) in PROPS.items():
        info[name] = sp.build(name, src, keep, budget, tex, opt)
    x = 0.0
    for name in info:
        o = bpy.data.objects[name]
        o.location.x = x + info[name]["w"] / 2
        x += info[name]["w"] + 0.6
    if os.environ.get("PREVIEW"):
        sp.preview(x, os.environ["PREVIEW"])
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True, export_apply=True, export_animations=False)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "512", "--simplify", "false"], check=True, cwd=ROOT)
    with open(INFO, "w") as f:
        json.dump(info, f, indent=1)
    print("interior.glb", os.path.getsize(OUT) // 1024, "KB,", sum(v["tris"] for v in info.values()), "tris")


main()

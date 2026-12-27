"""Furniture for the landmark interiors, from Poly Haven scans (CC0), cut down for the browser the
same way as the street furniture (blender/street_props.py: full-quality scan in, decimated mesh and
small textures out, one root node per piece). What the scans lack is modelled in blender/office.py and
goes in the same file. Interior.tsx draws them through Props as instances.

    python3 scripts/fetch-polyhaven.py models 1k <ids below>
    python3 -I blender/interior_props.py   (then gltf-transform: meshopt geometry, WebP textures)
"""
import json
import os
import subprocess
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import office  # noqa: E402
import street_props as sp  # noqa: E402

ROOT = sp.ROOT
OUT = os.path.join(ROOT, "public", "models", "interior.glb")
INFO = os.path.join(ROOT, "components", "game", "interior-props.json")

# name: (poly haven id, objects to keep (regex), triangle budget, texture px, options)
PROPS = {
    "Armchair": ("modern_arm_chair_01", r".", 3000, 512, {}),
    "Sofa": ("sofa_02", r".", 2700, 512, {}),
    "CoffeeTable": ("modern_coffee_table_01", r".", 2000, 512, {}),
    "Bookshelf": ("wooden_bookshelf_worn", r".", 3000, 512, {}),
    "SchoolDesk": ("SchoolDesk_01", r".", 1500, 512, {}),
    "SchoolChair": ("SchoolChair_01", r".", 1500, 512, {}),
    "Table": ("dining_table", r"^dining_table$", 1000, 512, {}),
    "ToolCart": ("tool_cart", r".", 3500, 512, {}),
    "Microscope": ("industrial_microscope", r".", 2500, 512, {}),
    "Shelves": ("steel_frame_shelves_03", r".", 2500, 512, {}),
    "Cabinet": ("drawer_cabinet", r".", 2500, 512, {}),
    "Stool": ("metal_stool_01", r".", 1500, 512, {}),
    "LoungeChair": ("mid_century_lounge_chair", r".", 3500, 512, {}),
    "PlantLeafy": ("potted_plant_02", r".", 5000, 512, {"alpha": True}),
    "PlantSmall": ("potted_plant_04", r".", 1500, 256, {}),
    "DeskLamp": ("desk_lamp_arm_01", r".", 2200, 256, {}),
    "CoffeeCart": ("CoffeeCart_01", r".", 7000, 512, {}),
    "Sideboard": ("modern_wooden_cabinet", r".", 2500, 512, {}),
    "RoundTable": ("coffee_table_round_01", r".", 1500, 256, {}),
    "CubeShelf": ("wooden_display_shelves_01", r".", 1500, 512, {"yaw": -90}),
    "OpenShelf": ("steel_frame_shelves_01", r".", 1800, 512, {"scale": 0.1}),
    "Clock": ("wall_clock", r".", 1000, 256, {"wall": True}),
    "Extinguisher": ("korean_fire_extinguisher_01", r".", 1800, 256, {}),
    "GlobeLamp": ("modern_ceiling_lamp_01", r".", 1400, 256, {}),
    "IndustrialLamp": ("hanging_industrial_lamp", r".", 2200, 256, {}),
    "CircuitBoard": ("circuit_board", r".", 2500, 512, {}),
    "Multimeter": ("retro_multimeter", r".", 2000, 256, {}),
    "Drill": ("Drill_01", r".", 1500, 256, {}),
    "Vice": ("bench_vice_01", r".", 1500, 256, {}),
    "Toolbox": ("metal_toolbox", r".", 2200, 512, {}),
    "DrillPress": ("drill_press_01", r".", 3500, 512, {}),
    "CementBag": ("cement_bag", r".", 844, 256, {}),
    "Ladder": ("wooden_ladder_02", r".", 1800, 256, {}),
    "HandTruck": ("hand_truck", r".", 2200, 256, {}),
    "Crate": ("plastic_crate_03", r".", 2500, 256, {}),
    "Box": ("cardboard_box_01", r".", 800, 256, {}),
    "MedicalBox": ("medical_box", r".", 1500, 256, {}),
    "Wheelchair": ("wheelchair_01", r".", 5000, 512, {}),
    "Clipboard": ("clipboard", r".", 700, 256, {}),
    "Chess": ("chess_set", r".", 6000, 512, {}),
    "Bust": ("marble_bust_01", r".", 3000, 512, {}),
    "Pillows": ("throw_pillows_01", r".", 1200, 256, {}),
    "Vase": ("ceramic_vase_04", r".", 900, 256, {}),
    "BarStool": ("bar_chair_round_01", r".", 2000, 256, {}),
    "OldMicroscope": ("vintage_microscope", r".", 2500, 256, {}),
}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    info = {}
    for name, (src, keep, budget, tex, opt) in PROPS.items():
        info[name] = sp.build(name, src, keep, budget, tex, opt)
    # Transmission would make the game draw the whole scene twice for one lamp glass: plain see-through glass instead.
    for m in bpy.data.materials:
        for n in m.node_tree.nodes if m.node_tree else []:
            t = n.inputs.get("Transmission Weight") if n.type == "BSDF_PRINCIPLED" else None
            if t and (t.is_linked or t.default_value > 0):
                for link in list(t.links):
                    m.node_tree.links.remove(link)
                t.default_value = 0
                for link in list(n.inputs["Alpha"].links):
                    m.node_tree.links.remove(link)
                n.inputs["Alpha"].default_value = 0.2
                m.surface_render_method = "BLENDED"
    info.update(office.build_all())
    x = 0.0
    for name in info:
        o = bpy.data.objects[name]
        o.location.x = x + info[name]["w"] / 2
        x += info[name]["w"] + 0.6
    if os.environ.get("PREVIEW"):
        sp.preview(x, os.environ["PREVIEW"])
    if os.environ.get("BLEND"):
        bpy.ops.wm.save_as_mainfile(filepath=os.environ["BLEND"])
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True, export_apply=True, export_animations=False)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "512", "--simplify", "false", "--join", "false"], check=True, cwd=ROOT)
    with open(INFO, "w") as f:
        json.dump(info, f, indent=1)
    print("interior.glb", os.path.getsize(OUT) // 1024, "KB,", sum(v["tris"] for v in info.values()), "tris")


main()

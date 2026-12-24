"""Street furniture from Poly Haven scans (CC0), cut down for the browser.

The friend's rule: start from full-quality assets (these are 2k photo-scanned models, up to 86k
triangles each), then cut triangles, shrink textures and bake, so the city can draw hundreds of them.
Each prop below picks objects out of a Poly Haven model, is re-centred (origin at ground centre,
facing +Z in glTF, or with its back on z = 0 for things that hang on a wall), decimated to a
triangle budget and given textures of a fixed size. Everything goes into one GLB with a root node per
prop, which Props.tsx draws as instances. Run scripts/fetch-polyhaven.py first.

    python -I blender/street_props.py   (then it runs gltf-transform: meshopt geometry, WebP textures)
"""
import json
import math
import os
import re

import bpy
import mathutils

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "models")
OUT = os.path.join(ROOT, "public", "models", "street.glb")
INFO = os.path.join(ROOT, "components", "game", "street-props.json")

# name: (poly haven id, objects to keep (regex), triangle budget, texture px, options)
#   wall: back face at local z = 0 (hangs on a wall);  scale: uniform;  yaw: degrees about up
PROPS = {
    "Hydrant": ("fire_hydrant", r"_aged$", 2500, 512, {}),
    "TrashCan": ("metal_trash_can", r"^metal_trash_can(_handle_(left|right))?$", 2500, 512, {}),
    "TrashCanRust": ("metal_trash_can", r"^metal_trash_can_rust(_handle_(left|right))?$", 2500, 512, {}),
    "Bench": ("modular_street_seating", r"^(legs_single|legs_double|suspended_support_01|seat|seat_back|back_support_[rl]|arm_rest_0[12]|crossbar)$", 4000, 512, {}),
    "Barrier": ("concrete_road_barrier_02", r".", 1800, 512, {}),
    "BarrierLow": ("concrete_road_barrier", r".", 1800, 512, {}),
    "UtilityBox": ("utility_box_02", r".", 2000, 512, {}),
    "UtilityBoxSmall": ("utility_box_01", r".", 1600, 512, {}),
    "Manhole": ("water_manhole_cover", r".", 600, 512, {}),
    "CoveredCar": ("covered_car", r".", 6000, 1024, {}),
    "ACUnit": ("exterior_aircon_unit", r"^exterior_aircon_unit$", 2500, 512, {"wall": True}),
    "ACUnitRust": ("exterior_aircon_unit", r"_rusted$", 2500, 512, {"wall": True}),
    "FireEscape": ("modular_fire_escape", r".", 12000, 1024, {"wall": True}),
    "WallLamp": ("street_lamp_02", r".", 2500, 512, {"wall": True}),
    "SecurityLight": ("security_light", r".", 1500, 256, {"wall": True}),
    "SecurityCam": ("security_camera_01", r".", 2000, 256, {"wall": True}),
    "RollerDoor": ("rollershutter_door", r"^rollershutter_door$", 600, 512, {"wall": True, "scale": 1.6}),
    "RollerDoorGraffiti": ("rollershutter_door", r"_graffiti$", 600, 1024, {"wall": True, "scale": 1.6}),
    "PostLamp": ("street_lamp_01", r".", 5000, 512, {"scale": 1.25}),
    "Payphone": ("korean_public_payphone_01", r".", 5000, 512, {"wall": True}),
    "BarrelStove": ("barrel_stove", r".", 2500, 512, {}),
    "Barrel": ("Barrel_01", r".", 1500, 512, {}),
    "Tyre": ("old_tyre", r".", 900, 256, {}),
    "TrashBag": ("trashbag", r".", 1500, 512, {}),
    "Crate": ("wooden_crate_01", r".", 1500, 512, {}),
    "Cardboard": ("cardboard_box_01", r".", 800, 512, {}),
    "Planter": ("planter_box_01", r".", 2500, 512, {}),
    "PottedPlant": ("potted_plant_01", r".", 6000, 512, {}),
    "PicnicTable": ("wooden_picnic_table", r".", 3000, 512, {}),
    "CafeSet": ("outdoor_table_chair_set_01", r".", 4000, 512, {}),
    "WetFloorSign": ("WetFloorSign_01", r".", 400, 256, {}),
}


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def build(name, src, keep, budget, tex, opt):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, src, f"{src}.gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH" and re.search(keep, o.name.replace(".001", ""))]
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)
    assert meshes, f"{name}: nothing matched {keep}"
    # Fold every transform into the mesh data, then join into one object.
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
        if o.parent:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    full = tris(o)
    if full > budget:
        mod = o.modifiers.new("decimate", "DECIMATE")
        mod.ratio = budget / full
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if "yaw" in opt:
        o.rotation_mode = "XYZ"  # the importer leaves quaternions
        o.rotation_euler.z = math.radians(opt["yaw"])
    s = opt.get("scale", 1.0)
    o.scale = (s, s, s)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # Re-centre: ground centre, or back of the object on the wall plane.
    bb = [mathutils.Vector(v) for v in o.bound_box]
    mn = mathutils.Vector(map(min, *bb))
    mx = mathutils.Vector(map(max, *bb))
    # Blender -Y is glTF +Z (the front); a wall prop's back is Blender +Y.
    off = mathutils.Vector(((mn.x + mx.x) / 2, mx.y if opt.get("wall") else (mn.y + mx.y) / 2, mn.z))
    o.data.transform(mathutils.Matrix.Translation(-off))
    o.location = (0, 0, 0)
    for slot in o.material_slots:
        m = slot.material
        if not m or not m.use_nodes:
            continue
        # Cut-out alpha (grilles) is dropped: alpha-tested instances cost more than the detail is worth.
        # Leaves keep theirs ("alpha" option): without it every leaf is its whole card.
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED" and n.inputs["Alpha"].is_linked and not opt.get("alpha"):
                for link in list(n.inputs["Alpha"].links):
                    m.node_tree.links.remove(link)
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > tex:
                n.image.scale(tex, tex)
    size = mx - mn
    print(f"{name:16s} {full:7d} -> {tris(o):6d} tris  {size.x:.2f} x {size.z:.2f} x {size.y:.2f} m")
    return {"w": round(size.x, 3), "h": round(size.z, 3), "d": round(size.y, 3), "tris": tris(o), "source": src, "wall": bool(opt.get("wall"))}


def preview(width, path):
    """Front view of every prop in a row (camera on the glTF +Z side, i.e. Blender -Y)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.render.resolution_x, sc.render.resolution_y = 3200, 700
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = width + 1
    cam.location = (width / 2, -30, 3.2)
    cam.rotation_euler = (math.radians(84), 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new("w")
    sc.world.color = (0.5, 0.55, 0.6)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    info = {}
    only = os.environ.get("ONLY")
    for name, (src, keep, budget, tex, opt) in PROPS.items():
        if only and name not in only.split(","):
            continue
        info[name] = build(name, src, keep, budget, tex, opt)
    # Lay them out in a row for preview renders; the game ignores root positions.
    x = 0.0
    for name in info:
        o = bpy.data.objects[name]
        o.location.x = x + info[name]["w"] / 2
        x += info[name]["w"] + 0.6
    if os.environ.get("PREVIEW"):
        preview(x, os.environ["PREVIEW"])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_image_format="AUTO",
        export_yup=True,
        export_apply=True,
        export_animations=False,
    )
    # The bpy wheel has no meshopt or Draco, and Blender's WebP writer refuses 1-channel maps,
    # so compression happens in gltf-transform.
    import subprocess

    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024", "--simplify", "false"], check=True, cwd=ROOT)
    if not only:
        with open(INFO, "w") as f:
            json.dump(info, f, indent=1)
    print("street.glb", os.path.getsize(OUT) // 1024, "KB,", sum(v["tris"] for v in info.values()), "tris")


if __name__ == "__main__":
    main()

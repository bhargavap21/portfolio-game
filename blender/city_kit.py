"""The parts the city's buildings are put together from: windows, doors, cornices, balconies and roof
clutter, each a node in public/models/citykit.glb (and `<name>_far`, the same part cut down for distance).

Most come from two Poly Haven modular facades (CC0): the scans are decimated, their textures brought to a
neutral light tone so one part can be painted any colour in the game, and their glass removed (the game
draws glass itself, with rooms behind it). The modern pieces and the roof clutter are modelled here.

    python3 scripts/fetch-polyhaven.py models 1k modular_urban_apartments_facade modular_factory_facade
    blender -b -P blender/city_kit.py

Every part faces -y here (+z in the game). Windows and cornices are centred on x with y = 0 on the wall
face and z = 0 at the floor of their storey; corner cornices have the building's corner at the origin.
"""
import json
import math
import os
import subprocess
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import box, flat, pixels, set_pixels  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "models")
OUT = os.path.join(ROOT, "public", "models", "citykit.glb")
INFO = os.path.join(ROOT, "components", "game", "citykit.json")
TEX = int(os.environ.get("TEX", "512"))

APT, FAC = "modular_urban_apartments_facade", "modular_factory_facade"
# part: (kit, node, near triangles, far triangles, kind)
SCANS = {
    "AptWin": (APT, "window_centered_large_02", 900, 110, "window"),
    "AptPair": (APT, "window_centered_double_02", 1000, 150, "window"),
    "AptSmall": (APT, "window_centered_small_02", 560, 80, "window"),
    "AptDoor": (APT, "door_centered_small_01", 1100, 120, "door"),
    "AptCrown": (APT, "crown_standard_standard_01", 620, 90, "crown"),
    "AptCrownCorner": (APT, "crown_standard_corner_large_01", 1500, 200, "corner"),
    "LoftWin": (FAC, "window_centered_large_01", 700, 130, "window"),
    "LoftArch": (FAC, "window_centered_large_02", 700, 130, "window"),
    "LoftSmall": (FAC, "window_centered_small_02", 380, 70, "window"),
    "LoftDoor": (FAC, "door_centered_large_01", 700, 90, "door"),
    "Garage": (FAC, "door_garage_centered_01", 560, 90, "door"),
    "LoftCrown": (FAC, "crown_standard_standard_01", 60, 30, "crown"),
    "LoftCrownCorner": (FAC, "crown_standard_corner_large_01", 320, 70, "corner"),
}


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def neutral(img, mean=0.62):
    """Take a dark or coloured scan to a light grey that keeps its wear, so a tint lands where it's asked to."""
    if img.get("neutral"):
        return
    a = pixels(img)
    used = a[..., :3].max(-1) > 0.01
    lum = a[..., :3].mean(-1, keepdims=True)
    c = a[..., :3] * 0.35 + lum * 0.65
    c = c * (mean / max(1e-3, c[used].mean()))
    a[..., :3] = np.clip(mean + (c - mean) * 0.8, 0.05, 1)
    set_pixels(img, a)
    img["neutral"] = 1
    img.pack()


def shrink():
    for img in bpy.data.images:
        if img.size[0] > TEX:
            img.scale(TEX, TEX)
            img.pack()


def reduce(o, budget):
    n = tris(o)
    if n > budget:
        activate(o)
        m = o.modifiers.new("d", "DECIMATE")
        m.ratio = budget / n
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)


def far_copy(o, budget):
    c = o.copy()
    c.data = o.data.copy()
    c.name = c.data.name = o.name + "_far"
    bpy.context.scene.collection.objects.link(c)
    reduce(c, budget)
    return c


def bounds(o):
    v = np.array([v.co[:] for v in o.data.vertices])
    return v.min(0), v.max(0)


info = {}


def scan(name, kit, node, near, far, kind):
    src = bpy.data.objects[f"{kit}:{node}"]
    o = src.copy()
    o.data = src.data.copy()
    o.name = o.data.name = name
    o.parent = None
    o.matrix_world = Matrix()
    bpy.context.scene.collection.objects.link(o)
    lo, hi = bounds(o)
    shift = 3.0 if kind == "corner" else (3.0 if node.startswith("door_garage") else 1.5)
    o.data.transform(Matrix.Translation((shift, 0, 0)))
    # Glass out: remember its rectangle, which is where the game puts its own.
    glass = [i for i, m in enumerate(o.data.materials) if "glass" in m.name.lower()]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    gone = [f for f in bm.faces if f.material_index in glass]
    d = {}
    if gone:
        v = np.array([v.co[:] for f in gone for v in f.verts])
        glo, ghi = v.min(0), v.max(0)
        d["glass"] = [round(float(x), 3) for x in (glo[0], glo[2], ghi[0], ghi[2], v[:, 1].mean())]
        if name == "LoftArch":
            # An arched head: how high the opening is at its sides.
            side = v[np.abs(v[:, 0]) > ghi[0] - 0.02]
            d["spring"] = round(float(side[:, 2].max()), 3)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    reduce(o, near)
    f = far_copy(o, far)
    lo, hi = bounds(o)
    d.update(kind=kind, lo=[round(float(x), 3) for x in lo], hi=[round(float(x), 3) for x in hi], tris=[tris(o), tris(f)])
    info[name] = d


def join(name, parts, kind, far=None, bevel=0.0, glass=None):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.name = o.data.name = name
    if far is None:
        f = o.copy()
        f.data = o.data.copy()
        f.name = f.data.name = name + "_far"
        bpy.context.scene.collection.objects.link(f)
    else:
        f = join(name + "_far", far, None)
    if bevel:
        activate(o)
        m = o.modifiers.new("b", "BEVEL")
        m.width = bevel
        m.segments = 1
        m.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=m.name)
    if kind is None:
        return o
    activate(o)
    # Real-size box mapping, one unit of texture per metre.
    for ob in (o, f):
        me = ob.data
        uv = me.uv_layers.active or me.uv_layers.new(name="UVMap")
        for p in me.polygons:
            n = p.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                uv.data[li].uv = (c.y, c.z) if ax == 0 else (c.x, c.z) if ax == 1 else (c.x, c.y)
    lo, hi = bounds(o)
    d = {"kind": kind, "lo": [round(float(x), 3) for x in lo], "hi": [round(float(x), 3) for x in hi], "tris": [tris(o), tris(f)]}
    if glass:
        d["glass"] = glass
    info[name] = d
    return o


def cyl(r, h, loc, mat, n=16, rot=(0, 0, 0), r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = abs(p.normal.z) < 0.9
    return o


def modern():
    frame = flat("Frame_plain", (0.8, 0.8, 0.8), rough=0.42, metal=0.35)
    stone = flat("Stone_plain", (0.8, 0.8, 0.8), rough=0.8)
    metal = flat("Metal", (0.35, 0.36, 0.38), rough=0.45, metal=0.7)

    def rect(w, h, z, y, t, d, mat, mullions=(), transoms=()):
        """A window frame: w x h with its foot at z, its face at y, members t wide and d deep."""
        p = [
            box("f", (w, d, t), (0, y + d / 2, z + t / 2), mat),
            box("f", (w, d, t), (0, y + d / 2, z + h - t / 2), mat),
            box("f", (t, d, h - 2 * t), (-w / 2 + t / 2, y + d / 2, z + h / 2), mat),
            box("f", (t, d, h - 2 * t), (w / 2 - t / 2, y + d / 2, z + h / 2), mat),
        ]
        for x in mullions:
            p.append(box("f", (t * 0.8, d * 0.8, h - 2 * t), (x, y + d / 2, z + h / 2), mat))
        for zz, x0, x1 in transoms:
            p.append(box("f", (x1 - x0, d * 0.7, t * 0.7), ((x0 + x1) / 2, y + d / 2, zz), mat))
        return p

    # A wide aluminium window: one fixed light, one that opens, a folded sill.
    w = rect(2.3, 2.1, 0.55, 0.12, 0.065, 0.1, frame, mullions=(0.35,))
    w += rect(0.74, 1.9, 0.65, 0.09, 0.05, 0.05, frame)
    for o in w[-4:]:
        o.location.x += 0.74
    w += [box("s", (2.42, 0.3, 0.035), (0, 0.02, 0.53), frame), box("s", (2.42, 0.02, 0.1), (0, -0.12, 0.49), frame)]
    join("ModWin", w, "window", bevel=0.006, glass=[-1.1, 0.6, 1.1, 2.6, 0.17])

    # A balcony: sliding door, concrete slab with a drip edge, posts and rail with bars.
    w = rect(2.3, 2.45, 0.1, 0.12, 0.07, 0.12, frame, mullions=(0.0,))
    w += [
        box("slab", (2.9, 1.3, 0.16), (0, -0.65, 0.0), stone),
        box("lip", (2.94, 0.06, 0.22), (0, -1.3, 0.0), stone),
        box("rail", (2.86, 0.06, 0.045), (0, -1.24, 1.1), metal),
        box("low", (2.86, 0.03, 0.03), (0, -1.24, 0.19), metal),
    ]
    for sx in (-1, 1):
        w += [
            box("rail", (0.06, 1.24, 0.045), (sx * 1.4, -0.64, 1.1), metal),
            box("low", (0.03, 1.24, 0.03), (sx * 1.4, -0.64, 0.19), metal),
            box("post", (0.045, 0.045, 1.02), (sx * 1.4, -1.24, 0.6), metal),
        ]
    lite = [p.copy() for p in w]
    for p in lite:
        p.data = p.data.copy()
        bpy.context.scene.collection.objects.link(p)
    n = 24
    for i in range(1, n):
        w.append(box("bar", (0.014, 0.014, 0.9), (-1.4 + i * 2.8 / n, -1.24, 0.64), metal))
    for sx in (-1, 1):
        for i in range(1, 10):
            w.append(box("bar", (0.014, 0.014, 0.9), (sx * 1.4, -1.24 + i * 0.124, 0.64), metal))
    join("Balcony", w, "window", far=lite, glass=[-1.09, 0.17, 1.09, 2.48, 0.19])

    # Curtain wall: a storey-high panel between fins, an opaque spandrel at the slab.
    w = [
        box("fin", (0.07, 0.24, 3.0), (-1.5, -0.1, 1.5), frame),
        box("fin", (0.045, 0.12, 3.0), (0.0, -0.03, 1.5), frame),
        box("tr", (3.0, 0.12, 0.06), (0, -0.03, 0.72), frame),
        box("tr", (3.0, 0.16, 0.07), (0, -0.05, 0.0), frame),
        box("tr", (3.0, 0.09, 0.04), (0, -0.015, 2.35), frame),
        box("sp", (3.0, 0.03, 0.7), (0, 0.035, 0.37), flat("Spandrel", (0.5, 0.5, 0.5), rough=0.22, metal=0.55)),
    ]
    join("Curtain", w, "window", glass=[-1.5, 0.74, 1.5, 3.0, 0.04])

    # A steel casement with a relief panel below it, for the stone-faced towers.
    w = rect(1.7, 1.95, 0.85, 0.16, 0.055, 0.08, frame, mullions=(-0.42, 0.42), transoms=((2.25, -0.8, 0.8),))
    w += [box("s", (1.8, 0.28, 0.07), (0, 0.06, 0.82), stone), box("p", (1.7, 0.06, 0.7), (0, 0.05, 0.42), stone)]
    for i in range(5):
        w.append(box("r", (0.1, 0.07, 0.52), (-0.6 + i * 0.3, 0.02, 0.42), stone))
    join("Casement", w, "window", bevel=0.008, glass=[-0.8, 0.9, 0.8, 2.75, 0.2])

    # Three steps up to a front door, with cheek walls.
    w = [box("st", (1.9, 0.3 * (3 - i), 0.17), (0, -0.15 * (3 - i), 0.085 + i * 0.17), stone) for i in range(3)]
    for sx in (-1, 1):
        w += [box("ch", (0.22, 1.0, 0.62), (sx * 1.06, -0.5, 0.31), stone), box("cp", (0.28, 1.06, 0.07), (sx * 1.06, -0.5, 0.65), stone)]
    join("Stoop", w, "prop", bevel=0.012)


def roof():
    stone = bpy.data.materials["Stone_plain"]
    metal = bpy.data.materials["Metal"]
    wood = flat("Wood", (0.34, 0.24, 0.16), rough=0.9)
    dark = flat("Dark", (0.05, 0.05, 0.055), rough=0.7)
    grey = flat("Galv", (0.55, 0.57, 0.58), rough=0.5, metal=0.6)

    # Water tank: staves with hoops and a cone roof, on braced steel legs.
    w = [cyl(1.45, 2.7, (0, 0, 4.15), wood, 24), cyl(1.62, 1.0, (0, 0, 6.0), dark, 24, r2=0.08), box("fl", (3.1, 3.1, 0.16), (0, 0, 2.72), wood)]
    far = [cyl(1.45, 2.7, (0, 0, 4.15), wood, 10), cyl(1.62, 1.0, (0, 0, 6.0), dark, 10, r2=0.08)]
    for i in range(6):
        w.append(cyl(1.47, 0.05, (0, 0, 3.0 + i * 0.46), metal, 24))
    for sx in (-1, 1):
        for sy in (-1, 1):
            w.append(box("leg", (0.14, 0.14, 2.7), (sx * 1.15, sy * 1.15, 1.35), metal))
            far.append(box("leg", (0.16, 0.16, 2.8), (sx * 1.15, sy * 1.15, 1.4), metal))
        for a in (-1, 1):
            b = box("br", (0.05, 3.2, 0.05), (0, 0, 0), metal)
            b.rotation_euler = (a * math.atan2(2.4, 2.3), 0, 0)
            b.location = (sx * 1.15, 0, 1.35)
            w.append(b)
            b = box("br", (3.2, 0.05, 0.05), (0, 0, 0), metal)
            b.rotation_euler = (0, a * math.atan2(2.4, 2.3), 0)
            b.location = (0, sx * 1.15, 1.35)
            w.append(b)
    join("WaterTank", w, "roof", far=far)

    # Packaged air handler on a curb: louvred sides, two fans on top, a duct that turns down into the roof.
    w = [box("curb", (2.6, 1.7, 0.25), (0, 0, 0.125), dark), box("body", (2.5, 1.6, 1.25), (0, 0, 0.87), grey)]
    far = [box("body", (2.5, 1.6, 1.5), (0, 0, 0.75), grey)]
    for i in range(9):
        for s in (-1, 1):
            w.append(box("lv", (1.1, 0.03, 0.05), (-0.55, s * 0.81, 0.42 + i * 0.11), dark))
    for x in (-0.6, 0.6):
        w += [cyl(0.5, 0.14, (x, 0, 1.56), grey, 20), cyl(0.44, 0.16, (x, 0, 1.56), dark, 20), box("bl", (0.84, 0.08, 0.02), (x, 0, 1.645), grey), box("bl", (0.08, 0.84, 0.02), (x, 0, 1.645), grey)]
    w += [box("duct", (1.3, 0.6, 0.55), (1.85, 0, 0.95), grey), box("duct", (0.6, 0.62, 1.2), (2.4, 0, 0.6), grey)]
    join("AirHandler", w, "roof", far=far, bevel=0.01)

    # The stair's head: a brick-high box with a door, a lamp and a lean-to roof.
    w = [box("b", (2.6, 3.2, 2.5), (0, 0, 1.25), stone), box("r", (2.9, 3.5, 0.14), (0, 0, 2.57), dark), box("d", (0.95, 0.05, 2.05), (0, -1.61, 1.05), metal), box("k", (0.05, 0.1, 0.16), (0.36, -1.66, 1.05), grey), box("l", (0.26, 0.14, 0.12), (0, -1.68, 2.25), grey)]
    join("StairHead", w, "roof", bevel=0.01)

    # Vents: a cluster of pipes and a mushroom fan.
    w = [cyl(0.07, 1.1, (0, 0, 0.55), grey, 10), cyl(0.06, 0.7, (0.35, 0.1, 0.35), dark, 10), cyl(0.09, 0.1, (0, 0, 1.12), dark, 10), cyl(0.28, 0.4, (1.1, -0.2, 0.2), grey, 14), cyl(0.46, 0.22, (1.1, -0.2, 0.5), grey, 14, r2=0.3), box("b", (0.8, 0.8, 0.12), (1.1, -0.2, 0.06), dark)]
    join("Vents", w, "roof")

    # A dish and an aerial.
    w = [cyl(0.03, 3.4, (0, 0, 1.7), metal, 8)]
    for i, l in enumerate((1.1, 0.9, 0.75, 0.6, 0.5)):
        w.append(box("el", (l, 0.02, 0.02), (0, 0, 2.3 + i * 0.22), metal))
    d = cyl(0.42, 0.14, (0.75, -0.18, 0.95), grey, 18, rot=(math.radians(60), 0, 0), r2=0.12)
    w += [d, cyl(0.03, 0.9, (0.75, 0, 0.45), metal, 8)]
    join("Aerial", w, "roof")

    # A billboard frame; the game puts the poster on it.
    w = [box("p", (7.0, 0.12, 3.4), (0, 0, 3.0), dark), box("w", (7.2, 0.7, 0.05), (0, -0.4, 1.2), grey)]
    for x in (-2.8, 0, 2.8):
        w += [box("l", (0.14, 0.14, 4.6), (x, 0.16, 2.3), metal)]
        b = box("st", (0.1, 0.1, 3.6), (0, 0, 0), metal)
        b.rotation_euler = (math.radians(-38), 0, 0)
        b.location = (x, 1.25, 1.42)
        w.append(b)
        w += [box("a", (0.04, 0.9, 0.04), (x, -0.5, 4.75), metal), box("lamp", (0.4, 0.16, 0.1), (x, -0.95, 4.72), grey)]
    join("Billboard", w, "roof")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for kit in (APT, FAC):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, kit, kit + ".gltf"))
        for o in set(bpy.data.objects) - before:
            if o.type == "MESH":
                o.name = f"{kit}:{o.name}"
    for img in bpy.data.images:
        if "_diff_" in img.name or img.name.endswith("_diff"):
            neutral(img)
    shrink()
    for name, a in SCANS.items():
        scan(name, *a)
    for m in bpy.data.materials:
        for key, new in {
            f"{APT}_objects": "Frame_apt", f"{APT}_trim_02": "Stone_crown", f"{APT}_trim_01": "Stone_apt", f"{FAC}_windows": "Frame_loft",
            f"{FAC}_trim_01": "Stone_loft", f"{FAC}_brick_doors": "Door_loft", f"{FAC}_garage": "Garage",
        }.items():
            if m.name == key:
                m.name = new
    for o in [o for o in bpy.data.objects if ":" in o.name or o.type != "MESH"]:
        bpy.data.objects.remove(o)
    modern()
    roof()
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    if os.environ.get("BLEND"):
        bpy.ops.wm.save_as_mainfile(filepath=os.environ["BLEND"])
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True, export_apply=True, export_animations=False)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", str(TEX), "--simplify", "false", "--join", "false", "--instance", "false", "--flatten", "false", "--palette", "false"], check=True, cwd=ROOT)
    with open(INFO, "w") as f:
        json.dump(info, f, indent=1)
    print("citykit.glb", os.path.getsize(OUT) // 1024, "KB")
    for k, v in info.items():
        print(k, v["tris"], v.get("glass"), v.get("spring"))


main()

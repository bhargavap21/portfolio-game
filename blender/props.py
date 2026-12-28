"""Street furniture and the city car. Each prop is its own baked node in props.glb; the car's paint is a
separate plain-material node so the game can colour each car."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import materials as M  # noqa: E402
from atlas import bake_atlas, export_glb  # noqa: E402
from common import box, reset  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
RES = int(os.environ.get("RES", "512"))
rng = random.Random(9)


def cyl(r, depth, loc, mat, verts=16, rot=(0, 0, 0), r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.active_object
    o.data.materials.append(mat)
    return o


def bevel(o, w=0.03, seg=2):
    m = o.modifiers.new("bevel", "BEVEL")
    m.width = w
    m.segments = seg
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="bevel")
    return o


def streetlamp(m):
    parts = [cyl(0.12, 0.3, (0, 0, 0.15), m["metal_dark"], 12), cyl(0.06, 5.6, (0, 0, 3.0), m["metal_dark"], 12)]
    arm = cyl(0.04, 1.4, (0.6, 0, 5.7), m["metal_dark"], 8, rot=(0, math.pi / 2, 0))
    parts += [arm, bevel(box("head", (0.6, 0.28, 0.14), (1.25, 0, 5.65), m["metal_dark"]), 0.04)]
    bulb = box("LampGlow", (0.45, 0.2, 0.03), (1.25, 0, 5.57), m["glow"])
    return parts, [bulb]


def bench(m):
    parts = []
    for i in range(3):
        parts.append(bevel(box("slat", (1.8, 0.12, 0.04), (0, -0.15 + i * 0.15, 0.45), m["wood"]), 0.01))
    for i in range(2):
        b = bevel(box("back", (1.8, 0.04, 0.11), (0, 0.22, 0.6 + i * 0.15), m["wood"]), 0.01)
        parts.append(b)
    for sx in (-0.75, 0.75):
        parts.append(box("leg", (0.06, 0.5, 0.45), (sx, 0, 0.22), m["metal_dark"]))
        parts.append(box("legb", (0.06, 0.05, 0.45), (sx, 0.24, 0.6), m["metal_dark"]))
    return parts, []


def hydrant(m):
    return [cyl(0.14, 0.6, (0, 0, 0.3), m["red"], 16), cyl(0.17, 0.08, (0, 0, 0.04), m["red"], 16),
            cyl(0.12, 0.12, (0, 0, 0.66), m["red"], 16, r2=0.04), cyl(0.05, 0.36, (0, 0, 0.42), m["red"], 8, rot=(0, math.pi / 2, 0)),
            cyl(0.06, 0.3, (0, 0, 0.42), m["red"], 8, rot=(math.pi / 2, 0, 0))], []


def trashcan(m):
    return [cyl(0.28, 0.85, (0, 0, 0.43), m["green"], 20), cyl(0.31, 0.06, (0, 0, 0.88), m["metal_dark"], 20)], []


def tree(m):
    parts = [cyl(0.16, 3.2, (0, 0, 1.6), m["bark"], 10, r2=0.1)]
    for i in range(9):
        a = i / 9 * math.tau
        r = 0.6 + rng.random() * 0.5
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rng.uniform(0.9, 1.4),
                                              location=(math.cos(a) * r, math.sin(a) * r, 3.4 + rng.uniform(-0.3, 0.9)))
        o = bpy.context.active_object
        d = o.modifiers.new("d", "DISPLACE")
        tex = bpy.data.textures.new(f"n{i}", "CLOUDS")
        tex.noise_scale = 0.5
        d.texture = tex
        d.strength = 0.35
        bpy.ops.object.modifier_apply(modifier="d")
        bpy.ops.object.shade_flat()
        o.data.materials.append(m["leaf"])
        parts.append(o)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.5, location=(0, 0, 4.4))
    top = bpy.context.active_object
    top.data.materials.append(m["leaf"])
    parts.append(top)
    return parts, []


def traffic_light(m):
    parts = [cyl(0.08, 4.6, (0, 0, 2.3), m["metal_dark"], 12), cyl(0.05, 2.8, (1.4, 0, 4.4), m["metal_dark"], 8, rot=(0, math.pi / 2, 0)),
             bevel(box("housing", (0.35, 0.3, 1.0), (2.6, 0, 3.85), m["metal_dark"]), 0.04)]
    lights = []
    for i, key in enumerate(("light_red", "light_amber", "light_green")):
        lights.append(cyl(0.11, 0.04, (2.6, -0.16, 4.18 - i * 0.32), m[key], 16, rot=(math.pi / 2, 0, 0)))
        lights[-1].name = key
    return parts, lights


def car(m):
    """Front faces -Y in Blender (= +Z in the game, matching Traffic.tsx)."""
    paint = []
    body = bevel(box("CarPaint", (1.9, 4.3, 0.62), (0, 0, 0.62), m["paint"]), 0.16, 3)
    cabin = bevel(box("CarPaintCabin", (1.68, 2.2, 0.55), (0, 0.25, 1.18), m["paint"]), 0.14, 3)
    paint += [body, cabin]
    glass_parts = []
    for y, sx in ((-0.87, 1.55), (1.37, 1.55)):
        g = box("win", (sx, 0.04, 0.42), (0, y, 1.2), m["window"])
        g.rotation_euler = (math.radians(28 if y < 0 else -28), 0, 0)
        glass_parts.append(g)
    for sx in (-0.85, 0.85):
        glass_parts.append(box("side_win", (0.03, 1.9, 0.4), (sx, 0.25, 1.2), m["window"]))
    parts = glass_parts
    for sx in (-0.86, 0.86):
        for sy in (-1.35, 1.38):
            parts.append(cyl(0.36, 0.26, (sx, sy, 0.36), m["tire"], 20, rot=(0, math.pi / 2, 0)))
            parts.append(cyl(0.22, 0.27, (sx, sy, 0.36), m["rim"], 12, rot=(0, math.pi / 2, 0)))
    parts.append(box("bumper_f", (1.95, 0.18, 0.22), (0, -2.18, 0.4), m["trim"]))
    parts.append(box("bumper_r", (1.95, 0.18, 0.22), (0, 2.18, 0.4), m["trim"]))
    parts.append(box("grille", (0.9, 0.04, 0.18), (0, -2.16, 0.68), m["trim"]))
    lights = []
    for sx in (-0.7, 0.7):
        h = box("Headlight", (0.38, 0.05, 0.13), (sx, -2.16, 0.78), m["headlight"])
        t = box("Taillight", (0.38, 0.05, 0.12), (sx, 2.16, 0.8), m["taillight"])
        lights += [h, t]
    for o in paint:
        bpy.ops.object.select_all(action="DESELECT")
    return parts, lights + paint


def main():
    reset()
    m = {
        "metal_dark": M.flat("metal_dark", (0.08, 0.09, 0.1), 0.45, 0.7),
        "wood": M.wood_planks("bench_wood", (0.35, 0.2, 0.1), (0.5, 0.3, 0.16), 0.06),
        "red": M.flat("hydrant_red", (0.65, 0.07, 0.05), 0.5),
        "green": M.flat("bin_green", (0.1, 0.28, 0.16), 0.55, 0.3),
        "bark": M.fabric("bark", (0.25, 0.16, 0.1), 30),
        "leaf": M.fabric("leaves", (0.16, 0.36, 0.13), 6),
        "glow": M.emissive("lamp_glow", (1.0, 0.86, 0.62), 3.0),
        "light_red": M.emissive("light_red", (1.0, 0.1, 0.05), 3.0),
        "light_amber": M.flat("light_amber", (0.35, 0.22, 0.02), 0.3),
        "light_green": M.flat("light_green", (0.02, 0.25, 0.08), 0.3),
        "paint": M.flat("paint", (0.85, 0.85, 0.85), 0.25, 0.4),
        "window": M.flat("car_window", (0.03, 0.05, 0.08), 0.05, 0.3),
        "tire": M.fabric("tire", (0.04, 0.04, 0.045), 80),
        "rim": M.flat("rim", (0.7, 0.7, 0.72), 0.25, 1.0),
        "trim": M.flat("trim_black", (0.05, 0.05, 0.05), 0.6),
        "headlight": M.emissive("headlight", (1.0, 0.97, 0.85), 2.0),
        "taillight": M.emissive("taillight", (1.0, 0.08, 0.05), 2.0),
    }
    exported = []
    for name, fn in (("StreetLamp", streetlamp), ("Bench", bench), ("Hydrant", hydrant), ("TrashCan", trashcan),
                     ("Tree", tree), ("TrafficLight", traffic_light), ("Car", car)):
        parts, keep = fn(m)
        root = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(root)
        baked = bake_atlas(parts, f"{name}Body", res=RES, ao_distance=0.5, samples=16)
        baked.parent = root
        for k in keep:
            k.parent = root
        exported += [root, baked, *keep]
        print("baked", name)
    os.makedirs(OUT, exist_ok=True)
    export_glb(os.path.join(OUT, "props.glb"), exported)
    print("exported props.glb")


main()

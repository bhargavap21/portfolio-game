"""Street furniture and the city car. Prop bodies share a baked atlas in props.glb.
The car's paint stays separate so the game can colour each car."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import materials as M  # noqa: E402
from atlas import bake_atlas, export_glb, share_prop_atlas  # noqa: E402
from common import box, reset  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
RES = int(os.environ.get("RES", "512"))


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


def traffic_light(m):
    parts = [cyl(0.08, 4.6, (0, 0, 2.3), m["metal_dark"], 12), cyl(0.05, 2.8, (1.4, 0, 4.4), m["metal_dark"], 8, rot=(0, math.pi / 2, 0)),
             bevel(box("housing", (0.35, 0.3, 1.0), (2.6, 0, 3.85), m["metal_dark"]), 0.04)]
    lights = []
    for i, key in enumerate(("light_red", "light_amber", "light_green")):
        lights.append(cyl(0.11, 0.04, (2.6, -0.16, 4.18 - i * 0.32), m[key], 16, rot=(math.pi / 2, 0, 0)))
        lights[-1].name = key
    return parts, lights


def car_loft(name, sections, material):
    """Smooth a shell around profiled cross-sections, with the front at -Y."""
    vertices = []
    profile = ((-0.73, 0), (-0.94, 0.16), (-1.0, 0.58), (-0.86, 0.88),
               (-0.52, 0.98), (0.52, 0.98), (0.86, 0.88), (1.0, 0.58),
               (0.94, 0.16), (0.73, 0))
    for y, width, bottom, top in sections:
        vertices.extend((x * width, y, bottom + z * (top - bottom)) for x, z in profile)
    n = len(profile)
    faces = [tuple(reversed(range(n)))]
    for i in range(len(sections) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(range(len(vertices) - n, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    subdiv = obj.modifiers.new("Curved body panels", "SUBSURF")
    subdiv.levels = 2
    bpy.ops.object.modifier_apply(modifier=subdiv.name)
    for face in mesh.polygons:
        face.use_smooth = True
    return obj


def join_car_parts(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


def car(m):
    """Original liftback, with curved panels and textured trim baked separately."""
    body = car_loft("CarPaint", [
        (-2.19, 0.75, 0.36, 0.74), (-2.1, 0.88, 0.27, 0.81),
        (-1.74, 0.96, 0.25, 0.89), (-1.15, 0.96, 0.24, 0.92),
        (-0.53, 0.97, 0.24, 0.99), (0.65, 0.97, 0.24, 1.00),
        (1.32, 0.97, 0.27, 0.94), (1.93, 0.90, 0.29, 0.89),
        (2.14, 0.78, 0.38, 0.81),
    ], m["paint"])
    canopy = car_loft("CarGlass", [
        (-1.08, 0.74, 0.84, 0.94), (-0.66, 0.78, 0.87, 1.26),
        (-0.2, 0.75, 0.90, 1.48), (0.55, 0.73, 0.89, 1.46),
        (1.00, 0.72, 0.88, 1.29), (1.56, 0.66, 0.85, 0.96),
    ], m["window"])
    roof = car_loft("roof_panel", [
        (-0.45, 0.49, 1.33, 1.43), (-0.16, 0.55, 1.38, 1.49),
        (0.34, 0.55, 1.38, 1.48), (0.68, 0.50, 1.34, 1.43),
    ], m["paint"])
    parts, headlights, taillights, paint = [], [], [], [body, roof]
    shaft = (0, math.pi / 2, 0)
    for side in (-1, 1):
        x = side * 0.82
        for y in (-1.36, 1.32):
            cutter = cyl(0.405, 0.72, (x, y, 0.36), m["trim"], 40, rot=shaft)
            modifier = body.modifiers.new("Wheel opening", "BOOLEAN")
            modifier.operation = "DIFFERENCE"
            modifier.object = cutter
            bpy.context.view_layer.objects.active = body
            bpy.ops.object.modifier_apply(modifier=modifier.name)
            bpy.data.objects.remove(cutter, do_unlink=True)
            tire = bevel(cyl(0.355, 0.23, (x, y, 0.36), m["tire"], 36, rot=shaft), 0.035, 3)
            parts.extend([tire, cyl(0.25, 0.035, (side * 0.94, y, 0.36), m["trim"], 28, rot=shaft)])
            for k in range(5):
                theta = 2 * math.pi * k / 5
                spoke = bevel(box("alloy_spoke", (0.018, 0.058, 0.20),
                                  (side * 0.963, y + 0.105 * math.sin(theta), 0.36 + 0.105 * math.cos(theta)), m["rim"]), 0.009)
                spoke.rotation_euler.x = -theta
                parts.append(spoke)
            parts.append(cyl(0.065, 0.027, (side * 0.971, y, 0.36), m["rim"], 20, rot=shaft))
        paint.append(bevel(box("mirror_shell", (0.21, 0.22, 0.115), (side * 0.9, -0.62, 1.10), m["paint"]), 0.04, 3))
        parts.append(box("mirror_stem", (0.16, 0.07, 0.053), (side * 0.82, -0.63, 1.065), m["trim"]))
        parts.append(bevel(box("door_pull", (0.026, 0.15, 0.026), (side * 0.91, 0.44, 0.86), m["rim"]), 0.01))
        headlights.append(bevel(box("projector_strip", (0.36, 0.10, 0.061), (side * 0.49, -2.13, 0.72), m["headlight"]), 0.019))
        taillights.append(bevel(box("rear_light_strip", (0.40, 0.08, 0.066), (side * 0.47, 2.08, 0.76), m["taillight"]), 0.018))
    parts.extend([
        bevel(box("lower_intake", (1.09, 0.12, 0.17), (0, -2.125, 0.46), m["trim"]), 0.045, 3),
        bevel(box("rear_diffuser", (1.27, 0.12, 0.14), (0, 2.075, 0.46), m["trim"]), 0.04, 3),
        box("plate", (0.37, 0.022, 0.13), (0, 2.12, 0.65), m["plate"]),
    ])
    for i in range(4):
        parts.append(box("intake_bar", (0.89, 0.018, 0.012), (0, -2.19, 0.405 + i * 0.031), m["rim"]))
    return parts, [canopy, join_car_parts(paint, "CarPaint"),
                   join_car_parts(headlights, "Headlight"), join_car_parts(taillights, "Taillight")]


def main():
    reset()
    m = {
        "metal_dark": M.flat("metal_dark", (0.08, 0.09, 0.1), 0.45, 0.7),
        "wood": M.wood_planks("bench_wood", (0.35, 0.2, 0.1), (0.5, 0.3, 0.16), 0.06),
        "red": M.flat("hydrant_red", (0.65, 0.07, 0.05), 0.5),
        "green": M.flat("bin_green", (0.1, 0.28, 0.16), 0.55, 0.3),
        "glow": M.emissive("lamp_glow", (1.0, 0.86, 0.62), 3.0),
        "light_red": M.emissive("light_red", (1.0, 0.1, 0.05), 3.0),
        "light_amber": M.flat("light_amber", (0.35, 0.22, 0.02), 0.3),
        "light_green": M.flat("light_green", (0.02, 0.25, 0.08), 0.3),
        "paint": M.flat("paint", (0.85, 0.85, 0.85), 0.25, 0.4),
        "window": M.flat("car_window", (0.03, 0.05, 0.08), 0.05, 0.3),
        "tire": M.fabric("tire", (0.04, 0.04, 0.045), 80),
        "rim": M.flat("rim", (0.7, 0.7, 0.72), 0.25, 1.0),
        "plate": M.flat("plate", (0.71, 0.73, 0.7), 0.6),
        "trim": M.flat("trim_black", (0.05, 0.05, 0.05), 0.6),
        "headlight": M.emissive("headlight", (1.0, 0.97, 0.85), 2.0),
        "taillight": M.emissive("taillight", (1.0, 0.08, 0.05), 2.0),
    }
    exported = []
    prop_bodies = []
    for name, fn in (("StreetLamp", streetlamp), ("Bench", bench), ("Hydrant", hydrant), ("TrashCan", trashcan),
                     ("TrafficLight", traffic_light), ("Car", car)):
        parts, keep = fn(m)
        root = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(root)
        baked = bake_atlas(parts, f"{name}Body", res=RES, ao_distance=0.5, samples=16)
        baked.parent = root
        if name != "Car":
            prop_bodies.append(baked)
        for k in keep:
            k.parent = root
        exported += [root, baked, *keep]
        print("baked", name)
    share_prop_atlas(prop_bodies, RES)
    os.makedirs(OUT, exist_ok=True)
    export_glb(os.path.join(OUT, "props.glb"), exported)
    print("exported props.glb")


main()

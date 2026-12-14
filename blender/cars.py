"""The city's cars: six CC-BY models by Daniel Zhabotinsky (Sketchfab), normalised into one cars.glb.

The downloads are not committed. Fetch them into CARS_SRC (default /tmp/sfdl) as <uid>.glb with a
Sketchfab API token, then run:  python blender/cars.py && npm run cars:pack

Per car the script:
- bakes every node transform into the meshes and turns the car to face +z with its left side on +x
  (the game's model space), wheels on the ground at y = 0, centred on its body;
- drops the badge sheet (some badges look like real makers' logos);
- joins the body into one mesh and each corner's wheel (tyre, rim, caliper) into its own node with
  its origin at the hub, so the game can spin and steer it;
- renames the paint to Paint_<id> (a flat colour the game replaces per car) and gives the head and
  brake lamps their own materials (Headlight, Brakelight) so they can glow;
- prints the measured wheel positions and body box for components/game/vehicles.ts.
"""
import json
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import reset  # noqa: E402

SRC = os.environ.get("CARS_SRC", "/tmp/sfdl")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models", "cars.raw.glb")

# id, Sketchfab uid, title (for the credits)
CARS = [
    ("kiri", "5c17c582ef9549798f694b660feea42a", "Kiri '86"),
    ("phoenix", "955edc733c6d44fabc0ad7c246a15896", "Phoenix 455 '71"),
    ("lasley", "1269720ec7b84c899eac77c1d325141e", "Lasley '67"),
    ("bokaroo", "22015d1863d6455aa31cfd738b972c50", "Bokaroo '67"),
    ("doutrive", "30700a84311c4bea9ef722f0773ce92a", "Doutrive '78"),
    ("canyon", "9e8f92a215784f3d8aaaaeab1bef54c4", "Canyon '75 Taxi"),
]

CORNER = re.compile(r"(?:Wheel|WheelStock|CaliperStock)_(FL|FR|RL|RR)", re.I)
ORDER = ["FL", "FR", "RL", "RR"]


def shared_mat(name, src):
    m = bpy.data.materials.get(name)
    if m is None:
        m = src.copy()
        m.name = name
    return m


def build(cid, uid):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, uid + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = []
    for o in new:
        if o.type != "MESH":
            continue
        chain, p = [o.name], o.parent
        while p:
            chain.append(p.name)
            p = p.parent
        o["chain"] = " ".join(chain)
        meshes.append(o)
    turn = Matrix.Rotation(-math.pi / 2, 4, "Z")  # front +x -> -y in Blender, i.e. +z in glTF
    for o in meshes:
        o.data = o.data.copy()
        o.data.transform(turn @ o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)

    body, wheels = [], {k: [] for k in ORDER}
    for o in meshes:
        chain = o["chain"]
        if "Badge" in chain:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        hit = CORNER.search(chain)
        if hit:
            wheels[hit.group(1).upper()].append(o)
            continue
        for slot in o.material_slots:
            m = slot.material
            if m is None:
                continue
            if "bodymat" in m.name.lower():
                slot.material = shared_mat(f"Paint_{cid}", m)
            elif m.name.startswith("UCB_Lights_and_Glass") and "Transperent" not in m.name:
                if re.search(r"Brakelight", chain, re.I):
                    slot.material = shared_mat("Brakelight", m)
                elif re.search(r"Headlights?(?!_?Glass)", chain, re.I) and "Bumper" not in chain:
                    slot.material = shared_mat("Headlight", m)
        body.append(o)

    def join(objs, name):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        j = bpy.context.active_object
        j.name = name
        j.data.name = name
        return j

    b = join(body, f"{cid}_Body")
    ws = {k: join(v, f"{cid}_Wheel_{k}") for k, v in wheels.items()}

    def bounds(o):
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])

    lo, hi = bounds(b)
    ground = min(bounds(w)[0].z for w in ws.values())
    shift = Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -ground))
    for o in [b, *ws.values()]:
        o.data.transform(shift)
    lo, hi = bounds(b)

    root = bpy.data.objects.new(f"car_{cid}", None)
    bpy.context.scene.collection.objects.link(root)
    b.parent = root
    info = {"wheels": [], "radius": 0.0}
    for k in ORDER:
        w = ws[k]
        wl, wh = bounds(w)
        c = (wl + wh) / 2
        w.data.transform(Matrix.Translation(-c))
        w.location = c
        w.parent = root
        # Blender (x, y, z) -> glTF (x, z, -y)
        info["wheels"].append([round(c.x, 3), round(c.z, 3), round(-c.y, 3)])
        info["radius"] = max(info["radius"], round((wh.z - wl.z) / 2, 3))
    info["half"] = [round((hi.x - lo.x) / 2, 3), round((hi.z - lo.z) / 2, 3), round((hi.y - lo.y) / 2, 3)]
    info["height"] = round(hi.z, 3)
    return root, info


def main():
    reset()
    roots, report = [], {}
    for cid, uid, _ in CARS:
        root, info = build(cid, uid)
        roots.append(root)
        report[cid] = info
    objs = [o for o in bpy.data.objects]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=85,
        export_yup=True,
    )
    print("CARS " + json.dumps(report))


main()

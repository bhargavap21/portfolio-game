"""Bakes the light in every landmark's room: lamps, bounce and the furniture's shadows, onto the floor,
ceiling and walls. One small WebP per room, public/textures/interior/light/<id>.webp, laid out by
`lightAtlas` in components/game/Interior.tsx.

It lights exactly what the game builds, so record the rooms first and re-run after moving anything:

  npm run build && node scripts/dump-rooms.cjs && python -I blender/bake_rooms.py [mobius uw ...]
  SAMPLES=32 for a quick look."""
import base64
import json
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, ".cache", "rooms")
OUT = os.path.join(ROOT, "public", "textures", "interior", "light")
WIDTH = 1024
SAMPLES = int(os.environ.get("SAMPLES", 160))
LIGHT_RANGE = 4  # the brightest value the file can hold; Interior.tsx multiplies by the same
MEAN = 0.95  # every room is exposed so its floor and walls average this, to match the live lamps on the furniture
SOFTEN = 0.72  # under 1 lifts the dark corners and holds back the pools, as an eye indoors does
Y_UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
WHITE_BALANCE = 0.55  # how far warm lamps and wood bounce are pulled back to white


def array(s, kind):
    return np.frombuffer(base64.b64decode(s), dtype=kind)


def mesh_of(geo, name):
    pos = array(geo["pos"], np.float32)
    n = len(pos) // 3
    idx = array(geo["index"], np.uint32) if geo["index"] else np.arange(n, dtype=np.uint32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n)
    me.vertices.foreach_set("co", pos)
    me.loops.add(len(idx))
    me.loops.foreach_set("vertex_index", idx.astype(np.int32))
    me.polygons.add(len(idx) // 3)
    me.polygons.foreach_set("loop_start", np.arange(0, len(idx), 3, dtype=np.int32))
    if geo["uv"]:
        layer = me.uv_layers.new(name="light")
        layer.data.foreach_set("uv", array(geo["uv"], np.float32).reshape(-1, 2)[idx].ravel())
    me.update(calc_edges=True)
    return me


def material(item, image):
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    if item["emit"]:
        sh = nt.nodes.new("ShaderNodeEmission")
        sh.inputs["Color"].default_value = (*item["emit"], 1)
        sh.inputs["Strength"].default_value = 1.2
    else:
        sh = nt.nodes.new("ShaderNodeBsdfDiffuse")
        sh.inputs["Color"].default_value = (*[min(0.85, max(0.02, c)) for c in item["color"]], 1)
    nt.links.new(sh.outputs[0], out.inputs[0])
    if image:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.nodes.active = tex
    return m


def lamps(room):
    warm = [((int(room["lamp"][i : i + 2], 16) / 255) + 0.055) / 1.055 for i in (1, 3, 5)]
    warm = [w**2.4 for w in warm]
    for i, l in enumerate(room["lamps"]):
        kind = "AREA" if l["kind"] == "area" else "SPOT"
        d = bpy.data.lights.new(f"lamp{i}", kind)
        d.energy = l["power"]
        d.color = warm
        ob = bpy.data.objects.new(d.name, d)
        bpy.context.collection.objects.link(ob)
        x, y, z = l["at"]
        ob.location = (x, -z, y - 0.012)
        if kind == "AREA":
            d.shape = "RECTANGLE"
            d.size, d.size_y = l["size"]
            ob.rotation_euler = (0, 0, l.get("rot") or 0)
        else:
            d.spot_size, d.spot_blend, d.shadow_soft_size = 1.15, 0.9, 0.05
            tx, ty, tz = l["to"]
            ob.rotation_euler = (Vector((tx, -tz, ty)) - ob.location).to_track_quat("-Z", "Y").to_euler()


def smooth(px, atlas, h, steps, keep):
    """Take the grain out inside each surface with an edge-keeping blur, wider for more `steps`."""
    k = WIDTH / atlas["w"]
    for ax, ay, w, d in atlas["at"].values():
        x0, x1, y0, y1 = round(ax * k), round((ax + w) * k), round(ay * k), min(h, round((ay + d) * k))
        a = px[y0:y1, x0:x1]
        iy, ix = np.arange(a.shape[0]), np.arange(a.shape[1])
        near = lambda dy, dx: a[np.clip(iy + dy, 0, len(iy) - 1)][:, np.clip(ix + dx, 0, len(ix) - 1)]
        # Lone bright dots first: no texel may outshine the median of its neighbours by much.
        ring = np.median([near(dy, dx) for dy in (-2, 0, 2) for dx in (-2, 0, 2)], axis=0)
        a = np.minimum(a, ring * 1.25 + 0.01)
        for step in steps:
            ref = np.log(a.mean(2) + 0.03)
            total, weight = a * 0, a[..., :1] * 0
            for dy in (-2, -1, 0, 1, 2):
                for dx in (-2, -1, 0, 1, 2):
                    s = near(dy * step, dx * step)
                    c = np.exp(-(dx * dx + dy * dy) / 3 - ((np.log(s.mean(2) + 0.03) - ref) / keep) ** 2)[..., None]
                    total, weight = total + s * c, weight + c
            a = total / weight
        px[y0:y1, x0:x1] = a
    return px


def bake(room):
    t = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = SAMPLES
    sc.cycles.max_bounces = sc.cycles.diffuse_bounces = 5
    sc.cycles.sample_clamp_indirect = 6
    sc.render.bake.margin = 2
    sc.world = bpy.data.worlds.new("w")
    atlas = room["atlas"]
    h = round(WIDTH * atlas["h"] / atlas["w"])
    image = bpy.data.images.new("light", WIDTH, h, float_buffer=True)
    meshes = [mesh_of(g, f"g{i}") for i, g in enumerate(room["geos"])]
    shell = []
    for item in room["items"]:
        if item["glass"]:
            continue
        me = meshes[item["geo"]]
        mat = material(item, image if item["bake"] else None)
        for a in item["mats"]:
            ob = bpy.data.objects.new("o", me)
            bpy.context.collection.objects.link(ob)
            if item["bake"]:  # its own mesh, and joined below
                me.materials.append(mat)
            else:
                if not me.materials:
                    me.materials.append(None)
                ob.material_slots[0].link = "OBJECT"
                ob.material_slots[0].material = mat
            ob.matrix_world = Y_UP @ Matrix(np.array(a).reshape(4, 4).T.tolist())
            if item["bake"]:
                shell.append(ob)
    lamps(room)
    bpy.context.view_layer.update()
    # One object, one bake: each separate bake would prepare the whole scene again.
    for ob in shell:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = shell[0]
    bpy.ops.object.join()
    # Lamplight and its shadows stay sharp; the bounce is soft by nature and noisy, so it is blurred much more.
    px = 0
    for part, steps, keep in (("DIRECT", (1, 2), 0.25), ("INDIRECT", (1, 2, 4, 8), 0.5)):
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={part})
        a = np.empty(WIDTH * h * 4, np.float32)
        image.pixels.foreach_get(a)
        px = px + smooth(a.reshape(h, WIDTH, 4)[..., :3].copy(), atlas, h, steps, keep)
    k = WIDTH / atlas["w"]
    part = {n: px[int(y * k) : int((y + b) * k), int(x * k) : int((x + a) * k)] for n, (x, y, a, b) in atlas["at"].items()}
    raw = float(part["floor"].mean())
    lum = np.maximum(px.mean(2, keepdims=True), 1e-4)
    px += (lum - px) * WHITE_BALANCE
    px *= lum ** (SOFTEN - 1)
    px *= MEAN / np.mean([part[n].mean() for n in ("floor", "back", "left", "right")])
    v = np.clip(px / LIGHT_RANGE, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)
    # Half a step of noise: a wall's slow falloff shows bands without it.
    v = v * 255 + np.random.default_rng(1).uniform(-0.5, 0.5, v.shape[:2])[..., None]
    im = Image.fromarray(np.clip(v.round(), 0, 255).astype(np.uint8)[::-1])
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, room["id"] + ".webp")
    im.save(path, quality=86, method=6)
    print(f"{room['id']:<11} floor before exposure {raw:4.2f}  now", {n: round(float(p.mean()), 2) for n, p in part.items()}, f"{os.path.getsize(path) // 1024} KB  {time.time() - t:.0f}s", flush=True)


args = [a for a in sys.argv[1:] if not a.startswith("-")]
for name in args or sorted(f[:-5] for f in os.listdir(SRC) if f.endswith(".json")):
    with open(os.path.join(SRC, name + ".json")) as f:
        bake(json.load(f))

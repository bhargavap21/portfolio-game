"""More green for the city, from Poly Haven scans (CC0): two street trees beside the jacaranda, a bush and a
planter's worth of flowers. Written to public/models/greens.glb.

  python3 scripts/fetch-polyhaven.py models 1k tree_small_02 fir_sapling_medium flower_gazania
  .bpy/bin/python -I blender/greens.py

The trees are made like trees.py makes the jacaranda: the real crown is rendered in small cubes, and rebuilt
from cards that carry those pictures. The bush reuses the first tree's pictures.
The flowers are small enough to keep their real leaves.
"""
import math
import os
import random
import subprocess
import sys

import bpy
import mathutils
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import trees as T  # noqa: E402

CACHE = os.path.join(T.ROOT, ".cache", "polyhaven", "models")
OUT = os.path.join(T.ROOT, "public", "models", "greens.glb")
PARTS = os.path.join(T.TMP, "greens")

TREES = {
    # node: scan, mesh, leaf material, height (m), sideways squeeze, cube size (m), cards, light on the bake
    "TreeB": dict(src="tree_small_02", mesh="tree_small_02_LOD0", leaves="leaves", h=7.2, squeeze=1.0, size=1.7, cards=230, gain=1.5, wood=5000, up=1.0),
    "Conifer": dict(src="fir_sapling_medium", mesh="fir_sapling_medium_a_LOD0", leaves="twigs", h=10.5, squeeze=0.9, size=1.5, cards=330, gain=1.7, wood=3500, up=0.5),
}


def fresh(src):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, src, f"{src}.gltf"))


def only(names):
    keep = [bpy.data.objects[n] for n in names]
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    return keep


def coords(me):
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def save(name, objs):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    for o in objs:
        o.parent = root
    for o in list(bpy.data.objects):
        if o.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(o, do_unlink=True)
    f = os.path.join(PARTS, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=f, export_format="GLB", export_image_format="AUTO", export_yup=True, export_apply=True)
    print(name, sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons), "triangles")
    return f


def tree(name, c):
    fresh(c["src"])
    (src,) = only([c["mesh"]])
    src.location = (0, 0, 0)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = src
    src.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    parts = list(bpy.context.selected_objects)
    leaves = next(p for p in parts if p.data.materials[0].name.endswith(c["leaves"]))
    wood = [p for p in parts if p is not leaves]
    select(parts)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    lo = min(coords(p.data)[:, 2].min() for p in parts)
    hi = max(coords(p.data)[:, 2].max() for p in parts)
    foot = np.concatenate([coords(p.data) for p in wood])
    foot = foot[foot[:, 2] < lo + 0.15].mean(axis=0)
    k = c["h"] / (hi - lo)
    m = mathutils.Matrix.Diagonal((c["squeeze"], c["squeeze"], 1, 1)) @ mathutils.Matrix.Scale(k, 4) @ mathutils.Matrix.Translation((-foot[0], -foot[1], -lo))
    for p in parts:
        p.data.transform(m)
    # Pictures of the densest parts of the crown, well apart from each other.
    lv = coords(leaves.data)[::40]
    random.seed(9)
    dens = sorted(((-(np.abs(lv - lv[i]) < c["size"] / 2).all(axis=1).sum(), i) for i in random.sample(range(len(lv)), 300)))
    centres = []
    for _, i in dens:
        p = mathutils.Vector(lv[i])
        if all((p - q).length > c["size"] * 0.6 for q in centres):
            centres.append(p)
        if len(centres) == T.CELLS:
            break
    files = T.render_cells(leaves, wood, centres, c["size"])
    img = T.atlas(files, c["gain"], f"{name}.png")
    cards = T.crown_cards(leaves, c["size"] * 1.1, img, c["cards"], "Leaves" + name, c["up"])
    bpy.data.objects.remove(leaves, do_unlink=True)
    select(wood)
    if len(wood) > 1:
        bpy.ops.object.join()
    w = bpy.context.view_layer.objects.active
    T.keep_islands(w, 0.7)
    full = sum(len(p.vertices) - 2 for p in w.data.polygons)
    mod = w.modifiers.new("d", "DECIMATE")
    mod.ratio = min(1, c["wood"] / full)
    bpy.ops.object.modifier_apply(modifier="d")
    w.name = "Bark" + name
    for i, mt in enumerate(w.data.materials):
        mt.name = f"Bark{name}{i}"
        # Only the colour: bark is thin and seen from metres away.
        b = mt.node_tree.nodes["Principled BSDF"]
        for key in ("Normal", "Roughness", "Metallic", "Alpha"):
            for l in list(b.inputs[key].links):
                mt.node_tree.links.remove(l)
        b.inputs["Roughness"].default_value = 0.9
        b.inputs["Metallic"].default_value = 0
        for n in list(mt.node_tree.nodes):
            if n.type == "TEX_IMAGE" and n.image and not n.outputs["Color"].links:
                mt.node_tree.nodes.remove(n)
            elif n.type == "TEX_IMAGE" and n.image:
                n.image.scale(256, 256)
    return save(name, [w, cards])


def bush():
    """A clipped bush, about 1.2 m across, from the same pictures of leaves as TreeB."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(6)
    pts = []
    while len(pts) < 26:
        p = mathutils.Vector([random.uniform(-1, 1) for _ in range(3)])
        if 0.45 < p.length < 1 and p.z > -0.75:
            pts.append(mathutils.Vector((p.x * 0.42, p.y * 0.42, 0.42 + p.z * 0.36)))
    return save("Bush", [T.cards_at(pts, mathutils.Vector((0, 0, 0.2)), 0.62, os.path.join(T.TMP, "TreeB.png"), "LeavesBush", 1.0)])


def flowers(w=0.8, d=0.3):
    """A bed of flowers, w x d metres, to stand in a planter."""
    fresh("flower_gazania")
    kinds = only([f"flower_gazania_{k}_LOD0" for k in "hfg"])
    for o in kinds:
        o.location = (0, 0, 0)
        select([o])
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # The scan keeps its leaf outline in a separate picture; put it into the colour's alpha.
    mt = kinds[0].data.materials[0]
    folder = os.path.join(CACHE, "flower_gazania", "textures")
    rgb = Image.open(os.path.join(folder, "flower_gazania_diff_1k.jpg")).convert("RGB")
    rgb.putalpha(Image.open(os.path.join(folder, "flower_gazania_alpha_1k.png")).convert("L"))
    cut = os.path.join(T.TMP, "gazania.png")
    rgb.resize((512, 512), Image.LANCZOS).save(cut)
    nt = mt.node_tree
    p = nt.nodes["Principled BSDF"]
    for n in [n for n in nt.nodes if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]:
        nt.nodes.remove(n)
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(cut)
    nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
    nt.links.new(t.outputs["Alpha"], p.inputs["Alpha"])
    p.inputs["Roughness"].default_value = 0.7
    p.inputs["Metallic"].default_value = 0
    random.seed(3)
    out = []
    for i in range(5):
        src = kinds[i % 3]
        o = src.copy()
        o.data = src.data.copy()
        bpy.context.scene.collection.objects.link(o)
        s = random.uniform(1.0, 1.25)
        o.matrix_world = mathutils.Matrix.LocRotScale(
            mathutils.Vector((((i + 0.5) / 5 - 0.5) * w, (0.25 if i % 2 else -0.25) * d, 0)),
            mathutils.Euler((0, 0, random.uniform(0, 6.28))),
            mathutils.Vector((s, s, s)),
        )
        out.append(o)
    for o in kinds:
        bpy.data.objects.remove(o, do_unlink=True)
    select(out)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    mod = o.modifiers.new("d", "DECIMATE")
    mod.ratio = 0.4
    bpy.ops.object.modifier_apply(modifier="d")
    o.name = "Petals"
    mt.name = "Petals"
    return save("Flowers", [o])


def main():
    os.makedirs(PARTS, exist_ok=True)
    pick = [a for a in sys.argv[1:] if not a.startswith("-")]
    files = []
    for name, make in [*((n, lambda n=n: tree(n, TREES[n])) for n in TREES), ("Bush", bush), ("Flowers", flowers)]:
        f = os.path.join(PARTS, f"{name}.glb")
        files.append(make() if not pick or name in pick or not os.path.exists(f) else f)
    # One file, one node per plant.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for f in files:
        bpy.ops.import_scene.gltf(filepath=f)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024", "--simplify", "false", "--join", "false", "--flatten", "false", "--palette", "false", "--instance", "false"], check=True, cwd=T.ROOT)
    print("greens.glb", os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main()

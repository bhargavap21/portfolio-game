"""Street tree baked from a Poly Haven scan (jacaranda_tree, CC0).

The source is 3.9 million triangles of individual leaves: far too heavy for a browser, gorgeous in
Cycles. So, the friend's technique:
  1. Render small cubes of the real crown in Cycles, with sky light, to RGBA leaf-cluster images.
     The leaves' own shading and self-shadowing are baked into those pixels.
  2. Rebuild the crown as ~120 crossed cards that carry those images, placed where the real leaves are.
  3. Decimate the trunk and branches to a few thousand triangles.
Result: one tree node, about 6k triangles and one 1024 px atlas, written into public/models/trees.glb.
"""
import math
import os
import random
import subprocess

import bpy
import bmesh  # noqa: E402  (bpy must load first)
import mathutils
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, ".cache", "polyhaven", "models", "jacaranda_tree", "jacaranda_tree.gltf")
OUT = os.path.join(ROOT, "public", "models", "trees.glb")
TMP = "/tmp/tree-bake"
HEIGHT = 8.0  # metres, the game scales each instance
CELLS = 4  # leaf-cluster images in the 2 x 2 atlas
DEPTH = 0.45  # how much of each leaf cube is rendered, front to back
CARDS = 130


def split_by_material(o):
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    parts = {}
    for p in bpy.context.selected_objects:
        parts[p.data.materials[0].name.replace("jacaranda_tree_", "")] = p
    return parts


def render_cells(leaves, branches, centres, size):
    """Orthographic Cycles renders of leaf cubes, lit by a white sky (soft, baked self-shadowing)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 64
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.view_settings.view_transform = "Standard"
    sc.world = bpy.data.worlds.new("sky")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 2.4
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(-40), 0, math.radians(25))  # shines toward the camera
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = size
    sc.collection.objects.link(cam)
    sc.camera = cam
    files = []
    for i, c in enumerate(centres):
        # Look along -Y (front) at the cube; clip to its depth so only this cluster shows.
        cam.location = (c.x, c.y - 40, c.z)
        cam.rotation_euler = (math.radians(90), 0, 0)
        # Only the front of the cube: all of it is solid leaf, with no sky between the twigs.
        cam.data.clip_start = 40 - size / 2
        cam.data.clip_end = 40 - size / 2 + size * DEPTH
        f = os.path.join(TMP, f"cell{i}.png")
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    return files


def atlas(files, gain=1.8, fname="leaves.png"):
    from PIL import Image

    a = Image.new("RGBA", (1024, 1024))
    # Ragged round mask: a card shows a cluster, never its square edges or a neat circle. The rim is broken
    # up by two sizes of noise, a twig's and a leaf's.
    yy, xx = np.mgrid[0:512, 0:512] / 511.0 * 2 - 1
    rng = np.random.default_rng(5)

    def noise(n):
        g = Image.fromarray((rng.random((n, n)) * 255).astype(np.uint8)).resize((512, 512), Image.BICUBIC)
        return np.asarray(g).astype(np.float32) / 255 - 0.5

    for i, f in enumerate(files):
        c = np.asarray(Image.open(f).convert("RGBA")).astype(np.float32)
        c[..., :3] = np.clip(c[..., :3] * gain, 0, 255)
        c[..., 3] *= np.clip((0.78 - np.hypot(xx, yy) + noise(9) * 0.5 + noise(40) * 0.35) / 0.06, 0, 1) * (np.hypot(xx, yy) < 0.98)
        a.paste(Image.fromarray(c.astype(np.uint8)), ((i % 2) * 512, (i // 2) * 512))
    # Bleed colour into transparent texels so mipmaps don't fringe the cards with black.
    arr = np.asarray(a).astype(np.float32)
    rgb, al = arr[..., :3], arr[..., 3:] / 255
    from PIL import ImageFilter

    blur = np.asarray(Image.fromarray((rgb * al).astype(np.uint8)).filter(ImageFilter.GaussianBlur(12))).astype(np.float32)
    wb = np.asarray(Image.fromarray((al[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(12))).astype(np.float32)[..., None] / 255
    fill = blur / np.maximum(wb, 1e-3)
    out = rgb * al + fill * (1 - al)
    arr[..., :3] = np.clip(out, 0, 255)
    p = os.path.join(TMP, fname)
    Image.fromarray(arr.astype(np.uint8)).save(p)
    return p


def crown_cards(leaves, size, img, cards=CARDS, name="Leaves", up=1.2):
    """Crossed quads at sampled leaf positions, each showing one of the baked clusters."""
    c = np.empty(len(leaves.data.polygons) * 3, np.float32)
    leaves.data.polygons.foreach_get("center", c)
    c = c.reshape(-1, 3)
    random.seed(4)
    picks = [mathutils.Vector(c[i]) for i in random.sample(range(len(c)), cards)]
    return cards_at(picks, mathutils.Vector(c.mean(axis=0)), size, img, name, up)


def cards_at(picks, crown_c, size, img, name="Leaves", up=1.2):
    """One crossed pair of cards at each point; crown_c is the middle they're lit around."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    for k, p in enumerate(picks):
        cell = k % CELLS
        u0, v0 = (cell % 2) * 0.5, 1 - (cell // 2 + 1) * 0.5
        s = size * random.uniform(0.85, 1.15) / 2
        yaw = random.uniform(0, math.pi)
        for q in range(2):
            a = yaw + q * math.pi / 2
            dx, dy = math.cos(a) * s, math.sin(a) * s
            # Leaning a little, so no card is ever a clean vertical line.
            tilt = mathutils.Euler((random.uniform(-0.45, 0.45), random.uniform(-0.45, 0.45), 0)).to_matrix()
            vs = [bm.verts.new(p + tilt @ mathutils.Vector(v)) for v in [(-dx, -dy, -s), (dx, dy, -s), (dx, dy, s), (-dx, -dy, s)]]
            f = bm.faces.new(vs)
            for loop, (uu, vv) in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
                loop[uv].uv = (u0 + uu * 0.5, v0 + vv * 0.5)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    # Normals point away from the crown's centre: the cards shade like one soft volume.
    # Half up, half out: lit by the sky like a canopy, still rounded at the sides.
    me.normals_split_custom_set_from_vertices([tuple(((v.co - crown_c).normalized() + mathutils.Vector((0, 0, up))).normalized()) for v in me.vertices])
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(img)
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(t.outputs["Alpha"], b.inputs["Alpha"])
    b.inputs["Roughness"].default_value = 0.8
    m.blend_method = "CLIP" if hasattr(m, "blend_method") else None
    m.use_backface_culling = False
    me.materials.append(m)
    return o


def keep_islands(o, min_size):
    """Delete connected pieces smaller than min_size metres across."""
    import numpy as np

    me = o.data
    nv = len(me.vertices)
    parent = np.arange(nv)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    e = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get("vertices", e)
    e = e.reshape(-1, 2)
    # Vectorised union-find by repeated min-label propagation.
    lab = np.arange(nv)
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]])
        new = lab.copy()
        np.minimum.at(new, e[:, 0], m)
        np.minimum.at(new, e[:, 1], m)
        new = new[new]
        if (new == lab).all():
            break
        lab = new
    co = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    order = np.argsort(lab)
    sl, starts = np.unique(lab[order], return_index=True)
    mn = np.minimum.reduceat(co[order], starts)
    mx = np.maximum.reduceat(co[order], starts)
    big = set(sl[np.linalg.norm(mx - mn, axis=1) >= min_size].tolist())
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dead = [v for v in bm.verts if lab[v.index] not in big]
    bmesh.ops.delete(bm, geom=dead, context="VERTS")
    bm.to_mesh(me)
    bm.free()
    print("islands kept", len(big), "of", len(sl))


def main():
    os.makedirs(TMP, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    src = next(o for o in bpy.data.objects if o.type == "MESH")
    bpy.ops.object.select_all(action="DESELECT")
    parts = split_by_material(src)
    leaves, branches, trunk = parts["leaves"], parts["branches"], parts["trunk"]
    for o in (leaves, branches, trunk):
        o.select_set(True)
    bpy.context.view_layer.objects.active = leaves
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Scale the whole tree to HEIGHT, origin at the trunk's foot.
    zs = [v.co.z for v in trunk.data.vertices]
    lz = np.empty(len(leaves.data.vertices) * 3, np.float32)
    leaves.data.vertices.foreach_get("co", lz)
    top = max(float(lz[2::3].max()), max(zs))
    k = HEIGHT / top
    tv = np.array([v.co[:] for v in trunk.data.vertices])
    base = tv[tv[:, 2] < min(zs) + 0.5].mean(axis=0)
    # The jacaranda spreads 24 m wide; a street tree is narrower, so squeeze the crown sideways.
    squeeze = mathutils.Matrix.Diagonal((0.62, 0.62, 1.0, 1.0))
    for o in (leaves, branches, trunk):
        o.data.transform(squeeze @ mathutils.Matrix.Scale(k, 4) @ mathutils.Matrix.Translation(-mathutils.Vector((base[0], base[1], 0))))
    # 1. bake leaf clusters from the dense parts of the real crown
    allv = np.empty(len(leaves.data.vertices) * 3, np.float32)
    leaves.data.vertices.foreach_get("co", allv)
    lv = allv.reshape(-1, 3)[::50]
    size = 2.4
    random.seed(9)
    idx = random.sample(range(len(lv)), 400)
    dens = []
    for i in idx:
        dens.append(((np.abs(lv - lv[i]) < size / 2).all(axis=1).sum(), i))
    dens.sort(reverse=True)
    centres = [mathutils.Vector(lv[i]) for _, i in dens[: CELLS * 3 : 3]]
    trunk.hide_render = True
    files = render_cells(leaves, branches, centres, size)
    img = atlas(files)
    # 2. cards
    cards = crown_cards(leaves, size * 1.1, img)
    bpy.data.objects.remove(leaves, do_unlink=True)
    # 3. wood: drop twigs (small loose islands; the cards stand in for them), then decimate
    keep_islands(branches, 1.6)
    for o, budget in ((trunk, 1500), (branches, 3000)):
        full = sum(len(p.vertices) - 2 for p in o.data.polygons)
        mod = o.modifiers.new("d", "DECIMATE")
        mod.ratio = min(1, budget / full)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="d")
        print(o.name, full, "->", sum(len(p.vertices) - 2 for p in o.data.polygons))
        for n in o.active_material.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                n.image.scale(512, 512)
    trunk.hide_render = False
    bpy.ops.object.select_all(action="DESELECT")
    for o in (trunk, branches):
        o.select_set(True)
    bpy.context.view_layer.objects.active = trunk
    bpy.ops.object.join()
    trunk.name = "Wood"
    root = bpy.data.objects.new("Tree", None)
    bpy.context.scene.collection.objects.link(root)
    trunk.parent = root
    cards.parent = root
    for o in list(bpy.data.objects):
        if o.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True, export_apply=True)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024", "--simplify", "false"], check=True, cwd=ROOT)
    print("trees.glb", os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main()

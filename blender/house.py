"""The player's house: walls with real window and door openings, a tiled gable roof, and a furnished
room around the desk where the resume lives. Blender is Z-up with the door facing -Y; glTF export turns
that into the game's Y-up with the door facing +Z. Footprint matches the colliders in Home.tsx."""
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
W, D, H = 12.0, 10.0, 3.6
FLOOR = 0.2
T = 0.15  # each wall layer
DESK = (-3.0, 3.0)  # Blender XY of the desk centre (game x=-3, z=-3)

rng = random.Random(4)
baked = []  # objects that go into the atlas
separate = []  # objects exported as their own nodes


def wall(axis, fixed, length, openings, mat_out, mat_in, outward):
    """A wall along `axis` ('x' or 'y') at coordinate `fixed`, built from pieces around its openings.
    openings: (centre along axis, width, bottom, top). Two layers: siding outside, plaster inside."""
    for layer, mat, off in ((0, mat_out, T / 2), (1, mat_in, -T / 2)):
        c = fixed + outward * off
        cuts = sorted(openings)
        edges = [-length / 2] + [x for o in cuts for x in (o[0] - o[1] / 2, o[0] + o[1] / 2)] + [length / 2]
        for i in range(0, len(edges), 2):
            a, b = edges[i], edges[i + 1]
            if b - a > 1e-3:
                seg = ((b + a) / 2, b - a, 0, H)
                _piece(axis, c, seg, mat)
        for (oc, ow, ob, ot) in cuts:
            _piece(axis, c, (oc, ow, 0, ob), mat)
            _piece(axis, c, (oc, ow, ot, H), mat)


def _piece(axis, c, seg, mat):
    centre, width, z0, z1 = seg
    if z1 - z0 < 1e-3:
        return
    if axis == "x":
        o = box("wall", (width, T, z1 - z0), (centre, c, FLOOR + (z0 + z1) / 2), mat)
    else:
        o = box("wall", (T, width, z1 - z0), (c, centre, FLOOR + (z0 + z1) / 2), mat)
    baked.append(o)


def window(axis, fixed, centre, width, bottom, top, frame, glass_m, outward):
    h = top - bottom
    zc = FLOOR + (bottom + top) / 2
    t = 0.07
    if axis == "x":
        g = box("glass", (width, 0.02, h), (centre, fixed, zc), glass_m)
        parts = [((width, 0.12, t), (centre, fixed, FLOOR + bottom + t / 2)), ((width, 0.12, t), (centre, fixed, FLOOR + top - t / 2)),
                 ((t, 0.12, h), (centre - width / 2 + t / 2, fixed, zc)), ((t, 0.12, h), (centre + width / 2 - t / 2, fixed, zc)),
                 ((t * 0.7, 0.1, h), (centre, fixed, zc)), ((width + 0.25, 0.3, 0.06), (centre, fixed + outward * 0.15, FLOOR + bottom - 0.03))]
    else:
        g = box("glass", (0.02, width, h), (fixed, centre, zc), glass_m)
        parts = [((0.12, width, t), (fixed, centre, FLOOR + bottom + t / 2)), ((0.12, width, t), (fixed, centre, FLOOR + top - t / 2)),
                 ((0.12, t, h), (fixed, centre - width / 2 + t / 2, zc)), ((0.12, t, h), (fixed, centre + width / 2 - t / 2, zc)),
                 ((0.1, t * 0.7, h), (fixed, centre, zc)), ((0.3, width + 0.25, 0.06), (fixed + outward * 0.15, centre, FLOOR + bottom - 0.03))]
    separate.append(g)
    for size, loc in parts:
        baked.append(box("frame", size, loc, frame))


def soft_box(name, size, location, material, radius):
    obj = box(name, size, location, material)
    bevel = obj.modifiers.new("Rounded edges", "BEVEL")
    bevel.width = radius
    bevel.segments = 3
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    return obj


def furniture(mats):
    wood, dark, metal, fab, cushion = mats["desk"], mats["dark"], mats["metal"], mats["couch"], mats["cushion"]
    dx, dy = DESK
    # Desk
    baked.append(soft_box("desk_top", (2.2, 1.0, 0.06), (dx, dy, FLOOR + 0.76), wood, 0.018))
    for sx in (-1, 1):
        for sy in (-1, 1):
            baked.append(box("desk_leg", (0.06, 0.06, 0.74), (dx + sx * 1.03, dy + sy * 0.43, FLOOR + 0.37), metal))
    baked.append(box("drawer", (0.5, 0.9, 0.5), (dx - 0.75, dy, FLOOR + 0.48), wood))
    # Laptop: base baked, screen separate (the game makes it glow)
    baked.append(box("laptop", (0.7, 0.46, 0.025), (dx + 0.1, dy + 0.05, FLOOR + 0.80), metal))
    lid = box("laptop_lid", (0.7, 0.02, 0.46), (dx + 0.1, dy + 0.28, FLOOR + 1.02), metal)
    lid.rotation_euler = (math.radians(-12), 0, 0)
    baked.append(lid)
    screen = box("Screen", (0.64, 0.01, 0.4), (dx + 0.1, dy + 0.265, FLOOR + 1.02), mats["screen"])
    screen.rotation_euler = (math.radians(-12), 0, 0)
    separate.append(screen)
    # Papers and a mug
    for i in range(3):
        p = box("paper", (0.21, 0.297, 0.004), (dx - 0.6, dy - 0.1, FLOOR + 0.795 + i * 0.005), mats["paper"])
        p.rotation_euler = (0, 0, math.radians(rng.uniform(-12, 12)))
        baked.append(p)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.045, depth=0.1, location=(dx + 0.75, dy - 0.2, FLOOR + 0.84))
    mug = bpy.context.active_object
    mug.data.materials.append(mats["mug"])
    baked.append(mug)
    # Desk objects all share the room's baked texture.
    baked.append(soft_box("desk_pad", (0.9, 0.63, 0.012), (dx + 0.12, dy - 0.05, FLOOR + 0.795), dark, 0.005))
    baked.append(soft_box("notebook", (0.19, 0.25, 0.027), (dx + 0.69, dy + 0.06, FLOOR + 0.806), fab, 0.008))
    baked.append(box("notebook_pages", (0.182, 0.235, 0.017), (dx + 0.69, dy + 0.054, FLOOR + 0.806), mats["paper"]))
    for z in (0.38, 0.55, 0.72):
        baked.append(soft_box("drawer_pull", (0.16, 0.045, 0.027), (dx - 0.75, dy - 0.46, FLOOR + z), metal, 0.01))
    # Chair
    cx, cy = dx, dy - 0.85
    baked.append(soft_box("seat", (0.5, 0.5, 0.11), (cx, cy, FLOOR + 0.48), fab, 0.042))
    baked.append(soft_box("back", (0.5, 0.10, 0.6), (cx, cy - 0.26, FLOOR + 0.82), fab, 0.047))
    bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=0.42, location=(cx, cy, FLOOR + 0.23))
    o = bpy.context.active_object
    o.data.materials.append(metal)
    baked.append(o)
    baked.append(box("chairbase", (0.6, 0.6, 0.04), (cx, cy, FLOOR + 0.03), metal))
    # Bookshelf against the back wall
    bx, by = 0.6, D / 2 - 0.35
    for z in (0.02, 0.5, 0.98, 1.46, 1.94):
        baked.append(box("shelf", (1.6, 0.35, 0.04), (bx, by, FLOOR + z), dark))
    for sx in (-0.8, 0.8):
        baked.append(box("shelf_side", (0.04, 0.35, 1.96), (bx + sx, by, FLOOR + 0.98), dark))
    palette = [(0.55, 0.12, 0.1), (0.1, 0.25, 0.45), (0.85, 0.7, 0.3), (0.15, 0.4, 0.25), (0.8, 0.8, 0.75), (0.2, 0.2, 0.22)]
    book_mats = [M.flat(f"book{i}", c, 0.7) for i, c in enumerate(palette)]
    for z in (0.04, 0.52, 1.0, 1.48):
        x = bx - 0.75
        while x < bx + 0.7:
            w = rng.uniform(0.03, 0.07)
            h = rng.uniform(0.25, 0.4)
            baked.append(box("book", (w, 0.24, h), (x + w / 2, by, FLOOR + z + h / 2), rng.choice(book_mats)))
            x += w + 0.005
    # Couch, rug, coffee table
    ux, uy = 3.0, 3.6
    baked.append(soft_box("couch_base", (3.0, 1.0, 0.45), (ux, uy, FLOOR + 0.22), fab, 0.08))
    baked.append(soft_box("couch_back", (3.0, 0.27, 0.55), (ux, uy + 0.4, FLOOR + 0.72), fab, 0.12))
    for sx in (-1.4, 1.4):
        baked.append(soft_box("couch_arm", (0.25, 1.0, 0.35), (ux + sx, uy, FLOOR + 0.6), fab, 0.09))
    for sx in (-0.7, 0.7):
        baked.append(soft_box("cushion", (1.3, 0.75, 0.15), (ux + sx, uy - 0.05, FLOOR + 0.52), cushion, 0.065))
        pillow = soft_box("pillow", (0.50, 0.18, 0.45), (ux + sx * 1.35, uy + 0.24, FLOOR + 0.75), mats["pillow"], 0.078)
        pillow.rotation_euler = (math.radians(-9), sx * 0.22, sx * -0.14)
        baked.append(pillow)
    rugm = box("rug", (3.4, 2.4, 0.01), (2.6, 1.6, FLOOR + 0.005), mats["rug"])
    baked.append(rugm)
    baked.append(soft_box("table", (1.2, 0.6, 0.05), (2.8, 1.6, FLOOR + 0.42), wood, 0.018))
    baked.append(soft_box("table_book", (0.33, 0.23, 0.036), (2.61, 1.59, FLOOR + 0.465), mats["pillow"], 0.008))
    baked.append(box("table_book_pages", (0.314, 0.218, 0.023), (2.61, 1.586, FLOOR + 0.465), mats["paper"]))
    for sx in (-0.55, 0.55):
        baked.append(box("table_leg", (0.05, 0.55, 0.4), (2.8 + sx, 1.6, FLOOR + 0.2), dark))
    # Floor lamp (its shade glows in game) and a plant
    bpy.ops.mesh.primitive_cylinder_add(radius=0.02, depth=1.6, location=(5.2, 4.3, FLOOR + 0.8))
    o = bpy.context.active_object
    o.data.materials.append(metal)
    baked.append(o)
    bpy.ops.mesh.primitive_cone_add(radius1=0.28, radius2=0.18, depth=0.3, location=(5.2, 4.3, FLOOR + 1.7))
    shade = bpy.context.active_object
    shade.name = "LampShade"
    shade.data.materials.append(mats["lamp"])
    separate.append(shade)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=0.4, location=(-5.3, 4.3, FLOOR + 0.2))
    pot = bpy.context.active_object
    pot.data.materials.append(mats["pot"])
    baked.append(pot)
    for i in range(7):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=rng.uniform(0.18, 0.25),
                                              location=(-5.3 + rng.uniform(-0.2, 0.2), 4.3 + rng.uniform(-0.2, 0.2), FLOOR + 0.6 + rng.uniform(0, 0.6)))
        leaf = bpy.context.active_object
        leaf.scale = (0.7, 0.18, 1.35)
        leaf.rotation_euler = (rng.uniform(-0.65, 0.65), rng.uniform(-0.60, 0.60), rng.random() * math.tau)
        for face in leaf.data.polygons:
            face.use_smooth = True
        leaf.data.materials.append(mats["leaf"])
        baked.append(leaf)
    # Framed pictures on the plaster
    for i, (px, c) in enumerate(((-1.5, (0.8, 0.45, 0.2)), (4.65, (0.2, 0.45, 0.7)))):
        baked.append(box("frame_pic", (1.0, 0.04, 0.7), (px, D / 2 - T - 0.03, FLOOR + 1.9), dark))
        baked.append(box("pic", (0.86, 0.02, 0.56), (px, D / 2 - T - 0.055, FLOOR + 1.9), M.flat(f"pic{i}", c, 0.8)))


def roof(mat, fascia):
    """Gable roof along X: two tiled slopes, a ridge cap and triangle gable ends."""
    pitch = math.radians(30)
    over = 0.5
    half = D / 2 + over
    slope = half / math.cos(pitch)
    rise = half * math.tan(pitch)
    top = FLOOR + H
    for side in (-1, 1):
        bpy.ops.mesh.primitive_plane_add(size=1)
        p = bpy.context.active_object
        p.scale = (W + 2 * over, slope, 1)
        bpy.ops.object.transform_apply(scale=True)
        mod = p.modifiers.new("solid", "SOLIDIFY")
        mod.thickness = 0.12
        bpy.ops.object.modifier_apply(modifier="solid")
        p.rotation_euler = (side * pitch, 0, 0)
        p.location = (0, -side * half / 2, top + rise / 2 + 0.08)
        bpy.ops.object.transform_apply(rotation=True, location=True)
        # UVs in metres so tiles stay square
        for loop in p.data.loops:
            co = p.data.vertices[loop.vertex_index].co
            p.data.uv_layers.active.data[loop.index].uv = (co.x, (co.y if side < 0 else -co.y) + co.z)
        p.data.materials.append(mat)
        p.name = "roof"
        baked.append(p)
    baked.append(box("ridge", (W + 2 * over, 0.25, 0.15), (0, 0, top + rise + 0.12), fascia))
    for sx in (-1, 1):
        import bmesh
        bm = bmesh.new()
        x = sx * (W / 2)
        vs = [bm.verts.new(v) for v in ((x, -D / 2, top), (x, D / 2, top), (x, 0, top + rise * (D / 2) / half))]
        bm.faces.new(vs)
        me = bpy.data.meshes.new("gable")
        bm.to_mesh(me)
        o = bpy.data.objects.new("gable", me)
        bpy.context.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        mod = o.modifiers.new("solid", "SOLIDIFY")
        mod.thickness = 0.3
        mod.offset = 0
        bpy.ops.object.modifier_apply(modifier="solid")
        o.data.materials.append(fascia if False else bpy.data.materials["siding"])
        baked.append(o)


def main():
    reset()
    mats = {
        "siding": M.siding(),
        "plaster": M.plaster(),
        "roof": M.roof_tiles(),
        "frame": M.flat("trim", (0.92, 0.91, 0.88), 0.5),
        "fascia": M.flat("fascia", (0.9, 0.89, 0.86), 0.6),
        "desk": M.wood_planks("desk_wood", (0.35, 0.2, 0.1), (0.5, 0.3, 0.15), 0.12),
        "dark": M.flat("dark_wood", (0.13, 0.08, 0.05), 0.6),
        "metal": M.flat("metal", (0.18, 0.18, 0.2), 0.35, 0.8),
        "couch": M.fabric("couch", (0.16, 0.25, 0.36)),
        "cushion": M.fabric("cushion", (0.22, 0.33, 0.45)),
        "pillow": M.fabric("pillow", (0.46, 0.26, 0.12)),
        "rug": M.rug(),
        "paper": M.flat("paper", (0.95, 0.95, 0.92), 0.9),
        "mug": M.flat("mug", (0.85, 0.3, 0.2), 0.3),
        "pot": M.flat("pot", (0.6, 0.32, 0.2), 0.8),
        "leaf": M.fabric("leaf", (0.12, 0.35, 0.12), 20),
        "screen": M.emissive("screen", (0.98, 0.95, 0.85), 2.0),
        "lamp": M.emissive("lamp", (1.0, 0.85, 0.6), 2.0),
        "glass": M.glass(),
        "foundation": M.flat("foundation", (0.45, 0.44, 0.42), 0.95),
        "step": M.flat("step", (0.62, 0.6, 0.57), 0.9),
    }

    # The client maps the CC0 wood texture at room scale over this substrate.
    baked.append(box("subfloor", (W - 0.02, D - 0.02, 0.055), (0, 0, FLOOR - 0.0325), mats["foundation"]))
    baked.append(box("foundation", (W + 0.3, D + 0.3, FLOOR - 0.06), (0, 0, (FLOOR - 0.06) / 2), mats["foundation"]))
    # Front (-Y): door in the middle, a window each side.
    win = (1.0, 2.2)
    front = [(0, 2.2, 0, 2.8), (-3.5, 1.6, *win), (3.5, 1.6, *win)]
    wall("x", -D / 2, W, front, mats["siding"], mats["plaster"], -1)
    back = [(-3.0, 1.6, *win), (3.2, 1.2, 1.3, 2.2)]
    wall("x", D / 2, W, back, mats["siding"], mats["plaster"], 1)
    sides = [(-1.8, 1.6, *win), (1.8, 1.6, *win)]
    wall("y", -W / 2, D, sides, mats["siding"], mats["plaster"], -1)
    wall("y", W / 2, D, sides, mats["siding"], mats["plaster"], 1)
    for c, w in ((-3.5, 1.6), (3.5, 1.6)):
        window("x", -D / 2, c, w, *win, mats["frame"], mats["glass"], -1)
    window("x", D / 2, -3.0, 1.6, *win, mats["frame"], mats["glass"], 1)
    window("x", D / 2, 3.2, 1.2, 1.3, 2.2, mats["frame"], mats["glass"], 1)
    for fx, out in ((-W / 2, -1), (W / 2, 1)):
        for c in (-1.8, 1.8):
            window("y", fx, c, 1.6, *win, mats["frame"], mats["glass"], out)
    # Door frame and a step
    for sx in (-1.15, 1.15):
        baked.append(box("door_frame", (0.12, 0.36, 2.86), (sx, -D / 2, FLOOR + 1.43), mats["frame"]))
    baked.append(box("door_head", (2.42, 0.36, 0.14), (0, -D / 2, FLOOR + 2.87), mats["frame"]))
    baked.append(box("step", (2.8, 0.9, FLOOR), (0, -D / 2 - 0.6, FLOOR / 2), mats["step"]))
    # Corner trim
    for sx in (-1, 1):
        for sy in (-1, 1):
            baked.append(box("corner", (0.22, 0.22, H), (sx * (W / 2 + 0.05), sy * (D / 2 + 0.05), FLOOR + H / 2), mats["frame"]))
    furniture(mats)
    house = bake_atlas(list(baked[:]), "House", res=int(os.environ.get("RES", "2048")), ao_distance=1.2)

    # The roof is its own baked node so the game can hide it when you walk in.
    baked.clear()
    roof(mats["roof"], mats["fascia"])
    roof_obj = bake_atlas(list(baked), "Roof", res=1024, ao_distance=0.6, samples=16)

    os.makedirs(OUT, exist_ok=True)
    export_glb(os.path.join(OUT, "home.glb"), [house, roof_obj, *separate])
    print("exported home.glb")


main()

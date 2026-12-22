"""Bhargava's house and the neighbours' houses, in one file: public/models/home.glb.

    python -I blender/house.py          (bpy wheel; Poly Haven assets fetched into .cache/polyhaven)

The house is two storeys with a full plan and an attached garage. Everything is laid out in GAME
coordinates (x right, y up, z toward the street) and converted to Blender's (x, -z, y) by `B`.

    ground floor (floor top F1)              upper floor (floor top F2)
    z=3  +-----------+-----+--------+-------+   +-----------+-----+--------+
         | living    |hall | office | garage|   | bedroom   |hall | guest  |
         |           |  S  +--------+       |   |           |  v  |        |
         |           |  S  | kitchen|       |   +-----------+  v  +--------+
         |           |  S  | dining |       |   | closet    |     | bath   |
   z=-8  +-----------+-----+--------+-------+   +-----------+-----+--------+
        x=-12      -6  -3.1 -2      4     11.4                (S stairs, v the void over them)

Surfaces (walls, floors, roofs) carry tiling Poly Haven textures on world-space UVs, so they stay
sharp at any size. Furniture and fittings are Poly Haven models (decimated) and simple modelled
pieces, joined and baked to one atlas per floor (blender/atlas.py). Nodes the game changes:
  Roof, GarageRoof        hidden while you are inside (the camera looks down into the rooms)
  U_*                     the upper floor, hidden while you are on the ground floor
  GarageDoor              swings up on its top edge (origin at the hinge)
  *glass*                 tinted in code; Screen glows
  Nbr_A, Nbr_B, Nbr_C     the neighbours' houses, drawn as instances along the street
Colliders are in components/game/Home.tsx and use the same numbers (HOUSE in components/game/house.ts).
"""
import glob
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import materials as M  # noqa: E402
from atlas import bake_atlas  # noqa: E402
from common import box as _box, node_mat, reset  # noqa: E402


def box(name, size, loc, mat=None):
    """common.box, with its origin kept at `loc`. Under the bpy wheel (Blender 5.3) its scale-only
    transform_apply also bakes the location into the vertices, so a later rotation_euler would turn
    the box about the world origin: the stair handrail and the roof planes ended up metres away."""
    o = _box(name, size, loc, mat)
    if o.location.length < 1e-9 and any(abs(c) > 1e-9 for c in loc):
        for v in o.data.vertices:
            v.co.x -= loc[0]
            v.co.y -= loc[1]
            v.co.z -= loc[2]
        o.location = loc
    return o

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "models")
PH = os.environ.get("PH_CACHE", os.path.join(ROOT, ".cache", "polyhaven"))
RES = int(os.environ.get("RES", "2048"))

# ---------- the plan (keep in step with components/game/house.ts) ----------
X0, X1, Z0, Z1 = -12.0, 4.0, -8.0, 3.0  # main block
GX1, GZ0 = 11.4, -7.0  # garage: x 4..11.4, z -7..3
F1, C1, F2, C2 = 0.15, 3.15, 3.4, 6.3  # floor tops and ceilings
GTOP = 3.13  # garage wall top
HALL = (-6.0, -2.0)
STAIR_X = (-3.1, -2.0)
STAIR_Z = (1.9, -4.6)  # bottom riser, top
STEPS = 22
DOOR_FRONT = (-4.6, -3.4)
GDOOR = (5.65, 9.75, 2.58)  # garage door x span and top
TE = 0.12  # each layer of an exterior wall
TI = 0.12  # interior partition

# Poly Haven textures: id, tile size in metres.
TEX = {
    "brick": ("brick_wall_003", 2.0),
    "render": ("plastered_wall_04", 2.5),
    "plaster": ("plaster_grey_04", 2.5),
    "wood_floor": ("laminate_floor_02", 2.4),
    "tiles": ("long_white_tiles", 1.6),
    "garage_floor": ("garage_floor", 3.0),
    "roof": ("grey_roof_tiles_02", 2.0),
    "shutter": ("painted_metal_shutter", 2.0),
    "cabinet": ("kitchen_wood", 1.5),
    "patio": ("patio_tiles", 2.0),
    "slate": ("roof_slates_03", 2.0),
    "painted_brick": ("painted_brick", 2.0),
    "render2": ("plastered_wall_05", 2.5),
    "clay_roof": ("clay_roof_tiles_02", 2.0),
    "planks": ("brown_planks_05", 2.0),
}

rng = random.Random(11)
USED = set()  # Poly Haven models actually placed
parts = {}  # node name -> objects to join into it


def put(group, o):
    parts.setdefault(group, []).append(o)
    return o


def B(x, y, z):
    return (x, -z, y)


def gbox(group, name, x0, x1, y0, y1, z0, z1, mat):
    """An axis-aligned box in game coordinates."""
    o = box(name, (abs(x1 - x0), abs(z1 - z0), abs(y1 - y0)), B((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), mat)
    return put(group, o)


# ---------- materials ----------

_imgs = {}


def _img(path, size, non_color):
    key = (path, size)
    if key in _imgs:
        return _imgs[key]
    img = bpy.data.images.load(path)
    img.name = os.path.basename(os.path.dirname(path)) + "_" + os.path.basename(path).split(".")[0] + f"_{size}"
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    if max(img.size) > size:
        img.scale(size, size)
    _imgs[key] = img
    return img


def tiled(name, key, rough=None, res=(1024, 512, 256)):
    """A material on a Poly Haven texture set, tiled by world-space UVs (see world_uv)."""
    tid, tile = TEX[key]
    d = os.path.join(PH, "textures", tid)
    m, nt, b = node_mat(name)
    m["tile"] = tile
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = _img(os.path.join(d, "Diffuse.jpg"), res[0], False)
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = _img(os.path.join(d, "nor_gl.jpg"), res[1], True)
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if rough is None and os.path.exists(os.path.join(d, "arm.jpg")):
        a = nt.nodes.new("ShaderNodeTexImage")
        a.image = _img(os.path.join(d, "arm.jpg"), res[2], True)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(a.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    else:
        b.inputs["Roughness"].default_value = rough if rough is not None else 0.8
    return m


def world_uv(o, tile):
    """UVs from world position in metres, projected along each face's main axis."""
    me = o.data
    if not me.uv_layers:
        me.uv_layers.new()
    uv = me.uv_layers.active.data
    for p in me.polygons:
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 2:
                u, v = co.x, co.y
            elif ax == 0:
                u, v = co.y * (1 if n[0] > 0 else -1), co.z
            else:
                u, v = co.x * (-1 if n[1] > 0 else 1), co.z
            uv[li].uv = (u / tile, v / tile)


# ---------- walls, windows, doors ----------


def wall(group, axis, fixed, a0, a1, y0, y1, openings, layers):
    """A wall along `axis` ('x': runs along x at z=fixed; 'z': runs along z at x=fixed), built from
    pieces around its openings (a0, a1, bottom, top in game units). layers: (offset, thickness, mat,
    extend) with offset of the layer's centre from `fixed`, and `extend` added at both ends."""
    for off, th, mat, ext in layers:
        c = fixed + off
        lo, hi = a0 - ext, a1 + ext
        cuts = [o for o in openings if o[1] > lo and o[0] < hi]
        # Column by column between every opening's edges, so windows stacked over each other (one per
        # floor, same span) each get their own hole instead of being filled in by the other's wall.
        edges = sorted({lo, hi, *(min(max(v, lo), hi) for o in cuts for v in o[:2])})
        for e0, e1 in zip(edges, edges[1:]):
            if e1 - e0 <= 1e-3:
                continue
            mid, y = (e0 + e1) / 2, y0
            for ob, ot in sorted((o[2], o[3]) for o in cuts if o[0] < mid < o[1]):
                if ob - y > 1e-3:
                    _piece(group, axis, c, th, e0, e1, y, ob, mat)
                y = max(y, ot)
            if y1 - y > 1e-3:
                _piece(group, axis, c, th, e0, e1, y, y1, mat)


def _piece(group, axis, c, th, a0, a1, y0, y1, mat):
    if axis == "x":
        gbox(group, "wall", a0, a1, y0, y1, c - th / 2, c + th / 2, mat)
    else:
        gbox(group, "wall", c - th / 2, c + th / 2, y0, y1, a0, a1, mat)


def window(group, axis, fixed, a0, a1, b, t, out, mats, mullion=True):
    """Frame, sill and glass in an opening; out = +1/-1, the side that is outdoors."""
    fr, gl = mats["trim"], mats["glass"]
    w = 0.07
    d = 2 * TE
    if axis == "x":
        bx = lambda x0, x1, y0, y1, dz=d, oz=0.0: gbox(group, "frame", x0, x1, y0, y1, fixed + oz - dz / 2, fixed + oz + dz / 2, fr)
    else:
        bx = lambda x0, x1, y0, y1, dz=d, oz=0.0: gbox(group, "frame", fixed + oz - dz / 2, fixed + oz + dz / 2, y0, y1, x0, x1, fr)
    bx(a0, a1, b, b + w)
    bx(a0, a1, t - w, t)
    bx(a0, a0 + w, b, t)
    bx(a1 - w, a1, b, t)
    if mullion and a1 - a0 > 1.4:
        m = (a0 + a1) / 2
        bx(m - w / 2, m + w / 2, b, t, 0.08)
    bx(a0 - 0.08, a1 + 0.08, b - 0.05, b, 0.32, out * 0.08)  # sill
    g = (gbox(group + "_glass", "glass", a0, a1, b, t, fixed - 0.01, fixed + 0.01, gl) if axis == "x"
         else gbox(group + "_glass", "glass", fixed - 0.01, fixed + 0.01, b, t, a0, a1, gl))
    return g


def door_frame(group, axis, fixed, a0, a1, top, y0, mats, depth=None):
    fr = mats["trim"]
    d = depth or 2 * TE + 0.04
    w = 0.08
    for (x0, x1, b, t) in ((a0 - w, a0, y0, top + w), (a1, a1 + w, y0, top + w), (a0 - w, a1 + w, top, top + w)):
        if axis == "x":
            gbox(group, "door_frame", x0, x1, b, t, fixed - d / 2, fixed + d / 2, fr)
        else:
            gbox(group, "door_frame", fixed - d / 2, fixed + d / 2, b, t, x0, x1, fr)


def ext_layers(outside, inside, out):
    """Two layers of an exterior wall: `out` is the sign of the outdoor side."""
    return [(out * TE / 2, TE, outside, TE), (-out * TE / 2, TE, inside, -TE)]


def int_layers(mat):
    return [(0, TI, mat, 0)]


# ---------- the house shell ----------


def shell(mats):
    brick, render, plaster = mats["brick"], mats["render"], mats["plaster"]
    G, U = "G_shell", "U_shell"

    # Foundation and floors
    gbox(G, "foundation", X0 - TE, X1 + TE, 0, F1 - 0.02, Z0 - TE, Z1 + TE, mats["concrete"])
    gbox(G, "floor", X0, -2.0, F1 - 0.02, F1, Z0, Z1, mats["wood_floor"])  # living + hall
    gbox(G, "floor", -2.0, X1, F1 - 0.02, F1, -2.0, Z1, mats["wood_floor"])  # office
    gbox(G, "floor", -2.0, X1, F1 - 0.02, F1, Z0, -2.0, mats["tiles"])  # kitchen
    # Upper slab: ceiling below (white), wood floor on top, a hole over the stairs.
    vx0, vx1 = STAIR_X
    vz1, vz0 = STAIR_Z  # 1.9, -4.6
    for (x0, x1, z0, z1) in ((X0, vx0, Z0, Z1), (vx1, X1, Z0, Z1), (vx0, vx1, Z0, vz0), (vx0, vx1, vz1, Z1)):
        gbox(U, "ceiling", x0, x1, C1, C1 + 0.02, z0, z1, mats["ceiling"])
        gbox(U, "slab", x0, x1, C1 + 0.02, F2 - 0.02, z0, z1, mats["concrete"])
    for (x0, x1, z0, z1) in ((X0, vx0, Z0, Z1), (vx0, vx1, Z0, vz0), (vx0, vx1, vz1, Z1), (vx1, X1, -3.0, Z1)):
        gbox(U, "floor", x0, x1, F2 - 0.02, F2, z0, z1, mats["wood_floor"])
    gbox(U, "floor", vx1, X1, F2 - 0.02, F2, Z0, -3.0, mats["tiles"])  # bathroom

    # ----- ground floor exterior -----
    gw = (0.9, 2.3)  # sill and head above F1
    front_g = [(-11.4, -10.2, F1 + gw[0], F1 + gw[1]), (-7.8, -6.6, F1 + gw[0], F1 + gw[1]), (DOOR_FRONT[0], DOOR_FRONT[1], F1, F1 + 2.4), (-0.2, 2.8, F1 + gw[0], F1 + gw[1])]
    back_g = [(-10.2, -7.8, F1 + gw[0], F1 + gw[1]), (-4.6, -3.4, F1, F1 + 2.4), (0.0, 2.4, F1 + 1.1, F1 + gw[1])]
    side_g = [(-6.0, -3.5, F1 + gw[0], F1 + gw[1]), (-1.0, 1.5, F1 + gw[0], F1 + gw[1])]
    wall(G, "x", Z1, X0, X1, 0, F2, front_g, ext_layers(brick, plaster, +1))
    wall(G, "x", Z0, X0, X1, 0, F2, back_g, ext_layers(brick, plaster, -1))
    wall(G, "z", X0, Z0, Z1, 0, F2, side_g, ext_layers(brick, plaster, -1))
    # House / garage wall: brick on the garage side, a door into the kitchen.
    wall(G, "z", X1, Z0, Z1, 0, F2, [(-6.5, -5.5, F1, F1 + 2.2)], ext_layers(brick, plaster, +1))
    for (a0, a1, b, t) in front_g:
        if b > F1:
            window(G, "x", Z1, a0, a1, b, t, +1, mats)
    for (a0, a1, b, t) in back_g:
        if b > F1:
            window(G, "x", Z0, a0, a1, b, t, -1, mats)
    for (a0, a1, b, t) in side_g:
        window(G, "z", X0, a0, a1, b, t, -1, mats)
    door_frame(G, "x", Z1, *DOOR_FRONT, F1 + 2.4, F1, mats)
    door_frame(G, "x", Z0, -4.6, -3.4, F1 + 2.4, F1, mats)
    door_frame(G, "z", X1, -6.5, -5.5, F1 + 2.2, F1, mats)
    # Front door: a panelled leaf, swung open against the hall wall; the back door is glazed.
    gbox(G, "door", DOOR_FRONT[0] - 0.02, DOOR_FRONT[0] + 0.05, F1, F1 + 2.38, Z1 - 0.1 - 1.15, Z1 - 0.1, mats["door"])
    gbox(G, "door", -4.6, -3.4, F1, F1 + 2.38, Z0 + 0.03, Z0 + 0.07, mats["door"])
    # Corner and floor-line trim
    for x in (X0, X1):
        for z in (Z0, Z1):
            gbox(G, "corner", x - 0.15, x + 0.15, 0, C2, z - 0.15, z + 0.15, mats["trim"])
    for (x0, x1, z0, z1) in ((X0 - 0.16, X1 + 0.16, Z1, Z1 + 0.16), (X0 - 0.16, X1 + 0.16, Z0 - 0.16, Z0), (X0 - 0.16, X0, Z0, Z1), (X1, X1 + 0.16, Z0, Z1)):
        gbox(G, "band", x0, x1, F2 - 0.05, F2 + 0.15, z0, z1, mats["trim"])

    # ----- ground floor interior -----
    # Hall / office wall, the office door at the front, the kitchen arch at the back.
    wall(G, "z", -2.0, Z0, Z1, F1, C1, [(Z0, -4.6, F1, F1 + 2.6), (1.95, 2.95, F1, F1 + 2.2)], int_layers(plaster))
    door_frame(G, "z", -2.0, 1.95, 2.95, F1 + 2.2, F1, mats, 0.2)
    wall(G, "x", -2.0, -2.0, X1, F1, C1, [], int_layers(plaster))  # office / kitchen
    # Skirting along the main rooms
    for (x0, x1, z0, z1) in ((X0, X1, Z1 - 0.14, Z1 - 0.12), (X0, X1, Z0 + 0.12, Z0 + 0.14)):
        gbox(G, "skirting", x0, x1, F1, F1 + 0.1, z0 - 0.01, z1 + 0.01, mats["trim"])

    # Stairs: a solid run of oak steps against the office wall, rising toward the back.
    t = (STAIR_Z[0] - STAIR_Z[1]) / STEPS
    r = (F2 - F1) / STEPS
    for k in range(1, STEPS + 1):
        zf = STAIR_Z[0] - (k - 1) * t
        gbox(G, "step", vx0, vx1, F1, F1 + k * r, zf - t, zf, mats["stair"])
        gbox(G, "nosing", vx0 - 0.02, vx1, F1 + k * r - 0.03, F1 + k * r + 0.005, zf - 0.03, zf + 0.02, mats["stair_dark"])
    # Stringer on the open side and a handrail on posts
    for k in range(0, STEPS, 4):
        zf = STAIR_Z[0] - k * t - t / 2
        y = F1 + (k + 1) * r
        gbox(G, "baluster", vx0 + 0.03, vx0 + 0.07, y, y + 0.95, zf - 0.02, zf + 0.02, mats["metal"])
    _rail(G, vx0 + 0.05, STAIR_Z[0], F1 + r + 0.95, STAIR_Z[1], F2 + 0.95, mats["stair_dark"])

    # ----- upper floor exterior -----
    uw = (0.9, 2.2)
    front_u = [(-10.6, -7.4, F2 + uw[0], F2 + uw[1]), (-5.2, -4.0, F2 + uw[0], F2 + uw[1]), (-0.2, 2.8, F2 + uw[0], F2 + uw[1])]
    back_u = [(-4.6, -3.4, F2 + uw[0], F2 + uw[1]), (0.4, 1.8, F2 + 1.3, F2 + uw[1])]
    sideL_u = [(-6.5, -5.5, F2 + 1.2, F2 + uw[1]), (1.5, 2.6, F2 + uw[0], F2 + uw[1])]
    sideR_u = [(1.3, 2.4, F2 + uw[0], F2 + uw[1])]
    wall(U, "x", Z1, X0, X1, F2, C2, front_u, ext_layers(render, plaster, +1))
    wall(U, "x", Z0, X0, X1, F2, C2, back_u, ext_layers(render, plaster, -1))
    wall(U, "z", X0, Z0, Z1, F2, C2, sideL_u, ext_layers(render, plaster, -1))
    wall(U, "z", X1, Z0, Z1, F2, C2, sideR_u, ext_layers(render, plaster, +1))
    for (a0, a1, b, tt) in front_u:
        window(U, "x", Z1, a0, a1, b, tt, +1, mats)
    for (a0, a1, b, tt) in back_u:
        window(U, "x", Z0, a0, a1, b, tt, -1, mats)
    for (a0, a1, b, tt) in sideL_u:
        window(U, "z", X0, a0, a1, b, tt, -1, mats)
    for (a0, a1, b, tt) in sideR_u:
        window(U, "z", X1, a0, a1, b, tt, +1, mats)

    # ----- upper floor interior -----
    wall(U, "z", -6.0, Z0, Z1, F2, C2, [(-1.0, 0.0, F2, F2 + 2.2)], int_layers(plaster))  # hall / bedroom
    door_frame(U, "z", -6.0, -1.0, 0.0, F2 + 2.2, F2, mats, 0.2)
    wall(U, "x", -4.0, X0, -6.0, F2, C2, [(-9.5, -8.5, F2, F2 + 2.2)], int_layers(plaster))  # bedroom / closet
    door_frame(U, "x", -4.0, -9.5, -8.5, F2 + 2.2, F2, mats, 0.2)
    wall(U, "z", -2.0, Z0, Z1, F2, C2, [(-6.5, -5.5, F2, F2 + 2.2), (1.95, 2.95, F2, F2 + 2.2)], int_layers(plaster))
    door_frame(U, "z", -2.0, -6.5, -5.5, F2 + 2.2, F2, mats, 0.2)
    door_frame(U, "z", -2.0, 1.95, 2.95, F2 + 2.2, F2, mats, 0.2)
    wall(U, "x", -3.0, -2.0, X1, F2, C2, [], int_layers(mats["bath_wall"]))  # guest / bath
    # Railing around the stair opening
    for z in [STAIR_Z[1] + i * 0.5 for i in range(14)] + [STAIR_Z[0]]:
        gbox(U, "baluster", vx0 - 0.02, vx0 + 0.02, F2, F2 + 0.95, z - 0.02, z + 0.02, mats["metal"])
    for x in (vx0 + 0.5, vx1 - 0.05):
        gbox(U, "baluster", x - 0.02, x + 0.02, F2, F2 + 0.95, STAIR_Z[0] - 0.02, STAIR_Z[0] + 0.02, mats["metal"])
    gbox(U, "handrail", vx0 - 0.04, vx0 + 0.04, F2 + 0.93, F2 + 1.0, STAIR_Z[1], STAIR_Z[0] + 0.04, mats["stair_dark"])
    gbox(U, "handrail", vx0, vx1, F2 + 0.93, F2 + 1.0, STAIR_Z[0] - 0.04, STAIR_Z[0] + 0.04, mats["stair_dark"])

    # ----- porch and back step -----
    gbox(G, "porch", -5.6, -2.4, 0, F1, Z1, Z1 + 1.8, mats["patio"])
    gbox(G, "canopy", -5.8, -2.2, F1 + 2.75, F1 + 2.9, Z1, Z1 + 2.0, mats["trim"])
    for x in (-5.6, -2.4):
        gbox(G, "post", x - 0.08, x + 0.08, F1, F1 + 2.75, Z1 + 1.75, Z1 + 1.91, mats["trim"])
    gbox(G, "step", -4.9, -3.1, 0, F1, Z0 - 1.0, Z0, mats["concrete"])


def _rail(group, x, z0, y0, z1, y1, mat):
    """A sloped handrail from (z0, y0) to (z1, y1) at x."""
    L = math.hypot(z1 - z0, y1 - y0)
    o = box("rail", (0.05, L, 0.06), B(x, (y0 + y1) / 2, (z0 + z1) / 2), mat)
    o.rotation_euler = (math.atan2(y1 - y0, -(z1 - z0)), 0, 0)
    put(group, o)


# ---------- garage ----------


def garage(mats):
    G = "G_shell"
    brick = mats["brick"]
    inner = mats["garage_wall"]
    gx0, gx1, gz0, gz1 = X1, GX1, GZ0, Z1
    gbox(G, "garage_floor", gx0, gx1, 0, 0.13, gz0, gz1, mats["garage_floor"])
    wall(G, "x", gz1, gx0 + TE, gx1, 0, GTOP, [(GDOOR[0], GDOOR[1], 0.13, GDOOR[2])], ext_layers(brick, inner, +1))
    wall(G, "x", gz0, gx0 + TE, gx1, 0, GTOP, [], ext_layers(brick, inner, -1))
    wall(G, "z", gx1, gz0, gz1, 0, GTOP, [(-4.2, -2.6, 1.2, 2.3)], ext_layers(brick, inner, +1))
    window(G, "z", gx1, -4.2, -2.6, 1.2, 2.3, +1, mats, mullion=False)
    door_frame(G, "x", gz1, GDOOR[0], GDOOR[1], GDOOR[2], 0.13, mats, 0.3)
    for x in (gx1,):
        for z in (gz0, gz1):
            gbox(G, "corner", x - 0.15, x + 0.15, 0, GTOP, z - 0.15, z + 0.15, mats["trim"])

    # The door: horizontal ribbed panel, origin at the hinge on its top edge.
    x0, x1, top = GDOOR
    d = box("GarageDoor", (x1 - x0 - 0.02, 0.06, top - 0.14), B((x0 + x1) / 2, (top + 0.13) / 2, gz1 - 0.08), mats["shutter"])
    bpy.context.scene.cursor.location = B((x0 + x1) / 2, top, gz1 - 0.08)
    bpy.ops.object.select_all(action="DESELECT")
    d.select_set(True)
    bpy.context.view_layer.objects.active = d
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    put("GarageDoor", d)

    # Roof: a gable with its ridge front to back, low enough to clear the bedroom window above.
    pitch = math.radians(24)
    over = 0.35
    half = (gx1 - gx0) / 2 + over
    rise = half * math.tan(pitch)
    cx = (gx0 + gx1) / 2
    _gable_roof("GarageRoof", cx, (gz0 + gz1) / 2, half, (gz1 - gz0) / 2 + over, GTOP, rise, "z", mats)
    # Gable ends above the walls
    for z in (gz0, gz1):
        _triangle("GarageRoof", [(gx0, GTOP, z), (gx1, GTOP, z), (cx, GTOP + (gx1 - gx0) / 2 * math.tan(pitch), z)], 2 * TE, mats["brick"])


def _gable_roof(group, cx, cz, half, length, eave, rise, ridge_axis, mats, mat_key="roof"):
    """Two sloped planes meeting at a ridge along `ridge_axis` ('x' or 'z'), plus fascia and ridge cap."""
    slope = math.hypot(half, rise)
    ang = math.atan2(rise, half)
    for side in (-1, 1):
        if ridge_axis == "x":
            o = box("roof", (2 * length, slope, 0.12), B(cx, eave + rise / 2 + 0.06, cz + side * half / 2), mats[mat_key])
            o.rotation_euler = (side * ang, 0, 0)
        else:
            o = box("roof", (slope, 2 * length, 0.12), B(cx + side * half / 2, eave + rise / 2 + 0.06, cz), mats[mat_key])
            o.rotation_euler = (0, side * ang, 0)
        put(group, o)
    if ridge_axis == "x":
        gbox(group, "ridge", cx - length, cx + length, eave + rise + 0.02, eave + rise + 0.2, cz - 0.15, cz + 0.15, mats["trim_dark"])
        for side in (-1, 1):
            gbox(group, "fascia", cx - length, cx + length, eave - 0.2, eave + 0.05, cz + side * half - 0.04, cz + side * half + 0.04, mats["trim"])
    else:
        gbox(group, "ridge", cx - 0.15, cx + 0.15, eave + rise + 0.02, eave + rise + 0.2, cz - length, cz + length, mats["trim_dark"])
        for side in (-1, 1):
            gbox(group, "fascia", cx + side * half - 0.04, cx + side * half + 0.04, eave - 0.2, eave + 0.05, cz - length, cz + length, mats["trim"])


def _triangle(group, pts, thick, mat):
    import bmesh

    bm = bmesh.new()
    vs = [bm.verts.new(B(*p)) for p in pts]
    bm.faces.new(vs)
    me = bpy.data.meshes.new("gable")
    bm.to_mesh(me)
    o = bpy.data.objects.new("gable", me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    mod = o.modifiers.new("solid", "SOLIDIFY")
    mod.thickness = thick
    mod.offset = 0
    bpy.ops.object.modifier_apply(modifier="solid")
    o.data.materials.append(mat)
    return put(group, o)


def main_roof(mats):
    pitch = math.radians(30)
    over = 0.45
    half = (Z1 - Z0) / 2 + over
    rise = half * math.tan(pitch)
    cx, cz = (X0 + X1) / 2, (Z0 + Z1) / 2
    _gable_roof("Roof", cx, cz, half, (X1 - X0) / 2 + over, C2, rise, "x", mats)
    peak = C2 + (Z1 - Z0) / 2 * math.tan(pitch)
    for x in (X0, X1):
        _triangle("Roof", [(x, C2, Z0), (x, C2, Z1), (x, peak, cz)], 2 * TE, mats["render"])
    # The upper ceiling goes with the roof, so the camera can look down into the rooms upstairs.
    gbox("Roof", "ceiling", X0, X1, C2, C2 + 0.04, Z0, Z1, mats["ceiling"])
    # Porch light by the door and house number plaque
    gbox("G_shell", "plaque", -2.1, -1.5, F1 + 1.6, F1 + 1.9, Z1 + TE, Z1 + TE + 0.03, mats["trim_dark"])


# ---------- furniture ----------


def ph(group, mid, x, z, yaw=0.0, y=0.0, fit=None, axis=2, center=False, limit=3000):
    """Place a Poly Haven model: bottom centre (or centre) at game (x, y, z), facing game yaw
    (0 = toward the street, +z). `fit` scales its size along Blender `axis` to that many metres."""
    path = glob.glob(os.path.join(PH, "models", mid, "*.gltf"))
    if not path:
        print("missing model", mid)
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path[0])
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = mid
    USED.add(mid)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if tris > limit:
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.ratio = limit / tris
        bpy.ops.object.modifier_apply(modifier="dec")
    xs = [v.co.x for v in o.data.vertices]
    ys = [v.co.y for v in o.data.vertices]
    zs = [v.co.z for v in o.data.vertices]
    lo, hi = (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))
    s = 1.0
    if fit:
        s = fit / (hi[axis] - lo[axis])
    cxm, cym = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
    base = (lo[2] + hi[2]) / 2 if center else lo[2]
    for v in o.data.vertices:
        v.co.x = (v.co.x - cxm) * s
        v.co.y = (v.co.y - cym) * s
        v.co.z = (v.co.z - base) * s
    o.rotation_euler = (0, 0, yaw)
    o.location = B(x, y, z)
    return put(group, o)


def cyl(group, name, x, y, z, r, h, mat, verts=24):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=B(x, y + h / 2, z))
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    return put(group, o)


def furniture(mats):
    G, U, Y = "G_furniture", "U_furniture", "G_garage"
    fl = F1
    # ---- living room (x -12..-6): sofa facing the TV on the front wall, dining at the back ----
    ph(G, "sofa_03", -9.0, -0.9, 0, fl)
    ph(G, "throw_pillows_01", -9.6, -0.95, 0, fl + 0.42, fit=0.9, axis=0)
    ph(G, "ArmChair_01", -11.2, 0.9, math.pi / 2, fl)
    ph(G, "modern_coffee_table_01", -9.0, 0.85, math.pi / 2, fl)
    ph(G, "side_table_01", -7.25, -1.0, 0, fl)
    ph(G, "potted_plant_02", -11.4, -7.4, 0, fl, limit=12000)
    ph(G, "modern_wooden_cabinet", -9.0, 2.62, math.pi, fl, fit=2.2, axis=0)
    gbox(G, "rug", -10.8, -7.2, fl, fl + 0.012, -0.2, 2.2, mats["rug"])
    gbox(G, "tv", -10.0, -8.0, fl + 0.85, fl + 2.0, 2.8, 2.86, mats["black"])
    put("Screen_TV", box("Screen_TV", (1.92, 0.005, 1.08), B(-9.0, fl + 1.425, 2.795), mats["tv_screen"]))
    # Floor lamp beside the sofa
    cyl(G, "lamp_pole", -7.0, fl, -1.9, 0.015, 1.55, mats["metal"])
    cyl(G, "lamp_base", -7.0, fl, -1.9, 0.16, 0.03, mats["metal"])
    bpy.ops.mesh.primitive_cone_add(radius1=0.24, radius2=0.16, depth=0.3, location=B(-7.0, fl + 1.65, -1.9))
    o = bpy.context.active_object
    o.name = "LampShade"
    o.data.materials.append(mats["lampshade"])
    put("LampShade", o)
    ph(G, "hanging_picture_frame_02", -12.0 + TE + 0.03, -2.25, math.pi / 2, fl + 1.75, center=True, fit=1.2, axis=0)
    # Dining table at the back of the room
    ph(G, "round_wooden_table_01", -9.0, -5.6, 0, fl, fit=1.2, axis=0)
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        ph(G, "dining_chair_02", -9.0 + math.sin(a) * 0.78, -5.6 + math.cos(a) * 0.78, a + math.pi, fl)
    # ---- dining and kitchen (x -2..4, z -8..-2) ----
    # Counter along the back wall with a sink under the window, the stove, a tall fridge.
    cab, top = mats["cabinet"], mats["counter"]
    gbox(G, "cabinets", -1.28, 3.86, fl, fl + 0.86, Z0 + 0.12, Z0 + 0.72, cab)
    gbox(G, "counter", -1.28, 3.86, fl + 0.86, fl + 0.9, Z0 + 0.1, Z0 + 0.76, top)
    gbox(G, "plinth", -1.28, 3.86, fl, fl + 0.1, Z0 + 0.7, Z0 + 0.74, mats["black"])
    for x in [-0.95 + 0.6 * i for i in range(8)]:
        gbox(G, "handle", x - 0.12, x + 0.12, fl + 0.74, fl + 0.76, Z0 + 0.72, Z0 + 0.74, mats["metal"])
    gbox(G, "sink", 0.65, 1.75, fl + 0.82, fl + 0.905, Z0 + 0.25, Z0 + 0.62, mats["steel"])
    cyl(G, "tap", 1.2, fl + 0.9, Z0 + 0.2, 0.02, 0.32, mats["steel"])
    gbox(G, "tap_spout", 1.18, 1.22, fl + 1.18, fl + 1.22, Z0 + 0.2, Z0 + 0.42, mats["steel"])
    gbox(G, "upper_cab", -1.9, -0.2, fl + 1.55, fl + 2.3, Z0 + 0.12, Z0 + 0.46, cab)
    gbox(G, "upper_cab", 2.8, 3.86, fl + 1.55, fl + 2.3, Z0 + 0.12, Z0 + 0.46, cab)
    for (x0b, x1b) in ((-1.9, 0.0), (2.4, 3.86)):
        gbox(G, "backsplash", x0b, x1b, fl + 0.9, fl + 1.55, Z0 + 0.12, Z0 + 0.13, mats["tile_wall"])
    ph(G, "electric_stove", -1.6, Z0 + 0.45, 0, fl, fit=0.62, axis=0)
    gbox(G, "fridge", 3.1, 3.86, fl, fl + 2.0, -4.2, -3.4, mats["steel"])
    gbox(G, "fridge_gap", 3.08, 3.1, fl + 1.2, fl + 1.22, -4.2, -3.4, mats["black"])
    gbox(G, "fridge_handle", 3.04, 3.08, fl + 0.9, fl + 1.5, -3.55, -3.5, mats["metal"])
    ph(G, "vintage_microwave", 2.6, Z0 + 0.42, 0, fl + 0.9, fit=0.5, axis=0)
    ph(G, "vintage_electric_kettle", 0.0, Z0 + 0.45, 0, fl + 0.9)
    ph(G, "potted_plant_04", 2.2, Z0 + 0.3, 0, fl + 0.9)
    # Island
    gbox(G, "island", -0.4, 1.8, fl, fl + 0.9, -5.8, -4.9, cab)
    gbox(G, "island_top", -0.5, 1.9, fl + 0.9, fl + 0.94, -5.9, -4.8, top)
    ph(G, "wooden_bowl_01", 0.7, -5.35, 0, fl + 0.94)
    # ---- office (x -2..4, z -2..3): the desk with the resume ----
    dx, dz = 1.0, -1.45
    wood = mats["desk"]
    gbox(G, "desk_top", dx - 1.1, dx + 1.1, fl + 0.74, fl + 0.78, dz - 0.4, dz + 0.4, wood)
    for sx in (-1, 1):
        gbox(G, "desk_side", dx + sx * 1.05 - 0.03, dx + sx * 1.05 + 0.03, fl, fl + 0.74, dz - 0.38, dz + 0.38, mats["black"])
    gbox(G, "drawer", dx - 1.0, dx - 0.5, fl + 0.3, fl + 0.72, dz - 0.36, dz + 0.36, wood)
    gbox(G, "laptop", dx - 0.17, dx + 0.17, fl + 0.78, fl + 0.795, dz - 0.02, dz + 0.22, mats["aluminium"])
    lid = box("lid", (0.34, 0.012, 0.23), B(dx, fl + 0.9, dz - 0.04), mats["aluminium"])
    lid.rotation_euler = (math.radians(-12), 0, 0)
    put(G, lid)
    scr = box("Screen", (0.31, 0.004, 0.2), B(dx, fl + 0.9, dz - 0.033), mats["screen"])
    scr.rotation_euler = (math.radians(-12), 0, 0)
    put("Screen", scr)
    gbox(G, "monitor", dx + 0.35, dx + 0.95, fl + 0.95, fl + 1.32, dz - 0.25, dz - 0.22, mats["black"])
    gbox(G, "monitor_stand", dx + 0.62, dx + 0.68, fl + 0.78, fl + 0.95, dz - 0.27, dz - 0.2, mats["black"])
    for i in range(3):
        p = box("paper", (0.21, 0.297, 0.004), B(dx - 0.55, fl + 0.785 + i * 0.004, dz + 0.1), mats["paper"])
        p.rotation_euler = (0, 0, math.radians(rng.uniform(-12, 12)))
        put(G, p)
    cyl(G, "mug", dx - 0.85, fl + 0.78, dz + 0.15, 0.045, 0.1, mats["mug"])
    ph(G, "desk_lamp_arm_01", dx - 0.85, dz - 0.25, 0.4, fl + 0.78)
    ph(G, "modern_arm_chair_01", dx, dz + 0.75, math.pi, fl, fit=0.7, axis=0)
    ph(G, "wooden_display_shelves_01", 3.55, 0.4, -math.pi / 2, fl, fit=1.9, axis=2)
    ph(G, "potted_plant_01", -1.5, 2.5, 0, fl, fit=1.1, axis=2, limit=12000)
    gbox(G, "rug", -0.3, 2.6, fl, fl + 0.012, -1.6, 1.8, mats["rug2"])
    ph(G, "hanging_picture_frame_01", -2.0 + TI / 2 + 0.03, -0.5, math.pi / 2, fl + 1.6, center=True)
    # Hall
    ph(G, "planter_box_02", -5.5, -7.6, 0, fl, fit=0.9, axis=0)

    # ---- garage (x 4..11.4) ----
    ph(Y, "steel_frame_shelves_01", 10.8, -5.4, -math.pi / 2, 0.13, fit=1.9, axis=2)
    ph(Y, "steel_frame_shelves_01", 10.8, 1.4, -math.pi / 2, 0.13, fit=1.9, axis=2)
    ph(Y, "WoodenTable_03", 7.2, GZ0 + 0.45, 0, 0.13, fit=1.8, axis=0)
    ph(Y, "metal_tool_chest", 9.3, GZ0 + 0.35, 0, 0.13)
    ph(Y, "tire_pump", 10.3, GZ0 + 0.25, 0, 0.13)
    ph(Y, "ladder_sectioned_01", 4.45, -2.5, math.pi / 2, 0.13, limit=4000)
    for i, (x, z) in enumerate(((10.9, -3.9), (10.85, -3.35), (10.9, -3.65))):
        ph(Y, "cardboard_box_01", x, z, i * 0.6, 0.13 + (0.34 if i == 2 else 0), limit=1500)
    ph(Y, "plastic_crate_01", 6.0, GZ0 + 0.35, 0.2, 0.13, limit=2000)
    ph(Y, "garden_hose_wall_mounted_01", 4.0 + TE + 0.13, 1.6, math.pi / 2, 1.2, center=True)
    gbox(Y, "pegboard", 6.2, 8.4, 1.1, 2.1, GZ0 + TE, GZ0 + TE + 0.03, mats["pegboard"])
    for i in range(6):
        gbox(Y, "tool", 6.4 + i * 0.35, 6.46 + i * 0.35, 1.35, 1.85, GZ0 + TE + 0.03, GZ0 + TE + 0.06, mats["metal"] if i % 2 else mats["red"])
    gbox(Y, "oil_stain", 7.0, 8.4, 0.131, 0.133, -2.0, 0.0, mats["stain"])
    # ---- yard ----
    ph(Y, "outdoor_table_chair_set_01", -7.0, -10.4, math.pi / 2, 0.13)
    ph(Y, "stone_fire_pit", -3.4, -11.0, 0, 0.13)
    ph(Y, "planter_box_02", -8.0, 3.45, 0, 0.11)
    ph(Y, "planter_box_02", 0.4, 3.45, 0, 0.11)
    ph(Y, "garden_gnome", -2.0, 5.2, 0.4, 0.11, limit=3000)
    ph(Y, "potted_plant_02", -5.3, Z1 + 1.5, 0, F1, limit=8000)
    ph(Y, "potted_plant_02", -2.7, Z1 + 1.5, 0, F1, limit=8000)
    gbox("G_shell", "patio", -11.0, -1.0, 0, 0.13, -13.0, Z0, mats["patio"])
    gbox(Y, "mailbox_post", -5.75, -5.65, 0.11, 1.15, 18.0, 18.1, mats["desk"])
    gbox(Y, "mailbox", -5.92, -5.48, 1.1, 1.35, 17.8, 18.3, mats["black"])

    # ---- upper floor ----
    f2 = F2
    # Master bedroom (x -12..-6, z -4..3): bed against the side wall, facing the windows.
    _bed(U, -10.78, -0.4, math.pi / 2, f2, 1.8, mats, mats["duvet"])
    ph(U, "ClassicNightstand_01", -11.6, -2.0, math.pi / 2, f2)
    ph(U, "ClassicNightstand_01", -11.6, 1.2, math.pi / 2, f2)
    ph(U, "vintage_wooden_drawer_01", -6.55, 1.75, -math.pi / 2, f2, fit=1.3, axis=0)
    ph(U, "Ottoman_01", -9.2, -0.4, math.pi / 2, f2)
    gbox(U, "rug", -10.5, -7.0, f2, f2 + 0.012, -2.4, 1.6, mats["rug"])
    ph(U, "hanging_picture_frame_02", -12.0 + TE + 0.03, -0.4, math.pi / 2, f2 + 1.65, center=True, fit=1.3, axis=0)
    ph(U, "potted_plant_02", -6.6, 2.4, 0, f2, limit=8000)
    # Walk-in closet (x -12..-6, z -8..-4): rails of clothes, shelves, a long mirror, a bench.
    _closet(U, mats)
    # Upper hall: a plant and pictures
    ph(U, "potted_plant_01", -5.5, -7.5, 0, f2, fit=1.0, axis=2, limit=8000)
    ph(U, "hanging_picture_frame_01", -6.0 + TI / 2 + 0.03, -2.5, math.pi / 2, f2 + 1.6, center=True)
    # Guest room (x -2..4, z -3..3)
    _bed(U, 2.76, 0.0, -math.pi / 2, f2, 1.4, mats, mats["duvet2"])
    ph(U, "painted_wooden_nightstand", 3.6, -1.35, -math.pi / 2, f2)
    ph(U, "wall_clock", -2.0 + TI / 2 + 0.03, 0.0, math.pi / 2, f2 + 1.9, center=True)
    ph(U, "ArmChair_01", -1.1, -2.2, math.pi * 0.8, f2)
    gbox(U, "rug", -0.5, 2.6, f2, f2 + 0.012, -1.5, 1.5, mats["rug2"])
    # Bathroom (x -2..4, z -8..-3)
    b = mats["porcelain"]
    gbox(U, "tub", -1.85, -0.15, f2, f2 + 0.55, Z0 + 0.12, Z0 + 0.9, b)
    gbox(U, "tub_water", -1.75, -0.25, f2 + 0.5, f2 + 0.52, Z0 + 0.22, Z0 + 0.8, mats["water"])
    ph(U, "rubber_duck_toy", -1.0, Z0 + 0.5, 0.6, f2 + 0.52, fit=0.12, axis=2)
    gbox(U, "vanity", 2.4, 3.86, f2, f2 + 0.85, -6.2, -4.6, mats["cabinet"])
    gbox(U, "vanity_top", 2.35, 3.86, f2 + 0.85, f2 + 0.9, -6.25, -4.55, mats["counter"])
    gbox(U, "basin", 2.75, 3.45, f2 + 0.9, f2 + 0.98, -5.75, -5.05, b)
    gbox(U, "bath_mirror", 3.85, 3.87, f2 + 1.15, f2 + 2.0, -6.0, -4.8, mats["mirror"])
    gbox(U, "toilet_base", 3.2, 3.6, f2, f2 + 0.42, -7.6, -7.2, b)
    gbox(U, "toilet_seat", 3.05, 3.65, f2 + 0.38, f2 + 0.45, -7.65, -7.15, b)
    gbox(U, "toilet_tank", 3.62, 3.86, f2 + 0.42, f2 + 0.85, -7.65, -7.15, b)
    gbox(U, "bath_mat", 0.3, 1.2, f2, f2 + 0.012, -6.3, -5.7, mats["towel"])
    gbox(U, "towel", -0.2, 0.5, f2 + 1.0, f2 + 1.5, Z0 + TE / 2 + 0.06, Z0 + TE / 2 + 0.1, mats["towel"])


def _books(group, x, z, span, y, mats):
    cols = [(0.55, 0.12, 0.1), (0.1, 0.25, 0.45), (0.85, 0.7, 0.3), (0.15, 0.4, 0.25), (0.8, 0.8, 0.75), (0.2, 0.2, 0.22)]
    bm = [M.flat(f"book{i}", c, 0.7) for i, c in enumerate(cols)]
    for shelf in (0.42, 0.85, 1.28):
        zz = z - span / 2
        while zz < z + span / 2:
            w = rng.uniform(0.03, 0.06)
            h = rng.uniform(0.2, 0.3)
            gbox(group, "book", x - 0.1, x + 0.1, y + shelf, y + shelf + h, zz, zz + w, rng.choice(bm))
            zz += w + 0.004


def _bed(group, x, z, yaw, y, width, mats, duvet):
    """A platform bed, head against the wall behind it (yaw = the way its foot points)."""
    L = 2.1
    objs = []
    objs.append(box("bed_frame", (width + 0.1, L + 0.05, 0.3), (0, 0, 0.15), mats["desk"]))
    objs.append(box("mattress", (width, L - 0.05, 0.22), (0, -0.02, 0.41), mats["sheet"]))
    objs.append(box("duvet", (width + 0.06, L * 0.68, 0.08), (0, -L * 0.16 - 0.02, 0.55), duvet))
    objs.append(box("headboard", (width + 0.2, 0.1, 1.1), (0, L / 2 + 0.03, 0.55), mats["headboard"]))
    for sx in (-1, 1):
        objs.append(box("pillow", (width / 2 - 0.12, 0.45, 0.14), (sx * width / 4, L / 2 - 0.32, 0.6), mats["sheet"]))
    # Model faces -Y (toward the street in game terms); turn and place.
    for o in objs:
        lx, ly, lz = o.location
        c, s = math.cos(yaw), math.sin(yaw)
        o.location = (x + lx * c - ly * s, -z + lx * s + ly * c, y + lz)
        o.rotation_euler = (0, 0, yaw)
        put(group, o)


OUTFIT_COLORS = [(0.9, 0.9, 0.88), (0.08, 0.08, 0.09), (0.12, 0.17, 0.32), (0.55, 0.1, 0.1), (0.36, 0.4, 0.22),
                 (0.62, 0.74, 0.86), (0.75, 0.6, 0.42), (0.3, 0.3, 0.33)]


def _mat(mats, key, make):
    if key not in mats:
        mats[key] = make()
    return mats[key]


def _closet(group, mats):
    """A walk-in closet: hanging rails on two walls, shelves, shoes, a long mirror and a bench."""
    f2 = F2
    x0, x1, z0, z1 = X0 + TE, -6.0 - TI / 2, Z0 + TE, -4.0 - TI / 2
    wood = mats["closet_wood"]
    # Back wall (z0): a full-width unit of rails and shelves.
    for zz, xa, xb, along in ((z0, x0, x1, "x"),):
        gbox(group, "closet_back", xa, xb, f2, f2 + 2.4, zz, zz + 0.02, wood)
        gbox(group, "shelf", xa, xb, f2 + 2.0, f2 + 2.03, zz, zz + 0.5, wood)
        gbox(group, "rail", xa + 0.05, xb - 0.05, f2 + 1.85, f2 + 1.87, zz + 0.28, zz + 0.3, mats["steel"])
        # Hanging shirts and jackets
        n = 26
        for i in range(n):
            cx = xa + 0.2 + (xb - xa - 0.4) * i / (n - 1)
            c = OUTFIT_COLORS[(i * 3) % len(OUTFIT_COLORS)]
            m = _mat(mats, f"cloth{c}", lambda: M.fabric(f"cloth{len(mats)}", c, 90))
            long_ = rng.random() < 0.3
            h = 1.05 if long_ else 0.8
            g = box("garment", (0.04, 0.5, h), B(cx, f2 + 1.84 - h / 2, zz + 0.29), m)
            g.rotation_euler = (0, 0, math.radians(rng.uniform(-8, 8)))
            put(group, g)
            gbox(group, "hanger", cx - 0.01, cx + 0.01, f2 + 1.84, f2 + 1.88, zz + 0.2, zz + 0.38, mats["steel"])
        # Folded stacks on the shelf above
        for i in range(8):
            cx = xa + 0.4 + (xb - xa - 0.8) * i / 7
            c = OUTFIT_COLORS[(i * 5 + 1) % len(OUTFIT_COLORS)]
            m = _mat(mats, f"cloth{c}", lambda: M.fabric(f"cloth{len(mats)}", c, 90))
            gbox(group, "folded", cx - 0.17, cx + 0.17, f2 + 2.03, f2 + 2.03 + rng.uniform(0.12, 0.25), zz + 0.08, zz + 0.42, m)
    # Side wall (x0): shoe shelves and drawers
    gbox(group, "drawers", x0, x0 + 0.55, f2, f2 + 0.95, z0 + 0.6, z1 - 0.2, wood)
    for i in range(3):
        gbox(group, "drawer_line", x0 + 0.55, x0 + 0.56, f2 + 0.3 + i * 0.3, f2 + 0.31 + i * 0.3, z0 + 0.65, z1 - 0.25, mats["black"])
    gbox(group, "top", x0, x0 + 0.58, f2 + 0.95, f2 + 0.98, z0 + 0.58, z1 - 0.18, mats["counter"])
    for row in range(2):
        for i in range(5):
            c = [(0.1, 0.1, 0.1), (0.92, 0.92, 0.9), (0.45, 0.28, 0.15), (0.2, 0.25, 0.4)][(i + row) % 4]
            m = _mat(mats, f"shoe{c}", lambda: M.flat(f"shoe{len(mats)}", c, 0.5))
            zz = z0 + 0.8 + i * 0.5
            for k in (-0.06, 0.06):
                gbox(group, "shoe", x0 + 0.1, x0 + 0.38, f2 + 1.0 + row * 0.02, f2 + 1.1 + row * 0.02, zz + k - 0.045, zz + k + 0.045, m)
    # A long mirror on the partition by the door, and a bench in the middle.
    ph(group, "ornate_mirror_01", -6.0 - TI / 2 - 0.04, -6.0, -math.pi / 2, f2 + 1.15, center=True, fit=1.8, axis=2)
    ph(group, "Ottoman_01", -8.6, -6.0, 0, f2)
    gbox(group, "rug", -10.0, -7.2, f2, f2 + 0.012, -7.2, -4.8, mats["rug2"])


# ---------- the neighbours ----------


def neighbour(name, kind, mats):
    """One of three neighbour houses, origin at ground centre, front door facing +z."""
    g = name
    if kind == "A":  # single-storey ranch, brick, long gable
        w, d, h = 13.0, 8.0, 3.2
        wallm, roofm = mats["brick"], mats["roof"]
    elif kind == "B":  # two-storey, painted brick, slate roof, porch
        w, d, h = 9.0, 8.0, 6.0
        wallm, roofm = mats["painted_brick"], mats["slate"]
    else:  # two-storey render with a garage wing, clay tiles
        w, d, h = 9.0, 8.5, 6.0
        wallm, roofm = mats["render2"], mats["clay_roof"]
    x0, x1, z0, z1 = -w / 2, w / 2, -d / 2, d / 2
    front = []
    door = (-0.6, 0.6, 0.15, 2.4) if kind != "A" else (-2.6, -1.4, 0.15, 2.4)
    front.append(door)
    wins_g = [(-3.6, -1.6), (1.6, 3.6)] if kind != "A" else [(-5.6, -3.6), (-0.6, 1.6), (3.0, 5.4)]
    for a, b in wins_g:
        front.append((a, b, 1.0, 2.3))
    floors = [(0.0, 1.0, 2.3)]
    if h > 4:
        floors.append((3.0, 3.9, 5.2))
    openings = [o for o in front]
    for (fy, b, t) in floors[1:]:
        for a, bb in ((-3.6, -1.6), (-0.6, 0.6), (1.6, 3.6)):
            openings.append((a, bb, b, t))
    wall(g, "x", z1, x0, x1, 0, h, openings, [(0, 2 * TE, wallm, 0)])
    sides = []
    for (fy, b, t) in floors:
        sides += [(-2.5, -0.9, fy + 1.0 if fy else b, t)]
    wall(g, "x", z0, x0, x1, 0, h, [(a, bb, fy + 1.0, fy + 2.2 if fy else 2.3) for (fy, _, _) in floors for a, bb in ((-2.5, -1.0), (1.0, 2.5))], [(0, 2 * TE, wallm, 0)])
    wall(g, "z", x0, z0, z1, 0, h, [(-1.0, 1.0, b if not fy else fy + 1.0, t) for (fy, b, t) in floors], [(0, 2 * TE, wallm, 0)])
    wall(g, "z", x1, z0, z1, 0, h, [(-1.0, 1.0, b if not fy else fy + 1.0, t) for (fy, b, t) in floors], [(0, 2 * TE, wallm, 0)])
    # Glass and frames (dark glass: nobody sees inside; some windows glow at night in code)
    for (a, b, bt, tp) in openings[1:]:
        window(g, "x", z1, a, b, bt, tp, +1, mats)
    for (fy, _, _) in floors:
        for a, bb in ((-2.5, -1.0), (1.0, 2.5)):
            window(g, "x", z0, a, bb, fy + 1.0, fy + 2.2 if fy else 2.3, -1, mats, mullion=False)
        for x, out in ((x0, -1), (x1, 1)):
            window(g, "z", x, -1.0, 1.0, fy + 1.0, fy + 2.2 if fy else 2.3, out, mats)
    gbox(g, "door", door[0], door[1], door[2], door[3], z1 - 0.02, z1 + 0.02, mats["door_" + kind])
    door_frame(g, "x", z1, door[0], door[1], door[3], 0.0, mats)
    gbox(g, "inside", x0 + 0.2, x1 - 0.2, 0.0, h - 0.1, z0 + 0.2, z1 - 0.2, mats["black"])  # what the dark glass shows
    gbox(g, "foundation", x0 - 0.1, x1 + 0.1, 0, 0.3, z0 - 0.1, z1 + 0.1, mats["concrete"])
    gbox(g, "step", door[0] - 0.4, door[1] + 0.4, 0, 0.15, z1, z1 + 0.6, mats["concrete"])
    for x in (x0, x1):
        for z in (z0, z1):
            gbox(g, "corner", x - 0.13, x + 0.13, 0, h, z - 0.13, z + 0.13, mats["trim"])
    pitch = math.radians(28 if kind != "A" else 22)
    over = 0.45
    half = d / 2 + over
    rise = half * math.tan(pitch)
    _gable_roof(g, 0, 0, half, w / 2 + over, h, rise, "x", mats, mat_key="nbr_roof_" + kind)
    for x in (x0, x1):
        _triangle(g, [(x, h, z0), (x, h, z1), (x, h + (d / 2) * math.tan(pitch), 0)], 2 * TE, wallm)
    if kind == "B":  # porch across the front
        gbox(g, "porch", -3.5, 3.5, 0, 0.3, z1, z1 + 2.2, mats["planks"])
        gbox(g, "porch_roof", -3.7, 3.7, 2.7, 2.85, z1, z1 + 2.4, mats["trim"])
        for x in (-3.4, 3.4, -1.2, 1.2):
            gbox(g, "post", x - 0.08, x + 0.08, 0.3, 2.7, z1 + 2.0, z1 + 2.16, mats["trim"])
    if kind == "C":  # garage wing on the +x side, set back a little
        gx0, gx1, gz0, gz1 = x1, x1 + 4.2, z0 + 1.0, z1 - 0.6
        wall(g, "x", gz1, gx0, gx1, 0, 3.0, [(gx0 + 0.5, gx1 - 0.5, 0.0, 2.4)], [(0, 2 * TE, wallm, 0)])
        gbox(g, "gdoor", gx0 + 0.5, gx1 - 0.5, 0.0, 2.4, gz1 - 0.05, gz1 - 0.01, mats["shutter_white"])
        wall(g, "z", gx1, gz0, gz1, 0, 3.0, [], [(0, 2 * TE, wallm, 0)])
        wall(g, "x", gz0, gx0, gx1, 0, 3.0, [], [(0, 2 * TE, wallm, 0)])
        gbox(g, "groof", gx0 - 0.1, gx1 + 0.3, 3.0, 3.2, gz0 - 0.3, gz1 + 0.3, mats["trim_dark"])
        gbox(g, "inside", gx0, gx1 - 0.2, 0, 2.9, gz0 + 0.2, gz1 - 0.2, mats["black"])


# ---------- assemble ----------


def finish(name, objs):
    """Apply transforms, put world-space UVs on tiled materials, join into one named node."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=name != "GarageDoor", rotation=True, scale=True)
    for o in objs:
        tile = o.data.materials[0].get("tile") if o.data.materials else None
        if tile:
            world_uv(o, tile)
        elif not o.data.uv_layers:
            o.data.uv_layers.new()
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    return o


def main():
    reset()
    flat = M.flat
    mats = {k: tiled(k, k) for k in ("brick", "render", "plaster", "wood_floor", "tiles", "garage_floor", "roof", "patio", "slate", "painted_brick", "render2", "clay_roof", "planks")}
    mats.update({
        "shutter": tiled("shutter", "shutter"),
        "cabinet": tiled("cabinet", "cabinet"),
        "garage_wall": mats["plaster"],
        "bath_wall": mats["tiles"],
        "nbr_roof_A": mats["roof"],
        "nbr_roof_B": mats["slate"],
        "nbr_roof_C": mats["clay_roof"],
        "concrete": flat("concrete", (0.5, 0.49, 0.47), 0.95),
        "ceiling": flat("ceiling", (0.93, 0.92, 0.9), 0.9),
        "trim": flat("trim", (0.93, 0.92, 0.89), 0.5),
        "trim_dark": flat("trim_dark", (0.16, 0.16, 0.17), 0.6),
        "glass": M.glass(),
        "door": flat("door", (0.12, 0.2, 0.24), 0.45),
        "door_A": flat("door_A", (0.45, 0.12, 0.1), 0.45),
        "door_B": flat("door_B", (0.1, 0.22, 0.18), 0.45),
        "door_C": flat("door_C", (0.15, 0.15, 0.16), 0.45),
        "shutter_white": flat("shutter_white", (0.85, 0.85, 0.83), 0.5),
        "stair": M.wood_planks("stair", (0.42, 0.27, 0.15), (0.56, 0.38, 0.22), 0.3),
        "stair_dark": flat("stair_dark", (0.18, 0.11, 0.07), 0.5),
        "metal": flat("metal", (0.12, 0.12, 0.13), 0.35, 0.8),
        "steel": flat("steel", (0.72, 0.73, 0.75), 0.25, 0.9),
        "aluminium": flat("aluminium", (0.6, 0.61, 0.63), 0.3, 0.8),
        "black": flat("black", (0.03, 0.03, 0.035), 0.4),
        "counter": flat("counter", (0.86, 0.85, 0.82), 0.25),
        "tile_wall": flat("tile_wall", (0.82, 0.84, 0.84), 0.2),
        "desk": M.wood_planks("desk_wood", (0.35, 0.22, 0.12), (0.5, 0.33, 0.18), 0.12),
        "closet_wood": M.wood_planks("closet_wood", (0.55, 0.42, 0.3), (0.68, 0.55, 0.4), 0.25),
        "rug": M.rug(),
        "rug2": M.fabric("rug2", (0.55, 0.5, 0.44), 30),
        "paper": flat("paper", (0.95, 0.95, 0.92), 0.9),
        "mug": flat("mug", (0.85, 0.3, 0.2), 0.3),
        "sheet": M.fabric("sheet", (0.92, 0.91, 0.88), 80),
        "duvet": M.fabric("duvet", (0.2, 0.3, 0.42), 70),
        "duvet2": M.fabric("duvet2", (0.62, 0.55, 0.42), 70),
        "headboard": M.fabric("headboard", (0.35, 0.33, 0.31), 60),
        "porcelain": flat("porcelain", (0.95, 0.95, 0.94), 0.12),
        "water": flat("water", (0.55, 0.7, 0.75), 0.05),
        "mirror": flat("mirror", (0.8, 0.85, 0.88), 0.03, 1.0),
        "towel": M.fabric("towel", (0.85, 0.82, 0.74), 120),
        "pegboard": M.fabric("pegboard", (0.6, 0.48, 0.32), 200),
        "red": flat("red", (0.6, 0.08, 0.06), 0.4),
        "stain": flat("stain", (0.12, 0.12, 0.12), 0.2),
        "screen": M.emissive("screen", (0.98, 0.95, 0.85), 2.0),
        "tv_screen": M.emissive("tv_screen", (0.25, 0.35, 0.5), 1.0),
        "lampshade": M.emissive("lampshade", (1.0, 0.85, 0.6), 2.0),
    })
    shell(mats)
    garage(mats)
    main_roof(mats)
    furniture(mats)

    nodes = []
    # Structure: tiled materials, joined per node.
    for name in ("G_shell", "U_shell", "Roof", "GarageRoof", "G_shell_glass", "U_shell_glass", "GarageDoor", "Screen", "Screen_TV", "LampShade"):
        if name in parts:
            nodes.append(finish(name.replace("_shell_glass", "_glass"), parts[name]))
    # Furniture: baked per group into one atlas each.
    for name, res in (("G_furniture", RES), ("U_furniture", RES), ("G_garage", RES // 2)):
        objs = parts[name]
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        mesh = bake_atlas(objs, name, res=res, ao_distance=0.8, samples=12)
        # Roughness is low-frequency: a quarter-size map looks the same and saves ~1 MB a group.
        img = bpy.data.images.get(f"{name}_rough")
        if img:
            img.scale(res // 4, res // 4)
            img.pack()
        nodes.append(mesh)
    # Neighbours
    for kind in "ABC":
        neighbour(f"Nbr_{kind}", kind, mats)
        nodes.append(finish(f"Nbr_{kind}", parts[f"Nbr_{kind}"]))
        if f"Nbr_{kind}_glass" in parts:
            nodes.append(finish(f"Nbr_{kind}_glass", parts[f"Nbr_{kind}_glass"]))

    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "home.raw.glb")
    bpy.ops.object.select_all(action="DESELECT")
    for o in nodes:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=82,
        export_apply=True,
        export_yup=True,
        export_tangents=False,
    )
    # Meshopt geometry and WebP textures; keep every node as it is (the game finds them by name).
    final = os.path.join(OUT, "home.glb")
    import subprocess
    subprocess.run(["npx", "gltf-transform", "optimize", path, final, "--compress", "meshopt", "--texture-compress", "webp",
                    "--texture-size", str(RES), "--simplify", "false", "--join", "false", "--instance", "false",
                    "--flatten", "false", "--palette", "false"], check=True, cwd=ROOT)
    os.remove(path)
    print(f"wrote {final} ({os.path.getsize(final) // 1024} KB)")
    with open(os.path.join(ROOT, "blender", "house-models.txt"), "w") as f:
        f.write("\n".join(sorted(USED)) + "\n")


main()

"""What the city's shops are fitted out with: washers, produce stands, tool walls, barber's stations, bookcases,
pastry counters and so on, made from Poly Haven scans (CC0) and plain joinery. The game puts a different set in
every shop (components/game/buildings/fitout.ts).

Everything shares one picture (an atlas of the scans' colours) and carries its shading in its vertices, so a whole
shop is one draw call. Parts that take a shop's own colours are marked in the second UV set: u * 8 = slot
(1 paint, 2 second colour, 3 joinery, 4-6 packaging).

    python3 scripts/fetch-polyhaven.py models 1k <ids below>
    blender -b -P blender/shop_kit.py
"""
import json
import math
import os
import random
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_kit as k  # noqa: E402

OUT = os.path.join(k.ROOT, "public", "models", "shopkit.glb")
INFO = os.path.join(k.ROOT, "components", "game", "shopkit.json")
ATLAS = 2048  # wide, and twice as tall
TALL = 2 * ATLAS
BIG = {"BarberShopChair_01", "CoffeeCart_01"}
SMALL = 0.45  # metres: scans smaller than this get a small cell

PAINT, SECOND, WOOD, PACK_A, PACK_B, PACK_C = 1, 2, 3, 4, 5, 6
R = random.Random(7)
work = []
info = {}


def m(name, color, slot=0):
    x = k.mat(name, color)
    x["slot"] = slot
    x["flat"] = (*color, 1.0)
    return x


def mats():
    g = globals()
    g["WHITE"] = m("white", (0.82, 0.81, 0.78))
    g["STEEL"] = m("steel", (0.55, 0.56, 0.57))
    g["DARK"] = m("dark", (0.045, 0.047, 0.05))
    g["BLACKGLASS"] = m("blackglass", (0.02, 0.025, 0.03))
    g["JOIN"] = m("join", (1, 1, 1), WOOD)
    g["TINT"] = m("tint", (1, 1, 1), PAINT)
    g["TINT2"] = m("tint2", (1, 1, 1), SECOND)
    g["PA"] = m("pa", (1, 1, 1), PACK_A)
    g["PB"] = m("pb", (1, 1, 1), PACK_B)
    g["PC"] = m("pc", (1, 1, 1), PACK_C)
    g["PAPER"] = m("paper", (0.8, 0.76, 0.66))
    g["KRAFT"] = m("kraft", (0.45, 0.31, 0.19))
    g["CRUST"] = m("crust", (0.5, 0.26, 0.09))
    g["LEAF"] = m("leaf", (0.09, 0.22, 0.05))
    g["LIGHT"] = m("light", (3.0, 2.9, 2.7))
    g["GLASS"] = m("Glass", (1, 1, 1))


# ---------- pieces: each call adds to the fitting being made ----------
def add(o):
    work.append(o)
    return o


def box(size, loc, mt, bevel=0.004, rot=0.0):
    return add(k.box("b", size, loc, mt, bevel, math.radians(rot)))


def cyl(r, h, loc, mt, n=16, r2=None, rot=None):
    return add(k.cyl("c", r, h, loc, mt, n, r2, rot))


def put(ident, x=0, y=0, z=0.0, rot=0.0, s=1.0, budget=None, tilt=None, keep=None, slot=None):
    o = add(k.put(ident, x, y, z, rot, s, keep=keep, budget=budget, tilt=tilt))
    if slot:
        o.data = o.data.copy()
        o["slot"] = slot
    return o


def one_of(ident, i, n, budget):
    """The i-th thing in a scan that holds a row of n (bottles, cans, vases, tea things)."""
    key = f"{ident}#{i}"
    if key in k._lib:
        return key
    src = k.load(ident)
    me = src.data.copy()
    o = bpy.data.objects.new(key, me)
    bpy.context.scene.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.mesh.separate(type="LOOSE")
    parts = [x for x in bpy.context.selected_objects]
    # Group loose shells into n clusters along x.
    c = sorted(((min((p.matrix_world @ v.co).x for v in p.data.vertices), max((p.matrix_world @ v.co).x for v in p.data.vertices), p) for p in parts), key=lambda t: t[0])
    groups = []
    for a, b, p in c:
        if groups and a < groups[-1][1] + 0.002:
            groups[-1][1] = max(groups[-1][1], b)
            groups[-1][2].append(p)
        else:
            groups.append([a, b, [p]])
    groups.sort(key=lambda g: -(g[1] - g[0]))
    groups = sorted(groups[:n], key=lambda g: g[0])
    for gi, g in enumerate(groups):
        bpy.ops.object.select_all(action="DESELECT")
        for p in g[2]:
            p.select_set(True)
        bpy.context.view_layer.objects.active = g[2][0]
        if len(g[2]) > 1:
            bpy.ops.object.join()
        q = bpy.context.active_object
        co = np.array([v.co[:] for v in q.data.vertices])
        lo, hi = co.min(0), co.max(0)
        q.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        t = sum(len(p.vertices) - 2 for p in q.data.polygons)
        if t > budget:
            md = q.modifiers.new("d", "DECIMATE")
            md.ratio = budget / t
            bpy.ops.object.modifier_apply(modifier=md.name)
        q["dims"] = tuple(float(v) for v in hi - lo)
        for cc in list(q.users_collection):
            cc.objects.unlink(q)
        q.use_fake_user = True
        k._lib[f"{ident}#{gi}"] = q
        k._lib[(f"{ident}#{gi}", None)] = q
    for x in list(bpy.context.scene.collection.objects):
        if x in parts:
            bpy.data.objects.remove(x)
    return key


def pick(ident, i, n, x, y, z, rot=0.0, s=1.0, budget=300):
    one_of(ident, i, n, budget)
    return put(f"{ident}#{i}", x, y, z, rot, s)


# ---------- finishing ----------
def done(name, seats=(), hang=False, **extra):
    """Join what was made into one part, facing -y, foot at the origin (or hanging from it)."""
    global work
    bpy.context.view_layer.update()
    solid, glass = [], []
    for o in work:
        if o.data.users > 1 or o.data.use_fake_user:
            o.data = o.data.copy()
        slot = o.get("slot", 0)
        a = o.data.attributes.new("slotv", "FLOAT", "POINT")
        a.data.foreach_set("value", [float(slot)] * len(o.data.vertices))
        (glass if o.data.materials and o.data.materials[0] == GLASS else solid).append(o)
    out = []
    for kind, objs in (("", solid), ("_glass", glass)):
        if not objs:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        j = bpy.context.active_object
        j.data.transform(j.matrix_world)
        j.matrix_world = Matrix()
        j.name = j.data.name = name + kind
        out.append(j)
    co = np.array([v.co[:] for v in out[0].data.vertices])
    lo, hi = co.min(0), co.max(0)
    t = sum(len(p.vertices) - 2 for p in out[0].data.polygons)
    # x, height, depth in the game's axes (front = +z).
    info[name] = {"lo": [round(float(lo[0]), 2), round(float(lo[2]), 2), round(float(-hi[1]), 2)], "hi": [round(float(hi[0]), 2), round(float(hi[2]), 2), round(float(-lo[1]), 2)], "tris": t, **extra}
    if seats:
        info[name]["seats"] = [[round(x, 2), round(-y, 2), round(math.radians(a), 3)] for x, y, a in seats]
    if hang:
        info[name]["hang"] = True
    for o in out:
        o.hide_render = True
    work = []
    return out


# ---------- stock ----------
FRUIT = {"food_apple_01": 0.085, "lemon": 0.07, "food_lime_01": 0.062, "food_avocado_01": 0.09, "food_pomegranate_01": 0.1, "food_kiwi_01": 0.062, "yellow_onion": 0.072, "sweet_potato": 0.07}


def heap(ident, x, y, z, w, d, tilt=0.0, layers=2):
    """Fruit piled in a tray w x d whose near edge is at (y, z), rising away at `tilt` (radians)."""
    p = FRUIT[ident] * 1.02
    for l in range(layers):
        nx, ny = max(1, int((w - l * p) / p)), max(1, int((d - l * p) / p))
        for i in range(nx):
            for j in range(ny):
                px = x + (i - (nx - 1) / 2) * p + R.uniform(-1, 1) * p * 0.12
                v = (j + 0.5 + l * 0.5) * p + R.uniform(-1, 1) * p * 0.1
                h = l * p * 0.72
                put(ident, px, y + v * math.cos(tilt) - h * math.sin(tilt), z + v * math.sin(tilt) + h * math.cos(tilt), R.uniform(0, 360), R.uniform(0.92, 1.08), 56, (R.uniform(-60, 60), R.uniform(-60, 60)))


def tray(x, y, z, w, d, tilt, mt, wall=0.07):
    t = 0.014
    parts = [box((w, d, t), (x, 0, 0), mt, 0), box((w, t, wall), (x, -d / 2, 0), mt, 0), box((w, t, wall), (x, d / 2, 0), mt, 0), box((t, d, wall), (x - w / 2, 0, 0), mt, 0), box((t, d, wall), (x + w / 2, 0, 0), mt, 0)]
    q = Matrix.Translation((0, y, z)) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Translation((0, d / 2, 0))
    for o in parts:
        o.matrix_world = q @ o.matrix_world


def packs(x0, x1, y, z, h, depth=0.16, kinds=None):
    """A run of boxes, cartons and tins along a shelf."""
    x = x0
    while x < x1 - 0.06:
        w = R.uniform(0.07, 0.17)
        ph = min(h - 0.03, R.uniform(0.1, 0.27))
        mt = R.choice(kinds or [PA, PB, PC, PA, PB, WHITE, KRAFT])
        n = R.choice([1, 1, 2, 3])
        band = R.choice([WHITE, PA, PB, PC, DARK])
        for _ in range(n):
            if x + w > x1:
                break
            if R.random() < 0.35:
                r = min(w, 0.1) / 2
                cyl(r, ph * 0.8, (x + r, y, z), mt, 9)
                cyl(r * 1.02, ph * 0.3, (x + r, y, z + ph * 0.25), band, 9)
                x += r * 2 + 0.008
            else:
                box((w, depth, ph), (x + w / 2, y, z), mt, 0)
                box((w * 0.7, 0.002, ph * 0.32), (x + w / 2, y - depth / 2 - 0.001, z + ph * 0.5), band, 0)
                x += w + 0.006
        x += R.uniform(0, 0.02)


def books(x0, x1, y, z, h, depth=0.16):
    x = x0
    cols = [PA, PB, PC, TINT, KRAFT, PAPER, DARK, TINT2]
    while x < x1 - 0.02:
        w = R.uniform(0.018, 0.05)
        bh = min(h - 0.02, R.uniform(0.17, 0.27))
        if R.random() < 0.04:
            x += 0.07
            continue
        mt = R.choice(cols)
        box((w, depth, bh), (x + w / 2, y + R.uniform(0, 0.015), z), mt, 0)
        if w > 0.028 and R.random() < 0.6:
            box((w * 0.62, 0.002, bh * 0.12), (x + w / 2, y - depth / 2 - 0.002, z + bh * R.uniform(0.6, 0.8)), PAPER, 0)
        x += w + 0.002


def gondola(w, h, d, shelves, back=None, mt=None):
    """Open shelving; returns the height of each shelf."""
    mt = mt or JOIN
    box((w, 0.02, h), (0, d / 2 - 0.01, 0), back or JOIN, 0)
    for s in (-1, 1):
        box((0.03, d, h), (s * (w / 2 - 0.015), 0, 0), mt, 0.003)
    zs = [0.1 + i * (h - 0.1) / shelves for i in range(shelves)]
    for z in zs:
        box((w - 0.06, d - 0.02, 0.025), (0, 0, z - 0.025), mt, 0)
        box((w - 0.06, 0.01, 0.045), (0, -d / 2 + 0.005, z - 0.045), WHITE, 0)
    box((w, d, 0.03), (0, 0, h), mt, 0.004)
    return zs, (h - 0.1) / shelves


# ---------- counters ----------
def counters():
    def body(w, d, h, kind):
        if kind == "panel":
            box((w, d, h - 0.04), (0, 0, 0), JOIN, 0.006)
            n = max(2, round(w / 0.55))
            for i in range(n):
                x = -w / 2 + (i + 0.5) * w / n
                box((w / n - 0.1, 0.02, h - 0.34), (x, -d / 2 - 0.006, 0.18), JOIN, 0.008)
            box((w + 0.02, d + 0.02, 0.1), (0, 0, 0), JOIN, 0.004)
            box((w + 0.1, d + 0.1, 0.045), (0, 0, h - 0.045), TINT2, 0.01)
        elif kind == "tile":
            box((w, d, h - 0.05), (0, 0, 0), WHITE, 0.004)
            nx, nz = round(w / 0.15), round((h - 0.15) / 0.075)
            for j in range(nz):
                for i in range(nx):
                    box((w / nx - 0.008, 0.012, 0.067), (-w / 2 + (i + 0.5) * w / nx, -d / 2 - 0.004, 0.1 + j * 0.075), TINT, 0)
            box((w + 0.08, d + 0.08, 0.05), (0, 0, h - 0.05), JOIN, 0.008)
        else:
            n = round(w / 0.07)
            box((w - 0.04, d - 0.04, h - 0.04), (0, 0, 0), DARK, 0)
            for i in range(n):
                box((0.045, 0.03, h - 0.12), (-w / 2 + (i + 0.5) * w / n, -d / 2, 0.08), JOIN, 0)
            box((w + 0.04, d + 0.06, 0.04), (0, 0, h - 0.04), DARK, 0.004)

    body(1.9, 0.62, 1.0, "panel")
    put("CashRegister_01", 0.45, 0.02, 1.0, 180, 0.72, 2400)
    box((0.3, 0.22, 0.012), (-0.35, -0.08, 1.0), PAPER, 0)
    done("CounterPanel", till=[0.45, 0])
    body(1.9, 0.62, 1.0, "tile")
    put("CashRegister_01", -0.5, 0.02, 1.0, 180, 0.72, 2400)
    pick("tea_set_01", 1, 4, 0.55, 0, 1.0, budget=300)
    done("CounterTile", till=[-0.5, 0])
    body(1.9, 0.62, 1.0, "slat")
    put("classic_laptop", 0.4, 0.1, 1.0, 180, 0.62, 1500)
    put("potted_plant_04", -0.7, 0, 1.0, 0, 1.0, 1500)
    done("CounterSlat", till=[0.4, 0])

    # The pastry case: open to the back, glazed in front, three trays deep.
    box((1.8, 0.7, 0.42), (0, 0, 0), JOIN, 0.008)
    box((1.84, 0.74, 0.05), (0, 0, 0.42), TINT2, 0.006)
    for z in (0.74, 1.0):
        box((1.72, 0.5, 0.012), (0, 0.06, z), STEEL, 0)
    for s in (-1, 1):
        box((0.03, 0.66, 0.85), (s * 0.885, 0, 0.45), DARK, 0.003)
    box((1.84, 0.62, 0.04), (0, 0.04, 1.28), TINT2, 0.006)
    box((1.7, 0.04, 0.02), (0, -0.2, 1.26), LIGHT, 0)
    for i in range(6):
        for j in range(3):
            put("croissant", -0.72 + i * 0.17, -0.1 + j * 0.12, 0.755, R.uniform(-15, 15), 1.0, 160)
    put("carrot_cake", 0.42, 0.02, 0.755, 0, 1.0, 500)
    put("strawberry_chocolate_cake", 0.7, 0.02, 0.755, 0, 1.0, 700)
    put("strawberry_chocolate_cake", -0.62, 0.02, 0.48, 0, 1.2, 700)
    put("carrot_cake", -0.2, 0.02, 0.48, 20, 1.2, 500)
    for i in range(3):
        for j in range(3):
            cyl(0.045, 0.06, (0.25 + i * 0.13, -0.12 + j * 0.13, 0.48), [CRUST, PA, PB][i], 10, 0.055)
            cyl(0.05, 0.03, (0.25 + i * 0.13, -0.12 + j * 0.13, 0.54), WHITE, 10, 0.02)
    for i in range(5):
        for j in range(2):
            put("croissant", -0.6 + i * 0.3, -0.03 + j * 0.14, 1.015, 90 + R.uniform(-10, 10), 1.15, 160)
    box((1.74, 0.006, 0.82), (0, -0.33, 0.46), GLASS, 0)
    done("PastryCase")

    # Behind a coffee bar: the machine, grinders, cups.
    box((2.2, 0.6, 0.9), (0, 0, 0), JOIN, 0.006)
    box((2.24, 0.64, 0.04), (0, 0, 0.9), STEEL, 0.004)
    box((0.86, 0.5, 0.1), (-0.3, 0, 0.98), DARK, 0.01)
    box((0.9, 0.46, 0.28), (-0.3, 0.04, 1.16), TINT, 0.03)
    box((0.9, 0.48, 0.03), (-0.3, 0.02, 1.44), STEEL, 0.01)
    for x in (-0.55, -0.3, -0.05):
        cyl(0.035, 0.05, (x, -0.17, 1.12), STEEL, 12)
        box((0.025, 0.16, 0.02), (x, -0.27, 1.13), DARK, 0.004)
    for i in range(8):
        cyl(0.028, 0.06, (-0.64 + i * 0.095, 0.05, 1.47), WHITE, 9, 0.04)
        cyl(0.028, 0.06, (-0.64 + i * 0.095, -0.06, 1.47), WHITE, 9, 0.04)
    for x in (0.4, 0.62):
        cyl(0.07, 0.3, (x, 0, 0.94), DARK, 12)
        cyl(0.06, 0.2, (x, 0, 1.24), KRAFT, 12, 0.09)
    for i in range(4):
        cyl(0.03, 0.34, (0.84 + (i % 2) * 0.09, -0.05 + (i // 2) * 0.1, 0.94), WHITE, 9, 0.036)
    box((2.2, 0.24, 0.035), (0, 0.18, 1.85), JOIN, 0.003)
    for i in range(9):
        pick("wine_bottles_01", i % 4, 4, -0.95 + i * 0.1, 0.18, 1.885, budget=160)
    for i in range(8):
        cyl(0.032, 0.09, (0.15 + i * 0.1, 0.18, 1.885), [WHITE, TINT][i % 2], 9, 0.042)
    done("CoffeeBar", wall=True)
    put("CoffeeCart_01", 0, 0, 0, 180, 0.9, 5000)
    done("CoffeeCart")


# ---------- seating ----------
def seating():
    for name, ident, budget, seat, slot in (
        ("ChairLeather", "dining_chair_02", 1800, True, None), ("ChairPainted", "painted_wooden_chair_01", 724, True, PAINT), ("ChairArm", "modern_arm_chair_01", 2200, True, None),
        ("ChairGreen", "GreenChair_01", 1800, True, None), ("ChairTub", "ArmChair_01", 2200, True, None), ("ChairLounge", "mid_century_lounge_chair", 2400, True, None),
        ("StoolBar", "bar_chair_round_01", 4200, False, None), ("StoolMetal", "metal_stool_01", 1500, False, None), ("StoolLow", "wooden_stool_01", 900, True, None), ("StoolSquare", "chinese_stool", 900, True, None),
        ("Bench", "painted_wooden_bench", 630, True, None), ("SofaDark", "sofa_02", 2200, True, None), ("SofaCarved", "sofa_03", 3000, True, None), ("DayBed", "vintage_day_bed", 2200, False, None),
        ("TableRound", "round_wooden_table_02", 1200, False, None), ("TableWide", "round_wooden_table_01", 1500, False, None), ("TableLow", "chinese_tea_table", 1200, False, None), ("TableCoffee", "modern_coffee_table_01", 1200, False, None),
        ("BarberChair", "BarberShopChair_01", 4280, True, None),
    ):
        put(ident, 0, 0, 0, 0, 1, budget, slot=slot)
        d = k.dims(ident)
        seats = [] if not seat else [(x, 0.02, 0) for x in ((-0.55, 0.55) if d.x > 1.5 else (-0.3, 0.3) if ident == "painted_wooden_bench" else (0,))]
        done(name, seats)
    # A small cafe table with cups on it.
    cyl(0.3, 0.03, (0, 0, 0.72), TINT2, 24)
    cyl(0.03, 0.7, (0, 0, 0.02), DARK, 10)
    cyl(0.21, 0.025, (0, 0, 0), DARK, 18, 0.18)
    cyl(0.03, 0.07, (0.1, -0.05, 0.75), WHITE, 10, 0.042)
    cyl(0.07, 0.01, (0.1, -0.05, 0.75), WHITE, 12)
    put("croissant", -0.08, 0.06, 0.76, 40, 0.9, 160)
    done("TableCafe")


# ---------- grocery ----------
def grocery():
    def stand(name, rows, slope):
        w = 2.1
        cell = w / len(rows[0])
        box((w, 0.9, 0.42), (0, 0, 0), JOIN, 0.006)
        for i in range(12):
            box((w / 12 - 0.012, 0.02, 0.38), (-w / 2 + (i + 0.5) * w / 12, -0.46, 0.02), JOIN, 0)
        for j, row in enumerate(rows):
            for i, f in enumerate(row):
                x = -w / 2 + (i + 0.5) * cell
                y, z = -0.46 + j * 0.42, 0.46 + j * 0.42 * math.tan(slope)
                tray(x, y, z, cell - 0.03, 0.4, slope, JOIN)
                if f == "bananas":
                    for b in range(3):
                        put("bananas", x, y + 0.1 + b * 0.1, z + 0.05 + b * 0.04, 0, min(1, (cell - 0.1) / 0.6), 1100)
                elif f == "food_pears_asian_01":
                    for b in range(12):
                        put(f, x + (b % 4 - 1.5) * (cell - 0.12) / 4, y + 0.07 + (b // 4) * 0.12, z + 0.03 + (b // 4) * 0.06, R.uniform(0, 360), 1, 200)
                else:
                    heap(f, x, y + 0.03, z + 0.02, cell - 0.08, 0.35, slope)
                box((0.13, 0.004, 0.08), (x, y - 0.012, z + 0.04), PAPER, 0)
                box((0.08, 0.004, 0.03), (x, y - 0.015, z + 0.07), PA, 0)
        done(name)

    stand("ProduceA", [["food_apple_01", "lemon", "food_lime_01"], ["food_pomegranate_01", "food_avocado_01", "yellow_onion"]], 0.42)
    stand("ProduceB", [["sweet_potato", "bananas", "food_kiwi_01"], ["yellow_onion", "food_pears_asian_01", "food_apple_01"]], 0.42)
    stand("ProduceC", [["lemon", "food_pomegranate_01", "food_apple_01", "food_lime_01"], ["food_avocado_01", "food_kiwi_01", "sweet_potato", "lemon"]], 0.5)
    # Crates in the window, tipped to the street.
    for n, (a, b) in enumerate((("food_apple_01", "lemon"), ("food_lime_01", "food_pomegranate_01"), ("yellow_onion", "food_avocado_01"))):
        for i, f in enumerate((a, b)):
            x = -0.29 + i * 0.58
            put("plastic_crate_02", x, 0.02, 0, 0, 1.0, 900, slot=[PACK_A, PACK_B][i])
            heap(f, x, -0.13, 0.2, 0.44, 0.33, 0.0, 2)
        done("Crates" + "ABC"[n])
    for name in ("ShelfPacksA", "ShelfPacksB", "ShelfTins"):
        zs, h = gondola(1.3, 1.85, 0.42, 5)
        for z in zs:
            if name == "ShelfTins":
                x = -0.58
                while x < 0.56:
                    i = R.randrange(4)
                    if i == 0:
                        x += 0.05
                        continue
                    for j in range(2):
                        pick("long_life_food", i, 4, x, -0.1 + j * 0.13, z, R.uniform(-8, 8), 1, 110)
                    x += 0.115
            else:
                packs(-0.6, 0.6, -0.08, z, h)
        done(name, wall=True)
    # Drinks fridge.
    box((1.3, 0.05, 2.1), (0, 0.32, 0), WHITE, 0)
    for s in (-1, 1):
        box((0.05, 0.7, 2.1), (s * 0.625, 0, 0), WHITE, 0.005)
    box((1.3, 0.7, 0.24), (0, 0, 0), DARK, 0.005)
    box((1.3, 0.7, 0.26), (0, 0, 1.86), TINT, 0.006)
    box((1.1, 0.02, 0.02), (0, -0.25, 1.84), LIGHT, 0)
    for s in (-1, 1):
        box((0.02, 0.02, 1.55), (s * 0.59, -0.26, 0.28), LIGHT, 0)
    for j in range(4):
        z = 0.3 + j * 0.4
        box((1.2, 0.5, 0.015), (0, 0.04, z - 0.015), STEEL, 0)
        for i in range(12):
            x = -0.54 + i * 0.098
            mt = [PA, PB, PC, WHITE][(i // 3 + j) % 4]
            cyl(0.034, 0.17, (x, -0.13, z), mt, 9)
            cyl(0.034, 0.07, (x, -0.13, z + 0.17), mt, 9, 0.014)
            cyl(0.015, 0.02, (x, -0.13, z + 0.24), WHITE, 7)
    box((0.025, 0.03, 1.58), (0, -0.35, 0.26), DARK, 0)
    box((1.24, 0.006, 1.58), (0, -0.345, 0.26), GLASS, 0)
    done("Fridge", wall=True)
    for name, n in (("ShelfWine", 4),):
        zs, h = gondola(1.3, 1.85, 0.36, 4)
        for z in zs:
            for i in range(12):
                pick("wine_bottles_01", (i // 3) % n, 4, -0.56 + i * 0.1, -0.05, z, budget=170)
        done(name, wall=True)
    basket(0, 0, 0)
    done("Basket")


# ---------- books ----------
def book_things():
    put("wooden_bookshelf_worn", 0, 0, 0, 0, 1, 700)
    for i in range(6):
        books(-0.6, 0.6, -0.12, 0.12 + i * 0.325, 0.3)
    done("BookcaseOld", wall=True)
    zs, h = gondola(1.5, 2.3, 0.32, 7)
    for z in zs:
        books(-0.7, 0.7, -0.05, z, h)
    done("BookcaseTall", wall=True)
    zs, h = gondola(1.4, 1.0, 0.36, 3)
    for z in zs:
        books(-0.65, 0.65, -0.07, z, h)
    for i in range(4):
        box((0.17, 0.02, 0.24), (-0.48 + i * 0.32, 0, 1.04), [PA, PB, PC, TINT][i], 0)
        box((0.1, 0.004, 0.05), (-0.48 + i * 0.32, -0.013, 1.16), PAPER, 0)
    done("BookcaseLow")

    def stacks(y0, y1, x0, x1, z):
        for x in np.arange(x0, x1, 0.24):
            for y in np.arange(y0, y1, 0.31):
                n = R.randint(2, 7)
                h = z
                mt = R.choice([PA, PB, PC, TINT, TINT2, PAPER])
                for _ in range(n):
                    t = R.uniform(0.02, 0.04)
                    box((0.17, 0.24, t), (x, y, h), mt, 0, R.uniform(-6, 6))
                    h += t
                box((0.11, 0.05, 0.002), (x, y - 0.03, h), PAPER, 0)

    box((1.9, 0.95, 0.05), (0, 0, 0.72), JOIN, 0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.07, 0.07, 0.72), (sx * 0.86, sy * 0.4, 0), JOIN, 0.004)
    stacks(-0.32, 0.4, -0.8, 0.85, 0.77)
    done("BookTable")
    # Window steps, covers to the street.
    for j in range(3):
        box((1.6, 0.26, 0.16 + j * 0.2), (0, -0.26 + j * 0.26, 0), TINT2, 0.004)
        for i in range(6):
            if R.random() < 0.12:
                continue
            mt = [PA, PB, PC, TINT, KRAFT, WHITE][(i * 5 + j * 2) % 6]
            o = box((0.18, 0.025, 0.26), (-0.65 + i * 0.26, -0.27 + j * 0.26, 0.16 + j * 0.2), mt, 0)
            o.matrix_world = o.matrix_world @ Matrix.Rotation(-0.22, 4, "X")
            q = box((0.12, 0.004, 0.06), (-0.65 + i * 0.26, -0.28 + j * 0.26, 0.31 + j * 0.2), PAPER if mt != WHITE else PA, 0)
            q.matrix_world = q.matrix_world @ Matrix.Rotation(-0.22, 4, "X")
    done("BookSteps")
    box((0.9, 0.3, 0.05), (0, 0, 0.6), JOIN, 0.004)
    for s in (-1, 1):
        box((0.05, 0.28, 0.6), (s * 0.4, 0, 0), JOIN, 0.004)
    put("book_encyclopedia_set_01", -0.12, 0, 0.65, 0, 1, 1800)
    put("binder_notebook", 0.02, 0, 0.9, 0, 0.8, 500)
    done("BookSet")


# ---------- laundry ----------
def basket(x, y, z, s=1.0):
    for j in range(5):
        cyl((0.15 + j * 0.006) * s, 0.022 * s, (x, y, z + j * 0.027 * s), [KRAFT, CRUST][j % 2], 16, (0.158 + j * 0.006) * s)


def drum(x, y, z, r, face):
    cyl(r * 1.18, 0.03, (x, y, z), STEEL, 28, r * 1.1, (math.radians(90), 0))
    cyl(r, 0.02, (x, y - 0.03, z), BLACKGLASS, 28, r * 0.82, (math.radians(90), 0))
    cyl(r * 0.6, 0.012, (x, y - 0.045, z), m("suds", (0.16, 0.2, 0.24)), 24, r * 0.4, (math.radians(90), 0))
    box((0.03, 0.05, 0.12), (x + r * 1.05, y - 0.045, z - 0.06), DARK, 0.004)


def laundry():
    def washer(x, w=0.72, h=1.05, base=0.0):
        box((w - 0.015, 0.75, h), (x, 0, base), STEEL if base == 0 and h > 1 else WHITE, 0.012)
        drum(x, -0.375, base + h * 0.44, w * 0.27, 0)
        box((w - 0.05, 0.012, 0.16), (x, -0.38, base + h - 0.2), TINT, 0)
        box((0.16, 0.012, 0.07), (x - 0.18, -0.388, base + h - 0.155), BLACKGLASS, 0)
        cyl(0.03, 0.02, (x + 0.05, -0.386, base + h - 0.12), WHITE, 12, rot=(math.radians(90), 0))
        for i in range(3):
            box((0.025, 0.01, 0.025), (x + 0.16 + i * 0.045, -0.388, base + h - 0.135), [PA, PB, WHITE][i], 0)
        box((0.09, 0.05, 0.12), (x + 0.24, -0.39, base + h - 0.42), DARK, 0.004)

    for i in range(3):
        washer((i - 1) * 0.72)
    box((2.2, 0.79, 0.04), (0, 0, 1.05), JOIN, 0.004)
    put("all_purpose_cleaner", -0.7, 0, 1.09, 180, 1, 400)
    basket(0.5, 0, 1.09)
    done("Washers", wall=True)
    for i in range(2):
        x = (i - 0.5) * 0.8
        for j in range(2):
            z = 0.1 + j * 1.0
            box((0.78, 0.8, 0.98), (x, 0, z), WHITE, 0.012)
            drum(x, -0.4, z + 0.44, 0.27, 0)
            box((0.72, 0.012, 0.13), (x, -0.405, z + 0.83), [TINT, TINT2][j], 0)
            box((0.14, 0.012, 0.06), (x + 0.2, -0.412, z + 0.865), BLACKGLASS, 0)
    box((1.6, 0.78, 0.1), (0, 0.01, 0), DARK, 0)
    box((1.6, 0.8, 0.2), (0, 0, 2.08), TINT, 0.006)
    done("Dryers", wall=True)
    # Folding table with a pressed pile and baskets.
    box((1.8, 0.8, 0.04), (0, 0, 0.86), WHITE, 0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(0.02, 0.86, (sx * 0.82, sy * 0.34, 0), STEEL, 10)
    box((1.66, 0.7, 0.02), (0, 0, 0.25), STEEL, 0)
    for i, x in enumerate((-0.65, -0.3)):
        for j in range(5):
            box((0.28, 0.3, 0.035), (x, R.uniform(-0.01, 0.01), 0.9 + j * 0.036), [WHITE, PA, WHITE, PB, PC][(i + j) % 5], 0.012, R.uniform(-4, 4))
    basket(0.45, 0, 0.9, 1.3)
    for j in range(6):
        box((0.2, 0.18, 0.05), (0.42 + R.uniform(-0.08, 0.1), R.uniform(-0.05, 0.05), 0.95 + j * 0.02), R.choice([WHITE, PA, PB, PC]), 0.018, R.uniform(0, 90))
    basket(-0.4, 0, 0.27, 1.3)
    done("FoldTable")
    zs, h = gondola(1.2, 1.5, 0.3, 4)
    for j, z in enumerate(zs):
        n = 0
        x = -0.5
        while x < 0.52:
            i = ["bleach_bottle", "all_purpose_cleaner", "multi_cleaner_5_litre", "drain_cleaner"][(j + n // 4) % 4]
            w = k.dims(i).x
            put(i, x + w / 2 - 0.04, -0.03, z, 180 + R.uniform(-6, 6), 1, 260)
            x += w + 0.02
            n += 1
    done("ShelfSoap", wall=True)
    # Hanging rail of finished laundry in bags.
    for s in (-1, 1):
        cyl(0.02, 1.75, (s * 0.8, 0, 0), STEEL, 8)
        box((0.05, 0.5, 0.03), (s * 0.8, 0, 0), STEEL, 0)
    cyl(0.018, 1.6, (-0.8, 0, 1.74), STEEL, 8, rot=(0, math.radians(90)))
    for i in range(13):
        x = -0.7 + i * 0.115
        mt = R.choice([WHITE, PA, PB, PC, DARK, PAPER])
        h = R.uniform(0.7, 1.05)
        box((0.045, 0.42, h), (x, 0, 1.66 - h), mt, 0.018)
        box((0.012, 0.3, 0.02), (x, 0, 1.68), STEEL, 0)
    done("ClothesRail")


# ---------- barber ----------
def barber():
    box((1.35, 0.42, 0.06), (0, 0, 0.82), TINT2, 0.008)
    box((1.3, 0.36, 0.72), (0, 0.02, 0.1), JOIN, 0.006)
    for i in range(3):
        box((0.4, 0.015, 0.2), (-0.43 + i * 0.43, -0.165, 0.55), JOIN, 0.006)
        cyl(0.014, 0.02, (-0.43 + i * 0.43, -0.18, 0.65), STEEL, 8, rot=(math.radians(90), 0))
    box((1.2, 0.03, 1.25), (0, 0.19, 1.0), JOIN, 0.01)
    box((1.08, 0.012, 1.13), (0, 0.17, 1.06), m("mirror", (0.42, 0.47, 0.5)), 0)
    for s in (-1, 1):
        for i in range(4):
            cyl(0.035, 0.05, (s * 0.57, 0.16, 1.2 + i * 0.28), LIGHT, 10, 0.02, (math.radians(90), 0))
    for i in range(7):
        x = -0.5 + i * 0.1
        cyl(0.025, R.uniform(0.1, 0.18), (x, 0.08, 0.88), [PA, PB, WHITE, PC][i % 4], 9)
        cyl(0.012, 0.22, (x, 0.08, 0.88), DARK, 7)
    cyl(0.045, 0.16, (0.35, 0.05, 0.88), m("barbicide", (0.05, 0.25, 0.55)), 12)
    for i in range(3):
        box((0.16, 0.1, 0.03), (0.5, -0.05, 0.88 + i * 0.032), WHITE, 0.01)
    done("BarberStation", wall=True)
    put("ornate_mirror_01", 0, 0.17, 1.05, 0, 1.45, 1500)
    box((1.0, 0.36, 0.05), (0, 0, 0.8), WHITE, 0.01)
    for s in (-1, 1):
        box((0.04, 0.3, 0.12), (s * 0.4, 0.03, 0.68), STEEL, 0)
    for i in range(5):
        pick("wine_bottles_01", i % 4, 4, -0.4 + i * 0.09, 0.05, 0.85, s=0.6, budget=160)
    done("BarberMirror", wall=True)
    cyl(0.045, 1.6, (0, 0, 0.1), STEEL, 12)
    for a in range(4):
        r = math.radians(a * 90)
        box((0.02, 0.2, 0.02), (math.sin(r) * 0.1, math.cos(r) * 0.1, 1.65), STEEL, 0, -a * 90)
    cyl(0.2, 0.04, (0, 0, 0), DARK, 16)
    box((0.12, 0.35, 0.6), (0.12, 0, 1.05), DARK, 0.03)
    done("CoatStand")


# ---------- hardware ----------
def hardware():
    def pegboard(name, w, tools):
        box((w, 0.03, 1.5), (0, 0.05, 0.85), TINT2, 0.004)
        for i in range(int(w / 0.1)):
            for j in range(14):
                if (i + j) % 2 == 0:
                    box((0.012, 0.002, 0.012), (-w / 2 + 0.05 + i * 0.1, 0.034, 0.92 + j * 0.1), DARK, 0)
        for ident, x, z, s, rot, tilt, slot in tools:
            put(ident, x, 0.0, z, rot, s, 420, tilt, slot=slot)
        box((w, 0.5, 0.06), (0, -0.18, 0.78), JOIN, 0.006)
        box((w - 0.06, 0.44, 0.7), (0, -0.16, 0.06), JOIN, 0.004)
        for i in range(int(w / 0.3)):
            for j in range(3):
                box((0.26, 0.02, 0.18), (-w / 2 + 0.18 + i * 0.3, -0.39, 0.12 + j * 0.21), TINT, 0.004)
                box((0.08, 0.02, 0.02), (-w / 2 + 0.18 + i * 0.3, -0.405, 0.22 + j * 0.21), STEEL, 0)
        done(name, wall=True)

    H, W, P, B, C, S, L = "cross_pein_hammer", "adjustable_wrench", "pipe_wrench", "bolt_cutters_01", "crowbar_01", "handsaw_wood", "pliers"
    a = [(H, -1.05 + i * 0.17, 1.95, 1.0, 0, None, None) for i in range(5)] + [(W, -0.1 + i * 0.13, 1.95, 1.0, 0, None, None) for i in range(4)] + [(P, 0.55 + i * 0.16, 1.85, 1.0, 0, None, None) for i in range(4)]
    a += [(S, -0.85, 1.6 - i * 0.24, 1.0, 90, None, None) for i in range(3)] + [(B, -0.2 + i * 0.22, 0.98, 0.9, 0, None, None) for i in range(3)] + [(L, 0.55 + i * 0.12, 1.5, 1.1, 0, None, None) for i in range(5)] + [(L, 0.55 + i * 0.12, 1.2, 1.1, 0, None, None) for i in range(5)]
    pegboard("ToolWallA", 2.4, a)
    b = [(S, -0.45, 1.95 - i * 0.24, 1.0, 90, None, None) for i in range(4)] + [("sledgehammer_01", 0.15 + i * 0.2, 0.95, 0.95, 0, None, None) for i in range(2)] + [(H, 0.55 + i * 0.13, 1.9, 1, 0, None, None) for i in range(2)] + [(C, 0.5 + i * 0.09, 1.1, 1, 90, None, None) for i in range(3)]
    pegboard("ToolWallB", 1.6, b)
    zs, h = gondola(1.3, 1.85, 0.4, 5)
    for j, z in enumerate(zs):
        for i in range(8):
            r = 0.062
            x = -0.53 + i * 0.151
            for q in range(2):
                y = -0.1 + q * 0.14
                if q == 0 and j < 4 and R.random() < 0.7:
                    cyl(r, 0.13, (x, y, z + 0.14), STEEL, 12)
                    cyl(r * 1.02, 0.08, (x, y, z + 0.16), [PA, PB, PC, TINT][(i // 2 + j) % 4], 12)
                cyl(r, 0.13, (x, y, z), STEEL, 12)
                cyl(r * 1.02, 0.08, (x, y, z + 0.02), [PA, PB, PC, TINT][(i // 2 + j) % 4], 12)
    done("ShelfPaint", wall=True)
    zs, h = gondola(1.3, 1.85, 0.4, 4)
    rows = [["metal_toolbox", "metal_toolbox", "oil_tin"], ["Drill_01"] * 5, ["spray_paint_bottles"] * 6, ["cleaner_tin_01"] * 9]
    for z, row in zip(zs, rows):
        n = len(row)
        for i, ident in enumerate(row):
            put(ident, -0.6 + (i + 0.5) * 1.2 / n, -0.05, z, 180 if ident == "spray_paint_bottles" else 0, 1.0 if ident != "Drill_01" else 1.2, 500)
    done("ShelfTools", wall=True)
    put("metal_tool_chest", 0, 0, 0.5, 0, 1, 2200)
    box((0.8, 0.5, 0.5), (0, 0, 0), TINT, 0.01)
    done("ToolChest")
    put("wooden_ladder_02", 0, 0, 0, 0, 1, 1500)
    done("Ladder")
    # A bin of brooms and handles.
    cyl(0.2, 0.5, (0, 0, 0), STEEL, 18, 0.24)
    for i in range(9):
        a = i * 0.7
        cyl(0.014, 1.35, (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.05), [KRAFT, PA, PAPER][i % 3], 7)
        if i % 2:
            box((0.26, 0.05, 0.12), (math.cos(a) * 0.12, math.sin(a) * 0.12, 1.38), [PB, KRAFT, DARK][i % 3], 0.01, R.uniform(0, 180))
    done("BroomBin")
    # Window table: drills, tape, toolbox.
    box((1.6, 0.6, 0.45), (0, 0, 0), JOIN, 0.006)
    for i in range(4):
        put("Drill_01", -0.62 + i * 0.27, -0.1, 0.45, -15, 1.5, 500)
    put("metal_toolbox", 0.52, 0, 0.45, 15, 1, 1200)
    for i in range(4):
        put("measuring_tape_01", -0.6 + i * 0.2, 0.15, 0.45, 70, 1.4, 260)
    done("ToolTable")


# ---------- noodles ----------
def noodles():
    box((2.8, 0.5, 1.0), (0, 0, 0), JOIN, 0.006)
    n = 26
    for i in range(n):
        box((0.05, 0.02, 0.9), (-1.4 + (i + 0.5) * 2.8 / n, -0.255, 0.05), TINT, 0)
    box((2.9, 0.62, 0.05), (0, -0.03, 1.0), JOIN, 0.01)
    for i in range(4):
        x = -1.05 + i * 0.7
        cyl(0.05, 0.075, (x, -0.12, 1.05), WHITE, 16, 0.1)
        cyl(0.092, 0.01, (x, -0.12, 1.105), m("broth", (0.35, 0.16, 0.05)), 16)
        cyl(0.02, 0.09, (x + 0.2, 0.05, 1.05), [DARK, PA][i % 2], 8)
        for q in (-1, 1):
            box((0.006, 0.22, 0.006), (x + 0.13 + q * 0.006, -0.12, 1.05), KRAFT, 0)
    done("NoodleBar")
    # The kitchen: stove, stockpots, hood, a rack of bowls.
    put("electric_stove", -0.75, 0, 0, 0, 1.05, 2200)
    box((1.6, 0.62, 0.88), (0.35, 0, 0), STEEL, 0.006)
    box((1.64, 0.66, 0.03), (0.35, 0, 0.88), STEEL, 0.004)
    put("brass_pot_01", -0.85, 0.05, 0.9, 0, 1.15, 500)
    put("pot_enamel_01", 0.0, 0, 0.91, 0, 1.3, 700)
    cyl(0.19, 0.34, (0.5, 0.02, 0.91), STEEL, 20)
    cyl(0.2, 0.02, (0.5, 0.02, 1.25), STEEL, 20)
    box((1.5, 0.55, 0.12), (-0.3, 0.05, 1.75), STEEL, 0.004)
    box((0.9, 0.4, 0.4), (-0.3, 0.1, 1.87), STEEL, 0.01)
    box((2.4, 0.26, 0.03), (0.3, 0.18, 1.5), STEEL, 0)
    for i in range(6):
        for j in range(4):
            cyl(0.045, 0.05, (0.62 + i * 0.16, 0.18, 1.53 + j * 0.022), [WHITE, WHITE, TINT][i % 3], 12, 0.08)
    done("NoodleKitchen", wall=True)


# ---------- bakery ----------
def loaf(x, y, z, l=0.26, r=0.055, rot=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=1, location=(0, 0, 0))
    o = bpy.context.active_object
    o.data.transform(Matrix.Diagonal((l / 2, r, r * 0.9, 1)))
    o.data.materials.append(CRUST)
    for p in o.data.polygons:
        p.use_smooth = True
    o.matrix_world = Matrix.Translation((x, y, z + r * 0.8)) @ Matrix.Rotation(math.radians(rot), 4, "Z")
    add(o)
    for i in range(3):
        box((0.01, r * 1.2, 0.004), (x + (i - 1) * l * 0.2 * math.cos(math.radians(rot)), y + (i - 1) * l * 0.2 * math.sin(math.radians(rot)), z + r * 1.66), PAPER, 0, rot + 25)


def bakery():
    box((1.7, 0.03, 2.0), (0, 0.24, 0.1), JOIN, 0)
    for s in (-1, 1):
        box((0.05, 0.5, 2.1), (s * 0.85, 0, 0), JOIN, 0.005)
    for j in range(4):
        z = 0.5 + j * 0.42
        tray(0, -0.22, z, 1.62, 0.45, 0.35, JOIN, 0.05)
        if j == 1:
            for i in range(14):
                put("croissant", -0.72 + (i % 7) * 0.24, -0.1 + (i // 7) * 0.17, z + 0.08 + (i // 7) * 0.06, R.uniform(-10, 10), 1.15, 160)
        elif j == 3:
            for i in range(11):
                loaf(-0.7 + i * 0.14, 0, z + 0.1, 0.46, 0.035, 90)
        else:
            for i in range(10):
                loaf(-0.64 + (i % 5) * 0.32, -0.09 + (i // 5) * 0.2, z + 0.06 + (i // 5) * 0.07, 0.27, 0.075)
    done("BreadRack", wall=True)
    for i, (x, h) in enumerate(((-0.5, 0.5), (0, 0.75), (0.5, 0.55))):
        cyl(0.02, h, (x, 0, 0), STEEL, 10)
        cyl(0.14, 0.02, (x, 0, 0), STEEL, 18)
        cyl(0.2, 0.015, (x, 0, h), WHITE, 24)
        put("strawberry_chocolate_cake" if i == 1 else "carrot_cake", x, 0, h + 0.015, 0, 1.25, 900)
    done("CakeStands")
    cyl(0.24, 0.42, (0, 0, 0), KRAFT, 18, 0.28)
    for i in range(11):
        a = i * 0.6
        o = loaf(0, 0, 0, 0.7, 0.035)
        b = work[-4]
        b.matrix_world = Matrix.Translation((math.cos(a) * 0.13, math.sin(a) * 0.13, 0.62)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.radians(78), 4, "Y")
        for s in work[-3:]:
            bpy.data.objects.remove(s)
        del work[-3:]
    done("BaguetteBasket")


# ---------- plants and flowers ----------
def blossom(x, y, z, r, mt):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, z))
    o = bpy.context.active_object
    o.data.materials.append(mt)
    for p in o.data.polygons:
        p.use_smooth = True
    add(o)


def florist():
    put("potted_plant_02", 0, 0, 0, 0, 1.0, 9000)
    done("PlantBig")
    put("potted_plant_04", 0, 0, 0, 0, 1.6, 2600)
    done("PlantSmall")
    put("potted_plant_01", 0, 0, 0, 0, 1.0, 9000)
    done("PlantTall")
    for s in range(3):
        box((1.7, 0.32, 0.25 + s * 0.27), (0, -0.32 + s * 0.32, 0), JOIN, 0.005)
        for i in range(5):
            x = -0.68 + i * 0.34
            z = 0.25 + s * 0.27
            q = (i * 2 + s) % 5
            if q in (0, 2):
                put("potted_plant_04", x, -0.32 + s * 0.32, z, R.uniform(0, 360), 1.1, 1300)
            else:
                put("planter_pot_clay", x, -0.32 + s * 0.32, z, R.uniform(0, 360), 0.8, 320)
                for b in range(16):
                    a = R.uniform(0, 6.28)
                    rr = R.uniform(0, 0.12)
                    blossom(x + math.cos(a) * rr, -0.32 + s * 0.32 + math.sin(a) * rr, z + 0.2 + R.uniform(0, 0.12) - rr * 0.3, R.uniform(0.025, 0.045), LEAF if b % 3 else [PA, PB, PC][q % 3])
    done("PlantSteps")
    for n, name in enumerate(("FlowersA", "FlowersB")):
        for i in range(5):
            x = -0.68 + i * 0.34
            y = 0.1 if i % 2 else -0.1
            h = R.uniform(0.3, 0.42)
            cyl(0.1, h, (x, y, 0), STEEL if n == 0 else TINT2, 16, 0.135)
            for b in range(20):
                a = b * 2.4
                rr = math.sqrt(b / 20) * 0.15
                bx, by, bz = x + math.cos(a) * rr, y + math.sin(a) * rr, h + 0.3 - rr * 0.7 + R.uniform(-0.03, 0.03)
                cyl(0.005, 0.32, (bx, by, bz - 0.32), LEAF, 4)
                blossom(bx, by, bz, R.uniform(0.03, 0.048), [PA, PB, PC, WHITE, PA][(i + n) % 5] if b % 6 else LEAF)
        done(name)
    put("planter_box_01", 0, 0, 0, 0, 1, 900)
    put("watering_can_metal_01", 0.75, 0, 0, 40, 1.3, 1100)
    for i in range(3):
        put("potted_plant_04", -0.3 + i * 0.3, 0, 0.3, i * 80, 1.3, 1300)
    done("PlanterBox")


# ---------- antiques ----------
def antiques():
    VASES = ["ceramic_vase_01", "ceramic_vase_02", "ceramic_vase_03", "antique_ceramic_vase_01", "brass_vase_02", "horse_statue_01", "mantel_clock_01", "brass_pot_01"]
    put("steel_frame_shelves_03", 0, 0, 0, 0, 0.9, 1800)
    for z, xs in ((1.72, (-0.4, 0, 0.35)), (1.26, (0.3, 0.7)), (1.1, (-0.75, -0.35)), (0.72, (0.3, 0.75))):
        for x in xs:
            put(R.choice(VASES), x, -0.02, z, R.uniform(-20, 20), 0.8, 700)
    done("ShelfCurios", wall=True)
    zs, h = gondola(1.4, 1.9, 0.4, 4)
    for j, z in enumerate(zs):
        for i in range(4):
            v = VASES[(i * 3 + j * 5) % 8]
            put(v, -0.5 + i * 0.33, -0.05, z, R.uniform(-20, 20), min(1, 0.38 / k.dims(v).z), 700)
    done("ShelfVases", wall=True)
    put("vintage_grandfather_clock_01", 0, 0, 0, 0, 1, 2200)
    done("Clock", wall=True)
    put("GothicCommode_01", 0, 0, 0, 0, 1, 1900)
    put("mantel_clock_01", -0.2, 0, 1.21, 0, 1.3, 1600)
    put("brass_vase_02", 0.4, 0, 1.21, 0, 0.9, 700)
    done("Commode", wall=True)
    put("chinese_tea_table", 0, 0, 0, 0, 1, 1200)
    put("chess_set", 0, 0, 0.5, 0, 1, 5000)
    done("ChessTable")
    box((0.42, 0.42, 1.0), (0, 0, 0), WHITE, 0.01)
    put("marble_bust_01", 0, 0, 1.0, 0, 1.1, 2200)
    done("Bust")
    for i in range(3):
        put("vintage_suitcase", 0, 0, i * 0.25, 0, (0.55, 1, 0.42), 1500, (0, 0))
    put("Lantern_01", 0.2, 0, 0.72, 0, 1.2, 1500)
    done("Suitcases")
    put("fancy_picture_frame_01", -0.55, 0, 0.35, 0, 1.3, 938)
    put("hanging_picture_frame_03", 0.25, 0, 0.45, 0, 1.0, 1200)
    put("ornate_mirror_01", 0.85, 0, 0.1, 0, 1.2, 1500)
    put("fancy_picture_frame_01", 0.1, 0, 1.05, 0, 0.9, 938)
    done("FrameWall", wall=True, up=1.0)


# ---------- electronics and music ----------
def electronics():
    zs, h = gondola(2.0, 1.95, 0.55, 3)
    for j, z in enumerate(zs):
        for i in range(3):
            put(["Television_01", "television_02"][(i + j) % 2], -0.62 + i * 0.62, 0, z, 0, 0.95 if (i + j) % 2 == 0 else 1.15, 1000)
    done("TvWall", wall=True)
    zs, h = gondola(1.6, 1.85, 0.5, 4)
    rows = [["vintage_microwave"] * 1 + ["Television_01"], ["boombox"] * 2, ["cassette_player"] * 7, ["boombox", "television_02"]]
    for z, row in zip(zs, rows):
        n = len(row)
        for i, ident in enumerate(row):
            put(ident, -0.74 + (i + 0.5) * 1.48 / n, -0.05, z, 0, min(1, 0.38 / k.dims(ident).z), 900)
    done("ShelfRadios", wall=True)
    box((1.6, 0.04, 1.3), (0, 0.05, 0.8), JOIN, 0.004)
    for i in range(5):
        put("Ukulele_01", -0.62 + i * 0.31, -0.01, 1.1 + (i % 2) * 0.12, 0, 1.55, 1100)
    done("GuitarWall", wall=True)
    # Record bins.
    box((1.7, 0.75, 0.08), (0, 0, 0.62), JOIN, 0.006)
    for sx in (-1, 1):
        box((0.06, 0.7, 0.62), (sx * 0.78, 0, 0), JOIN, 0.004)
    box((1.7, 0.03, 0.26), (0, -0.37, 0.7), JOIN, 0)
    box((1.7, 0.03, 0.34), (0, 0.37, 0.7), JOIN, 0)
    for c in range(5):
        x = -0.68 + c * 0.34
        box((0.012, 0.72, 0.24), (x + 0.17, 0, 0.7), JOIN, 0)
        for i in range(17):
            o = box((0.3, 0.006, 0.3), (x, -0.31 + i * 0.038, 0.71), R.choice([PA, PB, PC, TINT, WHITE, DARK, KRAFT]), 0)
            o.matrix_world = o.matrix_world @ Matrix.Rotation(-0.18, 4, "X")
    done("RecordBins")
    box((1.5, 0.55, 0.5), (0, 0, 0), JOIN, 0.006)
    put("boombox", -0.4, 0, 0.5, -10, 0.9, 1400)
    put("vintage_radio_transceiver", 0.35, 0, 0.5, 0, 0.9, 2500)
    done("RadioTable")


# ---------- lamps (hang from the origin) and the rest ----------
def lamps():
    def hang(name, ident, s, budget, **kw):
        put(ident, 0, 0, -k.dims(ident).z * s, 0, s, budget, **kw)
        done(name, hang=True)

    hang("LampGlobe", "modern_ceiling_lamp_01", 1.0, 1100)
    hang("LampFactory", "hanging_industrial_lamp", 0.8, 1500)
    hang("LampLantern", "chinese_chandelier", 0.8, 1900)
    hang("LampChandelier", "Chandelier_01", 1.15, 4500)
    box((0.16, 1.5, 0.05), (0, 0, -0.08), STEEL, 0.004)
    box((0.12, 1.46, 0.02), (0, 0, -0.095), LIGHT, 0)
    done("LampTube", hang=True)
    cyl(0.008, 0.9, (0, 0, -0.9), DARK, 6)
    cyl(0.17, 0.16, (0, 0, -1.05), TINT, 20, 0.05)
    cyl(0.05, 0.05, (0, 0, -1.07), LIGHT, 10)
    done("LampCone", hang=True)
    put("standing_chalkboard_01", 0, 0, 0, 0, 0.75, 1100)
    done("ChalkBoard")
    put("cardboard_box_01", 0, 0, 0, 0, 1.0, 500)
    put("cardboard_box_01", 0.08, 0.02, 0.34, 20, 0.8, 500)
    done("Boxes")


# ---------- one picture for everything ----------
def image_of(mt):
    if not mt.use_nodes:
        return None
    b = next((n for n in mt.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not b or not b.inputs["Base Color"].links:
        return None
    todo = [b.inputs["Base Color"].links[0].from_node]
    while todo:
        n = todo.pop()
        if n.type == "TEX_IMAGE":
            return n.image
        for i in n.inputs:
            for l in i.links:
                todo.append(l.from_node)
    return None


def zcell(pos):
    """The pos-th 128 px cell: a Z curve through one 2048 square, then the next above it."""
    assert pos < 512, "atlas full"
    x = y = 0
    for b in range(4):
        x |= ((pos >> (2 * b)) & 1) << b
        y |= ((pos >> (2 * b + 1)) & 1) << b
    return x * 128, y * 128 + (pos // 256) * ATLAS


def atlas(objs):
    size = {}
    for o in objs:
        for mt in o.data.materials:
            im = image_of(mt)
            if im:
                size.setdefault(im.name, im)
    big = {i.name for s in BIG for mt in k._lib[(s, None)].data.materials for i in [image_of(mt)] if i}
    small = set()
    for key, o in k._lib.items():
        if not isinstance(key, tuple):
            continue
        if max(o["dims"]) < SMALL:
            small |= {i.name for mt in o.data.materials for i in [image_of(mt)] if i}
    cells = sorted(((512 if n in big else 128 if n in small else 256, n) for n in size), reverse=True)
    print("atlas:", {s: sum(1 for c in cells if c[0] == s) for s in (512, 256, 128)})
    page = np.ones((TALL, ATLAS, 4), np.float32)
    at = {}
    # Squares largest first along a Z curve pack perfectly.
    pos = 0
    for s, n in cells:
        unit = 128
        x, y = zcell(pos)
        im = size[n].copy()
        im.scale(s, s)
        px = np.empty(s * s * 4, np.float32)
        im.pixels.foreach_get(px)
        page[y:y + s, x:x + s] = px.reshape(s, s, 4)
        at[n] = (x, y, s)
        pos += (s // unit) ** 2
    # A white cell for everything that is only a colour.
    x, y = zcell(pos)
    white = (x + 64, y + 64)
    print("atlas use", round((pos + 1) / 512, 2))
    out = bpy.data.images.new("shopkit", ATLAS, TALL)
    page[..., 3] = 1
    out.pixels.foreach_set(page.ravel())
    out.filepath_raw = os.path.join(k.CACHE, "..", "shopkit.png")
    out.file_format = "PNG"
    out.save()
    return out, at, white


def finish(objs):
    page, at, white = atlas([o for o in objs if not o.name.endswith("_glass")])
    s = bpy.context.scene
    s.cycles.samples = 24
    k.world((1, 1, 1), 1)
    s.world.light_settings.distance = 0.6
    skin = bpy.data.materials.new("Kit")
    skin.use_nodes = True
    t = skin.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = page
    skin.node_tree.links.new(t.outputs["Color"], skin.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    glass = bpy.data.materials.new("Glass")
    ground = k.box("ground", (8, 8, 0.02), (0, 0, -0.021), WHITE)
    for o in objs:
        o.hide_render = False
        me = o.data
        if o.name.endswith("_glass"):
            me.materials.clear()
            me.materials.append(glass)
            continue
        nv = len(me.vertices)
        col = np.ones((nv, 3), np.float32)
        slot = np.zeros(nv, np.float32)
        me.attributes["slotv"].data.foreach_get("value", slot)
        uv = me.uv_layers.active or me.uv_layers.new(name="UVMap")
        for l in [l for l in me.uv_layers if l != uv]:
            me.uv_layers.remove(l)
        uv = me.uv_layers.active
        q = np.empty(len(me.loops) * 2, np.float32)
        uv.data.foreach_get("uv", q)
        q = q.reshape(-1, 2)
        for p in me.polygons:
            mt = me.materials[p.material_index]
            im = image_of(mt)
            li = list(p.loop_indices)
            if im:
                x, y, c = at[im.name]
                f = q[li]
                f = f - np.floor(f.mean(0))
                f = np.clip(f, 0, 1)
                pad = 1.5
                q[li] = (np.array([x, y]) + pad + f * (c - 2 * pad)) / np.array([ATLAS, TALL])
            else:
                q[li] = np.array(white) / np.array([ATLAS, TALL])
                fl = mt.get("flat")
                base = list(fl)[:3] if fl else list(next(n for n in mt.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value)[:3]
                vs = list(p.vertices)
                col[vs] = base
                if mt.get("slot"):
                    slot[vs] = mt["slot"]
        uv.data.foreach_set("uv", q.ravel())
        s2 = me.uv_layers.new(name="slot")
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", lv)
        w = np.zeros((len(lv), 2), np.float32)
        w[:, 0] = slot[lv] / 8
        s2.data.foreach_set("uv", w.ravel())
        me.uv_layers.active_index = 0
        uv = me.uv_layers[0]
        uv.active_render = True
        me.attributes.remove(me.attributes["slotv"])
        for a in [a.name for a in me.color_attributes]:
            me.color_attributes.remove(me.color_attributes[a])
        ca = me.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = 0
        me.materials.clear()
        me.materials.append(skin)
        me.polygons.foreach_set("material_index", [0] * len(me.polygons))
        # Bake how much light each vertex sees, alone on a floor.
        bpy.ops.object.select_all(action="DESELECT")
        for x in objs:
            x.hide_render = x != o
        ground.hide_render = bool(info[o.name].get("hang") or info[o.name].get("up"))
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        ao = np.empty(nv * 4, np.float32)
        me.color_attributes["ao"].data.foreach_get("color", ao)
        ao = ao.reshape(-1, 4)[:, :1]
        ao = 0.22 + 0.78 * np.clip(ao, 0, 1)
        lit = col.max(1) > 1.5
        col[lit] = 1.0
        rgb = np.where(lit[:, None], col, col * ao)
        # Lamps are marked by the last slot.
        if lit.any():
            w[:, 0] = np.where(lit[lv], 7 / 8, w[:, 0])
            me.uv_layers["slot"].data.foreach_set("uv", w.ravel())
        me.color_attributes["ao"].data.foreach_set("color", np.concatenate([rgb, np.ones((nv, 1), np.float32)], 1).astype(np.float32).ravel())
    bpy.data.objects.remove(ground)


def main():
    k.start(24)
    mats()
    for f in (counters, seating, grocery, book_things, laundry, barber, hardware, noodles, bakery, florist, antiques, electronics, lamps):
        f()
        print("made", f.__name__, len(info))
    objs = [o for o in bpy.context.scene.collection.objects if o.type == "MESH" and o.name.replace("_glass", "") in info]
    for o in list(bpy.context.scene.collection.objects):
        if o not in objs:
            bpy.data.objects.remove(o)
    finish(objs)
    for o in objs:
        o.hide_render = False
        o.select_set(True)
    if os.environ.get("BLEND"):
        bpy.ops.wm.save_as_mainfile(filepath=os.environ["BLEND"])
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_image_format="AUTO", export_yup=True, export_animations=False, export_vertex_color="ACTIVE", export_tangents=False)
    subprocess.run(["npx", "gltf-transform", "optimize", OUT, OUT, "--compress", "false", "--prune-attributes", "false", "--texture-compress", "webp", "--texture-size", str(TALL), "--simplify", "false", "--join", "false", "--instance", "false", "--flatten", "false", "--palette", "false"], check=True, cwd=k.ROOT)
    subprocess.run(["npx", "gltf-transform", "meshopt", OUT, OUT, "--level", "high", "--quantize-position", "12", "--quantize-texcoord", "12", "--quantize-normal", "8"], check=True, cwd=k.ROOT)
    with open(INFO, "w") as f:
        json.dump(info, f, separators=(",", ":"))
    print("shopkit.glb", os.path.getsize(OUT) // 1024, "KB,", len(info), "parts,", sum(v["tris"] for v in info.values()), "tris")
    print({n: v["tris"] for n, v in info.items()})


main()

"""Rooms behind the city's upstairs windows: twelve furnished 3 x 3 x 4 m rooms rendered through their window,
packed into public/textures/city/rooms.webp. The game's glass shader (components/game/glass.ts) traces each
window's view into its room's picture, so rooms shift behind the glass as you walk past.

    python3 scripts/fetch-polyhaven.py models 1k <ids below>; textures 1k wood_floor
    blender -b -P blender/city_rooms.py && python3 scripts/pack-rooms.py
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_kit as k  # noqa: E402

OUT = os.path.join(k.CACHE, "..", "rooms")
W, H, D = 3.0, 2.9, 4.0
PX = 384

WARM, COOL, DIM = (1, 0.78, 0.55), (0.86, 0.93, 1), (1, 0.6, 0.35)


def shell(wall, floor=(0.8, 0.7, 0.6), accent=None):
    w = k.mat("wall", wall, 0.9)
    k.box("floor", (W, D, 0.05), (0, D / 2, -0.05), k.mat("floor", (0.5, 0.35, 0.2), 0.5, tex="wood_floor", metres=2, tint=floor))
    k.box("ceil", (W, D, 0.05), (0, D / 2, H), k.mat("ceil", (0.85, 0.84, 0.8), 0.9))
    k.box("back", (W, 0.05, H), (0, D + 0.025, 0), k.mat("accent", accent or wall, 0.9))
    for s in (-1, 1):
        k.box("side", (0.05, D, H), (s * (W / 2 + 0.025), D / 2, 0), w)
    t = k.mat("trim", (0.8, 0.79, 0.75), 0.6)
    k.box("sk", (W, 0.02, 0.12), (0, D - 0.01, 0), t)
    for s in (-1, 1):
        k.box("sk", (0.02, D, 0.12), (s * (W / 2 - 0.01), D / 2, 0), t)


def lamp(color, power, kind="ceiling", x=0.0, y=2.0):
    if kind == "ceiling":
        k.cyl("shade", 0.24, 0.1, (x, y, H - 0.14), k.mat("shade", color, emit=2.5))
        k.point(x, y, H - 0.35, power, color, 0.15)
    elif kind == "tube":
        k.box("tube", (0.2, 1.3, 0.05), (x, y, H - 0.06), k.mat("tube", color, emit=5))
        k.area(x, y, H - 0.08, 0.3, 1.3, power, color)
    else:  # a standing lamp in a corner
        k.cyl("pole", 0.015, 1.5, (x, y, 0), k.mat("pole", (0.05, 0.05, 0.05), 0.4))
        k.cyl("shade", 0.2, 0.28, (x, y, 1.45), k.mat("shade2", color, emit=2.2), r2=0.13)
        k.point(x, y, 1.62, power, color, 0.12)


def door(x):
    k.box("dr", (0.9, 0.04, 2.1), (x, D - 0.03, 0), k.mat("door", (0.62, 0.58, 0.5), 0.5), 0.005)


def picture(x, z, kind="hanging_picture_frame_01", s=1.0):
    k.put(kind, x, D - 0.04, z, scale=s)


def r_living(c, seed):
    shell(c, accent=tuple(v * 0.8 for v in c))
    k.put("sofa_03" if seed % 2 else "sofa_02", 0.25, D - 0.65, scale=0.95)
    k.put("modern_coffee_table_01", 0.2, D - 1.9, rot=90)
    k.put("potted_plant_01" if seed % 2 else "potted_plant_04", -1.2, D - 0.5, scale=1.3 if seed % 2 else 4)
    picture(0.2, 1.35, "fancy_picture_frame_01", 0.9)
    lamp(WARM, 60, "stand", 1.25, D - 0.5)
    lamp(WARM, 45)


def r_books(c):
    shell(c)
    for x in (-0.75, 0.68):
        k.put("wooden_bookshelf_worn", x, D - 0.3)
    k.put("mid_century_lounge_chair", 0.6, D - 1.8, rot=30)
    k.put("side_table_01", -0.4, D - 1.6)
    lamp(WARM, 60, "stand", -1.1, D - 1.2)


def r_bed(c, bed):
    shell(c)
    k.put(bed, 0.1, D - 1.2, rot=0)
    k.put("ClassicNightstand_01", 1.2, D - 0.35)
    picture(0.1, 1.6, "hanging_picture_frame_03", 1.0)
    lamp(DIM, 50, "stand", 1.25, D - 0.7)


def r_dining(c):
    shell(c, accent=(0.35, 0.42, 0.4))
    k.put("round_wooden_table_01", 0, 2.3)
    for a in (20, 140, 260):
        r = math.radians(a)
        k.put("painted_wooden_chair_01", math.sin(r) * 0.85, 2.3 - math.cos(r) * 0.85, rot=a + 180)
    k.put("painted_wooden_cabinet", -0.9, D - 0.3)
    door(0.8)
    lamp(WARM, 85, y=2.3)


def r_office(c, seed):
    shell(c, floor=(0.5, 0.5, 0.55))
    k.put("metal_office_desk", 0, D - 1.6, rot=180)
    k.put("dining_chair_02", 0.1, D - 0.95)
    k.put("classic_laptop", 0.1, D - 1.6, 0.79)
    k.put("drawer_cabinet", -1.0 if seed else 0.85, D - 0.3)
    k.put("steel_frame_shelves_03" if seed else "potted_plant_04", 0.4 if seed else -1.1, D - 0.45, scale=0.9 if seed else 4)
    lamp(COOL, 110, "tube", 0, 2)


def r_kitchen():
    shell((0.75, 0.73, 0.62), floor=(0.9, 0.9, 0.85))
    m = k.mat("unit", (0.22, 0.32, 0.3), 0.45)
    top = k.mat("top", (0.75, 0.72, 0.68), 0.3)
    for i in range(4):
        k.box("u", (0.7, 0.58, 0.86), (-1.08 + i * 0.72, D - 0.3, 0), m, 0.006)
        if i != 1:
            k.box("w", (0.7, 0.34, 0.72), (-1.08 + i * 0.72, D - 0.18, 1.5), m, 0.006)
    k.box("t", (2.96, 0.62, 0.04), (0, D - 0.32, 0.86), top)
    k.box("hood", (0.6, 0.45, 0.25), (-0.36, D - 0.25, 1.6), k.mat("steel", (0.6, 0.6, 0.6), 0.3, 0.8))
    k.put("dining_table", 0.3, 1.9, rot=90, scale=0.75, keep="^dining_table")
    k.put("dining_chair_02", -0.6, 2.0, rot=-90)
    lamp(WARM, 80, y=2.4)


def r_storage():
    shell((0.5, 0.48, 0.44), floor=(0.6, 0.55, 0.5))
    k.put("steel_frame_shelves_03", 0, D - 0.45)
    for i, (x, y, z) in enumerate(((-1, 2.6, 0), (-0.95, 2.6, 0.4), (0.95, 2.4, 0), (0.4, 2.9, 0))):
        k.put("cardboard_box_01", x, y, z, rot=i * 17)
    lamp(COOL, 50, "tube")


def main():
    os.makedirs(OUT, exist_ok=True)
    rooms = [
        lambda: r_living((0.72, 0.62, 0.48), 1), lambda: r_office((0.72, 0.75, 0.78), 1), lambda: r_books((0.32, 0.4, 0.36)),
        lambda: r_bed((0.55, 0.6, 0.68), "vintage_day_bed"), lambda: r_dining((0.74, 0.7, 0.6)), lambda: r_living((0.4, 0.47, 0.55), 0),
        lambda: r_kitchen(), lambda: r_office((0.8, 0.78, 0.72), 0), lambda: r_bed((0.66, 0.5, 0.45), "GothicBed_01"),
        lambda: r_living((0.78, 0.76, 0.7), 1), lambda: r_storage(), lambda: r_books((0.66, 0.6, 0.5)),
    ]
    only = [int(v) for v in sys.argv[-1].split(",")] if sys.argv[-1][0].isdigit() else range(len(rooms))
    for i in only:
        k.start(96)
        random.seed(i)
        k.world((0.6, 0.75, 1), 0.7)  # daylight from the window side
        rooms[i]()
        k.window_view(W, H, 3.5, (PX, PX), os.path.join(OUT, f"room{i:02d}.png"))


main()

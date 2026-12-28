"""Our own furniture and equipment for the landmark interiors: what the scans don't have (task chairs,
desks, screens, server racks, an exam couch...). Modelled here from primitives, so it is original and
unbranded. Every flat colour is a swatch in one small palette (base colour, roughness / metalness and
emission), so each piece is one draw call, plus one for wood where it has any.

Imported by blender/interior_props.py, which puts these next to the scans in interior.glb.
Coordinates below are the game's: x right, y up, z towards the viewer (the front).
"""
import math
import os

import bmesh
import bpy
import mathutils
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OAK = os.path.join(ROOT, ".cache", "polyhaven", "textures", "oak_veneer_01")

# name: (linear-ish sRGB hex, roughness, metalness, emission hex or None)
SWATCHES = {
    "black": ("#17181a", 0.55, 0.0, None),
    "dark": ("#2a2c30", 0.6, 0.0, None),
    "grey": ("#6d7177", 0.6, 0.0, None),
    "light": ("#c9cbcc", 0.5, 0.0, None),
    "white": ("#eceae4", 0.45, 0.0, None),
    "steel": ("#a9adb2", 0.32, 0.9, None),
    "blacksteel": ("#1d1f22", 0.42, 0.7, None),
    "fabric": ("#34383f", 0.95, 0.0, None),
    "vinyl": ("#4d7f86", 0.5, 0.0, None),
    "paper": ("#f3f0e8", 0.9, 0.0, None),
    "yellow": ("#f0b323", 0.45, 0.0, None),
    "mug": ("#b4533c", 0.35, 0.0, None),
    "coffee": ("#2a1508", 0.2, 0.0, None),
    "ledgreen": ("#0c2a14", 0.4, 0.0, "#35ff7a"),
    "ledblue": ("#0a1a2c", 0.4, 0.0, "#3aa0ff"),
    "ledamber": ("#2c1c08", 0.4, 0.0, "#ffab2e"),
}
KEYS = list(SWATCHES)
CELL = 16


def _hex(h):
    return [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]


def _image(name, rows, non_color=False):
    img = bpy.data.images.new(name, CELL * len(KEYS), CELL, alpha=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    a = np.ones((CELL, CELL * len(KEYS), 4), np.float32)
    for i, c in enumerate(rows):
        a[:, i * CELL : (i + 1) * CELL, :3] = c
    img.pixels.foreach_set(a.ravel())
    img.pack()
    return img


def _palette():
    m = bpy.data.materials.get("Kit")
    if m:
        return m
    m = bpy.data.materials.new("Kit")
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

    def tex(img):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        return n

    v = SWATCHES.values()
    nt.links.new(tex(_image("kit_base", [_hex(s[0]) for s in v])).outputs[0], b.inputs["Base Color"])
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex(_image("kit_mr", [(1, s[1], s[2]) for s in v], True)).outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], b.inputs["Roughness"])
    nt.links.new(sep.outputs[2], b.inputs["Metallic"])
    nt.links.new(tex(_image("kit_glow", [_hex(s[3]) if s[3] else (0, 0, 0) for s in v])).outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    return m


def _oak():
    m = bpy.data.materials.get("KitOak")
    if m:
        return m
    m = bpy.data.materials.new("KitOak")
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(os.path.join(OAK, "Diffuse.jpg"))
    n.image.scale(512, 512)
    nt.links.new(n.outputs[0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.48
    return m


class Model:
    """Collects primitives into one mesh. Positions are centres, in the game's axes."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.wood = False

    def _add(self, tmp, swatch, at, rot, smooth):
        """rot: (x, y, z) in degrees, applied x then y then z."""
        m = mathutils.Matrix.Translation(at) @ mathutils.Euler([math.radians(r) for r in rot], "XYZ").to_matrix().to_4x4()
        vs = {v: self.bm.verts.new(m @ v.co) for v in tmp.verts}
        k = KEYS.index(swatch) if swatch != "oak" else -1
        self.wood |= k < 0
        for f in tmp.faces:
            g = self.bm.faces.new([vs[v] for v in f.verts])
            g.smooth = smooth
            g.material_index = 1 if k < 0 else 0
            for lo, src in zip(g.loops, f.loops):
                if k >= 0:
                    lo[self.uv].uv = ((k + 0.5) / len(KEYS), 0.5)
                else:  # box-mapped at 1.2 m a tile, grain along x
                    c, n = src.vert.co, f.normal
                    a = max(range(3), key=lambda i: abs(n[i]))
                    p = (c.z, c.x) if a == 1 else (c.y, c.x) if a == 2 else (c.z, c.y)
                    lo[self.uv].uv = (p[0] / 1.2, p[1] / 1.2)
        tmp.free()
        return self

    def box(self, sw, size, at, rot=(0, 0, 0), bevel=0.0, seg=2):
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1)
        bmesh.ops.scale(t, vec=size, verts=t.verts)
        if bevel:
            bmesh.ops.bevel(t, geom=t.edges[:], offset=min(bevel, min(size) * 0.49), segments=seg, affect="EDGES", profile=0.5)
        t.normal_update()
        return self._add(t, sw, at, rot, bool(bevel) and seg > 1)

    def cyl(self, sw, r, h, at, rot=(0, 0, 0), r2=None, n=20):
        """Upright by default (along y)."""
        t = bmesh.new()
        bmesh.ops.create_cone(t, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
        bmesh.ops.rotate(t, matrix=mathutils.Matrix.Rotation(-math.pi / 2, 3, "X"), verts=t.verts)
        t.normal_update()
        return self._add(t, sw, at, rot, True)

    def ball(self, sw, r, at, scale=(1, 1, 1), half=False, n=20):
        t = bmesh.new()
        bmesh.ops.create_uvsphere(t, u_segments=n, v_segments=n // 2, radius=r)
        bmesh.ops.rotate(t, matrix=mathutils.Matrix.Rotation(-math.pi / 2, 3, "X"), verts=t.verts)
        if half:
            bmesh.ops.delete(t, geom=[v for v in t.verts if v.co.y < -1e-4], context="VERTS")
        bmesh.ops.scale(t, vec=scale, verts=t.verts)
        t.normal_update()
        return self._add(t, sw, at, (0, 0, 0), True)

    def sheet(self, sw, fn, nu, nv, thick):
        """A curved panel: fn(u, v) with u, v in 0..1 gives its front surface; `thick` goes back in z."""
        t = bmesh.new()
        front = [[t.verts.new(fn(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        back = [[t.verts.new(mathutils.Vector(fn(i / nu, j / nv)) - mathutils.Vector((0, 0, thick))) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv):
                t.faces.new((front[i][j], front[i + 1][j], front[i + 1][j + 1], front[i][j + 1]))
                t.faces.new((back[i][j], back[i][j + 1], back[i + 1][j + 1], back[i + 1][j]))
        for i in range(nu):
            t.faces.new((front[i][0], back[i][0], back[i + 1][0], front[i + 1][0]))
            t.faces.new((front[i][nv], front[i + 1][nv], back[i + 1][nv], back[i][nv]))
        for j in range(nv):
            t.faces.new((front[0][j], front[0][j + 1], back[0][j + 1], back[0][j]))
            t.faces.new((front[nu][j], back[nu][j], back[nu][j + 1], front[nu][j + 1]))
        t.normal_update()
        return self._add(t, sw, (0, 0, 0), (0, 0, 0), True)

    def done(self):
        # The game's axes to Blender's: (x, y, z) -> (x, -z, y).
        self.bm.transform(mathutils.Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
        self.bm.normal_update()
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        me.materials.append(_palette())
        if self.wood:
            me.materials.append(_oak())
        me.set_sharp_from_angle(angle=math.radians(38))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        mod = o.modifiers.new("wn", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="wn")
        bb = [mathutils.Vector(v) for v in o.bound_box]
        s = mathutils.Vector(map(max, *bb)) - mathutils.Vector(map(min, *bb))
        n = sum(len(p.vertices) - 2 for p in me.polygons)
        print(f"{self.name:16s} {n:6d} tris  {s.x:.2f} x {s.z:.2f} x {s.y:.2f} m")
        return {"w": round(s.x, 3), "h": round(s.z, 3), "d": round(s.y, 3), "tris": n, "source": "ours", "wall": False}


def task_chair():
    m = Model("TaskChair")
    for i in range(5):
        a = i * 72 + 90
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        m.box("blacksteel", (0.3, 0.03, 0.045), (c * 0.16, 0.085, s * 0.16), (0, -a, -5), 0.01)
        m.cyl("black", 0.028, 0.05, (c * 0.3, 0.028, s * 0.3), (90, 0, 0) if i % 2 else (90, 60, 0), n=14)
    m.cyl("blacksteel", 0.045, 0.08, (0, 0.11, 0)).cyl("steel", 0.024, 0.26, (0, 0.26, 0), n=14)
    m.box("black", (0.24, 0.05, 0.3), (0, 0.4, -0.01), bevel=0.015)
    m.box("fabric", (0.5, 0.085, 0.49), (0, 0.465, 0.02), bevel=0.038, seg=4)

    # Backrest: a curved mesh panel in a frame, leaning back.
    def back(w, y0, y1, z):
        def f(u, v):
            x = (u - 0.5) * w * (1 - 0.18 * v * v)
            y = y0 + (y1 - y0) * v
            lumbar = 0.035 * math.exp(-((v - 0.25) ** 2) / 0.03)
            return (x, y, z - 0.09 * v + 0.28 * x * x + lumbar)

        return f

    m.sheet("dark", back(0.5, 0.56, 1.08, -0.215), 8, 10, 0.03)
    m.sheet("fabric", back(0.45, 0.59, 1.05, -0.205), 8, 10, 0.02)
    m.box("blacksteel", (0.06, 0.34, 0.03), (0, 0.55, -0.265), (8, 0, 0), 0.01)
    m.box("blacksteel", (0.06, 0.03, 0.2), (0, 0.4, -0.18), bevel=0.01)
    for s in (-1, 1):
        m.box("blacksteel", (0.03, 0.2, 0.05), (s * 0.275, 0.56, -0.02), bevel=0.01)
        m.box("blacksteel", (0.12, 0.025, 0.05), (s * 0.22, 0.455, -0.02), bevel=0.008)
        m.box("black", (0.08, 0.03, 0.26), (s * 0.275, 0.67, 0.01), bevel=0.013, seg=3)
    return m


def oak_desk():
    m = Model("OakDesk")
    m.box("oak", (1.6, 0.032, 0.8), (0, 0.734, 0), bevel=0.004, seg=1)
    for s in (-1, 1):
        x = s * 0.68
        m.box("blacksteel", (0.07, 0.03, 0.72), (x, 0.015, 0), bevel=0.006, seg=1)
        m.box("blacksteel", (0.075, 0.66, 0.06), (x, 0.36, -0.05), bevel=0.006, seg=1)
        m.box("blacksteel", (0.05, 0.03, 0.66), (x, 0.703, 0), bevel=0.004, seg=1)
    m.box("blacksteel", (1.3, 0.05, 0.04), (0, 0.68, -0.05))
    m.box("dark", (1.1, 0.012, 0.12), (0, 0.6, -0.28)).box("dark", (1.1, 0.07, 0.01), (0, 0.635, -0.34)).box("dark", (1.1, 0.05, 0.01), (0, 0.625, -0.22))
    m.box("black", (0.3, 0.035, 0.05), (0.2, 0.625, -0.28), bevel=0.006, seg=1)
    m.box("black", (0.1, 0.02, 0.04), (0.6, 0.71, 0.36), bevel=0.004, seg=1)
    # A drawer pedestal under the right side.
    m.box("white", (0.38, 0.5, 0.52), (-0.42, 0.31, -0.02), bevel=0.008)
    for y in (0.16, 0.33, 0.48):
        m.box("light", (0.36, 0.15 if y < 0.45 else 0.11, 0.012), (-0.42, y, 0.245), bevel=0.003, seg=1)
        m.box("blacksteel", (0.12, 0.01, 0.014), (-0.42, y + 0.045, 0.255))
    return m


def monitor():
    """Its screen (0.6 x 0.34, centre y 0.33, z 0.02) is a plane the game adds."""
    m = Model("Monitor")
    m.box("black", (0.625, 0.375, 0.022), (0, 0.325, 0.004), bevel=0.006)
    m.box("dark", (0.36, 0.22, 0.03), (0, 0.33, -0.016), bevel=0.014, seg=3)
    m.box("steel", (0.045, 0.3, 0.014), (0, 0.17, -0.05), (-4, 0, 0), 0.005)
    m.box("steel", (0.24, 0.01, 0.18), (0, 0.006, -0.03), bevel=0.004)
    m.box("ledblue", (0.012, 0.003, 0.002), (0.28, 0.146, 0.0155))
    return m


def desk_kit():
    m = Model("DeskKit")
    m.box("dark", (0.78, 0.004, 0.32), (0.08, 0.002, 0), bevel=0.0015, seg=1)
    m.box("light", (0.42, 0.014, 0.14), (0, 0.012, 0), (3, 0, 0), 0.005)
    for r in range(5):
        x = -0.195
        widths = [[1] * 13 + [1.6], [1.5] + [1] * 12 + [1.1], [1.8] + [1] * 11 + [1.8], [2.2] + [1] * 10 + [2.4], [1.2, 1.2, 1.2, 6, 1.2, 1.2, 1.2, 1.4]][r]
        u = 0.39 / sum(widths)
        for w in widths:
            m.box("white" if (0 < r and x > -0.18 and x + w * u < 0.17) else "grey", (w * u - 0.003, 0.009, 0.0215), (x + w * u / 2, 0.0245 - (r - 2) * 0.0013, -0.05 + r * 0.025), (3, 0, 0))
            x += w * u
    m.ball("black", 0.05, (0.31, 0.004, 0.02), (0.62, 0.62, 1.1), half=True, n=16)
    m.cyl("grey", 0.006, 0.006, (0.31, 0.034, -0.012), (0, 0, 90), n=8)
    return m


def laptop():
    """Its screen (0.31 x 0.2) is a plane the game adds."""
    m = Model("Laptop")
    m.box("steel", (0.34, 0.014, 0.235), (0, 0.009, 0), bevel=0.005)
    m.box("black", (0.29, 0.002, 0.1), (0, 0.0165, -0.035))
    m.box("grey", (0.12, 0.001, 0.07), (0, 0.0165, 0.065))
    m.box("steel", (0.34, 0.225, 0.007), (0, 0.125, -0.152), (-17, 0, 0), 0.003)
    m.box("black", (0.33, 0.212, 0.001), (0, 0.1262, -0.1475), (-17, 0, 0))
    return m


def mug():
    m = Model("Mug")
    m.cyl("mug", 0.038, 0.095, (0, 0.0475, 0), r2=0.042).cyl("coffee", 0.037, 0.001, (0, 0.0955, 0))
    for i in range(7):
        a = math.radians(-80 + i * 160 / 6)
        m.box("mug", (0.011, 0.016, 0.012), (0.04 + 0.026 * math.cos(a), 0.05 + 0.027 * math.sin(a), 0), (0, 0, math.degrees(a)), 0.004, 1)
    return m


def papers():
    m = Model("Papers")
    for i, r in enumerate((3, -6, 1, 11)):
        m.box("paper", (0.21, 0.005, 0.297), (i * 0.004, 0.003 + i * 0.0055, 0), (0, r, 0))
    m.box("yellow", (0.075, 0.012, 0.075), (0.2, 0.006, 0.08), (0, 14, 0))
    m.cyl("black", 0.0045, 0.14, (0.03, 0.026, 0.03), (0, 35, 90), n=8)
    return m


def server_rack():
    m = Model("ServerRack")
    w, h, d = 0.62, 2.05, 0.95
    m.box("black", (w - 0.04, 0.05, d - 0.04), (0, 0.045, 0))
    m.box("blacksteel", (w, 0.05, d), (0, h - 0.025, 0), bevel=0.006, seg=1).box("blacksteel", (w, 0.04, d), (0, 0.09, 0), bevel=0.006, seg=1)
    for s in (-1, 1):
        m.box("blacksteel", (0.045, h - 0.1, 0.05), (s * (w / 2 - 0.0225), h / 2 + 0.02, d / 2 - 0.025), bevel=0.005, seg=1)
        m.box("dark", (0.012, h - 0.12, d - 0.08), (s * (w / 2 - 0.012), h / 2 + 0.02, -0.02))
        for f in (-0.26, -0.02, 0.22):
            m.box("black", (0.004, h - 0.4, 0.17), (s * (w / 2 - 0.004), h / 2, f))
    m.box("black", (w - 0.09, h - 0.14, d - 0.16), (0, h / 2 + 0.02, -0.03))
    y, i = 0.135, 0
    iw = w - 0.1
    z = d / 2 - 0.045
    rnd = np.random.default_rng(4)
    while y < h - 0.16:
        kind = [2, 2, 1, 4, 1, 2, 2, 1, 4, 2][i % 10]
        uh = kind * 0.0445
        cy = y + uh / 2
        m.box("dark" if kind != 4 else "blacksteel", (iw, uh - 0.005, 0.03), (0, cy, z))
        for s in (-1, 1):
            m.box("steel", (0.014, uh * 0.6, 0.02), (s * (iw / 2 - 0.012), cy, z + 0.018))
        if kind == 1:  # a switch: ports and link lights
            for k in range(12):
                m.box("black", (0.022, 0.016, 0.003), (-0.2 + k * 0.03, cy - 0.003, z + 0.0155))
                m.box("ledgreen" if rnd.random() < 0.75 else "ledamber", (0.008, 0.004, 0.003), (-0.2 + k * 0.03, cy + 0.0125, z + 0.0155))
        elif kind == 2:  # drives
            for k in range(8):
                m.box("grey", (0.045, uh * 0.74, 0.006), (-0.2 + k * 0.05, cy, z + 0.016))
                m.box("black", (0.028, uh * 0.4, 0.003), (-0.2 + k * 0.05, cy - 0.006, z + 0.0195))
                m.box("ledblue" if rnd.random() < 0.8 else "ledgreen", (0.006, 0.006, 0.003), (-0.2 + k * 0.05, cy + uh * 0.28, z + 0.0195))
        else:  # a GPU box: two fans' worth of grille
            for k in range(9):
                m.box("black", (iw - 0.09, 0.009, 0.004), (0, y + 0.018 + k * 0.0175, z + 0.0155))
            m.box("ledgreen", (0.1, 0.005, 0.004), (0.15, y + uh - 0.014, z + 0.0165))
        y += uh
        i += 1
    return m


def tower_pc():
    m = Model("TowerPC")
    m.box("blacksteel", (0.22, 0.46, 0.46), (0, 0.245, 0), bevel=0.01)
    m.box("black", (0.18, 0.4, 0.01), (0, 0.24, 0.23), bevel=0.004, seg=1)
    for y in (0.12, 0.245, 0.37):
        m.cyl("dark", 0.056, 0.008, (0, y, 0.236), (90, 0, 0)).cyl("ledblue", 0.012, 0.006, (0, y, 0.241), (90, 0, 0), n=12)
    for x in (-0.08, 0.08):
        m.box("black", (0.03, 0.02, 0.4), (x, 0.01, 0))
    return m


def exam_couch():
    m = Model("ExamCouch")
    for z in (-0.55, 0.45):
        for s in (-1, 1):
            m.box("steel", (0.04, 0.5, 0.04), (s * 0.26, 0.27, z), bevel=0.008, seg=1).cyl("black", 0.03, 0.02, (s * 0.26, 0.012, z), n=12)
        m.box("steel", (0.52, 0.035, 0.035), (0, 0.16, z))
    for s in (-1, 1):
        m.box("steel", (0.035, 0.035, 1.0), (s * 0.26, 0.16, -0.05))
    m.box("white", (0.6, 0.1, 1.7), (0, 0.55, 0), bevel=0.01)
    m.box("vinyl", (0.66, 0.1, 1.2), (0, 0.65, 0.29), bevel=0.04, seg=4)
    m.box("vinyl", (0.66, 0.1, 0.68), (0, 0.79, -0.56), (32, 0, 0), 0.04, 4)
    m.box("paper", (0.5, 0.004, 1.12), (0, 0.7025, 0.3)).box("paper", (0.5, 0.004, 0.6), (0, 0.835, -0.53), (32, 0, 0))
    m.cyl("paper", 0.055, 0.5, (0, 0.93, -0.87), (0, 0, 90))
    m.cyl("steel", 0.01, 0.62, (0, 0.93, -0.87), (0, 0, 90), n=8)
    m.box("steel", (0.3, 0.03, 0.24), (0, 0.2, 1.02), bevel=0.006).box("black", (0.28, 0.006, 0.22), (0, 0.218, 1.02))
    for s in (-1, 1):
        m.box("steel", (0.025, 0.2, 0.025), (s * 0.12, 0.1, 0.93)).box("steel", (0.025, 0.2, 0.025), (s * 0.12, 0.1, 1.11))
    return m


def microphone():
    m = Model("Microphone")
    m.cyl("blacksteel", 0.06, 0.014, (0, 0.007, 0)).cyl("steel", 0.007, 0.2, (0, 0.11, 0), n=10)
    m.box("blacksteel", (0.09, 0.012, 0.02), (0, 0.205, 0), bevel=0.004)
    m.cyl("dark", 0.026, 0.09, (0, 0.25, 0)).ball("steel", 0.027, (0, 0.295, 0), (1, 1.25, 1), half=True).cyl("ledgreen", 0.0265, 0.004, (0, 0.225, 0))
    return m


def hard_hat():
    m = Model("HardHat")
    m.ball("yellow", 0.125, (0, 0.02, 0), (0.92, 1.05, 1.12), half=True, n=24)
    m.cyl("yellow", 0.15, 0.008, (0, 0.02, 0.018), r2=0.142, n=28)
    for x, w, r in ((0, 0.13, 0.131), (-0.05, 0.07, 0.121), (0.05, 0.07, 0.121)):
        m.ball("yellow", r, (x, 0.02, 0), (w, 1.05, 1.12), half=True, n=16)
    return m


def build_all():
    out = {}
    for f in (task_chair, oak_desk, monitor, desk_kit, laptop, mug, papers, server_rack, tower_pc, exam_couch, microphone, hard_hat):
        m = f()
        out[m.name] = m.done()
    return out

"""What stands on the island outside its blocks: palms, boulders, boats, parasols, hay, containers, a barn and
the lighthouse. Written to public/models/wild.glb, sizes to components/game/wild-props.json.

  python3 scripts/fetch-polyhaven.py models 1k boulder_01 namaqualand_boulder_05 ocean_buoy
  blender -b --python-exit-code 1 -P blender/wild.py     (or the bpy wheel)
  npx gltf-transform webp public/models/wild.glb public/models/wild.glb && npx gltf-transform meshopt public/models/wild.glb public/models/wild.glb

The boulders and the buoy are Poly Haven scans; everything else is modelled here with plain materials.
Blender is z up: a model's front is -y here, +z in the game.
"""
import json
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import flat, reset  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "models")
OUT = os.path.join(ROOT, "public", "models", "wild.glb")
INFO = os.path.join(ROOT, "components", "game", "wild-props.json")
random.seed(4)


class Shape:
    """Collects faces by material and turns them into one object."""

    def __init__(self, name):
        self.name, self.v, self.f, self.m, self.s, self.mats = name, [], [], [], [], []

    def add(self, verts, faces, mat, smooth=False):
        if mat not in self.mats:
            self.mats.append(mat)
        b = len(self.v)
        self.v += [tuple(v) for v in verts]
        self.f += [tuple(b + i for i in f) for f in faces]
        self.m += [self.mats.index(mat)] * len(faces)
        self.s += [smooth] * len(faces)

    def box(self, c, s, mat, rot=None):
        x, y, z = s[0] / 2, s[1] / 2, s[2] / 2
        vs = [Vector((a * x, b * y, d * z)) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)]
        if rot:
            vs = [rot @ v for v in vs]
        c = Vector(c)
        self.add([v + c for v in vs], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)

    def tube(self, pts, radii, mat, n=8, caps=True):
        """A tube through pts, one radius each."""
        pts = [Vector(p) for p in pts]
        rings = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))).normalized()
            b = d.cross(a)
            r = radii[i] if isinstance(radii, (list, tuple)) else radii
            rings.append([p + (a * math.cos(t) + b * math.sin(t)) * r for t in (2 * math.pi * k / n for k in range(n))])
        vs = [v for r in rings for v in r]
        fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(pts) - 1) for k in range(n)]
        self.add(vs, fs, mat, True)
        if caps:
            self.add(rings[0], [tuple(range(n - 1, -1, -1))], mat)
            self.add(rings[-1], [tuple(range(n))], mat)

    def lathe(self, profile, mat, n=20, at=(0, 0, 0), smooth=True):
        """Spin (radius, height) pairs round the vertical."""
        ax, ay, az = at
        vs = [(ax + r * math.cos(2 * math.pi * k / n), ay + r * math.sin(2 * math.pi * k / n), az + z) for r, z in profile for k in range(n)]
        fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(profile) - 1) for k in range(n)]
        self.add(vs, fs, mat, smooth)

    def loft(self, sections, mat, smooth=True, caps=True):
        """Skin a list of same-length outlines."""
        n = len(sections[0])
        vs = [v for s in sections for v in s]
        fs = [(i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k) for i in range(len(sections) - 1) for k in range(n - 1)]
        self.add(vs, fs, mat, smooth)

    def done(self, fix=True):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.v, [], self.f)
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.m)
        me.polygons.foreach_set("use_smooth", self.s)
        o = bpy.data.objects.new(self.name + "_mesh", me)
        bpy.context.scene.collection.objects.link(o)
        if fix:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.remove_doubles(threshold=0.0005)
            bpy.ops.mesh.normals_make_consistent(inside=False)
            bpy.ops.object.mode_set(mode="OBJECT")
            o.select_set(False)
        return o


def palm(M):
    s = Shape("Palm")
    h = 7.4
    pts, rad = [], []
    for i in range(23):
        t = i / 22
        pts.append((0.9 * t * t, 0.15 * math.sin(t * 3), h * t))
        rad.append((0.2 - 0.07 * t + (0.12 if i == 0 else 0)) * (1.12 if i % 2 else 0.95))
    s.tube(pts, rad, M["palmbark"], 9)
    top = Vector(pts[-1])
    s.lathe([(0.1, -0.5), (0.24, -0.1), (0.2, 0.25), (0.02, 0.5)], M["palmbark"], 8, top)
    for k in range(20):
        a = k * 2.399 + random.random() * 0.3
        lift = 1.0 - (k / 20) * 1.55  # young fronds stand up, old ones hang
        L = 2.7 + random.random() * 0.6
        out = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-math.sin(a), math.cos(a), 0))
        rib = []
        for i in range(13):
            t = i / 12
            rib.append(top + out * (L * (t - 0.12 * t * t * (1 - lift))) + Vector((0, 0, L * (lift * 0.75 * t - (0.75 + 0.2 * lift) * t * t) + 0.2)))
        s.tube(rib, [0.035 * (1 - i / 14) for i in range(13)], M["frond"], 3, False)
        mat = M["frond"] if k % 3 else M["frond2"]
        for i in range(1, 12):
            for sub in (0, 0.5):
                j = min(11, i)
                p = rib[j].lerp(rib[j + 1], sub)
                d = (rib[j + 1] - rib[j]).normalized()
                w = 0.62 * math.sin(math.pi * min(1, (i + sub) / 12 * 0.86 + 0.13)) + 0.08
                for sg in (-1, 1):
                    tip = p + side * sg * w * 0.88 + d * w * 0.55 + Vector((0, 0, -w * 0.42))
                    n = d * 0.05
                    s.add([p - n, p + n, tip + n * 0.25], [(0, 1, 2)], mat)
    return s.done(False)


def parasol(M):
    s = Shape("Parasol")
    s.tube([(0, 0, 0), (0.06, 0, 2.35)], 0.022, M["white"], 6)
    n = 8
    for k in range(n):
        a, b = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        mat = M["canvasA"] if k % 2 else M["canvasB"]
        rim = lambda t, r, z: (0.06 + r * math.cos(t), r * math.sin(t), z)  # noqa: E731
        s.add([(0.06, 0, 2.42), rim(a, 0.7, 2.27), rim(b, 0.7, 2.27), rim(a, 1.35, 1.92), rim(b, 1.35, 1.92), rim(a, 1.36, 1.8), rim(b, 1.36, 1.8)], [(0, 1, 2), (1, 3, 4, 2), (3, 5, 6, 4)], mat)
    return s.done(False)


def sunbed(M):
    s = Shape("Sunbed")
    for x in (-0.3, 0.3):
        s.box((x, 0.2, 0.3), (0.05, 1.3, 0.05), M["teak"])
        for y in (-0.35, 0.75):
            s.box((x, y, 0.15), (0.05, 0.05, 0.3), M["teak"])
    s.box((0, 0.2, 0.36), (0.6, 1.25, 0.07), M["canvasB"])
    s.box((0, -0.72, 0.6), (0.6, 0.75, 0.07), M["canvasB"], Matrix.Rotation(-0.75, 3, "X"))
    s.box((0, -0.86, 0.79), (0.44, 0.24, 0.07), M["canvasA"], Matrix.Rotation(-0.75, 3, "X"))
    return s.done()


def lifehut(M):
    """A lifeguard's lookout: a painted hut on stilts, with a ramp down to the sand."""
    s = Shape("LifeHut")
    for x in (-1.3, 1.3):
        for y in (-1.6, 1.2):
            s.box((x, y, 0.55), (0.16, 0.16, 2.3), M["teak"])
        s.tube([(x, -1.6, 0.1), (x, 1.2, 1.5)], 0.05, M["teak"], 5)
    s.box((0, -0.2, 1.7), (3.2, 3.6, 0.12), M["teak"])
    s.box((0, 0.5, 2.75), (2.4, 1.9, 2.0), M["hutblue"])
    s.box((0, -0.47, 2.95), (1.9, 0.06, 0.9), M["glass"])
    for x in (-1.22, 1.22):
        s.box((x, 0.5, 3.0), (0.05, 1.1, 0.7), M["glass"])
    s.box((0, 0.2, 3.85), (3.0, 3.0, 0.1), M["white"], Matrix.Rotation(0.09, 3, "X"))
    for x in (-1.55, 1.55):
        s.box((x, -1.9, 2.2), (0.06, 0.06, 1.0), M["white"])
        s.box((x, -1.2, 2.65), (0.06, 1.5, 0.06), M["white"])
        s.box((x, -1.2, 2.25), (0.06, 1.5, 0.06), M["white"])
    s.box((-0.6, -1.95, 2.65), (1.9, 0.06, 0.06), M["white"])
    for i in range(7):
        s.box((1.05, -2.2 - i * 0.34, 1.5 - i * 0.23), (0.95, 0.3, 0.06), M["teak"])
    s.tube([(1.5, 1.35, 3.8), (1.5, 1.35, 5.6)], 0.03, M["white"], 5)
    s.add([(1.5, 1.35, 5.55), (1.5, 1.35, 5.0), (0.6, 1.45, 5.1), (0.6, 1.3, 5.5)], [(0, 1, 2, 3), (3, 2, 1, 0)], M["canvasA"])
    return s.done()


def hay(M):
    s = Shape("HayBale")
    n = 26
    prof = [(0.0, -0.62), (0.3, -0.63), (0.62, -0.6), (0.7, -0.55), (0.71, -0.2), (0.69, 0.1), (0.71, 0.4), (0.7, 0.55), (0.62, 0.6), (0.3, 0.63), (0.0, 0.62)]
    vs, fs = [], []
    for r, x in prof:
        for k in range(n):
            a = 2 * math.pi * k / n
            q = r * (1 + random.uniform(-0.02, 0.02))
            vs.append((x, q * math.cos(a), 0.68 + q * math.sin(a) * (0.94 if math.sin(a) < 0 else 1)))
    for i in range(len(prof) - 1):
        for k in range(n):
            fs.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    s.add(vs, fs, M["hay"])
    for r in (0.2, 0.36, 0.52):
        for x in (-0.625, 0.625):
            s.tube([(x, r * math.cos(t), 0.68 + r * math.sin(t)) for t in (2 * math.pi * k / 16 for k in range(17))], 0.012, M["hay2"], 4, False)
    return s.done()


def container(M, name, mat):
    s = Shape(name)
    L, W, H = 6.06, 2.44, 2.59
    # Corrugated sides: a square wave along the wall.
    def wall(at, length, axis, sign):
        n = int(length / 0.28)
        prof = []
        for i in range(n):
            u = -length / 2 + i * length / n
            w = length / n
            prof += [(u, 0), (u + w * 0.3, 0), (u + w * 0.42, -0.045), (u + w * 0.88, -0.045)]
        prof.append((length / 2, 0))
        vs = []
        for u, d in prof:
            for z in (0.16, H - 0.1):
                p = (u, sign * (at + d), z) if axis == "x" else (sign * (at + d), u, z)
                vs.append(p)
        s.add(vs, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(prof) - 1)], mat)
    for sg in (-1, 1):
        wall(L / 2 - 0.03, W - 0.2, "y", sg) if sg > 0 else None
        wall(W / 2 - 0.03, L - 0.2, "x", sg)
        for e in (-1, 1):
            s.box((sg * (L / 2 - 0.08), e * (W / 2 - 0.08), H / 2), (0.16, 0.16, H), mat)
        s.box((0, sg * (W / 2 - 0.06), 0.08), (L, 0.12, 0.16), mat)
        s.box((0, sg * (W / 2 - 0.06), H - 0.05), (L, 0.12, 0.1), mat)
        s.box((sg * (L / 2 - 0.06), 0, 0.08), (0.12, W, 0.16), mat)
        s.box((sg * (L / 2 - 0.06), 0, H - 0.05), (0.12, W, 0.1), mat)
    s.box((0, 0, H - 0.07), (L - 0.1, W - 0.1, 0.05), mat)
    s.box((-L / 2 + 0.07, 0, H / 2), (0.06, W - 0.2, H - 0.2), mat)
    for y in (-0.85, -0.35, 0.35, 0.85):
        s.tube([(-L / 2 + 0.01, y, 0.15), (-L / 2 + 0.01, y, H - 0.12)], 0.025, M["steel"], 6)
        s.box((-L / 2 - 0.01, y + 0.12, 1.1), (0.04, 0.3, 0.05), M["steel"])
    return s.done()


def hull(s, L, B, D, draft, mat, stripe, inside, sheer=0.25, stern=0.75, fine=1.6):
    """A boat's hull from ribs: bow towards -y. Returns the deck edge."""
    n, secs, edge = 18, [], []
    for i in range(n + 1):
        t = i / n
        y = L * (0.5 - t)
        b = B / 2 * (1 - max(0, (t - 0.45) / 0.55) ** fine) * (stern + (1 - stern) * min(1, t / 0.4))
        b = max(b, 0.012)
        top = D - draft + sheer * (abs(t - 0.35) / 0.65) ** 2
        keel = -draft * (1 - max(0, (t - 0.72) / 0.28) ** 2 * 1.0)
        rib = []
        for k in range(13):
            a = -1 + k / 6
            u = abs(a)
            x = b * math.copysign(1 - (1 - u) ** 2.1, a)
            z = keel + (top - keel) * u ** 1.7
            rib.append((x, y, z))
        secs.append(rib)
        edge.append((b, y, top))
    s.loft(secs, mat)
    s.add(secs[0], [tuple(range(13))], mat)
    for sg in (-1, 1):
        s.tube([(sg * b, y, z) for b, y, z in edge], 0.045, stripe, 5)
    deck = [(sg * b * 0.97, y, z - 0.07) for b, y, z in edge for sg in (-1, 1)]
    s.add(deck, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(n)], inside)
    return edge


def sailboat(M):
    s = Shape("Sailboat")
    hull(s, 8.4, 2.7, 1.35, 0.42, M["gelcoat"], M["navy"], M["deck"])
    s.loft([[(-w, y, 0.85), (-w * 0.86, y, h), (w * 0.86, y, h), (w, y, 0.85)] for w, y, h in ((0.8, 1.2, 1.3), (0.85, 0.6, 1.42), (0.75, -0.8, 1.38), (0.5, -1.9, 1.1), (0.4, -2.1, 0.9))], M["gelcoat"], False)
    s.add([(-0.8, 1.2, 0.85), (-0.69, 1.2, 1.3), (0.69, 1.2, 1.3), (0.8, 1.2, 0.85)], [(0, 1, 2, 3)], M["glass"])
    for x in (-1, 1):
        s.box((x * 0.8, -0.1, 1.14), (0.04, 1.5, 0.17), M["glass"], Matrix.Rotation(x * -0.2, 3, "Y"))
        s.box((x * 0.85, 2.4, 1.0), (0.45, 2.1, 0.12), M["teak"])
    s.tube([(0, -0.9, 1.2), (0, -0.9, 11.2)], [0.075, 0.05], M["alu"], 8)
    s.tube([(0, -0.8, 2.1), (0, 2.9, 2.0)], 0.055, M["alu"], 7)
    s.tube([(0, -0.6, 2.24), (0, 1.0, 2.3), (0, 2.8, 2.16)], [0.17, 0.2, 0.1], M["navy"], 8)
    s.box((0, -0.9, 6.6), (1.5, 0.05, 0.05), M["alu"])
    for a, b in (((0, -0.9, 11.1), (0, -4.15, 1.2)), ((0, -0.9, 11.1), (0, 4.1, 1.1)), ((-0.75, -0.9, 6.6), (-1.25, -0.8, 1.0)), ((0.75, -0.9, 6.6), (1.25, -0.8, 1.0)), ((0, -0.9, 11), (-0.75, -0.9, 6.6)), ((0, -0.9, 11), (0.75, -0.9, 6.6))):
        s.tube([a, b], 0.012, M["steel"], 3, False)
    s.tube([(0, -4.0, 1.4), (0, -1.05, 9.8)], [0.07, 0.04], M["white"], 6)
    s.tube([(0.35 * math.cos(t), 2.9, 1.5 + 0.35 * math.sin(t)) for t in (2 * math.pi * k / 14 for k in range(15))], 0.02, M["steel"], 5, False)
    for x in (-1, 1):
        s.tube([(x * 1.0, -3.0, 1.0), (x * 1.0, -3.0, 1.6), (x * 0.3, -4.1, 1.75), (0, -4.2, 1.75)], 0.018, M["steel"], 5)
    return s.done()


def motorboat(M):
    s = Shape("Motorboat")
    hull(s, 6.4, 2.35, 1.2, 0.35, M["gelcoat"], M["red"], M["deck"], 0.3, 0.92, 2.2)
    s.loft([[(-1.0, y, 0.82), (-0.85, y, h), (0.85, y, h), (1.0, y, 0.82)] for y, h in ((-0.4, 1.0), (-1.4, 1.02), (-2.2, 0.98))], M["gelcoat"], False)
    s.loft([[(-0.95, 0.25, 0.95), (-0.9, -0.45, 0.95), (0, -0.75, 0.97), (0.9, -0.45, 0.95), (0.95, 0.25, 0.95)], [(-0.85, 0.35, 1.45), (-0.78, -0.1, 1.48), (0, -0.3, 1.5), (0.78, -0.1, 1.48), (0.85, 0.35, 1.45)]], M["glass"])
    for x in (-0.45, 0.45):
        s.box((x, 0.6, 0.95), (0.5, 0.5, 0.35), M["cream"])
        s.box((x, 0.88, 1.25), (0.5, 0.12, 0.5), M["cream"])
    s.box((0, 2.2, 0.98), (1.7, 0.6, 0.4), M["cream"])
    s.box((0, 3.25, 1.05), (0.42, 0.55, 0.62), M["black"])
    s.box((0, 3.3, 0.35), (0.14, 0.25, 1.1), M["black"])
    return s.done()


def barn(M):
    s = Shape("Barn")
    W, L, H, R = 9, 13, 4.2, 7.6
    n = 5
    gable = [(-W / 2, 0), (-W / 2, H), (-W * 0.32, H + 2.1), (0, R), (W * 0.32, H + 2.1), (W / 2, H), (W / 2, 0)]
    for y in (-L / 2, L / 2):
        s.add([(x, y, z) for x, z in gable], [tuple(range(7))], M["barnred"])
        for x, z in ((-W / 2, H), (W / 2, H)):
            s.box((x, y, H / 2), (0.22, 0.22, H), M["white"])
    for x in (-W / 2, W / 2):
        s.add([(x, -L / 2, 0), (x, L / 2, 0), (x, L / 2, H), (x, -L / 2, H)], [(0, 1, 2, 3)], M["barnred"])
        for k in range(26):
            s.box((x * 1.004, -L / 2 + 0.25 + k * 0.5, H / 2), (0.05, 0.05, H), M["barnred"])
    o = 0.45
    roof = [(-W / 2 - o, H - 0.35), (-W * 0.32, H + 2.18), (0, R + 0.1), (W * 0.32, H + 2.18), (W / 2 + o, H - 0.35)]
    for a, b in zip(roof, roof[1:]):
        d = Vector((b[0] - a[0], 0, b[1] - a[1]))
        c = Vector(((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2))
        s.box(c, (d.length + 0.08, L + 1.0, 0.12), M["tin"], Matrix.Rotation(-math.atan2(d.z, d.x), 3, "Y"))
        for k in range(n * 4):
            s.box(c + Vector((0, -L / 2 - 0.3 + k * (L + 0.6) / (n * 4 - 1), 0)) + Vector((-d.z, 0, d.x)).normalized() * 0.07, (d.length, 0.05, 0.06), M["tin"], Matrix.Rotation(-math.atan2(d.z, d.x), 3, "Y"))
    y = -L / 2 - 0.06
    s.box((0, y, 1.7), (3.6, 0.1, 3.4), M["barndoor"])
    for x in (-1.8, 0, 1.8):
        s.box((x, y - 0.05, 1.7), (0.16, 0.08, 3.4), M["white"])
    for z in (0.1, 3.4):
        s.box((0, y - 0.05, z), (3.7, 0.08, 0.16), M["white"])
    for sg in (-1, 1):
        for q in (-1, 1):
            s.box((sg * 0.9, y - 0.05, 1.75), (0.13, 0.06, 3.6), M["white"], Matrix.Rotation(q * 0.49, 3, "Y"))
    s.box((0, y, 5.4), (1.3, 0.1, 1.3), M["barndoor"])
    s.box((0, y - 0.03, 6.1), (1.6, 0.1, 0.14), M["white"])
    # A grain silo beside it.
    s.lathe([(1.9, 0), (1.9, 8.2), (1.7, 8.9), (1.0, 9.6), (0.15, 9.9), (0.0, 9.9)], M["tin"], 24, (7.4, 2.5, 0))
    for z in range(1, 8):
        s.lathe([(1.93, z - 0.04), (1.96, z), (1.93, z + 0.04)], M["tin"], 24, (7.4, 2.5, 0))
    return s.done()


def lighthouse(M):
    s = Shape("Lighthouse")
    s.lathe([(4.4, -1.5), (4.4, 0.5), (4.1, 0.7), (3.1, 0.75)], M["stone"], 28, smooth=False)
    band = [0.75, 4.4, 8.0, 11.6, 15.2]
    rad = lambda z: 2.75 - 0.95 * (z / 15.2) ** 0.8  # noqa: E731
    for i, (a, b) in enumerate(zip(band, band[1:])):
        s.lathe([(rad(a + (b - a) * k / 4), a + (b - a) * k / 4) for k in range(5)], M["white"] if i % 2 == 0 else M["lightred"], 28)
    s.lathe([(1.8, 15.2), (2.5, 15.6), (2.6, 15.65), (2.6, 15.85), (1.3, 15.9)], M["white"], 28, smooth=False)
    for k in range(20):
        a = 2 * math.pi * k / 20
        s.tube([(2.5 * math.cos(a), 2.5 * math.sin(a), 15.8), (2.5 * math.cos(a), 2.5 * math.sin(a), 16.85)], 0.025, M["black"], 4, False)
    for z in (16.35, 16.85):
        s.tube([(2.5 * math.cos(t), 2.5 * math.sin(t), z) for t in (2 * math.pi * k / 28 for k in range(29))], 0.03, M["black"], 4, False)
    s.lathe([(1.35, 15.85), (1.35, 16.6)], M["black"], 12, smooth=False)
    s.lathe([(1.3, 16.6), (1.3, 18.5)], M["glass"], 12, smooth=False)
    s.lathe([(1.65, 18.5), (1.55, 18.7), (0.9, 19.5), (0.2, 19.95), (0.2, 20.2), (0.32, 20.4), (0.0, 20.6)], M["lightred"], 20)
    for z, a in ((3.0, 0.3), (7.0, 2.2), (10.5, 4.0), (13.4, 0.8)):
        r = rad(z)
        s.box((r * math.sin(a), -r * math.cos(a), z), (0.55, 0.25, 0.95), M["glass"], Matrix.Rotation(a, 3, "Z"))
        s.box((r * math.sin(a), -r * math.cos(a), z - 0.55), (0.75, 0.34, 0.12), M["white"], Matrix.Rotation(a, 3, "Z"))
    s.box((0, -2.72, 1.85), (1.1, 0.3, 2.2), M["barndoor"])
    s.box((0, -2.8, 3.0), (1.5, 0.5, 0.16), M["white"])
    # The keeper's cottage.
    s.box((6.6, 0.6, 1.35), (5.4, 4.6, 3.0), M["white"])
    for sg in (-1, 1):
        s.box((6.6, 0.6 + sg * 1.35, 3.55), (6.0, 3.3, 0.14), M["slate"], Matrix.Rotation(-sg * 0.6, 3, "X"))
    for x in (3.95, 9.25):
        s.add([(x, -1.7, 2.8), (x, 2.9, 2.8), (x, 0.6, 4.4)], [(0, 1, 2)], M["white"])
    s.box((6.2, -1.72, 1.05), (1.0, 0.1, 2.1), M["barndoor"])
    for x in (4.8, 7.9):
        s.box((x, -1.72, 1.5), (0.95, 0.1, 1.05), M["glass"])
        s.box((x, -1.75, 0.92), (1.15, 0.2, 0.1), M["slate"])
    s.box((8.3, 0.6, 4.6), (0.7, 0.7, 1.5), M["stone"])
    return s.done()


def scan(name, src, budget, scale, tint=None, grey=0.0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, src, f"{src}.gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    mesh = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        o.select_set(True)
    for o in new:
        if o not in mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.objects.active = mesh[0]
    if len(mesh) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Scans arrive with split vertices, which stop the decimator; weld first, and go again if one pass falls short.
    w = o.modifiers.new("w", "WELD")
    w.merge_threshold = 0.0005
    bpy.ops.object.modifier_apply(modifier=w.name)
    for _ in range(4):
        n = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if n <= budget * 1.1:
            break
        m = o.modifiers.new("d", "DECIMATE")
        m.ratio = budget / n
        bpy.ops.object.modifier_apply(modifier=m.name)
    pts = [Vector(v.co) for v in o.data.vertices]
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    o.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    for slot in o.material_slots:
        for nd in slot.material.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image:
                if max(nd.image.size) > 512:
                    nd.image.scale(512, 512)
                if grey and nd.image.colorspace_settings.name == "sRGB":
                    import numpy as np
                    a = np.empty(len(nd.image.pixels), np.float32)
                    nd.image.pixels.foreach_get(a)
                    a = a.reshape(-1, 4)
                    l = (a[:, :3] @ np.array([0.3, 0.6, 0.1], np.float32))[:, None]
                    a[:, :3] = np.clip((a[:, :3] * (1 - grey) + l * grey) * (tint or 1), 0, 1)
                    nd.image.pixels.foreach_set(a.ravel())
                    nd.image.pack()
    o.name = name + "_mesh"
    return o


def main():
    reset()
    M = {
        "palmbark": flat("PalmBarkGrey", (0.24, 0.18, 0.12), 0.95),
        "frond": flat("Frond", (0.075, 0.16, 0.03), 0.6),
        "frond2": flat("FrondDry", (0.17, 0.2, 0.05), 0.7),
        "white": flat("White", (0.78, 0.77, 0.73), 0.55),
        "canvasA": flat("CanvasA", (0.62, 0.09, 0.06), 0.85),
        "canvasB": flat("CanvasB", (0.82, 0.79, 0.7), 0.85),
        "teak": flat("Teak", (0.3, 0.19, 0.1), 0.75),
        "hutblue": flat("HutBlue", (0.2, 0.42, 0.5), 0.7),
        "glass": flat("Pane", (0.02, 0.035, 0.045), 0.08, 0.4),
        "hay": flat("Hay", (0.52, 0.38, 0.14), 1.0),
        "hay2": flat("HayDark", (0.3, 0.2, 0.07), 1.0),
        "cred": flat("ContainerRed", (0.36, 0.06, 0.035), 0.6, 0.15),
        "cblue": flat("ContainerBlue", (0.03, 0.1, 0.24), 0.6, 0.15),
        "cgreen": flat("ContainerGreen", (0.05, 0.17, 0.1), 0.6, 0.15),
        "steel": flat("Steel", (0.45, 0.46, 0.47), 0.4, 0.8),
        "alu": flat("Alu", (0.62, 0.63, 0.64), 0.35, 0.8),
        "gelcoat": flat("Gelcoat", (0.8, 0.8, 0.77), 0.18),
        "navy": flat("Navy", (0.015, 0.03, 0.1), 0.5),
        "red": flat("BoatRed", (0.42, 0.03, 0.03), 0.35),
        "deck": flat("Deck", (0.5, 0.42, 0.3), 0.7),
        "cream": flat("Cream", (0.62, 0.55, 0.42), 0.7),
        "black": flat("Black", (0.02, 0.02, 0.022), 0.4),
        "barnred": flat("BarnRed", (0.3, 0.045, 0.03), 0.85),
        "barndoor": flat("BarnDoor", (0.17, 0.035, 0.025), 0.85),
        "tin": flat("Tin", (0.36, 0.37, 0.38), 0.45, 0.6),
        "stone": flat("StoneGrey", (0.32, 0.31, 0.29), 0.9),
        "lightred": flat("LightRed", (0.45, 0.04, 0.03), 0.5),
        "slate": flat("Slate", (0.08, 0.09, 0.1), 0.7),
    }
    made = {
        "Palm": palm(M), "Parasol": parasol(M), "Sunbed": sunbed(M), "LifeHut": lifehut(M), "HayBale": hay(M),
        "ContainerRed": container(M, "ContainerRed", M["cred"]), "ContainerBlue": container(M, "ContainerBlue", M["cblue"]), "ContainerGreen": container(M, "ContainerGreen", M["cgreen"]),
        "Sailboat": sailboat(M), "Motorboat": motorboat(M), "Barn": barn(M), "Lighthouse": lighthouse(M),
        "BoulderA": scan("BoulderA", "boulder_01", 700, 1.0, 1.1, 0.7), "BoulderB": scan("BoulderB", "namaqualand_boulder_05", 700, 1.5, 0.8, 0.6),
        "Buoy": scan("Buoy", "ocean_buoy", 2500, 1.2),
    }
    source = {"BoulderA": "boulder_01", "BoulderB": "namaqualand_boulder_05", "Buoy": "ocean_buoy"}
    info = {}
    for name, o in made.items():
        root = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(root)
        o.parent = root
        pts = [Vector(c) for c in o.bound_box]
        d = [max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3)]
        info[name] = {"w": round(d[0], 2), "h": round(max(p[2] for p in pts), 2), "d": round(d[1], 2), "wall": False, "tris": sum(len(p.vertices) - 2 for p in o.data.polygons), **({"source": source[name]} if name in source else {})}
    del info["Palm"]
    json.dump(info, open(INFO, "w"), indent=1)
    print("WILD", json.dumps(info))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=80, export_yup=True)


if __name__ == "__main__":
    main()

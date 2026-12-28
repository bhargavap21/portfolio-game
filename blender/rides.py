"""Vehicles made here, beside the six downloaded cars: an SUV, a pickup, a delivery van, a box truck, a city bus,
a motorcycle, a scooter and a bicycle. All fictional and unbadged. Written to public/models/rides.glb.

  blender -b --python-exit-code 1 -P blender/rides.py     (or the bpy wheel)
  npx gltf-transform meshopt public/models/rides.glb public/models/rides.glb

Same conventions as blender/cars.py, so the game treats them alike: `car_<id>` holds the body and four wheel
nodes with their origins at the hubs, the paint is `Paint_<id>`, lamps are `Headlight` and `Brakelight`.
Two-wheelers are `ride_<id>`: body, a `_Steer` node whose own up axis is the steering axis, with the front
wheel inside it, the rear wheel, and the bicycle's cranks.

Coordinates below are (x, f, z): x to the driver's left, f forwards, z up. Blender's front is -y.
"""
import math
import os
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import flat, reset  # noqa: E402
from wild import Shape  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models", "rides.glb")
M = {}


def P(x, f, z):
    return Vector((x, -f, z))


# ---------- Pieces ----------

def obj_of(name, bm, mats):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def apply(o, kind, **kw):
    m = o.modifiers.new(kind, kind)
    for k, v in kw.items():
        setattr(m, k, v)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=m.name)


def prism(name, poly, half, mat):
    """A side outline (f, z) pulled out to a width; `half` is a number or a function of (f, z)."""
    h = half if callable(half) else (lambda f, z: half)
    bm = bmesh.new()
    a = [bm.verts.new(P(h(f, z), f, z)) for f, z in poly]
    b = [bm.verts.new(P(-h(f, z), f, z)) for f, z in poly]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    n = len(poly)
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_of(name, bm, [mat])


def shaped(name, poly, half, mat, zs, fs, bevel=0.05, seg=3):
    """A prism cut into bands so its sides can bulge and its corners taper, then its edges rounded."""
    o = prism(name, poly, 1.0, mat)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for z in zs:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1))
    for f in fs:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, -f, 0), plane_no=(0, 1, 0))
    for v in bm.verts:
        v.co.x = math.copysign(half(-v.co.y, v.co.z), v.co.x)
    bm.to_mesh(o.data)
    bm.free()
    if bevel:
        apply(o, "BEVEL", width=bevel, segments=seg, limit_method="ANGLE", angle_limit=math.radians(38))
    return o


def cut(o, cutters, keep=False):
    """Take shapes out of a body; the cut faces wear the cutter's own material."""
    for c in cutters:
        for m in c.data.materials:
            if m.name not in [s.name for s in o.data.materials]:
                o.data.materials.append(m)
        # The solver now and then drops the body when a cutter's edge runs along one of its own; nudge and retry.
        before = o.data.copy()
        size = sum(f.area for f in before.polygons)
        for attempt in range(6):
            apply(o, "BOOLEAN", operation="DIFFERENCE", object=c, solver="EXACT" if attempt < 4 else "MANIFOLD", material_mode="TRANSFER")
            if sum(f.area for f in o.data.polygons) > size * 0.6:
                break
            o.data = before.copy()
            c.data.transform(Matrix.Translation((0.004, 0.003 * (attempt + 1), 0.0023 * (attempt + 1))) @ Matrix.Rotation(0.011 * (attempt + 1), 4, "X"))
        else:
            raise SystemExit(f"boolean failed on {o.name}")
        if not keep:
            bpy.data.objects.remove(c, do_unlink=True)


def cylinder(name, x0, x1, f, z, r, mat, n=40):
    s = Shape(name)
    s.tube([P(x0, f, z), P(x1, f, z)], r, mat, n)
    return s.done()


def ring(cx, cf, cz, hw, hh, e=2.6, n=20):
    """A rounded cross-section standing across the bike: superellipse in (x, z)."""
    out = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        out.append(P(cx + hw * math.copysign(abs(c) ** (2 / e), c), cf, cz + hh * math.copysign(abs(s) ** (2 / e), s)))
    return out


def blob(s, secs, mat, e=2.6, n=20):
    """Loft of rounded sections (f, z, half width, half height), closed at both ends."""
    rings = [ring(0, f, z, w, h, e, n) for f, z, w, h in secs]
    vs = [v for r in rings for v in r]
    fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rings) - 1) for k in range(n)]
    fs += [tuple(range(n - 1, -1, -1)), tuple((len(rings) - 1) * n + k for k in range(n))]
    s.add(vs, fs, mat, True)


def band(s, f, z, r, a0, a1, w, mat, t=0.012, lip=0.03, n=18):
    """A mudguard: a strip of an arc round a wheel, angles in degrees from straight ahead, up is 90."""
    prof = [(-w, -lip), (-w * 0.94, 0), (0, 0.012), (w * 0.94, 0), (w, -lip)]
    prof = prof + [(x * 0.96, d - t) for x, d in reversed(prof)]
    m = len(prof)
    vs = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        for x, d in prof:
            vs.append(P(x, f + (r + d) * math.cos(a), z + (r + d) * math.sin(a)))
    fs = [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for i in range(n) for k in range(m)]
    fs += [tuple(range(m)), tuple(n * m + k for k in range(m))]
    s.add(vs, fs, mat, True)


def lathe_x(s, prof, mat, n=36, smooth=True):
    """Spin (radius, x) pairs round the wheel's axle, at the origin."""
    vs = [Vector((x, r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n))) for r, x in prof for k in range(n)]
    fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)]
    s.add(vs, fs, mat, smooth)


def car_wheel(name, r, w, style, side):
    """Tyre and rim at the origin; `side` is the way its face looks (+1 towards +x)."""
    s = Shape(name)
    h = w / 2
    ri = r * 0.66
    tyre = [(ri, -h * 0.82), (ri + 0.02, -h * 0.98), (r * 0.9, -h), (r * 0.975, -h * 0.86), (r, -h * 0.6), (r, h * 0.6), (r * 0.975, h * 0.86), (r * 0.9, h), (ri + 0.02, h * 0.98), (ri, h * 0.82)]
    lathe_x(s, tyre, M["tyre"])
    for x in (-0.45, 0, 0.45):  # grooves in the tread
        lathe_x(s, [(r + 0.0008, h * (x - 0.05)), (r + 0.0008, h * (x + 0.05))], M["black"])
    face = side * h * 0.62
    lathe_x(s, [(ri, -h * 0.84), (ri * 0.95, -h * 0.7), (ri * 0.93, 0), (ri * 0.95, h * 0.7), (ri, h * 0.84)], M["rim"])
    lathe_x(s, [(ri * 0.93, face - side * 0.05), (0.03, face - side * 0.07)], M["black"])
    if style == "steel":  # a truck's pressed wheel: dished disc, hand holes, nuts
        lathe_x(s, [(ri * 0.96, face + side * 0.01), (ri * 0.82, face), (ri * 0.62, face - side * 0.05), (ri * 0.42, face - side * 0.05), (ri * 0.36, face + side * 0.03), (0.0, face + side * 0.04)], M["steelrim"])
        for k in range(8):
            a = 2 * math.pi * k / 8
            s.tube([(face - side * 0.03, ri * 0.72 * math.cos(a), ri * 0.72 * math.sin(a)), (face - side * 0.012, ri * 0.72 * math.cos(a), ri * 0.72 * math.sin(a))], ri * 0.1, M["black"], 10)
            s.tube([(face - side * 0.05, ri * 0.5 * math.cos(a + 0.4), ri * 0.5 * math.sin(a + 0.4)), (face - side * 0.02, ri * 0.5 * math.cos(a + 0.4), ri * 0.5 * math.sin(a + 0.4))], 0.018, M["rim"], 6)
    else:
        n = {"five": 5, "ten": 10}[style]
        for k in range(n):
            a = 2 * math.pi * k / n
            wd = 0.5 if n == 5 else 0.24
            rad = lambda q, da: (q * ri * math.cos(a + da), q * ri * math.sin(a + da))  # noqa: E731
            q0, q1 = 0.16, 0.95
            v = []
            for q, d, dep in ((q0, wd * 0.9, 0.0), (q1, wd * 0.42, 0.012)):
                for da in (-d, d):
                    y, z = rad(q, da * (0.5 if q > 0.5 else 1))
                    v += [(face + side * dep, y, z), (face + side * (dep - 0.03), y, z)]
            s.add(v, [(0, 2, 6, 4), (0, 4, 5, 1), (2, 3, 7, 6), (1, 5, 7, 3), (4, 6, 7, 5)], M["rim"])
        lathe_x(s, [(ri * 0.24, face - side * 0.03), (ri * 0.24, face + side * 0.004), (ri * 0.17, face + side * 0.014), (0.0, face + side * 0.014)], M["rim"], 20)
        lathe_x(s, [(ri * 0.97, face + side * 0.012), (ri * 0.9, face + side * 0.012), (ri * 0.9, face - side * 0.03)], M["rim"])
        lathe_x(s, [(ri * 0.7, face - side * 0.045), (0.05, face - side * 0.045)], M["disc"], 28)
    return s.done()


# ---------- Cars, vans, trucks ----------

def at_height(poly, z, front):
    """Where an outline's front (or back) edge is at a height."""
    fs = []
    for (f0, z0), (f1, z1) in zip(poly, poly[1:] + poly[:1]):
        if min(z0, z1) <= z <= max(z0, z1) and z0 != z1:
            fs.append(f0 + (f1 - f0) * (z - z0) / (z1 - z0))
    return max(fs) if front else min(fs)


def cabin(name, poly, lo, hi, side_windows, paint, screen=None, rear=None, bevel=0.05, wall=0.05):
    """A hollow greenhouse: walls leaning in from `lo` (z, half width) to `hi`, with real window openings."""
    def half(f, z):
        t = min(1, max(0, (z - lo[0]) / (hi[0] - lo[0])))
        return lo[1] + (hi[1] - lo[1]) * t ** 1.25
    zs = [lo[0] + (hi[0] - lo[0]) * k / 4 for k in range(1, 4)]
    o = shaped(name, poly, half, paint, zs, [], bevel)
    apply(o, "SOLIDIFY", thickness=wall, offset=-1)
    cutters, panes = [], Shape(name + "_glass")
    glass = M["glass"]
    for w in side_windows:
        cutters.append(prism("c", w, 3, M["seal"]))
        for sg in (-1, 1):
            # A strip per band of height, so the pane follows the wall's lean.
            cz = sum(z for _, z in w) / len(w)
            cf = sum(f for f, _ in w) / len(w)
            ring_ = [P(sg * (half(f, z) - 0.02), f, z) for f, z in w]
            panes.add([P(sg * (half(cf, cz) - 0.018), cf, cz)] + ring_, [(0, i + 1, (i + 1) % len(w) + 1) for i in range(len(w))], glass)
    for spec, front in ((screen, True), (rear, False)):
        if not spec:
            continue
        z0, z1, w0, w1 = spec
        deep = 0.7
        n = 5
        rows = []
        for i in range(n + 1):
            z = z0 + (z1 - z0) * i / n
            rows.append((z, w0 + (w1 - w0) * i / n, at_height(poly, z, front)))
        bm = bmesh.new()
        sg = 1 if front else -1
        fv, bv = [], []
        for z, w, f in rows:
            fv.append([bm.verts.new(P(x, f + sg * 0.3, z)) for x in (-w, w)])
            bv.append([bm.verts.new(P(x, f - sg * deep * 0.35, z)) for x in (-w, w)])
        for i in range(n):
            for A in (fv, bv):
                bm.faces.new((A[i][0], A[i][1], A[i + 1][1], A[i + 1][0]))
            for e in (0, 1):
                bm.faces.new((fv[i][e], bv[i][e], bv[i + 1][e], fv[i + 1][e]))
        bm.faces.new((fv[0][0], fv[0][1], bv[0][1], bv[0][0]))
        bm.faces.new((fv[n][0], fv[n][1], bv[n][1], bv[n][0]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        cutters.append(obj_of("c", bm, [M["seal"]]))
        vs = []
        for z, w, f in rows:
            for k in range(5):
                x = -w + 2 * w * k / 4
                vs.append(P(x, f - sg * 0.022, z))
        panes.add(vs, [(i * 5 + k, i * 5 + k + 1, (i + 1) * 5 + k + 1, (i + 1) * 5 + k) for i in range(n) for k in range(4)], glass, True)
    cut(o, cutters)
    return o, panes.done(False), half


def arches(o, wheels, r, W, gap=0.07, depth=0.34):
    cut(o, [cylinder("c", sg * (W / 2 - depth), sg * (W / 2 + 0.4), f, z, r + gap, M["under"]) for f, z in wheels for sg in (-1, 1)])


def seat(s, x, f, z, w=0.5):
    s.box(P(x, f, z), (w, 0.5, 0.14), M["fabric"])
    s.box(P(x, f - 0.27, z + 0.34), (w * 0.96, 0.13, 0.66), M["fabric"], Matrix.Rotation(-0.2, 3, "X"))
    s.box(P(x, f - 0.36, z + 0.76), (w * 0.5, 0.09, 0.17), M["fabric"], Matrix.Rotation(-0.2, 3, "X"))


def steering(s, x, f, z, r=0.18, tilt=0.45):
    c = P(x, f, z)
    pts = []
    for k in range(21):
        a = 2 * math.pi * k / 20
        pts.append(c + Matrix.Rotation(tilt, 3, "X") @ Vector((r * math.cos(a), 0, r * math.sin(a))))
    s.tube(pts, 0.014, M["black"], 6, False)
    s.box(c, (r * 1.8, 0.02, 0.05), M["black"], Matrix.Rotation(tilt, 3, "X"))
    s.tube([c, P(x, f + 0.4, z - 0.25)], 0.025, M["black"], 6)


def join(name, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    return o


def rig_car(cid, parts, wheels, r, tw, style, track):
    body = join(f"{cid}_Body", parts)
    root = bpy.data.objects.new(f"car_{cid}", None)
    bpy.context.scene.collection.objects.link(root)
    body.parent = root
    for key, (f, z) in zip(("F", "R"), wheels):
        for sd, sg in (("L", 1), ("R", -1)):
            w = car_wheel(f"{cid}_Wheel_{key}{sd}", r, tw, style, sg)
            w.name = f"{cid}_Wheel_{key}{sd}"
            w.parent = root
            w.location = P(sg * track, f, z)
    tris = sum(len(p.vertices) - 2 for o in root.children for p in o.data.polygons)
    print("RIDE", cid, tris)


def fascia(s, W, f, z, lamp_w=0.36, lamp_h=0.16, grille=(0.9, 0.2), rear=None, tail=(0.12, 0.34), tz=None):
    """Lamps, grille and plates: front at f, back at `rear`."""
    for sg in (-1, 1):
        x = sg * (W / 2 - lamp_w / 2 - 0.1)
        s.box(P(x, f - 0.03, z), (lamp_w + 0.04, 0.12, lamp_h + 0.04), M["black"])
        s.box(P(x, f - 0.008, z), (lamp_w, 0.1, lamp_h), M["head"])
        s.box(P(x, f + 0.043, z + lamp_h / 2 - 0.012), (lamp_w, 0.004, 0.016), M["chrome"])
        if rear is not None:
            xr = sg * (W / 2 - tail[0] / 2 - 0.06)
            s.box(P(xr, rear + 0.02, tz or z), (tail[0] + 0.03, 0.1, tail[1] + 0.03), M["black"])
            s.box(P(xr, rear + 0.008, tz or z), (tail[0], 0.1, tail[1]), M["brake"])
            s.box(P(xr, rear - 0.044, (tz or z) - tail[1] * 0.28), (tail[0] * 0.98, 0.004, tail[1] * 0.22), M["white"])
    gw, gh = grille
    if gw:
        s.box(P(0, f - 0.03, z - 0.01), (gw, 0.12, gh), M["black"])
        for k in range(4):
            s.box(P(0, f + 0.034, z - 0.01 - gh / 2 + (k + 0.5) * gh / 4), (gw * 0.97, 0.014, gh * 0.07), M["chrome"])


def mirrors(s, x, f, z, mat, h=0.16, w=0.2):
    for sg in (-1, 1):
        s.tube([P(sg * (x - 0.05), f, z - 0.03), P(sg * (x + 0.1), f - 0.02, z)], 0.018, M["black"], 6)
        s.box(P(sg * (x + 0.16), f - 0.03, z + 0.03), (w * 0.8, 0.1, h), mat)
        s.box(P(sg * (x + 0.16), f - 0.083, z + 0.03), (w * 0.68, 0.006, h * 0.82), M["mirror"])


def seams(s, half, lines, handles=()):
    """Door gaps as dark hairlines down the body side, and handles."""
    for pts in lines:
        for (f0, z0), (f1, z1) in zip(pts, pts[1:]):
            d = Vector((0, -(f1 - f0), z1 - z0))
            n = Vector((0, d.z, -d.y)).normalized() * 0.005
            for sg in (-1, 1):
                a, b = P(sg * (half(f0, z0) + 0.002), f0, z0), P(sg * (half(f1, z1) + 0.002), f1, z1)
                s.add([a - n, a + n, b + n, b - n], [(0, 1, 2, 3)], M["black"])
    for f, z in handles:
        for sg in (-1, 1):
            s.box(P(sg * (half(f, z) + 0.012), f, z), (0.03, 0.17, 0.03), M["black"])


def side(W, zmid, reach, f0, f1, tuck=0.09, belly=0.05):
    """Half width of a body side: fullest at `zmid`, tucked in above, below and towards both ends."""
    def half(f, z):
        t = (z - zmid) / reach
        e = max(0, (f - (f1 - 0.55)) / 0.55, ((f0 + 0.4) - f) / 0.4)
        return W / 2 * (1 - belly * min(1.4, t * t)) - tuck * min(1, e) ** 2
    return half


def suv():
    paint = flat("Paint_moraine", (0.1, 0.16, 0.2), 0.3, 0.4)
    W, r = 1.9, 0.37
    wheels = [(1.42, r), (-1.38, r)]
    half = side(W, 0.78, 0.45, -2.33, 2.34)
    low = [(-2.24, 0.34), (-2.33, 0.5), (-2.34, 0.8), (-2.27, 1.05), (0.98, 1.09), (1.5, 1.07), (2.0, 1.0), (2.24, 0.9), (2.33, 0.72), (2.34, 0.5), (2.26, 0.34)]
    o = shaped("b", low, half, paint, [0.5, 0.66, 0.82, 0.95], [-2.1, -1.9, 1.75, 1.95, 2.15], 0.045)
    arches(o, wheels, r, W)
    cab = [(-2.26, 1.02), (-2.12, 1.42), (-1.98, 1.68), (-1.7, 1.77), (-0.8, 1.8), (0.0, 1.78), (0.32, 1.7), (1.16, 1.05)]
    win = [[(0.92, 1.12), (0.3, 1.62), (-0.36, 1.68), (-0.36, 1.12)], [(-0.46, 1.12), (-0.46, 1.68), (-1.28, 1.66), (-1.28, 1.12)], [(-1.4, 1.14), (-1.4, 1.65), (-1.76, 1.62), (-1.98, 1.36), (-2.04, 1.14)]]
    c, g, ch = cabin("cab", cab, (1.02, 0.9), (1.8, 0.7), win, paint, (1.13, 1.68, 0.78, 0.62), (1.2, 1.62, 0.7, 0.58))
    s = Shape("d")
    fascia(s, W, 2.3, 0.82, 0.38, 0.15, (0.95, 0.2), -2.3, (0.14, 0.36), 0.9)
    for f, sg in ((2.31, 1), (-2.31, -1)):
        s.box(P(0, f, 0.45), (W * 0.9, 0.14, 0.22), M["plastic"])
        s.box(P(0, f + sg * 0.05, 0.4), (W * 0.5, 0.08, 0.1), M["alu"])
    s.box(P(0, -2.36, 0.78), (0.5, 0.02, 0.12), M["plate"])
    s.box(P(0, 2.385, 0.52), (0.5, 0.02, 0.12), M["plate"])
    for f, z in wheels:  # plastic round the arches, and sills between them
        for sg in (-1, 1):
            pts = [P(sg * (half(f, 0.6) + 0.004), f + (r + 0.09) * math.cos(a), z + (r + 0.09) * math.sin(a)) for a in (math.pi * k / 14 for k in range(15))]
            s.tube(pts, 0.03, M["plastic"], 6)
    for sg in (-1, 1):
        s.box(P(sg * 0.9, 0.02, 0.38), (0.1, 1.9, 0.13), M["plastic"])
        s.tube([P(sg * 0.64, 0.05, 1.83), P(sg * 0.64, -0.1, 1.87), P(sg * 0.64, -1.6, 1.87), P(sg * 0.64, -1.75, 1.82)], 0.017, M["alu"], 7)
    seams(s, half, [[(0.95, 1.07), (0.98, 0.5)], [(-0.41, 1.06), (-0.41, 0.46)], [(-1.34, 1.05), (-1.22, 0.86)], [(0.98, 0.46), (-0.8, 0.46)]], [(-0.2, 0.96), (-1.16, 0.96)])
    mirrors(s, 0.9, 0.86, 1.14, paint)
    s.box(P(0, 0.1, 0.5), (1.6, 3.6, 0.05), M["fabric"])
    s.box(P(0, 0.86, 0.95), (1.55, 0.4, 0.26), M["plastic"])
    for x in (-0.4, 0.4):
        seat(s, x, 0.05, 0.72)
        seat(s, x, -0.95, 0.74, 0.62)
    steering(s, 0.4, 0.5, 1.06)
    rig_car("moraine", [o, c, g, s.done()], wheels, r, 0.24, "five", 0.8)


def pickup():
    paint = flat("Paint_stockman", (0.4, 0.05, 0.03), 0.35, 0.3)
    W, r = 1.92, 0.39
    wheels = [(1.72, r), (-1.62, r)]
    half = side(W, 0.82, 0.45, -2.7, 2.6, 0.06, 0.035)
    low = [(-2.66, 0.44), (-2.7, 0.6), (-2.7, 1.12), (-0.72, 1.12), (-0.7, 1.1), (1.1, 1.1), (1.7, 1.09), (2.36, 1.04), (2.54, 0.94), (2.6, 0.74), (2.6, 0.5), (2.5, 0.42)]
    o = shaped("b", low, half, paint, [0.55, 0.7, 0.86, 1.0], [-2.5, 2.1, 2.3, 2.45], 0.035)
    bed = prism("c", [(-2.62, 0.68), (-2.62, 1.6), (-0.8, 1.6), (-0.8, 0.68)], 0.84, M["liner"])
    cut(o, [bed])
    arches(o, wheels, r, W, 0.08, 0.3)
    cab = [(-0.76, 1.04), (-0.72, 1.5), (-0.62, 1.78), (-0.4, 1.83), (0.3, 1.83), (0.52, 1.76), (1.16, 1.06)]
    win = [[(0.94, 1.15), (0.48, 1.66), (-0.42, 1.7), (-0.5, 1.15)]]
    c, g, ch = cabin("cab", cab, (1.04, 0.9), (1.83, 0.72), win, paint, (1.15, 1.72, 0.79, 0.66), (1.2, 1.66, 0.7, 0.62))
    s = Shape("d")
    fascia(s, W, 2.55, 0.86, 0.3, 0.2, (1.1, 0.24), -2.67, (0.11, 0.34), 0.9)
    s.box(P(0, 2.62, 0.55), (W * 0.98, 0.16, 0.2), M["chrome"])
    s.box(P(0, -2.76, 0.56), (W * 0.94, 0.18, 0.16), M["chrome"])
    s.box(P(0, -2.862, 0.56), (0.5, 0.01, 0.12), M["plate"])
    s.box(P(0, -2.712, 0.9), (1.3, 0.012, 0.3), M["under"])
    s.box(P(0, -2.71, 0.9), (1.27, 0.018, 0.27), paint)
    s.box(P(0, -2.725, 1.0), (0.2, 0.02, 0.05), M["black"])
    for sg in (-1, 1):  # bed rails and wheel boxes
        s.box(P(sg * 0.9, -1.7, 1.135), (0.1, 1.9, 0.03), M["plastic"])
        s.box(P(sg * 0.72, -1.62, 0.8), (0.24, 0.95, 0.24), M["liner"])
        s.box(P(sg * 0.93, 0.2, 0.44), (0.12, 1.7, 0.05), M["alu"])
        s.tube([P(sg * 0.6, -0.74, 1.14), P(sg * 0.6, -0.86, 1.74), P(0, -0.86, 1.76)], 0.03, M["black"], 8)
    s.box(P(0, -1.7, 0.7), (1.6, 1.8, 0.03), M["liner"])
    for k in range(7):
        s.box(P(-0.6 + k * 0.2, -1.7, 0.72), (0.06, 1.78, 0.02), M["liner"])
    seams(s, half, [[(0.98, 1.08), (1.0, 0.55)], [(-0.52, 1.08), (-0.52, 0.52)], [(-0.72, 1.1), (-0.72, 0.5)], [(1.0, 0.52), (-0.5, 0.52)]], [(-0.34, 0.99)])
    mirrors(s, 0.9, 0.88, 1.18, M["black"], 0.2, 0.2)
    s.box(P(0, 0.2, 0.58), (1.6, 1.9, 0.05), M["fabric"])
    s.box(P(0, 0.92, 0.99), (1.55, 0.36, 0.24), M["plastic"])
    s.box(P(0, 0.0, 0.8), (1.5, 0.5, 0.16), M["fabric"])
    s.box(P(0, -0.32, 1.14), (1.5, 0.14, 0.6), M["fabric"], Matrix.Rotation(-0.16, 3, "X"))
    steering(s, 0.4, 0.56, 1.1)
    # A few things in the back.
    s.box(P(0.3, -2.0, 0.92), (0.5, 0.7, 0.4), M["wood"])
    s.lathe([(0.0, 0.0), (0.28, 0.0), (0.33, 0.06), (0.33, 0.16), (0.28, 0.22), (0.17, 0.22), (0.17, 0.0)], M["tyre"], 20, P(-0.4, -1.3, 0.73))
    rig_car("stockman", [o, c, g, s.done()], wheels, r, 0.26, "five", 0.8)


def van():
    paint = flat("Paint_tern", (0.75, 0.75, 0.72), 0.35, 0.05)
    W, r = 1.98, 0.35
    wheels = [(1.72, r), (-1.55, r)]
    half = side(W, 0.8, 0.5, -2.62, 2.62, 0.09, 0.03)
    low = [(-2.58, 0.34), (-2.62, 0.5), (-2.62, 1.08), (1.75, 1.1), (2.3, 1.0), (2.52, 0.84), (2.62, 0.62), (2.6, 0.4), (2.5, 0.32)]
    o = shaped("b", low, half, paint, [0.56, 0.7, 0.85], [-2.4, 2.1, 2.4], 0.035)
    arches(o, wheels, r, W, 0.07, 0.3)
    cab = [(-2.62, 1.03), (-2.6, 1.8), (-2.52, 2.24), (-2.38, 2.34), (0.7, 2.36), (1.02, 2.27), (1.98, 1.06)]
    win = [[(1.7, 1.16), (1.0, 2.02), (0.52, 2.04), (0.52, 1.16)]]
    c, g, ch = cabin("cab", cab, (1.03, 0.955), (2.36, 0.83), win, paint, (1.16, 2.16, 0.83, 0.72), None, 0.06)
    s = Shape("d")
    fascia(s, W, 2.555, 0.7, 0.34, 0.16, (0.8, 0.12), -2.59, (0.13, 0.6), 1.2)
    for f, sg in ((2.56, 1), (-2.6, -1)):
        s.box(P(0, f, 0.44), (W * 0.93, 0.16, 0.22), M["plastic"])
    s.box(P(0, 2.645, 0.46), (0.5, 0.02, 0.12), M["plate"])
    s.box(P(-0.3, -2.635, 0.9), (0.5, 0.02, 0.12), M["plate"])
    for x in (-0.45, 0.45):  # glazed back doors
        s.box(P(x, -2.612, 1.72), (0.66, 0.02, 0.5), M["black"])
    s.box(P(0, -2.625, 1.25), (0.012, 0.02, 1.7), M["black"])
    top = lambda f, z: ch(f, z) if z > 1.06 else half(f, z)  # noqa: E731
    seams(s, top, [[(1.62, 1.08), (1.64, 0.84)], [(0.42, 2.12), (0.42, 1.6), (0.42, 1.06), (0.42, 0.44)], [(-1.0, 2.12), (-1.0, 1.6), (-1.0, 1.06), (-1.0, 0.9)], [(0.42, 2.12), (-1.0, 2.12)], [(1.2, 0.44), (-1.05, 0.44)]], [(0.62, 0.98), (0.2, 0.98)])
    for sg in (-1, 1):
        s.box(P(sg * 0.985, -0.2, 0.62), (0.03, 2.2, 0.07), M["plastic"])
        # A parcel firm of our own: a plain band down the side.
        s.box(P(sg * (ch(0, 1.42) + 0.001), -1.05, 1.42), (0.012, 2.6, 0.34), M["livery"])
    mirrors(s, 0.96, 1.5, 1.24, M["black"], 0.26, 0.2)
    s.box(P(0, 0.0, 0.5), (1.7, 4.6, 0.05), M["fabric"])
    s.box(P(0, 0.35, 1.45), (1.7, 0.04, 1.6), M["plastic"])
    s.box(P(0, 1.62, 1.02), (1.7, 0.5, 0.26), M["plastic"])
    for x in (-0.45, 0.45):
        seat(s, x, 0.82, 0.86)
    steering(s, 0.45, 1.28, 1.16, 0.2, 0.7)
    rig_car("tern", [o, c, g, s.done()], wheels, r, 0.22, "steel", 0.84)


def truck():
    paint = flat("Paint_dray", (0.05, 0.16, 0.3), 0.4, 0.2)
    W, r = 2.2, 0.44
    wheels = [(2.35, r), (-1.95, r)]
    half = lambda f, z: 1.05 - 0.05 * max(0, (f - 3.1) / 0.25)  # noqa: E731
    low = [(1.55, 0.62), (1.55, 1.42), (3.2, 1.42), (3.3, 1.3), (3.34, 0.8), (3.3, 0.5), (3.0, 0.45), (3.0, 0.62)]
    o = shaped("b", low, half, paint, [0.8, 1.1, 1.3], [3.05, 3.2], 0.05)
    arches(o, wheels[:1], r, 2.1, 0.09, 0.5)
    cab = [(1.55, 1.36), (1.55, 2.2), (1.62, 2.42), (1.8, 2.5), (2.6, 2.5), (2.86, 2.4), (3.0, 2.2), (3.27, 1.38)]
    win = [[(3.0, 1.5), (2.8, 2.18), (2.72, 2.24), (1.95, 2.24), (1.95, 1.5)]]
    c, g, ch = cabin("cab", cab, (1.36, 1.05), (2.5, 0.95), win, paint, (1.48, 2.26, 0.94, 0.86), None, 0.06)
    s = Shape("d")
    fascia(s, 2.1, 3.31, 0.78, 0.32, 0.2, (0, 0))
    s.box(P(0, 3.3, 1.12), (1.5, 0.1, 0.3), M["black"])
    for k in range(4):
        s.box(P(0, 3.355, 1.02 + k * 0.07), (1.46, 0.015, 0.018), M["chrome"])
    s.box(P(0, 3.36, 0.52), (2.1, 0.16, 0.2), M["plastic"])
    s.box(P(0, 3.445, 0.52), (0.5, 0.012, 0.12), M["plate"])
    # The box: a white shell with ribs, corner posts, a roller door and lamps.
    s.box(P(0, -0.98, 2.02), (2.24, 4.72, 2.2), M["boxwhite"])
    for sg in (-1, 1):
        for k in range(9):
            s.box(P(sg * 1.123, 1.2 - k * 0.545, 2.02), (0.012, 0.03, 2.1), M["alu"])
        for z in (0.94, 3.1):
            s.box(P(sg * 1.1, -0.98, z), (0.07, 4.76, 0.07), M["alu"])
        for f in (1.36, -3.32):
            s.box(P(sg * 1.1, f, 2.02), (0.07, 0.07, 2.22), M["alu"])
        s.box(P(sg * 1.131, -0.98, 2.2), (0.008, 3.4, 0.7), M["livery"])
        s.box(P(sg * 0.4, 0.0, 0.72), (0.1, 6.4, 0.22), M["under"])
        s.box(P(sg * 0.95, 0.35, 0.72), (0.4, 0.9, 0.42), M["alu" if sg > 0 else "plastic"])
        s.box(P(sg * 0.9, -3.3, 0.72), (0.26, 0.08, 0.14), M["brake"])
        band(s, -1.95, r, r + 0.1, 20, 160, 0.17, M["plastic"])
        s.box(P(sg * 1.0, 1.62, 0.55), (0.24, 0.3, 0.06), M["alu"])
        for z in (3.02,):
            s.box(P(sg * 0.95, -3.37, z), (0.14, 0.03, 0.06), M["brake"])
    for z in range(7):
        s.box(P(0, -3.35, 1.1 + z * 0.29), (2.0, 0.03, 0.275), M["boxwhite"])
        s.box(P(0, -3.345, 1.245 + z * 0.29), (2.0, 0.025, 0.012), M["black"])
    s.box(P(0, -3.35, 0.5), (2.1, 0.1, 0.12), M["alu"])
    s.box(P(0, -3.41, 0.72), (0.5, 0.012, 0.12), M["plate"])
    # Rear mudguards sit over the wheels, not in the middle.
    mirrors(s, 1.04, 2.95, 1.75, M["black"], 0.4, 0.2)
    seams(s, lambda f, z: ch(f, z) if z > 1.4 else half(f, z), [[(1.85, 2.3), (1.85, 1.9), (1.85, 1.4), (1.85, 0.68)], [(3.02, 1.4), (3.05, 1.0)]], [(2.0, 1.28)])
    s.box(P(0, 2.4, 0.95), (1.9, 1.6, 0.06), M["fabric"])
    s.box(P(0, 3.02, 1.35), (1.8, 0.34, 0.3), M["plastic"])
    for x in (-0.5, 0.5):
        seat(s, x, 2.2, 1.2)
    steering(s, 0.5, 2.68, 1.5, 0.22, 0.9)
    rig_car("dray", [o, c, g, s.done()], wheels, r, 0.26, "steel", 0.93)


def bus():
    paint = flat("Paint_citybus", (0.6, 0.62, 0.6), 0.35, 0.1)
    W, r = 2.5, 0.48
    L0, L1 = -5.2, 5.2
    wheels = [(3.35, r), (-2.75, r)]
    half = lambda f, z: W / 2 - 0.12 * max(0, (f - 4.85) / 0.35) ** 2  # noqa: E731
    low = [(L0 + 0.06, 0.34), (L0, 0.5), (L0, 1.12), (L1, 1.12), (L1, 0.5), (L1 - 0.06, 0.34)]
    o = shaped("b", low, half, paint, [0.6, 0.9], [4.9, 5.05], 0.05)
    arches(o, wheels, r, W, 0.08, 0.42)
    cab = [(L0, 1.06), (L0 + 0.02, 2.5), (L0 + 0.14, 2.92), (L0 + 0.4, 3.02), (4.6, 3.02), (4.95, 2.94), (5.1, 2.7), (L1, 1.06)]
    win = []
    f = 3.72
    while f > -4.6:
        win.append([(f, 1.32), (f, 2.42), (f - 1.28, 2.42), (f - 1.28, 1.32)])
        f -= 1.4
    c, g, ch = cabin("cab", cab, (1.06, 1.25), (3.02, 1.17), win + [[(4.86, 1.3), (4.82, 2.42), (4.02, 2.42), (4.02, 1.3)]], paint, (1.24, 2.56, 1.06, 1.0), (1.7, 2.4, 0.95, 0.92), 0.07, 0.06)
    s = Shape("d")
    fascia(s, W, 5.17, 0.74, 0.34, 0.2, (0, 0), L0 + 0.02, (0.16, 0.5), 1.1)
    s.box(P(0, 5.2, 0.46), (W * 0.9, 0.12, 0.24), M["plastic"])
    s.box(P(0, L0 - 0.02, 0.46), (W * 0.94, 0.12, 0.24), M["plastic"])
    s.box(P(0, 5.265, 0.48), (0.5, 0.012, 0.12), M["plate"])
    s.box(P(0, 5.06, 2.74), (1.7, 0.12, 0.26), M["black"])
    s.box(P(0, 5.115, 2.74), (1.5, 0.03, 0.17), M["sign"])
    s.box(P(0, L0 - 0.004, 1.38), (1.7, 0.03, 0.34), M["black"])
    for sg in (-1, 1):
        s.box(P(sg * 1.252, -0.6, 0.98), (0.012, 7.6, 0.2), M["livery"])
        s.box(P(sg * 1.247, -0.3, 1.88), (0.004, 8.0, 1.16), M["seal"]) if False else None
        mirrors_x = sg * 1.36
        s.tube([P(sg * 1.2, 5.0, 2.6), P(mirrors_x, 5.3, 2.55), P(mirrors_x, 5.32, 2.2)], 0.022, M["black"], 6)
        s.box(P(mirrors_x, 5.32, 2.02), (0.2, 0.1, 0.4), M["black"])
        s.box(P(mirrors_x, 5.266, 2.02), (0.17, 0.006, 0.36), M["mirror"])
    # Two doors on the kerb side (the driver's right).
    for fa, fb in ((4.84, 3.98), (0.86, -0.42)):
        mid = (fa + fb) / 2
        s.box(P(-1.253, mid, 1.38), (0.012, fa - fb, 2.12), M["black"])
        for q in (-1, 1):
            s.box(P(-1.262, mid + q * (fa - fb) / 4, 1.4), (0.01, (fa - fb) / 2 - 0.1, 1.9), M["glassdark"])
    s.box(P(0, -1.5, 3.1), (1.7, 2.6, 0.22), M["boxwhite"])
    s.box(P(0, 0, 0.62), (2.3, 9.8, 0.06), M["fabric"])
    for k in range(9):
        fz = 2.6 - k * 0.85
        for x in (-0.95, -0.5, 0.5, 0.95):
            if x < 0 and (-0.6 < fz < 1.1):
                continue
            s.box(P(x, fz, 1.05), (0.42, 0.42, 0.08), M["seatblue"])
            s.box(P(x, fz - 0.22, 1.36), (0.42, 0.06, 0.6), M["seatblue"])
        if k % 2 == 0:
            for x in (-0.28, 0.28):
                s.tube([P(x, fz - 0.24, 0.65), P(x, fz - 0.24, 2.9)], 0.018, M["pole"], 6)
    s.box(P(0.55, 4.72, 1.12), (1.2, 0.5, 0.34), M["plastic"])
    seat(s, 0.7, 3.95, 1.05)
    steering(s, 0.7, 4.42, 1.42, 0.24, 1.0)
    rig_car("citybus", [o, c, g, s.done()], wheels, r, 0.28, "steel", 1.06)


# ---------- Two wheels ----------

def spoked(name, r, tyre, spokes, tmat, disc=False, hub=0.03):
    s = Shape(name)
    pts = [(0, (r - tyre) * math.cos(2 * math.pi * k / 40), (r - tyre) * math.sin(2 * math.pi * k / 40)) for k in range(41)]
    s.tube(pts, tyre, tmat, 10, False)
    ri = r - tyre * 2
    lathe_x(s, [(ri + 0.006, -tyre * 0.75), (ri - 0.012, -tyre * 0.6), (ri - 0.012, tyre * 0.6), (ri + 0.006, tyre * 0.75)], M["alu"], 40)
    s.tube([(-0.05, 0, 0), (0.05, 0, 0)], hub * 0.7, M["alu"], 10)
    for x in (-0.035, 0.035):
        s.tube([(x - 0.004, 0, 0), (x + 0.004, 0, 0)], hub, M["alu"], 12)
    for k in range(spokes):
        a = 2 * math.pi * k / spokes
        x = 0.035 if k % 2 else -0.035
        b = a + (0.5 if k % 4 < 2 else -0.5)
        s.tube([(x, hub * 0.9 * math.cos(b), hub * 0.9 * math.sin(b)), (0, (ri - 0.01) * math.cos(a), (ri - 0.01) * math.sin(a))], 0.0016 if spokes > 20 else 0.004, M["steel"], 3, False)
    if disc:
        for x in (0.07, -0.07):
            lathe_x(s, [(0.13, x - 0.003), (0.13, x + 0.003), (0.075, x + 0.003), (0.075, x - 0.003), (0.13, x - 0.003)], M["disc"], 24, False)
    return s.done()


def cast(name, r, half_w, n=5):
    """A motorcycle's wheel: fat tyre, five-spoke casting, brake disc."""
    s = Shape(name)
    prof = [(r * 0.66, -half_w * 0.7), (r * 0.8, -half_w), (r * 0.93, -half_w * 0.78), (r * 0.985, -half_w * 0.4), (r, 0), (r * 0.985, half_w * 0.4), (r * 0.93, half_w * 0.78), (r * 0.8, half_w), (r * 0.66, half_w * 0.7)]
    lathe_x(s, prof, M["tyre"], 40)
    lathe_x(s, [(r * 0.68, -half_w * 0.72), (r * 0.61, -half_w * 0.6), (r * 0.61, half_w * 0.6), (r * 0.68, half_w * 0.72)], M["darkrim"], 40)
    s.tube([(-half_w, 0, 0), (half_w, 0, 0)], r * 0.16, M["darkrim"], 14)
    for k in range(n):
        a = 2 * math.pi * k / n
        for da in (-0.16, 0.16):
            s.tube([(0, r * 0.12 * math.cos(a), r * 0.12 * math.sin(a)), (0, r * 0.63 * math.cos(a + da), r * 0.63 * math.sin(a + da))], [0.016, 0.011], M["darkrim"], 6, False)
    for x in ((half_w + 0.012), -(half_w + 0.012)):
        lathe_x(s, [(r * 0.5, x - 0.003), (r * 0.5, x + 0.003), (r * 0.27, x + 0.003), (r * 0.27, x - 0.003), (r * 0.5, x - 0.003)], M["disc"], 28, False)
    return s.done()


def rig_bike(cid, body, steer, head, rake, front, rear, wf, wr, crank=None):
    """head: a point on the steering axis (f, z); rake: how far that axis leans back, in radians."""
    root = bpy.data.objects.new(f"ride_{cid}", None)
    bpy.context.scene.collection.objects.link(root)
    b = body.done()
    b.name = f"{cid}_Body"
    b.parent = root
    turn = Matrix.Translation(P(0, *head)) @ Matrix.Rotation(-rake, 4, "X")
    st = steer.done()
    st.name = f"{cid}_Steer"
    st.data.transform(turn.inverted())
    st.parent = root
    st.matrix_local = turn
    wf.name = f"{cid}_Wheel_F"
    wf.parent = st
    wf.matrix_local = turn.inverted() @ Matrix.Translation(P(0, *front))
    wr.name = f"{cid}_Wheel_R"
    wr.parent = root
    wr.location = P(0, *rear)
    if crank:
        c, at = crank
        c = c.done()
        c.name = f"{cid}_Crank"
        c.parent = root
        c.location = P(0, *at)
    tris = sum(len(p.vertices) - 2 for o in root.children_recursive if o.type == "MESH" for p in o.data.polygons)
    print("RIDE", cid, tris, "wheels", front, rear, "head", head, rake)


def bicycle():
    paint = flat("Paint_bicycle", (0.05, 0.25, 0.22), 0.3, 0.3)
    r = 0.345
    rear, front, bb = (-0.5, r), (0.56, r), (-0.07, 0.285)
    top, low = (0.345, 0.86), (0.385, 0.735)
    st = (-0.225, 0.80)
    s = Shape("b")
    t = lambda a, b, rad, m=paint: s.tube([P(0, *a), P(0, *b)], rad, m, 10)  # noqa: E731
    t(low, bb, 0.019)
    t((0.352, 0.835), (-0.212, 0.76), 0.015)
    t(bb, st, 0.016)
    t(low, top, 0.021)
    t(st, (-0.262, 0.93), 0.013, M["alu"])
    s.tube([P(-0.045, *bb), P(0.045, *bb)], 0.024, M["alu"], 12)
    for sg in (-1, 1):
        s.tube([P(sg * 0.02, *bb), P(sg * 0.05, -0.2, 0.3), P(sg * 0.055, *rear)], [0.011, 0.01, 0.008], paint, 8)
        s.tube([P(sg * 0.015, -0.205, 0.735), P(sg * 0.05, -0.38, 0.5), P(sg * 0.055, *rear)], [0.009, 0.008, 0.007], paint, 8)
        s.tube([P(sg * 0.055, -0.5, r), P(sg * 0.075, -0.66, 0.725)], 0.004, M["steel"], 5)
    # Saddle, mudguard, rack, chain and its guard.
    blob(s, [(-0.41, 0.955, 0.03, 0.012), (-0.39, 0.957, 0.075, 0.024), (-0.33, 0.955, 0.078, 0.026), (-0.25, 0.952, 0.045, 0.022), (-0.17, 0.952, 0.022, 0.018), (-0.13, 0.95, 0.012, 0.01)], M["leather"], 2.4, 14)
    band(s, *rear, r + 0.02, 12, 172, 0.03, M["black"], 0.004, 0.012)
    s.box(P(0, -0.57, 0.735), (0.13, 0.36, 0.012), M["black"])
    s.box(P(0, -0.76, 0.72), (0.05, 0.02, 0.04), M["brake"])
    s.tube([P(-0.045, -0.07, 0.375), P(-0.045, -0.5, 0.385)], 0.005, M["black"], 5)
    s.tube([P(-0.045, -0.07, 0.195), P(-0.045, -0.5, 0.305)], 0.005, M["black"], 5)
    s.box(P(-0.055, -0.22, 0.385), (0.006, 0.42, 0.035), paint)
    f = Shape("s")
    rake = math.atan2(front[0] - 0.05 - top[0], top[1] - r)
    f.tube([P(0, 0.395, 0.72), P(0, 0.403, 0.70)], 0.03, paint, 10)
    for sg in (-1, 1):
        f.tube([P(sg * 0.02, 0.4, 0.715), P(sg * 0.05, 0.415, 0.69), P(sg * 0.052, 0.47, 0.52), P(sg * 0.052, *front)], [0.014, 0.013, 0.012, 0.008], paint, 8)
        f.tube([P(sg * 0.0, 0.352, 1.0), P(sg * 0.1, 0.36, 1.015), P(sg * 0.22, 0.31, 1.03), P(sg * 0.3, 0.2, 1.03)], 0.011, M["alu"], 8)
        f.tube([P(sg * 0.265, 0.255, 1.03), P(sg * 0.31, 0.17, 1.03)], 0.016, M["black"], 8)
        f.tube([P(sg * 0.2, 0.33, 1.02), P(sg * 0.27, 0.29, 1.0)], 0.006, M["alu"], 5)
    f.tube([P(0, 0.345, 0.86), P(0, 0.31, 0.98), P(0, 0.352, 1.0)], 0.014, M["alu"], 8)
    band(f, *front, r + 0.02, 42, 165, 0.028, M["black"], 0.004, 0.012)
    f.tube([P(0, 0.42, 0.84), P(0, 0.46, 0.84)], 0.034, M["black"], 14)
    f.tube([P(0, 0.459, 0.84), P(0, 0.466, 0.84)], 0.03, M["head"], 14)
    f.tube([P(0, 0.375, 0.84), P(0, 0.42, 0.84)], 0.01, M["black"], 6)
    # A wicker basket on the bars.
    for z, w, d in ((0.8, 0.14, 0.1), (0.86, 0.15, 0.108), (0.92, 0.158, 0.116), (0.98, 0.167, 0.124)):
        c = 0.52
        f.tube([P(w, c - d, z), P(w, c + d, z), P(-w, c + d, z), P(-w, c - d, z), P(w, c - d, z)], 0.006 if z < 0.97 else 0.01, M["wicker"], 5)
    for k in range(22):
        q = k / 22 * 4
        e, u = int(q), q % 1 * 2 - 1
        pt = lambda w, d, z: P(*[(w, 0.52 + d * u), (-w * u, 0.52 + d), (-w, 0.52 - d * u), (w * u, 0.52 - d)][e], z)  # noqa: E731
        f.tube([pt(0.14, 0.1, 0.8), pt(0.167, 0.124, 0.98)], 0.005, M["wicker"], 4, False)
    f.box(P(0, 0.52, 0.8), (0.27, 0.19, 0.01), M["wicker"])
    c = Shape("c")
    c.tube([(-0.05, 0, 0), (-0.044, 0, 0)], 0.09, M["steel"], 24)
    for sg in (-1, 1):
        c.tube([(sg * 0.065, 0, 0), (sg * 0.075, 0, sg * 0.165)], [0.014, 0.01], M["alu"], 8)
        c.box((sg * 0.125, 0, sg * 0.165), (0.09, 0.085, 0.022), M["black"])
    rig_bike("bicycle", s, f, (0.345, 0.95), rake, front, rear, spoked("wf", r, 0.019, 28, M["tyre"]), spoked("wr", r, 0.019, 28, M["tyre"]), (c, bb))


def motorcycle():
    paint = flat("Paint_wren", (0.02, 0.05, 0.13), 0.22, 0.5)
    r = 0.315
    rear, front = (-0.7, r), (0.76, r)
    s = Shape("b")
    # Tank, seat, tail.
    blob(s, [(-0.03, 0.83, 0.075, 0.05), (0.02, 0.86, 0.115, 0.095), (0.12, 0.89, 0.15, 0.125), (0.24, 0.905, 0.165, 0.135), (0.36, 0.9, 0.15, 0.12), (0.44, 0.88, 0.11, 0.085), (0.48, 0.865, 0.05, 0.04)], paint, 2.7, 24)
    s.tube([P(0, 0.2, 1.035), P(0, 0.2, 1.052)], 0.04, M["chrome"], 16)
    blob(s, [(-0.72, 0.862, 0.05, 0.03), (-0.68, 0.868, 0.115, 0.045), (-0.5, 0.86, 0.14, 0.05), (-0.36, 0.835, 0.145, 0.05), (-0.18, 0.825, 0.13, 0.05), (-0.04, 0.84, 0.09, 0.045), (0.0, 0.85, 0.05, 0.03)], M["leather"], 2.8, 18)
    blob(s, [(-0.9, 0.86, 0.03, 0.02), (-0.86, 0.845, 0.075, 0.04), (-0.7, 0.8, 0.105, 0.045), (-0.45, 0.76, 0.11, 0.05), (-0.25, 0.75, 0.1, 0.05)], paint, 2.6, 16)
    s.tube([P(0, -0.885, 0.85), P(0, -0.915, 0.85)], 0.035, M["brake"], 14)
    s.box(P(0, -0.98, 0.62), (0.2, 0.01, 0.13), M["plate"], Matrix.Rotation(0.3, 3, "X"))
    for sg in (-1, 1):
        s.tube([P(0, -0.84, 0.78), P(0, -0.98, 0.66)], 0.012, M["black"], 6)
        s.tube([P(sg * 0.06, -0.86, 0.8), P(sg * 0.13, -0.87, 0.8)], 0.008, M["black"], 5)
        s.tube([P(sg * 0.13, -0.85, 0.8), P(sg * 0.13, -0.89, 0.8)], 0.018, M["amber"], 10)
        # Frame, swingarm, shocks, side covers, footrests.
        s.tube([P(sg * 0.04, 0.47, 0.88), P(sg * 0.12, 0.3, 0.72), P(sg * 0.14, 0.0, 0.7), P(sg * 0.12, -0.2, 0.72), P(sg * 0.1, -0.62, 0.76)], 0.018, M["black"], 8)
        s.tube([P(sg * 0.05, 0.46, 0.8), P(sg * 0.12, 0.38, 0.45), P(sg * 0.13, 0.28, 0.24), P(sg * 0.13, -0.12, 0.24), P(sg * 0.12, -0.2, 0.72)], 0.018, M["black"], 8)
        s.tube([P(sg * 0.1, -0.16, 0.42), P(sg * 0.12, *rear)], [0.026, 0.02], M["black"], 8)
        s.tube([P(sg * 0.14, -0.66, 0.36), P(sg * 0.13, -0.46, 0.74)], 0.013, M["chrome"], 8)
        s.tube([P(sg * 0.137, -0.61, 0.46), P(sg * 0.132, -0.49, 0.69)], 0.027, M["black"], 10)
        blob_side = [P(sg * 0.125, -0.02, 0.76), P(sg * 0.13, -0.3, 0.74), P(sg * 0.13, -0.22, 0.52), P(sg * 0.13, -0.04, 0.54)]
        s.add(blob_side + [P(sg * 0.1, q.y * -1, q.z) for q in blob_side], [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], paint)
        s.tube([P(sg * 0.12, -0.08, 0.35), P(sg * 0.27, -0.1, 0.35)], 0.014, M["black"], 8)
        s.tube([P(sg * 0.12, -0.42, 0.45), P(sg * 0.24, -0.44, 0.45)], 0.012, M["black"], 8)
    # Engine: crankcase, two finned cylinders leaning forward, covers, radiator.
    s.box(P(0, 0.08, 0.4), (0.24, 0.46, 0.24), M["engine"])
    for x in (-0.125, 0.125):
        s.tube([P(x, 0.12, 0.38), P(x * 1.35, 0.12, 0.38)], 0.095, M["steelrim"], 20)
        s.tube([P(x, -0.08, 0.4), P(x * 1.25, -0.08, 0.4)], 0.07, M["engine"], 18)
    for k in range(9):
        q = k / 8
        s.box(P(0, 0.17 + q * 0.06, 0.52 + q * 0.17), (0.27 - 0.02 * (k % 2), 0.2, 0.011), M["engine"], Matrix.Rotation(0.3, 3, "X"))
    s.box(P(0, 0.2, 0.6), (0.21, 0.15, 0.2), M["engine"], Matrix.Rotation(0.3, 3, "X"))
    s.box(P(0, 0.42, 0.56), (0.26, 0.04, 0.22), M["black"], Matrix.Rotation(0.2, 3, "X"))
    # Exhaust: two pipes into one can on the right.
    for x in (-0.07, 0.07):
        s.tube([P(x, 0.3, 0.58), P(x, 0.4, 0.5), P(x, 0.41, 0.34), P(x * 1.2, 0.32, 0.2), P(-0.08 + x * 0.3, 0.05, 0.17), P(-0.15, -0.2, 0.22)], 0.021, M["chrome"], 10)
    s.tube([P(-0.15, -0.2, 0.22), P(-0.19, -0.36, 0.3), P(-0.2, -0.78, 0.42)], [0.025, 0.05, 0.05], M["chrome"], 16)
    s.tube([P(-0.2, -0.775, 0.42), P(-0.2, -0.785, 0.423)], 0.03, M["black"], 12)
    s.tube([P(0.09, -0.1, 0.44), P(0.09, -0.7, 0.36)], 0.007, M["black"], 5)
    s.tube([P(0.09, -0.1, 0.36), P(0.09, -0.7, 0.27)], 0.007, M["black"], 5)
    s.tube([P(0.13, 0.05, 0.28), P(0.2, -0.06, 0.02)], 0.01, M["black"], 6)
    band(s, *rear, r + 0.035, 60, 150, 0.09, M["black"], 0.006, 0.03)
    f = Shape("s")
    head = (0.47, 0.92)
    rake = math.atan2(front[0] - 0.04 - head[0], head[1] - r)
    ax = lambda t, x=0.0, out=0.0: P(x, head[0] + (front[0] - 0.02 - head[0]) * t + out, head[1] + (r - head[1]) * t)  # noqa: E731
    for sg in (-1, 1):
        x = sg * 0.115
        f.tube([ax(-0.16, x, 0.04), ax(0.5, x, 0.03)], 0.021, M["chrome"], 12)
        f.tube([ax(0.42, x, 0.03), ax(1.02, x, 0.02)], 0.029, M["black"], 12)
        f.tube([P(sg * 0.03, 0.45, 1.05), P(sg * 0.12, 0.44, 1.07), P(sg * 0.2, 0.42, 1.11), P(sg * 0.36, 0.34, 1.1)], 0.012, M["black"], 8)
        f.tube([P(sg * 0.27, 0.385, 1.103), P(sg * 0.4, 0.32, 1.098)], 0.018, M["black"], 10)
        f.tube([P(sg * 0.24, 0.44, 1.1), P(sg * 0.37, 0.4, 1.09)], 0.007, M["alu"], 6)
        f.tube([P(sg * 0.23, 0.41, 1.11), P(sg * 0.29, 0.42, 1.27)], 0.006, M["black"], 6)
        f.tube([P(sg * 0.31, 0.41, 1.3), P(sg * 0.31, 0.43, 1.3)], 0.055, M["black"], 18)
        f.tube([P(sg * 0.31, 0.409, 1.3), P(sg * 0.31, 0.411, 1.3)], 0.048, M["mirror"], 18)
        f.tube([P(sg * 0.13, 0.52, 0.9), P(sg * 0.17, 0.52, 0.9)], 0.008, M["black"], 6)
        f.tube([P(sg * 0.18, 0.5, 0.9), P(sg * 0.18, 0.54, 0.9)], 0.02, M["amber"], 10)
    for q in (-0.12, 0.1):
        c = ax(q, 0, 0.02)
        f.box(c, (0.28, 0.1, 0.035), M["black"], Matrix.Rotation(-rake, 3, "X"))
    f.tube([P(0, 0.52, 0.93), P(0, 0.56, 0.93), P(0, 0.64, 0.93), P(0, 0.655, 0.93)], [0.05, 0.085, 0.1, 0.1], M["black"], 22)
    f.tube([P(0, 0.654, 0.93), P(0, 0.664, 0.93)], 0.09, M["head"], 22)
    f.tube([P(0, 0.648, 0.93), P(0, 0.658, 0.93)], [0.106, 0.098], M["chrome"], 22, False)
    f.tube([P(0, 0.5, 1.05), P(0, 0.53, 1.06)], 0.05, M["black"], 18)
    band(f, *front, r + 0.035, 40, 145, 0.075, paint, 0.006, 0.035)
    rig_bike("wren", s, f, head, rake, front, rear, cast("wf", r, 0.062), cast("wr", r, 0.085))


def scooter():
    paint = flat("Paint_pico", (0.42, 0.55, 0.48), 0.25, 0.2)
    r = 0.225
    rear, front = (-0.6, r), (0.66, r)
    s = Shape("b")
    # The rear cowl swells over the engine and wheel; the floor is flat between it and the leg shield.
    blob(s, [(-0.86, 0.6, 0.03, 0.03), (-0.83, 0.58, 0.1, 0.1), (-0.7, 0.55, 0.17, 0.16), (-0.52, 0.53, 0.2, 0.2), (-0.32, 0.53, 0.185, 0.21), (-0.16, 0.5, 0.15, 0.2), (-0.1, 0.46, 0.12, 0.15)], paint, 2.7, 24)
    blob(s, [(-0.7, 0.74, 0.05, 0.025), (-0.66, 0.755, 0.115, 0.045), (-0.45, 0.76, 0.145, 0.05), (-0.25, 0.75, 0.13, 0.05), (-0.1, 0.735, 0.08, 0.035), (-0.07, 0.73, 0.03, 0.015)], M["leather"], 2.8, 18)
    s.box(P(0, 0.12, 0.27), (0.34, 0.56, 0.05), paint)
    s.box(P(0, 0.12, 0.3), (0.3, 0.5, 0.014), M["black"])
    s.box(P(0, -0.1, 0.27), (0.24, 0.3, 0.12), M["black"])
    pr = [(0.36, 0.26, 0.17), (0.44, 0.32, 0.2), (0.45, 0.5, 0.215), (0.42, 0.7, 0.2), (0.4, 0.84, 0.15), (0.385, 0.9, 0.08)]
    vs = []
    for off in (0, -0.03):
        for f_, z, w in pr:
            for k in range(7):
                u = k / 3 - 1
                vs.append(P(w * u, f_ + off + 0.05 * (1 - u * u), z))
    n = len(pr)
    fs = [(o_ + i * 7 + k, o_ + i * 7 + k + 1, o_ + (i + 1) * 7 + k + 1, o_ + (i + 1) * 7 + k) for o_ in (0, n * 7) for i in range(n - 1) for k in range(6)]
    for i in range(n - 1):
        for k in (0, 6):
            fs.append((i * 7 + k, (i + 1) * 7 + k, n * 7 + (i + 1) * 7 + k, n * 7 + i * 7 + k))
    fs += [(k, k + 1, n * 7 + k + 1, n * 7 + k) for k in range(6)] + [((n - 1) * 7 + k, (n - 1) * 7 + k + 1, n * 14 - 7 + k + 1, n * 14 - 7 + k) for k in range(6)]
    s.add(vs, fs, paint, True)
    s.box(P(0, 0.385, 0.62), (0.26, 0.06, 0.2), M["black"])
    s.tube([P(0, 0.43, 0.62), P(0, 0.4, 0.9)], 0.035, M["black"], 10)
    s.box(P(0, -0.85, 0.6), (0.14, 0.05, 0.07), M["brake"])
    s.box(P(0, -0.9, 0.42), (0.2, 0.01, 0.13), M["plate"], Matrix.Rotation(0.25, 3, "X"))
    s.box(P(0, -0.8, 0.44), (0.06, 0.2, 0.03), M["black"])
    s.box(P(-0.13, -0.55, 0.27), (0.1, 0.36, 0.16), M["engine"])
    s.tube([P(-0.15, -0.35, 0.18), P(-0.18, -0.5, 0.2), P(-0.18, -0.82, 0.26)], [0.02, 0.045, 0.045], M["steelrim"], 14)
    s.tube([P(0.13, -0.6, 0.25), P(0.12, -0.52, 0.5)], 0.022, M["black"], 8)
    band(s, *rear, r + 0.03, 55, 175, 0.07, M["black"], 0.006, 0.03)
    for sg in (-1, 1):
        s.box(P(sg * 0.17, -0.8, 0.6), (0.05, 0.05, 0.05), M["amber"])
        s.box(P(sg * 0.17, 0.475, 0.72), (0.05, 0.02, 0.04), M["amber"])
        s.tube([P(sg * 0.13, -0.6, 0.76), P(sg * 0.13, -0.78, 0.8), P(0, -0.8, 0.81)], 0.01, M["chrome"], 7)
    f = Shape("s")
    head = (0.42, 0.88)
    rake = math.atan2(front[0] - 0.03 - head[0], head[1] - r)
    f.tube([P(0, 0.4, 0.93), P(0, 0.53, 0.52)], 0.022, M["black"], 10)
    for sg in (-1, 1):
        f.tube([P(sg * 0.02, 0.53, 0.52), P(sg * 0.08, 0.545, 0.47), P(sg * 0.08, *front)], [0.022, 0.02, 0.018], M["black"], 10)
        f.tube([P(sg * 0.06, 0.4, 1.0), P(sg * 0.22, 0.36, 1.01), P(sg * 0.34, 0.3, 1.0)], 0.013, M["black"], 8)
        f.tube([P(sg * 0.23, 0.355, 1.01), P(sg * 0.35, 0.295, 1.0)], 0.018, M["black"], 10)
        f.tube([P(sg * 0.16, 0.39, 1.02), P(sg * 0.22, 0.4, 1.2)], 0.006, M["chrome"], 6)
        f.tube([P(sg * 0.24, 0.39, 1.23), P(sg * 0.24, 0.41, 1.23)], 0.05, M["chrome"], 18)
        f.tube([P(sg * 0.24, 0.389, 1.23), P(sg * 0.24, 0.391, 1.23)], 0.044, M["mirror"], 18)
    blob(f, [(0.33, 1.0, 0.09, 0.03), (0.38, 1.0, 0.13, 0.055), (0.44, 0.985, 0.115, 0.07), (0.485, 0.975, 0.08, 0.06)], paint, 2.6, 18)
    f.tube([P(0, 0.48, 0.975), P(0, 0.497, 0.975)], 0.06, M["head"], 20)
    f.tube([P(0, 0.476, 0.975), P(0, 0.494, 0.975)], [0.07, 0.064], M["chrome"], 20, False)
    blob(f, [(0.44, 0.4, 0.04, 0.03), (0.5, 0.47, 0.07, 0.05), (0.64, 0.49, 0.085, 0.045), (0.8, 0.44, 0.075, 0.045), (0.88, 0.37, 0.05, 0.03)], paint, 2.4, 14)
    rig_bike("pico", s, f, head, rake, front, rear, cast("wf", r, 0.05, 5), cast("wr", r, 0.052, 5))


def main():
    reset()
    M.update({
        "glass": flat("CarGlass", (0.012, 0.02, 0.022), 0.04, 0.1),
        "glassdark": flat("DarkGlass", (0.015, 0.02, 0.025), 0.05, 0.2),
        "seal": flat("Seal", (0.012, 0.012, 0.013), 0.6),
        "black": flat("BlackTrim", (0.015, 0.015, 0.017), 0.45),
        "plastic": flat("GreyPlastic", (0.03, 0.031, 0.034), 0.7),
        "under": flat("Underbody", (0.01, 0.01, 0.011), 0.95),
        "liner": flat("BedLiner", (0.022, 0.022, 0.024), 0.85),
        "tyre": flat("Rubber", (0.018, 0.018, 0.019), 0.85),
        "rim": flat("RimAlloy", (0.55, 0.56, 0.58), 0.28, 0.9),
        "darkrim": flat("RimDark", (0.04, 0.04, 0.045), 0.35, 0.7),
        "steelrim": flat("RimSteel", (0.34, 0.35, 0.36), 0.45, 0.75),
        "disc": flat("BrakeDisc", (0.3, 0.3, 0.31), 0.35, 0.9),
        "chrome": flat("Chrome", (0.75, 0.76, 0.78), 0.12, 1.0),
        "alu": flat("Aluminium", (0.55, 0.56, 0.57), 0.35, 0.85),
        "steel": flat("SpokeSteel", (0.6, 0.6, 0.62), 0.3, 0.9),
        "engine": flat("Engine", (0.09, 0.09, 0.095), 0.5, 0.6),
        "mirror": flat("MirrorGlass", (0.6, 0.65, 0.7), 0.05, 1.0),
        "head": flat("Headlight", (0.85, 0.87, 0.85), 0.12, 0.2),
        "brake": flat("Brakelight", (0.35, 0.012, 0.01), 0.25),
        "amber": flat("Indicator", (0.6, 0.2, 0.01), 0.3),
        "white": flat("ReverseLamp", (0.7, 0.7, 0.68), 0.3),
        "plate": flat("BlankPlate", (0.62, 0.62, 0.58), 0.6),
        "fabric": flat("SeatFabric", (0.05, 0.05, 0.055), 0.95),
        "seatblue": flat("BusSeat", (0.04, 0.09, 0.2), 0.9),
        "pole": flat("GrabPole", (0.7, 0.45, 0.04), 0.4, 0.2),
        "leather": flat("Leather", (0.045, 0.03, 0.022), 0.6),
        "wicker": flat("Wicker", (0.34, 0.21, 0.1), 0.85),
        "wood": flat("CrateWood", (0.32, 0.21, 0.11), 0.85),
        "boxwhite": flat("BoxWhite", (0.72, 0.72, 0.7), 0.45),
        "livery": flat("LiveryBand", (0.03, 0.2, 0.22), 0.45),
        "sign": flat("DestinationSign", (0.9, 0.45, 0.05), 0.5, 0, (1.0, 0.5, 0.06), 1.5),
    })
    for m, a in ((M["glass"], 0.55),):
        m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = a
    only = os.environ.get("ONLY", "").split(",") if os.environ.get("ONLY") else None
    for fn in (suv, pickup, van, truck, bus, motorcycle, scooter, bicycle):
        if not only or fn.__name__ in only:
            fn()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format="GLB", export_yup=True)


if __name__ == "__main__":
    main()

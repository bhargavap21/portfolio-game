"""Fit a base character's head to a real person from a few photos. Used by player.py.

1. Landmarks: MediaPipe's 478 face points are found on a frontal render of the base head and on every
   photo. The points on the render are cast back onto the mesh, so each has a place on the surface.
2. Shape: each photo's points are brought into the head's frame (perspective of a close camera undone,
   pose removed), and the *difference* from the base head's own detection moves the mesh, in 3D. Taking
   the difference cancels the detector's bias toward an average face. The shape is made symmetric.
3. Colour: each photo is laid on the reshaped head through its landmarks, its lighting is evened out
   (low frequencies pulled to one skin tone; pores, stubble, brows and lips kept), and the best-seen
   photo wins at each point. Where no photo sees skin, the base skin shows, evened to the same tone.

The head gets its own texture (a crop of the body's UV square), so the face is about four times as
sharp as it was when it shared one texture with the clothes.

Photos are only read; nothing but the finished texture leaves this script. The landmark model is
downloaded separately: https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
"""
import os
import tempfile

import bpy
import cv2
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.interpolate import RBFInterpolator
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree

from hair import hair_amount

# Landmark groups (MediaPipe's numbering).
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
        176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185]
EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]
BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46]
BROW_L = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
NOSE_TIP = [98, 97, 2, 326, 327, 294, 278, 344, 440, 275, 4, 45, 220, 115, 48, 64]
LIDS = [160, 159, 158, 157, 161, 387, 386, 385, 384, 388]  # upper, at the lashes
LIP_SEAM = [(13, 14), (82, 87), (312, 317), (81, 178), (311, 402), (80, 88), (310, 318), (191, 95), (415, 324)]
FACE_W = (234, 454)  # the two sides of the face: its width is the unit for the camera distance

# How the nose is stretched: share of the measured widening, extra width for its body, and how much the
# tip is pulled back.
NOSE = (1.0, 0.20, 0.10)

# The head's part of the body's UV square: u from, u to, v from, v to (v up).
HEAD_UV = (0.5, 1.0, 0.68, 1.0)
TEX_W, TEX_H = 2048, 1311


def to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055).astype(np.float32)


class Landmarker:
    def __init__(self, model):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        self.mp = mp
        self.det = vision.FaceLandmarker.create_from_options(
            vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=model)))

    def __call__(self, rgb):
        """(478, 3): x and y in pixels, z in the same unit, smaller nearer the camera."""
        h, w = rgb.shape[:2]
        s = min(1.0, 1600 / max(h, w))
        small = cv2.resize(rgb, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        r = self.det.detect(self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=np.ascontiguousarray(small)))
        if not r.face_landmarks:
            raise SystemExit("no face found in an image")
        return np.array([(p.x * w, p.y * h, p.z * w) for p in r.face_landmarks[0]])


def render_front(hide, size=768, span=0.36, cz=1.64):
    """The base head from the front, orthographic, evenly lit. Returns the image and px -> world x, z."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x = sc.render.resolution_y = size
    world = bpy.data.worlds.new("Even")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    sc.world = world
    cam = bpy.data.cameras.new("Front")
    cam.type, cam.ortho_scale = "ORTHO", span
    ob = bpy.data.objects.new("Front", cam)
    ob.location, ob.rotation_euler = (0, -1, cz), (np.pi / 2, 0, 0)
    sc.collection.objects.link(ob)
    sc.camera = ob
    for h in hide:
        h.hide_render = True
    with tempfile.TemporaryDirectory() as d:
        sc.render.filepath = os.path.join(d, "f.png")
        bpy.ops.render.render(write_still=True)
        img = cv2.cvtColor(cv2.imread(sc.render.filepath), cv2.COLOR_BGR2RGB)
    for h in hide:
        h.hide_render = False
    bpy.data.objects.remove(ob, do_unlink=True)
    sc.world = None
    bpy.data.worlds.remove(world)
    return img, lambda p: np.c_[(p[:, 0] / size - 0.5) * span, cz + (0.5 - p[:, 1] / size) * span]


def world_co(o):
    mw = np.array(o.matrix_world)
    co = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]


def set_world_co(o, wc):
    inv = np.linalg.inv(np.array(o.matrix_world))
    o.data.vertices.foreach_set("co", (wc @ inv[:3, :3].T + inv[:3, 3]).ravel())
    o.data.update()


def islands(me):
    """Connected-part id of every vertex."""
    p = list(range(len(me.vertices)))

    def find(a):
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a

    for e in me.edges:
        a, b = map(find, e.vertices)
        p[a] = b
    return np.array([find(i) for i in range(len(p))])


def in_head_frame(lm, dist):
    """Landmarks as x right, y away from the camera, z up, with a close camera's enlargement of near
    points undone. dist: how far the camera was, in face widths (0 for an orthographic view)."""
    p = np.c_[lm[:, 0], lm[:, 2], -lm[:, 1]].astype(float)
    p -= p.mean(0)
    if dist:
        w = np.linalg.norm(p[FACE_W[0]] - p[FACE_W[1]])
        k = 1 + p[:, 1] / (dist * w)
        p[:, 0] *= k
        p[:, 2] *= k
    return p


def similarity3(src, dst):
    """src moved, turned and scaled onto dst (Umeyama)."""
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    u, sv, vt = np.linalg.svd(b.T @ a)
    d = np.array([1, 1, np.sign(np.linalg.det(u @ vt))])
    return (sv * d).sum() / (a**2).sum() * (a @ (u * d @ vt).T) + md


def fit_shape(body, others, landmarker, photos, strength=1.0, depth=0.8, rounds=2):
    """Reshape the head. photos: dicts with lm, dist, shape (weight), mouth (weight around the mouth).
    Returns the landmarks' places on the reshaped mesh, (468, 3), in world metres."""
    T = None
    for i in range(rounds):  # the detector sees the new head again each time, so the fit closes in
        T = fit_once(body, others, landmarker, photos, strength, depth, i == rounds - 1)
    return shape_nose(body, T, photos)


def shape_nose(body, T, photos):
    """Widen the nose to the photos' width. Seen from the front the detector only gives its outline, and
    the wings of the base nose are too steep to follow it, so the whole lower nose is stretched."""
    def ratio(p):
        return np.linalg.norm(p[129] - p[358]) / np.linalg.norm(p[33] - p[263])

    want = np.average([ratio(in_head_frame(p["lm"][:468], p["dist"])) for p in photos if p["nose"]], weights=[p["nose"] for p in photos if p["nose"]])
    tip, base = T[4], T[2]
    half = want * np.linalg.norm(T[33] - T[263]) / 2
    have = np.abs(T[[129, 358], 0]).mean()

    def f(p):
        q = p.copy()
        up = np.clip((T[168, 2] - p[:, 2]) / (T[168, 2] - tip[2]), 0, 1) ** 1.3  # none at the bridge, all at the tip
        up *= np.clip((p[:, 2] - base[2] + 0.010) / 0.008, 0, 1)
        side = np.exp(-((np.abs(p[:, 0]) / (half * 1.25)) ** 6))
        front = np.clip((T[[129, 358], 1].mean() + 0.012 - p[:, 1]) / 0.006, 0, 1)
        k = up * side * front
        q[:, 0] += p[:, 0] * k * NOSE[0] * max(0.0, half / have * 1.06 - 1 + NOSE[1])
        ahead = np.clip((T[[129, 358], 1].mean() - p[:, 1]), 0, None)
        q[:, 1] += ahead * k * NOSE[2]  # a rounder, less pointed tip
        q[:, 2] += 0.0034 * np.exp(-(((p - T[4]) / [0.016, 0.012, 0.011]) ** 2).sum(1))  # and it doesn't droop
        return q

    print("face: nose half-width", round(have * 1000, 1), "->", round(half * 1000, 1), "mm")
    wc = world_co(body)
    head = wc[:, 2] > 1.5
    wc[head] = f(wc[head])
    # The base tip is pointed: smooth it round, then let it out again by what the smoothing took.
    me = body.data
    tip = f(T)[4]
    near = np.nonzero(np.linalg.norm((wc - tip - [0, 0.003, 0.001]) / [1.25, 1, 1], axis=1) < 0.0145)[0]
    link = {int(i): [] for i in near}
    for e in me.edges:
        a, b = e.vertices
        if a in link:
            link[a].append(b)
        if b in link:
            link[b].append(a)
    pull = {i: np.clip(1.6 - np.linalg.norm((wc[i] - tip) / [1.25, 1, 1]) / 0.0145 * 1.6, 0, 1) for i in link}
    before = wc.copy()
    for _ in range(40):
        new = {i: wc[i] + 0.5 * pull[i] * (wc[js].mean(0) - wc[i]) for i, js in link.items() if js}
        for i, v in new.items():
            wc[i] = v
    for i in link:
        o = wc[i] - (tip + [0, 0.011, 0.001])
        wc[i] += o / np.linalg.norm(o) * 0.0024 * pull[i]
    print("face: nose tip rounded by up to", round(float(np.linalg.norm(wc - before, axis=1).max()) * 1000, 1), "mm")
    set_world_co(body, wc)
    return f(T)


def fit_once(body, others, landmarker, photos, strength, depth, last):
    img, to_world = render_front([o for o in bpy.data.objects if o.type == "MESH" and "Hair" in o.name])
    base = landmarker(img)[:468]
    xz = to_world(base)
    wc = world_co(body)
    ids = islands(body.data)
    skin_id = ids[np.argmax(wc[:, 2])]
    faces = [tuple(p.vertices) for p in body.data.polygons if ids[p.vertices[0]] == skin_id]
    bvh = BVHTree.FromPolygons([Vector(v) for v in wc], faces)
    V = np.zeros((468, 3))
    for i, (x, z) in enumerate(xz):
        hit = bvh.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0]
        if hit is None or hit.y > 0.03:  # just outside the silhouette
            hit = bvh.find_nearest(Vector((x, -0.02, z)))[0]
        V[i] = hit

    # Left-right partner of each landmark.
    m = np.c_[-xz[:, 0], xz[:, 1]]
    partner = linear_sum_assignment(np.linalg.norm(m[:, None] - xz[None], axis=-1))[1]

    frame = V.copy()
    ref = similarity3(in_head_frame(base, 0), frame)
    lips = xz[LIPS]
    near_mouth = np.exp(-(((xz - lips.mean(0)) / (np.ptp(lips, axis=0) * [0.9, 1.6])) ** 2).sum(1))
    num, den = np.zeros((468, 3)), np.zeros((468, 1))
    for ph in photos:
        if not ph["shape"]:
            continue
        s = similarity3(in_head_frame(ph["lm"][:468], ph["dist"]), ref)
        w = (ph["shape"] * (1 - near_mouth) + ph["mouth"] * near_mouth)[:, None]
        num += w * s
        den += w
    D = num / den - ref
    D = (D + D[partner] * [-1, 1, 1]) / 2
    D *= [strength, strength * depth, strength]
    # The detector places the forehead by the hairline, which hair hides: leave the skull there alone.
    brow = xz[BROW_R + BROW_L, 1].max()
    D *= np.clip(1 - (xz[:, 1:] - brow - 0.002) / 0.012, 0, 1)
    if last:  # wide open for a selfie: rest the lids a little lower
        D[LIDS, 2] -= 0.0009
    for u, l in LIP_SEAM:  # the lips part nowhere
        D[[u, l]] = D[[u, l]].mean(0)
    print("face: landmarks moved by", np.round(np.abs(D).mean(0) * 1000, 1), "mm on average, up to", np.round(np.abs(D).max(0) * 1000, 1))

    # Still points: neck, crown, back of the head and the ears.
    fixed = wc[(ids == skin_id) & ((wc[:, 1] > 0.0) | (wc[:, 2] > 1.75) | (wc[:, 2] < 1.49))]
    fixed = fixed[np.random.default_rng(0).permutation(len(fixed))[:160]]
    field = RBFInterpolator(np.r_[V, fixed], np.r_[D, np.zeros_like(fixed)], kernel="linear", smoothing=2e-4)
    eyes = [EYE_R, EYE_L]
    for o in [body, *others]:
        w = world_co(o)
        head = w[:, 2] > 1.46
        d = np.zeros_like(w)
        d[head] = field(w[head]) * np.clip((w[head, 2:] - 1.46) / 0.05, 0, 1)
        if o is body:  # eyeballs move whole, never bend
            for k in set(ids[head]) - {skin_id}:
                part = ids == k
                c = w[part].mean(0)
                e = eyes[int(np.argmin([abs(V[i, 0].mean() - c[0]) for i in eyes]))]
                sc = np.ptp((V + D)[e, 0]) / np.ptp(V[e, 0])
                sc = 1 + (sc - 1) * 0.6
                d[part] = (w[part] - c) * (sc - 1) + D[e].mean(0)
        set_world_co(o, w + d)
    return V + field(V)


def raster(body, use):
    """World position and normal of every texel of the head texture (TEX_H, TEX_W, 3), and a mask."""
    me = body.data
    wc = world_co(body)
    rot = np.array(body.matrix_world)[:3, :3]
    nr = np.array([tuple(v.normal) for v in me.vertices]) @ np.linalg.inv(rot)
    nr /= np.linalg.norm(nr, axis=1, keepdims=True)
    me.calc_loop_triangles()
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    u0, u1, v0, v1 = HEAD_UV
    px = np.c_[(uv[:, 0] - u0) / (u1 - u0) * TEX_W, (v1 - uv[:, 1]) / (v1 - v0) * TEX_H] - 0.5
    pos, nor = np.zeros((TEX_H, TEX_W, 3), np.float32), np.zeros((TEX_H, TEX_W, 3), np.float32)
    mask = np.zeros((TEX_H, TEX_W), bool)
    for t in me.loop_triangles:
        if not use[t.vertices[0]]:
            continue
        a, b, c = px[list(t.loops)]
        x0, y0 = np.maximum(np.floor(np.min([a, b, c], 0)).astype(int) - 1, 0)
        x1, y1 = np.ceil(np.max([a, b, c], 0)).astype(int) + 2
        x1, y1 = min(x1, TEX_W), min(y1, TEX_H)
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if x1 <= x0 or y1 <= y0 or abs(det) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        wb = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / det
        wcc = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / det
        W = np.dstack([1 - wb - wcc, wb, wcc])
        inside = W.min(-1) > -0.02
        vs = list(t.vertices)
        pos[y0:y1, x0:x1][inside] = (W @ wc[vs])[inside]
        nor[y0:y1, x0:x1][inside] = (W @ nr[vs])[inside]
        mask[y0:y1, x0:x1] |= inside
    return pos, nor / (np.linalg.norm(nor, axis=-1, keepdims=True) + 1e-9), mask


def poly_mask(shape, pts, soft, grow=0):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.int32(np.round(pts))], 255)
    if grow:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * abs(grow) + 1,) * 2)
        m = cv2.dilate(m, k) if grow > 0 else cv2.erode(m, k)
    m = m.astype(np.float32) / 255
    return cv2.GaussianBlur(m, (0, 0), soft) if soft else m


def blur_in(img, w, sigma):
    """Gaussian blur that only counts pixels where w > 0 (done at quarter size: it is a wide blur)."""
    h, wd = img.shape[:2]
    s = (wd // 4, h // 4)
    a = cv2.resize(img * w[..., None], s, interpolation=cv2.INTER_AREA)
    b = cv2.resize(w, s, interpolation=cv2.INTER_AREA)
    a = cv2.GaussianBlur(a, (0, 0), sigma / 4)
    b = cv2.GaussianBlur(b, (0, 0), sigma / 4)[..., None]
    return cv2.resize(a / np.maximum(b, 1e-4), (wd, h), interpolation=cv2.INTER_LINEAR)


def photo_layer(ph, T, pos, nor, mask):
    """The photo laid on the head: linear colour and how well each texel is seen."""
    rgb, lm = ph["rgb"], ph["lm"][:468]
    fw = np.linalg.norm(lm[FACE_W[0], :2] - lm[FACE_W[1], :2])
    # Crop to the face; work at no more than ~1200 px across it.
    x0, y0 = np.maximum((lm[:, :2].min(0) - 0.3 * fw).astype(int), 0)
    x1, y1 = (lm[:, :2].max(0) + 0.3 * fw).astype(int)
    im = rgb[y0:y1, x0:x1]
    L = lm[:, :2] - [x0, y0]
    # Hair over the forehead and temples: clearly darker than the skin, above the eyes.
    grey = cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY), (0, 0), fw / 200).astype(np.float32)
    cheek = np.median([grey[tuple(np.int32(L[i][::-1]))] for i in (50, 280, 205, 425, 4)])
    brow_top = L[BROW_R + BROW_L]
    zone = np.zeros(im.shape[:2], np.uint8)
    zone[: int(np.median(L[EYE_R + EYE_L, 1]))] = 1
    for b, e in ((BROW_R, EYE_R), (BROW_L, EYE_L)):  # brows and eyes are dark but belong
        zone[poly_mask(im.shape, cv2.convexHull(np.float32(np.r_[L[b], L[e]]))[:, 0], 0, int(fw * 0.012)) > 0] = 0
    hair = ((grey < ph.get("hair", 0.55) * cheek) & (zone > 0)).astype(np.uint8)
    hair = cv2.morphologyEx(hair, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    hair = cv2.dilate(hair, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(fw * 0.035) | 1,) * 2))
    # Nothing from higher up the forehead than just over the brows: stray hairs and their shadows cross it.
    ax = L[EYE_L].mean(0) - L[EYE_R].mean(0)
    ax /= np.linalg.norm(ax)
    upv = np.array([ax[1], -ax[0]])
    Y, X = np.mgrid[0 : im.shape[0], 0 : im.shape[1]].astype(np.float32)
    above = X * upv[0] + Y * upv[1] - (brow_top @ upv).max()
    forehead = np.clip(1 - (above / fw + 0.01) / 0.05, 0, 1)
    seen = forehead * poly_mask(im.shape, L[OVAL], fw * 0.02, -int(fw * 0.035)) * (1 - cv2.GaussianBlur(hair.astype(np.float32), (0, 0), fw * 0.012))
    # Where each texel looks in the photo: the landmarks tie 3D points to pixels.
    to_px = RBFInterpolator(T, L, kernel="thin_plate_spline", smoothing=1e-7)
    face = mask & (pos[..., 1] < 0.02) & (pos[..., 2] > 1.49)
    ys, xs = np.nonzero(face)
    step = (ys % 4 == 0) & (xs % 4 == 0)
    grid = np.zeros((TEX_H, TEX_W, 2), np.float32)
    # The map is smooth: evaluate every 4th texel, fill in between from a local fit in 3D.
    P = pos[ys, xs]
    coarse = to_px(P[step]).astype(np.float32)
    lin3 = np.c_[P[step], np.ones(step.sum())]
    A = np.linalg.lstsq(lin3, coarse, rcond=None)[0]
    gw = np.zeros((TEX_H // 4 + 1, TEX_W // 4 + 1), np.float32)
    gr = np.zeros((TEX_H // 4 + 1, TEX_W // 4 + 1, 2), np.float32)
    gw[ys[step] // 4, xs[step] // 4] = 1
    gr[ys[step] // 4, xs[step] // 4] = coarse - lin3 @ A
    M = np.float32([[0.25, 0, 0], [0, 0.25, 0]])
    flags = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    up = cv2.warpAffine(gr, M, (TEX_W, TEX_H), flags=flags)
    upw = cv2.warpAffine(gw, M, (TEX_W, TEX_H), flags=flags)
    grid[face] = (np.c_[P, np.ones(len(P))] @ A + (up / np.maximum(upw, 1e-3)[..., None])[face]).astype(np.float32)
    # Sample a copy blurred to the texture's own resolution.
    k = max(0.0, fw / 750 - 0.6)
    src = cv2.GaussianBlur(im, (0, 0), k) if k > 0.3 else im
    col = cv2.remap(src, grid[..., 0], grid[..., 1], cv2.INTER_CUBIC).astype(np.float32) / 255
    w = cv2.remap(seen, grid[..., 0], grid[..., 1], cv2.INTER_LINEAR)
    # The direction the camera sees the head from, in the head's frame.
    q = in_head_frame(ph["lm"][:468], 0)
    a, b = q - q.mean(0), T - T.mean(0)
    u, _, vt = np.linalg.svd(b.T @ a)
    view = u @ vt @ np.array([0, -1.0, 0])
    facing = np.clip((nor @ view - 0.2) / 0.45, 0, 1)
    print("face: photo seen from", np.round(view, 2))
    return to_lin(col), (w * facing * face).astype(np.float32)


def uv_places(T, pos, mask):
    """Where each landmark falls in the texture."""
    ys, xs = np.nonzero(mask & (pos[..., 1] < 0.0) & (pos[..., 2] > 1.49))
    d, i = cKDTree(pos[ys, xs]).query(T)
    P = np.c_[xs[i], ys[i]].astype(np.float32)
    return P


def paint(base, T, photos, pos, nor, mask, tone, even=0.9):
    """The head texture. base: the character's own, sRGB 0-1; tone: the skin colour, linear."""
    P = uv_places(T, pos, mask)
    shape = (TEX_H, TEX_W)
    unit = np.linalg.norm(P[FACE_W[0]] - P[FACE_W[1]])
    hull = lambda i, soft, grow: poly_mask(shape, cv2.convexHull(P[i])[:, 0], soft, grow)
    g = int(unit * 0.02)
    features = np.maximum.reduce([hull(BROW_R, 0, g), hull(BROW_L, 0, g), hull(EYE_R, 0, g), hull(EYE_L, 0, g),
                                  poly_mask(shape, P[LIPS], 0, g), hull([98, 97, 2, 326, 327], 0, g // 2)])
    plain = (1 - features) * mask

    b = to_lin(base)
    lum = b.mean(-1)
    mouth = cv2.GaussianBlur(((b[..., 0] > 3.5 * b[..., 1]) & (lum < 0.12)).astype(np.float32), (0, 0), 3)[..., None]
    inner = b
    grey = lum[..., None] / tone.mean() * tone
    b = b * 0.35 + grey * 0.65  # the base character's flushed ears and yellow neck go to the new skin's hue
    base_hair = np.clip((0.16 - cv2.GaussianBlur(lum, (0, 0), 6)) / 0.10, 0, 1) * (pos[..., 2] > 1.69)
    scalp = hair_amount(pos, 0.016) * mask
    skinlike = plain * (scalp < 0.05) * (base_hair < 0.05)
    low = blur_in(b, skinlike.astype(np.float32), unit * 0.10)
    ears = (np.abs(pos[..., 0]) > 0.078).astype(np.float32)
    ears = cv2.GaussianBlur(ears, (0, 0), 10)[..., None]
    allmean = b[skinlike > 0].mean(0)
    low = np.maximum(low, allmean * 0.2)
    flat = b * (tone / low) * (1 - ears) + b * (tone / allmean) * ears
    hair_c = np.array([0.012, 0.009, 0.007], np.float32)
    flat = np.where(base_hair[..., None] > 0.02, flat * (1 - base_hair[..., None]) + tone * base_hair[..., None], flat)
    stubble = cv2.GaussianBlur(np.random.default_rng(1).random(shape).astype(np.float32), (0, 0), 1.2)
    scalp = np.clip(scalp + (stubble - 0.5) * 3 * scalp * (1 - scalp), 0, 1).astype(np.float32)
    acc = flat * (1 - scalp[..., None]) + hair_c * scalp[..., None]
    for ph in sorted(photos, key=lambda p: p["colour"]):  # the best photo last, on top
        if not ph["colour"]:
            continue
        c, w = photo_layer(ph, T, pos, nor, mask)
        w = w * min(1.0, ph["colour"])
        if ph.get("skip_mouth"):  # a smile painted on a closed mouth looks wrong
            w = w * (1 - poly_mask(shape, P[LIPS], unit * 0.05, int(unit * 0.09)))
        sure = ((w > 0.3) * plain).astype(np.float32)
        low = blur_in(c, sure, unit * 0.06)
        level = c[sure > 0].mean(0)
        # Colour cast and shading go; what is finer than the blur stays, at the photo's own contrast.
        ll, lv = low.mean(-1, keepdims=True), level.mean()
        lit = low / np.maximum(ll, 1e-4) * (ll / lv) ** even * lv
        c = c / np.maximum(lit, 1e-3) * tone
        # Tame shine: highlights belong to the game's light, not the texture.
        y = c.mean(-1, keepdims=True) / tone.mean()
        soft = np.where(y > 1.12, 1.12 + (y - 1.12) * 0.35, y)
        c = c * soft / np.maximum(y, 1e-3)
        w = np.clip(w, 0, 1)[..., None]
        acc = acc * (1 - w) + c * w
    acc = acc * (1 - mouth) + inner * mouth  # inside the mouth stays as it was
    lip = poly_mask(shape, P[LIPS], unit * 0.01, 0)[..., None] * 0.45
    acc = acc * (1 - lip) + acc.mean(-1, keepdims=True) / tone.mean() * tone * lip  # a phone's lips are too pink
    # The dark line between a photo's lips never falls quite on the mesh's own; the mesh shades its own.
    inside = poly_mask(shape, P[LIPS], unit * 0.006, 0)[..., None]
    y = acc.mean(-1, keepdims=True)
    floor = tone.mean() * 0.42
    acc = acc * (1 - inside) + acc * np.maximum(1, floor / np.maximum(y, 1e-3)) * inside
    out = to_srgb(acc)
    # Bleed past the island's edge so mip levels don't pick up the background.
    holes = (~mask).astype(np.uint8)
    small = blur_in(out, mask.astype(np.float32), 16)
    out[holes > 0] = small[holes > 0]
    return out


def earrings(body, arm):
    """The small studs Bhargava wears: one on each lobe."""
    wc = world_co(body)
    mat = bpy.data.materials.new("Stud")
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.86, 0.88, 0.92, 1)
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = 0.12
    inv = np.linalg.inv(np.array(arm.matrix_world))
    V, F = [], []
    for s in (-1, 1):
        ear = wc[(wc[:, 0] * s > 0.074) & (np.abs(wc[:, 1]) < 0.045) & (wc[:, 2] > 1.58) & (wc[:, 2] < 1.70)]
        low = ear[:, 2].min()
        lobe = ear[(ear[:, 2] > low + 0.004) & (ear[:, 2] < low + 0.012)]
        c = lobe[np.argmax(lobe[:, 0] * s)]
        base = len(V)
        for i in range(5):
            for k in range(8):
                a, e = 2 * np.pi * k / 8, np.pi * i / 4
                V.append(c + 0.0024 * np.array([np.cos(e), np.sin(e) * np.cos(a), np.sin(e) * np.sin(a)]))
        for i in range(4):
            for k in range(8):
                F.append((base + i * 8 + k, base + i * 8 + (k + 1) % 8, base + (i + 1) * 8 + (k + 1) % 8, base + (i + 1) * 8 + k))
    V = np.array(V)
    me = bpy.data.meshes.new("Studs")
    me.from_pydata((V @ inv[:3, :3].T + inv[:3, 3]).tolist(), [], F)
    me.materials.append(mat)
    me.shade_smooth()
    ob = bpy.data.objects.new("Player_Studs", me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = arm
    ob.matrix_parent_inverse.identity()
    ob.vertex_groups.new(name="Head").add(list(range(len(V))), 1.0, "REPLACE")
    ob.modifiers.new("Armature", "ARMATURE").object = arm

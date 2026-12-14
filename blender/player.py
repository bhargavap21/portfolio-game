"""Build the player's body: a Mixamo character re-skinned to look like Bhargava.

    python -I blender/player.py --fbx <Ch42_nonPBR.fbx> --photo <front photo, any format PIL reads> \
        [--out public/models/people/player.glb]

The photo is a personal file: it is read from wherever it sits and never copied into the repo.
Only the textures it produces end up in player.glb.

What it does, on top of the plain conversion in people.py:
- removes the base character's tattoos (inpainted from the surrounding skin);
- sets every bit of skin to the tone measured on the photo's cheeks;
- projects the face from the photo onto the head, front-facing triangles only, faded out at the
  hairline, ears and jaw so it blends into the body texture, with the base mouth kept (a painted
  smile on a closed mesh mouth looks wrong up close);
- makes the T-shirt plain white, and replaces the straight hair with a head of dark curls (a short
  cap for the faded sides, loose curls on top and a fringe over the forehead), from the side and
  back photos.

Height and build are not baked in: the anims move the hips in absolute metres, so the body is scaled
as a whole at run time (PLAYER_SCALE in components/game/Human.tsx).

Landmarks: MESH_LM and PHOTO_LM are the same face points on the base mesh (front view, metres) and on
are the same points on the photo, as fractions of its width and height; measure them again for a new
photo (--eyes-mouth x1,y1,x2,y2,x3,y3).
"""
import argparse
import os
import sys

import bpy
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from people import import_fbx, strip_prefixes  # noqa: E402

# Landmarks: the same points on the base mesh seen from the front (x, z in metres) and on the photo
# (fractions of its width and height). They drive both the reshaping of the head and the projection.
MESH_LM = {
    "leye": (-0.030, 1.651), "reye": (0.031, 1.651),
    "leo": (-0.045, 1.651), "lei": (-0.016, 1.649), "rei": (0.016, 1.649), "reo": (0.046, 1.651),
    "lbrow": (-0.030, 1.6675), "rbrow": (0.031, 1.6675),
    "nose": (0.0, 1.6075),
    "lmc": (-0.0225, 1.576), "rmc": (0.0225, 1.576), "ulip": (0.0, 1.5825), "llip": (0.0, 1.5675),
    "chin": (0.0, 1.530), "lcheek": (-0.0625, 1.575), "rcheek": (0.0625, 1.575),
    "ljaw": (-0.050, 1.545), "rjaw": (0.050, 1.545),
}
# Bhargava's photo (4284 x 5712).
PHOTO_LM = {
    "leye": (0.4500, 0.4916), "reye": (0.5349, 0.4912),
    "leo": (0.4327, 0.4924), "lei": (0.4666, 0.4933), "rei": (0.5177, 0.4924), "reo": (0.5516, 0.4912),
    "lbrow": (0.4483, 0.4720), "rbrow": (0.5405, 0.4720),
    "nose": (0.4944, 0.5278),
    "lmc": (0.4444, 0.5553), "rmc": (0.5405, 0.5541), "ulip": (0.4944, 0.5449), "llip": (0.4944, 0.5720),
    "chin": (0.4944, 0.6040), "lcheek": (0.4055, 0.5582), "rcheek": (0.5832, 0.5582),
    "ljaw": (0.4183, 0.5886), "rjaw": (0.5705, 0.5886),
}
# How far the head is reshaped toward the photo's proportions (0 keeps the base face, 1 matches).
MORPH = 0.45
# Face area to take from the photo, as an ellipse in photo fractions: centre x, y and radii.
PHOTO_FACE = (0.4944, 0.5270, 0.0833, 0.0770)
PHOTO_MOUTH = (0.4944, 0.5582, 0.0, 0.0)
SKIN_PATCHES = ((0.4444, 0.5249), (0.5444, 0.5249))  # cheeks, below each eye
SKIN_LIFT = 1.3
SHIRT = np.array([0.90, 0.90, 0.885])
HAIR = np.array([0.045, 0.036, 0.030])


def to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def img_array(img):
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    return a[::-1].copy()  # top row first, like cv2


def put_array(img, a):
    img.pixels[:] = a[::-1].ravel()
    img.update()


def diffuse_of(obj):
    mat = obj.data.materials[0]
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            link = n.inputs["Base Color"].links
            if link and link[0].from_node.type == "TEX_IMAGE":
                return link[0].from_node.image
    raise SystemExit(f"no diffuse texture on {obj.name}")


def uv_mask(obj, shape):
    h, w = shape
    m = np.zeros((h, w), np.uint8)
    uv = obj.data.uv_layers.active.data
    for p in obj.data.polygons:
        pts = np.array([[uv[i].uv[0] * w, (1 - uv[i].uv[1]) * h] for i in p.loop_indices], np.int32)
        cv2.fillPoly(m, [pts], 255)
    return cv2.dilate(m, np.ones((5, 5), np.uint8)) > 0


def world_mesh(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    m = obj.evaluated_get(dg).to_mesh()
    mw = np.array(obj.matrix_world)
    co = np.array([tuple(v.co) for v in m.vertices])
    co = (np.c_[co, np.ones(len(co))] @ mw.T)[:, :3]
    nr = np.array([tuple(v.normal) for v in m.vertices]) @ np.linalg.inv(mw[:3, :3])
    nr /= np.linalg.norm(nr, axis=1, keepdims=True) + 1e-12
    m.calc_loop_triangles()
    uv = m.uv_layers.active.data
    tris = [(list(t.vertices), [tuple(uv[i].uv) for i in t.loops]) for t in m.loop_triangles]
    return co, nr, tris


def tps_fit(src, dst):
    """Thin-plate spline from 2D points src to dst; returns a function mapping (N, 2) arrays."""
    src = np.asarray(src, float)
    dst = np.asarray(dst, float)
    n = len(src)

    def U(r):
        return np.where(r > 0, r * r * np.log(r + 1e-12), 0.0)

    K = U(np.linalg.norm(src[:, None] - src[None], axis=-1))
    P = np.c_[np.ones(n), src]
    L = np.zeros((n + 3, n + 3))
    L[:n, :n] = K + np.eye(n) * 1e-9
    L[:n, n:] = P
    L[n:, :n] = P.T
    W = np.linalg.solve(L, np.r_[dst, np.zeros((3, 2))])

    def f(q):
        q = np.atleast_2d(np.asarray(q, float))
        return U(np.linalg.norm(q[:, None] - src[None], axis=-1)) @ W[:n] + np.c_[np.ones(len(q)), q] @ W[n:]

    return f


def similarity(src, dst):
    """Least-squares scale + rotation + shift taking src to dst (Umeyama)."""
    src = np.asarray(src, float)
    dst = np.asarray(dst, float)
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    u, sv, vt = np.linalg.svd(b.T @ a)
    d = np.sign(np.linalg.det(u @ vt))
    R = u @ np.diag([1, d]) @ vt
    sc = (sv * [1, d]).sum() / (a**2).sum()
    return lambda q: (np.asarray(q, float) - ms) @ (sc * R).T + md


def reshape_head(objs, field):
    """Move every head vertex (body, lashes, hair) in x and z by the field, fading out down the neck."""
    for o in objs:
        mw = np.array(o.matrix_world)
        co = np.array([tuple(v.co) for v in o.data.vertices])
        wc = (np.c_[co, np.ones(len(co))] @ mw.T)[:, :3]
        w = np.clip((wc[:, 2] - 1.46) / 0.07, 0, 1)
        w = w * w * (3 - 2 * w)
        d = field(wc[:, [0, 2]])
        wc[:, 0] += d[:, 0] * w
        wc[:, 2] += d[:, 1] * w
        lc = (np.c_[wc, np.ones(len(wc))] @ np.linalg.inv(mw).T)[:, :3]
        o.data.vertices.foreach_set("co", lc.ravel())
        o.data.update()


def skin_to_head(ob, arm, n):
    ob.parent = arm
    ob.matrix_parent_inverse.identity()
    g = ob.vertex_groups.new(name="Head")
    g.add(list(range(n)), 1.0, "REPLACE")
    ob.modifiers.new("Armature", "ARMATURE").object = arm


def hair_material(name, rough):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.010, 0.0075, 0.006, 1)
    bsdf.inputs["Roughness"].default_value = rough
    return mat


def curls(body, arm, count=900, fringe=220, seed=7):
    """A head of tight dark curls: a short dark cap over the scalp (the faded sides), and curls on
    top, at the back and falling over the forehead, as in Bhargava's photos."""
    rng = np.random.default_rng(seed)
    mw = np.array(body.matrix_world)
    inv = np.linalg.inv(np.array(arm.matrix_world))
    co = np.array([tuple(v.co) for v in body.data.vertices])
    wc = (np.c_[co, np.ones(len(co))] @ mw.T)[:, :3]
    centre = np.array([0.0, -0.005, 1.655])
    rel = wc - centre
    dist = np.linalg.norm(rel, axis=1)
    x, y, z = rel[:, 0], rel[:, 1], rel[:, 2]
    head = (dist > 0.07) & (dist < 0.14)
    # Where hair grows: above the hairline at the front, above and behind the ears, down to the nape.
    scalp = head & ((z > 0.040) | ((y > -0.005) & (z > -0.045)) | ((np.abs(x) > 0.05) & (z > 0.012) & (y > -0.07)))
    scalp &= ~((np.abs(x) > 0.066) & (z < 0.045) & (y < 0.03))  # not the ears
    top = head & ((z > 0.045) | ((y > 0.02) & (z > -0.02)))  # curls; the sides stay short

    # The cap: the scalp's own faces, lifted 5 mm.
    nrm = rel / dist[:, None]
    idx = {}
    cv, cf = [], []
    for poly in body.data.polygons:
        vs = list(poly.vertices)
        if all(scalp[v] for v in vs):
            for v in vs:
                if v not in idx:
                    idx[v] = len(cv)
                    cv.append(wc[v] + nrm[v] * 0.005)
            cf.append(tuple(idx[v] for v in vs))
    cap = bpy.data.meshes.new("HairCap")
    cap.from_pydata([tuple(p) for p in (np.c_[np.array(cv), np.ones(len(cv))] @ inv.T)[:, :3]], [], cf)
    cap.materials.append(hair_material("HairCap", 0.8))
    for p in cap.polygons:
        p.use_smooth = True
    cob = bpy.data.objects.new("Ch42_HairCap", cap)
    bpy.context.scene.collection.objects.link(cob)
    skin_to_head(cob, arm, len(cv))

    roots = wc[top]
    rn = nrm[top]
    # The fringe: curls rooted along the front hairline that fall over the forehead.
    hairline = head & (y < -0.045) & (z > 0.045) & (z < 0.075)
    roots = np.r_[roots, wc[hairline]]
    rn = np.r_[rn, nrm[hairline]]
    n_top = int(top.sum())
    picks = np.r_[rng.integers(0, n_top, count), rng.integers(n_top, len(roots), fringe)]
    verts, faces = [], []
    SIDES, SEG = 3, 16
    for j in picks:
        n = rn[j]
        front = j >= n_top or (n[1] < -0.4 and n[2] > 0.15)
        lift = rng.uniform(0.001, 0.009)  # curls stack: some sit on the cap, some on other curls
        root = roots[j] + n * lift
        length = rng.uniform(0.035, 0.06) * (0.85 if front else 1)
        turns = rng.uniform(1.2, 1.9)
        radius = rng.uniform(0.007, 0.011)
        thick = rng.uniform(0.0022, 0.0032)
        # Mostly along the head (curls pile up rather than stick out), falling forward at the fringe.
        down = np.array([0.0, -0.8, -0.55]) if front else np.array([0.0, 0.35, -0.6])
        d = n * rng.uniform(0.05, 0.25) + down * rng.uniform(0.6, 1.0) + rng.normal(0, 0.15, 3)
        d /= np.linalg.norm(d)
        u = np.cross(d, n)
        if np.linalg.norm(u) < 1e-3:
            u = np.cross(d, [1.0, 0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(d, u)
        ph = rng.uniform(0, 2 * np.pi)
        base = len(verts)
        for i in range(SEG + 1):
            t = i / SEG
            th = ph + 2 * np.pi * turns * t
            c = root + d * length * t + radius * (np.cos(th) * u + np.sin(th) * v)
            r = thick * (1 - 0.4 * t)
            for k in range(SIDES):
                a = 2 * np.pi * k / SIDES
                verts.append(c + r * (np.cos(a) * u + np.sin(a) * v))
        for i in range(SEG):
            for k in range(SIDES):
                a0 = base + i * SIDES + k
                a1 = base + i * SIDES + (k + 1) % SIDES
                faces.append((a0, a1, a1 + SIDES, a0 + SIDES))
    me = bpy.data.meshes.new("Curls")
    me.from_pydata([tuple(p) for p in (np.c_[np.array(verts), np.ones(len(verts))] @ inv.T)[:, :3]], [], faces)
    me.materials.append(hair_material("Curls", 0.5))
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new("Ch42_Curls", me)
    bpy.context.scene.collection.objects.link(ob)
    skin_to_head(ob, arm, len(verts))
    print(f"hair: cap {len(cf)} faces, {count} curls, {len(faces) * 2} triangles")


def ellipse(shape, c, r, soft):
    h, w = shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((x / w - c[0]) / r[0]) ** 2 + ((y / h - c[1]) / r[1]) ** 2)
    return np.clip((1 - d) / soft, 0, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fbx", required=True)
    ap.add_argument("--photo", required=True)
    ap.add_argument("--out", default="public/models/people/player.glb")
    ap.add_argument("--preview", help="write the edited body texture here too, to look at")
    a = ap.parse_args()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = import_fbx(a.fbx)
    arm = next(o for o in objs if o.type == "ARMATURE")
    strip_prefixes(arm)
    if arm.animation_data:
        arm.animation_data.action = None
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    meshes = {o.name: o for o in objs if o.type == "MESH"}
    body = next(o for n, o in meshes.items() if "Body" in n)
    shirt = next(o for n, o in meshes.items() if "Shirt" in n)
    hair = next(o for n, o in meshes.items() if "Hair" in n)

    photo = cv2.cvtColor(cv2.imread(a.photo, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    ph, pw = photo.shape[:2]

    # 0. Reshape the head toward the photo's proportions: the photo's landmarks, brought into the
    #    mesh's frame by the best scale/rotation/shift, give where each mesh landmark should go.
    names = list(MESH_LM)
    M = np.array([MESH_LM[k] for k in names])
    P = np.array([(PHOTO_LM[k][0] * pw, -PHOTO_LM[k][1] * ph) for k in names])  # y up, like z
    T = M + MORPH * (similarity(P, M)(P) - M)
    # Fixed anchors around the head keep the neck, crown and ears where they are.
    anchors = np.array([[x, 1.47] for x in (-0.09, -0.05, 0.0, 0.05, 0.09)] + [[0, 1.81], [-0.07, 1.77], [0.07, 1.77], [-0.11, 1.62], [0.11, 1.62]])
    field = tps_fit(np.r_[M, anchors], np.r_[T - M, np.zeros_like(anchors)])
    heads = [o for n, o in meshes.items() if any(k in n for k in ("Body", "Eyelash"))]
    reshape_head(heads, field)
    print("landmarks moved by up to", round(float(np.abs(T - M).max()) * 1000, 1), "mm")
    # Projection: from the reshaped mesh (landmarks now at T) back to photo pixels.
    to_photo_tps = tps_fit(T, np.c_[P[:, 0], -P[:, 1]])

    img = diffuse_of(body)
    tex = img_array(img)
    rgb = tex[..., :3]
    H, W = rgb.shape[:2]
    skin = uv_mask(body, (H, W))
    face_box = np.zeros((H, W), bool)
    face_box[: int(0.32 * H), int(0.5 * W):] = True  # the face island: eyebrows, eyes, lips are not ink
    face_box[int(0.2 * H): int(0.32 * H), int(0.3 * W): int(0.5 * W)] = True  # eyeballs and mouth

    # 1. Tattoos: marks that stand out from the local skin colour, outside the face, painted over.
    #    Found and filled at 1024 (a big median is slow at 4096), pasted back only where there was ink.
    u8 = (np.clip(rgb, 0, 1) * 255).astype(np.uint8)
    s = 1024
    small = cv2.resize(u8, (s, s), interpolation=cv2.INTER_AREA)
    med = np.dstack([cv2.medianBlur(small[..., c], 51) for c in range(3)])
    dev = np.abs(small.astype(int) - med.astype(int)).sum(-1)
    keep = cv2.resize((skin & ~face_box).astype(np.uint8), (s, s), interpolation=cv2.INTER_NEAREST) > 0
    ink = ((dev > 24) & keep).astype(np.uint8) * 255
    ink = cv2.dilate(ink, np.ones((5, 5), np.uint8))
    fixed = cv2.inpaint(small, ink, 6, cv2.INPAINT_TELEA)
    fixed = cv2.GaussianBlur(fixed, (0, 0), 1.2)
    big = cv2.resize(fixed, (W, H), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
    m = cv2.GaussianBlur(cv2.resize(ink, (W, H), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255, (0, 0), 3)[..., None]
    rgb = rgb * (1 - m) + big * m
    print("ink pixels (1024 scale):", int((ink > 0).sum()))

    # 2. Skin tone: scale the base skin, in linear light, to the photo's cheeks.
    pr = int(0.006 * pw)
    target = np.mean([photo[int(y * ph) - pr: int(y * ph) + pr, int(x * pw) - pr: int(x * pw) + pr].reshape(-1, 3).mean(0)
                      for x, y in SKIN_PATCHES], axis=0)
    cheek = rgb[int(0.17 * H): int(0.21 * H), int(0.60 * W): int(0.66 * W)].reshape(-1, 3).mean(0)
    gain = to_lin(target) / np.maximum(to_lin(cheek), 1e-4)
    print("skin: photo", np.round(target * 255), "base", np.round(cheek * 255), "gain", np.round(gain, 2))
    tone = skin.copy()
    tone[int(0.2 * H): int(0.32 * H), int(0.3 * W): int(0.5 * W)] = False  # keep the eyeballs as they are
    rgb[tone] = to_srgb(to_lin(rgb[tone]) * gain)

    # 3. The face: front-facing head triangles take their colour from the photo.
    weight = ellipse((ph, pw), PHOTO_FACE[:2], PHOTO_FACE[2:], 0.25)
    if PHOTO_MOUTH[2]:
        weight *= 1 - ellipse((ph, pw), PHOTO_MOUTH[:2], PHOTO_MOUTH[2:], 0.6)
    src_img = np.dstack([photo, weight]).astype(np.float32)
    co, nr, tris = world_mesh(body)
    acc = np.zeros((H, W, 4), np.float32)
    for vs, uvs in tris:
        p = co[vs]
        if p[:, 2].min() < 1.45:
            continue
        facing = -nr[vs, 1].mean()  # the face looks down -y
        if facing < 0.25:
            continue
        f = float(np.clip((facing - 0.25) / 0.4, 0, 1))
        sp = np.float32(to_photo_tps(p[:, [0, 2]]))
        dp = np.float32([[u * W, (1 - v) * H] for u, v in uvs])
        x0, y0 = np.floor(dp.min(0)).astype(int) - 1
        x1, y1 = np.ceil(dp.max(0)).astype(int) + 2
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
        if x1 <= x0 or y1 <= y0:
            continue
        M = cv2.getAffineTransform(sp, dp - np.float32([x0, y0]))
        patch = cv2.warpAffine(src_img, M, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        tri = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.fillConvexPoly(tri, np.int32(np.round(dp - [x0, y0])), 1)
        cv2.fillConvexPoly(tri, np.int32(np.round(dp - [x0, y0])), 1, lineType=cv2.LINE_8)
        sel = tri > 0
        region = acc[y0:y1, x0:x1]
        region[sel, :3] = patch[sel, :3]
        region[sel, 3] = patch[sel, 3] * f
    acc[..., 3] = cv2.GaussianBlur(acc[..., 3], (0, 0), W / 1024)
    w = acc[..., 3:4]
    rgb = rgb * (1 - w) + acc[..., :3] * w

    # The photo was taken in flat, bright overcast light; the game's sun and sky darken skin more than
    # that, so lift all of it a little (face included) to read as the same tone in the city.
    rgb[tone] = to_srgb(to_lin(rgb[tone]) * SKIN_LIFT)
    tex[..., :3] = np.clip(rgb, 0, 1)
    put_array(img, tex)
    if a.preview:
        cv2.imwrite(a.preview, cv2.cvtColor((tex[..., :3] * 255).astype(np.uint8), cv2.COLOR_RGB2BGR))

    # 4. Plain white T-shirt: keep the fabric's light and shade, drop its colour and print.
    sm = uv_mask(shirt, (H, W))
    t2 = img_array(img)
    v = t2[..., :3].max(-1)
    cloth = np.median(t2[sm, :3], axis=0)
    printed = np.abs(t2[..., :3] - cloth).sum(-1) > 0.18
    ref = float(np.median(v[sm & ~printed]))
    v = np.where(printed, ref, v)
    shade = np.clip(cv2.GaussianBlur(v, (0, 0), W / 1024) / ref, 0.75, 1.06)
    t2[sm, :3] = SHIRT * shade[sm, None]
    put_array(img, t2)
    # The print is also embossed in the normal, gloss and specular maps: flatten it there.
    flat = cv2.dilate((printed & sm).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    soft = cv2.GaussianBlur(flat.astype(np.float32), (0, 0), 4)[..., None]
    for n in body.data.materials[0].node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image and n.image != img and tuple(n.image.size) == (W, H):
            o = img_array(n.image)
            fill = np.median(o[sm & ~flat], axis=0)
            o = o * (1 - soft) + fill * soft
            put_array(n.image, o)

    # 5. Hair: near-black, and a little fuller (curly hair stands off the head).
    himg = diffuse_of(hair)
    ht = img_array(himg)
    solid = ht[..., 3] > 0.5
    base = ht[solid, :3].mean(0)
    ht[..., :3] = to_srgb(to_lin(ht[..., :3]) * (to_lin(HAIR) / np.maximum(to_lin(base), 1e-4)))
    put_array(himg, ht)
    # The base character's straight hair is replaced by the curls below (its lashes stay).
    bpy.data.objects.remove(hair, do_unlink=True)

    # 6. Curls: Bhargava's hair is a full head of tight dark curls, which no Mixamo body has.
    #    Grow a few hundred small helical tubes from the scalp, skinned to the head bone.
    curls(body, arm)

    # Textures: the face texture stays sharper than the rest.
    for im in bpy.data.images:
        limit = 2048 if im == img else 1024
        if max(im.size) > limit:
            s = limit / max(im.size)
            im.scale(max(1, int(im.size[0] * s)), max(1, int(im.size[1] * s)))

    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=a.out,
        export_format="GLB",
        export_image_format="WEBP",
        export_animations=False,
        export_skins=True,
        export_apply=False,
        export_yup=True,
    )
    print(f"wrote {a.out} ({os.path.getsize(a.out) // 1024} KB)")


if __name__ == "__main__":
    main()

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
- makes the T-shirt plain white and the hair near-black and fuller.

Height and build are not baked in: the anims move the hips in absolute metres, so the body is scaled
as a whole at run time (PLAYER_SCALE in components/game/Human.tsx).

Landmarks: MESH_* are where Ch42's eyes and mouth sit seen from the front, in metres (x, z). PHOTO_*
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

MESH_LEFT_EYE = (-0.030, 1.651)
MESH_RIGHT_EYE = (0.031, 1.651)
MESH_MOUTH = (0.0, 1.575)
# Bhargava's photo (4284 x 5712): image-left eye, image-right eye, mouth centre.
PHOTO_POINTS = (0.4488, 0.4924, 0.5388, 0.4924, 0.4944, 0.5570)
# Face area to take from the photo, as an ellipse in photo fractions: centre x, y and radii.
PHOTO_FACE = (0.4944, 0.5270, 0.0833, 0.0770)
PHOTO_MOUTH = (0.4944, 0.5582, 0.0, 0.0)
SKIN_PATCHES = ((0.4444, 0.5249), (0.5444, 0.5249))  # cheeks, below each eye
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
    ap.add_argument("--eyes-mouth", help="x1,y1,x2,y2,x3,y3 as photo fractions")
    ap.add_argument("--preview", help="write the edited body texture here too, to look at")
    a = ap.parse_args()
    pts = [float(v) for v in a.eyes_mouth.split(",")] if a.eyes_mouth else PHOTO_POINTS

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
    sx, sy = pw, ph
    src = np.float32([[MESH_LEFT_EYE[0], MESH_LEFT_EYE[1]], [MESH_RIGHT_EYE[0], MESH_RIGHT_EYE[1]], [MESH_MOUTH[0], MESH_MOUTH[1]]])
    dst = np.float32([[pts[0] * sx, pts[1] * sy], [pts[2] * sx, pts[3] * sy], [pts[4] * sx, pts[5] * sy]])
    to_photo = cv2.getAffineTransform(src, dst)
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
        sp = np.float32([to_photo @ np.array([q[0], q[2], 1.0]) for q in p])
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
    mw = np.array(hair.matrix_world)
    inv = np.linalg.inv(mw)
    hc = np.array([tuple(v.co) for v in hair.data.vertices])
    wc = (np.c_[hc, np.ones(len(hc))] @ mw.T)[:, :3]
    centre = np.array([0.0, -0.02, 1.64])
    wc = centre + (wc - centre) * np.array([1.12, 1.10, 1.07])
    lc = (np.c_[wc, np.ones(len(wc))] @ inv.T)[:, :3]
    hair.data.vertices.foreach_set("co", lc.ravel())
    hair.data.update()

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

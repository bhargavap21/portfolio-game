"""Build the player's body: a Mixamo character re-made to look like Bhargava.

    python -I blender/player.py --fbx <Ch42_nonPBR.fbx> --neutral <close photo, mouth closed> \
        --front <front photo from further away> [--more <frame> ...] --landmarker <face_landmarker.task> \
        [--out public/models/people/player.glb]

Photos in any format OpenCV reads (convert HEIC first). They are personal files: they are read from
wherever they sit and never copied into the repo; only the textures made from them end up in player.glb.

On top of the plain conversion in people.py:
- face.py reshapes the head to the photos' proportions and paints the skin from them, on a texture of
  the head's own;
- the base character's tattoos are inpainted and the rest of the skin set to the same tone;
- hair.py replaces the straight hair with loose dark curls;
- the T-shirt is plain white, and the shine the old gloss maps gave skin and cloth is gone.

Needs, besides bpy: opencv-python-headless, scipy, mediapipe.

Height and build are not baked in: the anims move the hips in absolute metres, so the body is scaled
as a whole at run time (PLAYER_SCALE in components/game/Human.tsx).
"""
import argparse
import os
import sys

import bpy
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import face  # noqa: E402
import hair as curls  # noqa: E402
from people import import_fbx, strip_prefixes  # noqa: E402

# Where to read the skin tone: over both cheeks, from the photo taken in flat daylight (landmark numbers).
CHEEKS = (50, 280, 205, 425, 123, 352, 187, 411)
SKIN_LIFT = 1.35
SHIRT = np.array([0.90, 0.90, 0.885])
ROUGH_SKIN, ROUGH_CLOTH = 0.56, 0.88


to_lin, to_srgb = face.to_lin, face.to_srgb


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


def new_image(name, a, data=False):
    """An image from (H, W, 3) sRGB values 0-1, top row first."""
    h, w = a.shape[:2]
    im = bpy.data.images.new(name, w, h, is_data=data)
    im.pixels[:] = np.dstack([a, np.ones((h, w))])[::-1].astype(np.float32).ravel()
    im.pack()
    return im


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def unlink(mat, *inputs):
    for name in inputs:
        for link in list(principled(mat).inputs[name].links):
            mat.node_tree.links.remove(link)


def read_photo(path, landmarker, **use):
    im = cv2.imread(path, cv2.IMREAD_COLOR)
    if im is None:
        raise SystemExit(f"cannot read {path}")
    rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB)
    return dict(rgb=rgb, lm=landmarker(rgb), **use)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fbx", required=True)
    ap.add_argument("--neutral", required=True, help="close photo, mouth closed: most of the face's colour")
    ap.add_argument("--front", required=True, help="front photo from 1.5 m or more: proportions and skin tone")
    ap.add_argument("--more", nargs="*", default=[], help="more front views, mouth closed (video frames): proportions only")
    ap.add_argument("--landmarker", required=True, help="MediaPipe's face_landmarker.task")
    ap.add_argument("--out", default="public/models/people/player.glb")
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

    # 0. The head's shape. dist is roughly how far each camera was, in face widths (see face.py).
    find = face.Landmarker(a.landmarker)
    neutral = read_photo(a.neutral, find, dist=3.5, shape=1, mouth=1, nose=0.5, colour=1)
    front = read_photo(a.front, find, dist=10, shape=1, mouth=0, nose=0.4, colour=0.9, skip_mouth=True)
    photos = [neutral, front] + [read_photo(p, find, dist=4.5, shape=0.35, mouth=0.35, nose=0.2, colour=0) for p in a.more]
    lashes = [o for n, o in meshes.items() if "Eyelash" in n]
    T = face.fit_shape(body, lashes, find, photos)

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

    # 2. Skin tone: the daylight photo's cheeks, lifted a little because the game's sun and sky darken
    #    skin more than flat overcast light does. The base skin is scaled to it, in linear light.
    r = int(0.03 * np.linalg.norm(front["lm"][234, :2] - front["lm"][454, :2]))

    def cheeks(ph):
        spots = [ph["rgb"][int(y) - r: int(y) + r, int(x) - r: int(x) + r] for x, y in ph["lm"][list(CHEEKS), :2]]
        return np.mean([to_lin(p.reshape(-1, 3) / 255).mean(0) for p in spots], axis=0)

    # Overcast light is blue and lamplight is orange; the hue is taken between the two.
    seen, warm = cheeks(front), cheeks(neutral)
    tone = (seen * 0.55 + warm / warm.mean() * seen.mean() * 0.45) * SKIN_LIFT
    tone = tone.astype(np.float32)
    head_base = cv2.resize(rgb[: round((1 - face.HEAD_UV[2]) * H), int(face.HEAD_UV[0] * W):],
                           (face.TEX_W, face.TEX_H), interpolation=cv2.INTER_AREA)
    cheek = rgb[int(0.17 * H): int(0.21 * H), int(0.60 * W): int(0.66 * W)].reshape(-1, 3).mean(0)
    hands = np.zeros((H, W), bool)
    hands[int(0.33 * H): int(0.48 * H), int(0.55 * W):] = True
    limbs = skin & ~face_box
    for part in (limbs & hands, limbs & ~hands):  # arms, legs and hands differ in the base; level them
        gain = tone / np.maximum(np.median(to_lin(rgb[part]), axis=0), 1e-4)
        rgb[part] = to_srgb(to_lin(rgb[part]) * gain)
    print("skin: photo", np.round(to_srgb(seen) * 255), "base cheek", np.round(cheek * 255), "used", np.round(to_srgb(tone) * 255))
    tex[..., :3] = np.clip(rgb, 0, 1)
    put_array(img, tex)

    # 3. The face, on the head's own texture.
    ids = face.islands(body.data)
    wc = face.world_co(body)
    is_head = ids == ids[np.argmax(wc[:, 2])]
    pos, nor, mask = face.raster(body, is_head)
    painted = face.paint(head_base, T, photos, pos, nor, mask, tone)

    # 4. Plain white T-shirt: keep the fabric's light and shade, drop its colour and print.
    t2 = img_array(img)
    # Its own red runs past the seams in the texture: take that too, or it shows as a thin red line.
    spill = (t2[..., 0] > 0.45) & (t2[..., 1] < 0.25) & ~skin
    sm = uv_mask(shirt, (H, W)) | spill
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

    # 5. Materials. The FBX's gloss map lands in roughness upside down, which made skin and cloth shine
    #    like wet plastic: plain values instead, one for skin and one for everything worn.
    mat = body.data.materials[0]
    rough = np.where(skin & ~sm, ROUGH_SKIN, ROUGH_CLOTH).astype(np.float32)
    # Dark brown eyes.
    eyes = np.zeros((H, W), bool)
    eyes[int(0.21 * H): int(0.31 * H), int(0.31 * W): int(0.51 * W)] = True  # their part of the UV square
    eyes &= skin
    t2 = img_array(img)
    iris = cv2.GaussianBlur((eyes & (t2[..., :3].max(-1) < 0.42)).astype(np.float32), (0, 0), 6)[..., None]
    t2[eyes, :3] *= [1.0, 0.95, 0.87]  # the sky tints the whites blue; start them warmer
    t2[..., :3] = to_srgb(to_lin(t2[..., :3]) * (1 - iris * (1 - np.array([0.42, 0.34, 0.30]))))
    put_array(img, t2)
    rough = cv2.resize(rough, (512, 512), interpolation=cv2.INTER_AREA)
    unlink(mat, "Roughness", "Specular IOR Level")
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = new_image("Rough", np.dstack([rough] * 3), data=True)
    mat.node_tree.links.new(node.outputs["Color"], principled(mat).inputs["Roughness"])
    head_mat = mat.copy()
    head_mat.name = "Head"
    unlink(head_mat, "Roughness")
    principled(head_mat).inputs["Roughness"].default_value = ROUGH_SKIN
    u0, u1, v0, v1 = face.HEAD_UV
    for n in head_mat.node_tree.nodes:
        if n.type != "TEX_IMAGE" or not n.outputs["Color"].links:
            continue
        if n.image == img:
            n.image = new_image("HeadSkin", painted)
        else:  # the normal map: the same crop
            o = img_array(n.image)
            crop = o[: round((1 - v0) * o.shape[0]), int(u0 * o.shape[1]):, :3]
            n.image = new_image("HeadNormal", cv2.resize(crop, (1024, 656), interpolation=cv2.INTER_AREA), data=True)
    body.data.materials.append(head_mat)
    # Less mirror than the default everywhere on the head, and least on the eyes: at full strength they
    # reflect the whole sky and look blue.
    principled(head_mat).inputs["Specular IOR Level"].default_value = 0.3
    eye_mat = mat.copy()
    eye_mat.name = "Eyes"
    unlink(eye_mat, "Roughness")
    principled(eye_mat).inputs["Roughness"].default_value = 0.22
    principled(eye_mat).inputs["Specular IOR Level"].default_value = 0.14
    body.data.materials.append(eye_mat)
    uv = body.data.uv_layers.active.data
    for p in body.data.polygons:
        if wc[p.vertices[0], 2] > 1.6 and not is_head[p.vertices[0]]:
            p.material_index = 2
        if is_head[p.vertices[0]]:
            p.material_index = 1
            for i in p.loop_indices:
                u, v = uv[i].uv
                uv[i].uv = ((u - u0) / (u1 - u0), (v - v0) / (v1 - v0))

    # 6. Hair and ear studs.
    bpy.data.objects.remove(hair, do_unlink=True)
    curls.grow(body, arm, wc, [tuple(p.vertices) for p in body.data.polygons if is_head[p.vertices[0]]])
    face.earrings(body, arm)

    # Textures: the head's stays sharper than the rest.
    for im in bpy.data.images:
        limit = 2048 if im.name.startswith("HeadSkin") else 1024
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

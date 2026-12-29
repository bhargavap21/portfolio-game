"""Facade trim textures: a 4 x 4 bay wall section (12 m x 14 m) per style, modelled in 3D and baked
to albedo (with baked ambient occlusion), tangent normal, roughness and a lit-window emissive mask.
The game maps them onto building boxes at world scale, so every tower gets real window depth."""
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import attach_bake_target, box, flat, new_image, node_mat, pixels, reset, save, set_pixels  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "textures", "facade")
RES = int(os.environ.get("RES", "1024"))
W, H = 12.0, 14.0
BAYS, FLOORS = 4, 4
BW, FH = W / BAYS, H / FLOORS


CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache", "polyhaven", "textures")
# style: (Poly Haven texture, metres per texture tile, tint)
SCANS = {
    "brick": ("red_brick_03", 2.2, (1.0, 1.0, 1.0)),
    "concrete": ("concrete_wall_008", 3.0, (1.0, 1.0, 1.0)),
    "stucco": ("beige_wall_001", 2.5, (1.0, 0.95, 0.88)),
    "glass": ("concrete_tile_facade", 3.0, (1.0, 1.0, 1.0)),
    "darkbrick": ("dark_brick_wall", 2.2, (1.0, 1.0, 1.0)),
    "redbrick": ("large_red_bricks", 2.4, (0.95, 0.9, 0.88)),
}
_origin = None


def wall_material(style):
    """A scanned wall at real scale, mapped from one shared origin so the wall pieces line up."""
    global _origin
    try:
        alive = _origin is not None and _origin.name in bpy.data.objects
    except ReferenceError:  # the scene was reset between styles
        alive = False
    if not alive:
        _origin = bpy.data.objects.new("uv_origin", None)
        bpy.context.scene.collection.objects.link(_origin)
    src, metres, tint = SCANS[style]
    m, nt, b = node_mat(f"wall_{style}")
    N, L = nt.nodes, nt.links
    coord = N.new("ShaderNodeTexCoord")
    coord.object = _origin
    mp = N.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / metres, 1 / metres, 1 / metres)
    L.new(coord.outputs["Object"], mp.inputs["Vector"])

    def tex(name, non_color=False):
        t = N.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(CACHE, src, f"{name}.jpg"), check_existing=True)
        if non_color:
            t.image.colorspace_settings.name = "Non-Color"
        L.new(mp.outputs["Vector"], t.inputs["Vector"])
        return t

    diff = tex("Diffuse")
    mul = N.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    L.new(diff.outputs["Color"], mul.inputs["A"])
    mul.inputs["B"].default_value = (*tint, 1)
    L.new(mul.outputs["Result"], b.inputs["Base Color"])
    arm = tex("arm", True)
    sep = N.new("ShaderNodeSeparateColor")
    L.new(arm.outputs["Color"], sep.inputs["Color"])
    L.new(sep.outputs["Green"], b.inputs["Roughness"])
    nrm = tex("nor_gl", True)
    nm = N.new("ShaderNodeNormalMap")
    L.new(nrm.outputs["Color"], nm.inputs["Color"])
    L.new(nm.outputs["Normal"], b.inputs["Normal"])
    if style == "glass":
        b.inputs["Metallic"].default_value = 0.2
    m["disp"] = os.path.join(CACHE, src, "Displacement.jpg")
    m["metres"] = metres
    return m


def build(style, rng):
    wall = wall_material(style)
    dark_frames = style in ("glass", "concrete", "darkbrick")
    frame = flat("frame", (0.06, 0.06, 0.07) if dark_frames else (0.82, 0.8, 0.76), rough=0.4, metal=0.5)
    sill = flat("sill", (0.62, 0.6, 0.56), rough=0.75)
    dark = flat("glass_dark", (0.04, 0.05, 0.07), rough=0.05, metal=0.3)
    blind = flat("glass_blind", (0.55, 0.52, 0.45), rough=0.6)
    curtain = flat("glass_curtain", (0.36, 0.33, 0.29), rough=0.8)
    # Lit rooms differ: warm lamps, cool screens, a TV's blue.
    lit_warm = flat("glass_lit", (1.0, 0.8, 0.5), rough=0.3, emit=(1.0, 0.72, 0.42), emit_strength=3.0)
    lit_cool = flat("glass_lit2", (0.9, 0.92, 1.0), rough=0.3, emit=(0.85, 0.9, 1.0), emit_strength=2.4)
    lit_dim = flat("glass_lit3", (1.0, 0.7, 0.45), rough=0.3, emit=(0.9, 0.55, 0.3), emit_strength=1.6)
    parts = []
    lit_windows = []
    glass_style = style == "glass"
    ww, wh, sill_h = (BW - 0.25, FH - 0.5, 0.25) if glass_style else (1.6, 2.0, 0.8)
    for f in range(FLOORS):
        y0 = f * FH
        for i in range(BAYS):
            x0 = -W / 2 + i * BW
            cx = x0 + BW / 2
            wy = y0 + sill_h
            # Wall around the opening, as four pieces.
            parts.append(box("w", (BW, sill_h, 0.4), (cx, y0 + sill_h / 2, -0.2), wall))
            top = FH - sill_h - wh
            parts.append(box("w", (BW, top, 0.4), (cx, wy + wh + top / 2, -0.2), wall))
            side = (BW - ww) / 2
            parts.append(box("w", (side, wh, 0.4), (x0 + side / 2, wy + wh / 2, -0.2), wall))
            parts.append(box("w", (side, wh, 0.4), (x0 + BW - side / 2, wy + wh / 2, -0.2), wall))
            # Glass, recessed; some lit, some with blinds drawn.
            roll = rng.random()
            gm = (
                lit_warm if roll < 0.18 else lit_cool if roll < 0.26 else lit_dim if roll < 0.32
                else blind if roll < 0.44 else curtain if roll < 0.5 else dark
            )
            g = box("g", (ww, wh, 0.02), (cx, wy + wh / 2, -0.28), gm)
            parts.append(g)
            if gm in (lit_warm, lit_cool, lit_dim):
                lit_windows.append(g)
            # A half-drawn blind inside some lit and dark windows.
            if not glass_style and rng.random() < 0.35:
                d = rng.uniform(0.2, 0.6) * wh
                parts.append(box("b", (ww - 0.1, d, 0.01), (cx, wy + wh - d / 2, -0.265), blind))
            # Frame and a mullion.
            t = 0.07
            parts.append(box("f", (ww, t, 0.08), (cx, wy + t / 2, -0.24), frame))
            parts.append(box("f", (ww, t, 0.08), (cx, wy + wh - t / 2, -0.24), frame))
            parts.append(box("f", (t, wh, 0.08), (cx - ww / 2 + t / 2, wy + wh / 2, -0.24), frame))
            parts.append(box("f", (t, wh, 0.08), (cx + ww / 2 - t / 2, wy + wh / 2, -0.24), frame))
            parts.append(box("f", (t * 0.7, wh, 0.06), (cx, wy + wh / 2, -0.25), frame))
            if not glass_style:
                parts.append(box("s", (ww + 0.3, 0.08, 0.28), (cx, wy - 0.04, 0.02), sill))
                # Header over the opening: a stone lintel on brick, a moulded hood on plaster.
                if style in ("brick", "redbrick", "darkbrick"):
                    parts.append(box("l", (ww + 0.36, 0.22, 0.06), (cx, wy + wh + 0.11, 0.0), sill))
                elif style == "stucco":
                    parts.append(box("l", (ww + 0.5, 0.12, 0.16), (cx, wy + wh + 0.18, 0.04), sill))
                    parts.append(box("l", (ww + 0.3, 0.1, 0.08), (cx, wy + wh + 0.07, 0.0), sill))
        # Floor band.
        if style in ("concrete", "stucco", "redbrick"):
            parts.append(box("band", (W, 0.22, 0.12), (0, y0 + 0.11, 0.06), sill))
        if style == "concrete":
            # Pilasters between bays.
            for i in range(BAYS + 1):
                parts.append(box("p", (0.3, FH, 0.14), (-W / 2 + i * BW, y0 + FH / 2, 0.07), wall))
        if glass_style:
            parts.append(box("slab", (W, 0.18, 0.1), (0, y0 + 0.09, 0.02), frame))
    return parts


def bake(style, seed):
    s = reset()
    s.cycles.samples = 24
    rng = random.Random(seed)
    parts = build(style, rng)

    # Low: one plane on the wall face, UV 0..1 over the whole tile.
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, H / 2, 0))
    low = bpy.context.active_object
    low.scale = (W, H, 1)
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    low.data.materials.append(flat("bake_target", (0.5, 0.5, 0.5)))
    # A sky for the AO bake to see.
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)

    def run(kind, img, **kw):
        attach_bake_target(low, img)
        bpy.ops.object.select_all(action="DESELECT")
        for p in parts:
            p.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.bake(
            type=kind,
            use_selected_to_active=True,
            cage_extrusion=0.6,
            max_ray_distance=1.2,
            margin=4,
            **kw,
        )

    size = (RES, int(RES * H / W))
    albedo = new_image("albedo", size)
    run("DIFFUSE", albedo, pass_filter={"COLOR"})
    ao = new_image("ao", size, non_color=True)
    s.world.light_settings.distance = 1.5
    run("AO", ao)
    rough = new_image("rough", size, non_color=True)
    run("ROUGHNESS", rough)
    emit = new_image("emit", size)
    run("EMIT", emit)

    # Depth: the facade's real relief, baked as emission, becomes the normal map below.
    # Brick and mortar relief from the scan's displacement map, baked the same way (wall pieces only).
    wall_m = next(m for m in bpy.data.materials if m.name.startswith("wall_"))
    dm, dnt, _ = node_mat("disp")
    coord = dnt.nodes.new("ShaderNodeTexCoord")
    coord.object = _origin
    mpd = dnt.nodes.new("ShaderNodeMapping")
    mpd.inputs["Scale"].default_value = (1 / wall_m["metres"],) * 3
    dt = dnt.nodes.new("ShaderNodeTexImage")
    dt.image = bpy.data.images.load(wall_m["disp"], check_existing=True)
    dt.image.colorspace_settings.name = "Non-Color"
    dem = dnt.nodes.new("ShaderNodeEmission")
    dnt.links.new(coord.outputs["Object"], mpd.inputs["Vector"])
    dnt.links.new(mpd.outputs["Vector"], dt.inputs["Vector"])
    dnt.links.new(dt.outputs["Color"], dem.inputs["Color"])
    dnt.links.new(dem.outputs[0], dnt.nodes["Material Output"].inputs["Surface"])
    flat_m = flat("nodisp", (0, 0, 0), emit=(0.5, 0.5, 0.5), emit_strength=1.0)
    for p in parts:
        is_wall = any(sl.material and sl.material.name.startswith("wall_") for sl in p.material_slots)
        p.data.materials.clear()
        p.data.materials.append(dm if is_wall else flat_m)
    disp = new_image("disp", size, non_color=True)
    run("EMIT", disp)

    hm, hnt, hb = node_mat("height")
    N, L = hnt.nodes, hnt.links
    geo = N.new("ShaderNodeNewGeometry")
    sep = N.new("ShaderNodeSeparateXYZ")
    mp = N.new("ShaderNodeMapRange")
    mp.inputs["From Min"].default_value = -0.4
    mp.inputs["From Max"].default_value = 0.2
    em = N.new("ShaderNodeEmission")
    out = hnt.nodes["Material Output"]
    L.new(geo.outputs["Position"], sep.inputs[0])
    L.new(sep.outputs["Z"], mp.inputs["Value"])
    L.new(mp.outputs["Result"], em.inputs["Color"])
    L.new(em.outputs[0], out.inputs["Surface"])
    for p in parts:
        p.data.materials.clear()
        p.data.materials.append(hm)
    height = new_image("height", size, non_color=True)
    height.use_generated_float = True
    run("EMIT", height)

    # Ambient occlusion goes into the albedo: deep reveals around windows read as depth in daylight.
    a = pixels(albedo)
    o = pixels(ao)[..., :1]
    a[..., :3] *= 0.35 + 0.65 * o
    set_pixels(albedo, a)
    # Roughness map in three.js reads the green channel.
    r = pixels(rough)
    r[..., :3] = r[..., :1]
    set_pixels(rough, r)
    e = pixels(emit)
    e[..., :3] = np.clip(e[..., :3] / 3.0, 0, 1)
    set_pixels(emit, e)

    h = pixels(height)[..., 0] * 0.6  # metres of relief
    lum = a[..., :3].mean(-1)
    blur = (np.roll(lum, 2, 0) + np.roll(lum, -2, 0) + np.roll(lum, 2, 1) + np.roll(lum, -2, 1)) / 4
    h = h + (pixels(disp)[..., 0] - 0.5) * 0.025  # mortar joints and surface grain from the scan
    px = W / size[0]
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px)
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)
    k = 0.35
    n = np.stack([-dx * k, -dy * k, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    normal = new_image("normal", size, non_color=True)
    nn = np.ones((size[1], size[0], 4), np.float32)
    nn[..., :3] = n * 0.5 + 0.5
    set_pixels(normal, nn)

    os.makedirs(OUT, exist_ok=True)
    save(albedo, f"{OUT}/{style}_albedo.webp")
    save(normal, f"{OUT}/{style}_normal.webp", quality=92)
    save(rough, f"{OUT}/{style}_rough.webp", quality=80)
    save(emit, f"{OUT}/{style}_emit.webp", quality=80)
    print("baked", style)


if __name__ == "__main__":
    styles = sys.argv[1:] or list(SCANS)
    for i, st in enumerate(styles):
        bake(st, 11 + i)

"""Interior floors and walls from Poly Haven PBR scans (CC0): albedo, normal (OpenGL) and ARM per
surface, cut to WebP for the browser, like blender/surfaces.py. Run scripts/fetch-polyhaven.py first."""
import os

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "textures")
OUT = os.path.join(ROOT, "public", "textures", "interior")
SURFACES = {
    # surface: (Poly Haven id, albedo size)
    "wood": ("laminate_floor_02", 1024),
    "parquet": ("herringbone_parquet", 1024),
    "marble": ("marble_01", 1024),
    "concrete": ("concrete_floor_worn_001", 1024),
    "plaster": ("beige_wall_001", 512),
    "oak": ("oak_veneer_01", 512),
    "slats": ("oak_veneer_01", 1024),
    "brick": ("red_brick_03", 1024),
    "weave": ("poly_wool_herringbone", 512),
    "plywood": ("plywood", 512),
}
# Greyed and levelled to a light tone, so the game can paint them any colour (walls, carpet, felt).
PAINTABLE = {"plaster", "weave", "marble"}
# Slats per tile, and how much of each is the dark gap between them (acoustic wall panels).
SLATS, GAP = 16, 0.28


def slats(im, key):
    """Cut the veneer into upright slats with a dark felt gap: colour, relief and occlusion."""
    a = np.asarray(im).astype(np.float32) / 255
    x = (np.arange(a.shape[1]) + 0.5) / a.shape[1] * SLATS % 1
    gap = (x > 1 - GAP)[None, :, None]
    if key == "albedo":
        shade = (1 - 0.35 * np.exp(-np.minimum(x, np.abs(1 - GAP - x)) / 0.05))[None, :, None]
        a = np.where(gap, np.array([0.045, 0.043, 0.04]), a * shade)
    elif key == "normal":
        edge = np.zeros_like(x)
        edge[x < 0.06] = -0.6  # left edge faces left
        edge[(x > 0.94 - GAP) & (x <= 1 - GAP)] = 0.6
        a = a.copy()
        a[..., 0] = np.where(gap[..., 0], 0.5, np.clip(a[..., 0] + edge[None, :] * 0.5, 0, 1))
        a[..., 1:] = np.where(gap, np.array([0.5, 1.0]), a[..., 1:])
    else:
        a = np.where(gap, np.array([0.35, 0.95, 0.0]), a)
    return Image.fromarray((a * 255).round().astype(np.uint8))


def paintable(im):
    g = np.asarray(im.convert("L")).astype(np.float32)
    g = np.clip(g * (205 / g.mean()), 0, 255).astype(np.uint8)
    return Image.fromarray(np.repeat(g[..., None], 3, 2))


os.makedirs(OUT, exist_ok=True)
total = 0
for name, (src, size) in SURFACES.items():
    for key, srcname, q, s in [("albedo", "Diffuse", 80, size), ("normal", "nor_gl", 85, size // 2), ("arm", "arm", 75, size // 2)]:
        im = Image.open(os.path.join(CACHE, src, f"{srcname}.jpg")).convert("RGB").resize((s, s), Image.LANCZOS)
        if name == "slats":
            im = slats(im, key)
        if name in PAINTABLE and key == "albedo":
            im = paintable(im)
        p = os.path.join(OUT, f"{name}_{key}.webp")
        im.save(p, quality=q, method=6)
        total += os.path.getsize(p)
print("interior textures", total // 1024, "KB")

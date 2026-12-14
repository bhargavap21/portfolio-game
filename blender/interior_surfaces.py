"""Interior floors and walls from Poly Haven PBR scans (CC0): albedo, normal (OpenGL) and ARM per
surface, cut to WebP for the browser, like blender/surfaces.py. Run scripts/fetch-polyhaven.py first."""
import os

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
    "tiles": ("floor_tiles_06", 1024),
    "plaster": ("beige_wall_001", 512),
}

os.makedirs(OUT, exist_ok=True)
total = 0
for name, (src, size) in SURFACES.items():
    for key, srcname, q, s in [("albedo", "Diffuse", 80, size), ("normal", "nor_gl", 85, size // 2), ("arm", "arm", 75, size // 2)]:
        im = Image.open(os.path.join(CACHE, src, f"{srcname}.jpg")).convert("RGB").resize((s, s), Image.LANCZOS)
        p = os.path.join(OUT, f"{name}_{key}.webp")
        im.save(p, quality=q, method=6)
        total += os.path.getsize(p)
print("interior textures", total // 1024, "KB")

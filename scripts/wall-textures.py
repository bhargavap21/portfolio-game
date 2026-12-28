"""City wall textures: Poly Haven scans (CC0) as WebP, one tile each, mapped by the game at their real size.

    python3 scripts/fetch-polyhaven.py textures 1k brick_wall_006 yellow_brick whitewashed_brick sandstone_blocks_05 painted_plaster_wall \
        dark_brick_wall mixed_brick_wall painted_brick concrete_wall_006 weathered_plank_siding white_planks_clean \
        box_profile_metal_sheet rectangular_facade_tiles clay_roof_tiles_02 grey_roof_tiles_02
    python3 scripts/wall-textures.py
"""
import os

from PIL import Image, ImageStat

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, ".cache", "polyhaven", "textures")
OUT = os.path.join(ROOT, "public", "textures", "walls")
# name in the game: (scan, albedo px, quality); the tile's size in metres is in components/game/walls.ts
WALLS = {
    "redbrick": ("brick_wall_006", 1024, 72),
    "tanbrick": ("yellow_brick", 1024, 70),
    "greybrick": ("whitewashed_brick", 1024, 70),
    "stone": ("sandstone_blocks_05", 768, 74),
    "plaster": ("painted_plaster_wall", 768, 78),
    "darkbrick": ("dark_brick_wall", 768, 66),
    "mixedbrick": ("mixed_brick_wall", 768, 66),
    "paintedbrick": ("painted_brick", 768, 66),
    "concrete": ("concrete_wall_006", 768, 66),
    "siding": ("weathered_plank_siding", 768, 66),
    "boards": ("white_planks_clean", 768, 66),
    "metal": ("box_profile_metal_sheet", 512, 66),
    "tile": ("rectangular_facade_tiles", 512, 66),
    "clay": ("clay_roof_tiles_02", 768, 64),
    "slate": ("grey_roof_tiles_02", 768, 64),
}
# These are painted in the game: only the light and dark of the scan is kept, so any tint lands as asked.
PAINTED = {"paintedbrick": 0.7, "concrete": 0.8, "siding": 0.8, "boards": 1.0, "metal": 0.8, "tile": 0.8}


def pale(im, strength):
    grey = im.convert("L")
    mean = ImageStat.Stat(grey).mean[0]
    return grey.point(lambda v: max(0, min(255, round(200 + (v - mean) * 200 / mean * strength)))).convert("RGB")

os.makedirs(OUT, exist_ok=True)
total = 0
for name, (scan, px, q) in WALLS.items():
    if not os.path.isdir(os.path.join(SRC, scan)):
        print(name, "kept as it is: its scan isn't in the cache")
        continue
    for src, out, size, quality in (("Diffuse", "albedo", px, q), ("nor_gl", "normal", 768, 76), ("arm", "arm", 512, 70)):
        size = min(size, 512) if name not in ("redbrick", "tanbrick", "greybrick", "stone", "plaster") and out != "albedo" else size
        im = Image.open(os.path.join(SRC, scan, src + ".jpg")).convert("RGB").resize((size, size), Image.LANCZOS)
        if out == "albedo" and name in PAINTED:
            im = pale(im, PAINTED[name])
        path = os.path.join(OUT, f"{name}_{out}.webp")
        im.save(path, quality=quality, method=6)
        total += os.path.getsize(path)
        print(f"{name}_{out}", os.path.getsize(path) // 1024, "KB")
print("total", total // 1024, "KB")

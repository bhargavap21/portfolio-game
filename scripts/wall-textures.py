"""City wall textures: Poly Haven scans (CC0) as WebP, one tile each, mapped by the game at their real size.

    python3 scripts/fetch-polyhaven.py textures 1k brick_wall_006 yellow_brick whitewashed_brick sandstone_blocks_05 painted_plaster_wall
    python3 scripts/wall-textures.py
"""
import os

from PIL import Image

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
}
os.makedirs(OUT, exist_ok=True)
total = 0
for name, (scan, px, q) in WALLS.items():
    for src, out, size, quality in (("Diffuse", "albedo", px, q), ("nor_gl", "normal", 768, 76), ("arm", "arm", 512, 70)):
        im = Image.open(os.path.join(SRC, scan, src + ".jpg")).convert("RGB").resize((size, size), Image.LANCZOS)
        path = os.path.join(OUT, f"{name}_{out}.webp")
        im.save(path, quality=quality, method=6)
        total += os.path.getsize(path)
        print(f"{name}_{out}", os.path.getsize(path) // 1024, "KB")
print("total", total // 1024, "KB")

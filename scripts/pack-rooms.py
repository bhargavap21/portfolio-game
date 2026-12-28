"""Pack the renders in .cache/rooms into the pictures the game's glass uses:
rooms (blender/city_rooms.py) as a 4 x 3 sheet, shops (blender/shops.py) as a sheet with one row a shop."""
import glob
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, ".cache", "rooms")
OUT = os.path.join(ROOT, "public", "textures", "city")
os.makedirs(OUT, exist_ok=True)


def sheet(files, cols, cell, name, q):
    if not files:
        return
    rows = -(-len(files) // cols)
    im = Image.new("RGB", (cols * cell[0], rows * cell[1]))
    for i, f in enumerate(files):
        im.paste(Image.open(f).convert("RGB").resize(cell, Image.LANCZOS), ((i % cols) * cell[0], (i // cols) * cell[1]))
    path = os.path.join(OUT, name)
    im.save(path, quality=q, method=6)
    print(name, im.size, os.path.getsize(path) // 1024, "KB")


sheet(sorted(glob.glob(os.path.join(SRC, "room*.png"))), 4, (256, 256), "rooms.webp", 80)
sheet(sorted(glob.glob(os.path.join(SRC, "shop_*.png"))), 2, (768, 320), "shops.webp", 82)

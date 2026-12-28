"""Ground surfaces from Poly Haven PBR scans (CC0): albedo, normal (OpenGL) and ARM (AO, roughness,
metal) per surface, cut to 1024 px WebP for the browser. Run scripts/fetch-polyhaven.py first."""
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "textures")
OUT = os.path.join(ROOT, "public", "textures", "ground")
SURFACES = {
    # surface: (Poly Haven id, albedo size); normal and ARM are half that, the eye reads colour first
    "asphalt": ("asphalt_02", 1024),
    "sidewalk": ("concrete_pavement", 1024),
    "grass": ("leafy_grass", 512),
    "plaza": ("concrete_pavers_02", 1024),
    "sand": ("aerial_beach_01", 1024),
    "rock": ("rock_face_03", 1024),
    "soil": ("forest_ground_04", 1024),
    "path": ("gravel_floor_02", 512),
    "planks": ("wood_planks_dirt", 1024),
}
# Open land is rough all over: it needs no AO / roughness map.
NO_ARM = {"sand", "rock", "soil", "path", "planks"}

os.makedirs(OUT, exist_ok=True)
total = 0
for name, (src, size) in SURFACES.items():
    for key, srcname, q, s in [("albedo", "Diffuse", 80, size), ("normal", "nor_gl", 85, size // 2), ("arm", "arm", 75, size // 2)]:
        if key == "arm" and name in NO_ARM:
            continue
        im = Image.open(os.path.join(CACHE, src, f"{srcname}.jpg")).convert("RGB").resize((s, s), Image.LANCZOS)
        p = os.path.join(OUT, f"{name}_{key}.webp")
        im.save(p, quality=q, method=6)
        total += os.path.getsize(p)
print("ground textures", total // 1024, "KB")

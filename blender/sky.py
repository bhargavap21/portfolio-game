"""Sky for each time of day, from Poly Haven HDRIs (CC0), fetched by scripts/fetch-polyhaven.py.

For each mode it writes two files to public/sky/:
  <mode>.jpg   4096 x 2048 background, tone-mapped once here, so the browser never decodes a big HDR
  <mode>.hdr   256 x 128 radiance map that three.js turns into image-based lighting (PMREM)
The sun itself is a directional light in the game, so the small HDR only has to carry sky colour."""
import json
import math
import os

import bpy
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.path.join(ROOT, ".cache", "polyhaven", "hdris")
OUT = os.path.join(ROOT, "public", "sky")
MODES = {
    
    # mode: (hdri id, target median brightness of the upper sky, colour grade)
    "day": ("kloofendal_48d_partly_cloudy_puresky", 0.30, (1.0, 1.0, 1.0)),
    "sunset": ("qwantani_sunset_puresky", 0.17, (1.18, 0.92, 0.78)),
    "night": ("qwantani_night_puresky", 0.03, (0.55, 0.72, 1.25)),
}


def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()  # Blender stores bottom-up


def aces(x):
    a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14
    return np.clip((x * (a * x + b)) / (x * (c * x + d) + e), 0, 1)


def write_hdr(path, rgb):
    """Minimal Radiance RGBE writer (flat, no RLE): three.js's HDR loader reads it."""
    h, w, _ = rgb.shape
    m = rgb.max(axis=2)
    e = np.where(m > 1e-32, np.ceil(np.log2(np.maximum(m, 1e-32))), -128).astype(np.int32)
    scale = np.where(m > 1e-32, 256.0 / np.power(2.0, e), 0)
    rgbe = np.zeros((h, w, 4), np.uint8)
    rgbe[..., :3] = np.clip(rgb * scale[..., None], 0, 255).astype(np.uint8)
    rgbe[..., 3] = np.clip(e + 128, 0, 255).astype(np.uint8)
    with open(path, "wb") as f:
        f.write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode())
        f.write(rgbe.tobytes())


def sun_direction(rgb):
    """Brightest spot of the upper half, as a three.js direction (its equirect convention, flipY)."""
    h, w, _ = rgb.shape
    lum = rgb[: h // 2].mean(axis=2)
    lum = lum.reshape(h // 16, 8, w // 8, 8).mean(axis=(1, 3))
    py, px = np.unravel_index(int(np.argmax(lum)), lum.shape)
    u = (px + 0.5) / lum.shape[1]
    v = 1 - (py + 0.5) / (lum.shape[0] * 2)
    th, el = (u - 0.5) * 2 * math.pi, (v - 0.5) * math.pi
    return [round(math.cos(el) * math.cos(th), 4), round(math.sin(el), 4), round(math.cos(el) * math.sin(th), 4)]


def main():
    os.makedirs(OUT, exist_ok=True)
    suns = {}
    for mode, (hid, target, tint) in MODES.items():
        big = load(os.path.join(CACHE, hid, f"{hid}_4k.hdr"))
        sky = big[: big.shape[0] // 2].mean(axis=2)
        k = target / max(float(np.median(sky)), 1e-6)
        print(mode, "median", float(np.median(sky)), "scale", k)
        suns[mode] = sun_direction(big)
        big = big * np.array(tint, np.float32)
        bg = aces(big * k) ** (1 / 2.2)
        Image.fromarray((bg * 255).astype(np.uint8)).save(os.path.join(OUT, f"{mode}.jpg"), quality=82, optimize=True, progressive=True)
        small = load(os.path.join(CACHE, hid, f"{hid}_1k.hdr"))
        small = small.reshape(128, 4, 256, 4, 3).mean(axis=(1, 3)) * np.array(tint, np.float32) * k
        write_hdr(os.path.join(OUT, f"{mode}.hdr"), small)
        print(mode, os.path.getsize(os.path.join(OUT, f"{mode}.jpg")) // 1024, "KB jpg,", os.path.getsize(os.path.join(OUT, f"{mode}.hdr")) // 1024, "KB hdr")
    # The game points its sun light where the photographed sun is, so shadows agree with the sky.
    with open(os.path.join(ROOT, "components", "game", "sky.json"), "w") as f:
        json.dump(suns, f, indent=2)
    print(suns)


main()

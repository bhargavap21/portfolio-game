"""Shared helpers for the asset scripts. Run with Blender's Python (bpy), headless:

    python -I blender/facades.py   (with the `bpy` wheel installed)

Everything is procedural: no downloaded textures, so the art is ours and reproducible.
"""
import bpy
import numpy as np


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 16
    return s


def box(name, size, loc, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if mat:
        o.data.materials.append(mat)
    return o


def node_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    return m, nt, bsdf


def flat(name, color, rough=0.8, metal=0.0, emit=None, emit_strength=0.0):
    m, nt, b = node_mat(name)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_strength
    return m


def new_image(name, size, non_color=False):
    img = bpy.data.images.new(name, size[0], size[1], alpha=False, float_buffer=False)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def attach_bake_target(obj, img):
    """Every material on obj gets an active, selected image node pointing at img (Blender bakes into the active node)."""
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        n = nt.nodes.get("__bake") or nt.nodes.new("ShaderNodeTexImage")
        n.name = "__bake"
        n.image = img
        for other in nt.nodes:
            other.select = False
        n.select = True
        nt.nodes.active = n


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def set_pixels(img, arr):
    img.pixels.foreach_set(arr.astype(np.float32).ravel())


def save(img, path, fmt=None, quality=88):
    """Write raw pixels (no view transform), so albedo stays albedo."""
    bpy.context.scene.render.image_settings.quality = quality
    img.filepath_raw = path
    img.file_format = fmt or ("WEBP" if str(path).endswith(".webp") else "JPEG")
    img.save()

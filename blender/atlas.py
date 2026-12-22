"""Bake many procedurally-shaded objects into one mesh with one texture atlas, then export glTF.

Albedo gets baked ambient occlusion multiplied in, roughness goes to the green channel as glTF expects.
Objects named in `keep_separate` (glass, screens, anything the game toggles) stay their own nodes
with plain materials.
"""
import bpy
import numpy as np

from common import new_image, pixels, set_pixels


def bake_atlas(objs, name, res=2048, ao_distance=1.0, samples=32):
    s = bpy.context.scene
    s.cycles.samples = samples
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    mesh = bpy.context.active_object
    mesh.name = name
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=1.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    if s.world is None:
        s.world = bpy.data.worlds.new("w")
    s.world.light_settings.distance = ao_distance

    def run(kind, img, **kw):
        for slot in mesh.material_slots:
            nt = slot.material.node_tree
            n = nt.nodes.get("__bake") or nt.nodes.new("ShaderNodeTexImage")
            n.name = "__bake"
            n.image = img
            for other in nt.nodes:
                other.select = False
            n.select = True
            nt.nodes.active = n
        bpy.ops.object.select_all(action="DESELECT")
        mesh.select_set(True)
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.object.bake(type=kind, margin=8, **kw)

    albedo = new_image(f"{name}_albedo", (res, res))
    run("DIFFUSE", albedo, pass_filter={"COLOR"})
    ao = new_image(f"{name}_ao", (res, res), non_color=True)
    run("AO", ao)
    rough = new_image(f"{name}_rough", (res, res), non_color=True)
    run("ROUGHNESS", rough)

    a = pixels(albedo)
    a[..., :3] *= 0.25 + 0.75 * pixels(ao)[..., :1]
    set_pixels(albedo, a)
    r = pixels(rough)
    orm = np.ones_like(r)
    orm[..., 0] = 1.0
    orm[..., 1] = r[..., 0]
    orm[..., 2] = 0.0
    set_pixels(rough, orm)
    albedo.pack()
    rough.pack()

    # One material for the whole mesh.
    mesh.data.materials.clear()
    m = bpy.data.materials.new(f"{name}_baked")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    ta = nt.nodes.new("ShaderNodeTexImage")
    ta.image = albedo
    nt.links.new(ta.outputs["Color"], b.inputs["Base Color"])
    tr = nt.nodes.new("ShaderNodeTexImage")
    tr.image = rough
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tr.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    b.inputs["Metallic"].default_value = 0.0
    mesh.data.materials.append(m)
    return mesh


def share_prop_atlas(meshes, res):
    """Pack the baked street props into a shared base-color and roughness material."""
    columns = 4
    rows = 2
    pad = 8
    stride = res + 2 * pad
    width, height = columns * stride, rows * stride
    albedo = np.zeros((height, width, 4), dtype=np.float32)
    roughness = np.zeros_like(albedo)
    albedo[..., 3] = roughness[..., 3] = 1.0

    for index, mesh in enumerate(meshes):
        x, y = (index % columns) * stride, (index // columns) * stride
        material = mesh.data.materials[0]
        nodes = material.node_tree.nodes
        bsdf = nodes["Principled BSDF"]
        color_image = bsdf.inputs["Base Color"].links[0].from_node.image
        roughness_image = bsdf.inputs["Roughness"].links[0].from_node.inputs["Color"].links[0].from_node.image
        for atlas, tile in ((albedo, color_image), (roughness, roughness_image)):
            atlas[y:y + stride, x:x + stride] = np.pad(
                pixels(tile), ((pad, pad), (pad, pad), (0, 0)), mode="edge"
            )

        for loop in mesh.data.uv_layers.active.data:
            u, v = loop.uv
            loop.uv = ((x + pad + u * res) / width, (y + pad + v * res) / height)

    # Reuse the same shader and texture channels as the individual baked bodies.
    shared = meshes[0].data.materials[0].copy()
    shared.name = "StreetFurniture_baked"
    bsdf = shared.node_tree.nodes["Principled BSDF"]
    color_node = bsdf.inputs["Base Color"].links[0].from_node
    roughness_node = bsdf.inputs["Roughness"].links[0].from_node.inputs["Color"].links[0].from_node
    for name, node, data, non_color in (
        ("street_furniture_albedo", color_node, albedo, False),
        ("street_furniture_roughness", roughness_node, roughness, True),
    ):
        img = new_image(name, (width, height), non_color=non_color)
        set_pixels(img, data)
        img.pack()
        node.image = img

    for mesh in meshes:
        mesh.data.materials[0] = shared


def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=85,
        export_apply=True,
        export_yup=True,
        export_draco_mesh_compression_enable=False,
    )

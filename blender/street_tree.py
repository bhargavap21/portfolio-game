"""Export the Poly Haven Tree Small 02 mesh and a baked vegetation impostor.

blender -b --python-exit-code 1 --python blender/street_tree.py -- source.gltf output-dir
The source glTF must have its accompanying buffer and textures in the same layout.
"""
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def main(source, output):
    output.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    tree = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    bpy.context.view_layer.objects.active = tree
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")

    parts = [part for part in bpy.context.scene.objects if part.type == "MESH"]
    leaves = next(part for part in parts if "leaves" in part.data.materials[0].name)
    leaves.data.materials[0].surface_render_method = "DITHERED"

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 20
    scene.render.resolution_x = scene.render.resolution_y = 768
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Overcast fill")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (0.78, 0.86, 1, 1)
    background.inputs["Strength"].default_value = 0.63

    bpy.ops.object.light_add(type="SUN", rotation=(0.45, -0.5, -0.4))
    bpy.context.object.data.energy = 1.85
    bpy.context.object.data.angle = 0.25
    bpy.ops.object.camera_add(location=(4, -12, 2.3))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((0.13, -0.7, 2.3)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4.8
    scene.camera = camera
    scene.render.filepath = str(output / "street-tree-impostor.png")
    bpy.ops.render.render(write_still=True)

    woody_parts = [part for part in parts if part != leaves]
    for part in woody_parts:
        part.hide_render = True
    scene.render.filepath = str(output / "street-tree-canopy.png")
    bpy.ops.render.render(write_still=True)

    bpy.ops.object.select_all(action="DESELECT")
    for part in woody_parts:
        part.hide_render = False
        modifier = part.modifiers.new("Browser geometry", "DECIMATE")
        modifier.ratio = min(1, 2200 / len(part.data.polygons))
        bpy.context.view_layer.objects.active = part
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        part.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(output / "street-tree.glb"), export_format="GLB", use_selection=True,
        export_image_format="WEBP", export_image_quality=80, export_yup=True,
    )


if __name__ == "__main__":
    src, dest = sys.argv[sys.argv.index("--") + 1:]
    main(Path(src).resolve(), Path(dest).resolve())

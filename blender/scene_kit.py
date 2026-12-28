"""Shared by city_rooms.py and shops.py: furnish a room from Poly Haven scans (CC0) and light it.
A room's front is y = 0 and it runs back to y = depth; things face -y, toward the front, at rot 0."""
import math
import os

import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
CACHE = os.path.join(ROOT, ".cache", "polyhaven")
_lib = {}
_mats = {}


def start(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _lib.clear()
    _mats.clear()
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 6
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        p.compute_device_type = "METAL"
        p.get_devices()
        for d in p.devices:
            d.use = True
        s.cycles.device = "GPU"
    except Exception as e:  # noqa: BLE001 - any machine without a GPU renders the same picture on the CPU
        print("CPU render:", e)
    s.view_settings.view_transform = "Standard"
    return s


def mat(name, color, rough=0.7, metal=0.0, emit=0.0, tex=None, metres=2.0, tint=None):
    """A plain colour, or a Poly Haven texture mapped at `metres` a tile by the object's own position."""
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(CACHE, "textures", tex, "Diffuse.jpg"), check_existing=True)
        out = t.outputs["Color"]
        if tint:
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1
            nt.links.new(out, mx.inputs["A"])
            mx.inputs["B"].default_value = (*tint, 1)
            out = mx.outputs["Result"]
        nt.links.new(out, b.inputs["Base Color"])
        m["metres"] = metres
    _mats[name] = m
    return m


def boxuv(o):
    """Real-size box mapping: one tile per the material's `metres`."""
    me = o.data
    uv = me.uv_layers.active or me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        k = 1.0 / (me.materials[p.material_index].get("metres", 1.0) if me.materials else 1.0)
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = o.matrix_world @ me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (c.y * k, c.z * k) if ax == 0 else (c.x * k, c.z * k) if ax == 1 else (c.x * k, c.y * k)


def box(name, size, loc, m, bevel=0.0, rot=0.0):
    """A box given by its size and the centre of its *base*."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.data.transform(Matrix.Translation((0, 0, size[2] / 2)) @ Matrix.Diagonal((*size, 1)))
    o.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(rot, 4, "Z")
    o.data.materials.append(m)
    if bevel:
        md = o.modifiers.new("b", "BEVEL")
        md.width = bevel
        md.segments = 2
        bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.context.view_layer.update()
    boxuv(o)
    return o


def cyl(name, r, h, loc, m, n=20, r2=None, rot=None):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.data.transform(Matrix.Translation((0, 0, h / 2)))
    if rot:
        o.data.transform(Matrix.Rotation(rot[0], 4, "X") @ Matrix.Rotation(rot[1], 4, "Y"))
    o.matrix_world = Matrix.Translation(loc)
    o.data.materials.append(m)
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return o


def _slim(o, budget):
    """Cut a scan down to `budget` triangles, once, before it is used."""
    if o.get("slim"):
        return
    o["slim"] = True
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n <= budget:
        return
    md = o.modifiers.new("d", "DECIMATE")
    md.ratio = budget / n
    link = not o.users_collection
    if link:
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=md.name)
    if link:
        bpy.context.scene.collection.objects.unlink(o)
    # Small round things (fruit, bottles) shade smoothly, which also shares their vertices.
    size = [max(v.co[i] for v in o.data.vertices) - min(v.co[i] for v in o.data.vertices) for i in range(3)]
    if max(size) < 0.36 and budget < 420:
        if "custom_normal" in o.data.attributes:
            o.data.attributes.remove(o.data.attributes["custom_normal"])
        for p in o.data.polygons:
            p.use_smooth = True


def load(ident, keep=None, turn=0.0, budget=None):
    """A scan as one mesh, its origin at the middle of its foot. `keep` filters its objects by name."""
    key = (ident, keep)
    if key in _lib:
        if budget:
            _slim(_lib[key], budget)
        return _lib[key]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, "models", ident, ident + ".gltf"))
    new = [o for o in set(bpy.data.objects) - before]
    import re

    meshes = [o for o in new if o.type == "MESH" and (keep is None or re.search(keep, o.name))]
    for o in meshes:
        o.data = o.data.copy()
        if o.data.shape_keys:
            o.shape_key_clear()
        w = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix()
        o.data.transform(w)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    for x in new:
        try:
            if x != o:
                bpy.data.objects.remove(x)
        except ReferenceError:
            pass
    if turn:
        o.data.transform(Matrix.Rotation(turn, 4, "Z"))
    v = [p.co for p in o.data.vertices]
    lo = Vector([min(c[i] for c in v) for i in range(3)])
    hi = Vector([max(c[i] for c in v) for i in range(3)])
    o.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    if budget:
        _slim(o, budget)
    o.name = o.data.name = "lib_" + ident
    o["dims"] = tuple(hi - lo)
    for c in list(o.users_collection):
        c.objects.unlink(o)
    o.use_fake_user = True
    _lib[key] = o
    return o


def put(ident, x, y, z=0.0, rot=0.0, scale=1.0, keep=None, budget=None, tilt=None, turn=0.0):
    """Stand a scan at (x, y, z), turned `rot` degrees."""
    src = load(ident, keep, turn, budget)
    o = bpy.data.objects.new(ident, src.data)
    bpy.context.scene.collection.objects.link(o)
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(rot), 4, "Z")
    if tilt:
        m = m @ Matrix.Rotation(math.radians(tilt[0]), 4, "X") @ Matrix.Rotation(math.radians(tilt[1]), 4, "Y")
    s = scale if isinstance(scale, tuple) else (scale,) * 3
    o.matrix_world = m @ Matrix.Diagonal((*s, 1))
    return o


def dims(ident, keep=None):
    return Vector(load(ident, keep)["dims"])


def area(x, y, z, w, d, power, color=(1, 0.86, 0.7), rot=(0, 0, 0)):
    l = bpy.data.lights.new("area", "AREA")
    l.shape = "RECTANGLE"
    l.size, l.size_y, l.energy, l.color = w, d, power, color
    o = bpy.data.objects.new("area", l)
    o.location = (x, y, z)
    o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o)
    return o


def point(x, y, z, power, color=(1, 0.82, 0.62), r=0.08):
    l = bpy.data.lights.new("pt", "POINT")
    l.energy, l.color, l.shadow_soft_size = power, color, r
    o = bpy.data.objects.new("pt", l)
    o.location = (x, y, z)
    bpy.context.scene.collection.objects.link(o)
    return o


def world(color, strength):
    s = bpy.context.scene
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    b = s.world.node_tree.nodes["Background"]
    b.inputs["Color"].default_value = (*color, 1)
    b.inputs["Strength"].default_value = strength


def window_view(w, h, dist, px, path):
    """What you see through a w x h opening in y = 0 from `dist` metres out: the picture the game's glass
    shader walks its rays into (components/game/glass.ts)."""
    s = bpy.context.scene
    c = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(c)
    s.camera = c
    c.location = (0, -dist, h / 2)
    c.rotation_euler = (math.radians(90), 0, 0)
    c.data.sensor_fit = "HORIZONTAL"
    c.data.angle = 2 * math.atan(w / 2 / dist)
    c.data.clip_start = dist  # nothing in front of the glass
    s.render.resolution_x, s.render.resolution_y = px
    s.render.pixel_aspect_x = 1
    s.render.pixel_aspect_y = 1
    s.render.image_settings.file_format = "PNG"
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)

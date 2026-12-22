"""Loose dark curls for the player, as ribbons of hair ("cards") rather than tubes.

Every lock is a narrow ribbon that leaves the scalp along the way the hair lies (out from the crown,
down at the sides and nape, forward over the brow), winds into a loose curl as it goes, and carries a
painted strand texture cut out by its alpha. The shading normals lean outward from the head, so the
mass catches light as one body of hair instead of a pile of flat strips.
"""
import bpy
import cv2
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

CENTRE = np.array([0.0, -0.010, 1.665])
CROWN = np.array([0.0, 0.030, 1.768])
# The hairline seen from the side: height of the lowest hair at each depth (y, metres; the face is at -y).
LINE_Y = [-0.120, -0.090, -0.066, -0.048, -0.034, -0.022, -0.010, 0.026, 0.040, 0.060, 0.100]
LINE_Z = [1.716, 1.713, 1.704, 1.690, 1.655, 1.640, 1.668, 1.668, 1.610, 1.588, 1.580]


def hair_amount(p, soft=0.008):
    """0 on bare skin, 1 where hair grows, for points (..., 3) on the head."""
    z = np.interp(p[..., 1], LINE_Y, LINE_Z)
    a = np.clip((p[..., 2] - z) / soft + 0.5, 0, 1)
    ear = (np.abs(p[..., 0]) > 0.0795) & (p[..., 1] > -0.02) & (p[..., 1] < 0.045) & (p[..., 2] < 1.675)
    return np.where(ear, 0, a)


def strand_texture(size=512, locks=4, seed=3):
    """Several locks side by side: root at the top, thinning to the tip. RGBA, 0-1, top row first."""
    rng = np.random.default_rng(seed)
    S = 2  # drawn at twice the size
    W, H = size * S, size * S
    col = np.zeros((H, W), np.float32)
    alpha = np.zeros((H, W), np.uint8)
    cell = W / locks
    v = np.linspace(0, 1, 40)
    for k in range(locks):
        mid = (k + 0.5) * cell
        for _ in range(64):
            u0 = rng.normal(0, 0.19)
            gather = 1 - rng.uniform(0.35, 0.95) * v**1.6  # strands draw together toward the tip
            sway = rng.normal(0, 0.035) * np.sin(v * np.pi * rng.uniform(0.8, 2.0) + rng.uniform(0, 6))
            x = mid + np.clip(u0 * gather + sway, -0.46, 0.46) * cell
            end = rng.uniform(0.72, 1.0)
            pts = np.int32(np.c_[x, v * end * H] * 8)
            shade = float(rng.uniform(0.25, 1.0) ** 1.5)
            t = int(rng.integers(2, 6))
            cv2.polylines(col, [pts], False, shade, t, cv2.LINE_AA, 3)
            cv2.polylines(alpha, [pts], False, 255, t, cv2.LINE_AA, 3)
    a = cv2.resize(alpha, (size, size), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    c = cv2.resize(col, (size, size), interpolation=cv2.INTER_AREA)
    c = np.where(a > 0.05, c / np.maximum(a, 0.05), 0.7)
    rgb = c[..., None] * np.array([0.105, 0.088, 0.080], np.float32)
    return np.dstack([np.clip(rgb, 0, 1), a]).astype(np.float32)


def material(name="Hair"):
    tex = strand_texture()
    img = bpy.data.images.new("HairStrands", tex.shape[1], tex.shape[0], alpha=True)
    img.pixels[:] = tex[::-1].ravel()
    img.pack()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.5
    b.inputs["Specular IOR Level"].default_value = 0.3
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    cut = nt.nodes.new("ShaderNodeMath")  # exported as an alpha-tested (MASK) material
    cut.operation = "GREATER_THAN"
    cut.inputs[1].default_value = 0.45
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(t.outputs["Alpha"], cut.inputs[0])
    nt.links.new(cut.outputs[0], b.inputs["Alpha"])
    return mat


def grow(body, arm, wc, head_faces, count=1000, seed=11, steps=20):
    """Ribbons over the scalp of `body` (world vertex positions wc), skinned to the Head bone."""
    rng = np.random.default_rng(seed)
    bvh = BVHTree.FromPolygons([Vector(v) for v in wc], head_faces)
    tri = np.array([(f[0], f[i], f[i + 1]) for f in head_faces for i in range(1, len(f) - 1)])
    A, B, C = wc[tri[:, 0]], wc[tri[:, 1]], wc[tri[:, 2]]
    mid = (A + B + C) / 3
    cr = np.cross(B - A, C - A)
    area = np.linalg.norm(cr, axis=1)
    outward = ((cr / area[:, None]) * (mid - CENTRE)).sum(1) > 0
    dens = area * (hair_amount(mid, 0.004) > 0.9) * outward
    # A little thicker along the front, where the fringe starts.
    dens *= 1 + 1.3 * ((mid[:, 1] < -0.06) & (mid[:, 2] < 1.745))
    pick = rng.choice(len(tri), count, p=dens / dens.sum())
    r = np.sqrt(rng.random(count))
    s = rng.random(count)
    roots = A[pick] * (1 - r)[:, None] + B[pick] * (r * (1 - s))[:, None] + C[pick] * (r * s)[:, None]

    V, N, UV, F = [], [], [], []
    for root in roots:
        n = root - CENTRE
        n /= np.linalg.norm(n)
        away = root - CROWN
        away -= n * (away @ n)
        d = away / (np.linalg.norm(away) + 1e-6)
        front = np.clip((-root[1] - 0.035) / 0.04, 0, 1) * np.clip((root[2] - 1.69) / 0.02, 0, 1)
        side = np.clip((np.abs(root[0]) - 0.045) / 0.02, 0, 1) * (1 - front)
        nape = np.clip((root[1] - 0.045) / 0.03, 0, 1) * np.clip((1.70 - root[2]) / 0.05, 0, 1)
        low = np.clip((1.705 - root[2]) / 0.03, 0, 1) * (1 - nape)  # the tapered sides stay short
        d = d + rng.normal(0, 0.35, 3) + front * np.array([0, -0.7, 0.05]) + np.array([0, 0.25, 0]) * side
        d -= n * (d @ n)
        d /= np.linalg.norm(d) + 1e-6
        length = rng.uniform(0.060, 0.088) * (1 - 0.70 * low) * (1 - 0.40 * front) * (1 + 0.1 * nape)
        width = rng.uniform(0.009, 0.015) * (1 - 0.35 * low)
        radius = rng.uniform(0.0065, 0.0115) * (1 - 0.6 * low)
        turns = rng.uniform(1.3, 2.1) * (length / 0.075)
        phase = rng.uniform(0, 2 * np.pi)
        hand = rng.choice([-1, 1])
        layer = rng.uniform(0.003, 0.019) * (1 - 0.65 * low)  # how far this lock rides off the scalp
        cell = rng.integers(0, 4)
        ds = length / steps
        p = root - n * 0.002
        base = len(V)
        for i in range(steps + 1):
            t = i / steps
            q, qn, _, _ = bvh.find_nearest(Vector(p))
            q, qn = np.array(q), np.array(qn)
            if qn @ (p - CENTRE) < 0:
                qn = -qn
            out = p - CENTRE
            out /= np.linalg.norm(out)
            sidev = np.cross(d, out)
            sidev /= np.linalg.norm(sidev) + 1e-6
            up = np.cross(sidev, d)
            amp = radius * min(1.0, t * 1.8)
            th = phase + hand * 2 * np.pi * turns * t
            c = p + amp * (np.cos(th) * sidev + np.sin(th) * up)
            # The ribbon turns with the curl but never quite edge-on to the viewer.
            tw = 0.75 * np.sin(th)
            across = np.cos(tw) * sidev + np.sin(tw) * up
            face_n = np.cross(across, d)
            w = width * (0.75 + 0.5 * np.sin(np.pi * min(1, t * 1.1))) * (1 - 0.35 * t)
            sh = 0.62 * out + 0.38 * face_n * np.sign(face_n @ out + 1e-6)
            sh /= np.linalg.norm(sh)
            for k, o in ((0, -0.5), (1, 0.0), (2, 0.5)):
                pt = c + across * w * o - up * w * 0.16 * abs(o) * 2
                nn = sh + across * o * 0.9
                V.append(pt)
                N.append(nn / np.linalg.norm(nn))
                UV.append(((cell + 0.04 + 0.92 * (o + 0.5)) / 4, 1 - (0.01 + 0.98 * t)))
            if i < steps:
                for k in range(2):
                    a = base + i * 3 + k
                    F.append((a, a + 1, a + 4, a + 3))
            # Next step: gravity bends the lock, the scalp holds it off.
            d = d + np.array([0, 0, -1.0]) * (0.10 + 0.16 * front + 0.05 * side) + rng.normal(0, 0.04, 3)
            d /= np.linalg.norm(d)
            p = p + d * ds
            q, qn, _, _ = bvh.find_nearest(Vector(p))
            q, qn = np.array(q), np.array(qn)
            gap = (p - q) @ qn
            want = layer * min(1.0, t * 3 + 0.25) + 0.002
            if gap < want or gap > want + 0.02:
                p = p + qn * (np.clip(want - gap, -0.004, 0.012))
    inv = np.linalg.inv(np.array(arm.matrix_world))
    V, N, UV = np.array(V), np.array(N), np.array(UV)
    me = bpy.data.meshes.new("Hair")
    me.from_pydata((V @ inv[:3, :3].T + inv[:3, 3]).tolist(), [], F)
    loops = np.array([l.vertex_index for l in me.loops])
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", UV[loops].ravel())
    me.shade_smooth()
    ln = N @ np.linalg.inv(inv[:3, :3])
    ln /= np.linalg.norm(ln, axis=1, keepdims=True)
    me.normals_split_custom_set_from_vertices(ln.tolist())
    me.materials.append(material())
    ob = bpy.data.objects.new("Player_Hair", me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = arm
    ob.matrix_parent_inverse.identity()
    g = ob.vertex_groups.new(name="Head")
    g.add(list(range(len(V))), 1.0, "REPLACE")
    ob.modifiers.new("Armature", "ARMATURE").object = arm
    print(f"hair: {count} locks, {len(F) * 2} triangles")
    return ob

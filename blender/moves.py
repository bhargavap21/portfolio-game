"""More things for people to do, from Mesh2Motion's clips (CC0): public/models/people/moves.glb.

Mesh2Motion's human has its own skeleton. Both it and our people (Mixamo's bones) are modelled standing in a
T, facing the same way, so a clip carries over bone by bone: take how far each bone has turned from the T, and
turn ours as far. Limbs and fingers are first lined up with theirs, because no two T poses are quite the same.

  git clone --depth 1 https://github.com/Mesh2Motion/mesh2motion-app .cache/mesh2motion
  .bpy/bin/python -I blender/moves.py            (needs only numpy and npx)
"""
import json
import os
import struct
import subprocess

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, ".cache", "mesh2motion", "static", "assets", "human", "animations")
PEOPLE = os.path.join(ROOT, "public", "models", "people")
TMP = os.path.join(ROOT, ".cache", "moves")

CLIPS = {
    "PhoneTalk": "idle-talkingphone",
    "FoldArms": "idle-foldarms",
    "Stretch": "idle-shakeoff",
    "TextWalk": "texting-walk",
    "Dance": "dance-simple",
}
# Ours: theirs, and whether to line the bone up first (not the back and feet: they are built differently,
# and at rest both are already standing straight).
BONES = {"Hips": ("pelvis", 0), "Spine": ("spine_01", 0), "Spine1": ("spine_02", 0), "Spine2": ("spine_03", 0), "Neck": ("neck_01", 0), "Head": ("head", 0)}
for S, s in (("Left", "l"), ("Right", "r")):
    BONES |= {
        f"{S}Shoulder": (f"clavicle_{s}", 0), f"{S}Arm": (f"upperarm_{s}", 1), f"{S}ForeArm": (f"lowerarm_{s}", 1), f"{S}Hand": (f"hand_{s}", 1),
        f"{S}UpLeg": (f"thigh_{s}", 1), f"{S}Leg": (f"calf_{s}", 1), f"{S}Foot": (f"foot_{s}", 0), f"{S}ToeBase": (f"ball_{s}", 0),
    }
    for F in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        BONES |= {f"{S}Hand{F}{i}": (f"{F.lower()}_0{i}_{s}", 1) for i in (1, 2, 3)}
AIM = {"Hand": "HandMiddle1", "UpLeg": "Leg", "Leg": "Foot", "Arm": "ForeArm", "ForeArm": "Hand"}
AIM_SRC = {"hand": "middle_01", "thigh": "calf", "calf": "foot", "upperarm": "lowerarm", "lowerarm": "hand"}


def load(path):
    """Read a GLB, undoing its mesh compression first."""
    os.makedirs(TMP, exist_ok=True)
    plain = os.path.join(TMP, os.path.basename(path))
    subprocess.run(["npx", "gltf-transform", "dequantize", path, plain], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
    b = open(plain, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20 : 20 + n]), b[28 + n :]


def accessor(j, blob, i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    w = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    dt = {5126: "<f4", 5123: "<u2", 5122: "<i2", 5121: "u1", 5120: "i1", 5125: "<u4"}[a["componentType"]]
    size = np.dtype(dt).itemsize * w
    start, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", size)
    out = np.stack([np.frombuffer(blob, dt, w, start + k * step) for k in range(a["count"])]).astype(np.float64)
    if a.get("normalized"):
        out = np.maximum(out / np.iinfo(np.dtype(dt)).max, -1)
    return out


def mat(q):
    x, y, z, w = np.asarray(q, float) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quat(m):
    # The largest of the four, for accuracy.
    t = np.array([1 + m[0, 0] - m[1, 1] - m[2, 2], 1 - m[0, 0] + m[1, 1] - m[2, 2], 1 - m[0, 0] - m[1, 1] + m[2, 2], 1 + m[0, 0] + m[1, 1] + m[2, 2]])
    i = int(t.argmax())
    q = {
        0: [t[0], m[1, 0] + m[0, 1], m[0, 2] + m[2, 0], m[2, 1] - m[1, 2]],
        1: [m[1, 0] + m[0, 1], t[1], m[2, 1] + m[1, 2], m[0, 2] - m[2, 0]],
        2: [m[0, 2] + m[2, 0], m[2, 1] + m[1, 2], t[2], m[1, 0] - m[0, 1]],
        3: [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], t[3]],
    }[i]
    return np.array(q) / np.linalg.norm(q)


def slerp(times, q, t):
    k = int(np.clip(np.searchsorted(times, t) - 1, 0, max(len(times) - 2, 0)))
    if len(times) == 1:
        return q[0]
    u = np.clip((t - times[k]) / (times[k + 1] - times[k]), 0, 1)
    a, b = q[k], q[k + 1] * (1 if q[k] @ q[k + 1] >= 0 else -1)
    r = a * (1 - u) + b * u  # frames are close together: normalising a straight blend is enough
    return r / np.linalg.norm(r)


class Rig:
    def __init__(self, j):
        self.nodes = j["nodes"]
        self.id = {n.get("name"): i for i, n in enumerate(self.nodes)}
        self.up = {c: i for i, n in enumerate(self.nodes) for c in n.get("children", [])}

    def world(self, i, rot={}, pos={}):
        """Rotation, scale and position of a node in the world, with some nodes' own values replaced."""
        n = self.nodes[i]
        r, s, p = mat(rot.get(i, n.get("rotation", [0, 0, 0, 1]))), n.get("scale", [1, 1, 1])[0], np.array(pos.get(i, n.get("translation", [0, 0, 0])), float)
        if i not in self.up:
            return r, s, p
        R, S, P = self.world(self.up[i], rot, pos)
        return R @ r, S * s, P + R @ (S * p)


def between(a, b):
    """The shortest turn that takes direction a to direction b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v = np.cross(a, b)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + a @ b)


def main():
    ours_j, _ = load(os.path.join(PEOPLE, "anims.glb"))
    ours = Rig(ours_j)
    buf = bytearray()
    out = {"asset": {"version": "2.0", "generator": "blender/moves.py"}, "scene": 0, "scenes": ours_j["scenes"], "nodes": [{k: v for k, v in n.items() if k in ("name", "children", "translation", "rotation", "scale")} for n in ours_j["nodes"]], "animations": [], "accessors": [], "bufferViews": []}

    def add(arr, kind):
        arr = np.asarray(arr, "<f4")
        out["bufferViews"].append({"buffer": 0, "byteOffset": len(buf), "byteLength": arr.nbytes})
        buf.extend(arr.tobytes())
        a = {"bufferView": len(out["bufferViews"]) - 1, "componentType": 5126, "count": len(arr), "type": kind}
        if kind == "SCALAR":
            a |= {"min": [float(arr.min())], "max": [float(arr.max())]}
        out["accessors"].append(a)
        return len(out["accessors"]) - 1

    for name, file in CLIPS.items():
        j, blob = load(os.path.join(SRC, f"{file}.glb"))
        rig = Rig(j)
        skin = j["skins"][0]
        ibm = accessor(j, blob, skin["inverseBindMatrices"])
        rest, restp = {}, {}
        for i, m in zip(skin["joints"], ibm):
            w = np.linalg.inv(m.reshape(4, 4).T)
            rest[i], restp[i] = w[:3, :3] / np.linalg.norm(w[:3, 0]), w[:3, 3]
        anim = j["animations"][0]
        keys = {}
        for c in anim["channels"]:
            s = anim["samplers"][c["sampler"]]
            keys[c["target"]["node"], c["target"]["path"]] = accessor(j, blob, s["input"])[:, 0], accessor(j, blob, s["output"])
        end = max(k[0][-1] for k in keys.values())
        times = np.linspace(0, end, max(2, round(end * 30) + 1))

        order = [b for b in sorted(BONES, key=lambda b: len(path(ours, b))) if b in ours.id and BONES[b][0] in rig.id]
        line = {}
        for b in order:
            theirs, align = BONES[b]
            line[b] = np.eye(3)
            if align:
                side = "Left" if b.startswith("Left") else "Right"
                part = b[len(side) :]
                stem, s = theirs.rsplit("_", 1)
                nxt = side + AIM[part] if part in AIM else (b[:-1] + str(int(b[-1]) + 1) if b[-1] in "12" else None)
                tgt = f"{AIM_SRC[stem]}_{s}" if stem in AIM_SRC else (f"{stem[:-1]}{int(stem[-1]) + 1}_{s}" if b[-1] in "12" else None)
                if nxt in ours.id and tgt in rig.id:
                    d = ours.world(ours.id[nxt])[2] - ours.world(ours.id[b])[2]
                    line[b] = between(d, restp[rig.id[tgt]] - restp[rig.id[theirs]])
                elif b[-1] == "3":
                    line[b] = line[b[:-1] + "2"]

        hips = ours.id["Hips"]
        H0 = ours.world(hips)[2]
        armR, armS, armP = ours.world(ours.up[hips])
        ratio = H0[1] / restp[rig.id["pelvis"]][1]
        rots, moves = {b: [] for b in order}, []
        for t in times:
            pose = {n: slerp(*v, t) for (n, p), v in keys.items() if p == "rotation"}
            shift = {n: np.array([np.interp(t, v[0], v[1][:, a]) for a in range(3)]) for (n, p), v in keys.items() if p == "translation"}
            local = {}
            for b in order:
                i = ours.id[b]
                src = rig.id[BONES[b][0]]
                turn = rig.world(src, pose, shift)[0] @ rest[src].T
                want = turn @ line[b] @ ours.world(i)[0]
                q = quat(ours.world(ours.up[i], local)[0].T @ want)
                if rots[b] and q @ rots[b][-1] < 0:
                    q = -q
                local[i] = q
                rots[b].append(q)
            p = H0 + (rig.world(rig.id["pelvis"], pose, shift)[2] - restp[rig.id["pelvis"]]) * ratio
            moves.append(armR.T @ (p - armP) / armS)
        T = add(times, "SCALAR")
        a = {"name": name, "channels": [], "samplers": []}
        for b, arr, kind, where in [*((b, rots[b], "VEC4", "rotation") for b in order), ("Hips", moves, "VEC3", "translation")]:
            a["samplers"].append({"input": T, "output": add(arr, kind), "interpolation": "LINEAR"})
            a["channels"].append({"sampler": len(a["samplers"]) - 1, "target": {"node": ours.id[b], "path": where}})
        out["animations"].append(a)
        print(name, f"{end:.2f} s,", len(order), "bones")

    out["buffers"] = [{"byteLength": len(buf)}]
    head = json.dumps(out).encode()
    head += b" " * (-len(head) % 4)
    raw = os.path.join(TMP, "moves.raw.glb")
    with open(raw, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(buf)) + struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(buf), b"BIN\0") + buf)
    dst = os.path.join(PEOPLE, "moves.glb")
    subprocess.run(["npx", "gltf-transform", "resample", raw, raw], check=True, cwd=ROOT)
    subprocess.run(["npx", "gltf-transform", "meshopt", raw, dst], check=True, cwd=ROOT)
    print("moves.glb", os.path.getsize(dst) // 1024, "KB")


def path(rig, name):
    i, out = rig.id.get(name), []
    while i in rig.up:
        i = rig.up[i]
        out.append(i)
    return out


if __name__ == "__main__":
    main()

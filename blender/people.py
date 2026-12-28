"""Convert Mixamo downloads into the game's people.

    python -I blender/people.py --chars <dir of character FBX> --anims <dir of Idle/Walking/Running FBX> \
        [--out public/models/people] [--tex 1024]

Characters: Mixamo "FBX Binary", T-pose, with skin. One GLB each, named after the file
(lower-case, spaces to dashes), mesh + skeleton only, textures as WebP no larger than --tex.

Animations: Mixamo "FBX Binary", without skin, walk and run "In Place". They are put on one
skeleton and written once to anims.glb as clips "Idle", "Walk" and "Run"; three.js plays them
on any body, because every body's bones are renamed to the same plain names ("Hips", not
"mixamorig:Hips" or "mixamorig2:Hips", which differ between downloads).

The raw Mixamo files stay out of the repo: only the converted GLBs are committed.
"""
import argparse
import os
import re
import sys

import bpy

PREFIX = re.compile(r"^mixamorig\d*:")
# File name pattern -> clip name, first match wins (so "Start Walking" is StartWalk, not Walk, and
# "Running Jump" is Jump, not Run). Clips Human.tsx doesn't know are kept and ignored.
CLIPS = [
    (r"stand to sit|sit down", "SitDown"),
    (r"sit to stand", "StandUp"),
    (r"sitting|seated", "Sit"),
    (r"start", "StartWalk"),
    (r"jump", "Jump"),
    (r"sprint|fast run", "Sprint"),
    (r"scared|terrified|flee|run away", "Flee"),
    (r"knock|fall|hit by|death", "KnockedDown"),
    (r"getting up|get up|stand up|standing up", "GetUp"),
    (r"hit|flinch|react", "Flinch"),
    (r"wav", "Wave"),
    (r"talk", "Talk"),
    (r"point", "Point"),
    (r"enter", "CarEnter"),
    (r"exit", "CarExit"),
    (r"driv|steer", "Drive"),
    (r"idle", "Idle"),
    (r"walk", "Walk"),
    (r"run", "Run"),
]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, ignore_leaf_bones=True)
    return [o for o in bpy.data.objects if o not in before]


def strip_prefixes(arm):
    """Rename bones to their plain names. Renaming through bpy also renames the skinned
    meshes' vertex groups and the armature's active action's curves."""
    for b in arm.data.bones:
        b.name = PREFIX.sub("", b.name)
    act = arm.animation_data and arm.animation_data.action
    if act:  # belt and braces: some imports leave curves on the old names
        for fc in getattr(act, "fcurves", []):
            fc.data_path = re.sub(r'pose\.bones\["mixamorig\d*:', 'pose.bones["', fc.data_path)


def shrink_textures(limit):
    for img in bpy.data.images:
        if img.size[0] > limit or img.size[1] > limit:
            k = limit / max(img.size)
            img.scale(max(1, int(img.size[0] * k)), max(1, int(img.size[1] * k)))


def export(path, animations):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_image_format="WEBP",
        export_animations=animations,
        export_skins=True,
        export_apply=False,
        export_yup=True,
    )
    print(f"wrote {path} ({os.path.getsize(path) // 1024} KB)")


def character(path, out, tex):
    reset()
    objs = import_fbx(path)
    arm = next(o for o in objs if o.type == "ARMATURE")
    strip_prefixes(arm)
    if arm.animation_data:
        arm.animation_data.action = None  # T-pose only; motion comes from anims.glb
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    shrink_textures(tex)
    name = re.sub(r"[^a-z0-9]+", "-", os.path.splitext(os.path.basename(path))[0].lower()).strip("-")
    export(os.path.join(out, f"{name}.glb"), animations=False)
    return name


def clip_name(path):
    stem = os.path.basename(path).lower()
    for pattern, name in CLIPS:
        if re.search(pattern, stem):
            return name
    return None


def animations(folder, out):
    reset()
    files = sorted(f for f in os.listdir(folder) if f.lower().endswith(".fbx"))
    keep = None
    used = {}
    for f in files:
        name = clip_name(f)
        if name:  # a second Talk becomes Talk2, so Human.tsx can pick between them
            used[name] = used.get(name, 0) + 1
            if used[name] > 1:
                name = f"{name}{used[name]}"
        if not name:
            print(f"skipping {f}: its name matches no clip in CLIPS")
            continue
        objs = import_fbx(os.path.join(folder, f))
        arm = next(o for o in objs if o.type == "ARMATURE")
        strip_prefixes(arm)
        act = arm.animation_data.action
        act.name = name
        act.use_fake_user = True
        if keep is None:
            keep = arm
        else:
            for o in objs:
                bpy.data.objects.remove(o, do_unlink=True)
        # One NLA track per clip so the exporter writes each as its own animation.
        if not keep.animation_data:
            keep.animation_data_create()
        track = keep.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, int(act.frame_range[0]), act)
    if keep is None:
        sys.exit("no Idle / Walking / Running FBX found")
    keep.animation_data.action = None
    for o in list(bpy.data.objects):  # anims.glb carries the skeleton only
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.scene.render.fps = 30
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, "anims.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_skins=True,
        export_yup=True,
    )
    print(f"wrote {path} ({os.path.getsize(path) // 1024} KB)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chars", help="omit to rebuild only anims.glb")
    ap.add_argument("--anims", required=True)
    ap.add_argument("--out", default="public/models/people")
    ap.add_argument("--tex", type=int, default=1024)
    a = ap.parse_args()
    names = [
        character(os.path.join(a.chars, f), a.out, a.tex)
        for f in sorted(os.listdir(a.chars) if a.chars else [])
        if f.lower().endswith(".fbx")
    ]
    animations(a.anims, a.out)
    print("HUMANS =", names, "(put the player's body first in components/game/Human.tsx)")


if __name__ == "__main__":
    main()

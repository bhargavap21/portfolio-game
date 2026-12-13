---
name: add-character
description: Add or replace a person in the game (the player or the crowd) from Mixamo FBX downloads, or add an animation clip. Use when given character or animation FBX files.
---
# Characters and animation

Bodies are skinned Mixamo characters; one `anims.glb` (`Idle`, `Walk`, `Run`) drives all of them.

What to ask for, if files are missing:
- Characters: FBX Binary, T-pose, **with skin**.
- Animations: FBX Binary, walk and run ticked **In Place** (skin or no skin both work).

Convert (raw FBX stays outside the repo):

```bash
.bpy/bin/python -I blender/people.py --chars <dir> --anims <dir> --out public/models/people
```

It strips the `mixamorig:` / `mixamorig1:` prefixes so clips fit every body, shrinks textures to 1024 and
writes one GLB per character plus `anims.glb`. A clip is recognised by `idle`, `walk` or `run` in its file
name; remove duplicates and near-matches (`Start Walking`) from the folder first, or they collide.

Then list the ids in `HUMANS` in `components/game/Human.tsx`. **The first id is the player**; the crowd
shares the rest. Only the player's body is preloaded, so order matters for load size.

Adding a new clip (jump, sit, wave): extend `CLIPS` in `people.py`, add an action in `Human.tsx` beside
idle / walk / run with its own weight, and drive it from the handle. Keep the blend by ground speed.

Check with a playtest: standing, walking and sprinting screenshots, feet on the ground, hair not
see-through (alpha-blended hair is switched to alpha-test in `Human.tsx`), about 1.75 m beside a door.

A likeness of a real person (Bhargava's own face) ships in a public repo: say so before committing it.

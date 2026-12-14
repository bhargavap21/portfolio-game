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

Then list the ids in `HUMANS` in `components/game/Human.tsx`: the crowd. Every pedestrian wears one of
them in a random `Variant` (top, bottom, shoes and hair recoloured at the garment's own light and shade,
skin multiplied, height and build scaled), so a new body multiplies the variety. Meshes are sorted into
parts by name (`partOf`): a new body whose meshes are named differently needs a rule there. Check with
`/?lineup`, which stands the first dozen people in front of the house.

**The player** is `PLAYER` (`player.glb`), built by `blender/player.py` from Ch42 and a front photo of
Bhargava: tattoos inpainted, skin set to the photo's cheeks, face projected from the photo onto the
front of the head, white tee, dark fuller hair. The photo stays local (pass its path); landmarks for a
new photo are `--eyes-mouth`. Height (5'9") and build are `PLAYER_SCALE`, at run time.

Adding a new clip (jump, sit, wave): extend `CLIPS` in `people.py`, add an action in `Human.tsx` beside
idle / walk / run with its own weight, and drive it from the handle. Keep the blend by ground speed.

**Poses made in code.** `Sit` and `Drive` have no Mixamo clip yet: `POSES` in `Human.tsx` builds them at
load on each body's own skeleton (idle's first frame, then chosen bones aimed along directions in the
body's frame, the body lowered in the hips track). A downloaded clip of the same name replaces one. Who
sits where is `components/game/seats.ts`: street and plaza benches come from the city layout; anything
else (an interior's chairs) calls `registerSeats`, and the player (E) and the crowd use it. Playtest
hooks: `__seats`, `__sitNpc(i, seat)`, `__traffic`, `__camYaw(yaw, pitch)`, `__scene`.

Check with a playtest: standing, walking and sprinting screenshots, feet on the ground, hair not
see-through (alpha-blended hair is switched to alpha-test in `Human.tsx`), about 1.75 m beside a door.

A likeness of a real person (Bhargava's own face) ships in a public repo: say so before committing it.

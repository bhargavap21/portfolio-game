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
node scripts/pack-people.mjs   # simpler shapes for a distance; the game expects them
```

It strips the `mixamorig:` / `mixamorig1:` prefixes so clips fit every body, shrinks textures to 1024 and
writes one GLB per character plus `anims.glb`. A clip is recognised by `idle`, `walk` or `run` in its file
name; remove duplicates and near-matches (`Start Walking`) from the folder first, or they collide.

Then list the ids in `HUMANS` in `components/game/Human.tsx`: the crowd. Every pedestrian wears one of
them in a random `Variant` (top, bottom, shoes and hair recoloured at the garment's own light and shade,
skin multiplied, height and build scaled), so a new body multiplies the variety. Meshes are sorted into
parts by name (`partOf`): a new body whose meshes are named differently needs a rule there. Check with
`/?lineup`, which stands the first dozen people in front of the house.

**The player** is `PLAYER` (`player.glb`), built by `blender/player.py` from Ch42 and photos of Bhargava:

```bash
.bpy/bin/python -I blender/player.py --fbx <Ch42_nonPBR.fbx> --neutral <close photo, mouth closed> \
    --front <front photo from 1.5 m or more> --more <front video frames...> --landmarker <face_landmarker.task>
```

It needs `opencv-python-headless scipy mediapipe` beside `bpy`, `libegl1 libgles2` on a bare Linux box, and
the landmark model (URL in `face.py`). `face.py` fits the head's shape to the photos and paints its own
2048 texture; `hair.py` grows the curls; `player.py` does the tattoos, skin tone, tee and materials. Photos
stay local. Never project a smiling photo onto the mouth: the mesh's mouth is closed, and it looks wrong
from every angle. Judge skin tone in the game, not in Blender (`SKIN_LIFT`): the game's light is darker.
Height (5'9") and build are `PLAYER_SCALE`, at run time. Look at the face with `/?selfie=0.62&tod=9.5` and
`__camYaw(Math.PI, 0.02)`.

Adding a new clip (jump, sit, wave): extend `CLIPS` in `people.py`, add an action in `Human.tsx` beside
idle / walk / run with its own weight, and drive it from the handle. Keep the blend by ground speed.

**Sitting and driving.** `anims.glb` has Mixamo `SitDown` ("Stand To Sit"), `Sit` ("Sitting Idle"),
`StandUp` ("Sit To Stand") and `Drive`. `SitDown` and `StandUp` keep their travel (`KEEP_TRAVEL`) and
are lined up on `Sit` at load: sitting down starts `seatStep("SitDown")` in front of the seat, standing
up ends `seatStep("StandUp")` in front, so callers place the body there. `play(name, { then })` chains
one clip into the next. If a build lacks `Sit` or `Drive`, `POSES` in `Human.tsx` builds a stand-in
pose on each skeleton. `CarEnter` / `CarExit` are in the file but not wired: they need a door and a
car whose seat matches the clip. Who
sits where is `components/game/seats.ts`: street and plaza benches come from the city layout; anything
else (an interior's chairs) calls `registerSeats`, and the player (E) and the crowd use it. Playtest
hooks: `__seats`, `__sitNpc(i, seat)`, `__traffic`, `__camYaw(yaw, pitch)`, `__scene`.

Check with a playtest: standing, walking and sprinting screenshots, feet on the ground, hair not
see-through (alpha-blended hair is switched to alpha-test in `Human.tsx`), about 1.75 m beside a door.

A likeness of a real person (Bhargava's own face) ships in a public repo: say so before committing it.

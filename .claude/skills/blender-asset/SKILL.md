---
name: blender-asset
description: Make or change a 3D asset or texture for the city (buildings, facades, the house, props, vehicles). Use for any art-quality work, and when deciding between scripted Blender, the Blender MCP and Meshy.
---
# Blender assets

Every asset is produced by a script in `blender/` and can be rebuilt from nothing. Keep that true: an
asset that exists only as a binary someone exported by hand cannot be fixed later.

## Which tool

- **Headless `bpy` (default).** Works anywhere, reproducible, reviewable in a diff.
  `python -m venv .bpy && .bpy/bin/pip install bpy`, then `.bpy/bin/python -I blender/<script>.py`.
- **Blender MCP** (on Bhargava's machine, when its tools are listed): for looking at a scene, trying a
  material or lighting interactively, and rendering a preview. Once it looks right, write the result back
  into the script. If a call does not answer within a minute or two, stop retrying and use headless.
- **Meshy** (when connected): for organic or one-off hero shapes that are slow to model by hand, such as a
  statue, a distinctive vehicle or a sign. Prompt for an original design, never "in the style of" a named
  game or brand. Treat the output as raw material: bring it through Blender to fix scale and origin, cut
  the triangle count, and bake to the same texture budget as everything else. Note it in the README's
  asset table with the tool and date.
- **World taste skill** (when listed): read it before choosing shapes, palette and materials.

## House rules for a model

- Metres, +Y up in glTF, origin at ground centre, facing +Z.
- Join the static parts, unwrap, bake colour × AO and roughness to one atlas (`blender/atlas.py`), one
  material: one draw call. Keep as separate named nodes only what the game changes at run time (the
  house's `Roof`, glass, screens, a car's `CarPaint`).
- Export GLB with WebP textures. Rough budgets: a prop under 100 KB, the house about 1 MB, a body under
  3 MB. Report the real file sizes when you finish.
- Repeated things (lamps, benches, trees, cars) go in `props.glb` and are drawn by `Props.tsx` as
  instances, looked up by node name. Add the name there and to the placement in `City.tsx`.
- Facades are a 12 m × 14 m wall section baked to albedo, normal, roughness and an emissive window mask;
  `City.tsx` maps them at world scale, so the section must tile.

## Bakes that went wrong before

- Black bake: the low-poly target was rotated. Keep the wall in the XY plane facing +Z.
- Flat normal map: bake height as emission and derive normals in numpy (see `facades.py`).
- Giant texture tiles after `smart_project`: it overwrote the UVs; use Object coordinates for tiling
  surfaces such as roofs and rugs.
- White glass in the game: glass is tinted in code (`Home.tsx`), not in the bake.

Then pack it (README, "After rebuilding"): people, props, vehicles and the house need their far and shadow shapes.

Finish by loading the asset in the game and looking at it (playtest skill), in daylight and next to a
character for scale.

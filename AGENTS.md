# Portfolio game

Read [CLAUDE.md](CLAUDE.md) first: its rules, code map and pitfalls apply to every agent, and it wins where the two differ.

Build an original browser-based city where exploring landmarks reveals entries from the résumé. Preserve working navigation, interactions, and the direct résumé route as the city evolves.

## 3D art and rendering

- Establish the high-quality look in Blender first. Preserve the editable source or generation script so browser exports can be rebuilt and compared with the reference.
- Bake static ambient occlusion, lighting, and material detail into textures where the look is fixed. Use the existing Blender atlas and facade scripts first. Keep emissive masks or lightmaps separate where appropriate, and avoid applying the same lighting twice. Keep runtime lighting for objects and effects that need to react to motion or gameplay.
- Export browser-ready glTF/GLB. Merge nearby static meshes that share materials within a chunk, and instance repeated props. Preserve separate nodes for animated or interactive parts such as the house roof and vehicle lights. Use spatial bounds that let the renderer cull each batch.
- Decimate geometry selectively. Prioritize distant models and unseen detail, and compare from gameplay camera distances. Preserve silhouettes, readable landmarks, character deformation, and the textures that carry visual detail.
- Keep texture sizes and asset loading proportional to what the player can see. Reuse atlases and shared models, and load additional assets by chunk as needed.
- Poly Haven and Sketchfab are candidate sources. Check each asset's redistribution and modification terms and record its source, license, and required attribution before adding it.
- Check optimized scenes from the same viewpoints in the browser. When tuning performance, compare download size, triangles, draw calls, and frame time using the same route and quality settings.

## World Taste art direction

Use the installed `world-taste` skill when building or reviewing the 3D city. The portfolio is an original, playable neighborhood where a visitor can walk from home, enter a car and discover résumé landmarks.

- Use Rainy City Afternoon as the reference mood; the game itself runs a full day in every weather (`?tod=14.5&weather=rain` sets both). Frame the first exterior reference from pedestrian eye level at the home driveway. Keep the parked car, front door and route onto the street readable. Aim for realism 9/10, density 7/10 and street life 7/10.
- Collect real overcast street and campus photographs for the viewpoints being changed. Credit them in the development references. Compare the shape of reflections, surface roughness, shadow softness and the separation between the foreground and distant buildings. Damp asphalt, painted metal and cloth should respond differently to the same sky.
- Capture repeatable views from the driveway, the car chase camera and the campus entrance when those areas change. Check that the bench reads as a seat, the campus passage gate shows where it swings and the exit from the parked car stays clear. Review moving characters and steering at reduced playback speed when changing animation.
- Use the same route, viewport and render scale before and after visual changes. Report FPS, 95th-percentile frame time and draw calls against the 60 FPS target. Preserve chunk culling and material batching when adding street detail.

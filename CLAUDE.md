# Portfolio game

Bhargava's personal site as a walkable island with a town on it: the landmarks are jobs, projects and roles.
`/` is the game, `/resume` is the same content as a plain page. Live: production deploys from `main` on Vercel.

## Rules that outrank the task

- **Original world.** Crime-city *genre*, never a recreation: no names, logos, characters, music, maps or
  recognisable landmarks from an existing game. This applies to generated assets too (Meshy prompts, textures).
- **Content is real.** Everything a visitor reads comes from `content/profile.json`, which follows the
  resume. Never invent a job, date or metric; if the resume doesn't say it, the game doesn't.
- **Private stays private.** No phone number, no personal email, no Mobius internal numbers (revenue, cash,
  customers, raise, MRR, MAU). The repo is public, so this covers code, content, commit messages and PR text.
  `npm run check:content` enforces the content half; run it after any change under `content/`.
- **Raw downloads are not committed.** Mixamo FBX and other source files stay local (`*.fbx` is ignored);
  only converted GLB / WebP goes in `public/`. Record every third-party asset and its licence in the README.
- **Never merge or deploy to production on your own.** Open a PR, give the preview, merge when asked.

## Commands

```bash
npm run dev            # http://localhost:3000
npm run build          # must pass before any push
npx tsc --noEmit       # fast type check while iterating
npm run check:content  # refs resolve, no private data
node scripts/playtest.cjs   # headless walk-through, see the playtest skill
node scripts/perf.cjs       # load times and frame cost; results in docs/performance.md
```

There is no unit-test suite. A change to anything under `components/game/` is verified by building and
by a playtest with a screenshot you have looked at, not by the type checker alone.

## Map of the code

| Where | What |
|---|---|
| `content/profile.json`, `content/world.json` | What is said, and where each site stands (`ref` joins them) |
| `lib/store.ts` | zustand state: overlay, travel, visited, nearby, camera |
| `components/game/Stages.tsx`, `later.ts`, `first.ts`, `lib/first.ts` | The world comes in by stages: land, house and player first, the rest built out of sight and shown when ready. What the first stage downloads is listed in `lib/first.ts` |
| `components/game/images.ts`, `lib/assets.ts`, `lib/slices.ts` | Pictures decoded off the main thread; fingerprinted file addresses (cached for good); long jobs in slices |
| `components/game/cull.ts`, `people.ts`, `Lamps.tsx` | Instances drawn only when in view, simpler far off; the people's materials and distances; a few real lights shared by all lamps |
| `components/game/Bench.tsx`, `scripts/perf.cjs` | `/?bench`: a fixed route that reports frame rate on a real device; the headless measurements |
| `components/game/shared.ts` | `live` (player pos, yaw, game clock), chunk constants, interactables |
| `components/game/layout.ts` | The island plan: letter map of zones, `groundY` (terrain), `floorY` (what you stand on), streets, bridges, country roads, `PLACES` on the map |
| `components/game/wilds.ts`, `Terrain.tsx`, `Trees.tsx` | What stands on open land; ground, water, bridges and pier; trees near and far |
| `components/game/roads.ts`, `Traffic.tsx`, `Pedestrians.tsx` | Junctions, turns, traffic lights and walking routes; the vehicles and people that follow them |
| `components/game/vehicles.ts`, `Cars.tsx`, `Bikes.tsx`, `rideModel.ts` | Specs and parking spots; driving, riding; turning a `rides.glb` vehicle into few draw calls |
| `components/game/City.tsx` | Seeded 48 m chunks; all within `viewRadius` render, only the 3×3 near the player get colliders |
| `components/game/Pois.tsx`, `Home.tsx` | Hand-built sites and the house; they reserve their chunk |
| `components/game/sites.ts`, `Interior.tsx`, `Door.tsx`, `signage.ts` | Each landmark's room: shell, doorway, colliders, furniture, walls drawn from the profile; doors (`doors` map in `shared.ts`) |
| `components/game/rooms.ts`, `roomKit.ts` | The ten rooms' layouts, and the helpers they are written with (desk, racks, lamps, rugs); every lamp there also goes into the bake |
| `components/game/Outdoors.tsx` | Scenery hidden while you are in a room facing away from its door. No lights inside it: the count must not change |
| `components/game/house.ts` | The house's floor plan and colliders (both floors, stairs, garage); must match `blender/house.py` |
| `components/game/Neighborhood.tsx` | Neighbour houses, driveways and hedges on the residential blocks round the house |
| `components/game/Wardrobe.tsx`, `outfits.ts` | The closet's outfit picker and the outfits (recolours of the player's clothes) |
| `components/game/Player.tsx` | Capsule body, camera with wall collision, pointer lock, interaction |
| `components/game/interact.ts`, `seats.ts` | `actionFor`: the one thing E, the touch button and the prompt do right now; the places you can sit (`lift` for stools and beds) |
| `components/game/LandmarkEntrance.tsx`, `CampusPassage.tsx` | Glazing, stone base and cornice round each landmark; the covered walk beside the campus hall and its gate |
| `components/game/Landmarks.tsx`, `Beams.tsx` | Each landmark's skyline: construction frame and crane, lab dome, clock tower; instanced struts |
| `components/game/RoadMarkings.tsx` | Road paint and crossings |
| `components/game/buildings/plan.ts`, `walls.ts`, `kit.ts`, `Buildings.tsx` | The ordinary buildings: `planBuilding` designs one from its seed (style, ground floor, tiers, roof), `walls.ts` cuts its walls, `kit.ts` places windows, cornices and stoops from `citykit.glb` |
| `components/game/buildings/facades.ts` | The twelve kinds of building with their own bays, storeys, roofs and names (`KINDS`): what each is made of and what stands out from its walls, as boxes and flat pieces. `City.tsx` `KINDS` says which district gets which |
| `components/game/buildings/logos.ts`, `public/fonts/signs` | Shop lettering: typefaces, which suit which trade, logo layouts. Faces load when a shop using one comes near |
| `components/game/Skyline.ts` | Every building from afar: boxes and roof prisms, windows by shader, colours from the plan |
| `components/game/buildings/stores.ts`, `trades.ts` | Who trades where: `openStores` deals each shop a brand, colours, front, sign and window so none match; `trades.ts` is what each trade sells and is called. `__storeAudit()` in the console lists any that match |
| `components/game/buildings/frontage.ts`, `signs.ts`, `fitout.ts`, `room.ts`, `Shops.tsx`, `ShopMenu.tsx` | A shop: its front, its signs, how the room is laid out for its trade, that room built as one mesh with its light baked in, doors and people, buying something |
| `components/game/buildings/glass.ts`, `work.ts` | Rooms painted behind window glass; the queue that spreads building work over frames |
| `components/game/Human.tsx` | Skinned Mixamo bodies; `anims.glb` (Mixamo) and `moves.glb` (Mesh2Motion) drive every body |
| `components/game/jumpMotion.ts` | The player's jump, posed in code and scrubbed by phase from `Player.tsx` |
| `components/game/Props.tsx` | Instanced props from the prop GLBs |
| `components/game/Tour.tsx`, `tourCamera.ts`, `lib/tour.ts`, `lib/pace.ts` | Guided tour: card and timer, camera per building, stops in resume order, reading-time maths (both fast paths must stay under 2 min) |
| `components/game/Hud.tsx`, `Game.tsx` | Overlays, minimap, journal, keymap, pause |
| `components/game/atmosphere.ts`, `Lighting.tsx`, `Weather.tsx` | Clock and weather state; shader sky, sun/moon light and env map; rain, wet ground, thunder. `?tod=14.5&weather=rain`, `scripts/sky-shots.cjs` |
| `components/game/Sky3D.tsx`, `Effects.tsx` | Desktop sky: atmosphere and volumetric clouds as a post pass; steps down to the dome when slow. `?sky=dome\|low\|medium\|high` |
| `components/game/Grass.tsx` | Blades of grass on the lawns near the player (desktop); paving and houses are holes listed there |
| `components/game/StreetMap.tsx` | Minimap and island map, drawn from `layout.ts`; `placeNames` keeps the labels off each other |
| `app/globals.css` | The one UI look (rules in its header): no gradients, pills or glass; one amber accent |
| `blender/*.py` | Every art asset, rebuilt headless; see the blender-asset skill |

## Things that bit us

- **Game time is `live.t`**, advanced only in `Player`. Anything animated must read it (not the R3F clock),
  or it keeps moving while paused.
- **Pause is real:** on blur or an open overlay the canvas `frameloop` is `"never"` and physics is paused.
  New per-frame code needs nothing extra; new timers or `setInterval`s must check the store.
- **Pointer-lock spikes.** Browsers emit one enormous `movementX` now and then. `Player` drops them; keep
  that guard when touching mouse look, or the camera flips and WASD "teleports" the player.
- **One prompt, one action.** What E does is decided only in `interact.ts`; `Player` picks the nearest thing in
  sight. Don't add a second check in `Hud`, `Game` or `TouchControls`, or they drift apart (E once opened a page
  while the screen said "stand up"). Test with a walking key held: people press E on the move.
- **Skinned meshes** need `SkeletonUtils.clone` (a plain clone shares the skeleton) and
  `frustumCulled = false`. Bone names are prefix-stripped by `blender/people.py` so any clip fits any body.
- **Mesh compression moves a prop's size and height into its node transform** (positions are stored in -1..1).
  Anything that takes geometry out of a GLB must keep that transform; `partsOf` in `Props.tsx` does. Losing it
  draws the prop at the wrong scale and half underground, which is easy to miss.
- **glTF blended materials load with `depthWrite` off.** Turning one into a cut-out (leaves) needs it back on.
- **Shader edits that redefine `texture2D`** must wrap single chunks: three reads its own lookup tables with it.
- **Post effects that ask for depth run first.** `postprocessing` sorts the effects of one `EffectPass` by
  attribute, so an effect that must follow the clouds has to declare `EffectAttribute.DEPTH` too.
- **With the volumetric sky on, the dome is hidden and scene fog is pushed away** (`skyMode` in `Lighting.tsx`);
  the haze is drawn in `Sky3D.tsx`. Anything that relies on `scene.fog` needs both paths.
- **Paving laid on a lawn needs a hole in `Grass.tsx`**, or grass grows through it.
- **One NaN pixel turns the screen white.** Bloom spreads it into a big straight-edged rectangle. The usual source is a
  zero normal: two corners of a polygon in the same place. `Quads.flat` and the guard on bloom in `Effects.tsx` handle
  it; geometry built elsewhere must not store a normal of length 0. Software rendering may not show it: test on a real GPU.
- **Don't recolour or re-key shared materials per instance**: props and facades share them city-wide.
- **The house plan lives twice**: `blender/house.py` (what you see) and `components/game/house.ts`
  (what you collide with). Move a wall in one, move it in the other.
- **`common.box` under the bpy wheel bakes its location into the vertices**, so a `rotation_euler` set
  afterwards turns it about the world origin. `house.py` wraps it to keep the origin; other scripts that
  rotate boxes need the same.
- **Moved something in `rooms.ts`? Re-bake that room**, or its old shadow stays on the floor:
  `npm run build && node scripts/dump-rooms.cjs --only <id> && .bpy/bin/python -I blender/bake_rooms.py <id>`
  (under a minute). Floors, walls and rugs ignore live lamps; only furniture and people take them.
- **Two shops can pass the rules and still look alike.** After changing `stores.ts`, `trades.ts` or the city's
  layout, run `__storeAudit()` and also photograph the fronts and look: the first rules said 0 matches while
  dozens of pairs looked the same.
- **Sameness comes from shape, not colour.** Recolouring one box with one window grid still reads as one building; a new
  kind needs its own bay width, storey height, roof or depth. The same goes for signs: a new typeface or layout
  counts, a new colour doesn't. `__plans()` in the console lists every building with its kind.
- **The plaster under all trim is a mid grey**, so `walls.ts` lifts the colours in `facades.ts` to land as written.
- **Doors and openings in the wall** are holes in `plan.holes` (`DOORWAYS`); without one a recessed door is behind brick.
- **Anything slow to build in a street goes through `queueWork`** (`buildings/work.ts`), or walking stutters.
  Whatever it makes (geometry, sign textures, a person's skeleton) must be disposed on unmount: the city makes
  and drops hundreds as you walk.
- **Values that are constant over a pane must be `flat varying`** in `glass.ts`: interpolated, they differ by a
  hair between pixels and the hash of them turns the room into speckle.
- A stale `next start` keeps serving the old build. `scripts/playtest.cjs` starts and stops its own; if you
  start one by hand, kill it before the next build.
- TypeScript is pinned to 5.x on purpose.

- **Heights:** city blocks are at y = 0, open land is not. Anything placed or moved outside the blocks needs `groundY`
  or `floorY`; water is wherever the ground is under `WATER`.
- **Real lights are a fixed pool** (`Lamps.tsx`): give it a lamp, don't add a light. Changing how many lights, or shadow
  casters, exist recompiles every shader and freezes the game.
- **Never `clone()` a picture and set `needsUpdate`**: it goes to the graphics card again. Use `share()` in `images.ts`.
- **New scenery belongs in a `Stage`.** Put it in stage 0 and everyone waits for it before they can walk.
- **Rebuilt an asset? Pack it**: `pack-people.mjs`, `pack-far.mjs`, `pack-vehicles.mjs`, `split-home.mjs` in `scripts/`
  add the simpler far shapes and shadow shapes the game expects.
- **Headless scripts must wait for the whole city** (`filled` in `scripts/game-page.cjs`), not only the loading screen.
  A stub that skips drawing must still let other scenes through: far trees are pictures the game renders for itself.
- **Headless runs draw in software**, seconds a frame. Skip the draw calls while you walk or drive (stub
  `window.__three.gl.render`) and draw only the frames you look at. `__fly([x,y,z,tx,ty,tz])` places the camera,
  `__fly()` lets go; `__enterCar(id)`, `__placeCar(x, z, yaw)` and `__exitCar()` test vehicles.

## Tools on Bhargava's machine

Blender (through its MCP), Meshy for generated meshes, the world taste skill for art direction, and the
Vercel CLI are set up there. A cloud session may not reach them: check what is actually listed before
planning around one, and fall back to headless `bpy` and the GitHub → Vercel integration, which always work.
Use the world taste skill, when it is listed, before deciding how something should look, not after.

## Skills in `.claude/skills`

`playtest`, `add-content`, `blender-asset`, `add-character` and `ship` are ours. `dream-loop` is third-party
(MIT, by Anshu Chimala, vendored unchanged from github.com/achimala/dream-loop): generate a target
screenshot, build toward it, have a fresh-context judge score the live screenshot, repeat. Use it for
visual-quality passes. It was written for another agent, so here:

- This file's rules win over it. A target image or asset prompt never names an existing game, and the
  panels' text never comes from an image.
- Use its **Pro** workflow (you build; a fresh subagent judges). Its screenshots come from
  `scripts/playtest.cjs`, at the same spot and camera each round.
- It needs an image generator for the target and, for image-to-3D, a `FAL_KEY`. Fal jobs cost money per
  asset: with no key or no stated budget from Bhargava, use Meshy or Blender instead and say so. If there
  is no way to make the target image, ask for one rather than looping without it.
- Whatever it generates goes through the blender-asset budgets and the README asset table.
- Its working folder `.dream-loop/` is ignored by git.

Long unattended runs: keep a short log in `.dream-loop/log.md` (round, what changed, judge score, screenshot
path), commit each round that improves the score to the PR branch, and stop at the skill's exit criteria
or the time budget, whichever comes first. Do not merge at the end.

## Working with Bhargava

They drop short requests and check back later. Do the reversible thing and show it (a screenshot beats a
description); ask only when the choice changes what the site is. They want realistic, game-quality people
and surfaces, not low-poly. Say what you measured, and never quote a frame rate or load time you didn't.

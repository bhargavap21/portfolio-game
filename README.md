# Portfolio game

A personal site you can walk around: an island with a town on it, where the landmarks are jobs, projects and roles,
plus two ways to take in the whole resume in under two minutes without playing.

![The island](docs/island.jpg)

- `/` the city (React Three Fiber, Rapier physics). WASD, Shift to run, Space to jump, mouse to look, E to read.
- `/resume` the resume as a static page: one highlight per entry, the full bullets a click away. It also ships inside `/` for search engines.
- `/?tour` the guided tour: the camera visits every building in turn with a caption, and moves on by itself.
- `/?at=<site id>` drops you at one site's entrance, e.g. `/?at=ouroboros`.

## Content is data

Everything you read in the game comes from two files:

- `content/profile.json` – experience, projects, leadership, education, skills.
- `content/world.json` – where each site stands in the city and which profile entry it shows (`ref`).

Every entry has a `highlight` (one or two lines, `**bold**` for the part to catch), used by `/resume` and the tour.
`npm run check:content` works out how long both take to read and fails at two minutes.

Adding a project is one entry in `profile.json` and one site in `world.json`. `npm run check:content`
fails if a site points at nothing, two sites share a block, or a phone number, email address or
Mobius revenue/user numbers slipped in. Run it before every content change.

## How the city works

- The world is one island, about 700 m across, with open sea on every side. Its plan is a small letter map in
  `components/game/layout.ts` (downtown, midtown, old town, houses, harbour, park, river, lake, beach, hills,
  farmland), and the same file gives the height of the ground anywhere, the streets, the bridges and the country roads.
- It is built in 48 m chunks. City blocks (`City.tsx`) come from a seeded random generator and open land from
  `wilds.ts`, so every visitor sees the same island and nothing is stored. Near chunks draw in full, the rest of the
  land and the woods as one coarse mesh and simplified trees (`Terrain.tsx`, `Trees.tsx`). Only the 3×3 chunks round
  the player get walls to bump into; the ground is solid two chunks out.
- You can swim. Drive into deep water and the car floods, then comes back where the ground was last dry.
- Hand-built sites (`Pois.tsx`) and the house (`Home.tsx`) reserve their chunk; procedural buildings
  stay out of it. The blocks round the house are a residential street (`Neighborhood.tsx`): three
  neighbour designs, instanced and tinted per lot, with driveways, hedges and back-yard trees.
- Most street walls have shops at ground level (`Shopfronts.tsx`): six made-up trades drawn on a canvas and
  instanced. Junctions have crossings and stop lines (`RoadMarkings.tsx`, one shared mesh per chunk).
- The house is two storeys you can walk through: living room, kitchen and office downstairs, stairs to
  two bedrooms, a bath and a walk-in closet, and an attached garage whose door lifts as you (or your car)
  come up the drive. Floor plan and colliders are in `house.ts`; the roof and the upper floor hide
  while you are under them, and indoors the camera rises to look down over the walls.
- The closet (`Wardrobe.tsx`, `outfits.ts`) changes the player's outfit; the choice is kept in
  `localStorage`.
- The sky on desktop (`Sky3D.tsx`) is a real atmosphere with volumetric clouds, drawn after the scene and
  driven by the same clock and weather. If the frame rate stays under 34 it drops to cheaper clouds, then
  to the painted dome that phones use. `?sky=dome|low|medium|high` fixes one.
- Lawns near you grow real blades (`Grass.tsx`), desktop only; they bend in the wind and under your feet.
- Traffic (`Traffic.tsx`) follows the street network in `roads.ts`: cars, vans, trucks, buses, bicycles and motorcycles
  turn corners, queue, and stop at lights that change. People (`Pedestrians.tsx`) use the pavements and crossings, the
  pier, the beach and the park paths.
- Fourteen kinds of vehicle to take: six older cars, a 4x4, pickup, van, box truck and city bus
  (`Cars.tsx`), and a bicycle, scooter and motorcycle (`Bikes.tsx`). Specs and parking spots are in `vehicles.ts`.
- The map and minimap (`StreetMap.tsx`) are drawn from the same layout; a click on a site or a named place takes you there.

## Develop

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
```

## Deploy

Import the GitHub repo in Vercel (framework: Next.js, no settings needed). Every pull request then gets
its own preview URL.

## Art pipeline (Blender)

All 3D art is made by scripts in `blender/`, with procedural materials (no downloaded textures), so
every asset is ours and can be rebuilt or changed in code. They run on Blender's Python, headless:

```bash
python -m venv .bpy && .bpy/bin/pip install bpy   # Blender 5.x as a Python module
.bpy/bin/python -I blender/facades.py   # public/textures/facade/*: 4 facade styles, baked
.bpy/bin/python -I blender/house.py     # public/models/home.glb: two-storey house, garage, neighbours (fetch its Poly Haven ids with scripts/fetch-polyhaven.py first)
.bpy/bin/python -I blender/props.py     # public/models/props.glb: lamps, benches, trees, car...
```

Landmark interiors mix Poly Haven scans (CC0), cut down the same way as the street furniture, with our
own models (`blender/office.py`: desks, task chairs, screens, server racks, an exam couch):

```bash
python3 scripts/fetch-polyhaven.py models 1k <ids in blender/interior_props.py>
python3 scripts/fetch-polyhaven.py textures 2k <ids in blender/interior_surfaces.py>
.bpy/bin/python -I blender/interior_props.py   # public/models/interior.glb: every piece of furniture
python3 blender/interior_surfaces.py           # public/textures/interior/*: floors, walls, fabrics

# Light and shadow, baked per room. Re-run for any room whose layout or lamps you change:
npm run build && node scripts/dump-rooms.cjs --only mobius   # records the room as the game builds it
.bpy/bin/python -I blender/bake_rooms.py mobius              # public/textures/interior/light/mobius.webp
node scripts/room-shots.cjs --only mobius --out /tmp/rooms   # fixed-camera pictures and draw counts
```

Plants and the crowd's extra motions:

```bash
python3 scripts/fetch-polyhaven.py models 1k jacaranda_tree tree_small_02 fir_sapling_medium flower_gazania
.bpy/bin/python -I blender/trees.py    # public/models/trees.glb: the first street tree
.bpy/bin/python -I blender/greens.py   # public/models/greens.glb: two more trees, a bush, planter flowers
git clone --depth 1 https://github.com/Mesh2Motion/mesh2motion-app .cache/mesh2motion
.bpy/bin/python -I blender/moves.py    # public/models/people/moves.glb: calls, texting, dancing...
```

The island's props and the newer vehicles are modelled in code; the boulders and the buoy are scans:

```bash
python3 scripts/fetch-polyhaven.py models 1k boulder_01 namaqualand_boulder_05 ocean_buoy
.bpy/bin/python -I blender/wild.py     # public/models/wild.glb: palms, boats, barn, lighthouse... (compress as its header says)
.bpy/bin/python -I blender/rides.py    # public/models/rides.glb: 4x4, pickup, van, truck, bus, bicycle, scooter, motorcycle
```

- **Interiors.** Every landmark's ground floor is a room (`components/game/Interior.tsx`, shells in
  `sites.ts`): the outer block is drawn with its doorway discarded in the shader, the walls, ceiling and
  furniture get real colliders, and the doors (`Door.tsx`) slide or swing open. What the walls say is
  drawn into canvases from `content/profile.json` (`signage.ts`), and a room is only built while you
  are near it. The layouts are in `rooms.ts`, written with the helpers in `roomKit.ts`. Floors, walls,
  ceilings and rugs take their light from the bake; furniture is lit live. While you are inside facing
  away from the door, the street isn't drawn (`Outdoors.tsx`).

- **Facades** are a 12 m × 14 m wall section modelled in 3D (recessed windows, frames, sills, bands),
  baked to albedo with ambient occlusion, a normal map from the real relief, roughness, and a lit-window
  mask. The game maps them at world scale onto every building box, so towers get depth for free.
- **Models** join their parts, unwrap, and bake colour, AO and roughness into one atlas per asset, so
  the house is one draw call. Anything the game changes at runtime (roof, glass, screen, car paint,
  lights) stays a separate named node.
- Props are drawn with instancing: one draw call per part across the whole visible city.
- You can open any script in desktop Blender (Scripting tab → Run) to see and tweak the scene.

## Assets and licences

Every scanned asset comes from [Poly Haven](https://polyhaven.com) and is **CC0** (public domain, no
attribution required; we credit the authors anyway). The six cars are fictional, unbranded models by
Daniel Zhabotinsky on [Sketchfab](https://sketchfab.com/DanielZhabotinsky), under **CC BY 4.0**
(attribution required, given here and in the game). `blender/cars.py` changed them: turned to the game's
axes, the badge sheet removed, parts joined, wheels split out, paint and lamp materials renamed, textures
recompressed to WebP. The downloads themselves are not in this repo. The same list is in the game: press **I** or open
*Credits* from the help screen. `python3 scripts/credits.py` regenerates `components/game/credits.json`
and these rows from the build scripts.

| Asset | Source | Licence / terms |
|---|---|---|
| Facade layout, windows, trims, the house and the neighbours' houses, the closet's clothes, procedural props (`public/models/home.glb`, `props.glb`) | Made by the scripts in `blender/`; the house's furniture is Poly Haven models placed, decimated and baked by `blender/house.py` | Ours |
| People and their clips: idle, walk, run, sprint, sit down / sit / stand up, drive, get in and out of a car, knocked down, get up, flinch, flee, wave, talk, jump (`public/models/people/*.glb`) | Adobe Mixamo characters Ch01, Ch23, Ch31, Ch33, Ch42 and clips, converted by `blender/people.py` | Mixamo terms: free to use in projects, raw files not redistributed (none are in this repo) |
| The player (`public/models/people/player.glb`) | Mixamo Ch42, re-skinned by `blender/player.py` with Bhargava's head shape, face and colouring from photos Bhargava supplied (the photos are not in this repo; face points found with Google's MediaPipe Face Landmarker, Apache 2.0, a build-time tool that is not shipped); hair is our own (`blender/hair.py`) | Mixamo terms, as above; the likeness is Bhargava's, used at Bhargava's request |
| Palms, boats, beach and farm props, barn, lighthouse (`public/models/wild.glb`); 4x4, pickup, van, box truck, bus, bicycle, scooter, motorcycle (`rides.glb`) | Made by `blender/wild.py` and `blender/rides.py`; made-up names, no real makes | Ours |
| Phone call, folded arms, stretch, texting walk and dance (`public/models/people/moves.glb`) | [Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app) clips, moved onto our people's skeleton by `blender/moves.py` | CC0 |
| Atmosphere and volumetric clouds on desktop (`Sky3D.tsx`) | [three-geospatial](https://github.com/takram-design-engineering/three-geospatial) by Takram, npm packages | MIT |
| Blue noise for the clouds (`public/textures/bluenoise.bin`) | Made by `scripts/blue-noise.py` | Ours |
| Car | [Kiri '86](https://sketchfab.com/3d-models/5c17c582ef9549798f694b660feea42a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Phoenix 455 '71](https://sketchfab.com/3d-models/955edc733c6d44fabc0ad7c246a15896) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Lasley '67](https://sketchfab.com/3d-models/1269720ec7b84c899eac77c1d325141e) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Bokaroo '67](https://sketchfab.com/3d-models/22015d1863d6455aa31cfd738b972c50) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Doutrive '78](https://sketchfab.com/3d-models/30700a84311c4bea9ef722f0773ce92a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Canyon '75 Taxi](https://sketchfab.com/3d-models/9e8f92a215784f3d8aaaaeab1bef54c4) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Ground: asphalt | [Asphalt 02](https://polyhaven.com/a/asphalt_02) by Rob Tuytel, Poly Haven | CC0 |
| Ground: sidewalk | [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) by Charlotte Baglioni, Poly Haven | CC0 |
| Ground: grass | [Leafy Grass](https://polyhaven.com/a/leafy_grass) by Charlotte Baglioni, Poly Haven | CC0 |
| Ground: plaza | [Concrete Pavers 02](https://polyhaven.com/a/concrete_pavers_02) by Amal Kumar, Poly Haven | CC0 |
| Ground: sand | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) by Rob Tuytel, Poly Haven | CC0 |
| Ground: rock | [Rock Face 03](https://polyhaven.com/a/rock_face_03) by Dario Barresi, Rico Cilliers, Poly Haven | CC0 |
| Ground: soil | [Forest Ground 04](https://polyhaven.com/a/forest_ground_04) by Rob Tuytel, Rico Cilliers, Poly Haven | CC0 |
| Ground: path | [Gravel Floor 02](https://polyhaven.com/a/gravel_floor_02) by Jenelle van Heerden, Dimitrios Savva, Poly Haven | CC0 |
| Ground: planks | [Wood Planks Dirt](https://polyhaven.com/a/wood_planks_dirt) by Rob Tuytel, Poly Haven | CC0 |
| Island: BoulderA | [Boulder 01](https://polyhaven.com/a/boulder_01) by Rico Cilliers, Poly Haven | CC0 |
| Island: BoulderB | [Namaqualand Boulder 05](https://polyhaven.com/a/namaqualand_boulder_05) by Jenelle van Heerden, Dario Barresi, Poly Haven | CC0 |
| Island: Buoy | [Ocean Buoy](https://polyhaven.com/a/ocean_buoy) by Mateusz Sadek, Poly Haven | CC0 |
| Facade: brick; Interior: brick | [Red Brick 03](https://polyhaven.com/a/red_brick_03) by Rob Tuytel, Poly Haven | CC0 |
| Facade: concrete | [Concrete Wall 008](https://polyhaven.com/a/concrete_wall_008) by Dario Barresi, Charlotte Baglioni, Poly Haven | CC0 |
| Facade: stucco; Interior: plaster | [Beige Wall 001](https://polyhaven.com/a/beige_wall_001) by Dimitrios Savva, Rico Cilliers, Poly Haven | CC0 |
| Facade: glass | [Concrete Tile Facade](https://polyhaven.com/a/concrete_tile_facade) by Charlotte Baglioni, Poly Haven | CC0 |
| Facade: darkbrick | [Dark Brick Wall](https://polyhaven.com/a/dark_brick_wall) by Dario Barresi, Dimitrios Savva, Poly Haven | CC0 |
| Facade: redbrick | [Large Red Bricks](https://polyhaven.com/a/large_red_bricks) by Rob Tuytel, Poly Haven | CC0 |
| Street trees (baked leaf cards) | [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) by Rob Tuytel, Rico Cilliers, Poly Haven | CC0 |
| Street trees and bushes (baked leaf cards) | [Tree Small 02](https://polyhaven.com/a/tree_small_02) by Rico Cilliers, Poly Haven | CC0 |
| Park conifers (baked leaf cards) | [Fir Sapling Medium](https://polyhaven.com/a/fir_sapling_medium) by Rob Tuytel, Rico Cilliers, Poly Haven | CC0 |
| Planter flowers | [Flower Gazania](https://polyhaven.com/a/flower_gazania) by James Ray Cock, Jenelle van Heerden, Poly Haven | CC0 |
| House: brick | [Brick Wall 003](https://polyhaven.com/a/brick_wall_003) by Rob Tuytel, Dimitrios Savva, Poly Haven | CC0 |
| House: render | [Plastered Wall 04](https://polyhaven.com/a/plastered_wall_04) by Rob Tuytel, Poly Haven | CC0 |
| House: plaster | [Plaster Grey 04](https://polyhaven.com/a/plaster_grey_04) by Rob Tuytel, Poly Haven | CC0 |
| House: wood floor; Interior: wood | [Laminate Floor 02](https://polyhaven.com/a/laminate_floor_02) by Dario Barresi, Charlotte Baglioni, Poly Haven | CC0 |
| House: tiles | [Long White Tiles](https://polyhaven.com/a/long_white_tiles) by Jenelle van Heerden, Sergej Majboroda, Poly Haven | CC0 |
| House: garage floor | [Garage Floor](https://polyhaven.com/a/garage_floor) by Jenelle van Heerden, Poly Haven | CC0 |
| House: roof | [Grey Roof Tiles 02](https://polyhaven.com/a/grey_roof_tiles_02) by Rob Tuytel, Poly Haven | CC0 |
| House: shutter | [Painted Metal Shutter](https://polyhaven.com/a/painted_metal_shutter) by Dario Barresi, Rico Cilliers, Charlotte Baglioni, Poly Haven | CC0 |
| House: cabinet | [Kitchen Wood](https://polyhaven.com/a/kitchen_wood) by Rob Tuytel, Poly Haven | CC0 |
| House: patio | [Patio Tiles](https://polyhaven.com/a/patio_tiles) by Dario Barresi, Poly Haven | CC0 |
| House: slate | [Roof Slates 03](https://polyhaven.com/a/roof_slates_03) by Rob Tuytel, Poly Haven | CC0 |
| House: painted brick | [Painted Brick](https://polyhaven.com/a/painted_brick) by Amal Kumar, Poly Haven | CC0 |
| House: render2 | [Plastered Wall 05](https://polyhaven.com/a/plastered_wall_05) by Charlotte Baglioni, Poly Haven | CC0 |
| House: clay roof | [Clay Roof Tiles 02](https://polyhaven.com/a/clay_roof_tiles_02) by Amal Kumar, Poly Haven | CC0 |
| House: planks | [Brown Planks 05](https://polyhaven.com/a/brown_planks_05) by Rob Tuytel, Poly Haven | CC0 |
| House furniture | [Arm Chair 01](https://polyhaven.com/a/ArmChair_01) by Kirill Sannikov, Poly Haven | CC0 |
| House furniture | [Classic Nightstand 01](https://polyhaven.com/a/ClassicNightstand_01) by Kirill Sannikov, Poly Haven | CC0 |
| House furniture | [Ottoman 01](https://polyhaven.com/a/Ottoman_01) by Caspian Fortune, Poly Haven | CC0 |
| House furniture | [Wooden Table 03](https://polyhaven.com/a/WoodenTable_03) by Gabriel Radić, Poly Haven | CC0 |
| House furniture; Prop: Cardboard; Interior furniture: Box | [Cardboard Box 01](https://polyhaven.com/a/cardboard_box_01) by Rahul Chaudhary, Poly Haven | CC0 |
| House furniture; Interior furniture: DeskLamp | [Desk Lamp Arm 01](https://polyhaven.com/a/desk_lamp_arm_01) by Yann Kervran, Kuutti Siitonen, Poly Haven | CC0 |
| House furniture | [Dining Chair 02](https://polyhaven.com/a/dining_chair_02) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Electric Stove](https://polyhaven.com/a/electric_stove) by Kuutti Siitonen, Poly Haven | CC0 |
| House furniture | [Garden Gnome](https://polyhaven.com/a/garden_gnome) by Bhargav Kubal, Poly Haven | CC0 |
| House furniture | [Garden Hose Wall Mounted 01](https://polyhaven.com/a/garden_hose_wall_mounted_01) by Kuutti Siitonen, Poly Haven | CC0 |
| House furniture | [Hanging Picture Frame 01](https://polyhaven.com/a/hanging_picture_frame_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Hanging Picture Frame 02](https://polyhaven.com/a/hanging_picture_frame_02) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Ladder Sectioned 01](https://polyhaven.com/a/ladder_sectioned_01) by MP, Poly Haven | CC0 |
| House furniture | [Metal Tool Chest](https://polyhaven.com/a/metal_tool_chest) by Yann Kervran, John Hutcheson, Poly Haven | CC0 |
| House furniture; Interior furniture: Armchair | [Modern Arm Chair 01](https://polyhaven.com/a/modern_arm_chair_01) by Vibrant Nordic, Poly Haven | CC0 |
| House furniture; Interior furniture: CoffeeTable | [Modern Coffee Table 01](https://polyhaven.com/a/modern_coffee_table_01) by Amin, Poly Haven | CC0 |
| House furniture; Interior furniture: Sideboard | [Modern Wooden Cabinet](https://polyhaven.com/a/modern_wooden_cabinet) by Patrik Pangerl, Poly Haven | CC0 |
| House furniture | [Ornate Mirror 01](https://polyhaven.com/a/ornate_mirror_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture; Prop: CafeSet | [Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Painted Wooden Nightstand](https://polyhaven.com/a/painted_wooden_nightstand) by Kirill Sannikov, Poly Haven | CC0 |
| House furniture | [Planter Box 02](https://polyhaven.com/a/planter_box_02) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Plastic Crate 01](https://polyhaven.com/a/plastic_crate_01) by PierreB3D, Poly Haven | CC0 |
| House furniture; Prop: PottedPlant | [Potted Plant 01](https://polyhaven.com/a/potted_plant_01) by Rico Cilliers, Poly Haven | CC0 |
| House furniture; Interior furniture: PlantLeafy | [Potted Plant 02](https://polyhaven.com/a/potted_plant_02) by Rico Cilliers, Poly Haven | CC0 |
| House furniture; Interior furniture: PlantSmall | [Potted Plant 04](https://polyhaven.com/a/potted_plant_04) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Round Wooden Table 01](https://polyhaven.com/a/round_wooden_table_01) by Ulan Cabanilla, Poly Haven | CC0 |
| House furniture | [Rubber Duck Toy](https://polyhaven.com/a/rubber_duck_toy) by Plat251, Poly Haven | CC0 |
| House furniture | [Side Table 01](https://polyhaven.com/a/side_table_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Sofa 03](https://polyhaven.com/a/sofa_03) by Fran Calvente, Poly Haven | CC0 |
| House furniture; Interior furniture: OpenShelf | [Steel Frame Shelves 01](https://polyhaven.com/a/steel_frame_shelves_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture | [Stone Fire Pit](https://polyhaven.com/a/stone_fire_pit) by Sebastian Platen, Poly Haven | CC0 |
| House furniture; Interior furniture: Pillows | [Throw Pillows 01](https://polyhaven.com/a/throw_pillows_01) by Serhii Khromov, Poly Haven | CC0 |
| House furniture | [Tire Pump](https://polyhaven.com/a/tire_pump) by Garrison Gager, Poly Haven | CC0 |
| House furniture | [Vintage Electric Kettle](https://polyhaven.com/a/vintage_electric_kettle) by SV Garip, Poly Haven | CC0 |
| House furniture | [Vintage Microwave](https://polyhaven.com/a/vintage_microwave) by Adam Nekola, Poly Haven | CC0 |
| House furniture | [Vintage Wooden Drawer 01](https://polyhaven.com/a/vintage_wooden_drawer_01) by James Ray Cock, Poly Haven | CC0 |
| House furniture; Interior furniture: Clock | [Wall Clock](https://polyhaven.com/a/wall_clock) by PierreB3D, Poly Haven | CC0 |
| House furniture | [Wooden Bowl 01](https://polyhaven.com/a/wooden_bowl_01) by Oliver Harries, Poly Haven | CC0 |
| House furniture; Interior furniture: CubeShelf | [Wooden Display Shelves 01](https://polyhaven.com/a/wooden_display_shelves_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: Hydrant | [Fire Hydrant](https://polyhaven.com/a/fire_hydrant) by Gonçalo Felício, Poly Haven | CC0 |
| Prop: TrashCan, TrashCanRust | [Metal Trash Can](https://polyhaven.com/a/metal_trash_can) by GurJas Studios, Poly Haven | CC0 |
| Prop: Bench | [Modular Street Seating](https://polyhaven.com/a/modular_street_seating) by Stuart Attenborrow, Poly Haven | CC0 |
| Prop: Barrier | [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02) by Amal Kumar, Poly Haven | CC0 |
| Prop: BarrierLow | [Concrete Road Barrier](https://polyhaven.com/a/concrete_road_barrier) by Amal Kumar, Poly Haven | CC0 |
| Prop: UtilityBox | [Utility Box 02](https://polyhaven.com/a/utility_box_02) by James Ray Cock, Poly Haven | CC0 |
| Prop: UtilityBoxSmall | [Utility Box 01](https://polyhaven.com/a/utility_box_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: Manhole | [Water Manhole Cover](https://polyhaven.com/a/water_manhole_cover) by Raunox, Poly Haven | CC0 |
| Prop: CoveredCar | [Covered Car](https://polyhaven.com/a/covered_car) by MP, Poly Haven | CC0 |
| Prop: ACUnit, ACUnitRust | [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit) by Monsta3D, Poly Haven | CC0 |
| Prop: FireEscape | [Modular Fire Escape](https://polyhaven.com/a/modular_fire_escape) by Juniix, Poly Haven | CC0 |
| Prop: WallLamp | [Street Lamp 02](https://polyhaven.com/a/street_lamp_02) by Josh Dean, Poly Haven | CC0 |
| Prop: SecurityLight | [Security Light](https://polyhaven.com/a/security_light) by Maximilian Schuster, Poly Haven | CC0 |
| Prop: SecurityCam | [Security Camera 01](https://polyhaven.com/a/security_camera_01) by Alexander Otterbeck, Yann Kervran, Poly Haven | CC0 |
| Prop: RollerDoor, RollerDoorGraffiti | [Rollershutter Door](https://polyhaven.com/a/rollershutter_door) by MP, Poly Haven | CC0 |
| Prop: PostLamp | [Street Lamp 01](https://polyhaven.com/a/street_lamp_01) by Josh Dean, Poly Haven | CC0 |
| Prop: Payphone | [Korean Public Payphone 01](https://polyhaven.com/a/korean_public_payphone_01) by UM JOORIN, Poly Haven | CC0 |
| Prop: BarrelStove | [Barrel Stove](https://polyhaven.com/a/barrel_stove) by MP, Poly Haven | CC0 |
| Prop: Barrel | [Barrel_01](https://polyhaven.com/a/Barrel_01) by Jorge Camacho, Poly Haven | CC0 |
| Prop: Tyre | [Old Tyre](https://polyhaven.com/a/old_tyre) by MP, Poly Haven | CC0 |
| Prop: TrashBag | [Trashbag](https://polyhaven.com/a/trashbag) by Benny Weimer, Poly Haven | CC0 |
| Prop: Crate | [Wooden Crate 01](https://polyhaven.com/a/wooden_crate_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: Planter | [Planter Box 01](https://polyhaven.com/a/planter_box_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: PicnicTable | [Wooden Picnic Table](https://polyhaven.com/a/wooden_picnic_table) by Ulan Cabanilla, Poly Haven | CC0 |
| Prop: WetFloorSign | [Wet Floor Sign 01](https://polyhaven.com/a/WetFloorSign_01) by Fran Calvente, Poly Haven | CC0 |
| Interior: parquet | [Herringbone Parquet](https://polyhaven.com/a/herringbone_parquet) by Jenelle van Heerden, Sergej Majboroda, Poly Haven | CC0 |
| Interior: marble | [Marble 01](https://polyhaven.com/a/marble_01) by Rob Tuytel, Poly Haven | CC0 |
| Interior: concrete | [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001) by Dimitrios Savva, Rico Cilliers, Poly Haven | CC0 |
| Interior: oak; Interior: slats | [Oak Veneer 01](https://polyhaven.com/a/oak_veneer_01) by Jenelle van Heerden, Poly Haven | CC0 |
| Interior: weave | [Poly Wool Herringbone](https://polyhaven.com/a/poly_wool_herringbone) by colormass, Rico Cilliers, Poly Haven | CC0 |
| Interior: plywood | [Plywood](https://polyhaven.com/a/plywood) by Rob Tuytel, Poly Haven | CC0 |
| Interior furniture: Sofa | [Sofa 02](https://polyhaven.com/a/sofa_02) by Kirill Sannikov, Poly Haven | CC0 |
| Interior furniture: Bookshelf | [Wooden Bookshelf Worn](https://polyhaven.com/a/wooden_bookshelf_worn) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: SchoolDesk | [School Desk 01](https://polyhaven.com/a/SchoolDesk_01) by Ethan Place, Poly Haven | CC0 |
| Interior furniture: SchoolChair | [School Chair 01](https://polyhaven.com/a/SchoolChair_01) by Ethan Place, Poly Haven | CC0 |
| Interior furniture: Table | [Dining Table](https://polyhaven.com/a/dining_table) by Aron Łyczek, Poly Haven | CC0 |
| Interior furniture: ToolCart | [Tool Cart](https://polyhaven.com/a/tool_cart) by Savva Zakharov, Poly Haven | CC0 |
| Interior furniture: Microscope | [Industrial Microscope](https://polyhaven.com/a/industrial_microscope) by Lukas Walzer, Poly Haven | CC0 |
| Interior furniture: Shelves | [Steel Frame Shelves 03](https://polyhaven.com/a/steel_frame_shelves_03) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Cabinet | [Drawer Cabinet](https://polyhaven.com/a/drawer_cabinet) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Stool | [Metal Stool 01](https://polyhaven.com/a/metal_stool_01) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: LoungeChair | [Mid Century Lounge Chair](https://polyhaven.com/a/mid_century_lounge_chair) by Kuutti Siitonen, Poly Haven | CC0 |
| Interior furniture: CoffeeCart | [Coffee Cart 01](https://polyhaven.com/a/CoffeeCart_01) by Joe Seabuhr, Poly Haven | CC0 |
| Interior furniture: RoundTable | [Coffee Table Round 01](https://polyhaven.com/a/coffee_table_round_01) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Extinguisher | [Korean Fire Extinguisher 01](https://polyhaven.com/a/korean_fire_extinguisher_01) by UM JOORIN, Poly Haven | CC0 |
| Interior furniture: GlobeLamp | [Modern Ceiling Lamp 01](https://polyhaven.com/a/modern_ceiling_lamp_01) by James Ray Cock, Poly Haven | CC0 |
| Interior furniture: IndustrialLamp | [Hanging Industrial Lamp](https://polyhaven.com/a/hanging_industrial_lamp) by Kuutti Siitonen, Poly Haven | CC0 |
| Interior furniture: CircuitBoard | [Circuit Board](https://polyhaven.com/a/circuit_board) by Benny Weimer, Poly Haven | CC0 |
| Interior furniture: Multimeter | [Retro Multimeter](https://polyhaven.com/a/retro_multimeter) by elli moeller, Poly Haven | CC0 |
| Interior furniture: Drill | [Drill 01](https://polyhaven.com/a/Drill_01) by Fernando Quinn, Poly Haven | CC0 |
| Interior furniture: Vice | [Bench Vice 01](https://polyhaven.com/a/bench_vice_01) by Yann Kervran, Antanas Kep, Poly Haven | CC0 |
| Interior furniture: Toolbox | [Metal Toolbox](https://polyhaven.com/a/metal_toolbox) by Mateusz Sadek, Poly Haven | CC0 |
| Interior furniture: DrillPress | [Drill Press 01](https://polyhaven.com/a/drill_press_01) by Viktor, Poly Haven | CC0 |
| Interior furniture: CementBag | [Cement Bag](https://polyhaven.com/a/cement_bag) by PierreB3D, Poly Haven | CC0 |
| Interior furniture: Ladder | [Wooden Ladder 02](https://polyhaven.com/a/wooden_ladder_02) by JN_3DPRINTINGNERD, Poly Haven | CC0 |
| Interior furniture: HandTruck | [Hand Truck](https://polyhaven.com/a/hand_truck) by Mutanzom3D, Poly Haven | CC0 |
| Interior furniture: Crate | [Plastic Crate 03](https://polyhaven.com/a/plastic_crate_03) by Pacific Penguin, Poly Haven | CC0 |
| Interior furniture: MedicalBox | [Medical Box](https://polyhaven.com/a/medical_box) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Wheelchair | [Wheelchair 01](https://polyhaven.com/a/wheelchair_01) by Garreth Dean, Poly Haven | CC0 |
| Interior furniture: Clipboard | [Clipboard](https://polyhaven.com/a/clipboard) by ProgrammerOnCoffee, Poly Haven | CC0 |
| Interior furniture: Chess | [Chess Set](https://polyhaven.com/a/chess_set) by Riley Queen, Poly Haven | CC0 |
| Interior furniture: Bust | [Marble Bust 01](https://polyhaven.com/a/marble_bust_01) by Rico Cilliers, Poly Haven | CC0 |
| Interior furniture: Vase | [Ceramic Vase 04](https://polyhaven.com/a/ceramic_vase_04) by James Ray Cock, Poly Haven | CC0 |
| Interior furniture: BarStool | [Bar Chair Round 01](https://polyhaven.com/a/bar_chair_round_01) by Dairon Sanchez, Poly Haven | CC0 |
| Interior furniture: OldMicroscope | [Vintage Microscope](https://polyhaven.com/a/vintage_microscope) by Luis José Fernández Rodríguez, Poly Haven | CC0 |
| Car | [Kiri '86](https://sketchfab.com/3d-models/5c17c582ef9549798f694b660feea42a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |
| Car | [Phoenix 455 '71](https://sketchfab.com/3d-models/955edc733c6d44fabc0ad7c246a15896) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |
| Car | [Lasley '67](https://sketchfab.com/3d-models/1269720ec7b84c899eac77c1d325141e) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |
| Car | [Bokaroo '67](https://sketchfab.com/3d-models/22015d1863d6455aa31cfd738b972c50) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |
| Car | [Doutrive '78](https://sketchfab.com/3d-models/30700a84311c4bea9ef722f0773ce92a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |
| Car | [Canyon '75 Taxi](https://sketchfab.com/3d-models/9e8f92a215784f3d8aaaaeab1bef54c4) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0 |

## Controls and limits

- Desktop: WASD move, Shift run, Space jump, mouse (drag or pointer lock) to look, E read, M map,
  J journal, T fast-forward the clock, Y weather, C camera, R resume, H all keys, I credits, Esc pause.
- Phones and tablets: left thumb stick walks (push past the rim to run), drag on the right half to look,
  buttons for Read, Map, Journal, Time and Weather. Walking onto a site's marker opens it on every device.
- Phones get a lighter build automatically: lower pixel ratio, 1024 px shadows, one ring less of city,
  12 people instead of 28, two real street lights instead of six, a third of the raindrops, the sky
  re-lit less often, no post-processing, a painted sky instead of volumetric clouds, no grass blades. `?q=low` forces
  it on a desktop, `?touch` forces the touch controls.
- `/resume` is the same content as a plain page and works with JavaScript off.
- Limits: the city is procedural beyond the hand-placed sites, interiors exist only in the house and
  the ten landmarks, and there is no audio.

## Working on this with Claude

`CLAUDE.md` holds the project's rules and gotchas; `.claude/skills/` holds the repeatable procedures
(playtest, add content, Blender assets, characters, shipping). `.claude/skills/dream-loop` is
[dream-loop](https://github.com/achimala/dream-loop) by Anshu Chimala, MIT, vendored unchanged.
`node scripts/playtest.cjs` walks the built game headless and saves screenshots.

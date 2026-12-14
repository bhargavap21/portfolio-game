# Portfolio game

A personal site you can walk around: a small open city where every building is a job, project or role,
plus a plain resume page for anyone who just wants to read.

- `/` the city (React Three Fiber, Rapier physics). WASD, Shift to run, Space to jump, mouse to look, E to read.
- `/resume` the same content as a plain, static page. It also ships inside `/` for search engines.
- `/?at=<site id>` drops you at one site's entrance, e.g. `/?at=ouroboros`.

## Content is data

Everything you read in the game comes from two files:

- `content/profile.json` – experience, projects, leadership, education, skills.
- `content/world.json` – where each site stands in the city and which profile entry it shows (`ref`).

Adding a project is one entry in `profile.json` and one site in `world.json`. `npm run check:content`
fails if a site points at nothing, two sites share a block, or a phone number, email address or
Mobius revenue/user numbers slipped in. Run it before every content change.

## How the city works

- The city is a grid of 48 m chunks (`components/game/City.tsx`). Each chunk's buildings come from a
  seeded random generator, so every visitor sees the same city and nothing is stored.
- Only chunks within `viewRadius` render, and only the 3×3 around the player get colliders. This is the
  groundwork for streaming real assets (glTF with LODs) per chunk later.
- Hand-built sites (`Pois.tsx`) and the house (`Home.tsx`) reserve their chunk; procedural buildings
  stay out of it.
- Cars (`Traffic.tsx`) are kinematic bodies on the central 8×8 roads; they push you, they don't run you over.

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
.bpy/bin/python -I blender/house.py     # public/models/home.glb: house + furnished room
.bpy/bin/python -I blender/props.py     # public/models/props.glb: lamps, benches, trees, car...
```

Landmark interiors use Poly Haven scans (CC0), fetched full-quality and cut down the same way as the
street furniture:

```bash
python3 scripts/fetch-polyhaven.py models 2k <ids in blender/interior_props.py>
python3 scripts/fetch-polyhaven.py textures 2k <ids in blender/interior_surfaces.py>
.bpy/bin/python -I blender/interior_props.py   # public/models/interior.glb: desks, chairs, shelves...
python3 blender/interior_surfaces.py           # public/textures/interior/*: floors and plaster
```

- **Interiors.** Every landmark's ground floor is a room (`components/game/Interior.tsx`, shells in
  `sites.ts`): the outer block is drawn with its doorway discarded in the shader, the walls, ceiling and
  furniture get real colliders, and the doors (`Door.tsx`) slide or swing open. What the walls say is
  drawn into canvases from `content/profile.json` (`signage.ts`), and a room is only built while you
  are near it, so one is in memory at a time.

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
| Facade layout, windows, trims, house, covered car, procedural props (`public/models/home.glb`, `props.glb`) | Made by the scripts in `blender/` | Ours |
| People and their idle / start-walking / walk / run clips (`public/models/people/*.glb`) | Adobe Mixamo characters Ch01, Ch23, Ch31, Ch33, Ch42 and clips, converted by `blender/people.py` | Mixamo terms: free to use in projects, raw files not redistributed (none are in this repo) |
| The player (`public/models/people/player.glb`) | Mixamo Ch42, re-skinned by `blender/player.py` with Bhargava's face and colouring from a photo Bhargava supplied (the photo is not in this repo) | Mixamo terms, as above; the likeness is Bhargava's, used at Bhargava's request |
| Car | [Kiri '86](https://sketchfab.com/3d-models/5c17c582ef9549798f694b660feea42a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Phoenix 455 '71](https://sketchfab.com/3d-models/955edc733c6d44fabc0ad7c246a15896) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Lasley '67](https://sketchfab.com/3d-models/1269720ec7b84c899eac77c1d325141e) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Bokaroo '67](https://sketchfab.com/3d-models/22015d1863d6455aa31cfd738b972c50) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Doutrive '78](https://sketchfab.com/3d-models/30700a84311c4bea9ef722f0773ce92a) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Car | [Canyon '75 Taxi](https://sketchfab.com/3d-models/9e8f92a215784f3d8aaaaeab1bef54c4) by Daniel Zhabotinsky, Sketchfab | CC BY 4.0, modified |
| Sky and light, day | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal, Jarod Guest, Poly Haven | CC0 |
| Sky and light, sunset | [Qwantani Sunset (Pure Sky)](https://polyhaven.com/a/qwantani_sunset_puresky) by Greg Zaal, Jarod Guest, Poly Haven | CC0 |
| Sky and light, night | [Qwantani Night (Pure Sky)](https://polyhaven.com/a/qwantani_night_puresky) by Greg Zaal, Jarod Guest, Poly Haven | CC0 |
| Ground: asphalt | [Asphalt 02](https://polyhaven.com/a/asphalt_02) by Rob Tuytel, Poly Haven | CC0 |
| Ground: sidewalk | [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) by Charlotte Baglioni, Poly Haven | CC0 |
| Ground: grass | [Leafy Grass](https://polyhaven.com/a/leafy_grass) by Charlotte Baglioni, Poly Haven | CC0 |
| Ground: plaza | [Concrete Pavers 02](https://polyhaven.com/a/concrete_pavers_02) by Amal Kumar, Poly Haven | CC0 |
| Facade: brick | [Red Brick 03](https://polyhaven.com/a/red_brick_03) by Rob Tuytel, Poly Haven | CC0 |
| Facade: concrete | [Concrete Wall 008](https://polyhaven.com/a/concrete_wall_008) by Dario Barresi, Charlotte Baglioni, Poly Haven | CC0 |
| Facade: stucco | [Beige Wall 001](https://polyhaven.com/a/beige_wall_001) by Dimitrios Savva, Rico Cilliers, Poly Haven | CC0 |
| Facade: glass | [Concrete Tile Facade](https://polyhaven.com/a/concrete_tile_facade) by Charlotte Baglioni, Poly Haven | CC0 |
| Facade: darkbrick | [Dark Brick Wall](https://polyhaven.com/a/dark_brick_wall) by Dario Barresi, Dimitrios Savva, Poly Haven | CC0 |
| Facade: redbrick | [Large Red Bricks](https://polyhaven.com/a/large_red_bricks) by Rob Tuytel, Poly Haven | CC0 |
| Street trees (baked leaf cards) | [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) by Rob Tuytel, Rico Cilliers, Poly Haven | CC0 |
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
| Prop: Cardboard | [Cardboard Box 01](https://polyhaven.com/a/cardboard_box_01) by Rahul Chaudhary, Poly Haven | CC0 |
| Prop: Planter | [Planter Box 01](https://polyhaven.com/a/planter_box_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: PottedPlant | [Potted Plant 01](https://polyhaven.com/a/potted_plant_01) by Rico Cilliers, Poly Haven | CC0 |
| Prop: PicnicTable | [Wooden Picnic Table](https://polyhaven.com/a/wooden_picnic_table) by Ulan Cabanilla, Poly Haven | CC0 |
| Prop: CafeSet | [Outdoor Table Chair Set 01](https://polyhaven.com/a/outdoor_table_chair_set_01) by James Ray Cock, Poly Haven | CC0 |
| Prop: WetFloorSign | [Wet Floor Sign 01](https://polyhaven.com/a/WetFloorSign_01) by Fran Calvente, Poly Haven | CC0 |
| Interior: wood | [Laminate Floor 02](https://polyhaven.com/a/laminate_floor_02) by Dario Barresi, Charlotte Baglioni, Poly Haven | CC0 |
| Interior: parquet | [Herringbone Parquet](https://polyhaven.com/a/herringbone_parquet) by Jenelle van Heerden, Sergej Majboroda, Poly Haven | CC0 |
| Interior: marble | [Marble 01](https://polyhaven.com/a/marble_01) by Rob Tuytel, Poly Haven | CC0 |
| Interior: concrete | [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001) by Dimitrios Savva, Rico Cilliers, Poly Haven | CC0 |
| Interior: tiles | [Floor Tiles 06](https://polyhaven.com/a/floor_tiles_06) by Rob Tuytel, Poly Haven | CC0 |
| Interior: plaster | [Beige Wall 001](https://polyhaven.com/a/beige_wall_001) by Dimitrios Savva, Rico Cilliers, Poly Haven | CC0 |
| Interior furniture: Desk | [Metal Office Desk](https://polyhaven.com/a/metal_office_desk) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Armchair | [Modern Arm Chair 01](https://polyhaven.com/a/modern_arm_chair_01) by Vibrant Nordic, Poly Haven | CC0 |
| Interior furniture: Sofa | [Sofa 02](https://polyhaven.com/a/sofa_02) by Kirill Sannikov, Poly Haven | CC0 |
| Interior furniture: CoffeeTable | [Modern Coffee Table 01](https://polyhaven.com/a/modern_coffee_table_01) by Amin, Poly Haven | CC0 |
| Interior furniture: Bookshelf | [Wooden Bookshelf Worn](https://polyhaven.com/a/wooden_bookshelf_worn) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: SchoolDesk | [School Desk 01](https://polyhaven.com/a/SchoolDesk_01) by Ethan Place, Poly Haven | CC0 |
| Interior furniture: SchoolChair | [School Chair 01](https://polyhaven.com/a/SchoolChair_01) by Ethan Place, Poly Haven | CC0 |
| Interior furniture: Table | [Dining Table](https://polyhaven.com/a/dining_table) by Aron Łyczek, Poly Haven | CC0 |
| Interior furniture: Chair | [Dining Chair 02](https://polyhaven.com/a/dining_chair_02) by James Ray Cock, Poly Haven | CC0 |
| Interior furniture: ToolCart | [Tool Cart](https://polyhaven.com/a/tool_cart) by Savva Zakharov, Poly Haven | CC0 |
| Interior furniture: Microscope | [Industrial Microscope](https://polyhaven.com/a/industrial_microscope) by Lukas Walzer, Poly Haven | CC0 |
| Interior furniture: Shelves | [Steel Frame Shelves 03](https://polyhaven.com/a/steel_frame_shelves_03) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Cabinet | [Drawer Cabinet](https://polyhaven.com/a/drawer_cabinet) by Ulan Cabanilla, Poly Haven | CC0 |
| Interior furniture: Stool | [Metal Stool 01](https://polyhaven.com/a/metal_stool_01) by Ulan Cabanilla, Poly Haven | CC0 |

## Controls and limits

- Desktop: WASD move, Shift run, Space jump, mouse (drag or pointer lock) to look, E read, M map,
  J journal, T time of day, C camera, R resume, H all keys, I credits, Esc pause.
- Phones and tablets: left thumb stick walks (push past the rim to run), drag on the right half to look,
  buttons for Read, Map, Journal and Time. Walking onto a site's marker opens it on every device.
- Phones get a lighter build automatically: lower pixel ratio, 1024 px shadows, one ring less of city,
  12 people instead of 28, two real street lights instead of six, no post-processing. `?q=low` forces
  it on a desktop, `?touch` forces the touch controls.
- `/resume` is the same content as a plain page and works with JavaScript off.
- Limits: the city is procedural beyond the hand-placed sites, interiors exist only in the house,
  and there is no audio.

## Working on this with Claude

`CLAUDE.md` holds the project's rules and gotchas; `.claude/skills/` holds the repeatable procedures
(playtest, add content, Blender assets, characters, shipping). `.claude/skills/dream-loop` is
[dream-loop](https://github.com/achimala/dream-loop) by Anshu Chimala, MIT, vendored unchanged.
`node scripts/playtest.cjs` walks the built game headless and saves screenshots.

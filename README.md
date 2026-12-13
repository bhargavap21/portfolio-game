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

- **Facades** are a 12 m × 14 m wall section modelled in 3D (recessed windows, frames, sills, bands),
  baked to albedo with ambient occlusion, a normal map from the real relief, roughness, and a lit-window
  mask. The game maps them at world scale onto every building box, so towers get depth for free.
- **Models** join their parts, unwrap, and bake colour, AO and roughness into one atlas per asset, so
  the house is one draw call. Anything the game changes at runtime (roof, glass, screen, car paint,
  lights) stays a separate named node.
- Props are drawn with instancing: one draw call per part across the whole visible city.
- You can open any script in desktop Blender (Scripting tab → Run) to see and tweak the scene.

## Assets and licences

| Asset | Source | Licence / terms |
|---|---|---|
| Facades, house, street props, car (`public/textures/facade`, `public/models/home.glb`, `props.glb`) | Made by the scripts in `blender/`, procedural materials | Ours |
| People and their idle / walk / run clips (`public/models/people/*.glb`) | Adobe Mixamo characters Ch01, Ch23, Ch31, Ch33, Ch42, converted by `blender/people.py` | Mixamo terms: free to use in projects, raw files not redistributed (none are in this repo) |

## Working on this with Claude

`CLAUDE.md` holds the project's rules and gotchas; `.claude/skills/` holds the repeatable procedures
(playtest, add content, Blender assets, characters, shipping). `.claude/skills/dream-loop` is
[dream-loop](https://github.com/achimala/dream-loop) by Anshu Chimala, MIT, vendored unchanged.
`node scripts/playtest.cjs` walks the built game headless and saves screenshots.

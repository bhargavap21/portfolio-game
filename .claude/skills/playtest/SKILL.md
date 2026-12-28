---
name: playtest
description: Walk the built game in a headless browser and look at the result. Use before claiming any change under components/game works, and to reproduce a movement, camera, collision or overlay bug.
---
# Playtest

The type checker cannot tell you the player falls through a floor. Build, run, drive, look.

```bash
npm run build
node scripts/playtest.cjs                       # enter, walk, sprint, turn, then map, journal and help
node scripts/playtest.cjs --at mobius --keys "s:1500,Shift+s:1500,e:800" --out /tmp/shots
node scripts/playtest.cjs --url http://localhost:3000   # against a server you already run (npm run dev)
```

The script starts and stops `next start` itself (port 3100), prints the player position after each step
and every page error, saves a screenshot per step, and exits 1 on a page error or a fall. A step is
`key:milliseconds` to hold, or a bare key to press; `Shift+w:1500` sprints. It needs Playwright
(`npm i -D playwright && npx playwright install chromium` if it says so; do not commit that dependency). **Read the screenshots** (the Read tool shows images); a clean log with a black
canvas is a failure.

What to check, depending on the change:
- **Movement / collision:** position changes while a key is held, `y` stays near 0.9 on flat ground, and
  it stops at a wall instead of passing through. A `y` below -25 means a fall (the player is respawned).
- **A site:** `--at <site id>` then `e`; the panel text must match `content/profile.json`.
- **Overlays:** `m`, `j`, `h`, `Escape`; the prompt hides while one is open and the game clock stops.
- **Characters:** idle, walk and run frames each look like that motion, feet on the ground, facing travel.

Notes:
- Headless Chromium renders with SwiftShader: slow, so never read frame rate from it. `?q=low` turns
  post-processing off when you only need positions.
- `window.__game` is `live` (`pos`, `yaw`, `t`), exposed for exactly this.
- Mouse look needs pointer lock, which headless does not grant; turn the camera with the arrow keys.
- Vercel preview URLs sit behind a login and may be blocked from a cloud container. Test the local build;
  to see the deployed one, use a browser on Bhargava's machine.

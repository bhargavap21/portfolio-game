# Handover: realistic buildings and distinct, enterable shops

Temporary folder: delete it before the pull request (`git rm -r handover`). Move the pictures the PR needs to a separate `...-pictures` branch first.

## The ask
1. City buildings (not the ten landmarks) were plain brick boxes: make them detailed and realistic, with shops you can enter and use. Keep phone performance and download size sane.
2. Every storefront distinct: own name, sign, colours, layout and window display. A few invented chains may repeat, spaced out, with varied building, size and layout. Window contents match the trade. Brand names, not generic words. Then check the whole map and **list any storefronts that still match**.
3. The map is to become one fixed, detailed island. That layout is separate work: keep facades and shops independent of block generation, and re-run the storefront check on the island once it lands.
4. Deliver a pull request with before/after pictures. Never merge or deploy unasked.

## Done
- `components/game/buildings/`: `plan.ts` (building design), `walls.ts`, `glass.ts` (rooms behind windows), `kit.ts`, `Buildings.tsx`, `trades.ts` (11 trades), `stores.ts` (who has which shop, `audit`), `fitout.ts` + `room.ts` (each shop's room as one mesh with baked light), `frontage.ts`, `signs.ts`, `Shops.tsx` (fronts, window pictures, open shops, people, seats), `shopping.ts` + `ShopMenu.tsx`, `rooms.ts`.
- `City.tsx` hands out shops a district (9 x 9 blocks) at a time with `openDistrict`; trees are cleared from shop doors.
- Models and textures, committed: `public/models/citykit.glb` (0.7 MB), `public/models/shopkit.glb` (6.5 MB, 93 fittings, loaded lazily), `public/textures/walls` (1.3 MB), `public/textures/city/rooms.webp`. Made by `blender/city_kit.py`, `city_rooms.py`, `shop_kit.py`, `scene_kit.py`, `scripts/wall-textures.py`, `pack-rooms.py`.
- Seen working in a browser: walking into a cafe, its menu, buying, carrying the cup, sitting. Two shops of each of the 11 trades looked at inside, about 30 fronts outside.
- `__storeAudit()` on today's map: 346 shops, 316 brands, 5 chains of 7 shops at least 140 m apart, 0 matches by its rules (same name, 5 of 8 looks shared, chain too close or built the same, same trade next door).

## Not checked yet
- The last edits type-check and build but were **never looked at**: night brightness (`uExp`, `shopGain`, the inside gain in `Shops.tsx`), room pictures taken every 300 ms (700 on phones) instead of every 4 frames, the tighter camera in shops (`Player.tsx`), hiding the prompt behind the shop menu, hiding landmark labels while in a shop, no roller doors on walls with a shop behind.
- Stutter: the last run still showed many frames over 50 ms after travelling, on a machine that was busy with other work, so the cause is not settled. Suspects: `buildRoom` (4 to 50 ms each), geometry upload, shadows.
- No trustworthy frame rate exists for the finished shops. Quiet readings before shops existed: old main 120 to 160 fps, new buildings 133 to 145. Compare old and new back to back on a real GPU.
- Nothing has been tried with touch (`buy.cjs` with `MOBILE=1`).

## Left
1. Bring in `main`: the landmark-interior PR (22) merged after this branch started. Expect conflicts in City, Game, Player, Pois, sites, shared.
2. Look at the unchecked edits above, by day, dusk and night.
3. Whole-map check: run the audit, then photograph every storefront (`stores.cjs` with `N=400`) and look for look-alikes the rules miss. List what remains.
4. Phone: performance and download. Options: trim `useFacadeTextures` (loads all 24 pictures, landmarks use 5 of 6 styles), shrink shopkit.
5. Docs: CLAUDE.md map of the code, README asset table, `components/game/credits.json`. Names, authors and licences of the scans are in `polyhaven-credits.json` here (it lists everything ever fetched; include only what the Blender scripts load).
6. Remove the `// TEMP` line in `Buildings.tsx` (`window.__three`, used by `abl.js`, `prof.js`), `useThree` with it, and the unused `shops.webp` line in `pack-rooms.py`.
7. `npx tsc --noEmit`, `npm run check:content`, `npm run build`, then the PR.

## Run and test
    npm ci && npm run build && npx next start -p 3100
    node handover/shot.cjs http://localhost:3100 out street2:118,72,2.6,0.05 street3:-24,100,2.4,0.02   # name:x,z,yaw,pitch
    N=20 DIST=0.8 node handover/stores.cjs out        # fronts, and the audit in out/audit.json
    node handover/inside.cjs out                      # one shop of each trade, SKIP=1 for the next
    node handover/buy.cjs out                         # walk in, buy, sit
    node handover/at.cjs out -2064,-654:0,-2,0,0.1    # shop id : x, z, yaw, pitch in the shop's own frame
    python3 handover/grid.py out 3                    # contact sheet
Env: `TOD` (hour), `Q=low`, `MOBILE=1`, `SIZE`, `WAIT`. They need Playwright; `CHROME=1` uses installed Chrome with a Mac GPU, otherwise the bundled browser in software, which is slow: raise `WAIT`, and take no frame rates from it. That mode is untested.
Before pictures used `street1:72,72,0.5,0.05 street2:118,72,2.6,0.05 shop1:66,50,1.57,0.05 street3:-24,100,2.4,0.02 street4:26,120,0.2,-0.05` at 14.5 and `dusk:72,96,0.4,0.05`; they are in `shots/before`, the latest in `shots/now`.

## Not in git
- `.cache` (raw scans): fetch again with `scripts/fetch-polyhaven.py`, one id at a time, as one bad id stops a batch. Only needed to rebuild models, which also needs Blender 5.

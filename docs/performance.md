# Speed: what was measured, and how it changed

Measured with `scripts/perf.cjs` on a cloud machine without a graphics card, so drawing itself is left out: these are
download, start-up and main-thread numbers. For real frame rates open `/?bench` on the device in question: it flies a fixed route and shows frames per second, slow frames and freezes.

One run per number unless noted. Expect about 10% either way.

## Opening the site to being able to walk (Explore pressed the moment it appears)

| | Before | Now | All of the city in place (now) |
|---|---|---|---|
| Laptop, 300 Mbps, first visit | 9.9 s | **2.0 s** (2 runs) | 8.0 s |
| Laptop, 300 Mbps, repeat visit | 8.4 s | **1.5 s** (2 runs) | 6.8 s |
| Laptop, 50 Mbps, first visit | 11.0 s | **2.8 s** | 9.2 s |
| Laptop, 50 Mbps, repeat visit | 8.3 s | **1.6 s** | 6.2 s |
| Phone (processor slowed 4x), 12 Mbps, first visit | did not finish: a failed download was not retried. 30.6 s in a later run, part-way through this work | **7.9 s** | 28.1 s |
| Phone, 12 Mbps, repeat visit | 24.7 s | **4.3 s** | 19.0 s |

The game loads behind the first screen. The wait after pressing Explore, for someone who looks at that screen first:

| | First visit | Repeat visit |
|---|---|---|
| Laptop, 300 Mbps, pressed 3 s after opening | 0.11 s | 0.28 s |
| Laptop, 50 Mbps, pressed 3 s after opening | 0.14 s | 0.17 s |
| Phone, 12 Mbps, pressed 5 s after opening | 2.96 s | 0.61 s |

Before, everything had to be in first. Now you can walk on the land, by the house, with the skyline as plain blocks; the
detailed buildings, trees, cars, landmarks and people come in over the next seconds. Links straight to a site
(`?at=`) and the tour still wait for all of it. Download for a full visit: 39.2 MB before, 31.2 MB now.

Not under one second cold: the game's code, physics engine, ground and player have to arrive and start first.

## A frame, on the fixed route of `/?bench`

| | Before | Now |
|---|---|---|
| Desktop: main thread per frame, average | 21.3 ms | **9.7 ms** |
| Desktop: slowest 5% / slowest 1% | 32.4 / 45.7 ms | **16.2 / 25.2 ms** |
| Desktop: worst freeze | 260 ms | **168 ms** |
| Desktop: draw calls / triangles | 1,168 / 5.2 M | **765 / 1.0 M** |
| Phone settings: main thread per frame, average | 7.7 ms | **4.7 ms** |
| Phone settings: slowest 5% / worst | 9.3 / 121 ms | **5.7 / 36 ms** |
| Phone settings: draw calls / triangles | 570 / 3.0 M | **353 / 0.5 M** |

## Measuring again

```bash
npm run build
node scripts/perf.cjs --label "what changed"                    # everything, several minutes
node scripts/perf.cjs --only load --read 3000 --stages          # Explore pressed after 3 s, with each stage's times
node scripts/perf.cjs --only frames
```

Run it with nothing else going on, and add a line here when a number moves.

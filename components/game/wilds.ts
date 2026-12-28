import { hash2, mulberry32 } from "@/lib/rng";
import { world } from "@/lib/content";
import { CAPE, MARINA, PATHS, PIER, POND, WATER, cover, fbm, groundY, nearRoad, pathGap, zoneOf } from "./layout";
import type { ChunkData } from "./City";
import type { Placement, PropName } from "./Props";

/**
 * What stands on open land, chunk by chunk, from the same kind of seeded randomness as the city's blocks:
 * woods in the hills, orchards and hay on the farms, palms and parasols on the beach, benches in the park.
 */
const CHUNK = world.chunkSize;

export type TreeKind = "Tree" | "TreeB" | "Conifer" | "Palm";

export const LIGHTHOUSE = { x: 292, z: 212, rot: -0.7 };
const BARNS = [{ x: -272, z: -58, rot: 0.6 }, { x: -262, z: 128, rot: -0.9 }];
const built = [{ ...LIGHTHOUSE, r: 13 }, ...BARNS.map((b) => ({ ...b, r: 14 }))];

/** Lamps after dark: round the park's pond, facing its path, and along the pier, bulbs over the deck. */
const LAMPS: Placement[] = [];
{
  const ring = PATHS[0].points;
  const n = 9;
  for (let k = 0; k < n; k++) {
    const p = ring[Math.floor(((k + 0.4) / n) * ring.length)];
    const [nx, nz] = Math.hypot(p.x + p.tz - POND.x, p.z - p.tx - POND.z) > Math.hypot(p.x - POND.x, p.z - POND.z) ? [p.tz, -p.tx] : [-p.tz, p.tx];
    const [x, z] = [p.x + nx * 2.1, p.z + nz * 2.1];
    LAMPS.push({ x, z, rot: Math.atan2(nz, -nx), y: groundY(x, z) - 0.05, pool: 6, slope: true });
  }
  for (let z = PIER.z0 + 14, k = 0; z < PIER.z1; z += 20, k++) {
    const side = k % 2 ? 1 : -1;
    LAMPS.push({ x: PIER.x + side * (PIER.half - 0.3), z, rot: side > 0 ? Math.PI : 0, y: PIER.y, pool: 2.4 });
  }
}

/** Is there room here for something `r` metres across: dry, not too steep, off roads and paths? */
function clear(x: number, z: number, r: number, cx: number, cz: number, low = WATER + 1.2) {
  if (Math.abs(x - cx * CHUNK) > CHUNK / 2 - 7.5 - r && Math.abs(z - cz * CHUNK) <= CHUNK / 2) {
    // Near the chunk's side there may be a street: only keep clear of it where the ground is street-flat.
    if (Math.abs(groundY(x, z)) < 0.02) return false;
  }
  if (Math.abs(z - cz * CHUNK) > CHUNK / 2 - 7.5 - r && Math.abs(groundY(x, z)) < 0.02) return false;
  if (built.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + r)) return false;
  const y = groundY(x, z);
  if (y < low) return false;
  const slope = Math.hypot(groundY(x + 1, z) - groundY(x - 1, z), groundY(x, z + 1) - groundY(x, z - 1)) / 2;
  if (slope > 0.75) return false;
  const road = nearRoad(x, z);
  if (road && road.gap < r + 1.2) return false;
  return pathGap(x, z) > r + 1.8;
}

export function wildData(cx: number, cz: number): ChunkData {
  const r = mulberry32(hash2(cx, cz, world.seed + 303));
  const zone = zoneOf(cx, cz);
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const data: ChunkData = { buildings: [], trees: [], park: false, wild: true, bushes: [], homes: [], shops: [], props: {} };
  const put = (k: PropName, p: Placement) => (data.props[k] ??= []).push(p);
  const tree = (x: number, z: number, s: number, kind: TreeKind) => data.trees.push({ x, z, s, y: groundY(x, z) - 0.12, kind });
  const bush = (x: number, z: number, s: number) => data.bushes.push({ x, z, rot: r() * 6.28, s, y: groundY(x, z) - 0.05 });
  const headland = Math.hypot(ox - CAPE.x, oz - CAPE.z) < 90;

  // Woods and scrub: one try in each cell of a loose grid, denser where the noise says there is a wood.
  const cell = 6;
  for (let i = 0; i < CHUNK / cell; i++) {
    for (let j = 0; j < CHUNK / cell; j++) {
      const x = ox - CHUNK / 2 + (i + 0.15 + r() * 0.7) * cell;
      const z = oz - CHUNK / 2 + (j + 0.15 + r() * 0.7) * cell;
      const [a, b, c] = [r(), r(), r()];
      const wood = fbm(x * 0.017 + 9, z * 0.017 + 4);
      let chance = 0;
      let kind: TreeKind = b < 0.5 ? "Tree" : "TreeB";
      if (zone === "^") {
        chance = headland ? 0.05 : Math.max(0.03, (wood - 0.4) * 4.2);
        kind = b < 0.3 + wood * 0.7 ? "Conifer" : b < 0.85 ? "TreeB" : "Tree";
      } else if (zone === "P") {
        chance = 0.22 + (wood - 0.45) * 1.2;
        if (b > 0.86) kind = "Conifer";
      } else if (zone === "V") {
        chance = z < -222 ? (wood - 0.3) * 2 : z > 168 ? 0 : 0.3;
      } else if (zone === "c" || zone === "L") {
        // Hedgerow trees along the field edges, copses here and there.
        const f = cover(x, z, 1, 1);
        chance = z > 172 ? 0.05 : wood > 0.6 ? 0.45 : f.tint[0] === 1 && f.soil === 0 ? 0.22 : 0.01;
        if (zone === "L" && Math.hypot(x + 306, z - 26) < 75) chance = 0.2;
      }
      if (z < -222 && nearRoad(x, z)) chance *= 0.6;
      if (a < chance && clear(x, z, 1.4, cx, cz)) tree(x, z, (kind === "Conifer" ? 0.75 : 0.85) + c * 0.6, kind);
      else if (a > 0.93 && zone !== "B" && zone !== "~" && clear(x, z, 0.6, cx, cz, WATER + 0.7)) bush(x, z, 0.6 + c * 0.7);
      else if (a > 0.88 && a < 0.915 && (zone === "^" || (zone === "V" && z < -222)) && clear(x, z, 0.6, cx, cz, WATER + 0.3))
        put(b < 0.5 ? "BoulderA" : "BoulderB", { x, z, rot: c * 6.28, s: 0.7 + b * 1.6, y: groundY(x, z) - 0.25 });
    }
  }

  // Rocks where the hills and the headland meet the sea, and round the river mouth.
  if (zone === "^" || zone === "~" || zone === "c") {
    for (let k = 0; k < 46; k++) {
      const x = ox + (r() - 0.5) * CHUNK;
      const z = oz + (r() - 0.5) * CHUNK;
      const [b, c] = [r(), r()];
      const y = groundY(x, z);
      const rocky = headland || z < -150;
      if (y > WATER - 1.6 && y < WATER + (rocky ? 2.2 : 0.6) && (rocky || b > 0.75) && !(x > 210 && x < 276 && z > -180 && z < 146)) put(b < 0.5 ? "BoulderA" : "BoulderB", { x, z, rot: c * 6.28, s: (rocky ? 1.2 : 0.5) + c * (rocky ? 2.4 : 0.8), y: y - 0.35 });
    }
  }

  if (zone === "B" || (zone === "c" && cz === 4) || zone === "V") {
    // Palms along the top of the beach.
    for (let k = 0; k < 5; k++) {
      const x = ox - 20 + k * 9.6 + (r() - 0.5) * 3;
      const z = 178.6 + (r() - 0.5) * 2.5;
      const s = 0.85 + r() * 0.4;
      if (cz === 4 && zone !== "c" && Math.abs(x - PIER.x) > 5 && clear(x, z, 0.5, cx, cz)) tree(x, z, s, "Palm");
    }
  }
  if (zone === "B") {
    for (let k = 0; k < 8; k++) {
      const x = ox - 21 + k * 6 + (r() - 0.5) * 2;
      const z = 186 + (k % 2) * 5 + r() * 3;
      const y = groundY(x, z);
      if (y < WATER + 0.7 || (cx === 0 && x > 18) || (cx === 1 && x < 34) || r() < 0.25) continue;
      const rot = (r() - 0.5) * 0.5;
      put("Parasol", { x, z, rot: r() * 6.28, y: y - 0.05 });
      put("Sunbed", { x: x - 1, z: z + 0.2, rot, y });
      if (r() < 0.7) put("Sunbed", { x: x + 1, z: z + 0.1, rot: rot * 0.6, y });
    }
    if (cx === -1 || cx === 2) put("LifeHut", { x: ox + 4, z: 192, rot: 0, y: groundY(ox + 4, 192) - 0.1 });
  }

  if (zone === "c") {
    // Hay on the mown fields.
    for (let k = 0; k < 7; k++) {
      const x = ox + (r() - 0.5) * 42;
      const z = oz + (r() - 0.5) * 42;
      const f = cover(x, z, 1, 1);
      if (f.tint[0] > 1.5 && clear(x, z, 1.5, cx, cz)) put("HayBale", { x, z, rot: r() * 6.28, y: groundY(x, z) - 0.05 });
    }
  }

  // The lighthouse at the end of its road, and a farm by the lake road.
  if (cx === 6 && cz === 4) put("Lighthouse", { ...LIGHTHOUSE, y: groundY(LIGHTHOUSE.x, LIGHTHOUSE.z) - 0.1 });
  for (const b of BARNS) if (Math.round(b.x / CHUNK) === cx && Math.round(b.z / CHUNK) === cz) put("Barn", { ...b, y: groundY(b.x, b.z) - 0.25 });

  for (const l of LAMPS) if (Math.round(l.x / CHUNK) === cx && Math.round(l.z / CHUNK) === cz) put("StreetLamp", l);

  if (zone === "P") {
    // Benches facing the pond, and picnic tables on the lawns.
    for (let k = 0; k < 6; k++) {
      const x = ox + (r() - 0.5) * 36;
      const z = oz + (r() - 0.5) * 36;
      if (clear(x, z, 1.5, cx, cz) && Math.hypot(x + 24, z + 146) > 36) put("PicnicTable", { x, z, rot: r() * 6.28, y: groundY(x, z) });
    }
  }
  if (cx === 5 && (cz === 0 || cz === 1)) {
    // The marina: boats moored either side of the pontoons (Terrain.tsx draws those).
    for (const p of pontoons())
      for (const side of [-1, 1])
        for (let x = p.x0 + 4; x < p.x1 - 2; x += 6.4) {
          const z = p.z + side * 5.4;
          if (Math.round(z / CHUNK) !== cz || r() < 0.2) continue;
          const boat = r();
          put(boat < 0.6 ? "Sailboat" : "Motorboat", { x: x + (r() - 0.5) * 0.6, z, rot: side > 0 ? Math.PI : 0, s: 0.85 + r() * 0.3, y: WATER });
        }
  }
  if (cx === 6 && cz === 0) put("Buoy", { x: 292, z: 8, rot: 1, y: WATER - 0.7 });
  if (cx === 6 && cz === 1) put("Buoy", { x: 296, z: 44, rot: 2, y: WATER - 0.7 });
  if (cx === 1 && cz === 5) put("Buoy", { x: 70, z: 262, rot: 3, y: WATER - 0.7 });
  return data;
}

/** Floating walkways in the marina, from the west quay out into the basin. */
export const pontoons = () => [-1, 1].map((k) => ({ x0: MARINA.x0 + 0.5, x1: MARINA.x0 + 36, z: (MARINA.z0 + MARINA.z1) / 2 + k * 14 }));

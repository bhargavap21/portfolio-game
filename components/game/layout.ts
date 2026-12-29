import { world } from "@/lib/content";
import { mulberry32 } from "@/lib/rng";

/**
 * The lie of the land: what every 48 m chunk is, which streets exist, and how high the ground is.
 * Pure data and maths (no React, no three.js), read by the city, the terrain, the map, traffic and people.
 *
 * City blocks are flat at y = 0. Everything else (hills, river, lake, park, coast) is terrain whose height
 * comes from `groundY`, and it always meets the streets at y = 0. Water is one level everywhere (`WATER`):
 * wherever the ground dips below it there is a river, a pond or the sea.
 */

const CHUNK = world.chunkSize;
/** Water surface, in metres. Streets are at 0, so quays and bridges stand about two metres over it. */
export const WATER = -2.2;
const N = 8;
/** How far from the middle you can go, out at sea: the edge of the last chunk of water. */
export const EDGE = (N + 0.3) * CHUNK;

/**
 * The island, west to east and north to south, home in the middle. It is all there is: open sea on every side.
 *   D downtown  M midtown  O old town  R houses  H harbour  g city green
 *   P big park  V river valley  B beach  ^ hills  c countryside  L lake  ~ sea (the two in the harbour: the marina)
 */
const MAP = [
  "~~~~~~~~~~~~~~~~~",
  "~^^^^^V^^^^^^^~~~",
  "~^^^^^V^^^^^^^^~~",
  "c^^^^^V^^^^^^^^~~",
  "cccccOVPPDDD^^^~~",
  "ccccgOVPPDDDHH~~~",
  "ccccOOVPPDgDHH~~~",
  "ccccOOVRRRDDMH~~~",
  "cLLcOOVRRRDDM~~~~",
  "cLLcOOVRRRMMM~~~~",
  "cLLcOOVMMMgMMH~~~",
  "cccccRVMMMMRR^~~~",
  "~cccccVBBBBB^^~~~",
  "~~~~~~~~~~~~^^~~~",
  "~~~~~~~~~~~~~~~~~",
  "~~~~~~~~~~~~~~~~~",
  "~~~~~~~~~~~~~~~~~",
];
export type Zone = "D" | "M" | "O" | "R" | "H" | "g" | "P" | "V" | "B" | "^" | "c" | "L" | "~";
export const zoneOf = (cx: number, cz: number): Zone => (MAP[cz + N]?.[cx + N] ?? "~") as Zone;
/** Yes or no for every chunk (and a few round the edge), worked out once: the ground's height asks these thousands of times. */
const G = N + 4;
const table = (f: (cx: number, cz: number) => boolean) => {
  const w = 2 * G + 1;
  const yes = Uint8Array.from({ length: w * w }, (_, i) => +f((i % w) - G, Math.floor(i / w) - G));
  return (cx: number, cz: number) => cx >= -G && cx <= G && cz >= -G && cz <= G && yes[(cz + G) * w + cx + G] === 1;
};
export const isUrban = table((cx, cz) => "DMORHg".includes(zoneOf(cx, cz)));
export const DISTRICTS: Partial<Record<Zone, string>> = {
  D: "Downtown", M: "Midtown", O: "Old Town", R: "Homesteads", H: "Harbour", P: "Meadow Park", V: "Riverside", B: "South Beach", "^": "North Hills", c: "Lake Country", L: "Lake Country", "~": "The Sound", g: "Old Town",
};

/** Places worth a trip that aren't sites: named on the city map, and a click takes you there. */
export const PLACES: { name: string; x: number; z: number; /** Which way you arrive facing (0 = looking south). */ yaw: number }[] = [
  { name: "South Beach", x: 26.5, z: 178, yaw: Math.PI },
  { name: "Meadow Park", x: -24, z: -205, yaw: Math.PI },
  { name: "The lake", x: -262, z: 60, yaw: Math.PI / 2 },
  { name: "North Hills", x: -160, z: -318, yaw: Math.PI },
  { name: "The marina", x: 221.5, z: 30, yaw: -Math.PI / 2 },
  { name: "Lighthouse", x: 274, z: 199, yaw: -Math.PI / 2 },
];

/** Every chunk on the map, for things built once for the whole city. */
export const ALL_CHUNKS: [number, number][] = [];
for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) ALL_CHUNKS.push([i, j]);

/* ---------- Streets ---------- */

/** Streets between two pieces of open land: the avenue down the river's east bank and the park's north side. */
const EXTRA_X = new Set(["-2,-4", "-2,-3", "-2,-2"]);
const EXTRA_Z = new Set(["-1,-5", "0,-5"]);
/** Streets that cross the river: the row north of each. Drawn by Terrain.tsx as bridges. */
export const BRIDGES = [-3, -1, 1, 3].map((j) => ({ j, x: -2 * CHUNK, z: (j + 0.5) * CHUNK, len: CHUNK - 10 }));

/** Is there a street along the +x side of chunk (cx, cz)? */
export const roadX = table((cx, cz) => isUrban(cx, cz) || isUrban(cx + 1, cz) || EXTRA_X.has(`${cx},${cz}`));
/** Is there a street along the +z side of chunk (cx, cz)? Bridges are asked for separately. */
export const roadZ = table((cx, cz) => isUrban(cx, cz) || isUrban(cx, cz + 1) || EXTRA_Z.has(`${cx},${cz}`));
export const bridgeZ = (cx: number, cz: number) => cx === -2 && BRIDGES.some((b) => b.j === cz);
/** Does any street meet the corner at the +x +z end of chunk (cx, cz)? */
export const junction = (cx: number, cz: number) => roadX(cx, cz) || roadX(cx, cz + 1) || roadZ(cx, cz) || roadZ(cx + 1, cz);

/* ---------- Noise ---------- */

const perm = (() => {
  const r = mulberry32(world.seed + 7);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return [...p, ...p];
})();
/** Value noise in 0..1 with smooth slopes. */
export function noise(x: number, z: number) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const at = (a: number, b: number) => perm[perm[a & 255] + (b & 255)] / 255;
  const top = at(xi, zi) + (at(xi + 1, zi) - at(xi, zi)) * u;
  const bot = at(xi, zi + 1) + (at(xi + 1, zi + 1) - at(xi, zi + 1)) * u;
  return top + (bot - top) * v;
}
export const fbm = (x: number, z: number) => noise(x, z) * 0.55 + noise(x * 2.1 + 31, z * 2.1 + 17) * 0.3 + noise(x * 4.3 + 7, z * 4.3 + 59) * 0.15;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/* ---------- Natural land ---------- */

export const riverX = (z: number) => -2 * CHUNK + (3.5 * Math.sin(z * 0.023) + 1.5 * Math.sin(z * 0.061 + 1)) * (z < -230 ? 1 + Math.min(4, (-230 - z) / 30) : 1);
/** Where the beach meets the water, on the south coast. */
const shoreZ = (x: number) => 206 + 6 * Math.sin(x * 0.021) + 3.5 * Math.sin(x * 0.053 + 1);
export const LAKE = { x: -306, z: 26, rx: 37, rz: 52 };
export const POND = { x: -24, z: -146, rx: 19, rz: 30 };
/** The headland south of the harbour, with the lighthouse on it. */
export const CAPE = { x: 288, z: 208 };

/** Distance to an oval lake's shore as a fraction of its size: under 1 is water. The shore wobbles. */
function oval(x: number, z: number, o: typeof LAKE) {
  const a = Math.atan2(z - o.z, x - o.x);
  return Math.hypot((x - o.x) / o.rx, (z - o.z) / o.rz) * (1 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 5));
}

/** The harbour's basin: water between quays on three sides, open to the sea on the fourth. */
export const MARINA = { x0: 225.2, z0: -15.4, z1: 62.6 };
/** Where the harbour's outer quay stands. */
export const QUAY_X = 272.6;

/** The nearer of two coasts, with the corner between them rounded off. */
function bay(a: number, b: number, k = 90) {
  const t = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (t * t * k) / 4;
}

/** Metres inland from the coast (negative at sea), and how steeply the land comes up out of the water there. */
function coast(x: number, z: number): [inland: number, slope: number] {
  const south = shoreZ(x) - z;
  const cliff = smooth(-174, -204, z);
  const east = mix(QUAY_X, 312 + 16 * (noise(z * 0.03, 5) - 0.5) + 8 * Math.sin(z * 0.05), cliff) - x;
  const north = z + 366 + 22 * (noise(x * 0.018, 40) - 0.5) + 9 * Math.sin(x * 0.045);
  const west = x + 394 + 20 * (noise(80, z * 0.02) - 0.5) + 7 * Math.sin(z * 0.05);
  const cape = 47 + 12 * (noise(x * 0.06, z * 0.06) - 0.5) - Math.hypot(x - CAPE.x, (z - CAPE.z) * 1.1);
  const quay = cliff > 0 ? Infinity : east;
  const wild = bay(bay(west, south), cliff > 0 ? bay(north, east) : north);
  const main = Math.min(wild, quay);
  const basin = -Math.min(x - MARINA.x0, z - MARINA.z0, MARINA.z1 - z);
  if (basin < main && x < 280) return [basin, 9];
  if (cape > main) return [cape, 0.95];
  if (quay <= wild) return [quay, 9];
  // Cliffs in the north, sand in the south, low shingle banks in the west between them.
  return [main, z < 0 ? mix(0.16, 1.05, smooth(-150, -260, z)) : mix(0.16, 0.088, smooth(60, 150, z))];
}

/** Metres inland from the sea at a point (negative offshore); the river and the lakes don't count. */
export const inland = (x: number, z: number) => coast(x, z)[0];

/** Hills, meadows and dunes, before the river, the roads and the coast cut into them. */
function land(x: number, z: number) {
  // The hills climb from the north edge of town, highest in the north-west, and end in sea cliffs.
  const north = smooth(-222 + 44 * smooth(168, 205, x), -335, z);
  let h = north * (15 + 38 * fbm(x * 0.0085 + 3, z * 0.0085) * mix(1.15, 0.6, smooth(-250, 200, x)));
  // Farmland rolls gently down to the west shore.
  const west = smooth(-222, -262, x);
  h += west * (1 + 5 * fbm(x * 0.013, z * 0.013 + 9)) * smooth(208, 150, z);
  // Mounds in the park, so its lawns aren't a billiard table.
  const inPark = smooth(-78, -66, x) * smooth(30, 18, x) * smooth(-222, -210, z) * smooth(-66, -78, z);
  h += inPark * 3.4 * Math.max(0, fbm(x * 0.035 + 50, z * 0.035) - 0.33) * 2;
  // The headland.
  h += 15 * smooth(52, 12, Math.hypot(x - CAPE.x, z - CAPE.z));
  return h;
}

/** How far (metres) from the edge of the nearest street's 10 m strip. Big when there is none nearby. */
function streetGap(x: number, z: number) {
  const cx = Math.round(x / CHUNK);
  const cz = Math.round(z / CHUNK);
  let best = 60;
  for (let i = cx - 2; i <= cx + 1; i++) {
    for (let j = cz - 2; j <= cz + 1; j++) {
      const ex = (i + 0.5) * CHUNK;
      const ez = (j + 0.5) * CHUNK;
      // The street along +x of (i, j) runs over z of that chunk; the one along +z over its x.
      if (roadX(i, j)) best = Math.min(best, Math.max(Math.abs(x - ex) - 5, Math.abs(z - j * CHUNK) - CHUNK / 2 - 5));
      if (roadZ(i, j)) best = Math.min(best, Math.max(Math.abs(z - ez) - 5, Math.abs(x - i * CHUNK) - CHUNK / 2 - 5));
    }
  }
  return best;
}

/* ---------- Country roads ---------- */

export type RoadPoint = { x: number; z: number; y: number; /** Unit tangent. */ tx: number; tz: number; /** Metres from the start. */ d: number };
export type CountryRoad = { name: string; half: number; points: RoadPoint[]; length: number };

/** A smooth line through the given points (Catmull-Rom), one sample every `step` metres. */
export function curve(ctrl: [number, number][], step: number, closed = false): RoadPoint[] {
  const n = ctrl.length;
  const at = (i: number) => (closed ? ctrl[((i % n) + n) % n] : ctrl[clamp(i, 0, n - 1)]);
  const raw: [number, number][] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const f = (a: number) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t);
      raw.push([f(0), f(1)]);
    }
  }
  raw.push(at(closed ? 0 : n - 1) as [number, number]);
  const out: RoadPoint[] = [];
  let d = 0;
  let next = 0;
  for (let i = 1; i < raw.length; i++) {
    const dx = raw[i][0] - raw[i - 1][0];
    const dz = raw[i][1] - raw[i - 1][1];
    const len = Math.hypot(dx, dz);
    while (len > 0 && next <= d + len) {
      const t = (next - d) / len;
      out.push({ x: raw[i - 1][0] + dx * t, z: raw[i - 1][1] + dz * t, y: 0, tx: dx / len, tz: dz / len, d: next });
      next += step;
    }
    d += len;
  }
  return out;
}

function countryRoad(name: string, half: number, ctrl: [number, number][], endY: [number, number | null]): CountryRoad {
  const points = curve(ctrl, 2);
  const natural = points.map((p) => {
    const [inland, slope] = coast(p.x, p.z);
    return Math.max(WATER + 2.6, Math.min(land(p.x, p.z), WATER + inland * slope));
  });
  // The road keeps to the lie of the land but irons it out: a wide moving average, twice.
  let ys = natural;
  for (let pass = 0; pass < 3; pass++) {
    const src = ys;
    ys = src.map((_, i) => {
      let sum = 0;
      let c = 0;
      for (let k = -14; k <= 14; k++) {
        const v = src[clamp(i + k, 0, src.length - 1)];
        sum += v;
        c++;
      }
      return sum / c;
    });
  }
  // Meet the street (or the car park) level at the ends.
  const L = points[points.length - 1].d;
  points.forEach((p, i) => {
    p.y = mix(endY[0], ys[i], smooth(6, 60, p.d));
    if (endY[1] !== null) p.y = mix(endY[1], p.y, smooth(6, 60, L - p.d));
  });
  // No steeper than one in eight: over hills the road cuts and fills instead, and the terrain follows it.
  const rise = 2 * 0.125;
  for (let i = 1; i < points.length; i++) points[i].y = clamp(points[i].y, points[i - 1].y - rise, points[i - 1].y + rise);
  for (let i = points.length - 2; i >= 0; i--) points[i].y = clamp(points[i].y, points[i + 1].y - rise, points[i + 1].y + rise);
  return { name, half, points, length: L };
}

export const COUNTRY_ROADS: CountryRoad[] = [
  countryRoad(
    "Lake Road",
    3.6,
    [[-218, 72], [-236, 72], [-262, 86], [-300, 106], [-346, 98], [-369, 50], [-372, -10], [-352, -70], [-318, -112], [-322, -166], [-352, -212], [-342, -262], [-296, -280], [-262, -254], [-228, -262], [-206, -304], [-164, -326], [-124, -300], [-92, -288], [-52, -300], [-14, -334], [32, -330], [62, -292], [72, -254], [72, -232], [72, -218]],
    [0.02, 0.02],
  ),
  countryRoad("Lighthouse Road", 3.2, [[216, 170], [216, 184], [226, 200], [246, 204], [262, 192], [276, 194], [284, 204]], [0.02, null]),
];

/** Nearest country-road sample to a point, from a grid of cells, if within `REACH_ROAD`. */
const CELL = 16;
const REACH_ROAD = 20;
const roadCells = new Map<number, [road: number, i: number][]>();
const cellKey = (a: number, b: number) => (a + 512) * 1024 + (b + 512);
COUNTRY_ROADS.forEach((r, ri) =>
  r.points.forEach((p, i) => {
    const seen = Math.ceil(REACH_ROAD / CELL);
    const a = Math.floor(p.x / CELL);
    const b = Math.floor(p.z / CELL);
    for (let u = a - seen; u <= a + seen; u++) {
      for (let v = b - seen; v <= b + seen; v++) {
        const k = cellKey(u, v);
        const list = roadCells.get(k);
        if (list) list.push([ri, i]);
        else roadCells.set(k, [[ri, i]]);
      }
    }
  }),
);
export function nearRoad(x: number, z: number): { gap: number; y: number; road: CountryRoad } | null {
  const list = roadCells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return null;
  let best = REACH_ROAD * REACH_ROAD;
  let hit: [number, number] | null = null;
  for (const e of list) {
    const p = COUNTRY_ROADS[e[0]].points[e[1]];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) {
      best = d;
      hit = e;
    }
  }
  if (!hit) return null;
  const road = COUNTRY_ROADS[hit[0]];
  return { gap: Math.sqrt(best) - road.half, y: road.points[hit[1]].y, road };
}

/* ---------- The ground ---------- */

/** Height of the ground from the formulas; `groundY` is the same thing as drawn and walked on. */
function shape(x: number, z: number) {
  const gap = streetGap(x, z);
  if (gap <= 1.6) return 0;
  const river = Math.abs(x - riverX(z));
  const valley = smooth(16, 85, river);
  // Hills start a little way back from the last street, and stay back from the river.
  let h = land(x, z) * smooth(1.6, 44, gap) * mix(1, valley, smooth(-216, -240, z)) + 0.05;
  const lake = oval(x, z, LAKE);
  if (lake < 1.6) h = mix(WATER - 3.5 * clamp((1 - lake) * 2.5, 0, 1) + 0.15, h, smooth(0.96, 1.5, lake));
  const pond = oval(x, z, POND);
  if (pond < 1.5) h = mix(WATER - 2 * clamp((1 - pond) * 2.5, 0, 1) + 0.15, h, smooth(0.96, 1.38, pond));
  const [inland, slope] = coast(x, z);
  h = Math.min(h, inland > 0 ? WATER + inland * slope : Math.max(WATER - 9, WATER + inland * (slope > 1 ? slope : 0.16)));
  const road = nearRoad(x, z);
  if (road) h = mix(road.y - 0.1, h, smooth(1.8, 14, road.gap));
  // The river cuts through everything, roads included: that's where the bridges are.
  const bed = WATER - 2.6 + 2.6 * smooth(2, 8.5, river);
  h = Math.min(h, mix(bed, Math.max(h, WATER), smooth(8, 15.5, river)));
  return h * smooth(1.6, 4.4, gap);
}

/** Terrain cells across a chunk: 2 m squares. */
export const CELLS = 24;
const STEP = CHUNK / CELLS;
const grids = new Map<number, Float32Array>();
/** A chunk's corner heights, row by row in z: what its mesh, its collider and `groundY` all use. */
export function heights(cx: number, cz: number): Float32Array {
  const key = cellKey(cx, cz);
  const hit = grids.get(key);
  if (hit) return hit;
  const out = new Float32Array((CELLS + 1) * (CELLS + 1));
  if (!isUrban(cx, cz)) {
    for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) out[j * (CELLS + 1) + i] = shape((cx - 0.5) * CHUNK + i * STEP, (cz - 0.5) * CHUNK + j * STEP);
  }
  grids.set(key, out);
  return out;
}

/** Height of the open ground at a point (0 on city blocks), exactly as its triangles run. */
export function groundY(x: number, z: number) {
  const cx = Math.round(x / CHUNK);
  const cz = Math.round(z / CHUNK);
  if (isUrban(cx, cz)) return 0;
  const g = heights(cx, cz);
  const u = clamp((x - (cx - 0.5) * CHUNK) / STEP, 0, CELLS - 1e-6);
  const v = clamp((z - (cz - 0.5) * CHUNK) / STEP, 0, CELLS - 1e-6);
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const w = CELLS + 1;
  const a = g[j * w + i];
  const b = g[j * w + i + 1];
  const c = g[(j + 1) * w + i];
  const d = g[(j + 1) * w + i + 1];
  // Each square is split from its -x+z corner to its +x-z corner (Terrain.tsx draws it so).
  return fu + fv < 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
}

/** The formula itself, for the coarse far view and the map, where building the fine grid would be waste. */
export const roughY = (x: number, z: number) => (isUrban(Math.round(x / CHUNK), Math.round(z / CHUNK)) ? 0 : shape(x, z));

/** The fishing pier off South Beach: a deck from `z0` out to `z1`, with a wider head at the end. */
export const PIER = { x: 26.5, z0: 176.5, z1: 272, half: 2.6, y: 0.35 };

/** What you stand on, streets and bridges included: pavement on city blocks, the road on country roads. */
export function floorY(x: number, z: number) {
  const cx = Math.round(x / CHUNK);
  const cz = Math.round(z / CHUNK);
  if (isUrban(cx, cz)) {
    // The block stands a step over the pavement, and the pavement a kerb over the road.
    const out = Math.max(Math.abs(x - cx * CHUNK), Math.abs(z - cz * CHUNK));
    return out < 19 ? 0.11 : out < 20.5 ? 0.08 : 0;
  }
  if (Math.abs(x - PIER.x) < (z > PIER.z1 ? 7.5 : PIER.half) && z > PIER.z0 && z < PIER.z1 + 10.2) return PIER.y;
  for (const b of BRIDGES) if (Math.abs(x - b.x) < b.len / 2 + 0.5 && Math.abs(z - b.z) < 6) return bridgeY(x);
  const r = nearRoad(x, z);
  const g = groundY(x, z);
  // The pavement across the street from the last block.
  const [px, pz] = [CHUNK / 2 - Math.abs(x - cx * CHUNK), CHUNK / 2 - Math.abs(z - cz * CHUNK)];
  const byX = px < 6.1 && roadX(x > cx * CHUNK ? cx : cx - 1, cz);
  const byZ = pz < 6.1 && roadZ(cx, z > cz * CHUNK ? cz : cz - 1);
  if ((byX || byZ) && !(r && r.gap < 0)) return (byX && px < 3.5) || (byZ && pz < 3.5) ? Math.max(g, 0) : Math.max(g, 0.08);
  return r && r.gap < 0.6 ? Math.max(r.y, g) : g;
}
/** Bridges arch a little: 0 at the banks, this high in the middle. */
const ARCH = 0.9;
export const bridgeY = (x: number) => {
  const t = clamp((x + 2 * CHUNK) / ((CHUNK - 10) / 2), -1, 1);
  return ARCH * (1 - t * t) ** 2;
};
export const isWater = (x: number, z: number) => groundY(x, z) < WATER - 0.05;

/* ---------- Paths through the green ---------- */

/** Gravel walks: round the pond, across the park, along the lake. Drawn as ribbons, walked by people. */
export const PATHS: { half: number; closed: boolean; points: RoadPoint[] }[] = [
  { half: 1.3, closed: true, ctrl: [[-24, -188], [2, -178], [9, -146], [2, -112], [-24, -101], [-50, -112], [-57, -146], [-50, -178]] as [number, number][] },
  { half: 1.1, closed: false, ctrl: [[-24, -209], [-22, -200], [-24, -188]] as [number, number][] },
  { half: 1.1, closed: false, ctrl: [[-24, -101], [-26, -90], [-24, -79]] as [number, number][] },
  { half: 1.1, closed: false, ctrl: [[-57, -146], [-62, -143], [-65, -144]] as [number, number][] },
  { half: 1.1, closed: false, ctrl: [[9, -146], [13, -143], [17, -144]] as [number, number][] },
].map(({ half, closed, ctrl }) => {
  const points = curve(ctrl, 1, closed);
  points.forEach((p) => (p.y = groundY(p.x, p.z)));
  return { half, closed, points };
});
const pathCells = new Map<number, RoadPoint[]>();
for (const path of PATHS)
  for (const p of path.points)
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const k = cellKey(Math.floor(p.x / 4) + u, Math.floor(p.z / 4) + v);
        const l = pathCells.get(k);
        if (l) l.push(p);
        else pathCells.set(k, [p]);
      }
/** Distance to the nearest gravel path, up to a few metres. */
export function pathGap(x: number, z: number) {
  let best = 9;
  for (const p of pathCells.get(cellKey(Math.floor(x / 4), Math.floor(z / 4))) ?? []) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
  return best;
}

/* ---------- What the ground is made of ---------- */

/** How much of each surface, 0..1, over grass: sand, rock, bare soil. Plus a tint for fields and dry grass. */
export type Cover = { sand: number; rock: number; soil: number; tint: [number, number, number] };
/** Fields: a slightly turned patchwork of wheat, pasture, plough and hay over the farmland. */
const FIELD: [number, number, number, number][] = [
  [1.9, 1.35, 0.75, 0], [1, 1, 1, 0], [0.9, 1.08, 0.8, 0], [1.1, 0.9, 0.8, 0.9], [1.55, 1.3, 0.8, 0], [0.85, 0.95, 0.75, 0], [1.2, 1.12, 0.8, 0.25],
];
export function cover(x: number, z: number, y: number, up: number): Cover {
  const n = noise(x * 0.11, z * 0.11);
  const [inland] = coast(x, z);
  const cape = Math.hypot(x - CAPE.x, z - CAPE.z) < 64 || z < -180;
  const beach = !cape && z > 120 ? smooth(34 + n * 6, 22, inland) : 0;
  const shore = smooth(WATER + 0.9 + n * 0.5, WATER + 0.1, y);
  const steep = smooth(0.86, 0.72, up + (n - 0.5) * 0.08);
  const quay = (x > 262 && x < 274 && z > -176 && z < 146) || (x > 214 && x < 274 && z > -26 && z < 74) ? 1 : 0;
  let tint: Cover["tint"] = [1, 1, 1];
  let soil = quay;
  const west = smooth(-226, -232, x) * smooth(-232, -222, z) * (1 - beach);
  if (west > 0) {
    // The patchwork: cells of about 52 x 38 m, turned a little off the street grid.
    const u = x * 0.97 + z * 0.24;
    const v = z * 0.97 - x * 0.24;
    const a = Math.floor(u / 52);
    const b = Math.floor((v + a * 13) / 38);
    const edge = Math.min(((u % 52) + 52) % 52, (((v + a * 13) % 38) + 38) % 38);
    const f = FIELD[perm[(perm[a & 255] + b) & 255] % FIELD.length];
    const k = west * smooth(0.8, 2.4, edge) * smooth(WATER + 1.4, WATER + 2.3, y);
    tint = [mix(1, f[0], k), mix(1, f[1], k), mix(1, f[2], k)];
    soil = Math.max(soil, f[3] * k);
  } else {
    // Dry patches on the hills.
    const dry = z < -222 ? smooth(0.45, 0.75, fbm(x * 0.02, z * 0.02)) * 0.45 : 0;
    tint = [1 + dry * 0.9, 1 + dry * 0.35, 1 - dry * 0.1];
  }
  const road = nearRoad(x, z);
  if (road) soil = Math.max(soil, smooth(2.6, 0.6, road.gap) * 0.9);
  return { sand: Math.max(beach, shore * (cape && y < 3 ? 0 : 1) * (z > -230 ? 1 : 0.4)), rock: cape || z < -200 || x < -240 ? steep : steep * 0.25, soil, tint };
}

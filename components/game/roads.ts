import { world } from "@/lib/content";
import { COUNTRY_ROADS, PATHS, PIER, bridgeZ, curve, isUrban, roadX, roadZ, zoneOf, type RoadPoint } from "./layout";

/**
 * The streets as something to drive and walk along: junctions joined by lengths of road (the city's grid, its
 * bridges and the lake road), and the loops people stroll. Pure data and maths, like layout.ts.
 */

const CHUNK = world.chunkSize;
const N = 8;

/* ---------- Driving ---------- */

export type Junction = { id: number; x: number; z: number; out: Road[]; /** It has traffic lights. */ lights: boolean };
/** One direction of a road between two junctions; `points` for a road that bends. */
export type Road = { from: Junction; to: Junction; len: number; points?: RoadPoint[]; back?: Road; limit: number };
/** Traffic stops this far from the middle of a junction. */
export const BOX = 6.5;

/** The four blocks round the corner at the +x +z end of chunk (i, j). */
const corners = (i: number, j: number) => [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] as const;
/** Is there a set of traffic lights there? Where the city is built up; quiet streets of houses do without. */
export const signalled = (i: number, j: number) => corners(i, j).every(([a, b]) => isUrban(a, b)) && corners(i, j).some(([a, b]) => zoneOf(a, b) !== "R");
/** What the lights show traffic going along x or along z at game time `t`. The whole town changes together. */
export function lightsAt(axis: "x" | "z", t: number): "go" | "amber" | "stop" {
  const u = (((axis === "z" ? t : t + 14) % 28) + 28) % 28;
  return u < 10.5 ? "go" : u < 12.7 ? "amber" : "stop";
}

const nodes = new Map<string, Junction>();
const node = (i: number, j: number) => {
  const k = `${i},${j}`;
  let n = nodes.get(k);
  if (!n) nodes.set(k, (n = { id: nodes.size, x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, out: [], lights: signalled(i, j) }));
  return n;
};
function join(a: Junction, b: Junction, limit: number, points?: RoadPoint[]) {
  const len = points ? points[points.length - 1].d : Math.hypot(b.x - a.x, b.z - a.z);
  const there: Road = { from: a, to: b, len, points, limit };
  const back: Road = { from: b, to: a, len, limit, points: points && [...points].reverse().map((p) => ({ ...p, tx: -p.tx, tz: -p.tz, d: len - p.d })) };
  there.back = back;
  back.back = there;
  a.out.push(there);
  b.out.push(back);
}
for (let i = -N - 1; i <= N; i++) {
  for (let j = -N - 1; j <= N; j++) {
    if (roadX(i, j)) join(node(i, j - 1), node(i, j), 13);
    if (roadZ(i, j) || bridgeZ(i, j)) join(node(i - 1, j), node(i, j), 13);
  }
}
// The lake road leaves the city at one junction and comes back at another.
{
  const r = COUNTRY_ROADS[0];
  const near = (p: RoadPoint) => [...nodes.values()].reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b));
  join(near(r.points[0]), near(r.points[r.points.length - 1]), 15, r.points);
}
// Traffic keeps out of dead ends.
for (let cut = true; cut; ) {
  cut = false;
  for (const n of nodes.values()) {
    if (n.out.length !== 1) continue;
    const r = n.out[0];
    r.to.out = r.to.out.filter((o) => o !== r.back);
    n.out = [];
    cut = true;
  }
}
export const JUNCTIONS = [...nodes.values()].filter((n) => n.out.length > 0);
export const ROADS = JUNCTIONS.flatMap((n) => n.out);

export type Spot = { x: number; z: number; /** Which way the road runs there (unit). */ tx: number; tz: number };
/** A place on a road, `d` metres along and `lane` metres to the right of its middle. */
export function onRoad(r: Road, d: number, lane: number, out: Spot): Spot {
  let x: number, z: number, tx: number, tz: number;
  if (r.points) {
    const f = Math.min(r.points.length - 1.001, Math.max(0, d / 2));
    const i = Math.floor(f);
    const t = f - i;
    const [a, b] = [r.points[i], r.points[i + 1]];
    x = a.x + (b.x - a.x) * t;
    z = a.z + (b.z - a.z) * t;
    tx = a.tx + (b.tx - a.tx) * t;
    tz = a.tz + (b.tz - a.tz) * t;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
  } else {
    tx = (r.to.x - r.from.x) / r.len;
    tz = (r.to.z - r.from.z) / r.len;
    x = r.from.x + tx * d;
    z = r.from.z + tz * d;
  }
  out.x = x - tz * lane;
  out.z = z + tx * lane;
  out.tx = tx;
  out.tz = tz;
  return out;
}

/** The way across a junction from the end of one lane to the start of another. */
export type Turn = { p: [number, number][]; len: number; straight: boolean };
export function turnBetween(a: Road, b: Road, lane: number): Turn {
  const p0 = onRoad(a, a.len - BOX, lane, { x: 0, z: 0, tx: 0, tz: 0 });
  const p3 = onRoad(b, BOX, lane, { x: 0, z: 0, tx: 0, tz: 0 });
  const gap = Math.hypot(p3.x - p0.x, p3.z - p0.z);
  const dot = p0.tx * p3.tx + p0.tz * p3.tz;
  const k = gap * (dot > 0.9 ? 0.34 : 0.55);
  const p: Turn["p"] = [[p0.x, p0.z], [p0.x + p0.tx * k, p0.z + p0.tz * k], [p3.x - p3.tx * k, p3.z - p3.tz * k], [p3.x, p3.z]];
  let len = 0;
  const s: Spot = { x: 0, z: 0, tx: 0, tz: 0 };
  let [lx, lz] = p[0];
  for (let i = 1; i <= 12; i++) {
    inTurn({ p, len: 1, straight: false }, i / 12, s);
    len += Math.hypot(s.x - lx, s.z - lz);
    [lx, lz] = [s.x, s.z];
  }
  return { p, len, straight: dot > 0.9 };
}
export function inTurn(t: Turn, d: number, out: Spot): Spot {
  const u = Math.min(1, Math.max(0, d / t.len));
  const v = 1 - u;
  const [a, b, c, e] = t.p;
  const f = (k: 0 | 1) => v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * e[k];
  const g = (k: 0 | 1) => 3 * v * v * (b[k] - a[k]) + 6 * v * u * (c[k] - b[k]) + 3 * u * u * (e[k] - c[k]);
  const [tx, tz] = [g(0), g(1)];
  const l = Math.hypot(tx, tz) || 1;
  out.x = f(0);
  out.z = f(1);
  out.tx = tx / l;
  out.tz = tz / l;
  return out;
}

/* ---------- Walking ---------- */

/** A closed walk: corners joined by straight lines, with the distance to each. */
export type Stroll = { pts: { x: number; z: number; d: number }[]; len: number; x: number; z: number; /** Times it is listed: how popular it is. */ weight: number };
function stroll(corners: [number, number][], weight = 1): Stroll {
  const pts: Stroll["pts"] = [];
  let d = 0;
  corners.forEach(([x, z], i) => {
    if (i) d += Math.hypot(x - corners[i - 1][0], z - corners[i - 1][1]);
    pts.push({ x, z, d });
  });
  const [a, b] = [corners[0], corners[corners.length - 1]];
  d += Math.hypot(a[0] - b[0], a[1] - b[1]);
  pts.push({ x: a[0], z: a[1], d });
  const mid = corners.reduce((s, c) => [s[0] + c[0] / corners.length, s[1] + c[1] / corners.length], [0, 0]);
  return { pts, len: d, x: mid[0], z: mid[1], weight };
}
/** Out along a line and back beside it. */
const thereAndBack = (line: [number, number][], apart: number, weight: number) => {
  const side = (s: number) =>
    line.map(([x, z], i): [number, number] => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [x + ((b[1] - a[1]) / l) * s, z - ((b[0] - a[0]) / l) * s];
    });
  return stroll([...side(apart), ...side(-apart).reverse()], weight);
};

const INSET = (CHUNK - 10) / 2 - 0.8; // on the paving, inside the lamps and street trees
export const STROLLS: Stroll[] = [];
// Round one block, or round two or four with the crossings between them.
for (let i = -N; i <= N; i++) {
  for (let j = -N; j <= N; j++) {
    for (const [w, h] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      let ok = true;
      for (let a = 0; a <= w; a++) for (let b = 0; b <= h; b++) ok &&= isUrban(i + a, j + b);
      if (!ok) continue;
      const [x0, x1, z0, z1] = [i * CHUNK - INSET, (i + w) * CHUNK + INSET, j * CHUNK - INSET, (j + h) * CHUNK + INSET];
      const ring: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      STROLLS.push(stroll(ring), stroll([...ring].reverse()));
    }
  }
}
// Round the pond, along the beach, down the pier, and by the boats.
const pond = curve(PATHS[0].points.filter((_, i) => i % 8 === 0).map((p) => [p.x, p.z] as [number, number]), 4, true).map((p) => [p.x, p.z] as [number, number]);
STROLLS.push(stroll(pond, 7), stroll([...pond].reverse(), 7));
STROLLS.push(thereAndBack([[-60, 183], [10, 182.6], [90, 183], [160, 182]], 0.8, 8));
STROLLS.push(thereAndBack([[PIER.x, PIER.z0 - 2], [PIER.x, PIER.z1 + 6]], 1.3, 8));
STROLLS.push(thereAndBack([[221.8, -8], [221.8, 56]], 0.7, 5));

export function onStroll(s: Stroll, d: number, out: Spot): Spot {
  const u = ((d % s.len) + s.len) % s.len;
  let i = 1;
  while (i < s.pts.length - 1 && s.pts[i].d < u) i++;
  const [a, b] = [s.pts[i - 1], s.pts[i]];
  const l = b.d - a.d || 1;
  const t = (u - a.d) / l;
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.tx = (b.x - a.x) / l;
  out.tz = (b.z - a.z) / l;
  return out;
}

/**
 * The house's plan in game metres (x right, y up, z toward the street), shared by its colliders, its
 * cutaway and the closet. blender/house.py builds the model from the same numbers: change both together.
 *
 *   ground floor: living room (x -12..-6), hall with the stairs (-6..-2), office (front) and kitchen
 *   (back) at -2..4, the garage at 4..11.4. Upper floor: bedroom and walk-in closet, the landing,
 *   a guest room and the bathroom.
 */
export const H = {
  X0: -12,
  X1: 4,
  Z0: -8,
  Z1: 3,
  GX1: 11.4,
  GZ0: -7,
  F1: 0.15, // ground floor top
  C1: 3.15, // ground ceiling
  F2: 3.4, // upper floor top
  C2: 6.3, // upper ceiling
  GTOP: 3.13,
  STAIR_X: [-3.1, -2] as const,
  STAIR_Z: [1.9, -4.6] as const, // bottom riser, top
  DOOR_FRONT: [-4.6, -3.4] as const,
  GDOOR: [5.65, 9.75, 2.58] as const, // garage door x span and top
};

/** Above this capsule-centre height you are upstairs. */
export const UPSTAIRS_Y = 2.7;

/** A box as [centre x, y, z, half x, y, z]. */
export type Box = [number, number, number, number, number, number];
export const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box => [
  (x0 + x1) / 2,
  (y0 + y1) / 2,
  (z0 + z1) / 2,
  Math.abs(x1 - x0) / 2,
  Math.abs(y1 - y0) / 2,
  Math.abs(z1 - z0) / 2,
];

type Gap = [number, number, number]; // from, to along the wall, top of the gap

/** A wall along x at z (or along z at x) from a0 to a1, with gaps for doors (open from y0 up to `top`). */
function wall(axis: "x" | "z", at: number, a0: number, a1: number, y0: number, y1: number, gaps: Gap[], t: number): Box[] {
  const out: Box[] = [];
  const mk = (s0: number, s1: number, b: number, tp: number) =>
    out.push(axis === "x" ? box(s0, s1, b, tp, at - t / 2, at + t / 2) : box(at - t / 2, at + t / 2, b, tp, s0, s1));
  let s = a0;
  for (const [g0, g1, top] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (g0 - s > 0.01) mk(s, g0, y0, y1);
    if (y1 - top > 0.01) mk(g0, g1, top, y1);
    s = g1;
  }
  if (a1 - s > 0.01) mk(s, a1, y0, y1);
  return out;
}

const { X0, X1, Z0, Z1, GX1, GZ0, F1, C1, F2, C2, GTOP, STAIR_X, STAIR_Z, DOOR_FRONT, GDOOR } = H;
const TE = 0.24;
const TI = 0.12;
const D = 2.4 + F1; // door head

/** Ground floor and garage: walls, floor, furniture. */
export const GROUND: Box[] = [
  box(X0, X1, 0, F1, Z0, Z1),
  ...wall("x", Z1, X0 - 0.12, X1 + 0.12, 0, F2, [[DOOR_FRONT[0], DOOR_FRONT[1], D]], TE),
  ...wall("x", Z0, X0 - 0.12, X1 + 0.12, 0, F2, [[-4.6, -3.4, D]], TE),
  ...wall("z", X0, Z0, Z1, 0, F2, [], TE),
  ...wall("z", X1, Z0, Z1, 0, F2, [[-6.5, -5.5, F1 + 2.2]], TE),
  ...wall("z", -2, -4.6, Z1, F1, C1, [[1.95, 2.95, F1 + 2.2]], TI),
  ...wall("x", -2, -2, X1, F1, C1, [], TI),
  // Garage
  box(X1, GX1, 0, 0.13, GZ0, Z1),
  ...wall("x", Z1, X1 + 0.12, GX1 + 0.12, 0, GTOP, [[GDOOR[0], GDOOR[1], GDOOR[2]]], TE),
  ...wall("x", GZ0, X1 + 0.12, GX1 + 0.12, 0, GTOP, [], TE),
  ...wall("z", GX1, GZ0, Z1, 0, GTOP, [], TE),
  // Porch, its posts, and the back step
  box(-5.6, -2.4, 0, F1, Z1, Z1 + 1.8),
  box(-5.68, -5.52, 0, 2.9, Z1 + 1.75, Z1 + 1.91),
  box(-2.48, -2.32, 0, 2.9, Z1 + 1.75, Z1 + 1.91),
  box(-4.9, -3.1, 0, F1, Z0 - 1, Z0),
  // Living room: sofa, coffee table, armchair, TV cabinet, dining table
  box(-10.37, -7.63, F1, F1 + 0.8, -1.37, -0.43),
  box(-9.6, -8.4, F1, F1 + 0.4, 0.55, 1.15),
  box(-11.6, -10.8, F1, F1 + 0.9, 0.5, 1.3),
  box(-10.1, -7.9, F1, F1 + 0.75, 2.38, 2.88),
  box(-9.6, -8.4, F1, F1 + 0.8, -6.2, -5.0),
  // Kitchen: counter run with the stove, island, fridge
  box(-1.92, X1 - 0.12, F1, F1 + 0.92, Z0 + 0.12, Z0 + 0.78),
  box(-0.5, 1.9, F1, F1 + 0.94, -5.9, -4.8),
  box(3.1, X1 - 0.12, F1, F1 + 2, -4.2, -3.4),
  // Office: desk, shelves
  box(-0.1, 2.1, F1, F1 + 0.78, -1.88, -1.05),
  box(3.3, X1 - 0.12, F1, F1 + 1.9, -0.2, 1.0),
  // Garage: workbench, shelves, tool chest
  box(6.3, 8.1, 0.13, 1.0, GZ0 + 0.12, GZ0 + 0.8),
  box(10.5, GX1 - 0.12, 0.13, 2.0, -5.9, -4.9),
  box(10.5, GX1 - 0.12, 0.13, 2.0, 0.9, 1.9),
  box(8.95, 9.65, 0.13, 0.8, GZ0 + 0.12, GZ0 + 0.6),
  // Back yard: table set and fire pit
  box(-7.9, -6.1, 0.13, 0.9, -10.8, -10.0),
  box(-4.1, -2.7, 0.13, 0.45, -11.7, -10.3),
];

/** The stairs: one ramp over the steps (a capsule can't climb 15 cm risers) and solid blocks below it. */
export const STAIR_RUN = STAIR_Z[0] - STAIR_Z[1];
export const STAIR_ANGLE = Math.atan2(F2 - F1, STAIR_RUN);
export const STAIR_BLOCKS: Box[] = (() => {
  const out: Box[] = [];
  const slope = (F2 - F1) / STAIR_RUN;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const za = STAIR_Z[0] - (STAIR_RUN * i) / n; // front of the segment (lowest ramp)
    const zb = STAIR_Z[0] - (STAIR_RUN * (i + 1)) / n;
    const top = F1 + (STAIR_Z[0] - za) * slope - 0.15;
    if (top - F1 > 0.1) out.push(box(STAIR_X[0], STAIR_X[1], F1, top, zb, za));
  }
  return out;
})();

/** The upper floor: slab (with the hole over the stairs), walls, railing, furniture. */
export const UPPER: Box[] = [
  box(X0, STAIR_X[0], C1, F2, Z0, Z1),
  box(STAIR_X[1], X1, C1, F2, Z0, Z1),
  box(STAIR_X[0], STAIR_X[1], C1, F2, Z0, STAIR_Z[1]),
  box(STAIR_X[0], STAIR_X[1], C1, F2, STAIR_Z[0], Z1),
  ...wall("x", Z1, X0 - 0.12, X1 + 0.12, F2, C2, [], TE),
  ...wall("x", Z0, X0 - 0.12, X1 + 0.12, F2, C2, [], TE),
  ...wall("z", X0, Z0, Z1, F2, C2, [], TE),
  ...wall("z", X1, Z0, Z1, F2, C2, [], TE),
  ...wall("z", -6, Z0, Z1, F2, C2, [[-1, 0, F2 + 2.2]], TI),
  ...wall("x", -4, X0, -6, F2, C2, [[-9.5, -8.5, F2 + 2.2]], TI),
  ...wall("z", -2, Z0, Z1, F2, C2, [[-6.5, -5.5, F2 + 2.2], [1.95, 2.95, F2 + 2.2]], TI),
  ...wall("x", -3, -2, X1, F2, C2, [], TI),
  // Railing round the stair opening
  box(STAIR_X[0] - 0.04, STAIR_X[0] + 0.04, F2, F2 + 1, STAIR_Z[1], STAIR_Z[0]),
  box(STAIR_X[0], STAIR_X[1], F2, F2 + 1, STAIR_Z[0] - 0.04, STAIR_Z[0] + 0.04),
  // Bedroom: bed, dresser; guest room bed; bathroom tub, vanity, toilet
  box(X0 + 0.12, -9.68, F2, F2 + 0.6, -1.35, 0.55),
  box(-6.95, -6.06, F2, F2 + 1.1, 1.1, 2.4),
  box(1.66, X1 - 0.12, F2, F2 + 0.6, -0.75, 0.75),
  box(-1.88, -0.15, F2, F2 + 0.55, Z0 + 0.12, Z0 + 0.9),
  box(2.4, X1 - 0.12, F2, F2 + 0.9, -6.2, -4.6),
  box(3.05, X1 - 0.12, F2, F2 + 0.85, -7.65, -7.15),
  // Closet: the hanging rail and shelves, the drawers
  box(X0 + 0.12, -6.06, F2, F2 + 2.4, Z0 + 0.12, Z0 + 0.62),
  box(X0 + 0.12, X0 + 0.7, F2, F2 + 1.0, Z0 + 0.7, -4.26),
];

/** Where you can sit in the house and its yard: [name, x, floor, z, the way you face, height over a chair's]. From blender/house.py. */
export const SEATS: [string, number, number, number, number, number?][] = [
  ["sofa:0", -9.55, F1, -0.9, 0],
  ["sofa:1", -8.45, F1, -0.9, 0],
  ["armchair", -11.02, F1, 0.9, Math.PI / 2],
  ...[0, 1, 2, 3].map((i): [string, number, number, number, number] => {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    return [`dining:${i}`, -9 + Math.sin(a) * 0.78, F1, -5.6 + Math.cos(a) * 0.78, a + Math.PI];
  }),
  ["bed", -10.5, F2, 0.3, 0, 0.1],
  ["bed-end", -9.2, F2, -0.4, Math.PI / 2],
  ["closet", -8.6, F2, -6, 0],
  ["guest-bed", 1.95, F2, 0, -Math.PI / 2, 0.1],
  ["guest-chair", -1.1, F2, -2.2, Math.PI * 0.8],
];

/** Garage door, closed. */
export const GARAGE_DOOR: Box = box(GDOOR[0], GDOOR[1], 0.13, GDOOR[2], Z1 - 0.12, Z1 - 0.04);

/** Inside the main block (with a little margin), and inside the garage. */
export const inHouse = (x: number, z: number, m = 0.15) => x > X0 - m && x < X1 + m && z > Z0 - m && z < Z1 + m;
export const inGarage = (x: number, z: number, m = 0.15) => x > X1 - m && x < GX1 + m && z > GZ0 - m && z < Z1 + m;

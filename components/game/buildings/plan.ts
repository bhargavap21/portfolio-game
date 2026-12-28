import { hash2, mulberry32 } from "@/lib/rng";
import type { Placement, PropName } from "../Props";
import kit from "../citykit.json";
import { KINDS, type Box, type KindName, type Pane, type Poly, type Words } from "./facades";

/**
 * A building, designed from a seed: which parts of the kit go where, its shops, and what is bolted to its
 * walls. Pure data, and nothing here knows about the street grid: give it a footprint, a height and which
 * of its faces look onto a street, and it works on any lot. Buildings.tsx draws plans, ShopRooms.tsx
 * furnishes their shops.
 */

export type PartName = keyof typeof kit;
/** 0: +x, 1: -x, 2: +z, 3: -z. */
export type Face = 0 | 1 | 2 | 3;
export const NORMALS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Lots, shops and the kit's own parts sit on a 3 m bay and a 3 m storey, over a taller ground floor. The kinds in facades.ts have bays and storeys of their own. */
export const BAY = 3;
export const STOREY = 3;
export const GROUND = 4.2;
/** Height of a shop's front and depth of its room. */
export const FRONT_H = 3.95;
export const ROOM_D = 7.5;
/** The pavement the ground floor stands on. */
export const BASE_Y = 0.11;

/** The first five are put together from the kit (blender/city_kit.py); the rest are built in facades.ts. */
export type Style = "apartment" | "loft" | "modern" | "deco" | "glass" | KindName;
export type WallKind = "redbrick" | "tanbrick" | "greybrick" | "stone" | "plaster" | "darkbrick" | "mixedbrick" | "paintedbrick" | "concrete" | "siding" | "boards" | "metal" | "tile" | "clay" | "slate";

/** A part standing on a wall: `u` along the face from its middle (right as you look at it), `y` its foot. */
export type Fitting = { part: PartName; face: Face; tier: number; u: number; y: number };
/** A hole in the wall, with glass in it unless it is a door or a shop. */
export type Hole = { face: Face; tier: number; u0: number; u1: number; y0: number; y1: number; arch?: number; glass?: { depth: number; kind: number; floor: number }; open?: boolean };
export type Tier = { w: number; d: number; y0: number; h: number; floors: number };

/** A shop's place: what it is and whose is decided for the whole map at once (stores.ts). */
export type ShopUnit = {
  id: string;
  /** Width of the front, 6 or 9 m. */
  size: 6 | 9;
  /** Middle of the front, on the wall face, in world coordinates; `rot` turns +z to face the street. */
  x: number;
  z: number;
  rot: number;
  seed: number;
  /** The unit's own place on its building, for cutting the wall. */
  face: Face;
  u: number;
};

export type Lot = { x: number; z: number; w: number; d: number; h: number; streets: Face[]; seed: number; /** What kind of building; left out, its height decides. */ style?: Style };
export type Plan = {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  seed: number;
  style: Style;
  wall: WallKind;
  tint: string;
  base: { wall: WallKind; tint: string };
  frame: string;
  trim: string;
  door: string;
  tiers: Tier[];
  fittings: Fitting[];
  holes: Hole[];
  shops: ShopUnit[];
  /** Roof clutter, in world coordinates. */
  roof: { part: PartName; x: number; y: number; z: number; rot: number; poster?: number }[];
  props: Partial<Record<PropName, Placement[]>>;
  streets: Face[];
  /** Height of an upstairs storey, and of the wall standing above the roof. */
  storey: number;
  parapet: number;
  /** A flat roof to stand things on, and how high it is if not at the top of the walls. */
  flat: boolean;
  roofY?: number;
  /** A pitched roof's rise and which way its ridge runs, for the plain shape seen from across the water. */
  pitch?: { rise: number; alongX: boolean; hip: boolean };
  roofSkin?: { wall: WallKind; tint: string };
  /** Upstairs has no walls or core of its own (a car park): `boxes` are all there is. */
  bare?: boolean;
  /** Windows that don't line up from floor to floor: the wall is cut a storey at a time. */
  staggered?: boolean;
  boxes: Box[];
  polys: Poly[];
  panes: Pane[];
  words: Words[];
};

/** The hole each part needs, how far back its glass sits, and which frame the glass shader paints from afar. */
const OPENINGS: Partial<Record<PartName, { x: number; y0: number; y1: number; depth: number; kind: number; arch?: number; blind?: boolean }>> = {
  AptWin: { x: 0.9, y0: 0.5, y1: 2.1, depth: 0.1, kind: 0 },
  AptPair: { x: 1.13, y0: 0.5, y1: 2.1, depth: 0.1, kind: 2 },
  AptSmall: { x: 0.4, y0: 0.5, y1: 2.1, depth: 0.1, kind: 2 },
  LoftWin: { x: 1.06, y0: 0.66, y1: 2.28, depth: 0.17, kind: 3 },
  LoftArch: { x: 1.04, y0: 0.55, y1: 2.1, depth: 0.16, kind: 3, arch: 0.21 },
  LoftSmall: { x: 0.42, y0: 1.03, y1: 2.28, depth: 0.17, kind: 4 },
  ModWin: { x: 1.15, y0: 0.55, y1: 2.65, depth: 0.18, kind: 5 },
  Balcony: { x: 1.15, y0: 0.1, y1: 2.55, depth: 0.2, kind: 6 },
  Curtain: { x: 1.5, y0: 0, y1: 3, depth: 0.045, kind: 7 },
  Casement: { x: 0.85, y0: 0.85, y1: 2.8, depth: 0.2, kind: 8 },
};

/** Each door's opening: half its width, and its height. */
const DOORWAYS: Partial<Record<PartName, [number, number]>> = { AptDoor: [0.52, 2.46], LoftDoor: [0.79, 2.22], Garage: [1.54, 2.63] };
/** The windows each style has at pavement level. */
const STREET_WIN: Record<Style, PartName> = {
  apartment: "AptWin", loft: "LoftWin", modern: "ModWin", deco: "Casement", glass: "Curtain", bayfront: "AptWin", brutal: "ModWin", ribbon: "ModWin", siding: "AptWin",
  gable: "LoftWin", mission: "LoftArch", civic: "Casement", carpark: "ModWin", shed: "LoftWin", grid: "ModWin", cinema: "Casement", hotel: "Casement",
};

/** Whole metres of the bay grid, 9 to 15: what a lot's building measures once it is on the grid. */
export const snap = (v: number) => Math.min(15, Math.max(9, Math.round(v / BAY) * BAY));

type Look = { wall: WallKind; tint: string; frame: string; trim: string };
const LOOKS: Record<Exclude<Style, KindName>, Look[]> = {
  apartment: [
    { wall: "redbrick", tint: "#ffffff", frame: "#efe9da", trim: "#cfc4ad" },
    { wall: "redbrick", tint: "#c9a9a0", frame: "#2f3a35", trim: "#8d8375" },
    { wall: "tanbrick", tint: "#fff3e2", frame: "#3b2f28", trim: "#d9c9a8" },
    { wall: "plaster", tint: "#a0644c", frame: "#4a2f27", trim: "#8d5a47" },
    { wall: "plaster", tint: "#c9b28c", frame: "#5e6f66", trim: "#e6d9bd" },
    { wall: "plaster", tint: "#7f93a0", frame: "#e9e6dc", trim: "#dfdccf" },
    { wall: "greybrick", tint: "#ffffff", frame: "#23282c", trim: "#b9b3a6" },
    { wall: "mixedbrick", tint: "#ffffff", frame: "#efe9da", trim: "#cdbfa4" },
    { wall: "paintedbrick", tint: "#8a9a86", frame: "#f1ece0", trim: "#e2dccb" },
    { wall: "darkbrick", tint: "#e4d8cc", frame: "#e6dfd0", trim: "#c9bda6" },
  ],
  loft: [
    { wall: "redbrick", tint: "#f2ddd2", frame: "#2a2f33", trim: "#a39a8c" },
    { wall: "tanbrick", tint: "#e9d9c4", frame: "#33483f", trim: "#a89c86" },
    { wall: "redbrick", tint: "#9d8078", frame: "#6f7a80", trim: "#7f786e" },
    { wall: "greybrick", tint: "#d9cdbf", frame: "#4d2f28", trim: "#9c958a" },
    { wall: "paintedbrick", tint: "#f0ebe0", frame: "#1f2224", trim: "#c9c3b6" },
    { wall: "darkbrick", tint: "#cfc4b8", frame: "#8a3a2a", trim: "#8d8578" },
  ],
  modern: [
    { wall: "plaster", tint: "#ece8de", frame: "#2b2e31", trim: "#c9c6be" },
    { wall: "greybrick", tint: "#8f8a86", frame: "#1c1e20", trim: "#77746f" },
    { wall: "plaster", tint: "#6d6a66", frame: "#1d1f21", trim: "#8c8a85" },
    { wall: "plaster", tint: "#d8a679", frame: "#36322e", trim: "#d9d3c5" },
    { wall: "tile", tint: "#7d8b86", frame: "#e6e4dc", trim: "#dcdad0" },
    { wall: "mixedbrick", tint: "#f2e2d4", frame: "#2a2c2e", trim: "#d9d3c5" },
  ],
  deco: [
    { wall: "stone", tint: "#f3eada", frame: "#2f3b38", trim: "#ddd2ba" },
    { wall: "plaster", tint: "#d9cdb4", frame: "#2d3336", trim: "#eadfc6" },
    { wall: "tanbrick", tint: "#f6e6cd", frame: "#30403c", trim: "#dccfae" },
  ],
  glass: [
    { wall: "plaster", tint: "#8f969b", frame: "#8d949a", trim: "#8a9095" },
    { wall: "plaster", tint: "#55595c", frame: "#2a2d30", trim: "#54585b" },
    { wall: "plaster", tint: "#b5aea2", frame: "#6e5f4b", trim: "#a39a8b" },
  ],
};
const DOORS = ["#5b1f1c", "#1f3d33", "#22304a", "#2a2623", "#6b4a26"];

/** Which look went where so far, so the next building in the same style takes the one last seen furthest away. */
const worn = new Map<Look, { x: number; z: number }[]>();
function farthest<T extends Look>(looks: readonly T[], x: number, z: number, r: () => number): T {
  const gap = (l: Look) => Math.min(400, ...(worn.get(l) ?? []).map((p) => Math.hypot(p.x - x, p.z - z))) * (0.9 + 0.2 * r());
  const best = looks.map((l) => ({ l, d: gap(l) })).sort((a, b) => b.d - a.d)[0].l;
  worn.set(best, [...(worn.get(best) ?? []), { x, z }]);
  return best;
}

const cache = new Map<string, Plan>();

export function planBuilding(lot: Lot): Plan {
  const key = [lot.x, lot.z, lot.w, lot.d, lot.h, lot.seed, lot.streets.join(""), lot.style ?? ""].join("|");
  const hit = cache.get(key);
  if (hit) return hit;
  const plan = design(lot);
  cache.set(key, plan);
  return plan;
}

function design(lot: Lot): Plan {
  const r = mulberry32(lot.seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const { x, z } = lot;
  const w = snap(lot.w);
  const d = snap(lot.d);
  const roll = r();
  let floors = Math.max(1, Math.round((lot.h - GROUND - 0.8) / STOREY));
  const style: Style = lot.style ? lot.style :
    floors >= 10 ? (roll < 0.45 ? "glass" : roll < 0.85 ? "deco" : "modern")
    : floors >= 6 ? (roll < 0.3 ? "apartment" : roll < 0.5 ? "loft" : roll < 0.72 ? "modern" : roll < 0.9 ? "deco" : "glass")
    : roll < 0.45 ? "apartment" : roll < 0.75 ? "loft" : roll < 0.93 ? "modern" : "deco";
  const kind = style in KINDS ? KINDS[style as KindName] : null;
  const skin = kind ? farthest(kind.skins, x, z, r) : null;
  const look = skin ?? farthest(LOOKS[style as Exclude<Style, KindName>], x, z, r);
  const storey = kind ? pick(kind.storey) : STOREY;
  if (kind) floors = Math.min(kind.floors[1], Math.max(kind.floors[0], Math.round((lot.h - GROUND - 0.8) / storey)));
  const base = kind?.base ? kind.base : style === "deco" || (style === "apartment" && r() < 0.35) ? { wall: "stone" as const, tint: style === "deco" ? "#e9dfcc" : look.trim } : { wall: look.wall, tint: look.tint };

  // Tall buildings step back, the way a city's zoning makes them.
  const tiers: Tier[] = [];
  let left = floors;
  let tw = w;
  let td = d;
  let y = GROUND;
  const steps = style === "deco" && floors >= 6 ? 2 : style === "hotel" && floors >= 7 ? 1 : style === "ribbon" ? 0 : style !== "loft" && floors >= 9 ? 1 : 0;
  for (let s = 0; s <= steps && left > 0; s++) {
    const n = s === steps ? left : Math.max(2, Math.round(left * (s ? 0.55 : 0.6)));
    tiers.push({ w: tw, d: td, y0: y, h: n * storey, floors: n });
    y += n * storey;
    left -= n;
    if (tw > 9) tw -= BAY;
    if (td > 9) td -= BAY;
    if (tw === tiers[s].w && td === tiers[s].d) {
      tiers[s].floors += left;
      tiers[s].h += left * storey;
      y += left * storey;
      left = 0;
    }
  }
  const h = y;

  const plan: Plan = {
    x, z, w, d, h, seed: lot.seed, style, wall: look.wall, tint: look.tint, base, frame: look.frame, trim: look.trim, door: pick(DOORS),
    tiers, fittings: [], holes: [], shops: [], roof: [], props: {},
    streets: lot.streets, storey, parapet: kind ? kind.parapet : style === "apartment" ? 0.7 : 0.9, flat: kind ? kind.flat : true, roofSkin: skin?.roof, staggered: style === "grid", boxes: [], polys: [], panes: [], words: [],
  };
  const len = (f: Face, t: Tier | null = null) => (f < 2 ? (t?.d ?? d) : (t?.w ?? w));
  const put = (k: PropName, p: Placement) => (plan.props[k] ??= []).push(p);
  /** A point on a ground-level wall, `out` metres off it, in world coordinates. */
  const at = (f: Face, u: number, py: number, out = 0, t: Tier | null = null) => {
    const [nx, nz] = NORMALS[f];
    const half = f < 2 ? (t?.w ?? w) / 2 : (t?.d ?? d) / 2;
    return { x: x + nx * (half + out) + nz * u, z: z + nz * (half + out) - nx * u, rot: Math.atan2(nx, nz), y: py };
  };
  const open = (part: PartName, f: Face, tier: number, u: number, foot: number) => {
    plan.fittings.push({ part, face: f, tier, u, y: foot });
    const o = OPENINGS[part];
    if (!o) return;
    // The pair is two windows with wall between them.
    for (const [a, b] of part === "AptPair" ? [[-o.x, -0.3], [0.3, o.x]] : [[-o.x, o.x]])
      plan.holes.push({ face: f, tier, u0: u + a, u1: u + b, y0: foot + o.y0, y1: foot + o.y1, arch: o.arch, glass: { depth: o.depth, kind: o.kind, floor: foot } });
  };

  // ---------- ground floor ----------
  const streets = lot.streets;
  const main = streets.length ? pick(streets) : null;
  const taken: Record<number, boolean[]> = {};
  for (const f of [0, 1, 2, 3] as Face[]) taken[f] = Array(len(f) / BAY).fill(false);
  const claim = (f: Face, from: number, n: number) => {
    for (let i = from; i < from + n; i++) taken[f][i] = true;
  };
  const uOf = (f: Face, from: number, n: number) => -len(f) / 2 + (from + n / 2) * BAY;
  const addShop = (f: Face, from: number, size: 6 | 9) => {
    const u = uOf(f, from, size / BAY);
    const p = at(f, u, 0);
    claim(f, from, size / BAY);
    plan.holes.push({ face: f, tier: -1, u0: u - size / 2, u1: u + size / 2, y0: 0, y1: FRONT_H, open: true });
    plan.shops.push({ id: `${Math.round(p.x * 10)},${Math.round(p.z * 10)}`, size, x: p.x, z: p.z, rot: p.rot, seed: Math.floor(r() * 1e9), face: f, u });
  };
  // A bank or a library has its ground floor to itself.
  if (main !== null && style !== "civic" && r() < 0.92) {
    const L = len(main);
    const flip = r() < 0.5;
    const runs: (6 | 9 | 3)[] = L === 9 ? (r() < 0.75 ? [9] : [6, 3]) : L === 12 ? (r() < 0.6 ? [9, 3] : [6, 6]) : r() < 0.6 ? [9, 6] : [6, 3, 6];
    if (flip) runs.reverse();
    let b = 0;
    for (const n of runs) {
      if (n !== 3) addShop(main, b, n);
      b += n / BAY;
    }
    // Round the corner, behind the front shops' rooms, where the building is deep enough for another.
    const side = streets.find((f) => f !== main);
    if (side !== undefined && len(side) === 15 && r() < 0.8) {
      const [nx, nz] = NORMALS[main];
      // Is the main front at the high-u end of the side face?
      const [sx, sz] = NORMALS[side];
      const high = nx * sz - nz * sx > 0;
      addShop(side, high ? 0 : 3, 6);
    }
  }
  const depthOf = (f: Face, bay: number) => {
    // Bays of this face that a shop's room runs behind: no window there, or you would see into its back wall.
    const u = uOf(f, bay, 1);
    const p = at(f, u, 0, -0.5);
    return plan.shops.some((s) => {
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      const lx = dx * Math.cos(s.rot) - dz * Math.sin(s.rot);
      const lz = dx * Math.sin(s.rot) + dz * Math.cos(s.rot);
      return Math.abs(lx) < s.size / 2 && lz < 0 && lz > -ROOM_D - BAY / 2;
    });
  };
  let entrance = false;
  for (const f of [0, 1, 2, 3] as Face[]) {
    const onStreet = streets.includes(f);
    const n = taken[f].length;
    // One front door, on a street, and a goods door round the back.
    if (onStreet && !entrance) {
      const free = taken[f].map((t, i) => (!t && !depthOf(f, i) ? i : -1)).filter((i) => i >= 0);
      if (free.length) {
        const i = free[Math.floor(r() * free.length)];
        const u = uOf(f, i, 1);
        const loft = !["apartment", "deco", "bayfront", "siding", "gable", "mission", "hotel"].includes(style);
        if (loft) plan.fittings.push({ part: "LoftDoor", face: f, tier: -1, u, y: 0.02 });
        else {
          plan.fittings.push({ part: "Stoop", face: f, tier: -1, u, y: 0 }, { part: "AptDoor", face: f, tier: -1, u, y: 0.51 });
        }
        put("WallLamp", at(f, u + 1.25, 2.3, 0.01));
        claim(f, i, 1);
        entrance = true;
      }
    }
    if (!onStreet) {
      const pair = taken[f].findIndex((t, i) => !t && i + 1 < n && !taken[f][i + 1] && !depthOf(f, i) && !depthOf(f, i + 1));
      if (pair >= 0 && r() < 0.6) {
        const u = uOf(f, pair, 2);
        plan.fittings.push({ part: "Garage", face: f, tier: -1, u, y: 0 });
        if (r() < 0.6) put("SecurityCam", at(f, u + 2.4, 3.2, 0.01));
        claim(f, pair, 2);
      } else if (r() < 0.6) {
        const i = taken[f].findIndex((t, k) => !t && !depthOf(f, k));
        if (i >= 0) {
          put(r() < 0.5 ? "RollerDoor" : "RollerDoorGraffiti", at(f, uOf(f, i, 1), 0.1, 0.01));
          claim(f, i, 1);
        }
      }
      if (r() < 0.6) {
        const t = (r() - 0.5) * (len(f) - 3);
        put("TrashBag", at(f, t, BASE_Y, 0.3));
        put("TrashBag", at(f, t + 0.55, BASE_Y, 0.35));
        if (r() < 0.6) put(pick<PropName>(["Cardboard", "Crate", "Barrel", "Tyre"]), at(f, t - 0.7, BASE_Y, 0.45));
      }
    }
    for (let i = 0; i < n; i++) {
      if (taken[f][i] || depthOf(f, i)) continue;
      if (!onStreet && r() < 0.45) continue;
      if (style === "carpark") continue;
      const part = STREET_WIN[style];
      open(part, f, -1, uOf(f, i, 1), style === "glass" ? 0.6 : 0.95);
    }
  }

  // The doors stand back in the wall, so the wall has to be open in front of them.
  for (const f of plan.fittings) {
    const o = f.tier === -1 && DOORWAYS[f.part];
    if (o) plan.holes.push({ face: f.face, tier: -1, u0: f.u - o[0], u1: f.u + o[0], y0: f.y, y1: f.y + o[1] });
  }

  // ---------- upstairs ----------
  const corner = r() < 0.5;
  const aptMain: PartName = pick(["AptWin", "AptPair", "AptWin"]);
  const loftMain: PartName = r() < 0.6 ? "LoftArch" : "LoftWin";
  const balconies = Math.floor(r() * 3);
  const escapeFace = style === "apartment" || style === "loft" ? ([0, 1, 2, 3] as Face[]).find((f) => !streets.includes(f) && r() < 0.6) : undefined;
  kind?.build({ p: plan, r, streets: streets.length ? streets : [2], main: main ?? 2, skin: skin! });
  if (!kind) tiers.forEach((t, ti) => {
    for (const f of [0, 1, 2, 3] as Face[]) {
      const n = len(f, t) / BAY;
      const onStreet = streets.includes(f);
      // On the alley side some bays are blank wall all the way up.
      const blank = Array.from({ length: n }, () => !onStreet && style !== "glass" && r() < 0.3);
      for (let i = 0; i < n; i++) {
        if (blank[i]) continue;
        const u = -len(f, t) / 2 + (i + 0.5) * BAY;
        const edge = i === 0 || i === n - 1;
        for (let k = 0; k < t.floors; k++) {
          const foot = t.y0 + k * STOREY;
          let part: PartName;
          if (style === "apartment") part = !onStreet ? "AptSmall" : edge === corner ? aptMain : aptMain === "AptPair" ? "AptWin" : "AptPair";
          else if (style === "loft") part = !onStreet && i % 2 ? "LoftSmall" : loftMain;
          else if (style === "deco") part = "Casement";
          else if (style === "glass") part = "Curtain";
          else part = onStreet && (i + balconies) % 3 === 0 && k > 0 ? "Balcony" : "ModWin";
          open(part, f, ti, u, foot);
          // An air conditioner under the odd window.
          if (ti === 0 && k < 6 && (style === "apartment" || style === "loft") && r() < (onStreet ? 0.07 : 0.2)) put(r() < 0.6 ? "ACUnit" : "ACUnitRust", at(f, u + (r() < 0.5 ? -0.3 : 0.3), foot - 0.52, 0.01, t));
        }
      }
      if (f === escapeFace && ti === 0 && t.floors >= 4 && n >= 3) put("FireEscape", at(f, 0, GROUND - 0.1, 0.01, t));
    }
    // ---------- cornice ----------
    const crown = style === "apartment" ? "AptCrown" : style === "loft" ? "LoftCrown" : null;
    if (crown && ti === tiers.length - 1) {
      const top = t.y0 + t.h + (style === "loft" ? 0.55 : 0.1);
      for (const f of [0, 1, 2, 3] as Face[]) {
        const n = len(f, t) / BAY;
        for (let i = 1; i < n - 1; i++) plan.fittings.push({ part: crown, face: f, tier: ti, u: -len(f, t) / 2 + (i + 0.5) * BAY, y: top });
        // The corner piece stands at the left end of each face and turns the corner.
        plan.fittings.push({ part: `${crown}Corner` as PartName, face: f, tier: ti, u: -len(f, t) / 2, y: top });
      }
    }
  });

  // ---------- roof ----------
  const top = tiers[tiers.length - 1];
  const ry = plan.roofY ?? top.y0 + top.h + 0.05;
  if (!plan.flat) return plan;
  const spot = (part: PartName, fx: number, fz: number, rot: number, poster?: number) => plan.roof.push({ part, x: x + fx * (top.w / 2 - 2.4), y: ry, z: z + fz * (top.d / 2 - 2.4), rot, poster });
  const q = () => (Math.floor(r() * 4) * Math.PI) / 2;
  if (!plan.roofY || style === "brutal") spot("StairHead", -0.7, -0.6, q());
  if (style === "carpark") return plan;
  if ((style === "apartment" || style === "loft" || style === "deco") && floors >= 3 && r() < 0.6) spot("WaterTank", 0.7, 0.55, q());
  else spot("AirHandler", 0.6, 0.6, q());
  if (top.w * top.d > 100) spot("AirHandler", 0.7, -0.7, q());
  spot("Vents", -0.3, 0.7, q());
  if (r() < 0.6) spot("Aerial", -0.9, 0.2, q());
  // A billboard over a low building's street front.
  if (main !== null && !plan.words.length && !plan.roofY && floors <= 5 && r() < 0.3) {
    const [nx, nz] = NORMALS[main];
    plan.roof.push({ part: "Billboard", x: x + nx * (top.w / 2 - 1), y: ry, z: z + nz * (top.d / 2 - 1), rot: Math.atan2(nx, nz), poster: Math.floor(r() * 4) });
  }
  // Setbacks get plant on the terrace.
  for (let i = 0; i + 1 < tiers.length; i++) if (r() < 0.5) plan.roof.push({ part: "Vents", x: x + tiers[i].w / 2 - 1.2, y: tiers[i + 1].y0, z: z + 0.5, rot: Math.PI / 2 });
  return plan;
}

export type Solid = { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number };

/** The building's solid parts in its own frame: everything but its shops' rooms. Colliders and the dark core use it. */
export function solids(p: Plan): Solid[] {
  const out: Solid[] = p.tiers.map((t) => ({ x0: -t.w / 2, x1: t.w / 2, z0: -t.d / 2, z1: t.d / 2, y0: t.y0 - (t === p.tiers[0] ? 0.5 : 0), y1: t.y0 + t.h + 0.9 }));
  const rooms = p.shops.map((s) => {
    const [nx, nz] = NORMALS[s.face];
    // A little bigger than the room itself, so its walls never fight these for the same pixels.
    const deep = ROOM_D + 0.06;
    const cx = s.x - p.x - (nx * deep) / 2;
    const cz = s.z - p.z - (nz * deep) / 2;
    const hx = nx ? deep / 2 : s.size / 2 - 0.05;
    const hz = nz ? deep / 2 : s.size / 2 - 0.05;
    return { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz };
  });
  const cuts = (lo: number, hi: number, at: number[]) => [...new Set([lo, hi, ...at.filter((v) => v > lo + 0.01 && v < hi - 0.01)].map((v) => +v.toFixed(3)))].sort((a, b) => a - b);
  const xs = cuts(-p.w / 2, p.w / 2, rooms.flatMap((r) => [r.x0, r.x1]));
  const zs = cuts(-p.d / 2, p.d / 2, rooms.flatMap((r) => [r.z0, r.z1]));
  for (let j = 0; j + 1 < zs.length; j++) {
    let run: Solid | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      const mz = (zs[j] + zs[j + 1]) / 2;
      const inRoom = rooms.some((r) => mx > r.x0 && mx < r.x1 && mz > r.z0 && mz < r.z1);
      if (inRoom) run = null;
      else if (run) run.x1 = xs[i + 1];
      else out.push((run = { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1], y0: 0, y1: GROUND - 0.5 }));
    }
  }
  return out;
}

export const seedAt = (x: number, z: number, seed: number) => hash2(Math.round(x * 10), Math.round(z * 10), seed);

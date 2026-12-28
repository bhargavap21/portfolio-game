import * as THREE from "three";
import type { Entry, Poi } from "@/lib/content";
import { FLOOR_Y as FLOOR, shellOf } from "./sites";
import { RoomKit, type MatKey } from "./roomKit";
import { blueprintTexture, boardTexture, chalkTexture, chipsTexture, flowTexture, gridTexture, heroTexture, statsTexture, whiteboardTexture } from "./signage";

/**
 * What is inside each landmark: surfaces, furniture, lamps and walls, one function per site. Rooms are
 * described in the site's own frame (entrance on +z, back wall on -z), through RoomKit.
 *
 * The light on floors, walls and ceilings is baked (blender/bake_rooms.py). Move furniture, lamps or walls
 * here and the old shadows stay behind until you bake again: see "Interiors" in the README.
 */
export type Surface = "wood" | "parquet" | "marble" | "concrete" | "plaster" | "slats" | "brick" | "weave" | "plywood";
/** A scanned surface, its colour (over 1 brightens a dark scan) and metres per tile. */
export type Finish = { kind: Surface; tint: string; gain?: number; tile: number; shine?: number };
export type Plane = { tex: THREE.Texture; w: number; h: number; pos: [number, number, number]; rot: number; frame?: boolean; glow?: number; paper?: boolean };
export type Room = {
  kit: RoomKit;
  floor: Finish;
  back: Finish;
  side: Finish;
  ceiling: string;
  walls: Plane[];
  /** The colour of the lamps. */
  lamp: string;
  /** Robot arms on the go: x, z, height above the floor, size. */
  arms: [number, number, number, number][];
  /** Keyboards on show: x, z, and whether this one is taken apart. */
  keyboards: [number, number, boolean][];
  ticker?: boolean;
};

const PLASTER = (tint: string): Finish => ({ kind: "plaster", tint, tile: 2.5 });
const SLATS = (tint = "#ffffff"): Finish => ({ kind: "slats", tint, tile: 1.5 });
const WOOD = (tint = "#ffffff"): Finish => ({ kind: "wood", tint, tile: 2.2 });
const CONCRETE = (gain: number, tint = "#ffffff"): Finish => ({ kind: "concrete", tint, gain, tile: 3 });
const SECTION: Record<string, string> = { experience: "Work", projects: "Project", leadership: "Leadership", education: "Education" };
const PI = Math.PI;

type Item = { tex: THREE.Texture; w: number; h: number; y?: number; frame?: boolean; glow?: number; paper?: boolean };

export function buildRoom(poi: Poi, entry: Entry): Room {
  const R = new RoomKit(shellOf(poi));
  const { X, zb, zf } = R;
  const c = poi.color;
  const ex = entry.exhibit ?? {};
  const walls: Plane[] = [];
  const room: Room = { kit: R, floor: WOOD(), back: PLASTER("#e9e5dc"), side: PLASTER("#e9e5dc"), ceiling: "#d9d6cf", walls, lamp: "#ffe2bd", arms: [], keyboards: [] };

  // ---------- walls ----------
  const section = poi.ref.split(":")[0];
  const bullets: Item[] = entry.bullets.map((b, i) => ({ tex: boardTexture(i + 1, b, c), w: 2.2, h: (2.2 * 704) / 1024, frame: true, glow: 0.45, paper: true }));
  const flow = (w = 4.6): Item[] => (ex.flow ? [{ tex: flowTexture(ex.flow, c, ex.loop), w, h: (w * 640) / 2048, frame: true, glow: 0.45 }] : []);
  const stats = (w = 1.9): Item[] => (ex.stats ? [{ tex: statsTexture(ex.stats, c), w, h: w, frame: true, glow: 0.4 }] : []);
  const grid = (w = 4.4): Item[] => (ex.grid ? [{ tex: gridTexture(ex.grid, c), w, h: (w * 1152) / 2048, frame: true, glow: 0.5 }] : []);
  /** Hang items along a side wall between z0 (back) and z1 (front), evenly spaced, back to front. */
  const hang = (side: -1 | 1, items: Item[], z0 = zb + 0.7, z1 = zf - 0.9, y = 2.25) => {
    const used = items.reduce((s, i) => s + i.w, 0);
    const gap = (z1 - z0 - used) / Math.max(1, items.length);
    let z = z0 + gap / 2;
    for (const it of items) {
      walls.push({ tex: it.tex, w: it.w, h: it.h, pos: [side * X, it.y ?? y, z + it.w / 2], rot: side > 0 ? -PI / 2 : PI / 2, frame: it.frame, glow: it.glow, paper: it.paper });
      z += it.w + gap;
    }
  };
  const onBack = (it: Item, x: number, y: number) => walls.push({ tex: it.tex, w: it.w, h: it.h, pos: [x, y, zb], rot: 0, frame: it.frame, glow: it.glow, paper: it.paper });
  /** The site's name, role and dates; a project's stack under it. Returns the height of its lower edge. */
  const hero = (w: number, bottom: number, x = 0) => {
    const hh = (w * 768) / 2048;
    const chips = section === "projects" && entry.meta;
    const low = chips ? w / 8 + 0.06 : 0;
    onBack({ tex: heroTexture(entry, `${SECTION[section] ?? section} · ${poi.title}`, c, section !== "projects"), w, h: hh, frame: true, glow: 0.5 }, x, bottom + low + hh / 2);
    if (chips) onBack({ tex: chipsTexture("Built with", entry.meta!.split(" · "), c), w, h: w / 8, glow: 0.45 }, x, bottom + w / 16);
    // A thin line of light down each side.
    for (const s of [-1, 1]) R.box("accentGlow", x + s * (w / 2 + 0.16), bottom - 0.1, zb + 0.03, 0.025, hh + low, 0.02);
  };

  reception(R, shellOf(poi).desk);
  R.put("Clock", X - 1.1, zf - 0.02, PI, 3.4, 1.4);
  R.put("Extinguisher", -X + 0.35, zf - 0.4, PI);

  const site = SITES[poi.id] ?? SITES.mlh;
  site({ R, room, X, zb, zf, hero, hang, onBack, bullets, flow, stats, grid, entry, color: c });
  return room;
}

/** A counter with a slatted front, a stone top and someone's things on it. The name plate is a screen. */
function reception(R: RoomKit, [x, z]: [number, number]) {
  R.at(x, z, 0, () => {
    R.box("black", 0, 0, 0, 3.1, 0.09, 0.72);
    R.box("slats", 0, 0.09, 0, 3.2, 0.95, 0.82);
    R.box("stone", 0, 1.04, 0.04, 3.4, 0.05, 1.0, 0.012);
    R.box("stone", -1.67, 0, 0.04, 0.06, 1.06, 1.0, 0.012);
    R.box("stone", 1.67, 0, 0.04, 0.06, 1.06, 1.0, 0.012);
    R.box("accentGlow", 0, 0.06, 0.4, 3.1, 0.015, 0.015);
    R.box("black", 0, 0.27, 0.415, 1.5, 0.62, 0.03, 0.008);
    R.screen(0, 0.58, 0.434, 0, 1.4, 0.54, 4);
    R.solid(0, 0.04, 3.4, 1.15, 1.02);
    R.monitor(0.75, 1.09, -0.1, PI, 1);
    R.put("DeskKit", 0.75, -0.32, PI, 1.09, 0.8);
    R.put("PlantSmall", -1.35, 0.1, 0.5, 1.09, 1.3);
    R.put("Papers", -0.7, 0.12, 0.3, 1.09);
    R.put("Mug", 1.35, -0.1, 2, 1.09);
    R.put("TaskChair", 0.75, -1.1, 0.2);
  });
}

type Ctx = {
  R: RoomKit; room: Room; X: number; zb: number; zf: number; entry: Entry; color: string;
  hero: (w: number, bottom: number, x?: number) => void;
  hang: (side: -1 | 1, items: Item[], z0?: number, z1?: number, y?: number) => void;
  onBack: (it: Item, x: number, y: number) => void;
  bullets: Item[]; flow: (w?: number) => Item[]; stats: (w?: number) => Item[]; grid: (w?: number) => Item[];
};

const SITES: Record<string, (c: Ctx) => void> = {
  /** Workstream: a marketing team's office, its events wall, and a support desk's worth of screens. */
  workstream({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = { kind: "marble", tint: "#d8d2c6", tile: 3, shine: 1 };
    room.back = SLATS();
    room.side = PLASTER("#dfe3e6");
    hero(6.6, 1.95);
    hang(-1, [...grid(4.4), bullets[0], bullets[2], ...stats(1.7)]);
    hang(1, [...flow(4.6), bullets[1], bullets[3]]);
    for (const s of [-1, 1]) {
      R.rug(s * 4.9, -4.1, 4.4, 4.6, "rugDark");
      // Pods of two desks, back to back, so the screens face each other.
      for (const dx of [-0.82, 0.82]) {
        R.desk(s * 4.9 + dx, -3.62, 0, { cells: [1, 2, 0, 3] });
        R.desk(s * 4.9 + dx, -4.5, PI, { cells: [3, 1, 2] });
      }
      R.box("accentFelt", s * 4.9, 0.76, -4.06, 3.2, 0.42, 0.04);
      R.bar(s * 4.9, -4.06, 3, 0, 2.9);
      R.plant(s * (X - 0.55), zb + 0.55);
    }
    R.table(0, -4.4, PI / 2, 3.2, 1.15, 3, "laptops");
    R.bar(0, -4.4, 2.6, PI / 2, 3.5);
    R.lounge(-X + 0.65, 5.2, PI / 2);
    R.put("CoffeeCart", X - 0.65, 5.3, -PI / 2);
    R.roundRug(X - 2.4, 5.2, 1.1);
    for (const [x, z] of [[X - 2.9, 4.8], [X - 2.1, 5.9]]) R.put("BarStool", x, z, 1);
    for (const x of [-4.8, 0, 4.8]) R.panel(x, 4.8);
    for (const x of [-4.8, 4.8]) R.panel(x, 0.4);
    R.track(-1, -7, 4, 5);
    R.track(1, -7, 4, 5);
    R.track(0, -3.4, 3.4, 4, 1.5, 3);
  },

  /** Mobius HQ: engineering pods, the machines, and a wall with every indicator on it. */
  mobius({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = WOOD("#d8c8b4");
    room.back = { kind: "brick", tint: "#e6d8cf", tile: 2.4 };
    room.side = PLASTER("#dfe2dc");
    room.ceiling = "#3a3d3c";
    hero(7, 2.1);
    hang(-1, [...grid(5), bullets[0], bullets[2], ...stats(1.9)], undefined, 6.6);
    hang(1, [...flow(5), bullets[1], bullets[3]], undefined, 6.6);
    // The machines, behind glass in the back corners.
    for (const s of [-1, 1]) {
      R.racks(s * 7.4, zb + 0.75, 0, 5);
      R.glass(s * 7.4, zb + 2.3, 0, 5.4);
      R.glass(s * 4.7, zb + 1.15, PI / 2, 2.2);
    }
    for (const s of [-1, 1]) for (const z of [-3.9, 0.2]) {
      R.rug(s * 7, z, 5, 3.4, "rugDark");
      for (const dx of [-0.85, 0.85]) {
        R.desk(s * 7 + dx, z + 0.42, 0, { cells: [2, 1, 3], screens: dx < 0 ? 3 : 2 });
        R.desk(s * 7 + dx, z - 0.42, PI, { cells: [1, 3, 2], lamp: dx > 0 });
      }
      R.box("felt", s * 7, 0.76, z, 3.3, 0.4, 0.04);
      R.bar(s * 7, z, 3.2, 0, 2.9);
    }
    R.roundRug(0, -4.2, 2.5);
    R.table(0, -4.2, 0, 3.4, 1.3, 3, "laptops", [2, 1]);
    for (const x of [-1.1, 0, 1.1]) R.globe(x, -4.2, 1.95, 0.8);
    R.lounge(-X + 0.65, 6.7, PI / 2);
    R.lounge(X - 0.65, 6.7, -PI / 2, "Armchair", "CoffeeTable");
    R.put("CoffeeCart", 5, zf - 0.7, PI);
    for (const s of [-1, 1]) R.plant(s * 3.6, zb + 0.6, 1.5), R.duct(s * 3.4, zb, zf);
    R.plant(-3.4, zf - 0.6);
    for (const x of [-7, 7]) R.bar(x, 6.4, 2.4, 0, 3.6);
    for (const z of [-0.6, 3.4, 7]) R.bar(0, z, 2.4, 0, 4.4);
    R.track(-1, -9, 6, 6);
    R.track(1, -9, 6, 6);
    R.track(0, -4, 4, 5, 1.6, 3.2);
    room.lamp = "#ffe6c8";
  },

  /** The university: a lecture hall under two full chalkboards, and a library corner. */
  uw({ R, room, X, zb, zf, hero, hang, onBack, bullets, entry }) {
    room.floor = { kind: "parquet", tint: "#ffffff", tile: 2, shine: 0.8 };
    room.back = PLASTER("#ddd5c6");
    room.side = PLASTER("#ddd5c6");
    const courses = (entry.bullets[0] ?? "").replace(/^[^:]*:\s*/, "").split(/,\s*/);
    hero(6.8, 3.15);
    // Oak panelling to shoulder height all round, with a rail.
    for (const s of [-1, 1]) {
      R.box("oak", s * (X - 0.02), 0, 0, 0.04, 1.25, zf - zb);
      R.box("oak", s * (X - 0.04), 1.25, 0, 0.08, 0.05, zf - zb);
    }
    R.box("oak", 0, 0, zb + 0.02, 2 * X, 1.25, 0.04);
    R.box("oak", 0, 1.25, zb + 0.04, 2 * X, 0.05, 0.08);
    for (const [s, kind] of [[-1, "maths"], [1, "courses"]] as const) {
      onBack({ tex: chalkTexture(kind, courses), w: 5.2, h: (5.2 * 896) / 2048, glow: 0.12 }, s * 6.6, 2.62);
      const bh = (5.2 * 896) / 2048;
      for (const y of [2.62 - FLOOR - bh / 2 - 0.07, 2.62 - FLOOR + bh / 2]) R.box("oak", s * 6.6, y, zb + 0.05, 5.36, 0.07, 0.1);
      for (const e of [-1, 1]) R.box("oak", s * 6.6 + e * 2.64, 2.62 - FLOOR - bh / 2, zb + 0.05, 0.08, bh, 0.1);
      R.box("white", s * 6.6 - 1, 2.62 - FLOOR - bh / 2, zb + 0.09, 0.1, 0.02, 0.02);
      R.box("felt", s * 6.6 + 1.2, 2.62 - FLOOR - bh / 2, zb + 0.09, 0.16, 0.04, 0.05);
    }
    // The podium stage, its table and lectern.
    R.box("oak", 1.6, 0, zb + 1.5, 12, 0.03, 3);
    R.box("oak", 1.6, 0.71, zb + 1.7, 2.6, 0.05, 0.8, 0.01);
    for (const s of [-1, 1]) R.box("oak", 1.6 + s * 1.2, 0, zb + 1.7, 0.06, 0.72, 0.7);
    R.box("oak", 1.6, 0.25, zb + 2.02, 2.4, 0.46, 0.03);
    R.solid(1.6, zb + 1.7, 2.6, 0.8, 0.8);
    R.laptop(1.3, 0.76, zb + 1.72, PI, 1);
    R.put("Papers", 2.2, zb + 1.7, 0.2, 0.76);
    R.put("Mug", 0.7, zb + 1.6, 0, 0.76);
    R.put("TaskChair", 1.6, zb + 1, 0);
    R.box("oak", 4.4, 0, zb + 2, 0.55, 1.1, 0.42, 0.01);
    R.box("oak", 4.4, 1.08, zb + 2.02, 0.66, 0.04, 0.5, 0.01, [0.3, 0, 0]);
    R.solid(4.4, zb + 2, 0.6, 1.2, 0.5);
    for (let k = 0; k < 9; k++) for (const z of [-3.2, -1.3, 0.6, 2.5]) {
      if (k === 4) continue; // the aisle
      const x = -4.6 + k * 1.5;
      R.put("SchoolDesk", x, z);
      R.put("SchoolChair", x, z + 0.5, PI + (R.rnd() - 0.5) * 0.4);
      const r = R.rnd();
      if (r < 0.3) R.put("Papers", x, z, R.rnd(), 0.77, 0.9);
      else if (r < 0.5) R.laptop(x, 0.77, z, 0, Math.floor(R.rnd() * 4));
    }
    // The library corner on the left.
    for (let i = 0; i < 4; i++) R.put("Bookshelf", -X + 0.75 + i * 1.42, zb + 0.32);
    for (const z of [-6.2, -4.8, -3.4]) R.put("Bookshelf", -X + 0.34, z, PI / 2);
    R.rug(-12.2, -4.4, 4.4, 3.8, "accentFelt");
    R.put("LoungeChair", -13.4, -5.3, 0.7);
    R.put("LoungeChair", -11, -5.3, -0.7);
    R.put("RoundTable", -12.2, -4.1, 0, 0, 0.8);
    R.put("Chess", -12.2, -4.1, 0.3, 0.39);
    R.put("LoungeChair", -12.2, -2.7, PI);
    for (const [x, z] of [[-X + 0.6, -1.8], [X - 0.6, zb + 0.8], [X - 0.6, 6.4]]) {
      R.box("stone", x, 0, z, 0.42, 1.15, 0.42, 0.01);
      R.solid(x, z, 0.45, 1.7, 0.45);
      R.put("Bust", x, z, x < 0 ? PI / 2 : -PI / 2, 1.15, 1.1);
    }
    R.put("Bookshelf", X - 0.34, 2.6, -PI / 2);
    R.put("Bookshelf", X - 0.34, 4, -PI / 2);
    hang(-1, bullets, -1, 5, 2.55);
    R.lounge(-X + 0.65, 6.6, PI / 2, "Armchair", "CoffeeTable");
    R.plant(X - 0.6, zf - 0.6, 1.5);
    for (const x of [-12.2, -7.2]) R.globe(x, -3.9, 2.9);
    for (const z of [-3, 0, 3]) for (const x of [-5.2, 5.2, 9]) R.globe(x, z + 0.6, 3.9);
    for (const x of [-11, 11.5]) for (const z of [1.4, 5.4]) R.globe(x, z, 3.3);
    R.track(0, -9.4, 9.4, 9, 1.6, 2.7);
    R.track(-1, -2, 5, 3, 1.5, 2.5);
  },

  /** Velora: a trading floor. Rows of screens facing the wall that shows how the policy did. */
  velora({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = { kind: "weave", tint: "#59616b", tile: 1.1 };
    room.back = PLASTER("#2c333b");
    room.side = PLASTER("#454d57");
    room.ceiling = "#23272b";
    room.lamp = "#e9f1ff";
    room.ticker = true;
    hero(8.4, 1.6);
    hang(-1, [...grid(5.6), ...stats(2.4), bullets[0]], undefined, 5.4, 2.4);
    hang(1, [...flow(6.4), ...stats(2.4)], undefined, 5.4, 2.4);
    for (const s of [-1, 1]) for (const z of [-5.6, -2.7, 0.2]) {
      const cx = s * 6.4;
      // One long bench a row, with a screen shelf: three below, three above, at each seat.
      R.box("black", cx, 0.7, z, 6.6, 0.05, 0.9, 0.01);
      R.box("felt", cx, 0.05, z - 0.4, 6.4, 0.65, 0.03);
      for (const e of [-3.2, -1.07, 1.07, 3.2]) R.box("steel", cx + e, 0, z, 0.05, 0.7, 0.8);
      R.box("black", cx, 1.17, z - 0.3, 6.4, 0.03, 0.2);
      R.box("accentGlow", cx, 0.62, z - 0.43, 6.4, 0.012, 0.01);
      R.solid(cx, z, 6.6, 1.2, 0.9);
      for (const dx of [-2.13, 0, 2.13]) {
        for (const k of [-1, 0, 1]) {
          const turn = -k * 0.3;
          const zz = z - 0.18 + Math.abs(k) * 0.08;
          R.monitor(cx + dx + k * 0.62, 0.75, zz - 0.02, turn, (k + 5) % 3 ? 2 : 1, 0.98);
          R.monitor(cx + dx + k * 0.62, 1.2, zz - 0.06, turn, k ? 2 : 3, 0.98);
        }
        R.put("DeskKit", cx + dx - 0.05, z + 0.24, 0, 0.75);
        R.put("TaskChair", cx + dx + (R.rnd() - 0.5) * 0.3, z + 0.95 + R.rnd() * 0.2, PI + (R.rnd() - 0.5));
        if (R.rnd() < 0.6) R.put("Mug", cx + dx + 0.55, z + 0.25, R.rnd() * 6, 0.75);
        if (R.rnd() < 0.5) R.put("Papers", cx + dx - 0.72, z + 0.22, R.rnd(), 0.75);
      }
      R.bar(cx, z + 0.3, 5.6, 0, 3.7, 0.6);
    }
    // The training machines at the back, either side of the name.
    for (const s of [-1, 1]) R.racks(s * (X - 2.6), zb + 0.6, 0, 7);
    // The aisle runs on a lit strip up to the wall.
    for (const s of [-1, 1]) R.box("accentGlow", s * 1.9, 0.001, -2.2, 0.03, 0.006, 11.5);
    R.table(0, -4.6, PI / 2, 3, 1.1, 2, "papers");
    R.bar(0, -4.6, 2.6, PI / 2, 4.4);
    for (const s of [-1, 1]) {
      R.lounge(s * (X - 0.65), 7, (-s * PI) / 2, "LoungeChair");
      R.plant(s * 3.2, zf - 0.7);
      R.duct(s * 2.9, zb, zf, 0.26);
      R.bar(s * 8.4, 7, 2.6, 0, 4);
    }
    R.baffles(-10.8, -4.4, zb + 1, 3.4, 0.9);
    R.baffles(4.4, 10.8, zb + 1, 3.4, 0.9);
    for (const z of [2.4, 6.8]) R.bar(0, z, 2.6, 0, 4.8);
    R.track(-1, -9, 5, 6, 1.6, 2.4);
    R.track(1, -9, 5, 6, 1.6, 2.4);
  },

  /** Ouroboros: a robotics lab. Cells with an arm at work, a sim corner, and an electronics bench. */
  ouroboros({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = CONCRETE(2.6, "#e6e8ea");
    room.back = PLASTER("#e2e1e6");
    room.side = PLASTER("#e2e1e6");
    room.ceiling = "#c9cbd0";
    room.lamp = "#f4f3ff";
    hero(6.8, 1.75);
    hang(-1, [...grid(4.8), bullets[0], ...stats(2)], zb + 2.4, 6, 2.55);
    hang(1, [...flow(5.4), bullets[1]], zb + 2.4, 6, 2.55);
    // Three cells: a steel table, an arm, cubes to pick, a camera on a mast, and tape on the floor.
    for (const [cx, cz] of [[0, -3.6], [-4.6, -5.4], [4.6, -5.4]]) {
      const S = cx === 0 ? 1.25 : 1;
      R.box("steel", cx, 0.72, cz, 1.9 * S, 0.05, 1.2 * S, 0.008);
      R.box("rubber", cx, 0.77, cz, 1.6 * S, 0.008, 1 * S);
      for (const a of [-1, 1]) for (const b of [-1, 1]) R.box("black", cx + a * 0.88 * S, 0, cz + b * 0.53 * S, 0.06, 0.72, 0.06);
      R.box("black", cx, 0.18, cz, 1.76 * S, 0.03, 1.06 * S);
      R.put("TowerPC", cx - 0.5, cz, 0, 0.21);
      R.solid(cx, cz, 1.9 * S, 0.8, 1.2 * S);
      room.arms.push([cx - 0.25 * S, cz - 0.1, 0.775, cx === 0 ? 2 : 1.6]);
      for (let i = 0; i < 6; i++) R.box((["accent", "yellow", "white"] as MatKey[])[i % 3], cx + 0.32 + (i % 3) * 0.13, 0.778, cz + 0.12 + Math.floor(i / 3) * 0.14, 0.055, 0.055, 0.055, 0.004, [0, R.rnd() * 1.5, 0]);
      R.box("white", cx + 0.5 * S, 0.778, cz - 0.3 * S, 0.34, 0.09, 0.24, 0.01);
      // Camera mast looking down at the work.
      R.cyl("black", cx - 0.85 * S, 0.77, cz - 0.5 * S, 0.014, 1.15, 0.014, 10);
      R.box("black", cx - 0.6 * S, 1.88, cz - 0.42 * S, 0.55, 0.025, 0.025, 0, [0, -0.35, 0]);
      R.box("black", cx - 0.33 * S, 1.8, cz - 0.32 * S, 0.1, 0.06, 0.07, 0.01);
      R.monitor(cx + 0.72 * S, 0.77, cz - 0.42 * S, -0.35, cx ? 2 : 1);
      // Yellow tape round the cell.
      const tw = 3.1 * S;
      const td = 2.5 * S;
      for (const s of [-1, 1]) {
        R.box("yellow", cx, 0.001, cz + (s * td) / 2, tw + 0.08, 0.004, 0.08);
        R.box("yellow", cx + (s * tw) / 2, 0.001, cz, 0.08, 0.004, td);
      }
      R.bar(cx, cz, 2.2 * S, 0, cx ? 3.2 : 4.7, cx ? 1.2 : 1.8);
    }
    // Electronics and machining down the left, simulation down the right.
    R.at(-X + 0.5, -0.6, PI / 2, () => {
      R.box("oak", 0, 0.86, 0, 6.4, 0.06, 0.9, 0.01);
      for (const e of [-3, -1, 1, 3]) R.box("black", e, 0, 0, 0.07, 0.86, 0.8);
      R.box("black", 0, 0.3, -0.05, 6.1, 0.03, 0.7);
      R.box("steel", 0, 0.92, -0.42, 6.4, 0.55, 0.03);
      R.solid(0, 0, 6.4, 0.95, 0.9);
      R.put("DrillPress", -2.7, -0.05, 0, 0.92);
      R.put("Vice", -1.9, 0.2, 0, 0.92);
      R.put("Drill", -1.45, 0.05, 0.6, 0.92);
      R.put("Toolbox", -0.9, -0.1, 0.1, 0.92);
      R.put("CircuitBoard", -0.1, 0.05, 0.2, 0.92, 0.9);
      R.put("Multimeter", 0.45, -0.05, -0.3, 0.92);
      R.put("CircuitBoard", 0.95, 0.12, -0.4, 0.92, 0.7);
      R.put("Microscope", 1.6, 0, 0, 0.92);
      R.put("DeskLamp", 2.2, -0.2, -0.5, 0.92);
      R.laptop(2.7, 0.92, 0.05, -0.2, 1);
      for (const e of [-2.4, -0.6, 1.8]) R.put("Crate", e, 0, 0.1, 0.33);
      for (const e of [-0.3, 1.5]) R.put("Stool", e, 0.95, 0);
    });
    for (const z of [-1.7, 0.3]) {
      R.desk(X - 1.1, z, -PI / 2, { screens: 3, cells: [2, 1, 3] });
    }
    R.racks(X - 1.9, zb + 0.6, 0, 3);
    R.shelf(-X + 0.9, zb + 0.35, 0, "workshop");
    R.shelf(-X + 2.1, zb + 0.35, 0, "workshop");
    R.put("ToolCart", -2.6, -0.6, 0.3);
    R.put("Toolbox", -2.75, -0.6, 0.5, 0.92, 0.9);
    R.put("Shelves", X - 0.4, 7.6, -PI / 2); // past the last board
    for (const [z, y] of [[7.2, 0.03], [8.1, 0.03]]) R.put("Box", X - 0.4, z, 0.2, y);
    R.put("Cabinet", -X + 0.3, 4.6, PI / 2);
    R.lounge(-X + 0.65, 8, PI / 2, "Armchair", "CoffeeTable");
    R.plant(X - 0.7, zf - 0.7);
    for (const s of [-1, 1]) R.duct(s * 7.4, zb, zf, 0.22);
    for (const x of [-5.4, 0, 5.4]) for (const z of [0.4, 4.4, 8]) if (x || z > 1) R.panel(x, z, 1.8, 0.5);
    for (const s of [-1, 1]) R.track(s as 1, -8, 5.6, 6, 1.5, 2.5);
    R.track(0, -3.2, 3.2, 4, 1.5, 2.8);
  },

  /** The configurator: a showroom. Keyboards turning on plinths, one in pieces, and walls of finishes. */
  shopmini({ R, room, X, zb, hero, hang, bullets, flow, stats }) {
    room.floor = CONCRETE(3.6, "#f4efe6");
    room.back = PLASTER("#efe9dc");
    room.side = PLASTER("#efe9dc");
    room.ceiling = "#e6e2d8";
    hero(6.6, 1.75);
    room.keyboards = [[-5, -3.2, false], [0, -3.2, true], [5, -3.2, false]];
    for (const [x, z] of room.keyboards) {
      R.roundRug(x, z, 1.9);
      R.cyl("white", x, 0, z, 0.95, 0.86, 0.95, 56);
      R.cyl("oak", x, 0.86, z, 1, 0.04, 1, 56);
      R.cyl("accentGlow", x, 0.02, z, 0.97, 0.02, 0.97, 56);
      R.solid(x, z, 1.8, 0.95, 1.8);
      if (!x) continue; // the name hangs behind the middle one
      R.globe(x - 0.9, z + 0.2, 3.5, 1.1);
      R.globe(x + 0.9, z - 0.1, 3.2, 0.9);
    }
    hang(-1, [bullets[0], ...flow(3.8)], 0.2, 7, 2.35);
    hang(1, [bullets[1], ...stats(2)], 0.2, 5.4, 2.35);
    // Finishes to choose from: caps in every colour on lit ledges, down both side walls at the back.
    const caps: MatKey[] = ["accent", "white", "black", "steel", "oak", "yellow", "cork", "chrome", "accentFelt", "rubber"];
    for (const s of [-1, 1]) {
      R.box("oak", s * (X - 0.03), 0.7, -3.8, 0.06, 2.6, 5.4);
      for (let r = 0; r < 4; r++) {
        const y = 1.0 + r * 0.56;
        R.box("white", s * (X - 0.19), y, -3.8, 0.28, 0.03, 5.1);
        R.box("lamp", s * (X - 0.07), y - 0.016, -3.8, 0.02, 0.012, 5);
        for (let i = 0; i < 15; i++) {
          const z = -6.1 + i * 0.33;
          const m = caps[(i + r * 3 + (s > 0 ? 5 : 0)) % caps.length];
          // A keycap at five times its size: a block, tapering to a smaller top.
          R.geo(m, keycap(0.2, 0.13), s * (X - 0.19), y + 0.03, z, [0, 0, 0]);
        }
      }
    }
    // The phone the shop runs on, at the height of a person.
    R.at(7.6, 1.2, -0.5, () => {
      R.box("white", 0, 0, 0, 1.3, 0.1, 0.8, 0.02);
      R.box("black", 0, 0.1, 0, 1.12, 2.3, 0.09, 0.045);
      R.screen(0, 1.25, 0.047, 0, 1.02, 2.16, 5);
      R.solid(0, 0, 1.3, 2.4, 0.8);
    });
    // The listening bar.
    R.at(-7.4, 1.4, 0, () => {
      R.box("oak", 0, 0.95, 0, 3, 0.05, 0.6, 0.01);
      for (const e of [-1.3, 1.3]) R.box("white", e, 0, 0, 0.1, 0.95, 0.5);
      R.box("white", 0, 0.2, -0.2, 2.6, 0.7, 0.04);
      R.solid(0, 0, 3, 1, 0.6);
      for (const e of [-1, 0, 1]) R.put("DeskKit", e, 0.05, 0, 1), R.put("BarStool", e, 0.7, 0);
      R.laptop(-0.5, 1, -0.1, 0.1, 0);
      R.laptop(0.5, 1, -0.1, -0.1, 2);
    });
    R.lounge(-X + 0.65, 5.6, PI / 2, "Armchair", "CoffeeTable");
    R.put("Sideboard", X - 0.32, 5.6, -PI / 2);
    R.put("Vase", X - 0.32, 5, 0, 0.68, 1.2);
    R.put("PlantSmall", X - 0.32, 6.2, 0, 0.68, 1.4);
    R.plant(-X + 0.6, zb + 0.6, 1.5);
    R.plant(X - 0.6, zb + 0.6, 1.5);
    for (const x of [-6.6, -2.2, 2.2, 6.6]) for (const z of [1.2, 5.2]) R.panel(x, z, 0.9, 0.9);
    R.track(0, -7.5, 7.5, 7, 1.6, 2.8);
    for (const s of [-1, 1]) R.track(s as 1, -6, 6, 6, 1.6, 2.1);
  },

  /** Abridge: the site office of a building that opens in 2027, with the first exam room mocked up. */
  abridge({ R, room, X, zb, zf, onBack, hang, flow, stats, entry, color }) {
    room.floor = CONCRETE(1.9, "#efe9de");
    const ply: Finish = { kind: "plywood", tint: "#dfe4f0", gain: 1.5, tile: 2.4 };
    room.back = ply;
    room.side = ply;
    room.ceiling = "#a9a59b";
    room.lamp = "#ffdcae";
    onBack({ tex: whiteboardTexture([entry.heading, [entry.subheading, entry.dates, entry.meta].filter(Boolean).join(" · "), ...entry.bullets], color), w: 4.2, h: 2.1, frame: true, glow: 0.45, paper: true }, -4.3, 2.1);
    onBack({ tex: blueprintTexture(entry.heading, entry.dates ?? ""), w: 2.5, h: 1.67, frame: true, glow: 0.16 }, 1.7, 2.05);
    hang(-1, [...flow(3.6), ...stats(1.5)], zb + 0.5, 3.6, 2.1);
    // Studs along the hoarding, on the side with nothing hung on it.
    for (let z = zb + 0.6; z < zf; z += 1.2) R.box("plywood", X - 0.035, 0, z, 0.07, R.h - 0.13, 0.045);
    // The mocked-up exam room: two finished walls, a lamp and what goes in it.
    const ex = 5;
    const ez = -3.7;
    R.box("white", ex + 0.55, 0, zb + 0.12, 4.9, 2.7, 0.1);
    R.box("white", ex - 1.95, 0, ez - 0.75, 0.1, 2.7, 3.1);
    R.box("plywood", ex - 1.95, 0, ez + 0.83, 0.12, 2.7, 0.06);
    R.solid(ex - 1.95, ez - 0.75, 0.12, 2.7, 3.1);
    R.box("rugDark", ex + 0.55, 0.001, ez - 0.55, 4.9, 0.012, 3.6);
    R.box("accent", ex + 0.55, 1.05, zb + 0.175, 4.9, 0.08, 0.012);
    R.put("ExamCouch", ex - 0.9, ez - 1);
    R.put("Wheelchair", ex + 2.3, ez + 0.6, -0.9);
    R.at(ex + 1.5, zb + 0.55, 0, () => {
      R.box("oak", 0, 0.72, 0, 1.9, 0.04, 0.62, 0.01);
      R.box("white", -0.6, 0, 0, 0.55, 0.72, 0.56, 0.008);
      R.box("black", 0.88, 0, 0, 0.05, 0.72, 0.5);
      R.solid(0, 0, 1.9, 0.8, 0.62);
      R.monitor(0.1, 0.76, -0.12, 0, 0);
      R.put("DeskKit", 0.1, 0.14, 0, 0.76, 0.85);
      R.put("Microphone", 0.62, 0.08, 0, 0.76);
      R.put("MedicalBox", -0.62, 0, 0.1, 0.76, 0.9);
      R.put("Stool", 0.1, 0.8, 0, 0, 0.7);
      R.box("white", 0, 1.75, -0.12, 1.7, 0.55, 0.3, 0.01);
      for (const e of [-0.02, 0.02]) R.box("black", e * 3, 1.8, 0.035, 0.012, 0.12, 0.02);
    });
    R.put("Clipboard", ex - 1.86, ez - 0.2, PI / 2, 1.3);
    // The plan table, and the trades' things.
    R.at(3.2, 1.2, 0.12, () => {
      R.box("plywood", 0, 0.8, 0, 2.4, 0.04, 1.2);
      for (const a of [-0.8, 0.8]) for (const b of [-1, 1]) R.box("plywood", a, 0, b * 0.36, 0.06, 0.82, 0.05, 0, [b * 0.22, 0, 0]);
      R.solid(0, 0, 2.4, 0.85, 1.2);
      R.box("white", -0.3, 0.841, 0, 1.2, 0.003, 0.8, 0, [0, 0.08, 0]);
      R.cyl("white", 0.98, 0.425, -0.05, 0.035, 0.9, 0.035, 14, [PI / 2, 0, 0.12]); // a rolled drawing
      R.put("HardHat", 0.75, 0.35, 0.6, 0.84);
      R.put("HardHat", 0.45, -0.4, 2, 0.84);
      R.put("Mug", -1, 0.35, 0, 0.84);
      R.put("Clipboard", -0.95, -0.3, 0.4, 0.84);
      R.laptop(-0.3, 0.845, 0.2, 0.1, 0);
      R.put("Stool", -0.5, 1, 0);
      R.put("Stool", 0.6, 1.05, 0);
    });
    R.desk(-6.2, -4.2, 0, { screens: 2, cells: [0, 1], lamp: true });
    R.put("Ladder", -1.2, zb + 0.6, 0.2);
    for (let i = 0; i < 5; i++) R.put("CementBag", X - 0.6 + (i % 2) * 0.05, 3.3 + (i % 2) * 0.55, PI / 2 + R.rnd() * 0.2, Math.floor(i / 2) * 0.17);
    R.put("HandTruck", X - 0.6, 2.3, -PI / 2);
    R.put("ToolCart", X - 0.7, 5, -PI / 2);
    R.put("Drill", X - 0.7, 4.8, 1, 0.9);
    R.put("Toolbox", X - 0.7, 5.25, -1.3, 0.9);
    for (const [x, z, y, r] of [[0.6, 5.5, 0, 0.1], [1.2, 5.45, 0, -0.2], [0.9, 5.5, 0.34, 0.5]]) R.put("Box", x, z, r, y, 1.05);
    for (let i = 0; i < 6; i++) R.box("plywood", 5.4, 0.02 + i * 0.026, 5.2, 2.4, 0.022, 1.1, 0, [0, (R.rnd() - 0.5) * 0.05, 0]);
    R.shelf(-X + 0.35, 4.7, PI / 2, "workshop");
    for (const [x, z] of [[-4, 1.8], [-4, -3.2], [1.4, -1.2], [3.6, 1.6], [6, -1.4]]) R.workLamp(x, z, 2.75);
    R.panel(ex + 0.4, ez - 0.3, 1.2, 0.6, 1.1);
    R.bar(0.8, 4.6, 2.2, 0, 3.3);
  },

  /** The fellowship: a hackathon room round one table, and the wall that shows what a proof hides. */
  mlh({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = WOOD("#e4d3bd");
    room.back = SLATS("#f3e4d2");
    room.side = PLASTER("#e8e1d8");
    room.ceiling = "#d6d2ca";
    hero(6.6, 1.95);
    hang(-1, [...grid(5), bullets[0]], undefined, 4.6);
    hang(1, [...flow(5), ...stats(1.9)], undefined, 4.6);
    R.roundRug(0, -3.6, 3.1, "accentFelt");
    R.roundRug(0, -3.6, 2.9);
    // A round table for four, laptops open.
    R.cyl("oak", 0, 0.715, -3.6, 1.35, 0.045, 1.35, 56);
    R.cyl("black", 0, 0, -3.6, 0.62, 0.03, 0.62, 40);
    R.cyl("black", 0, 0.02, -3.6, 0.07, 0.7, 0.07, 20);
    R.solid(0, -3.6, 2, 0.8, 2);
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2 + PI / 4;
      R.at(Math.sin(a) * 1.35, -3.6 + Math.cos(a) * 1.35, a, () => {
        R.put("TaskChair", 0, 0.42, PI + (R.rnd() - 0.5) * 0.5);
        R.laptop(0, 0.76, -0.4, 0, [1, 3, 1, 0][i]);
        R.put(i % 2 ? "Mug" : "Papers", 0.42, -0.5, i, 0.76, i % 2 ? 1 : 0.8);
      });
    }
    for (const [x, z] of [[-0.7, -3.9], [0.7, -3.9], [0, -3]]) R.globe(x, z, 1.85, 0.9);
    // What the proofs are about: a clinic's bench on the left, the provers' machines on the right.
    R.at(-X + 0.45, -4.4, PI / 2, () => {
      R.box("white", 0, 0, 0, 4, 0.86, 0.7, 0.01);
      R.box("stone", 0, 0.86, 0.02, 4.1, 0.05, 0.78, 0.01);
      for (const e of [-1.5, -0.5, 0.5, 1.5]) R.box("steel", e, 0.6, 0.36, 0.3, 0.02, 0.02);
      R.solid(0, 0, 4, 0.95, 0.75);
      R.put("Microscope", -1.4, 0, 0, 0.91);
      R.put("OldMicroscope", -0.8, 0, 0.3, 0.91);
      R.put("MedicalBox", 0, 0, 0.1, 0.91);
      R.put("Clipboard", 0.65, 0.1, 0.2, 0.91);
      R.monitor(1.4, 0.91, -0.05, 0, 0);
      R.put("Stool", -1.1, 0.75, 0);
      R.put("Stool", 1.2, 0.75, 0);
    });
    R.racks(X - 2, zb + 0.6, 0, 4);
    R.shelf(-X + 1.1, zb + 0.35, 0);
    R.shelf(-X + 2.25, zb + 0.35, 0);
    R.desk(X - 0.9, -2.6, -PI / 2, { screens: 2, cells: [1, 3] });
    R.desk(X - 0.9, -0.4, -PI / 2, { screens: 2, cells: [3, 0] });
    R.lounge(-X + 0.65, 5.2, PI / 2);
    R.put("CoffeeCart", X - 0.65, 5.2, -PI / 2);
    R.plant(X - 0.6, zf - 0.6, 1.5);
    R.plant(3.9, zb + 0.6);
    R.plant(-X + 0.6, 1.4);
    R.baffles(-8.8, 8.8, -6.6, -0.6, 1.1);
    for (const x of [-6, 6]) for (const z of [-2.6, 2, 5.2]) R.bar(x, z, 2.4, 0, 3.8);
    R.bar(0, 4.6, 2.6, 0, 4.3);
    for (const s of [-1, 1]) R.track(s as 1, -7, 4.4, 6);
    R.track(0, -3.2, 3.2, 4, 1.5, 3);
  },

  /** The trading club: a dark club room with a strategy table, a wall of machines and a chess board. */
  uwatc({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = WOOD("#b89f84");
    room.back = SLATS("#c9a888");
    room.side = PLASTER("#3f5a4c");
    room.ceiling = "#2f3532";
    room.lamp = "#ffd9a6";
    hero(6.4, 2.05);
    hang(-1, [...grid(5), ...stats(2.1)], undefined, 4.6);
    hang(1, [...flow(5), bullets[0]], undefined, 4.6);
    R.rug(0, -3.7, 5, 4, "rug");
    R.table(0, -3.7, 0, 3.8, 1.4, 3, "laptops", [2, 2, 1]);
    for (const x of [-1.2, 0, 1.2]) R.globe(x, -3.7, 1.95, 0.8);
    R.racks(-X + 2.5, zb + 0.6, 0, 6);
    R.racks(X - 1.9, zb + 0.6, 0, 4);
    for (const s of [-1, 1]) for (const z of [-3.6, -1.2]) R.desk(s * (X - 0.95), z, (-s * PI) / 2, { screens: 3, cells: [2, 1, 2], lamp: true });
    R.lounge(-X + 0.65, 5, PI / 2);
    // Two chairs and a chess board.
    R.roundRug(X - 2.4, 4.9, 1.8, "accentFelt");
    R.put("RoundTable", X - 2.4, 4.9, 0, 0, 0.72);
    R.put("Chess", X - 2.4, 4.9, 0.1, 0.355);
    R.put("LoungeChair", X - 3.7, 4.9, PI / 2);
    R.put("LoungeChair", X - 1.1, 4.9, -PI / 2);
    R.put("Sideboard", 4.6, zf - 0.32, PI);
    R.put("Bust", 4.1, zf - 0.32, PI, 0.68);
    R.put("PlantSmall", 5.2, zf - 0.32, 0, 0.68, 1.4);
    R.plant(X - 0.55, zf - 0.55);
    R.plant(-X + 0.55, 1.6);
    for (const x of [-6.8, 6.8]) {
      R.bar(x, -2.4, 3.4, PI / 2, 3.1);
      R.globe(x, 4.9, 2.8);
    }
    R.bar(0, 1.6, 2.6, 0, 4.2);
    R.bar(0, 5.4, 2.6, 0, 4.2);
    for (const s of [-1, 1]) R.track(s as 1, -7, 4.4, 6);
    R.track(0, -3.2, 3.2, 4, 1.5, 3), R.duct(3.6, zb, zf, 0.2);
  },

  /** AACUW: a build space with a war-room table facing all 283 questions. */
  aacuw({ R, room, X, zb, zf, hero, hang, bullets, flow, stats, grid }) {
    room.floor = CONCRETE(2.2, "#e9e4ee");
    room.back = { kind: "brick", tint: "#cfc4c4", tile: 2.4 };
    room.side = PLASTER("#e6e2ea");
    room.ceiling = "#34323a";
    hero(6.4, 2.0);
    hang(-1, [...grid(5.2), bullets[0]], undefined, 4.6);
    hang(1, [...flow(5), ...stats(1.9)], undefined, 4.6);
    R.rug(0, -3.8, 5.4, 4.4, "rugDark");
    R.table(0, -3.8, PI / 2, 3.8, 1.5, 3, "laptops");
    for (const z of [-4.8, -3.8, -2.8]) R.globe(0, z, 1.9, 0.85);
    // Whiteboards on wheels, covered in notes.
    for (const [x, z, r] of [[-4.4, -5.2, 0.5], [4.4, -5.2, -0.5]]) {
      R.at(x, z, r, () => {
        R.box("steel", 0, 0.75, 0, 2.1, 1.3, 0.04, 0.012);
        R.box("white", 0, 0.8, 0.012, 2, 1.2, 0.04);
        for (const s of [-1, 1]) R.box("steel", s * 0.95, 0.05, 0, 0.04, 0.75, 0.04), R.box("steel", s * 0.95, 0.03, 0, 0.05, 0.04, 0.6);
        for (let i = 0; i < 26; i++) {
          const k = i % 7;
          R.box((["yellow", "accent", "accentFelt", "cork"] as MatKey[])[Math.floor(R.rnd() * 4)], -0.84 + k * 0.28 + (R.rnd() - 0.5) * 0.06, 0.92 + Math.floor(i / 7) * 0.25 + (R.rnd() - 0.5) * 0.05, 0.036, 0.15, 0.15, 0.004, 0, [0, 0, (R.rnd() - 0.5) * 0.16]);
        }
        R.solid(0, 0, 2.1, 2, 0.4);
      });
    }
    // Shelves stand clear of the grid of questions on the left wall.
    for (const x of [-6.3, -5.1]) R.shelf(x, zb + 0.35, 0);
    R.shelf(-3.9, zf - 0.35, PI);
    for (const z of [-3.8, -1.6]) R.desk(X - 0.9, z, -PI / 2, { screens: 2, cells: [1, 0, 3] });
    R.put("CubeShelf", -X + 0.8, zb + 0.24);
    R.put("CubeShelf", -X + 1.95, zb + 0.24);
    for (let i = 0; i < 6; i++) R.binders(-X + 0.36 + (i % 3) * 0.34 + (i > 2 ? 0 : 1.15), 0.41 + (i % 2) * 0.38, zb + 0.24, 4);
    R.racks(X - 1.4, zb + 0.6, 0, 3);
    R.lounge(-X + 0.65, 5.1, PI / 2, "LoungeChair");
    R.lounge(X - 0.65, 5.1, -PI / 2, "Armchair", "CoffeeTable");
    R.plant(-X + 0.6, 1.8);
    R.plant(3.6, zb + 0.6, 1.5);
    R.plant(-3.7, zb + 0.6, 1.4);
    for (const s of [-1, 1]) {
      R.duct(s * 3.4, zb, zf, 0.2);
      R.track(s as 1, -7, 4.4, 6);
      for (const z of [-3, 1.4, 5.1]) R.bar(s * 6.4, z, 2.6, 0, 3.7);
    }
    for (const z of [1.4, 5.2]) R.bar(0, z, 2.4, 0, 4.3);
    R.track(0, -3.2, 3.2, 4, 1.5, 3);
  },
};

/** A sculpted keycap: a square block narrowing to its top. */
export function keycap(w: number, h: number) {
  const g = new THREE.CylinderGeometry((w * 0.72) / Math.SQRT2, w / Math.SQRT2, h, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, h / 2, 0);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

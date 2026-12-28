import { mulberry32 } from "@/lib/rng";
import kit from "../shopkit.json";
import { ROOM_D } from "./plan";
import type { Store } from "./stores";
import type { Trade } from "./trades";

/**
 * What stands where in a shop, from the kit in shopkit.glb (blender/shop_kit.py): a counter with someone
 * behind it, the trade's fittings along the walls, a window display, tables or tubs in the middle. Pure
 * data in the shop's own frame: the front is z = 0, the room runs back to z = -ROOM_D, things face +z.
 */
export type ShopPart = keyof typeof kit;
type Info = { lo: number[]; hi: number[]; tris: number; seats?: number[][]; wall?: boolean; hang?: boolean; up?: number };
export const partInfo = kit as unknown as Record<ShopPart, Info>;

export type Put = { part: ShopPart; x: number; y: number; z: number; rot: number };
export type Rect = { x0: number; x1: number; z0: number; z1: number; h: number };
export type Spot = { x: number; z: number; rot: number };
export type Fitout = {
  w: number;
  puts: Put[];
  /** Footprints, for bumping into and for the shade on the floor. */
  rects: Rect[];
  lamps: { x: number; y: number; z: number; power: number }[];
  seats: Spot[];
  /** Behind the counter, in front of it, and places to stand about looking at things. */
  keeper: Spot;
  till: Spot;
  browse: Spot[];
  doorX: number;
};

export const ROOM_H = 3.45;
/** Each front is three bays; the door is in the middle of one of them. */
export const DOOR_H = 2.35;
export const doorX = (s: { size: number; door: number }) => (s.door * s.size) / 3.15;

type Group = ShopPart[];
type Kit = {
  counter: Group[];
  behind: ShopPart[];
  walls: ShopPart[];
  /** Middle of the floor: a thing on its own, or a table with chairs round it. */
  floor: (ShopPart | { table: ShopPart; chair: ShopPart; n: number })[];
  windows: Group[];
  lamps: ShopPart[];
  sparse?: number;
};

const KITS: Record<Trade, Kit> = {
  cafe: {
    counter: [["CounterPanel", "PastryCase"], ["CounterSlat", "PastryCase"], ["CounterTile"], ["PastryCase", "CounterSlat"]],
    behind: ["CoffeeBar"],
    walls: ["SofaDark", "PlantTall", "FrameWall", "BookcaseLow", "Bench", "PlantBig", "SofaCarved"],
    floor: [{ table: "TableCafe", chair: "ChairPainted", n: 2 }, { table: "TableRound", chair: "ChairLeather", n: 3 }, { table: "TableCafe", chair: "StoolLow", n: 2 }, { table: "TableWide", chair: "ChairPainted", n: 4 }, { table: "TableCoffee", chair: "ChairLounge", n: 2 }],
    windows: [["TableCafe", "ChairPainted"], ["PlantBig", "CakeStands"], ["ChairTub", "PlantTall"], ["CakeStands", "PlantSmall"]],
    lamps: ["LampGlobe", "LampCone", "LampFactory"],
  },
  grocery: {
    counter: [["CounterPanel"], ["CounterTile"], ["CounterSlat"]],
    behind: ["ShelfWine", "ShelfTins"],
    walls: ["ShelfPacksA", "Fridge", "ShelfTins", "ShelfPacksB", "ShelfWine", "Fridge", "BreadRack"],
    floor: ["ProduceA", "ProduceB", "ProduceC", "CratesA"],
    windows: [["CratesA", "CratesB"], ["ProduceC"], ["CratesC", "Boxes", "CratesA"], ["ProduceB"]],
    lamps: ["LampTube", "LampCone"],
  },
  books: {
    counter: [["CounterPanel"], ["CounterSlat"]],
    behind: ["BookcaseTall", "BookcaseOld"],
    walls: ["BookcaseTall", "BookcaseOld", "BookcaseTall", "BookcaseOld", "BookcaseTall", "FrameWall"],
    floor: ["BookTable", "BookcaseLow", "ChairTub", { table: "TableLow", chair: "ChairGreen", n: 2 }, "BookTable"],
    windows: [["BookSteps"], ["BookSet", "PlantSmall"], ["BookSteps", "ChairGreen"], ["BookTable"]],
    lamps: ["LampGlobe", "LampChandelier", "LampCone"],
  },
  noodles: {
    counter: [["NoodleBar"]],
    behind: ["NoodleKitchen"],
    walls: ["Bench", "Fridge", "FrameWall", "PlantTall", "ShelfTins"],
    floor: [{ table: "TableLow", chair: "StoolLow", n: 4 }, { table: "TableRound", chair: "StoolSquare", n: 3 }, { table: "TableWide", chair: "StoolSquare", n: 4 }],
    windows: [["TableRound", "StoolSquare"], ["PlantBig", "Suitcases"], ["TableLow", "StoolLow"], ["PlantTall", "PlantBig"]],
    lamps: ["LampLantern", "LampCone", "LampFactory"],
  },
  laundry: {
    counter: [["CounterTile"], ["CounterSlat"]],
    behind: ["ShelfSoap", "ClothesRail"],
    walls: ["Washers", "Dryers", "Washers", "Dryers", "ShelfSoap", "Bench"],
    floor: ["FoldTable", "Bench", "FoldTable"],
    windows: [["Washers"], ["ClothesRail", "Basket"], ["FoldTable"], ["Dryers"]],
    lamps: ["LampTube"],
  },
  barber: {
    counter: [["CounterPanel"], ["CounterSlat"], ["CounterTile"]],
    behind: ["ShelfWine", "FrameWall"],
    walls: ["BarberStation", "BarberStation", "BarberMirror", "Bench", "CoatStand", "SofaDark"],
    floor: ["PlantBig"],
    windows: [["BarberChair", "PlantTall"], ["Bench", "PlantBig"], ["ChairLounge", "ChairLounge"], ["BarberChair"]],
    lamps: ["LampGlobe", "LampTube", "LampFactory"],
    sparse: 1,
  },
  hardware: {
    counter: [["CounterPanel"], ["CounterSlat"]],
    behind: ["ToolWallB", "ShelfPaint"],
    walls: ["ToolWallA", "ShelfPaint", "ShelfTools", "ToolWallB", "ShelfPaint", "Ladder"],
    floor: ["ToolTable", "ToolChest", "BroomBin", "Boxes", "Ladder"],
    windows: [["ToolTable"], ["Ladder", "ToolChest", "BroomBin"], ["ToolWallB"], ["ToolChest", "BroomBin", "Boxes"]],
    lamps: ["LampTube", "LampFactory"],
  },
  bakery: {
    counter: [["PastryCase", "CounterTile"], ["CounterPanel", "PastryCase"], ["PastryCase", "PastryCase"]],
    behind: ["BreadRack"],
    walls: ["BreadRack", "BaguetteBasket", "ShelfPacksA", "BreadRack", "Commode"],
    floor: [{ table: "TableCafe", chair: "ChairPainted", n: 2 }, "BaguetteBasket", "CakeStands"],
    windows: [["CakeStands", "BaguetteBasket"], ["BreadRack"], ["BaguetteBasket", "CakeStands", "BaguetteBasket"], ["CakeStands", "PlantSmall"]],
    lamps: ["LampCone", "LampGlobe"],
  },
  florist: {
    counter: [["CounterPanel"], ["CounterSlat"], ["CounterTile"]],
    behind: ["ShelfVases", "PlantSteps"],
    walls: ["PlantSteps", "FlowersA", "PlantTall", "FlowersB", "PlanterBox", "PlantBig", "ShelfVases"],
    floor: ["FlowersA", "PlanterBox", "FlowersB", "PlantBig"],
    windows: [["FlowersA", "PlantTall"], ["PlantSteps"], ["PlantBig", "FlowersB"], ["PlanterBox", "PlantTall", "PlantBig"]],
    lamps: ["LampCone", "LampGlobe", "LampFactory"],
  },
  antiques: {
    counter: [["CounterPanel"]],
    behind: ["ShelfVases", "Clock", "FrameWall"],
    walls: ["ShelfCurios", "Clock", "Commode", "FrameWall", "ShelfVases", "SofaCarved", "Commode", "DayBed"],
    floor: ["ChessTable", "Suitcases", "Bust", "ChairGreen", "ChairTub", "DayBed"],
    windows: [["Bust", "ChairGreen"], ["ChessTable", "Suitcases"], ["DayBed"], ["Clock", "ChairTub", "Suitcases"]],
    lamps: ["LampChandelier", "LampLantern", "LampGlobe"],
  },
  radio: {
    counter: [["CounterSlat"], ["CounterPanel"]],
    behind: ["ShelfRadios", "TvWall"],
    walls: ["TvWall", "ShelfRadios", "GuitarWall", "RecordBins", "ShelfRadios"],
    floor: ["RecordBins", "RadioTable", "ChairLounge", "RecordBins"],
    windows: [["TvWall"], ["RadioTable"], ["RecordBins"], ["GuitarWall", "ChairLounge"]],
    lamps: ["LampTube", "LampFactory", "LampCone"],
  },
};

const Q = Math.PI / 2;
const cache = new Map<string, Fitout>();

export function fitOut(s: Store): Fitout {
  const hit = cache.get(s.id);
  if (hit) return hit;
  const f = furnish(s);
  cache.set(s.id, f);
  return f;
}

function furnish(s: Store): Fitout {
  const r = mulberry32(s.seed + s.layout * 101);
  const k = KITS[s.brand.trade];
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const w = s.size - 0.3;
  const X = w / 2 - 0.04;
  const back = -ROOM_D + 0.12;
  const dx = doorX(s);
  const out: Fitout = { w, puts: [], rects: [], lamps: [], seats: [], keeper: { x: 0, z: 0, rot: 0 }, till: { x: 0, z: 0, rot: 0 }, browse: [], doorX: dx };
  /** Floor that must stay clear: the way in, the queue, behind the counter. */
  const clear: Rect[] = [{ x0: dx - 0.75, x1: dx + 0.75, z0: -2.4, z1: 0, h: 0 }];

  /** Footprint of a part (or a run of them) turned by quarter turns. */
  const rectOf = (part: ShopPart, x: number, z: number, rot: number): Rect => {
    const { lo, hi } = partInfo[part];
    const c = Math.cos(rot);
    const n = Math.sin(rot);
    const xs = [lo[0], hi[0]].flatMap((a) => [lo[2], hi[2]].map((b) => a * c + b * n));
    const zs = [lo[0], hi[0]].flatMap((a) => [lo[2], hi[2]].map((b) => -a * n + b * c));
    return { x0: x + Math.min(...xs), x1: x + Math.max(...xs), z0: z + Math.min(...zs), z1: z + Math.max(...zs), h: hi[1] };
  };
  const hits = (a: Rect, b: Rect, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;
  const inside = (a: Rect) => a.x0 > -X - 0.03 && a.x1 < X + 0.03 && a.z0 > back - 0.05 && a.z1 < -0.12;
  const free = (a: Rect, m = 0, mc = 0) => inside(a) && !out.rects.some((b) => hits(a, b, m)) && !clear.some((b) => hits(a, b, mc));
  const put = (part: ShopPart, x: number, z: number, rot: number, solid = true) => {
    const i = partInfo[part];
    out.puts.push({ part, x, z, rot, y: i.up ?? 0 });
    if (solid && !i.up) out.rects.push(rectOf(part, x, z, rot));
    for (const [sx, sz, a] of i.seats ?? []) out.seats.push({ x: x + sx * Math.cos(rot) + sz * Math.sin(rot), z: z - sx * Math.sin(rot) + sz * Math.cos(rot), rot: rot + a });
  };
  const width = (p: ShopPart) => partInfo[p].hi[0] - partInfo[p].lo[0];
  /** Put a part so its middle (not its origin) is `u` along a wall and its back is `gap` off it. */
  type Side = "back" | "left" | "right";
  const against = (side: Side, part: ShopPart, u: number, gap: number) => {
    const { lo, hi } = partInfo[part];
    const mid = (lo[0] + hi[0]) / 2;
    if (side === "back") return { x: u - mid, z: back + gap - lo[2], rot: 0 };
    if (side === "left") return { x: -X + gap - lo[2], z: u + mid, rot: Q };
    return { x: X - gap + lo[2], z: u - mid, rot: -Q };
  };

  // ---------- the counter ----------
  const row = pick(k.counter);
  const rowW = row.reduce((a, p) => a + width(p), 0) + (row.length - 1) * 0.06;
  const mode: Side = s.layout % 3 === 0 || rowW > 3.4 ? "back" : s.layout % 3 === 1 ? "left" : "right";
  const span = mode === "back" ? w : ROOM_D;
  const off = 1.55; // from the wall to the back of the counter
  const mid = mode === "back" ? Math.max(-(w - rowW) / 2 + 0.75, Math.min((w - rowW) / 2 - 0.75, (s.layout > 2 ? 1 : -1) * (w - rowW) * 0.3)) : Math.max(-ROOM_D + rowW / 2 + 0.7, -4.9);
  const centre = rowW > span - 1.4 ? (mode === "back" ? (w - rowW) / 2 * (s.layout > 2 ? 1 : -1) : mid) : mid;
  let u = centre - rowW / 2;
  let first: Spot | null = null;
  for (const p of row) {
    const at = against(mode, p, u + width(p) / 2, off);
    put(p, at.x, at.z, at.rot);
    if (!first || /Counter|Bar/.test(p)) first = at;
    u += width(p) + 0.06;
  }
  const face = first!;
  const step = (d: number): Spot => ({ x: face.x + Math.sin(face.rot) * d, z: face.z + Math.cos(face.rot) * d, rot: face.rot });
  out.keeper = step(-0.78);
  out.till = { ...step(1.0), rot: face.rot + Math.PI };
  const lane = (d: number, half: number) => {
    const c = step(d);
    const along = mode === "back" ? [rowW / 2, half] : [half, rowW / 2];
    const cx = mode === "back" ? centre : c.x;
    const cz = mode === "back" ? c.z : centre;
    clear.push({ x0: cx - along[0], x1: cx + along[0], z0: cz - along[1], z1: cz + along[1], h: 0 });
  };
  lane(-0.7, 0.3);
  lane(0.95, 0.42);
  if (row[0] === "NoodleBar") {
    clear.pop();
    for (const o of [-1.05, -0.35, 0.35, 1.05]) {
      const c = step(0.75);
      put("StoolMetal", c.x + (mode === "back" ? o : 0), c.z + (mode === "back" ? 0 : o), face.rot);
    }
  }
  // The wall behind it.
  let bu = centre - rowW / 2;
  for (let i = 0; i < 4; i++) {
    const p = k.behind[(i + s.layout) % k.behind.length];
    if (partInfo[p].hi[2] - partInfo[p].lo[2] > 0.72) continue;
    const at = against(mode, p, bu + width(p) / 2, 0.02);
    if (bu + width(p) > centre + rowW / 2 + 0.7) break;
    if (inside(rectOf(p, at.x, at.z, at.rot)) && !out.rects.some((b) => hits(rectOf(p, at.x, at.z, at.rot), b))) put(p, at.x, at.z, at.rot);
    bu += width(p) + 0.08;
  }

  // ---------- the window ----------
  const bay = s.size / 3;
  [-1, 0, 1].forEach((b) => {
    if (b === s.door) return;
    const group = k.windows[(s.display + (b === 1 && s.size === 9 ? 1 : 0)) % k.windows.length];
    const total = group.reduce((a, p) => a + width(p), 0) + 0.1 * (group.length - 1);
    const c = b * bay * 0.94;
    let x = Math.max(-X + 0.05, Math.min(X - total - 0.05, c - total / 2));
    for (const p of group) {
      const { lo, hi } = partInfo[p];
      const z = -0.3 - hi[2];
      const px = x - lo[0];
      if (free(rectOf(p, px, z, 0), 0.02, -0.1)) put(p, px, z, 0);
      x += hi[0] - lo[0] + 0.1;
    }
  });

  // ---------- along the walls ----------
  const list = [...k.walls];
  const from = Math.floor(r() * list.length);
  let n = from;
  for (const side of (s.layout % 2 ? ["left", "right", "back"] : ["right", "left", "back"]) as Side[]) {
    let at0 = side === "back" ? -X + 0.05 : back + 0.05;
    const end = side === "back" ? X : -1.25;
    let miss = 0;
    while (at0 < end && miss < list.length * 6) {
      const p = list[n % list.length];
      const a = against(side, p, at0 + width(p) / 2, 0.02);
      if (at0 + width(p) < end && free(rectOf(p, a.x, a.z, a.rot), 0.02)) {
        const chair = p === "BarberStation" || p === "BarberMirror";
        const cx = a.x + Math.sin(a.rot) * 1.12;
        const cz = a.z + Math.cos(a.rot) * 1.12;
        if (!chair || free(rectOf("BarberChair", cx, cz, a.rot + Math.PI), 0)) {
          put(p, a.x, a.z, a.rot);
          if (chair) put("BarberChair", cx, cz, a.rot + Math.PI);
          else if (partInfo[p].hi[1] > 1.2 && r() < 0.5) out.browse.push({ x: a.x + Math.sin(a.rot) * 0.85, z: a.z + Math.cos(a.rot) * 0.85, rot: a.rot + Math.PI });
          at0 += width(p) + (chair ? 0.5 : 0.06);
          n++;
          miss = 0;
          continue;
        }
      }
      miss++;
      n++;
      if (miss % list.length === 0) at0 += 0.25;
    }
  }
  for (const b of out.browse) clear.push({ x0: b.x - 0.3, x1: b.x + 0.3, z0: b.z - 0.3, z1: b.z + 0.3, h: 0 });

  // ---------- the middle ----------
  let placed = 0;
  const most = k.sparse ?? (s.size === 9 ? 6 : 3);
  for (let t = 0; t < 90 && placed < most; t++) {
    const it = k.floor[(placed + s.layout + (t >> 4)) % k.floor.length];
    const x = (r() - 0.5) * (w - 1.2);
    const z = -1.5 - r() * (ROOM_D - 3);
    if (typeof it === "string") {
      const rot = s.layout % 2 ? 0 : pick([Q, -Q, 0]);
      if (!free(rectOf(it, x, z, rot), 0.75, 0.05)) continue;
      put(it, x, z, rot);
    } else {
      const t0 = rectOf(it.table, x, z, 0);
      const reach = (t0.x1 - t0.x0) / 2 + 0.18;
      if (!free({ x0: x - reach - 0.35, x1: x + reach + 0.35, z0: z - reach - 0.35, z1: z + reach + 0.35, h: 0 }, 0.3, 0)) continue;
      put(it.table, x, z, 0);
      const a0 = r() * 6;
      for (let i = 0; i < it.n; i++) {
        const a = it.n === 2 ? (i ? Q : -Q) : a0 + (i * 2 * Math.PI) / it.n;
        put(it.chair, x + Math.sin(a) * reach, z + Math.cos(a) * reach, a + Math.PI, false);
      }
      out.rects.push({ x0: x - reach - 0.15, x1: x + reach + 0.15, z0: z - reach - 0.15, z1: z + reach + 0.15, h: 0.75 });
    }
    placed++;
  }

  // ---------- light ----------
  const lamp = k.lamps[(s.seed >> 3) % k.lamps.length];
  const cols = s.size === 9 ? [-0.29, 0.29] : [0];
  // Hung clear of the camera that follows you: a long cord starts above the ceiling, out of sight.
  const top = Math.max(ROOM_H, 2.75 - partInfo[lamp].lo[1]);
  for (const cx of lamp === "LampChandelier" && s.size === 9 ? [0] : cols)
    for (const cz of [-1.9, -5.2]) {
      const x = cx * w;
      out.puts.push({ part: lamp, x, y: top, z: cz, rot: 0 });
      out.lamps.push({ x, y: top + partInfo[lamp].lo[1] * 0.9, z: cz, power: s.size === 9 ? 1 : 1.25 });
    }
  return out;
}

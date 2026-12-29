import { mulberry32 } from "@/lib/rng";
import { FACES, SMALLS, SUITS, laysFor, type Finish, type Logo } from "./logos";
import type { ShopUnit } from "./plan";
import { TRADES, TRADE_IDS, type Trade } from "./trades";

/**
 * Who has which shop. Given every shop unit on the map, deals out trades, brands and looks so that no two
 * storefronts match: independents have a name, sign, colours, front and window of their own, and a few
 * chains repeat theirs across town, never close together. Knows nothing about streets: call `openStores`
 * with whatever units the map has. `audit` lists any that still look alike.
 */

/** How the sign is made and where it goes: on the fascia, standing on the canopy or along the awning. */
export type SignKind = "painted" | "raised" | "lightbox" | "neon" | "board" | "plate" | "canopy" | "awning";
/** How the front is built. `masonry` and `arch` are openings in the building's own wall (frontage.ts `openings`). */
export type FrontKind = "timber" | "steel" | "tiled" | "plain" | "bay" | "roller" | "masonry" | "arch" | "stone" | "glassbox" | "slat" | "deco";
export type AwningKind = "none" | "stripe" | "solid" | "scallop" | "flat";
export type FloorKind = "planks" | "checker" | "tiles" | "concrete" | "parquet";

/** What makes a brand recognisable; a chain's shops share one. */
export type Brand = {
  name: string;
  tag: string;
  trade: Trade;
  chain: boolean;
  paint: string;
  second: string;
  ink: string;
  logo: Logo;
  /** Colours of what is on its shelves. */
  packs: [string, string, string];
  joinery: string;
  walls: string;
  floor: FloorKind;
};
export type Store = ShopUnit & {
  brand: Brand;
  front: FrontKind;
  awning: AwningKind;
  /** Which third of the front the door is in: -1, 0 or 1. */
  door: -1 | 0 | 1;
  /** What the front itself is painted or made of, what the sign is lettered on, and in what. */
  sign: SignKind;
  shell: string;
  field: string;
  ink: string;
  /** A sign on a bracket over the pavement: none, round, square, a hanging shingle; and what is on it. */
  blade: 0 | 1 | 2 | 3;
  bladeArt: "icon" | "mono" | "name";
  /** A sign as tall as a storey, end on to the street. */
  tall: boolean;
  /** 0..1: how tall the glass is (the rest is fascia), and how big the sign on it. */
  rise: number;
  loud: number;
  signAt: -1 | 0 | 1;
  /** Which arrangement of its trade's window and room it has (fitout.ts). */
  layout: number;
  display: number;
};

const PAINTS = [
  "#7a2a22", "#1f3f36", "#22324d", "#2a2725", "#c28f2c", "#d8d1bf", "#4b2f45", "#2f5f66", "#a4512c", "#59643a", "#8a3b4a", "#3e5c86",
  "#e2b7a0", "#0f5c55", "#6b4a2b", "#b9c4b0", "#94321f", "#5d6b7a", "#d9a441", "#354a2c", "#c9707a", "#e8e2d2", "#1b1d24", "#7d9a94",
  "#b35a7a", "#4f7a4a", "#2b4fa0", "#d3622a", "#8c7fae", "#a8a39a",
];
const SECONDS = ["#efe6d0", "#d9b45a", "#1e2022", "#c94f34", "#2f6f73", "#7d2f3a", "#f2f0ea", "#38506b", "#b98a5a", "#5f7f4e"];
const PACKS = ["#c0392b", "#2e6da4", "#e0a526", "#3d8b57", "#7b4b94", "#d9682b", "#2aa198", "#c2537f", "#44515e", "#e6d9b8", "#8b5a2b", "#93b73e", "#5fa3c7", "#b3261e", "#f0c94a"];
const JOINERY = ["#8a6242", "#5b3d28", "#b58d62", "#d8cfbd", "#3a3431", "#6f7f78", "#a0764c", "#454b52", "#c7a77c"];
const WALLS = ["#e6dfcf", "#cfd8cf", "#d9c3ad", "#b7c4c9", "#ece8df", "#c9b7a3", "#8d9a8a", "#a9bcc0", "#d8b9ae", "#6d7f86", "#e3cf9f", "#7a5f58"];
const FLOORS: FloorKind[] = ["planks", "checker", "tiles", "concrete", "parquet"];
/** Most fronts are the colour of what they are made of; `null` is the shop's own paint, for the few that shout. */
const SHELLS: Record<FrontKind, (string | null)[]> = {
  timber: ["#1c1d1f", "#22302b", "#1f2a38", "#3c1f1f", "#e6e0d1", "#5a4632", "#76857a", "#2f4a43", null, null],
  bay: ["#1f2a38", "#e9e4d8", "#33423a", "#4a2c2a", "#22211f", null, null],
  steel: ["#1b1c1e", "#2c2f31", "#dcdcd8", "#54585a", null],
  tiled: ["#e7e4da", "#1f3d35", "#23282d", "#8f3a2a", "#b8c4bd", null],
  plain: ["#e4dfd3", "#c9c4b8", "#8d8a84", "#3a3b3c", "#d8c3a5", null],
  roller: ["#6d7276", "#3a3f42", "#b9bcb9", null],
  masonry: ["#1c1d1f", "#e9e4d6", "#24332d", "#2a2f38", null],
  arch: ["#1c1d1f", "#2b3a33", "#5a4632", "#e9e4d6"],
  stone: ["#cfc7b6", "#b9b2a4", "#99948b", "#dcd7cc"],
  glassbox: ["#1b1c1e", "#d9dcdc", "#4b4f52", "#efeee9"],
  slat: ["#9a6b42", "#6b452b", "#3a2a20", "#b98d5e"],
  deco: ["#151618", "#1f332c", "#3a1720", "#ddd5c0"],
};
const FRONTS = Object.keys(SHELLS) as FrontKind[];
/** Which signs a front can carry. */
const THIN = new Set(["poiret-one", "montserrat", "cormorant-garamond", "sacramento", "amatic-sc"]);
const SIGNS: Record<FrontKind, SignKind[]> = {
  timber: ["painted", "painted", "raised", "board", "awning"],
  bay: ["painted", "board", "plate", "raised"],
  steel: ["raised", "lightbox", "neon", "canopy", "board"],
  tiled: ["raised", "lightbox", "neon", "plate", "painted"],
  plain: ["raised", "raised", "lightbox", "awning", "plate", "painted"],
  roller: ["lightbox", "painted", "board", "neon"],
  masonry: ["board", "awning", "plate", "lightbox"],
  arch: ["board", "plate", "neon", "plate"],
  stone: ["raised", "raised", "painted", "awning"],
  glassbox: ["canopy", "canopy", "raised", "neon"],
  slat: ["raised", "neon", "raised", "board"],
  deco: ["neon", "raised", "raised"],
};
const FINISHES: Finish[] = ["flat", "flat", "flat", "flat", "shade", "outline", "two"];
export const LAYOUTS = 6;
export const DISPLAYS = 4;

/** Surnames nobody has, put together from halves, for the shops named after whoever runs them. */
const HEADS = ["Bram", "Tol", "Wex", "Quil", "Dor", "Fen", "Hal", "Jun", "Kes", "Lun", "Mar", "Nor", "Osk", "Pel", "Rud", "Sab", "Tam", "Ver", "Wil", "Yar", "Cob", "Ess", "Gar", "Ivo", "Zel"];
const TAILS = ["bury", "ick", "ona", "wen", "more", "stead", "lake", "ova", "field", "etti", "dale", "shaw", "ander", "low", "grove", "oux"];

/** Shops named after where they are, by the island's own districts and corners. */
const PLACES = ["Harbour", "Riverside", "Old Town", "Midtown", "Lakeside", "Corner", "Union", "Station", "Seaview", "Parkside", "Bridge Street", "Northside", "Southgate", "Quayside", "Hillcrest", "Market Row", "Eastbank", "Meadow", "Lighthouse", "Island", "Central", "Westgate", "Mill Lane", "Beacon", "Crescent", "Orchard", "Foundry", "Garrison", "Chapel Street", "Canal"];

type Chain = { name: string; tag: string; trade: Trade; paint: string; second: string; ink: string; sign: SignKind; logo: Logo };
const face = (id: string) => FACES.findIndex((f) => f.id === id);
/** The chains: same name, colours and sign wherever they are; the building, size, front and layout change. */
const CHAINS: Chain[] = [
  { name: "Kettle & Clover", tag: "coffee, properly", trade: "cafe", paint: "#14523f", second: "#f1e3b8", ink: "#f1e3b8", sign: "raised", logo: { face: face("fraunces"), small: 0, lay: "split", finish: "flat" } },
  { name: "Parsnip", tag: "everyday groceries", trade: "grocery", paint: "#e87722", second: "#fff4e0", ink: "#ffffff", sign: "lightbox", logo: { face: face("titan-one"), small: 5, lay: "line", finish: "flat" } },
  { name: "Sudsy's", tag: "wash · dry · go", trade: "laundry", paint: "#1c7fc0", second: "#ffd23f", ink: "#ffd23f", sign: "lightbox", logo: { face: face("pacifico"), small: 1, lay: "swash", finish: "flat" } },
  { name: "Big Ladle", tag: "noodles in five", trade: "noodles", paint: "#b3141c", second: "#ffd8a0", ink: "#ffe9c2", sign: "neon", logo: { face: face("righteous"), small: 1, lay: "line", finish: "open" } },
  { name: "Tack & Timber", tag: "hardware, since breakfast", trade: "hardware", paint: "#23272b", second: "#f0b51c", ink: "#f0b51c", sign: "board", logo: { face: face("alfa-slab-one"), small: 1, lay: "stack", finish: "flat" } },
];
/** Metres between two shops of one chain, at least; and between two shops of one trade. */
export const CHAIN_GAP = 140;
const TRADE_GAP = 34;

export const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

/** A few dozen paints, compared a million times while the shops are dealt out: each is read once. */
const read = new Map<string, [number, number, number]>();
const rgb = (hex: string) => {
  let c = read.get(hex);
  if (!c) read.set(hex, (c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));
  return c;
};
/** Two paints you would call the same colour from across the road. */
export const samePaint = (a: string, b: string) => {
  if (a === b) return true;
  const p = rgb(a);
  const q = rgb(b);
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 < 0.16 ** 2;
};
/** Contrast between two colours, 1 to 21, as the accessibility guidelines measure it. */
const contrast = (a: string, b: string) => {
  const l = (hex: string) => rgb(hex).reduce((s, v, i) => s + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i], 0.05);
  return Math.max(l(a), l(b)) / Math.min(l(a), l(b));
};
const INKS = ["#f3ead6", "#e7c873", "#ffffff", "#23211f", "#3d1210", "#14232d"];
/** Lettering that reads on a paint: any ink with enough contrast, or the best there is. */
const inksFor = (paint: string) => {
  const by = INKS.map((c) => ({ c, k: contrast(c, paint) })).sort((a, b) => b.k - a.k);
  const good = by.filter((e) => e.k >= 5.5);
  return (good.length ? good : by.slice(0, 1)).map((e) => e.c);
};

export function* openStores(units: ShopUnit[], seed = 1): Generator<void, Store[]> {
  const r = mulberry32(seed);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const shuffled = <T,>(a: readonly T[]) => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const dist = (a: ShopUnit, b: ShopUnit) => Math.hypot(a.x - b.x, a.z - b.z);
  const order = shuffled([...units].sort((a, b) => a.x - b.x || a.z - b.z));
  const out: Store[] = [];

  // Chains first, spread out: up to one shop in six.
  const perChain = Math.min(7, Math.floor(units.length / 6 / CHAINS.length));
  const given = new Map<string, Chain>();
  CHAINS.forEach((c) => {
    const mine: ShopUnit[] = [];
    for (const u of order) {
      if (mine.length >= perChain) break;
      if (given.has(u.id) || mine.some((m) => dist(m, u) < CHAIN_GAP) || order.some((o) => given.has(o.id) && dist(o, u) < TRADE_GAP)) continue;
      mine.push(u);
      given.set(u.id, c);
    }
  });

  const names = Object.fromEntries(TRADE_IDS.map((t) => [t, shuffled(TRADES[t].brands)])) as Record<Trade, string[]>;
  const surnames = shuffled(HEADS.flatMap((h) => TAILS.map((t) => h + t)));
  const places = shuffled(PLACES);
  const dress = (trade: Trade): Pick<Brand, "packs" | "joinery" | "walls" | "floor"> => {
    const p = shuffled(PACKS);
    const floors: FloorKind[] = trade === "laundry" || trade === "barber" ? ["checker", "tiles"] : trade === "noodles" || trade === "grocery" ? ["tiles", "concrete", "checker"] : FLOORS;
    return { packs: [p[0], p[1], p[2]], joinery: pick(JOINERY), walls: pick(WALLS), floor: pick(floors) };
  };
  const chainBrands = new Map(CHAINS.map(({ sign: _, ...c }) => [c.name, { ...c, chain: true, ...dress(c.trade) } satisfies Brand]));

  /** How often each typeface and front has been used: the least used goes next. */
  const used = new Map<string | number, number>();
  const use = (k: string | number) => used.set(k, (used.get(k) ?? 0) + 1);
  const rare = <T extends string | number>(list: readonly T[], near: Set<string | number>) => {
    const by = list.map((k) => ({ k, n: (used.get(k) ?? 0) + (near.has(k) ? 6 : 0) + r() * 1.6 })).sort((a, b) => a.n - b.n);
    return by[0].k;
  };

  const trades: Trade[] = [];
  for (const u of order) {
    const chain = given.get(u.id);
    const near = out.filter((s) => dist(s, u) < 75);
    // Trades come round in turn, so there are as many florists as laundries; never the same one next door.
    if (trades.length < TRADE_IDS.length) trades.push(...shuffled(TRADE_IDS));
    let trade: Trade;
    if (chain) trade = chain.trade;
    else {
      const taken = new Set([...near.filter((s) => dist(s, u) < TRADE_GAP).map((s) => s.brand.trade), ...order.filter((o) => given.has(o.id) && dist(o, u) < TRADE_GAP).map((o) => given.get(o.id)!.trade)]);
      const i = Math.max(0, trades.findIndex((t) => !taken.has(t)));
      trade = trades.splice(i, 1)[0];
    }
    let best: Store | null = null;
    let bestScore = Infinity;
    let name = "";
    if (!chain) {
      // Real streets are mostly surnames and places, with a joke here and there.
      const own = names[trade].length && r() < 0.4 ? names[trade].pop()! : null;
      const sur = own ? "" : surnames.pop()!;
      const end = pick(TRADES[trade].endings);
      const how = r();
      name = own ?? (how < 0.3 ? `${sur} ${end}` : how < 0.5 ? `${sur}'s` : how < 0.62 ? `${sur} & ${surnames.pop()!}` : how < 0.72 ? `${"ABCDEFGHJKLMNPRSTW"[Math.floor(r() * 18)]}. ${sur}` : `${places.pop() ?? sur} ${end}`);
    }
    // Try a few looks and keep the one least like any other shop, near ones above all.
    const nearFaces = new Set<string | number>(near.map((o) => o.brand.logo.face));
    const nearFronts = new Set<string | number>(near.map((o) => o.front));
    const faces = SUITS[trade].flatMap((h) => FACES.flatMap((f, i) => (f.hand === h ? [i] : [])));
    for (let k = 0; k < 90 && bestScore > 0; k++) {
      const paint = pick(PAINTS);
      const front = rare(FRONTS, nearFronts);
      let sign = pick(SIGNS[front]);
      const f = rare(faces, nearFaces);
      // Hairline letters vanish on cloth: those shops get the other sign their front can carry.
      if (sign === "awning" && THIN.has(FACES[f].id)) sign = SIGNS[front].find((k) => k !== "awning")!;
      const lays = laysFor(name || "x", f);
      // An awning's edge is long and low.
      const lay = sign === "awning" ? (lays.includes("spaced") && r() < 0.4 ? "spaced" : "line") : pick(lays);
      const hand = FACES[f].hand;
      const finish = hand === "fine" || lay === "oval" || lay === "block" || lay === "tiles" || lay === "spaced" ? "flat" : pick(FINISHES);
      const brand: Brand = chain
        ? chainBrands.get(chain.name)!
        : { name, tag: pick(TRADES[trade].tags), trade, chain: false, paint, second: pick(SECONDS.filter((c) => Math.abs(lum(c) - lum(paint)) > 0.25)), ink: pick(inksFor(paint)), logo: { face: f, small: Math.floor(r() * SMALLS), lay, finish }, ...dress(trade) };
      if (chain) sign = chain.sign;
      let awning: AwningKind = sign === "awning" ? pick(["solid", "stripe"] as const) : sign === "canopy" ? "flat" : r() < TRADES[trade].awning * 0.75 ? pick(["stripe", "solid", "scallop", "flat"] as const) : "none";
      if (front === "bay" || front === "glassbox" || (front === "arch" && awning !== "flat")) awning = sign === "canopy" ? "flat" : "none";
      const shell = chain && front !== "stone" && front !== "slat" ? (pick(SHELLS[front]) ?? chain.paint) : pick(SHELLS[front]) ?? paint;
      const store: Store = {
        ...u,
        brand,
        front,
        awning,
        door: pick([-1, 0, 1] as const),
        sign,
        ...letteredOn(brand, sign, shell, r()),
        shell,
        blade: r() < 0.42 ? 0 : pick([1, 2, 3] as const),
        bladeArt: pick(["icon", "mono", "name", "name"] as const),
        tall: !chain && r() < 0.13,
        rise: r(),
        loud: r(),
        signAt: pick([-1, 0, 0, 1] as const),
        layout: Math.floor(r() * LAYOUTS),
        display: Math.floor(r() * DISPLAYS),
      };
      let score = 0;
      for (const o of out) {
        if (score >= bestScore) break;
        const same = alike(store, o);
        if (o.brand.name === brand.name) score += (o.front === store.front && o.size === store.size ? 20 : 0) + (o.layout === store.layout ? 2 : 0);
        else {
          if (same >= ALIKE) score += 10;
          if (twins(store, o)) score += 10;
          if (o.brand.trade === trade && samePaint(o.brand.paint, brand.paint)) score += 1;
        }
        const d = dist(o, u);
        if (d < 75) score += (samePaint(o.brand.paint, brand.paint) ? 2 : 0) + (samePaint(o.shell, store.shell) ? 1 : 0) + (o.front === store.front ? 3 : 0) + (o.brand.logo.face === brand.logo.face ? 4 : 0) + (o.brand.logo.lay === brand.logo.lay ? 1 : 0) + (o.sign === sign ? 1 : 0) + (d < 16 && o.awning === store.awning && o.awning !== "none" ? 1 : 0);
      }
      if (score < bestScore) {
        bestScore = score;
        best = store;
      }
    }
    out.push(best!);
    use(best!.front);
    use(best!.brand.logo.face);
    yield;
  }
  return out;
}

/** What a sign is lettered on and in what colour: often the brand's own on something neutral, sometimes the other way round. */
function letteredOn(b: Brand, sign: SignKind, shell: string, roll: number): { field: string; ink: string } {
  let field = shell;
  if (sign === "neon") field = "#17181b";
  if (sign === "lightbox") field = b.chain || roll < 0.45 ? b.paint : roll < 0.8 ? "#f4f1e8" : "#1c1d1f";
  if (sign === "board") field = b.chain ? b.paint : roll < 0.35 ? "#23211f" : roll < 0.6 ? b.paint : roll < 0.8 ? "#ece5d3" : "#5b3f2a";
  if (sign === "plate") field = b.chain || roll < 0.5 ? b.paint : b.second;
  if (sign === "awning") field = b.paint;
  if (b.chain && contrast(b.ink, field) > 3) return { field, ink: b.ink };
  const own = [b.paint, b.second].filter((c) => contrast(c, field) > 4.2);
  const ink = own.length && roll * 7 % 1 < 0.6 ? own[0] : inksFor(field)[Math.floor(roll * 97) % inksFor(field).length];
  return { field, ink };
}

/** How many of the eight things you tell shops apart by two shops share. */
export function alike(a: Store, b: Store) {
  return (
    +(a.brand.trade === b.brand.trade) + +samePaint(a.shell, b.shell) + +(a.sign === b.sign) + +(a.brand.logo.face === b.brand.logo.face) +
    +(a.front === b.front) + +(a.awning === b.awning) + +(a.door === b.door && a.size === b.size) + +(a.brand.trade === b.brand.trade && a.display === b.display && a.layout === b.layout)
  );
}
/** The three things you see first: what it sells, its colour and how the front is built. Share all three and nothing else helps. */
export const twins = (a: Store, b: Store) => a.brand.trade === b.brand.trade && a.front === b.front && samePaint(a.shell, b.shell) && samePaint(a.brand.paint, b.brand.paint);
/** Two shops sharing this many look like the same shop. */
export const ALIKE = 5;

/** Every pair of storefronts that still matches: a name used twice, looks too close, or a chain with two shops near each other. */
export function audit(stores: Store[]) {
  const matches: string[] = [];
  const at = (s: Store) => `${s.brand.name} (${s.brand.trade}) at ${Math.round(s.x)},${Math.round(s.z)}`;
  const chains: Record<string, { shops: number; nearest: number }> = {};
  for (const s of stores) if (s.brand.chain) (chains[s.brand.name] ??= { shops: 0, nearest: Infinity }).shops++;
  stores.forEach((a, i) => {
    for (const b of stores.slice(i + 1)) {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (a.brand.name === b.brand.name) {
        if (!a.brand.chain) matches.push(`same name: ${at(a)} / ${at(b)}`);
        else {
          chains[a.brand.name].nearest = Math.min(chains[a.brand.name].nearest, Math.round(d));
          if (d < CHAIN_GAP) matches.push(`chain too close, ${Math.round(d)} m: ${at(a)} / ${at(b)}`);
          if (a.front === b.front && a.size === b.size) matches.push(`chain shops built the same: ${at(a)} / ${at(b)}`);
        }
      } else if (alike(a, b) >= ALIKE) matches.push(`look alike, ${alike(a, b)} of 8: ${at(a)} / ${at(b)}`);
      else if (twins(a, b)) matches.push(`same trade, colour and front: ${at(a)} / ${at(b)}`);
      else if (a.brand.trade === b.brand.trade && d < TRADE_GAP) matches.push(`same trade next door: ${at(a)} / ${at(b)}`);
    }
  });
  return { stores: stores.length, brands: new Set(stores.map((s) => s.brand.name)).size, chains, matches };
}

// ---------- the map's own list ----------
const open = new Map<string, Store>();
export function registerStores(list: Store[]) {
  for (const s of list) open.set(s.id, s);
}
export const storeOf = (u: ShopUnit) => open.get(u.id);
if (typeof window !== "undefined") Object.assign(window, { __stores: open, __storeAudit: (list?: Store[]) => audit(list ?? [...open.values()]) });

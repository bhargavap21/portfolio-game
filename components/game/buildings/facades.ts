import type { Face, Hole, Plan, Tier, WallKind } from "./plan";
import { NORMALS } from "./plan";

/**
 * The kinds of building that are more than a box with a window grid: canted bays, columns, fins, shutters,
 * gables, hipped and sawtooth roofs. Each `Kind` says what it is made of, how its storeys and bays run, and
 * builds what stands proud of its walls out of boxes and flat pieces (walls.ts draws them). Pure data.
 */

/** Stone, timber and metal pieces in the building's own frame. `mat`: plain painted trim, the wall's scan or the roof's. */
export type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; color: string; mat?: "wall" | "roof" };
export type Poly = { p: number[][]; color: string; mat?: "wall" | "roof" };
/** A window that isn't in a wall (a bay's, a dormer's), in the building's frame. */
export type Pane = { x: number; y: number; z: number; rot: number; w: number; h: number; kind: number; floor: number };
/** A name on the building itself, in the building's frame. */
export type Words = { text: string; face: string; x: number; y: number; z: number; rot: number; w: number; h: number; color: string; track?: number; down?: boolean; ground?: string; glow?: number };

export type KindName = "bayfront" | "brutal" | "ribbon" | "siding" | "gable" | "mission" | "civic" | "carpark" | "shed" | "grid" | "cinema" | "hotel";
type Skin = { wall: WallKind; tint: string; frame: string; trim: string; roof?: { wall: WallKind; tint: string }; accent?: string };
type Ctx = { p: Plan; r: () => number; streets: Face[]; main: Face; skin: Skin };
type Kind = {
  floors: [number, number];
  storey: number[];
  skins: Skin[];
  /** Ground floor in something else. */
  base?: { wall: WallKind; tint: string };
  parapet: number;
  /** `false`: a pitched roof, nothing stands on it. */
  flat: boolean;
  build: (c: Ctx) => void;
};

const slate = { wall: "slate" as const, tint: "#ffffff" };
const clay = { wall: "clay" as const, tint: "#ffffff" };

/** A tier's face: how long it is, and boxes, windows and points given along it (u), up it (y) and out from it (o). */
function faceOf(p: Plan, f: Face, ti: number) {
  const t: Tier = p.tiers[ti];
  const [nx, nz] = NORMALS[f];
  const half = (f < 2 ? t.w : t.d) / 2;
  const L = f < 2 ? t.d : t.w;
  const at = (u: number, y: number, o = 0) => [nx * (half + o) + nz * u, y, nz * (half + o) - nx * u];
  const box = (u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, color: string, mat?: Box["mat"]) => {
    const a = at(u0, 0, o0);
    const b = at(u1, 0, o1);
    p.boxes.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0, y1, z0: Math.min(a[2], b[2]), z1: Math.max(a[2], b[2]), color, mat });
  };
  const hole = (u: number, w: number, y0: number, h: number, foot: number, kind = 9, arch = 0, depth = 0.16) =>
    p.holes.push({ face: f, tier: ti, u0: u - w / 2, u1: u + w / 2, y0, y1: y0 + h, arch: arch || undefined, glass: { depth, kind, floor: foot } } satisfies Hole);
  /** The middles of `n` equal bays about `want` metres wide. */
  const bays = (want: number, margin = 0) => {
    const n = Math.max(1, Math.round((L - 2 * margin) / want));
    const w = (L - 2 * margin) / n;
    return { n, w, u: Array.from({ length: n }, (_, i) => -L / 2 + margin + (i + 0.5) * w) };
  };
  return { t, L, half, at, box, hole, bays, rot: Math.atan2(nx, nz), top: t.y0 + t.h };
}
type FaceKit = ReturnType<typeof faceOf>;
const eachFace = (c: Ctx, fn: (k: FaceKit, onStreet: boolean, f: Face, ti: number) => void) =>
  c.p.tiers.forEach((_, ti) => ([0, 1, 2, 3] as Face[]).forEach((f) => fn(faceOf(c.p, f, ti), c.streets.includes(f), f, ti)));
const floorsOf = (c: Ctx, t: Tier) => Array.from({ length: t.floors }, (_, k) => t.y0 + k * c.p.storey);

/** A band round the building, standing `out` from the wall. */
function band(c: Ctx, y0: number, y1: number, out: number, color: string, ti = 0) {
  for (const f of [0, 1, 2, 3] as Face[]) {
    const k = faceOf(c.p, f, ti);
    // The faces along x carry the corners.
    const e = f > 1 ? out : 0;
    k.box(-k.L / 2 - e, k.L / 2 + e, y0, y1, -0.05, out, color);
  }
}

/** A pitched roof over the top tier, ridge along the way `f` faces (so `f` has the gable end) or, `hip`, sloping on all four sides. */
function pitched(c: Ctx, f: Face, slope: number, eave: number, hip = false) {
  const { p } = c;
  const t = p.tiers[p.tiers.length - 1];
  const y = t.y0 + t.h;
  const alongX = f < 2;
  const run = (alongX ? t.d : t.w) / 2;
  const len = (alongX ? t.w : t.d) / 2;
  const rise = run * slope;
  const color = c.skin.roof?.tint ?? "#ffffff";
  // (along the ridge, across it, up) to the building's frame.
  const P = (a: number, b: number, h: number) => (alongX ? [a, h, b] : [b, h, a]);
  p.pitch = { rise, alongX, hip };
  const drop = eave * slope;
  const L = len + (hip ? eave : 0.22);
  const R = run + eave;
  const inset = hip ? Math.min(L, R) : 0;
  const poly = (q: number[][], mat: Poly["mat"], col = color) => {
    // Wound so that it faces up and out.
    const u = q[1].map((v, i) => v - q[0][i]);
    const v = q[2].map((w, i) => w - q[0][i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mid = q.reduce((s, a) => [s[0] + a[0], s[1] + a[1] - y, s[2] + a[2]], [0, 0, 0]);
    p.polys.push({ p: n[0] * mid[0] + n[1] * Math.abs(mid[1]) + n[2] * mid[2] < 0 ? [...q].reverse() : q, color: col, mat });
  };
  const top = y + rise;
  for (const e of [-1, 1]) poly([P(-L, e * R, y - drop), P(L, e * R, y - drop), P(L - inset, 0, top), P(-L + inset, 0, top)], "roof");
  if (hip) for (const e of [-1, 1]) poly([P(e * L, -R, y - drop), P(e * L, R, y - drop), P(e * (L - inset), 0, top)], "roof");
  else for (const e of [-1, 1]) poly([P(e * len, -run, y), P(e * len, run, y), P(e * len, 0, top)], "wall", "#ffffff");
  // Eaves: a gutter board and a soffit, and barge boards up a gable.
  const g = p.trim;
  const bx = (a0: number, a1: number, b0: number, b1: number, y0: number, y1: number) => p.boxes.push({ ...(alongX ? { x0: a0, x1: a1, z0: b0, z1: b1 } : { x0: b0, x1: b1, z0: a0, z1: a1 }), y0, y1, color: g });
  for (const e of [-1, 1]) {
    const b = [e * (run - 0.05), e * R].sort((m, n) => m - n);
    bx(-L, L, b[0], b[1], y - drop - 0.14, y - drop - 0.02);
    if (hip) {
      const a = [e * (len - 0.05), e * L].sort((m, n) => m - n);
      bx(a[0], a[1], -R, R, y - drop - 0.14, y - drop - 0.02);
    }
  }
  if (!hip)
    for (const e of [-1, 1])
      for (const s of [-1, 1]) {
        const a = e * (L + 0.02);
        const q = [P(a, s * R, y - drop - 0.26), P(a, s * R, y - drop + 0.03), P(a, 0, top + 0.03), P(a, 0, top - 0.26)];
        p.polys.push({ p: q, color: g }, { p: [...q].reverse(), color: g });
      }
  return { rise, top, P, len, run };
}

/** A round column, twelve sides. */
function column(k: FaceKit, u: number, y0: number, y1: number, o: number, rad: number, color: string, p: Plan) {
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = ((i + 1) / n) * Math.PI * 2;
    const q = (t: number, y: number, r: number) => k.at(u + Math.cos(t) * r, y, o + Math.sin(t) * r);
    p.polys.push({ p: [q(b, y0, rad), q(a, y0, rad), q(a, y1, rad * 0.86), q(b, y1, rad * 0.86)], color });
  }
  k.box(u - rad * 1.25, u + rad * 1.25, y0, y0 + 0.3, o - rad * 1.25, o + rad * 1.25, color);
  k.box(u - rad * 1.2, u + rad * 1.2, y1 - 0.28, y1, o - rad * 1.2, o + rad * 1.2, color);
}

/** A framed window: sill, lintel and jambs standing out from the wall. */
function framed(k: FaceKit, u: number, w: number, y0: number, h: number, color: string, how: "all" | "lintel" | "hood" | "sill", t = 0.12) {
  k.box(u - w / 2 - t, u + w / 2 + t, y0 - 0.12, y0, 0, 0.09, color);
  if (how === "sill") return;
  k.box(u - w / 2 - t, u + w / 2 + t, y0 + h, y0 + h + (how === "lintel" ? 0.26 : t), 0, how === "lintel" ? 0.03 : 0.06, color);
  if (how === "hood") k.box(u - w / 2 - t - 0.06, u + w / 2 + t + 0.06, y0 + h + 0.2, y0 + h + 0.3, 0, 0.2, color);
  if (how !== "lintel") for (const e of [-1, 1]) k.box(u + e * (w / 2 + t / 2) - t / 2, u + e * (w / 2 + t / 2) + t / 2, y0, y0 + h, 0, 0.05, color);
}

/** A bay of three windows standing out from the wall, floor on floor. */
function canted(c: Ctx, k: FaceKit, u: number, y0: number, floors: number, color: string) {
  const { p } = c;
  const S = p.storey;
  const pts: [number, number][] = [[-1.35, 0], [-0.72, 0.72], [0.72, 0.72], [1.35, 0]];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const q = (s: number, y: number, o = 0) => {
      const nu = (b[1] - a[1]) / L;
      const no = (b[0] - a[0]) / L;
      return k.at(u + a[0] + ((b[0] - a[0]) * s) / L - nu * o, y, a[1] + ((b[1] - a[1]) * s) / L + no * o);
    };
    const rect = (s0: number, s1: number, a0: number, a1: number, col = color, o = 0) => p.polys.push({ p: [q(s0, a0, o), q(s1, a0, o), q(s1, a1, o), q(s0, a1, o)], color: col });
    const m = i === 1 ? 0.16 : 0.14;
    for (let f = 0; f < floors; f++) {
      const y = y0 + f * S;
      const [w0, w1] = [y + 0.75, y + S - 0.5];
      rect(0, L, y, w0);
      rect(0, L, w1, y + S);
      rect(0, m, w0, w1);
      rect(L - m, L, w0, w1);
      // Panels under the window and a moulding between floors.
      rect(m, L - m, y + 0.2, w0 - 0.14, p.trim, 0.02);
      rect(-0.03, L + 0.03, y + S - 0.2, y + S - 0.06, p.trim, 0.05);
      const [cx, , cz] = q(L / 2, 0, -0.07);
      const [ex, , ez] = q(L / 2, 0, 1);
      p.panes.push({ x: cx, y: (w0 + w1) / 2, z: cz, rot: Math.atan2(ex - cx, ez - cz), w: L - 2 * m, h: w1 - w0, kind: 0, floor: y });
    }
  }
  const lid = (y: number, up: boolean, grow: number) => {
    const q = pts.map(([a, b]) => k.at(u + a * (1 + grow), y, b ? b + grow : 0));
    p.polys.push({ p: up ? q : [...q].reverse(), color: p.trim }, { p: up ? [...q].reverse() : q, color: p.trim });
  };
  lid(y0, false, 0.06);
  lid(y0 + floors * S, true, 0.1);
}

const NAMES = {
  hotel: ["HOTEL MARLOW", "THE ALDER", "HOTEL CORVO", "HOTEL SENNA", "THE WINDROSE", "HOTEL ORLA"],
  cinema: ["LUMEN", "TIVERA", "ORBITA", "REVELLO", "ARGENTA", "MIRADO"],
  civic: ["PUBLIC LIBRARY", "ISLAND SAVINGS", "CUSTOMS HOUSE", "TOWN ARCHIVE", "POST OFFICE", "ASSAY OFFICE", "HARBOUR BOARD", "MUSIC HALL"],
  shed: ["COLD STORE No 4", "ISLAND FREIGHT", "ROPE & SAIL", "BOAT REPAIRS", "TIMBER WHARF", "ICE WORKS"],
};
/** Each name once, in the order the buildings are planned. */
const next = { hotel: 0, cinema: 0, civic: 0, shed: 0 };
const nameFor = (k: keyof typeof NAMES) => NAMES[k][next[k]++ % NAMES[k].length];

export const KINDS: Record<KindName, Kind> = {
  // Painted terraces with bay windows, a heavy cornice or a slate mansard with dormers.
  bayfront: {
    floors: [2, 4], storey: [3.2, 3.4], parapet: 0.5, flat: true,
    skins: [
      { wall: "siding", tint: "#8fa7b0", frame: "#f1eee4", trim: "#f1eee4", accent: "#dfe6e4" },
      { wall: "siding", tint: "#d8b98a", frame: "#f4efe2", trim: "#f4efe2", accent: "#e9d6b4" },
      { wall: "paintedbrick", tint: "#5d6f62", frame: "#ece4cf", trim: "#ece4cf", accent: "#7d9080" },
      { wall: "redbrick", tint: "#e2c4b8", frame: "#2b3331", trim: "#cbbda2", accent: "#cbbda2" },
      { wall: "siding", tint: "#b77f74", frame: "#f2ebe0", trim: "#f2ebe0", accent: "#cf9d92" },
    ],
    build: (c) => {
      const { p, r } = c;
      const mansard = r() < 0.5;
      eachFace(c, (k, onStreet) => {
        const { u, n } = k.bays(onStreet ? 3.6 : 3.6, 0.3);
        const first = r() < 0.5 ? 0 : 1;
        u.forEach((x, i) => {
          if (onStreet && (n < 3 ? i === first % n : i % 2 === (n % 2 ? 0 : first))) return canted(c, k, x, k.t.y0 + 0.2, k.t.floors, c.skin.accent!);
          for (const y of floorsOf(c, k.t)) {
            if (!onStreet && r() < 0.3) continue;
            k.hole(x, 1, y + 0.75, 1.85, y, 0);
            framed(k, x, 1, y + 0.75, 1.85, p.trim, "hood");
          }
        });
      });
      const top = p.tiers[0].y0 + p.tiers[0].h;
      band(c, top + 0.1, top + 0.34, 0.16, p.trim);
      band(c, top + 0.34, top + 0.56, 0.42, p.trim);
      if (mansard) {
        const t = p.tiers[0];
        const y = top + 0.56;
        const [X, Z] = [t.w / 2 - 0.05, t.d / 2 - 0.05];
        const [ix, iz] = [X - 0.9, Z - 0.9];
        const q = (a: number[][]) => p.polys.push({ p: a, color: "#ffffff", mat: "roof" });
        q([[-X, y, Z], [X, y, Z], [ix, y + 2.5, iz], [-ix, y + 2.5, iz]]);
        q([[X, y, -Z], [-X, y, -Z], [-ix, y + 2.5, -iz], [ix, y + 2.5, -iz]]);
        q([[X, y, Z], [X, y, -Z], [ix, y + 2.5, -iz], [ix, y + 2.5, iz]]);
        q([[-X, y, -Z], [-X, y, Z], [-ix, y + 2.5, iz], [-ix, y + 2.5, -iz]]);
        p.boxes.push({ x0: -ix - 0.12, x1: ix + 0.12, y0: y + 2.42, y1: y + 2.6, z0: -iz - 0.12, z1: iz + 0.12, color: p.trim });
        for (const f of c.streets) {
          const k = faceOf(p, f, 0);
          for (const x of k.bays(3.6, 0.3).u) {
            k.box(x - 0.68, x + 0.68, y + 0.25, y + 1.95, -0.85, -0.12, p.trim);
            k.box(x - 0.8, x + 0.8, y + 1.95, y + 2.08, -0.95, 0.02, p.trim);
            const [px, , pz] = k.at(x, 0, -0.1);
            p.panes.push({ x: px, y: y + 1.12, z: pz, rot: k.rot, w: 1.04, h: 1.4, kind: 0, floor: y - 0.3 });
          }
        }
        p.roofY = y + 2.6;
        p.roofSkin = slate;
      }
    },
  },
  // Raw concrete: a deep grid of fins, and a blank storey hanging over the top.
  brutal: {
    floors: [5, 13], storey: [3.2, 3.4], parapet: 0.9, flat: true,
    skins: [
      { wall: "concrete", tint: "#cfcac0", frame: "#2a2420", trim: "#b3aea4" },
      { wall: "concrete", tint: "#b5a894", frame: "#1f2022", trim: "#a09480" },
      { wall: "concrete", tint: "#a9adad", frame: "#33363a", trim: "#939797" },
    ],
    build: (c) => {
      const { p, r } = c;
      const want = [2.5, 3, 3.75][Math.floor(r() * 3)];
      const across = r() < 0.5;
      eachFace(c, (k, onStreet) => {
        const { u, w, n } = k.bays(want);
        for (const y of floorsOf(c, k.t)) {
          u.forEach((x) => {
            if (!onStreet && r() < 0.15) return;
            k.hole(x, w - 0.5, y + 0.95, 1.75, y, 5);
          });
          if (across) k.box(-k.L / 2, k.L / 2, y + 0.55, y + 0.9, 0, 0.6, p.trim, "wall");
          else k.box(-k.L / 2, k.L / 2, y - 0.12, y + 0.2, 0, 0.3, p.trim, "wall");
        }
        if (!across || onStreet) for (let i = 0; i <= n; i++) k.box(Math.max(-k.L / 2, -k.L / 2 + i * w - 0.17), Math.min(k.L / 2, -k.L / 2 + i * w + 0.17), k.t.y0, k.top, 0, across ? 0.35 : 0.62, p.trim, "wall");
      });
      p.tiers.forEach((t, i) => {
        const y = t.y0 + t.h;
        const o = 0.75;
        p.boxes.push({ x0: -t.w / 2 - o, x1: t.w / 2 + o, y0: y - 0.1, y1: y + (i === p.tiers.length - 1 ? 1.7 : 0.9), z0: -t.d / 2 - o, z1: t.d / 2 + o, color: p.tint, mat: "wall" });
      });
      p.parapet = 0;
      p.roofY = p.tiers[p.tiers.length - 1].y0 + p.tiers[p.tiers.length - 1].h + 1.7;
    },
  },
  // Post-war offices: glass in long strips with coloured panels between, under a thin flat lid.
  ribbon: {
    floors: [3, 12], storey: [3.3, 3.6], parapet: 0.5, flat: true,
    skins: [
      { wall: "tile", tint: "#5f9a94", frame: "#c9cdcc", trim: "#e4e3dc" },
      { wall: "tile", tint: "#d9a441", frame: "#d5d6d2", trim: "#eceae2" },
      { wall: "tile", tint: "#e8e6df", frame: "#33383b", trim: "#33383b" },
      { wall: "paintedbrick", tint: "#f0ece2", frame: "#26292b", trim: "#b9b6ae" },
      { wall: "tile", tint: "#4d6b8a", frame: "#c4c9cc", trim: "#dfe0dc" },
      { wall: "mixedbrick", tint: "#ffffff", frame: "#e6e3da", trim: "#e6e3da" },
    ],
    build: (c) => {
      const { p, r } = c;
      const ends = r() < 0.5 ? 0.3 : 1.6;
      const fins = r() < 0.4;
      eachFace(c, (k, onStreet) => {
        const side = onStreet ? ends : 2.2;
        const { u, w, n } = k.bays(1.6, side);
        for (const y of floorsOf(c, k.t)) {
          // Panes edge to edge: one strip.
          u.forEach((x) => k.hole(x, w - 0.012, y + 1.05, p.storey - 1.55, y, 9, 0, 0.12));
          k.box(-k.L / 2 + side, k.L / 2 - side, y + 0.95, y + 1.05, 0, 0.12, p.trim);
          k.box(-k.L / 2 + side, k.L / 2 - side, y + p.storey - 0.5, y + p.storey - 0.42, 0, 0.12, p.trim);
        }
        if (fins && onStreet) for (let i = 0; i <= n; i++) k.box(-k.L / 2 + side + i * w - 0.04, -k.L / 2 + side + i * w + 0.04, k.t.y0 + 0.3, k.top - 0.2, 0, 0.24, p.trim);
      });
      p.tiers.forEach((t) => {
        const y = t.y0 + t.h + p.parapet;
        p.boxes.push({ x0: -t.w / 2 - 0.7, x1: t.w / 2 + 0.7, y0: y - 0.16, y1: y + 0.1, z0: -t.d / 2 - 0.7, z1: t.d / 2 + 0.7, color: p.trim });
      });
    },
  },
  // Weatherboard houses over a shop, gable to the street, shutters.
  siding: {
    floors: [1, 2], storey: [2.9, 3.1], parapet: 0, flat: false,
    skins: [
      { wall: "siding", tint: "#f3f1ea", frame: "#ffffff", trim: "#ffffff", roof: slate, accent: "#22382f" },
      { wall: "siding", tint: "#9fb3a4", frame: "#ffffff", trim: "#f7f4ea", roof: slate, accent: "#30473c" },
      { wall: "siding", tint: "#c2574a", frame: "#ffffff", trim: "#f7f4ea", roof: { wall: "metal", tint: "#6b7073" }, accent: "#f7f4ea" },
      { wall: "siding", tint: "#e6cf93", frame: "#ffffff", trim: "#fbf8ee", roof: slate, accent: "#3f5a6b" },
      { wall: "siding", tint: "#4c5d6e", frame: "#f5f3ec", trim: "#f5f3ec", roof: { wall: "metal", tint: "#3c4043" }, accent: "#c9b27a" },
      { wall: "boards", tint: "#3b3a38", frame: "#d9d5ca", trim: "#2b2a29", roof: { wall: "metal", tint: "#2f3234" }, accent: "#3b3a38" },
    ],
    build: (c) => {
      const { p, r } = c;
      const shut = r() < 0.6;
      eachFace(c, (k, onStreet) => {
        for (const x of k.bays(2.6, 0.4).u)
          for (const y of floorsOf(c, k.t)) {
            if (!onStreet && r() < 0.4) continue;
            k.hole(x, 0.95, y + 0.75, 1.6, y, 0);
            framed(k, x, 0.95, y + 0.75, 1.6, p.trim, "all", 0.13);
            if (shut && onStreet)
              for (const e of [-1, 1]) {
                const m = x + e * 0.83;
                k.box(m - 0.2, m + 0.2, y + 0.7, y + 2.4, 0, 0.05, c.skin.accent!);
                k.box(m - 0.14, m + 0.14, y + 0.78, y + 1.5, 0.05, 0.065, c.skin.accent!);
                k.box(m - 0.14, m + 0.14, y + 1.6, y + 2.32, 0.05, 0.065, c.skin.accent!);
              }
          }
        for (const e of [-1, 1]) k.box(e * (k.L / 2 - 0.09) - 0.09, e * (k.L / 2 - 0.09) + 0.09, k.t.y0, k.top, 0, 0.04, p.trim);
      });
      const roof = pitched(c, c.main, 0.62 + r() * 0.35, 0.45);
      // A little window or a vent up in the gable.
      const k = faceOf(p, c.main, 0);
      const y = k.top + roof.rise * 0.22;
      const [x, , z] = k.at(0, 0, 0.03);
      p.panes.push({ x, y: y + 0.6, z, rot: k.rot, w: 0.9, h: 1.2, kind: 0, floor: y - 0.6 });
      framed(k, 0, 0.9, y, 1.2, p.trim, "all", 0.12);
    },
  },
  // Tall narrow brick fronts with a stepped gable and a steep roof behind.
  gable: {
    floors: [2, 4], storey: [3.1, 3.3], parapet: 0, flat: false,
    skins: [
      { wall: "redbrick", tint: "#d9b6a6", frame: "#f3efe4", trim: "#e3dac4", roof: clay },
      { wall: "mixedbrick", tint: "#ffffff", frame: "#f3efe4", trim: "#ddd3bd", roof: slate },
      { wall: "darkbrick", tint: "#c8c0b8", frame: "#f1ede2", trim: "#d9d2c2", roof: clay },
      { wall: "paintedbrick", tint: "#efe9dc", frame: "#23352f", trim: "#d8cfbb", roof: slate },
      { wall: "tanbrick", tint: "#f0dcc0", frame: "#4a2320", trim: "#efe5cf", roof: slate },
    ],
    build: (c) => {
      const { p, r } = c;
      const arch = r() < 0.4 ? 0.2 : 0;
      eachFace(c, (k, onStreet) => {
        for (const x of k.bays(2.3, 0.5).u)
          floorsOf(c, k.t).forEach((y, i) => {
            if (!onStreet && r() < 0.4) return;
            const h = 2.05 - i * 0.15;
            k.hole(x, 1.05, y + 0.6, h, y, 0, arch);
            if (arch) k.box(x - 0.6, x + 0.6, y + 0.48, y + 0.6, 0, 0.08, p.trim);
            else framed(k, x, 1.05, y + 0.6, h, p.trim, "lintel", 0.08);
          });
      });
      const roof = pitched(c, c.main, 1.05, 0.05);
      const f = c.main;
      const k = faceOf(p, f, 0);
      const steps = 5;
      const w = k.L / 2;
      // The gable stands above the roof in steps, each with a stone cap.
      for (let i = 0; i < steps; i++) {
        const u = w * (1 - i / steps);
        const y0 = k.top + (roof.rise * i) / steps;
        const y1 = k.top + (roof.rise * (i + 1)) / steps + 0.25;
        k.box(-u, u, i ? y0 + 0.25 : y0, y1, -0.4, 0.012, "#ffffff", "wall");
        const inner = i + 1 < steps ? w * (1 - (i + 1) / steps) : 0;
        for (const e of [-1, 1]) k.box(Math.min(e * u, e * inner), Math.max(e * u, e * inner), y1, y1 + 0.12, -0.45, 0.07, p.trim);
      }
      const y = k.top + roof.rise * 0.3;
      const [x, , z] = k.at(0, 0, 0.03);
      p.panes.push({ x, y: y + 0.75, z, rot: k.rot, w: 0.95, h: 1.5, kind: 0, floor: y - 0.6 });
      framed(k, 0, 0.95, y, 1.5, p.trim, "all", 0.1);
    },
  },
  // Lime-washed walls, arched windows, iron balconies, a low tiled roof with deep eaves.
  mission: {
    floors: [1, 3], storey: [3.4, 3.7], parapet: 0, flat: false,
    skins: [
      { wall: "plaster", tint: "#f4eee0", frame: "#4d3426", trim: "#6a4a34", roof: clay, accent: "#5c7a72" },
      { wall: "plaster", tint: "#e0a970", frame: "#3f4d3c", trim: "#8a5a38", roof: clay, accent: "#3f5a48" },
      { wall: "plaster", tint: "#cf8a72", frame: "#f0e8d8", trim: "#7a4a38", roof: clay, accent: "#e9dcc4" },
      { wall: "plaster", tint: "#eadfa8", frame: "#2d4a5a", trim: "#7a6340", roof: clay, accent: "#2d4a5a" },
    ],
    build: (c) => {
      const { p, r } = c;
      eachFace(c, (k, onStreet) => {
        const { u } = k.bays(3.1, 0.4);
        for (const [i, x] of u.entries())
          floorsOf(c, k.t).forEach((y, fl) => {
            if (!onStreet && r() < 0.45) return;
            const tall = onStreet && fl === 0 && i % 2 === 0;
            const y0 = tall ? y + 0.12 : y + 0.8;
            const h = tall ? 2.65 : 1.9;
            k.hole(x, 1.1, y0, h, y, 6, 0.45);
            if (tall) {
              // A balcony of iron rods.
              k.box(x - 0.95, x + 0.95, y - 0.02, y + 0.1, 0, 0.75, p.trim);
              k.box(x - 0.95, x + 0.95, y + 1.05, y + 1.1, 0.7, 0.75, "#1b1c1e");
              for (let j = 0; j <= 14; j++) k.box(x - 0.95 + (j * 1.88) / 14, x - 0.93 + (j * 1.88) / 14, y + 0.1, y + 1.05, 0.715, 0.735, "#1b1c1e");
              for (const e of [-1, 1]) for (let j = 1; j < 5; j++) k.box(x + e * 0.94 - 0.01, x + e * 0.94 + 0.01, y + 0.1, y + 1.05, j * 0.15, j * 0.15 + 0.02, "#1b1c1e");
              for (const e of [-1, 1]) k.box(x + e * 0.94 - 0.015, x + e * 0.94 + 0.015, y + 1.05, y + 1.1, 0, 0.72, "#1b1c1e");
            } else if (onStreet) {
              for (const e of [-1, 1]) for (let j = 0; j < 7; j++) k.box(x + e * 0.86 - 0.25, x + e * 0.86 + 0.25, y0 + 0.02 + j * 0.21, y0 + 0.19 + j * 0.21, 0, 0.05, c.skin.accent!);
              k.box(x - 0.7, x + 0.7, y0 - 0.1, y0, 0, 0.1, p.trim);
            }
          });
      });
      pitched(c, c.main, 0.42, 0.8, true);
      // Rafter ends under the eaves.
      for (const f of [0, 1, 2, 3] as Face[]) {
        const k = faceOf(p, f, p.tiers.length - 1);
        for (let x = -k.L / 2 + 0.3; x < k.L / 2; x += 0.8) k.box(x - 0.06, x + 0.06, k.top - 0.66, k.top - 0.48, 0, 0.7, p.trim);
      }
    },
  },
  // A bank or a library: columns two storeys high, a pediment, its name cut in the frieze.
  civic: {
    floors: [2, 2], storey: [4.2, 4.6], parapet: 1.1, flat: true,
    base: { wall: "stone", tint: "#e6dcc6" },
    skins: [
      { wall: "stone", tint: "#f2e9d6", frame: "#2f3b38", trim: "#e3d9c2" },
      { wall: "stone", tint: "#dcd9d0", frame: "#3a2e24", trim: "#d2cec2" },
      { wall: "redbrick", tint: "#d8b8ab", frame: "#2a332f", trim: "#e6dcc6" },
    ],
    build: (c) => {
      const { p, r } = c;
      const name = nameFor("civic");
      eachFace(c, (k, onStreet, f) => {
        const { u, w, n } = k.bays(3.75, 0.4);
        for (const x of u)
          floorsOf(c, k.t).forEach((y, fl) => {
            if (!onStreet && r() < 0.3) return;
            const h = fl ? 2.3 : 3.2;
            k.hole(x, 1.5, y + 0.6, h, y, 3);
            framed(k, x, 1.5, y + 0.6, h, p.trim, fl ? "all" : "hood", 0.16);
          });
        const grand = f === c.main;
        for (let i = 0; i <= n; i++) {
          const x = -k.L / 2 + 0.4 + i * w;
          if (grand) column(k, x, k.t.y0 + 0.16, k.top - 0.3, 0.42, 0.34, p.trim, p);
          else k.box(x - 0.32, x + 0.32, k.t.y0 + 0.16, k.top - 0.3, 0, 0.16, p.trim);
        }
        if (grand) {
          k.box(-k.L / 2, k.L / 2, k.t.y0 - 0.2, k.t.y0 + 0.16, 0, 0.9, p.trim);
          k.box(-k.L / 2, k.L / 2, k.top - 0.3, k.top + 0.75, -0.1, 0.86, p.trim);
          k.box(-k.L / 2 - 0.2, k.L / 2 + 0.2, k.top + 0.75, k.top + 1, -0.2, 1.1, p.trim);
          const rise = k.L * 0.17;
          const y = k.top + 1;
          for (const o of [0.8, -0.1]) p.polys.push({ p: [k.at(-k.L / 2, y, o), k.at(k.L / 2, y, o), k.at(0, y + rise, o)], color: o > 0 ? p.tint : p.trim, mat: o > 0 && p.wall === "stone" ? "wall" : undefined });
          p.polys.push({ p: [k.at(k.L / 2, y, -0.1), k.at(-k.L / 2, y, -0.1), k.at(0, y + rise, -0.1)], color: p.trim });
          for (const e of [-1, 1]) {
            const q = (a: number, b: number, o: number) => k.at(e * a, b, o);
            const E = k.L / 2 + 0.25;
            const quads = [[q(E, y, 1.1), q(0, y + rise + 0.05, 1.1), q(0, y + rise + 0.32, 1.1), q(E, y + 0.27, 1.1)], [q(E, y + 0.27, 1.1), q(0, y + rise + 0.32, 1.1), q(0, y + rise + 0.32, -0.15), q(E, y + 0.27, -0.15)], [q(E, y, 1.1), q(0, y + rise + 0.05, 1.1), q(0, y + rise + 0.05, 0.8), q(E, y, 0.8)]];
            for (const a of quads) p.polys.push({ p: a, color: p.trim }, { p: [...a].reverse(), color: p.trim });
          }
          const [x, , z] = k.at(0, 0, 0.875);
          p.words.push({ text: name, face: "cinzel", x, y: k.top + 0.25, z, rot: k.rot, w: k.L * 0.72, h: 0.55, color: "#3a332a", track: 0.14 });
        }
      });
      const top = p.tiers[0].y0 + p.tiers[0].h;
      band(c, top - 0.05, top + 0.2, 0.2, p.trim);
      band(c, top + 0.72, top + 0.9, 0.34, p.trim);
    },
  },
  // A multi-storey car park: slabs, parapets, columns, dark in between.
  carpark: {
    floors: [3, 5], storey: [3], parapet: 0, flat: true,
    skins: [
      { wall: "concrete", tint: "#c6c3ba", frame: "#8d949a", trim: "#aeaaa0" },
      { wall: "concrete", tint: "#d8d3c6", frame: "#8d949a", trim: "#c08a2e" },
    ],
    build: (c) => {
      const { p, r } = c;
      const slats = r() < 0.5;
      const t = p.tiers[0];
      for (let i = 0; i <= t.floors; i++) {
        const y = t.y0 + i * p.storey;
        p.boxes.push({ x0: -t.w / 2, x1: t.w / 2, y0: y - 0.3, y1: y + 0.04, z0: -t.d / 2, z1: t.d / 2, color: p.tint, mat: "wall" });
      }
      eachFace(c, (k) => {
        const { w, n } = k.bays(5);
        for (let i = 0; i <= n; i++) {
          const x = Math.min(k.L / 2 - 0.2, Math.max(-k.L / 2 + 0.2, -k.L / 2 + i * w));
          k.box(x - 0.2, x + 0.2, k.t.y0, k.top, -0.5, -0.1, p.tint, "wall");
        }
        for (let i = 0; i <= k.t.floors; i++) {
          const y = k.t.y0 + i * p.storey;
          if (slats && i < k.t.floors) for (let j = 0; j < 5; j++) k.box(-k.L / 2, k.L / 2, y + 0.1 + j * 0.26, y + 0.24 + j * 0.26, -0.02, 0.05, p.trim);
          else k.box(-k.L / 2, k.L / 2, y, y + 1.05, -0.14, 0.02, i % 2 ? p.tint : p.trim, "wall");
        }
        // Strip lights on each deck's ceiling, seen from the street.
        for (let i = 0; i < k.t.floors; i++) k.box(-k.L / 2 + 1.5, k.L / 2 - 1.5, k.t.y0 + (i + 1) * p.storey - 0.36, k.t.y0 + (i + 1) * p.storey - 0.31, -2.4, -2.28, "#fff6df");
      });
      // The stair tower at one corner, with a P on it.
      const k = faceOf(p, c.main, 0);
      k.box(k.L / 2 - 2.6, k.L / 2 + 0.05, k.t.y0, k.top + 2.4, -2.6, 0.12, p.tint, "wall");
      const [x, , z] = k.at(k.L / 2 - 1.28, 0, 0.14);
      p.words.push({ text: "P", face: "archivo-black", x, y: k.top + 0.9, z, rot: k.rot, w: 1.7, h: 1.7, color: "#f5f3ea", ground: "#1d4f9c", glow: 0.8 });
      p.bare = true;
    },
  },
  // Tin sheds with a sawtooth or a low gabled roof.
  shed: {
    floors: [1, 1], storey: [3.4, 4.2], parapet: 0, flat: false,
    skins: [
      { wall: "metal", tint: "#8fa3a8", frame: "#e8e6de", trim: "#59666a", roof: { wall: "metal", tint: "#9aa0a0" } },
      { wall: "metal", tint: "#a8503c", frame: "#2a2c2e", trim: "#6e3427", roof: { wall: "metal", tint: "#7d5144" } },
      { wall: "metal", tint: "#4f6f5a", frame: "#e8e6de", trim: "#35493c", roof: { wall: "metal", tint: "#8c9490" } },
      { wall: "metal", tint: "#d8d4c6", frame: "#2f4a6b", trim: "#2f4a6b", roof: { wall: "metal", tint: "#a9aca8" } },
      { wall: "mixedbrick", tint: "#ffffff", frame: "#3a4a44", trim: "#8a857a", roof: { wall: "metal", tint: "#7b8183" } },
    ],
    build: (c) => {
      const { p, r } = c;
      const saw = r() < 0.55;
      const t = p.tiers[0];
      const y = t.y0 + t.h;
      eachFace(c, (k, _s, f) => {
        for (const x of k.bays(3, 0.4).u) k.hole(x, 2.3, k.top - 1.7, 1.1, k.top - 2.6, 3);
        if (f === c.main) {
          const [x, , z] = k.at(0, 0, 0.04);
          p.words.push({ text: nameFor("shed"), face: r() < 0.5 ? "staatliches" : "special-elite", x, y: k.t.y0 + 0.95, z, rot: k.rot, w: k.L * 0.62, h: 1, color: p.wall === "metal" && p.tint === "#d8d4c6" ? "#2f4a6b" : "#ece7d8", track: 0.05 });
        }
      });
      band(c, y - 0.12, y + 0.06, 0.1, p.trim);
      if (!saw) return void pitched(c, c.main, 0.38, 0.35);
      // Teeth across the building: glass to the north, tin to the south.
      const n = Math.round(t.w / 5);
      const w = t.w / n;
      const rise = 1.9;
      for (let i = 0; i < n; i++) {
        const [x0, x1] = [-t.w / 2 + i * w, -t.w / 2 + (i + 1) * w];
        const Z = t.d / 2 + 0.1;
        p.polys.push({ p: [[x0, y, Z], [x1, y, Z], [x0, y + rise, Z - 0.1]].map(([a, b, d]) => [a, b, Math.min(d, t.d / 2)]), color: "#ffffff", mat: "wall" });
        p.polys.push({ p: [[x1, y, -t.d / 2], [x0, y, -t.d / 2], [x0, y + rise, -t.d / 2]], color: "#ffffff", mat: "wall" });
        p.polys.push({ p: [[x1, y, Z], [x1, y, -Z], [x0, y + rise + 0.05, -Z], [x0, y + rise + 0.05, Z]], color: "#ffffff", mat: "roof" });
        p.polys.push({ p: [[x0, y, -Z], [x0, y, Z], [x0, y + rise + 0.05, Z], [x0, y + rise + 0.05, -Z]], color: p.trim });
        const m = Math.round(t.d / 3);
        for (let j = 0; j < m; j++) p.panes.push({ x: x0 - 0.02, y: y + rise * 0.52, z: -t.d / 2 + (j + 0.5) * (t.d / m), rot: -Math.PI / 2, w: t.d / m - 0.15, h: rise * 0.72, kind: 3, floor: y - 0.6 });
      }
    },
  },
  // New flats: tall windows that step sideways from floor to floor, some in deep metal frames.
  grid: {
    floors: [4, 9], storey: [3.1, 3.3], parapet: 0.6, flat: true,
    skins: [
      { wall: "boards", tint: "#a9764a", frame: "#1d1f21", trim: "#2a2c2e", accent: "#2a2c2e" },
      { wall: "darkbrick", tint: "#a7a29c", frame: "#141516", trim: "#1b1c1e", accent: "#b87d3a" },
      { wall: "plaster", tint: "#f3f1ec", frame: "#232629", trim: "#dcdad3", accent: "#c4562f" },
      { wall: "metal", tint: "#4a5054", frame: "#17181a", trim: "#33383b", accent: "#d9a441" },
      { wall: "tanbrick", tint: "#fff0dc", frame: "#4a3f35", trim: "#8a7a64", accent: "#4a3f35" },
      { wall: "paintedbrick", tint: "#2c2e30", frame: "#c9a56a", trim: "#1d1e20", accent: "#c9a56a" },
    ],
    build: (c) => {
      const { p, r } = c;
      const wide = 1.1 + r() * 0.8;
      eachFace(c, (k, onStreet) => {
        const { u, w } = k.bays(3 + r(), 0.25);
        floorsOf(c, k.t).forEach((y, fl) => {
          u.forEach((x, i) => {
            if (!onStreet && r() < 0.35) return;
            const free = (w - wide) / 2 - 0.22;
            const at = x + free * ((fl + i) % 2 ? 1 : -1) * (0.4 + r() * 0.6);
            k.hole(at, wide, y + 0.25, 2.45, y, 9);
            const box = onStreet && r() < 0.28;
            if (box) {
              const o = 0.42;
              for (const e of [-1, 1]) k.box(at + e * (wide / 2 + 0.05) - 0.05, at + e * (wide / 2 + 0.05) + 0.05, y + 0.15, y + 2.8, 0, o, c.skin.accent!);
              for (const h of [0.15, 2.7]) k.box(at - wide / 2, at + wide / 2, y + h, y + h + 0.1, 0, o, c.skin.accent!);
            } else k.box(at - wide / 2, at + wide / 2, y + 1.15, y + 1.2, 0.02, 0.05, p.trim);
          });
        });
      });
    },
  },
  // A picture house: a blind front, ribs up the middle, its name down a sign you can read from the bridge.
  cinema: {
    floors: [2, 3], storey: [3.4], parapet: 1.2, flat: true,
    skins: [
      { wall: "plaster", tint: "#ead9bd", frame: "#2a2c2e", trim: "#8f2f2a", accent: "#8f2f2a" },
      { wall: "tile", tint: "#2f6f6b", frame: "#e9e2cf", trim: "#ece2c8", accent: "#c9962f" },
      { wall: "tile", tint: "#c9584a", frame: "#efe7d6", trim: "#f0e6cf", accent: "#1f3a4a" },
    ],
    build: (c) => {
      const { p, r } = c;
      const name = nameFor("cinema");
      eachFace(c, (k, onStreet, f) => {
        if (f !== c.main) {
          for (const x of k.bays(4, 0.6).u) for (const y of floorsOf(c, k.t)) if (r() < (onStreet ? 0.8 : 0.4)) k.hole(x, 0.9, y + 0.9, 1.5, y, 9);
          return;
        }
        const T = k.top + p.parapet;
        // A stepped tower of ribs in the middle of the front.
        for (const [half, up, o] of [[2.7, 0.9, 0.2], [1.9, 2, 0.42], [1.1, 3.4, 0.66]]) k.box(-half, half, k.t.y0 + 0.15, T + up, -0.6, o, half === 1.9 ? p.trim : p.tint, half === 1.9 ? undefined : "wall");
        for (let x = -k.L / 2 + 0.7; x < k.L / 2; x += 0.7) if (Math.abs(x) > 2.9) k.box(x - 0.07, x + 0.07, k.t.y0 + 0.6, T - 0.3, 0, 0.1, p.trim);
        for (const y of [T - 0.55, T - 0.3]) k.box(-k.L / 2, k.L / 2, y, y + 0.1, 0, 0.16, c.skin.accent!);
        // The sign is end on, with a face each side.
        const long = Math.min(8.5, T - k.t.y0 + 2.6);
        const y0 = k.t.y0 + 0.5;
        k.box(-0.14, 0.14, y0, y0 + long, 0.66, 2.15, c.skin.accent!);
        for (const e of [-1, 1]) {
          const [x, , z] = k.at(e * 0.155, 0, 1.4);
          p.words.push({ text: name, face: "limelight", x, y: y0 + long / 2, z, rot: k.rot + (e * Math.PI) / 2, w: 1.3, h: long * 0.95, color: "#fff0c9", down: true, glow: 2 });
        }
      });
    },
  },
  // A railway-age hotel: brick, stone trim, canvas over the windows, its name in letters on the roof.
  hotel: {
    floors: [5, 10], storey: [3, 3.15], parapet: 0.9, flat: true,
    base: { wall: "stone", tint: "#e2d8c2" },
    skins: [
      { wall: "tanbrick", tint: "#fdeedb", frame: "#ece6d8", trim: "#e2d8c2", accent: "#7a2a2a" },
      { wall: "redbrick", tint: "#d2a999", frame: "#ece6d8", trim: "#d8ccb2", accent: "#22423a" },
      { wall: "paintedbrick", tint: "#e9e2d2", frame: "#2a3330", trim: "#cfc5b0", accent: "#24344a" },
    ],
    build: (c) => {
      const { p, r } = c;
      const cloth = r() < 0.7;
      eachFace(c, (k, onStreet, _f, ti) => {
        for (const x of k.bays(2.5, 0.35).u)
          floorsOf(c, k.t).forEach((y, fl) => {
            if (!onStreet && r() < 0.25) return;
            k.hole(x, 1.05, y + 0.7, 1.75, y, 0);
            framed(k, x, 1.05, y + 0.7, 1.75, p.trim, ti === 0 && fl === 0 ? "hood" : "lintel", 0.08);
            if (cloth && onStreet && ti === 0 && fl < 4) {
              const q = (a: number, b: number, o: number) => k.at(x + a, y + b, o);
              const A = [q(-0.62, 1.75, 0.75), q(0.62, 1.75, 0.75), q(0.62, 2.55, 0.05), q(-0.62, 2.55, 0.05)];
              p.polys.push({ p: A, color: c.skin.accent! }, { p: [...A].reverse(), color: c.skin.accent! });
              for (const e of [-0.62, 0.62]) {
                const s = [q(e, 1.75, 0.75), q(e, 2.55, 0.05), q(e, 1.75, 0.05)];
                p.polys.push({ p: s, color: c.skin.accent! }, { p: [...s].reverse(), color: c.skin.accent! });
              }
            }
          });
        for (let y = k.t.y0 + 0.3; y < k.top; y += 0.6) for (const e of [-1, 1]) k.box(e * (k.L / 2 - 0.25) - 0.25, e * (k.L / 2 - 0.25) + 0.25, y, y + 0.36, 0, 0.05, p.trim);
      });
      p.tiers.forEach((t, i) => {
        const top = t.y0 + t.h;
        band(c, top + 0.1, top + 0.4, 0.2, p.trim, i);
        band(c, top + 0.4, top + 0.62, 0.6, p.trim, i);
        if (t.floors > 2) band(c, t.y0 + p.storey - 0.1, t.y0 + p.storey + 0.1, 0.12, p.trim, i);
      });
      // Letters on a steel frame along the roof's edge.
      const ti = p.tiers.length - 1;
      const k = faceOf(p, c.main, ti);
      const y = k.top + p.parapet;
      const w = k.L * 0.9;
      for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 6) {
        k.box(x - 0.04, x + 0.04, y, y + 2.3, -0.75, -0.67, "#2a2c2e");
        k.box(x - 0.03, x + 0.03, y, y + 0.06, -2, -0.7, "#2a2c2e");
      }
      for (const h of [0.55, 2.2]) k.box(-w / 2, w / 2, y + h, y + h + 0.07, -0.74, -0.68, "#2a2c2e");
      const [x, , z] = k.at(0, 0, -0.62);
      p.words.push({ text: nameFor("hotel"), face: ["bebas-neue", "limelight", "righteous", "playfair-display"][Math.floor(r() * 4)], x, y: y + 1.4, z, rot: k.rot, w, h: 1.5, color: ["#ff6a4d", "#ffe7b0", "#7fe0d4"][Math.floor(r() * 3)], glow: 2.2 });
    },
  },
};

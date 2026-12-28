import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";
import { DOOR_H, doorX } from "./fitout";
import { sheetOf } from "./signs";
import { lum, samePaint, type Store } from "./stores";

/**
 * A shopfront's joinery, built to its store: twelve kinds of front, four awnings, a door in any bay, and signs
 * painted, raised, lit, hung, standing on the canopy or as tall as a storey. In the shop's frame (z = 0 is the building's wall, +z the street, y = 0 the pavement).
 */
export const FRONT_TOP = 3.84;
export type Pane = { x0: number; x1: number; y0: number; y1: number; z: number };
export const LEAF_W = 1.1;

class Mesher {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  c = new THREE.Color();
  tone: readonly number[] = [1, 1, 1];
  ink(hex: string, k = 1) {
    this.c.set(hex).multiplyScalar(k);
    this.tone = [this.c.r, this.c.g, this.c.b];
    return this;
  }
  quad(a: number[], b: number[], c: number[], d: number[]) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(...p);
      this.nor.push(n[0] / l, n[1] / l, n[2] / l);
      // Street grime: darker toward the pavement.
      const k = 0.8 + 0.2 * Math.min(1, Math.max(0, p[1] / 0.7));
      this.col.push(this.tone[0] * k, this.tone[1] * k, this.tone[2] * k);
    }
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const p = (x: number, y: number, z: number) => [x, y, z];
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1));
    this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0));
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1));
    this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0));
    this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0));
    if (y0 > 0.02) this.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1));
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** The lettering: pieces of the shop's sheet (signs.ts) hung in space, each with a shade. */
class Letters {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  constructor(private sheet: ReturnType<typeof sheetOf>) {}
  /** Corners from the bottom left, as you read it. `turn`: the picture's left end goes to the top. */
  quad(a: number[], b: number[], c: number[], d: number[], r: readonly number[], shade = 1, turn = false) {
    const u0 = r[0] / this.sheet.w;
    const u1 = (r[0] + r[2]) / this.sheet.w;
    const v1 = 1 - r[1] / this.sheet.h;
    const v0 = 1 - (r[1] + r[3]) / this.sheet.h;
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (turn) this.uv.push(u1, v0, u1, v1, u0, v1, u1, v0, u0, v1, u0, v0);
    else this.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (let i = 0; i < 6; i++) this.col.push(shade, shade, shade);
  }
  /** Facing the street. */
  flat(cx: number, cy: number, w: number, h: number, z: number, r: readonly number[], shade = 1) {
    this.quad([cx - w / 2, cy - h / 2, z], [cx + w / 2, cy - h / 2, z], [cx + w / 2, cy + h / 2, z], [cx - w / 2, cy + h / 2, z], r, shade);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Width of the door's frame. */
const DF = 0.09;
export type Opening = { x0: number; x1: number; y0: number; y1: number; arch: number; door: boolean };
/** The openings of a front that is the building's own wall, in the shop's frame; `null` for a front that fills its whole width. */
export function openings(s: Store): Opening[] | null {
  if (s.front !== "masonry" && s.front !== "arch") return null;
  const S = s.size / 2;
  const dx = doorX(s);
  const arched = s.front === "arch";
  const top = arched ? 3.2 : 2.78 + s.rise * 0.16;
  const sill = arched ? (s.rise < 0.5 ? 0.04 : 0.6) : s.rise < 0.35 ? 0.3 : 0.7;
  const arch = arched ? 0.42 : 0;
  const pier = arched ? 0.42 : 0.34;
  const d0 = dx - LEAF_W / 2 - DF;
  const d1 = dx + LEAF_W / 2 + DF;
  const out: Opening[] = [{ x0: d0, x1: d1, y0: 0, y1: top, arch, door: true }];
  for (const [a, b] of [[-S + 0.36, d0 - pier], [d1 + pier, S - 0.36]]) {
    const w = b - a;
    if (w < 0.6) continue;
    const n = Math.max(1, Math.round(w / (arched ? 1.75 : 2.3)));
    const each = (w - (n - 1) * pier) / n;
    for (let i = 0; i < n; i++) out.push({ x0: a + i * (each + pier), x1: a + i * (each + pier) + each, y0: sill, y1: top, arch, door: false });
  }
  return out.sort((p, q) => p.x0 - q.x0);
}

const cache = new Map<string, ReturnType<typeof make>>();
export const madeFrontage = (s: Store) => cache.get(s.id);
export function frontage(s: Store) {
  let f = cache.get(s.id);
  if (!f) cache.set(s.id, (f = make(s)));
  return f;
}

function make(s: Store) {
  const m = new Mesher();
  const r = mulberry32(s.seed ^ 0x5a5a);
  const b = s.brand;
  const S = s.size / 2;
  const T = FRONT_TOP;
  const dx = doorX(s);
  const D0 = dx - LEAF_W / 2;
  const D1 = dx + LEAF_W / 2;
  const steel = "#1d1f22";
  const kind = s.front;
  const main = s.shell;
  const dark = lum(main) < 0.35;
  const joinery = kind === "timber" || kind === "bay";
  const metal = kind === "steel" || kind === "roller" || kind === "glassbox" || kind === "slat" || kind === "deco";
  const holes = openings(s);
  const frame = joinery ? main : kind === "masonry" || kind === "arch" || kind === "stone" ? (s.layout % 2 ? s.shell : "#2a2c2e") : kind === "deco" ? "#b9b6ac" : kind === "plain" ? "#2b2e31" : kind === "tiled" ? (dark ? "#d9d4c6" : "#2a2c2e") : steel;
  const trimOf = kind === "stone" ? main : frame;
  const panes: Pane[] = [];

  const riser = { timber: 0.45 + r() * 0.3, steel: 0.12, tiled: 0.66, plain: 0.08, bay: 0.55, roller: 0.85, stone: 0.42, glassbox: 0.05, slat: 0.38, deco: 0.6, masonry: 0, arch: 0 }[kind];
  const head = { timber: 2.66 + s.rise * 0.36, bay: 2.72 + s.rise * 0.2, steel: 2.72 + s.rise * 0.45, tiled: 2.78 + s.rise * 0.26, plain: 2.74 + s.rise * 0.5, roller: 2.8 + s.rise * 0.14, stone: 2.86, glassbox: 3.4, slat: 2.72 + s.rise * 0.25, deco: 2.66 + s.rise * 0.16, masonry: 0, arch: 0 }[kind] || holes![0].y1;
  const pier = { timber: 0.2 + s.rise * 0.16, steel: 0.1, tiled: 0.36, plain: 0.16 + s.rise * 0.3, bay: 0.28, roller: 0.24, stone: 0.46, glassbox: 0.06, slat: 0.14, deco: 0.4, masonry: 0.36, arch: 0.36 }[kind];
  const back = -0.16;
  const flatFront = kind === "plain" ? 0.14 : 0.05;

  // ---------- piers ----------
  for (const q of holes ? [] : [-1, 1]) {
    const [x0, x1] = q < 0 ? [-S, -S + pier] : [S - pier, S];
    if (kind === "tiled") {
      const n = 26;
      for (let i = 0; i < n; i++) {
        m.ink(main, 0.9 + r() * 0.15);
        m.box(x0 + 0.006, x1 - 0.006, (i * T) / n + 0.006, ((i + 1) * T) / n, back, 0.05);
      }
      m.ink("#77736b").box(x0, x1, 0, T, back, 0.043);
    } else if (joinery) {
      m.ink(main).box(x0, x1, 0, T, back, 0.07);
      m.ink(main, 0.86).box(x0 - 0.02 * q, x1 + 0.02 * -q, 0, 0.24, back, 0.12);
      if (s.layout % 3) m.ink(main, 1.12).box(x0 + 0.06, x1 - 0.06, 0.36, head - 0.2, 0.07, 0.095);
      // A bracket under the cornice.
      if (s.layout % 2) {
        m.ink(main, 1.1).box(x0 + 0.03, x1 - 0.03, head, head + 0.16, 0.05, 0.16);
        m.box(x0 + 0.05, x1 - 0.05, 3.5, T - 0.12, 0.05, 0.24);
      }
    } else if (kind === "stone") {
      // A pilaster on a block, with a plain capital.
      m.ink(main).box(x0, x1, 0, T, back, 0.1);
      m.ink(main, 0.94).box(x0, x1, 0, 0.62, back, 0.16);
      m.ink(main, 1.05).box(x0, x1, head - 0.06, head + 0.08, back, 0.18);
      m.ink(main, 1.02).box(x0 + 0.08, x1 - 0.08, 0.62, head - 0.06, 0.1, 0.125);
    } else if (kind === "deco") {
      m.ink(main).box(x0, x1, 0, T, back, 0.06);
      for (const k of [0.25, 0.5, 0.75]) m.ink("#c9c6bb").box(x0 + pier * k - 0.012, x0 + pier * k + 0.012, 0.2, T - 0.1, 0.06, 0.085);
    } else m.ink(kind === "plain" ? main : steel).box(x0, x1, 0, T, back, 0.06);
  }

  // ---------- fascia ----------
  /** Where a sign can go. */
  let lo = head + 0.06;
  let hi = T - 0.08;
  if (holes) {
    // The wall itself, lined on the inside; most have a band of timber or steel over the openings.
    let x = -S;
    const lining = b.walls;
    for (const h of holes) {
      m.ink(lining).box(x, h.x0, 0, T, -0.24, back);
      m.box(h.x0, h.x1, h.y1, T, -0.24, back);
      if (h.y0) m.box(h.x0, h.x1, 0, h.y0, -0.24, back);
      if (h.arch)
        for (let i = 0; i < 6; i++) {
          const mid = Math.abs((i + 0.5) / 3 - 1);
          m.box(h.x0 + ((h.x1 - h.x0) * i) / 6, h.x0 + ((h.x1 - h.x0) * (i + 1)) / 6, h.y1 - h.arch * mid * mid, h.y1, -0.24, back);
        }
      x = h.x1;
    }
    m.ink(lining).box(x, S, 0, T, -0.24, back);
    lo = head + (kind === "arch" ? 0.1 : 0.16);
    hi = T + 0.02;
    if (kind === "masonry" && (s.sign === "painted" || s.sign === "raised" || s.layout % 2)) m.ink(main).box(-S + 0.2, S - 0.2, lo - 0.06, hi, 0, 0.09);
    if (kind === "masonry" && s.layout % 2 === 0) for (const h of holes) m.ink("#b9b2a4").box(h.x0 - 0.12, h.x1 + 0.12, h.y1, h.y1 + 0.14, 0, 0.05);
  } else {
    const board = s.sign === "neon" && kind !== "slat" ? "#17181b" : main;
    if (kind === "glassbox") m.ink(main).box(-S, S, head, T, back, 0.06);
    else if (kind === "slat") {
      m.ink(main, 0.55).box(-S, S, head, T, back, 0.02);
      const n = Math.round(s.size / 0.11);
      for (let i = 0; i < n; i++) m.ink(main, 0.85 + r() * 0.3).box(-S + (i * s.size) / n, -S + ((i + 0.68) * s.size) / n, head, T, 0, 0.055);
    } else m.ink(board).box(-S, S, head, T, back, flatFront);
    if (joinery) {
      m.ink(main, 1.08).box(-S - 0.02, S + 0.02, T - 0.12, T, back, 0.18 + s.rise * 0.16);
      m.ink(main, 0.95).box(-S, S, T - 0.19, T - 0.12, back, 0.12 + s.rise * 0.1);
      m.ink(main, 1.05).box(-S + pier, S - pier, head, head + 0.07, back, 0.1);
      hi = T - 0.2;
      if (r() < 0.25) for (let x = -S + 0.12; x < S - 0.1; x += 0.19) m.ink(main, 1.1).box(x, x + 0.09, T - 0.27, T - 0.19, 0, 0.13);
    } else if (kind === "stone") {
      m.ink(main, 1.06).box(-S, S, T - 0.16, T, back, 0.26);
      m.ink(main, 0.97).box(-S, S, T - 0.24, T - 0.16, back, 0.17);
      m.ink(main, 1.04).box(-S, S, head, head + 0.08, back, 0.12);
      hi = T - 0.24;
      lo = head + 0.1;
    } else if (kind === "deco") {
      for (const y of [head + 0.05, head + 0.12, T - 0.14, T - 0.07]) m.ink("#c9c6bb").box(-S, S, y, y + 0.022, 0, 0.085);
      hi = T - 0.18;
      lo = head + 0.16;
    } else if (kind === "tiled") {
      m.ink(dark ? "#d9d4c6" : "#2a2c2e").box(-S, S, T - 0.05, T, back, 0.1);
    } else if (kind === "steel") {
      m.ink(steel).box(-S, S, T - 0.06, T, back, 0.17);
      m.box(-S, S, head, head + 0.06, back, 0.17);
    } else if (kind === "roller") {
      m.ink("#8b9094").box(-S + pier, S - pier, head - 0.02, head + 0.17, 0, 0.26);
      m.ink("#6d7276").box(-S + pier, S - pier, head - 0.07, head - 0.02, 0.08, 0.2);
      lo = head + 0.2;
    } else if (kind === "plain") m.ink(dark ? "#d9d4c6" : "#3a3b3c").box(-S, S, head - 0.03, head, back, 0.16);
  }

  // ---------- door frame, step and what is over the door ----------
  m.ink(frame).box(D0 - DF, D0, 0, head, back, holes ? -0.04 : 0.05);
  m.box(D1, D1 + DF, 0, head, back, holes ? -0.04 : 0.05);
  m.box(D0, D1, DOOR_H, DOOR_H + 0.08, back, holes ? -0.04 : 0.04);
  panes.push({ x0: D0, x1: D1, y0: DOOR_H + 0.08, y1: head, z: -0.08 });
  m.ink("#8d8a83").box(D0 - 0.05, D1 + 0.05, 0, 0.03, back - 0.05, 0.22);

  // ---------- windows ----------
  const every = { timber: 1.15 + r() * 0.9, steel: 0.62 + r() * 0.9, tiled: 9, plain: 2.2, bay: 0.95, roller: 0.9, stone: 1.9, glassbox: 1.5, slat: 1.5, deco: 2.4, masonry: 1.1, arch: 0.8 }[kind];
  const bar = metal ? 0.035 : kind === "plain" ? 0.03 : 0.06;
  const high = joinery && s.layout % 3 !== 2 ? head - 0.55 : 0;
  const runs: [number, number, number][] = holes ? holes.filter((h) => !h.door).map((h) => [h.x0, h.x1, h.y0]) : [[-S + pier, D0 - DF, riser], [D1 + DF, S - pier, riser]];
  for (const [a0, a1, foot] of runs) {
    const w = a1 - a0;
    if (w < 0.05) continue;
    if (w < 0.55) {
      m.ink(joinery || kind === "stone" || kind === "tiled" || kind === "slat" ? main : frame).box(a0, a1, 0, head, back, 0.03);
      if (w > 0.25 && joinery) m.ink(main, 1.12).box(a0 + 0.07, a1 - 0.07, 0.4, head - 0.4, 0.03, 0.05);
      continue;
    }
    const out = kind === "bay" ? 0.34 : 0;
    // Stall riser.
    if (kind === "tiled") {
      const nx = Math.round(w / 0.16);
      for (let i = 0; i < nx; i++) for (let j = 0; j < 4; j++) {
        m.ink(s.layout % 3 === 0 && (i + j) % 2 ? b.second : main, 0.9 + r() * 0.16);
        m.box(a0 + (i * w) / nx + 0.005, a0 + ((i + 1) * w) / nx, 0.02 + (j * foot) / 4, ((j + 1) * foot) / 4 + 0.012, 0, 0.055);
      }
      m.ink("#77736b").box(a0, a1, 0, foot, back, 0.045);
    } else if (kind === "roller") {
      const nx = Math.round(w / 0.13);
      for (let i = 0; i < nx; i++) m.ink(main, 0.92 + r() * 0.14).box(a0 + (i * w) / nx + 0.004, a0 + ((i + 1) * w) / nx - 0.004, 0.06, foot, back, 0.045);
      m.ink(main, 0.6).box(a0, a1, 0, foot, back, 0.03);
    } else if (kind === "slat") {
      const nx = Math.round(w / 0.11);
      for (let i = 0; i < nx; i++) m.ink(main, 0.85 + r() * 0.3).box(a0 + (i * w) / nx, a0 + ((i + 0.7) * w) / nx, 0.04, foot, back, 0.05);
      m.ink(main, 0.5).box(a0, a1, 0, foot, back, 0.02);
    } else if (!holes) {
      m.ink(kind === "plain" || kind === "glassbox" ? "#2b2e31" : main).box(a0, a1, 0, foot, back, 0.03 + out);
      if (kind === "deco") for (const y of [0.18, 0.34, 0.5]) m.ink("#c9c6bb").box(a0, a1, y, y + 0.022, 0, 0.06);
      if (joinery && foot > 0.4 && s.layout % 4) {
        const n = Math.max(1, Math.round(w / (0.7 + s.rise * 0.8)));
        for (let i = 0; i < n; i++) {
          const x0 = a0 + (i * w) / n + 0.08;
          const x1 = a0 + ((i + 1) * w) / n - 0.08;
          m.ink(main, 0.78).box(x0, x1, 0.12, foot - 0.09, 0.03 + out, 0.036 + out);
          m.ink(main, 1.12).box(x0 + 0.05, x1 - 0.05, 0.17, foot - 0.14, 0.03 + out, 0.055 + out);
        }
      }
    }
    // Sill, head and jambs, then the glazing bars.
    const z0 = out ? out - 0.1 : back;
    const z1 = out + (holes ? -0.05 : metal ? 0.03 : 0.05);
    m.ink(holes ? "#b9b2a4" : trimOf, 1.05).box(a0 - (out ? 0.02 : 0), a1 + (out ? 0.02 : 0), foot, foot + (metal ? 0.05 : 0.07), back, holes ? 0.06 : z1 + 0.06);
    m.ink(frame);
    if (!(holes && kind === "arch")) m.box(a0, a1, head - bar, head, out ? 0 : back, z1);
    const gz = out ? out : holes ? -0.1 : -0.05;
    const n = Math.max(1, Math.round(w / every));
    for (let i = 0; i <= n; i++) {
      const x = a0 + (i * w) / n;
      if (kind !== "glassbox" || i === 0 || i === n) m.box(Math.max(a0, x - bar / 2 - (i === n ? bar / 2 : 0)), Math.min(a1, x + bar / 2 + (i === 0 ? bar / 2 : 0)), foot + 0.05, head, gz - 0.04, z1);
      if (i < n) panes.push({ x0: x, x1: a0 + ((i + 1) * w) / n, y0: foot + 0.05, y1: head - (kind === "arch" ? 0 : bar), z: gz });
    }
    void z0;
    if (high) {
      m.box(a0, a1, high, high + 0.05, gz - 0.04, z1);
      if (kind === "timber" && r() < 0.5) for (let x = a0 + 0.3; x < a1 - 0.1; x += 0.3) m.box(x, x + 0.022, high + 0.05, head, gz - 0.02, gz + 0.03);
    }
    if (kind === "arch") m.box(a0, a1, head - 0.46, head - 0.42, gz - 0.04, z1);
    if (kind === "steel" && s.layout % 2) for (const y of [foot + 0.75, foot + 1.6]) m.box(a0, a1, y, y + 0.03, gz - 0.03, z1);
    if (kind === "roller") for (const y of [foot + 0.62, foot + 1.3]) m.box(a0, a1, y, y + 0.03, gz - 0.03, z1);
    if (out) {
      // The bay's cheeks and its little lead roof.
      for (const x of [a0, a1 - 0.05]) m.ink(main).box(x, x + 0.05, foot, head, 0, out);
      m.ink("#5c6266");
      m.quad([a0 - 0.05, head, out + 0.12], [a1 + 0.05, head, out + 0.12], [a1, head + 0.2, 0.05], [a0, head + 0.2, 0.05]);
      m.box(a0 - 0.05, a1 + 0.05, head - 0.04, head + 0.005, 0, out + 0.12);
      lo = Math.max(lo, head + 0.18);
    }
  }

  // ---------- awning ----------
  /** Height and distance of the awning's front edge, for a name along it. */
  const awningFace: [number, number][] = [];
  if (s.awning !== "none") {
    const y1 = Math.min(head, 3.05) + 0.03;
    const reach = s.awning === "flat" ? 1.0 : 1.05 + r() * 0.25;
    const y0 = s.awning === "flat" ? y1 - 0.08 : y1 - 0.55;
    const from = kind === "bay" ? 0.1 : 0.1;
    const x0 = -S + pier * 0.6;
    const x1 = S - pier * 0.6;
    const canvas = s.sign === "awning" || !samePaint(b.paint, main) ? b.paint : main;
    const cloth = s.sign === "awning" ? new THREE.Color(b.paint).lerp(new THREE.Color("#ffffff"), 0.5).getStyle() : Math.abs(new THREE.Color(b.second).getHSL({ h: 0, s: 0, l: 0 }).l - new THREE.Color(canvas).getHSL({ h: 0, s: 0, l: 0 }).l) > 0.18 ? b.second : "#efe6d0";
    if (s.awning === "flat") {
      m.ink(steel).box(x0, x1, y0, y1, from - 0.05, from + reach);
      m.ink(kind === "timber" || kind === "bay" ? main : steel, 1.2).box(x0, x1, y0 - 0.03, y1 + 0.03, from + reach, from + reach + 0.02);
      // Its stays, at the ends, clear of the sign.
      for (const x of [x0 + 0.03, x1 - 0.055]) {
        m.ink(steel);
        m.quad([x, y1, from + reach * 0.85], [x + 0.025, y1, from + reach * 0.85], [x + 0.025, T - 0.1, 0.06], [x, T - 0.1, 0.06]);
      }
    } else {
      if (s.sign === "awning") awningFace.push([y0 - 0.23, from + reach + 0.012]);
      const n = Math.round((x1 - x0) / (0.26 + 0.1 * (s.layout % 3)));
      for (let i = 0; i < n; i++) {
        const a = x0 + (i * (x1 - x0)) / n;
        const c = x0 + ((i + 1) * (x1 - x0)) / n;
        const two = s.awning === "stripe" ? i % 2 === 0 : s.awning === "scallop" ? false : false;
        m.ink(two ? cloth : canvas, 0.95);
        const p = [a, y0, from + reach];
        const q = [c, y0, from + reach];
        const t = [c, y1, from];
        const u = [a, y1, from];
        m.quad(p, q, t, u);
        m.quad([a, y0 - 0.012, from + reach], [a, y1 - 0.012, from], [c, y1 - 0.012, from], [c, y0 - 0.012, from + reach]);
        // The valance, straight or cut in scallops.
        const drop = s.sign === "awning" ? 0.46 : 0.2;
        if (s.sign === "awning") m.ink(canvas, 0.95);
        const z = from + reach + 0.002;
        const steps = s.awning === "scallop" ? 5 : 1;
        for (let k = 0; k < steps; k++) {
          const e0 = a + ((c - a) * k) / steps;
          const e1 = a + ((c - a) * (k + 1)) / steps;
          const f = (x: number) => (steps === 1 ? drop : 0.08 + 0.13 * Math.sin(Math.PI * Math.min(1, Math.max(0, (x - a) / (c - a)))));
          m.quad([e0, y0 - f(e0), z], [e1, y0 - f(e1), z], [e1, y0, z], [e0, y0, z]);
          m.quad([e1, y0 - f(e1), z - 0.01], [e0, y0 - f(e0), z - 0.01], [e0, y0, z - 0.01], [e1, y0, z - 0.01]);
        }
      }
      m.ink("#4a4d50");
      for (const x of [x0, x1 - 0.03]) {
        m.box(x, x + 0.03, y0 - 0.01, y0 + 0.02, from - 0.05, from + reach);
        m.quad([x, y0, from + reach], [x, y1, from], [x, y0, from], [x, y0, from]);
        m.quad([x, y0, from], [x, y1, from], [x, y0, from + reach], [x, y0, from + reach]);
      }
      m.box(x0, x1, y0 - 0.02, y0 + 0.012, from + reach - 0.03, from + reach);
    }
  }

  // ---------- lettering ----------
  const sheet = sheetOf(s);
  const sg = new Letters(sheet);
  const aspect = sheet.board[2] / sheet.board[3];
  const boxed = s.sign === "lightbox" || s.sign === "board" || s.sign === "plate";
  const room = s.size - 2 * Math.min(pier, 0.3) - 0.2;
  // Some signs are small and sure of themselves; some hang over the fascia's edges.
  let sh = (hi - lo) * (boxed ? 0.85 + s.loud * 0.5 : 0.6 + s.loud * 0.36);
  let sw = sh * aspect;
  if (sw > room) [sw, sh] = [room, room / aspect];
  const sx = (s.signAt * (room - sw)) / 2;
  const yc = Math.max((lo + hi) / 2, lo + sh / 2);
  const z = (holes ? (kind === "masonry" ? 0.09 : 0.01) : flatFront) + (sh > hi - lo ? 0.16 : 0);
  /** Letters with some depth: the same picture several times over, dark behind and bright in front. */
  const thick = (cx: number, cy: number, w: number, h: number, from: number, deep: number) => {
    const n = 6;
    for (let i = 0; i < n; i++) sg.flat(cx, cy, w, h, from + (deep * i) / n, sheet.board, 0.32);
    sg.flat(cx, cy, w, h, from + deep, sheet.board);
  };
  const lampsAt: number[] = [];
  if (s.sign === "painted") sg.flat(sx, yc, sw, sh, z + 0.006, sheet.board);
  if (s.sign === "raised") thick(sx, yc, sw, sh, z + 0.02, 0.05 + s.loud * 0.05);
  if (s.sign === "neon") {
    if (kind !== "deco") m.ink("#17181b").box(sx - sw / 2 - 0.08, sx + sw / 2 + 0.08, yc - sh / 2 - 0.04, yc + sh / 2 + 0.04, 0, z + 0.03);
    sg.flat(sx, yc, sw, sh, z + 0.06, sheet.board);
  }
  if (boxed) {
    const deep = s.sign === "lightbox" ? 0.16 : 0.05;
    if (s.sign !== "plate") m.ink(s.sign === "lightbox" ? "#3a3d40" : s.field, 0.8).box(sx - sw / 2 - 0.02, sx + sw / 2 + 0.02, yc - sh / 2 - 0.02, yc + sh / 2 + 0.02, 0.02, z + deep);
    sg.flat(sx, yc, sw, sh, z + deep + 0.004, sheet.board);
  }
  if (s.sign === "canopy") {
    // Standing on the canopy's front edge, on a rail.
    const h = Math.min(0.75, 0.38 + s.loud * 0.4, room / aspect);
    const top = Math.min(head, 3.05) + 0.06;
    m.ink(steel).box(sx - (h * aspect) / 2, sx + (h * aspect) / 2, top, top + 0.03, 0.98, 1.02);
    thick((s.signAt * Math.max(0, room - 0.9 - h * aspect)) / 2, top + 0.03 + h / 2, h * aspect, h, 0.96, 0.08);
  }
  if (s.sign === "awning") {
    const h = Math.min(0.42, (room * 0.9) / aspect);
    awningFace.forEach(([y, at]) => sg.flat(0, y, h * aspect, h, at, sheet.board));
  }
  if ((s.sign === "painted" || s.sign === "board" || s.sign === "plate") && s.loud < 0.62 && !holes) {
    const n = Math.max(1, Math.round(sw / 1.3));
    for (let i = 0; i < n; i++) lampsAt.push(sx + ((i + 0.5) / n - 0.5) * sw);
    m.ink(s.layout % 2 ? steel : "#a88a4a");
    for (const x of lampsAt) {
      m.box(x - 0.012, x + 0.012, T - 0.04, T - 0.015, 0, 0.42);
      m.box(x - 0.07, x + 0.07, T - 0.1, T - 0.03, 0.36, 0.5);
    }
  }
  const away = s.door >= 0 ? -1 : 1;
  if (s.blade && !s.tall) {
    const x = away * (S - 0.16);
    const y = s.awning === "none" || s.awning === "flat" ? 2.95 : 3.35;
    const big = 0.24 + s.loud * 0.12;
    const mid = 0.28 + big;
    m.ink(steel).box(x - 0.015, x + 0.015, y + 0.37, y + 0.4, 0, mid + big);
    for (const e of [mid - big * 0.8, mid + big * 0.8]) m.box(x - 0.008, x + 0.008, y + big * (s.blade === 3 ? 0.55 : 0.97), y + 0.37, e - 0.01, e + 0.01);
    m.ink(s.shell, 0.7);
    if (s.blade === 2) m.box(x - 0.018, x + 0.018, y - big, y + big, mid - big, mid + big);
    if (s.blade === 3) m.box(x - 0.018, x + 0.018, y - big * 0.56, y + big * 0.56, mid - big, mid + big);
    const e = big * 1.02;
    for (const q of [-1, 1]) {
      const at = x + q * 0.021;
      const [a, c] = q > 0 ? [mid + e, mid - e] : [mid - e, mid + e];
      sg.quad([at, y - e, a], [at, y - e, c], [at, y + e, c], [at, y + e, a], sheet.blade);
    }
  }
  if (s.tall) {
    // A box sign up the building, held off the wall on two arms.
    const x = away * (S - 0.2);
    const long = 2.6 + s.loud * 1.2;
    const wide = (long * sheet.tall[3]) / sheet.tall[2];
    const y0 = 3.5;
    m.ink(steel);
    for (const y of [y0 + 0.4, y0 + long - 0.4]) m.box(x - 0.03, x + 0.03, y, y + 0.05, 0, 0.4);
    m.ink(b.paint, 0.75).box(x - 0.09, x + 0.09, y0, y0 + long, 0.36, 0.36 + wide + 0.04);
    for (const q of [-1, 1]) {
      const at = x + q * 0.094;
      const [a, c] = q > 0 ? [0.38 + wide, 0.38] : [0.38, 0.38 + wide];
      sg.quad([at, y0 + 0.02, a], [at, y0 + 0.02, c], [at, y0 + long - 0.02, c], [at, y0 + long - 0.02, a], sheet.tall, 1, true);
    }
  }
  if (b.trade === "barber") {
    // The pole: red, white and blue going round and up.
    const [px, pz] = [-away * (S - 0.12), 0.24];
    const ring = (k: number, rad: number) => [px + Math.cos((k * Math.PI) / 5) * rad, pz + Math.sin((k * Math.PI) / 5) * rad];
    for (let j = 0; j < 12; j++)
      for (let k = 0; k < 10; k++) {
        const [x0, z0] = ring(k + 1, 0.075);
        const [x1, z1] = ring(k, 0.075);
        m.ink(["#e9e6de", "#a8231f", "#e9e6de", "#1f3f86"][Math.floor(((k + j * 1.6) % 10) / 2.5)]);
        m.quad([x0, 1.6 + j * 0.065, z0], [x1, 1.6 + j * 0.065, z1], [x1, 1.665 + j * 0.065, z1], [x0, 1.665 + j * 0.065, z0]);
      }
    m.ink("#c9c6bb");
    for (const y of [1.5, 2.38]) m.box(px - 0.09, px + 0.09, y, y + 0.1, 0.02, 0.33);
  }
  // Some have their name on the widest pane too, at eye height.
  const wide = panes.filter((p) => p.y0 < 1.2).sort((p, q) => q.x1 - q.x0 - (p.x1 - p.x0))[0];
  if (wide && wide.x1 - wide.x0 > 0.7 && s.layout % 5 < 2) {
    const w = Math.min(1.5, (wide.x1 - wide.x0) * 0.7);
    const h = (w * sheet.glass[3]) / sheet.glass[2];
    sg.flat((wide.x0 + wide.x1) / 2, 1.35 + s.rise * 0.6, w, h, wide.z + 0.008, sheet.glass);
  }
  const sign = sg.build();

  // ---------- the door leaf, for when no working door stands there, and the glass ----------
  const leaf = new Mesher();
  leaf.ink(frame);
  const st = metal || kind === "plain" ? 0.06 : 0.11;
  leaf.box(D0, D0 + st, 0.03, DOOR_H, -0.09, -0.03);
  leaf.box(D1 - st, D1, 0.03, DOOR_H, -0.09, -0.03);
  leaf.box(D0, D1, DOOR_H - st, DOOR_H, -0.09, -0.03);
  leaf.box(D0, D1, 0.03, metal ? 0.2 : 0.5, -0.09, -0.03);
  leaf.ink("#b9bcc0").box(D1 - st - 0.03, D1 - st, 0.9, 1.4, -0.03, 0.02);

  const glass = new THREE.BufferGeometry();
  const gp: number[] = [];
  const all = [...panes, { x0: D0 + st, x1: D1 - st, y0: metal ? 0.2 : 0.5, y1: DOOR_H - st, z: -0.06 }];
  const tri = (p: Pane) => [p.x0, p.y0, p.z, p.x1, p.y0, p.z, p.x1, p.y1, p.z, p.x0, p.y0, p.z, p.x1, p.y1, p.z, p.x0, p.y1, p.z];
  all.forEach((p) => gp.push(...tri(p)));
  glass.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3));
  glass.setAttribute("normal", new THREE.Float32BufferAttribute(gp.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  const open = new THREE.BufferGeometry();
  const op = panes.flatMap(tri);
  open.setAttribute("position", new THREE.Float32BufferAttribute(op, 3));
  open.setAttribute("normal", new THREE.Float32BufferAttribute(op.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  return { front: m.build(), leaf: leaf.build(), sign, glass, open, doorX: dx, frame };
}

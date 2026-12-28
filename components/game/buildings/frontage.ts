import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";
import { DOOR_H, doorX } from "./fitout";
import { SIGN } from "./signs";
import type { Store } from "./stores";

/**
 * A shopfront's joinery, built to its store: six kinds of front, four awnings, a door in any bay, a bracket
 * sign. In the shop's frame (z = 0 is the building's wall, +z the street, y = 0 the pavement).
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

const quadUv = (g: { pos: number[]; uv: number[] }, a: number[], b: number[], c: number[], d: number[], r: readonly number[]) => {
  const [x, y, w, h] = r;
  const u0 = x / SIGN.w;
  const u1 = (x + w) / SIGN.w;
  const v1 = 1 - y / SIGN.h;
  const v0 = 1 - (y + h) / SIGN.h;
  g.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  g.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
};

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
  const metal = kind === "steel" || kind === "roller";
  const main = b.paint;
  const frame = metal ? steel : kind === "plain" ? "#2b2e31" : main;
  const panes: Pane[] = [];

  const riser = { timber: 0.52 + r() * 0.15, steel: 0.18, tiled: 0.66, plain: 0.08, bay: 0.55, roller: 0.85 }[kind];
  const head = kind === "timber" || kind === "bay" ? 2.86 : 2.92;
  const pier = { timber: 0.3, steel: 0.1, tiled: 0.36, plain: 0.16, bay: 0.28, roller: 0.24 }[kind];
  const back = -0.16;

  // The sign: 0.52 m or 0.62 m tall and eight times as long, in the middle or, on some wide fronts, away from the door.
  const signH = kind === "timber" || kind === "bay" ? 0.52 : 0.62;
  const signW = Math.min(signH * 8, s.size - 2 * pier - 0.1);
  const signShift = s.size === 9 && s.layout % 3 === 1 ? (s.door || 1) * -(S - pier - signW / 2 - 0.15) : 0;

  // ---------- piers ----------
  for (const q of [-1, 1]) {
    const [x0, x1] = q < 0 ? [-S, -S + pier] : [S - pier, S];
    if (kind === "tiled") {
      const n = 26;
      for (let i = 0; i < n; i++) {
        m.ink(i % 2 ? main : b.second, 0.9 + r() * 0.15);
        m.box(x0 + 0.006, x1 - 0.006, (i * T) / n + 0.006, ((i + 1) * T) / n, back, 0.05);
      }
      m.ink("#77736b").box(x0, x1, 0, T, back, 0.043);
    } else if (kind === "timber" || kind === "bay") {
      m.ink(main).box(x0, x1, 0, T, back, 0.07);
      m.ink(main, 0.86).box(x0 - 0.02 * q, x1 + 0.02 * -q, 0, 0.24, back, 0.12);
      m.ink(main, 1.12).box(x0 + 0.07, x1 - 0.07, 0.36, 2.66, 0.07, 0.095);
      // A bracket under the cornice.
      m.ink(b.second).box(x0 + 0.03, x1 - 0.03, 2.86, 3.02, 0.05, 0.16);
      m.box(x0 + 0.05, x1 - 0.05, 3.5, T - 0.12, 0.05, 0.24);
    } else m.ink(kind === "plain" ? main : steel).box(x0, x1, 0, T, back, 0.06);
  }

  // ---------- fascia ----------
  const board = b.sign === "neon" ? "#17181b" : metal && b.sign !== "painted" && b.sign !== "script" && b.sign !== "raised" ? "#2a2c2f" : main;
  m.ink(board).box(-S, S, head, T, back, kind === "plain" ? 0.14 : 0.05);
  if (kind === "timber" || kind === "bay") {
    m.ink(main, 1.08).box(-S - 0.02, S + 0.02, T - 0.12, T, back, 0.3);
    m.ink(main, 0.95).box(-S, S, T - 0.19, T - 0.12, back, 0.2);
    m.ink(main, 1.05).box(-S + pier, S - pier, head, head + 0.07, back, 0.1);
    if (r() < 0.6) for (let x = -S + 0.12; x < S - 0.1; x += 0.19) m.ink(b.second, 0.95).box(x, x + 0.09, T - 0.27, T - 0.19, 0, 0.13);
  } else if (kind === "tiled") {
    m.ink(b.second).box(-S, S, T - 0.07, T, back, 0.12);
    m.box(-S, S, head, head + 0.05, back, 0.1);
  } else if (kind === "steel") {
    m.ink(steel).box(-S, S, T - 0.06, T, back, 0.17);
    m.box(-S, S, head, head + 0.06, back, 0.17);
    // Ribs along the fascia, stopping either side of the sign.
    const half = signW / 2;
    for (let x = -S + 0.3; x < S - 0.2; x += 0.55) if (Math.abs(x + 0.025 - signShift) > half + 0.05) m.box(x, x + 0.05, head + 0.06, T - 0.06, 0, 0.12);
  } else if (kind === "roller") {
    m.ink("#8b9094").box(-S + pier, S - pier, head - 0.02, head + 0.17, 0, 0.26);
    m.ink("#6d7276").box(-S + pier, S - pier, head - 0.07, head - 0.02, 0.08, 0.2);
  } else m.ink(b.second).box(-S, S, head - 0.03, head, back, 0.16);

  // ---------- door frame, step and what is over the door ----------
  const DF = 0.09;
  m.ink(frame).box(D0 - DF, D0, 0, head, back, 0.05);
  m.box(D1, D1 + DF, 0, head, back, 0.05);
  m.box(D0, D1, DOOR_H, DOOR_H + 0.08, back, 0.04);
  panes.push({ x0: D0, x1: D1, y0: DOOR_H + 0.08, y1: head, z: -0.06 });
  m.ink("#8d8a83").box(D0 - 0.05, D1 + 0.05, 0, 0.03, back - 0.05, 0.22);

  // ---------- windows ----------
  const bars = { timber: 1.15 + r() * 0.5, steel: 0.62 + r() * 0.3, tiled: 9, plain: 2.2, bay: 0.95, roller: 0.9 }[kind];
  const bar = metal ? 0.035 : kind === "plain" ? 0.03 : 0.06;
  const high = kind === "timber" || kind === "bay" ? 2.28 : 0;
  for (const [a0, a1] of [[-S + pier, D0 - DF], [D1 + DF, S - pier]]) {
    const w = a1 - a0;
    if (w < 0.05) continue;
    if (w < 0.55) {
      m.ink(frame).box(a0, a1, 0, head, back, 0.03);
      if (w > 0.25) m.ink(frame, 1.12).box(a0 + 0.07, a1 - 0.07, 0.4, head - 0.4, 0.03, 0.05);
      continue;
    }
    const out = kind === "bay" ? 0.34 : 0;
    // Stall riser.
    if (kind === "tiled") {
      const nx = Math.round(w / 0.16);
      for (let i = 0; i < nx; i++) for (let j = 0; j < 4; j++) {
        m.ink((i + j) % (s.layout % 2 ? 2 : 5) ? main : b.second, 0.9 + r() * 0.16);
        m.box(a0 + (i * w) / nx + 0.005, a0 + ((i + 1) * w) / nx, 0.02 + (j * riser) / 4, ((j + 1) * riser) / 4 + 0.012, 0, 0.055);
      }
      m.ink("#77736b").box(a0, a1, 0, riser, back, 0.045);
    } else if (kind === "roller") {
      const nx = Math.round(w / 0.13);
      for (let i = 0; i < nx; i++) m.ink(main, 0.92 + r() * 0.14).box(a0 + (i * w) / nx + 0.004, a0 + ((i + 1) * w) / nx - 0.004, 0.06, riser, back, 0.045);
      m.ink(main, 0.6).box(a0, a1, 0, riser, back, 0.03);
    } else {
      m.ink(kind === "plain" ? "#2b2e31" : main).box(a0, a1, 0, riser, back, 0.03 + out);
      if (riser > 0.4) {
        const n = Math.max(1, Math.round(w / 0.95));
        for (let i = 0; i < n; i++) {
          const x0 = a0 + (i * w) / n + 0.08;
          const x1 = a0 + ((i + 1) * w) / n - 0.08;
          m.ink(main, 0.78).box(x0, x1, 0.12, riser - 0.09, 0.03 + out, 0.036 + out);
          m.ink(main, 1.12).box(x0 + 0.05, x1 - 0.05, 0.17, riser - 0.14, 0.03 + out, 0.055 + out);
        }
      }
    }
    // Sill, head and jambs, then the glazing bars.
    const z0 = out ? out - 0.1 : back;
    const z1 = out + (metal ? 0.03 : 0.05);
    m.ink(kind === "tiled" ? b.second : frame, 1.05).box(a0 - (out ? 0.02 : 0), a1 + (out ? 0.02 : 0), riser, riser + (metal ? 0.05 : 0.07), back, z1 + 0.06);
    m.ink(kind === "tiled" ? b.second : frame);
    m.box(a0, a1, head - bar, head, out ? 0 : back, z1);
    const gz = out ? out : -0.05;
    const n = Math.max(1, Math.round(w / bars));
    for (let i = 0; i <= n; i++) {
      const x = a0 + (i * w) / n;
      m.box(Math.max(a0, x - bar / 2 - (i === n ? bar / 2 : 0)), Math.min(a1, x + bar / 2 + (i === 0 ? bar / 2 : 0)), riser + 0.05, head, gz - 0.04, z1);
      if (i < n) panes.push({ x0: x, x1: a0 + ((i + 1) * w) / n, y0: riser + 0.05, y1: head - bar, z: gz });
    }
    if (high) {
      m.box(a0, a1, high, high + 0.05, gz - 0.04, z1);
      if (kind === "timber" && r() < 0.7) for (let x = a0 + 0.3; x < a1 - 0.1; x += 0.3) m.box(x, x + 0.022, high + 0.05, head, gz - 0.02, gz + 0.03);
    }
    if (kind === "steel") for (const y of [riser + 0.75, riser + 1.6]) m.box(a0, a1, y, y + 0.03, gz - 0.03, z1);
    if (kind === "roller") for (const y of [riser + 0.62, riser + 1.3]) m.box(a0, a1, y, y + 0.03, gz - 0.03, z1);
    if (out) {
      // The bay's cheeks and its little lead roof.
      for (const x of [a0, a1 - 0.05]) m.ink(main).box(x, x + 0.05, riser, head, 0, out);
      m.ink("#5c6266");
      m.quad([a0 - 0.05, head, out + 0.12], [a1 + 0.05, head, out + 0.12], [a1, head + 0.2, 0.05], [a0, head + 0.2, 0.05]);
      m.box(a0 - 0.05, a1 + 0.05, head - 0.04, head + 0.005, 0, out + 0.12);
    }
  }

  // ---------- awning ----------
  if (s.awning !== "none") {
    const y1 = head + 0.03;
    const reach = s.awning === "flat" ? 1.0 : 1.05 + r() * 0.25;
    const y0 = s.awning === "flat" ? y1 - 0.08 : y1 - 0.55;
    const from = kind === "bay" ? 0.1 : 0.1;
    const x0 = -S + pier * 0.6;
    const x1 = S - pier * 0.6;
    const cloth = Math.abs(new THREE.Color(b.second).getHSL({ h: 0, s: 0, l: 0 }).l - new THREE.Color(main).getHSL({ h: 0, s: 0, l: 0 }).l) > 0.18 ? b.second : "#efe6d0";
    if (s.awning === "flat") {
      m.ink(steel).box(x0, x1, y0, y1, from - 0.05, from + reach);
      m.ink(b.second).box(x0, x1, y0 - 0.015, y1 + 0.015, from + reach, from + reach + 0.02);
      // Its stays, at the ends, clear of the sign.
      for (const x of [x0 + 0.03, x1 - 0.055]) {
        m.ink(steel);
        m.quad([x, y1, from + reach * 0.85], [x + 0.025, y1, from + reach * 0.85], [x + 0.025, T - 0.1, 0.06], [x, T - 0.1, 0.06]);
      }
    } else {
      const n = Math.round((x1 - x0) / (0.26 + 0.1 * (s.layout % 3)));
      for (let i = 0; i < n; i++) {
        const a = x0 + (i * (x1 - x0)) / n;
        const c = x0 + ((i + 1) * (x1 - x0)) / n;
        const two = s.awning === "stripe" ? i % 2 === 0 : s.awning === "scallop" ? false : false;
        m.ink(two ? cloth : s.awning === "solid" ? main : s.awning === "scallop" ? b.second : main, 0.95);
        const p = [a, y0, from + reach];
        const q = [c, y0, from + reach];
        const t = [c, y1, from];
        const u = [a, y1, from];
        m.quad(p, q, t, u);
        m.quad([a, y0 - 0.012, from + reach], [a, y1 - 0.012, from], [c, y1 - 0.012, from], [c, y0 - 0.012, from + reach]);
        // The valance, straight or cut in scallops.
        const drop = 0.2;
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
  const sg = { pos: [] as number[], uv: [] as number[] };
  const yc = kind === "timber" || kind === "bay" ? (head + T - 0.13) / 2 : kind === "roller" ? (head + 0.17 + T) / 2 : (head + T) / 2;
  const hh = signW / 16;
  const shift = signShift;
  const boxed = b.sign === "lightbox" || b.sign === "board" || b.sign === "plate";
  const z = (kind === "plain" ? 0.14 : 0.05) + (boxed ? 0.12 : b.sign === "raised" ? 0.03 : 0.006);
  if (b.sign === "lightbox") m.ink(steel).box(shift - signW / 2, shift + signW / 2, yc - hh, yc + hh, 0.04, z - 0.004);
  if (b.sign === "board") m.ink("#2a2623").box(shift - signW / 2, shift + signW / 2, yc - hh, yc + hh, 0.04, z - 0.004);
  quadUv(sg, [shift - signW / 2, yc - hh, z], [shift + signW / 2, yc - hh, z], [shift + signW / 2, yc + hh, z], [shift - signW / 2, yc + hh, z], SIGN.board);
  // Gooseneck lamps over a painted sign.
  const lampsAt: number[] = [];
  if (b.sign === "painted" || b.sign === "board" || b.sign === "script") {
    const n = s.size === 9 ? 4 : 3;
    for (let i = 0; i < n; i++) lampsAt.push(shift + ((i + 0.5) / n - 0.5) * signW);
    m.ink(steel);
    for (const x of lampsAt) {
      m.box(x - 0.012, x + 0.012, T - 0.04, T - 0.015, 0, 0.42);
      m.box(x - 0.07, x + 0.07, T - 0.1, T - 0.03, 0.36, 0.5);
    }
  }
  if (s.blade) {
    const x = (s.door >= 0 ? -1 : 1) * (S - 0.16);
    const y = s.awning === "none" || s.awning === "flat" ? 2.95 : 3.35;
    m.ink(steel).box(x - 0.015, x + 0.015, y + 0.37, y + 0.4, 0, 1.0);
    m.box(x - 0.008, x + 0.008, y + 0.28, y + 0.37, 0.3, 0.32);
    m.box(x - 0.008, x + 0.008, y + 0.28, y + 0.37, 0.78, 0.8);
    m.ink(main, 0.7);
    if (s.blade === 2) m.box(x - 0.018, x + 0.018, y - 0.28, y + 0.28, 0.28, 0.84);
    const [a, c] = [0.27, 0.85];
    for (const q of [-1, 1]) {
      const e = x + q * 0.021;
      const [z0, z1] = q > 0 ? [c, a] : [a, c];
      quadUv(sg, [e, y - 0.29, z0], [e, y - 0.29, z1], [e, y + 0.29, z1], [e, y + 0.29, z0], SIGN.blade);
    }
  }
  // Lettering on the widest pane, at eye height.
  const wide = panes.filter((p) => p.y0 < 1.2).sort((p, q) => q.x1 - q.x0 - (p.x1 - p.x0))[0];
  if (wide && wide.x1 - wide.x0 > 0.85 && s.layout % 4 !== 3) {
    const gw = Math.min(1.7, (wide.x1 - wide.x0) * 0.72);
    const gh = (gw * SIGN.glass[3]) / SIGN.glass[2];
    const cx = (wide.x0 + wide.x1) / 2;
    const y = high ? 1.85 : 1.95;
    quadUv(sg, [cx - gw / 2, y - gh / 2, wide.z + 0.008], [cx + gw / 2, y - gh / 2, wide.z + 0.008], [cx + gw / 2, y + gh / 2, wide.z + 0.008], [cx - gw / 2, y + gh / 2, wide.z + 0.008], SIGN.glass);
  }
  const sign = new THREE.BufferGeometry();
  sign.setAttribute("position", new THREE.Float32BufferAttribute(sg.pos, 3));
  sign.setAttribute("uv", new THREE.Float32BufferAttribute(sg.uv, 2));
  sign.computeVertexNormals();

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

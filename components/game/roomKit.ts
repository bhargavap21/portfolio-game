import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Placement } from "./Props";
import { DOOR_H, DOOR_W, FLOOR_Y, WALL, type Shell } from "./sites";
import furniture from "./interior-props.json";

/**
 * How a landmark's room is described (rooms.ts) before Interior.tsx draws it. A `RoomKit` collects
 * furniture placements (instanced from interior.glb), built-in pieces made of boxes and cylinders
 * (merged into one mesh per material), screens, lamps and colliders, all in the site's own frame.
 */
export type Dims = { w: number; h: number; d: number };
export const FURNITURE = furniture as Record<string, Dims>;
export type Name = keyof typeof furniture;

/** Pieces you bump into; chairs and small things you walk through. */
const SOLID = new Set<Name>([
  "OakDesk", "Table", "Sofa", "Bookshelf", "Shelves", "Cabinet", "ToolCart", "SchoolDesk", "CoffeeTable", "RoundTable", "Sideboard",
  "CubeShelf", "OpenShelf", "ServerRack", "CoffeeCart", "ExamCouch", "DrillPress", "Wheelchair", "PlantLeafy", "Ladder",
]);

/** Materials the built-in pieces can use; Interior.tsx makes them once per room. */
export type MatKey =
  | "oak" | "plywood" | "slats" | "felt" | "accentFelt" | "rug" | "rugDark" | "stone" | "white" | "black" | "steel" | "accent" | "chrome"
  | "lamp" | "accentGlow" | "glass" | "yellow" | "cork" | "rubber";
/** Materials with a scanned texture, and how many metres one tile of it covers. */
export const TILE: Partial<Record<MatKey, number>> = { oak: 1.4, plywood: 1.6, slats: 1.2, felt: 0.7, accentFelt: 0.7, rug: 0.8, rugDark: 0.8, stone: 2.4 };

export type Screen = { x: number; y: number; z: number; rot: number; tilt: number; w: number; h: number; cell: number };
/** What the light bake (blender/bake_rooms.py) uses; the running game only sees its result. */
export type Lamp = { kind: "area" | "spot"; at: [number, number, number]; to?: [number, number, number]; size?: [number, number]; rot?: number; power: number; color?: string };
export type Solid = { x: number; y: number; z: number; rot: number; w: number; h: number; d: number };

const DESK_TOP = 0.75;
const V = THREE.Vector3;

/** Texture coordinates in metres, from whichever way each face looks (grain runs up walls and along z on flat tops). */
function metreUVs(g: THREE.BufferGeometry, tile: number) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const [u, v] = ay > ax && ay > az ? [p.getX(i), p.getZ(i)] : ax > az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

export class RoomKit {
  props: Partial<Record<Name, Placement[]>> = {};
  screens: Screen[] = [];
  lamps: Lamp[] = [];
  solids: Solid[] = [];
  readonly X: number;
  readonly zb: number;
  readonly zf: number;
  readonly h: number;
  private geos = new Map<string, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private yaw = 0;
  private seed = 11;

  constructor(readonly shell: Shell) {
    this.X = shell.w / 2 - WALL;
    this.zb = -shell.d / 2 + WALL;
    this.zf = shell.d / 2 - WALL;
    this.h = shell.h;
  }

  rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) / 2147483647);

  /** Everything `fn` places is relative to (x, z) on the floor, turned by `rot`. */
  at(x: number, z: number, rot: number, fn: () => void) {
    const m = this.m.clone();
    const yaw = this.yaw;
    this.m.multiply(new THREE.Matrix4().makeTranslation(x, 0, z)).multiply(new THREE.Matrix4().makeRotationY(rot));
    this.yaw += rot;
    fn();
    this.m = m;
    this.yaw = yaw;
  }

  /** A piece of furniture; `y` is above the floor. */
  put(name: Name, x: number, z: number, rot = 0, y = 0, s?: number) {
    const p = new V(x, FLOOR_Y + y, z).applyMatrix4(this.m);
    (this.props[name] ??= []).push({ x: p.x, y: p.y, z: p.z, rot: this.yaw + rot, s });
    if (SOLID.has(name) && y < 0.3) {
      const d = FURNITURE[name];
      const k = s ?? 1;
      this.solid(x, z, d.w * k, d.h * k, d.d * k, rot);
    }
  }

  solid(x: number, z: number, w: number, h: number, d: number, rot = 0) {
    const p = new V(x, FLOOR_Y + h / 2, z).applyMatrix4(this.m);
    this.solids.push({ x: p.x, y: p.y, z: p.z, rot: this.yaw + rot, w, h, d });
  }

  geo(mat: MatKey, g: THREE.BufferGeometry, x: number, y: number, z: number, rot: [number, number, number] = [0, 0, 0]) {
    const own = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(own.attributes)) if (!["position", "normal", "uv"].includes(k)) own.deleteAttribute(k);
    if (TILE[mat]) metreUVs(own, TILE[mat]!);
    const m = this.m.clone().multiply(new THREE.Matrix4().compose(new V(x, FLOOR_Y + y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new V(1, 1, 1)));
    own.applyMatrix4(m);
    // Rugs and floor markings lie flat enough to share the floor's baked light, so they are kept apart.
    own.computeBoundingBox();
    const key = own.boundingBox!.max.y < FLOOR_Y + 0.02 && mat !== "accentGlow" ? `${mat} floor` : mat;
    if (!this.geos.has(key)) this.geos.set(key, []);
    this.geos.get(key)!.push(own);
  }

  /** A box by its centre on the floor plan and the height of its underside. */
  box(mat: MatKey, x: number, y: number, z: number, w: number, h: number, d: number, round = 0, rot: [number, number, number] = [0, 0, 0]) {
    this.geo(mat, round ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, rot);
  }

  cyl(mat: MatKey, x: number, y: number, z: number, r: number, h: number, r2 = r, seg = 24, rot: [number, number, number] = [0, 0, 0]) {
    this.geo(mat, new THREE.CylinderGeometry(r2, r, h, seg), x, y + h / 2, z, rot);
  }

  merged() {
    return [...this.geos].map(([key, list]) => {
      const geometry = mergeGeometries(list)!;
      list.forEach((x) => x.dispose());
      const [mat, floor] = key.split(" ");
      return { key, mat: mat as MatKey, floor: !!floor, geometry };
    });
  }

  screen(x: number, y: number, z: number, rot: number, w: number, h: number, cell: number, tilt = 0) {
    const p = new V(x, FLOOR_Y + y, z).applyMatrix4(this.m);
    this.screens.push({ x: p.x, y: p.y, z: p.z, rot: this.yaw + rot, tilt, w, h, cell });
  }

  private lamp(l: Lamp) {
    const to = (a: [number, number, number]) => new V(a[0], a[1], a[2]).applyMatrix4(this.m).toArray() as [number, number, number];
    this.lamps.push({ ...l, at: to(l.at), to: l.to && to(l.to), rot: this.yaw + (l.rot ?? 0) });
  }

  // ---------- lights: the fitting you see, and the light the bake gives it ----------

  /** A slim bar lamp hung on two wires, `len` metres along local x. */
  bar(x: number, z: number, len: number, rot = 0, y = this.h - 1.1, power = 1) {
    this.at(x, z, rot, () => {
      this.box("black", 0, y, 0, len, 0.07, 0.09, 0.01);
      this.box("lamp", 0, y - 0.012, 0, len - 0.04, 0.014, 0.06);
      for (const s of [-1, 1]) this.cyl("black", s * len * 0.4, y + 0.07, 0, 0.004, this.h - FLOOR_Y - y - 0.07, 0.004, 5);
      this.lamp({ kind: "area", at: [0, FLOOR_Y + y - 0.03, 0], size: [len, 0.1], power: 70 * len * power });
    });
  }

  /** A square light panel set in the ceiling. */
  panel(x: number, z: number, w = 1.2, d = 0.6, power = 1) {
    const y = this.h - FLOOR_Y - 0.03;
    this.box("white", x, y - 0.005, z, w + 0.06, 0.03, d + 0.06);
    this.box("lamp", x, y - 0.012, z, w, 0.02, d);
    this.lamp({ kind: "area", at: [x, this.h - 0.06, z], size: [w, d], power: 110 * w * d * 1.6 * power });
  }

  /** A glass globe pendant. */
  globe(x: number, z: number, y: number, s = 1) {
    this.put("GlobeLamp", x, z, 0, y, s);
    const drop = this.h - FLOOR_Y - y - 0.94 * s;
    if (drop > 0) this.cyl("black", x, y + 0.94 * s, z, 0.004, drop, 0.004, 5);
    this.geo("lamp", new THREE.SphereGeometry(0.19 * s, 20, 14), x, y + 0.215 * s, z);
    this.lamp({ kind: "area", at: [x, FLOOR_Y + y - 0.02, z], size: [0.4, 0.4], power: 70 * s });
  }

  /** A caged workshop pendant on its chain. */
  workLamp(x: number, z: number, y: number) {
    this.put("IndustrialLamp", x, z, 0, y);
    const drop = this.h - FLOOR_Y - y - 1.35;
    if (drop > 0) this.cyl("black", x, y + 1.35, z, 0.006, drop, 0.006, 5);
    this.cyl("lamp", x, y + 0.035, z, 0.15, 0.012, 0.15, 20);
    this.lamp({ kind: "area", at: [x, FLOOR_Y + y, z], size: [0.4, 0.4], power: 150 });
  }

  /** A run of ceiling track with spotlights turned on a wall: `side` -1 left, 1 right, 0 back. */
  track(side: -1 | 0 | 1, from: number, to: number, n: number, off = 1.5, aimY = 2.2, power = 1) {
    const y = this.h - FLOOR_Y - 0.12;
    const len = to - from;
    const mid = (from + to) / 2;
    const wall = side ? side * (this.X - off) : this.zb + off;
    if (side) this.box("black", wall, y, mid, 0.04, 0.05, len);
    else this.box("black", mid, y, wall, len, 0.05, 0.04);
    for (let i = 0; i < n; i++) {
      const k = from + ((i + 0.5) * len) / n;
      const a = new V(side ? wall : k, FLOOR_Y + y - 0.14, side ? k : wall);
      const b = side ? new V(side * this.X, aimY, k) : new V(k, aimY, this.zb);
      const dir = b.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new V(0, -1, 0), dir);
      const e = new THREE.Euler().setFromQuaternion(q);
      const r: [number, number, number] = [e.x, e.y, e.z];
      this.geo("black", new THREE.CylinderGeometry(0.045, 0.055, 0.2, 14), a.x, a.y - FLOOR_Y, a.z, r);
      const tip = a.clone().addScaledVector(dir, 0.102);
      this.geo("lamp", new THREE.CylinderGeometry(0.045, 0.045, 0.004, 14), tip.x, tip.y - FLOOR_Y, tip.z, r);
      this.box("black", a.x, y - 0.1, a.z, 0.02, 0.12, 0.02);
      this.lamp({ kind: "spot", at: tip.toArray() as [number, number, number], to: b.toArray() as [number, number, number], power: 260 * power });
    }
  }

  // ---------- groups of furniture ----------

  /** A desk with its chair on local +z, screens, keyboard and the things people leave on desks. */
  desk(x: number, z: number, rot = 0, opt: { screens?: number; cells?: number[]; lamp?: boolean; tidy?: boolean } = {}) {
    const n = opt.screens ?? 2;
    this.at(x, z, rot, () => {
      this.put("OakDesk", 0, 0);
      this.put("TaskChair", (this.rnd() - 0.5) * 0.25, 0.72 + this.rnd() * 0.15, Math.PI + (this.rnd() - 0.5) * 0.7);
      for (let i = 0; i < n; i++) {
        const k = i - (n - 1) / 2;
        const turn = -k * 0.28;
        this.monitor(k * 0.64, DESK_TOP, -0.2 + Math.abs(k) * 0.07, turn, opt.cells?.[i % opt.cells.length] ?? Math.floor(this.rnd() * 4));
      }
      this.put("DeskKit", -0.06, 0.18, 0, DESK_TOP);
      if (opt.tidy) return;
      const r = this.rnd();
      if (r < 0.7) this.put("Mug", 0.56, 0.08, this.rnd() * 6, DESK_TOP);
      if (r > 0.35) this.put("Papers", -0.6, 0.16, this.rnd() * 0.6 - 0.3, DESK_TOP);
      if (n < 3 && this.rnd() < 0.4) this.put("PlantSmall", 0.68, -0.24, this.rnd() * 6, DESK_TOP);
      if (opt.lamp) this.put("DeskLamp", -0.7, -0.26, 0.9, DESK_TOP);
      if (this.rnd() < 0.5) this.put("TowerPC", 0.42, 0.02, 0, 0);
    });
  }

  monitor(x: number, y: number, z: number, rot: number, cell: number, s = 1) {
    this.put("Monitor", x, z, rot, y, s);
    this.screen(x + Math.sin(rot) * 0.017 * s, y + 0.326 * s, z + Math.cos(rot) * 0.017 * s, rot, 0.6 * s, 0.345 * s, cell);
  }

  laptop(x: number, y: number, z: number, rot: number, cell: number) {
    this.put("Laptop", x, z, rot, y);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    this.screen(x - 0.1455 * s, y + 0.1265, z - 0.1455 * c, rot, 0.31, 0.196, cell, -(17 * Math.PI) / 180);
  }

  rug(x: number, z: number, w: number, d: number, mat: MatKey = "rug", rot = 0) {
    this.at(x, z, rot, () => {
      this.box(mat, 0, 0.002, 0, w, 0.014, d);
      this.box(mat === "rug" ? "rugDark" : "rug", 0, 0.001, 0, w + 0.12, 0.011, d + 0.12);
    });
  }

  roundRug(x: number, z: number, r: number, mat: MatKey = "rug") {
    this.cyl(mat, x, 0.002, z, r, 0.014, r, 56);
  }

  plant(x: number, z: number, s = 1.35) {
    // In a tall planter, so it reads as a floor plant from across the room.
    this.cyl("white", x, 0, z, 0.24, 0.42, 0.3, 28);
    this.put("PlantLeafy", x, z, this.rnd() * 6, 0.24, s);
    this.solid(x, z, 0.6, 0.9, 0.6);
  }

  /** Sofa, coffee table and two armchairs on a rug, the sofa's back on local -z. */
  lounge(x: number, z: number, rot: number, chair: "LoungeChair" | "Armchair" = "LoungeChair", table: "RoundTable" | "CoffeeTable" = "RoundTable") {
    this.at(x, z, rot, () => {
      this.rug(0, 0.95, 3.4, 2.7);
      this.put("Sofa", 0, 0);
      this.put("Pillows", 0.42, 0.02, 0.1, 0.4, 0.8);
      this.put(table, 0, 1.25, Math.PI / 2, 0, table === "RoundTable" ? 0.75 : 1);
      this.put("Vase", 0.14, 1.2, 0, table === "RoundTable" ? 0.37 : 0.39, 0.7);
      this.put("Mug", -0.22, 1.32, 1, table === "RoundTable" ? 0.37 : 0.39);
      this.put(chair, -1.35, 1.35, Math.PI / 2 + 0.25);
      this.put(chair, 1.35, 1.5, -Math.PI / 2 - 0.3);
    });
  }

  /** Server racks shoulder to shoulder, fronts to local +z, on a plinth with a cable tray above. */
  racks(x: number, z: number, rot: number, n: number) {
    const w = n * 0.64;
    this.at(x, z, rot, () => {
      this.box("rubber", 0, 0, 0.1, w + 0.3, 0.06, 1.3);
      for (let i = 0; i < n; i++) this.put("ServerRack", -w / 2 + 0.32 + i * 0.64, 0, 0, 0.06);
      this.solid(0, 0, w, 2.1, 1);
      this.box("steel", 0, 2.45, -0.1, w + 0.2, 0.02, 0.34);
      for (const s of [-1, 1]) this.box("steel", 0, 2.45, -0.1 + s * 0.17, w + 0.2, 0.09, 0.015);
      this.box("black", 0, 2.47, -0.12, w, 0.05, 0.2, 0.02);
      for (let i = 0; i < n; i++) this.cyl("black", -w / 2 + 0.3 + i * 0.64, 2.08, -0.15, 0.03, 0.4, 0.03, 8);
      this.box("accentGlow", 0, 0.045, 0.755, w + 0.28, 0.012, 0.01);
    });
  }

  /** A shelf unit with things on it. */
  shelf(x: number, z: number, rot: number, items: "office" | "workshop" | "keys" = "office") {
    this.at(x, z, rot, () => {
      this.put("OpenShelf", 0, 0);
      const levels = [0.13, 0.64, 1.14, 1.65]; // tops of its boards (measured in blender)
      levels.forEach((y, i) => {
        if (items === "workshop") {
          if (i === 0) this.put("Toolbox", -0.25, 0, 0.1, y);
          if (i === 1) for (const k of [-0.28, 0.26]) this.put("Crate", k, 0, 0, y, 0.95);
          if (i === 2) this.put("Drill", -0.2, 0, 0.4, y), this.put("Multimeter", 0.22, 0, -0.2, y);
          if (i === 3) this.put("Box", 0.1, 0, 0.15, y, 0.8);
          if (i === 0) this.put("Box", 0.28, 0, -0.1, y, 0.85);
        } else {
          if (i === 0) for (const k of [-0.27, 0.24]) this.put("Box", k, 0, Math.PI / 2, y, 0.8);
          if (i === 1) this.binders(-0.48, y, 0.02, 9);
          if (i === 2) this.put("Vase", -0.3, 0, 0, y, 0.95), this.binders(0.02, y, 0.02, 5);
          if (i === 3) this.put("PlantSmall", 0.28, 0, 1, y, 1.2), this.binders(-0.46, y, 0.02, 6);
        }
      });
    });
  }

  /** Ring binders in a row, spines out. */
  binders(x: number, y: number, z: number, n: number, pitch = 0.062) {
    const mats: MatKey[] = ["black", "accentFelt", "white", "black", "felt"];
    for (let i = 0; i < n; i++) {
      const lean = this.rnd() < 0.12 ? 0.08 : 0;
      this.box(mats[Math.floor(this.rnd() * mats.length)], x + i * pitch, y, z, pitch - 0.006, 0.31, 0.24, 0, [0, 0, lean]);
    }
  }

  /** A glass wall with black mullions, `len` metres along local x and `h` high; you can't walk through it. */
  glass(x: number, z: number, rot: number, len: number, h = 2.7) {
    this.at(x, z, rot, () => {
      const n = Math.max(1, Math.round(len / 1.3));
      this.box("glass", 0, 0.06, 0, len, h - 0.12, 0.012);
      this.box("black", 0, 0, 0, len, 0.06, 0.06);
      this.box("black", 0, h - 0.06, 0, len, 0.06, 0.06);
      for (let i = 0; i <= n; i++) this.box("black", -len / 2 + (i * len) / n, 0, 0, 0.045, h, 0.055);
      this.solid(0, 0, len, h, 0.1);
    });
  }

  /** A long table with chairs down both sides, along local x. */
  table(x: number, z: number, rot: number, len: number, w: number, seats: number, on: "laptops" | "papers" = "laptops", cells = [0, 1, 2, 3]) {
    this.at(x, z, rot, () => {
      this.box("oak", 0, 0.715, 0, len, 0.04, w, 0.012);
      for (const s of [-1, 1]) {
        this.box("black", s * (len / 2 - 0.5), 0, 0, 0.07, 0.03, w * 0.74);
        this.box("black", s * (len / 2 - 0.5), 0.02, 0, 0.09, 0.7, 0.09);
        this.box("black", s * (len / 2 - 0.5), 0.69, 0, 0.07, 0.025, w * 0.8);
      }
      this.box("black", 0, 0.64, 0, len - 1, 0.05, 0.05);
      this.solid(0, 0, len, 0.78, w);
      for (let i = 0; i < seats; i++) {
        const k = -len / 2 + ((i + 0.5) * len) / seats;
        for (const s of [-1, 1]) {
          this.put("TaskChair", k + (this.rnd() - 0.5) * 0.15, s * (w / 2 + 0.3 + this.rnd() * 0.15), s > 0 ? Math.PI + (this.rnd() - 0.5) * 0.6 : (this.rnd() - 0.5) * 0.6);
          const zs = s * (w / 2 - 0.26);
          if (on === "laptops" && this.rnd() < 0.8) this.laptop(k, 0.755, zs, s > 0 ? 0 : Math.PI, cells[Math.floor(this.rnd() * cells.length)]);
          else this.put("Papers", k, zs, this.rnd() * 6, 0.755);
          if (this.rnd() < 0.5) this.put("Mug", k + 0.3, zs, this.rnd() * 6, 0.755);
        }
      }
    });
  }

  /** Acoustic baffles: felt fins hung from the ceiling, running along z between `z0` and `z1`. */
  baffles(x0: number, x1: number, z0: number, z1: number, step = 0.8, mat: MatKey = "felt") {
    for (let x = x0; x <= x1 + 0.01; x += step) this.box(mat, x, this.h - FLOOR_Y - 0.5, (z0 + z1) / 2, 0.05, 0.36, z1 - z0);
  }

  /** A round air duct along z with bands, and its hangers. */
  duct(x: number, z0: number, z1: number, r = 0.24) {
    const y = this.h - FLOOR_Y - r - 0.3;
    this.geo("chrome", new THREE.CylinderGeometry(r, r, z1 - z0, 26), x, y, (z0 + z1) / 2, [Math.PI / 2, 0, 0]);
    for (let z = z0 + 0.6; z < z1; z += 1.8) {
      this.geo("chrome", new THREE.CylinderGeometry(r + 0.018, r + 0.018, 0.05, 26), x, y, z, [Math.PI / 2, 0, 0]);
      this.cyl("black", x, y + r, z, 0.006, 0.3, 0.006, 5);
    }
  }

  /** The front doorway's clear path: nothing solid should stand in it. */
  get doorway() {
    return { x0: this.shell.doorX - DOOR_W / 2, x1: this.shell.doorX + DOOR_W / 2, h: DOOR_H };
  }
}

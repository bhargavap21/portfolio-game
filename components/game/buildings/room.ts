import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";
import { fitOut, ROOM_H, type Fitout, type ShopPart } from "./fitout";
import { ROOM_D } from "./plan";
import type { Store } from "./stores";

/**
 * A whole shop as one mesh: floor, walls, ceiling and everything in it, lit once as it is put together
 * (its lamps, daylight from the window, shade under and beside things), so it costs one draw call and no
 * lights. The same mesh is what you walk around in and what the window of a shop further off is a picture of.
 */
type Piece = { pos: Float32Array; nor: Float32Array; uv: Float32Array; col: Float32Array; slot: Float32Array; index: ArrayLike<number> };
export type ShopKit = { piece: (name: ShopPart) => Piece | null; glass: (name: ShopPart) => Piece | null; map: THREE.Texture; white: [number, number] };

export function loadShopKit(scene: THREE.Object3D): ShopKit {
  scene.updateMatrixWorld(true);
  const cache = new Map<string, Piece | null>();
  let map: THREE.Texture | null = null;
  const white: [number, number] = [0, 0];
  const get = (name: string): Piece | null => {
    if (cache.has(name)) return cache.get(name)!;
    let mesh: THREE.Mesh | null = null;
    scene.getObjectByName(name)?.traverse((o) => void ((o as THREE.Mesh).isMesh && (mesh ??= o as THREE.Mesh)));
    let out: Piece | null = null;
    if (mesh) {
      const m = mesh as THREE.Mesh;
      const g = m.geometry;
      const read = (n: string, size: number) => {
        const a = g.getAttribute(n);
        const v = new Float32Array(g.getAttribute("position").count * size);
        if (a) for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) v[i * size + k] = a.getComponent(i, k);
        return v;
      };
      const pos = read("position", 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.length; i += 3) v.fromArray(pos, i).applyMatrix4(m.matrixWorld).toArray(pos, i);
      const s = read("uv1", 2);
      const slot = new Float32Array(s.length / 2);
      for (let i = 0; i < slot.length; i++) slot[i] = Math.round(s[i * 2] * 8);
      out = { pos, nor: read("normal", 3), uv: read("uv", 2), col: read("color", 3), slot, index: g.index!.array };
    }
    cache.set(name, out);
    return out;
  };
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.map) map ??= m.map;
  });
  // The plain colours all point at the atlas's one white spot: any joinery vertex knows where.
  const box = get("LampTube")!;
  white[0] = box.uv[0];
  white[1] = box.uv[1];
  return { piece: (n) => get(n), glass: (n) => get(`${n}_glass`), map: map!, white };
}

const col = (hex: string) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b] as const;
};
const WARM = [1.12, 0.94, 0.74] as const;
const COOL = [0.98, 1.02, 1.04] as const;
const SKY = [0.8, 0.95, 1.12] as const;

export type ShopRoom = { geometry: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; fitout: Fitout; tris: number };

/** Takes 4 to 50 ms, so it stops for breath (see work.ts) between pieces of furniture. */
export function* buildRoom(s: Store, kit: ShopKit): Generator<void, ShopRoom> {
  const f = fitOut(s);
  const b = s.brand;
  const r = mulberry32(s.seed);
  const tint = [[1, 1, 1], col(b.paint), col(b.second), col(b.joinery), col(b.packs[0]), col(b.packs[1]), col(b.packs[2]), [1, 1, 1]] as const;
  const lampCol = f.puts.some((p) => p.part === "LampTube") ? COOL : WARM;

  let nv = 0;
  let ni = 0;
  for (const p of f.puts) {
    const g = kit.piece(p.part);
    if (g) {
      nv += g.pos.length / 3;
      ni += g.index.length;
    }
  }
  // The shell: a grid fine enough to carry the shade.
  const cells: { o: number[]; u: number[]; v: number[]; n: number[]; paint: (i: number, j: number) => readonly number[]; nu: number; nv: number; gap?: number }[] = [];
  const W = f.w / 2;
  const wall = col(b.walls);
  const dado = col(b.paint);
  const j0 = col(b.joinery);
  const FLOOR = 0.3;
  const nx = Math.round(f.w / FLOOR);
  const nz = Math.round(ROOM_D / FLOOR);
  const jitter = Array.from({ length: 997 }, () => 0.88 + r() * 0.2);
  const J = (i: number, j: number) => jitter[(i * 31 + j * 57) % 997];
  const scale = (c: readonly number[], k: number) => c.map((v) => v * k);
  const kind = b.floor;
  const light = [0.72, 0.7, 0.65];
  const floor = (i: number, j: number) => {
    if (kind === "checker") return scale((i + j) % 2 ? light : [0.09, 0.09, 0.1], J(i, j));
    if (kind === "tiles") return scale(col(b.second).map((v) => 0.25 + v * 0.4), J(i, j));
    if (kind === "concrete") return scale([0.34, 0.335, 0.325], 0.94 + (J(i, j) - 0.98) * 0.4);
    if (kind === "parquet") return scale([0.42, 0.24, 0.12], (Math.floor(i / 2) + Math.floor(j / 2)) % 2 ? J(i >> 1, j) * 0.86 : J(i, j >> 1) * 1.08);
    return scale([0.4, 0.24, 0.13], J(i, Math.floor((j + (i % 3) * 3) / 6)) * (i % 2 ? 0.93 : 1.04));
  };
  const wains = s.layout % 3;
  const wallPaint = (i: number, j: number) => {
    if (wains === 1) return j < 3 ? scale(dado, 0.8) : j === 3 ? scale(j0, 0.9) : wall;
    if (wains === 2 && j < 5) return scale(light, (i + j) % 2 ? 1 : 0.94);
    return j === 0 ? scale(j0, 0.8) : wall;
  };
  cells.push({ o: [-W, 0, -ROOM_D], u: [f.w / nx, 0, 0], v: [0, 0, ROOM_D / nz], n: [0, 1, 0], paint: floor, nu: nx, nv: nz });
  cells.push({ o: [-W, ROOM_H, -ROOM_D], u: [f.w / 8, 0, 0], v: [0, 0, ROOM_D / 8], n: [0, -1, 0], paint: () => [0.72, 0.71, 0.68], nu: 8, nv: 8 });
  const nh = 10;
  cells.push({ o: [-W, 0, -ROOM_D], u: [f.w / nx, 0, 0], v: [0, ROOM_H / nh, 0], n: [0, 0, 1], paint: s.layout % 2 ? (i, j) => (j === 0 ? scale(j0, 0.8) : scale(dado, 0.9)) : wallPaint, nu: nx, nv: nh });
  for (const q of [-1, 1]) cells.push({ o: [q * W, 0, -ROOM_D], u: [0, 0, ROOM_D / nz], v: [0, ROOM_H / nh, 0], n: [-q, 0, 0], paint: wallPaint, nu: nz, nv: nh });
  for (const c of cells) {
    nv += c.nu * c.nv * 4;
    ni += c.nu * c.nv * 6;
  }

  const pos = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const color = new Float32Array(nv * 3);
  const index = new Uint32Array(ni);
  let v = 0;
  let q = 0;

  /** Light arriving at a point: every lamp, a bounce off the room, and the day through the window. */
  const L = [0, 0, 0];
  const lightAt = (x: number, y: number, z: number, a: number, bb: number, c: number) => {
    const bounce = 0.36 + 0.1 * bb;
    L[0] = bounce * lampCol[0];
    L[1] = bounce * lampCol[1];
    L[2] = bounce * lampCol[2];
    for (const p of f.lamps) {
      const lx = p.x - x;
      const ly = p.y - y;
      const lz = p.z - z;
      const d2 = lx * lx + ly * ly + lz * lz;
      const d = Math.sqrt(d2) + 0.001;
      const k = (p.power * 1.5 * Math.max(0, 0.75 * ((lx * a + ly * bb + lz * c) / d) + 0.25)) / (0.9 + d2 * 0.42);
      L[0] += k * lampCol[0];
      L[1] += k * lampCol[1];
      L[2] += k * lampCol[2];
    }
    const day = (0.42 * Math.max(0, 0.6 * c + 0.4 + 0.15 * bb)) / (1 + z * z * 0.12);
    L[0] += day * SKY[0];
    L[1] += day * SKY[1];
    L[2] += day * SKY[2];
  };
  /** Shade on the shell from what stands on or against it. */
  const shade = (x: number, y: number, z: number, ny: number) => {
    let k = 1;
    for (const o of f.rects) {
      const dx = Math.max(o.x0 - x, 0, x - o.x1);
      const dz = Math.max(o.z0 - z, 0, z - o.z1);
      const dy = ny > 0 ? 0 : Math.max(0, y - o.h);
      const d = Math.hypot(dx, dz, dy);
      if (d < 0.45) k *= 0.5 + 0.5 * (d / 0.45);
    }
    const edge = ny ? Math.min(W - Math.abs(x), z + ROOM_D) : Math.min(y, ROOM_H - y, ...(Math.abs(Math.abs(x) - W) < 0.01 ? [z + ROOM_D] : [W - Math.abs(x)]));
    return Math.max(0.24, k) * (0.72 + 0.28 * Math.min(1, edge / 0.5));
  };

  for (const c of cells) {
    yield;
    for (let i = 0; i < c.nu; i++)
      for (let j = 0; j < c.nv; j++) {
        const p = c.paint(i, j);
        for (const [a, d] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          const x = c.o[0] + c.u[0] * (i + a) + c.v[0] * (j + d);
          const y = c.o[1] + c.u[1] * (i + a) + c.v[1] * (j + d);
          const z = c.o[2] + c.u[2] * (i + a) + c.v[2] * (j + d);
          pos.set([x, y, z], v * 3);
          uv.set(kit.white, v * 2);
          lightAt(x, y, z, c.n[0], c.n[1], c.n[2]);
          const k = shade(x, y, z, c.n[1]);
          color.set([p[0] * L[0] * k, p[1] * L[1] * k, p[2] * L[2] * k], v * 3);
          v++;
        }
        const e = v - 4;
        // Wind each face to look into the room.
        const nrm = new THREE.Vector3(...(c.u as [number, number, number])).cross(new THREE.Vector3(...(c.v as [number, number, number])));
        const flip = nrm.dot(new THREE.Vector3(...(c.n as [number, number, number]))) < 0;
        index.set(flip ? [e, e + 2, e + 1, e, e + 3, e + 2] : [e, e + 1, e + 2, e, e + 2, e + 3], q);
        q += 6;
      }
  }

  const glassPos: number[] = [];
  for (const p of f.puts) {
    yield;
    const g = kit.piece(p.part);
    if (!g) continue;
    const c = Math.cos(p.rot);
    const n = Math.sin(p.rot);
    const count = g.pos.length / 3;
    const lampOf = p.y >= ROOM_H;
    for (let i = 0; i < count; i++) {
      const x0 = g.pos[i * 3];
      const z0 = g.pos[i * 3 + 2];
      const x = p.x + x0 * c + z0 * n;
      const y = p.y + g.pos[i * 3 + 1];
      const z = p.z - x0 * n + z0 * c;
      const o = v + i;
      pos[o * 3] = x;
      pos[o * 3 + 1] = y;
      pos[o * 3 + 2] = z;
      uv[o * 2] = g.uv[i * 2];
      uv[o * 2 + 1] = g.uv[i * 2 + 1];
      const slot = g.slot[i];
      if (slot === 7) color.set([3.2 * lampCol[0], 3.2 * lampCol[1], 3.2 * lampCol[2]], o * 3);
      else {
        const nx0 = g.nor[i * 3];
        const nz0 = g.nor[i * 3 + 2];
        lightAt(x, y, z, nx0 * c + nz0 * n, g.nor[i * 3 + 1], -nx0 * n + nz0 * c);
        const t = tint[slot] ?? tint[0];
        const k = lampOf ? 1.5 : 1;
        color[o * 3] = g.col[i * 3] * t[0] * L[0] * k;
        color[o * 3 + 1] = g.col[i * 3 + 1] * t[1] * L[1] * k;
        color[o * 3 + 2] = g.col[i * 3 + 2] * t[2] * L[2] * k;
      }
    }
    for (let i = 0; i < g.index.length; i++) index[q + i] = g.index[i] + v;
    v += count;
    q += g.index.length;
    const gl = kit.glass(p.part);
    if (gl)
      for (let i = 0; i < gl.index.length; i++) {
        const e = gl.index[i] * 3;
        glassPos.push(p.x + gl.pos[e] * c + gl.pos[e + 2] * n, p.y + gl.pos[e + 1], p.z - gl.pos[e] * n + gl.pos[e + 2] * c);
      }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  let glass: THREE.BufferGeometry | null = null;
  if (glassPos.length) {
    glass = new THREE.BufferGeometry();
    glass.setAttribute("position", new THREE.Float32BufferAttribute(glassPos, 3));
    glass.computeVertexNormals();
  }
  return { geometry: g, glass, fitout: f, tris: ni / 3 };
}

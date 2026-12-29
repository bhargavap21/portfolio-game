import * as THREE from "three";
import { openings } from "./frontage";
import { storeOf } from "./stores";
import { BASE_Y, FRONT_H, GROUND, NORMALS, solids, type Hole, type Plan, type WallKind } from "./plan";

/** Poly Haven wall scans (scripts/wall-textures.py) and the size of one tile, in metres. */
export const WALL_TILE: Record<WallKind, number> = { redbrick: 3, tanbrick: 2, greybrick: 2, stone: 3, plaster: 2, darkbrick: 1.05, mixedbrick: 1.7, paintedbrick: 1.8, concrete: 2, siding: 1.57, boards: 1.8, metal: 2, tile: 2, clay: 2.5, slate: 1.5 };
export const WALL_KINDS = Object.keys(WALL_TILE) as WallKind[];
export const wallUrls = WALL_KINDS.flatMap((k) => ["albedo", "normal", "arm"].map((m) => `/textures/walls/${k}_${m}.webp`));

/** Weather on a wall: soot toward the pavement, broad blotches so a tiled scan never shows its grid, streaks. */
export function weather(m: THREE.MeshStandardMaterial, key: string, strength = 1) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\nvWall = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWall = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWall;
        float wh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          vec2 q = vec2(vWall.x + vWall.z, vWall.y);
          float blotch = wn(q * 0.23) * 0.6 + wn(q * 0.9 + 7.0) * 0.4;
          float streak = wn(vec2(q.x * 3.1, q.y * 0.16)) * wn(vec2(q.x * 0.7, 3.0));
          float dirt = mix(1.0, (0.84 + 0.28 * blotch) * (1.0 - 0.22 * smoothstep(0.3, 0.8, streak)), ${strength.toFixed(2)});
          diffuseColor.rgb *= dirt * mix(0.58, 1.0, smoothstep(-0.2, 2.6, vWall.y + wn(q * 1.7) * 0.7));
        }`,
      );
  };
  m.customProgramCacheKey = () => `weather-${key}`;
  return m;
}

export function wallMaterials(tex: THREE.Texture[]) {
  tex.forEach((t, i) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = i % 3 === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  });
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  const wall = (kind: WallKind, tint: string) => {
    const key = `${kind}${tint}`;
    let m = cache.get(key);
    if (!m) {
      const i = WALL_KINDS.indexOf(kind) * 3;
      m = weather(new THREE.MeshStandardMaterial({ color: tint, map: tex[i], normalMap: tex[i + 1], roughnessMap: tex[i + 2], roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) }), "wall");
      m.shadowSide = THREE.DoubleSide;
      cache.set(key, m);
    }
    return m;
  };
  const p = WALL_KINDS.indexOf("plaster") * 3;
  const trim = weather(new THREE.MeshStandardMaterial({ map: tex[p], normalMap: tex[p + 1], vertexColors: true, roughness: 0.82 }), "trim");
  trim.shadowSide = THREE.DoubleSide;
  return { wall, trim };
}

/** Quads with their own normals and colour, gathered into one geometry. */
export class Quads {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private c = new THREE.Color("#fff");
  color(c: string | THREE.Color) {
    this.c.set(c);
    return this;
  }
  /** Corners counter-clockwise as seen from outside. */
  quad(p: number[][], n: number[], uv: number[][]) {
    const b = this.pos.length / 3;
    p.forEach((v, i) => {
      this.pos.push(v[0], v[1], v[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(uv[i][0], uv[i][1]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    });
    for (let i = 2; i < p.length; i++) this.idx.push(b, b + i - 1, b + i);
  }
  /** A flat piece at any angle, counter-clockwise from outside, its texture level with the ground. */
  flat(p: number[][], tile = 2) {
    // Summed round every edge (Newell), not taken from the first three corners: on a square building a hipped
    // roof's ridge is a point, so two corners coincide, and a zero normal is NaN once a shader normalises it.
    const n = new THREE.Vector3();
    p.forEach(([ax, ay, az], i) => {
      const [bx, by, bz] = p[(i + 1) % p.length];
      n.x += (ay - by) * (az + bz);
      n.y += (az - bz) * (ax + bx);
      n.z += (ax - bx) * (ay + by);
    });
    if (n.lengthSq() < 1e-12) return; // no area, nothing to draw
    n.normalize();
    const u = Math.abs(n.y) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize();
    const v = n.clone().cross(u);
    const q = new THREE.Vector3();
    this.quad(p, n.toArray(), p.map((e) => [q.set(e[0], e[1], e[2]).dot(u) / tile, q.dot(v) / tile]));
  }
  /** An upright box, textured at `tile` metres; leave out the faces nobody sees. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tile = 2, skip = "") {
    const s = 1 / tile;
    const q = (k: string, p: number[][], n: number[], u: (v: number[]) => number[]) => !skip.includes(k) && this.quad(p, n, p.map((v) => u(v).map((a) => a * s)));
    q("r", [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], (v) => [-v[2], v[1]]);
    q("l", [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], (v) => [v[2], v[1]]);
    q("t", [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], (v) => [v[0], -v[2]]);
    q("b", [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], (v) => [v[0], v[2]]);
    q("f", [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], (v) => [v[0], v[1]]);
    q("k", [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], (v) => [-v[0], v[1]]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** How far a window's reveal runs back into the wall. */
const REVEAL = 0.24;

/** The wall skins, in the building's own frame: upstairs and ground floor may be faced differently. */
export function wallGeometry(p: Plan) {
  const upper = new Quads();
  const lower = p.base.wall === p.wall && p.base.tint === p.tint ? upper : new Quads();
  const face = (g: Quads, tile: number, f: number, half: number, L: number, y0: number, y1: number, holes: Hole[]) => {
    const [nx, nz] = NORMALS[f];
    // Local (u along the face, y, out) to the building's frame.
    const P = (u: number, y: number, o = 0) => [nx * (half + o) + nz * u, y, nz * (half + o) - nx * u];
    const N = [nx, 0, nz];
    const k = 1 / tile;
    const off = f * 0.37; // so corners don't mirror
    const rect = (u0: number, u1: number, a: number, b: number) => {
      if (u1 - u0 < 0.001 || b - a < 0.001) return;
      g.quad([P(u0, a), P(u1, a), P(u1, b), P(u0, b)], N, [[u0, a], [u1, a], [u1, b], [u0, b]].map(([u, y]) => [u * k + off, y * k]));
    };
    // Full-height strips between columns of holes, and the pieces above and below each hole.
    const cols = new Map<string, Hole[]>();
    for (const h of holes) {
      const key = `${h.u0.toFixed(2)}|${h.u1.toFixed(2)}`;
      cols.set(key, [...(cols.get(key) ?? []), h]);
    }
    const sorted = [...cols.values()].sort((a, b) => a[0].u0 - b[0].u0);
    let u = -L / 2;
    for (const col of sorted) {
      const { u0, u1 } = col[0];
      rect(u, u0, y0, y1);
      col.sort((a, b) => a.y0 - b.y0);
      let y = y0;
      for (const h of col) {
        rect(u0, u1, y, h.y0);
        y = h.y1;
        if (h.open) continue;
        const T = [-nz, 0, nx]; // the way u falls
        const side = (uu: number, sgn: number, top: number) => {
          const a = P(uu, h.y0), b = P(uu, h.y0, -REVEAL), c = P(uu, top, -REVEAL), d = P(uu, top);
          const n = [T[0] * sgn, 0, T[2] * sgn];
          const uv = [[0, h.y0], [REVEAL, h.y0], [REVEAL, top], [0, top]].map(([s, t]) => [s * k, t * k]);
          if (sgn > 0) g.quad([b, a, d, c], n, [uv[1], uv[0], uv[3], uv[2]]);
          else g.quad([a, b, c, d], n, uv);
        };
        const spring = h.arch ? h.y1 - h.arch : h.y1;
        side(u0, -1, spring);
        side(u1, 1, spring);
        g.quad([P(u0, h.y0), P(u1, h.y0), P(u1, h.y0, -REVEAL), P(u0, h.y0, -REVEAL)], [0, 1, 0], [[u0, 0], [u1, 0], [u1, REVEAL], [u0, REVEAL]].map(([s, t]) => [s * k, t * k]));
        // The head: flat, or an arc with the wall filled in above it.
        const n = h.arch ? 8 : 1;
        const at = (i: number) => {
          const s = i / n;
          return [u0 + (u1 - u0) * s, h.arch ? spring + h.arch * (1 - (2 * s - 1) ** 2) : h.y1];
        };
        for (let i = 0; i < n; i++) {
          const [a, ya] = at(i);
          const [b, yb] = at(i + 1);
          g.quad([P(a, ya, -REVEAL), P(b, yb, -REVEAL), P(b, yb), P(a, ya)], [0, -1, 0], [[a, 0], [b, 0], [b, REVEAL], [a, REVEAL]].map(([s, t]) => [s * k, t * k]));
          if (h.arch) g.quad([P(a, ya), P(b, yb), P(b, h.y1), P(a, h.y1)], N, [[a, ya], [b, yb], [b, h.y1], [a, h.y1]].map(([s, t]) => [s * k + off, t * k]));
        }
      }
      rect(u0, u1, y, y1);
      u = u1;
    }
    rect(u, L / 2, y0, y1);
  };
  // Some shops have no front of their own, only a door and windows in the wall (frontage.ts).
  const cut = (h: Hole): Hole[] => {
    const unit = h.open && p.shops.find((s) => s.face === h.face && Math.abs(s.u - (h.u0 + h.u1) / 2) < 0.01);
    const store = unit && storeOf(unit);
    const list = store && openings(store);
    return list ? list.map((o) => ({ face: h.face, tier: -1, u0: unit.u + o.x0, u1: unit.u + o.x1, y0: o.y0 ? o.y0 + BASE_Y : 0, y1: o.y1 + BASE_Y, arch: o.arch || undefined })) : [h];
  };
  for (let f = 0; f < 4; f++) {
    face(lower, WALL_TILE[p.base.wall], f, (f < 2 ? p.w : p.d) / 2, f < 2 ? p.d : p.w, 0, GROUND, p.holes.filter((h) => h.tier === -1 && h.face === f).flatMap(cut));
    if (p.bare) continue;
    p.tiers.forEach((t, i) => {
      const holes = p.holes.filter((h) => h.tier === i && h.face === f);
      const top = t.y0 + t.h + p.parapet;
      const rows = p.staggered ? t.floors : 1;
      for (let k = 0; k < rows; k++) {
        const a = t.y0 + k * p.storey;
        const b = k === rows - 1 ? top : a + p.storey;
        face(upper, WALL_TILE[p.wall], f, (f < 2 ? t.w : t.d) / 2, f < 2 ? t.d : t.w, a, b, rows > 1 ? holes.filter((h) => h.y0 >= a && h.y0 < b) : holes);
      }
    });
  }
  const roof = new Quads();
  const tile = { wall: WALL_TILE[p.wall], roof: p.roofSkin ? WALL_TILE[p.roofSkin.wall] : 2 };
  for (const b of p.boxes) if (b.mat) (b.mat === "wall" ? upper : roof).box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, tile[b.mat]);
  for (const q of p.polys) if (q.mat) (q.mat === "wall" ? upper : roof).flat(q.p, tile[q.mat]);
  return { upper: upper.build(), lower: lower === upper ? null : lower.build(), roof: roof.idx.length ? roof.build() : null };
}

/** Stone and lead: string courses, piers, copings, plinth, roofs, and the dark core that keeps light from shining through. */
export function trimGeometry(p: Plan) {
  const g = new Quads();
  const ring = (w: number, d: number, y0: number, y1: number, out: number, thick = out + 0.02) => {
    const x = w / 2 + out;
    const z = d / 2 + out;
    g.box(-x, x, y0, y1, z - thick, z, 2, "k");
    g.box(-x, x, y0, y1, -z, -z + thick, 2, "f");
    g.box(x - thick, x, y0, y1, -z + thick, z - thick, 2, "lfk");
    g.box(-x, -x + thick, y0, y1, -z + thick, z - thick, 2, "rfk");
  };
  const parapet = p.parapet;
  // The plaster under all trim is a mid grey: lift a colour to land where it was asked to.
  const kit = !p.boxes.length;
  const paint = (c: string) => new THREE.Color(c).multiplyScalar(kit ? 1 : 1.9);
  for (const b of p.boxes) if (!b.mat) g.color(paint(b.color)).box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1);
  for (const q of p.polys) if (!q.mat) g.color(paint(q.color)).flat(q.p);
  g.color(paint(p.trim));
  // Where the ground floor ends: a moulded string course.
  ring(p.w, p.d, GROUND - 0.16, GROUND + 0.06, 0.09);
  ring(p.w, p.d, GROUND + 0.06, GROUND + 0.14, 0.15);
  // Plinth, broken where doors and shops come down to the pavement.
  const low = new Set(["LoftDoor", "AptDoor", "Garage"]);
  for (let f = 0; f < 4; f++) {
    const [nx, nz] = NORMALS[f];
    const half = (f < 2 ? p.w : p.d) / 2;
    const L = f < 2 ? p.d : p.w;
    const gaps = [
      ...p.holes.filter((h) => h.face === f && h.tier === -1 && h.open).map((h) => [h.u0, h.u1]),
      ...p.fittings.filter((t) => t.face === f && t.tier === -1 && low.has(t.part)).map((t) => (t.part === "Garage" ? [t.u - 1.7, t.u + 1.7] : [t.u - 0.98, t.u + 0.98])),
    ].sort((a, b) => a[0] - b[0]);
    let u = -L / 2 - 0.06;
    for (const [a, b] of [...gaps, [L / 2 + 0.06, 0]]) {
      if (a - u > 0.05) {
        const c = [(u + a) / 2, (a - u) / 2];
        const cx = nx * (half + 0.03) + nz * c[0];
        const cz = nz * (half + 0.03) - nx * c[0];
        const hx = nx ? 0.03 : c[1];
        const hz = nz ? 0.03 : c[1];
        g.box(cx - hx, cx + hx, 0, 0.55, cz - hz, cz + hz, 2, "b");
      }
      u = b;
    }
  }
  p.tiers.forEach((t, i) => {
    const top = t.y0 + t.h;
    const x = t.w / 2;
    const z = t.d / 2;
    g.color(paint(p.trim));
    if (p.style === "deco") {
      // Piers run the height of the tower and break its skyline.
      for (let f = 0; f < 4; f++) {
        const [nx, nz] = NORMALS[f];
        const half = (f < 2 ? t.w : t.d) / 2;
        const n = (f < 2 ? t.d : t.w) / 3;
        for (let k = 0; k <= n; k++) {
          const u = -((n * 3) / 2) + k * 3;
          const edge = k === 0 || k === n;
          const cx = nx * (half + 0.09) + nz * (edge ? u - Math.sign(u) * 0.21 : u);
          const cz = nz * (half + 0.09) - nx * (edge ? u - Math.sign(u) * 0.21 : u);
          const hx = nx ? 0.1 : 0.3;
          const hz = nz ? 0.1 : 0.3;
          g.box(cx - hx, cx + hx, t.y0 + 0.14, top + 1.25, cz - hz, cz + hz, 2, "b");
        }
      }
      ring(t.w, t.d, top - 0.1, top + 0.12, 0.06);
    } else if (p.style === "apartment") {
      if (t.floors > 3) ring(t.w, t.d, t.y0 + 9 - 0.08, t.y0 + 9.08, 0.05);
    } else if (p.style === "loft") {
      ring(t.w, t.d, t.y0 + t.h - 0.05, t.y0 + t.h + 0.15, 0.05);
    } else if (p.style === "modern") {
      // Slab edges show as thin bands.
      for (let k = 1; k < t.floors; k++) ring(t.w, t.d, t.y0 + k * 3 - 0.07, t.y0 + k * 3 + 0.07, 0.03);
    }
    // Coping, the inside of the parapet, the roof.
    if (!parapet) {
      if (p.flat) g.color("#4a4b4c").quad([[-x, top + 0.045, z], [x, top + 0.045, z], [x, top + 0.045, -z], [-x, top + 0.045, -z]], [0, 1, 0], [[0, 0], [t.w / 2, 0], [t.w / 2, t.d / 2], [0, t.d / 2]]);
      return;
    }
    ring(t.w, t.d, top + parapet, top + parapet + 0.08, 0.05, 0.36);
    g.color(new THREE.Color(p.trim).multiplyScalar(0.6));
    const y1 = top + parapet;
    const n = 0.26;
    g.quad([[-x + n, top, -z + n], [x - n, top, -z + n], [x - n, y1, -z + n], [-x + n, y1, -z + n]], [0, 0, 1], [[0, 0], [t.w / 2, 0], [t.w / 2, 0.4], [0, 0.4]]);
    g.quad([[x - n, top, z - n], [-x + n, top, z - n], [-x + n, y1, z - n], [x - n, y1, z - n]], [0, 0, -1], [[0, 0], [t.w / 2, 0], [t.w / 2, 0.4], [0, 0.4]]);
    g.quad([[-x + n, top, z - n], [-x + n, top, -z + n], [-x + n, y1, -z + n], [-x + n, y1, z - n]], [1, 0, 0], [[0, 0], [t.d / 2, 0], [t.d / 2, 0.4], [0, 0.4]]);
    g.quad([[x - n, top, -z + n], [x - n, top, z - n], [x - n, y1, z - n], [x - n, y1, -z + n]], [-1, 0, 0], [[0, 0], [t.d / 2, 0], [t.d / 2, 0.4], [0, 0.4]]);
    g.color(i % 2 ? "#5d5a55" : "#4a4b4c");
    g.quad([[-x, top + 0.04, z], [x, top + 0.04, z], [x, top + 0.04, -z], [-x, top + 0.04, -z]], [0, 1, 0], [[0, 0], [t.w / 2, 0], [t.w / 2, t.d / 2], [0, t.d / 2]]);
  });
  // The core: behind the glass, in front of nothing.
  g.color("#0b0b0c");
  for (const s of solids(p)) {
    const c = 0.3;
    const up = s.y0 > 1;
    if (up && p.bare) continue;
    const inset = (v: number, edge: number) => (Math.abs(Math.abs(v) - edge) < 0.01 ? v - Math.sign(v) * c : v);
    const t = up ? p.tiers.find((q) => Math.abs(q.w / 2 - s.x1) < 0.01 && Math.abs(q.d / 2 - s.z1) < 0.01) ?? p.tiers[0] : { w: p.w, d: p.d };
    g.box(inset(s.x0, t.w / 2), inset(s.x1, t.w / 2), up ? s.y0 : BASE_Y, up ? s.y1 - 0.95 : FRONT_H - 0.25, inset(s.z0, t.d / 2), inset(s.z1, t.d / 2), 2, up ? "t" : "bt");
  }
  return g.build();
}

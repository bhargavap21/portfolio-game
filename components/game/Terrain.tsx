"use client";
import { memo, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { CuboidCollider, RigidBody, TrimeshCollider } from "@react-three/rapier";
import { world } from "@/lib/content";
import { BLOCK, CHUNK, budget, live, LOW } from "./shared";
import {
  ALL_CHUNKS, BRIDGES, CELLS, COUNTRY_ROADS, MARINA, PATHS, PIER, QUAY_X, WATER, bridgeY, cover, groundY, heights, inland, isUrban, junction, nearRoad, roadX, roadZ, roughY, smooth,
  type RoadPoint,
} from "./layout";
import { pontoons } from "./wilds";
import { chunkData, TONES, untile, useFacadeTextures, useGroundTextures } from "./City";
import { registerGlow } from "./Lighting";
import { wetten } from "./Weather";

/**
 * Everything that isn't a city block: hills, fields, riverbanks and beaches as terrain meshes, one level of
 * water round and through the island, bridges, country roads, quays, and a coarse copy of the whole island
 * for the distance. Heights and surfaces come from layout.ts.
 */

/** Chunks drawn in detail, for shaders that must keep out of their way: the middle one and the radius. */
export const loaded = { uChunk: { value: new THREE.Vector2() }, uR2: { value: 10 } };
export const IN_LOADED = /* glsl */ `
  uniform vec2 uChunk; uniform float uR2;
  bool inLoaded(vec2 p) { vec2 c = floor(p / ${CHUNK.toFixed(1)} + 0.5) - uChunk; return dot(c, c) <= uR2 + 0.5; }`;

/* ---------- Ground material ---------- */

const EXTRA = ["sand", "rock", "soil", "path", "planks"] as const;
function useExtraTextures() {
  const tex = useTexture(EXTRA.flatMap((s) => ["albedo", "normal"].map((k) => `/textures/ground/${s}_${k}.webp`)));
  return useMemo(() => {
    tex.forEach((t, i) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.colorSpace = i % 2 ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.needsUpdate = true;
    });
    return Object.fromEntries(EXTRA.map((s, i) => [s, { albedo: tex[i * 2], normal: tex[i * 2 + 1] }])) as Record<(typeof EXTRA)[number], { albedo: THREE.Texture; normal: THREE.Texture }>;
  }, [tex]);
}

/**
 * Grass, sand, rock and soil blended by the weights in each vertex (`aCover`), tinted by its colour. Sampled by
 * world position; rock is also projected from the side, so cliffs don't smear.
 */
function terrainMaterial(grass: { albedo: THREE.Texture; normal: THREE.Texture }, ex: ReturnType<typeof useExtraTextures>, far: boolean) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, loaded, {
      tGrass: { value: grass.albedo }, tSand: { value: ex.sand.albedo }, tRock: { value: ex.rock.albedo }, tSoil: { value: ex.soil.albedo },
      nGrass: { value: grass.normal }, nRock: { value: ex.rock.normal }, nSand: { value: ex.sand.normal },
    });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aCover;\nvarying vec4 vCover;\nvarying vec3 vW;\nvarying vec3 vWN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCover = aCover;\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${IN_LOADED}
        uniform sampler2D tGrass, tSand, tRock, tSoil, nGrass, nRock, nSand;
        varying vec4 vCover; varying vec3 vW; varying vec3 vWN;
        float tHash(vec2 p) { p = fract(p * vec2(223.3, 751.7)); p += dot(p, p + 27.4); return fract(p.x * p.y); }
        float tNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tHash(i), tHash(i + vec2(1, 0)), f.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), f.x), f.y); }
        vec3 wSide; float wUp;
        vec3 rockAt(sampler2D t) {
          vec3 s = mix(texture2D(t, vW.zy / 5.0).rgb, texture2D(t, vW.xy / 5.0).rgb, step(abs(vWN.x), abs(vWN.z)));
          vec3 big = mix(texture2D(t, vW.zy / 13.7 + 0.31).rgb, texture2D(t, vW.xy / 13.7 + 0.31).rgb, step(abs(vWN.x), abs(vWN.z)));
          s = mix(s, big, 0.55);
          return mix(s, texture2D(t, vW.xz / 5.0).rgb, smoothstep(0.6, 0.8, vWN.y));
        }
        vec4 gW;`,
      )
      .replace("void main() {", `void main() {\n${far ? "if (inLoaded(vW.xz)) discard;" : ""}`)
      .replace(
        "#include <map_fragment>",
        `{
          // Edges between surfaces follow the grain of the ground instead of the 2 m triangles.
          float n = tNoise(vW.xz * 1.7) * 0.6 + tNoise(vW.xz * 6.3) * 0.4 - 0.5;
          gW = smoothstep(0.3, 0.7, vCover + n * 0.55 * step(0.01, vCover));
          vec2 p = vW.xz;
          float turn = smoothstep(0.42, 0.58, tNoise(p / 3.1));
          vec3 g = mix(texture2D(tGrass, p / 3.0).rgb, texture2D(tGrass, p.yx / 3.7 + 0.37).rgb, turn);
          // The scan is late-summer straw; pull it to living grass, uneven from place to place.
          g *= vec3(0.50, 0.76, 0.40) * vColor.rgb * mix(0.78, 1.12, tNoise(p * 0.07)) * mix(0.9, 1.08, tNoise(p * 0.4));
          vec3 c = g;
          vec3 soil = mix(texture2D(tSoil, p / 4.0).rgb, texture2D(tSoil, p.yx / 5.3).rgb, turn);
          c = mix(c, soil * vec3(1.15, 1.05, 0.95), gW.z);
          c = mix(c, mix(texture2D(tSand, p / 4.0).rgb, texture2D(tSand, p.yx / 5.1).rgb, turn) * vec3(1.2, 1.08, 0.86), gW.x);
          // The scan is red desert stone; ours is grey sea cliff.
          vec3 rk = rockAt(tRock); rk = mix(vec3(dot(rk, vec3(0.3, 0.6, 0.1))), rk, 0.3) * 1.35;
          c = mix(c, rk, gW.y);
          // Streets and blocks, for the parts of the island drawn from afar.
          vec2 q = abs(fract(p / ${CHUNK.toFixed(1)} + 0.5) - 0.5) * ${CHUNK.toFixed(1)};
          c = mix(c, vec3(max(q.x, q.y) > 20.5 ? 0.07 : 0.2), vCover.w);
          // Wet along the waterline.
          c *= mix(0.55, 1.0, smoothstep(${(WATER - 0.1).toFixed(2)}, ${(WATER + 0.55).toFixed(2)}, vW.y));
          diffuseColor.rgb *= c;
        }
        #include <map_fragment>`,
      )
      .replace("#include <color_fragment>", "")
      .replace(
        "#include <normal_fragment_maps>",
        `{
          vec3 nT = mix(texture2D(nGrass, vW.xz / 3.0).xyz, texture2D(nSand, vW.xz / 4.0).xyz, gW.x);
          nT = mix(nT, rockAt(nRock), gW.y) * 2.0 - 1.0;
          float k = 1.0 - smoothstep(30.0, 140.0, length(vViewPosition));
          vec3 bump = (viewMatrix * vec4(nT.x, 0.0, -nT.y, 0.0)).xyz;
          normal = normalize(normal + bump * k * mix(0.8, 1.5, gW.y));
        }`,
      );
  };
  m.customProgramCacheKey = () => `terrain${far ? "-far" : ""}`;
  return wetten(m, 0);
}

/** A grid of terrain: n x n cells of `step` metres from (x0, z0), with heights, normals, covers and tints. */
function gridGeometry(x0: number, z0: number, n: number, step: number, y: (i: number, j: number) => number, keep: (i: number, j: number) => boolean, city = false) {
  const w = n + 1;
  const pos = new Float32Array(w * w * 3);
  const nor = new Float32Array(w * w * 3);
  const col = new Float32Array(w * w * 3);
  const cov = new Float32Array(w * w * 4);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * w + i;
      const x = x0 + i * step;
      const z = z0 + j * step;
      const h = y(i, j);
      pos.set([x, h, z], k * 3);
      const nx = y(i - 1, j) - y(i + 1, j);
      const nz = y(i, j - 1) - y(i, j + 1);
      const l = Math.hypot(nx, 2 * step, nz);
      nor.set([nx / l, (2 * step) / l, nz / l], k * 3);
      const c = cover(x, z, h, (2 * step) / l);
      col.set(c.tint, k * 3);
      cov.set([c.sand, c.rock, c.soil, city && isUrban(Math.round(x / CHUNK), Math.round(z / CHUNK)) ? 1 : 0], k * 4);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!keep(i, j)) continue;
      const a = j * w + i;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aCover", new THREE.BufferAttribute(cov, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const chunkGeo = new Map<string, THREE.BufferGeometry>();
function wildGeometry(cx: number, cz: number) {
  const key = `${cx},${cz}`;
  const hit = chunkGeo.get(key);
  if (hit) return hit;
  const h = heights(cx, cz);
  const w = CELLS + 1;
  const step = CHUNK / CELLS;
  const x0 = (cx - 0.5) * CHUNK;
  const z0 = (cz - 0.5) * CHUNK;
  const at = (i: number, j: number) => (i >= 0 && j >= 0 && i <= CELLS && j <= CELLS ? h[j * w + i] : roughY(x0 + i * step, z0 + j * step));
  const g = gridGeometry(x0, z0, CELLS, step, at, () => true);
  chunkGeo.set(key, g);
  return g;
}

/* ---------- One chunk of open land ---------- */

export type WildMats = { terrain: THREE.Material; asphalt: THREE.Material; sidewalk: THREE.Material };
const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const cube = new THREE.BoxGeometry(1, 1, 1);
const HALF = CHUNK / 2;
/** Pavement on the open side of a street: from the kerb (3.5 m from the middle) to this far from the chunk's edge. */
const WALK = 6.1;

type Strip = { x: number; z: number; w: number; d: number };
/** The open side of the streets round a wild chunk: its half of the asphalt, and a pavement. */
export function streetSides(cx: number, cz: number) {
  const road: Strip[] = [];
  const walk: Strip[] = [];
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const east = roadX(cx, cz);
  const west = roadX(cx - 1, cz);
  const south = roadZ(cx, cz);
  const north = roadZ(cx, cz - 1);
  const mid = HALF - 2.5;
  if (east) road.push({ x: ox + mid, z: oz, w: 5, d: CHUNK });
  if (west) road.push({ x: ox - mid, z: oz, w: 5, d: CHUNK });
  if (south) road.push({ x: ox, z: oz + mid, w: CHUNK, d: 5 });
  if (north) road.push({ x: ox, z: oz - mid, w: CHUNK, d: 5 });
  for (const [sx, sz, a, b] of [[1, 1, east, south], [-1, 1, west, south], [1, -1, east, north], [-1, -1, west, north]] as const)
    if (!a && !b && junction(cx - (sx < 0 ? 1 : 0), cz - (sz < 0 ? 1 : 0))) road.push({ x: ox + sx * mid, z: oz + sz * mid, w: 5, d: 5 });
  // The pavement stops for a street that goes on, or for a country road that starts there.
  const w = WALK - 3.5;
  const off = HALF - 3.5 - w / 2;
  const open = (x: number, z: number) => (nearRoad(x, z)?.gap ?? 9) < 0;
  const bridge = (z: number) => cx === -2 && BRIDGES.some((b) => Math.abs(b.z - z) < 1);
  const run = (side: "x" | "z", s: number) => {
    const lo = side === "x" ? north || bridge(oz - HALF) || open(ox + s * (HALF - 4), oz - HALF + 1) : west || open(ox - HALF + 1, oz + s * (HALF - 4));
    const hi = side === "x" ? south || bridge(oz + HALF) || open(ox + s * (HALF - 4), oz + HALF - 1) : east || open(ox + HALF - 1, oz + s * (HALF - 4));
    const a = lo ? -HALF + 3.5 : -HALF;
    const b = hi ? HALF - 3.5 : HALF;
    const m = (a + b) / 2;
    walk.push(side === "x" ? { x: ox + s * off, z: oz + m, w, d: b - a } : { x: ox + m, z: oz + s * off, w: b - a, d: w });
  };
  if (east) run("x", 1);
  if (west) run("x", -1);
  if (south) run("z", 1);
  if (north) run("z", -1);
  return { road, walk };
}

export const WildChunk = memo(function WildChunk({ cx, cz, near, mats }: { cx: number; cz: number; near: boolean; mats: WildMats }) {
  const geo = useMemo(() => wildGeometry(cx, cz), [cx, cz]);
  const { road, walk } = useMemo(() => streetSides(cx, cz), [cx, cz]);
  return (
    <group>
      <mesh geometry={geo} material={mats.terrain} receiveShadow castShadow={near} />
      {road.map((s, i) => (
        <mesh key={`r${i}`} geometry={flat} material={mats.asphalt} position={[s.x, 0.004, s.z]} scale={[s.w, 1, s.d]} receiveShadow />
      ))}
      {walk.map((s, i) => (
        <mesh key={`w${i}`} geometry={cube} material={mats.sidewalk} position={[s.x, 0.03, s.z]} scale={[s.w, 0.1, s.d]} receiveShadow />
      ))}
    </group>
  );
});

/** The ground you stand on out here. Mounted a ring wider than walls and props, so nothing drives off its edge. */
export const WildFloor = memo(function WildFloor({ cx, cz }: { cx: number; cz: number }) {
  const { verts, idx } = useMemo(() => {
    const g = wildGeometry(cx, cz);
    return { verts: g.attributes.position.array as Float32Array, idx: new Uint32Array(g.index!.array) };
  }, [cx, cz]);
  const { walk } = useMemo(() => streetSides(cx, cz), [cx, cz]);
  return (
    <RigidBody type="fixed" colliders={false}>
      <TrimeshCollider args={[verts, idx]} />
      {walk.map((s, i) => (
        <CuboidCollider key={i} args={[s.w / 2, 0.05, s.d / 2]} position={[s.x, 0.03, s.z]} />
      ))}
    </RigidBody>
  );
});

/* ---------- Ribbons: country roads and gravel paths ---------- */

type Ribbon = { points: RoadPoint[]; half: number; closed?: boolean };
/** A strip along a line. `follow` hugs the terrain (paths); otherwise it runs at the line's own height (roads). */
function ribbonGeometry(ribbons: Ribbon[], across: number, y: (p: RoadPoint, x: number, z: number) => number, skirt = 0) {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (const r of ribbons) {
    const base = pos.length / 3;
    const cols = across + 1 + (skirt ? 2 : 0);
    r.points.forEach((p) => {
      for (let c = 0; c < cols; c++) {
        const inner = skirt ? Math.min(across, Math.max(0, c - 1)) : c;
        const u = (inner / across) * 2 - 1;
        const x = p.x - p.tz * u * r.half;
        const z = p.z + p.tx * u * r.half;
        const down = skirt && (c === 0 || c === cols - 1);
        pos.push(x, y(p, x, z) - (down ? skirt : 0), z);
        uv.push(u, p.d);
        nor.push(down ? -p.tz * u : 0, down ? 0 : 1, down ? p.tx * u : 0);
      }
    });
    const n = r.points.length;
    for (let i = 0; i < (r.closed ? n : n - 1); i++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = base + i * cols + c;
        const b = base + ((i + 1) % n) * cols + c;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Facing up whichever way the line runs.
  const p = g.attributes.position;
  const e1 = new THREE.Vector3().fromBufferAttribute(p, idx[1]).sub(new THREE.Vector3().fromBufferAttribute(p, idx[0]));
  const e2 = new THREE.Vector3().fromBufferAttribute(p, idx[2]).sub(new THREE.Vector3().fromBufferAttribute(p, idx[0]));
  if (e1.cross(e2).y < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx);
  return g;
}

/** Paint for a country road: worn edge lines and a dashed middle, from the ribbon's own (across, along) coordinates. */
function paintCountryRoad(m: THREE.MeshStandardMaterial) {
  const prev = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vLane;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLane = uv;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vLane;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        { float a = abs(vLane.x);
          float edge = smoothstep(0.018, 0.012, abs(a - 0.93));
          float mid = smoothstep(0.02, 0.014, a) * step(fract(vLane.y / 7.0), 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52), edge * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.36, 0.06), mid * 0.85); }`,
      );
  };
  m.customProgramCacheKey = () => `${key}|country`;
  return m;
}

/** Stretches of country road that stand clear of the ground: where the lake road crosses the river. */
function overWater() {
  const out: { p: RoadPoint; half: number }[] = [];
  for (const r of COUNTRY_ROADS) for (const p of r.points) if (p.y - groundY(p.x, p.z) > 0.9) out.push({ p, half: r.half });
  return out;
}

/* ---------- Boxes: bridges, quays, pontoons, the pier ---------- */

type Part = { p: [number, number, number]; s: [number, number, number]; yaw?: number; pitch?: number; solid?: boolean };
function boxes(parts: Part[]) {
  const m = new THREE.Matrix4();
  return (mat: THREE.Material) => {
    const im = new THREE.InstancedMesh(cube, mat, parts.length);
    parts.forEach((b, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(...b.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(b.pitch ?? 0, b.yaw ?? 0, 0, "YXZ")), new THREE.Vector3(...b.s))));
    im.castShadow = im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  };
}
function Solid({ parts }: { parts: Part[] }) {
  return (
    <RigidBody type="fixed" colliders={false}>
      {parts.filter((b) => b.solid).map((b, i) => (
        <CuboidCollider key={i} args={[b.s[0] / 2, b.s[1] / 2, b.s[2] / 2]} position={b.p} rotation={new THREE.Euler(b.pitch ?? 0, b.yaw ?? 0, 0, "YXZ").toArray().slice(0, 3) as [number, number, number]} />
      ))}
    </RigidBody>
  );
}

/** The city's four street bridges: an arched deck, stone parapets with lamps' worth of posts, and piers. */
function bridgeParts() {
  const stone: Part[] = [];
  const steel: Part[] = [];
  BRIDGES.forEach((b, n) => {
    const seg = 19;
    const len = b.len / seg;
    for (let i = 0; i < seg; i++) {
      const x0 = b.x - b.len / 2 + i * len;
      const ya = bridgeY(x0);
      const yb = bridgeY(x0 + len);
      const pitch = Math.atan2(yb - ya, len);
      const mid: [number, number] = [x0 + len / 2, (ya + yb) / 2];
      // Turned a quarter (yaw), so the box's long side runs along x and tilts with the arch.
      const at = (dz: number, dy: number, w: number, h: number, solid = false): Part => ({ p: [mid[0], mid[1] + dy, b.z + dz], s: [w, h, len / Math.cos(pitch) + 0.02], yaw: Math.PI / 2, pitch: -pitch, solid });
      stone.push(at(-6.2, -0.35, 0.5, 0.9), at(6.2, -0.35, 0.5, 0.9));
      if (n % 2) {
        // Iron railings: two rails and closely set bars.
        steel.push(at(-6.1, 1.05, 0.1, 0.1), at(6.1, 1.05, 0.1, 0.1), at(-6.1, 0.35, 0.06, 0.06), at(6.1, 0.35, 0.06, 0.06));
        for (let k = 0; k < 6; k++) for (const s of [-6.1, 6.1]) steel.push({ p: [x0 + ((k + 0.5) * len) / 6, mid[1] + 0.6, b.z + s], s: [0.04, 0.95, 0.04] });
      } else stone.push(at(-6.15, 0.5, 0.35, 0.9), at(6.15, 0.5, 0.35, 0.9), at(-6.15, 1.0, 0.5, 0.14), at(6.15, 1.0, 0.5, 0.14));
    }
    for (const s of [-1, 1]) {
      for (const e of [-1, 1]) stone.push({ p: [b.x + e * (b.len / 2 - 0.5), 0.75, b.z + s * 6.15], s: [0.8, 1.9, 0.8], solid: true });
      for (const e of [-1, 1]) stone.push({ p: [b.x + e * 5.5, -3, b.z + s * 3.2], s: [1.3, 6.8, 2.4] });
    }
  });
  return { stone, steel };
}

/** The deck between parapets, as one smooth strip: what you drive on. */
function deckGeometry(half: number, dy: number, from = -half) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const b of BRIDGES) {
    const n = 38;
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const x = b.x - b.len / 2 - 0.05 + ((b.len + 0.1) * i) / n;
      pos.push(x, bridgeY(x) + dy, b.z + from, x, bridgeY(x) + dy, b.z + half);
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Vertical walls where the harbour meets the water, their tops a kerb's height over the ground behind. */
function quayParts(): Part[] {
  const T = 2.2;
  const wall = (x0: number, x1: number, z0: number, z1: number): Part => ({ p: [(x0 + x1) / 2, -4.1, (z0 + z1) / 2], s: [x1 - x0, 8.5, z1 - z0], solid: true });
  const out = [
    wall(QUAY_X - 0.7, QUAY_X + 1.5, -172, MARINA.z0 + 0.7),
    wall(QUAY_X - 0.7, QUAY_X + 1.5, MARINA.z1 - 0.8, 146),
    wall(MARINA.x0 - 1.3, MARINA.x0 + 0.9, MARINA.z0 - 1, MARINA.z1 + 1),
    wall(MARINA.x0, QUAY_X, MARINA.z0 - 0.8, MARINA.z0 - 0.8 + T),
    wall(MARINA.x0, QUAY_X, MARINA.z1 + 0.8 - T, MARINA.z1 + 0.8),
  ];
  // Bollards.
  for (let z = -165; z < 142; z += 9) if (z < MARINA.z0 - 1 || z > MARINA.z1 + 1) out.push({ p: [QUAY_X + 0.9, 0.42, z], s: [0.34, 0.55, 0.34], solid: true });
  for (let z = MARINA.z0 + 4; z < MARINA.z1; z += 7) out.push({ p: [MARINA.x0 + 0.4, 0.42, z], s: [0.3, 0.5, 0.3], solid: true });
  return out;
}

function woodParts(): Part[] {
  const out: Part[] = [];
  const deck = (x: number, y: number, z: number, w: number, d: number) => out.push({ p: [x, y - 0.12, z], s: [w, 0.24, d], solid: true });
  const L = PIER.z1 - PIER.z0;
  deck(PIER.x, PIER.y, (PIER.z0 + PIER.z1) / 2, PIER.half * 2, L);
  deck(PIER.x, PIER.y, PIER.z1 + 5, 15, 10.4);
  // A ramp up from the beach walk.
  out.push({ p: [PIER.x, 0.06, PIER.z0 - 1.2], s: [PIER.half * 2, 0.24, 3], pitch: -0.13, solid: true });
  for (let z = PIER.z0 + 1; z <= PIER.z1 + 9; z += 4.2) {
    const w = z > PIER.z1 ? 7 : PIER.half - 0.15;
    for (const s of [-1, 1]) {
      const g = groundY(PIER.x + s * w, z);
      out.push({ p: [PIER.x + s * w, (PIER.y + g - 1) / 2, z], s: [0.32, PIER.y - g + 1, 0.32] });
      out.push({ p: [PIER.x + s * (w + 0.05), PIER.y + 0.55, z], s: [0.14, 1.1, 0.14] });
    }
  }
  const rail = (x: number, z: number, w: number, d: number) => {
    out.push({ p: [x, PIER.y + 1.1, z], s: [w, 0.1, d] }, { p: [x, PIER.y + 0.6, z], s: [Math.max(0.06, w - 0.04), 0.08, Math.max(0.06, d - 0.04)] });
    out.push({ p: [x, PIER.y + 0.6, z], s: [Math.max(w, 0.1), 0.02, Math.max(d, 0.1)], solid: true });
  };
  for (const s of [-1, 1]) {
    rail(PIER.x + s * PIER.half, (PIER.z0 + PIER.z1) / 2, 0.14, L);
    rail(PIER.x + s * 7.3, PIER.z1 + 5, 0.14, 10.2);
    rail(PIER.x + s * 5, PIER.z1 - 0.1, 4.7, 0.14);
  }
  rail(PIER.x, PIER.z1 + 10.1, 14.7, 0.14);
  // The marina's pontoons, just clear of the water, with a gangway down from the quay.
  for (const p of pontoons()) {
    deck((p.x0 + p.x1) / 2 + 2, WATER + 0.45, p.z, p.x1 - p.x0 - 4, 2.2);
    out.push({ p: [p.x0 + 2.2, (0.1 + WATER + 0.4) / 2, p.z], s: [1.6, 0.14, 5.3], yaw: -Math.PI / 2, pitch: 0.46, solid: true });
    for (let x = p.x0 + 6; x < p.x1; x += 6.4) for (const s of [-1, 1]) out.push({ p: [x, -2.6, p.z + s * 1.25], s: [0.24, 3.6, 0.24] });
  }
  return out;
}

/* ---------- Water ---------- */

const MAP_SIZE = 430;
const DEPTH_N = LOW ? 216 : 288;
let depthTex: THREE.DataTexture | null = null;
/** The water's depth and its openness over the whole island, for its colour, waves and shoreline foam. */
function depthTexture() {
  if (depthTex) return depthTex;
  const data = new Uint8Array(DEPTH_N * DEPTH_N * 2);
  for (let j = 0; j < DEPTH_N; j++) {
    for (let i = 0; i < DEPTH_N; i++) {
      const x = ((i + 0.5) / DEPTH_N) * 2 * MAP_SIZE - MAP_SIZE;
      const z = ((j + 0.5) / DEPTH_N) * 2 * MAP_SIZE - MAP_SIZE;
      data[(j * DEPTH_N + i) * 2] = Math.max(0, Math.min(255, ((WATER + 1 - roughY(x, z)) / 6) * 255));
      // How much this is open sea: waves, foam and blue water; the river and the lakes are calm and green.
      data[(j * DEPTH_N + i) * 2 + 1] = 255 * smooth(12, -30, inland(x, z));
    }
  }
  depthTex = new THREE.DataTexture(data, DEPTH_N, DEPTH_N, THREE.RGFormat, THREE.UnsignedByteType);
  depthTex.minFilter = depthTex.magFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;
  return depthTex;
}

const waterTime = { value: 0 };
function waterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.12, metalness: 0.02, transparent: true, envMapIntensity: 1.15 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterTime;
    sh.uniforms.tDepthMap = { value: depthTexture() };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSea;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSea = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSea; uniform float uTime; uniform sampler2D tDepthMap;
        float sHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }
        // Chop from crossing wave trains, each octave turned and drifting its own way.
        float swell(vec2 p) { float h = 0.0, a = 0.5; vec2 d = vec2(0.6, 0.35);
          for (int i = 0; i < ${LOW ? 3 : 5}; i++) { h += a * sNoise(p + d * uTime); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; d = vec2(-d.y, d.x) * 1.25; a *= 0.48; } return h; }
        float seaDepth; float seaOpen;`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 uvD = (vSea.xz + ${MAP_SIZE.toFixed(1)}) / ${(2 * MAP_SIZE).toFixed(1)};
        bool offMap = any(lessThan(uvD, vec2(0.0))) || any(greaterThan(uvD, vec2(1.0)));
        vec2 seaAt = texture2D(tDepthMap, uvD).rg;
        seaDepth = offMap ? 5.0 : seaAt.r * 6.0 - 1.0;
        seaOpen = offMap ? 1.0 : seaAt.g;
        vec3 shallow = mix(vec3(0.085, 0.135, 0.075), vec3(0.09, 0.32, 0.31), seaOpen), deep = mix(vec3(0.012, 0.04, 0.038), vec3(0.008, 0.055, 0.085), seaOpen);
        diffuseColor.rgb = mix(shallow, deep, smoothstep(0.1, 4.0, seaDepth));
        diffuseColor.a = mix(0.35, 0.96, smoothstep(0.0, 2.2, seaDepth));
        // Foam that washes in and out along the shore.
        float wash = 0.32 + 0.22 * sin(uTime * 0.7 + sNoise(vSea.xz * 0.08) * 9.0);
        float foam = smoothstep(wash + 0.28, wash, seaDepth) * smoothstep(0.35, 0.62, sNoise(vSea.xz * 1.6 + uTime * 0.25) * 0.6 + sNoise(vSea.xz * 5.0 - uTime * 0.2) * 0.4);
        foam = max(foam, smoothstep(0.11, 0.0, abs(seaDepth - wash * 0.7)) * 0.6) * mix(0.12, 1.0, seaOpen);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82), foam);
        diffuseColor.a = max(diffuseColor.a, foam * 0.85);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor + smoothstep(40.0, 400.0, length(vViewPosition)) * 0.16, 0.9, foam);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        `{
          float far = length(vViewPosition);
          // The sea is choppier than the river, the lake and the pond.
          float amp = mix(0.09, 0.34, seaOpen) / (1.0 + far * 0.012);
          vec2 p = vSea.xz * 0.42; float e = 0.12 + far * 0.002;
          float h0 = swell(p), hx = swell(p + vec2(e, 0.0)), hz = swell(p + vec2(0.0, e));
          vec3 nw = normalize(vec3(-(hx - h0) / e * amp * 1.6, 1.0, -(hz - h0) / e * amp * 1.6));
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
        }`,
      );
  };
  return m;
}

/* ---------- The island from afar ---------- */

const FAR_STEP = 8;
function farGeometry() {
  const n = Math.round((MAP_SIZE * 2) / FAR_STEP / 2) * 2;
  const half = (n / 2) * FAR_STEP;
  const cache = new Map<number, number>();
  const at = (i: number, j: number) => {
    const k = (i + 2) * 1000 + j + 2;
    let v = cache.get(k);
    if (v === undefined) cache.set(k, (v = roughY(-half + i * FAR_STEP, -half + j * FAR_STEP) - 0.12));
    return v;
  };
  // Nothing where all four corners are deep under water.
  return gridGeometry(-half, -half, n, FAR_STEP, at, (i, j) => Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) > WATER - 1.5, true);
}

/** Every building on the island as plain boxes in a few draw calls; those near you hide for the real ones. */
function useSkyline() {
  const tex = useFacadeTextures();
  return useMemo(() => {
    const byTone = new Map<number, { x: number; z: number; w: number; d: number; h: number }[]>();
    for (const [cx, cz] of ALL_CHUNKS) for (const b of chunkData(cx, cz).buildings) (byTone.get(b.tone) ?? byTone.set(b.tone, []).get(b.tone)!).push(b);
    const out: THREE.InstancedMesh[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (const [tone, list] of byTone) {
      const { style, tint } = TONES[tone];
      const m = new THREE.MeshStandardMaterial({ color: tint, map: tex[style].map, emissiveMap: tex[style].emissiveMap, emissive: "#ffd39a", emissiveIntensity: 0.9, roughness: 0.85, metalness: style === 3 ? 0.35 : 0 });
      registerGlow(m, 1.6);
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, loaded);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", `#include <common>\n${IN_LOADED}`)
          // One facade tile per 12 x 14 m, measured from the instance's own size.
          .replace("#include <uv_vertex>", `#include <uv_vertex>
            vec3 sz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
            vec2 fuv = abs(normal.y) > 0.5 ? vec2(0.0) : vec2(uv.x * (abs(normal.x) > 0.5 ? sz.z : sz.x) / 12.0, uv.y * sz.y / 14.0);
            #ifdef USE_MAP
              vMapUv = fuv;
            #endif
            #ifdef USE_EMISSIVEMAP
              vEmissiveMapUv = fuv;
            #endif`)
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nif (inLoaded(instanceMatrix[3].xz)) transformed = vec3(0.0, -1.0, 0.0);");
      };
      const im = new THREE.InstancedMesh(box, m, list.length);
      const mt = new THREE.Matrix4();
      list.forEach((b, i) => im.setMatrixAt(i, mt.makeScale(b.w, b.h, b.d).setPosition(b.x, 0, b.z)));
      im.frustumCulled = false;
      out.push(im);
    }
    return out;
  }, [tex]);
}

/* ---------- All of it ---------- */

export function useTerrainMaterials() {
  const ground = useGroundTextures();
  const ex = useExtraTextures();
  return useMemo(() => ({ terrain: terrainMaterial(ground.grass, ex, false), far: terrainMaterial(ground.grass, ex, true), ex, ground }), [ground, ex]);
}

/** The parts of the land that are there wherever you are: far view, water, bridges, country roads, quays. */
export default function Landscape({ far }: { far: THREE.Material }) {
  const ground = useGroundTextures();
  const ex = useExtraTextures();
  const skyline = useSkyline();
  const sea = useRef<THREE.Mesh>(null);

  const built = useMemo(() => {
    const world3 = (t: { albedo: THREE.Texture; normal: THREE.Texture }, metres: number, color: THREE.ColorRepresentation = "#ffffff") => {
      const m = new THREE.MeshStandardMaterial({ map: t.albedo, normalMap: t.normal, roughness: 0.9, color });
      m.onBeforeCompile = (sh) => {
        // Texture by world position: planks and stone keep their size on every box.
        sh.vertexShader = sh.vertexShader.replace(
          "#include <project_vertex>",
          `{ vec4 w = vec4(transformed, 1.0); vec3 n = normal;
            #ifdef USE_INSTANCING
              w = instanceMatrix * w; n = normalize(mat3(instanceMatrix) * n);
            #endif
            w = modelMatrix * w; n = abs(n);
            vec2 t = n.y > 0.5 ? w.xz : n.x > n.z ? w.zy : w.xy;
            #ifdef USE_MAP
              vMapUv = t / ${metres.toFixed(2)};
            #endif
            #ifdef USE_NORMALMAP
              vNormalMapUv = t / ${metres.toFixed(2)};
            #endif
          }
          #include <project_vertex>`,
        );
      };
      m.customProgramCacheKey = () => `world3-${metres}`;
      return m;
    };
    const asphaltMaps = { map: ground.asphalt.albedo, normalMap: ground.asphalt.normal, aoMap: ground.asphalt.arm, roughnessMap: ground.asphalt.arm };
    const country = wetten(paintCountryRoad(untile(new THREE.MeshStandardMaterial({ ...asphaltMaps, roughness: 1 }), 5)), 0.7);
    const deck = wetten(untile(new THREE.MeshStandardMaterial({ ...asphaltMaps, roughness: 1, side: THREE.DoubleSide }), 5), 0.7);
    const gravel = wetten(untile(new THREE.MeshStandardMaterial({ map: ex.path.albedo, normalMap: ex.path.normal, roughness: 1, color: "#d8c7a4", polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 2), 0.3);
    const stoneMat = world3(ground.sidewalk, 2.4, "#cfc6b6");
    const woodMat = world3(ex.planks, 2.2, new THREE.Color(2.6, 2.3, 1.95));
    const steelMat = new THREE.MeshStandardMaterial({ color: "#24382f", metalness: 0.6, roughness: 0.45 });

    const roads = ribbonGeometry(COUNTRY_ROADS, 2, (p) => p.y, 0.7);
    const walks = ribbonGeometry(PATHS, 6, (_, x, z) => groundY(x, z) + 0.035);
    const { stone, steel } = bridgeParts();
    const quay = quayParts();
    const wood = woodParts();
    // Railings along the country road where it bridges the river or runs above a drop.
    const rails: Part[] = [];
    for (const { p, half } of overWater()) {
      const yaw = Math.atan2(p.tx, p.tz);
      for (const s of [-1, 1]) {
        const x = p.x - p.tz * s * (half - 0.1);
        const z = p.z + p.tx * s * (half - 0.1);
        rails.push({ p: [x, p.y + 0.75, z], s: [0.1, 0.32, 2.1], yaw, solid: true }, { p: [x, p.y + 0.35, z], s: [0.12, 0.8, 0.12], yaw });
      }
      if (Math.round(p.d / 2) % 5 === 0) {
        const g = groundY(p.x, p.z);
        stone.push({ p: [p.x, (p.y - 0.6 + g - 1) / 2, p.z], s: [half * 1.5, Math.max(0.5, p.y - 0.6 - g + 1), 1.1], yaw });
      }
    }
    // Pavements on the bridges, either side of the carriageway.
    const kerbs = [deckGeometry(5.95, 0.09, 3.5), deckGeometry(-3.5, 0.09, -5.95)];
    return {
      country, deck, gravel, stoneMat, roads, walks, kerbs,
      deckGeo: deckGeometry(5.95, 0.006),
      parts: { stone: [...stone, ...quay], wood, steel: [...steel, ...rails] },
      meshes: [boxes([...stone, ...quay])(stoneMat), boxes(wood)(woodMat), boxes([...steel, ...rails])(steelMat)],
      farGeo: farGeometry(),
      water: waterMaterial(),
    };
  }, [ground, ex]);
  useEffect(() => () => built.meshes.forEach((m) => m.dispose()), [built]);

  useFrame(() => {
    waterTime.value = live.t;
    // The sheet of water follows you, so the horizon is always sea.
    sea.current?.position.set(Math.round(live.pos.x / 50) * 50, WATER, Math.round(live.pos.z / 50) * 50);
  });

  const roadHit = useMemo(() => [built.roads, built.deckGeo, ...built.kerbs].map((g) => ({ v: g.attributes.position.array as Float32Array, i: new Uint32Array(g.index!.array) })), [built]);

  return (
    <>
      <mesh geometry={built.farGeo} material={far} />
      {skyline.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <mesh ref={sea} material={built.water} renderOrder={-1} receiveShadow={!LOW}>
        <planeGeometry args={[2600, 2600]} onUpdate={(g) => void (g.userData.flat || (g.rotateX(-Math.PI / 2), (g.userData.flat = true)))} />
      </mesh>
      <mesh geometry={built.roads} material={built.country} receiveShadow />
      <mesh geometry={built.walks} material={built.gravel} receiveShadow />
      <mesh geometry={built.deckGeo} material={built.deck} receiveShadow castShadow />
      {built.kerbs.map((g, i) => (
        <mesh key={i} geometry={g} material={built.stoneMat} receiveShadow />
      ))}
      {built.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <RigidBody type="fixed" colliders={false}>
        {roadHit.map((g, i) => (
          <TrimeshCollider key={i} args={[g.v, g.i]} />
        ))}
        {/* Bridge parapets, straight and tall enough to stop a car. */}
        {BRIDGES.flatMap((b) => [-1, 1].map((s) => <CuboidCollider key={`${b.j}${s}`} args={[b.len / 2, 1, 0.15]} position={[b.x, 0.9, b.z + s * 6.12]} />))}
      </RigidBody>
      <Solid parts={[...built.parts.stone, ...built.parts.wood, ...built.parts.steel]} />
    </>
  );
}

/** Where the loaded chunks are, for the shaders. Called by City when it streams. */
export function setLoaded(cx: number, cz: number, R: number) {
  loaded.uChunk.value.set(cx, cz);
  loaded.uR2.value = R * R + 1;
} void budget; void world; void BLOCK;

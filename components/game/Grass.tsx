"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { world } from "@/lib/content";
import { BLOCK, CHUNK, chunkOf, live } from "./shared";
import { FRONT_YARD, chunkData } from "./City";
import { DRIVE } from "./Neighborhood";
import { H } from "./house";
import { WATER, cover, groundY, isUrban, nearRoad, pathGap } from "./layout";

/**
 * Real blades of grass on the lawns near you. They're planted on a fixed grid in the world, so a tuft is
 * always in the same place, but only the ones within REACH metres exist at any time. They shrink into the
 * lawn's own texture towards the edge of that circle, so there is no line where they stop.
 */
const REACH = 17;
const STEP = 0.17;
const MAX = 16000;

type Rect = [x0: number, x1: number, z0: number, z1: number];
/** Paving and buildings on each lawn, in world coordinates. */
const holes = new Map<string, Rect[]>();
function holesIn(cx: number, cz: number): Rect[] {
  const key = `${cx},${cz}`;
  const hit = holes.get(key);
  if (hit) return hit;
  const out: Rect[] = [];
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  if (cx === 0 && cz === 0) {
    const mid = (r: readonly number[]) => (r[0] + r[1]) / 2;
    out.push([H.X0 - 0.3, H.GX1 + 0.3, H.Z0 - 0.3, H.Z1 + 0.3]);
    out.push([H.DOOR_FRONT[0] - 1.6, H.DOOR_FRONT[1] + 1.6, H.Z1, H.Z1 + 2.2]); // porch
    out.push([-5.2, -2.8, H.Z0 - 2, H.Z0]); // back step
    out.push([mid(H.GDOOR) - 2.4, mid(H.GDOOR) + 2.4, H.Z1, H.Z1 + 16.6]);
    out.push([mid(H.DOOR_FRONT) - 0.9, mid(H.DOOR_FRONT) + 0.9, H.Z1, H.Z1 + 16.4]);
  }
  for (const p of world.pois) {
    const [x, , z] = p.position;
    if (chunkOf(x, z).join(",") === key) out.push([x - 18.1, x + 18.1, z - 18.1, z + 18.1]);
  }
  const { homes } = chunkData(cx, cz);
  for (const h of homes) {
    const s = h.yaw === 0 ? 1 : -1;
    out.push([h.x - h.w / 2 - 0.2, h.x + h.w / 2 + 0.2, h.z - h.d / 2 - 0.2, h.z + h.d / 2 + 0.2]);
    const d = DRIVE[h.kind];
    if (d) {
      const a = h.z + s * (h.d / 2 - 1);
      const b = h.z + s * (h.d / 2 + FRONT_YARD + 1);
      out.push([h.x + s * d.x - d.w / 2 - 0.1, h.x + s * d.x + d.w / 2 + 0.1, Math.min(a, b), Math.max(a, b)]);
    }
  }
  if (homes.length) out.push([ox - BLOCK / 2, ox + BLOCK / 2, oz - 0.45, oz + 0.45], [ox - 0.45, ox + 0.45, oz - 10, oz + 10]);
  holes.set(key, out);
  return out;
}

const EDGE = (BLOCK - 1) / 2 - 0.08;
/** Ground height under a tuft at (x, z), or null where no grass grows. */
function lawnY(x: number, z: number): number | null {
  const [cx, cz] = chunkOf(x, z);
  if (!isUrban(cx, cz)) {
    const y = groundY(x, z);
    if (y < WATER + 1 || Math.abs(y) < 0.03 || pathGap(x, z) < 1.7 || (nearRoad(x, z)?.gap ?? 9) < 1.2) return null;
    const c = cover(x, z, y, 1);
    return c.sand + c.soil + c.rock > 0.25 ? null : y;
  }
  return onLawn(cx, cz, x, z) ? 0.108 : null;
}
function onLawn(cx: number, cz: number, x: number, z: number): boolean {
  if (Math.abs(x - cx * CHUNK) > EDGE || Math.abs(z - cz * CHUNK) > EDGE) return false;
  if (!chunkData(cx, cz).park) return false;
  return !holesIn(cx, cz).some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
}

const hash = (a: number, b: number) => {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** One tuft: seven bent blades. `position.y` runs 0 to 1 up the blade; `lean` is where its tip points. */
function tuft(): THREE.BufferGeometry {
  const pos: number[] = [];
  const lean: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < 7; b++) {
    const a = b * 2.4;
    const r = 0.02 + hash(b, 1) * 0.12;
    const [bx, bz] = [Math.cos(a) * r, Math.sin(a) * r];
    const yaw = hash(b, 2) * 6.28;
    const w = 0.007 + hash(b, 3) * 0.005;
    const h = 0.6 + hash(b, 4) * 0.4;
    const tip = 0.25 + hash(b, 5) * 0.55;
    const base = pos.length / 3;
    for (const [side, y] of [[-1, 0], [1, 0], [-0.75, 0.55], [0.75, 0.55], [0, 1]]) {
      pos.push(bx + Math.cos(yaw) * side * w, y * h, bz + Math.sin(yaw) * side * w);
      lean.push(-Math.sin(yaw) * tip * y * y, Math.cos(yaw) * tip * y * y);
    }
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  // Straight up, like the lawn under them, so blades and lawn take the light the same way.
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("lean", new THREE.Float32BufferAttribute(lean, 2));
  g.setIndex(idx);
  return g;
}

export default function Grass() {
  const at = useRef({ x: 1e9, z: 1e9 });
  const { mesh, spots, ground, uniforms } = useMemo(() => {
    const uniforms = { uT: { value: 0 }, uMe: { value: new THREE.Vector3() }, uReach: { value: REACH } };
    const base = tuft();
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
    // x, z, height, and a random number for turning and tinting it.
    const spots = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    spots.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("spot", spots);
    const ground = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    ground.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("ground", ground);
    g.instanceCount = 0;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
          attribute vec2 lean; attribute vec4 spot; attribute float ground;
          uniform float uT, uReach; uniform vec3 uMe;
          varying vec2 vBlade;`)
        .replace("#include <begin_vertex>", `
          float a = spot.w * 6.2832;
          mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
          float far = 1.0 - smoothstep(uReach * 0.55, uReach * 0.96, distance(spot.xy, uMe.xz));
          float h = spot.z * far;
          vec3 transformed = vec3(0.0, position.y * h, 0.0);
          vec2 flat2 = turn * position.xz + turn * lean * h;
          // Gusts roll across the lawn; each tuft also trembles on its own.
          float gust = sin(dot(spot.xy, vec2(0.35, 0.22)) - uT * 1.7) * 0.5 + 0.5;
          flat2 += vec2(0.8, 0.5) * position.y * position.y * h * (gust * 0.35 + sin(uT * 5.0 + spot.w * 40.0) * 0.06);
          // Trodden down under your feet.
          vec2 away = spot.xy - uMe.xz;
          float tread = (1.0 - smoothstep(0.15, 0.55, length(away))) * (1.0 - smoothstep(0.3, 0.8, uMe.y - 0.9 - ground));
          flat2 += normalize(away + 1e-4) * tread * position.y * h * 0.9;
          transformed.y *= 1.0 - tread * 0.75;
          transformed.xz = flat2 + spot.xy;
          transformed.y += ground;
          vBlade = vec2(position.y, spot.w);`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vBlade;")
        // Both faces of a blade are lit like the ground they stand on.
        .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;")
        .replace("#include <map_fragment>", `
          vec3 low = vec3(0.11, 0.15, 0.035);
          vec3 tip = mix(vec3(0.25, 0.36, 0.085), vec3(0.42, 0.44, 0.16), fract(vBlade.y * 7.3) * fract(vBlade.y * 3.1));
          diffuseColor.rgb = mix(low, tip, smoothstep(0.0, 0.9, vBlade.x));`);
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return { mesh, spots, ground, uniforms };
  }, []);
  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }, [mesh]);

  useFrame(() => {
    const { x, y, z } = live.pos;
    uniforms.uT.value = live.t;
    uniforms.uMe.value.set(x, y, z);
    if (Math.hypot(x - at.current.x, z - at.current.z) < 2) return;
    at.current = { x, z };
    const out = spots.array as Float32Array;
    const gx = Math.round(x / STEP);
    const gz = Math.round(z / STEP);
    const n = Math.ceil(REACH / STEP);
    let k = 0;
    for (let i = gx - n; i <= gx + n; i++) {
      for (let j = gz - n; j <= gz + n && k < MAX; j++) {
        const r = hash(i, j);
        const px = (i + (r - 0.5) * 1.1) * STEP;
        const pz = (j + (hash(j, i) - 0.5) * 1.1) * STEP;
        const d = Math.hypot(px - x, pz - z);
        // Thinner with distance: far blades are smaller than a pixel anyway.
        if (d > REACH || hash(i + 9, j - 7) < (d - 5) / REACH) continue;
        const y = lawnY(px, pz);
        if (y === null) continue;
        (ground.array as Float32Array)[k] = y;
        out[k * 4] = px;
        out[k * 4 + 1] = pz;
        out[k * 4 + 2] = 0.05 + hash(i - 3, j + 5) * 0.065;
        out[k * 4 + 3] = r;
        k++;
      }
    }
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = k;
    mesh.visible = k > 0;
    spots.needsUpdate = ground.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

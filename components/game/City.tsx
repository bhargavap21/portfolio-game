"use client";
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { hash2, mulberry32 } from "@/lib/rng";
import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { BLOCK, CHUNK, HOME_BENCH, ROAD, chunkOf, live, registerInteraction, reservedChunks } from "./shared";
import Props, { type PropPlacements } from "./Props";
import StreetTrees, { type StreetTreePlacement } from "./StreetTrees";
import { grassTexture } from "./textures";

/* ---------- Deterministic chunk layout ---------- */

type Building = { x: number; z: number; w: number; d: number; h: number; tone: number };
type ChunkData = { buildings: Building[]; trees: StreetTreePlacement[]; park: boolean; props: PropPlacements };

const cache = new Map<string, ChunkData>();

function chunkData(cx: number, cz: number): ChunkData {
  const key = `${cx},${cz}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = mulberry32(hash2(cx, cz, world.seed));
  const reserved = reservedChunks.has(key);
  const park = reserved || r() < 0.12;
  const buildings: Building[] = [];
  const trees: StreetTreePlacement[] = [];
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  // Downtown rises toward the north-east, the suburbs stay low.
  const dist = Math.hypot(cx - 2, cz + 2);
  const heightScale = Math.max(0.35, 1.6 - dist * 0.18);

  if (!park) {
    const lot = BLOCK / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        if (r() < 0.12) {
          trees.push({ x: ox + (i - 0.5) * lot, z: oz + (j - 0.5) * lot, s: 0.8 + r() * 0.6 });
          continue;
        }
        const w = 9 + r() * (lot - 12);
        const d = 9 + r() * (lot - 12);
        const h = (6 + r() * r() * 60) * heightScale + 4;
        buildings.push({ x: ox + (i - 0.5) * lot, z: oz + (j - 0.5) * lot, w, d, h, tone: Math.floor(r() * TONES.length) });
      }
    }
  } else if (!reserved) {
    const n = 6 + Math.floor(r() * 8);
    for (let k = 0; k < n; k++) {
      trees.push({ x: ox + (r() - 0.5) * (BLOCK - 6), z: oz + (r() - 0.5) * (BLOCK - 6), s: 0.7 + r() * 0.8 });
    }
  }
  // Street furniture on the sidewalk ring, arms and faces toward the road.
  const props: PropPlacements = { StreetLamp: [], Bench: [], Hydrant: [], TrashCan: [], TrafficLight: [] };
  const edge = BLOCK / 2 + 0.9;
  const sides = [
    { nx: 1, nz: 0, rot: 0 },
    { nx: -1, nz: 0, rot: Math.PI },
    { nx: 0, nz: 1, rot: -Math.PI / 2 },
    { nx: 0, nz: -1, rot: Math.PI / 2 },
  ];
  for (const sd of sides) {
    for (const t of [-BLOCK / 4, BLOCK / 4]) {
      const along = sd.nx !== 0 ? { x: 0, z: t } : { x: t, z: 0 };
      props.StreetLamp.push({ x: ox + sd.nx * edge + along.x, z: oz + sd.nz * edge + along.z, rot: sd.rot });
    }
    if (!reserved && r() < 0.5) {
      const t = (r() - 0.5) * BLOCK * 0.3;
      const along = sd.nx !== 0 ? { x: 0, z: t } : { x: t, z: 0 };
      // A bench faces the road: its back is local +z in the model.
      props.Bench.push({ x: ox + sd.nx * (edge - 0.6) + along.x, z: oz + sd.nz * (edge - 0.6) + along.z, rot: sd.rot + Math.PI / 2 });
      props.TrashCan.push({ x: ox + sd.nx * (edge - 0.4) + along.x * 1.0 + (sd.nx === 0 ? 1.4 : 0), z: oz + sd.nz * (edge - 0.4) + along.z + (sd.nz === 0 ? 1.4 : 0), rot: 0 });
    }
    if (!park) {
      for (const t of [-BLOCK / 8 * 3, 0, BLOCK / 8 * 3]) {
        if (r() < 0.55) {
          const along = sd.nx !== 0 ? { x: 0, z: t } : { x: t, z: 0 };
          trees.push({ x: ox + sd.nx * (edge - 0.2) + along.x, z: oz + sd.nz * (edge - 0.2) + along.z, s: 0.65 + r() * 0.25 });
        }
      }
    }
  }
  props.Hydrant.push({ x: ox + edge - 0.3, z: oz - BLOCK / 2 + 3, rot: 0 });
  props.TrafficLight.push({ x: ox + edge, z: oz + edge, rot: -Math.PI / 2 });
  if (cx === 0 && cz === 0) props.Bench.push(HOME_BENCH);
  const data = { buildings, trees, park, props };
  cache.set(key, data);
  return data;
}

/* ---------- Shared geometry and materials ---------- */

/** Baked in Blender by blender/facades.py: a 4 x 4 bay wall section, 12 m x 14 m. */
export const STYLES = ["brick", "concrete", "stucco", "glass"] as const;
const FACADE_W = 12;
const FACADE_H = 14;
// Light tints so two brick towers side by side don't read as clones.
const TONES = [
  { style: 0, tint: "#ffffff" },
  { style: 0, tint: "#e9ddd2" },
  { style: 1, tint: "#ffffff" },
  { style: 1, tint: "#dfe4ea" },
  { style: 2, tint: "#ffffff" },
  { style: 2, tint: "#f3e6da" },
  { style: 3, tint: "#ffffff" },
];

export function useFacadeTextures() {
  const urls = STYLES.flatMap((s) => ["albedo", "normal", "rough", "emit"].map((k) => `/textures/facade/${s}_${k}.jpg`));
  const tex = useTexture(urls);
  return useMemo(() => {
    tex.forEach((t, i) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      const kind = i % 4;
      t.colorSpace = kind === 0 || kind === 3 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
    });
    return STYLES.map((_, s) => ({ map: tex[s * 4], normalMap: tex[s * 4 + 1], roughnessMap: tex[s * 4 + 2], emissiveMap: tex[s * 4 + 3] }));
  }, [tex]);
}

const STREET_MAPS = ["asphalt", "concrete"].flatMap((surface) =>
  ["color", "normal", "roughness"].map((map) => `/textures/street/${surface}-${map}.webp`),
);

function streetMaterial(textures: THREE.Texture[], repeat: number, normalStrength: number, wet = false) {
  textures.forEach((texture, index) => {
    texture.colorSpace = index === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.setScalar(repeat);
    texture.anisotropy = 8;
    texture.needsUpdate = true;
  });
  const [map, normalMap, roughnessMap] = textures;
  const material = new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap, normalScale: new THREE.Vector2(normalStrength, normalStrength),
  });
  if (wet) {
    // World-space pooling continues across chunk boundaries and the driveway.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec2 pavementXZ;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\npavementXZ = (modelMatrix * vec4(position, 1.0)).xz;",
      );
      shader.fragmentShader = "varying vec2 pavementXZ;\n" + shader.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>
          vec2 p = pavementXZ;
          float basin = sin(p.x * 1.33 + sin(p.y * 0.58)) + cos(p.y * 0.91 + p.x * 0.27)
                      + 0.22 * sin(p.x * 4.2 + p.y * 2.6);
          float film = smoothstep(0.34, 0.72, basin);
          diffuseColor.rgb *= mix(0.70, 0.40, film);`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          roughnessFactor = mix(clamp(roughnessFactor, 0.36, 0.75), 0.10, film);`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          normal = normalize(mix(normal, nonPerturbedNormal, film * 0.92));`);
    };
  }
  return material;
}

export function useStreetMaterials() {
  const textures = useTexture(STREET_MAPS);
  return useMemo(() => ({
    asphalt: streetMaterial(textures.slice(0, 3), CHUNK / 4, 0.44, true),
    sidewalk: streetMaterial(textures.slice(3), BLOCK / 3, 0.55),
  }), [textures]);
}

function useMaterials() {
  const facadeTex = useFacadeTextures();
  const street = useStreetMaterials();
  return useMemo(() => {
    const facades = TONES.map(({ style, tint }) => {
      const t = facadeTex[style];
      return new THREE.MeshStandardMaterial({
        color: tint,
        ...t,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughness: 1,
        metalness: style === 3 ? 0.35 : 0,
        emissive: "#ffd39a",
        emissiveIntensity: 0.42,
      });
    });
    const roof = new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 1 });
    const grassMap = grassTexture();
    grassMap.repeat.set(8, 8);
    const grass = new THREE.MeshStandardMaterial({ map: grassMap, color: "#b3ba9e", roughness: 1 });
    return { facades, roof, ...street, grass };
  }, [facadeTex, street]);
}
type Mats = ReturnType<typeof useMaterials>;

/** A box whose facade UVs repeat one window per ~3 m, so tall towers keep the same window size. */
const geoCache = new Map<string, THREE.BoxGeometry>();
export function buildingGeometry(w: number, h: number, d: number) {
  const key = `${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // Box faces: +x, -x, +y, -y, +z, -z; four vertices each.
  const span = [d, d, 0, 0, w, w];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      if (span[f] === 0) {
        uv.setXY(i, 0, 0);
      } else {
        uv.setXY(i, (uv.getX(i) * span[f]) / FACADE_W, (uv.getY(i) * h) / FACADE_H);
      }
    }
  }
  uv.needsUpdate = true;
  geoCache.set(key, g);
  return g;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const plane = new THREE.PlaneGeometry(1, 1);

const roadPaint = new THREE.MeshStandardMaterial({ color: "#b7aa8e", roughness: 0.93 });
const lanePaint = new THREE.MeshStandardMaterial({ color: "#b6983d", roughness: 0.94 });
const architecturalTrim = new THREE.MeshStandardMaterial({ color: "#aaa399", roughness: 0.82 });
const rooftopMetal = new THREE.MeshStandardMaterial({ color: "#555d60", roughness: 0.74, metalness: 0.35 });

function roadMarkings() {
  const marks: THREE.BufferGeometry[] = [];
  const centerLines: THREE.BufferGeometry[] = [];
  const intersection = CHUNK / 2;
  const mark = (x: number, z: number, width: number, length: number) =>
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(x, 0.012, z);

  for (let offset = -CHUNK / 2 + 5; offset < CHUNK / 2 - 9; offset += 6) {
    centerLines.push(mark(intersection, offset, 0.12, 2.7), mark(offset, intersection, 2.7, 0.12));
  }
  for (let stripe = -3.2; stripe < 3.3; stripe += 0.8) {
    for (const side of [-1, 1]) {
      marks.push(
        mark(intersection + stripe, intersection + side * 5.8, 0.46, 2.6),
        mark(intersection + side * 5.8, intersection + stripe, 2.6, 0.46),
      );
    }
  }

  return { white: mergeGeometries(marks), yellow: mergeGeometries(centerLines) };
}
const markings = roadMarkings();

function buildingDetails(buildings: Building[]) {
  const trim: THREE.BufferGeometry[] = [];
  const equipment: THREE.BufferGeometry[] = [];
  for (const { x, z, w, d, h, tone } of buildings) {
    const band = (y: number, depth: number, height: number) =>
      new THREE.BoxGeometry(w + depth, height, d + depth).translate(x, y, z);
    trim.push(band(0.32, 0.28, 0.64), band(h - 0.3, 0.36, 0.6));
    if (h > 8 && tone !== 5) trim.push(band(3.15, 0.23, 0.26));
    for (const side of [-1, 1]) {
      trim.push(
        new THREE.BoxGeometry(w + 0.26, 0.72, 0.19).translate(x, h + 0.22, z + side * d / 2),
        new THREE.BoxGeometry(0.19, 0.72, d + 0.26).translate(x + side * w / 2, h + 0.22, z),
      );
    }
    equipment.push(
      new THREE.BoxGeometry(w * 0.19, 1.28, d * 0.2).translate(x - w * 0.19, h + 0.64, z + d * 0.15),
      new THREE.BoxGeometry(1.1, 0.5, 0.88).translate(x + w * 0.18, h + 0.25, z - d * 0.12),
    );
  }
  return { trim: mergeGeometries(trim), equipment: mergeGeometries(equipment) };
}


/* ---------- One chunk ---------- */

const Chunk = memo(function Chunk({ cx, cz, near, mats }: { cx: number; cz: number; near: boolean; mats: Mats }) {
  const data = chunkData(cx, cz);
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;

  useEffect(() => {
    if (!near) return;
    const remove = data.props.Bench.map(({ x, z, rot }, index) =>
      registerInteraction({ kind: "bench", id: `bench:${cx},${cz}:${index}`, x, z, yaw: rot }),
    );
    return () => remove.forEach((unregister) => unregister());
  }, [cx, cz, data, near]);

  const details = useMemo(() => near && data.buildings.length ? buildingDetails(data.buildings) : null, [near, data]);
  useEffect(() => () => {
    details?.trim.dispose();
    details?.equipment.dispose();
  }, [details]);

  const ground = (
    <>
      {/* Road surface under the whole chunk; the block sits on top, leaving roads at the edges. */}
      <mesh geometry={plane} material={mats.asphalt} rotation-x={-Math.PI / 2} position={[ox, 0, oz]} scale={[CHUNK, CHUNK, 1]} receiveShadow />
      <mesh geometry={unitBox} material={mats.sidewalk} position={[ox, 0.04, oz]} scale={[BLOCK + 3, 0.08, BLOCK + 3]} receiveShadow />
      <mesh
        geometry={unitBox}
        material={data.park ? mats.grass : mats.sidewalk}
        position={[ox, 0.09, oz]}
        scale={[BLOCK - (data.park ? 1 : 0), 0.04, BLOCK - (data.park ? 1 : 0)]}
        receiveShadow
      />
      <mesh geometry={markings.white} material={roadPaint} position={[ox, 0, oz]} receiveShadow />
      <mesh geometry={markings.yellow} material={lanePaint} position={[ox, 0, oz]} receiveShadow />
    </>
  );

  const buildings = data.buildings.map((b, i) => {
    const m = mats.facades[b.tone];
    const material = [m, m, mats.roof, mats.roof, m, m];
    return (
      <mesh key={i} geometry={buildingGeometry(b.w, b.h, b.d)} material={material} position={[b.x, b.h / 2, b.z]} castShadow={near} receiveShadow />
    );
  });

  return (
    <group>
      {ground}
      {buildings}
      {data.trees.length > 0 && <StreetTrees trees={data.trees} />}
      {details && (
        <>
          <mesh geometry={details.trim} material={architecturalTrim} castShadow receiveShadow />
          <mesh geometry={details.equipment} material={rooftopMetal} castShadow receiveShadow />
        </>
      )}
      {/* Only chunks around the player carry physics: the rest of the city is scenery until you get close. */}
      {near && (
        <RigidBody type="fixed" colliders={false}>
          {data.buildings.map((b, i) => (
            <CuboidCollider key={i} args={[b.w / 2, b.h / 2, b.d / 2]} position={[b.x, b.h / 2, b.z]} />
          ))}
          {data.trees.map((t, i) => (
            <CuboidCollider key={`t${i}`} args={[0.25 * t.s, 1.5 * t.s, 0.25 * t.s]} position={[t.x, 1.5 * t.s, t.z]} />
          ))}
          {data.props.StreetLamp!.map((p, i) => (
            <CuboidCollider key={`l${i}`} args={[0.12, 2.9, 0.12]} position={[p.x, 2.9, p.z]} />
          ))}
        </RigidBody>
      )}
    </group>
  );
});

/* ---------- Streaming ---------- */

export default function City() {
  const mats = useMaterials();
  const chunk = useGame((s) => s.chunk);
  const setChunk = useGame((s) => s.setChunk);

  useFrame(() => {
    const [cx, cz] = chunkOf(live.pos.x, live.pos.z);
    const cur = useGame.getState().chunk;
    if (cx !== cur[0] || cz !== cur[1]) setChunk([cx, cz]);
  });

  const R = world.viewRadius;
  const list: { cx: number; cz: number; near: boolean }[] = [];
  for (let dx = -R; dx <= R; dx++) {
    for (let dz = -R; dz <= R; dz++) {
      if (dx * dx + dz * dz > R * R + 1) continue;
      list.push({ cx: chunk[0] + dx, cz: chunk[1] + dz, near: Math.max(Math.abs(dx), Math.abs(dz)) <= 1 });
    }
  }

  const propChunks = list.map(({ cx, cz }) => ({
    key: `${cx},${cz}`,
    placements: chunkData(cx, cz).props,
    smallProps: Math.max(Math.abs(cx - chunk[0]), Math.abs(cz - chunk[1])) <= 2,
  }));

  return (
    <>
      <Props chunks={propChunks} />
      {list.map((c) => (
        <Chunk key={`${c.cx},${c.cz}`} cx={c.cx} cz={c.cz} near={c.near} mats={mats} />
      ))}
      {/* Distant ground, so the edge of the streamed city fades into fog instead of sky. */}
      <mesh rotation-x={-Math.PI / 2} position={[chunk[0] * CHUNK, -0.03, chunk[1] * CHUNK]}>
        <planeGeometry args={[1200, 1200]} />
        <meshStandardMaterial color="#5a5048" />
      </mesh>
      {/* One endless floor for physics. */}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[5000, 0.5, 5000]} position={[0, -0.5, 0]} />
      </RigidBody>
    </>
  );
}

export { ROAD };

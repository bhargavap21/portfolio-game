"use client";
import { memo, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { hash2, mulberry32 } from "@/lib/rng";
import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { BLOCK, CHUNK, ROAD, budget, chunkOf, live, reservedChunks, residentialChunks } from "./shared";
import { bridgeY, bridgeZ, isUrban, roadX, roadZ, zoneOf, type Zone } from "./layout";
import { signalled } from "./roads";
import { wildData, type TreeKind } from "./wilds";
import Landscape, { WildChunk, WildFloor, setLoaded, streetSides, useTerrainMaterials } from "./Terrain";
import Trees from "./Trees";
import Props, { STREET, type Placement, type PropName } from "./Props";
import { registerGlow } from "./Lighting";
import { wetten } from "./Weather";
import StreetLights from "./StreetLights";
import Shopfronts, { SHOP_DEPTH, SHOP_H, SHOP_KINDS, type Shop } from "./Shopfronts";
import Outdoors from "./Outdoors";
import { markingsGeometry, markingsMaterial } from "./RoadMarkings";

const siteChunks = new Set(world.pois.map((p) => chunkOf(p.position[0], p.position[2]).join(",")));

/* ---------- Deterministic chunk layout ---------- */

export type Building = { x: number; z: number; w: number; d: number; h: number; tone: number };
/** `y` and `kind` are given on open land; on city blocks a tree stands on the block and its kind follows from where. */
export type Tree = { x: number; z: number; s: number; y?: number; kind?: TreeKind };

/** The street in front of each site and the house stays clear of trees, so the camera can see the way in. */
const APPROACHES = [{ x: 0, z: 0 }, ...world.pois.map((p) => ({ x: p.position[0], z: p.position[2] }))];
const onApproach = (x: number, z: number) => APPROACHES.some((a) => Math.abs(x - a.x) < 10 && z > a.z + 15 && z < a.z + 32);
/**
 * A neighbour's house on a residential street (Neighborhood.tsx draws them): where it stands, which of
 * the three designs, which way its front door faces (0: +z), and a wall tint. `w`, `d` are its footprint.
 */
export type NeighbourKind = "A" | "B" | "C";
export type Neighbour = { x: number; z: number; yaw: number; kind: NeighbourKind; tint: number; w: number; d: number };
/** Each design's footprint (x across the front, z deep, garage wing included), and where its centre sits from the lot's. */
export const NEIGHBOUR_SIZE: Record<NeighbourKind, { w: number; d: number; shift: number }> = {
  A: { w: 13, d: 8, shift: 0 },
  B: { w: 9, d: 8, shift: -1.5 },
  C: { w: 13.2, d: 8.5, shift: -2.1 },
};
/** Front yard depth, from the house front to the edge of the pavement. */
export const FRONT_YARD = 6;

export type ChunkData = { buildings: Building[]; trees: Tree[]; /** A lawn with no towers on it. */ park: boolean; /** Open land (layout.ts), not a city block. */ wild?: boolean; bushes: Placement[]; homes: Neighbour[]; shops: Shop[]; props: Partial<Record<PropName, Placement[]>> };

const cache = new Map<string, ChunkData>();

/** What gets built in each district: storeys, the facades it favours (indices into TONES), how a block is divided. */
type District = { low: number; high: number; tones: number[]; lots: ("four" | "tower" | "slabs" | "yard")[] };
const DISTRICT: Partial<Record<Zone, District>> = {
  // Glass and stone towers, some alone on a square.
  D: { low: 22, high: 74, tones: [2, 3, 6, 6, 6, 7, 4], lots: ["four", "four", "tower", "slabs"] },
  // Mixed streets of flats and offices.
  M: { low: 9, high: 27, tones: [0, 2, 4, 5, 6, 8, 9], lots: ["four", "four", "four", "slabs"] },
  // Three and four storeys of brick, close together.
  O: { low: 8, high: 14, tones: [0, 1, 7, 8, 9, 5], lots: ["four", "four", "slabs"] },
  // Long low sheds round a yard.
  H: { low: 6.5, high: 10, tones: [2, 3, 7, 1], lots: ["yard"] },
};

export function chunkData(cx: number, cz: number): ChunkData {
  const key = `${cx},${cz}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!isUrban(cx, cz)) {
    const wild = wildData(cx, cz);
    // The far pavement of a street with open land on one side has its lamps too.
    for (const w of streetSides(cx, cz).walk) {
      const alongX = w.w > w.d;
      const out = alongX ? Math.sign(w.z - cz * CHUNK) : Math.sign(w.x - cx * CHUNK);
      const rot = alongX ? (out > 0 ? -Math.PI / 2 : Math.PI / 2) : out > 0 ? 0 : Math.PI;
      for (const t of [-BLOCK / 4, BLOCK / 4])
        (wild.props.StreetLamp ??= []).push(alongX ? { x: cx * CHUNK + t, z: cz * CHUNK + out * (BLOCK / 2 + 0.9), rot, y: 0.08 } : { x: cx * CHUNK + out * (BLOCK / 2 + 0.9), z: cz * CHUNK + t, rot, y: 0.08 });
    }
    cache.set(key, wild);
    return wild;
  }
  const zone = zoneOf(cx, cz);
  const district = DISTRICT[zone] ?? DISTRICT.M!;
  const r = mulberry32(hash2(cx, cz, world.seed));
  const reserved = reservedChunks.has(key);
  const residential = residentialChunks.has(key);
  const park = reserved || residential || zone === "g";
  const homes: Neighbour[] = [];
  const buildings: Building[] = [];
  const trees: Tree[] = [];
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const kind = district.lots[Math.floor(r() * district.lots.length)];
  const height = () => district.low + r() * r() * (district.high - district.low) + r() * 2;
  const tone = () => district.tones[Math.floor(r() * district.tones.length)];

  if (!park) {
    const lot = BLOCK / 2;
    if (kind === "tower") {
      // One tower on a square, with trees round it.
      buildings.push({ x: ox + (r() - 0.5) * 4, z: oz + (r() - 0.5) * 4, w: 17 + r() * 5, d: 17 + r() * 5, h: district.high * (0.75 + r() * 0.35), tone: tone() });
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) if (r() < 0.85) trees.push({ x: ox + a * (BLOCK / 2 - 4), z: oz + b * (BLOCK / 2 - 4), s: 0.7 + r() * 0.35 });
    } else if (kind === "slabs") {
      const turn = r() < 0.5;
      for (const s of [-1, 1]) {
        const long = BLOCK - 5 - r() * 7;
        const deep = 12 + r() * 3;
        buildings.push({ x: ox + (turn ? s * (BLOCK / 2 - deep / 2 - 1.6) : 0), z: oz + (turn ? 0 : s * (BLOCK / 2 - deep / 2 - 1.6)), w: turn ? deep : long, d: turn ? long : deep, h: height() * 0.85, tone: tone() });
      }
      for (const t of [-1, 0, 1]) trees.push({ x: ox + (turn ? 0 : t * 10), z: oz + (turn ? t * 10 : 0), s: 0.6 + r() * 0.3 });
    } else if (kind === "yard") {
      buildings.push({ x: ox - 0.5, z: oz - 11, w: 34, d: 13.5, h: height(), tone: tone() });
      if (r() < 0.55) buildings.push({ x: ox - 9 + r() * 2, z: oz + 11, w: 14, d: 12, h: height() * 0.8, tone: tone() });
    } else {
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) {
          if (r() < 0.1) {
            trees.push({ x: ox + (i - 0.5) * lot, z: oz + (j - 0.5) * lot, s: 0.8 + r() * 0.6 });
            continue;
          }
          // Old Town fills its lots; downtown leaves more air round each building.
          const fill = zone === "O" ? 4 : 0;
          const w = 9 + fill + r() * (lot - 12 - fill);
          const d = 9 + fill + r() * (lot - 12 - fill);
          buildings.push({ x: ox + (i - 0.5) * lot, z: oz + (j - 0.5) * lot, w, d, h: height(), tone: tone() });
        }
      }
    }
  } else if (residential) {
    // Four lots, two facing each street: a house set back behind a front lawn, a tree or two out back.
    const lot = BLOCK / 2;
    for (const i of [0, 1]) {
      for (const j of [0, 1]) {
        const s = j ? 1 : -1;
        const kind = (["A", "B", "C"] as const)[Math.floor(r() * 3)];
        const { d, shift } = NEIGHBOUR_SIZE[kind];
        const yaw = s > 0 ? 0 : Math.PI;
        const lx = ox + (i - 0.5) * lot;
        homes.push({ x: lx + shift * s, z: oz + s * (BLOCK / 2 - FRONT_YARD - d / 2), yaw, kind, tint: Math.floor(r() * 5), w: NEIGHBOUR_SIZE[kind].w, d });
        trees.push({ x: lx + (r() - 0.5) * 10, z: oz + s * (1.6 + r() * 1.2), s: 0.8 + r() * 0.5 });
      }
    }
  } else if (!reserved) {
    const n = 6 + Math.floor(r() * 8);
    for (let k = 0; k < n; k++) {
      trees.push({ x: ox + (r() - 0.5) * (BLOCK - 6), z: oz + (r() - 0.5) * (BLOCK - 6), s: 0.7 + r() * 0.8 });
    }
  }
  // Street furniture on the sidewalk ring, arms and faces toward the road.
  const props: ChunkData["props"] = {};
  const put = (k: PropName, p: Placement) => (props[k] ??= []).push(p);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const edge = BLOCK / 2 + 0.9;
  const sides = [
    { nx: 1, nz: 0, rot: 0 },
    { nx: -1, nz: 0, rot: Math.PI },
    { nx: 0, nz: 1, rot: -Math.PI / 2 },
    { nx: 0, nz: -1, rot: Math.PI / 2 },
  ];
  for (const sd of sides) {
    // Scanned props face +z, so this yaw turns them toward the road.
    const face = Math.atan2(sd.nx, sd.nz);
    const along = (t: number) => (sd.nx !== 0 ? { x: 0, z: t } : { x: t, z: 0 });
    const at = (out: number, t: number) => ({ x: ox + sd.nx * out + along(t).x, z: oz + sd.nz * out + along(t).z });
    // In front of a site the lamps stand out at the corners, clear of the guided tour's view of its sign.
    const lampAt = sd.nz === 1 && siteChunks.has(`${cx},${cz}`) ? 16.5 : BLOCK / 4;
    for (const t of [-lampAt, lampAt]) put("StreetLamp", { ...at(edge, t), rot: sd.rot });
    if (!reserved && !residential && r() < 0.5) {
      const t = (r() - 0.5) * BLOCK * 0.3;
      put("Bench", { ...at(edge - 0.7, t), rot: face });
      put(r() < 0.5 ? "TrashCan" : "TrashCanRust", { ...at(edge - 0.4, t + 1.8), rot: r() * 6.28 });
    }
    if (!park || residential) {
      for (const t of [-BLOCK / 8 * 3, 0, BLOCK / 8 * 3]) {
        if (residential && sd.nz !== 0 && t !== 0) continue; // the neighbours' driveways
        if (r() < (residential ? 0.8 : 0.55)) {
          const p = at(edge - 0.2, t);
          if (!onApproach(p.x, p.z)) trees.push({ x: p.x, z: p.z, s: 0.65 + r() * 0.25 });
        }
      }
    }
    // Utility cabinets near the corners, sometimes a pair.
    if (!residential && r() < 0.45) {
      const t = (r() < 0.5 ? -1 : 1) * (BLOCK / 2 - 2.5);
      put(r() < 0.6 ? "UtilityBox" : "UtilityBoxSmall", { ...at(edge - 0.5, t), rot: face });
    }
    // Concrete barriers where the city is "under works".
    if (!residential && r() < 0.07) {
      const t = (r() - 0.5) * (BLOCK - 10);
      for (let k = 0; k < 3; k++) put(k === 1 ? "BarrierLow" : "Barrier", { ...at(BLOCK / 2 + 1.0, t + (k - 1) * 1.7), rot: face + Math.PI / 2 });
    }
  }
  // One manhole in this chunk's +x road.
  put("Manhole", { x: ox + CHUNK / 2 + (r() - 0.5) * 4, z: oz + (r() - 0.5) * (BLOCK - 6), rot: r() * 6.28, y: 0.005 });
  put("Hydrant", { x: ox + edge - 0.3, z: oz - BLOCK / 2 + 3, rot: Math.PI / 2 });
  // Lights at each corner for the traffic coming up to it: one kind for each axis, as they take turns.
  if (signalled(cx, cz)) put("TrafficLight", { x: ox + edge, z: oz + edge, rot: 0 });
  if (signalled(cx - 1, cz - 1)) put("TrafficLight", { x: ox - edge, z: oz - edge, rot: Math.PI });
  if (signalled(cx - 1, cz)) put("TrafficLightX", { x: ox - edge, z: oz + edge, rot: -Math.PI / 2 });
  if (signalled(cx, cz - 1)) put("TrafficLightX", { x: ox + edge, z: oz - edge, rot: Math.PI / 2 });

  // Facades: air conditioners, fire escapes, shutters, lamps, and rubbish at the foot of the wall.
  // The two walls that face the street get shops on most buildings, from their own random stream so the
  // rest of the layout doesn't shift.
  const shops: Shop[] = [];
  const sr = mulberry32(hash2(cx, cz, world.seed + 101));
  for (const b of buildings) {
    const faces = [
      { nx: 1, nz: 0, len: b.d, cx: b.x + b.w / 2, cz: b.z },
      { nx: -1, nz: 0, len: b.d, cx: b.x - b.w / 2, cz: b.z },
      { nx: 0, nz: 1, len: b.w, cx: b.x, cz: b.z + b.d / 2 },
      { nx: 0, nz: -1, len: b.w, cx: b.x, cz: b.z - b.d / 2 },
    ];
    let escape = b.h > 15 && r() < 0.45;
    for (const f of faces) {
      const rot = Math.atan2(f.nx, f.nz);
      const onStreet = f.nx * (b.x - ox) + f.nz * (b.z - oz) > 0;
      const shopping = onStreet && sr() < 0.7;
      if (shopping) {
        const n = Math.max(1, Math.round((f.len - 0.6) / 4.2));
        const w = (f.len - 0.6) / n;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * w - (f.len - 0.6) / 2;
          shops.push({ x: f.cx - f.nz * t, z: f.cz + f.nx * t, rot, w, kind: Math.floor(sr() * SHOP_KINDS) });
        }
      }
      const wall = (t: number, y: number, out = 0.01) => ({ x: f.cx - f.nz * t + f.nx * out, z: f.cz + f.nx * t + f.nz * out, rot, y });
      const floors = Math.max(1, Math.floor((b.h - 5) / 3.5));
      const nAc = Math.floor(r() * 4);
      // Air conditioners sit under upstairs windows, above any shop sign.
      for (let k = 0; k < nAc; k++) put(r() < 0.6 ? "ACUnit" : "ACUnitRust", wall((r() - 0.5) * (f.len - 2), 4.1 + Math.floor(r() * floors) * 3.5));
      if (escape && f.len > 9 && !shopping) {
        put("FireEscape", wall((r() - 0.5) * (f.len - 8), 0.12));
        escape = false;
        continue;
      }
      if (shopping) continue;
      if (r() < 0.35 && f.len > 6) put(r() < 0.5 ? "RollerDoor" : "RollerDoorGraffiti", wall((r() - 0.5) * (f.len - 4), 0.1));
      if (r() < 0.3) put("WallLamp", wall((r() - 0.5) * (f.len - 2), 2.6));
      if (r() < 0.15) put("SecurityCam", wall(f.len / 2 - 0.4, 3.2));
      if (r() < 0.35) {
        const t = (r() - 0.5) * (f.len - 3);
        put("TrashBag", wall(t, 0.11, 0.3));
        if (r() < 0.6) put("TrashBag", wall(t + 0.55, 0.11, 0.35));
        if (r() < 0.5) put(pick<PropName>(["Cardboard", "Crate", "Barrel", "Tyre"]), wall(t - 0.7, 0.11, 0.45));
      }
    }
  }
  // Containers stacked in a harbour yard, on the half of the block the sheds leave free.
  if (kind === "yard" && !park) {
    const free = buildings.length > 1 ? 3 : 10;
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < (free > 3 ? 4 : 2); k++) {
        const x = ox + (free > 3 ? -13 : 5) + k * 7.2;
        const z = oz + 6.5 + row * 6.5;
        const high = Math.floor(r() * 3.4);
        for (let l = 0; l < high; l++) put(pick<PropName>(["ContainerRed", "ContainerBlue", "ContainerGreen"]), { x: x + (r() - 0.5) * 0.3, z, rot: Math.PI / 2, y: 0.11 + l * 2.6 });
      }
  }
  // Back lot between the four buildings: a burn barrel and junk, the city's hidden side.
  if (!park && kind === "four" && r() < 0.5) {
    put("BarrelStove", { x: ox, z: oz, rot: r() * 6.28 });
    // A car under a cover, left in the back lot (the streets stay clear for driving).
    if (r() < 0.45) put("CoveredCar", { x: ox + 4.2, z: oz + (r() - 0.5) * 3, rot: Math.PI / 2 + (r() - 0.5) * 0.4 });
    put("Tyre", { x: ox + 1.1, z: oz + 0.4, rot: r() * 6.28 });
    put("Crate", { x: ox - 0.9, z: oz - 0.7, rot: r() * 6.28 });
  }
  // Parks get picnic tables and planters instead.
  if (park && !reserved && !residential) {
    for (let k = 0; k < 2; k++) put("PicnicTable", { x: ox + (r() - 0.5) * 20, z: oz + (r() - 0.5) * 20, rot: r() * 6.28 });
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put("Planter", { x: ox + px * (BLOCK / 2 - 2), z: oz + pz * (BLOCK / 2 - 2), rot: Math.atan2(px, pz) });
  }
  // Bushes in loose groups round the edge of a park, from their own random stream for the same reason as the shops.
  const bushes: Placement[] = [];
  if (park && !reserved && !residential) {
    const br = mulberry32(hash2(cx, cz, world.seed + 202));
    for (let g = 0; g < 6; g++) {
      const side = sides[g % 4];
      const out = BLOCK / 2 - 2.2;
      const t = (br() - 0.5) * (BLOCK - 12);
      for (let k = 0; k < 3; k++) {
        const u = t + k * 0.95 + br() * 0.3;
        const o = out - br() * 0.7;
        bushes.push({ x: ox + (side.nx ? side.nx * o : u), z: oz + (side.nz ? side.nz * o : u), rot: br() * 6.28, s: 0.65 + br() * 0.5 });
      }
    }
  }
  const data = { buildings, trees, bushes, park, homes, shops, props };
  cache.set(key, data);
  return data;
}

/* ---------- Shared geometry and materials ---------- */

/** Baked in Blender by blender/facades.py: a 4 x 4 bay wall section, 12 m x 14 m. */
export const STYLES = ["brick", "concrete", "stucco", "glass", "darkbrick", "redbrick"] as const;
const FACADE_W = 12;
const FACADE_H = 14;
// Light tints so two brick towers side by side don't read as clones.
export const TONES = [
  { style: 0, tint: "#ffffff" },
  { style: 0, tint: "#eadfd6" },
  { style: 1, tint: "#ffffff" },
  { style: 1, tint: "#dfe4ea" },
  { style: 2, tint: "#ffffff" },
  { style: 2, tint: "#f6e2cf" },
  { style: 3, tint: "#ffffff" },
  { style: 4, tint: "#ffffff" },
  { style: 5, tint: "#ffffff" },
  { style: 5, tint: "#f0e4dc" },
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

const SURFACES = ["asphalt", "sidewalk", "grass", "plaza"] as const;

/** Albedo, normal and ARM (AO, roughness, metal) for each scanned ground surface. */
export function useGroundTextures() {
  const urls = SURFACES.flatMap((s) => ["albedo", "normal", "arm"].map((k) => `/textures/ground/${s}_${k}.webp`));
  const tex = useTexture(urls);
  return useMemo(() => {
    tex.forEach((t, i) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.colorSpace = i % 3 === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
    });
    const out = {} as Record<(typeof SURFACES)[number], { albedo: THREE.Texture; normal: THREE.Texture; arm: THREE.Texture }>;
    SURFACES.forEach((s, k) => (out[s] = { albedo: tex[k * 3], normal: tex[k * 3 + 1], arm: tex[k * 3 + 2] }));
    return out;
  }, [tex]);
}

/** How much standing water each surface collects in the rain (Weather.tsx). */
const PUDDLES: Record<(typeof SURFACES)[number], number> = { asphalt: 1, plaza: 0.6, sidewalk: 0.35, grass: 0 };

/** A scanned-surface material for a w x d metre patch, one texture tile per `metres`. */
export function useSurface(kind: (typeof SURFACES)[number], w: number, d: number, metres: number) {
  const ground = useGroundTextures();
  return useMemo(() => {
    const t = ground[kind];
    const maps = [t.albedo, t.normal, t.arm].map((src) => {
      const c = src.clone();
      c.repeat.set(w / metres, d / metres);
      c.needsUpdate = true;
      return c;
    });
    const m = new THREE.MeshStandardMaterial({ map: maps[0], normalMap: maps[1], aoMap: maps[2], roughnessMap: maps[2], metalnessMap: maps[2], metalness: 1, roughness: 1 });
    return wetten(m, PUDDLES[kind]);
  }, [ground, kind, w, d, metres]);
}

function useMaterials() {
  const facadeTex = useFacadeTextures();
  const ground = useGroundTextures();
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
        emissiveIntensity: 0.9,
      });
    });
    facades.forEach((m) => {
      registerGlow(m, 1.6);
      groundGrime(m);
    });
    const roof = new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 1 });
    // Scanned ground (Poly Haven, baked by blender/surfaces.py), one tile per `metres`.
    const surface = (kind: keyof typeof ground, span: number, metres: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
      const t = ground[kind];
      const rep = span / metres;
      const maps = [t.albedo, t.normal, t.arm].map((src) => {
        const c = src.clone();
        c.repeat.set(rep, rep);
        c.needsUpdate = true;
        return c;
      });
      return new THREE.MeshStandardMaterial({
        map: maps[0],
        normalMap: maps[1],
        aoMap: maps[2],
        roughnessMap: maps[2],
        metalnessMap: maps[2],
        metalness: 1,
        roughness: 1,
        normalScale: new THREE.Vector2(1, 1),
        ...extra,
      });
    };
    const asphalt = wetten(untile(surface("asphalt", CHUNK, 5), 5), PUDDLES.asphalt);
    const sidewalk = wetten(surface("sidewalk", BLOCK + 3, 3.2), PUDDLES.sidewalk);
    const grass = wetten(untile(surface("grass", BLOCK, 3), 3), PUDDLES.grass);
    // The scan is late-summer straw; pull it to a watered lawn.
    grass.color.setRGB(0.55, 0.92, 0.42, THREE.LinearSRGBColorSpace);
    const paint = markingsMaterial();
    return { facades, roof, asphalt, sidewalk, grass, paint };
  }, [facadeTex, ground]);
}
type Mats = ReturnType<typeof useMaterials>;

/**
 * Break up a tiled ground scan: sample it by world position (so it runs on across chunk edges), and in
 * patches a few metres wide use the same scan turned a quarter and shifted. Long cracks no longer repeat
 * side by side down every street.
 */
export function untile(m: THREE.MeshStandardMaterial, metres: number) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "void main() {",
        `varying vec2 vGround;
        vec2 gUvA; vec2 gUvB; float gMix;
        float gHash(vec2 p) { p = fract(p * vec2(223.3, 751.7)); p += dot(p, p + 27.4); return fract(p.x * p.y); }
        float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          gUvA = vec2(vGround.x, -vGround.y) / ${metres.toFixed(2)};
          gUvB = (vec2(vGround.y, vGround.x) + 4096.0) / ${(metres * 1.23).toFixed(2)};
          gMix = smoothstep(0.44, 0.56, gNoise((vGround + 4096.0) / ${(metres * 0.9).toFixed(2)}) + (gNoise((vGround + 4096.0) * 2.3) - 0.5) * 0.25);`,
      );
    // Only the surface maps: three also looks up its own tables (the specular LUT) with texture2D.
    for (const chunk of ["map_fragment", "roughnessmap_fragment", "metalnessmap_fragment", "normal_fragment_maps", "aomap_fragment"]) {
      sh.fragmentShader = sh.fragmentShader.replace(
        `#include <${chunk}>`,
        `#undef texture2D
        #define texture2D(s, uv) mix(texture(s, gUvA), texture(s, gUvB), gMix)
        #include <${chunk}>
        #undef texture2D
        #define texture2D texture`,
      );
    }
  };
  m.customProgramCacheKey = () => `untile${metres}`;
  return m;
}

/** Street grime: walls darken toward the pavement, as real ones do (splash, soot, damp). */
export function groundGrime(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vWorldY;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWorldY;")
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 3.2, vWorldY));");
  };
}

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

/* ---------- One chunk ---------- */

const Chunk = memo(function Chunk({ cx, cz, near, mats }: { cx: number; cz: number; near: boolean; mats: Mats & { terrain: THREE.Material } }) {
  const data = chunkData(cx, cz);
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;

  const paint = (
    <>
      {roadX(cx, cz) && <mesh geometry={markingsGeometry("x")} material={mats.paint} position={[ox, 0.012, oz]} receiveShadow />}
      {roadZ(cx, cz) && <mesh geometry={markingsGeometry("z")} material={mats.paint} position={[ox, 0.012, oz]} receiveShadow />}
      {bridgeZ(cx, cz) && <mesh geometry={markingsGeometry("z", (v) => bridgeY(-2 * CHUNK + v))} material={mats.paint} position={[ox, 0.012, oz]} receiveShadow />}
    </>
  );
  const ground = data.wild ? (
    <>
      <WildChunk cx={cx} cz={cz} near={near} mats={mats} />
      {paint}
    </>
  ) : (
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
      {paint}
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
      {/* Only chunks around the player carry physics: the rest of the city is scenery until you get close. */}
      {near && (
        <RigidBody type="fixed" colliders={false}>
          {/* The kerb and the block are raised (paving top 0.08 m, block top 0.11 m): without these the body
              stood on the road plane under them and feet sank into the pavement and grass. */}
          {!data.wild && (
            <>
              <CuboidCollider args={[(BLOCK + 3) / 2, 0.04, (BLOCK + 3) / 2]} position={[ox, 0.04, oz]} />
              <CuboidCollider args={[BLOCK / 2, 0.055, BLOCK / 2]} position={[ox, 0.055, oz]} />
            </>
          )}
          {data.buildings.map((b, i) => (
            <CuboidCollider key={i} args={[b.w / 2, b.h / 2, b.d / 2]} position={[b.x, b.h / 2, b.z]} />
          ))}
          {data.shops.map((s, i) => (
            <CuboidCollider
              key={`s${i}`}
              args={[s.w / 2, SHOP_H / 2, SHOP_DEPTH / 2]}
              position={[s.x + (Math.sin(s.rot) * SHOP_DEPTH) / 2, SHOP_H / 2 + 0.11, s.z + (Math.cos(s.rot) * SHOP_DEPTH) / 2]}
              rotation={[0, s.rot, 0]}
            />
          ))}
          {data.trees.map((t, i) => (
            <CuboidCollider key={`t${i}`} args={[0.25 * t.s, 1.5 * t.s, 0.25 * t.s]} position={[t.x, (t.y ?? 0) + 1.5 * t.s, t.z]} />
          ))}
          {(data.props.StreetLamp ?? []).map((p, i) => (
            <CuboidCollider key={`l${i}`} args={[0.12, 2.9, 0.12]} position={[p.x, (p.y ?? 0) + 2.9, p.z]} />
          ))}
          {[...(data.props.TrafficLight ?? []), ...(data.props.TrafficLightX ?? [])].map((p, i) => (
            <CuboidCollider key={`tl${i}`} args={[0.14, 2.6, 0.14]} position={[p.x, 2.6, p.z]} />
          ))}
          {(Object.keys(data.props) as PropName[])
            .filter((k) => SOLID.has(k))
            .flatMap((k) =>
              data.props[k]!.map((p, i) => {
                const b = STREET[k];
                return <CuboidCollider key={`${k}${i}`} args={[(b.w * (p.s ?? 1)) / 2, (b.h * (p.s ?? 1)) / 2, (b.d * (p.s ?? 1)) / 2]} position={[p.x, (p.y ?? 0.1) + (b.h * (p.s ?? 1)) / 2, p.z]} rotation={[0, p.rot, 0]} />;
              }),
            )}
        </RigidBody>
      )}
    </group>
  );
});

const CityFloor = memo(function CityFloor({ cx, cz }: { cx: number; cz: number }) {
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[CHUNK / 2, 0.5, CHUNK / 2]} position={[cx * CHUNK, -0.5, cz * CHUNK]} />
    </RigidBody>
  );
});

/* ---------- Streaming ---------- */

const SMALL = new Set<PropName>(["Bench", "Hydrant", "TrashCan", "TrashCanRust", "TrashBag", "Cardboard", "Crate", "Barrel", "Tyre", "Manhole", "SecurityCam", "WallLamp", "BarrelStove", "UtilityBoxSmall", "Sunbed", "Parasol", "HayBale"]);
/** Props you bump into; the rest (rubbish, wall fittings) you walk through or can't reach. */
const SOLID = new Set<PropName>(["BoulderA", "BoulderB", "HayBale", "Sunbed", "LifeHut", "ContainerRed", "ContainerBlue", "ContainerGreen", "Sailboat", "Motorboat", "Lighthouse", "Barn", "Barrel", "Crate", "Tyre", "PottedPlant", "CafeSet", "WetFloorSign", "Bench", "UtilityBox", "UtilityBoxSmall", "CoveredCar", "Barrier", "BarrierLow", "PicnicTable", "Planter", "BarrelStove", "TrashCan", "TrashCanRust", "Hydrant"]);

export default function City() {
  const city = useMaterials();
  const land = useTerrainMaterials();
  const mats = useMemo(() => ({ ...city, terrain: land.terrain }), [city, land]);
  const chunk = useGame((s) => s.chunk);
  const setChunk = useGame((s) => s.setChunk);

  useFrame(() => {
    const [cx, cz] = chunkOf(live.pos.x, live.pos.z);
    const cur = useGame.getState().chunk;
    if (cx !== cur[0] || cz !== cur[1]) setChunk([cx, cz]);
  });

  const R = world.viewRadius - budget.viewRadiusCut;
  setLoaded(chunk[0], chunk[1], R);
  const list: { cx: number; cz: number; near: boolean }[] = [];
  for (let dx = -R; dx <= R; dx++) {
    for (let dz = -R; dz <= R; dz++) {
      if (dx * dx + dz * dz > R * R + 1) continue;
      list.push({ cx: chunk[0] + dx, cz: chunk[1] + dz, near: Math.max(Math.abs(dx), Math.abs(dz)) <= 1 });
    }
  }

  const floors: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) floors.push([chunk[0] + dx, chunk[1] + dz]);

  const shops = useMemo(() => list.flatMap((c) => chunkData(c.cx, c.cz).shops), [chunk[0], chunk[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const placements = useMemo(() => {
    const out: Partial<Record<PropName, Placement[]>> = {};
    for (const c of list) {
      const d = chunkData(c.cx, c.cz);
      const close = Math.max(Math.abs(c.cx - chunk[0]), Math.abs(c.cz - chunk[1])) <= 2;
      for (const b of d.bushes) (out.Bush ??= []).push(b);
      for (const k of Object.keys(d.props) as PropName[]) {
        // Small props only near the player; lamps, cars and facade pieces everywhere you can see.
        if (!close && SMALL.has(k)) continue;
        (out[k] ??= []).push(...d.props[k]!);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunk[0], chunk[1]]);

  return (
    <>
      <Outdoors>
        <Props placements={placements} />
        <Trees />
        <Landscape far={land.far} />
        <Shopfronts shops={shops} />
        {list.map((c) => (
          <Chunk key={`${c.cx},${c.cz}`} cx={c.cx} cz={c.cz} near={c.near} mats={mats} />
        ))}
      </Outdoors>
      <StreetLights lamps={placements.StreetLamp ?? []} realLights={budget.realLights} />
      {/* Something to stand on, two chunks out: walls and props only carry colliders one chunk out, but a car you
          left behind still needs its road. The sea bed is terrain like the rest. */}
      {floors.map(([cx, cz]) => (isUrban(cx, cz) ? <CityFloor key={`${cx},${cz}`} cx={cx} cz={cz} /> : <WildFloor key={`${cx},${cz}`} cx={cx} cz={cz} />))}
    </>
  );
}

export { ROAD };

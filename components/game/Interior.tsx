"use client";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { LAST } from "./Stages";
import { share, useImages } from "./images";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { resolveRef, world, type Entry, type Poi } from "@/lib/content";
import { useGame } from "@/lib/store";
import { PartInstances, partsOf, type Part } from "./Props";
import { DOOR_H, DOOR_W, FLOOR_Y, WALL, frontOf, shellOf, type Shell } from "./sites";
import { hoardingTexture } from "./textures";
import { phoneTexture, screenTexture, screensTexture, tickerTexture } from "./signage";
import { budget, live } from "./shared";
import { addLamp, newLamp } from "./Lamps";
import { registerSeats, unregisterSeats, type Seat } from "./seats";
import type { MatKey, Name, RoomKit, Screen } from "./roomKit";
import { buildRoom, keycap, type Finish, type Plane, type Room } from "./rooms";

/** `?bake` leaves the baked light out, for scripts/dump-rooms.cjs to record the rooms it is baked from. */
const BAKING = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("bake");

/** Room bounds in the site's frame. */
export function roomOf(s: Shell) {
  return { X: s.w / 2 - WALL, zb: -s.d / 2 + WALL, zf: s.d / 2 - WALL };
}

// ---------- the shell: colliders, always present ----------

/** Walls with a doorway, the solid mass above the ceiling, and a floor: what makes a building a room. */
export function ShellColliders({ poi }: { poi: Poi }) {
  const s = shellOf(poi);
  const { w, d, h, top, doorX } = s;
  const wallH = s.hoarding ? top : h;
  const fz = d / 2 - WALL / 2;
  const lw = doorX - DOOR_W / 2 + w / 2; // front wall left of the door
  const rw = w / 2 - (doorX + DOOR_W / 2);
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[w / 2, 0.06, d / 2]} position={[0, FLOOR_Y - 0.06, 0]} />
      {!s.hoarding && <CuboidCollider args={[w / 2, (top - h) / 2, d / 2]} position={[0, (top + h) / 2, 0]} />}
      <CuboidCollider args={[w / 2, wallH / 2, WALL / 2]} position={[0, wallH / 2, -fz]} />
      <CuboidCollider args={[WALL / 2, wallH / 2, d / 2]} position={[-(w / 2 - WALL / 2), wallH / 2, 0]} />
      <CuboidCollider args={[WALL / 2, wallH / 2, d / 2]} position={[w / 2 - WALL / 2, wallH / 2, 0]} />
      <CuboidCollider args={[lw / 2, wallH / 2, WALL / 2]} position={[-w / 2 + lw / 2, wallH / 2, fz]} />
      <CuboidCollider args={[rw / 2, wallH / 2, WALL / 2]} position={[w / 2 - rw / 2, wallH / 2, fz]} />
      <CuboidCollider args={[DOOR_W / 2, (wallH - DOOR_H) / 2, WALL / 2]} position={[doorX, (wallH + DOOR_H) / 2, fz]} />
    </RigidBody>
  );
}

/** The construction site's ground floor is closed in with painted plywood hoarding: the site office. */
export function Hoarding({ poi }: { poi: Poi }) {
  const s = shellOf(poi);
  const { w, d, top: H, doorX } = s;
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, map: hoardingTexture() }), []);
  const band = useMemo(() => new THREE.MeshStandardMaterial({ color: poi.color, roughness: 0.7 }), [poi.color]);
  const fz = d / 2 - WALL / 2;
  const lw = doorX - DOOR_W / 2 + w / 2;
  const rw = w / 2 - (doorX + DOOR_W / 2);
  const pieces: [number, number, number, number, number, number][] = [
    [0, H / 2, -fz, w, H, WALL],
    [-(w / 2 - WALL / 2), H / 2, 0, WALL, H, d],
    [w / 2 - WALL / 2, H / 2, 0, WALL, H, d],
    [-w / 2 + lw / 2, H / 2, fz, lw, H, WALL],
    [w / 2 - rw / 2, H / 2, fz, rw, H, WALL],
    [doorX, (H + DOOR_H) / 2, fz, DOOR_W, H - DOOR_H, WALL],
  ];
  return (
    <group>
      {pieces.map(([x, y, z, sx, sy, sz], i) => (
        <mesh key={i} position={[x, y, z]} material={mat} castShadow receiveShadow>
          <boxGeometry args={[sx, sy, sz]} />
        </mesh>
      ))}
      {/* A painted band round the outside at waist height, the way site hoarding is. */}
      {[
        [0, -d / 2 - 0.01, w, Math.PI],
        [0, d / 2 + 0.01, w, 0],
        [-w / 2 - 0.01, 0, d, -Math.PI / 2],
        [w / 2 + 0.01, 0, d, Math.PI / 2],
      ].map(([x, z, len, r], i) => (
        <mesh key={`b${i}`} position={[x, 0.9, z]} rotation-y={r} material={band}>
          <planeGeometry args={[len, 0.5]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- surfaces, and the light baked into them ----------

/** Brightest value the light maps can hold; blender/bake_rooms.py divides by the same number. */
const LIGHT_RANGE = 4;

/** Where each surface sits in a room's light map, in metres: floor and ceiling, the end walls, the side walls. */
function lightAtlas(s: Shell) {
  const { X, zb, zf } = roomOf(s);
  const W = 2 * X;
  const D = zf - zb;
  const w = 2 * Math.max(W, D);
  const h = D + 2 * s.h;
  return {
    w,
    h,
    at: { floor: [0, 0, W, D], ceiling: [w / 2, 0, W, D], back: [0, D, W, s.h], front: [w / 2, D, W, s.h], left: [0, D + s.h, D, s.h], right: [w / 2, D + s.h, D, s.h] } as Record<Side, number[]>,
  };
}
type Side = "floor" | "ceiling" | "back" | "front" | "left" | "right";

/** Part of a wall, floor or ceiling as a plane, `u0..u1` by `v0..v1` metres of it, with texture and light-map coordinates. */
function surfacePlane(s: Shell, side: Side, tile: number, u0 = 0, u1?: number, v0 = 0, v1?: number) {
  const a = lightAtlas(s);
  const [ax, ay, W, H] = a.at[side];
  u1 ??= W;
  v1 ??= H;
  const g = new THREE.PlaneGeometry(u1 - u0, v1 - v0);
  g.translate((u0 + u1) / 2 - W / 2, (v0 + v1) / 2 - H / 2, 0);
  const p = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const uv1 = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + W / 2;
    const v = p.getY(i) + H / 2;
    uv.setXY(i, u / tile, v / tile);
    // Half a texel in from the edge, so neighbours in the atlas don't bleed in.
    const e = a.w / 1024;
    uv1[i * 2] = (ax + THREE.MathUtils.clamp(u, e, W - e)) / a.w;
    uv1[i * 2 + 1] = (ay + THREE.MathUtils.clamp(v, e, H - e)) / a.h;
  }
  g.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
  return g;
}

const texturesOf = (kind: string) => ["albedo", "normal", "arm"].map((k) => `/textures/interior/${kind}_${k}.webp`);

function tiled(src: THREE.Texture, colour: boolean) {
  const t = share(src);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A lit surface takes its diffuse light from the bake alone (lamps, bounce and the furniture's shadows
 * are all in it), and only its shine from the live lamps and sky.
 */
function baked(m: THREE.MeshStandardMaterial, light: THREE.Texture | null, shine = 0.35) {
  if (!light) return m;
  m.lightMap = light;
  m.lightMapIntensity = LIGHT_RANGE;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      vec3 bakedLight = texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity;
      reflectedLight.directDiffuse = vec3(0.0);
      reflectedLight.indirectDiffuse = bakedLight * diffuseColor.rgb;
      reflectedLight.directSpecular *= ${shine.toFixed(2)};
      reflectedLight.indirectSpecular *= clamp(dot(bakedLight, vec3(0.45)), 0.0, 1.0);`,
    );
  };
  m.customProgramCacheKey = () => `baked${shine}`;
  return m;
}

function useFinish(f: Finish, light: THREE.Texture | null) {
  const tex = useImages(texturesOf(f.kind));
  return useMemo(() => {
    const [map, normalMap, arm] = tex.map((t, i) => tiled(t, i === 0));
    const color = new THREE.Color(f.tint).multiplyScalar(f.gain ?? 1);
    return baked(new THREE.MeshStandardMaterial({ color, map, normalMap, roughnessMap: arm, roughness: f.shine ? 1 - f.shine * 0.45 : 1 }), light);
  }, [tex, f, light]);
}

/** A room's light map, or nothing while the rooms are being recorded for the bake. */
function useLight(id: string) {
  const [src] = useImages([BAKING ? "/textures/interior/plaster_albedo.webp" : `/textures/interior/light/${id}.webp`]);
  return useMemo(() => {
    if (BAKING) return null;
    const t = share(src);
    t.colorSpace = THREE.SRGBColorSpace;
    t.channel = 1;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    return t;
  }, [src]);
}

/** Floor, ceiling, the four walls round a doorway, skirting, and the reveal of the door. */
function Surfaces({ poi, room }: { poi: Poi; room: Room }) {
  const s = shellOf(poi);
  const { X, zb, zf } = roomOf(s);
  const W = 2 * X;
  const D = zf - zb;
  const zc = (zf + zb) / 2;
  const light = useLight(poi.id);
  const floor = useFinish(room.floor, light);
  const back = useFinish(room.back, light);
  const side = useFinish(room.side, light);
  const reveal = useFinish(room.side, null);
  const { ceiling, skirt } = useMemo(
    () => ({
      ceiling: baked(new THREE.MeshStandardMaterial({ color: room.ceiling, roughness: 0.95 }), light, 0),
      skirt: new THREE.MeshStandardMaterial({ color: "#2a2926", roughness: 0.6 }),
    }),
    [room.ceiling, light],
  );
  const g = useMemo(() => {
    // Seen from inside, the front wall runs right to left.
    const l = X - (s.doorX + DOOR_W / 2);
    const r = X - (s.doorX - DOOR_W / 2);
    return {
      floor: surfacePlane(s, "floor", room.floor.tile),
      ceiling: surfacePlane(s, "ceiling", 1),
      back: surfacePlane(s, "back", room.back.tile),
      left: surfacePlane(s, "left", room.side.tile),
      right: surfacePlane(s, "right", room.side.tile),
      front: [surfacePlane(s, "front", room.side.tile, 0, l), surfacePlane(s, "front", room.side.tile, r, W), surfacePlane(s, "front", room.side.tile, l, r, DOOR_H, s.h)],
    };
  }, [s, X, W, room]);
  useEffect(() => () => [g.floor, g.ceiling, g.back, g.left, g.right, ...g.front].forEach((x) => x.dispose()), [g]);
  const deep = frontOf(poi) - zf;
  // The site hoarding is drawn on its own; the finish sits just inside it.
  const e = s.hoarding ? 0.004 : 0;
  return (
    <group>
      <mesh name="bake" rotation-x={-Math.PI / 2} position={[0, FLOOR_Y, zc]} geometry={g.floor} material={floor} />
      <mesh name="bake" rotation-x={Math.PI / 2} position={[0, s.h, zc]} geometry={g.ceiling} material={ceiling} />
      <mesh name="bake" position={[0, s.h / 2, zb + e]} geometry={g.back} material={back} />
      <mesh name="bake" position={[-X + e, s.h / 2, zc]} rotation-y={Math.PI / 2} geometry={g.left} material={side} />
      <mesh name="bake" position={[X - e, s.h / 2, zc]} rotation-y={-Math.PI / 2} geometry={g.right} material={side} />
      {g.front.map((f, i) => (
        <mesh key={i} name="bake" position={[0, s.h / 2, zf - e]} rotation-y={Math.PI} geometry={f} material={side} />
      ))}
      {!s.hoarding && (
        <>
          {/* The reveal: the wall's thickness, seen as you pass through */}
          {[-1, 1].map((k) => (
            <mesh key={k} position={[s.doorX + (k * DOOR_W) / 2, DOOR_H / 2, zf + deep / 2]} rotation-y={(-k * Math.PI) / 2} material={reveal}>
              <planeGeometry args={[deep, DOOR_H]} />
            </mesh>
          ))}
          <mesh position={[s.doorX, DOOR_H, zf + deep / 2]} rotation-x={Math.PI / 2} material={reveal}>
            <planeGeometry args={[DOOR_W, deep]} />
          </mesh>
          <mesh position={[s.doorX, FLOOR_Y + 0.005, zf + deep / 2]} rotation-x={-Math.PI / 2} material={skirt}>
            <planeGeometry args={[DOOR_W, deep]} />
          </mesh>
        </>
      )}
      {[
        [0, zb + 0.012, W, 0],
        [-X + 0.012, zc, D, Math.PI / 2],
        [X - 0.012, zc, D, -Math.PI / 2],
      ].map(([x, z, len, r], i) => (
        <mesh key={`s${i}`} position={[x, FLOOR_Y + 0.05, z]} rotation-y={r} material={skirt}>
          <planeGeometry args={[len, 0.1]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- built-in pieces ----------

/** Everything RoomKit made of boxes and cylinders: one mesh per material, and rugs lit with the floor under them. */
function BuiltIns({ poi, kit, room, color }: { poi: Poi; kit: RoomKit; room: Room; color: string }) {
  const light = useLight(poi.id);
  const [oak, slats, slatsN, weave, weaveN, marble, plywood] = useImages(
    ["oak_albedo", "slats_albedo", "slats_normal", "weave_albedo", "weave_normal", "marble_albedo", "plywood_albedo"].map((n) => `/textures/interior/${n}.webp`),
  );
  const mats = useMemo(() => {
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    const c = (t: THREE.Texture) => tiled(t, true);
    const felt = (tint: THREE.ColorRepresentation) => std({ color: tint, map: c(weave), normalMap: tiled(weaveN, false), roughness: 0.96 });
    const accent = new THREE.Color(color);
    const m: Record<MatKey, THREE.Material> = {
      oak: std({ map: c(oak), roughness: 0.5 }),
      plywood: std({ map: c(plywood), color: new THREE.Color("#dfe4f0").multiplyScalar(1.5), roughness: 0.85 }),
      slats: std({ map: c(slats), normalMap: tiled(slatsN, false), roughness: 0.6 }),
      felt: felt("#6a6f74"),
      accentFelt: felt(accent.clone().lerp(new THREE.Color("#3a3a3a"), 0.45)),
      rug: felt("#b9ae9d"),
      rugDark: felt("#5b5f66"),
      stone: std({ map: c(marble), color: "#f3efe8", roughness: 0.28 }),
      white: std({ color: "#efece5", roughness: 0.5 }),
      black: std({ color: "#1b1d1f", roughness: 0.45, metalness: 0.5 }),
      steel: std({ color: "#b4b8bc", roughness: 0.34, metalness: 0.85 }),
      chrome: std({ color: "#c4c8cc", roughness: 0.4, metalness: 0.75 }),
      accent: std({ color, roughness: 0.45 }),
      yellow: std({ color: "#e8b021", roughness: 0.6 }),
      cork: std({ color: "#b98a5a", roughness: 0.9 }),
      rubber: std({ color: "#2b2e31", roughness: 0.9 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(room.lamp).lerp(new THREE.Color("#ffffff"), 0.4).multiplyScalar(2.2), toneMapped: false }),
      accentGlow: new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(1.5), toneMapped: false }),
      glass: std({ color: "#b8ccd2", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 1.2 }),
    };
    for (const k of Object.keys(m)) m[k as MatKey].name = k;
    return m;
  }, [oak, slats, slatsN, weave, weaveN, marble, plywood, room.lamp, color]);
  const pieces = useMemo(() => {
    const a = lightAtlas(kit.shell);
    return kit.merged().map((p) => {
      if (!p.floor) return { ...p, material: mats[p.mat] };
      const at = p.geometry.attributes.position;
      const uv1 = new Float32Array(at.count * 2);
      for (let i = 0; i < at.count; i++) uv1.set([(at.getX(i) + kit.X) / a.w, (kit.zf - at.getZ(i)) / a.h], i * 2);
      p.geometry.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
      return { ...p, material: baked((mats[p.mat] as THREE.MeshStandardMaterial).clone(), light) };
    });
  }, [kit, mats, light]);
  return (
    <>
      {pieces.map(({ key, mat, floor, geometry, material }) => (
        <mesh key={key} name={floor ? "rug" : ""} geometry={geometry} material={material} renderOrder={mat === "glass" ? 2 : 0} />
      ))}
    </>
  );
}

// ---------- furniture ----------

function Furniture({ kit }: { kit: RoomKit }) {
  const scene = useGLTF("/models/interior.glb").scene;
  const parts = useMemo(() => {
    const out: [Name, Part[]][] = [];
    for (const name of Object.keys(kit.props) as Name[]) {
      const node = scene.getObjectByName(name);
      if (node) out.push([name, partsOf(node)]);
    }
    return out;
  }, [kit, scene]);
  return (
    <>
      {/* No shadows: the only light that casts them is the sun, and there is a roof. */}
      {parts.flatMap(([name, ps]) => ps.map((part, i) => <PartInstances key={`${name}${i}`} part={part} placements={kit.props[name]!} shadow={false} />))}
      <RigidBody type="fixed" colliders={false}>
        {kit.solids.map((c, i) => (
          <CuboidCollider key={i} args={[c.w / 2, c.h / 2, c.d / 2]} position={[c.x, c.y, c.z]} rotation={[0, c.rot, 0]} />
        ))}
      </RigidBody>
    </>
  );
}

/** Every small screen in the room in one instanced draw; each shows one quarter of a 2 x 2 sheet. */
function Screens({ list, sheet }: { list: Screen[]; sheet: THREE.Texture }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    const cells = new Float32Array(list.length * 2);
    list.forEach((s, i) => {
      cells[i * 2] = (s.cell % 2) * 0.5;
      cells[i * 2 + 1] = s.cell < 2 ? 0.5 : 0;
    });
    g.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
    return g;
  }, [list]);
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: sheet, toneMapped: false });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = uv * 0.5 + aCell;");
    };
    m.customProgramCacheKey = () => "screens";
    return m;
  }, [sheet]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, "YXZ");
    list.forEach((s, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromEuler(e.set(s.tilt, s.rot, 0)), new THREE.Vector3(s.w, s.h, 1))));
    mesh.instanceMatrix.needsUpdate = true;
  }, [list, geo]);
  if (!list.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} frustumCulled={false} />;
}

function BigScreen({ s, tex }: { s: Screen; tex: THREE.Texture }) {
  return (
    <mesh position={[s.x, s.y, s.z]} rotation-y={s.rot}>
      <planeGeometry args={[s.w, s.h]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

/** Shelf tops of the scanned bookshelf (measured in blender), and how much room each has above. */
const SHELF_TOPS: [number, number][] = [[0.11, 0.28], [0.39, 0.28], [0.67, 0.29], [0.96, 0.32], [1.28, 0.38], [1.66, 0.4]];
const BOOK_COLOURS = ["#5b2a26", "#2c3e50", "#7a6a4f", "#1f4a3a", "#8c3b2a", "#d8cfbd", "#3a3a40", "#6b4f7a", "#a8873f", "#24456b"];

/** Rows of books on every bookshelf: one instanced draw, seeded so they never reshuffle. */
function Books({ shelves }: { shelves: { x: number; z: number; rot: number; y?: number }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const books = useMemo(() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (const pl of shelves) {
      const q = new THREE.Quaternion().setFromAxisAngle(up, pl.rot);
      for (const [y, room] of SHELF_TOPS) {
        let x = -0.6;
        while (x < 0.58) {
          if (rnd() < 0.07) {
            x += 0.08 + rnd() * 0.15; // a gap
            continue;
          }
          const w = 0.025 + rnd() * 0.03;
          const h = Math.min(room - 0.04, 0.17 + rnd() * 0.09);
          const d = 0.15 + rnd() * 0.06;
          if (x + w > 0.6) break;
          const local = new THREE.Vector3(x + w / 2, y + h / 2, 0.02).applyQuaternion(q);
          const m = new THREE.Matrix4().compose(new THREE.Vector3(pl.x + local.x, (pl.y ?? FLOOR_Y) + local.y, pl.z + local.z), q, new THREE.Vector3(w, h, d));
          out.push({ m, c: new THREE.Color(BOOK_COLOURS[Math.floor(rnd() * BOOK_COLOURS.length)]).multiplyScalar(0.8 + rnd() * 0.3) });
          x += w + 0.002;
        }
      }
    }
    return out;
  }, [shelves]);
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.75 }), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    books.forEach((b, i) => {
      mesh.setMatrixAt(i, b.m);
      mesh.setColorAt(i, b.c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [books]);
  if (!books.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, books.length]} frustumCulled={false} />;
}

// ---------- what the walls say ----------

const FRAME = new THREE.MeshStandardMaterial({ color: "#1c1b19", roughness: 0.4, metalness: 0.3 });

function WallPlane({ p }: { p: Plane }) {
  const mat = useMemo(
    // The room's lamps are bright enough to burn a white sheet out, words and all: paper takes little of them.
    () => new THREE.MeshStandardMaterial({ map: p.tex, color: p.paper ? "#4a4a4a" : "#ffffff", roughness: p.paper ? 1 : 0.55, emissive: "#ffffff", emissiveMap: p.tex, emissiveIntensity: p.glow ?? 0.18 }),
    [p.tex, p.glow, p.paper],
  );
  useEffect(
    () => () => {
      mat.dispose();
      p.tex.dispose();
    },
    [mat, p.tex],
  );
  return (
    <group position={p.pos} rotation-y={p.rot}>
      {p.frame && (
        <mesh position-z={0.03} material={FRAME}>
          <boxGeometry args={[p.w + 0.09, p.h + 0.09, 0.06]} />
        </mesh>
      )}
      <mesh position-z={0.064} material={mat}>
        <planeGeometry args={[p.w, p.h]} />
      </mesh>
    </group>
  );
}

/** The trading floor's ticker: the project's own lines, scrolling along an LED strip on game time. */
function Ticker({ entry, color, X, y, z }: { entry: Entry; color: string; X: number; y: number; z: number }) {
  const tex = useMemo(() => tickerTexture([entry.heading, entry.subheading ?? "", ...(entry.meta?.split(" · ") ?? []), entry.dates ?? ""].filter(Boolean), color), [entry, color]);
  const w = 2 * X - 0.4;
  useMemo(() => tex.repeat.set((w / 0.55) * (96 / 4096), 1), [tex, w]);
  useFrame(() => {
    tex.offset.x = (live.t * 0.025) % 1;
  });
  return (
    <mesh position={[0, y, z + 0.07]}>
      <planeGeometry args={[w, 0.55]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

// ---------- the lab's robot arms and the showroom's keyboards ----------

/** A desktop arm built from servo blocks and brackets, reaching about on game time. */
export function RobotArm({ color, x, z, y, size, phase = 0 }: { color: string; x: number; z: number; y: number; size: number; phase?: number }) {
  const j = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const claw = useRef<THREE.Group>(null);
  const { mats, geo } = useMemo(
    () => ({
      mats: {
        shell: new THREE.MeshStandardMaterial({ color: "#eceae4", roughness: 0.38 }),
        accent: new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
        dark: new THREE.MeshStandardMaterial({ color: "#1f2023", roughness: 0.5, metalness: 0.4 }),
        steel: new THREE.MeshStandardMaterial({ color: "#b9bdc2", roughness: 0.3, metalness: 0.9 }),
      },
      geo: {
        foot: new RoundedBoxGeometry(0.2, 0.05, 0.24, 2, 0.012),
        servo: new RoundedBoxGeometry(0.075, 0.06, 0.09, 2, 0.008),
        disc: new THREE.CylinderGeometry(0.028, 0.028, 0.012, 20),
        plate: new RoundedBoxGeometry(0.012, 0.27, 0.05, 2, 0.005),
        spine: new RoundedBoxGeometry(0.055, 0.17, 0.02, 2, 0.006),
        plate2: new RoundedBoxGeometry(0.011, 0.23, 0.042, 2, 0.005),
        jaw: new RoundedBoxGeometry(0.016, 0.1, 0.045, 2, 0.006),
        ring: new THREE.CylinderGeometry(0.062, 0.07, 0.05, 28),
        cable: new THREE.TorusGeometry(0.07, 0.005, 6, 16, Math.PI),
      },
    }),
    [color],
  );
  useFrame(() => {
    // Down to the work, close, lift, turn away, let go, and back: one round every nine seconds.
    const t = (live.t / 9 + phase) % 1;
    const s = THREE.MathUtils.smoothstep;
    const down = s(t, 0.08, 0.22) * (1 - s(t, 0.3, 0.42)) + s(t, 0.55, 0.68) * (1 - s(t, 0.76, 0.9));
    const turn = s(t, 0.4, 0.56) * (1 - s(t, 0.88, 1));
    const shut = s(t, 0.22, 0.28) * (1 - s(t, 0.69, 0.75));
    if (j[0].current) j[0].current.rotation.y = -0.35 + turn * 1.5;
    if (j[1].current) j[1].current.rotation.z = -0.35 - down * 0.4;
    if (j[2].current) j[2].current.rotation.z = -1.35 - down * 0.28;
    if (j[3].current) j[3].current.rotation.z = -1.15 + down * 0.5;
    if (j[4].current) j[4].current.rotation.y = turn * 0.8;
    if (claw.current) claw.current.rotation.z = 0.5 - shut * 0.42;
  });
  const servo = (m = mats.dark) => (
    <>
      <mesh geometry={geo.servo} material={m} />
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={geo.disc} material={mats.steel} rotation-x={Math.PI / 2} position-z={s * 0.05} />
      ))}
    </>
  );
  return (
    <group position={[x, y, z]} scale={size}>
      <mesh geometry={geo.foot} material={mats.dark} position-y={0.025} />
      <mesh geometry={geo.ring} material={mats.accent} position-y={0.075} />
      <group ref={j[0]} position-y={0.13}>
        {servo()}
        <group ref={j[1]}>
          {[-1, 1].map((s) => (
            <mesh key={s} geometry={geo.plate} material={mats.shell} position={[0, 0.125, s * 0.064]} rotation-y={Math.PI / 2} />
          ))}
          <mesh geometry={geo.spine} material={mats.accent} position={[-0.004, 0.125, 0]} />
          <mesh geometry={geo.cable} material={mats.dark} position={[-0.03, 0.19, 0.03]} rotation-z={Math.PI / 2} />
          <group ref={j[2]} position-y={0.25}>
            {servo()}
            {[-1, 1].map((s) => (
              <mesh key={s} geometry={geo.plate2} material={mats.shell} position={[0, 0.115, s * 0.064]} rotation-y={Math.PI / 2} />
            ))}
            <mesh geometry={geo.spine} material={mats.dark} position={[0, 0.105, 0]} />
            <group ref={j[3]} position-y={0.22}>
              {servo(mats.accent)}
              <group ref={j[4]} position-y={0.055}>
                <mesh geometry={geo.servo} material={mats.dark} scale={[0.9, 0.9, 0.7]} />
                <mesh geometry={geo.jaw} material={mats.shell} position={[-0.026, 0.07, 0]} />
                <group ref={claw} position={[0.03, 0.025, 0]} rotation-z={-0.4}>
                  <mesh geometry={geo.jaw} material={mats.accent} position-y={0.05} />
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/** Rows of a 65 % board, in key widths. */
const ROWS = [[...Array(13).fill(1), 2], [1.5, ...Array(12).fill(1), 1.5], [1.75, ...Array(11).fill(1), 2.25], [2.25, ...Array(10).fill(1), 1.75, 1], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]];

/** An oversized keyboard turning on its plinth; `apart` floats it into case, plate, switches and caps. */
function Keyboard({ color, x, z, look, apart }: { color: string; x: number; z: number; look: number; apart: boolean }) {
  const spin = useRef<THREE.Group>(null);
  const layers = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const caps = useRef<THREE.InstancedMesh>(null);
  const switches = useRef<THREE.InstancedMesh>(null);
  const keys = useMemo(() => {
    const u = 0.1;
    return ROWS.flatMap((row, r) => {
      let at = -7.5 * u;
      return row.map((w, i) => {
        const k = { x: at + (w * u) / 2, z: (r - 2) * u, w, accent: w > 1 ? r !== 4 || i !== 3 : (r * 5 + i + look) % 11 === 0 };
        at += w * u;
        return k;
      });
    });
  }, [look]);
  const { mats, geo } = useMemo(() => {
    const cases = ["#2b2c30", "#d9d5cb", "#3d5a55"];
    return {
      mats: {
        case: new THREE.MeshStandardMaterial({ color: cases[look % 3], roughness: 0.32, metalness: 0.6 }),
        plate: new THREE.MeshStandardMaterial({ color: "#c9a24d", roughness: 0.3, metalness: 0.9 }),
        board: new THREE.MeshStandardMaterial({ color: "#1d4a39", roughness: 0.6 }),
        switch: new THREE.MeshStandardMaterial({ color: "#b4483a", roughness: 0.5 }),
        cap: new THREE.MeshStandardMaterial({ roughness: 0.55 }),
      },
      geo: {
        case: new RoundedBoxGeometry(1.6, 0.09, 0.6, 3, 0.03),
        plate: new RoundedBoxGeometry(1.52, 0.012, 0.52, 2, 0.005),
        board: new RoundedBoxGeometry(1.5, 0.014, 0.5, 2, 0.005),
        cap: keycap(1, 1),
        switch: new THREE.BoxGeometry(0.055, 0.04, 0.055),
      },
    };
  }, [look]);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const base = new THREE.Color(["#f4f1ea", "#34363b", "#efe6d2"][look % 3]);
    const accent = new THREE.Color(look % 3 === 1 ? "#d9683c" : color);
    keys.forEach((k, i) => {
      caps.current?.setMatrixAt(i, m.makeScale(k.w * 0.1 - 0.008, 0.055, 0.092).setPosition(k.x, 0, k.z));
      caps.current?.setColorAt(i, k.accent ? accent : base);
      switches.current?.setMatrixAt(i, m.makeTranslation(k.x, 0.02, k.z));
    });
    for (const r of [caps, switches]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
    if (caps.current?.instanceColor) caps.current.instanceColor.needsUpdate = true;
  }, [keys, color, look]);
  useFrame(() => {
    if (spin.current) spin.current.rotation.y = 0.3 * Math.sin(live.t * 0.22 + look * 2) + (look - 1) * -0.25;
    const open = apart ? 0.75 + 0.25 * Math.sin(live.t * 0.6) : 0;
    layers.forEach((l, i) => l.current && (l.current.position.y = [0.052, 0.066, 0.078][i] + open * [0.16, 0.3, 0.46][i]));
  });
  return (
    <group position={[x, FLOOR_Y + (apart ? 1.0 : 1.12), z]}>
      <group ref={spin}>
        <group rotation-x={0.38} scale={1.05}>
          <mesh geometry={geo.case} material={mats.case} />
          <group ref={layers[0]}>
            <mesh geometry={geo.board} material={mats.board} />
          </group>
          <group ref={layers[1]}>
            <mesh geometry={geo.plate} material={mats.plate} />
            {apart && <instancedMesh ref={switches} args={[geo.switch, mats.switch, keys.length]} frustumCulled={false} />}
          </group>
          <group ref={layers[2]}>
            <instancedMesh ref={caps} args={[geo.cap, mats.cap, keys.length]} frustumCulled={false} />
          </group>
        </group>
      </group>
    </group>
  );
}

// ---------- seats ----------

/** Chairs, armchairs, stools and sofas you (and passers-by) can sit on, in world coordinates. */
const SEATS: Partial<Record<Name, number[]>> = { TaskChair: [0], Armchair: [0], LoungeChair: [0], SchoolChair: [0], Stool: [0], BarStool: [0], Wheelchair: [0], Sofa: [-0.45, 0.45] };
/** Seats higher than a chair's 0.43 m: how high they are. Your feet are on the rung. */
const HIGH: Partial<Record<Name, number>> = { BarStool: 0.7, Stool: 0.88 };
function useSeats(poi: Poi, kit: RoomKit) {
  useEffect(() => {
    const [px, , pz] = poi.position;
    const out: Seat[] = [];
    for (const [name, spots] of Object.entries(SEATS) as [Name, number[]][]) {
      (kit.props[name] ?? []).forEach((pl, i) => {
        const c = Math.cos(pl.rot);
        const s = Math.sin(pl.rot);
        const high = HIGH[name];
        const lift = high && high * (pl.s ?? 1) - 0.43;
        spots.forEach((lx, k) => out.push({ id: `room:${poi.id}:${name}:${i}:${k}`, x: px + pl.x + lx * c, y: FLOOR_Y, z: pz + pl.z - lx * s, yaw: pl.rot, lift }));
      });
    }
    const owner = `room:${poi.id}`;
    registerSeats(owner, out);
    return () => unregisterSeats(owner);
  }, [poi, kit]);
}

// ---------- the room, assembled ----------

/** Everything inside a landmark. Mounted only while the player is near, so one room is in memory at a time. */
export function Interior({ poi }: { poi: Poi }) {
  const entry = useMemo(() => resolveRef(poi.ref)!, [poi.ref]);
  const room = useMemo(() => buildRoom(poi, entry), [poi, entry]);
  const { kit } = room;
  const group = useRef<THREE.Group>(null);
  useSeats(poi, kit);
  const tex = useMemo(
    () => ({ sheet: screensTexture(entry.heading, poi.color), name: screenTexture(entry.heading, entry.subheading, poi.color), phone: room.keyboards.length ? phoneTexture(entry.heading, poi.color) : null }),
    [entry, poi.color, room],
  );
  useEffect(() => () => [tex.sheet, tex.name, tex.phone].forEach((t) => t?.dispose()), [tex]);
  const small = useMemo(() => kit.screens.filter((s) => s.cell < 4), [kit]);
  // For the light bake and playtests: the room as built, and the lamps in it.
  useEffect(() => {
    if (BAKING) Object.assign(window, { __room: { id: poi.id, group: group.current, lamps: kit.lamps, lamp: room.lamp, atlas: lightAtlas(shellOf(poi)) } });
  }, [poi, kit, room]);
  const s = shellOf(poi);
  // From the guided tour's distance you only see through the door: leave the furniture out.
  const touring = useGame((g) => g.tour !== null);
  // And from the street only through the door, from in front of it.
  const contents = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!contents.current || BAKING) return;
    const dz = camera.position.z - (poi.position[2] + s.d / 2);
    contents.current.visible = live.room ? live.room === poi.id : dz > -1 && dz < 32 && Math.abs(camera.position.x - poi.position[0] - s.doorX) < 6 + dz * 1.5;
  });
  return (
    <group ref={group}>
      {/* Each waits for its own files, so the room itself is only worked out once. */}
      <Suspense fallback={null}>
        <Surfaces poi={poi} room={room} />
      </Suspense>
      <group ref={contents}>
        {!touring && (
          <Suspense fallback={null}>
            <BuiltIns poi={poi} kit={kit} room={room} color={poi.color} />
            <Furniture kit={kit} />
            <Screens list={small} sheet={tex.sheet} />
            <Books shelves={kit.props.Bookshelf ?? []} />
            {kit.screens.filter((x) => x.cell >= 4).map((x, i) => (
              <BigScreen key={i} s={x} tex={x.cell === 5 && tex.phone ? tex.phone : tex.name} />
            ))}
            {room.arms.map(([x, z, y, size], i) => (
              <RobotArm key={i} color={poi.color} x={x} z={z} y={FLOOR_Y + y} size={size} phase={i * 0.37} />
            ))}
            {room.keyboards.map(([x, z, apart], i) => (
              <Keyboard key={i} color={poi.color} x={x} z={z} look={i} apart={apart} />
            ))}
          </Suspense>
        )}
        {room.walls.map((p, i) => (
          <WallPlane key={i} p={p} />
        ))}
        {room.ticker && <Ticker entry={entry} color={poi.color} X={kit.X} y={s.h - 0.7} z={kit.zb} />}
      </group>
    </group>
  );
}

// ---------- light ----------

/**
 * Interior light without a light per room: a fixed pool of point lights moves to whichever room the
 * player is in or walking up to. The count never changes, so no shader recompiles on the way in.
 */
export function InteriorLights() {
  // Fetch the furniture once the city is up, so the first room you walk into is already there.
  const fetchNow = useGame((g) => g.stage > LAST && !g.tour);
  useEffect(() => {
    if (fetchNow) useGLTF.preload("/models/interior.glb");
  }, [fetchNow]);
  const n = Math.max(1, Math.min(2, budget.realLights - 1));
  const lights = useMemo(() => Array.from({ length: n }, () => newLamp("#ffe9cc", 20, 1.6)), [n]);
  useEffect(() => {
    const off = lights.map(addLamp);
    return () => off.forEach((f) => f());
  }, [lights]);
  useFrame(() => {
    let best: Poi | null = null;
    let bd = 30;
    for (const p of world.pois) {
      const d = Math.hypot(live.pos.x - p.position[0], live.pos.z - p.position[2]);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    lights.forEach((l, i) => {
      if (!best) {
        l.intensity = 0;
        return;
      }
      const s = shellOf(best);
      const { zb, zf } = roomOf(s);
      const z = i === 0 ? zb + (zf - zb) * 0.3 : zb + (zf - zb) * 0.72;
      l.pos.set(best.position[0], s.h - 0.5, best.position[2] + z);
      l.distance = Math.max(s.w, s.d) * 1.1;
      l.intensity = (s.h * s.h * 4.5) / n;
    });
  });
  return null;
}

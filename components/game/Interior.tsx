"use client";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { resolveRef, world, type Entry, type Poi } from "@/lib/content";
import { PartInstances, partsOf, type Part, type Placement } from "./Props";
import { DOOR_H, DOOR_W, FLOOR_Y, WALL, frontOf, shellOf, type Floor, type Shell } from "./sites";
import { hoardingTexture } from "./textures";
import { boardTexture, chipsTexture, heroTexture, screenTexture, tickerTexture, whiteboardTexture } from "./signage";
import { budget, live } from "./shared";
import { registerSeats, unregisterSeats, type Seat } from "./seats";
import furniture from "./interior-props.json";
import street from "./street-props.json";

type Dims = { w: number; h: number; d: number };
const FURNITURE = furniture as Record<string, Dims>;
const STREET = street as Record<string, Dims>;
type Name = keyof typeof furniture | "PottedPlant";
type Layout = {
  props: Partial<Record<Name, Placement[]>>;
  /** Desk screens: position of the screen's foot on the desk top, facing local +z after `rot`. */
  monitors: Placement[];
};
/** Pieces you bump into; chairs and small things you walk through. */
const SOLID = new Set<Name>(["Desk", "Table", "Sofa", "Bookshelf", "Shelves", "Cabinet", "ToolCart", "SchoolDesk", "PottedPlant", "CoffeeTable"]);
const DESK_TOP = FLOOR_Y + 0.79;
const SECTION: Record<string, string> = { experience: "Work", projects: "Project", leadership: "Leadership", education: "Education" };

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

// ---------- surfaces ----------

function useInteriorSurface(kind: Floor | "plaster", w: number, d: number, metres: number, tint = "#ffffff") {
  const tex = useTexture(["albedo", "normal", "arm"].map((k) => `/textures/interior/${kind}_${k}.webp`));
  return useMemo(() => {
    const maps = tex.map((src, i) => {
      const c = src.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      c.anisotropy = 8;
      c.repeat.set(w / metres, d / metres);
      c.needsUpdate = true;
      return c;
    });
    return new THREE.MeshStandardMaterial({
      color: tint,
      map: maps[0],
      normalMap: maps[1],
      aoMap: maps[2],
      roughnessMap: maps[2],
      metalnessMap: maps[2],
      metalness: 1,
      roughness: 1,
    });
  }, [tex, w, d, metres, tint]);
}

/** Floor, ceiling with light panels, four inner walls around a doorway, and the reveal of the door. */
function Room({ poi }: { poi: Poi }) {
  const s = shellOf(poi);
  const { X, zb, zf } = roomOf(s);
  const W = 2 * X;
  const D = zf - zb;
  const zc = (zf + zb) / 2;
  const floorTile = { wood: 2.2, parquet: 2, marble: 3, concrete: 3, tiles: 2.4 }[s.floor];
  const floor = useInteriorSurface(s.floor, W, D, floorTile);
  const tint = useMemo(() => "#" + new THREE.Color("#f1ece2").lerp(new THREE.Color(poi.color), s.hoarding ? 0 : 0.08).getHexString(), [poi.color, s.hoarding]);
  const plasterBack = useInteriorSurface("plaster", W, s.h, 2.5, tint);
  const plasterSide = useInteriorSurface("plaster", D, s.h, 2.5, tint);
  const plasterSmall = useInteriorSurface("plaster", 1, s.h, 2.5, tint);
  const mats = useMemo(() => {
    const ceiling = new THREE.MeshStandardMaterial({ color: "#d9d6cf", roughness: 0.95 });
    const panel = new THREE.MeshStandardMaterial({ color: "#fffaf0", emissive: "#fff3dc", emissiveIntensity: 1.6, toneMapped: false });
    const skirt = new THREE.MeshStandardMaterial({ color: "#2a2926", roughness: 0.6 });
    return { ceiling, panel, skirt };
  }, []);

  const lx = s.doorX - DOOR_W / 2; // door edges
  const rx = s.doorX + DOOR_W / 2;
  const reveal = frontOf(poi) - zf;
  // Light panels on a grid, about one per 3.5 m.
  const panels: [number, number][] = [];
  const nx = Math.max(2, Math.round(W / 3.6));
  const nz = Math.max(2, Math.round(D / 3.6));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) panels.push([-X + ((i + 0.5) * W) / nx, zb + ((j + 0.5) * D) / nz]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, FLOOR_Y, zc]} material={floor} receiveShadow>
        <planeGeometry args={[W, D]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, s.h, zc]} material={mats.ceiling}>
        <planeGeometry args={[W, D]} />
      </mesh>
      {panels.map(([x, z], i) => (
        <mesh key={i} position={[x, s.h - 0.03, z]} material={mats.panel}>
          <boxGeometry args={[1.2, 0.04, 0.6]} />
        </mesh>
      ))}
      {!s.hoarding && (
        <>
          <mesh position={[0, s.h / 2, zb]} material={plasterBack} receiveShadow>
            <planeGeometry args={[W, s.h]} />
          </mesh>
          <mesh position={[-X, s.h / 2, zc]} rotation-y={Math.PI / 2} material={plasterSide} receiveShadow>
            <planeGeometry args={[D, s.h]} />
          </mesh>
          <mesh position={[X, s.h / 2, zc]} rotation-y={-Math.PI / 2} material={plasterSide} receiveShadow>
            <planeGeometry args={[D, s.h]} />
          </mesh>
          {/* Front wall, from inside, around the doorway */}
          <mesh position={[(-X + lx) / 2, s.h / 2, zf]} rotation-y={Math.PI} material={plasterSide}>
            <planeGeometry args={[lx + X, s.h]} />
          </mesh>
          <mesh position={[(X + rx) / 2, s.h / 2, zf]} rotation-y={Math.PI} material={plasterSide}>
            <planeGeometry args={[X - rx, s.h]} />
          </mesh>
          <mesh position={[s.doorX, (s.h + DOOR_H) / 2, zf]} rotation-y={Math.PI} material={plasterSmall}>
            <planeGeometry args={[DOOR_W, s.h - DOOR_H]} />
          </mesh>
          {/* The reveal: the wall's thickness, seen as you pass through */}
          <mesh position={[lx, DOOR_H / 2, zf + reveal / 2]} rotation-y={Math.PI / 2} material={plasterSmall}>
            <planeGeometry args={[reveal, DOOR_H]} />
          </mesh>
          <mesh position={[rx, DOOR_H / 2, zf + reveal / 2]} rotation-y={-Math.PI / 2} material={plasterSmall}>
            <planeGeometry args={[reveal, DOOR_H]} />
          </mesh>
          <mesh position={[s.doorX, DOOR_H, zf + reveal / 2]} rotation-x={Math.PI / 2} material={plasterSmall}>
            <planeGeometry args={[DOOR_W, reveal]} />
          </mesh>
          <mesh position={[s.doorX, FLOOR_Y + 0.005, zf + reveal / 2]} rotation-x={-Math.PI / 2} material={mats.skirt}>
            <planeGeometry args={[DOOR_W, reveal]} />
          </mesh>
        </>
      )}
      {/* Skirting */}
      {[
        [0, zb + 0.01, W, 0],
        [-X + 0.01, zc, D, Math.PI / 2],
        [X - 0.01, zc, D, -Math.PI / 2],
      ].map(([x, z, len, r], i) => (
        <mesh key={`s${i}`} position={[x, FLOOR_Y + 0.06, z]} rotation-y={r} material={mats.skirt}>
          <planeGeometry args={[len, 0.12]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- furniture ----------

function Furniture({ layout }: { layout: Layout }) {
  const inside = useGLTF("/models/interior.glb").scene;
  const outside = useGLTF("/models/street.glb").scene;
  const parts = useMemo(() => {
    const out: [Name, Part[]][] = [];
    for (const name of Object.keys(layout.props) as Name[]) {
      const node = (name in FURNITURE ? inside : outside).getObjectByName(name);
      if (node) out.push([name, partsOf(node)]);
    }
    return out;
  }, [layout, inside, outside]);
  const solids = useMemo(() => {
    const out: { x: number; z: number; rot: number; d: Dims; s: number }[] = [];
    for (const name of Object.keys(layout.props) as Name[]) {
      if (!SOLID.has(name)) continue;
      const d = FURNITURE[name] ?? STREET[name];
      for (const p of layout.props[name]!) out.push({ x: p.x, z: p.z, rot: p.rot, d, s: p.s ?? 1 });
    }
    return out;
  }, [layout]);
  return (
    <>
      {parts.flatMap(([name, ps]) =>
        ps.map((part, i) => <PartInstances key={`${name}${i}`} part={part} placements={layout.props[name]!} />),
      )}
      <RigidBody type="fixed" colliders={false}>
        {solids.map((c, i) => (
          <CuboidCollider
            key={i}
            args={[(c.d.w * c.s) / 2, (c.d.h * c.s) / 2, (c.d.d * c.s) / 2]}
            position={[c.x, FLOOR_Y + (c.d.h * c.s) / 2, c.z]}
            rotation={[0, c.rot, 0]}
          />
        ))}
      </RigidBody>
    </>
  );
}
useGLTF.preload("/models/interior.glb");

/** Slim desk screens, all of a site's in four instanced draws, showing the site's name. */
function Monitors({ list, screen }: { list: Placement[]; screen: THREE.Texture }) {
  const refs = [useRef<THREE.InstancedMesh>(null), useRef<THREE.InstancedMesh>(null), useRef<THREE.InstancedMesh>(null), useRef<THREE.InstancedMesh>(null)];
  const parts = useMemo(() => {
    const dark = new THREE.MeshStandardMaterial({ color: "#16181b", metalness: 0.5, roughness: 0.4 });
    const glow = new THREE.MeshBasicMaterial({ map: screen, toneMapped: false });
    glow.color.setScalar(0.9);
    return [
      { geo: new THREE.BoxGeometry(0.62, 0.38, 0.03), mat: dark, at: new THREE.Vector3(0, 0.36, 0) },
      { geo: new THREE.PlaneGeometry(0.59, 0.35), mat: glow, at: new THREE.Vector3(0, 0.36, 0.016) },
      { geo: new THREE.BoxGeometry(0.04, 0.22, 0.04), mat: dark, at: new THREE.Vector3(0, 0.11, -0.03) },
      { geo: new THREE.BoxGeometry(0.22, 0.015, 0.16), mat: dark, at: new THREE.Vector3(0, 0.008, -0.02) },
    ];
  }, [screen]);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    parts.forEach((p, k) => {
      const mesh = refs[k].current;
      if (!mesh) return;
      list.forEach((pl, i) => {
        q.setFromAxisAngle(up, pl.rot);
        const off = p.at.clone().applyQuaternion(q);
        m.compose(new THREE.Vector3(pl.x + off.x, (pl.y ?? DESK_TOP) + off.y, pl.z + off.z), q, new THREE.Vector3(1, 1, 1));
        mesh.setMatrixAt(i, m);
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, parts]);
  if (!list.length) return null;
  return (
    <>
      {parts.map((p, k) => (
        <instancedMesh key={k} ref={refs[k]} args={[p.geo, p.mat, list.length]} castShadow={k !== 1} frustumCulled={false} />
      ))}
    </>
  );
}

/** Shelf tops of the scanned bookshelf (measured in blender), and how much room each has above. */
const SHELF_TOPS: [number, number][] = [[0.11, 0.28], [0.39, 0.28], [0.67, 0.29], [0.96, 0.32], [1.28, 0.38], [1.66, 0.4]];
const BOOK_COLOURS = ["#5b2a26", "#2c3e50", "#7a6a4f", "#1f4a3a", "#8c3b2a", "#d8cfbd", "#3a3a40", "#6b4f7a", "#a8873f", "#24456b"];

/** Rows of books on every bookshelf: one instanced draw, seeded so they never reshuffle. */
function Books({ shelves }: { shelves: Placement[] }) {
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
  return <instancedMesh ref={ref} args={[geo, mat, books.length]} castShadow receiveShadow frustumCulled={false} />;
}

/** Reception: a long counter with the site's name on its face and a screen for whoever works it. */
function Reception({ poi, x, z, screen }: { poi: Poi; x: number; z: number; screen: THREE.Texture }) {
  const mats = useMemo(() => {
    const body = new THREE.MeshStandardMaterial({ color: "#2b2a27", roughness: 0.55 });
    const top = new THREE.MeshStandardMaterial({ color: "#e8e3d6", roughness: 0.25, metalness: 0.05 });
    const face = new THREE.MeshStandardMaterial({ map: screen, emissive: "#ffffff", emissiveMap: screen, emissiveIntensity: 0.5, roughness: 0.5 });
    const strip = new THREE.MeshBasicMaterial({ color: poi.color, toneMapped: false });
    return { body, top, face, strip };
  }, [poi.color, screen]);
  return (
    <group position={[x, FLOOR_Y, z]}>
      <mesh position={[0, 0.55, 0]} material={mats.body} castShadow receiveShadow>
        <boxGeometry args={[3.2, 1.1, 0.9]} />
      </mesh>
      <mesh position={[0, 1.13, 0.05]} material={mats.top} castShadow receiveShadow>
        <boxGeometry args={[3.4, 0.06, 1.05]} />
      </mesh>
      <mesh position={[0, 0.62, 0.456]} material={mats.face}>
        <planeGeometry args={[1.6, 0.8]} />
      </mesh>
      <mesh position={[0, 0.06, 0.47]} material={mats.strip}>
        <boxGeometry args={[3.2, 0.03, 0.02]} />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[1.7, 0.6, 0.53]} position={[0, 0.6, 0.05]} />
      </RigidBody>
    </group>
  );
}

// ---------- what the walls say ----------

type Plane = { tex: THREE.Texture; w: number; h: number; pos: [number, number, number]; rot: number; frame?: boolean; glow?: number };

function WallPlane({ p }: { p: Plane }) {
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({ map: p.tex, roughness: 0.55, emissive: "#ffffff", emissiveMap: p.tex, emissiveIntensity: p.glow ?? 0.18 }),
    [p.tex, p.glow],
  );
  const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: "#1c1b19", roughness: 0.4, metalness: 0.3 }), []);
  return (
    <group position={p.pos} rotation-y={p.rot}>
      {p.frame && (
        <mesh position-z={0.015} material={frame} castShadow>
          <boxGeometry args={[p.w + 0.12, p.h + 0.12, 0.03]} />
        </mesh>
      )}
      <mesh position-z={0.035} material={mat}>
        <planeGeometry args={[p.w, p.h]} />
      </mesh>
    </group>
  );
}

/** The hero wall, one framed board per bullet along the side walls, and site extras (stack, ticker). */
function useWalls(poi: Poi, entry: Entry, s: Shell) {
  return useMemo(() => {
    const { X, zb, zf } = roomOf(s);
    const out: Plane[] = [];
    const section = poi.ref.split(":")[0];
    const kicker = `${SECTION[section] ?? section} · ${poi.title}`;
    const heroW = Math.min(2 * X - 3, poi.kind === "construction" ? 6 : 10);
    const heroH = (heroW * 768) / 2048;
    const heroY = Math.min(s.h - heroH / 2 - 0.5, 1.75 + heroH / 2);
    if (poi.kind === "construction") {
      out.push({
        tex: whiteboardTexture([entry.heading, [entry.subheading, entry.dates, entry.meta].filter(Boolean).join(" · "), ...entry.bullets], poi.color),
        w: heroW,
        h: heroW / 2,
        pos: [-4, 2.1, zb],
        rot: 0,
        frame: true,
        glow: 0.08,
      });
    } else {
      out.push({ tex: heroTexture(entry, kicker, poi.color, section !== "projects"), w: heroW, h: heroH, pos: [0, heroY, zb], rot: 0, glow: 0.35 });
    }
    // Bullets: alternate left and right walls, spread between the back and the front.
    const bullets = poi.kind === "construction" ? [] : entry.bullets;
    const perSide = Math.ceil(bullets.length / 2);
    const bw = 2.3;
    const bh = (bw * 704) / 1024;
    bullets.forEach((b, i) => {
      const side = i % 2 ? 1 : -1;
      const k = Math.floor(i / 2);
      const span = zf - zb - 5;
      const z = zb + 2 + (perSide === 1 ? span / 2 : (k * span) / Math.max(1, perSide - 1));
      out.push({ tex: boardTexture(i + 1, b, poi.color), w: bw, h: bh, pos: [side * (X - 0.01), 2.1, z], rot: side > 0 ? -Math.PI / 2 : Math.PI / 2, frame: true });
    });
    if (section === "projects" && entry.meta) {
      const items = entry.meta.split(" · ");
      out.push({ tex: chipsTexture("Built with", items, poi.color), w: heroW, h: heroW / 8, pos: [0, heroY - heroH / 2 - heroW / 16 - 0.08, zb], rot: 0, glow: 0.3 });
    }
    return out;
  }, [poi, entry, s]);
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
    <mesh position={[0, y, z + 0.04]}>
      <planeGeometry args={[w, 0.55]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

// ---------- the lab's robot arm and the showroom's keyboards ----------

export function RobotArm({ color, x, z, y = DESK_TOP, size = 1.6 }: { color: string; x: number; z: number; y?: number; size?: number }) {
  const j = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const mats = useMemo(
    () => ({
      white: new THREE.MeshStandardMaterial({ color: "#eceae4", roughness: 0.35 }),
      accent: new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
      dark: new THREE.MeshStandardMaterial({ color: "#1f2023", roughness: 0.5, metalness: 0.4 }),
    }),
    [color],
  );
  useFrame(() => {
    const t = live.t;
    if (j[0].current) j[0].current.rotation.y = Math.sin(t * 0.5) * 1.1;
    if (j[1].current) j[1].current.rotation.z = -0.4 + Math.sin(t * 0.8) * 0.35;
    if (j[2].current) j[2].current.rotation.z = 1.1 + Math.sin(t * 0.8 + 1) * 0.4;
    if (j[3].current) j[3].current.rotation.z = 0.5 + Math.sin(t * 1.3) * 0.3;
  });
  const link = (len: number, r: number, m: THREE.Material) => (
    <mesh position-y={len / 2} material={m} castShadow>
      <boxGeometry args={[r, len, r]} />
    </mesh>
  );
  return (
    <group position={[x, y, z]} scale={size}>
      <mesh position-y={0.04} material={mats.dark} castShadow>
        <cylinderGeometry args={[0.12, 0.14, 0.08, 24]} />
      </mesh>
      <group ref={j[0]} position-y={0.08}>
        <mesh position-y={0.05} material={mats.accent} castShadow>
          <cylinderGeometry args={[0.08, 0.09, 0.1, 20]} />
        </mesh>
        <group ref={j[1]} position-y={0.1}>
          {link(0.32, 0.07, mats.white)}
          <group ref={j[2]} position-y={0.32}>
            <mesh material={mats.dark} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[0.05, 0.05, 0.1, 16]} />
            </mesh>
            {link(0.28, 0.06, mats.white)}
            <group ref={j[3]} position-y={0.28}>
              <mesh material={mats.accent} rotation-x={Math.PI / 2}>
                <cylinderGeometry args={[0.04, 0.04, 0.09, 16]} />
              </mesh>
              {link(0.1, 0.05, mats.dark)}
              {[-1, 1].map((s) => (
                <mesh key={s} position={[s * 0.025, 0.14, 0]} material={mats.dark}>
                  <boxGeometry args={[0.012, 0.07, 0.03]} />
                </mesh>
              ))}
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/** An oversized display keyboard on a plinth, turning slowly. */
function Keyboard({ color, x, z, phase }: { color: string; x: number; z: number; phase: number }) {
  const spin = useRef<THREE.Group>(null);
  const keys = useRef<THREE.InstancedMesh>(null);
  const mats = useMemo(
    () => ({
      plinth: new THREE.MeshStandardMaterial({ color: "#efece6", roughness: 0.3 }),
      case: new THREE.MeshStandardMaterial({ color: "#2a2b2f", roughness: 0.35, metalness: 0.5 }),
      key: new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.5 }),
      accent: new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
    }),
    [color],
  );
  const keyGeo = useMemo(() => new THREE.BoxGeometry(0.085, 0.05, 0.085), []);
  const layout = useMemo(() => {
    const out: [number, number, boolean][] = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 14; c++) out.push([-0.65 + c * 0.1 + (r % 2) * 0.03, -0.2 + r * 0.1, (r + c * 3 + phase) % 7 === 0]);
    return out;
  }, [phase]);
  useLayoutEffect(() => {
    const m = keys.current;
    if (!m) return;
    const mx = new THREE.Matrix4();
    layout.forEach(([kx, kz, acc], i) => {
      mx.makeTranslation(kx, 0.06, kz);
      m.setMatrixAt(i, mx);
      m.setColorAt(i, acc ? new THREE.Color(color) : new THREE.Color("#f4f1ea"));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [layout, color]);
  useFrame(() => {
    if (spin.current) spin.current.rotation.y = live.t * 0.25 + phase;
  });
  return (
    <group position={[x, FLOOR_Y, z]}>
      <mesh position-y={0.45} material={mats.plinth} castShadow receiveShadow>
        <cylinderGeometry args={[1.1, 1.1, 0.9, 40]} />
      </mesh>
      <group ref={spin} position-y={1.05} rotation-x={0} scale={1.4}>
        <mesh position-y={0.02} material={mats.case} castShadow>
          <boxGeometry args={[1.48, 0.06, 0.56]} />
        </mesh>
        <instancedMesh ref={keys} args={[keyGeo, mats.key, layout.length]} castShadow />
      </group>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[1.05, 0.5, 1.05]} position={[0, 0.5, 0]} />
      </RigidBody>
    </group>
  );
}

// ---------- layouts ----------

const P = (x: number, z: number, rot = 0, s?: number): Placement => ({ x, z, rot, s, y: FLOOR_Y });
const deskWithChair = (L: Layout, x: number, z: number, screens: number[] = [0]) => {
  (L.props.Desk ??= []).push(P(x, z));
  (L.props.Chair ??= []).push(P(x, z + 0.75, Math.PI));
  for (const dx of screens) L.monitors.push({ x: x + dx, z: z - 0.2, rot: 0 });
};
const push = (L: Layout, name: Name, ...ps: Placement[]) => (L.props[name] ??= []).push(...ps);

function layoutFor(poi: Poi): Layout {
  const s = shellOf(poi);
  const { X, zb, zf } = roomOf(s);
  const L: Layout = { props: {}, monitors: [] };
  const corners = () => push(L, "PottedPlant", P(-X + 0.6, zf - 0.6), P(X - 0.6, zf - 0.6), P(-X + 0.6, zb + 0.6), P(X - 0.6, zb + 0.6));
  switch (poi.kind) {
    case "tower": {
      push(L, "Sofa", P(-X + 0.6, 4.6, Math.PI / 2));
      push(L, "CoffeeTable", P(-X + 2, 4.6));
      push(L, "Armchair", P(X - 0.7, 5.4, -Math.PI / 2), P(X - 0.7, 3.8, -Math.PI / 2));
      for (const x of [-4.6, 4.6]) for (const z of [-2.2, -5.2]) deskWithChair(L, x, z, [-0.36, 0.36]);
      corners();
      break;
    }
    case "hq": {
      for (const x of [-7.6, -5.4, 5.4, 7.6]) for (const z of [-1.6, -4.8]) deskWithChair(L, x, z, [-0.36, 0.36]);
      push(L, "Sofa", P(-X + 0.6, 6.4, Math.PI / 2));
      push(L, "CoffeeTable", P(-X + 2, 6.4));
      push(L, "Armchair", P(-X + 3.3, 6.4, -Math.PI / 2));
      push(L, "Table", P(6.8, 6.2, Math.PI / 2));
      push(L, "Chair", P(5.95, 5.7, Math.PI / 2), P(5.95, 6.7, Math.PI / 2), P(7.65, 5.7, -Math.PI / 2), P(7.65, 6.7, -Math.PI / 2));
      L.monitors.push({ x: 6.8, z: 6.2, rot: Math.PI });
      push(L, "Bookshelf", P(-X + 1.3, zb + 0.32), P(X - 1.3, zb + 0.32));
      push(L, "PottedPlant", P(-X + 0.6, zf - 0.6), P(X - 0.6, zf - 0.6));
      break;
    }
    case "campus": {
      for (let c = 0; c < 9; c++) for (const z of [-3.4, -1.4, 0.6, 2.6]) {
        const x = -6 + c * 1.5;
        push(L, "SchoolDesk", P(x, z));
        push(L, "SchoolChair", P(x, z + 0.5, Math.PI));
      }
      push(L, "Desk", P(0, zb + 2.2, Math.PI));
      push(L, "Chair", P(0, zb + 1.3));
      L.monitors.push({ x: 0.5, z: zb + 2.35, rot: Math.PI });
      push(L, "Bookshelf", P(X - 0.32, -5.6, -Math.PI / 2), P(X - 0.32, -4.1, -Math.PI / 2), P(X - 0.32, 4.6, -Math.PI / 2), P(X - 0.32, 6.1, -Math.PI / 2));
      push(L, "Sofa", P(-X + 0.6, 6.6, Math.PI / 2));
      push(L, "PottedPlant", P(-X + 0.6, zb + 0.6), P(X - 0.6, zf - 0.6));
      break;
    }
    case "exchange": {
      for (const z of [-5.4, -2.2, 1]) for (const x of [-8.2, -6.2, -4.2, 4.2, 6.2, 8.2]) {
        push(L, "Desk", P(x, z));
        push(L, "Chair", P(x, z + 0.8, Math.PI));
        for (const dx of [-0.62, 0, 0.62]) L.monitors.push({ x: x + dx, z: z - 0.25, rot: dx * -0.35 });
      }
      push(L, "Armchair", P(-X + 0.7, 6.2, Math.PI / 2), P(-X + 0.7, 7.4, Math.PI / 2), P(X - 0.7, 6.2, -Math.PI / 2), P(X - 0.7, 7.4, -Math.PI / 2));
      push(L, "PottedPlant", P(-X + 0.6, zf - 0.6), P(X - 0.6, zf - 0.6));
      break;
    }
    case "lab": {
      push(L, "Table", P(0, -3.4));
      push(L, "Table", P(-X + 1, -2, Math.PI / 2), P(-X + 1, 1.2, Math.PI / 2), P(X - 1, -2, -Math.PI / 2));
      push(L, "Microscope", { x: -X + 1, z: -2.4, rot: Math.PI / 2, y: DESK_TOP - 0.01 }, { x: -X + 1, z: 1.4, rot: Math.PI / 2, y: DESK_TOP - 0.01 });
      push(L, "Stool", P(-X + 2.1, -2.4), P(-X + 2.1, 1.4), P(X - 2.1, -1.6), P(0.6, -2.2));
      L.monitors.push({ x: X - 1, z: -2.4, rot: -Math.PI / 2 }, { x: X - 1, z: -1.6, rot: -Math.PI / 2 }, { x: 0.7, z: -3.6, rot: 0.3 });
      push(L, "ToolCart", P(X - 1, 1.6, -Math.PI / 2), P(-2.4, -3.4, Math.PI / 2));
      push(L, "Shelves", P(-6.2, zb + 0.4), P(6.2, zb + 0.4));
      push(L, "Cabinet", P(-X + 0.3, 4.6, Math.PI / 2), P(X - 0.3, 4.6, -Math.PI / 2));
      push(L, "PottedPlant", P(-X + 0.6, zf - 0.6), P(X - 0.6, zf - 0.6));
      break;
    }
    case "showroom": {
      push(L, "Armchair", P(-X + 0.8, 4.4, Math.PI / 2), P(-X + 0.8, 5.6, Math.PI / 2), P(X - 0.8, 4.4, -Math.PI / 2), P(X - 0.8, 5.6, -Math.PI / 2));
      push(L, "CoffeeTable", P(-X + 2, 5), P(X - 2, 5));
      corners();
      break;
    }
    case "construction": {
      push(L, "Table", P(3, 0.8));
      push(L, "Chair", P(2.4, 1.6, Math.PI), P(3.6, 1.6, Math.PI), P(3, 0, 0));
      push(L, "Shelves", P(4.2, zb + 0.45));
      push(L, "Cabinet", P(X - 0.3, -0.6, -Math.PI / 2), P(X - 0.3, 0.6, -Math.PI / 2));
      push(L, "ToolCart", P(X - 0.9, 3.8, -Math.PI / 2));
      deskWithChair(L, -6.6, -3.4, [0]);
      break;
    }
    default: {
      // A meeting hall: a long table, a screen at each seat, shelves and a corner to wait in.
      push(L, "Table", P(-1.03, -3), P(1.03, -3));
      for (const x of [-1.6, -0.5, 0.5, 1.6]) {
        push(L, "Chair", P(x, -3.85), P(x, -2.15, Math.PI));
        L.monitors.push({ x, z: -3.4, rot: 0 }, { x, z: -2.6, rot: Math.PI });
      }
      push(L, "Bookshelf", P(-X + 1.3, zb + 0.32), P(X - 1.3, zb + 0.32));
      push(L, "Sofa", P(-X + 0.6, 5.2, Math.PI / 2));
      push(L, "CoffeeTable", P(-X + 2, 5.2));
      push(L, "PottedPlant", P(X - 0.6, zf - 0.6), P(-X + 0.6, zb + 1.6));
    }
  }
  return L;
}

/** Chairs, armchairs, stools and sofas you (and passers-by) can sit on, in world coordinates. */
const SEATS: Partial<Record<Name, number[]>> = { Chair: [0], Armchair: [0], SchoolChair: [0], Stool: [0], Sofa: [-0.45, 0.45] };
function useSeats(poi: Poi, layout: Layout) {
  useEffect(() => {
    const [px, , pz] = poi.position;
    const out: Seat[] = [];
    for (const [name, spots] of Object.entries(SEATS) as [Name, number[]][]) {
      (layout.props[name] ?? []).forEach((pl, i) => {
        const c = Math.cos(pl.rot);
        const s = Math.sin(pl.rot);
        spots.forEach((lx, k) => out.push({ id: `room:${poi.id}:${name}:${i}:${k}`, x: px + pl.x + lx * c, y: FLOOR_Y, z: pz + pl.z - lx * s, yaw: pl.rot }));
      });
    }
    const owner = `room:${poi.id}`;
    registerSeats(owner, out);
    return () => unregisterSeats(owner);
  }, [poi, layout]);
}

// ---------- the room, assembled ----------

/** Everything inside a landmark. Mounted only while the player is near, so one room is in memory at a time. */
export function Interior({ poi }: { poi: Poi }) {
  const s = shellOf(poi);
  const entry = useMemo(() => resolveRef(poi.ref)!, [poi.ref]);
  const layout = useMemo(() => layoutFor(poi), [poi]);
  useSeats(poi, layout);
  const walls = useWalls(poi, entry, s);
  const screen = useMemo(() => screenTexture(entry.heading, entry.subheading, poi.color), [entry, poi.color]);
  const { X, zb } = roomOf(s);
  return (
    <group>
      <Room poi={poi} />
      <Furniture layout={layout} />
      <Monitors list={layout.monitors} screen={screen} />
      <Books shelves={layout.props.Bookshelf ?? []} />
      <Reception poi={poi} x={s.desk[0]} z={s.desk[1]} screen={screen} />
      {walls.map((p, i) => (
        <WallPlane key={i} p={p} />
      ))}
      {poi.kind === "exchange" && <Ticker entry={entry} color={poi.color} X={X} y={s.h - 0.7} z={zb} />}
      {poi.kind === "lab" && <RobotArm color={poi.color} x={0} z={-3.4} />}
      {poi.kind === "showroom" && [-6, 0, 6].map((x, i) => <Keyboard key={x} color={poi.color} x={x} z={-2.6} phase={i * 2.1} />)}
    </group>
  );
}

// ---------- light ----------

/**
 * Interior light without a light per room: a fixed pool of point lights moves to whichever room the
 * player is in or walking up to. The count never changes, so no shader recompiles on the way in.
 */
export function InteriorLights() {
  const n = Math.max(1, Math.min(2, budget.realLights - 1));
  const refs = useRef<(THREE.PointLight | null)[]>([]);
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
    refs.current.forEach((l, i) => {
      if (!l) return;
      if (!best) {
        l.intensity = 0;
        return;
      }
      const s = shellOf(best);
      const { zb, zf } = roomOf(s);
      const z = i === 0 ? zb + (zf - zb) * 0.3 : zb + (zf - zb) * 0.72;
      l.position.set(best.position[0], s.h - 0.5, best.position[2] + z);
      l.distance = Math.max(s.w, s.d) * 1.1;
      l.intensity = (s.h * s.h * 4.5) / n;
    });
  });
  return (
    <>
      {Array.from({ length: n }).map((_, i) => (
        <pointLight key={i} ref={(l) => void (refs.current[i] = l)} color="#ffe9cc" intensity={0} decay={1.6} />
      ))}
    </>
  );
}

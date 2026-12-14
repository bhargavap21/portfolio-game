"use client";
import { Suspense, createContext, useContext, useMemo, useRef, useState } from "react";
import { buildingGeometry, groundGrime, useFacadeTextures, useSurface } from "./City";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { world, type Poi } from "@/lib/content";
import { POI_DOOR_OFFSET, live } from "./shared";
import { useGame } from "@/lib/store";
import { DOOR_H, DOOR_W, FLOOR_Y, FRONT, WALL, shellOf } from "./sites";
import Door from "./Door";
import { Hoarding, Interior, InteriorLights, ShellColliders } from "./Interior";
import { registerGlow } from "./Lighting";
import { curtainTextures } from "./textures";
import Props, { STREET, type Placement, type PropName } from "./Props";

function Mat({ color, glass = false, glow = 0 }: { color: string; glass?: boolean; glow?: number }) {
  return (
    <meshStandardMaterial
      color={color}
      metalness={glass ? 0.45 : 0.1}
      roughness={glass ? 0.08 : 0.8}
      emissive={glow ? color : "#000"}
      emissiveIntensity={glow}
    />
  );
}

/** A doorway cut through a site's mass, in world coordinates: x from..to, up to y, z from..to. */
type Cut = { x0: number; x1: number; y1: number; z0: number; z1: number };
const CutContext = createContext<Cut | null>(null);

/**
 * Let a material show a hole where the door is. The mass stays one closed box (one draw, shared
 * facade UVs), and fragments inside the doorway are discarded, so you see into the room behind.
 * The cache key changes with it so cut and uncut materials never share a program by accident.
 */
function cutDoorway(m: THREE.Material, cut: Cut) {
  const prev = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uCutA = { value: new THREE.Vector3(cut.x0, cut.x1, cut.y1) };
    sh.uniforms.uCutB = { value: new THREE.Vector2(cut.z0, cut.z1) };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCutW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCutW;\nuniform vec3 uCutA;\nuniform vec2 uCutB;")
      .replace(
        "void main() {",
        "void main() {\n  if (vCutW.x > uCutA.x && vCutW.x < uCutA.y && vCutW.y < uCutA.z && vCutW.z > uCutB.x && vCutW.z < uCutB.y) discard;",
      );
  };
  m.customProgramCacheKey = () => `${key}|doorway`;
  return m;
}

/** Large blocks get a baked Blender facade at real scale; trim pieces stay plain. */
function Box({ p, s, color, glass, glow, st = 1 }: { p: [number, number, number]; s: [number, number, number]; color: string; glass?: boolean; glow?: number; st?: number }) {
  const tex = useFacadeTextures();
  const cut = useContext(CutContext);
  const facade = !glow && !glass && s[1] >= 6 && Math.min(s[0], s[2]) >= 6;
  const mat = useMemo(() => {
    if (!facade) return null;
    const t = tex[st];
    const m = new THREE.MeshStandardMaterial({ color, ...t, roughness: 1, metalness: glass ? 0.35 : 0, emissive: "#ffd39a", emissiveIntensity: 0.9 });
    registerGlow(m, 1.6);
    groundGrime(m);
    if (cut) cutDoorway(m, cut);
    const roof = new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 1 });
    return [m, m, roof, roof, m, m];
  }, [facade, tex, glass, color, st, cut]);
  if (mat) {
    return <mesh position={p} geometry={buildingGeometry(s[0], s[1], s[2])} material={mat} castShadow receiveShadow />;
  }
  if (glass && !glow) return <CurtainWall p={p} s={s} color={color} />;
  return (
    <mesh position={p} castShadow receiveShadow>
      <boxGeometry args={s} />
      <Mat color={color} glass={glass} glow={glow} />
    </mesh>
  );
}

/** A glazed box: mullion grid at real scale, glass that mirrors the sky, a few offices lit at night. */
function CurtainWall({ p, s, color }: { p: [number, number, number]; s: [number, number, number]; color: string }) {
  const cut = useContext(CutContext);
  const mat = useMemo(() => {
    const t = curtainTextures();
    // Repeat by the face's size: the tile is 8 panels (12 m) by 8 floors (28 m).
    const w = Math.max(s[0], s[2]);
    const rep = (tx: THREE.Texture) => {
      const c = tx.clone();
      c.repeat.set(w / 12, s[1] / 28);
      c.needsUpdate = true;
      return c;
    };
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.35),
      map: rep(t.map),
      roughnessMap: rep(t.rough),
      roughness: 1,
      metalness: 0.7,
      emissive: "#ffffff",
      emissiveMap: rep(t.glow),
      emissiveIntensity: 1,
      envMapIntensity: 2,
    });
    registerGlow(m, 1.4);
    if (cut) cutDoorway(m, cut);
    return m;
  }, [s, color, cut]);
  return (
    <mesh position={p} castShadow receiveShadow material={mat}>
      <boxGeometry args={s} />
    </mesh>
  );
}

/** Which baked facade a site wears (index into City's STYLES). Halls vary by site so no two match. */
function styleOf(poi: Poi) {
  const hall = [0, 4, 2][[...poi.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 3];
  return ({ campus: 5, hq: 1, exchange: 2, lab: 1, construction: 1, hall } as Record<string, number>)[poi.kind] ?? hall;
}

/**
 * Each site gets a silhouette you can tell apart from across the city. `mass` is the ground-floor
 * block the room is cut from (drawn with a doorway, colliders come from ShellColliders); the rest
 * (columns, spires, roof pieces) gets automatic colliders.
 */
function Building({ poi, mass }: { poi: Poi; mass: boolean }) {
  const c = poi.color;
  const st = styleOf(poi);
  switch (poi.kind) {
    case "tower":
      return mass ? (
        <>
          <Box st={st} p={[0, 30, 0]} s={[16, 60, 16]} color="#9fb8dc" glass />
          <Box st={st} p={[0, 3, 8.2]} s={[10, 6, 0.4]} color="#cfd8e3" glass />
        </>
      ) : (
        <Box st={st} p={[0, 61, 0]} s={[10, 2, 10]} color={c} glow={0.8} />
      );
    case "hq":
      return mass ? (
        <>
          <Box st={st} p={[0, 12, 0]} s={[22, 24, 20]} color="#e9eef2" />
          <Box st={st} p={[0, 12, 10.1]} s={[18, 20, 0.3]} color="#a9d4bd" glass />
        </>
      ) : (
        <mesh position={[0, 29, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[4, 0.8, 16, 48]} />
          <Mat color={c} glow={0.9} />
        </mesh>
      );
    case "construction":
      return mass ? null : (
        <>
          {[-8, 0, 8].flatMap((x) =>
            [-6, 6].map((z) => <Box st={st} key={`${x}${z}`} p={[x, 10, z]} s={[0.8, 20, 0.8]} color="#9aa0a6" />),
          )}
          {[5, 10, 15, 20].map((y) => (
            <Box st={st} key={y} p={[0, y, 0]} s={[17, 0.5, 13]} color="#b8bcc2" />
          ))}
          <Box st={st} p={[12, 18, -6]} s={[1, 36, 1]} color={c} />
          <Box st={st} p={[4, 36, -6]} s={[18, 1, 1]} color={c} />
        </>
      );
    case "campus":
      return mass ? (
        <Box st={st} p={[0, 7, 0]} s={[32, 14, 18]} color="#b5654a" />
      ) : (
        <>
          {/* The clock tower stands on the roof, so the hall below is one clear room. */}
          <Box st={st} p={[0, 22, 0]} s={[6, 16, 6]} color="#a8573e" />
          <mesh position={[0, 26, 3.05]}>
            <circleGeometry args={[2, 32]} />
            <meshStandardMaterial color="#f6f0de" emissive="#f6f0de" emissiveIntensity={0.6} />
          </mesh>
          <Box st={st} p={[0, 33, 0]} s={[7, 6, 7]} color={c} />
        </>
      );
    case "exchange":
      return mass ? (
        <Box st={st} p={[0, 9, 0]} s={[24, 18, 20]} color="#d8d2c4" />
      ) : (
        <>
          <Box st={st} p={[0, 13, 10.1]} s={[24, 1.6, 0.2]} color={c} glow={1.2} />
          {[-9, -3, 3, 9].map((x) => (
            <mesh key={x} position={[x, 5, 11]} castShadow>
              <cylinderGeometry args={[0.7, 0.7, 10, 16]} />
              <Mat color="#efe9dc" />
            </mesh>
          ))}
        </>
      );
    case "lab":
      return mass ? (
        <Box st={st} p={[0, 3, 0]} s={[22, 6, 22]} color="#e3e6ea" />
      ) : (
        <>
          <mesh position={[0, 6, 0]} castShadow>
            <sphereGeometry args={[9, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <Mat color={c} glass />
          </mesh>
          {/* A robot arm on the roof */}
          <group position={[8, 6, 8]}>
            <Box st={st} p={[0, 1.5, 0]} s={[0.8, 3, 0.8]} color="#f2f2f2" />
            <group position={[0, 3, 0]} rotation-z={0.8}>
              <Box st={st} p={[0, 1.5, 0]} s={[0.6, 3, 0.6]} color={c} />
            </group>
          </group>
        </>
      );
    case "showroom":
      return mass ? (
        <Box st={st} p={[0, 5, 0]} s={[22, 10, 16]} color="#c2cad8" glass />
      ) : (
        <>
          {/* Oversized keycaps on the roof, a nod to the configurator */}
          {Array.from({ length: 8 }).map((_, i) => (
            <Box st={st} key={i} p={[-8.75 + i * 2.5, 11, (i % 2) * 2.5 - 1]} s={[2, 1.4, 2]} color={i % 3 ? "#f4f1ea" : c} glow={i % 3 ? 0 : 0.5} />
          ))}
        </>
      );
    default:
      return mass ? (
        <Box st={st} p={[0, 6, 0]} s={[20, 12, 16]} color="#d9d3c7" />
      ) : (
        <>
          <Box st={st} p={[0, 13, 0]} s={[20.6, 2, 16.6]} color={c} />
          {[-7, -2.5, 2.5, 7].map((x) => (
            <mesh key={x} position={[x, 5, 8.8]} castShadow>
              <cylinderGeometry args={[0.6, 0.6, 10, 12]} />
              <Mat color="#f4f1ea" />
            </mesh>
          ))}
        </>
      );
  }
}

/** A lit sign with the site's name, drawn once into a canvas. */
function useSign(text: string, color: string) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 160;
    const g = c.getContext("2d")!;
    g.fillStyle = "#14171c";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = color;
    g.fillRect(0, c.height - 10, c.width, 10);
    g.fillStyle = "#f4efe4";
    const label = text.toUpperCase();
    g.font = `600 92px "Helvetica Neue", Arial, sans-serif`;
    const size = Math.min(92, Math.floor((92 * (c.width - 90)) / g.measureText(label).width));
    g.font = `600 ${size}px "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, c.width / 2, c.height / 2 - 4);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: t, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.6, roughness: 0.6 });
    registerGlow(m, 1.1);
    return m;
  }, [text, color]);
}

/** Entrance: sliding glass doors in a steel frame, a canopy, and the name sign above it. */
function Entrance({ poi }: { poi: Poi }) {
  const z = FRONT[poi.kind] ?? 8;
  const shell = shellOf(poi);
  const sign = useSign(poi.title, poi.color);
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2a2e34", metalness: 0.8, roughness: 0.35 }), []);
  const [px, , pz] = poi.position;
  if (poi.kind === "construction") {
    // The site office: a hinged plywood door in the hoarding, opened with E, and the sign beside it.
    const fz = shell.d / 2 - WALL / 2;
    return (
      <>
        <Door
          id={`door:${poi.id}`}
          world={[px + shell.doorX, pz + fz]}
          position={[shell.doorX, FLOOR_Y, fz]}
          width={DOOR_W - 0.1}
          height={DOOR_H - 0.05}
          kind="swing"
          auto={false}
          look="plywood"
          label="the site office door"
        />
        <mesh position={[2.4, 3.3, shell.d / 2 + 0.03]} material={sign}>
          <planeGeometry args={[8, 1.25]} />
        </mesh>
      </>
    );
  }
  const dz = z - 0.15;
  return (
    <group>
      <Door id={`door:${poi.id}`} world={[px + shell.doorX, pz + dz]} position={[shell.doorX, FLOOR_Y, dz]} width={DOOR_W} height={DOOR_H} />
      <group position={[shell.doorX, 0, z]}>
        {[-1, 1].map((sx) => (
          <mesh key={sx} position={[sx * (DOOR_W / 2 + 0.06), DOOR_H / 2, 0.02]} material={steel} castShadow>
            <boxGeometry args={[0.12, DOOR_H, 0.12]} />
          </mesh>
        ))}
        <mesh position={[0, DOOR_H + 0.06, 0.02]} material={steel}>
          <boxGeometry args={[DOOR_W + 0.24, 0.12, 0.12]} />
        </mesh>
        {poi.kind !== "tower" && (
          <>
            <mesh position={[0, DOOR_H + 0.4, 1.1]} material={steel} castShadow receiveShadow>
              <boxGeometry args={[5.4, 0.18, 2.2]} />
            </mesh>
            <mesh position={[0, 4.55, 0.06]} material={sign}>
              {/* The exchange's columns stand in front of its wall, so its sign fits between them. */}
              <planeGeometry args={poi.kind === "exchange" ? [4.4, 0.69] : [7.2, 1.12]} />
            </mesh>
          </>
        )}
        <pointLight position={[0, 3.2, 1.4]} intensity={4} distance={7} color="#ffd6a0" />
      </group>
      {poi.kind === "tower" && (
        <mesh position={[0, 6.9, z + 0.05]} material={sign}>
          <planeGeometry args={[10, 1.56]} />
        </mesh>
      )}
    </group>
  );
}

/** Street furniture on a site's plaza, in world coordinates, kept clear of the walk to the door. */
export function plazaProps(): Partial<Record<PropName, Placement[]>> {
  const out: Partial<Record<PropName, Placement[]>> = { Planter: [], Bench: [], PostLamp: [], PottedPlant: [] };
  for (const poi of world.pois) {
    const [x, , z] = poi.position;
    const f = (FRONT[poi.kind] ?? 8) + 0.6;
    for (const sx of [-1, 1]) {
      out.Bench!.push({ x: x + sx * 13.8, z: z + 14.5, rot: sx > 0 ? -Math.PI / 2 : Math.PI / 2 });
      out.PostLamp!.push({ x: x + sx * 5, z: z + 17, rot: sx > 0 ? -Math.PI / 2 : Math.PI / 2, s: 1.25 });
      for (const dz of [11, 13, 15]) out.Planter!.push({ x: x + sx * 7.5, z: z + dz, rot: 0, s: 1.6 });
      if (poi.kind !== "construction" && poi.kind !== "tower") out.PottedPlant!.push({ x: x + sx * 3, z: z + f, rot: 0 });
    }
  }
  return out;
}

function Site({ poi }: { poi: Poi }) {
  const [x, , z] = poi.position;
  const beam = useRef<THREE.Mesh>(null);
  const [labelVisible, setLabelVisible] = useState(false);
  const [near, setNear] = useState(false);
  const reading = useGame((s) => s.openRef !== null);
  const plaza = useSurface("plaza", 36, 36, 2.5);
  const shell = shellOf(poi);
  // The doorway, in world coordinates, from just inside the wall to just past the glazing in front of it.
  const cut = useMemo(
    () => ({
      x0: x + shell.doorX - DOOR_W / 2,
      x1: x + shell.doorX + DOOR_W / 2,
      y1: DOOR_H,
      z0: z + shell.d / 2 - WALL - 0.05,
      z1: z + (FRONT[poi.kind] ?? 8) + 0.3,
    }),
    [x, z, shell, poi.kind],
  );

  useFrame(() => {
    const d = Math.hypot(live.pos.x - x, live.pos.z - z);
    // Far away the floating label guides you; close up the lit sign over the door does.
    const show = d < 90 && d > 30;
    if (show !== labelVisible) setLabelVisible(show);
    // The room is furnished only while you are close enough to see into it.
    const n = d < (near ? 70 : 55);
    if (n !== near) setNear(n);
    // Beacons fade as you arrive, so they guide from afar without blinding up close.
    if (beam.current) {
      (beam.current.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((d - 25) / 120, 0.05, 0.35);
      // It stands in the middle of the building: gone while you are inside or at the door.
      beam.current.visible = d > 22;
    }
  });

  return (
    <group position={[x, 0, z]}>
      {/* Plaza */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.12} receiveShadow material={plaza}>
        <planeGeometry args={[36, 36]} />
      </mesh>
      <CutContext.Provider value={cut}>
        <Building poi={poi} mass />
      </CutContext.Provider>
      <RigidBody type="fixed" colliders="cuboid">
        <Building poi={poi} mass={false} />
      </RigidBody>
      <ShellColliders poi={poi} />
      {shell.hoarding && <Hoarding poi={poi} />}
      {near && (
        <Suspense fallback={null}>
          <Interior poi={poi} />
        </Suspense>
      )}
      <mesh ref={beam} position-y={90}>
        <cylinderGeometry args={[1.4, 1.4, 180, 16, 1, true]} />
        <meshBasicMaterial color={poi.color} transparent opacity={0.3} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <Entrance poi={poi} />
      {labelVisible && !reading && (
        <Html position={[0, 4, POI_DOOR_OFFSET]} center zIndexRange={[5, 0]}>
          <div className="poi-label">{poi.title}</div>
        </Html>
      )}
    </group>
  );
}

export default function Pois() {
  const props = useMemo(plazaProps, []);
  return (
    <>
      <Props placements={props} />
      <RigidBody type="fixed" colliders={false}>
        {(["Bench", "Planter", "PostLamp"] as const).flatMap((name) =>
          (props[name] ?? []).map((pl, i) => {
            const d = STREET[name];
            const k = (pl.s ?? 1) / 2;
            const w = name === "PostLamp" ? 0.15 : d.w * k;
            const dp = name === "PostLamp" ? 0.15 : d.d * k;
            return (
              <CuboidCollider key={`${name}${i}`} args={[w, (d.h * (pl.s ?? 1)) / 2, dp]} position={[pl.x, (d.h * (pl.s ?? 1)) / 2, pl.z]} rotation={[0, pl.rot, 0]} />
            );
          }),
        )}
      </RigidBody>
      {world.pois.map((p) => (
        <Site key={p.id} poi={p} />
      ))}
      <InteriorLights />
    </>
  );
}

"use client";
import { useMemo, useRef, useState } from "react";
import { buildingGeometry, useFacadeTextures, useStreetMaterials } from "./City";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { RigidBody } from "@react-three/rapier";
import { world, type Poi } from "@/lib/content";
import { POI_DOOR_OFFSET, live } from "./shared";
import { useGame } from "@/lib/store";
import Marker from "./Marker";
import LandmarkDetails from "./LandmarkDetails";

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

/** Large blocks get a baked Blender facade at real scale; trim pieces stay plain. */
function Box({ p, s, color, glass, glow }: { p: [number, number, number]; s: [number, number, number]; color: string; glass?: boolean; glow?: number }) {
  const tex = useFacadeTextures();
  const facade = !glow && s[1] >= 6 && Math.min(s[0], s[2]) >= 6;
  const mat = useMemo(() => {
    if (!facade) return null;
    const t = tex[glass ? 3 : 1];
    const m = new THREE.MeshStandardMaterial({ color, ...t, roughness: 1, metalness: glass ? 0.35 : 0, emissive: "#ffd39a", emissiveIntensity: 0.9 });
    const roof = new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 1 });
    return [m, m, roof, roof, m, m];
  }, [facade, tex, glass, color]);
  if (mat) {
    return <mesh position={p} geometry={buildingGeometry(s[0], s[1], s[2])} material={mat} castShadow receiveShadow />;
  }
  return (
    <mesh position={p} castShadow receiveShadow>
      <boxGeometry args={s} />
      <Mat color={color} glass={glass} glow={glow} />
    </mesh>
  );
}

/** Each site gets a silhouette you can tell apart from across the city. */
function Building({ poi }: { poi: Poi }) {
  const c = poi.color;
  switch (poi.kind) {
    case "tower":
      return (
        <>
          <Box p={[0, 30, 0]} s={[16, 60, 16]} color="#9fb8dc" glass />
          <Box p={[0, 59.6, 0]} s={[16.42, 0.8, 16.42]} color="#6f7c84" />
          <Box p={[0, 61, 0]} s={[10, 2, 10]} color="#64747b" />
          <Box p={[0, 62.14, 0]} s={[10.22, 0.26, 10.22]} color={c} />
        </>
      );
    case "hq":
      return (
        <>
          <Box p={[0, 12, 0]} s={[22, 24, 20]} color="#e9eef2" />
          <Box p={[0, 12, 10.1]} s={[18, 20, 0.3]} color="#a9d4bd" glass />
          <Box p={[0, 24.7, 0]} s={[14, 1.4, 12]} color="#647369" />
          <mesh position={[0, 25.65, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[4, 0.28, 12, 48]} />
            <Mat color={c} />
          </mesh>
        </>
      );
    case "construction":
      return (
        <>
          {[-8, 0, 8].flatMap((x) =>
            [-6, 6].map((z) => <Box key={`${x}${z}`} p={[x, 10, z]} s={[0.8, 20, 0.8]} color="#9aa0a6" />),
          )}
          {[5, 10, 15, 20].map((y) => (
            <Box key={y} p={[0, y, 0]} s={[17, 0.5, 13]} color="#b8bcc2" />
          ))}
          <Box p={[12, 18, -6]} s={[1, 36, 1]} color={c} />
          <Box p={[4, 36, -6]} s={[18, 1, 1]} color={c} />
          <Box p={[0, 1.2, 8]} s={[10, 2.4, 0.2]} color={c} glow={0.4} />
        </>
      );
    case "campus":
      return (
        <>
          <Box p={[0, 7, 0]} s={[32, 14, 18]} color="#aa806f" />
          <Box p={[0, 0.46, 0]} s={[32.4, 0.92, 18.4]} color="#b6aa98" />
          <Box p={[0, 13.7, 0]} s={[32.55, 0.48, 18.55]} color="#958877" />
          <Box p={[0, 2.1, 9.15]} s={[6.1, 4.2, 0.3]} color="#938775" />
          <Box p={[0, 1.42, 9.34]} s={[3.55, 2.84, 0.12]} color="#424b4d" glass />
          {[-2.16, 2.16].map((x) => (
            <Box key={x} p={[x, 1.68, 9.49]} s={[0.47, 3.36, 0.66]} color="#bbb09d" />
          ))}
          <Box p={[0, 3.46, 9.55]} s={[4.95, 0.33, 0.82]} color="#b4a895" />
          <Box p={[0, 15, 0]} s={[6, 30, 6]} color="#a8573e" />
          <mesh position={[0, 26, 3.05]}>
            <circleGeometry args={[2, 32]} />
            <meshStandardMaterial color="#f6f0de" emissive="#f6f0de" emissiveIntensity={0.6} />
          </mesh>
          <Box p={[0, 33, 0]} s={[7, 6, 7]} color={c} />
        </>
      );
    case "exchange":
      return (
        <>
          <Box p={[0, 9, 0]} s={[24, 18, 20]} color="#d8d2c4" />
          <Box p={[0, 13, 10.1]} s={[24, 0.76, 0.35]} color="#848c8d" />
          <Box p={[0, 13.46, 10.05]} s={[24.1, 0.12, 0.46]} color={c} />
          {[-9, -3, 3, 9].map((x) => (
            <mesh key={x} position={[x, 5, 11]} castShadow>
              <cylinderGeometry args={[0.7, 0.7, 10, 16]} />
              <Mat color="#efe9dc" />
            </mesh>
          ))}
        </>
      );
    case "lab":
      return (
        <>
          <Box p={[0, 3, 0]} s={[22, 6, 22]} color="#e3e6ea" />
          <mesh position={[0, 6, 0]} castShadow>
            <sphereGeometry args={[9, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <Mat color={c} glass />
          </mesh>
          {/* A robot arm on the roof */}
          <group position={[8, 6, 8]}>
            <Box p={[0, 1.5, 0]} s={[0.8, 3, 0.8]} color="#f2f2f2" />
            <group position={[0, 3, 0]} rotation-z={0.8}>
              <Box p={[0, 1.5, 0]} s={[0.6, 3, 0.6]} color={c} />
            </group>
          </group>
        </>
      );
    case "showroom":
      return (
        <>
          <Box p={[0, 5, 0]} s={[22, 10, 16]} color="#c2cad8" glass />
          {[-6, 0, 6].map((x) => (
            <Box key={x} p={[x, 10.26, 0]} s={[3.4, 0.52, 6.4]} color="#698393" glass />
          ))}
          <Box p={[0, 9.75, 8.08]} s={[22.24, 0.20, 0.25]} color={c} />
        </>
      );
    default:
      return (
        <>
          <Box p={[0, 6, 0]} s={[20, 12, 16]} color="#d9d3c7" />
          <Box p={[0, 13, 0]} s={[20.6, 2, 16.6]} color={c} />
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

function Site({ poi, plaza }: { poi: Poi; plaza: THREE.Material }) {
  const [x, , z] = poi.position;
  const beam = useRef<THREE.Mesh>(null);
  const [labelVisible, setLabelVisible] = useState(false);
  const reading = useGame((s) => s.openRef !== null);

  useFrame(() => {
    const d = Math.hypot(live.pos.x - x, live.pos.z - z);
    const show = d < 90;
    if (show !== labelVisible) setLabelVisible(show);
    // Beacons fade as you arrive, so they guide from afar without blinding up close.
    if (beam.current) (beam.current.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((d - 38) / 210, 0.015, 0.22);
  });

  return (
    <group position={[x, 0, z]}>
      {/* Plaza */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.12} material={plaza} receiveShadow>
        <planeGeometry args={[36, 36]} />
      </mesh>
      <RigidBody type="fixed" colliders="cuboid">
        <Building poi={poi} />
      </RigidBody>
      <LandmarkDetails poi={poi} />
      <mesh ref={beam} position-y={90}>
        <cylinderGeometry args={[1.4, 1.4, 180, 16, 1, true]} />
        <meshBasicMaterial color={poi.color} transparent opacity={0.3} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <Marker x={0} z={POI_DOOR_OFFSET} color={poi.color} />
      {labelVisible && !reading && (
        <Html position={[0, 4, POI_DOOR_OFFSET]} center zIndexRange={[5, 0]}>
          <div className="poi-label">{poi.title}</div>
        </Html>
      )}
    </group>
  );
}

export default function Pois() {
  const { sidewalk } = useStreetMaterials();
  return (
    <>
      {world.pois.map((p) => (
        <Site key={p.id} poi={p} plaza={sidewalk} />
      ))}
    </>
  );
}

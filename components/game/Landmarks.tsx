"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { atmos } from "./atmosphere";
import Beams, { type Beam } from "./Beams";
import { RobotArm } from "./Interior";
import { registerGlow } from "./Lighting";

/** The parts that give each landmark its skyline: drawn only, no colliders (Pois.tsx has those). */

const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z];

/** A box whose UVs run in metres, so a scanned surface keeps its real scale on any size of box. */
function metreBox(w: number, h: number, d: number, tile: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const span = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < 24; i++) {
    const [su, sv] = span[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile);
  }
  return g;
}

export function useScan(kind: string, tint: string) {
  const tex = useTexture(["albedo", "normal", "arm"].map((k) => `/textures/interior/${kind}_${k}.webp`));
  return useMemo(() => {
    const [map, normalMap, arm] = tex.map((src, i) => {
      const t = src.clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      return t;
    });
    return new THREE.MeshStandardMaterial({ color: tint, map, normalMap, roughnessMap: arm, roughness: 1 });
  }, [tex, tint]);
}

export function Slab({ p, s, material, tile = 3 }: { p: [number, number, number]; s: [number, number, number]; material: THREE.Material; tile?: number }) {
  const geo = useMemo(() => metreBox(s[0], s[1], s[2], tile), [s, tile]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <mesh position={p} geometry={geo} material={material} castShadow receiveShadow />;
}

/** A square lattice mast or jib between two points along one axis: four chords and zigzag bracing. */
function lattice(from: [number, number, number], to: [number, number, number], half: number, chord: number, brace: number): Beam[] {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const dir = b.clone().sub(a);
  const len = dir.length();
  dir.normalize();
  const u = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3().crossVectors(dir, u);
  const corner = (k: number, t: number) => {
    const [su, sv] = [[1, 1], [1, -1], [-1, -1], [-1, 1]][k % 4];
    const p = a.clone().addScaledVector(dir, t).addScaledVector(u, su * half).addScaledVector(v, sv * half);
    return V(p.x, p.y, p.z);
  };
  const out: Beam[] = [];
  for (let k = 0; k < 4; k++) out.push({ a: corner(k, 0), b: corner(k, len), t: chord });
  const n = Math.round(len / (half * 2));
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) {
      const flip = (i + k) % 2;
      out.push({ a: corner(k + flip, (i * len) / n), b: corner(k + 1 - flip, ((i + 1) * len) / n), t: brace });
    }
  }
  return out;
}

/** A building going up: concrete frame, scaffold on the street side, and a tower crane over it. */
export function ConstructionFrame() {
  const concrete = useScan("concrete", "#c9c4b9");
  const planks = useScan("wood", "#b79a70");
  const mats = useMemo(
    () => ({
      crane: new THREE.MeshStandardMaterial({ color: "#d99a1c", roughness: 0.5, metalness: 0.3 }),
      tube: new THREE.MeshStandardMaterial({ color: "#8d9298", roughness: 0.4, metalness: 0.8 }),
      rebar: new THREE.MeshStandardMaterial({ color: "#6b3d28", roughness: 0.9, metalness: 0.3 }),
      cab: new THREE.MeshStandardMaterial({ color: "#26303a", roughness: 0.15, metalness: 0.6 }),
      weight: new THREE.MeshStandardMaterial({ color: "#8b877e", roughness: 0.95 }),
    }),
    [],
  );
  const { crane, tubes, rebar } = useMemo(() => {
    const crane = [
      ...lattice([12, 0, -6], [12, 35, -6], 0.75, 0.16, 0.08),
      ...lattice([15, 36, -6], [-14, 36, -6], 0.55, 0.12, 0.06),
      ...lattice([15, 36, -6], [21, 36, -6], 0.55, 0.12, 0.06),
      ...lattice([12, 36.5, -6], [12, 41, -6], 0.4, 0.12, 0.06),
      { a: V(12, 41, -6), b: V(-8, 36.6, -6), t: 0.07 },
      { a: V(12, 41, -6), b: V(20, 36.6, -6), t: 0.07 },
    ];
    const tubes: Beam[] = [];
    for (let x = -8; x <= 8; x += 2) for (const z of [6.9, 8]) tubes.push({ a: V(x, 5, z), b: V(x, 21, z), t: 0.06 });
    for (let y = 7; y <= 21; y += 2) for (const z of [6.9, 8]) tubes.push({ a: V(-8, y, z), b: V(8, y, z), t: 0.06 });
    for (let y = 5; y < 21; y += 4) for (let x = -8; x < 8; x += 8) tubes.push({ a: V(x, y, 8), b: V(x + 4, y + 4, 8), t: 0.05 });
    // Starter bars left standing out of the top of every column.
    const rebar: Beam[] = [];
    for (const x of [-8, 0, 8]) for (const z of [-6, 6]) for (const dx of [-0.25, 0.25]) for (const dz of [-0.25, 0.25]) rebar.push({ a: V(x + dx, 20.2, z + dz), b: V(x + dx, 21.6, z + dz), t: 0.04 });
    // The crane's hook line, hanging over the slab.
    rebar.push({ a: V(-4, 35.5, -6), b: V(-4, 26, -6), t: 0.05 });
    return { crane, tubes, rebar };
  }, []);
  return (
    <>
      {[-8, 0, 8].flatMap((x) => [-6, 6].map((z) => <Slab key={`${x}${z}`} p={[x, 10, z]} s={[0.8, 20, 0.8]} material={concrete} />))}
      {[5, 10, 15, 20].map((y) => (
        <Slab key={y} p={[0, y, 0]} s={[17, 0.5, 13]} material={concrete} />
      ))}
      {[9, 13, 17].map((y) => (
        <Slab key={y} p={[0, y + 0.05, 7.45]} s={[16, 0.06, 1]} material={planks} tile={2} />
      ))}
      <Beams list={crane} material={mats.crane} />
      <Beams list={tubes} material={mats.tube} round />
      <Beams list={rebar} material={mats.rebar} round />
      <mesh position={[13.6, 34.6, -5]} material={mats.cab} castShadow>
        <boxGeometry args={[1.3, 1.8, 1.4]} />
      </mesh>
      <mesh position={[19.6, 34.7, -6]} material={mats.weight} castShadow>
        <boxGeometry args={[2.2, 2.2, 1.3]} />
      </mesh>
      {/* A load of planks on the hook. */}
      <Slab p={[-4, 25.8, -6]} s={[3.6, 0.5, 1]} material={planks} tile={2} />
    </>
  );
}

/** The lab's roof: a geodesic glass dome, and an arm the size of the building at work beside it. */
export function LabRoof({ color }: { color: string }) {
  const { shell, struts } = useMemo(() => {
    const R = 8.4;
    const ico = new THREE.IcosahedronGeometry(R, 3).toNonIndexed();
    const p = ico.attributes.position as THREE.BufferAttribute;
    const keep: number[] = [];
    const seen = new Set<string>();
    const struts: Beam[] = [];
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < p.count; i += 3) {
      v.forEach((c, k) => c.fromBufferAttribute(p, i + k));
      if (Math.max(v[0].y, v[1].y, v[2].y) < 0.05) continue;
      v.forEach((c) => (c.y = Math.max(0, c.y)));
      v.forEach((c) => keep.push(c.x, c.y, c.z));
      for (let k = 0; k < 3; k++) {
        const a = v[k];
        const b = v[(k + 1) % 3];
        const key = [a, b].map((c) => c.toArray().map((n) => n.toFixed(1)).join()).sort().join("|");
        if (seen.has(key) || a.distanceTo(b) < 0.1) continue;
        seen.add(key);
        struts.push({ a: V(a.x, a.y, a.z), b: V(b.x, b.y, b.z), t: 0.11 });
      }
    }
    const shell = new THREE.BufferGeometry();
    shell.setAttribute("position", new THREE.Float32BufferAttribute(keep, 3));
    shell.computeVertexNormals();
    return { shell, struts };
  }, []);
  const mats = useMemo(() => {
    const glass = new THREE.MeshStandardMaterial({ color: "#5d7482", metalness: 0.85, roughness: 0.08, envMapIntensity: 1.6, emissive: "#ffcf95", emissiveIntensity: 0.25 });
    registerGlow(glass, 0.25);
    const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.5 });
    registerGlow(accent, 0.9);
    return { glass, accent, steel: new THREE.MeshStandardMaterial({ color: "#d9dcdf", metalness: 0.5, roughness: 0.4 }), kerb: new THREE.MeshStandardMaterial({ color: "#8c8f92", roughness: 0.9 }) };
  }, [color]);
  return (
    <>
      <group position={[-1.6, 6, -1.6]}>
        <mesh geometry={shell} material={mats.glass} castShadow receiveShadow />
        <Beams list={struts} material={mats.steel} />
        <mesh position-y={0.2} rotation-x={Math.PI / 2} material={mats.accent}>
          <torusGeometry args={[8.55, 0.1, 8, 64]} />
        </mesh>
        <mesh position-y={0.1} material={mats.kerb}>
          <cylinderGeometry args={[8.8, 8.8, 0.3, 48]} />
        </mesh>
      </group>
      <RobotArm color={color} x={7.6} y={6} z={7.6} size={6.5} />
    </>
  );
}

/** The campus clock tower's stonework, pitched roof and a clock that keeps the game's time. */
export function ClockTower() {
  const hour = useRef<THREE.Group>(null);
  const minute = useRef<THREE.Group>(null);
  const mats = useMemo(() => {
    const face = new THREE.MeshStandardMaterial({ color: "#efe9d8", emissive: "#ffe9bd", emissiveIntensity: 0.5, roughness: 0.6 });
    registerGlow(face, 0.8);
    return {
      face,
      stone: new THREE.MeshStandardMaterial({ color: "#c9bfab", roughness: 0.9 }),
      copper: new THREE.MeshStandardMaterial({ color: "#5c8576", roughness: 0.7, metalness: 0.25, flatShading: true }),
      dark: new THREE.MeshStandardMaterial({ color: "#1d1c1a", roughness: 0.5, metalness: 0.4 }),
    };
  }, []);
  useFrame(() => {
    const h = atmos.hour;
    if (hour.current) hour.current.rotation.z = -(h / 12) * Math.PI * 2;
    if (minute.current) minute.current.rotation.z = -(h % 1) * Math.PI * 2;
  });
  return (
    <>
      {([[14.2, 32.8, 18.8, 0.5], [22, 6.6, 6.6, 0.4], [30.3, 7.2, 7.2, 0.7], [31, 6.6, 6.6, 0.7]] as const).map(([y, w, d, h]) => (
        <mesh key={y} position={[0, y, 0]} material={mats.stone} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
        </mesh>
      ))}
      <mesh position={[0, 34.4, 0]} rotation-y={Math.PI / 4} material={mats.copper} castShadow>
        <coneGeometry args={[4.9, 6.2, 4]} />
      </mesh>
      <mesh position={[0, 38.4, 0]} material={mats.dark}>
        <cylinderGeometry args={[0.05, 0.08, 2.4, 8]} />
      </mesh>
      <group position={[0, 26.4, 3.06]}>
        <mesh material={mats.stone} position-z={0.02} castShadow>
          <torusGeometry args={[2, 0.18, 10, 48]} />
        </mesh>
        <mesh material={mats.face}>
          <circleGeometry args={[2, 48]} />
        </mesh>
        {Array.from({ length: 12 }).map((_, i) => (
          <group key={i} rotation-z={(i * Math.PI) / 6}>
            <mesh position={[0, 1.68, 0.02]} material={mats.dark}>
              <planeGeometry args={[i % 3 ? 0.07 : 0.14, 0.34]} />
            </mesh>
          </group>
        ))}
        <group ref={hour}>
          <mesh position={[0, 0.5, 0.05]} material={mats.dark}>
            <boxGeometry args={[0.15, 1.1, 0.02]} />
          </mesh>
        </group>
        <group ref={minute}>
          <mesh position={[0, 0.75, 0.08]} material={mats.dark}>
            <boxGeometry args={[0.09, 1.65, 0.02]} />
          </mesh>
        </group>
      </group>
    </>
  );
}

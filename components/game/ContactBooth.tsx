"use client";
import { useMemo, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGLTF, Html } from "@react-three/drei";
import { Lamp } from "./Lamps";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useGame } from "@/lib/store";
import Marker from "./Marker";
import { CONTACT, CONTACT_BOOTH, live } from "./shared";
import { registerLamp } from "./Lighting";

const W = 1.15; // inner width and depth
const H = 2.35;
const POST = 0.07;

/**
 * The contact site: a glass street phone booth by the house with a scanned payphone inside.
 * Stepping into it opens GitHub and LinkedIn.
 */
export default function ContactBooth() {
  const [bx, , bz] = CONTACT_BOOTH;
  const reading = useGame((s) => s.openRef !== null);
  const [near, setNear] = useState(true);
  useFrame(() => {
    const n = Math.hypot(live.pos.x - bx, live.pos.z - bz) < 40;
    if (n !== near) setNear(n);
  });
  const { scene } = useGLTF("/models/street.glb");
  const phone = useMemo(() => {
    const node = scene.getObjectByName("Payphone");
    if (!node) return null;
    const c = node.clone(true);
    c.position.set(0, 0, 0);
    c.rotation.set(0, 0, 0);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    return c;
  }, [scene]);

  const mats = useMemo(() => {
    const steel = new THREE.MeshStandardMaterial({ color: "#2b3036", metalness: 0.8, roughness: 0.38 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: "#b9d4dc", metalness: 0, roughness: 0.06, transmission: 0, transparent: true, opacity: 0.22, depthWrite: false,
    });
    const sign = new THREE.MeshStandardMaterial({ color: "#10161c", emissive: "#7fd3ff", emissiveIntensity: 1 });
    sign.toneMapped = false;
    registerLamp(sign, 2.2);
    const floor = new THREE.MeshStandardMaterial({ color: "#5d6166", roughness: 0.9 });
    return { steel, glass, sign, floor };
  }, []);

  const h = W / 2;
  const posts: [number, number][] = [[-h, -h], [h, -h], [-h, h], [h, h]];
  return (
    <group position={[bx, 0, bz]}>
      <RigidBody type="fixed" colliders={false}>
        {/* Back and sides; the front (+z) is open. */}
        <CuboidCollider args={[h + POST, H / 2, 0.04]} position={[0, H / 2, -h]} />
        <CuboidCollider args={[0.04, H / 2, h]} position={[-h, H / 2, 0]} />
        <CuboidCollider args={[0.04, H / 2, h]} position={[h, H / 2, 0]} />
      </RigidBody>
      <mesh position={[0, 0.13, 0]} receiveShadow material={mats.floor}>
        <boxGeometry args={[W + 0.2, 0.06, W + 0.2]} />
      </mesh>
      {posts.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, H / 2 + 0.1, z]} castShadow material={mats.steel}>
          <boxGeometry args={[POST, H, POST]} />
        </mesh>
      ))}
      {/* Roof with a lit band */}
      <mesh position={[0, H + 0.16, 0]} castShadow material={mats.steel}>
        <boxGeometry args={[W + 0.22, 0.14, W + 0.22]} />
      </mesh>
      <mesh position={[0, H + 0.02, h + 0.06]} material={mats.sign}>
        <boxGeometry args={[W, 0.16, 0.02]} />
      </mesh>
      {/* Glass: back and both sides, with a steel kick plate */}
      <mesh position={[0, H / 2 + 0.25, -h]} material={mats.glass}>
        <boxGeometry args={[W, H - 0.4, 0.015]} />
      </mesh>
      {[-h, h].map((x) => (
        <group key={x}>
          <mesh position={[x, H / 2 + 0.25, 0]} material={mats.glass}>
            <boxGeometry args={[0.015, H - 0.4, W]} />
          </mesh>
          <mesh position={[x, 0.33, 0]} castShadow material={mats.steel}>
            <boxGeometry args={[0.03, 0.42, W]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.33, -h]} castShadow material={mats.steel}>
        <boxGeometry args={[W, 0.42, 0.03]} />
      </mesh>
      {phone && <primitive object={phone} position={[0, 1.05, -h + 0.03]} scale={1.15} />}
      <Lamp position={[0, H - 0.15, 0]} intensity={1.6} distance={4} color="#d8f0ff" />
      <Marker x={0} z={CONTACT.z - bz} color="#7fd3ff" small />
      {near && !reading && (
        <Html position={[0, H + 0.8, 0]} center zIndexRange={[5, 0]}>
          <div className="poi-label">Contact</div>
        </Html>
      )}
    </group>
  );
}

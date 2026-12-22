"use client";
import * as THREE from "three";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { world } from "@/lib/content";
import InteractiveDoor from "./InteractiveDoor";

const concrete = new THREE.MeshStandardMaterial({ color: "#8a8577", roughness: 0.84 });
const metal = new THREE.MeshStandardMaterial({ color: "#384443", metalness: 0.35, roughness: 0.67 });
const lamp = new THREE.MeshStandardMaterial({ color: "#e9d6ac", emissive: "#e9d6ac", emissiveIntensity: 0.65 });
const campus = world.pois.find((poi) => poi.id === "uw");

export default function CampusPassage() {
  if (!campus) return null;
  const [x, , z] = campus.position;
  const gateX = x + 17.65;
  return (
    <>
      <group position={[x, 0, z]}>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[0.12, 1.45, 6.1]} position={[19.23, 1.45, 0]} />
          <CuboidCollider args={[1.65, 0.14, 6.1]} position={[17.65, 2.79, 0]} />
        </RigidBody>
        <mesh position={[19.23, 1.45, 0]} material={concrete} castShadow receiveShadow>
          <boxGeometry args={[0.24, 2.9, 12.2]} />
        </mesh>
        <mesh position={[17.65, 2.79, 0]} material={concrete} castShadow receiveShadow>
          <boxGeometry args={[3.3, 0.28, 12.2]} />
        </mesh>
        <mesh position={[17.65, 0.128, 0]} rotation-x={-Math.PI / 2} material={concrete} receiveShadow>
          <planeGeometry args={[3.07, 12.2]} />
        </mesh>
        <mesh position={[17.65, 2.68, 6.13]} material={metal}>
          <boxGeometry args={[3.2, 0.15, 0.21]} />
        </mesh>
        {[-3.2, 0, 3.2].map((at) => (
          <mesh key={at} position={[17.65, 2.62, at]} material={lamp}>
            <boxGeometry args={[0.28, 0.07, 0.96]} />
          </mesh>
        ))}
      </group>
      <InteractiveDoor id="campus-passage" label="the campus passage" x={gateX} z={z + 5.95} base={0.13} width={2.99} gate />
    </>
  );
}

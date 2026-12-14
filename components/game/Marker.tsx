"use client";
import { useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

/** Pulsing ground ring that says "stand here and press E". */
export default function Marker({ x, z, y = 0.2, color, small = false }: { x: number; z: number; y?: number; color: string; small?: boolean }) {
  const ring = useRef<THREE.Mesh>(null);
  const r = small ? 0.8 : 1.6;
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 3) * 0.08;
    ring.current.scale.set(s, s, 1);
  });
  return (
    <group position={[x, y, z]}>
      <mesh ref={ring} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[r * 0.75, r, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.85} toneMapped={false} />
      </mesh>
      <mesh position-y={0.9}>
        <cylinderGeometry args={[r * 0.7, r * 0.7, 1.8, 32, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

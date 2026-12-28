"use client";
import { useMemo } from "react";
import * as THREE from "three";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import type { Poi } from "@/lib/content";
import Door from "./Door";
import { Slab, useScan } from "./Landmarks";
import { registerGlow } from "./Lighting";
import { shellOf } from "./sites";

const metal = new THREE.MeshStandardMaterial({ color: "#384443", metalness: 0.35, roughness: 0.67 });
const lamp = new THREE.MeshStandardMaterial({ color: "#e9d6ac", emissive: "#e9d6ac", emissiveIntensity: 0.65 });
registerGlow(lamp, 1.6);

const WIDE = 3.1;
const LONG = 12.2;
const HIGH = 2.65; // under the roof

/** A covered walk down the campus hall's right-hand side, with a gate at the street end that opens with E. */
export default function CampusPassage({ poi }: { poi: Poi }) {
  const scan = useScan("concrete", "#ffffff");
  // The scan is a dark concrete; out here it has to sit next to the hall's pale stone trim.
  const concrete = useMemo(() => {
    const m = scan.clone();
    m.color.setRGB(3.6, 3.4, 3.0, THREE.LinearSRGBColorSpace);
    return m;
  }, [scan]);
  const [px, , pz] = poi.position;
  const hall = shellOf(poi).w / 2;
  const mid = hall + 0.1 + WIDE / 2;
  const wall = hall + 0.1 + WIDE + 0.12;
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[0.12, HIGH / 2, LONG / 2]} position={[wall, HIGH / 2, 0]} />
        <CuboidCollider args={[WIDE / 2 + 0.2, 0.14, LONG / 2]} position={[mid, HIGH + 0.14, 0]} />
      </RigidBody>
      <Slab p={[wall, HIGH / 2, 0]} s={[0.24, HIGH, LONG]} material={concrete} />
      <Slab p={[mid, HIGH + 0.14, 0]} s={[WIDE + 0.4, 0.28, LONG]} material={concrete} />
      <Slab p={[mid, 0.08, 0]} s={[WIDE, 0.1, LONG]} material={concrete} />
      <mesh position={[mid, HIGH - 0.06, LONG / 2 + 0.03]} material={metal}>
        <boxGeometry args={[WIDE + 0.1, 0.15, 0.21]} />
      </mesh>
      {[-3.2, 0, 3.2].map((z) => (
        <mesh key={z} position={[mid, HIGH - 0.04, z]} material={lamp}>
          <boxGeometry args={[0.28, 0.07, 0.96]} />
        </mesh>
      ))}
      <Door
        id="door:campus-passage"
        world={[px + mid, pz + LONG / 2 - 0.15]}
        position={[mid, 0.13, LONG / 2 - 0.15]}
        width={WIDE - 0.08}
        height={HIGH - 0.16}
        kind="swing"
        auto={false}
        look="metal"
        label="the campus passage"
      />
    </>
  );
}

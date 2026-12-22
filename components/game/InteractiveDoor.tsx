"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useGame } from "@/lib/store";
import { registerInteraction } from "./shared";

const upright = { x: 0, y: 0, z: 0, w: 1 };
const thickness = 0.12;
const oak = new THREE.MeshStandardMaterial({ color: "#4d372b", roughness: 0.48 });
const paintedMetal = new THREE.MeshStandardMaterial({ color: "#364645", roughness: 0.56, metalness: 0.26 });
const brass = new THREE.MeshStandardMaterial({ color: "#a18a58", roughness: 0.33, metalness: 0.58 });
const panel = new THREE.MeshStandardMaterial({ color: "#505a58", roughness: 0.73, metalness: 0.18 });
const glass = new THREE.MeshStandardMaterial({ color: "#526369", roughness: 0.21, metalness: 0.2 });

type Props = { id: string; label: string; x: number; z: number; base: number; width: number; gate?: boolean };

export default function InteractiveDoor({ id, label, x, z, base, width, gate = false }: Props) {
  const [open, setOpen] = useState(false);
  const body = useRef<RapierRigidBody>(null);
  const angle = useRef(0);
  const { rapier, world } = useRapier();
  const height = gate ? 2.48 : 2.65;
  const sweep = useMemo(() => new rapier.Cuboid(width / 2 - 0.09, 0.72, width / 2 - 0.08), [rapier, width]);

  useEffect(() => registerInteraction({
    kind: "door", id, x, z: open ? z - 0.25 : z,
    prompt: `${open ? "Close" : "Open"} ${label}`,
    toggle: () => {
      if (open && world.intersectionWithShape(
        { x, y: base + 1, z: z - width / 2 + 0.04 }, upright, sweep,
        rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, body.current ?? undefined,
      )) {
        useGame.getState().setInteractionNotice("Step clear of the doorway to close it.");
        return;
      }
      setOpen(!open);
    },
  }), [open, id, label, x, z, base, width, sweep, world, rapier]);

  useFrame((_, dt) => {
    const target = open ? Math.PI / 2 : 0;
    if (Math.abs(target - angle.current) < 0.001) return;
    const next = THREE.MathUtils.damp(angle.current, target, 12, Math.min(dt, 0.05));
    angle.current = Math.abs(target - next) < 0.001 ? target : next;
    body.current?.setNextKinematicRotation({
      x: 0, y: Math.sin(angle.current / 2), z: 0, w: Math.cos(angle.current / 2),
    });
  });

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[x - width / 2, base, z]}>
      <CuboidCollider args={[width / 2, height / 2, thickness / 2]} position={[width / 2, height / 2, 0]} />
      <group position-x={width / 2}>
        <mesh position-y={height / 2} material={gate ? paintedMetal : oak} castShadow receiveShadow>
          <boxGeometry args={[width - 0.026, height, thickness]} />
        </mesh>
        <mesh position={[0, gate ? 1.57 : 1.81, 0.066]} material={gate ? panel : glass}>
          <boxGeometry args={[width - 0.36, gate ? 1.32 : 0.86, 0.028]} />
        </mesh>
        <mesh position={[width / 2 - 0.21, 1.06, 0]} material={brass}>
          <boxGeometry args={[0.16, 0.065, 0.25]} />
        </mesh>
      </group>
    </RigidBody>
  );
}

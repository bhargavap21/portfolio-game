"use client";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { budget, live } from "./shared";

/**
 * Every lamp in the world shares a few real lights. A shader works out every point light in the scene for every
 * pixel, near or far, so thirty lamps cost thirty lamps even on a street where one is lit. Here a lamp is only a
 * description; the nearest ones that are on borrow a real light. The count never changes, so nothing recompiles
 * at dusk or on the way through a door. Use `<Lamp>` where you would write `<pointLight>`.
 */
export type LampSpec = { pos: THREE.Vector3; color: THREE.Color; intensity: number; distance: number; decay: number; on: boolean };
const lamps = new Set<LampSpec>();

export function addLamp(l: LampSpec) {
  lamps.add(l);
  return () => void lamps.delete(l);
}
export const newLamp = (color: string, distance: number, decay = 2): LampSpec => ({ pos: new THREE.Vector3(), color: new THREE.Color(color), intensity: 0, distance, decay, on: true });

type Props = { position: [number, number, number]; color?: string; intensity: number; distance: number; decay?: number; children?: ReactNode };

/** A lamp that stays where it is put, inside whatever group holds it. */
export function Lamp({ position, color = "#ffffff", intensity, distance, decay = 2 }: Props) {
  const at = useRef<THREE.Group>(null);
  useEffect(() => {
    const l = newLamp(color, distance, decay);
    l.intensity = intensity;
    at.current!.updateWorldMatrix(true, false);
    l.pos.setFromMatrixPosition(at.current!.matrixWorld);
    return addLamp(l);
  }, [color, intensity, distance, decay]);
  return <group ref={at} position={position} />;
}

/** The real lights. Mounted once, before anything that loads, so their number is settled when shaders are built. */
export default function LampPool() {
  const n = budget.pointLights;
  const lights = useMemo(() => Array.from({ length: n }, () => new THREE.PointLight("#ffffff", 0, 1, 2)), [n]);
  const order = useRef<{ l: LampSpec; k: number }[]>([]);
  useFrame(() => {
    const o = order.current;
    o.length = 0;
    for (const l of lamps) if (l.on && l.intensity > 0.001) o.push({ l, k: l.pos.distanceTo(live.pos) - l.distance });
    o.sort((a, b) => a.k - b.k);
    lights.forEach((p, i) => {
      const s = o[i]?.l;
      p.intensity = s ? s.intensity : 0;
      if (!s) return;
      p.position.copy(s.pos);
      p.color.copy(s.color);
      p.distance = s.distance;
      p.decay = s.decay;
    });
  });
  return (
    <>
      {lights.map((p, i) => (
        <primitive key={i} object={p} />
      ))}
    </>
  );
}

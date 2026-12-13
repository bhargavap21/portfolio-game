"use client";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { mulberry32 } from "@/lib/rng";
import { CHUNK, live } from "./shared";
import { CAR_IDS, SPECS, TAXI, type CarSpec } from "./vehicles";

const SPAN = 8 * CHUNK; // cars loop over the central 8x8 blocks
const COLORS = ["#d64545", "#2f6fd6", "#f2c94c", "#eeeeee", "#222222", "#27ae60", "#f2994a", "#7b61ff"];

type Car = { axis: "x" | "z"; road: number; dir: 1 | -1; speed: number; phase: number; color: string; spec: string };

/** One of the city's cars from cars.glb, with its own paint colour; returns the wheels so they can roll. */
function useTrafficCar(spec: CarSpec, color: string) {
  const { scene } = useGLTF(spec.file);
  return useMemo(() => {
    const c = scene.getObjectByName(spec.node)!.clone(true);
    c.position.set(0, 0, 0);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      if ((m.material as THREE.Material).name?.includes(spec.paint)) m.material = paint;
    });
    const wheels = spec.wheelNodes.map((n) => c.getObjectByName(n)).filter((w): w is THREE.Object3D => !!w);
    return { root: c, wheels };
  }, [scene, spec, color]);
}

function MovingCar({ car }: { car: Car }) {
  const body = useRef<RapierRigidBody>(null);
  const s = useRef(car.phase);
  const v = useRef(car.speed);
  const last = useRef(live.t);
  const spec = SPECS[car.spec];
  const model = useTrafficCar(spec, car.color);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    const dt = Math.min(0.1, Math.max(0, live.t - last.current));
    last.current = live.t;
    const along = ((((s.current % SPAN) + SPAN) % SPAN) - SPAN / 2) * car.dir;
    const lane = car.road - 2.5 * car.dir; // drive on the right
    const x = car.axis === "z" ? lane : along;
    const z = car.axis === "z" ? along : car.road + 2.5 * car.dir;
    // Brake for whoever is ahead in the lane: the player on foot, or the car they drive.
    const fx = car.axis === "x" ? car.dir : 0;
    const fz = car.axis === "z" ? car.dir : 0;
    const dx = live.pos.x - x;
    const dz = live.pos.z - z;
    const ahead = dx * fx + dz * fz;
    const side = Math.abs(dx * fz - dz * fx);
    const blocked = ahead > 0 && ahead < 11 && side < 2.4;
    const want = blocked ? 0 : car.speed;
    v.current += (want - v.current) * Math.min(1, dt * (blocked ? 4 : 1.2));
    s.current += v.current * dt;
    for (const w of model.wheels) w.rotation.x = s.current / spec.radius;
    if (car.axis === "z") {
      b.setNextKinematicTranslation({ x, y: 0, z });
      b.setNextKinematicRotation({ x: 0, y: car.dir > 0 ? 0 : 1, z: 0, w: car.dir > 0 ? 1 : 0 });
    } else {
      // Heading along +x is a quarter turn about y.
      const h = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      b.setNextKinematicTranslation({ x, y: 0, z });
      b.setNextKinematicRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });
    }
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false}>
      <CuboidCollider args={[spec.half[0], spec.boxY, spec.half[2]]} position={[0, spec.boxY, 0]} />
      <primitive object={model.root} />
    </RigidBody>
  );
}

export default function Traffic({ count = 18 }: { count?: number }) {
  const cars = useMemo(() => {
    const r = mulberry32(99);
    return Array.from({ length: count }, (): Car => ({
      axis: r() < 0.5 ? "x" : "z",
      road: (Math.floor(r() * 8) - 4 + 0.5) * CHUNK,
      dir: r() < 0.5 ? 1 : -1,
      speed: 9 + r() * 7,
      phase: r() * SPAN,
      color: COLORS[Math.floor(r() * COLORS.length)],
      spec: CAR_IDS[Math.floor(r() * CAR_IDS.length)],
    })).map((c) => (c.spec === "canyon" ? { ...c, color: TAXI } : c));
  }, [count]);
  return (
    <>
      {cars.map((c, i) => (
        <MovingCar key={i} car={c} />
      ))}
    </>
  );
}

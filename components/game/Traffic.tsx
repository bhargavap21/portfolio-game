"use client";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { mulberry32 } from "@/lib/rng";
import { CHUNK, live } from "./shared";

const SPAN = 8 * CHUNK; // cars loop over the central 8x8 blocks
const COLORS = ["#d64545", "#2f6fd6", "#f2c94c", "#eeeeee", "#222222", "#27ae60", "#f2994a", "#7b61ff"];

type Car = { axis: "x" | "z"; road: number; dir: 1 | -1; speed: number; phase: number; color: string };

/** The car from blender/props.py, with its own paint colour. */
function CarBody({ color }: { color: string }) {
  const { scene } = useGLTF("/models/props.glb");
  const car = useMemo(() => {
    const src = scene.getObjectByName("Car")!;
    const c = src.clone(true);
    c.position.set(0, 0, 0);
    const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.25 });
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      if (o.name.startsWith("CarPaint")) m.material = paint;
      if (o.name.startsWith("Headlight") || o.name.startsWith("Taillight")) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.toneMapped = false;
        m.material = mat;
        m.castShadow = false;
      }
    });
    return c;
  }, [scene, color]);
  return <primitive object={car} />;
}

function MovingCar({ car }: { car: Car }) {
  const body = useRef<RapierRigidBody>(null);
  const s = useRef(car.phase);
  const v = useRef(car.speed);
  const last = useRef(live.t);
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
      <CuboidCollider args={[0.95, 0.75, 2.1]} position={[0, 0.75, 0]} />
      <CarBody color={car.color} />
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
    }));
  }, [count]);
  return (
    <>
      {cars.map((c, i) => (
        <MovingCar key={i} car={c} />
      ))}
    </>
  );
}

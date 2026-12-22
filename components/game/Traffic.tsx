"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF, useKeyboardControls } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { mulberry32 } from "@/lib/rng";
import { useGame, type Vehicle } from "@/lib/store";
import { world } from "@/lib/content";
import { CHUNK, HOME_PARKING, live, registerInteraction } from "./shared";
import { driveVehicle } from "./drivePhysics";

const SPAN = 8 * CHUNK; // cars loop over the central 8x8 blocks
const COLORS = ["#903f36", "#27466a", "#8e7b47", "#e1ded6", "#29292b", "#4e5b53", "#a17f69", "#625972"];

type Car = { axis: "x" | "z"; road: number; dir: 1 | -1; speed: number; phase: number; color: string };

/** The car from blender/props.py, with its own paint colour. */
function CarBody({ color }: { color: string }) {
  const { scene } = useGLTF("/models/props.glb");
  const car = useMemo(() => {
    const src = scene.getObjectByName("Car")!;
    const c = src.clone(true);
    c.position.set(0, 0, 0);
    const paint = new THREE.MeshPhysicalMaterial({
      color, metalness: 0.5, roughness: 0.28, clearcoat: 0.82, clearcoatRoughness: 0.24,
    });
    const glass = new THREE.MeshStandardMaterial({ color: "#26343d", metalness: 0.18, roughness: 0.18 });
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      if (o.name === "CarPaint") m.material = paint;
      if (o.name === "CarGlass") m.material = glass;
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
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    const s = (((live.t * car.speed + car.phase) % SPAN) + SPAN) % SPAN - SPAN / 2;
    const along = s * car.dir;
    const lane = car.road - 2.5 * car.dir; // drive on the right
    if (car.axis === "z") {
      b.setNextKinematicTranslation({ x: lane, y: 0, z: along });
      b.setNextKinematicRotation({ x: 0, y: car.dir > 0 ? 0 : 1, z: 0, w: car.dir > 0 ? 1 : 0 });
    } else {
      // Heading along +x is a quarter turn about y.
      const h = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      b.setNextKinematicTranslation({ x: along, y: 0, z: car.road + 2.5 * car.dir });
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

const campus = world.pois.find((poi) => poi.id === "uw");
const parkedCars = [
  { id: "home-car", ...HOME_PARKING, color: "#384e62" },
  ...(campus ? [{ id: "campus-car", x: campus.position[0] - 11, z: campus.position[2] + 17, color: "#834b3b" }] : []),
];

function ParkedCar({ parking }: { parking: (typeof parkedCars)[number] }) {
  const body = useRef<RapierRigidBody>(null);
  const [, keys] = useKeyboardControls();
  const { rapier, world: physics } = useRapier();
  const bounds = useMemo(() => new rapier.Cuboid(0.93, 0.64, 2.065), [rapier]);
  const vehicle = useMemo<Vehicle>(() => ({
    kind: "car", id: parking.id, x: parking.x, z: parking.z, speed: 0, yaw: 0,
  }), [parking]);

  useEffect(() => registerInteraction(vehicle), [vehicle]);

  useFrame((_, delta) => {
    const b = body.current;
    const { activity, overlay, openRef } = useGame.getState();
    if (!b || activity !== vehicle || overlay || openRef) return;
    driveVehicle(vehicle, keys(), delta, physics, bounds, b, rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  });

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[parking.x, 0.01, parking.z]}>
      <CuboidCollider args={[0.95, 0.69, 2.1]} position={[0, 0.75, 0]} />
      <CarBody color={parking.color} />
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
      {parkedCars.map((parking) => <ParkedCar key={parking.id} parking={parking} />)}
      {cars.map((c, i) => (
        <MovingCar key={i} car={c} />
      ))}
    </>
  );
}

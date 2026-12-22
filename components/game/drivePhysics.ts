import * as THREE from "three";
import type { useRapier, RapierRigidBody } from "@react-three/rapier";
import type { Vehicle } from "@/lib/store";

type Rapier = ReturnType<typeof useRapier>;
type DriveInputs = Partial<Record<"forward" | "back" | "left" | "right" | "turnLeft" | "turnRight" | "jump", boolean>>;

/** Arcade car motion with a hull sweep for translation and an overlap check for steering. */
export function driveVehicle(
  vehicle: Vehicle,
  input: DriveInputs,
  delta: number,
  physics: Rapier["world"],
  bounds: InstanceType<Rapier["rapier"]["Cuboid"]>,
  b: RapierRigidBody,
  flags: number,
) {
  const dt = Math.min(delta, 0.05);
  const throttle = Number(Boolean(input.forward)) - Number(Boolean(input.back));
  const turn = Number(Boolean(input.left || input.turnLeft)) - Number(Boolean(input.right || input.turnRight));
  const target = input.jump ? 0 : throttle > 0 ? 15 : throttle < 0 ? -5.5 : 0;
  vehicle.speed = THREE.MathUtils.damp(vehicle.speed, target, input.jump ? 12 : throttle ? 2.35 : 1.7, dt);
  if (Math.abs(vehicle.speed) < 0.035) {
    vehicle.speed = 0;
    return;
  }

  const yaw = vehicle.yaw + turn * THREE.MathUtils.clamp(vehicle.speed / 3.3, -1, 1) * 1.28 * dt;
  const dx = Math.sin(yaw) * vehicle.speed * dt;
  const dz = Math.cos(yaw) * vehicle.speed * dt;
  const rotation = (heading: number) => ({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) });

  const hit = physics.castShape(
    { x: vehicle.x, y: 0.75, z: vehicle.z }, rotation(vehicle.yaw), { x: dx, y: 0, z: dz },
    bounds, 0.035, 1, true, flags, undefined, undefined, b,
  );
  const progress = hit ? Math.max(0, hit.time_of_impact - 0.02) : 1;
  const x = vehicle.x + dx * progress;
  const z = vehicle.z + dz * progress;
  if (hit) vehicle.speed = 0;
  const nextRotation = rotation(yaw);
  const blocked = physics.intersectionWithShape({ x, y: 0.75, z }, nextRotation, bounds, flags, undefined, undefined, b);
  if (blocked) {
    vehicle.speed = 0;
    return;
  }
  vehicle.x = x;
  vehicle.z = z;
  vehicle.yaw = yaw;
  b.setNextKinematicTranslation({ x, y: 0.01, z });
  b.setNextKinematicRotation(nextRotation);
}

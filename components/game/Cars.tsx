"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import type { DynamicRayCastVehicleController } from "@dimforge/rapier3d-compat";
import { useGame } from "@/lib/store";
import { MOBILE, heldCamera, live, standing, threats } from "./shared";
import { BIKES, CAR_IDS, PARKED, SPECS, carKeys, carTouch, currentSpec, drive, parkY, type CarSpec, type ParkedCar } from "./vehicles";
import { WATER, floorY, groundY } from "./layout";
import { aimLamp } from "./vehicles";
import { Bike } from "./Bikes";
import { registerLamp } from "./Lighting";
import { vehicleNode } from "./rideModel";
import { engineSound } from "./engineSound";

const GRAVITY = 20; // the world's gravity, m/s²
const REST = 0.32; // suspension rest length
const ACTIVE_RANGE = 90; // cars further than this from the player don't simulate
const SHOW_RANGE = MOBILE ? 110 : 190; // or draw, further than this

/** The car's model with its own paint; wheels found by name so they can spin and steer. */
function useCarModel(spec: CarSpec, color: string) {
  const { scene } = useGLTF(spec.file);
  return useMemo(() => {
    const src = vehicleNode(scene, spec.node);
    const root = src.clone(true);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const head: THREE.MeshStandardMaterial[] = [];
    const tail: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const name = o.name + " " + ((m.material as THREE.Material).name ?? "");
      if (name.includes(spec.paint)) m.material = paint;
      if (/Headlight|head_?light/i.test(name)) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.toneMapped = false;
        m.material = mat;
        m.castShadow = false;
        head.push(mat);
      }
      if (/Taillight|tail_?light|brake_?light/i.test(name)) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.toneMapped = false;
        mat.emissive.set("#ff1a0a");
        m.material = mat;
        m.castShadow = false;
        tail.push(mat);
      }
    });
    head.forEach((h) => registerLamp(h, 2.5));
    const wheels = spec.wheelNodes.map((n) => root.getObjectByName(n) ?? null);
    return { root, wheels, head, tail };
  }, [scene, spec, color]);
}

type Body = RapierRigidBody;

function Car({ car }: { car: ParkedCar }) {
  const spec = SPECS[car.spec];
  const body = useRef<Body>(null);
  const vc = useRef<DynamicRayCastVehicleController | null>(null);
  const model = useCarModel(spec, car.color);
  const { world, rapier } = useRapier();
  const { camera } = useThree();
  const steer = useRef(0);
  const camPos = useRef(new THREE.Vector3());
  const camLook = useRef(new THREE.Vector3());
  const orbit = useRef(0);
  const orbitIdle = useRef(0);
  const spin = useRef<number[]>([0, 0, 0, 0]);
  const lights = useRef<THREE.Group>(null);
  const lastActive = useRef(false);
  /** The last place it stood on dry land, and how long it has been in the water since. */
  const dry = useRef({ x: car.x, z: car.z, yaw: car.heading, wet: 0 });
  const frame = useRef<{
    speed: number; abs: number; quat: THREE.Quaternion; fwd: THREE.Vector3; vel: THREE.Vector3; throttle: number; brake: number;
    steerIn: number; handbrake: boolean; reverse: boolean; mine: boolean; active: boolean;
  } | null>(null);

  useEffect(() => {
    const b = body.current;
    if (!b) return;
    const ctrl = world.createVehicleController(b as never);
    ctrl.indexUpAxis = 1;
    ctrl.setIndexForwardAxis = 2;
    spec.wheels.forEach(([x, y, z], i) => {
      ctrl.addWheel({ x, y: y + REST - 0.08, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, REST, spec.radius);
      ctrl.setWheelSuspensionStiffness(i, 38);
      ctrl.setWheelSuspensionCompression(i, 4.2);
      ctrl.setWheelSuspensionRelaxation(i, 5.2);
      ctrl.setWheelMaxSuspensionTravel(i, 0.3);
      ctrl.setWheelMaxSuspensionForce(i, 1e6);
      ctrl.setWheelFrictionSlip(i, spec.grip);
      ctrl.setWheelSideFrictionStiffness(i, 1);
    });
    vc.current = ctrl;
    return () => {
      world.removeVehicleController(ctrl);
      vc.current = null;
    };
  }, [world, spec]);

  useBeforePhysicsStep((w) => {
    const b = body.current;
    const ctrl = vc.current;
    if (!b || !ctrl) return;
    const dt = w.timestep;
    if (place && useGame.getState().driving === car.id) {
      b.setTranslation({ x: place.x, y: floorY(place.x, place.z) + 0.3, z: place.z }, true);
      b.setRotation({ x: 0, y: Math.sin(place.yaw / 2), z: 0, w: Math.cos(place.yaw / 2) }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      place = null;
    }
    const { driving, started } = useGame.getState();
    const mine = driving === car.id;
    const p = b.translation();
    const near = Math.hypot(p.x - live.pos.x, p.z - live.pos.z) < ACTIVE_RANGE;
    if (!mine && !near) {
      if (!b.isSleeping()) b.sleep();
      if (frame.current) frame.current.active = false;
      return;
    }

    const q = b.rotation();
    const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const lv = b.linvel();
    const vel = new THREE.Vector3(lv.x, lv.y, lv.z);
    const speed = vel.dot(fwd); // signed forward speed, m/s
    const abs = Math.abs(speed);

    // ----- input -----
    let throttle = 0;
    let brake = 0;
    let steerIn = 0;
    let handbrake = false;
    let boost = false;
    if (mine && started) {
      const gasKey = carKeys.up ? 1 : carTouch.gas;
      const brakeKey = carKeys.down ? 1 : carTouch.brake;
      steerIn = (carKeys.left ? 1 : 0) - (carKeys.right ? 1 : 0) || -carTouch.steer;
      handbrake = carKeys.handbrake || carTouch.handbrake;
      boost = (carKeys.boost || carTouch.boost) && drive.boost > 0.02;
      // S brakes while rolling forward and reverses once (nearly) stopped; W the other way round.
      if (speed < -0.8) {
        throttle = -brakeKey;
        brake = gasKey;
      } else if (speed > 0.8) {
        throttle = gasKey;
        brake = brakeKey;
      } else {
        throttle = gasKey - brakeKey;
      }
    }
    if (!mine) brake = 1; // parked: handbrake on

    // ----- drivetrain: wheel speed -> rpm -> torque -> force at the wheels -----
    const reverse = throttle < 0;
    if (mine) {
      const wheelRpm = (abs / spec.radius) * (60 / (2 * Math.PI));
      if (reverse) drive.gear = -1;
      else if (drive.gear < 1) drive.gear = 1;
      const g = Math.max(1, drive.gear);
      let rpm = wheelRpm * spec.gears[g - 1] * spec.final;
      if (drive.auto && !reverse) {
        if (rpm > spec.redline * 0.92 && g < spec.gears.length) drive.gear = g + 1;
        else if (g > 1 && wheelRpm * spec.gears[g - 2] * spec.final < spec.redline * 0.55) drive.gear = g - 1;
      }
      const ratio = reverse ? spec.gears[0] : spec.gears[Math.max(1, drive.gear) - 1];
      rpm = Math.max(900 + Math.abs(throttle) * 1600 * (abs < 2 ? 1 : 0), wheelRpm * ratio * spec.final);
      if (handbrake && Math.abs(throttle) > 0) rpm = Math.max(rpm, 3500 + Math.abs(throttle) * 2500);
      rpm = Math.min(rpm, spec.redline + 200);
      drive.rpm += (rpm - drive.rpm) * Math.min(1, dt * 10);
      // A soft torque curve: full torque around the peak, falling off toward idle and the redline.
      const x = drive.rpm / spec.peakRpm;
      const curve = THREE.MathUtils.clamp(x < 1 ? 0.55 + 0.45 * x : 1 - 0.55 * ((drive.rpm - spec.peakRpm) / (spec.redline - spec.peakRpm)) ** 2, 0.2, 1);
      const limiter = drive.rpm > spec.redline ? 0 : 1;
      let force = (throttle * spec.torque * curve * ratio * spec.final * 0.9 * limiter) / spec.radius;
      if (reverse) force = Math.max(force, -3200);
      if (boost) force += 0.9 * spec.mass * 6 * Math.sign(throttle || 1);
      drive.boost = THREE.MathUtils.clamp(drive.boost + (boost ? -0.28 : 0.07) * dt, 0, 1);
      drive.boosting = boost;
      const driven = spec.drive === "awd" ? [0, 1, 2, 3] : spec.drive === "fwd" ? [0, 1] : [2, 3];
      for (let i = 0; i < 4; i++) ctrl.setWheelEngineForce(i, driven.includes(i) ? force / driven.length : 0);
    } else {
      for (let i = 0; i < 4; i++) ctrl.setWheelEngineForce(i, 0);
    }

    // ----- brakes: force -> impulse per step; handbrake locks the rears and lets them slide -----
    const brakeForce = brake * spec.mass * 9; // ~0.9 g
    const roll = !throttle && !brake ? spec.mass * 0.35 : 0; // engine braking and rolling resistance
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      let f = brakeForce * (front ? 0.32 : 0.18) + roll * 0.25;
      if (handbrake && !front) f += spec.mass * 6 * 0.5;
      ctrl.setWheelBrake(i, f * dt);
      const rearSlide = handbrake && !front;
      ctrl.setWheelSideFrictionStiffness(i, rearSlide ? 0.32 : 1);
      ctrl.setWheelFrictionSlip(i, rearSlide ? spec.grip * 0.55 : spec.grip);
    }

    // ----- steering: less lock at speed, smoothed, self-centring -----
    const lock = spec.maxSteer / (1 + abs / 18);
    steer.current += (steerIn * lock - steer.current) * Math.min(1, dt * (steerIn ? 6 : 9));
    // Positive steering turns left (toward +x when facing +z), as the wheel models do.
    ctrl.setWheelSteering(0, steer.current);
    ctrl.setWheelSteering(1, steer.current);

    // Air drag, so top speed is a balance and not a wall.
    const drag = vel.clone().multiplyScalar(-0.42 * vel.length());
    b.resetForces(true);
    b.addForce({ x: drag.x, y: 0, z: drag.z }, true);

    ctrl.updateVehicle(dt, undefined, undefined, (c) => c.parent()?.handle !== b.handle);
    frame.current = { speed, abs, quat, fwd, vel, throttle, brake, steerIn, handbrake, reverse, mine, active: true };
  });

  useFrame((_, rawDt) => {
    const b = body.current;
    const ctrl = vc.current;
    const f = frame.current;
    if (b) {
      const at = b.translation();
      model.root.visible = Math.hypot(at.x - live.pos.x, at.z - live.pos.z) < SHOW_RANGE;
    }
    if (!b || !ctrl || !f || !f.active) return;
    const dt = Math.min(rawDt, 1 / 20);
    const { speed, abs, quat, fwd, vel, throttle, brake, steerIn, handbrake, reverse, mine } = f;
    const p = b.translation();
    // ----- model: wheels spin with the road, front wheels steer, suspension travel shows -----
    for (let i = 0; i < model.wheels.length; i++) {
      const w = model.wheels[i];
      if (!w) continue;
      spin.current[i] = ctrl.wheelRotation(i) ?? 0;
      const susp = ctrl.wheelSuspensionLength(i) ?? REST;
      const [x, y, z] = spec.wheels[i];
      w.position.set(x, y + REST - 0.08 - susp, z);
      w.rotation.set(0, 0, 0);
      w.rotateY(i < 2 ? steer.current : 0);
      w.rotateX(spin.current[i]);
    }

    // Lights: brake lights glow on the brake, reverse or handbrake; headlights by the L key.
    const braking = mine && (brake > 0.1 || handbrake || reverse);
    model.tail.forEach((m) => (m.emissiveIntensity = braking ? 4 : drive.lights && mine ? 1.2 : 0.25));
    if (lights.current) lights.current.visible = mine && drive.lights;

    if (!mine) {
      if (lastActive.current) lastActive.current = false;
      return;
    }

    // ----- shared state for the HUD, sound and the rest of the game -----
    const slip = Math.abs(vel.clone().normalize().dot(new THREE.Vector3(1, 0, 0).applyQuaternion(quat)));
    drive.model = model.root;
    drive.speed = speed;
    drive.throttle = throttle;
    drive.braking = braking;
    drive.handbrake = handbrake;
    drive.drifting = abs > 6 && slip > 0.28;
    drive.pos.set(p.x, p.y, p.z);
    drive.yaw = Math.atan2(fwd.x, fwd.z);
    live.pos.set(p.x, p.y, p.z);
    live.yaw = drive.yaw + Math.PI;
    // Pedestrians dodge the car, and get knocked down if it hits them.
    threats.set("car:" + car.id, { x: p.x, z: p.z, vx: vel.x, vz: vel.z, r: 1.4, t: live.t });
    engineSound.update(drive.rpm / spec.redline, Math.abs(throttle), drive.boosting, drive.drifting ? Math.min(1, abs / 20) : 0, drive.horn);

    // Driven into the water: it floods, and after a moment you are back where the road was dry.
    const d = dry.current;
    if (p.y < WATER + 0.1 && groundY(p.x, p.z) < WATER - 0.5) {
      d.wet += dt;
      b.setLinvel({ x: vel.x * 0.94, y: Math.max(vel.y, -0.9), z: vel.z * 0.94 }, true);
      if (d.wet > 1.6) {
        b.setTranslation({ x: d.x, y: floorY(d.x, d.z) + 0.5, z: d.z }, true);
        b.setRotation({ x: 0, y: Math.sin(d.yaw / 2), z: 0, w: Math.cos(d.yaw / 2) }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.setAngvel({ x: 0, y: 0, z: 0 }, true);
        d.wet = 0;
      }
    } else {
      d.wet = 0;
      if (Math.hypot(p.x - d.x, p.z - d.z) > 9 && groundY(p.x, p.z) > WATER + 1.2 && Math.abs(p.y - floorY(p.x, p.z)) < 0.6) Object.assign(d, { x: p.x, z: p.z, yaw: drive.yaw });
    }

    // Flipped or stuck on its side: put it back on its wheels.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    if (p.y < groundY(p.x, p.z) - 3 || (up.y < 0.25 && abs < 1.5 && resetHeld.current > 1.2)) resetCar(b, drive.yaw);

    // ----- camera -----
    const target = new THREE.Vector3(p.x, p.y, p.z);
    const back = carKeys.lookBack ? -1 : 1;
    const yawFwd = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
    if (orbitIdle.current > 1.2 || Math.abs(steerIn) > 0) orbit.current *= Math.max(0, 1 - dt * 2.5);
    orbitIdle.current += dt;
    const view = yawFwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), orbit.current).multiplyScalar(back);
    let want: THREE.Vector3;
    let look: THREE.Vector3;
    const cam = drive.cam;
    const persp = camera as THREE.PerspectiveCamera;
    if (cam === 2 || cam === 3) {
      // Hood or bumper: rigidly on the car, looking down the road.
      const up3 = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
      // With the cab over the front wheels (van, truck, bus) there is no hood: ride at the windscreen, at the driver's eyes.
      const cab = spec.seat[2] > 0.6;
      want = target.clone().addScaledVector(fwd, cam === 3 || cab ? spec.half[2] + 0.15 : 0.35).addScaledVector(up3, cam === 3 ? 0.62 : cab ? spec.seat[1] + 1.35 : 1.28);
      look = want.clone().addScaledVector(fwd.clone().multiplyScalar(back), 10).addScaledVector(up3, cam === 2 ? -0.4 : 0);
      camPos.current.copy(want);
      camLook.current.copy(look);
    } else {
      const far = cam === 1;
      // Further back and higher for the long and the tall, or the camera ends up inside the truck's box.
      const over = Math.max(0, spec.boxY + spec.half[1] - 1.5);
      const dist = (far ? 10.5 : 6.4) + Math.max(0, spec.half[2] - 2.5) * 2.4 + Math.min(abs, 40) * 0.03;
      const height = (far ? 3.6 : 2.3) + over * 1.3;
      want = target.clone().addScaledVector(view, -dist).add(new THREE.Vector3(0, height, 0));
      look = target.clone().add(new THREE.Vector3(0, 1.1 + over * 0.6, 0)).addScaledVector(view, 2.5);
      // Keep the camera on this side of walls.
      const from = target.clone().add(new THREE.Vector3(0, 1.4, 0));
      const dir = want.clone().sub(from);
      const len = dir.length();
      dir.normalize();
      const hit = world.castRay(new rapier.Ray(from, dir), len, true, undefined, undefined, undefined, b as never);
      if (hit) want = from.clone().addScaledVector(dir, Math.max(1.5, hit.timeOfImpact - 0.3));
      want.y = Math.max(want.y, WATER + 0.5, floorY(want.x, want.z) + 0.5);
      if (!lastActive.current) camPos.current.copy(want);
      camPos.current.lerp(want, Math.min(1, dt * 7));
      camLook.current.lerp(look, Math.min(1, dt * 12));
    }
    // Speed feel: the lens widens with speed and boost, and shakes a little under boost.
    const fov = 60 + Math.min(abs, 50) * 0.28 + (drive.boosting ? 8 : 0);
    persp.fov += (fov - persp.fov) * Math.min(1, dt * 4);
    persp.updateProjectionMatrix();
    camera.position.copy(camPos.current);
    if (drive.boosting) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.04, 0));
    camera.lookAt(camLook.current);
    heldCamera(camera);
    lastActive.current = true;
  });

  // Hold R (while driving) to put the car back on its wheels.
  const resetHeld = useRef(0);
  useEffect(() => {
    const t = setInterval(() => {
      if (useGame.getState().driving !== car.id) return (resetHeld.current = 0);
      resetHeld.current = resetKey.down ? resetHeld.current + 0.1 : 0;
      if (resetKey.down && resetHeld.current >= 0.3 && body.current) {
        resetCar(body.current, drive.yaw);
        resetKey.down = false;
      }
    }, 100);
    return () => clearInterval(t);
  }, [car.id]);

  // Mouse look around the car while driving.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (useGame.getState().driving !== car.id) return;
      if (!document.pointerLockElement && !(e.buttons & 1)) return;
      if (Math.abs(e.movementX) > 200) return; // pointer-lock spike
      orbit.current = THREE.MathUtils.clamp(orbit.current - e.movementX * 0.005, -Math.PI, Math.PI);
      orbitIdle.current = 0;
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [car.id]);

  const [, , hz] = spec.half;
  return (
    <RigidBody
      ref={body}
      type="dynamic"
      colliders={false}
      position={[car.x, parkY(car) + 0.2, car.z]}
      rotation={[0, car.heading, 0]}
      canSleep
      ccd
      linearDamping={0.05}
      angularDamping={0.6}
      userData={{ car: car.id }}
    >
      {/* Light shell up top, heavy ballast low down: a low centre of mass keeps it on its wheels. */}
      <CuboidCollider args={spec.half} position={[0, spec.boxY, 0]} mass={spec.mass * 0.3} friction={0.4} />
      <CuboidCollider args={[spec.half[0] * 0.8, 0.06, hz * 0.8]} position={[0, 0.42, 0]} mass={spec.mass * 0.7} friction={0.4} />
      <primitive object={model.root} />
      <group ref={lights} visible={false}>
        {[-0.62, 0.62].map((x) => (
          <spotLight
            key={x}
            ref={aimLamp}
            position={[x, 0.8, hz]}
            angle={0.5}
            penumbra={0.6}
            distance={60}
            intensity={260}
            color="#fff1d6"
            target-position={[x * 0.6, -0.8, 18]}
          />
        ))}
      </group>
    </RigidBody>
  );
}

/** Half width and half length of each parked one. */
const SIZES = new Map(PARKED.map((c) => [c.id, SPECS[c.spec] ? [SPECS[c.spec].half[0], SPECS[c.spec].half[2]] : [0.32, BIKES[c.spec].long]] as [string, [number, number]]));

export const resetKey = { down: false };
/** Playtest hook: move the driven car to a spot and heading. */
let place: { x: number; z: number; yaw: number } | null = null;
export const placeCar = (x: number, z: number, yaw: number) => (place = { x, z, yaw });
export const takePlace = () => {
  const p = place;
  place = null;
  return p;
};

function resetCar(b: Body, yaw: number) {
  const p = b.translation();
  b.setTranslation({ x: p.x, y: Math.max(p.y, floorY(p.x, p.z)) + 1.2, z: p.z }, true);
  b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
  b.setLinvel({ x: 0, y: 0, z: 0 }, true);
  b.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

/** Every parked car, the "press F" check, and the keys used while driving. */
export default function Cars() {
  const { world } = useRapier();

  // Where each one is, for the enter check and for people and traffic to go round (read from the physics world by userData).
  useFrame(() => {
    const s = useGame.getState();
    let best: string | null = null;
    let bestD = 1.9;
    world.forEachRigidBody((rb) => {
      const id = (rb.userData as { car?: string } | undefined)?.car;
      if (!id) return;
      if (id === s.driving) return void standing.delete(id);
      const t = rb.translation();
      const q = rb.rotation();
      const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
      const [hw, hl] = SIZES.get(id) ?? [0.9, 2.2];
      const at = standing.get(id);
      if (at) Object.assign(at, { x: t.x, y: t.y, z: t.z, yaw });
      else standing.set(id, { x: t.x, y: t.y, z: t.z, yaw, hw, hl });
      // How far you are from its side, not from its middle: a bus is long.
      const dx = live.pos.x - t.x;
      const dz = live.pos.z - t.z;
      if (Math.abs(dx) + Math.abs(dz) > 12 || Math.abs(live.pos.y - t.y) > 2.5) return;
      const along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - hl;
      const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - hw;
      const d = Math.hypot(Math.max(0, along), Math.max(0, across));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    });
    if (!s.driving && best !== s.nearCar) s.setNearCar(best);
  });

  useEffect(() => {
    const set = (e: KeyboardEvent, v: boolean) => {
      const s = useGame.getState();
      if (!s.started) return;
      if (!v || !e.repeat) {
        if (e.code === "KeyF" && v) {
          if (s.driving) exitCar();
          else if (s.nearCar && !s.openRef && !s.overlay) enterCar(s.nearCar);
          return;
        }
      }
      if (!s.driving) return;
      switch (e.code) {
        case "KeyW":
        case "ArrowUp":
          carKeys.up = v;
          break;
        case "KeyS":
        case "ArrowDown":
          carKeys.down = v;
          break;
        case "KeyA":
        case "ArrowLeft":
          carKeys.left = v;
          break;
        case "KeyD":
        case "ArrowRight":
          carKeys.right = v;
          break;
        case "Space":
          carKeys.handbrake = v;
          e.preventDefault();
          break;
        case "ShiftLeft":
        case "ShiftRight":
          carKeys.boost = v;
          break;
        case "KeyV":
          carKeys.lookBack = v;
          break;
        case "KeyG":
          drive.horn = v;
          break;
        case "KeyR":
          resetKey.down = v;
          break;
        default:
          if (!v || e.repeat) break;
          if (e.code === "KeyL") drive.lights = !drive.lights;
          if (e.code === "KeyC") drive.cam = (drive.cam + 1) % 4;
          if (e.code === "KeyX") drive.auto = !drive.auto;
          if (e.code === "KeyE" && !drive.auto) drive.gear = Math.min(currentSpec().gears.length, Math.max(1, drive.gear) + 1);
          if (e.code === "KeyQ" && !drive.auto) drive.gear = Math.max(1, drive.gear - 1);
      }
    };
    const down = (e: KeyboardEvent) => set(e, true);
    const up = (e: KeyboardEvent) => set(e, false);
    const blur = () => Object.keys(carKeys).forEach((k) => ((carKeys as Record<string, boolean>)[k] = false));
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  return (
    <>
      {PARKED.map((c) => (
        BIKES[c.spec] ? <Bike key={c.id} car={c} spec={BIKES[c.spec]} /> : <Car key={c.id} car={c} />
      ))}
    </>
  );
}

export function enterCar(id: string) {
  const s = useGame.getState();
  drive.id = id;
  drive.gear = 1;
  drive.rpm = 900;
  drive.boost = 1;
  drive.lights = s.tod === "night";
  engineSound.start(BIKES[PARKED.find((c) => c.id === id)?.spec ?? ""]?.engine ?? 1);
  s.setDriving(id);
  s.setNearCar(null);
}

export function exitCar() {
  const s = useGame.getState();
  const id = drive.id;
  Object.keys(carKeys).forEach((k) => ((carKeys as Record<string, boolean>)[k] = false));
  drive.horn = false;
  drive.id = null;
  drive.model = null;
  drive.rider = null;
  engineSound.stop();
  s.setDriving(null);
  if (id) threats.delete("car:" + id);
}

useGLTF.preload("/models/cars.glb");
useGLTF.preload("/models/rides.glb");

// For automated playtests and the console.
if (typeof window !== "undefined") Object.assign(window, { __drive: drive, __enterCar: enterCar, __exitCar: exitCar, __placeCar: placeCar, __carList: () => [...CAR_IDS, ...Object.keys(BIKES)].map((s) => [PARKED.find((c) => c.spec === s)?.id, s]).filter(([id]) => id) });

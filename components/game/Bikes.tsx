"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { BallCollider, CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useGame } from "@/lib/store";
import { MOBILE, heldCamera, live, threats } from "./shared";
import { carKeys, carTouch, drive, parkY, type BikeSpec, type ParkedCar, type RidePose } from "./vehicles";
import { WATER, floorY, groundY } from "./layout";
import { aimLamp } from "./vehicles";
import { registerLamp } from "./Lighting";
import { vehicleNode } from "./rideModel";
import { engineSound } from "./engineSound";
import { resetKey, takePlace } from "./Cars";

/**
 * Bicycles, scooters and motorcycles. A bike is a body that never falls over: it goes where it is pointed at the
 * speed it has, leans as far as the corner needs, and what you see (wheels, bars, lean, pitch) is drawn on top.
 * No raycast wheels, so a kerb or a hillside can't throw it.
 */

const BALL = 0.3;
const ACTIVE_RANGE = 90;
const SHOW_RANGE = MOBILE ? 60 : 110;

/** A bike with its own paint, its moving parts, and the places its rider holds on to. */
export function useBikeModel(spec: BikeSpec, color: string) {
  const { scene } = useGLTF("/models/rides.glb");
  return useMemo(() => {
    const root = vehicleNode(scene, spec.node).clone(true);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
    const tail: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.name.includes(spec.paint)) m.material = paint;
      else if (/Headlight/.test(mat.name)) {
        const h = mat.clone();
        h.toneMapped = false;
        m.material = h;
        registerLamp(h, 2.5);
      } else if (/Brakelight/.test(mat.name)) {
        const t = mat.clone();
        t.toneMapped = false;
        t.emissive.set("#ff1a0a");
        t.emissiveIntensity = 0.25;
        m.material = t;
        tail.push(t);
      }
    });
    const get = (part: string) => root.getObjectByName(`${spec.id}_${part}`)!;
    const steer = get("Steer");
    const crank = root.getObjectByName(`${spec.id}_Crank`) ?? null;
    root.updateMatrixWorld(true);
    // Grips are given in the bike's space; keep them in the bars', so the hands turn with them.
    const inBars = steer.matrixWorld.clone().invert();
    const mirror = (p: [number, number, number], s: number) => new THREE.Vector3(p[0] * s, p[1], p[2]);
    const pose: RidePose = {
      hips: { node: root, at: new THREE.Vector3(...spec.hips) },
      hands: [1, -1].map((s) => ({ node: steer, at: mirror(spec.hand, s).applyMatrix4(inBars) })),
      // A bicycle's pedals are half a turn apart; foot pegs are a mirrored pair.
      feet: [1, -1].map((s) => (crank ? { node: crank, at: new THREE.Vector3(spec.foot[0] * s, spec.foot[1] + s * spec.foot[2], 0) } : { node: root, at: mirror(spec.foot, s) })),
      stoop: spec.stoop,
    };
    return { root, steer, rest: steer.quaternion.clone(), front: get("Wheel_F"), rear: get("Wheel_R"), crank, tail, pose };
  }, [scene, spec, color]);
}
export type BikeModel = ReturnType<typeof useBikeModel>;

const UP = new THREE.Vector3(0, 1, 0);
const turn = new THREE.Quaternion();
/** Turn the bars, roll the wheels and the cranks. `rolled` is metres travelled, `pedalled` radians. */
export function poseBike(m: BikeModel, spec: BikeSpec, steer: number, rolled: number, pedalled: number) {
  m.steer.quaternion.copy(m.rest).multiply(turn.setFromAxisAngle(UP, steer));
  m.front.rotation.x = m.rear.rotation.x = rolled / spec.radius;
  if (m.crank) m.crank.rotation.x = pedalled;
}

export function Bike({ car, spec }: { car: ParkedCar; spec: BikeSpec }) {
  const body = useRef<RapierRigidBody>(null);
  const tilt = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.SpotLight | null>(null);
  const model = useBikeModel(spec, car.color);
  const { world, rapier } = useRapier();
  const { camera } = useThree();
  const st = useRef({
    yaw: car.heading, speed: 0, rate: 0, steer: 0, lean: 0.13, pitch: 0, y: 0, rolled: 0, pedalled: 0, gear: 1,
    throttle: 0, braking: false, skid: false, mine: false, active: true, asked: 0,
    dry: { x: car.x, z: car.z, yaw: car.heading, wet: 0 },
  });
  const cam = useRef({ pos: new THREE.Vector3(), look: new THREE.Vector3(), orbit: 0, idle: 0, on: false });

  const putAt = (b: RapierRigidBody, x: number, z: number, yaw: number) => {
    b.setTranslation({ x, y: floorY(x, z) + 0.15, z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    Object.assign(st.current, { yaw, speed: 0, rate: 0, asked: 0 });
  };

  useBeforePhysicsStep((w) => {
    const b = body.current;
    if (!b) return;
    const s = st.current;
    const dt = w.timestep;
    const { driving, started } = useGame.getState();
    s.mine = driving === car.id;
    if (s.mine) {
      const to = takePlace();
      if (to) putAt(b, to.x, to.z, to.yaw);
    }
    const p = b.translation();
    s.active = s.mine || Math.hypot(p.x - live.pos.x, p.z - live.pos.z) < ACTIVE_RANGE;
    if (!s.active) {
      if (!b.isSleeping()) b.sleep();
      return;
    }
    const v = b.linvel();
    if (!s.mine) {
      // On its stand: it stays where it was left.
      s.speed = s.rate = 0;
      if (!b.isSleeping()) b.setLinvel({ x: 0, y: v.y, z: 0 }, false);
      return;
    }
    // Ran into something: keep only the speed it really has.
    const real = v.x * Math.sin(s.yaw) + v.z * Math.cos(s.yaw);
    if (Math.abs(s.asked) - Math.abs(real) > 1.5) s.speed = real * 0.4;

    const gas = started ? (carKeys.up ? 1 : carTouch.gas) : 0;
    const stop = started ? (carKeys.down ? 1 : carTouch.brake) : 0;
    const steerIn = started ? (carKeys.left ? 1 : 0) - (carKeys.right ? 1 : 0) || -carTouch.steer : 0;
    s.skid = started && (carKeys.handbrake || carTouch.handbrake);
    const push = started && (carKeys.boost || carTouch.boost) && drive.boost > 0.02 && gas > 0;
    drive.boost = THREE.MathUtils.clamp(drive.boost + (push ? (spec.engine ? -0.24 : -0.12) : 0.07) * dt, 0, 1);
    drive.boosting = push;
    s.throttle = gas;
    s.braking = (stop > 0 && s.speed > 0.3) || s.skid;

    // Grass and sand are slower going than the road.
    const top = (push ? spec.sprint : spec.top) * (Math.abs(floorY(p.x, p.z)) < 0.2 || p.y > groundY(p.x, p.z) + 0.05 ? 1 : 0.72);
    const pull = gas * spec.accel * (push ? 1.5 : 1) * Math.max(0, 1 - (Math.max(0, s.speed) / top) ** 2);
    const hill = -9.8 * Math.sin(s.pitch) * (spec.engine ? 0.35 : 0.6);
    s.speed += (pull + (Math.abs(s.speed) > 0.2 || gas ? hill : 0)) * dt;
    if (stop && s.speed > 0.2) s.speed = Math.max(0, s.speed - spec.brake * dt);
    else if (stop) s.speed = Math.max(-1.6, s.speed - 2 * dt); // paddling backwards
    else if (!gas) s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), (0.35 + 0.045 * Math.abs(s.speed)) * dt);
    if (s.speed > top) s.speed += (top - s.speed) * Math.min(1, dt * 1.2);
    if (s.skid) s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), spec.brake * 0.5 * dt);

    // How fast it can turn: by the bars when slow, by how far it can lean when fast.
    const abs = Math.abs(s.speed);
    const byBars = (abs * Math.tan(0.6)) / spec.wheelbase;
    const byLean = (9.8 * Math.tan(spec.lean)) / Math.max(abs, 1);
    const want = steerIn * Math.min(byBars, byLean, 2.6) * Math.sign(s.speed || 1) * (s.skid ? 1.45 : 1);
    s.rate += (want - s.rate) * Math.min(1, dt * (steerIn ? 5 : 8));
    s.yaw += s.rate * dt;

    let vx = Math.sin(s.yaw) * s.speed;
    let vz = Math.cos(s.yaw) * s.speed;
    let vy = v.y;
    const hit = w.castRayAndGetNormal(new rapier.Ray({ x: p.x, y: p.y + BALL, z: p.z }, { x: 0, y: -1, z: 0 }), BALL + 0.35, true, undefined, undefined, undefined, b as never);
    if (hit && hit.normal.y > 0.6 && vy < 2) {
      const n = hit.normal;
      vy = -(n.x * vx + n.z * vz) / n.y - 0.6;
      // Along the slope at the same speed, not across the map at it.
      const k = abs / Math.max(abs, Math.hypot(vx, vy + 0.6, vz), 0.01);
      vx *= k;
      vz *= k;
    }
    s.asked = abs < 0.05 ? 0 : s.speed * (Math.hypot(vx, vz) / abs);
    b.setLinvel({ x: vx, y: vy, z: vz }, true);
    b.setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }, true);
  });

  const resetHeld = useRef(0);
  useFrame((_, raw) => {
    const b = body.current;
    const g = tilt.current;
    if (!b || !g) return;
    const dt = Math.min(raw, 1 / 20);
    const s = st.current;
    const p = b.translation();
    model.root.visible = Math.hypot(p.x - live.pos.x, p.z - live.pos.z) < SHOW_RANGE;
    if (!s.active || !model.root.visible) return;

    // Stand the wheels on the ground under each of them; in the air, or on something built, go by the body.
    const [sx, sz] = [Math.sin(s.yaw), Math.cos(s.yaw)];
    const half = spec.wheelbase / 2;
    const front = floorY(p.x + sx * half, p.z + sz * half);
    const rear = floorY(p.x - sx * half, p.z - sz * half);
    const grounded = Math.abs((front + rear) / 2 - p.y) < 0.45;
    const y = grounded ? (front + rear) / 2 : p.y;
    s.y += (y - p.y - s.y) * Math.min(1, dt * 18);
    s.pitch += ((grounded ? Math.atan2(front - rear, spec.wheelbase) : 0) - s.pitch) * Math.min(1, dt * 12);
    const abs = Math.abs(s.speed);
    const lean = s.mine ? THREE.MathUtils.clamp(Math.atan((s.speed * s.rate) / 9.8), -spec.lean, spec.lean) : 0.13; // on its stand
    s.lean += (lean - s.lean) * Math.min(1, dt * 8);
    const steer = s.mine ? THREE.MathUtils.clamp(Math.atan((s.rate * spec.wheelbase) / Math.max(abs, 0.8)) * Math.sign(s.speed || 1) * (abs > 6 ? 0.5 : 1), -0.6, 0.6) : 0.35;
    s.steer += (steer - s.steer) * Math.min(1, dt * 10);
    s.rolled += s.speed * dt;
    if (s.throttle && s.speed > 0) s.pedalled += (Math.max(2.5, s.speed) / spec.radius / 2.5) * dt;
    g.position.y = s.y;
    g.rotation.set(-s.pitch, 0, -s.lean, "YXZ");
    poseBike(model, spec, s.steer, s.rolled, s.pedalled);
    model.tail.forEach((m) => (m.emissiveIntensity = s.mine && s.braking ? 4 : drive.lights && s.mine ? 1.2 : 0.25));
    if (lamp.current) lamp.current.visible = s.mine && drive.lights;
    if (!s.mine) {
      cam.current.on = false;
      return;
    }

    // ----- shared state for the HUD, sound, the rider and the rest of the game -----
    // Five gears across its speed range, for the sound and the dial.
    const f = Math.min(0.999, abs / spec.sprint) * 5;
    s.gear = Math.floor(f) + 1;
    const revs = spec.engine ? 0.2 + 0.7 * (f - s.gear + 1) * (0.6 + 0.4 * s.throttle) + (abs < 1 ? s.throttle * 0.25 : 0) : 0;
    drive.rpm += (revs * 9000 - drive.rpm) * Math.min(1, dt * 9);
    drive.gear = s.speed < -0.2 ? -1 : s.gear;
    drive.model = g;
    drive.rider = model.pose;
    drive.speed = s.speed;
    drive.throttle = s.throttle;
    drive.braking = s.braking;
    drive.handbrake = s.skid;
    drive.drifting = s.skid && abs > 5 && Math.abs(s.rate) > 0.5;
    drive.pos.set(p.x, y, p.z);
    drive.yaw = s.yaw;
    live.pos.set(p.x, y + 0.6, p.z);
    live.yaw = s.yaw + Math.PI;
    threats.set("car:" + car.id, { x: p.x, z: p.z, vx: sx * s.speed, vz: sz * s.speed, r: 0.7, t: live.t });
    engineSound.update(drive.rpm / 9000, s.throttle, drive.boosting, drive.drifting ? Math.min(1, abs / 16) : 0, drive.horn);

    // In the water, or held R: back to the last dry spot, or upright where it is.
    const d = s.dry;
    if (p.y < WATER - 0.1 && groundY(p.x, p.z) < WATER - 0.4) {
      d.wet += dt;
      s.speed *= 1 - Math.min(1, dt * 3);
      if (d.wet > 1.2) {
        putAt(b, d.x, d.z, d.yaw);
        d.wet = 0;
      }
    } else {
      d.wet = 0;
      if (Math.hypot(p.x - d.x, p.z - d.z) > 6 && groundY(p.x, p.z) > WATER + 1 && grounded) Object.assign(d, { x: p.x, z: p.z, yaw: s.yaw });
    }
    if (p.y < groundY(p.x, p.z) - 2) putAt(b, p.x, p.z, s.yaw);
    resetHeld.current = resetKey.down ? resetHeld.current + dt : 0;
    if (resetHeld.current > 0.3) {
      putAt(b, d.x, d.z, d.yaw);
      resetKey.down = false;
    }

    // ----- camera -----
    const c = cam.current;
    const persp = camera as THREE.PerspectiveCamera;
    c.idle += dt;
    if (c.idle > 1.2 || s.rate) c.orbit *= Math.max(0, 1 - dt * 2.5);
    const back = carKeys.lookBack ? -1 : 1;
    const a = s.yaw + c.orbit;
    const dir = new THREE.Vector3(Math.sin(a) * back, 0, Math.cos(a) * back);
    const at = new THREE.Vector3(p.x, y, p.z);
    if (drive.cam >= 2) {
      // Through the rider's eyes, leaning with them.
      const eye = new THREE.Vector3(0, spec.hips[1] + 0.72, spec.hips[2] + 0.3 + spec.stoop * 0.5).applyMatrix4(g.matrixWorld);
      c.pos.copy(eye);
      c.look.copy(eye).addScaledVector(dir, 10).add(new THREE.Vector3(0, -1.2, 0));
      camera.position.copy(c.pos);
      camera.up.set(-Math.cos(s.yaw) * -Math.sin(s.lean * 0.6), Math.cos(s.lean * 0.6), Math.sin(s.yaw) * -Math.sin(s.lean * 0.6)).normalize();
      camera.lookAt(c.look);
      camera.up.set(0, 1, 0);
    } else {
      const far = drive.cam === 1;
      const want = at.clone().addScaledVector(dir, -(far ? 7.5 : 4.3) - Math.min(abs, 40) * 0.03).add(new THREE.Vector3(0, far ? 3 : 2.05, 0));
      const look = at.clone().add(new THREE.Vector3(0, 1.05, 0)).addScaledVector(dir, 2);
      const from = at.clone().add(new THREE.Vector3(0, 1.4, 0));
      const ray = want.clone().sub(from);
      const len = ray.length();
      ray.normalize();
      const wall = world.castRay(new rapier.Ray(from, ray), len, true, undefined, undefined, undefined, b as never);
      if (wall) want.copy(from).addScaledVector(ray, Math.max(1.2, wall.timeOfImpact - 0.3));
      want.y = Math.max(want.y, WATER + 0.4, floorY(want.x, want.z) + 0.4);
      if (!c.on) {
        c.pos.copy(camera.position);
        c.look.copy(look);
      }
      c.pos.lerp(want, Math.min(1, dt * 7));
      c.look.lerp(look, Math.min(1, dt * 12));
      camera.position.copy(c.pos);
      camera.lookAt(c.look);
    }
    const fov = 60 + Math.min(abs, 50) * 0.3 + (drive.boosting && spec.engine ? 7 : 0);
    persp.fov += (fov - persp.fov) * Math.min(1, dt * 4);
    persp.updateProjectionMatrix();
    heldCamera(camera);
    c.on = true;
  });

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (useGame.getState().driving !== car.id) return;
      if (!document.pointerLockElement && !(e.buttons & 1)) return;
      if (Math.abs(e.movementX) > 200) return; // pointer-lock spike
      cam.current.orbit = THREE.MathUtils.clamp(cam.current.orbit - e.movementX * 0.005, -Math.PI, Math.PI);
      cam.current.idle = 0;
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [car.id]);

  return (
    <RigidBody
      ref={body}
      type="dynamic"
      colliders={false}
      position={[car.x, parkY(car) + 0.05, car.z]}
      rotation={[0, car.heading, 0]}
      enabledRotations={[false, false, false]}
      canSleep
      ccd
      userData={{ car: car.id }}
    >
      <BallCollider args={[BALL]} position={[0, BALL, 0]} friction={0} mass={spec.engine ? 180 : 80} />
      <CuboidCollider args={[0.2, 0.32, spec.long * 0.9]} position={[0, 0.78, 0]} friction={0} mass={5} />
      <group ref={tilt}>
        <primitive object={model.root} />
        <spotLight ref={(l) => void (lamp.current = aimLamp(l))} visible={false} position={[0, 0.95, spec.long * 0.6]} angle={0.55} penumbra={0.7} distance={55} intensity={spec.engine ? 260 : 60} color="#fff1d6" target-position={[0, -0.95, 18]} />
      </group>
    </RigidBody>
  );
}

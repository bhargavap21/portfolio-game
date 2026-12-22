"use client";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useKeyboardControls } from "@react-three/drei";
import { CapsuleCollider, RigidBody, useRapier, type RapierCollider, type RapierRigidBody } from "@react-three/rapier";
import { world } from "@/lib/content";
import { useGame, type Interaction } from "@/lib/store";
import { POI_DOOR_OFFSET, interactables, interactionRadius, live, streetInteractions } from "./shared";
import Character, { PLAYER_LOOK, type CharacterHandle } from "./Character";
import { WALK_SPEED, RUN_SPEED, dampAngle } from "./locomotion";
import Human, { HUMANS, preloadHumans, type HumanHandle } from "./Human";

preloadHumans();

const JUMP = 6.5;
const LANDING_TIME = 0.18;
const CAM_DIST = 7;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const CAPSULE: [number, number] = [0.5, 0.4];

function nearestInteraction(x: number, z: number): Interaction | null {
  let best: Interaction | null = null;
  let distance = Infinity;
  for (const list of [interactables, streetInteractions.values()]) {
    for (const target of list) {
      const dx = target.x - x;
      const dz = target.z - z;
      const squared = dx * dx + dz * dz;
      const radius = interactionRadius(target);
      if (squared < radius * radius && squared < distance) {
        best = target;
        distance = squared;
      }
    }
  }
  return best;
}

/** `/?at=<site id>` drops you at that site's entrance: handy for sharing a link to one project. */
function spawnPoint(): [number, number, number] {
  if (typeof window !== "undefined") {
    const at = new URLSearchParams(window.location.search).get("at");
    const poi = world.pois.find((p) => p.id === at);
    if (poi) return [poi.position[0], 2, poi.position[2] + POI_DOOR_OFFSET + 4];
  }
  return world.spawn as [number, number, number];
}
const spawn = spawnPoint();

/** Raw mouse input where supported: no OS acceleration, which is where most jumps come from. */
function lockPointer(el: HTMLElement) {
  type Lock = (o?: { unadjustedMovement?: boolean }) => Promise<void> | void;
  const lock = el.requestPointerLock?.bind(el) as Lock | undefined;
  if (!lock) return;
  const plain = () => Promise.resolve(lock()).catch(() => {});
  try {
    const r = lock({ unadjustedMovement: true });
    if (r && typeof r.catch === "function") r.catch(plain);
  } catch {
    plain();
  }
}

export default function Player() {
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const model = useRef<THREE.Group>(null);
  const rig = useRef<CharacterHandle>(null);
  const human = useRef<HumanHandle>(null);
  const stride = useRef(0);
  const moveAmt = useRef(0);
  const [, getKeys] = useKeyboardControls();
  const { rapier, world: physics } = useRapier();
  const standingShape = useMemo(() => new rapier.Capsule(...CAPSULE), [rapier]);
  const { camera, gl } = useThree();
  const yaw = useRef(0);
  const yawTarget = useRef(0);
  const pitch = useRef(0.35);
  const pitchTarget = useRef(0.35);
  const previousPosition = useRef<THREE.Vector3>(null);
  const facing = useRef(Math.PI);
  const camDist = useRef(CAM_DIST);
  const lastHud = useRef(0);
  const jumpHeld = useRef(false);
  const jumpMotion = useRef({ grounded: false, airborne: false, landing: 0 });

  // Mouse look: pointer lock while playing, drag as a fallback.
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== el && !dragging) return;
      // Browsers sometimes report one huge movement while the pointer is locked (Chrome does it
      // on lock, on focus changes and at random on some mice). Taken at face value it spins the
      // camera half a turn in a frame, and since WASD follows the camera you "teleport" sideways
      // or back the way you came. No real flick moves this far in one event, so drop it.
      if (Math.abs(e.movementX) > 180 || Math.abs(e.movementY) > 180) return;
      yawTarget.current -= e.movementX * 0.0028;
      pitchTarget.current = THREE.MathUtils.clamp(pitchTarget.current + e.movementY * 0.0022, -0.15, 1.2);
    };
    const onDown = () => {
      const s = useGame.getState();
      if (!s.started || s.openRef || s.overlay || s.activity?.kind === "car") return;
      dragging = true;
      lockPointer(el);
    };
    const onUp = () => (dragging = false);
    el.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("mousemove", onMove);
    return () => {
      el.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("mousemove", onMove);
    };
  }, [gl]);

  const head = new THREE.Vector3();
  const want = new THREE.Vector3();
  const dir = new THREE.Vector3();

  useFrame((state, dt) => {
    const b = body.current;
    if (!b) return;
    dt = Math.min(dt, 0.05);
    live.t += dt;
    const keys = getKeys();
    const game = useGame.getState();
    const { started, openRef, overlay, teleport, camFar } = game;
    const canMove = started && !openRef && !overlay;
    let activity = game.activity;
    const resetBody = (position: { x: number; y: number; z: number }) => {
      b.setTranslation(position, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      collider.current?.setEnabled(true);
      b.setGravityScale(1, true);
      if (model.current) model.current.visible = true;
      previousPosition.current = null;
      jumpMotion.current = { grounded: false, airborne: false, landing: 0 };
    };
    if (teleport) {
      if (activity?.kind === "car") activity.speed = 0;
      game.setActivity(null);
      activity = null;
      resetBody({ x: teleport.x, y: 2, z: teleport.z });
      yaw.current = yawTarget.current = 0;
      facing.current = Math.PI;
      if (model.current) model.current.rotation.y = facing.current;
      game.clearTeleport();
    }

    if (canMove && game.interactionRequested) {
      game.clearInteraction();
      if (activity) {
        const { x, z, yaw: rotation, kind } = activity;
        const forward = { x: Math.sin(rotation), z: Math.cos(rotation) };
        const right = { x: forward.z, z: -forward.x };
        const offsets = kind === "car"
          ? [[right.x * -1.63, right.z * -1.63], [right.x * 1.63, right.z * 1.63], [forward.x * -2.7, forward.z * -2.7]]
          : [[forward.x, forward.z], [forward.x + right.x * 0.72, forward.z + right.z * 0.72],
             [forward.x - right.x * 0.72, forward.z - right.z * 0.72]];
        const flags = rapier.QueryFilterFlags.EXCLUDE_SENSORS;
        const safe = offsets.map(([dx, dz]) => ({ x: x + dx, y: 0.95, z: z + dz })).find((candidate) =>
          !physics.intersectionWithShape(candidate, UPRIGHT, standingShape, flags, undefined, undefined, b),
        );
        if (safe) {
          if (activity.kind === "car") {
            activity.speed = 0;
            facing.current = rotation;
          }
          game.setActivity(null);
          activity = null;
          resetBody(safe);
        } else {
          game.setInteractionNotice("There’s no room to stand here.");
        }
      } else {
        const p = b.translation();
        const target = nearestInteraction(p.x, p.z);
        if (target?.kind === "neighbor") target.talk();
        if (target?.kind === "door") target.toggle();
        if (target?.kind === "bench" || target?.kind === "car") {
          activity = target;
          game.setActivity(activity);
          collider.current?.setEnabled(false);
          b.setGravityScale(0, true);
          b.setLinvel({ x: 0, y: 0, z: 0 }, true);
          if (activity.kind === "bench") {
            b.setTranslation({ x: activity.x, y: 1.01, z: activity.z }, true);
            facing.current = activity.yaw;
            if (model.current) model.current.rotation.y = activity.yaw;
          } else if (model.current) {
            model.current.visible = false;
          }
        }
      }
    }

    if (activity?.kind === "car") {
      yawTarget.current = activity.yaw + Math.PI;
      pitchTarget.current = 0.31;
    } else if (canMove) {
      if (keys.turnLeft) yawTarget.current += 2.2 * dt;
      if (keys.turnRight) yawTarget.current -= 2.2 * dt;
    }
    yaw.current = dampAngle(yaw.current, yawTarget.current, 18, 8, dt);
    pitch.current = THREE.MathUtils.damp(pitch.current, pitchTarget.current, 18, dt);

    const updateView = (p: { x: number; y: number; z: number }, heading: number) => {
      live.pos.set(p.x, p.y, p.z);
      live.yaw = yaw.current;
      head.set(p.x, p.y + (activity?.kind === "bench" ? 0.72 : 1.1), p.z);
      dir.set(Math.sin(yaw.current) * Math.cos(pitch.current), Math.sin(pitch.current), Math.cos(yaw.current) * Math.cos(pitch.current));
      const camWant = (camFar ? CAM_DIST * 1.9 : CAM_DIST) + (activity?.kind === "car" ? 2.7 : 0);
      let dist = camWant;
      const camRay = new rapier.Ray(head, dir);
      const camHit = physics.castRay(camRay, camWant, true, undefined, undefined, undefined, b);
      if (camHit) dist = Math.max(1.2, camHit.timeOfImpact - 0.3);
      camDist.current += (dist - camDist.current) * Math.min(1, dt * (dist < camDist.current ? 20 : 4));
      want.copy(head).addScaledVector(dir, camDist.current);
      if (want.y < 0.4) want.y = 0.4;
      if (teleport) camera.position.copy(want);
      else camera.position.lerp(want, 1 - Math.exp(-14 * dt));
      camera.lookAt(head);

      if (state.clock.elapsedTime - lastHud.current > 0.08) {
        lastHud.current = state.clock.elapsedTime;
        game.setPlayer({ x: p.x, z: p.z, yaw: yaw.current, heading });
      }
    };

    if (activity) {
      if (activity.kind === "bench") {
        rig.current?.pose(0, 0, state.clock.elapsedTime, true);
        human.current?.update(dt, 0, false, false, null, true);
      }
      updateView({ x: activity.x, y: activity.kind === "car" ? 0.75 : 1.01, z: activity.z }, activity.yaw);
      return;
    }

    let ix = 0;
    let iz = 0;
    if (canMove) {
      ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      iz = (keys.back ? 1 : 0) - (keys.forward ? 1 : 0);
    }
    const len = Math.hypot(ix, iz);
    const v = b.linvel();
    const speed = keys.sprint ? RUN_SPEED : WALK_SPEED;
    let vx = 0;
    let vz = 0;
    if (len > 0) {
      ix /= len;
      iz /= len;
      const c = Math.cos(yaw.current);
      const s = Math.sin(yaw.current);
      vx = (ix * c + iz * s) * speed;
      vz = (-ix * s + iz * c) * speed;
      facing.current = Math.atan2(vx, vz);
    }

    // Grounded if a short ray from the capsule centre hits something under the feet.
    const p = b.translation();
    const ray = new rapier.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = physics.castRay(ray, 1.01, true, undefined, undefined, undefined, b);
    const grounded = !!hit && v.y < 0.5;
    const previous = previousPosition.current;
    const distance = previous ? Math.hypot(p.x - previous.x, p.z - previous.z) : 0;
    previousPosition.current = (previous ?? new THREE.Vector3()).set(p.x, p.y, p.z);
    const groundSpeed = canMove && len > 0 && dt > 0 ? Math.min(distance / dt, RUN_SPEED * 1.15) : 0;

    const takeoff = canMove && keys.jump && grounded && !jumpHeld.current;
    const vy = takeoff ? JUMP : v.y;
    jumpHeld.current = !!keys.jump;

    const motion = jumpMotion.current;
    if (takeoff || (!grounded && motion.grounded)) {
      motion.airborne = true;
      motion.landing = 0;
    } else if (grounded && motion.airborne) {
      motion.airborne = false;
      motion.landing = LANDING_TIME;
    }
    motion.grounded = grounded && !takeoff;
    let jumpPhase: number | null = null;
    if (motion.airborne) {
      jumpPhase = 0.81 * THREE.MathUtils.clamp((JUMP - vy) / (2 * JUMP), 0, 1);
    } else if (motion.landing > 0) {
      jumpPhase = 0.81 + 0.19 * (1 - motion.landing / LANDING_TIME);
      motion.landing = Math.max(0, motion.landing - dt);
    }
    const response = len > 0 ? 14 : 20;
    b.setLinvel({
      x: THREE.MathUtils.damp(v.x, vx, response, dt),
      y: vy,
      z: THREE.MathUtils.damp(v.z, vz, response, dt),
    }, true);

    if (p.y < -25) {
      previousPosition.current = null;
      jumpMotion.current = { grounded: false, airborne: false, landing: 0 };
      b.setTranslation({ x: spawn[0], y: spawn[1], z: spawn[2] }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }

    // Character: turn toward travel, swing legs while moving.
    if (model.current) {
      model.current.rotation.y = dampAngle(model.current.rotation.y, facing.current, 13, 7, dt);
      const target = grounded ? Math.min(groundSpeed / WALK_SPEED * 0.75, 1) : 0;
      moveAmt.current = THREE.MathUtils.damp(moveAmt.current, target, 10, dt);
      if (grounded) stride.current += distance * 1.9;
      rig.current?.pose(stride.current, moveAmt.current, state.clock.elapsedTime);
      human.current?.update(dt, groundSpeed, grounded && !takeoff, Boolean(keys.sprint), jumpPhase);
    }

    updateView(p, model.current?.rotation.y ?? 0);
    const best = nearestInteraction(p.x, p.z);
    if (useGame.getState().nearby !== best) game.setNearby(best);
  });

  return (
    <RigidBody
      ref={body}
      colliders={false}
      position={spawn}
      enabledRotations={[false, false, false]}
      linearDamping={0.5}
      friction={0}
      ccd
    >
      <CapsuleCollider ref={collider} args={CAPSULE} mass={67.13} />
      <group ref={model} position-y={-0.9} rotation-y={Math.PI}>
        {HUMANS.length ? (
          <Suspense fallback={<Character ref={rig} look={PLAYER_LOOK} />}>
            <Human ref={human} id={HUMANS[0]} player />
          </Suspense>
        ) : (
          <Character ref={rig} look={PLAYER_LOOK} />
        )}
      </group>
    </RigidBody>
  );
}

"use client";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useKeyboardControls } from "@react-three/drei";
import { CapsuleCollider, RigidBody, useAfterPhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { currentBike, currentSpec, drive } from "./vehicles";
import { freeSeatsNear, occupied, sitting, type Seat } from "./seats";
import { CHUNK, CLOSET, POI_DOOR_OFFSET, cameraSkip, crowd, heldCamera, interactables, live, touch } from "./shared";
import { outfitById } from "./outfits";
import { H, inGarage, inHouse } from "./house";
import { EDGE, WATER, floorY, groundY, isUrban } from "./layout";
import { roomAt, seesStreet, showStreet } from "./sites";
import { shopRoomAt } from "./buildings/rooms";
import { useShopping } from "./buildings/shopping";
import { leaveTour, tourCamera } from "./tourCamera";
import Character, { PLAYER_LOOK, type CharacterHandle } from "./Character";
import { LANDING } from "./jumpMotion";
import Human, { HUMANS, PLAYER, PLAYER_SCALE, preloadHumans, seatStep, type HumanHandle } from "./Human";

preloadHumans();

// A jog by default and a sprint with Shift, close to the speeds the clips were made at, so feet do not skate.
const WALK = 3.4;
const RUN = 6.8;
const JUMP = 6.5;
const LANDING_TIME = 0.18; // s, the knees taking the landing
const CAPSULE: [number, number] = [0.5, 0.4];
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
// `?selfie` pulls the camera in close and low, for looking at the player's face in playtests;
// `?selfie=0.6` sets how close, in metres.
const SELFIE_Q = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("selfie") : null;
const SELFIE = SELFIE_Q !== null;
const CAM_DIST = SELFIE ? Number(SELFIE_Q) || 1.5 : 7;
const INTERACT_RADIUS = 3.2;
const TALK_RADIUS = 2.4;
const SIT_RADIUS = 1.6;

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
  const outfit = outfitById(useGame((s) => s.outfit)).variant;
  const body = useRef<RapierRigidBody>(null);
  const model = useRef<THREE.Group>(null);
  const rig = useRef<CharacterHandle>(null);
  const human = useRef<HumanHandle>(null);
  const stride = useRef(0);
  const moveAmt = useRef(0);
  const [, getKeys] = useKeyboardControls();
  const { rapier, world: physics } = useRapier();
  const { camera, gl, scene } = useThree();
  const yaw = useRef(0);
  const swim = useRef(0);
  const wasDriving = useRef(false);
  // After standing up, the capsule is set down clear of the seat a little ahead of where the clip
  // left the body; the body slides the difference over a few tenths of a second.
  const slide = useRef({ x: 0, z: 0 });
  const pitch = useRef(SELFIE ? -0.1 : 0.35);
  const indoorBlend = useRef(0);
  const slopeHold = useRef(false);
  const facing = useRef(Math.PI);
  const camDist = useRef(CAM_DIST);
  const lastHud = useRef(0);
  const jumpHeld = useRef(false);
  // You sat down or opened a shop's menu with a walking key still down: it does nothing until you let go,
  // or it would get you straight up again.
  const letGo = useRef(false);
  const wasShopping = useRef(false);
  /** In the air since a jump or a drop, for how long, and how much of the landing is left. */
  const air = useRef({ up: false, time: 0, landing: 0 });
  /** Ground speed after collisions, so legs stop when a wall stops you. */
  const moved = useRef(0);
  /** Velocity asked for, easing toward the keys, so you start and stop with some weight. */
  const drift = useRef({ x: 0, z: 0 });
  /** The vehicle you are in, kept for getting out of it. */
  const ride = useRef({ id: "", w: 0.9, l: 2.2 });
  const standingShape = useMemo(() => new rapier.Capsule(...CAPSULE), [rapier]);
  useAfterPhysicsStep(() => {
    const b = body.current;
    if (!b?.isEnabled()) return void (moved.current = 0);
    const v = b.linvel();
    moved.current = Math.hypot(v.x, v.z);
  });

  /** Beside a vehicle, on the driver's side if there is room: else the far side, behind, in front, or on its roof. */
  function wayOut(b: RapierRigidBody) {
    const { x, y, z } = drive.pos;
    const f = { x: Math.sin(drive.yaw), z: Math.cos(drive.yaw) };
    const { id, w, l } = ride.current;
    const side = Math.max(2, w + 0.9);
    const from = { x, y: y + 1.2, z };
    const notIt = (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { car?: string } | undefined)?.car !== id;
    const flags = rapier.QueryFilterFlags.EXCLUDE_SENSORS;
    for (const [dx, dz] of [[f.z * side, -f.x * side], [-f.z * side, f.x * side], [-f.x * (l + 0.9), -f.z * (l + 0.9)], [f.x * (l + 0.9), f.z * (l + 0.9)]]) {
      const to = { x: x + dx, y: y + 1.2, z: z + dz };
      // Room to stand, and nothing (a wall you would step through) in between.
      if (physics.intersectionWithShape(to, UPRIGHT, standingShape, flags, undefined, undefined, b, notIt)) continue;
      const reach = Math.hypot(dx, dz);
      if (physics.castRay(new rapier.Ray(from, { x: dx / reach, y: 0, z: dz / reach }), reach, true, flags, undefined, undefined, b, notIt)) continue;
      return to;
    }
    return { x, y: y + 3.2, z };
  }

  // For playtests: point the camera from a given yaw.
  useEffect(() => {
    Object.assign(window, {
      __camYaw: (y: number, p?: number) => {
        yaw.current = y;
        if (p !== undefined) pitch.current = p;
      },
      __scene: scene,
      // Hold the camera anywhere, looking at a point: [x, y, z, tx, ty, tz], or nothing to let go.
      __fly: (at?: number[]) => (live.fly = at ?? null),
    });
  }, [scene]);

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
      yaw.current -= e.movementX * 0.0028;
      pitch.current = THREE.MathUtils.clamp(pitch.current + e.movementY * 0.0022, -0.15, 1.2);
    };
    const onDown = () => {
      const s = useGame.getState();
      if (!s.started || s.openRef || s.overlay || touch.active) return;
      dragging = true;
      lockPointer(el);
    };
    const onUp = () => (dragging = false);
    // A page or a menu lets go of the mouse. When it closes, take it back, or looking round is dead until you click.
    const busy = () => {
      const s = useGame.getState();
      return s.openRef !== null || s.overlay !== null || s.wardrobe || useShopping.getState().shop !== null;
    };
    let had = false;
    let locked = false;
    const onLock = () => {
      const now = document.pointerLockElement === el;
      had = now || (locked && busy());
      locked = now;
    };
    const onChange = () => {
      if (!had || locked || busy()) return;
      had = false;
      lockPointer(el);
    };
    document.addEventListener("pointerlockchange", onLock);
    const offs = [useGame.subscribe(onChange), useShopping.subscribe(onChange)];
    el.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("mousemove", onMove);
    return () => {
      document.removeEventListener("pointerlockchange", onLock);
      offs.forEach((off) => off());
      el.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("mousemove", onMove);
    };
  }, [gl]);

  const head = new THREE.Vector3();
  const want = new THREE.Vector3();
  const dir = new THREE.Vector3();

  /** Out of the seat at once, for when something else moves you: travel, or getting into a car. */
  const dropSeat = (b: RapierRigidBody) => {
    if (!sitting.seat) return;
    occupied.delete(sitting.seat.id);
    sitting.seat = null;
    sitting.rising = 0;
    slide.current = { x: 0, z: 0 };
    model.current?.position.set(0, -0.9, 0);
    b.setEnabled(true);
    human.current?.release(0.1);
    useGame.getState().setSeated(false);
  };

  /** Nothing solid at head height between you and (x, z): what is behind a wall is out of reach. */
  const inSight = (p: { x: number; y: number; z: number }, x: number, z: number) => {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < 0.5) return true;
    const ray = new rapier.Ray({ x: p.x, y: p.y + 0.65, z: p.z }, { x: (x - p.x) / d, y: 0, z: (z - p.z) / d });
    return !physics.castRay(ray, d - 0.1, true, rapier.QueryFilterFlags.ONLY_FIXED);
  };

  /**
   * Where to stand on getting up: the nearest clear floor, in front if there is room. Most seats face a
   * desk or a table, and set down inside one the physics pushes you out through its top.
   */
  const standAt = (seat: Seat, step: number) => {
    const y = seat.y + 0.95;
    const body = new rapier.Capsule(0.5, 0.42);
    const level = { x: 0, y: 0, z: 0, w: 1 };
    let best = { x: seat.x + Math.sin(seat.yaw) * step, z: seat.z + Math.cos(seat.yaw) * step };
    let least = Infinity;
    for (let r = 0.8; r < 2; r += 0.15)
      for (let k = -12; k <= 12; k++) {
        const cost = r + Math.abs(k) * 0.05;
        if (cost >= least) continue;
        const a = seat.yaw + (k * Math.PI) / 12;
        const at = { x: seat.x + Math.sin(a) * r, y, z: seat.z + Math.cos(a) * r };
        if (physics.intersectionWithShape(at, level, body)) continue;
        if (!inSight({ x: seat.x, y, z: seat.z }, at.x, at.z)) continue;
        if (!physics.castRay(new rapier.Ray(at, { x: 0, y: -1, z: 0 }), 1.4, true)) continue; // no floor
        best = at;
        least = cost;
      }
    return best;
  };

  useFrame((state, dt) => {
    const b = body.current;
    if (!b) return;
    dt = Math.min(dt, 0.05);
    live.t += dt;
    const keys = getKeys();
    const { started, openRef, overlay, teleport, camFar, wardrobe, tour } = useGame.getState();
    const canMove = started && !openRef && !overlay && !wardrobe && !tour;
    const placed = !!teleport;
    if (teleport) {
      dropSeat(b);
      b.setTranslation({ x: teleport.x, y: teleport.y ?? 2, z: teleport.z }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      drift.current = { x: 0, z: 0 };
      air.current = { up: false, time: 0, landing: 0 };
      human.current?.jump(null);
      yaw.current = teleport.yaw ?? 0;
      useGame.getState().clearTeleport();
    }

    // In a car, the car drives the camera and the streaming position; the player rides along hidden.
    const inCar = useGame.getState().driving;
    if (inCar) {
      if (!wasDriving.current) {
        wasDriving.current = true;
        dropSeat(b);
        b.setEnabled(false);
        const { half } = currentSpec();
        ride.current = currentBike() ? { id: inCar, w: 0.4, l: 1.1 } : { id: inCar, w: half[0], l: half[2] };
        drift.current = { x: 0, z: 0 };
        air.current = { up: false, time: 0, landing: 0 };
        human.current?.jump(null);
        if (useGame.getState().nearby) useGame.getState().setNearby(null);
        // Sat behind the wheel, if this build has the pose; otherwise ride along hidden.
        if (currentBike()) {
          if (!human.current && model.current) model.current.visible = false;
          human.current?.helmet(currentBike()!.engine ? "#1b1d21" : null);
        } else {
          if (!human.current?.play("Drive", { loop: true, fade: 0.01 }) && model.current) model.current.visible = false;
          human.current?.tuckShins(true);
        }
      }
      const riding = currentBike();
      // In the driver's seat, following the car as drawn (its tilt too), so the head stays under the roof.
      const m = model.current;
      if (m?.visible && m.parent && drive.model) {
        drive.model.updateWorldMatrix(true, false);
        m.parent.updateWorldMatrix(true, false);
        const local = m.parent.matrixWorld.clone().invert().multiply(drive.model.matrixWorld);
        if (riding) human.current?.ride(drive.rider);
        m.position.set(...(riding ? ([0, 0, 0] as [number, number, number]) : currentSpec().seat)).applyMatrix4(local);
        m.quaternion.setFromRotationMatrix(local);
        human.current?.update(dt, 0);
      }
      return;
    }
    if (wasDriving.current) {
      // Step out facing the way the car faces.
      wasDriving.current = false;
      b.setEnabled(true);
      // Unless you are leaving for somewhere else (the tour), which has already placed you.
      if (!placed) {
        b.setTranslation(wayOut(b), true);
        yaw.current = drive.yaw + Math.PI;
      }
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      facing.current = drive.yaw;
      if (model.current) {
        model.current.visible = true;
        model.current.position.set(0, -0.9, 0);
        model.current.rotation.set(0, drive.yaw, 0);
      }
      human.current?.release(0.2);
      human.current?.tuckShins(false);
      human.current?.ride(null);
      human.current?.helmet(null);
      const persp = camera as THREE.PerspectiveCamera;
      persp.fov = 60;
      persp.updateProjectionMatrix();
    }

    const pushing = keys.forward || keys.back || keys.left || keys.right || keys.jump || (touch.active && Math.hypot(touch.mx, touch.my) > 0.3);
    const shopping = useShopping.getState().shop !== null;
    if (shopping && !wasShopping.current) letGo.current = true;
    wasShopping.current = shopping;
    if (!pushing) letGo.current = false;

    // Sitting down on a bench or chair: the capsule steps out of the world, the body sits on the seat.
    const g0 = useGame.getState();
    if (sitting.request) {
      const seat = sitting.request;
      sitting.request = null;
      if (!sitting.seat && !occupied.has(seat.id) && human.current?.has("Sit")) {
        occupied.set(seat.id, "player");
        sitting.seat = seat;
        sitting.since = live.t;
        sitting.stand = false;
        letGo.current = pushing;
        b.setEnabled(false);
        b.setTranslation({ x: seat.x, y: seat.y + (seat.lift ?? 0) + 0.9, z: seat.z }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        facing.current = seat.yaw;
        if (model.current) model.current.rotation.y = seat.yaw;
        // Back down onto the seat (when this build has the clip), then sit.
        if (!human.current.play("SitDown", { speed: 1.25, fade: 0.15, then: { name: "Sit", loop: true } })) human.current.play("Sit", { loop: true, fade: 0.35 });
        g0.setSeated(true);
        if (g0.nearSeat) g0.setNearSeat(null);
      }
    }
    const seat = sitting.seat;
    if (seat) {
      const wantsUp = sitting.stand || (canMove && live.t - sitting.since > 0.5 && pushing && !letGo.current);
      if (wantsUp && !sitting.rising) {
        // Stand up: the clip steps off the seat, then the capsule takes over where it ends.
        sitting.stand = false;
        const len = human.current?.play("StandUp", { speed: 1.4, fade: 0.01, hold: true }) ?? 0;
        sitting.rising = live.t + Math.max(0.01, len - 0.05);
      }
      if (sitting.rising && live.t >= sitting.rising) {
        sitting.seat = null;
        sitting.rising = 0;
        occupied.delete(seat.id);
        const step = seatStep("StandUp");
        const to = standAt(seat, step);
        b.setEnabled(true);
        b.setTranslation({ x: to.x, y: seat.y + 0.95, z: to.z }, true);
        if (step) slide.current = { x: seat.x + Math.sin(seat.yaw) * step - to.x, z: seat.z + Math.cos(seat.yaw) * step - to.z };
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        human.current?.release(0.01);
        g0.setSeated(false);
      }
    } else sitting.stand = false;
    const seated = !!sitting.seat;
    const sl = slide.current;
    if (model.current && (sl.x || sl.z)) {
      const k = Math.max(0, 1 - dt * 7);
      sl.x = Math.abs(sl.x * k) < 0.005 ? 0 : sl.x * k;
      sl.z = Math.abs(sl.z * k) < 0.005 ? 0 : sl.z * k;
      model.current.position.x = sl.x;
      model.current.position.z = sl.z;
    }

    // Arrow keys also turn the camera, for trackpads; a drag on the right of a touch screen too.
    if (canMove) {
      if (keys.turnLeft) yaw.current += 2.2 * dt;
      if (keys.turnRight) yaw.current -= 2.2 * dt;
      yaw.current -= touch.lookX * 0.006;
      pitch.current = THREE.MathUtils.clamp(pitch.current + touch.lookY * 0.004, -0.15, 1.2);
    }
    touch.lookX = touch.lookY = 0;

    let ix = 0;
    let iz = 0;
    let analog = 1;
    if (canMove && !seated && !letGo.current) {
      ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      iz = (keys.back ? 1 : 0) - (keys.forward ? 1 : 0);
      if (touch.active && !ix && !iz) {
        ix = touch.mx;
        iz = touch.my;
        analog = Math.min(1, Math.hypot(ix, iz));
      }
    }
    const len = Math.hypot(ix, iz);
    const v = b.linvel();
    const sprint = keys.sprint || (touch.active && touch.run);
    // Out of your depth you swim: the water carries you, slower than walking.
    const p = b.translation();
    const bed = groundY(p.x, p.z);
    const swimming = !seated && bed < WATER - 1 && p.y < WATER + 0.35;
    const speed = (sprint ? RUN : WALK) * analog * (swimming ? 0.55 : live.t < live.boost ? 1.22 : 1);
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
    const run = drift.current;
    const ease = len > 0 ? 14 : 20;
    vx = run.x = seated ? 0 : THREE.MathUtils.damp(run.x, vx, ease, dt);
    vz = run.z = seated ? 0 : THREE.MathUtils.damp(run.z, vz, ease, dt);

    // Grounded if a short ray from the capsule centre hits something under the feet.
    const ray = new rapier.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = physics.castRayAndGetNormal(ray, 1.15, true, undefined, undefined, undefined, b);
    const grounded = !!hit;

    let vy = v.y;
    // On a slope (the stair ramp, the porch ramps) walk along the surface and don't slide: a frictionless
    // capsule pushed into a 27° ramp stops at its foot, and left standing on it slides back down. The
    // ground is also sampled a little ahead, so the ramp is found before the capsule reaches it.
    const slopeOf = (h: typeof hit) => (h && h.normal.y > 0.6 && h.normal.y < 0.995 ? h.normal : null);
    let n = slopeOf(hit);
    if (!n && len > 0 && grounded) {
      const ahead = new rapier.Ray({ x: p.x + (vx / speed) * 0.45, y: p.y, z: p.z + (vz / speed) * 0.45 }, { x: 0, y: -1, z: 0 });
      n = slopeOf(physics.castRayAndGetNormal(ahead, 1.3, true, undefined, undefined, undefined, b));
    }
    const onSlope = !!n && grounded && vy < 1 && !swimming;
    if (onSlope && n) vy = -(n.x * vx + n.z * vz) / n.y;
    if (swimming) vy += (THREE.MathUtils.clamp((WATER - 0.12 + Math.sin(live.t * 1.7) * 0.05 - p.y) * 3, -2, 2) - vy) * Math.min(1, dt * 6);
    const held = onSlope || swimming;
    if (held !== slopeHold.current) {
      slopeHold.current = held;
      b.setGravityScale(held ? 0 : 1, true);
    }
    const takeoff = canMove && keys.jump && grounded && !swimming && !jumpHeld.current && !seated;
    if (takeoff) vy = JUMP;
    jumpHeld.current = !!keys.jump;
    // The sound has a far side to it: a little way out, the current turns you back.
    if (Math.abs(p.x) > EDGE && vx * p.x > 0) vx = 0;
    if (Math.abs(p.z) > EDGE && vz * p.z > 0) vz = 0;
    if (!seated) b.setLinvel({ x: vx, y: vy, z: vz }, true);

    // Fallen through the ground (it can load a moment after you do): back on top of it.
    // Under a city street there is hidden land to land on, waist-deep: that counts as through too.
    const street = isUrban(Math.round(p.x / CHUNK), Math.round(p.z / CHUNK));
    if (!seated && p.y < (street ? floorY(p.x, p.z) - 0.4 : bed - 1.5)) {
      b.setTranslation({ x: p.x, y: floorY(p.x, p.z) + 1.5, z: p.z }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }

    // The jump: up and over with the vertical speed, then the knees take the landing. A kerb is not a drop.
    const a = air.current;
    if (seated || swimming) Object.assign(a, { up: false, time: 0, landing: 0 });
    else if (takeoff) Object.assign(a, { up: true, time: 0, landing: 0 });
    else {
      a.time = grounded && !a.up ? 0 : a.time + dt;
      if (!grounded && a.time > 0.12) a.up = true;
      if (a.up && grounded && a.time > 0.1 && v.y < 0.5) Object.assign(a, { up: false, time: 0, landing: LANDING_TIME });
      else a.landing = Math.max(0, a.landing - dt);
    }
    human.current?.jump(
      a.up ? LANDING * THREE.MathUtils.clamp((JUMP - vy) / (2 * JUMP), 0, 1) : a.landing > 0 ? LANDING + (1 - LANDING) * (1 - a.landing / LANDING_TIME) : null,
    );
    const pace = Math.min(moved.current, Math.hypot(vx, vz));

    // Character: turn toward travel, swing legs while moving.
    if (model.current) {
      const cur = model.current.rotation.y;
      let d = facing.current - cur;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      model.current.rotation.y = cur + d * Math.min(1, dt * 12);
      const moving = len > 0 && (grounded || swimming || a.up) && !seated;
      // Swimming is the running clip laid flat, which reads as a crawl with the legs under water.
      swim.current += ((swimming ? (len > 0 ? 1.15 : 0.25) : 0) - swim.current) * Math.min(1, dt * 5);
      model.current.rotation.order = "YXZ";
      model.current.rotation.x = swim.current;
      if (!seated && !sl.x && !sl.z) model.current.position.y = -0.9 + 0.62 * Math.min(1, swim.current);
      const target = moving && pace > 0.3 ? (sprint ? 1 : 0.75) : 0;
      moveAmt.current += (target - moveAmt.current) * Math.min(1, dt * 10);
      // One full stride per ~1.6 m walked, so feet don't skate.
      stride.current += pace * dt * 1.9;
      rig.current?.pose(stride.current, moveAmt.current, state.clock.elapsedTime);
      human.current?.update(dt, moving ? pace : 0);
    }

    live.pos.set(p.x, p.y, p.z);
    live.yaw = yaw.current;
    live.speed = grounded && !seated ? pace : 0;

    // In the closet the camera swings round in front of you, low and close, like a mirror, and you
    // turn to face it; the picker covers the right of the screen, so you stand left of centre.
    if (wardrobe) {
      let d = CLOSET.viewYaw - yaw.current;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      yaw.current += d * Math.min(1, dt * 5);
      pitch.current += (0.06 - pitch.current) * Math.min(1, dt * 5);
      facing.current = CLOSET.viewYaw;
    }
    // Third-person camera, pulled in when a wall is between it and the player.
    head.set(p.x, p.y + (SELFIE ? 0.72 : wardrobe ? 0.55 : 1.1), p.z);
    if (wardrobe) head.add(new THREE.Vector3(Math.cos(yaw.current), 0, -Math.sin(yaw.current)).multiplyScalar(0.55));
    // Indoors (the house or the garage, roof off) the camera rises to look down over the walls, so a
    // small room never puts a wall between it and you.
    const indoor = !wardrobe && p.y < H.C2 + 1 && (inHouse(p.x, p.z) || inGarage(p.x, p.z));
    indoorBlend.current += ((indoor ? 1 : 0) - indoorBlend.current) * Math.min(1, dt * 3);
    const pt = pitch.current + (Math.max(pitch.current, 0.98) - pitch.current) * indoorBlend.current;
    dir.set(Math.sin(yaw.current) * Math.cos(pt), Math.sin(pt), Math.cos(yaw.current) * Math.cos(pt));
    const camWant = (wardrobe ? 2.7 : camFar ? CAM_DIST * 1.9 : CAM_DIST) * (1 - 0.15 * indoorBlend.current);
    let dist = camWant;
    let lift = 0;
    const camRay = new rapier.Ray({ x: head.x, y: head.y, z: head.z }, { x: dir.x, y: dir.y, z: dir.z });
    // Bodies in cameraSkip (the hidden upper floor, while you are downstairs) don't stop the camera.
    const camHit = physics.castRay(camRay, camWant, true, undefined, undefined, undefined, b, cameraSkip.size ? (c) => !cameraSkip.has(c.parent()?.handle ?? -1) : undefined);
    // Indoors the camera rides above the walls inside the house's outline (below), so walls don't stop it.
    if (camHit && indoorBlend.current < 0.5) {
      const toi = (camHit as unknown as { timeOfImpact?: number; toi?: number }).timeOfImpact ?? (camHit as unknown as { toi: number }).toi;
      // A shop's shelves stand closer than a landmark's walls: come in tighter there, and look over them.
      const shop = shopRoomAt(p.x, p.z);
      dist = Math.max(shop ? 0.6 : 1.2, toi - 0.3);
      if (shop) lift = Math.max(0, 1.5 - dist) * 0.5;
    }
    camDist.current += (dist - camDist.current) * Math.min(1, dt * (dist < camDist.current ? 20 : 4));
    want.copy(head).addScaledVector(dir, camDist.current);
    want.y += lift;
    if (indoorBlend.current > 0.01) {
      const g = inGarage(p.x, p.z);
      const m = 0.35;
      const [x0, x1, z0, z1] = g ? [H.X1, H.GX1, H.GZ0, H.Z1] : [H.X0, H.X1, H.Z0, H.Z1];
      const k = indoorBlend.current;
      want.x += (THREE.MathUtils.clamp(want.x, x0 + m, x1 - m) - want.x) * k;
      want.z += (THREE.MathUtils.clamp(want.z, z0 + m, z1 - m) - want.z) * k;
    }
    want.y = Math.max(want.y, WATER + 0.4, floorY(want.x, want.z) + 0.4);
    // Inside a landmark, the camera stays in the room (the open doorway would otherwise let it out).
    const room = roomAt(p.x, p.z);
    if (room) {
      want.x = THREE.MathUtils.clamp(want.x, room.x0 + 0.35, room.x1 - 0.35);
      want.z = THREE.MathUtils.clamp(want.z, room.z0 + 0.35, room.z1 - 0.35);
      want.y = Math.min(want.y, room.y1 - 0.3);
    }
    if (heldCamera(camera)) {
      // A playtest is holding it.
    } else if (tour) {
      // On the tour the camera looks at the building, not at you.
      tourCamera(camera as THREE.PerspectiveCamera, tour.stop, dt, state.size);
    } else {
      leaveTour(camera as THREE.PerspectiveCamera);
      camera.position.lerp(want, Math.min(1, dt * 14));
      camera.lookAt(head);
    }

    // In a landmark's room the street only shows through the doorway: leave it out when that isn't in view.
    live.room = room && "id" in room ? room.id : null;
    showStreet(!!tour || seesStreet(camera));

    // The nearest thing E could be for: something to read, open or buy, a free seat, or someone to talk to.
    // Whatever is behind a wall is skipped, and from a seat there is only getting up.
    type Near = { d: number; x: number; z: number; it?: (typeof interactables)[number]; seat?: string; npc?: number };
    const inReach: Near[] = [];
    if (!seated && !wardrobe) {
      const feet = p.y - 0.9;
      const add = (x: number, z: number, r: number, what: Partial<Near>) => {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < r) inReach.push({ d, x, z, ...what });
      };
      for (const it of interactables) if (it.y === undefined || Math.abs(feet - it.y) < 1.4) add(it.x, it.z, INTERACT_RADIUS, { it });
      crowd.forEach((c, i) => c.on && add(c.x, c.z, TALK_RADIUS, { npc: i }));
      if (human.current?.has("Sit")) for (const s of freeSeatsNear(p.x, feet, p.z, SIT_RADIUS)) add(s.x, s.z, SIT_RADIUS, { seat: s.id });
      inReach.sort((a, b) => a.d - b.d);
    }
    // A shut door is itself the wall in the way.
    const near = inReach.find((n) => n.it?.action === "door" || inSight(p, n.x, n.z));
    const g = useGame.getState();
    const [it, npc, seatId] = [near?.it ?? null, near?.npc ?? null, near?.seat ?? null];
    if (g.nearby !== it) g.setNearby(it);
    if (g.nearSeat !== seatId) g.setNearSeat(seatId);
    if (g.nearNpc !== npc) g.setNearNpc(npc);

    // HUD position at ~12 Hz.
    if (Math.abs(state.clock.elapsedTime - lastHud.current) > 0.08) { // the clock starts again from 0 after a pause
      lastHud.current = state.clock.elapsedTime;
      g.setPlayer({ x: p.x, z: p.z, yaw: yaw.current, heading: model.current?.rotation.y ?? 0 });
    }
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
      <CapsuleCollider args={CAPSULE} />
      <group ref={model} position-y={-0.9} rotation-y={Math.PI}>
        {HUMANS.length ? (
          <Suspense fallback={<Character ref={rig} look={PLAYER_LOOK} />}>
            <Human ref={human} id={PLAYER} scale={PLAYER_SCALE} variant={outfit} />
          </Suspense>
        ) : (
          <Character ref={rig} look={PLAYER_LOOK} />
        )}
      </group>
    </RigidBody>
  );
}

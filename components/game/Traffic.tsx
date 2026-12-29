"use client";
import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { CuboidCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { mulberry32 } from "@/lib/rng";
import { MOBILE, crowd, live, movers } from "./shared";
import { floorY } from "./layout";
import { BOX, ROADS, inTurn, lightsAt, onRoad, turnBetween, type Junction, type Road, type Spot, type Turn } from "./roads";
import { BIKES, PAINTS, SPECS, TAXI, currentBike, currentSpec, drive, type BikeSpec, type CarSpec } from "./vehicles";
import { registerLamp } from "./Lighting";
import { castFrom, vehicleNode } from "./rideModel";
import { poseBike, useBikeModel } from "./Bikes";
import Human, { HUMANS, type HumanHandle, type Variant } from "./Human";
import { variantFor } from "./Pedestrians";

/**
 * Traffic: cars, vans, trucks, a bus, motorcycles, scooters and bicycles that follow the streets in roads.ts.
 * They keep right, queue, stop at red lights and for people, give way at junctions, turn corners and pass
 * bicycles. There is a fixed number of them, and whoever is left far behind reappears on a road ahead of you.
 */

/** How far from you they go before they are moved somewhere useful, and the ring they reappear in. */
const FAR = MOBILE ? 115 : 175;
const RING = MOBILE ? [45, 100] : [70, 155];
/** Someone behind the wheel (or in the saddle): only near you, where you could see them. */
const DRIVER_NEAR = MOBILE ? 32 : 55;
const RIDER_NEAR = MOBILE ? 60 : 110;

type Occupant = { body: string; variant: Variant };
type Kind = { spec: string; color: string; cruise: number; who?: Occupant; helmet: string };

/** Who is out today. The first few are the mix a phone gets. */
const MIX = [
  "moraine", "bicycle", "canyon", "stockman", "pico", "tern", "citybus", "lasley", "bicycle", "wren", "kiri",
  "dray", "moraine", "bicycle", "bokaroo", "canyon", "phoenix", "wren", "tern", "doutrive", "stockman", "bicycle", "pico", "moraine",
];
const COLORS = [...PAINTS, "#eceae4", "#8f979c", "#22262b", "#9aa7ad"];
/** Metres per second they like to go; everything else about 11. */
const CRUISE: Record<string, number> = { bicycle: 4.6, pico: 9.5, wren: 12.5, citybus: 8.5, dray: 9, phoenix: 12.5, kiri: 12.5, bokaroo: 9.5 };

/** One vehicle's place in the world; plain numbers, moved by `Traffic` and drawn by the components below. */
type Agent = {
  i: number;
  kind: Kind;
  bike: BikeSpec | null;
  hl: number;
  hw: number;
  /** Metres to the right of the middle of the road it drives at, and where it is now (it moves over to pass bikes). */
  lane: number;
  lat: number;
  on: boolean;
  road: Road | null;
  next: Road | null;
  turn: Turn | null;
  turning: boolean;
  d: number;
  v: number;
  waited: number;
  /** Since when it has been giving way at a junction it could otherwise cross; 0 when it isn't. */
  held: number;
  /** The junction it may cross, or has not yet cleared. */
  holds: Junction | null;
  at: Spot;
  y: number;
  pitch: number;
  yaw: number;
  rate: number;
  rolled: number;
  braking: boolean;
  /** Just moved: put it there, don't slide it there. */
  jump: boolean;
};

/** Who is crossing each junction, from which road, going straight on or not, and since when. */
const crossing = new Map<Junction, Map<Agent, { from: Road; straight: boolean; t: number }>>();
const letGo = (a: Agent) => {
  if (a.holds) crossing.get(a.holds)?.delete(a);
  a.holds = null;
};
const axisOf = (r: Road, atEnd: boolean): "x" | "z" => {
  const s = onRoad(r, atEnd ? r.len : 0, 0, { x: 0, z: 0, tx: 0, tz: 0 });
  return Math.abs(s.tx) > Math.abs(s.tz) ? "x" : "z";
};
function mayCross(a: Agent, j: Junction) {
  if (j.lights) {
    const shows = lightsAt(axisOf(a.road!, true), live.t);
    if (shows !== "go") return false;
  }
  let all = crossing.get(j);
  if (!all) crossing.set(j, (all = new Map()));
  for (const [b, h] of all) {
    if (live.t - h.t > 14) {
      all.delete(b);
      continue;
    }
    if (b === a || h.from === a.road) continue;
    const facing = h.from.from !== a.road!.from && axisOf(h.from, true) === axisOf(a.road!, true);
    if (facing && h.straight && a.turn!.straight) continue;
    // Given up being polite after a while.
    a.held ||= live.t;
    if (live.t - a.held < 9) return false;
  }
  all.set(a, { from: a.road!, straight: a.turn!.straight, t: live.t });
  letGo(a);
  a.holds = j;
  a.held = 0;
  return true;
}

function goOn(a: Agent, road: Road, r: () => number) {
  a.road = road;
  const ways = road.to.out.filter((o) => o !== road.back);
  // Straight on more often than not; nothing wider than a van takes the lake road.
  const fit = a.hw > 1.05 ? ways.filter((w) => !w.points) : ways;
  const from = fit.length ? fit : ways;
  const ahead = from.find((w) => turnBetween(road, w, 0).straight);
  a.next = ahead && r() < 0.5 ? ahead : from[Math.floor(r() * from.length)];
  a.turn = turnBetween(road, a.next, a.lane);
}

const tmp: Spot = { x: 0, z: 0, tx: 0, tz: 0 };
/** Find it a stretch of road out of your sight but not far away. */
function placeSomewhere(a: Agent, all: Agent[], r: () => number, view: THREE.Vector3 | null, eye: THREE.Vector3) {
  for (let k = 0; k < 6; k++) {
    const road = ROADS[Math.floor(r() * ROADS.length)];
    if (road.points && a.hw > 1.05) continue;
    const d = BOX + 1 + a.hl + r() * Math.max(0, road.len - 2 * BOX - 10 - 2 * a.hl);
    onRoad(road, d, a.lane, tmp);
    const dist = Math.hypot(tmp.x - live.pos.x, tmp.z - live.pos.z);
    if (dist > RING[1] || dist < (view ? RING[0] : 14)) continue;
    // Never pop up in front of the camera, unless it is far enough off to miss.
    const ex = tmp.x - eye.x;
    const ez = tmp.z - eye.z;
    if (view && dist < RING[1] * 0.8 && (ex * view.x + ez * view.z) / (Math.hypot(ex, ez) || 1) > 0.35) continue;
    if (all.some((b) => b !== a && b.on && Math.hypot(b.at.x - tmp.x, b.at.z - tmp.z) < 13 + b.hl + a.hl)) continue;
    letGo(a);
    goOn(a, road, r);
    Object.assign(a, { d, turning: false, on: true, jump: true, waited: 0, held: 0, lat: a.lane, v: Math.min(a.kind.cruise, road.limit) * 0.8, rate: 0, pitch: 0 });
    Object.assign(a.at, tmp);
    a.yaw = Math.atan2(tmp.tx, tmp.tz);
    a.y = floorY(tmp.x, tmp.z);
    return true;
  }
  return false;
}

const BRAKE = 3.2;
/** The fastest it may go and still stop (or slow to `end`) within `gap` metres. */
const within = (gap: number, end = 0) => Math.sqrt(Math.max(0, end * end + 2 * BRAKE * Math.max(0, gap)));

function step(a: Agent, all: Agent[], dt: number, r: () => number, you: { hl: number; hw: number }) {
  const road = a.road!;
  const { x, z, tx, tz } = a.at;
  let want = Math.min(a.kind.cruise, road.limit);
  let passing = 0;
  /** Something at (ox, oz), this long and wide, going this way: keep behind it. */
  const mind = (ox: number, oz: number, hl: number, hw: number, along: number, room: number) => {
    const dx = ox - x;
    const dz = oz - z;
    const ahead = dx * tx + dz * tz;
    if (ahead < 0.2 || ahead > 34) return;
    if (Math.abs(dx * tz - dz * tx) > a.hw + hw + 0.2) return;
    want = Math.min(want, within(ahead - a.hl - hl - room, Math.max(0, along)));
  };
  for (const b of all) {
    if (b === a || !b.on) continue;
    const dx = b.at.x - x;
    const dz = b.at.z - z;
    if (dx * dx + dz * dz > 1200) continue;
    const same = b.at.tx * tx + b.at.tz * tz;
    if (b.bike && !a.bike && same > 0.9 && !a.turning) {
      // A slower rider by the kerb: move out and go round, leaving them room.
      const ahead = dx * tx + dz * tz;
      if (ahead > -a.hl - 3 && ahead < 15 + a.hl && b.v < a.v + 1 && b.lat > 2.6) passing = Math.max(passing, a.lane - (b.lat - b.hw - 0.4 - a.hw));
    }
    if (same < -0.4) continue; // oncoming, in its own lane
    // Two that meet at a corner: one of them gives way.
    if (Math.abs(same) <= 0.4 && (a.i < b.i || dx * tx + dz * tz > a.hl + b.hl + 5)) continue;
    mind(b.at.x, b.at.z, Math.abs(same) > 0.4 ? b.hl : b.hw, Math.abs(same) > 0.4 ? b.hw : b.hl, b.v * same, 1.8);
  }
  mind(live.pos.x, live.pos.z, you.hl, you.hw, drive.id ? drive.speed * (Math.sin(drive.yaw) * tx + Math.cos(drive.yaw) * tz) : 0, 2.2);
  for (const c of crowd) if (c?.on && Math.abs(c.x - x) + Math.abs(c.z - z) < 24) mind(c.x, c.z, 0.4, 0.5, 0, 2);

  if (!a.turning) {
    const turnV = a.turn!.straight ? want : a.bike ? 4 : a.hw > 1.05 ? 4.2 : 5.6;
    want = Math.min(want, within(road.len - BOX - a.d, turnV));
    // The stop line. Ask to cross a little before braking for it would show.
    const line = road.len - 7.7 - a.hl - a.d;
    const j = road.to;
    if (a.holds !== j) {
      const past = line < -1.5; // over the line already: clear the junction
      if (line < (a.v * a.v) / (2 * BRAKE) + 5 && !(past ? mayCross(a, j) || a.waited > 3 : mayCross(a, j))) want = Math.min(want, within(line - 0.3));
    }
  }

  const accel = a.bike ? (a.bike.engine ? 3.4 : 1.3) : a.hw > 1.05 ? 1.5 : 2.6;
  const dv = THREE.MathUtils.clamp(want - a.v, -7 * dt, accel * dt);
  a.braking = dv < -1.2 * dt || (want < 0.3 && a.v < 0.6);
  a.v = Math.max(0, a.v + dv);
  a.waited = a.v < 0.4 ? a.waited + dt : 0;
  const move = a.v * dt;
  a.d += move;
  a.rolled += move;
  // Back into its own lane before a corner.
  const clear = !a.turning && road.len - BOX - a.d > 9 ? Math.max(0, Math.min(1.1, passing)) : 0;
  a.lat += THREE.MathUtils.clamp(a.lane - clear - a.lat, -1.1 * dt, 1.1 * dt) * Math.min(1, a.v / 3);

  if (a.turning && a.d >= a.turn!.len) {
    const over = a.d - a.turn!.len;
    a.turning = false;
    goOn(a, a.next!, r);
    a.d = BOX + over;
  } else if (!a.turning && a.d >= road.len - BOX) {
    a.d -= road.len - BOX;
    a.turning = true;
  }
  if (a.holds && !a.turning && a.holds !== a.road!.to && a.d > BOX + a.hl + 0.5) letGo(a);

  if (a.turning) inTurn(a.turn!, a.d, a.at);
  else onRoad(a.road!, a.d, a.lat, a.at);
  const yaw = Math.atan2(a.at.tx, a.at.tz);
  const turned = Math.atan2(Math.sin(yaw - a.yaw), Math.cos(yaw - a.yaw));
  a.rate += (turned / Math.max(dt, 0.001) - a.rate) * Math.min(1, dt * 6);
  a.yaw = yaw;
  // Stand it on the road under each axle.
  const h = a.hl * 0.62;
  const front = floorY(a.at.x + a.at.tx * h, a.at.z + a.at.tz * h);
  const rear = floorY(a.at.x - a.at.tx * h, a.at.z - a.at.tz * h);
  a.y += ((front + rear) / 2 - a.y) * Math.min(1, dt * 14);
  a.pitch += (Math.atan2(front - rear, 2 * h) - a.pitch) * Math.min(1, dt * 10);
}

/* ---------- Drawing one ---------- */

/** Someone behind the wheel. */
function Driver({ spec, who }: { spec: CarSpec; who: Occupant }) {
  const human = useRef<HumanHandle>(null);
  const frames = useRef(0);
  const variant = useMemo(() => ({ ...who.variant, height: Math.min(1, who.variant.height) }), [who]); // hair clear of the roof
  useFrame(() => {
    const h = human.current;
    if (!h || frames.current > 3) return; // sat still from then on: no need to animate it
    if (!frames.current++) {
      h.play("Drive", { loop: true, fade: 0.01 });
      h.tuckShins(true);
    }
    h.update(0.05, 0);
  });
  return (
    <group position={spec.seat}>
      <Suspense fallback={null}>
        <Human ref={human} id={who.body} variant={variant} />
      </Suspense>
    </group>
  );
}

/** Someone in the saddle, holding the bars; on a bicycle their legs go round. */
function Rider({ who, helmet, model, a }: { who: Occupant; helmet: string | null; model: ReturnType<typeof useBikeModel>; a: Agent }) {
  const human = useRef<HumanHandle>(null);
  const frames = useRef(0);
  useFrame(() => {
    const h = human.current;
    if (!h) return;
    if (!frames.current++) {
      h.ride(model.pose);
      h.helmet(helmet);
    }
    if (frames.current < 4 || (model.crank && a.v > 0.2) || Math.abs(a.rate) > 0.15) h.update(0.05, 0);
  });
  return (
    <Suspense fallback={null}>
      <Human ref={human} id={who.body} variant={who.variant} />
    </Suspense>
  );
}

const turnY = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
/** Move the body to where the agent is, and tell the component when the player comes near enough to see who drives. */
function useFollow(a: Agent, body: RefObject<RapierRigidBody | null>, shown: RefObject<THREE.Group | null>, near: number, hideFar = false) {
  const [close, setClose] = useState(false);
  const was = useRef(false);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    if (shown.current) shown.current.visible = a.on && (was.current || !hideFar);
    if (!a.on) return b.setTranslation({ x: a.i * 6, y: -60, z: 0 }, false);
    const at = { x: a.at.x, y: a.y, z: a.at.z };
    const q = turnY.setFromAxisAngle(Y, a.yaw).multiply(tilt.setFromAxisAngle(X, -a.pitch));
    if (a.jump) {
      b.setTranslation(at, true);
      b.setRotation(q, true);
      a.jump = false;
    }
    b.setNextKinematicTranslation(at);
    b.setNextKinematicRotation(q);
    const d = Math.hypot(at.x - live.pos.x, at.z - live.pos.z);
    const now = d < (was.current ? near + 12 : near);
    if (now !== was.current) setClose((was.current = now));
  });
  return close;
}

/** One of the city's cars with its own paint, its wheels by name so they can roll, and its brake lights. */
function useTrafficCar(spec: CarSpec, color: string) {
  const { scene } = useGLTF(spec.file);
  return useMemo(() => {
    const c = vehicleNode(scene, spec.node).clone(true);
    c.position.set(0, 0, 0);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
    const tail: THREE.MeshStandardMaterial[] = [];
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      const name = `${o.name} ${mat.name ?? ""}`;
      if (mat.name?.includes(spec.paint)) m.material = paint;
      else if (/Headlight|head_?light/i.test(name)) {
        const h = mat.clone();
        h.toneMapped = false;
        m.material = h;
        registerLamp(h, 2.5);
      } else if (/Taillight|tail_?light|brake_?light/i.test(name)) {
        const t = mat.clone();
        t.toneMapped = false;
        t.emissive.set("#ff1a0a");
        m.material = t;
        tail.push(t);
      }
    });
    castFrom(scene, spec.node, c);
    const wheels = spec.wheelNodes.map((n) => c.getObjectByName(n)).filter((w): w is THREE.Object3D => !!w);
    return { root: c, wheels, tail };
  }, [scene, spec, color]);
}

function TrafficCar({ a }: { a: Agent }) {
  const spec = SPECS[a.kind.spec];
  const body = useRef<RapierRigidBody>(null);
  const shown = useRef<THREE.Group>(null);
  const model = useTrafficCar(spec, a.kind.color);
  const near = useFollow(a, body, shown, DRIVER_NEAR);
  useFrame(() => {
    if (!a.on) return;
    const wheelbase = spec.wheels[0][2] - spec.wheels[2][2];
    const steer = THREE.MathUtils.clamp(Math.atan((a.rate * wheelbase) / Math.max(a.v, 1.5)), -0.6, 0.6);
    model.wheels.forEach((w, i) => w.rotation.set(a.rolled / spec.radius, i < 2 ? steer : 0, 0, "YXZ"));
    for (const t of model.tail) t.emissiveIntensity = a.braking ? 3.5 : 0.35;
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[a.i * 6, -60, 0]}>
      <CuboidCollider args={[spec.half[0], spec.half[1], spec.half[2]]} position={[0, spec.boxY, 0]} />
      <group ref={shown} visible={false}>
        <primitive object={model.root} />
        {near && a.kind.who && <Driver spec={spec} who={a.kind.who} />}
      </group>
    </RigidBody>
  );
}

function TrafficBike({ a, spec }: { a: Agent; spec: BikeSpec }) {
  const body = useRef<RapierRigidBody>(null);
  const shown = useRef<THREE.Group>(null);
  const model = useBikeModel(spec, a.kind.color);
  const near = useFollow(a, body, shown, RIDER_NEAR, true); // no riderless bikes in the distance
  const lean = useRef(0);
  useFrame((_, raw) => {
    const g = shown.current;
    if (!a.on || !g) return;
    lean.current += (THREE.MathUtils.clamp(Math.atan((a.v * a.rate) / 9.8), -0.5, 0.5) - lean.current) * Math.min(1, raw * 6);
    g.rotation.z = -lean.current;
    const steer = THREE.MathUtils.clamp(Math.atan((a.rate * spec.wheelbase) / Math.max(a.v, 1)), -0.5, 0.5);
    poseBike(model, spec, steer, a.rolled, a.rolled / spec.radius / 2.5);
    for (const t of model.tail) t.emissiveIntensity = a.braking ? 3.5 : 0.35;
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[a.i * 6, -60, 0]}>
      <CuboidCollider args={[0.25, 0.75, spec.long]} position={[0, 0.8, 0]} />
      <group ref={shown} visible={false}>
        <primitive object={model.root} />
        {near && a.kind.who && <Rider who={a.kind.who} helmet={a.kind.helmet || null} model={model} a={a} />}
      </group>
    </RigidBody>
  );
}

export default function Traffic({ count = 24 }: { count?: number }) {
  const { camera } = useThree();
  const agents = useMemo(() => {
    const r = mulberry32(99);
    return Array.from({ length: count }, (_, i): Agent => {
      const spec = MIX[i % MIX.length];
      const bike = BIKES[spec] ?? null;
      const car = SPECS[spec];
      const kind: Kind = {
        spec,
        color: spec === "canyon" ? TAXI : spec === "citybus" ? "#1f6f63" : spec === "dray" || spec === "tern" ? ["#eceae4", "#2a5d8c", "#d9dbd6"][Math.floor(r() * 3)] : COLORS[Math.floor(r() * COLORS.length)],
        cruise: (CRUISE[spec] ?? 11) * (0.92 + r() * 0.16),
        who: HUMANS.length ? { body: HUMANS[Math.floor(r() * HUMANS.length)], variant: variantFor(r) } : undefined,
        helmet: bike && (bike.engine || r() < 0.6) ? ["#1b1d21", "#e8e4dc", "#b01e23", "#1d4f91"][Math.floor(r() * 4)] : "",
      };
      const hw = bike ? 0.35 : car.half[0] / 0.9;
      const lane = bike && !bike.engine ? 3.15 : bike ? 1.9 : 1.72;
      return {
        i, kind, bike, hw, hl: bike ? bike.long : car.half[2] / 0.97, lane, lat: lane, on: false, road: null, next: null, turn: null, turning: false,
        d: 0, v: 0, waited: 0, held: 0, holds: null, at: { x: 0, z: 0, tx: 0, tz: 1 }, y: 0, pitch: 0, yaw: 0, rate: 0, rolled: 0, braking: false, jump: false,
      };
    });
  }, [count]);

  const last = useRef(live.t);
  const rnd = useMemo(() => mulberry32(7), []);
  /** Where you were last frame: a jump across the map (the map, the tour) fills the streets afresh. */
  const were = useRef<THREE.Vector3 | null>(null);
  const view = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const dt = Math.min(0.1, Math.max(0, live.t - last.current));
    last.current = live.t;
    camera.getWorldDirection(view);
    if (!were.current || were.current.distanceTo(live.pos) > 60) {
      // Just arrived: fill the streets round you, in plain sight.
      for (const a of agents) {
        if (a.on && Math.hypot(a.at.x - live.pos.x, a.at.z - live.pos.z) < RING[1]) continue;
        a.on = false;
        for (let k = 0; k < 12 && !placeSomewhere(a, agents, rnd, null, camera.position); k++);
      }
    }
    (were.current ??= new THREE.Vector3()).copy(live.pos);
    if (!dt) return;
    const bike = currentBike();
    const spec = currentSpec();
    const you = !drive.id ? { hl: 0.5, hw: 0.45 } : bike ? { hl: bike.long, hw: 0.4 } : { hl: spec.half[2], hw: spec.half[0] };
    for (const a of agents) {
      const far = Math.hypot(a.at.x - live.pos.x, a.at.z - live.pos.z);
      if (!a.on || far > FAR || (a.waited > 25 && far > 60)) {
        if (!placeSomewhere(a, agents, rnd, view, camera.position) && a.on && far > FAR) {
          letGo(a);
          a.on = false;
        }
      }
      if (a.on) step(a, agents, dt, rnd, you);
      const m = (movers[a.i] ??= { x: 0, z: 0, vx: 0, vz: 0, on: false });
      m.x = a.at.x;
      m.z = a.at.z;
      m.vx = a.at.tx * a.v;
      m.vz = a.at.tz * a.v;
      m.on = a.on;
    }
  }, -1);
  useEffect(() => {
    Object.assign(window, { __traffic: agents });
    return () => {
      crossing.clear();
      movers.length = 0;
    };
  }, [agents]);

  return (
    <>
      {agents.map((a) => (a.bike ? <TrafficBike key={a.i} a={a} spec={a.bike} /> : <TrafficCar key={a.i} a={a} />))}
    </>
  );
}

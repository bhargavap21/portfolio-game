import * as THREE from "three";
import { world } from "@/lib/content";
import { floorY } from "./layout";

/**
 * A drivable car: where its model is, where its wheels sit, and how it drives.
 * Model space: the car faces +z, x is its width, y is up, ground at y = 0.
 */
export type CarSpec = {
  id: string;
  name: string;
  file: string;
  /** Node in the file holding the whole car (body and wheels). */
  node: string;
  /** Names of the wheel nodes, front-left, front-right, rear-left, rear-right; empty if baked into the body. */
  wheelNodes: string[];
  /** Wheel centres at ride height, same order. */
  wheels: [number, number, number][];
  radius: number;
  /** Chassis box half extents and the height of its centre. */
  half: [number, number, number];
  boxY: number;
  /** Where the driver's root goes, in model space. The hips end up 0.6 m above it, the top of the hair 1.37 m. */
  seat: [number, number, number];
  mass: number;
  /** Peak engine torque (N·m) and where it peaks. */
  torque: number;
  peakRpm: number;
  redline: number;
  gears: number[];
  final: number;
  drive: "rwd" | "fwd" | "awd";
  grip: number;
  maxSteer: number;
  /** Paint materials (by name prefix) that take the car's colour. */
  paint: string;
};

/** Measured by blender/cars.py: wheel centres (FL, FR, RL, RR), wheel radius, body half extents, roof height.
 * `seat` is set from the cabin: behind the steering wheel, on the cushion, hair clear of the roof lining. */
type Measured = { wheels: [number, number, number][]; radius: number; half: [number, number, number]; height: number; seat: [number, number, number] };

type Handling = Omit<CarSpec, "id" | "name" | "file" | "node" | "wheelNodes" | "wheels" | "radius" | "half" | "boxY" | "seat" | "paint">;

function car(id: string, name: string, m: Measured, h: Handling, file = "/models/cars.glb"): CarSpec {
  // Chassis box: from just above the hubs to below the roof line (the cabin is narrower than the body).
  const bottom = m.radius + 0.08;
  const top = m.height * 0.8;
  return {
    id,
    name,
    file,
    node: `car_${id}`,
    wheelNodes: ["FL", "FR", "RL", "RR"].map((k) => `${id}_Wheel_${k}`),
    wheels: m.wheels,
    radius: m.radius,
    half: [m.half[0] * 0.9, (top - bottom) / 2, m.half[2] * 0.97],
    boxY: (top + bottom) / 2,
    seat: m.seat,
    paint: `Paint_${id}`,
    ...h,
  };
}

export const SPECS: Record<string, CarSpec> = {
  // Light 80s coupé: revs high, rear drive, easy to slide.
  kiri: car(
    "kiri",
    "Kiri '86",
    { wheels: [[0.71, 0.286, 1.323], [-0.711, 0.285, 1.323], [0.71, 0.286, -1.136], [-0.711, 0.285, -1.136]], radius: 0.286, half: [0.88, 0.582, 2.157], height: 1.319, seat: [0.35, -0.11, 0.05] },
    { mass: 1000, torque: 210, peakRpm: 6200, redline: 7800, gears: [3.6, 2.2, 1.6, 1.25, 1.0, 0.82], final: 4.3, drive: "rwd", grip: 1.4, maxSteer: 0.62 },
  ),
  // Early-70s muscle car: big torque low down, heavy, loose at the rear.
  phoenix: car(
    "phoenix",
    "Phoenix 455 '71",
    { wheels: [[0.856, 0.327, 1.498], [-0.857, 0.325, 1.498], [0.856, 0.327, -1.242], [-0.857, 0.325, -1.242]], radius: 0.322, half: [1.044, 0.602, 2.445], height: 1.331, seat: [0.4, -0.13, -0.08] },
    { mass: 1600, torque: 560, peakRpm: 3400, redline: 5800, gears: [2.8, 1.9, 1.35, 1.0], final: 3.2, drive: "rwd", grip: 1.25, maxSteer: 0.56 },
  ),
  // Tiny 60s city car: front drive, quick to turn, slow in a straight line.
  lasley: car(
    "lasley",
    "Lasley '67",
    { wheels: [[0.619, 0.236, 1.037], [-0.619, 0.236, 1.037], [0.619, 0.236, -0.983], [-0.619, 0.236, -0.983]], radius: 0.236, half: [0.737, 0.596, 1.562], height: 1.324, seat: [0.35, -0.15, -0.02] },
    { mass: 700, torque: 120, peakRpm: 4800, redline: 6800, gears: [3.3, 2.1, 1.4, 1.0], final: 3.9, drive: "fwd", grip: 1.35, maxSteer: 0.66 },
  ),
  // 60s camper van: tall, soft, and in no hurry.
  bokaroo: car(
    "bokaroo",
    "Bokaroo '67",
    { wheels: [[0.78, 0.394, 1.425], [-0.785, 0.384, 1.425], [0.78, 0.394, -1.188], [-0.785, 0.384, -1.188]], radius: 0.389, half: [1.106, 0.852, 2.294], height: 1.95, seat: [0.42, 0.42, -0.02] },
    { mass: 1400, torque: 190, peakRpm: 3200, redline: 5200, gears: [3.8, 2.1, 1.3, 0.9], final: 4.4, drive: "rwd", grip: 1.1, maxSteer: 0.55 },
  ),
  // Late-70s rally car with a roll cage: all-wheel drive, the most grip in town.
  doutrive: car(
    "doutrive",
    "Doutrive '78",
    { wheels: [[0.728, 0.287, 1.402], [-0.728, 0.286, 1.402], [0.728, 0.287, -1.325], [-0.728, 0.286, -1.325]], radius: 0.286, half: [0.873, 0.612, 2.352], height: 1.393, seat: [0.34, -0.15, 0.03] },
    { mass: 1100, torque: 330, peakRpm: 5600, redline: 7600, gears: [3.3, 2.2, 1.6, 1.25, 1.0, 0.85], final: 4.1, drive: "awd", grip: 1.55, maxSteer: 0.6 },
  ),
  // 70s taxi: a big soft sedan with a lazy V8.
  canyon: car(
    "canyon",
    "Canyon '75 Taxi",
    { wheels: [[0.804, 0.362, 1.78], [-0.804, 0.359, 1.78], [0.804, 0.362, -1.413], [-0.804, 0.359, -1.413]], radius: 0.36, half: [1.065, 0.838, 2.653], height: 1.826, seat: [0.4, 0.23, 0.35] },
    { mass: 1750, torque: 420, peakRpm: 3000, redline: 5400, gears: [2.5, 1.5, 1.0], final: 3.1, drive: "rwd", grip: 1.15, maxSteer: 0.54 },
  ),
};

// Made by blender/rides.py, which sets these measurements.
const RIDES = "/models/rides.glb";
const four = (track: number, front: number, rear: number, r: number): Measured["wheels"] => [[track, r, front], [-track, r, front], [track, r, rear], [-track, r, rear]];
Object.assign(SPECS, {
  // A family 4x4: tall, sure-footed, all four wheels driven.
  moraine: car(
    "moraine",
    "Moraine 4x4",
    { wheels: four(0.8, 1.42, -1.38, 0.37), radius: 0.37, half: [0.95, 0.72, 2.34], height: 1.8, seat: [0.4, 0.2, -0.02] },
    { mass: 1900, torque: 430, peakRpm: 3200, redline: 5600, gears: [3.6, 2.1, 1.45, 1.1, 0.86], final: 3.5, drive: "awd", grip: 1.3, maxSteer: 0.58 },
    RIDES,
  ),
  // A working pickup, light at the back when there's nothing in the bed.
  stockman: car(
    "stockman",
    "Stockman pickup",
    { wheels: four(0.8, 1.72, -1.62, 0.39), radius: 0.39, half: [0.96, 0.75, 2.7], height: 1.83, seat: [0.4, 0.26, 0.02] },
    { mass: 1800, torque: 460, peakRpm: 3000, redline: 5200, gears: [3.4, 2.0, 1.35, 1.0], final: 3.5, drive: "rwd", grip: 1.2, maxSteer: 0.56 },
    RIDES,
  ),
  // The delivery van that is always in a hurry.
  tern: car(
    "tern",
    "Tern van",
    { wheels: four(0.84, 1.72, -1.55, 0.35), radius: 0.35, half: [0.99, 1.0, 2.62], height: 2.36, seat: [0.45, 0.34, 0.75] },
    { mass: 1900, torque: 350, peakRpm: 2800, redline: 4800, gears: [3.9, 2.2, 1.4, 1.0, 0.8], final: 3.9, drive: "fwd", grip: 1.15, maxSteer: 0.6 },
    RIDES,
  ),
  // A box truck: slow to start, slower to stop.
  dray: car(
    "dray",
    "Dray box truck",
    { wheels: four(0.93, 2.35, -1.95, 0.44), radius: 0.44, half: [1.12, 1.3, 3.35], height: 3.0, seat: [0.5, 0.68, 2.12] },
    { mass: 4500, torque: 900, peakRpm: 2200, redline: 3600, gears: [5.2, 3.0, 1.9, 1.35, 1.0], final: 4.6, drive: "rwd", grip: 1.0, maxSteer: 0.6 },
    RIDES,
  ),
  // The city bus. Mind the corners.
  citybus: car(
    "citybus",
    "City bus",
    { wheels: four(1.06, 3.35, -2.75, 0.48), radius: 0.48, half: [1.25, 1.35, 5.2], height: 3.0, seat: [0.7, 0.53, 3.87] },
    { mass: 9000, torque: 1700, peakRpm: 1900, redline: 3000, gears: [4.6, 2.7, 1.7, 1.2, 0.9], final: 5.4, drive: "rwd", grip: 0.95, maxSteer: 0.66 },
    RIDES,
  ),
} satisfies Record<string, CarSpec>);

export const CAR_IDS = Object.keys(SPECS);

/* ---------- Two wheels ---------- */

/** Bicycles, scooters and motorcycles (Bikes.tsx). Points are [x, y, z] in the bike's own space, which faces +z. */
export type BikeSpec = {
  id: string;
  name: string;
  /** Node in rides.glb; its parts are `<id>_Steer`, `<id>_Wheel_F`, `<id>_Wheel_R` and, on a bicycle, `<id>_Crank`. */
  node: string;
  radius: number;
  wheelbase: number;
  /** Half length and handlebar height, for its collider. */
  long: number;
  /** Where the rider's hips go, their left hand and their left foot (on a bicycle the pedal, measured from the cranks). */
  hips: [number, number, number];
  hand: [number, number, number];
  foot: [number, number, number];
  /** How far the rider leans forward, radians. */
  stoop: number;
  /** m/s, and with the boost key held. */
  top: number;
  sprint: number;
  accel: number;
  brake: number;
  /** The furthest it leans into a corner, radians. */
  lean: number;
  /** Pitch of the engine's note against a car's; 0 for no engine. */
  engine: number;
  paint: string;
};
const bike = (b: Omit<BikeSpec, "node" | "paint">): BikeSpec => ({ ...b, node: `ride_${b.id}`, paint: `Paint_${b.id}` });
export const BIKES: Record<string, BikeSpec> = {
  // A town bicycle with a basket. You'd be surprised how quick it is downhill.
  bicycle: bike({ id: "bicycle", name: "Town bicycle", radius: 0.345, wheelbase: 1.06, long: 0.85, hips: [0, 1.02, -0.27], hand: [0.29, 1.05, 0.215], foot: [0.12, 0.02, 0.165], stoop: 0.2, top: 7, sprint: 10.5, accel: 2.6, brake: 7, lean: 0.5, engine: 0 }),
  pico: bike({ id: "pico", name: "Pico 125 scooter", radius: 0.225, wheelbase: 1.26, long: 0.9, hips: [0, 0.87, -0.32], hand: [0.29, 1.02, 0.325], foot: [0.12, 0.31, 0.22], stoop: 0.06, top: 21, sprint: 26, accel: 4.6, brake: 8, lean: 0.62, engine: 1.7 }),
  wren: bike({ id: "wren", name: "Wren 650 motorcycle", radius: 0.315, wheelbase: 1.46, long: 1.08, hips: [0, 0.95, -0.3], hand: [0.34, 1.12, 0.355], foot: [0.2, 0.37, -0.1], stoop: 0.36, top: 44, sprint: 56, accel: 9.5, brake: 10.5, lean: 0.82, engine: 1.25 }),
};
export const BIKE_IDS = Object.keys(BIKES);

/** One parked, drivable car or bike in the world. */
export type ParkedCar = { id: string; spec: string; color: string; x: number; z: number; heading: number };

export const TAXI = "#e9b10f";
const SITE_CARS = ["doutrive", "moraine", "canyon", "stockman", "kiri", "bokaroo", "lasley", "tern", "phoenix", "moraine"];
const SITE_BIKES = ["bicycle", "wren", "pico"];
export const PAINTS = ["#b01e23", "#1d4f91", "#e8e4dc", "#16181c", "#2f6b3a", "#d98e1c", "#5b6670", "#6a2c70", "#c9b28a", "#0f7c8c"];

/**
 * Cars wait in the house's garage and drive and on the forecourt of every site, nose toward the street,
 * clear of the lamp posts and of the traffic lanes.
 */
export const PARKED: ParkedCar[] = [
  // One in the garage, nose to the door; one on the drive.
  { id: "home-1", spec: "phoenix", color: PAINTS[0], x: 7.7, z: -1.7, heading: 0 },
  { id: "home-2", spec: "kiri", color: PAINTS[2], x: 7.7, z: 15, heading: 0 },
  ...world.pois.map((p, i) => {
    const spec = SITE_CARS[i % SITE_CARS.length];
    return {
      id: `site-${p.id}`,
      spec,
      color: spec === "canyon" ? TAXI : PAINTS[(i + 3) % PAINTS.length],
    x: p.position[0] + 11.9,
      z: p.position[2] + 16.6,
      heading: 0,
    };
  }),
  // A bike to take from every other site, and by the front path at home.
  { id: "home-bicycle", spec: "bicycle", color: "#1f6f63", x: 3.4, z: 14.6, heading: 0.5 },
  { id: "home-wren", spec: "wren", color: "#17345c", x: 11.4, z: 14.4, heading: 0.12 },
  ...world.pois.filter((_, i) => i % 2 === 0).map((p, i) => ({ id: `bike-${p.id}`, spec: SITE_BIKES[i % 3], color: PAINTS[(i * 3 + 1) % PAINTS.length], x: p.position[0] - 12.4, z: p.position[2] + 16.8, heading: 0.35 })),
  // Out on the island, where you'd be glad of one: the pier, the park gate, the marina, the farm, the docks, the lighthouse.
  { id: "pier-bicycle", spec: "bicycle", color: "#b0482f", x: 21.4, z: 175.2, heading: 1.2 },
  { id: "pier-pico", spec: "pico", color: "#d8c9a4", x: 32.2, z: 175.4, heading: -1.1 },
  { id: "park-bicycle", spec: "bicycle", color: "#2d4f8f", x: -27.2, z: -206.6, heading: 0.6 },
  { id: "park-bicycle-2", spec: "bicycle", color: "#c9a227", x: -21, z: -82.2, heading: -0.5 },
  { id: "marina-pico", spec: "pico", color: "#7fa8a0", x: 221.6, z: 24, heading: 2.6 },
  { id: "farm-stockman", spec: "stockman", color: "#7d8a6a", x: -247, z: 104, heading: 0.9 },
  { id: "dock-dray", spec: "dray", color: "#2a5d8c", x: 239, z: -121, heading: 0 },
  { id: "dock-bus", spec: "citybus", color: "#d9dbd6", x: 251, z: -74, heading: Math.PI },
  { id: "light-moraine", spec: "moraine", color: "#7a2f22", x: 277.4, z: 200, heading: -2.2 },
];

/** Where a parked one stands: on whatever the ground is there. */
export const parkY = (c: ParkedCar) => floorY(c.x, c.z);

/** Live driving state, read by the HUD, the camera and the sound every frame (not React state). */
export const drive = {
  id: null as string | null,
  /** Forward speed, m/s (negative in reverse). */
  speed: 0,
  rpm: 900,
  gear: 1,
  auto: true,
  boost: 1,
  boosting: false,
  throttle: 0,
  braking: false,
  handbrake: false,
  drifting: false,
  lights: false,
  horn: false,
  /** 0 chase, 1 far chase, 2 hood, 3 bumper */
  cam: 0,
  pos: new THREE.Vector3(),
  yaw: 0,
  /** The driven car's model, as drawn this frame; the driver is pinned to it. */
  model: null as THREE.Object3D | null,
  /** On a bike: where the rider's hips, hands and feet go this frame (see Human's `ride`). */
  rider: null as RidePose | null,
};
/** Points a rider holds on to: each is a place in some part of the bike, so hands turn with the bars. Left one first. */
export type RidePose = {
  hips: { node: THREE.Object3D; at: THREE.Vector3 };
  hands: { node: THREE.Object3D; at: THREE.Vector3 }[];
  feet: { node: THREE.Object3D; at: THREE.Vector3 }[];
  stoop: number;
};
export const CAM_NAMES = ["Chase", "Far chase", "Hood", "Bumper"];

/** Keys held while driving; set by the window listener in Cars. */
export const carKeys = {
  up: false,
  down: false,
  left: false,
  right: false,
  handbrake: false,
  boost: false,
  lookBack: false,
};

/** Touch input while driving: steer -1..1 and the two pedals. */
export const carTouch = { steer: 0, gas: 0, brake: 0, handbrake: false, boost: false };

/** The spec of the car being driven (the first car's when on foot). */
export function currentSpec(): CarSpec {
  const car = PARKED.find((c) => c.id === drive.id);
  return SPECS[car?.spec ?? CAR_IDS[0]] ?? SPECS[CAR_IDS[0]];
}
/** The bike with this parked id, or null if it is a car (or nothing). */
export const bikeOf = (id: string | null): BikeSpec | null => BIKES[PARKED.find((c) => c.id === id)?.spec ?? ""] ?? null;
/** The bike being ridden, or null in a car or on foot. */
export const currentBike = () => bikeOf(drive.id);
/** What the prompt calls a parked one. */
export const nameOf = (id: string) => bikeOf(id)?.name ?? SPECS[PARKED.find((c) => c.id === id)?.spec ?? ""]?.name ?? "";

/** Make a headlight's target its child, so the beam turns with the car. three.js leaves the target out in the world otherwise. */
export function aimLamp(l: THREE.SpotLight | null) {
  if (l && l.target.parent !== l) l.add(l.target);
  return l;
}

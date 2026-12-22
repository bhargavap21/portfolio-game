import * as THREE from "three";
import { world } from "@/lib/content";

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

function car(id: string, name: string, m: Measured, h: Handling): CarSpec {
  // Chassis box: from just above the hubs to below the roof line (the cabin is narrower than the body).
  const bottom = m.radius + 0.08;
  const top = m.height * 0.8;
  return {
    id,
    name,
    file: "/models/cars.glb",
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

export const CAR_IDS = Object.keys(SPECS);

/** One parked, drivable car in the world. */
export type ParkedCar = { id: string; spec: string; color: string; x: number; z: number; heading: number };

export const TAXI = "#e9b10f";
const SITE_CARS = ["doutrive", "lasley", "canyon", "bokaroo", "kiri", "phoenix"];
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
];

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
  return SPECS[car?.spec ?? CAR_IDS[0]];
}

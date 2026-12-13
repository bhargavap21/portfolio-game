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

export const SPECS: Record<string, CarSpec> = {
  compact: {
    id: "compact",
    name: "City compact",
    file: "/models/props.glb",
    node: "Car",
    wheelNodes: [],
    wheels: [
      [0.86, 0.36, 1.36],
      [-0.86, 0.36, 1.36],
      [0.86, 0.36, -1.36],
      [-0.86, 0.36, -1.36],
    ],
    radius: 0.36,
    half: [0.92, 0.36, 2.1],
    boxY: 0.86,
    mass: 1250,
    torque: 330,
    peakRpm: 4400,
    redline: 6800,
    gears: [3.4, 2.1, 1.5, 1.15, 0.92, 0.76],
    final: 3.7,
    drive: "rwd",
    grip: 1.35,
    maxSteer: 0.6,
    paint: "CarPaint",
  },
};

/** One parked, drivable car in the world. */
export type ParkedCar = { id: string; spec: string; color: string; x: number; z: number; heading: number };

const PAINTS = ["#b01e23", "#1d4f91", "#e8e4dc", "#16181c", "#2f6b3a", "#d98e1c", "#5b6670", "#6a2c70", "#c9b28a", "#0f7c8c"];

/**
 * Cars wait in the house's front yard and on the forecourt of every site, nose toward the street,
 * clear of the lamp posts and of the traffic lanes.
 */
export const PARKED: ParkedCar[] = [
  { id: "home-1", spec: "compact", color: PAINTS[0], x: -11.9, z: 12.5, heading: 0 },
  { id: "home-2", spec: "compact", color: PAINTS[1], x: 11.9, z: 13, heading: 0 },
  ...world.pois.map((p, i) => ({
    id: `site-${p.id}`,
    spec: "compact",
    color: PAINTS[(i + 2) % PAINTS.length],
    x: p.position[0] + 11.9,
    z: p.position[2] + 16.6,
    heading: 0,
  })),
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

import * as THREE from "three";
import { world, resolveRef } from "@/lib/content";
import type { Interactable } from "@/lib/store";
import { deskPoint } from "./sites";
import { ALL_CHUNKS, zoneOf } from "./layout";

/** Live player state, written every frame by Player and read by anything that streams or reacts. */
export const live = {
  pos: new THREE.Vector3(...(world.spawn as [number, number, number])),
  yaw: 0,
  /** Game time in seconds: stops while paused, so cars and people don't jump on resume. */
  t: 0,
  /** Which landmark's room you are standing in, if any. */
  room: null as string | null,
  /** Ground speed in m/s, for people who notice you running at them. */
  speed: 0,
  /** Until this game time you walk and run a little faster (something you ate or drank). */
  boost: 0,
  /** A camera held still for playtest screenshots (window.__fly): [x, y, z, tx, ty, tz]. */
  fly: null as number[] | null,
};

/** Hold the camera where the playtest asked, if it did. */
export function heldCamera(camera: THREE.Camera) {
  const f = live.fly;
  if (!f) return false;
  camera.position.set(f[0], f[1], f[2]);
  camera.lookAt(f[3], f[4], f[5]);
  return true;
}

/** Scenery outside the buildings: Player hides it while you are in a room and can't see the way out. */
export const outdoors = new Set<{ visible: boolean }>();

/**
 * Moving things people should get out of the way of: a car being driven, for now. Whatever moves
 * one writes its entry every frame (position, velocity in m/s, radius in m) with the game time;
 * pedestrians ignore entries older than a few frames. Keyed by source, e.g. "car:home-1".
 */
export type Threat = { x: number; z: number; vx: number; vz: number; r: number; t: number };
export const threats = new Map<string, Threat>();

/** Where each pedestrian is right now, written by Pedestrians every frame; read by Player to find who is near. */
export const crowd: { x: number; z: number; on: boolean }[] = [];

/** Traffic on the move, written by Traffic every frame: people look before they step off the kerb. */
export const movers: { x: number; z: number; vx: number; vz: number; on: boolean }[] = [];

/** Cars and bikes standing about, by id, wherever they were left: centre, heading, half width and half length. */
export const standing = new Map<string, { x: number; y: number; z: number; yaw: number; hw: number; hl: number }>();

/** Touch joysticks write here; Player reads it like the keyboard. */
export const touch = {
  active: false,
  /** Left stick, -1..1 (y is forward when negative, like the W key). */
  mx: 0,
  my: 0,
  run: false,
  /** Accumulated look drag in pixels, consumed by Player each frame. */
  lookX: 0,
  lookY: 0,
};

/** The layer of things drawn only into the shadow map: simple stand-ins for detailed ones (Lighting.tsx lets the sun see it). */
export const SHADOW_ONLY = 1;

export const CHUNK = world.chunkSize;
export const ROAD = 10; // road width between blocks
export const BLOCK = CHUNK - ROAD; // buildable block inside a chunk

export const chunkOf = (x: number, z: number): [number, number] => [Math.round(x / CHUNK), Math.round(z / CHUNK)];

/** Arrival point in front of each POI building, on its +z side (spawn links and NPC directions). */
export const POI_DOOR_OFFSET = 14;

/** The desk in the office on the ground floor (see house.ts for the plan). */
export const DESK: Interactable = { id: "home", title: "the resume on your desk", ref: "resume", x: 1, z: -0.55, y: 0.15 };
/** The walk-in closet upstairs: change outfit. The camera looks at you from VIEW_YAW while it is open. */
export const CLOSET: Interactable & { viewYaw: number } = {
  id: "closet",
  title: "your closet",
  ref: "wardrobe",
  x: -7.1,
  z: -5.7,
  y: 3.4,
  viewYaw: -Math.PI / 2,
};

/** The phone booth on the corner of the lot: GitHub and LinkedIn. */
export const CONTACT_BOOTH: [number, number, number] = [14.2, 0, 15.2];
export const CONTACT: Interactable = { id: "contact", title: "the phone booth: GitHub and LinkedIn", ref: "contact", x: 14.2, z: 16.7 };

/**
 * Rigid bodies the camera ray passes through, by handle: the upper floor while it is hidden (you are
 * downstairs inside the house and the camera looks down into the rooms).
 */
export const cameraSkip = new Set<number>();

export const interactables: Interactable[] = [
  DESK,
  CLOSET,
  CONTACT,
  // Each landmark is read at its reception desk, inside.
  ...world.pois.map((p) => ({
    id: p.id,
    title: resolveRef(p.ref)?.heading ?? p.title,
    ref: p.ref,
    action: "read" as const,
    ...deskPoint(p),
  })),
];

/**
 * Every door in the city, by id. `want` is where it is going (open or shut), `open` how far it has
 * got (0..1). Automatic doors set `want` themselves; a manual one adds an interactable with
 * action "door" and the E key flips `want`. Door.tsx animates and owns the collider.
 */
export type DoorState = { want: boolean; open: number; auto: boolean };
export const doors = new Map<string, DoorState>();

/** Residential streets (the blocks round the house, and two more suburbs): houses and yards, no towers. */
export const residentialChunks = new Set<string>(
  ALL_CHUNKS.filter(([i, j]) => zoneOf(i, j) === "R").map(([i, j]) => `${i},${j}`).filter((k) => k !== "0,0" && !world.pois.some((p) => chunkOf(p.position[0], p.position[2]).join(",") === k)),
);

/** Chunks that hold a hand-placed site keep a park instead of procedural buildings. */
export const reservedChunks = new Set<string>([
  "0,0",
  ...world.pois.map((p) => chunkOf(p.position[0], p.position[2]).join(",")),
]);

// Handy in the browser console, and for automated playtests.
if (typeof window !== "undefined") Object.assign(window, { __game: live, __crowd: crowd, __threats: threats, __doors: doors, __interactables: interactables });

/**
 * Device budget, read once. Phones and tablets (a coarse pointer, or `?touch`) and `?q=low` get the
 * light build: lower pixel ratio, smaller shadow map, shorter draw distance, fewer people and lights,
 * and no post-processing.
 */
const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
export const MOBILE =
  !!params && (params.has("touch") || (typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches));
export const LOW = MOBILE || params?.get("q") === "low";
export const budget = {
  dpr: (MOBILE ? [1, 1.25] : [1, 1.75]) as [number, number],
  shadowSize: MOBILE ? 1024 : 2048,
  viewRadiusCut: MOBILE ? 1 : 0,
  crowd: MOBILE ? 12 : 30,
  traffic: MOBILE ? 11 : 24,
  realLights: MOBILE ? 2 : 6,
  /** Real point lights shared by every lamp there is (Lamps.tsx). */
  pointLights: MOBILE ? 3 : 8,
  /** Raindrops drawn around the camera in a downpour. */
  rain: MOBILE ? 2500 : 8000,
};

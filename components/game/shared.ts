import * as THREE from "three";
import { world, resolveRef } from "@/lib/content";
import type { Interactable } from "@/lib/store";
import { deskPoint } from "./sites";

/** Live player state, written every frame by Player and read by anything that streams or reacts. */
export const live = {
  pos: new THREE.Vector3(...(world.spawn as [number, number, number])),
  yaw: 0,
  /** Game time in seconds: stops while paused, so cars and people don't jump on resume. */
  t: 0,
  /** Ground speed in m/s, for people who notice you running at them. */
  speed: 0,
};

/**
 * Moving things people should get out of the way of: a car being driven, for now. Whatever moves
 * one writes its entry every frame (position, velocity in m/s, radius in m) with the game time;
 * pedestrians ignore entries older than a few frames. Keyed by source, e.g. "car:home-1".
 */
export type Threat = { x: number; z: number; vx: number; vz: number; r: number; t: number };
export const threats = new Map<string, Threat>();

/** Where each pedestrian is right now, written by Pedestrians every frame; read by Player to find who is near. */
export const crowd: { x: number; z: number; on: boolean }[] = [];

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

export const CHUNK = world.chunkSize;
export const ROAD = 10; // road width between blocks
export const BLOCK = CHUNK - ROAD; // buildable block inside a chunk

export const chunkOf = (x: number, z: number): [number, number] => [Math.round(x / CHUNK), Math.round(z / CHUNK)];

/** Arrival point in front of each POI building, on its +z side (spawn links and NPC directions). */
export const POI_DOOR_OFFSET = 14;

export const DESK: Interactable = { id: "home", title: "the resume on your desk", ref: "resume", x: -3, z: -1.6 };

/** The phone booth by the house: GitHub and LinkedIn. */
export const CONTACT_BOOTH: [number, number, number] = [4.6, 0, 10];
export const CONTACT: Interactable = { id: "contact", title: "the phone booth: GitHub and LinkedIn", ref: "contact", x: 4.6, z: 11.5 };

export const interactables: Interactable[] = [
  DESK,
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

/** Chunks that hold a hand-placed site keep a park instead of procedural buildings. */
export const reservedChunks = new Set<string>([
  "0,0",
  ...world.pois.map((p) => chunkOf(p.position[0], p.position[2]).join(",")),
]);

// Handy in the browser console, and for automated playtests.
if (typeof window !== "undefined") Object.assign(window, { __game: live, __crowd: crowd, __threats: threats, __doors: doors });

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
  crowd: MOBILE ? 12 : 28,
  realLights: MOBILE ? 2 : 6,
};

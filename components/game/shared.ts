import * as THREE from "three";
import { world, resolveRef } from "@/lib/content";
import type { Interactable, Interaction } from "@/lib/store";

/** Live player state, written every frame by Player and read by anything that streams or reacts. */
export const live = {
  pos: new THREE.Vector3(...(world.spawn as [number, number, number])),
  yaw: 0,
  /** Game time in seconds: stops while paused, so cars and people don't jump on resume. */
  t: 0,
};

export const CHUNK = world.chunkSize;
export const ROAD = 10; // road width between blocks
export const BLOCK = CHUNK - ROAD; // buildable block inside a chunk

export const chunkOf = (x: number, z: number): [number, number] => [Math.round(x / CHUNK), Math.round(z / CHUNK)];

/** The entrance marker sits in front of each POI building, on its +z side. */
export const POI_DOOR_OFFSET = 14;

export const DESK: Interactable = { kind: "read", id: "home", title: "the resume on your desk", ref: "resume", x: -3, z: -1.6 };

export const interactables: Interactable[] = [
  DESK,
  ...world.pois.map((p) => ({
    kind: "read" as const,
    id: p.id,
    title: resolveRef(p.ref)?.heading ?? p.title,
    ref: p.ref,
    x: p.position[0],
    z: p.position[2] + POI_DOOR_OFFSET,
  })),
];

/** Rendered world objects register targets for the lifetime of their streamed chunk. */
export const streetInteractions = new Map<string, Interaction>();

export function registerInteraction(target: Interaction) {
  streetInteractions.set(target.id, target);
  return () => {
    if (streetInteractions.get(target.id) === target) streetInteractions.delete(target.id);
  };
}

export const interactionRadius = (target: Interaction) => target.kind === "read" ? 3.2 : target.kind === "door" ? 2.15 : 2.05;
export const HOME_PARKING = { x: -8.4, z: 10.6 };
export const HOME_BENCH = { x: 3.8, z: 8.4, rot: 0 };

/** Chunks that hold a hand-placed site keep a park instead of procedural buildings. */
export const reservedChunks = new Set<string>([
  "0,0",
  ...world.pois.map((p) => chunkOf(p.position[0], p.position[2]).join(",")),
]);

// Handy in the browser console, and for automated playtests.
if (typeof window !== "undefined") (window as unknown as { __game: typeof live }).__game = live;

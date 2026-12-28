import { world, type Poi } from "@/lib/content";
import { shopRoomAt } from "./buildings/rooms";

/**
 * The ground floor of every landmark is a real room you walk into. A shell describes it in the
 * site's own frame (building centred on the origin, entrance on +z): the outer mass it is cut from,
 * the room's height, where the door is, the floor it gets, and where reception stands.
 */
export type Floor = "wood" | "parquet" | "marble" | "concrete" | "tiles";
export type Shell = {
  /** Outer width (x) and depth (z) of the ground-floor mass; the front face is at z = d / 2. */
  w: number;
  d: number;
  /** Room height: the ceiling, with the solid mass above it up to `top`. */
  h: number;
  top: number;
  /** Door centre on x. */
  doorX: number;
  floor: Floor;
  /** The reception desk, in room coordinates; the read point stands in front of it. */
  desk: [number, number];
  /** No mass to cut (the construction site): the room is built from site hoarding instead. */
  hoarding?: boolean;
};

export const WALL = 0.4;
export const DOOR_W = 3.2;
export const DOOR_H = 3.1;
/** The top of the floor, just above the chunk ground (0.11). */
export const FLOOR_Y = 0.125;

export const SHELLS: Record<string, Shell> = {
  tower: { w: 16, d: 16, h: 5.6, top: 60, doorX: 0, floor: "marble", desk: [0, 1.6] },
  hq: { w: 22, d: 20, h: 6, top: 24, doorX: 0, floor: "wood", desk: [0, 3.6] },
  campus: { w: 32, d: 18, h: 6.4, top: 14, doorX: 0, floor: "parquet", desk: [-11, 4.4] },
  exchange: { w: 24, d: 20, h: 7, top: 18, doorX: 0, floor: "tiles", desk: [0, 4.6] },
  lab: { w: 22, d: 22, h: 5.4, top: 6, doorX: 0, floor: "concrete", desk: [0, 5.6] },
  showroom: { w: 22, d: 16, h: 6.2, top: 10, doorX: 0, floor: "tiles", desk: [0, 2.6] },
  hall: { w: 20, d: 16, h: 6, top: 12, doorX: 0, floor: "wood", desk: [0, 2.4] },
  construction: { w: 17, d: 13, h: 4.5, top: 4.75, doorX: -4, floor: "concrete", desk: [-4, 1.4], hoarding: true },
};

/** Where each kind's door plane stands (+z): the mass face, or the glazing or hoarding in front of it. */
export const FRONT: Record<string, number> = { hq: 10.25, campus: 9, exchange: 10, lab: 11, showroom: 8, hall: 8, construction: 6.6, tower: 8.4 };

export const shellOf = (poi: Poi) => SHELLS[poi.kind] ?? SHELLS.hall;
export const frontOf = (poi: Poi) => FRONT[poi.kind] ?? 8;

/** Where reception's read point is, in world coordinates. */
export function deskPoint(poi: Poi) {
  const s = shellOf(poi);
  return { x: poi.position[0] + s.desk[0], z: poi.position[2] + s.desk[1] + 1.3 };
}

/** Just outside a site's door, in world coordinates: where travel and links drop you. */
export function entranceOf(poi: Poi) {
  const s = shellOf(poi);
  return { x: poi.position[0] + s.doorX, z: poi.position[2] + frontOf(poi) + 4 };
}

export const poiById = (id: string) => world.pois.find((p) => p.id === id);

// For automated playtests: each site's door (outside) and reception (inside) points.
if (typeof window !== "undefined")
  Object.assign(window, { __sites: Object.fromEntries(world.pois.map((p) => [p.id, { out: entranceOf(p), desk: deskPoint(p) }])) });

/**
 * The landmark room or shop the point is in, if any, as world bounds (inner wall faces and the ceiling).
 * Player uses it to keep the camera inside while you are, so it never looks back in through the door.
 */
export function roomAt(x: number, z: number) {
  for (const p of world.pois) {
    const s = shellOf(p);
    const X = s.w / 2 - WALL;
    const lx = x - p.position[0];
    const lz = z - p.position[2];
    if (Math.abs(lx) < X && lz > -s.d / 2 + WALL && lz < s.d / 2 - WALL) {
      return { x0: p.position[0] - X, x1: p.position[0] + X, z0: p.position[2] - s.d / 2 + WALL, z1: p.position[2] + s.d / 2 - WALL, y1: s.h };
    }
  }
  return shopRoomAt(x, z);
}

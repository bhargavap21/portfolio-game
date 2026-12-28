/** Shops you can walk into right now, as world bounds: the camera stays inside them with you (sites.ts roomAt). No imports, so anything can read it. */
export type RoomBounds = { x0: number; x1: number; z0: number; z1: number; y1: number };
export const shopRooms = new Map<string, RoomBounds>();
export function shopRoomAt(x: number, z: number) {
  for (const r of shopRooms.values()) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return r;
  return null;
}

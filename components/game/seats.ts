import { chunkData } from "./City";
import { plazaProps } from "./Pois";
import { STREET, type Placement } from "./Props";
import { CHUNK, chunkOf, live } from "./shared";

/**
 * Places a person can sit. `yaw` is the way a seated person faces (0 = +z), `y` the floor under
 * the seat, `lift` how much higher than a chair it is (a bar stool, a bed). Street and plaza benches come from the city's own layout; anything else (an
 * interior's chairs) registers its seats here, and the player and the crowd can use them.
 */
export type Seat = { id: string; x: number; y: number; z: number; yaw: number; lift?: number };

const registered = new Map<string, Seat[]>();
export function registerSeats(owner: string, seats: Seat[]) {
  registered.set(owner, seats);
}
export function unregisterSeats(owner: string) {
  registered.delete(owner);
}

/** Who is sitting where: seat id -> "player" or "npc:<i>". */
export const occupied = new Map<string, string>();

/** The bench model is 2.45 m long and faces +z: two places on it, a little back from its front edge. */
const BENCH_SPOTS = [-0.55, 0.55];
function benchSeats(prefix: string, benches: Placement[] | undefined, y = 0.11): Seat[] {
  const out: Seat[] = [];
  const half = STREET.Bench ? STREET.Bench.d / 2 : 0.33;
  (benches ?? []).forEach((b, i) => {
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    for (const [k, lx] of BENCH_SPOTS.entries()) {
      // Local (lx, lz) turned by the bench's yaw, as three.js turns its +z front.
      const lz = -half * 0.15;
      out.push({ id: `${prefix}:${i}:${k}`, x: b.x + lx * c + lz * s, y: b.y ?? y, z: b.z - lx * s + lz * c, yaw: b.rot });
    }
  });
  return out;
}

const byChunk = new Map<string, Seat[]>();
let plaza: Seat[] | null = null;
function chunkSeats(cx: number, cz: number): Seat[] {
  const key = `${cx},${cz}`;
  let s = byChunk.get(key);
  if (!s) {
    s = benchSeats(`bench:${key}`, chunkData(cx, cz).props.Bench);
    byChunk.set(key, s);
  }
  return s;
}

/** Every seat within `r` metres of (x, z), nearest first. */
export function seatsNear(x: number, z: number, r: number): Seat[] {
  plaza ??= benchSeats("plaza", plazaProps().Bench);
  const [cx, cz] = chunkOf(x, z);
  const all: Seat[] = [];
  const reach = Math.ceil(r / CHUNK);
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) all.push(...chunkSeats(cx + i, cz + j));
  all.push(...plaza);
  for (const s of registered.values()) all.push(...s);
  return all
    .map((s) => ({ s, d: Math.hypot(s.x - x, s.z - z) }))
    .filter((e) => e.d < r)
    .sort((a, b) => a.d - b.d)
    .map((e) => e.s);
}

/** The free seats within reach of someone standing at `y` (their feet), nearest first: none from another floor. */
export function freeSeatsNear(x: number, y: number, z: number, r: number): Seat[] {
  return seatsNear(x, z, r).filter((s) => !occupied.has(s.id) && Math.abs(s.y - y) < 1.4);
}

/** The player's sitting state; Player.tsx acts on a request at its next frame. */
export const sitting = { seat: null as Seat | null, request: null as Seat | null, stand: false, since: 0, rising: 0 };
export function requestSit(seat: Seat) {
  if (occupied.has(seat.id)) return;
  sitting.request = seat;
  sitting.since = live.t;
}

if (typeof window !== "undefined") Object.assign(window, { __seats: { seatsNear, occupied, sitting, requestSit } });

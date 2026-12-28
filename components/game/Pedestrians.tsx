"use client";
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { mulberry32 } from "@/lib/rng";
import { useGame } from "@/lib/store";
import Character, { lookFor, type CharacterHandle, type Look } from "./Character";
import Human, { HUMANS, seatStep, type HumanHandle, type Variant } from "./Human";
import { bumpLine } from "./npcTalk";
import { CHUNK, crowd, live, movers, standing, threats } from "./shared";
import { floorY } from "./layout";
import { STROLLS, lightsAt, onStroll, signalled, type Spot, type Stroll } from "./roads";
import { occupied, seatsNear, type Seat } from "./seats";

/** Someone further from you than this turns up on another walk nearer by, this far away. */
const FAR = 105;
const RING = [38, 95];

type Walker = { speed: number; look: Look; human?: string; variant?: Variant; texting: boolean };

// What people wear. Colours are sRGB; recolouring keeps each garment's own folds and seams.
const TOPS = [
  "#f2f0ea", "#1c1c1e", "#1f2a44", "#8d9196", "#4b5a3a", "#6e1f2b", "#c9a13b", "#2f6f73", "#cdbb9c", "#b3322f",
  "#7fa7cf", "#24462e", "#3a3d42", "#d98ca0", "#e07a3a", "#5a3f73",
];
const BOTTOMS = ["#3b5578", "#23272e", "#b8a582", "#6b6e73", "#1f2a44", "#56603f", "#5a4130", "#8aa1b8"];
const SHOES = ["#f0f0ec", "#16171a", "#7d7f84", "#5c3f2a", "#b7a48c"];
const HAIR = ["#14110f", "#14110f", "#2e2119", "#4a3424", "#6e4a2e", "#7a3a22", "#a8844f", "#c9b07a", "#8b8782", "#c8c6c2"];
// Multipliers on the base bodies' (fair) skin, from the base itself to deep brown.
const SKIN: [number, number, number][] = [
  [1, 1, 1], [0.95, 0.9, 0.86], [0.82, 0.7, 0.6], [0.7, 0.55, 0.45], [0.56, 0.41, 0.32], [0.42, 0.29, 0.22],
  [0.3, 0.2, 0.15], [0.98, 0.94, 0.86],
];

export function variantFor(r: () => number): Variant {
  const p = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const own = r() < 0.15; // some keep the outfit their body came with
  return {
    skin: p(SKIN),
    hair: r() < 0.8 ? p(HAIR) : null,
    top: own ? null : p(TOPS),
    bottom: own ? null : p(BOTTOMS),
    shoes: own || r() < 0.3 ? null : p(SHOES),
    height: 0.93 + r() * 0.13,
    width: 0.92 + r() * 0.2,
  };
}

/** `?lineup` stands the first dozen people in a row in front of the house, facing you, the first five doing the new things people do: for checking looks. */
const LINEUP = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("lineup");

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

type Mode = "walk" | "flee" | "down" | "getup" | "back" | "tosit" | "sit" | "standup";

/* ---------- Where they walk ---------- */

const spot: Spot = { x: 0, z: 0, tx: 0, tz: 0 };
/** You have just crossed the map in one jump: until then, people may appear in plain sight. */
const arrived = { until: 0, x: 0, z: 0 };
/** How many people are on each walk, so they spread out. */
const walkedBy = new Map<Stroll, number>();
/** Give someone a walk near you, starting out of sight (or anywhere near, the first time). */
function newWalk(eye: THREE.Vector3, view: THREE.Vector3 | null): { route: Stroll; dist: number } | null {
  for (let k = 0; k < 8; k++) {
    const route = STROLLS[Math.floor(Math.random() * STROLLS.length)];
    if (Math.hypot(route.x - live.pos.x, route.z - live.pos.z) > RING[1] + 90) continue;
    // Popular walks more often than their share; nobody trails round after someone else.
    if (Math.random() * 8 > route.weight + 2 || (walkedBy.get(route) ?? 0) >= Math.max(2, route.weight)) continue;
    const dist = Math.random() * route.len;
    onStroll(route, dist, spot);
    const d = Math.hypot(spot.x - live.pos.x, spot.z - live.pos.z);
    if (d > RING[1] || d < (view ? RING[0] : 5)) continue;
    const ex = spot.x - eye.x;
    const ez = spot.z - eye.z;
    if (view && d < 75 && (ex * view.x + ez * view.z) / (Math.hypot(ex, ez) || 1) > 0.35) continue;
    if (crowd.some((c) => c && Math.hypot(c.x - spot.x, c.z - spot.z) < 3)) continue;
    return { route, dist };
  }
  return null;
}

/** At the kerb of a street they are about to cross: is it time? By the lights where there are some, else when nothing is coming. */
function mustWait(x: number, z: number, tx: number, tz: number) {
  const along = Math.abs(tx) > Math.abs(tz) ? "x" : "z";
  if (Math.min(Math.abs(tx), Math.abs(tz)) > 0.1) return false; // not on a pavement grid
  const p = along === "x" ? x : z;
  const s = Math.sign(along === "x" ? tx : tz);
  const c = Math.round(p / CHUNK);
  const out = (p - c * CHUNK) * s;
  if (out < 19.3 || out > 20.2) return false;
  const side = Math.round((along === "x" ? z : x) / CHUNK);
  const j = (along === "x" ? z : x) > side * CHUNK ? side : side - 1;
  const i = s > 0 ? c : c - 1;
  if (along === "x" ? signalled(i, j) : signalled(j, i)) return lightsAt(along, live.t) !== "go";
  const mx = x + tx * 4;
  const mz = z + tz * 4;
  return movers.some((m) => {
    if (!m.on) return false;
    const dx = mx - m.x;
    const dz = mz - m.z;
    const v = Math.hypot(m.vx, m.vz);
    const ahead = v > 1 ? (dx * m.vx + dz * m.vz) / v : -1;
    return ahead > 0 && ahead < 8 + v * 2.5 && Math.abs(dx * m.vz - dz * m.vx) / v < 5;
  });
}

/** Something parked across the pavement ahead: how far to step aside (metres to the right), or 0. */
function sidestep(x: number, z: number, tx: number, tz: number, now: number) {
  let best = 0;
  for (const c of standing.values()) {
    const dx = c.x - x;
    const dz = c.z - z;
    if (Math.abs(dx) + Math.abs(dz) > 9) continue;
    const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    // Its extent along and across the way they are walking.
    const al = Math.abs(s * tx + k * tz) * c.hl + Math.abs(k * tx - s * tz) * c.hw;
    const ac = Math.abs(k * tx - s * tz) * c.hl + Math.abs(s * tx + k * tz) * c.hw;
    const ahead = dx * tx + dz * tz;
    const side = dz * tx - dx * tz; // to their right
    if (ahead < -al - 0.4 || ahead > al + 2.4 || Math.abs(side) > ac + 0.4) continue;
    const right = side + ac + 0.55;
    const left = side - ac - 0.55;
    const go = Math.abs(right - now) < Math.abs(left - now) ? right : left;
    if (Math.abs(go) < 2.6 && Math.abs(go) > Math.abs(best)) best = go;
  }
  return best;
}

/** Things people stop to do on the pavement, for a few seconds at a time. */
const PAUSES = ["PhoneTalk", "PhoneTalk", "FoldArms", "Stretch", "Dance"];
/** One in six walks along texting, at the pace that clip was made for. */
const TEXTING_SPEED = 0.8;

/** How often someone passing a free bench takes a seat, and how long before they consider another. */
const SIT_CHANCE = 0.4;
const SIT_COOLDOWN = 25;
/** Playtests can send person i to a seat: `__sitNpc(i, seat)`. */
const sendTo = new Map<number, Seat>();
if (typeof window !== "undefined") Object.assign(window, { __sitNpc: (i: number, seat: Seat) => sendTo.set(i, seat) });

/** The nearest live threat to (x, z): distance, closing speed and its velocity. */
function threatNear(x: number, z: number) {
  let best: { d: number; closing: number; vx: number; vz: number; r: number; dx: number; dz: number } | null = null;
  for (const th of threats.values()) {
    if (live.t - th.t > 0.2) continue;
    const dx = x - th.x;
    const dz = z - th.z;
    const d = Math.hypot(dx, dz);
    if (best && d >= best.d) continue;
    const closing = d > 0.01 ? (th.vx * dx + th.vz * dz) / d : 0;
    best = { d, closing, vx: th.vx, vz: th.vz, r: th.r, dx, dz };
  }
  return best;
}

function Person({ w, i }: { w: Walker; i: number }) {
  const group = useRef<THREE.Group>(null);
  const rig = useRef<CharacterHandle>(null);
  const human = useRef<HumanHandle>(null);
  const st = useRef({
    route: null as Stroll | null,
    dist: 0,
    /** Metres to the right of their line, going round something parked. */
    aside: 0,
    y: 0,
    speed: w.speed,
    yaw: 0,
    lastBump: -99,
    stride: 0,
    mode: "walk" as Mode,
    until: 0,
    // Off the pavement: where they are relative to their path point, and how fast that is changing.
    ox: 0,
    oz: 0,
    vx: 0,
    vz: 0,
    talking: false,
    seat: null as Seat | null,
    nextSeat: 0,
    // At the spot in front of the seat, turning round to sit.
    turning: false,
    // Stopped to make a call, stretch and so on, until when; and when they next feel like it.
    pause: 0,
    nextPause: 4 + ((i * 7.3) % 30),
    busy: null as string | null,
  });
  const said = useGame((s) => (s.talk?.npc === i ? s.talk.text : null));
  const { camera } = useThree();

  useFrame((_, frame) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(frame, 0.05);
    const s = st.current;
    const h = human.current;
    const game = useGame.getState();
    const talking = game.talk?.npc === i && live.t < game.talk.until && (s.mode === "walk" || s.mode === "sit");
    const leaveSeat = () => {
      if (s.seat && occupied.get(s.seat.id) === `npc:${i}`) occupied.delete(s.seat.id);
      s.seat = null;
      s.turning = false;
    };

    if (LINEUP && i < 12) {
      g.position.set((i - 5.5) * 1.5, 0.11, 5.2);
      g.rotation.y = s.yaw = 0;
      const act = i < 5 ? ["PhoneTalk", "FoldArms", "Stretch", "TextWalk", "Dance"][i] : null;
      if (act && h && s.busy !== act) {
        s.busy = act;
        h.play(act, { loop: true });
        h.phone(act === "PhoneTalk" || act === "TextWalk");
      }
      crowd[i] = { x: g.position.x, z: g.position.z, on: true };
      h?.update(dt, 0, 0);
      return;
    }

    // Left behind (or not out yet): turn up on a walk near you.
    const gone = !s.route || (s.mode === "walk" && !talking && Math.hypot(live.pos.x - g.position.x, live.pos.z - g.position.z) > FAR);
    if (gone) {
      const to = newWalk(camera.position, s.route && live.t > arrived.until ? camera.getWorldDirection(new THREE.Vector3()) : null);
      if (to) {
        if (s.route) walkedBy.set(s.route, (walkedBy.get(s.route) ?? 1) - 1);
        walkedBy.set(to.route, (walkedBy.get(to.route) ?? 0) + 1);
        Object.assign(s, to, { ox: 0, oz: 0, aside: 0, nextSeat: live.t + 2 });
        onStroll(to.route, to.dist, spot);
        g.position.set(spot.x, (s.y = floorY(spot.x, spot.z)), spot.z);
        s.yaw = Math.atan2(spot.tx, spot.tz);
      } else if (!s.route) {
        g.visible = false;
        return;
      }
    }
    const path = onStroll(s.route!, s.dist, spot);
    const { tx: fx, tz: fz } = path;
    const pathYaw = Math.atan2(fx, fz);

    // Where the player is relative to this person and their path.
    const dx = live.pos.x - g.position.x;
    const dz = live.pos.z - g.position.z;
    const dp = Math.hypot(dx, dz);
    const ahead = dx * fx + dz * fz;
    const side = Math.abs(dx * fz - dz * fx);
    const blocked = ahead > 0 && ahead < 1.6 && side < 0.75; // you're standing in their way: they wait
    const say = (text: string, secs = 2.2) => game.say({ npc: i, text, until: live.t + secs });

    // Cars: hit means knocked down; one bearing down means jump out of the way.
    const th = threatNear(g.position.x, g.position.z);
    if (th && (s.mode === "walk" || s.mode === "back" || s.mode === "flee" || s.mode === "tosit" || s.mode === "sit" || s.mode === "standup")) {
      const sp = Math.hypot(th.vx, th.vz);
      if ((th.d < th.r + 0.45 && sp > 2.5) || (th.d < 10 && th.closing > 3 && s.mode !== "flee")) leaveSeat();
      if (th.d < th.r + 0.45 && sp > 2.5) {
        s.mode = "down";
        s.vx = th.vx * 0.7 + (th.dx / Math.max(th.d, 0.1)) * 2;
        s.vz = th.vz * 0.7 + (th.dz / Math.max(th.d, 0.1)) * 2;
        s.yaw = Math.atan2(-s.vx, -s.vz); // knocked over backwards, away from the car
        const len = h?.play("KnockedDown", { hold: true, fade: 0.08 }) || 1.2;
        s.until = live.t + len + 2.5;
        if (game.talk?.npc === i) game.say(null);
      } else if (th.d < 10 && th.closing > 3 && s.mode !== "flee") {
        // Dive to the side the car isn't going.
        const cross = th.vx * th.dz - th.vz * th.dx;
        const n = Math.max(Math.hypot(th.vx, th.vz), 0.1);
        const sideX = (cross > 0 ? -th.vz : th.vz) / n;
        const sideZ = (cross > 0 ? th.vx : -th.vx) / n;
        s.mode = "flee";
        s.vx = sideX * 5.5;
        s.vz = sideZ * 5.5;
        s.until = live.t + 1.4;
        h?.play("Flee", { loop: true, fade: 0.12 });
        say(pick(["Whoa!", "Hey!", "Watch the road!", "Are you crazy?!"]), 1.8);
      }
    }

    if (s.mode !== "walk" && s.busy) {
      h?.phone(false);
      s.busy = null;
      s.pause = 0;
    }
    if (s.mode === "walk") {
      // Someone sprinting right past makes them flinch and say so.
      if (!talking && dp < 1.5 && live.speed > 5.5 && live.t - s.lastBump > 6) {
        s.lastBump = live.t;
        say(bumpLine(), 2);
        h?.play("Flinch", { fade: 0.1 });
      }
      // Talking: a wave hello, then hands while they talk; released when the line ends.
      if (talking && !s.talking) h?.play(h.has("Talk") ? "Talk" : "Wave", { loop: h.has("Talk") });
      if (!talking && s.talking) h?.release();
      s.talking = talking;
      // Now and then someone near you stops to take a call or stretch. A few text as they walk.
      if (live.t > s.nextPause && !w.texting) {
        s.nextPause = live.t + 25 + Math.random() * 40;
        if (dp < 45 && !talking) s.pause = live.t + 6 + Math.random() * 8;
      }
      const pausing = live.t < s.pause;
      const busy = talking || !h ? null : pausing ? (s.busy ?? pick(PAUSES)) : w.texting && s.speed > 0.3 ? "TextWalk" : null;
      if (h && busy !== s.busy) {
        if (busy) h.play(busy, { loop: true, fade: 0.4 });
        else if (!talking) h.release(0.4);
        h.phone(busy === "PhoneTalk" || busy === "TextWalk");
        s.busy = busy;
      }
      const want = talking || blocked || pausing || mustWait(path.x, path.z, fx, fz) ? 0 : w.speed;
      s.speed += (want - s.speed) * Math.min(1, dt * 4);
      s.dist += s.speed * dt;
      const sent = sendTo.get(i);
      if (sent && !occupied.has(sent.id)) {
        sendTo.delete(i);
        occupied.set(sent.id, `npc:${i}`);
        s.seat = sent;
        s.mode = "tosit";
      }
      // Passing a free bench: sometimes take a seat for a while.
      if (!talking && dp < 60 && live.t > s.nextSeat && h?.has("Sit")) {
        s.nextSeat = live.t + 0.4;
        const seat = seatsNear(g.position.x, g.position.z, 1.7).find((x) => !occupied.has(x.id));
        if (seat) {
          s.nextSeat = live.t + SIT_COOLDOWN;
          if (Math.random() < SIT_CHANCE) {
            occupied.set(seat.id, `npc:${i}`);
            s.seat = seat;
            s.mode = "tosit";
          }
        }
      }
    } else if (s.mode === "flee") {
      s.speed = Math.hypot(s.vx, s.vz);
      s.ox += s.vx * dt;
      s.oz += s.vz * dt;
      if (live.t > s.until) {
        s.mode = "back";
        h?.release(0.3);
      }
    } else if (s.mode === "down") {
      // Slide to a stop on the ground, then get up.
      s.ox += s.vx * dt;
      s.oz += s.vz * dt;
      const k = Math.max(0, 1 - dt * 3.5);
      s.vx *= k;
      s.vz *= k;
      s.speed = 0;
      if (live.t > s.until) {
        const len = h?.play("GetUp", { fade: 0.05 }) || 0;
        if (!len) h?.release(0.6);
        s.mode = "getup";
        s.until = live.t + (len || 0.8);
      }
    } else if (s.mode === "getup") {
      s.speed = 0;
      if (live.t > s.until) {
        s.mode = "back";
        h?.release(0.3);
        say(pick(["Ow... seriously?", "Learn to drive!", "My back...", "I'm calling my lawyer.", "Unbelievable."]), 2.5);
      }
    } else if (s.mode === "tosit" && s.seat) {
      // Step over to the spot in front of the seat where sitting down starts, turn round, sit.
      const step = seatStep("SitDown");
      const fx = Math.sin(s.seat.yaw);
      const fz = Math.cos(s.seat.yaw);
      // Coming from behind the bench: round its end first, never through it.
      const rx = g.position.x - s.seat.x;
      const rz = g.position.z - s.seat.z;
      const behind = rx * fx + rz * fz < 0.15 && !s.turning;
      const sideways = rx * fz - rz * fx >= 0 ? 1 : -1;
      const wx = behind ? s.seat.x + fx * 0.5 + fz * sideways * 1.9 : s.seat.x + fx * step;
      const wz = behind ? s.seat.z + fz * 0.5 - fx * sideways * 1.9 : s.seat.z + fz * step;
      const tx = wx - g.position.x;
      const tz = wz - g.position.z;
      const d = behind ? Infinity : Math.hypot(tx, tz);
      const dw = Math.hypot(tx, tz);
      if (d < 0.05 || s.turning) {
        s.turning = true;
        s.speed = 0;
        s.vx = s.vz = 0;
        if (Math.abs(angleTo(s.yaw, s.seat.yaw)) < 0.25) {
          s.turning = false;
          s.mode = "sit";
          s.until = live.t + 8 + Math.random() * 16;
          // The clip backs onto the seat, so the person now stands at the seat itself.
          s.ox -= fx * step;
          s.oz -= fz * step;
          s.yaw = s.seat.yaw;
          if (!h?.play("SitDown", { fade: 0.15, then: { name: "Sit", loop: true } })) h?.play("Sit", { loop: true, fade: 0.45 });
        }
      } else {
        const v = behind ? 1.1 : Math.min(1.1, dw * 3);
        s.vx = (tx / Math.max(dw, 0.01)) * v;
        s.vz = (tz / Math.max(dw, 0.01)) * v;
        s.ox += s.vx * dt;
        s.oz += s.vz * dt;
        s.speed = v;
      }
    } else if (s.mode === "sit") {
      s.speed = 0;
      if (live.t > s.until && !talking) {
        const len = h?.play("StandUp", { fade: 0.01, hold: true }) || 0;
        s.mode = "standup";
        s.until = live.t + Math.max(0.01, len - 0.05);
      }
    } else if (s.mode === "standup") {
      s.speed = 0;
      if (live.t >= s.until) {
        // The clip ends a step in front of the seat: carry on from there.
        if (s.seat) {
          const step = seatStep("StandUp");
          s.ox += Math.sin(s.seat.yaw) * step;
          s.oz += Math.cos(s.seat.yaw) * step;
        }
        leaveSeat();
        s.mode = "back";
        h?.release(0.01);
      }
    } else if (s.mode === "back") {
      // Walk back onto the pavement, then carry on.
      const d = Math.hypot(s.ox, s.oz);
      if (d < 0.05) {
        s.ox = s.oz = 0;
        s.mode = "walk";
      } else {
        const v = Math.min(w.speed, d * 3);
        s.vx = (-s.ox / d) * v;
        s.vz = (-s.oz / d) * v;
        s.ox += s.vx * dt;
        s.oz += s.vz * dt;
        s.speed = v;
      }
    }

    const at = onStroll(s.route!, s.dist, spot);
    if (s.mode === "walk" && dp < 60) s.aside += THREE.MathUtils.clamp(sidestep(at.x, at.z, at.tx, at.tz, s.aside) - s.aside, -0.9 * dt, 0.9 * dt);
    g.position.x = at.x - at.tz * s.aside + s.ox;
    g.position.z = at.z + at.tx * s.aside + s.oz;
    const floor = s.mode === "sit" && s.seat ? s.seat.y : floorY(g.position.x, g.position.z);
    s.y += (floor - s.y) * Math.min(1, dt * 12);
    g.position.y = s.y;

    // Face you while talking, travel while fleeing or walking back, otherwise the path.
    const toPlayer = Math.atan2(dx, dz);
    const moving = s.mode === "flee" || s.mode === "back" || (s.mode === "tosit" && !s.turning);
    const target = (s.mode === "sit" || s.mode === "standup" || s.turning) && s.seat ? s.seat.yaw : talking ? toPlayer : moving && s.speed > 0.1 ? Math.atan2(s.vx, s.vz) : s.mode === "walk" ? pathYaw : s.yaw;
    s.yaw += angleTo(s.yaw, target) * Math.min(1, dt * (talking ? 6 : moving ? 10 : 3));
    g.rotation.y = s.yaw;

    // Skip animating people far from the player; they are specks there anyway.
    const near = Math.abs(dx) + Math.abs(dz) < 90;
    g.visible = near;
    crowd[i] = { x: g.position.x, z: g.position.z, on: near && (s.mode === "walk" || s.mode === "sit") };
    if (near) {
      // Glance at the player when they're close and in front of them.
      const rel = angleTo(s.yaw, toPlayer);
      const look = (s.mode === "walk" || s.mode === "sit") && dp < 6 && Math.abs(rel) < 1.9 ? rel : 0;
      s.stride += s.speed * dt * 1.9;
      rig.current?.pose(s.stride, Math.min(0.7, s.speed), live.t);
      h?.update(dt, s.speed, look);
    }
  });

  return (
    <group ref={group}>
      {w.human ? (
        <Suspense fallback={null}>
          <Human ref={human} id={w.human} variant={w.variant} />
        </Suspense>
      ) : (
        <Character ref={rig} look={w.look} />
      )}
      {said && (
        <Html position={[0, 2.15, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="npc-bubble">{said}</div>
        </Html>
      )}
    </group>
  );
}

/** People strolling the sidewalks. Each wears their own variant of a few base bodies; walk up and press E to talk. */
export default function Pedestrians({ count = 28 }: { count?: number }) {
  const walkers = useMemo(() => {
    const r = mulberry32(2024);
    return Array.from({ length: count }, (): Walker => {
      const human = HUMANS.length ? HUMANS[Math.floor(r() * HUMANS.length)] : undefined;
      return {
        speed: 1.1 + r() * 0.6,
        texting: false,
        look: lookFor(r),
        human,
        variant: human ? variantFor(r) : undefined,
      };
    }).map((w, i) => (i % 6 === 2 && w.human ? { ...w, texting: true, speed: TEXTING_SPEED } : w));
  }, [count]);

  // A line ends on its own after a few seconds.
  useFrame(() => {
    if (Math.hypot(live.pos.x - arrived.x, live.pos.z - arrived.z) > 60) arrived.until = live.t + 0.6;
    arrived.x = live.pos.x;
    arrived.z = live.pos.z;
    const t = useGame.getState().talk;
    if (t && live.t > t.until) useGame.getState().say(null);
  });

  return (
    <>
      {walkers.map((w, i) => (
        <Person key={i} w={w} i={i} />
      ))}
    </>
  );
}

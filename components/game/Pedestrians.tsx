"use client";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { mulberry32 } from "@/lib/rng";
import Character, { lookFor, type CharacterHandle, type Look } from "./Character";
import Human, { HUMANS, type HumanHandle } from "./Human";
import { BLOCK, CHUNK, live, registerInteraction } from "./shared";

import { useGame, type Neighbor } from "@/lib/store";

const names = ["Sam", "Alex", "Kai", "Jules", "Rowan", "Morgan", "Riley", "Casey", "Dev", "Taylor", "Avery", "Quinn"];
const lines = [
  "The desk inside the house has the résumé. The front door opens with E.",
  "The campus has a covered passage. Good shortcut on a wet afternoon.",
  "Try the parked car by the driveway. Space is the brake.",
  "Open the map with M if you want to jump straight to a landmark.",
];

const SPAN = 8 * CHUNK; // they walk the same central 8 x 8 blocks as the traffic
const TURN_RADIUS = 0.55;
const STRAIGHT = SPAN - 2 * TURN_RADIUS;
const TURN = Math.PI * TURN_RADIUS;
const ROUTE = 2 * (STRAIGHT + TURN);
const INSET = BLOCK / 2 - 0.8; // on the paving, inside the lamps and street trees

type Walker = { id: number; outfit: number; height: number; width: number; axis: "x" | "z"; line: number; dir: 1 | -1; speed: number; phase: number; look: Look; human?: string };

function Person({ w }: { w: Walker }) {
  const group = useRef<THREE.Group>(null);
  const rig = useRef<CharacterHandle>(null);
  const human = useRef<HumanHandle>(null);
  const pauseUntil = useRef(0);
  const routeTime = useRef(0);
  const previous = useRef(0);
  const target = useMemo<Neighbor>(() => {
    let line = w.id % lines.length;
    const name = names[w.id % names.length];
    return { kind: "neighbor", id: "walker-" + w.id, name, x: Infinity, z: Infinity, talk() {
      pauseUntil.current = live.t + 7;
      useGame.getState().setInteractionNotice(name + " · " + lines[line]);
      line = (line + 1) % lines.length;
    } };
  }, [w]);
  useEffect(() => registerInteraction(target), [target]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const t = live.t;
    const chatting = t < pauseUntil.current;
    if (!chatting) routeTime.current += Math.max(0, t - previous.current);
    previous.current = t;
    const progress = (routeTime.current * w.speed + w.phase + (w.dir < 0 ? STRAIGHT + TURN : 0)) % ROUTE;
    const end = STRAIGHT / 2;
    let along: number;
    let side: number;
    let heading: number;
    if (progress < STRAIGHT) {
      along = progress - end;
      side = -TURN_RADIUS;
      heading = 0;
    } else if (progress < STRAIGHT + TURN) {
      heading = (progress - STRAIGHT) / TURN_RADIUS;
      along = end + TURN_RADIUS * Math.sin(heading);
      side = -TURN_RADIUS * Math.cos(heading);
    } else if (progress < 2 * STRAIGHT + TURN) {
      along = end - (progress - STRAIGHT - TURN);
      side = TURN_RADIUS;
      heading = Math.PI;
    } else {
      heading = Math.PI + (progress - 2 * STRAIGHT - TURN) / TURN_RADIUS;
      along = -end + TURN_RADIUS * Math.sin(heading);
      side = -TURN_RADIUS * Math.cos(heading);
    }
    if (w.axis === "z") {
      g.position.set(w.line + side, 0.11, along);
      g.rotation.y = heading;
    } else {
      g.position.set(along, 0.11, w.line + side);
      g.rotation.y = Math.PI / 2 - heading;
    }
    target.x = g.position.x;
    target.z = g.position.z;
    if (chatting) g.rotation.y = Math.atan2(live.pos.x-target.x, live.pos.z-target.z);
    // Skip animating people far from the player; they are specks there anyway.
    const near = Math.abs(g.position.x - live.pos.x) + Math.abs(g.position.z - live.pos.z) < 90;
    g.visible = near;
    if (near) {
      rig.current?.pose(t * w.speed * 1.9 + w.phase, 0.7, t);
      human.current?.update(Math.min(dt, 0.05), chatting ? 0 : w.speed);
    }
  });
  return (
    <group ref={group} scale={[w.width, w.height, w.width]}>
      {w.human ? (
        <Suspense fallback={null}>
          <Human ref={human} id={w.human} outfit={w.outfit} />
        </Suspense>
      ) : (
        <Character ref={rig} look={w.look} />
      )}
    </group>
  );
}

/** People strolling the sidewalks. Each walker keeps a stable appearance and conversation. */
export default function Pedestrians({ count = 28 }: { count?: number }) {
  const walkers = useMemo(() => {
    const r = mulberry32(2024);
    return Array.from({ length: count }, (_, id): Walker => {
      const block = Math.floor(r() * 8) - 4; // which block's edge
      const side = r() < 0.5 ? -1 : 1;
      return {
        id, outfit: Math.floor(r() * 8), height: .93 + r() * .14, width: .89 + r() * .23,
        axis: id === 0 ? "x" : r() < 0.5 ? "x" : "z",
        line: id === 0 ? 11.4 : block * CHUNK + side * INSET,
        dir: id === 0 ? 1 : r() < 0.5 ? 1 : -1,
        speed: 1.1 + r() * 0.6,
        phase: id === 0 ? STRAIGHT / 2 + 0.45 : r() * SPAN,
        look: lookFor(r),
        // The player wears the first body; the crowd shares the rest (or all, if there is only one).
        human: HUMANS.length ? HUMANS[HUMANS.length > 1 ? 1 + Math.floor(r() * (HUMANS.length - 1)) : 0] : undefined,
      };
    });
  }, [count]);
  return (
    <>
      {walkers.map((w, i) => (
        <Person key={i} w={w} />
      ))}
    </>
  );
}

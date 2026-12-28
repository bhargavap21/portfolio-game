"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useGame } from "@/lib/store";
import { doors, interactables, live } from "./shared";

/** How close the player must be for an automatic door to open, in metres. */
const SENSE = 3.8;

export type DoorProps = {
  id: string;
  /** The door's centre at floor level in world coordinates, for sensing and the E prompt. */
  world: [number, number];
  /** Position and yaw inside the parent group; the door's plane is local x / y, it opens along local x (slide) or swings into -z. */
  position: [number, number, number];
  rotY?: number;
  width: number;
  height: number;
  /** Sliding glass pair (shop and office fronts) or one hinged leaf. */
  kind?: "slide" | "swing";
  /** Opens by itself as you walk up; otherwise E opens and shuts it. */
  auto?: boolean;
  /** Shown in the prompt for a manual door. */
  label?: string;
  look?: "glass" | "plywood" | "metal";
};

/**
 * A door that opens: two glass leaves that part, or one leaf on a hinge. It owns a collider across
 * its opening while shut, so a shut door is a wall and an open one is a way in. State lives in
 * `doors` (shared.ts), so the HUD, the E key and playtests can read and flip it.
 */
export default function Door({ id, world: [wx, wz], position, rotY = 0, width, height, kind = "slide", auto = true, label, look = "glass" }: DoorProps) {
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const [solid, setSolid] = useState(true);
  const state = useMemo(() => {
    const s = doors.get(id) ?? { want: false, open: 0, auto };
    doors.set(id, s);
    return s;
  }, [id, auto]);

  // A manual door is something to press E at.
  useEffect(() => {
    if (auto) return;
    const it = { id, title: label ?? "the door", ref: "", action: "door" as const, x: wx, z: wz };
    interactables.push(it);
    return () => {
      const i = interactables.indexOf(it);
      if (i > -1) interactables.splice(i, 1);
    };
  }, [auto, id, label, wx, wz]);

  const mats = useMemo(() => {
    const frame = new THREE.MeshStandardMaterial({ color: "#23272d", metalness: 0.85, roughness: 0.32 });
    const pane =
      look === "glass"
        ? new THREE.MeshStandardMaterial({ color: "#9fb7c4", metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.6 })
        : look === "metal"
          ? new THREE.MeshStandardMaterial({ color: "#505a58", roughness: 0.65, metalness: 0.3 })
          : new THREE.MeshStandardMaterial({ color: "#b48a5a", roughness: 0.85 });
    const handle = new THREE.MeshStandardMaterial({ color: "#c9ccd1", metalness: 1, roughness: 0.25 });
    return { frame, pane, handle };
  }, [look]);

  const mid = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, dt) => {
    if (state.auto) {
      const d = Math.hypot(live.pos.x - wx, live.pos.z - wz);
      state.want = d < SENSE && !useGame.getState().driving;
    }
    // Nobody shuts a manual door on themselves: it waits until the doorway is clear.
    if (!state.auto && !state.want && state.open > 0 && Math.hypot(live.pos.x - wx, live.pos.z - wz) < width / 2 + 0.3) {
      const across = Math.abs((live.pos.x - wx) * Math.sin(rotY) + (live.pos.z - wz) * Math.cos(rotY));
      if (across < 0.6) state.want = true;
    }
    const target = state.want ? 1 : 0;
    const speed = kind === "slide" ? 2.6 : 1.8;
    state.open += THREE.MathUtils.clamp(target - state.open, -speed * dt, speed * dt);
    const e = state.open * state.open * (3 - 2 * state.open); // ease in and out
    if (kind === "slide") {
      const slide = e * (width / 2) * 0.92;
      if (left.current) left.current.position.x = -width / 4 - slide;
      if (right.current) right.current.position.x = width / 4 + slide;
    } else if (left.current) {
      left.current.rotation.y = e * 1.55;
      // Standing open, the leaf is a black slab across the view when the camera follows you past it.
      const near = e > 0.5 && camera.position.distanceTo(left.current.localToWorld(mid.set(width / 2, height / 2, 0))) < width / 2 + 1.2;
      left.current.visible = !near;
    }
    const s = state.open < 0.35;
    if (s !== solid) setSolid(s);
  });

  const t = 0.06;
  const leaf = (w: number) => (
    <>
      <mesh material={mats.pane} position={[0, height / 2, 0]} castShadow={look !== "glass"}>
        <boxGeometry args={[w - 0.08, height - 0.08, look === "glass" ? 0.02 : 0.05]} />
      </mesh>
      {/* Frame: stiles, rails and a pull bar */}
      {[-1, 1].map((sx) => (
        <mesh key={sx} material={mats.frame} position={[(sx * (w - 0.06)) / 2, height / 2, 0]}>
          <boxGeometry args={[0.06, height, t]} />
        </mesh>
      ))}
      {[0.03, height - 0.03, 0.95].map((y) => (
        <mesh key={y} material={mats.frame} position={[0, y, 0]}>
          <boxGeometry args={[w, y === 0.95 ? 0.04 : 0.08, t]} />
        </mesh>
      ))}
    </>
  );

  return (
    <group position={position} rotation-y={rotY}>
      {kind === "slide" ? (
        <>
          <group ref={left} position-x={-width / 4}>
            {leaf(width / 2)}
            <mesh material={mats.handle} position={[width / 4 - 0.12, 1.1, 0.06]}>
              <boxGeometry args={[0.03, 0.7, 0.03]} />
            </mesh>
          </group>
          <group ref={right} position-x={width / 4}>
            {leaf(width / 2)}
            <mesh material={mats.handle} position={[-width / 4 + 0.12, 1.1, 0.06]}>
              <boxGeometry args={[0.03, 0.7, 0.03]} />
            </mesh>
          </group>
        </>
      ) : (
        <group ref={left} position-x={-width / 2}>
          <group position-x={width / 2}>
            {leaf(width)}
            <mesh material={mats.handle} position={[width / 2 - 0.14, 1.05, 0.07]}>
              <sphereGeometry args={[0.045, 12, 8]} />
            </mesh>
            <mesh material={mats.handle} position={[width / 2 - 0.14, 1.05, -0.07]}>
              <sphereGeometry args={[0.045, 12, 8]} />
            </mesh>
          </group>
        </group>
      )}
      {solid && (
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[width / 2, height / 2, 0.08]} position={[0, height / 2, 0]} />
        </RigidBody>
      )}
    </group>
  );
}

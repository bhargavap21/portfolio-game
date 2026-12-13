"use client";
import { forwardRef, useEffect, useImperativeHandle, useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

/**
 * Realistic skinned people (Mixamo characters converted by blender/people.py).
 *
 * Every body is /models/people/<id>.glb: one skinned mesh on a Mixamo skeleton whose
 * bone names have had their "mixamorig:" prefix stripped, in metres, feet at y = 0,
 * facing +z. The clips live once in /models/people/anims.glb ("Idle", "Walk", "Run", "StartWalk")
 * and drive any body, because every body shares the bone names.
 *
 * Empty until the converted files are committed; callers fall back to the blocky Character.
 */
export const HUMANS: string[] = ["ch31", "ch01", "ch23", "ch33", "ch42"];
const ANIMS = "/models/people/anims.glb";
const url = (id: string) => `/models/people/${id}.glb`;

/** Speeds the clips were authored at, in m/s, so feet don't skate when we play them faster. */
const WALK_CLIP_SPEED = 1.45;
const RUN_CLIP_SPEED = 4.2;

/** Call every frame with the frame time and how fast the body moves over the ground (m/s). */
export type HumanHandle = { update: (dt: number, speed: number) => void };

const Human = forwardRef<HumanHandle, { id: string }>(function Human({ id }, ref) {
  const { scene } = useGLTF(url(id));
  const { animations } = useGLTF(ANIMS);

  // Each person needs its own skeleton, so clone with SkeletonUtils (a plain clone shares bones).
  const body = useMemo(() => {
    const c = SkeletonUtils.clone(scene) as THREE.Group;
    c.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // the bind-pose bounds don't follow the animation
        // Hair cards come in alpha-blended, which sorts badly against the head; cut them out instead.
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mt) => {
          if (mt.transparent) {
            mt.transparent = false;
            mt.alphaTest = 0.5;
            mt.depthWrite = true;
          }
        });
      }
    });
    return c;
  }, [scene]);

  const rig = useMemo(() => {
    const mixer = new THREE.AnimationMixer(body);
    const clip = (name: string) => {
      const c = animations.find((a) => a.name === name) ?? animations.find((a) => a.name.toLowerCase().includes(name.toLowerCase()));
      if (!c) return null;
      // Walk and run are downloaded "In Place", so the capsule, not the clip, moves the body.
      const a = mixer.clipAction(c);
      a.play();
      a.setEffectiveWeight(0);
      return a;
    };
    const idle = clip("Idle");
    const walk = clip("Walk");
    const run = clip("Run");
    // Mixamo's "Start Walking" steps off from a standstill. It travels, so pin its hips in x/z:
    // the capsule moves the body. Played once, then the walk loop takes over.
    const startSrc = animations.find((a) => a.name === "StartWalk");
    let start: THREE.AnimationAction | null = null;
    if (startSrc) {
      const c = startSrc.clone();
      const hips = c.tracks.find((t) => /Hips\.position$/.test(t.name));
      if (hips) {
        const v = hips.values;
        for (let i = 0; i < v.length; i += 3) {
          v[i] = v[0];
          v[i + 2] = v[2];
        }
      }
      start = mixer.clipAction(c);
      start.setLoop(THREE.LoopOnce, 1);
      start.clampWhenFinished = true;
      start.setEffectiveWeight(0);
    }
    idle?.setEffectiveWeight(1);
    return { mixer, idle, walk, run, start, still: 1, startW: 0, w: { idle: 1, walk: 0, run: 0 } };
  }, [body, animations]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

  useImperativeHandle(
    ref,
    () => ({
      update(dt, speed) {
        // Target weights: idle below a stroll, walk up to ~2.5 m/s, then blend into the run.
        const moving = THREE.MathUtils.smoothstep(speed, 0.15, 0.9);
        const running = THREE.MathUtils.smoothstep(speed, 2.5, 5.5);
        const target = { idle: 1 - moving, walk: moving * (1 - running), run: moving * running };
        const k = Math.min(1, dt * 8);
        // Stepping off after standing a while: lead with the start-walking clip for its first steps.
        if (speed < 0.15) rig.still += dt;
        else if (rig.still > 0.5 && running < 0.5 && rig.start) {
          rig.start.reset().play();
          rig.start.time = 0.25;
          rig.start.timeScale = 1.5;
          rig.startW = 1;
          rig.still = 0;
        } else rig.still = 0;
        if (rig.start) {
          rig.startW = rig.start.isRunning() && rig.start.time < 1.6 && speed > 0.15 ? rig.startW : Math.max(0, rig.startW - dt * 4);
          rig.start.setEffectiveWeight(rig.startW);
        }
        const rest = 1 - rig.startW;
        for (const n of ["idle", "walk", "run"] as const) {
          rig.w[n] += (target[n] - rig.w[n]) * k;
          rig[n]?.setEffectiveWeight(rig.w[n] * rest);
        }
        if (rig.walk) rig.walk.timeScale = THREE.MathUtils.clamp(speed / WALK_CLIP_SPEED, 0.6, 2.2);
        if (rig.run) rig.run.timeScale = THREE.MathUtils.clamp(speed / RUN_CLIP_SPEED, 0.7, 2.4);
        rig.mixer.update(dt);
      },
    }),
    [rig],
  );

  return <primitive object={body} />;
});

export default Human;

export function preloadHumans() {
  if (!HUMANS.length) return;
  // The player's body and the clips first; the crowd's bodies stream in as they appear.
  useGLTF.preload(ANIMS);
  useGLTF.preload(url(HUMANS[0]));
}

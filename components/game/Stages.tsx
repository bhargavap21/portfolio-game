"use client";
import { Suspense, createContext, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { unstable_forceFrameRate } from "scheduler";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGame } from "@/lib/store";
import { go } from "./later";

/**
 * The world comes in stages, so you can walk as soon as there is ground to walk on. Stage 0 is what that takes: the
 * land, the house, you, and the whole skyline as plain blocks. Each later stage is fetched, built, sent to the
 * graphics card and compiled out of sight, a little a frame, and shown when it is ready; then the next one starts.
 *
 *   0 land, house, player   1 buildings, neighbours   2 trees, street furniture   3 vehicles, furniture at home
 *   4 landmarks             5 grass, traffic, people  (6: the volumetric sky, Effects.tsx)
 */
export const LAST = 5;

type Pass = { stage: number; expect: (at: number) => void; settle: (at: number) => void };
const Ctx = createContext<Pass | null>(null);

/** Milliseconds a frame may spend on building: a few, or a share of the frame where frames are long anyway. */
let share = 5;

export function Stages({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState(0);
  const left = useRef<number[]>([]);
  const expect = useCallback((at: number) => void (left.current[at] = (left.current[at] ?? 0) + 1), []);
  const settle = useCallback((at: number) => {
    if (--left.current[at] > 0) return;
    if (at === 0) go();
    useGame.getState().setStage(at + 1);
    // A transition: React builds it in slices and lets frames through in between.
    startTransition(() => setStage(at + 1));
  }, []);
  useFrame((_, dt) => {
    const now = Math.min(60, Math.max(5, dt * 1000 * 0.15));
    share += (now - share) * 0.2;
    // React gives way after 5 ms by default; at a second a frame it would take minutes to build a street.
    unstable_forceFrameRate(share < 8 ? 0 : Math.round(1000 / share));
  });
  const pass = useMemo(() => ({ stage, expect, settle }), [stage, expect, settle]);
  return <Ctx.Provider value={pass}>{children}</Ctx.Provider>;
}

export function Stage({ at, children }: { at: number; children: ReactNode }) {
  const { stage, expect, settle } = useContext(Ctx)!;
  useLayoutEffect(() => expect(at), [at, expect]);
  if (stage < at) return null;
  return (
    <Suspense fallback={null}>
      <Reveal at={at} done={() => settle(at)}>{children}</Reveal>
    </Suspense>
  );
}

/** Where the scene is drawn before the effects: shaders differ between a buffer and the screen, so compile for the right one. */
const buffer = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });

/** On the timeline in the browser's performance tools, and for scripts/perf.cjs --stages. */
const mark = (at: number, what: string) => performance.mark(`stage ${at} ${what}`);

function Reveal({ at, children, done }: { at: number; children: ReactNode; done: () => void }) {
  const group = useRef<THREE.Group>(null);
  const { gl, camera, scene } = useThree();
  const work = useRef<{ textures: THREE.Texture[]; meshes: THREE.Mesh[]; waits: Promise<unknown>[]; step: "make" | "wait" | "show" | "shown" } | null>(null);
  // Counted from mount, when everything inside has been fetched.
  useEffect(() => {
    mark(at, "built");
    const textures = new Set<THREE.Texture>();
    const meshes = new Map<THREE.Material, THREE.Mesh>();
    group.current!.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.material) return;
      for (const mat of [m.material].flat()) {
        if (!meshes.has(mat)) meshes.set(mat, m);
        for (const v of Object.values(mat)) if ((v as THREE.Texture | null)?.isTexture && !(v as THREE.Texture).isRenderTargetTexture && (v as THREE.Texture).image) textures.add(v);
      }
    });
    work.current = { textures: [...textures], meshes: [...new Set(meshes.values())], waits: [], step: "make" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useFrame(() => {
    const w = work.current;
    if (!w || w.step === "shown") return;
    if (w.step === "make") {
      const until = performance.now() + (useGame.getState().ready ? share : 80);
      // Shaders first: they compile on other threads while the pictures go over.
      while (w.meshes.length && performance.now() < until) {
        const some = w.meshes.splice(0, 6);
        const target = gl.getRenderTarget();
        if (gl.toneMapping === THREE.NoToneMapping) gl.setRenderTarget(buffer);
        const few = { traverse: (f: (o: THREE.Object3D) => void) => some.forEach(f), traverseVisible: () => {} };
        w.waits.push(gl.compileAsync(few as unknown as THREE.Object3D, camera, scene));
        gl.setRenderTarget(target);
      }
      while (w.textures.length && performance.now() < until) gl.initTexture(w.textures.pop()!);
      if (w.meshes.length || w.textures.length) return;
      mark(at, "sent");
      w.step = "wait";
      void Promise.all(w.waits).then(() => (w.step = "show"));
    } else if (w.step === "show") {
      group.current!.visible = true;
      mark(at, "shown");
      w.step = "shown";
      // The next one after this one has been drawn.
      requestAnimationFrame(() => requestAnimationFrame(done));
    }
  });
  return (
    <group ref={group} visible={false}>
      {children}
    </group>
  );
}

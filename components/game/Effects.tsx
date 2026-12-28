"use client";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";

const Sky3D = lazy(() => import("./Sky3D"));

/**
 * The ambient occlusion pass draws the scene twice more to find what is see-through, and each time three.js
 * would draw the shadow map and work out every object's place again. Nothing has moved since the main draw: skip both.
 */
type AoPass = { scene: THREE.Scene; renderTransparency?: (r: THREE.WebGLRenderer) => void; lean?: boolean };
function lean(pass: AoPass | null) {
  const full = pass?.renderTransparency;
  if (!pass || !full || pass.lean) return;
  pass.lean = true;
  pass.renderTransparency = (r) => {
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    pass.scene.matrixWorldAutoUpdate = false;
    full.call(pass, r);
    r.shadowMap.autoUpdate = shadows;
    pass.scene.matrixWorldAutoUpdate = true;
  };
}

/** Film look: ambient occlusion in the corners, bloom on lit windows and beacons, a warm grade. */
function Chain({ sky }: { sky?: "low" | "medium" | "high" }) {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO ref={lean as never} aoRadius={2.2} intensity={1.7} distanceFalloff={0.6} halfRes quality="performance" />
      <>{sky && <Sky3D quality={sky} />}</>
      <Bloom mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.7} />
      <HueSaturation saturation={-0.04} />
      <BrightnessContrast contrast={0.03} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.38} />
      <SMAA />
    </EffectComposer>
  );
}

type Sky = "low" | "medium" | "high";
const STEPS: (Sky | undefined)[] = ["medium", "low", undefined]; // undefined: the painted dome

/**
 * The clouds are the dearest thing on screen, so a graphics card that can't keep up drops them first: to
 * fewer pixels, then to the painted dome. One way only, or the sky would flick back and forth.
 */
function StepDown({ onSlow }: { onSlow: () => void }) {
  const s = useRef({ wait: 5, time: 0, frames: 0 });
  useFrame((_, dt) => {
    const c = s.current;
    if (dt > 1.5) return; // a pause or a load, not a slow frame
    if (c.wait > 0) return void (c.wait -= dt);
    c.time += dt;
    c.frames++;
    if (c.time < 4) return;
    const fps = c.frames / c.time;
    Object.assign(c, { time: 0, frames: 0 });
    if (fps < 34) {
      c.wait = 5;
      onSlow();
    }
  });
  return null;
}

export default function Effects() {
  const [q] = useState(() => new URLSearchParams(window.location.search).get("sky"));
  const [step, setStep] = useState(0);
  // For playtests: how far the sky has stepped down.
  useEffect(() => void Object.assign(window, { __skyStep: step }), [step]);
  const sky = q === "dome" ? undefined : ["low", "medium", "high"].includes(q ?? "") ? (q as Sky) : STEPS[step];
  return (
    <>
      {!q && step < STEPS.length - 1 && <StepDown onSlow={() => setStep((n) => n + 1)} />}
      <Suspense fallback={<Chain />}>
        <Chain sky={sky} />
      </Suspense>
    </>
  );
}

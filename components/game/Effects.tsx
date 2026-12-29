"use client";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { useGame } from "@/lib/store";
import { LAST } from "./Stages";
import { ToneMappingMode, type BloomEffect } from "postprocessing";

const Sky3D = lazy(() => import("./Sky3D"));

/**
 * Ambient occlusion has to know what is see-through, or glass is shaded like the wall behind it. The library finds
 * out by walking the whole world five times a frame and drawing it twice more. The picture just drawn already has
 * the list, so draw those few things alone, in a scene that borrows them and the lights.
 */
type AoPass = {
  scene: THREE.Scene;
  camera: THREE.Camera;
  configuration: { transparencyAware: boolean };
  autoDetectTransparency: boolean;
  renderTransparency: (r: THREE.WebGLRenderer) => void;
  lean?: boolean;
};
function lean(pass: AoPass | null) {
  if (!pass?.renderTransparency || pass.lean) return;
  pass.lean = true;
  pass.configuration.transparencyAware = true;
  pass.autoDetectTransparency = false;
  const full = pass.renderTransparency;
  const real = pass.scene;
  const few = new THREE.Scene();
  few.matrixWorldAutoUpdate = false;
  let lights: THREE.Object3D[] = [];
  let count = 0;
  // What the library shows and hides in turn: things that don't write depth, then things that do.
  let list: THREE.Object3D[] = [];
  few.traverse = (each) => list.forEach(each);
  pass.renderTransparency = (r) => {
    if (count++ % 240 === 0) {
      lights = [];
      real.traverse((o) => void ((o as THREE.Light).isLight && lights.push(o)));
    }
    const drawn = r.renderLists.get(real, 0).transparent as { object: THREE.Object3D }[];
    list = [...new Set(drawn.map((d) => d.object))];
    few.children = [...lights, ...list];
    few.fog = real.fog;
    few.environment = real.environment;
    few.environmentIntensity = real.environmentIntensity;
    few.environmentRotation = real.environmentRotation;
    const shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    pass.scene = few;
    full.call(pass, r);
    pass.scene = real;
    r.shadowMap.autoUpdate = shadows;
    few.children = [];
  };
}

/**
 * Bloom blurs the picture down to a few pixels across and back up, so one pixel that isn't a number, a speck on a
 * roof 100 m away, comes back as a white rectangle over most of the screen. Keep such pixels out of the blur.
 * It tests the bits because a graphics driver may assume NaN never happens and drop a plain comparison.
 */
function onlyNumbers(bloom: BloomEffect | null) {
  const m = bloom?.luminanceMaterial;
  if (!m || m.userData.onlyNumbers) return;
  m.userData.onlyNumbers = true;
  m.fragmentShader = m.fragmentShader.replace(
    "float l=luminance(texel.rgb);",
    "float l=luminance(texel.rgb);if((floatBitsToUint(l)&0x7f800000u)==0x7f800000u){gl_FragColor=vec4(0.0);return;}",
  );
  m.needsUpdate = true;
}

/** Film look: ambient occlusion in the corners, bloom on lit windows and beacons, a warm grade. */
function Chain({ sky, corners }: { sky?: "low" | "medium" | "high"; corners: boolean }) {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <>{corners && <N8AO ref={lean as never} aoRadius={2.2} intensity={1.7} distanceFalloff={0.6} halfRes quality="performance" />}</>
      <>{sky && <Sky3D quality={sky} />}</>
      <Bloom ref={onlyNumbers as never} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.7} />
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
 * fewer pixels, then to the painted dome. If that isn't enough, a high-density screen is drawn at fewer
 * pixels, a quarter step at a time. One way only, or the picture would flick back and forth.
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
  const dpr = useThree((s) => s.viewport.dpr);
  const setDpr = useThree((s) => s.setDpr);
  const skyLeft = !q && step < STEPS.length - 1;
  // For playtests: how far the sky has stepped down.
  useEffect(() => void Object.assign(window, { __skyStep: step }), [step]);
  // Ambient occlusion is many shaders to build: once there are buildings for it to shade.
  const corners = useGame((s) => s.stage > 1);
  const all = useGame((s) => s.stage > LAST);
  const sky = q === "dome" || !all ? undefined : ["low", "medium", "high"].includes(q ?? "") ? (q as Sky) : STEPS[step];
  return (
    <>
      {all && (skyLeft || dpr > 1) && <StepDown onSlow={() => (skyLeft ? setStep((n) => n + 1) : setDpr(Math.max(1, dpr - 0.25)))} />}
      <Suspense fallback={<Chain corners={corners} />}>
        <Chain sky={sky} corners={corners} />
      </Suspense>
    </>
  );
}

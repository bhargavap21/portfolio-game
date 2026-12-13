"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { useGame, type TimeOfDay } from "@/lib/store";
import { live } from "./shared";
import suns from "./sky.json";

/**
 * Time of day. Each mode has a photographed sky (Poly Haven, baked by blender/sky.py): a JPG for the
 * background and a small HDR for image-based light. The sun is a real light pointed where the sky's
 * sun is, so shadows agree with the picture.
 */
export type Mood = {
  sun: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  env: number;
  bg: number;
  fog: string;
  fogNear: number;
  fogFar: number;
  /** Multiplier on every lit-window emissive map. */
  windows: number;
  /** 0..1, street lamps and their light pools. */
  lamps: number;
  exposure: number;
};

const lift = (d: number[], minY: number) => {
  const v = new THREE.Vector3(d[0], Math.max(d[1], minY), d[2]).normalize();
  return [v.x, v.y, v.z] as [number, number, number];
};

export const MOODS: Record<TimeOfDay, Mood> = {
  day: {
    sun: lift(suns.day, 0.55),
    sunColor: "#fff1dc",
    sunIntensity: 3.1,
    hemiSky: "#cfe0ff",
    hemiGround: "#6b6457",
    hemi: 0.55,
    env: 0.85,
    bg: 1,
    fog: "#b3b7c3",
    fogNear: 110,
    fogFar: 300,
    windows: 0.12,
    lamps: 0,
    exposure: 1,
  },
  sunset: {
    // The photographed sun sits on the horizon; lift the light a little so streets aren't all shadow.
    sun: lift(suns.sunset, 0.2),
    sunColor: "#ffa766",
    sunIntensity: 2.6,
    hemiSky: "#ffcfa8",
    hemiGround: "#4a4250",
    hemi: 0.45,
    env: 0.75,
    bg: 1,
    fog: "#cebfac",
    fogNear: 70,
    fogFar: 240,
    windows: 0.9,
    lamps: 0.55,
    exposure: 1,
  },
  night: {
    // Moonlight, from the glow in the night sky.
    sun: lift(suns.night, 0.6),
    sunColor: "#9db4ff",
    sunIntensity: 0.45,
    hemiSky: "#3b4c70",
    hemiGround: "#171a22",
    hemi: 0.4,
    env: 0.6,
    bg: 1,
    fog: "#2a3247",
    fogNear: 45,
    fogFar: 190,
    windows: 1.7,
    lamps: 1,
    exposure: 1.15,
  },
};

/** Live lighting values that other components read in their own frame loop (lamps, windows). */
export const mood = { current: MOODS.day };

/** Materials with lit windows; their emissive intensity follows the time of day. */
const glowing = new Map<THREE.MeshStandardMaterial, number>();
export function registerGlow(m: THREE.MeshStandardMaterial, base = m.emissiveIntensity) {
  glowing.set(m, base);
  m.emissiveIntensity = base * mood.current.windows;
}

/** Lamp bulbs: dim by day, bright after dark. */
const bulbs = new Map<THREE.MeshStandardMaterial, number>();
export function registerLamp(m: THREE.MeshStandardMaterial, base = m.emissiveIntensity) {
  bulbs.set(m, base);
  m.emissiveIntensity = base * Math.max(0.08, mood.current.lamps);
}

function Sky({ tod }: { tod: TimeOfDay }) {
  const { scene } = useThree();
  const bg = useLoader(THREE.TextureLoader, `/sky/${tod}.jpg`);
  const hdr = useLoader(HDRLoader, `/sky/${tod}.hdr`);
  useEffect(() => {
    bg.mapping = THREE.EquirectangularReflectionMapping;
    bg.colorSpace = THREE.SRGBColorSpace;
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = bg;
    scene.environment = hdr;
  }, [bg, hdr, scene]);
  return null;
}

/** The shadow-casting sun follows the player, so shadows stay sharp wherever you walk. */
function Sun({ m, shadowSize }: { m: Mood; shadowSize: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const dir = useMemo(() => new THREE.Vector3(...m.sun), [m]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    // Snap to a grid of shadow texels so shadows don't shimmer while walking.
    const step = 120 / shadowSize;
    const x = Math.round(live.pos.x / step) * step;
    const z = Math.round(live.pos.z / step) * step;
    l.position.set(x, 0, z).addScaledVector(dir, 90);
    l.target.position.set(x, 0, z);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      color={m.sunColor}
      intensity={m.sunIntensity}
      castShadow
      shadow-mapSize={[shadowSize, shadowSize]}
      shadow-camera-left={-60}
      shadow-camera-right={60}
      shadow-camera-top={60}
      shadow-camera-bottom={-60}
      shadow-camera-far={220}
      shadow-bias={-0.0004}
      shadow-normalBias={0.03}
    />
  );
}

export default function Lighting({ shadowSize = 2048 }: { shadowSize?: number }) {
  const tod = useGame((s) => s.tod);
  const m = MOODS[tod];
  const { scene, gl } = useThree();

  useEffect(() => {
    mood.current = m;
    scene.fog = new THREE.Fog(m.fog, m.fogNear, m.fogFar);
    scene.environmentIntensity = m.env;
    scene.backgroundIntensity = m.bg;
    gl.toneMappingExposure = m.exposure;
    glowing.forEach((base, mat) => (mat.emissiveIntensity = base * m.windows));
    bulbs.forEach((base, mat) => (mat.emissiveIntensity = base * Math.max(0.08, m.lamps)));
  }, [m, scene, gl]);

  return (
    <>
      <Sky tod={tod} />
      <hemisphereLight args={[m.hemiSky, m.hemiGround, m.hemi]} />
      <Sun m={m} shadowSize={shadowSize} />
    </>
  );
}

"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGame } from "@/lib/store";
import { live } from "./shared";
import { atmos, setStrikeHandler } from "./atmosphere";

/**
 * Weather you can see and hear: rain streaks around the camera (one draw call, moved entirely in the
 * vertex shader), streets that darken and turn glossy as they get wet with puddles that mirror the
 * sky, a hiss of rain and thunder after lightning. The weather itself (what, how much) lives in
 * atmosphere.ts and is eased there.
 */

/* ---------- Wet ground ---------- */

/** Shared by every wet material: how wet the ground is right now, 0..1. */
const wetUniform = { value: 0 };

/**
 * Let a ground material get wet: darker, glossier and, where `puddles` > 0, pooled water in the
 * low spots (a world-space noise mask) that is nearly a mirror. Keeps any shader edit already on it.
 */
export function wetten(m: THREE.MeshStandardMaterial, puddles = 1) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uWet = wetUniform;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWetPos;")
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWetPos = (modelMatrix * wp).xyz;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWetPos;
        uniform float uWet;
        float wetHash(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
        float wetNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), u.x), mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float wetP = 0.0;
        if (uWet > 0.001) {
          vec2 q = vWetPos.xz * 0.11;
          float n = wetNoise(q) * 0.6 + wetNoise(q * 2.9 + 7.3) * 0.3 + wetNoise(q * 9.0) * 0.1;
          // Puddles fill as it keeps raining: the mask widens with wetness.
          wetP = smoothstep(0.62 - 0.12 * uWet, 0.68 - 0.12 * uWet, n) * ${puddles.toFixed(2)} * uWet;
          diffuseColor.rgb *= mix(1.0, 0.58, uWet) * mix(1.0, 0.7, wetP);
        }`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        // Hard ground goes glossy; grass only darkens and dulls a little.
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, uWet * ${puddles > 0 ? "1.0" : "0.25"});
        roughnessFactor = mix(roughnessFactor, 0.035, wetP);
        metalnessFactor = mix(metalnessFactor, 0.0, wetP);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, wetP));`,
      );
  };
  m.customProgramCacheKey = () => `${prevKey()}|wet${puddles}`;
  m.needsUpdate = true;
  return m;
}

/* ---------- Rain ---------- */

const BOX = 36; // metres of rain around the camera, each way
const TALL = 22;

const RAIN_VERT = /* glsl */ `
attribute vec4 aDrop; // x, y, z in 0..1, and a per-drop random
attribute float aEnd; // 0 top of the streak, 1 bottom
uniform float uTime;
uniform vec3 uWind;
uniform float uLen;
varying float vFade;
void main() {
  float speed = 13.0 + aDrop.w * 5.0;
  vec3 vel = vec3(uWind.x, -speed, uWind.z);
  vec3 p = aDrop.xyz * vec3(${BOX}.0, ${TALL}.0, ${BOX}.0) + vel * uTime;
  // Wrap the drops into a box around the camera, so the rain is always where you are.
  vec3 c = cameraPosition;
  p.xz = c.xz + mod(p.xz - c.xz + ${BOX / 2}.0, ${BOX}.0) - ${BOX / 2}.0;
  p.y = c.y - 6.0 + mod(p.y - (c.y - 6.0), ${TALL}.0);
  p -= normalize(vel) * uLen * aEnd;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  // Thin out far drops and those right in the lens.
  vFade = smoothstep(${BOX / 2}.0, 6.0, -mv.z) * smoothstep(0.4, 2.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vFade;
void main() {
  gl_FragColor = vec4(uColor, uOpacity * vFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function rainGeometry(n: number) {
  const drop = new Float32Array(n * 2 * 4);
  const end = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = [Math.random(), Math.random(), Math.random(), Math.random()];
    drop.set(v, i * 8);
    drop.set(v, i * 8 + 4);
    end[i * 2] = 0;
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("aDrop", new THREE.BufferAttribute(drop, 4));
  g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
  // Positions are computed in the shader; three still wants one to count vertices.
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

/* ---------- Sound ---------- */

/** A hiss of rain and thunder, synthesised from noise. Silent until a strike or rain, and while paused. */
const sound = {
  ctx: null as AudioContext | null,
  hiss: null as GainNode | null,
  noise: null as AudioBuffer | null,
  muted: false,
};

function audio() {
  if (sound.ctx) return sound.ctx;
  const AC = typeof window !== "undefined" ? window.AudioContext : undefined;
  if (!AC) return null;
  const ctx = new AC();
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) {
    // Brown-ish noise: deep for thunder; the hiss filter brightens it.
    b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = b * 3.5;
  }
  sound.noise = buf;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 900;
  const hiss = ctx.createGain();
  hiss.gain.value = 0;
  src.connect(hp).connect(hiss).connect(ctx.destination);
  src.start();
  sound.ctx = ctx;
  sound.hiss = hiss;
  return ctx;
}

function thunder() {
  const ctx = audio();
  if (!ctx || !sound.noise || sound.muted) return;
  // Sound arrives after the light: one to four seconds, as if the strike were a few hundred metres off.
  const at = ctx.currentTime + 1 + Math.random() * 3;
  const src = ctx.createBufferSource();
  src.buffer = sound.noise;
  src.playbackRate.value = 0.5 + Math.random() * 0.3;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 160 + Math.random() * 120;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(0.9, at + 0.08);
  g.gain.exponentialRampToValueAtTime(0.001, at + 3.5 + Math.random() * 2);
  src.connect(lp).connect(g).connect(ctx.destination);
  src.start(at);
  src.stop(at + 6);
}

export default function Weather({ drops = 8000 }: { drops?: number }) {
  const geo = useMemo(() => rainGeometry(drops), [drops]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uWind: { value: new THREE.Vector3(1.6, 0, 0.7) },
          uLen: { value: 0.55 },
          uColor: { value: new THREE.Color() },
          uOpacity: { value: 0 },
        },
        vertexShader: RAIN_VERT,
        fragmentShader: RAIN_FRAG,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    [drops],
  );
  const lines = useMemo(() => {
    const l = new THREE.LineSegments(geo, mat);
    l.frustumCulled = false;
    l.renderOrder = 2;
    return l;
  }, [geo, mat]);

  useEffect(() => {
    setStrikeHandler(thunder);
    // Pausing silences the rain too.
    const unsub = useGame.subscribe((s) => {
      sound.muted = s.overlay !== null || s.openRef !== null;
      if (sound.hiss && sound.ctx) sound.hiss.gain.setTargetAtTime(sound.muted ? 0 : atmos.w.rain * 0.05, sound.ctx.currentTime, 0.2);
    });
    return () => {
      unsub();
      setStrikeHandler(null);
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  useFrame(({ scene }) => {
    const r = atmos.w.rain;
    wetUniform.value = atmos.wet;
    lines.visible = r > 0.01;
    geo.setDrawRange(0, Math.round(drops * Math.min(1, r * 1.2)) * 2);
    const u = mat.uniforms;
    u.uTime.value = live.t;
    u.uOpacity.value = 0.32 + 0.25 * atmos.flash;
    // Rain catches whatever light there is: the fog colour is the colour of the air right now.
    const fog = scene.fog as THREE.Fog | null;
    if (fog) u.uColor.value.copy(fog.color).multiplyScalar(1.5).addScalar(0.03 + atmos.flash * 0.6);
    u.uWind.value.set(1.6 + 3 * atmos.w.storm, 0, 0.7 + atmos.w.storm);

    if (r > 0.02 && !sound.ctx && useGame.getState().started) audio();
    if (sound.hiss && sound.ctx && !sound.muted) sound.hiss.gain.setTargetAtTime(r * 0.05, sound.ctx.currentTime, 0.5);
  });

  return <primitive object={lines} />;
}

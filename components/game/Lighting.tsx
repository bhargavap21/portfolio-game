"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGame, type TimeOfDay } from "@/lib/store";
import { MOBILE, SHADOW_ONLY, live } from "./shared";
import { inHouse } from "./house";
import { roomAt } from "./sites";
import { RAMPS, atmos, clockLabel, moonDirection, ramp, stepAtmosphere, sunDirection, weatherLabel } from "./atmosphere";

/**
 * Time of day and the sky. A day runs continuously (atmosphere.ts): the sun and moon move, the sky
 * dome is drawn by a shader from the sun's height and the weather (gradient, sun and moon discs, stars,
 * drifting cloud), and the same dome is rendered into the environment map every few degrees of sun,
 * so reflections and fill light match the sky you see. One shadow-casting light is the sun by day and
 * the moon by night; lamps and lit windows come on as the light goes.
 */

/** Live lighting values that other components read in their own frame loop (lamps, windows). */
export const mood = { current: { windows: 0.12, lamps: 0 } };

/** Materials with lit windows; their emissive intensity follows the time of day. */
const glowing = new Map<THREE.MeshStandardMaterial, number>();
export function registerGlow(m: THREE.MeshStandardMaterial, base = m.emissiveIntensity) {
  glowing.set(m, base);
  m.emissiveIntensity = base * mood.current.windows;
}
/** For a material that is thrown away again, such as a shop's sign once you have left its street. */
export const unregisterGlow = (m: THREE.MeshStandardMaterial) => void glowing.delete(m);

/** Light through leaves: follows the daylight, so crowns don't glow at night. */
const foliage = new Map<THREE.MeshStandardMaterial, number>();
export function registerFoliage(m: THREE.MeshStandardMaterial) {
  foliage.set(m, m.emissiveIntensity);
}

/** Lamp bulbs: dim by day, bright after dark. */
const bulbs = new Map<THREE.MeshStandardMaterial, number>();
export function registerLamp(m: THREE.MeshStandardMaterial, base = m.emissiveIntensity) {
  bulbs.set(m, base);
  m.emissiveIntensity = base * Math.max(0.08, mood.current.lamps);
}

/* ---------- Sky dome ---------- */

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane, behind everything
}`;

/** Uniforms, stars, moon and the night's own colours: shared by this dome and the volumetric sky (Sky3D.tsx). */
export const NIGHT_SKY = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFog;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform float uSunVis;
uniform float uNight;
uniform float uCover;
uniform float uGloom;
uniform float uMist;
uniform float uFlash;
uniform float uTime;
uniform float uEnvPass;

/** Stars and the moon, \`d\` a direction with a height above 0. */
vec3 starsAndMoon(vec3 d) {
  vec3 sp = d * 190.0;
  vec3 cell = floor(sp);
  float r = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float star = step(0.9965, r) * smoothstep(0.45, 0.05, length(fract(sp) - 0.5));
  star *= 0.55 + 0.45 * sin(uTime * (1.5 + r * 3.0) + r * 60.0);
  vec3 c = vec3(0.9, 0.95, 1.0) * star * smoothstep(0.02, 0.25, d.y) * (1.0 - uCover) * (1.0 - uEnvPass) * 1.6;
  float md = max(dot(d, uMoonDir), 0.0);
  return c + vec3(0.85, 0.9, 1.0) * (smoothstep(0.99982, 0.99988, md) * 2.5 * (1.0 - uEnvPass) + pow(md, 400.0) * 0.1) * (1.0 - uCover * 0.8);
}
vec3 nightSky(vec3 d) {
  return mix(uHorizon, uZenith, pow(max(d.y, 0.0), 0.5)) + starsAndMoon(d) * uNight;
}`;

const SKY_FRAG = /* glsl */ `
${NIGHT_SKY}
varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hp = max(h, 0.0);
  float clearSky = 1.0 - uGloom;

  // Gradient: bright, warm-tinted horizon to deep zenith. Below the horizon, a darker haze.
  vec3 col = mix(uHorizon, uZenith, pow(hp, 0.5));
  col = mix(col, uHorizon * 0.6, smoothstep(0.0, -0.25, h));

  // Glow around the sun (wide and soft at dusk), and the disc itself.
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 5.0) * 0.22 + pow(sd, 48.0) * 0.6) * clearSky * uSunVis;
  float disc = smoothstep(0.99962, 0.99978, sd) * step(-0.02, h);
  col += uSunColor * disc * 30.0 * (1.0 - uEnvPass) * (1.0 - uCover * 0.6) * (1.0 - uGloom) * (1.0 - uGloom) * uSunVis;

  // Night: stars and the moon.
  if (uNight > 0.001) col += starsAndMoon(d) * uNight;

  // Cloud: a layer of fbm projected onto a plane overhead, drifting with the game clock.
  vec2 uv = d.xz / (h + 0.1) * 0.75 + vec2(uTime * 0.006, uTime * 0.0022);
  float n = fbm(uv);
  float thr = mix(0.7, 0.12, uCover);
  float c = smoothstep(thr, thr + 0.18, n) * smoothstep(-0.02, 0.14, h);
  float dens = smoothstep(thr, thr + 0.45, n);
  vec3 cl = mix(uCloudLit, uCloudShade, clamp(dens * 0.75 + uGloom * 0.35, 0.0, 1.0));
  cl += uSunColor * pow(sd, 6.0) * 0.45 * clearSky * uSunVis;
  col = mix(col, cl, c * mix(0.92, 1.0, uGloom));
  // A heavy sky is one grey lid.
  col = mix(col, uCloudShade * (1.0 + 0.25 * hp), uGloom * 0.75 * smoothstep(-0.05, 0.2, h));

  // Haze toward the horizon, thick in fog, matching the scene fog so the city dissolves into it.
  float haze = pow(1.0 - hp, 6.0) * 0.55 + uMist * pow(1.0 - hp, 1.6) * 0.95;
  col = mix(col, uFog, clamp(haze, 0.0, 1.0));

  // Lightning lights the cloud from inside.
  col += vec3(0.75, 0.8, 1.0) * uFlash * (0.6 + c * 2.5);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The volumetric sky is drawing (Sky3D.tsx): the dome hides and the scene leaves fog to that pass. */
export const skyMode = { volumetric: false };

const uniforms = {
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uCloudLit: { value: new THREE.Color() },
  uCloudShade: { value: new THREE.Color() },
  uSunVis: { value: 1 },
  uNight: { value: 0 },
  uCover: { value: 0 },
  uGloom: { value: 0 },
  uMist: { value: 0 },
  uFlash: { value: 0 },
  uTime: { value: 0 },
  uEnvPass: { value: 0 },
};

export { uniforms as skyUniforms };

function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

/* ---------- Per-frame light state ---------- */

const tmp: number[] = [];
const col = (stops: Parameters<typeof ramp>[0], e: number, out: THREE.Color) => {
  ramp(stops, e, tmp);
  return out.setRGB(tmp[0], tmp[1], tmp[2], THREE.LinearSRGBColorSpace);
};

const smooth = THREE.MathUtils.smoothstep;
const MOON = new THREE.Color().setRGB(0.32, 0.42, 0.85, THREE.LinearSRGBColorSpace);
const GREY = new THREE.Color().setRGB(0.5, 0.52, 0.56, THREE.LinearSRGBColorSpace);
const FLASH = new THREE.Color().setRGB(0.8, 0.85, 1.0, THREE.LinearSRGBColorSpace);

/** Everything the frame needs, recomputed from the hour and weather. */
const L = {
  sun: new THREE.Vector3(),
  moon: new THREE.Vector3(),
  key: new THREE.Vector3(),
  keyColor: new THREE.Color(),
  keyI: 0,
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  hemiI: 0,
  env: 1,
  exposure: 1,
  fog: new THREE.Color(),
  fogNear: 100,
  fogFar: 320,
  e: 1,
};

export { L as light };

const c1 = new THREE.Color();
function compute() {
  const w = atmos.w;
  sunDirection(atmos.hour, L.sun);
  moonDirection(atmos.hour, L.moon);
  const e = (L.e = L.sun.y);

  // Sky colours: clear-sky gradient, pulled toward grey cloud as the weather closes in.
  col(RAMPS.zenith, e, uniforms.uZenith.value);
  col(RAMPS.horizon, e, uniforms.uHorizon.value);
  col(RAMPS.sun, e, uniforms.uSunColor.value);
  ramp(RAMPS.light, e, tmp);
  const [sunI, hemiI, envI, exposure] = tmp;
  const dayLight = smooth(e, -0.12, 0.25); // 0 at night, 1 by mid-morning
  const greyDay = c1.copy(GREY).multiplyScalar(0.25 + 1.1 * dayLight * dayLight + 0.03);
  uniforms.uZenith.value.lerp(greyDay, w.gloom * 0.6);
  uniforms.uHorizon.value.lerp(greyDay, w.gloom * 0.5);

  // Cloud lit by the sun on top and the sky underneath; darker the heavier the weather.
  const lit = uniforms.uCloudLit.value
    .copy(uniforms.uSunColor.value)
    .multiplyScalar(0.02 + 0.95 * dayLight)
    .lerp(uniforms.uHorizon.value, 0.35);
  uniforms.uCloudShade.value.copy(lit).multiplyScalar(0.62 - 0.3 * w.gloom);
  lit.multiplyScalar(1 - 0.35 * w.gloom);

  const night = smooth(-e, 0.02, 0.2);
  uniforms.uSunDir.value.copy(L.sun);
  uniforms.uMoonDir.value.copy(L.moon);
  uniforms.uSunVis.value = smooth(e, -0.12, 0.02);
  uniforms.uNight.value = night;
  uniforms.uCover.value = w.cover;
  uniforms.uGloom.value = w.gloom;
  uniforms.uMist.value = w.mist;
  uniforms.uFlash.value = atmos.flash;
  uniforms.uTime.value = live.t;

  // Fog is the horizon's colour, so buildings fade into the sky behind them.
  L.fog.copy(uniforms.uHorizon.value).lerp(uniforms.uCloudShade.value, w.gloom * 0.5);
  L.fog.lerp(c1.copy(uniforms.uHorizon.value).multiplyScalar(1.15), w.mist * 0.5);
  uniforms.uFog.value.copy(L.fog);
  L.fogFar = THREE.MathUtils.lerp(900, 75, w.mist) * (1 - 0.35 * w.rain);
  L.fogNear = THREE.MathUtils.lerp(200, 2, Math.max(w.mist, w.rain * 0.7));

  // Key light: the sun, or the moon once the sun is down. Both are near zero where they hand over.
  const sunK = sunI * (1 - 0.9 * w.gloom) * (1 - 0.25 * w.cover);
  const moonK = 0.9 * night * (1 - 0.85 * w.cover);
  if (sunK >= moonK) {
    L.key.copy(L.sun);
    L.keyColor.copy(uniforms.uSunColor.value).lerp(GREY, w.gloom * 0.5);
    L.keyI = sunK;
  } else {
    L.key.copy(L.moon);
    L.keyColor.copy(MOON);
    L.keyI = moonK;
  }
  // Keep the shadow light a little above the horizon: a grazing light turns every street to shadow.
  if (L.key.y < 0.18) L.key.setY(0.18).normalize();

  // Overcast light is soft: less sun, more sky, and the sky light goes grey.
  col(RAMPS.hemiSky, e, L.hemiSky).lerp(c1.copy(GREY).multiplyScalar(0.3 + 1.2 * dayLight), w.gloom * 0.7);
  col(RAMPS.hemiGround, e, L.hemiGround);
  // Grey days get more sky light to make up for the sun; a storm sky is dark all the same.
  L.hemiI = hemiI * (1 + 0.45 * w.gloom * dayLight) * (1 - 0.55 * smooth(w.gloom, 0.7, 1)) + atmos.flash * 6;
  L.hemiSky.lerp(FLASH, Math.min(1, atmos.flash));
  L.env = envI * (1 - 0.45 * w.gloom) + atmos.flash * 0.8;
  L.exposure = exposure;

  mood.current.windows = 0.12 + 1.6 * smooth(-e, -0.2, 0.08) + 0.5 * w.gloom * dayLight;
  mood.current.lamps = Math.min(1, smooth(-e, -0.1, 0.03) + 0.75 * smooth(w.gloom, 0.6, 0.95) * dayLight);
}

const phaseOf = (e: number): TimeOfDay => (e > 0.15 ? "day" : e > -0.1 ? "sunset" : "night");

/** The shadow-casting sun follows the player, so shadows stay sharp wherever you walk. */
function KeyLight({ shadowSize }: { shadowSize: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    // Snap to a grid of shadow texels so shadows don't shimmer while walking.
    const step = 120 / shadowSize;
    const x = Math.round(live.pos.x / step) * step;
    const z = Math.round(live.pos.z / step) * step;
    l.position.set(x, 0, z).addScaledVector(L.key, 90);
    l.target.position.set(x, 0, z);
    l.target.updateMatrixWorld();
    l.color.copy(L.keyColor);
    l.intensity = L.keyI;
    // Off by not redrawing the map, not by castShadow: the number of shadows is built into every shader, and
    // changing it at dusk would rebuild them all.
    l.shadow.autoUpdate = L.keyI > 0.05;
  });
  useEffect(() => light.current!.shadow.camera.layers.enable(SHADOW_ONLY), []);
  return (
    <directionalLight
      ref={light}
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
  const { scene, gl, camera } = useThree();
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dome = useRef<THREE.Mesh>(null);
  const mat = useMemo(skyMaterial, []);

  // A copy of the dome in its own scene, rendered into the environment map now and then.
  const env = useMemo(() => {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
    return { scene: s, pmrem: new THREE.PMREMGenerator(gl), target: null as THREE.WebGLRenderTarget | null };
  }, [gl, mat]);

  useEffect(() => {
    scene.background = null;
    scene.fog = new THREE.Fog("#888", 100, 320);
    return () => {
      env.target?.dispose();
      env.pmrem.dispose();
      scene.environment = null;
    };
  }, [scene, env]);

  const indoors = useRef(0);
  const last = useRef({ sun: new THREE.Vector3(0, -2, 0), cover: -1, gloom: -1, mist: -1, t: -99, windows: -1, lamps: -1, clock: "", weather: "", phase: "" });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    stepAtmosphere(dt, live.t);
    compute();

    if (dome.current) {
      dome.current.position.copy(camera.position);
      dome.current.visible = !skyMode.volumetric;
    }
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(L.fog);
      fog.near = skyMode.volumetric ? 1e6 : L.fogNear;
      fog.far = skyMode.volumetric ? 2e6 : L.fogFar;
    }
    // Rooms have their own lamps, and sky light ignores roofs: turn it down while you are in one.
    const inside = roomAt(live.pos.x, live.pos.z) || inHouse(live.pos.x, live.pos.z) ? 1 : 0;
    indoors.current += (inside - indoors.current) * Math.min(1, dt * 2.5);
    const open = 1 - 0.6 * indoors.current;
    if (hemi.current) {
      hemi.current.color.copy(L.hemiSky);
      hemi.current.groundColor.copy(L.hemiGround);
      hemi.current.intensity = L.hemiI * open;
    }
    scene.environmentIntensity = L.env * (1 - 0.3 * indoors.current);
    gl.toneMappingExposure = L.exposure;

    const p = last.current;
    // Re-render the environment map once the sky has visibly changed (a degree or so of sun).
    const w = atmos.w;
    const stale =
      p.sun.dot(L.sun) < 0.99985 || Math.abs(p.cover - w.cover) > 0.04 || Math.abs(p.gloom - w.gloom) > 0.03 || Math.abs(p.mist - w.mist) > 0.05;
    const minGap = MOBILE ? 1.5 : 0.4;
    if (stale && (live.t - p.t > minGap || p.t < 0 || live.t < p.t)) {
      uniforms.uEnvPass.value = 1;
      const flash = uniforms.uFlash.value;
      uniforms.uFlash.value = 0;
      const rt = env.pmrem.fromScene(env.scene, 0, 0.1, 50);
      uniforms.uEnvPass.value = 0;
      uniforms.uFlash.value = flash;
      env.target?.dispose();
      env.target = rt;
      scene.environment = rt.texture;
      p.sun.copy(L.sun);
      p.cover = w.cover;
      p.gloom = w.gloom;
      p.mist = w.mist;
      p.t = live.t;
    }

    const through = THREE.MathUtils.clamp(L.e * 3 + 0.15, 0, 1) * (1 - 0.6 * w.gloom);
    foliage.forEach((base, mt) => (mt.emissiveIntensity = base * through));

    // Lamps and windows, only when they change enough to see.
    const m = mood.current;
    if (Math.abs(m.windows - p.windows) > 0.01) {
      p.windows = m.windows;
      glowing.forEach((base, mt) => (mt.emissiveIntensity = base * m.windows));
    }
    if (Math.abs(m.lamps - p.lamps) > 0.01) {
      p.lamps = m.lamps;
      bulbs.forEach((base, mt) => (mt.emissiveIntensity = base * Math.max(0.08, m.lamps)));
    }

    // The HUD's clock and weather, and the coarse phase other code reads (greetings, headlights).
    const clock = clockLabel(Math.floor(atmos.hour * 6) / 6);
    const weather = weatherLabel();
    const phase = phaseOf(L.e);
    if (clock !== p.clock || weather !== p.weather || phase !== p.phase) {
      p.clock = clock;
      p.weather = weather;
      p.phase = phase;
      useGame.getState().setSky({ clock, weather, tod: phase });
    }
  });

  return (
    <>
      <mesh ref={dome} material={mat} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[300, 48, 24]} />
      </mesh>
      <hemisphereLight ref={hemi} />
      <KeyLight shadowSize={shadowSize} />
    </>
  );
}

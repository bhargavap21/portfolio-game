"use client";
import { asset } from "@/lib/assets";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { EffectPass, Effect, EffectAttribute } from "postprocessing";
import { AerialPerspectiveEffect, PrecomputedTexturesGenerator, SkyMaterial } from "@takram/three-atmosphere";
import { CloudShape, CloudShapeDetail, CloudsEffect, LocalWeather, Turbulence } from "@takram/three-clouds";
import { Ellipsoid, Geodetic } from "@takram/three-geospatial";
import { atmos } from "./atmosphere";
import { NIGHT_SKY, light, skyMode, skyUniforms } from "./Lighting";

/**
 * The desktop sky: scattering computed the way real air does it (Bruneton's model) and ray-marched
 * volumetric clouds, from takram's three-geospatial (MIT). It replaces the painted dome in Lighting.tsx,
 * which stays as the phone sky, the environment map, and the fallback on a slow graphics card.
 *
 * The library works in its own units with a very bright sun, so the pass divides the picture by an
 * exposure `K`, lets the library add air and cloud, and multiplies it back: our lights, lamps and
 * windows keep the values they were tuned with. The library has no night to speak of. After dark the
 * moon stands in as a faint sun for the clouds, and the dome's stars and night colours are added.
 *
 * All lookup tables and cloud noise are generated on the graphics card at start; the only download is
 * a 16 KB blue-noise tile (scripts/blue-noise.py).
 */

/** World frame: somewhere at sea level. The place decides nothing but which clouds are overhead. */
const FRAME = Ellipsoid.WGS84.getNorthUpEastFrame(new Geodetic(THREE.MathUtils.degToRad(-122.3), THREE.MathUtils.degToRad(47.6), 0).toECEF());

const smooth = THREE.MathUtils.smoothstep;
const STRIP = 16;

class ToSkyUnits extends Effect {
  constructor(k: THREE.IUniform<number>) {
    super("ToSkyUnits", "uniform float uK; void mainImage(const in vec4 i, const in vec2 uv, const in float depth, out vec4 o) { o = vec4(i.rgb / uK, i.a); }", {
      attributes: EffectAttribute.DEPTH, // EffectPass runs depth effects first: without this it would come last
      uniforms: new Map([["uK", k as THREE.Uniform]]),
    });
  }
}

const GRADE = /* glsl */ `
uniform float uK;
uniform mat4 uInvProj;
uniform mat4 uCam;
uniform sampler2D uClouds;
uniform sampler2D uStrip;
uniform float uNightMix;
uniform float uGrey;
uniform vec3 uCloudNight;
uniform vec2 uFogRange;
${NIGHT_SKY}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 c = inputColor.rgb * uK;
  vec4 v = uInvProj * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec3 view = v.xyz / v.w;
  vec3 d = normalize((uCam * vec4(view, 0.0)).xyz);
  // The air at the horizon in this direction: brighter toward the sun. The city fades into it.
  vec3 air = texture2D(uStrip, vec2(atan(d.z, d.x) / 6.2831853, 0.5)).rgb * uK;
  air = mix(air, uFog, uGrey);
  float hp = max(d.y, 0.0);
  if (depth > 0.9999999) {
    float a = texture2D(uClouds, uv).a;
    c += (nightSky(d) * (1.0 - a) + uCloudNight * a) * uNightMix;
    // Rain and storm: one grey lid, thick toward the horizon; and fog.
    c = mix(c, mix(air, uCloudShade * (1.0 + 0.25 * hp), smoothstep(0.0, 0.3, hp)), uGloom * 0.7);
    c = mix(c, air, clamp(uMist * pow(1.0 - hp, 1.6) * 0.95 + smoothstep(0.045, 0.0, d.y), 0.0, 1.0));
    c += vec3(0.75, 0.8, 1.0) * uFlash * (0.6 + a * 1.6);
    // Glass, rain and lamp halos in front of the sky: they are in the picture this pass was given.
    vec4 front = texture2D(inputBuffer, uv);
    c = c * (1.0 - clamp(front.a, 0.0, 1.0)) + front.rgb;
  } else {
    float f = clamp((length(view) - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
    c = mix(c, air, f * f);
  }
  outputColor = vec4(min(c, vec3(200.0)), 1.0);
}`;

class SkyGrade extends Effect {
  constructor(uniforms: Record<string, THREE.IUniform>) {
    super("SkyGrade", GRADE, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map(Object.entries(uniforms) as [string, THREE.Uniform][]),
    });
  }
}

function blueNoise() {
  const N = 128, D = 32;
  const t = new THREE.Data3DTexture(new Uint8Array(N * N * D), N, N, D);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  fetch(asset("/textures/bluenoise.bin"))
    .then((r) => r.arrayBuffer())
    .then((b) => {
      const src = new Uint8Array(b);
      const out = t.image.data as unknown as Uint8Array;
      for (let k = 0; k < D; k++) for (let i = 0; i < N * N; i++) out[k * N * N + i] = (src[i] + k * 158.2) & 255; // golden ratio steps
      t.needsUpdate = true;
    })
    .catch(() => {});
  t.needsUpdate = true;
  return t;
}

/**
 * Draw the scattering tables now. The library spreads the work over idle time, but a game that draws
 * every frame has none to give, so the tables never arrived. It is a few dozen small draws; do them at
 * once, while the loading screen is up.
 */
function drawTables(gl: THREE.WebGLRenderer) {
  const generator = new PrecomputedTexturesGenerator(gl);
  const g = generator as unknown as { precompute: (...a: unknown[]) => Iterator<unknown> };
  const steps = g.precompute;
  g.precompute = function (...a) {
    const it = steps.apply(this, a);
    while (!it.next().done);
    return ([] as unknown[])[Symbol.iterator]();
  };
  const { autoClear } = gl;
  const rt = gl.getRenderTarget();
  generator.update().catch((e) => console.warn("sky tables", e));
  gl.autoClear = autoClear;
  gl.setRenderTarget(rt);
  return generator;
}

function build(gl: THREE.WebGLRenderer, camera: THREE.Camera, quality: "low" | "medium" | "high") {
  const generator = drawTables(gl);
  const textures = generator.textures;
  const K = { value: 1 };

  const clouds = new CloudsEffect(camera);
  clouds.qualityPreset = quality;
  // The library's own upscaling renders each pixel once in 16 frames, and never averages: thin cloud came
  // out speckled. Fewer pixels, all drawn every frame and averaged over time, are smooth for a similar price.
  clouds.temporalUpscale = false;
  clouds.resolutionScale = quality === "low" ? 0.33 : 0.5;
  Object.assign(clouds, {
    irradianceTexture: textures.irradianceTexture,
    scatteringTexture: textures.scatteringTexture,
    transmittanceTexture: textures.transmittanceTexture,
    localWeatherTexture: new LocalWeather(),
    shapeTexture: new CloudShape(),
    shapeDetailTexture: new CloudShapeDetail(),
    turbulenceTexture: new Turbulence(),
    stbnTexture: blueNoise(),
  });
  clouds.worldToECEFMatrix.copy(FRAME);
  clouds.localWeatherVelocity.set(0.0006, 0.0002);

  const air = new AerialPerspectiveEffect(camera, { sky: true, moon: false });
  Object.assign(air, {
    irradianceTexture: textures.irradianceTexture,
    scatteringTexture: textures.scatteringTexture,
    transmittanceTexture: textures.transmittanceTexture,
  });
  air.worldToECEFMatrix.copy(FRAME);

  // The horizon's colour all the way round, one pixel per direction, for the city to fade into.
  const strip = new THREE.WebGLRenderTarget(STRIP, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  strip.texture.wrapS = THREE.RepeatWrapping;
  strip.texture.minFilter = strip.texture.magFilter = THREE.LinearFilter;
  const skyMat = new SkyMaterial({ sun: false, moon: false });
  Object.assign(skyMat, {
    irradianceTexture: textures.irradianceTexture,
    scatteringTexture: textures.scatteringTexture,
    transmittanceTexture: textures.transmittanceTexture,
  });
  skyMat.worldToECEFMatrix.copy(FRAME);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat);
  quad.frustumCulled = false;
  const stripScene = new THREE.Scene();
  stripScene.add(quad);
  const stripCam = new THREE.PerspectiveCamera(1, 1, 0.1, 10);

  const own = {
    uK: K,
    uInvProj: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Matrix4() },
    uClouds: { value: null as THREE.Texture | null },
    uStrip: { value: strip.texture },
    uNightMix: { value: 0 },
    uGrey: { value: 0 },
    uCloudNight: { value: new THREE.Color() },
    uFogRange: { value: new THREE.Vector2(110, 330) },
  };
  const grade = new SkyGrade({ ...skyUniforms, ...own });
  const pass = new EffectPass(camera, clouds, new ToSkyUnits(K), air, grade);

  const drawStrip = (y: number) => {
    const rt = gl.getRenderTarget();
    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(strip);
    for (let i = 0; i < STRIP; i++) {
      const a = ((i + 0.5) / STRIP) * Math.PI * 2;
      stripCam.position.set(0, y, 0);
      stripCam.lookAt(Math.cos(a), y + 0.03, Math.sin(a));
      stripCam.updateMatrixWorld();
      strip.viewport.set(i, 0, 1, 1);
      gl.setRenderTarget(strip);
      gl.render(stripScene, stripCam);
    }
    gl.setRenderTarget(rt);
    gl.autoClear = auto;
  };
  const dispose = () => {
    pass.dispose();
    generator.dispose();
    strip.dispose();
    skyMat.dispose();
    quad.geometry.dispose();
  };
  return { strip, generator, clouds, air, skyMat, own, pass, drawStrip, dispose };
}

/** Exposure of the library's sky against our lights, by the sun's height: the eye opens up at dusk. */
const EXPOSURE: [number, number][] = [
  [-0.14, 0.02],
  [-0.1, 24],
  [-0.03, 22],
  [0.05, 13],
  [0.2, 8],
  [0.5, 6],
  [1, 5.5],
];
function exposure(e: number) {
  if (e <= EXPOSURE[0][0]) return 0.02 + 0.1 * smooth(-e, 0.14, 0.3); // moonlight
  for (let i = 1; i < EXPOSURE.length; i++) {
    const [e1, k1] = EXPOSURE[i];
    const [e0, k0] = EXPOSURE[i - 1];
    if (e <= e1) return k0 + ((k1 - k0) * (e - e0)) / (e1 - e0);
  }
  return 5.5;
}

const dir = new THREE.Vector3();
const lastSun = new THREE.Vector3();

/** A post-processing pass: put it in the composer after ambient occlusion and before bloom. */
export default function Sky3D({ quality = "medium" }: { quality?: "low" | "medium" | "high" }) {
  const { gl, camera } = useThree();
  const [sky, setSky] = useState<ReturnType<typeof build> | null>(null);

  useEffect(() => {
    const s = build(gl, camera, quality);
    setSky(s);
    return () => {
      skyMode.volumetric = false;
      setSky(null);
      s.dispose();
    };
  }, [gl, camera, quality]);

  useFrame(() => {
    if (!sky) return;
    skyMode.volumetric = true;
    const { clouds, air, skyMat, own } = sky;
    const w = atmos.w;
    const e = light.e;
    dir.copy(e > -0.14 ? light.sun : light.moon).transformDirection(FRAME);
    clouds.sunDirection.copy(dir);
    air.sunDirection.copy(dir);
    skyMat.sunDirection.copy(dir);
    if (lastSun.distanceToSquared(dir) > 1e-7) {
      lastSun.copy(dir);
      sky.drawStrip(2);
    }
    own.uK.value = exposure(e);
    own.uNightMix.value = smooth(-e, 0.03, 0.2);
    own.uGrey.value = Math.max(smooth(-e, 0.06, 0.16), w.gloom * 0.8, w.mist * 0.6);
    own.uCloudNight.value.copy(light.fog).multiplyScalar(0.75);
    own.uFogRange.value.set(light.fogNear, light.fogFar);
    air.overlay = clouds.atmosphereOverlay;
    own.uClouds.value = clouds.atmosphereOverlay?.map ?? null;
    own.uInvProj.value.copy(camera.projectionMatrixInverse);
    own.uCam.value.copy(camera.matrixWorld);
    clouds.coverage = 0.2 + 0.42 * w.cover;
  });

  return sky && <primitive object={sky.pass} />;
}


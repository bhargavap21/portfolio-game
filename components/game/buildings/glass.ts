import * as THREE from "three";
import { light, mood } from "../Lighting";

/**
 * Windows with rooms behind them. Each pane is a flat quad; its fragment shader follows your line of sight
 * into a box the size of a room and looks up a picture of a furnished one (rendered by blender/city_rooms.py
 * and shops.py), so the room shifts as you walk past, as a real one would. No geometry, one draw call for
 * every window in the city. The same shader paints the window's frame, which stands in for the real one
 * (kit.tsx) once that is too far off to be drawn.
 */

const shared = {
  uLights: { value: 0 },
  uDay: { value: 1 },
  uExp: { value: 1 },
};

/** Follows the light outside; called once a frame. */
export function updateGlass() {
  const on = THREE.MathUtils.smoothstep(mood.current.windows, 0.25, 1.1);
  shared.uLights.value = on;
  shared.uDay.value = 1 - on;
  // The picture's exposure opens up after dark; a lit room should look lit, not burnt out.
  shared.uExp.value = 1 / Math.max(0.3, light.exposure);
  shop.uGain.value = (0.6 + 0.25 * on) * shared.uExp.value;
}

// `flat`: each pane's own numbers, never blended across it. Blending equal values still leaves rounding in
// the last digits, and a hash of that is noise.
const HEAD = /* glsl */ `
varying vec2 vPane;
varying vec3 vCam;
flat varying vec4 vRect;
flat varying vec4 vWin;
`;

/** Per instance: aRect = the pane in its room (x0, y0, w, h, metres), aWin = (frame kind, seed, room or shop row, unused). */
const VERT = /* glsl */ `
${HEAD}
attribute vec4 aRect;
attribute vec4 aWin;
`;
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
{
  vPane = aRect.xy + (position.xy + 0.5) * aRect.zw;
  vRect = aRect;
  vWin = aWin;
  mat4 im = modelMatrix * instanceMatrix;
  vec3 ax = normalize(im[0].xyz), ay = normalize(im[1].xyz), az = normalize(im[2].xyz);
  vec3 rel = cameraPosition - im[3].xyz;
  vCam = vec3(dot(rel, ax) + aRect.x + aRect.z * 0.5, dot(rel, ay) + aRect.y + aRect.w * 0.5, dot(rel, az));
}`;

const COMMON = /* glsl */ `
${HEAD}
uniform sampler2D uRooms;
uniform float uLights;
uniform float uDay;
uniform float uExp;
float gh(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
/** Where a sight line entering at \`p\` ends up on the far walls of a w x h x d box, as a point on the picture taken from \`e\` metres out. */
vec2 intoRoom(vec3 p, vec3 dir, float w, float h, float d, float e) {
  vec3 inv = 1.0 / dir;
  float tx = ((dir.x > 0.0 ? w * 0.5 : -w * 0.5) - p.x) * inv.x;
  float ty = ((dir.y > 0.0 ? h : 0.0) - p.y) * inv.y;
  float tz = (-d - p.z) * inv.z;
  vec3 q = p + dir * min(min(tx, ty), tz);
  float s = e / (e - q.z);
  return clamp(vec2(q.x * s / w + 0.5, (q.y - h * 0.5) * s / h + 0.5), 0.004, 0.996);
}
/** 1 on a bar \`w\` wide centred at \`c\`, smoothed over a pixel. */
float bar(float x, float c, float w, float px) { return 1.0 - smoothstep(w * 0.5 - px * 0.5, w * 0.5 + px * 0.5, abs(x - c)); }
`;

const ROOM = /* glsl */ `
#include <map_fragment>
vec3 roomGlow = vec3(0.0);
float solidPane = 0.0;
{
  float seed = vWin.y;
  float kind = vWin.x;
  vec2 f = (vPane - vRect.xy) / vRect.zw;
  vec2 m = f * vRect.zw;
  vec2 px = fwidth(vPane);
  vec3 dir = normalize(vec3(vPane, 0.0) - vCam);
  dir.z = min(dir.z, -0.02);
  float cell = floor(gh(seed + 3.1) * 11.999);
  float mirror = gh(seed + 7.7) < 0.5 ? -1.0 : 1.0;
  vec2 u = intoRoom(vec3(vPane.x * mirror, vPane.y, 0.0), normalize(vec3(dir.x * mirror, dir.yz)), 3.0, 2.9, 4.0, 3.5);
  vec2 org = vec2(mod(cell, 4.0), 2.0 - floor(cell / 4.0));
  vec3 room = textureGrad(uRooms, (org + u) / vec2(4.0, 3.0), dFdx(vPane) / 14.0, dFdy(vPane) / 14.0).rgb;
  // Some lights are on after dark, a few all day.
  float r1 = gh(seed + 1.3);
  float lit = mix(r1 < 0.12 ? 0.85 : 0.2 + 0.16 * gh(seed + 2.0), r1 < 0.46 ? 0.95 * uExp : 0.015, uLights);
  roomGlow = room * lit;
  // Blinds and curtains, just inside the glass.
  float r2 = gh(seed + 5.5);
  float drawn = 0.0;
  vec3 cloth = mix(vec3(0.78, 0.74, 0.64), vec3(0.5, 0.5, 0.48), gh(seed + 9.0));
  if (r2 < 0.42) {
    float drop = 0.12 + 0.75 * gh(seed + 6.0);
    drawn = smoothstep(1.0 - drop - px.y / vRect.w, 1.0 - drop, f.y);
    cloth *= 0.9 + 0.1 * sin(vPane.y * 170.0 * step(px.y, 0.012));
  } else if (r2 < 0.68) {
    float gap = 0.18 + 0.2 * gh(seed + 8.0);
    float s = abs(f.x - 0.5);
    drawn = smoothstep(gap, gap + 0.01, s + 0.025 * sin(f.y * 3.0));
    cloth *= 0.8 + 0.2 * sin(vPane.x * 62.0);
  }
  drawn *= kind == 7.0 ? 0.0 : 1.0;
  diffuseColor.rgb = cloth * drawn * 0.55;
  roomGlow = mix(roomGlow, cloth * vec3(1.0, 0.78, 0.5) * (lit > 0.6 ? 0.5 : 0.0) * uLights, drawn);
  // The frame, for when the modelled one isn't there.
  vec2 e = min(m, vRect.zw - m);
  float b = kind == 7.0 ? 0.035 : 0.085;
  float fr = 1.0 - smoothstep(b - px.x, b + px.x, min(e.x, e.y));
  float sash = 0.045;
  if (kind == 0.0 || kind == 2.0 || kind == 1.0) fr = max(fr, bar(f.y, 0.5, 0.055 / vRect.w, px.y / vRect.w));
  if (kind == 0.0 || kind == 1.0) fr = max(fr, bar(f.x, 0.5, 0.14 / vRect.z, px.x / vRect.z));
  if (kind == 3.0 || kind == 4.0) {
    float n = kind == 3.0 ? 7.0 : 2.0;
    vec2 g = abs(fract(vec2(f.x * n, f.y * 4.0)) - 0.5);
    vec2 gp = px / vRect.zw * vec2(n, 4.0);
    float gw = 0.03;
    fr = max(fr, max(smoothstep(0.5 - gw * n / vRect.z - gp.x, 0.5 - gw * n / vRect.z + gp.x, g.x), smoothstep(0.5 - gw * 4.0 / vRect.w - gp.y, 0.5 - gw * 4.0 / vRect.w + gp.y, g.y)) * 0.9);
  }
  if (kind == 5.0) fr = max(fr, bar(m.x, vRect.z * 0.5 + 0.35, 0.06, px.x));
  if (kind == 6.0) fr = max(fr, bar(f.x, 0.5, 0.07 / vRect.z, px.x / vRect.z));
  if (kind == 8.0) fr = max(fr, max(bar(m.x, vRect.z * 0.5 - 0.42, 0.045, px.x), bar(m.x, vRect.z * 0.5 + 0.42, 0.045, px.x)));
  if (kind == 7.0) fr = max(fr, bar(f.x, 0.5, 0.045 / vRect.z, px.x / vRect.z));
  float spandrel = kind == 7.0 ? 1.0 - step(0.74, m.y) : 0.0;
  solidPane = max(fr, spandrel);
  vec3 paint = mix(vFrameTint, vFrameTint * 0.55 + 0.02, spandrel);
  diffuseColor.rgb = mix(diffuseColor.rgb, paint, solidPane);
  roomGlow *= 1.0 - solidPane;
  solidPane = max(solidPane, drawn * 0.25);
}`;

export function windowMaterial(rooms: THREE.Texture) {
  rooms.colorSpace = THREE.SRGBColorSpace;
  rooms.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.05, metalness: 0, envMapIntensity: 1.25 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uRooms: { value: rooms } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT}\nattribute vec3 aTint;\nvarying vec3 vFrameTint;`)
      .replace("#include <begin_vertex>", `${VERT_MAIN}\nvFrameTint = aTint;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}\nvarying vec3 vFrameTint;`)
      .replace("#include <map_fragment>", ROOM)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.55, solidPane);")
      // Panes are never quite flat or quite parallel: tilt each one a hair, so reflections break up over a wall.
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + (vec3(gh(vWin.y), gh(vWin.y + 0.7), 0.5) - 0.5) * 0.035 * (1.0 - solidPane));")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += roomGlow;");
  };
  m.customProgramCacheKey = () => "city-window";
  return m;
}

const shop = { uPics: { value: null as THREE.Texture | null }, uGain: { value: 0.6 } };
/** How bright rooms read through glass from outside: dim by day, the brightest thing in the street by night. */
export const shopGain = () => shop.uGain.value;

/**
 * A shop's windows while you are not close: the same trick, with a photograph of that very shop, taken in
 * the game (Shops.tsx). aCell = (u, v of its cell, ready, room width); ready 0 shows a dim room.
 */
export function shopGlass(pics: THREE.Texture, cells: [number, number], height: number, depth: number, eye: number) {
  shop.uPics.value = pics;
  const m = new THREE.MeshStandardMaterial({ color: "#000000", roughness: 0.04, metalness: 0, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, shop);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aCell;\nflat varying vec4 vCell;\nvarying vec3 vAt;\nvarying vec3 vEye;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCell = aCell;\nvAt = position;\nvEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}\nuniform sampler2D uPics;\nuniform float uGain;\nflat varying vec4 vCell;\nvarying vec3 vAt;\nvarying vec3 vEye;`)
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
  {
    vec3 dir = normalize(vAt - vEye);
    dir.z = min(dir.z, -0.02);
    vec2 u = intoRoom(vAt, dir, vCell.w, ${height.toFixed(3)}, ${depth.toFixed(3)}, ${eye.toFixed(3)});
    vec2 c = vec2(${(1 / cells[0]).toFixed(6)}, ${(1 / cells[1]).toFixed(6)});
    vec2 g = fwidth(vAt.xy) + 1e-5;
    float px = max(g.x, g.y) / vCell.w;
    vec3 pic = textureGrad(uPics, vCell.xy + u * c, vec2(px * c.x, 0.0), vec2(0.0, px * c.y * 1.5)).rgb;
    vec3 dim = vec3(0.16, 0.13, 0.1) * (0.4 + 0.6 * smoothstep(0.0, 3.0, vAt.y));
    totalEmissiveRadiance += mix(dim, pic, vCell.z) * uGain;
  }`,
      );
  };
  m.customProgramCacheKey = () => "shop-window";
  return m;
}

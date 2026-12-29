import * as THREE from "three";
import { chunkData } from "./City";
import { ALL_CHUNKS } from "./layout";
import { registerGlow } from "./Lighting";
import type { Plan, Style, WallKind } from "./buildings/plan";

/**
 * Every building on the island as seen from across it: its tiers as boxes and its pitched roof as a prism, in
 * two draw calls. Colours and the rhythm of the windows come from its plan, and the windows are painted by the
 * shader. Each one hides once the real building is up in its place (buildings/Buildings.tsx, `standIn`).
 */

/** Each wall scan's own average colour. */
const MEAN: Record<WallKind, string> = {
  redbrick: "#ad7553", tanbrick: "#a58a6b", greybrick: "#a59a8c", stone: "#af9c84", plaster: "#aba3a0", darkbrick: "#534739", mixedbrick: "#847260",
  paintedbrick: "#c8c8c8", concrete: "#c8c8c8", siding: "#c8c8c8", boards: "#c8c8c8", metal: "#c8c8c8", tile: "#c8c8c8", clay: "#91502b", slate: "#787a78",
};
/** From afar: metres between windows, and the share of the bay and of the storey that is glass. */
const RHYTHM: Record<Style, [number, number, number]> = {
  apartment: [2.2, 0.42, 0.5], loft: [3, 0.7, 0.54], modern: [3, 0.72, 0.66], deco: [3, 0.52, 0.62], glass: [1.5, 0.94, 0.76], bayfront: [2.4, 0.5, 0.6], brutal: [3, 0.78, 0.5],
  ribbon: [1.6, 0.97, 0.52], siding: [2.6, 0.34, 0.5], gable: [2.3, 0.44, 0.62], mission: [3.1, 0.34, 0.52], civic: [3.75, 0.4, 0.6], carpark: [5, 0.94, 0.5], shed: [3, 0.7, 0.24],
  grid: [3.3, 0.42, 0.74], cinema: [4, 0.2, 0.4], hotel: [2.5, 0.4, 0.56],
};

function material(roof: boolean) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, emissive: "#ffd39a", emissiveIntensity: 0.9 });
  if (!roof) registerGlow(m, 1.1);
  else m.emissiveIntensity = 0;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aFace; attribute vec4 aGlass; varying vec2 vAt; flat varying vec4 vFace; flat varying vec4 vPane; varying float vWallness;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          vec3 sz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          bool side = abs(normal.x) > 0.5;
          vAt = vec2((side ? position.z * sz.z : position.x * sz.x), position.y * sz.y + instanceMatrix[3].y);
          vWallness = abs(normal.y) > 0.5 ? 0.0 : 1.0;
          vFace = aFace; vPane = aGlass; vFace.w += side ? 31.0 : 0.0;
          if (aGlass.z > 0.5) transformed = vec3(0.0, -99.0, 0.0);
        }`,
      );
    if (roof) return;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vAt; flat varying vec4 vFace; flat varying vec4 vPane; varying float vWallness;
        float sh1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float lit = 0.0;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          vec2 step2 = vec2(vFace.x, vFace.y);
          vec2 g = vec2(vAt.x / step2.x + 0.5, (vAt.y - 4.2) / step2.y);
          vec2 f = abs(fract(g) - 0.5) * 2.0;
          vec2 w = fwidth(g) * 2.0;
          vec2 want = vPane.xy;
          vec2 in2 = smoothstep(want + w * 0.5, want - w * 0.5, f);
          // Too far off to tell one window from the next, a wall is the average of the two.
          vec2 blur = clamp((w - 0.7) / 0.9, 0.0, 1.0);
          in2 = mix(in2, want, blur);
          float glass = in2.x * in2.y * vWallness * step(4.2, vAt.y);
          float h = sh1(floor(g) + vFace.w * 7.3);
          vec3 pane = mix(vec3(0.03, 0.04, 0.05), vec3(0.16, 0.2, 0.24), h * 0.7);
          float shop = (1.0 - step(3.9, vAt.y)) * step(0.4, vAt.y) * vWallness;
          diffuseColor.rgb = mix(diffuseColor.rgb, pane, glass);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, shop);
          diffuseColor.rgb *= mix(0.42, 1.0, vWallness);
          lit = mix(step(0.62, h) * (0.4 + 0.6 * fract(h * 17.0)), 0.25, max(blur.x, blur.y)) * glass + shop * 0.35;
        }`,
      )
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= lit;");
  };
  m.customProgramCacheKey = () => `skyline-${roof}`;
  return m;
}

/** A gabled roof one metre each way, its ridge along x. */
function prism(hip: boolean) {
  const e = hip ? 0.22 : 0.5;
  const [a, b, c, d, r, s] = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], [-e, 1, 0], [e, 1, 0]];
  const tri = [a, b, s, a, s, r, c, d, r, c, r, s, b, c, s, d, a, r];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  return g;
}

const blocks = new Map<Plan, { attr: THREE.InstancedBufferAttribute; i: number }[]>();
const built = new Set<Plan>();
/** The real building has gone up, or come down again: hide or show its plain block. */
export function standIn(p: Plan, shown: boolean) {
  if (shown) built.delete(p);
  else built.add(p);
  for (const { attr, i } of blocks.get(p) ?? []) {
    attr.setZ(i, +!shown);
    attr.needsUpdate = true;
  }
}

export function makeSkyline(): THREE.InstancedMesh[] {
  const plans: Plan[] = ALL_CHUNKS.flatMap(([cx, cz]) => chunkData(cx, cz).buildings.map((b) => b.plan));
  const mean = (wall: WallKind, tint: string) => new THREE.Color(MEAN[wall]).multiply(new THREE.Color(tint));
  const make = (geometry: THREE.BufferGeometry, mat: THREE.Material, list: { p: Plan; m: THREE.Matrix4; color: THREE.Color }[]) => {
    const im = new THREE.InstancedMesh(geometry, mat, list.length);
    const face = new Float32Array(list.length * 4);
    const glass = new Float32Array(list.length * 4);
    list.forEach(({ p, m, color }, i) => {
      const [bay, w, h] = RHYTHM[p.style];
      im.setMatrixAt(i, m);
      im.setColorAt(i, color);
      face.set([bay, p.storey, 0, p.seed % 97], i * 4);
      glass.set([w, h, +built.has(p), 0], i * 4);
    });
    const attr = new THREE.InstancedBufferAttribute(glass, 4);
    list.forEach(({ p }, i) => (blocks.get(p) ?? blocks.set(p, []).get(p)!).push({ attr, i }));
    geometry.setAttribute("aFace", new THREE.InstancedBufferAttribute(face, 4));
    geometry.setAttribute("aGlass", attr);
    im.frustumCulled = false;
    return im;
  };
  const boxes = plans.flatMap((p) =>
    p.tiers.map((t, i) => {
      const y = i ? t.y0 : 0;
      return { p, m: new THREE.Matrix4().makeScale(t.w, t.y0 + t.h + p.parapet - y, t.d).setPosition(p.x, y, p.z), color: mean(p.wall, p.tint) };
    }),
  );
  const pitched = (hip: boolean) =>
    plans
      .filter((p) => p.pitch && p.pitch.hip === hip)
      .map((p) => {
        const t = p.tiers[p.tiers.length - 1];
        const { rise, alongX } = p.pitch!;
        const m = new THREE.Matrix4().makeRotationY(alongX ? 0 : Math.PI / 2).setPosition(p.x, t.y0 + t.h, p.z);
        return { p, m: m.multiply(new THREE.Matrix4().makeScale((alongX ? t.w : t.d) + 0.4, rise, (alongX ? t.d : t.w) + 0.6)), color: mean(p.roofSkin!.wall, p.roofSkin!.tint) };
      });
  return [make(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), material(false), boxes), ...[false, true].map((hip) => make(prism(hip), material(true), pitched(hip)))];
}

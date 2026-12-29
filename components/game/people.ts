import * as THREE from "three";
import { SHADOW_ONLY } from "./shared";

/**
 * What scripts/pack-people.mjs puts in a body's file, turned into something cheap to draw. Each mesh has simpler
 * versions of itself (M__L1..3) for people further off, and the whole body one small mesh for its shadow.
 */
type Packed = { lods: Map<THREE.BufferGeometry, THREE.BufferGeometry[]> };
const packs = new WeakMap<THREE.Object3D, Packed>();
const nameOf = (o: THREE.Object3D) => (o.userData.name as string | undefined) ?? o.name;

/** Take the simpler versions out of a loaded file (once), so a copy of it is only what gets drawn. */
export function unpack(scene: THREE.Object3D): Packed {
  const hit = packs.get(scene);
  if (hit) return hit;
  scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => void ((o as THREE.SkinnedMesh).isSkinnedMesh && meshes.push(o as THREE.SkinnedMesh)));
  const by = new Map(meshes.map((m) => [nameOf(m), m]));
  const lods: Packed["lods"] = new Map();
  for (const m of meshes) {
    const name = nameOf(m);
    if (/__L\d$/.test(name)) continue;
    m.name = name;
    // Room for any pose, round the middle of the body: the pose they were modelled in has their arms out and no legs bent.
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.7).applyMatrix4(m.matrixWorld.clone().invert());
    if (name === "Shadow") {
      m.castShadow = true;
      m.layers.set(SHADOW_ONLY);
      m.material = new THREE.MeshBasicMaterial();
      continue;
    }
    lods.set(m.geometry, [m.geometry, ...[1, 2, 3].flatMap((l) => by.get(`${name}__L${l}`)?.geometry ?? [])]);
  }
  for (const m of meshes) if (/__L\d$/.test(nameOf(m))) m.removeFromParent();
  const made = { lods };
  packs.set(scene, made);
  return made;
}

/** One skeleton for the whole body: a copy gets one per mesh, each worked out and sent to the graphics card on its own. */
export function shareSkeleton(body: THREE.Object3D) {
  let one: THREE.Skeleton | null = null;
  body.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    if (one) m.skeleton = one;
    else one = m.skeleton;
  });
}

/** How far off each simpler version takes over, in metres. */
const STEPS = [7, 20, 48];
export function lodFor(d: number, now: number) {
  let l = 0;
  // A little past the line before coming back, so nobody flickers between two on it.
  for (let i = 0; i < STEPS.length; i++) if (d > STEPS[i] * (now > i ? 0.92 : 1)) l = i + 1;
  return l;
}

/* ---------- Who is in view ---------- */

const view = { frame: -1, frustum: new THREE.Frustum(), m: new THREE.Matrix4(), sphere: new THREE.Sphere(new THREE.Vector3(), 1.8) };
/** Whether someone standing at (x, y, z) is in the picture. `frame` says when to look at the camera again. */
export function inView(camera: THREE.Camera, frame: number, x: number, y: number, z: number) {
  if (view.frame !== frame) {
    view.frame = frame;
    view.frustum.setFromProjectionMatrix(view.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }
  view.sphere.center.set(x, y + 0.9, z);
  return view.frustum.intersectsSphere(view.sphere);
}

/* ---------- The crowd's clothes ---------- */

/** The parts of a body, in the order of the `_part` number on its vertices. */
export const PARTS = ["keep", "skin", "hair", "top", "bottom", "shoes"] as const;

/**
 * One material for a whole person. Each part is a colour and the average brightness of that part of the texture:
 * the texture's own light and shade is kept and its colour swapped. Brightness 0 multiplies instead (skin), and
 * below 0 leaves the part as it came.
 */
export function crowdMaterial(base: THREE.Material, parts: THREE.Vector4[]) {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uParts = { value: parts };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _part;\nuniform vec4 uParts[6];\nflat varying vec4 vTint;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTint = uParts[int(_part + 0.5)];");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nflat varying vec4 vTint;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        if (vTint.w > 0.0) diffuseColor.rgb = vTint.rgb * clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / vTint.w, 0.4, 1.7);
        else if (vTint.w == 0.0) diffuseColor.rgb *= vTint.rgb;`,
      );
  };
  m.customProgramCacheKey = () => "crowd";
  m.userData.perPerson = true;
  return m;
}

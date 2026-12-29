import * as THREE from "three";
import { SHADOW_ONLY } from "./shared";

/**
 * rides.glb gives every colour of plastic, rubber and metal its own material: tidy in Blender, but thirty draw
 * calls a car. Here each moving part (body, bars, cranks, wheels) is melted down to one mesh that carries colour,
 * roughness and metalness in its vertices, plus whatever needs a material of its own: paint, glass and lamps.
 */

const PART = /_(Body|Steer|Crank|Wheel_(FL|FR|RL|RR|F|R))$/;

let trim: THREE.MeshStandardMaterial | null = null;
function trimMaterial() {
  if (trim) return trim;
  trim = new THREE.MeshStandardMaterial({ name: "Trim", vertexColors: true, side: THREE.DoubleSide });
  trim.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = surf;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vSurf;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurf.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y;");
  };
  return trim;
}

const own = (m: THREE.MeshStandardMaterial) => m.transparent || /^Paint_|Headlight|Brakelight/.test(m.name) || m.emissive.r + m.emissive.g + m.emissive.b > 0;

function melt(meshes: THREE.Mesh[], into: THREE.Matrix4, material: THREE.Material, coloured: boolean) {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const surf: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const m3 = new THREE.Matrix3();
  for (const m of meshes) {
    const g = m.geometry;
    const base = pos.length / 3;
    m4.multiplyMatrices(into, m.matrixWorld);
    m3.getNormalMatrix(m4);
    const [P, N] = [g.attributes.position, g.attributes.normal];
    const mat = m.material as THREE.MeshStandardMaterial;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(m4);
      pos.push(p.x, p.y, p.z);
      p.fromBufferAttribute(N, i).applyMatrix3(m3).normalize();
      nor.push(p.x, p.y, p.z);
      if (coloured) {
        col.push(mat.color.r, mat.color.g, mat.color.b);
        surf.push(mat.roughness, mat.metalness);
      }
    }
    for (let i = 0; i < (g.index?.count ?? P.count); i++) index.push(base + (g.index ? g.index.getX(i) : i));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  if (coloured) {
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    out.setAttribute("surf", new THREE.Float32BufferAttribute(surf, 2));
  }
  out.setIndex(index);
  const mesh = new THREE.Mesh(out, material);
  mesh.name = material.name;
  return mesh;
}

const made = new Map<string, THREE.Object3D>();
/** One vehicle out of a loaded file, ready to clone. Named parts keep their names, places and pivots. */
export function vehicleNode(scene: THREE.Object3D, name: string): THREE.Object3D {
  const src = scene.getObjectByName(name)!;
  // The older cars (cars.glb) are textured and already down to a dozen meshes.
  let textured = false;
  src.traverse((o) => (textured ||= !!((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map));
  if (textured) return src;
  const hit = made.get(name);
  if (hit) return hit;
  src.updateWorldMatrix(true, true);
  const home = src.matrixWorld.clone().invert();
  const root = new THREE.Group();
  root.name = name;
  const part = (from: THREE.Object3D, parent: THREE.Object3D, inParent: THREE.Matrix4) => {
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    home.clone().multiply(from.matrixWorld).decompose(at, turn, new THREE.Vector3());
    const here = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)); // the part's pivot, without its size
    const node = new THREE.Group();
    node.name = from.name;
    inParent.clone().invert().multiply(here).decompose(node.position, node.quaternion, node.scale);
    parent.add(node);
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();
    const walk = (o: THREE.Object3D) => {
      if (o !== from && PART.test(o.name)) return part(o, node, here);
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mat = m.material as THREE.MeshStandardMaterial;
        const key = own(mat) ? mat : trimMaterial();
        buckets.set(key, [...(buckets.get(key) ?? []), m]);
      }
      o.children.forEach(walk);
    };
    walk(from);
    const into = here.clone().invert().multiply(home);
    for (const [mat, meshes] of buckets) node.add(melt(meshes, into, mat, mat === trim));
  };
  src.children.forEach((c) => part(c, root, new THREE.Matrix4()));
  made.set(name, root);
  return root;
}

const plain = new THREE.MeshBasicMaterial();
/** Give a vehicle its one-piece shadow (scripts/pack-vehicles.mjs), so its dozen parts needn't each be drawn into the map. */
export function castFrom(scene: THREE.Object3D, node: string, root: THREE.Object3D) {
  const src = scene.getObjectByName(node.replace(/^(car|ride)_/, "shadow_")) as THREE.Mesh | undefined;
  if (!src) return;
  root.traverse((o) => void (o.castShadow = false));
  const m = new THREE.Mesh(src.geometry, plain);
  m.castShadow = true;
  m.layers.set(SHADOW_ONLY);
  // A touch inside the real thing, or it shades the paint it stands in for.
  src.geometry.computeBoundingBox();
  const c = src.geometry.boundingBox!.getCenter(new THREE.Vector3());
  m.scale.setScalar(0.96);
  m.position.copy(c).multiplyScalar(0.04);
  root.add(m);
}

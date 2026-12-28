import * as THREE from "three";
import { NORMALS, type PartName, type Plan } from "./plan";

/** The building kit (blender/city_kit.py) as plain geometry, one piece per material, near and far versions. */
export type Piece = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; slot: Slot };
/** Which of a building's colours a material takes. */
type Slot = "frame" | "trim" | "door" | null;
const slotOf = (name: string): Slot => (/^(Frame|Spandrel)/.test(name) ? "frame" : /^Stone/.test(name) ? "trim" : /^Door/.test(name) ? "door" : null);

/** Mesh compression packs positions into small integers with the real size in the node; unpack, so parts can be placed by a matrix alone. */
function unpack(mesh: THREE.Mesh, root: THREE.Object3D, y = 0) {
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = mesh.geometry.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
  g.applyMatrix4(mesh.matrixWorld);
  void root;
  if (y) g.translate(0, y, 0);
  g.computeBoundingSphere();
  return g;
}

export function loadPieces(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const cache = new Map<string, Piece[]>();
  return (name: string): Piece[] => {
    const hit = cache.get(name);
    if (hit) return hit;
    const node = scene.getObjectByName(name);
    const out: Piece[] = [];
    node?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = m.material as THREE.MeshStandardMaterial;
      let mat = mats.get(src);
      if (!mat) {
        mat = src.clone();
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = 4;
        // This scan came out nearly black and all metal, which swallowed whatever colour a building's windows were given.
        if (src.name === "Frame_apt") {
          mat.color.setScalar(6.5);
          mat.metalness = 0.15;
          mat.metalnessMap = null;
        }
        mats.set(src, mat);
      }
      out.push({ geometry: unpack(m, scene), material: mat, slot: slotOf(src.name) });
    });
    cache.set(name, out);
    return out;
  };
}

/** Where every part of a plan stands, worked out once: matrices in world space, by part. */
export type Placed = { part: PartName; m: Float32Array; at: Float32Array; n: number };
const placedCache = new WeakMap<Plan, Placed[]>();
export function placed(p: Plan): Placed[] {
  const hit = placedCache.get(p);
  if (hit) return hit;
  const by = new Map<PartName, THREE.Matrix4[]>();
  const add = (part: PartName, m: THREE.Matrix4) => (by.get(part) ?? by.set(part, []).get(part)!).push(m);
  for (const f of p.fittings) {
    const t = f.tier < 0 ? { w: p.w, d: p.d } : p.tiers[f.tier];
    const [nx, nz] = NORMALS[f.face];
    const half = (f.face < 2 ? t.w : t.d) / 2;
    add(f.part, new THREE.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(p.x + nx * half + nz * f.u, f.y, p.z + nz * half - nx * f.u));
  }
  for (const r of p.roof) add(r.part, new THREE.Matrix4().makeRotationY(r.rot).setPosition(r.x, r.y, r.z));
  const out = [...by].map(([part, ms]) => {
    const m = new Float32Array(ms.length * 16);
    const at = new Float32Array(ms.length * 3);
    ms.forEach((x, i) => {
      x.toArray(m, i * 16);
      at.set([x.elements[12], x.elements[13], x.elements[14]], i * 3);
    });
    return { part, m, at, n: ms.length };
  });
  placedCache.set(p, out);
  return out;
}

import * as THREE from "three";
import { SHADOW_ONLY, live } from "./shared";

/**
 * Drawing only what is in the picture. three.js leaves out a mesh that is off screen, but a set of instances is one
 * mesh spread over the whole district: it is drawn whole or not at all. `Scatter` keeps only the instances in view in
 * its buffer, those further off as a simpler shape, and throws shadows from the simpler shape round you.
 */
type Job = (camera: THREE.PerspectiveCamera) => void;
const jobs = new Set<Job>();
const frustum = new THREE.Frustum();
const pm = new THREE.Matrix4();
const ball = new THREE.Sphere();

/** Run every scatter just before the scene is drawn, once the camera is where it will be. */
export function cullBefore(scene: THREE.Scene, main: THREE.Camera) {
  scene.onBeforeRender = (_r, _s, camera) => {
    if (camera !== main) return;
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const j of jobs) j(camera as THREE.PerspectiveCamera);
  };
}

/** How far the sun's shadow map reaches from you (Lighting.tsx), with room for something tall just outside it. */
const SHADOW_REACH = 72;

export class Scatter {
  readonly meshes: THREE.InstancedMesh[] = [];
  private near: THREE.InstancedMesh;
  private far: THREE.InstancedMesh | null = null;
  private shade: THREE.InstancedMesh | null = null;
  /** Each instance's middle (x, y, z) and size. */
  private at: Float32Array;
  private seen: Uint8Array;
  private shadeAt = { x: 1e9, z: 1e9 };
  private job: Job;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    private all: Float32Array,
    { far, shadow, receive = true, swap }: { far?: THREE.BufferGeometry | null; shadow: boolean; receive?: boolean; /** Metres at which the simpler shape takes over. */ swap?: number },
  ) {
    const n = all.length / 16;
    const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(g, m, Math.max(1, n));
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.push(mesh);
      return mesh;
    };
    this.near = make(geometry, material);
    this.near.receiveShadow = receive;
    if (far) {
      this.far = make(far, material);
      this.far.receiveShadow = receive;
    }
    if (shadow) {
      this.shade = make(far ?? geometry, material);
      this.shade.castShadow = true;
      this.shade.layers.set(SHADOW_ONLY);
    }
    this.at = new Float32Array(n * 4);
    this.seen = new Uint8Array(n);
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const m = new THREE.Matrix4();
    let r = 0;
    for (let i = 0; i < n; i++) {
      ball.copy(geometry.boundingSphere!).applyMatrix4(m.fromArray(all, i * 16));
      this.at.set([ball.center.x, ball.center.y, ball.center.z, ball.radius], i * 4);
      r = Math.max(r, ball.radius);
    }
    const change = swap ?? THREE.MathUtils.clamp(r * 11, 9, 40);
    this.job = (camera) => this.update(camera, change);
    jobs.add(this.job);
  }

  private update(camera: THREE.PerspectiveCamera, change: number) {
    const { at, seen, all } = this;
    const { x, y, z } = camera.position;
    let moved = false;
    for (let i = 0; i < seen.length; i++) {
      const o = i * 4;
      ball.center.set(at[o], at[o + 1], at[o + 2]);
      ball.radius = at[o + 3];
      let s = 0;
      if (frustum.intersectsSphere(ball)) {
        const d = Math.hypot(at[o] - x, at[o + 1] - y, at[o + 2] - z);
        s = !this.far || d < (seen[i] === 1 ? change * 1.08 : change) ? 1 : 2;
      }
      if (s !== seen[i]) {
        seen[i] = s;
        moved = true;
      }
    }
    if (moved) {
      fill(this.near, all, (i) => seen[i] === 1);
      if (this.far) fill(this.far, all, (i) => seen[i] === 2);
    }
    if (this.shade && Math.hypot(live.pos.x - this.shadeAt.x, live.pos.z - this.shadeAt.z) > 5) {
      this.shadeAt = { x: live.pos.x, z: live.pos.z };
      const { x: px, z: pz } = live.pos;
      fill(this.shade, all, (i) => Math.abs(at[i * 4] - px) < SHADOW_REACH + at[i * 4 + 3] && Math.abs(at[i * 4 + 2] - pz) < SHADOW_REACH + at[i * 4 + 3]);
    }
  }

  dispose() {
    jobs.delete(this.job);
    this.meshes.forEach((m) => m.dispose());
  }
}

function fill(mesh: THREE.InstancedMesh, all: Float32Array, pick: (i: number) => boolean) {
  const out = mesh.instanceMatrix.array as Float32Array;
  let n = 0;
  for (let i = 0; i < all.length / 16; i++) {
    if (!pick(i)) continue;
    for (let k = 0; k < 16; k++) out[n * 16 + k] = all[i * 16 + k];
    n++;
  }
  mesh.count = n;
  mesh.visible = n > 0;
  if (!n) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, n * 16);
  mesh.instanceMatrix.needsUpdate = true;
}

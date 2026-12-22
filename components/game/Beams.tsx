"use client";
import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";

export type Beam = { a: [number, number, number]; b: [number, number, number]; t: number };

const cube = new THREE.BoxGeometry(1, 1, 1);
const rod = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2);

/** Straight members (struts, lattices, scaffold tubes) from point to point, all in one instanced draw. */
export default function Beams({ list, material, round = false }: { list: Beam[]; material: THREE.Material; round?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    list.forEach((m, i) => {
      a.set(...m.a);
      b.set(...m.b);
      o.position.copy(a).add(b).multiplyScalar(0.5);
      // An upright member has no heading to look along the default up axis with.
      o.up.set(0, 1, 0);
      if (Math.abs(b.y - a.y) > 0.99 * a.distanceTo(b)) o.up.set(0, 0, 1);
      o.lookAt(b);
      o.scale.set(m.t, m.t, a.distanceTo(b));
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [list]);
  return <instancedMesh ref={ref} args={[round ? rod : cube, material, list.length]} castShadow receiveShadow />;
}

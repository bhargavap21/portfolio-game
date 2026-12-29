"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { chunkData, FRONT_YARD, useSurface, type Neighbour, type NeighbourKind } from "./City";
import { BLOCK, residentialChunks } from "./shared";
import { HOME_GLB } from "./Home";
import { registerGlow } from "./Lighting";

/** Wall paint for the painted designs (B, C); brick (A) keeps its own colour. */
const TINTS: Record<NeighbourKind, string[]> = {
  A: ["#ffffff", "#f3e9e2", "#ffffff", "#e8dfd8", "#ffffff"],
  B: ["#ffffff", "#e6edf1", "#f4ecdc", "#ffffff", "#e4e9df"],
  C: ["#f1e6d2", "#dfe8ea", "#efe0d8", "#e6ead8", "#ffffff"],
};
const WALL: Record<NeighbourKind, string> = { A: "brick", B: "painted_brick", C: "render2" };
/** Where each design's driveway runs, across the front from the house's centre (local x), and how wide. */
export const DRIVE: Record<NeighbourKind, { x: number; w: number } | null> = { A: null, B: { x: 6.2, w: 2.8 }, C: { x: 6.6, w: 3.4 } };

/** Every neighbour, from the residential chunks' seeded layout. */
let all: Neighbour[] | null = null;
const homes = () => (all ??= [...residentialChunks].flatMap((k) => {
  const [cx, cz] = k.split(",").map(Number);
  return chunkData(cx, cz).homes;
}));

function matrixOf(h: Neighbour, local?: THREE.Matrix4) {
  const m = new THREE.Matrix4().makeRotationY(h.yaw).setPosition(h.x, 0, h.z);
  return local ? m.multiply(local) : m;
}

/** One design, drawn once per house as instanced meshes (a few draw calls for the whole street). */
function Design({ kind, homes }: { kind: NeighbourKind; homes: Neighbour[] }) {
  const { scene } = useGLTF(HOME_GLB);
  const meshes = useMemo(() => {
    scene.updateMatrixWorld(true);
    const out: THREE.InstancedMesh[] = [];
    for (const name of [`Nbr_${kind}`, `Nbr_${kind}_glass`]) {
      const node = scene.getObjectByName(name);
      node?.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        let mat = src.material as THREE.MeshStandardMaterial;
        if (name.endsWith("glass")) {
          // Dark, glossy panes that light up warm after dark, as if someone is home.
          mat = new THREE.MeshStandardMaterial({ color: "#1c2630", metalness: 0.5, roughness: 0.12, emissive: "#ffcf8a", emissiveIntensity: 0.55 });
          registerGlow(mat, 0.55);
        }
        const im = new THREE.InstancedMesh(src.geometry, mat, homes.length);
        im.castShadow = !name.endsWith("glass");
        im.receiveShadow = true;
        const tinted = mat.name === WALL[kind];
        homes.forEach((h, i) => {
          im.setMatrixAt(i, matrixOf(h, src.matrixWorld));
          if (tinted) im.setColorAt(i, new THREE.Color(TINTS[kind][h.tint % 5]));
        });
        im.computeBoundingSphere();
        out.push(im);
      });
    }
    return out;
  }, [scene, kind, homes]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}

/** Concrete driveways from each garage to the street, and the hedges between the gardens. */
function Grounds() {
  const concrete = useSurface("sidewalk", 3, 8, 3.2);
  const hedgeMat = useSurface("grass", 1, 1, 1.2);
  const hedge = useMemo(() => {
    const m = hedgeMat.clone();
    m.color.set("#4a6b34");
    return m;
  }, [hedgeMat]);
  const { drives, hedges } = useMemo(() => {
    const drives: THREE.Matrix4[] = [];
    const hedges: THREE.Matrix4[] = [];
    for (const h of homes()) {
      const d = DRIVE[h.kind];
      const s = h.yaw === 0 ? 1 : -1;
      if (d) {
        const front = h.z + s * (h.d / 2 - (h.kind === "C" ? 0.6 : 0));
        const edge = h.z + s * (h.d / 2 + FRONT_YARD + 0.4);
        const len = Math.abs(edge - front);
        drives.push(new THREE.Matrix4().compose(new THREE.Vector3(h.x + s * d.x, 0.117, (front + edge) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), new THREE.Vector3(d.w, len, 1)));
      }
    }
    // Hedges: along the back of every pair of lots and between the two lots of a side, garden half only.
    for (const k of residentialChunks) {
      const [cx, cz] = k.split(",").map(Number);
      const ox = cx * 48;
      const oz = cz * 48;
      hedges.push(new THREE.Matrix4().compose(new THREE.Vector3(ox, 0.6, oz), new THREE.Quaternion(), new THREE.Vector3(BLOCK - 2, 1.2, 0.8)));
      for (const s of [-1, 1]) {
        hedges.push(new THREE.Matrix4().compose(new THREE.Vector3(ox, 0.6, oz + s * 5), new THREE.Quaternion(), new THREE.Vector3(0.8, 1.2, 10)));
      }
    }
    return { drives, hedges };
  }, []);
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const cube = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const driveMesh = useMemo(() => {
    const im = new THREE.InstancedMesh(plane, concrete, drives.length);
    drives.forEach((m, i) => im.setMatrixAt(i, m));
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }, [plane, concrete, drives]);
  const hedgeMesh = useMemo(() => {
    const im = new THREE.InstancedMesh(cube, hedge, hedges.length);
    hedges.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }, [cube, hedge, hedges]);
  return (
    <>
      <primitive object={driveMesh} />
      <primitive object={hedgeMesh} />
      <RigidBody type="fixed" colliders={false}>
        {hedges.map((m, i) => {
          const p = new THREE.Vector3();
          const sc = new THREE.Vector3();
          m.decompose(p, new THREE.Quaternion(), sc);
          return <CuboidCollider key={`h${i}`} args={[sc.x / 2, sc.y / 2, sc.z / 2]} position={[p.x, p.y, p.z]} />;
        })}
      </RigidBody>
    </>
  );
}

/**
 * The residential street round the house: the neighbours' houses (three designs from home.glb, painted
 * differently), their drives and hedges. The lots come from City's seeded chunk layout, like everything else.
 */
export default function Neighborhood() {
  const byKind = useMemo(() => {
    const m: Record<NeighbourKind, Neighbour[]> = { A: [], B: [], C: [] };
    for (const h of homes()) m[h.kind].push(h);
    return m;
  }, []);
  return (
    <group>
      {(Object.keys(byKind) as NeighbourKind[]).map((k) => (byKind[k].length ? <Design key={k} kind={k} homes={byKind[k]} /> : null))}
      <Grounds />
      <RigidBody type="fixed" colliders={false}>
        {homes().map((h, i) => (
          <CuboidCollider key={i} args={[h.w / 2, 3, h.d / 2]} position={[h.x + (h.kind === "C" ? (h.yaw === 0 ? 2.1 : -2.1) : 0), 3, h.z]} />
        ))}
      </RigidBody>
    </group>
  );
}

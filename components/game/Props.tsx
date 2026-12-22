"use client";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { useGLTF } from "@react-three/drei";

/** Where one prop stands: position, yaw and uniform scale. */
type Placement = { x: number; z: number; rot: number; s?: number };
const PROP_NAMES = ["StreetLamp", "Bench", "Hydrant", "TrashCan", "TrafficLight"] as const;
const SMALL_PROPS = new Set<PropName>(["Bench", "Hydrant", "TrashCan"]);
type PropName = (typeof PROP_NAMES)[number];
export type PropPlacements = Record<PropName, Placement[]>;
type PropChunk = { key: string; placements: PropPlacements; smallProps: boolean };
type Part = { name: PropName; geometry: THREE.BufferGeometry; local: THREE.Matrix4 };
type MaterialBatch = { material: THREE.Material; parts: Part[]; shadow: boolean };
type PlacedPart = { part: Part; placements: Placement[] };

/** Keep tone-mapped shadow casters and un-tone-mapped lights in separate batches. */
function materialBatches(scene: THREE.Object3D) {
  const solid = new Map<THREE.Material, MaterialBatch>();
  const lights = new Map<THREE.Material, MaterialBatch>();
  scene.updateMatrixWorld(true);
  for (const name of PROP_NAMES) {
    const root = scene.getObjectByName(name);
    if (!root) continue;
    const inverse = root.matrixWorld.clone().invert();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (!mesh.isMesh) return;
      const glow = /Glow|light_/.test(mesh.name) || mesh.material.emissiveIntensity > 0;
      const batches = glow ? lights : solid;
      let batch = batches.get(mesh.material);
      if (!batch) {
        const material = glow ? mesh.material.clone() : mesh.material;
        if (glow) material.toneMapped = false;
        batch = { material, parts: [], shadow: !glow };
        batches.set(mesh.material, batch);
      }
      batch.parts.push({ name, geometry: mesh.geometry, local: inverse.clone().multiply(mesh.matrixWorld) });
    });
  }
  return [...solid.values(), ...lights.values()];
}

/** Compose authored transforms and placements for both the merged and instanced paths. */
function forEachPlacement({ part, placements }: PlacedPart, apply: (matrix: THREE.Matrix4, i: number) => void) {
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  placements.forEach((p, i) => {
    matrix.compose(position.set(p.x, 0.11, p.z), rotation.setFromAxisAngle(up, p.rot), scale.setScalar(p.s ?? 1));
    apply(matrix.multiply(part.local), i);
  });
}

function PartInstances({ batch, placed }: { batch: MaterialBatch; placed: PlacedPart }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    forEachPlacement(placed, (matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placed]);
  return (
    <instancedMesh
      ref={ref}
      args={[placed.part.geometry, batch.material, placed.placements.length]}
      castShadow={batch.shadow}
      receiveShadow
    />
  );
}

function MergedBatch({ batch, placedParts }: { batch: MaterialBatch; placedParts: PlacedPart[] }) {
  const geometry = useMemo(() => {
    const copies: THREE.BufferGeometry[] = [];
    for (const placed of placedParts) {
      forEachPlacement(placed, (matrix) => copies.push(placed.part.geometry.clone().applyMatrix4(matrix)));
    }
    const merged = mergeGeometries(copies);
    merged?.computeBoundingSphere();
    return merged;
  }, [placedParts]);
  useEffect(() => () => geometry?.dispose(), [geometry]);

  if (!geometry) {
    // A future asset may share a material but use an incompatible vertex layout.
    return placedParts.map((placed, i) => <PartInstances key={i} batch={batch} placed={placed} />);
  }
  return <mesh geometry={geometry} material={batch.material} castShadow={batch.shadow} receiveShadow />;
}

const ChunkProps = memo(function ChunkProps({
  batches, placements, smallProps,
}: Omit<PropChunk, "key"> & { batches: MaterialBatch[] }) {
  return (
    <group>
      {batches.map((batch) => {
        const placedParts = batch.parts.flatMap((part) => {
          const instances = placements[part.name];
          return instances.length && (smallProps || !SMALL_PROPS.has(part.name))
            ? [{ part, placements: instances }]
            : [];
        });
        if (placedParts.length === 0) return null;
        const key = batch.material.uuid;
        return placedParts.length === 1
          ? <PartInstances key={key} batch={batch} placed={placedParts[0]} />
          : <MergedBatch key={key} batch={batch} placedParts={placedParts} />;
      })}
    </group>
  );
});

/** One cullable batch per compatible material in each streamed chunk. */
export default function Props({ chunks }: { chunks: PropChunk[] }) {
  const { scene } = useGLTF("/models/props.glb");
  const batches = useMemo(() => materialBatches(scene), [scene]);
  return chunks.map(({ key, placements, smallProps }) => (
    <ChunkProps key={key} batches={batches} placements={placements} smallProps={smallProps} />
  ));
}
useGLTF.preload("/models/props.glb");

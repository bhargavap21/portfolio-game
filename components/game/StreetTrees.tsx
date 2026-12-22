"use client";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { live } from "./shared";

export type StreetTreePlacement = { x: number; z: number; s: number };

const MODEL = "/models/street-tree.glb";
const TREE_TEXTURES = [
  "/textures/street/street-tree-impostor.webp",
  "/textures/street/street-tree-canopy.webp",
];
const trunkHeight = 2.3;
const card = new THREE.PlaneGeometry(4.8, 4.8).translate(0, trunkHeight, 0);
const crossedCards = mergeGeometries([card, card.clone().rotateY(Math.PI / 2)]);
const nearDistance = 27;
const farDistance = 33;
const groundHeight = 0.11;

function angle({ x, z }: StreetTreePlacement) {
  return (x * 7 + z * 13) % (Math.PI * 2);
}

export default memo(function StreetTrees({ trees }: { trees: StreetTreePlacement[] }) {
  const { scene } = useGLTF(MODEL);
  const [impostor, canopy] = useTexture(TREE_TEXTURES);
  useLayoutEffect(() => {
    for (const texture of [impostor, canopy]) {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
    }
  }, [impostor, canopy]);
  const canopyMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    map: canopy, side: THREE.DoubleSide, alphaTest: 0.4,
  }), [canopy]);
  useLayoutEffect(() => () => canopyMaterial.dispose(), [canopyMaterial]);
  const far = useRef<THREE.InstancedMesh>(null);
  const close = useRef<(THREE.Group | null)[]>([]);
  const levels = useRef<boolean[]>([]);
  const dirty = useRef(true);

  const parts = useMemo(() => {
    const meshes: THREE.Mesh[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    return meshes;
  }, [scene]);
  const transforms = useMemo(() => trees.map((tree) => {
    const { x, z, s } = tree;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, groundHeight, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle(tree)),
      new THREE.Vector3(s, s, s),
    );
  }), [trees]);

  useLayoutEffect(() => {
    const mesh = far.current;
    if (!mesh) return;
    // Keep bounds for the full chunk while instances move between levels.
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    levels.current = [];
    dirty.current = true;
  }, [transforms]);

  useFrame(() => {
    const mesh = far.current;
    if (!mesh) return;
    const { x, z } = live.pos;
    for (let index = 0; index < trees.length; index++) {
      const tree = trees[index];
      const previous = levels.current[index];
      const radius = previous ? farDistance : nearDistance;
      const dx = x - tree.x;
      const dz = z - tree.z;
      const high = dx * dx + dz * dz <= radius * radius;
      if (previous !== high) {
        levels.current[index] = high;
        const group = close.current[index];
        if (group) group.visible = high;
        dirty.current = true;
      }
    }
    if (!dirty.current) return;
    let count = 0;
    transforms.forEach((matrix, index) => {
      if (!levels.current[index]) mesh.setMatrixAt(count++, matrix);
    });
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    dirty.current = false;
  });

  return (
    <>
      <instancedMesh ref={far} args={[crossedCards, undefined, trees.length]}>
        <meshBasicMaterial map={impostor} side={THREE.DoubleSide} alphaTest={0.4} />
      </instancedMesh>
      {trees.map((tree, index) => (
        <group
          key={index}
          ref={(group) => { close.current[index] = group; }}
          position={[tree.x, groundHeight, tree.z]}
          rotation-y={angle(tree)}
          scale={tree.s}
          visible={false}
        >
          <mesh geometry={crossedCards} material={canopyMaterial} castShadow />
          {parts.map((part) => (
            <mesh
              key={part.uuid}
              geometry={part.geometry}
              material={part.material}
              matrix={part.matrixWorld}
              matrixAutoUpdate={false}
              castShadow
              receiveShadow
            />
          ))}
        </group>
      ))}
    </>
  );
});
useGLTF.preload(MODEL);

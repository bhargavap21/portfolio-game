"use client";
import { useEffect, useRef } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { DESK, live } from "./shared";
import Marker from "./Marker";
import { useSurface } from "./City";

const W = 12; // x
const D = 10; // z
const H = 3.6;
const T = 0.3;
const DOOR = 2.2;

function Wall({ pos, size }: { pos: [number, number, number]; size: [number, number, number] }) {
  return <CuboidCollider args={[size[0] / 2, size[1] / 2, size[2] / 2]} position={pos} />;
}

/** Modelled and baked in Blender by blender/house.py. */
function HouseModel({ roofRef }: { roofRef: React.MutableRefObject<THREE.Object3D | null> }) {
  const { scene } = useGLTF("/models/home.glb");
  useEffect(() => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (o.name.startsWith("glass")) {
        mat.color.set("#2b3d4c");
        mat.metalness = 0.6;
        mat.roughness = 0.05;
        mat.transparent = true;
        mat.opacity = 0.5;
        mat.depthWrite = false;
        m.castShadow = false;
      }
      if (o.name === "Screen" || o.name === "LampShade") {
        mat.emissiveIntensity = 2.5;
        mat.toneMapped = false;
        m.castShadow = false;
      }
    });
    roofRef.current = scene.getObjectByName("Roof") ?? null;
    // The baked tiles came out a candy red; weather them toward a dusty terracotta.
    roofRef.current?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.color.setRGB(0.85, 0.78, 0.74);
      mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <map_fragment>",
          "#include <map_fragment>\n diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.5);",
        );
      };
    });
  }, [scene, roofRef]);
  return <primitive object={scene} />;
}
useGLTF.preload("/models/home.glb");

/** The player's house: walk in, sit at the desk, read the resume. */
export default function Home() {
  const roof = useRef<THREE.Object3D | null>(null);

  // Cut the roof away while the player is inside, so the camera can see in.
  useFrame(() => {
    if (!roof.current) return;
    const inside = Math.abs(live.pos.x) < W / 2 + 0.5 && Math.abs(live.pos.z) < D / 2 + 0.5;
    roof.current.visible = !inside;
  });

  const side = (W - DOOR) / 2;
  const lawn = useSurface("grass", 30, 26, 3);
  const path = useSurface("plaza", DOOR, 14, 2.2);
  return (
    <group>
      {/* Lawn and path */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.115, 2]} receiveShadow material={lawn}>
        <planeGeometry args={[30, 26]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.12, 12]} receiveShadow material={path}>
        <planeGeometry args={[DOOR, 14]} />
      </mesh>

      <RigidBody type="fixed" colliders={false}>
        <Wall pos={[0, H / 2, -D / 2]} size={[W, H, T]} />
        <Wall pos={[-W / 2, H / 2, 0]} size={[T, H, D]} />
        <Wall pos={[W / 2, H / 2, 0]} size={[T, H, D]} />
        <Wall pos={[-(DOOR / 2 + side / 2), H / 2, D / 2]} size={[side, H, T]} />
        <Wall pos={[DOOR / 2 + side / 2, H / 2, D / 2]} size={[side, H, T]} />
        <Wall pos={[0, H - 0.4, D / 2]} size={[DOOR, 0.8, T]} />

        {/* Furniture colliders; the furniture itself is in the model. */}
        <CuboidCollider args={[1.1, 0.45, 0.5]} position={[DESK.x, 0.45, DESK.z - 1.4]} />
        <CuboidCollider args={[1.5, 0.4, 0.5]} position={[3, 0.45, -3.6]} />
        <CuboidCollider args={[0.8, 1, 0.18]} position={[0.6, 1.2, -4.65]} />
        <CuboidCollider args={[W / 2, 0.1, D / 2]} position={[0, 0.1, 0]} />
        {/* A gentle ramp over the doorstep, so the capsule walks in instead of catching on the ledge. */}
        <CuboidCollider args={[1.1, 0.05, 1.0]} position={[0, 0.09, D / 2 + 0.7]} rotation={[0.11, 0, 0]} />
      </RigidBody>

      <HouseModel roofRef={roof} />
      <pointLight position={[DESK.x, 2.4, DESK.z - 1]} intensity={5} distance={7} color="#ffd9a0" />
      <pointLight position={[5.2, 2.2, -4.3]} intensity={3} distance={6} color="#ffcf90" />

      <Marker x={DESK.x} z={DESK.z} color="#ffb347" small />
    </group>
  );
}

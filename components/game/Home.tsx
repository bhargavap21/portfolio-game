"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { DESK, HOME_PARKING, live } from "./shared";
import { useStreetMaterials } from "./City";
import Marker from "./Marker";
import InteractiveDoor from "./InteractiveDoor";

const W = 12; // x
const D = 10; // z
const H = 3.6;
const T = 0.3;
const DOOR = 2.2;
const FLOOR = 0.2;
const FLOOR_MAPS = ["color", "normal", "roughness"].map((name) => `/textures/interior/floor-${name}.webp`);

function InteriorFloor() {
  const [map, normalMap, roughnessMap] = useTexture(FLOOR_MAPS);
  useLayoutEffect(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    for (const texture of [map, normalMap, roughnessMap]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(W / 3.2, D / 2.6);
      texture.anisotropy = 8;
      texture.needsUpdate = true;
    }
  }, [map, normalMap, roughnessMap]);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={FLOOR} receiveShadow>
      <planeGeometry args={[W - 0.02, D - 0.02]} />
      <meshStandardMaterial map={map} normalMap={normalMap} roughnessMap={roughnessMap} roughness={0.9} />
    </mesh>
  );
}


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
  }, [scene, roofRef]);
  return <primitive object={scene} />;
}
useGLTF.preload("/models/home.glb");

/** The player's house: walk in, sit at the desk, read the resume. */
export default function Home() {
  const { asphalt } = useStreetMaterials();
  const roof = useRef<THREE.Object3D | null>(null);

  // Cut the roof away while the player is inside, so the camera can see in.
  useFrame(() => {
    if (!roof.current) return;
    const inside = Math.abs(live.pos.x) < W / 2 + 0.5 && Math.abs(live.pos.z) < D / 2 + 0.5;
    roof.current.visible = !inside;
  });

  const side = (W - DOOR) / 2;
  return (
    <group>
      {/* Lawn and path */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.115, 2]} receiveShadow>
        <planeGeometry args={[30, 26]} />
        <meshStandardMaterial color="#5c8a3f" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.12, 12]} receiveShadow>
        <planeGeometry args={[DOOR, 14]} />
        <meshStandardMaterial color="#b9b1a2" />
      </mesh>

      <mesh rotation-x={-Math.PI / 2} position={[HOME_PARKING.x, 0.123, 12.6]} material={asphalt} receiveShadow>
        <planeGeometry args={[3.4, 12]} />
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

      <InteractiveDoor id="home-door" label="the front door" x={0} z={5} base={FLOOR} width={DOOR - 0.08} />
      <HouseModel roofRef={roof} />
      <InteriorFloor />
      <pointLight position={[DESK.x, 2.4, DESK.z - 1]} intensity={7} distance={6} color="#ffe1b7" />
      <pointLight position={[5.2, 2.2, -4.3]} intensity={6} distance={5.5} color="#ffdbad" />

      <Marker x={DESK.x} z={DESK.z} color="#ffb347" small />
    </group>
  );
}

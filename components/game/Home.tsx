"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Outdoors from "./Outdoors";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, type RapierRigidBody } from "@react-three/rapier";
import { useGame } from "@/lib/store";
import { CLOSET, DESK, cameraSkip, live } from "./shared";
import { drive } from "./vehicles";
import Marker from "./Marker";
import { Lamp } from "./Lamps";
import { registerSeats, unregisterSeats } from "./seats";
import { useSurface } from "./City";
import { later } from "./later";
import { Stage } from "./Stages";
import { registerLamp } from "./Lighting";
import { GARAGE_DOOR, GROUND, H, SEATS, STAIR_ANGLE, STAIR_BLOCKS, STAIR_RUN, UPPER, UPSTAIRS_Y, inGarage, inHouse, type Box } from "./house";

export const HOME_GLB = "/models/home.glb";
/** The furniture, apart: 200,000 triangles nobody can make out from down the street (scripts/split-home.mjs). */
const INSIDE_GLB = "/models/home-inside.glb";

/** Interior surfaces: the shared plaster texture, warmed a little per use. */
const TINTS: Record<string, string> = {
  plaster: "#f4efe6",
  render: "#f2eee6",
  ceiling: "#f6f4ef",
};

/** The house's own nodes from home.glb (everything but the neighbours, which Neighborhood draws). */
function useHouse() {
  const { scene } = useGLTF(HOME_GLB);
  return useMemo(() => {
    const root = new THREE.Group();
    const upper: THREE.Object3D[] = [];
    let roof: THREE.Object3D | null = null;
    let garageRoof: THREE.Object3D | null = null;
    let door: THREE.Object3D | null = null;
    for (const child of [...scene.children]) {
      if (child.name.startsWith("Nbr_")) continue;
      const c = child.clone(true);
      root.add(c);
      if (c.name.startsWith("U_")) upper.push(c);
      if (c.name === "Roof") roof = c;
      if (c.name === "GarageRoof") garageRoof = c;
      if (c.name === "GarageDoor") door = c;
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      const name = (m.parent?.name ?? "") + " " + m.name;
      if (TINTS[mat.name]) mat.color.set(TINTS[mat.name]);
      if (/glass/.test(name)) {
        mat.color.set("#2b3d4c");
        mat.metalness = 0.6;
        mat.roughness = 0.05;
        mat.transparent = true;
        mat.opacity = 0.35;
        mat.depthWrite = false;
        m.castShadow = false;
      }
      if (/Screen|LampShade/.test(name)) {
        mat.toneMapped = false;
        m.castShadow = false;
        if (/LampShade/.test(name)) registerLamp(mat, 2.5);
        else mat.emissiveIntensity = 2.2;
      }
    });
    return { root, upper, roof: roof as THREE.Object3D | null, garageRoof: garageRoof as THREE.Object3D | null, door: door as THREE.Object3D | null };
  }, [scene]);
}
useGLTF.preload(HOME_GLB);
later(() => useGLTF.preload(INSIDE_GLB));

function Furniture() {
  const { scene } = useGLTF(INSIDE_GLB);
  const pieces = useMemo(() => {
    scene.traverse((o) => void ((o as THREE.Mesh).isMesh && (o.receiveShadow = true)));
    return [...scene.children];
  }, [scene]);
  useFrame(({ camera }) => {
    const car = useGame.getState().driving;
    const p = car ? drive.pos : live.pos;
    const downstairs = !car && inHouse(p.x, p.z) && p.y < UPSTAIRS_Y;
    const away = Math.hypot(camera.position.x, camera.position.z);
    // Its shadows fall indoors: only worth drawing for someone there to see them.
    const shade = Math.hypot(p.x, p.z) < 18;
    for (const u of pieces) {
      u.visible = away < 46 && !(downstairs && u.name.startsWith("U_"));
      if (u.userData.shade === shade) continue;
      u.userData.shade = shade;
      u.traverse((o) => void ((o as THREE.Mesh).isMesh && (o.castShadow = shade)));
    }
  });
  return <primitive object={scene} />;
}

const Boxes = ({ list }: { list: Box[] }) => (
  <>
    {list.map(([x, y, z, hx, hy, hz], i) => (
      <CuboidCollider key={i} args={[hx, hy, hz]} position={[x, y, z]} />
    ))}
  </>
);

/**
 * Bhargava's house, the "about me" site: two floors, a garage with a door that lifts as you come up the
 * drive, and a closet upstairs where you change clothes. While you are inside, the roof (and, on the
 * ground floor, the whole upper floor) is hidden so the camera can look down into the rooms.
 */
export default function Home() {
  const house = useHouse();
  const upperBody = useRef<RapierRigidBody>(null);
  const [doorShut, setDoorShut] = useState(true);
  const doorT = useRef(0);
  const lastT = useRef(0);

  useEffect(() => () => void cameraSkip.clear(), []);
  useEffect(() => {
    registerSeats("home", SEATS.map(([id, x, y, z, yaw, lift]) => ({ id: `home:${id}`, x, y, z, yaw, lift })));
    return () => unregisterSeats("home");
  }, []);

  useFrame(({ camera }) => {
    const dt = Math.min(0.1, Math.max(0, live.t - lastT.current));
    lastT.current = live.t;
    const car = useGame.getState().driving;
    const p = car ? drive.pos : live.pos;
    const inside = !car && inHouse(p.x, p.z) && p.y < H.C2 + 1;
    const downstairs = inside && p.y < UPSTAIRS_Y;
    if (house.roof) house.roof.visible = !inside;
    for (const u of house.upper) u.visible = !downstairs;
    const ub = upperBody.current;
    if (ub) {
      if (downstairs) cameraSkip.add(ub.handle);
      else cameraSkip.delete(ub.handle);
    }
    const garage = inGarage(p.x, p.z, 0.3);
    if (house.garageRoof) house.garageRoof.visible = !garage;

    // The garage door lifts for anyone coming up the drive, on foot or in a car, and closes behind them.
    const near = garage || (Math.abs(p.x - (H.GDOOR[0] + H.GDOOR[1]) / 2) < 6 && p.z > H.Z1 - 1 && p.z < H.Z1 + (car ? 14 : 7));
    // A car moves fast from rest: lift quicker for it, and drop the door's collider as soon as it starts.
    const k = (near ? 1 : -1) * dt * (car ? 2 : 0.9);
    doorT.current = THREE.MathUtils.clamp(doorT.current + k, 0, 1);
    const e = doorT.current * doorT.current * (3 - 2 * doorT.current);
    if (house.door) {
      house.door.rotation.x = e * Math.PI * 0.5;
      // Lifted, it lies flat under the missing roof: from inside it would fill the view.
      house.door.visible = !(e > 0.9 && (garage || inGarage(camera.position.x, camera.position.z, 0.5)));
    }
    const shut = doorT.current < (car && near ? 0.05 : 0.6);
    if (shut !== doorShut) setDoorShut(shut);
  });

  const drive_ = useSurface("sidewalk", 4.6, 16.4, 3.2);
  const path = useSurface("plaza", 1.6, 14.4, 2.2);
  const [sx0, sx1] = H.STAIR_X;
  // The ramp's top surface runs through every step's nosing, starting half a metre under the floor.
  const slope = (H.F2 - H.F1) / STAIR_RUN;
  const zLo = H.STAIR_Z[0] + 0.5;
  const rampLen = Math.hypot(zLo - H.STAIR_Z[1], (zLo - H.STAIR_Z[1]) * slope);
  const zMid = (zLo + H.STAIR_Z[1]) / 2;
  const yMid = H.F1 + (H.STAIR_Z[0] - zMid) * slope;
  return (
    <group>
      {/* Driveway to the garage and the path to the porch. */}
      <mesh rotation-x={-Math.PI / 2} position={[(H.GDOOR[0] + H.GDOOR[1]) / 2, 0.118, H.Z1 + 8.2]} receiveShadow material={drive_}>
        <planeGeometry args={[4.6, 16.4]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[(H.DOOR_FRONT[0] + H.DOOR_FRONT[1]) / 2, 0.118, H.Z1 + 1.8 + 7.2]} receiveShadow material={path}>
        <planeGeometry args={[1.6, 14.4]} />
      </mesh>

      <RigidBody type="fixed" colliders={false}>
        <Boxes list={GROUND} />
        <Boxes list={STAIR_BLOCKS} />
        {/* One ramp over the steps, rising toward the back of the house. */}
        <CuboidCollider
          args={[(sx1 - sx0) / 2, 0.05, rampLen / 2]}
          position={[(sx0 + sx1) / 2, yMid - 0.05 * Math.cos(STAIR_ANGLE), zMid - 0.05 * Math.sin(STAIR_ANGLE)]}
          rotation={[STAIR_ANGLE, 0, 0]}
        />
        {/* Shallow ramps over the porch edge and the back step, so you walk up instead of catching. */}
        <CuboidCollider args={[1.6, 0.03, 0.5]} position={[-4, 0.1, H.Z1 + 2.15]} rotation={[0.08, 0, 0]} />
        <CuboidCollider args={[0.9, 0.03, 0.5]} position={[-4, 0.1, H.Z0 - 1.3]} rotation={[-0.08, 0, 0]} />
      </RigidBody>
      <RigidBody ref={upperBody} type="fixed" colliders={false}>
        <Boxes list={UPPER} />
      </RigidBody>
      {doorShut && (
        <RigidBody type="fixed" colliders={false}>
          <Boxes list={[GARAGE_DOOR]} />
        </RigidBody>
      )}

      <Outdoors>
        <primitive object={house.root} />
        <Stage at={3}>
          <Furniture />
        </Stage>
      </Outdoors>
      <Lamp position={[-6, 2.7, -2]} intensity={6} distance={13} decay={1.6} color="#ffd9a6" />
      <Lamp position={[-5, 5.9, -2.5]} intensity={5} distance={13} decay={1.6} color="#ffdcae" />
      <Lamp position={[7.7, 2.7, -2]} intensity={4} distance={9} decay={1.6} color="#e8eeff" />

      <Marker x={DESK.x} z={DESK.z} y={H.F1 + 0.05} color="#ffb347" small />
      <Marker x={CLOSET.x} z={CLOSET.z} y={H.F2 + 0.05} color="#ffb347" small />
    </group>
  );
}

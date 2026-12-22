"use client";
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import * as THREE from "three";

/** Colours for one person. */
export type Look = {
  skin: string;
  hair: string;
  shirt: string;
  sleeves?: string; // defaults to shirt; set to skin for a t-shirt look
  pants: string;
  shoes: string;
  shades?: boolean;
  hairStyle?: "short" | "long" | "cap";
};

/** Call every frame: phase advances with distance walked, amount is 0 standing .. 1 full stride. */
export type CharacterHandle = { pose: (phase: number, amount: number, t: number, seated?: boolean) => void };

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.85) {
  const key = `${color}|${rough}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
    mats.set(key, m);
  }
  return m;
}
const unit = new THREE.BoxGeometry(1, 1, 1);

function B({ s, p, c, r = 0.85 }: { s: [number, number, number]; p: [number, number, number]; c: string; r?: number }) {
  return <mesh geometry={unit} material={mat(c, r)} scale={s} position={p} castShadow />;
}

/**
 * A low-poly blocky person, about 1.8 m tall, feet at y = 0, facing +z.
 * Joints are groups so arms and legs swing from the shoulder and hip.
 */
const Character = forwardRef<CharacterHandle, { look: Look }>(function Character({ look }, ref) {
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const kneeL = useRef<THREE.Group>(null);
  const kneeR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const elbowL = useRef<THREE.Group>(null);
  const elbowR = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const sleeves = look.sleeves ?? look.shirt;

  useImperativeHandle(
    ref,
    () => ({
      pose(phase, amount, t, seated = false) {
        const s = Math.sin(phase);
        const swing = 0.65 * amount;
        if (legL.current && legR.current) {
          legL.current.rotation.x = seated ? -Math.PI / 2 : s * swing;
          legR.current.rotation.x = seated ? -Math.PI / 2 : -s * swing;
        }
        // Knees bend on the back-swing only.
        if (kneeL.current && kneeR.current) {
          kneeL.current.rotation.x = seated ? Math.PI / 2 : Math.max(0, -s) * 0.9 * amount;
          kneeR.current.rotation.x = seated ? Math.PI / 2 : Math.max(0, s) * 0.9 * amount;
        }
        if (armL.current && armR.current) {
          armL.current.rotation.x = -s * swing * 0.9;
          armR.current.rotation.x = s * swing * 0.9;
          // A little outward so hands clear the hips.
          armL.current.rotation.z = 0.08 + (1 - amount) * 0.02 * Math.sin(t * 1.6);
          armR.current.rotation.z = -0.08 - (1 - amount) * 0.02 * Math.sin(t * 1.6);
        }
        if (elbowL.current && elbowR.current) {
          elbowL.current.rotation.x = -0.25 - amount * 0.35;
          elbowR.current.rotation.x = -0.25 - amount * 0.35;
        }
        if (body.current) {
          // Bob twice per stride while walking, breathe while standing.
          body.current.position.y = seated ? -0.4 : amount > 0.05 ? Math.abs(Math.cos(phase)) * 0.05 * amount : Math.sin(t * 1.8) * 0.008;
          body.current.rotation.y = s * 0.08 * amount;
        }
      },
    }),
    [],
  );

  const hair = useMemo(() => {
    switch (look.hairStyle) {
      case "long":
        return (
          <>
            <B s={[0.34, 0.1, 0.34]} p={[0, 0.2, -0.01]} c={look.hair} />
            <B s={[0.34, 0.36, 0.1]} p={[0, 0.02, -0.15]} c={look.hair} />
            <B s={[0.06, 0.3, 0.3]} p={[-0.17, 0.05, -0.02]} c={look.hair} />
            <B s={[0.06, 0.3, 0.3]} p={[0.17, 0.05, -0.02]} c={look.hair} />
          </>
        );
      case "cap":
        return (
          <>
            <B s={[0.34, 0.1, 0.34]} p={[0, 0.2, 0]} c={look.hair} />
            <B s={[0.3, 0.03, 0.14]} p={[0, 0.16, 0.22]} c={look.hair} />
          </>
        );
      default:
        return (
          <>
            <B s={[0.33, 0.09, 0.33]} p={[0, 0.19, -0.01]} c={look.hair} />
            <B s={[0.33, 0.16, 0.08]} p={[0, 0.1, -0.14]} c={look.hair} />
            <B s={[0.1, 0.06, 0.06]} p={[0.08, 0.15, 0.15]} c={look.hair} />
          </>
        );
    }
  }, [look.hair, look.hairStyle]);

  const leg = (side: 1 | -1, hip: React.RefObject<THREE.Group | null>, knee: React.RefObject<THREE.Group | null>) => (
    <group ref={hip} position={[side * 0.11, 0.92, 0]}>
      <B s={[0.17, 0.44, 0.19]} p={[0, -0.22, 0]} c={look.pants} />
      <group ref={knee} position={[0, -0.44, 0]}>
        <B s={[0.15, 0.4, 0.17]} p={[0, -0.2, 0]} c={look.pants} />
        {/* Shoe: sole plus upper, longer toward the front. */}
        <B s={[0.17, 0.05, 0.3]} p={[0, -0.455, 0.04]} c="#1a1a1a" r={0.9} />
        <B s={[0.16, 0.08, 0.26]} p={[0, -0.395, 0.035]} c={look.shoes} />
      </group>
    </group>
  );

  const arm = (side: 1 | -1, shoulder: React.RefObject<THREE.Group | null>, elbow: React.RefObject<THREE.Group | null>) => (
    <group ref={shoulder} position={[side * 0.3, 1.47, 0]}>
      <B s={[0.13, 0.3, 0.15]} p={[0, -0.13, 0]} c={sleeves} />
      <group ref={elbow} position={[0, -0.29, 0]}>
        <B s={[0.11, 0.26, 0.12]} p={[0, -0.13, 0]} c={look.skin} />
        {/* Hand: palm block plus a thumb block on the inside. */}
        <B s={[0.1, 0.12, 0.07]} p={[0, -0.32, 0.005]} c={look.skin} />
        <B s={[0.04, 0.07, 0.05]} p={[-side * 0.055, -0.3, 0.03]} c={look.skin} />
      </group>
    </group>
  );

  return (
    <group ref={body}>
      {leg(-1, legL, kneeL)}
      {leg(1, legR, kneeR)}
      {/* Hips and belt */}
      <B s={[0.4, 0.14, 0.23]} p={[0, 0.95, 0]} c={look.pants} />
      <B s={[0.41, 0.04, 0.24]} p={[0, 1.02, 0]} c="#2a2320" />
      {/* Torso: wider at the chest, a collar and a pocket for detail */}
      <B s={[0.44, 0.24, 0.25]} p={[0, 1.15, 0]} c={look.shirt} />
      <B s={[0.5, 0.26, 0.27]} p={[0, 1.38, 0]} c={look.shirt} />
      <B s={[0.24, 0.05, 0.06]} p={[0, 1.5, 0.1]} c={sleeves} />
      <B s={[0.09, 0.08, 0.02]} p={[-0.12, 1.4, 0.14]} c={sleeves} />
      {arm(-1, armL, elbowL)}
      {arm(1, armR, elbowR)}
      {/* Neck and head */}
      <B s={[0.12, 0.08, 0.12]} p={[0, 1.55, 0]} c={look.skin} />
      <group position={[0, 1.74, 0]}>
        <B s={[0.3, 0.32, 0.29]} p={[0, 0, 0]} c={look.skin} />
        {/* Nose, ears, eyes, brows, mouth */}
        <B s={[0.05, 0.07, 0.05]} p={[0, -0.01, 0.16]} c={look.skin} />
        <B s={[0.03, 0.08, 0.05]} p={[-0.16, 0, 0]} c={look.skin} />
        <B s={[0.03, 0.08, 0.05]} p={[0.16, 0, 0]} c={look.skin} />
        {look.shades ? (
          <>
            <B s={[0.3, 0.07, 0.02]} p={[0, 0.04, 0.155]} c="#0d0d0f" r={0.2} />
          </>
        ) : (
          <>
            <B s={[0.05, 0.04, 0.02]} p={[-0.07, 0.04, 0.15]} c="#f4f1ea" />
            <B s={[0.05, 0.04, 0.02]} p={[0.07, 0.04, 0.15]} c="#f4f1ea" />
            <B s={[0.025, 0.035, 0.02]} p={[-0.07, 0.04, 0.156]} c="#1b1410" />
            <B s={[0.025, 0.035, 0.02]} p={[0.07, 0.04, 0.156]} c="#1b1410" />
            <B s={[0.07, 0.02, 0.02]} p={[-0.07, 0.085, 0.15]} c={look.hair} />
            <B s={[0.07, 0.02, 0.02]} p={[0.07, 0.085, 0.15]} c={look.hair} />
          </>
        )}
        <B s={[0.09, 0.02, 0.02]} p={[0, -0.09, 0.148]} c="#7a3b33" />
        {hair}
      </group>
    </group>
  );
});

export default Character;

export const PLAYER_LOOK: Look = {
  skin: "#b97a50",
  hair: "#16110e",
  shirt: "#ff4f8b",
  sleeves: "#ff4f8b",
  pants: "#26324a",
  shoes: "#f2f2f2",
  shades: true,
  hairStyle: "short",
};

const SKINS = ["#f1c7a0", "#d9a074", "#b97a50", "#8d5a3b", "#5e3b26", "#e8b48c"];
const HAIRS = ["#16110e", "#3b2416", "#6b4423", "#c9a55a", "#8a8a8a", "#a33a1f"];
const SHIRTS = ["#2f6fd6", "#27ae60", "#f2c94c", "#eeeeee", "#333a44", "#9b51e0", "#e0703a", "#5a8f9e", "#c0392b"];
const PANTS = ["#26324a", "#3a3a3a", "#6b5a45", "#1f2a1f", "#4a5a7a", "#c8b89a"];
const SHOES = ["#f2f2f2", "#2b2b2b", "#7a4a2a", "#d64545", "#2f6fd6"];
const STYLES: Look["hairStyle"][] = ["short", "long", "cap", "short"];

/** A random but deterministic look for pedestrian number i. */
export function lookFor(rand: () => number): Look {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const skin = pick(SKINS);
  const shirt = pick(SHIRTS);
  return {
    skin,
    hair: pick(HAIRS),
    shirt,
    sleeves: rand() < 0.5 ? skin : shirt,
    pants: pick(PANTS),
    shoes: pick(SHOES),
    shades: rand() < 0.2,
    hairStyle: pick(STYLES),
  };
}

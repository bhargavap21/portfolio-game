"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Poi } from "@/lib/content";

const frame = new THREE.MeshStandardMaterial({ color: "#454b4d", roughness: 0.65, metalness: 0.38 });
const stone = new THREE.MeshStandardMaterial({ color: "#b9b0a0", roughness: 0.83 });
const glass = new THREE.MeshStandardMaterial({
  color: "#31434a", metalness: 0.28, roughness: 0.16, envMapIntensity: 0.72,
});
const workSteel = new THREE.MeshStandardMaterial({ color: "#a47947", metalness: 0.24, roughness: 0.68 });

const FRONT = {
  tower: { z: 8, width: 11.6, bays: 6, height: 4.8 },
  hq: { z: 10.3, width: 16.4, bays: 8, height: 4.65 },
  campus: { z: 9.4, width: 4.0, bays: 0, height: 4.9 },
  exchange: { z: 10, width: 14.0, bays: 6, height: 4.8 },
  lab: { z: 11, width: 11.4, bays: 6, height: 4.5 },
  showroom: { z: 8, width: 17.0, bays: 8, height: 4.6 },
  hall: { z: 8, width: 13.0, bays: 6, height: 4.4 },
  construction: { z: 8.14, width: 4.6, bays: 0, height: 1.6 },
} satisfies Record<Poi["kind"], { z: number; width: number; bays: number; height: number }>;

type BoxSpec = { position: [number, number, number]; size: [number, number, number] };

function boxes(specs: BoxSpec[]) {
  return specs.length
    ? mergeGeometries(specs.map(({ position, size }) => new THREE.BoxGeometry(...size).translate(...position)))
    : null;
}

function entranceGeometry(kind: keyof typeof FRONT) {
  const { z, width, bays, height } = FRONT[kind];
  const trim: BoxSpec[] = [];
  const cladding: BoxSpec[] = [];
  const glazing: BoxSpec[] = [];
  const add = (items: BoxSpec[], x: number, y: number, depth: number, w: number, h: number, d: number) =>
    items.push({ position: [x, y, depth], size: [w, h, d] });

  if (kind === "construction") {
    for (const h of [5, 10, 15, 20]) {
      add(trim, 0, h + 1.05, 6.42, 16.8, 0.065, 0.07);
      add(trim, 0, h + 0.13, 6.42, 16.8, 0.23, 0.12);
      for (let x = -8; x <= 8; x += 2) add(trim, x, h + 0.55, 6.42, 0.056, 1.1, 0.056);
    }
    return { trim: boxes(trim), cladding: null, glazing: null };
  }
  if (bays > 0) {
    const glassHead = height - 0.82;
    add(glazing, 0, 0.18 + glassHead / 2, z + 0.105, width, glassHead - 0.33, 0.14);
    for (let i = 0; i <= bays; i++) {
      const x = -width / 2 + width * i / bays;
      add(trim, x, glassHead / 2 + 0.10, z + 0.205, 0.088, glassHead, 0.125);
    }
    for (const y of [0.33, 2.45, glassHead]) add(trim, 0, y, z + 0.205, width, 0.072, 0.125);
    for (const x of [-0.25, 0.25]) add(trim, x, 1.09, z + 0.29, 0.043, 0.36, 0.058);
    add(cladding, 0, 0.14, z + 0.16, width + 0.48, 0.28, 0.27);
    add(trim, 0, height + 0.37, z + 0.65, width + 1.0, 0.18, 1.26);
    for (const x of [-width / 2 - 0.22, width / 2 + 0.22]) {
      add(cladding, x, height / 2, z + 0.10, 0.24, height, 0.24);
    }
  } else {
    add(cladding, 0, height + 0.41, z + 0.14, 4.7, 0.14, 0.28);
    add(cladding, 0, height - 0.41, z + 0.14, 4.7, 0.14, 0.28);
  }
  return { trim: boxes(trim), cladding: boxes(cladding), glazing: boxes(glazing) };
}

function signTexture(title: string, accent: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#263033";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = accent;
  context.fillRect(0, 0, 12, canvas.height);
  context.fillStyle = "#eae7dd";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "600 52px system-ui, sans-serif";
  context.fillText(title.replace(/ \(.*\)$/, "").toUpperCase(), 386, 66, 688);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export default function LandmarkDetails({ poi }: { poi: Poi }) {
  const { title, color } = poi;
  const kind = Object.hasOwn(FRONT, poi.kind) ? (poi.kind as keyof typeof FRONT) : "hall";
  const { z, width, height } = FRONT[kind];
  const geometry = useMemo(() => entranceGeometry(kind), [kind]);
  const sign = useMemo(() => signTexture(title, color), [title, color]);
  useEffect(() => () => {
    for (const mesh of Object.values(geometry)) mesh?.dispose();
  }, [geometry]);
  useEffect(() => () => sign.dispose(), [sign]);

  return (
    <>
      {geometry.trim && <mesh geometry={geometry.trim} material={kind === "construction" ? workSteel : frame} receiveShadow />}
      {geometry.cladding && <mesh geometry={geometry.cladding} material={stone} receiveShadow />}
      {geometry.glazing && <mesh geometry={geometry.glazing} material={glass} receiveShadow />}
      <mesh position={[0, height - 0.15, z + 0.32]} receiveShadow>
        <planeGeometry args={[Math.min(width + 0.5, 10.8), 0.72]} />
        <meshStandardMaterial map={sign} roughness={0.8} />
      </mesh>
    </>
  );
}

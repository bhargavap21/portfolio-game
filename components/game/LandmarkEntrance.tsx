"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Poi } from "@/lib/content";
import { DOOR_W, FRONT, shellOf } from "./sites";

/**
 * The street front either side of a landmark's doors: tall glazing in a steel frame on a stone
 * plinth, and a stone base and cornice round the block. Drawn only; the walls behind collide.
 */
const steel = new THREE.MeshStandardMaterial({ color: "#454b4d", roughness: 0.65, metalness: 0.38 });
const stone = new THREE.MeshStandardMaterial({ color: "#b9b0a0", roughness: 0.83 });
const glass = new THREE.MeshStandardMaterial({ color: "#31434a", metalness: 0.28, roughness: 0.16, envMapIntensity: 0.72 });

/** Half the glazed width; none on the tower (already glass), the campus hall (brick) or the building site. */
const GLAZED: Record<string, number> = { hq: 8.2, exchange: 7, lab: 8, showroom: 8.5, hall: 6.5 };
const HEAD = 3.78; // top of the glazing, under the name sign
const BAY = 1.7;

type Box = [x: number, y: number, z: number, w: number, h: number, d: number];
const merged = (list: Box[]) =>
  list.length ? mergeGeometries(list.map(([x, y, z, w, h, d]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z))) : null;

function build(poi: Poi) {
  const { w, d, top, hoarding } = shellOf(poi);
  if (hoarding || poi.kind === "tower") return [null, null, null];
  const z = FRONT[poi.kind] ?? 8;
  const metal: Box[] = [];
  const base: Box[] = [];
  const panes: Box[] = [];
  const door = DOOR_W / 2 + 0.16;
  const out = GLAZED[poi.kind] ?? (poi.kind in FRONT ? 0 : GLAZED.hall);
  for (const s of [-1, 1]) {
    if (out) {
      const wide = out - door;
      const mid = s * (door + wide / 2);
      const n = Math.round(wide / BAY);
      panes.push([mid, (HEAD + 0.36) / 2, z + 0.06, wide, HEAD - 0.36, 0.1]);
      base.push([mid, 0.24, z + 0.1, wide + 0.1, 0.24, 0.24]);
      for (let i = 0; i <= n; i++) metal.push([s * (door + (wide * i) / n), HEAD / 2 + 0.1, z + 0.13, 0.09, HEAD - 0.2, 0.12]);
      for (const y of [0.4, 2.5, HEAD]) metal.push([mid, y, z + 0.13, wide, 0.07, 0.12]);
    }
    // The stone base stops either side of the doorway on the front, and runs along the sides.
    const front = d / 2;
    const from = Math.max(door, out);
    if (w / 2 - from > 0.1) base.push([s * (from + (w / 2 - from) / 2), 0.5, front + 0.06, w / 2 - from, 0.8, 0.2]);
    base.push([s * (w / 2 + 0.05), 0.5, 0, 0.18, 0.8, d + 0.2]);
    // The cornice, in four strips so the roof stays clear. The campus hall has its own (ClockTower).
    if (poi.kind !== "campus") base.push([s * (w / 2 + 0.08), top - 0.25, 0, 0.24, 0.5, d + 0.4], [0, top - 0.25, s * (d / 2 + 0.08), w + 0.4, 0.5, 0.24]);
  }
  base.push([0, 0.5, -d / 2 - 0.05, w + 0.2, 0.8, 0.18]);
  return [merged(metal), merged(base), merged(panes)];
}

export default function LandmarkEntrance({ poi }: { poi: Poi }) {
  const parts = useMemo(() => build(poi), [poi]);
  useEffect(() => () => parts.forEach((g) => g?.dispose()), [parts]);
  return (
    <>
      {parts.map((g, i) => g && <mesh key={i} geometry={g} material={[steel, stone, glass][i]} castShadow={i === 1} receiveShadow />)}
    </>
  );
}

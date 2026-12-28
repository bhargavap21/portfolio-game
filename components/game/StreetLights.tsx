"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { live } from "./shared";
import { mood } from "./Lighting";
import { groundY } from "./layout";
import type { Placement } from "./Props";
import { shopRoomNear } from "./buildings/rooms";

/** Where the bulb of blender/props.py's StreetLamp sits, in the lamp's own frame. */
const BULB = new THREE.Vector3(1.25, 5.5, 0);
const POOL_R = 7;
/** How bright the lamp lent to a shop is, beside one in the street. */
const IN_SHOP = 1.1;

let poolTex: THREE.Texture | null = null;
/** Soft warm disc, brightest under the bulb: the light a lamp throws on the street. */
function poolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,214,150,1)");
  grd.addColorStop(0.35, "rgba(255,190,120,0.55)");
  grd.addColorStop(1, "rgba(255,170,100,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  return poolTex;
}

export const bulbOf = (p: Placement) => {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  return new THREE.Vector3(p.x + BULB.x * c + BULB.z * s, (p.y ?? 0) + BULB.y, p.z - BULB.x * s + BULB.z * c);
};

/**
 * Street lighting after dark: an additive light pool under every lamp (one instanced draw), and a
 * handful of real point lights that follow the player, so nearby walls and people catch lamp light.
 */
export default function StreetLights({ lamps, realLights = 6 }: { lamps: Placement[]; realLights?: number }) {
  const pools = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  const bulbs = useMemo(() => lamps.map(bulbOf), [lamps]);
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: poolTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [],
  );

  useLayoutEffect(() => {
    const m = pools.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const flat = new THREE.Vector3(0, 0, 1);
    const up = new THREE.Vector3();
    bulbs.forEach((b, i) => {
      const r = lamps[i].pool ?? POOL_R;
      const foot = b.y - BULB.y;
      let y = Math.max(foot, 0) + 0.1;
      up.set(0, 1, 0);
      if (lamps[i].slope) {
        // On open ground the pool lies along the slope under the bulb.
        y = groundY(b.x, b.z) + 0.12;
        up.set(groundY(b.x - 2, b.z) - groundY(b.x + 2, b.z), 4, groundY(b.x, b.z - 2) - groundY(b.x, b.z + 2)).normalize();
      }
      o.position.set(b.x, Math.max(y, lamps[i].slope ? -9 : 0.16), b.z);
      o.quaternion.setFromUnitVectors(flat, up);
      o.scale.setScalar(r * 2);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.count = bulbs.length;
    m.instanceMatrix.needsUpdate = true;
  }, [bulbs, lamps]);

  let last = -1;
  useFrame(() => {
    const k = mood.current.lamps;
    mat.opacity = 0.5 * k;
    if (pools.current) pools.current.visible = k > 0.01;
    // Re-pick the nearest lamps a few times a second, not every frame.
    if (live.t - last < 0.3 && last >= 0) {
      lights.current.forEach((l) => l && (l.intensity = k * 30 * l.userData.share));
      return;
    }
    last = live.t;
    const near = bulbs
      .map((b, i) => ({ i, d: (b.x - live.pos.x) ** 2 + (b.z - live.pos.z) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, realLights);
    // The nearest open shop borrows one: its room is painted already lit, but the people in it are not.
    const shop = realLights > 1 ? shopRoomNear(live.pos.x, live.pos.z, 16) : null;
    lights.current.forEach((l, j) => {
      if (!l) return;
      const inShop = shop && j === realLights - 1;
      l.userData.share = inShop ? IN_SHOP : 1;
      if (inShop) {
        l.visible = k > 0.01;
        l.position.set((shop.x0 + shop.x1) / 2, shop.y1 - 0.6, (shop.z0 + shop.z1) / 2);
        l.intensity = k * 30 * IN_SHOP;
        return;
      }
      const n = near[j];
      l.visible = !!n && k > 0.01;
      if (n) l.position.copy(bulbs[n.i]).setY(bulbs[n.i].y - 0.3);
      l.intensity = k * 30;
    });
  });

  return (
    <>
      <instancedMesh ref={pools} args={[new THREE.PlaneGeometry(1, 1), mat, Math.max(1, bulbs.length)]} frustumCulled={false} renderOrder={1} />
      {Array.from({ length: realLights }).map((_, j) => (
        <pointLight key={j} ref={(l) => void (lights.current[j] = l)} color="#ffc98a" distance={20} decay={2} intensity={0} userData={{ share: 1 }} />
      ))}
    </>
  );
}

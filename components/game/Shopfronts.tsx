"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";
import { registerGlow } from "./Lighting";

/** One ground-floor unit on a street wall: where it stands, its heading and width, and what it sells. */
export type Shop = { x: number; z: number; rot: number; w: number; kind: number };
/** Generic trades, made up for the city: no real names. */
const TRADES = [
  { sign: "CAFE", ink: "#f1e7d2", board: "#3b2a20", awning: "#7c2f27", glow: "#ffd9a0" },
  { sign: "BOOKS", ink: "#e9dfc3", board: "#1f3a34", awning: "#2c5147", glow: "#ffe2b0" },
  { sign: "GROCERY", ink: "#ffffff", board: "#3f5a2c", awning: "#4d6b35", glow: "#fff1d2" },
  { sign: "LAUNDRY", ink: "#dfe9f2", board: "#28455f", awning: "", glow: "#dfeaff" },
  { sign: "HARDWARE", ink: "#1c1b19", board: "#c79a3b", awning: "", glow: "#ffe6bd" },
  { sign: "NOODLES", ink: "#fbe8cf", board: "#8a2f22", awning: "#2b2a28", glow: "#ffc98d" },
];
export const SHOP_KINDS = TRADES.length;
export const SHOP_H = 3.7;
/** How far a shopfront stands out from the wall. */
export const SHOP_DEPTH = 0.32;
const PX = 128; // per metre
const W = 4;

/** A shopfront drawn flat at 4 m x 3.7 m: signboard, glazing with stock behind it, a door, a stall riser. */
function shopTexture(k: number) {
  const t = TRADES[k];
  const r = mulberry32(90 + k * 7);
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = W * PX;
    c.height = Math.round(SHOP_H * PX);
    return [c, c.getContext("2d")!] as const;
  };
  const [ca, g] = mk();
  const [ce, e] = mk();
  const [cr, q] = mk();
  const H = ca.height;
  g.fillStyle = t.board;
  g.fillRect(0, 0, 512, H);
  e.fillStyle = "#000";
  e.fillRect(0, 0, 512, H);
  q.fillStyle = "#00c800";
  q.fillRect(0, 0, 512, H);
  // Weathering on the painted timber.
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${r() * 0.05})`;
    g.fillRect(r() * 512, r() * H, 1 + r() * 3, 20 + r() * 90);
  }
  const pane = (x: number, y: number, w: number, h: number, stock: boolean) => {
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(x - 6, y - 6, w + 12, h + 12);
    // The room behind: brighter near the ceiling lights, dark at the floor.
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, "#5a5145");
    grd.addColorStop(0.5, "#2e2a25");
    grd.addColorStop(1, "#141312");
    g.fillStyle = grd;
    g.fillRect(x, y, w, h);
    const lit = e.createLinearGradient(0, y, 0, y + h);
    lit.addColorStop(0, t.glow);
    lit.addColorStop(1, "#2a1c10");
    e.fillStyle = lit;
    e.fillRect(x, y, w, h);
    q.fillStyle = "#001400";
    q.fillRect(x, y, w, h);
    if (stock) {
      // Shelves of stock in silhouette, two rows deep.
      for (const [sy, a] of [[0.42, 0.55], [0.68, 0.75], [0.95, 0.95]] as const) {
        const base = y + h * sy;
        for (let sx = x + 4; sx < x + w - 12; ) {
          const bw = 7 + r() * 20;
          const bh = 14 + r() * h * 0.16;
          const hue = Math.floor(r() * 360);
          g.fillStyle = `hsla(${hue},28%,${22 + r() * 22}%,${a})`;
          g.fillRect(sx, base - bh, bw, bh);
          e.fillStyle = `hsla(${hue},35%,20%,0.75)`;
          e.fillRect(sx, base - bh, bw, bh);
          sx += bw + 2 + r() * 9;
        }
        g.fillStyle = "rgba(10,9,8,0.8)";
        g.fillRect(x, base, w, 4);
        e.fillStyle = "rgba(0,0,0,0.8)";
        e.fillRect(x, base, w, 4);
      }
    }
    // Sky caught in the glass.
    const sky = g.createLinearGradient(x, y, x + w, y + h);
    sky.addColorStop(0, "rgba(190,205,220,0.28)");
    sky.addColorStop(0.45, "rgba(190,205,220,0.04)");
    sky.addColorStop(0.5, "rgba(190,205,220,0.2)");
    sky.addColorStop(1, "rgba(190,205,220,0)");
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
  };
  const top = 104;
  pane(22, top, 158, 268, true);
  pane(192, top, 150, 268, true);
  pane(368, top, 112, 320, false);
  // Door rail and handle, stall riser panels.
  g.fillStyle = t.board;
  g.fillRect(368, top + 200, 112, 16);
  e.fillStyle = "#000";
  e.fillRect(368, top + 200, 112, 16);
  g.fillStyle = "#c8b27a";
  g.fillRect(380, top + 160, 7, 70);
  g.strokeStyle = "rgba(0,0,0,0.45)";
  g.lineWidth = 4;
  g.strokeRect(34, top + 286, 134, 54);
  g.strokeRect(204, top + 286, 126, 54);
  // Signboard
  g.fillStyle = "rgba(0,0,0,0.25)";
  g.fillRect(0, 84, 512, 6);
  g.fillStyle = t.ink;
  g.font = `700 52px Georgia, "Times New Roman", serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(t.sign.split("").join("\u200a"), 256, 46);
  const tex = [ca, ce, cr].map((c, i) => {
    const x = new THREE.CanvasTexture(c);
    x.colorSpace = i < 2 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    x.anisotropy = 8;
    return x;
  });
  const m = new THREE.MeshStandardMaterial({ map: tex[0], emissive: "#ffffff", emissiveMap: tex[1], emissiveIntensity: 0.6, roughnessMap: tex[2], roughness: 1 });
  registerGlow(m, 0.75);
  return { front: m, side: new THREE.MeshStandardMaterial({ color: t.board, roughness: 0.8 }), awning: t.awning };
}


/** Unit-width box standing on the pavement with its back in the wall. */
const box = new THREE.BoxGeometry(1, SHOP_H, SHOP_DEPTH).translate(0, SHOP_H / 2, SHOP_DEPTH / 2);

/** A canvas awning: a sloped sheet with a short valance, one unit wide. */
const awningGeo = (() => {
  const g = new THREE.BufferGeometry();
  const [y0, y1, out] = [2.98, 2.45, 1.35];
  const v = [
    [-0.5, y0, SHOP_DEPTH], [0.5, y0, SHOP_DEPTH], [0.5, y1, out], [-0.5, y1, out], // top
    [-0.5, y1, out], [0.5, y1, out], [0.5, y1 - 0.22, out], [-0.5, y1 - 0.22, out], // valance
  ];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v.flat(), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0.15, 0, 0.15, 0, 0.15, 1, 0.15, 1, 0, 0, 0], 2));
  g.setIndex([0, 3, 2, 0, 2, 1, 4, 7, 6, 4, 6, 5]);
  g.computeVertexNormals();
  return g;
})();

function awningTexture(color: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 32;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 ? "#d8d0bf" : color;
    g.fillRect(i * 16, 0, 16, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Trade({ kind, shops }: { kind: number; shops: Shop[] }) {
  const refs = [useRef<THREE.InstancedMesh>(null), useRef<THREE.InstancedMesh>(null)];
  const mats = useMemo(() => {
    const t = shopTexture(kind);
    const awning = t.awning ? new THREE.MeshStandardMaterial({ map: awningTexture(t.awning), side: THREE.DoubleSide, roughness: 0.95 }) : null;
    return { box: [t.side, t.side, t.side, t.side, t.front, t.side], awning };
  }, [kind]);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    shops.forEach((s, i) => {
      o.position.set(s.x, 0.11, s.z);
      o.rotation.y = s.rot;
      o.scale.set(s.w, 1, 1);
      o.updateMatrix();
      for (const r of refs) r.current?.setMatrixAt(i, o.matrix);
    });
    for (const r of refs) {
      if (!r.current) continue;
      r.current.instanceMatrix.needsUpdate = true;
      r.current.computeBoundingSphere();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shops]);
  return (
    <>
      <instancedMesh ref={refs[0]} args={[box, mats.box, shops.length]} castShadow receiveShadow />
      {mats.awning && <instancedMesh ref={refs[1]} args={[awningGeo, mats.awning, shops.length]} castShadow receiveShadow />}
    </>
  );
}

/** Every shopfront in view: two instanced meshes a trade. */
export default function Shopfronts({ shops }: { shops: Shop[] }) {
  const byKind = useMemo(() => {
    const out: Shop[][] = TRADES.map(() => []);
    for (const s of shops) out[s.kind].push(s);
    return out;
  }, [shops]);
  return <>{byKind.map((list, k) => (list.length ? <Trade key={`${k}-${list.length}`} kind={k} shops={list} /> : null))}</>;
}

"use client";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { CuboidCollider } from "@react-three/rapier";
import { MOBILE, live } from "../shared";
import { updateGlass, windowMaterial } from "./glass";
import { loadPieces, placed, type Piece } from "./kit";
import { later } from "../Stages";
import { standIn } from "../Skyline";
import { useImages } from "../images";
import kit from "../citykit.json";
import { NORMALS, solids, type PartName, type Plan } from "./plan";
import { trimGeometry, wallGeometry, wallMaterials, wallUrls } from "./walls";
import Shops from "./Shops";
import { nameMaterial, posterMaterial } from "./signs";
import { unregisterGlow } from "../Lighting";
import { queueWork, runWork, useWork } from "./work";

/**
 * Every building in view, from its plan. Walls with real openings are one mesh a building; the glass in
 * them is a single draw for the whole city; window frames, cornices, doors, balconies and roof clutter are
 * instances of the kit, at full detail near you, cut down further off, and gone (painted on the glass) in
 * the distance. `<Buildings plans={...} />` is all a map needs.
 */
const KIT = "/models/citykit.glb";
/** Metres: full detail, then the cut-down part, then nothing. */
const NEAR = MOBILE ? 17 : 34;
const FAR = MOBILE ? 48 : 105;
/** How far you walk before the detail is dealt out again. */
const STEP = MOBILE ? 5 : 4;
/** Parts that shape a building's outline, or have no painted stand-in, are drawn at any distance. */
const ALWAYS = new Set(["crown", "corner", "roof", "door"]);

function Parts({ plans }: { plans: Plan[] }) {
  const gltf = useGLTF(KIT);
  const pieces = useMemo(() => loadPieces(gltf.scene), [gltf]);
  const group = useRef<THREE.Group>(null);
  const meshes = useRef(new Map<string, { mesh: THREE.InstancedMesh; piece: Piece; fill: number }>());
  const last = useRef({ x: 1e9, z: 1e9, plans: null as Plan[] | null });

  useLayoutEffect(() => {
    const all = meshes.current;
    return () => {
      all.forEach((e) => e.mesh.dispose());
      all.clear();
    };
  }, []);

  useFrame(() => {
    const l = last.current;
    const { x, z } = live.pos;
    if (l.plans === plans && Math.hypot(x - l.x, z - l.z) < STEP) return;
    Object.assign(l, { x, z, plans });
    const all = meshes.current;
    // Two passes: count, then write.
    const jobs: { key: string; piece: Piece; m: Float32Array; i: number; tint: THREE.Color | null }[] = [];
    const count = new Map<string, number>();
    for (const p of plans) {
      const tints = tintsOf(p);
      const reach = Math.max(p.w, p.d) * 0.75;
      const dp = Math.hypot(p.x - x, p.z - z) - reach;
      for (const q of placed(p)) {
        const always = ALWAYS.has((kit as Record<string, { kind: string }>)[q.part].kind);
        if (dp > FAR && !always) continue;
        const near = pieces(q.part);
        const far = pieces(`${q.part}_far`);
        for (let i = 0; i < q.n; i++) {
          const d = Math.hypot(q.at[i * 3] - x, (q.at[i * 3 + 1] - 2) * 0.8, q.at[i * 3 + 2] - z);
          const lod = d < NEAR ? 0 : d < FAR || always ? 1 : 2;
          if (lod === 2) continue;
          (lod ? far : near).forEach((piece, k) => {
            const key = `${q.part}|${lod}|${k}`;
            count.set(key, (count.get(key) ?? 0) + 1);
            jobs.push({ key, piece, m: q.m, i, tint: piece.slot ? tints[q.part === "AptDoor" ? "door" : piece.slot] : null });
          });
        }
      }
    }
    all.forEach((e) => (e.fill = 0));
    for (const j of jobs) {
      let e = all.get(j.key);
      const need = count.get(j.key)!;
      if (!e || e.mesh.instanceMatrix.count < need) {
        if (e) {
          group.current?.remove(e.mesh);
          e.mesh.dispose();
        }
        const mesh = new THREE.InstancedMesh(j.piece.geometry, j.piece.material, Math.ceil(need * 1.4) + 8);
        mesh.frustumCulled = false;
        mesh.castShadow = j.key.includes("|0|") || /Crown|Tank|Billboard|Handler|Stair/.test(j.key);
        mesh.receiveShadow = true;
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
        group.current?.add(mesh);
        e = { mesh, piece: j.piece, fill: 0 };
        all.set(j.key, e);
      }
      const at = e.fill++;
      (e.mesh.instanceMatrix.array as Float32Array).set(j.m.subarray(j.i * 16, j.i * 16 + 16), at * 16);
      const c = e.mesh.instanceColor!.array as Float32Array;
      if (j.tint) j.tint.toArray(c, at * 3);
      else c.fill(1, at * 3, at * 3 + 3);
    }
    all.forEach((e) => {
      e.mesh.count = e.fill;
      e.mesh.visible = e.fill > 0;
      e.mesh.instanceMatrix.needsUpdate = true;
      e.mesh.instanceColor!.needsUpdate = true;
    });
  });
  return <group ref={group} />;
}
later(() => useGLTF.preload(KIT));

const tintCache = new WeakMap<Plan, Record<"frame" | "trim" | "door", THREE.Color>>();
/** The kit's own textures are a mid grey, so lift the tint to land on the colour asked for. */
function tintsOf(p: Plan) {
  let t = tintCache.get(p);
  if (!t) {
    const c = (s: string, k: number) => new THREE.Color(s).multiplyScalar(k);
    t = { frame: c(p.frame, 1.7), trim: c(p.trim, 1.5), door: c(p.door, 1.7) };
    tintCache.set(p, t);
  }
  return t;
}

/** The glass in every window of every building: one instanced quad. */
function Windows({ plans }: { plans: Plan[] }) {
  const [rooms] = useImages(["/textures/city/rooms.webp"]);
  const mat = useMemo(() => windowMaterial(rooms), [rooms]);
  const mesh = useMemo(() => {
    const list = plans.flatMap((p) => p.holes.filter((h) => h.glass).map((h) => ({ p, h })));
    const loose = plans.flatMap((p) => p.panes.map((q) => ({ p, q })));
    const n = list.length + loose.length;
    const g = new THREE.PlaneGeometry(1, 1);
    const rect = new Float32Array(n * 4);
    const win = new Float32Array(n * 4);
    const tint = new Float32Array(n * 3);
    const m = new THREE.InstancedMesh(g, mat, n);
    const o = new THREE.Matrix4();
    const c = new THREE.Color();
    const s = new THREE.Matrix4();
    list.forEach(({ p, h }, i) => {
      const t = h.tier < 0 ? { w: p.w, d: p.d } : p.tiers[h.tier];
      const [nx, nz] = NORMALS[h.face];
      const half = (h.face < 2 ? t.w : t.d) / 2 - h.glass!.depth;
      const u = (h.u0 + h.u1) / 2;
      const w = h.u1 - h.u0;
      const ht = h.y1 - h.y0;
      o.makeRotationY(Math.atan2(nx, nz)).setPosition(p.x + nx * half + nz * u, (h.y0 + h.y1) / 2, p.z + nz * half - nx * u);
      m.setMatrixAt(i, o.multiply(s.makeScale(w, ht, 1)));
      rect.set([-w / 2, h.y0 - h.glass!.floor, w, ht], i * 4);
      win.set([h.glass!.kind, ((p.seed % 997) + i * 13.37) % 1000, 0, 0], i * 4);
      c.set(p.frame).toArray(tint, i * 3);
    });
    loose.forEach(({ p, q }, k) => {
      const i = list.length + k;
      o.makeRotationY(q.rot).setPosition(p.x + q.x, q.y, p.z + q.z);
      m.setMatrixAt(i, o.multiply(s.makeScale(q.w, q.h, 1)));
      rect.set([-q.w / 2, q.y - q.h / 2 - q.floor, q.w, q.h], i * 4);
      win.set([q.kind, ((p.seed % 991) + k * 17.31) % 1000, 0, 0], i * 4);
      c.set(p.frame).toArray(tint, i * 3);
    });
    g.setAttribute("aRect", new THREE.InstancedBufferAttribute(rect, 4));
    g.setAttribute("aWin", new THREE.InstancedBufferAttribute(win, 4));
    g.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));
    m.frustumCulled = false;
    m.receiveShadow = true;
    return m;
  }, [plans, mat]);
  useLayoutEffect(() => () => {
    mesh.geometry.dispose();
    mesh.dispose();
  }, [mesh]);
  useFrame(updateGlass);
  return <primitive object={mesh} />;
}

const shells = new WeakMap<Plan, { upper: THREE.BufferGeometry; lower: THREE.BufferGeometry | null; roof: THREE.BufferGeometry | null; trim: THREE.BufferGeometry }>();
const Shell = memo(function Shell({ p, mats }: { p: Plan; mats: ReturnType<typeof wallMaterials> }) {
  const g = useWork(p, () => shells.get(p), () => shells.set(p, { ...wallGeometry(p), trim: trimGeometry(p) }));
  const up = g !== null;
  useLayoutEffect(() => {
    if (!up) return;
    standIn(p, false);
    return () => standIn(p, true);
  }, [p, up]);
  // Out of view its buffers leave the graphics card; three sends them again if you come back.
  useEffect(
    () => () => {
      const s = shells.get(p);
      for (const b of [s?.upper, s?.lower, s?.roof, s?.trim]) b?.dispose();
    },
    [p],
  );
  if (!g) return null;
  return (
    <group position={[p.x, 0, p.z]}>
      <mesh geometry={g.upper} material={mats.wall(p.wall, p.tint)} castShadow receiveShadow />
      {g.lower && <mesh geometry={g.lower} material={mats.wall(p.base.wall, p.base.tint)} castShadow receiveShadow />}
      {g.roof && p.roofSkin && <mesh geometry={g.roof} material={mats.wall(p.roofSkin.wall, p.roofSkin.tint)} castShadow receiveShadow />}
      <mesh geometry={g.trim} material={mats.trim} castShadow receiveShadow />
    </group>
  );
});

/** The names on the buildings themselves: cut in stone, painted on tin, lit up on a roof. */
function Names({ p }: { p: Plan }) {
  const [mats, setMats] = useState<THREE.MeshStandardMaterial[]>([]);
  useEffect(() => {
    const made: THREE.MeshStandardMaterial[] = [];
    const cancel = queueWork(p, () => {
      made.push(...p.words.map(nameMaterial));
      setMats(made);
    });
    return () => {
      cancel();
      for (const m of made) {
        unregisterGlow(m);
        m.map?.dispose();
        m.dispose();
      }
      setMats([]);
    };
  }, [p]);
  return (
    <group position={[p.x, 0, p.z]}>
      {mats.map((m, i) => {
        const w = p.words[i];
        return (
          <mesh key={i} position={[w.x, w.y, w.z]} rotation-y={w.rot} material={m}>
            <planeGeometry args={[w.w, w.h]} />
          </mesh>
        );
      })}
    </group>
  );
}

function Posters({ plans }: { plans: Plan[] }) {
  const list = useMemo(() => plans.flatMap((p) => p.roof.filter((r) => r.poster !== undefined)), [plans]);
  return (
    <>
      {list.map((r) => (
        <group key={`${r.x},${r.z}`} position={[r.x, r.y, r.z]} rotation-y={r.rot}>
          <mesh position={[0, 3, 0.075]} material={posterMaterial(r.poster!)}>
            <planeGeometry args={[6.8, 3.2]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

export default function Buildings({ plans }: { plans: Plan[] }) {
  const tex = useImages(wallUrls);
  const mats = useMemo(() => wallMaterials(tex), [tex]);
  const shops = useMemo(() => plans.flatMap((p) => p.shops), [plans]);
  useFrame((_, dt) => runWork(dt));
  return (
    <>
      {plans.map((p) => (
        <Shell key={`${p.x},${p.z}`} p={p} mats={mats} />
      ))}
      <Windows plans={plans} />
      <Parts plans={plans} />
      {plans.map((p) => p.words.length > 0 && <Names key={`${p.x},${p.z}`} p={p} />)}
      <Posters plans={plans} />
      <Shops shops={shops} />
    </>
  );
}

/** What you bump into: put these inside a fixed RigidBody for the buildings near the player. */
export function BuildingColliders({ plan: p }: { plan: Plan }) {
  const boxes = useMemo(() => solids(p), [p]);
  return (
    <>
      {boxes.map((s, i) => (
        <CuboidCollider key={i} args={[(s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2, (s.z1 - s.z0) / 2]} position={[p.x + (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, p.z + (s.z0 + s.z1) / 2]} />
      ))}
      {p.fittings
        .filter((f) => f.part === "Stoop")
        .map((f, i) => {
          const [nx, nz] = NORMALS[f.face];
          const half = (f.face < 2 ? p.w : p.d) / 2 + 0.5;
          return <CuboidCollider key={`s${i}`} args={[1.2, 0.3, 0.5]} position={[p.x + nx * half + nz * f.u, 0.3, p.z + nz * half - nx * f.u]} rotation={[0, Math.atan2(nx, nz), 0]} />;
        })}
    </>
  );
}

export type { PartName };

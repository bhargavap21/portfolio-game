"use client";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { hash2 } from "@/lib/rng";
import { MOBILE, live } from "./shared";
import { ALL_CHUNKS } from "./layout";
import { chunkData } from "./City";
import { partsOf, type Part } from "./Props";
import { registerFoliage } from "./Lighting";
import type { TreeKind } from "./wilds";

/**
 * Every tree on the island. The ones near you are the real models; the rest are pictures of them on crossed
 * cards, taken once at load, so a whole forest on a far hillside costs two draw calls.
 */
const NEAR = MOBILE ? 26 : 42;
const KINDS: TreeKind[] = ["Tree", "TreeB", "Conifer", "Palm"];
const MAX_NEAR = 110;

type Spot = { x: number; y: number; z: number; s: number; rot: number };
let spots: Record<TreeKind, Spot[]> | null = null;
function allTrees() {
  if (spots) return spots;
  spots = { Tree: [], TreeB: [], Conifer: [], Palm: [] };
  for (const [cx, cz] of ALL_CHUNKS) {
    const d = chunkData(cx, cz);
    for (const t of d.trees) {
      // On city blocks, three kinds picked by where each one stands: a street planted all the same looks stamped.
      const k = hash2(Math.round(t.x * 10), Math.round(t.z * 10), 5) % 10;
      const kind = t.kind ?? (k < 4 ? "Tree" : k < 8 || !d.park ? "TreeB" : "Conifer");
      spots[kind].push({ x: t.x, y: t.y ?? 0.11, z: t.z, s: t.s, rot: Math.abs((t.x * 7 + t.z * 13) % 6.28) });
    }
  }
  return spots;
}

const PIC = { w: 256, h: 256 };
/** Photograph a tree from the side into a texture: its own colours, unlit, with the gaps between leaves see-through. */
function photograph(gl: THREE.WebGLRenderer, parts: Part[]) {
  const scene = new THREE.Scene();
  const box = new THREE.Box3();
  for (const p of parts) {
    const src = p.material as THREE.MeshStandardMaterial;
    const m = new THREE.MeshBasicMaterial({ map: src.map, color: src.color, vertexColors: src.vertexColors && !!p.geometry.attributes.color, side: THREE.DoubleSide, alphaTest: src.alphaTest || 0 });
    const mesh = new THREE.Mesh(p.geometry, m);
    mesh.applyMatrix4(p.local);
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    box.expandByObject(mesh);
  }
  const half = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
  const top = box.max.y;
  const cam = new THREE.OrthographicCamera(-half, half, top, 0, 0.1, half * 4 + 1);
  cam.position.set(0, 0, half * 2);
  const rt = new THREE.WebGLRenderTarget(PIC.w, PIC.h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 4 });
  const [target, tone, auto] = [gl.getRenderTarget(), gl.toneMapping, gl.autoClear];
  const clear = gl.getClearColor(new THREE.Color());
  const alpha = gl.getClearAlpha();
  gl.toneMapping = THREE.NoToneMapping;
  gl.autoClear = true;
  // Leaf green behind the cut-outs, so the smaller mip levels don't blacken at the edges.
  gl.setClearColor(new THREE.Color(0.05, 0.09, 0.02), 0);
  gl.setRenderTarget(rt);
  gl.render(scene, cam);
  gl.setRenderTarget(target);
  gl.setClearColor(clear, alpha);
  gl.toneMapping = tone;
  gl.autoClear = auto;
  scene.traverse((o) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).dispose());
  return { rt, half, top };
}

export default function Trees() {
  const gl = useThree((s) => s.gl);
  const jac = useGLTF("/models/trees.glb").scene;
  const greens = useGLTF("/models/greens.glb").scene;
  const wild = useGLTF("/models/wild.glb").scene;
  const at = useRef({ x: 1e9, z: 1e9 });

  const { near, far, me, pics } = useMemo(() => {
    const list = allTrees();
    const me = { value: new THREE.Vector2(1e6, 1e6) };
    const near: { kind: TreeKind; mesh: THREE.InstancedMesh; part: Part }[] = [];
    const far: THREE.InstancedMesh[] = [];
    const pics: THREE.WebGLRenderTarget[] = [];
    for (const kind of KINDS) {
      const node = kind === "Tree" ? jac : (kind === "Palm" ? wild : greens).getObjectByName(kind);
      if (!node || !list[kind].length) continue;
      const parts = partsOf(node);
      for (const part of parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX_NEAR);
        mesh.count = 0;
        mesh.castShadow = part.shadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        near.push({ kind, mesh, part });
      }
      const { rt, half, top } = photograph(gl, parts);
      pics.push(rt);
      const m = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, emissive: "#ffffff", emissiveMap: rt.texture, emissiveIntensity: 0.16 });
      registerFoliage(m);
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uMe = me;
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nuniform vec2 uMe;")
          .replace("#include <begin_vertex>", `#include <begin_vertex>\nif (distance(instanceMatrix[3].xz, uMe) < ${NEAR.toFixed(1)}) transformed = vec3(0.0, -50.0, 0.0);`);
        // Mipmaps average the leaves away: bring them back, or a far wood goes bald.
        sh.fragmentShader = sh.fragmentShader
          .replace(
            "#include <alphatest_fragment>",
            `vec2 texel = vMapUv * ${PIC.w.toFixed(1)};
            float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
            diffuseColor.rgb /= max(diffuseColor.a, 0.35);
            diffuseColor.a *= 1.0 + mip * 0.4;
            #include <alphatest_fragment>
            diffuseColor.a = 1.0;`,
          )
          // Lit as a rounded crown, the same from both sides.
          .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;")
          .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularF90 = 0.0;");
      };
      const g = new THREE.BufferGeometry();
      const pos: number[] = [];
      const uv: number[] = [];
      const nor: number[] = [];
      const idx: number[] = [];
      for (const a of [0, Math.PI / 2]) {
        const b = pos.length / 3;
        for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
          pos.push(Math.cos(a) * u * half, v * top, Math.sin(a) * u * half);
          uv.push((u + 1) / 2, v);
          const n = new THREE.Vector3(Math.cos(a) * u * 0.7, 0.45 + v * 0.7, Math.sin(a) * u * 0.7).normalize();
          nor.push(n.x, n.y, n.z);
        }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(idx);
      const im = new THREE.InstancedMesh(g, m, list[kind].length);
      const mt = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      list[kind].forEach((t, i) => im.setMatrixAt(i, mt.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(t.s, t.s, t.s))));
      im.computeBoundingSphere();
      far.push(im);
    }
    return { near, far, me, pics };
  }, [gl, jac, greens, wild]);
  useEffect(
    () => () => {
      far.forEach((m) => (m.dispose(), m.geometry.dispose()));
      near.forEach((n) => n.mesh.dispose());
      pics.forEach((p) => p.dispose());
    },
    [near, far, pics],
  );

  useFrame(() => {
    const { x, z } = live.pos;
    if (Math.hypot(x - at.current.x, z - at.current.z) < 5) return;
    at.current = { x, z };
    me.value.set(x, z);
    const list = allTrees();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const kind of KINDS) {
      const here = list[kind].filter((t) => Math.hypot(t.x - x, t.z - z) < NEAR).slice(0, MAX_NEAR);
      for (const n of near) {
        if (n.kind !== kind) continue;
        here.forEach((t, i) => n.mesh.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), s.setScalar(t.s)).multiply(n.part.local)));
        n.mesh.count = here.length;
        n.mesh.visible = here.length > 0;
        n.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <>
      {near.map((n, i) => (
        <primitive key={`n${i}`} object={n.mesh} />
      ))}
      {far.map((m, i) => (
        <primitive key={`f${i}`} object={m} />
      ))}
    </>
  );
}

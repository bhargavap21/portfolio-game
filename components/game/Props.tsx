"use client";
import { useLayoutEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { later } from "./Stages";
import { useFrame } from "@react-three/fiber";
import street from "./street-props.json";
import wild from "./wild-props.json";
import { registerFoliage, registerLamp } from "./Lighting";
import { lightsAt } from "./roads";
import { live } from "./shared";
import { Scatter } from "./cull";

/** Where one prop stands: position, yaw, uniform scale, and height (walls; default the kerb top). */
export type Placement = { x: number; z: number; rot: number; s?: number; y?: number; /** Street lamps: how far the light reaches on the ground, and whether that ground slopes. */ pool?: number; slope?: boolean };
/** Procedural props (blender/props.py) and Poly Haven scans (blender/street_props.py). */
export type PropName = "StreetLamp" | "Tree" | "TreeB" | "Conifer" | "Bush" | "Flowers" | "TrafficLight" | "TrafficLightX" | keyof typeof street | keyof typeof wild;
export const STREET = { ...street, ...wild } as unknown as Record<string, { w: number; h: number; d: number; wall: boolean }>;
/** Plants from blender/greens.py. */
const GREENS = new Set(["TreeB", "Conifer", "Bush", "Flowers"]);
const fileOf = (name: string) => (name in wild ? "/models/wild.glb" : GREENS.has(name) ? "/models/greens.glb" : name === "Tree" ? "/models/trees.glb" : name in STREET ? "/models/street.glb" : "/models/props.glb");

export type Part = { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4; shadow: boolean; name: string; /** The same part with fewer triangles, for a distance (scripts/pack-far.mjs). */ far?: THREE.BufferGeometry };

/** The simpler twin of a mesh: node X has X__far beside it, and a node of several materials is a group of meshes. */
function farOf(m: THREE.Mesh): THREE.BufferGeometry | undefined {
  const twin = (o: THREE.Object3D) => o.parent?.children.find((c) => c.name === `${o.name}__far`);
  const own = twin(m) as THREE.Mesh | undefined;
  if (own?.isMesh) return own.geometry;
  const group = m.parent && twin(m.parent);
  return (group?.children[m.parent!.children.indexOf(m)] as THREE.Mesh | undefined)?.geometry;
}
const isFar = (o: THREE.Object3D) => /__far$/.test(o.name) || /__far$/.test(o.parent?.name ?? "");

/**
 * Flatten a prop's node into its meshes, each with its transform relative to the prop's root.
 *
 * In street.glb and interior.glb the node is the mesh, and mesh compression stores its real size and
 * height in the node's own transform (positions are packed into -1..1). Dropping that transform drew
 * every one of those props at the wrong scale and half sunk into the ground, so keep it and undo only
 * the props' preview spacing, which is along x (each prop is centred on its own x when it's built).
 */
export function partsOf(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  // A prop with several materials loads as a group holding the same transform.
  if ((root as THREE.Mesh).isMesh || root.scale.x !== 1) {
    const box = new THREE.Box3().setFromObject(root);
    inv.makeTranslation(-(box.min.x + box.max.x) / 2, 0, 0);
  }
  const out: Part[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || isFar(m)) return;
    const glow = /Glow|light_/.test(o.name) || (m.material as THREE.MeshStandardMaterial).emissiveIntensity > 0;
    const material = (m.material as THREE.MeshStandardMaterial).clone();
    if (glow) material.toneMapped = false;
    if (/LampGlow/.test(o.name)) registerLamp(material, Math.max(material.emissiveIntensity, 1) * 3);
    // Baked leaf cards: cut out, two-sided, never sorted as transparent.
    if (material.name.startsWith("Leaves")) {
      material.transparent = false;
      material.depthWrite = true; // the glTF loader turns it off for blended materials: things behind showed through
      material.alphaTest = 0.25;
      material.side = THREE.DoubleSide;
      // The bake is a dark grey-green (self-shadowed in Cycles); bring it up to real foliage.
      material.color.setRGB(2.5, 3.8, 1.5, THREE.LinearSRGBColorSpace);
      // A little light through the leaves, so the shaded underside isn't a black cut-out.
      material.emissive.set("#ffffff");
      material.emissiveMap = material.map;
      material.emissive.setRGB(0.55, 0.9, 0.3, THREE.LinearSRGBColorSpace);
      material.emissiveIntensity = 0.18;
      registerFoliage(material);
      // Mipmaps average alpha away, so far trees go bald. Scale alpha up with the mip level (Golus).
      material.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <alphatest_fragment>",
          `#ifdef USE_MAP
            vec2 texel = vMapUv * 1024.0;
            float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
            diffuseColor.a *= 1.0 + mip * 0.3;
          #endif
          // A card seen nearly edge-on squeezes its leaves into streaks: leave those to its crossed partner.
          vec3 faceN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          diffuseColor.a *= smoothstep(0.12, 0.4, abs(dot(faceN, normalize(vViewPosition))));
          // Fade the crown out right in front of the camera, so a tree between you and the camera
          // turns to a few leaves instead of a wall of them.
          diffuseColor.a *= smoothstep(2.5, 8.0, length(vViewPosition));
          #include <alphatest_fragment>`,
        );
        // The cards' normals point out of the crown, not off each leaf, so seen from inside or against the
        // light every one of them caught a mirror-like glare and turned pale grey.
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <lights_physical_fragment>",
          "#include <lights_physical_fragment>\nmaterial.specularF90 = 0.0;",
        );
      };
    } else if (material.name === "Petals") {
      material.transparent = false;
      material.depthWrite = true;
      material.alphaTest = 0.4;
      material.side = THREE.DoubleSide;
    } else if (/Bark|Trunk|Branch/i.test(material.name) && root.name !== "StreetLamp") {
      // Bark: dither away up close for the same reason (no blending, so no sorting cost).
      material.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <alphatest_fragment>",
          `{ float k = smoothstep(2.0, 5.5, length(vViewPosition));
             float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
             if (n > k) discard; }
          #include <alphatest_fragment>`,
        );
      };
    }
    out.push({ geometry: m.geometry, material, local: inv.clone().multiply(m.matrixWorld), shadow: !glow, name: `${o.name} ${material.name}`, far: farOf(m) });
  });
  return out;
}

export function PartInstances({ part, placements, shadow = true }: { part: Part; placements: Placement[]; shadow?: boolean }) {
  const [group, setGroup] = useState<THREE.Group | null>(null);
  useLayoutEffect(() => {
    if (!group) return;
    const all = new Float32Array(placements.length * 16);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    placements.forEach((p, i) => m.compose(at.set(p.x, p.y ?? 0.11, p.z), q.setFromAxisAngle(up, p.rot), size.setScalar(p.s ?? 1)).multiply(part.local).toArray(all, i * 16));
    const s = new Scatter(part.geometry, part.material, all, { far: part.far, shadow: shadow && part.shadow });
    group.add(...s.meshes);
    return () => {
      group.remove(...s.meshes);
      s.dispose();
    };
  }, [group, placements, part, shadow]);
  return <group ref={setGroup} />;
}

/* ---------- Traffic lights ---------- */

/** The three lamps of each axis, lit in turn. */
const lamps: { axis: "x" | "z"; shows: "go" | "amber" | "stop"; mat: THREE.MeshStandardMaterial }[] = [];
const LAMP_COLORS = { stop: "#ff1a0c", amber: "#ff9a12", go: "#1dff6e" };
function wireLights(axis: "x" | "z", parts: Part[]) {
  for (const p of parts) {
    const shows = /red/.test(p.name) ? "stop" : /amber/.test(p.name) ? "amber" : /green/.test(p.name) ? "go" : null;
    if (!shows) continue;
    // The model shows its lamps on the +z side; ours hang over the lane that comes from -z.
    p.local = new THREE.Matrix4().makeTranslation(0, 0, -0.32).multiply(p.local);
    const mat = p.material as THREE.MeshStandardMaterial;
    mat.color.set("#141414");
    mat.emissive.set(LAMP_COLORS[shows]);
    lamps.push({ axis, shows, mat });
  }
}
function TrafficLamps() {
  useFrame(() => {
    for (const l of lamps) l.mat.emissiveIntensity = lightsAt(l.axis, live.t) === l.shows ? 3 : 0.05;
  });
  return null;
}

/** Every placement of every prop in a handful of instanced draw calls. */
export default function Props({ placements }: { placements: Partial<Record<PropName, Placement[]>> }) {
  const proc = useGLTF("/models/props.glb").scene;
  const scans = useGLTF("/models/street.glb").scene;
  const trees = useGLTF("/models/trees.glb").scene;
  const greens = useGLTF("/models/greens.glb").scene;
  const wilds = useGLTF("/models/wild.glb").scene;
  // Every planter has flowers in it, level with the soil.
  const all = useMemo(
    () => (placements.Planter ? { ...placements, Flowers: placements.Planter.map((p) => ({ ...p, y: 0.11 + STREET.Planter.h * 0.86 * (p.s ?? 1) })) } : placements),
    [placements],
  );
  const parts = useMemo(() => {
    const cache = new Map<string, Part[]>();
    const files: Record<string, THREE.Object3D> = { "/models/props.glb": proc, "/models/street.glb": scans, "/models/trees.glb": trees, "/models/greens.glb": greens, "/models/wild.glb": wilds };
    return (name: string) => {
      if (!cache.has(name)) {
        const file = fileOf(name);
        // gltf-transform flattens trees.glb, so the whole file is the tree.
        const node = file === "/models/trees.glb" ? files[file] : files[file].getObjectByName(name === "TrafficLightX" ? "TrafficLight" : name);
        cache.set(name, node ? partsOf(node) : []);
        if (name.startsWith("TrafficLight")) wireLights(name === "TrafficLightX" ? "x" : "z", cache.get(name)!);
      }
      return cache.get(name)!;
    };
  }, [proc, scans, trees, greens, wilds]);
  return (
    <>
      <TrafficLamps />
      {(Object.keys(all) as PropName[]).flatMap((name) => {
        const list = all[name]!;
        if (!list.length) return [];
        return parts(name).map((part, i) => <PartInstances key={`${name}${i}`} part={part} placements={list} />);
      })}
    </>
  );
}
later(() => useGLTF.preload("/models/props.glb"));
later(() => useGLTF.preload("/models/street.glb"));
later(() => useGLTF.preload("/models/trees.glb"));
later(() => useGLTF.preload("/models/greens.glb"));
later(() => useGLTF.preload("/models/wild.glb"));

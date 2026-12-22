"use client";
import { forwardRef, useEffect, useImperativeHandle, useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { advanceStride, gait, inPlaceClip } from "./locomotion";
import { jumpClip, sitClip, sprintClip } from "./characterMotion";

/**
 * Realistic skinned people (Mixamo characters converted by blender/people.py).
 *
 * Every body is /models/people/<id>.glb: one skinned mesh on a Mixamo skeleton whose
 * bone names have had their "mixamorig:" prefix stripped, in metres, feet at y = 0,
 * facing +z. The clips live once in /models/people/anims.glb ("Idle", "Walk", "Run")
 * and drive any body, because every body shares the bone names.
 *
 * Empty until the converted files are committed; callers fall back to the blocky Character.
 */
export const HUMANS: string[] = ["bhargava", "ch31", "ch01", "ch23", "ch33", "ch42"];
const ANIMS = "/models/people/anims.glb";
const url = (id: string) => `/models/people/${id}.glb`;

/** Ground speed is measured from the actor's actual movement. */
export type HumanHandle = { update: (dt: number, speed: number, grounded?: boolean, sprinting?: boolean, jumpPhase?: number | null, seated?: boolean) => void };

const materials = new WeakMap<THREE.Material, THREE.Material>();

/** Share corrected PBR materials across clones of the same skinned body. */
function characterMaterial(source: THREE.Material) {
  const existing = materials.get(source);
  if (existing) return existing;
  const material = source.clone();
  if (material instanceof THREE.MeshStandardMaterial) {
    const hair = /hair/i.test(material.name);
    // Mixamo exports treat the whole outfit as partly metallic, including skin and cloth.
    material.metalness = 0;
    material.roughness = hair ? 0.58 : material.roughnessMap ? 0.88 : 0.79;
    material.envMapIntensity = hair ? 0.58 : 0.45;
  }
  if (material.transparent) {
    material.transparent = false;
    material.alphaTest = /hair/i.test(material.name) ? 0.42 : 0.5;
    material.depthWrite = true;
  }
  materials.set(source, material);
  return material;
}

const coats = ["#395963", "#ad795c", "#6c7651", "#737994", "#a89667", "#804653", "#456c85", "#555a67"];
const outfits = new WeakMap<THREE.Material, Map<number, THREE.Material>>();

function outfitMaterial(source: THREE.Material, outfit: number) {
  const base = characterMaterial(source);
  if (!(base instanceof THREE.MeshStandardMaterial) || outfit < 0 || /hair/i.test(base.name)) return base;
  let variants = outfits.get(source);
  if (!variants) outfits.set(source, variants = new Map());
  if (!variants.has(outfit)) {
    const variant = base.clone();
    variant.onBeforeCompile = (shader) => {
      shader.uniforms.coatColor = { value: new THREE.Color(coats[outfit]) };
      shader.fragmentShader = "uniform vec3 coatColor;\n" + shader.fragmentShader.replace(
        "#include <map_fragment>", `#include <map_fragment>
        vec3 c = diffuseColor.rgb;
        float neutral = 1.0 - smoothstep(0.025, 0.095, max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b));
        diffuseColor.rgb = mix(c, coatColor * (0.18 + 1.6 * dot(c,vec3(.21,.72,.07))), neutral * .82);`);
    };
    variants.set(outfit, variant);
  }
  return variants.get(outfit)!;
}

const Human = forwardRef<HumanHandle, { id: string; player?: boolean; outfit?: number }>(function Human({ id, player = false, outfit = -1 }, ref) {
  const { scene } = useGLTF(url(id));
  const { scene: source, animations } = useGLTF(ANIMS);

  // Each person needs its own skeleton, so clone with SkeletonUtils (a plain clone shares bones).
  const body = useMemo(() => {
    const c = SkeletonUtils.clone(scene) as THREE.Group;
    const bodyCenter = c.localToWorld(new THREE.Vector3(0, 0.9, 0));
    const scale = new THREE.Vector3();
    c.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.castShadow = true;
        // Bound the whole animated body so the camera and shadow pass can skip offscreen meshes.
        const center = m.worldToLocal(bodyCenter.clone());
        m.getWorldScale(scale);
        m.boundingSphere = new THREE.Sphere(center, 1.55 / Math.min(scale.x, scale.y, scale.z));
        m.material = Array.isArray(m.material)
          ? m.material.map((mat) => outfitMaterial(mat, outfit))
          : outfitMaterial(m.material, outfit);
      }
    });
    if (player) {
      const height = new THREE.Box3().setFromObject(c, true).getSize(new THREE.Vector3()).y;
      const scale = 1.7526 / height;
      c.scale.set(scale * 0.96, scale, scale * 0.96);
    }
    return c;
  }, [scene, player, outfit]);

  const rig = useMemo(() => {
    const mixer = new THREE.AnimationMixer(body);
    const clip = (name: string) => {
      const motion = animations.find((a) => a.name.toLowerCase() === name.toLowerCase());
      return motion ? inPlaceClip(motion, source, body) : null;
    };
    const idleClip = clip("Idle");
    const walkClip = clip("Walk");
    const runClip = player ? clip("Run") : null;
    const idle = idleClip && mixer.clipAction(idleClip);
    const walk = walkClip && mixer.clipAction(walkClip);
    const sprint = runClip && mixer.clipAction(sprintClip(runClip, body));
    const jump = player && idleClip ? mixer.clipAction(jumpClip(idleClip, body)) : null;
    const sit = player && idleClip ? mixer.clipAction(sitClip(idleClip, body)) : null;
    return { mixer, idle, walk, sprint, jump, sit, phase: 0, speed: 0, w: { idle: 1, walk: 0, sprint: 0, jump: 0, sit: 0 } };
  }, [body, source, animations, player]);

  useEffect(() => {
    rig.idle?.reset().setEffectiveWeight(1).play();
    for (const action of [rig.walk, rig.sprint, rig.jump, rig.sit]) {
      if (!action) continue;
      action.reset().setEffectiveWeight(0).play();
      action.paused = true;
    }
    rig.jump?.setLoop(THREE.LoopOnce, 1);
    rig.mixer.update(0);
    return () => { rig.mixer.stopAllAction(); };
  }, [rig]);

  useImperativeHandle(
    ref,
    () => ({
      update(dt, speed, grounded = true, sprinting = false, jumpPhase = null, seated = false) {
        rig.speed = THREE.MathUtils.damp(rig.speed, speed, 16, dt);
        const { moving, sprint } = gait(rig.speed, sprinting);
        const jumping = rig.jump !== null && jumpPhase !== null;
        rig.w.jump = THREE.MathUtils.damp(rig.w.jump, jumping ? 1 : 0, jumping ? 30 : 19, dt);
        if (rig.jump && jumpPhase !== null) rig.jump.time = Math.min(jumpPhase, 0.999);
        rig.w.sit = THREE.MathUtils.damp(rig.w.sit, seated ? 1 : 0, 18, dt);
        rig.sit?.setEffectiveWeight(rig.w.sit);
        rig.jump?.setEffectiveWeight(rig.w.jump * (1 - rig.w.sit));
        const locomotionWeight = (1 - rig.w.jump) * (1 - rig.w.sit);
        const target = { idle: 1 - moving, walk: moving * (1 - sprint), sprint: moving * sprint };
        for (const n of ["idle", "walk", "sprint"] as const) {
          rig.w[n] = THREE.MathUtils.damp(rig.w[n], target[n], 12, dt);
          rig[n]?.setEffectiveWeight(rig.w[n] * locomotionWeight);
        }
        const walkDuration = rig.walk?.getClip().duration ?? 1;
        const sprintDuration = rig.sprint?.getClip().duration ?? 1;
        const sprintShare = rig.w.sprint / Math.max(0.001, rig.w.walk + rig.w.sprint);
        if (grounded) rig.phase = advanceStride(rig.phase, rig.speed * dt, sprintShare, walkDuration);
        if (rig.walk) rig.walk.time = rig.phase * walkDuration;
        if (rig.sprint) rig.sprint.time = rig.phase * sprintDuration;
        rig.mixer.update(dt);
      },
    }),
    [rig],
  );

  return <primitive object={body} />;
});

export default Human;

export function preloadHumans() {
  if (!HUMANS.length) return;
  // The player's body and the clips first; the crowd's bodies stream in as they appear.
  useGLTF.preload(ANIMS);
  useGLTF.preload(url(HUMANS[0]));
}

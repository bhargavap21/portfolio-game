"use client";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { LAST } from "./Stages";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { useGame } from "@/lib/store";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { RidePose } from "./vehicles";
import { jumpClip } from "./jumpMotion";
import { PARTS, crowdMaterial, inView, lodFor, shareSkeleton, unpack } from "./people";

/**
 * Realistic skinned people (Mixamo characters converted by blender/people.py).
 *
 * Every body is /models/people/<id>.glb: skinned meshes (see people.ts) on a Mixamo skeleton whose
 * bone names have had their "mixamorig:" prefix stripped, in metres, feet at y = 0,
 * facing +z. The clips live once in /models/people/anims.glb ("Idle", "Walk", "Run", "StartWalk")
 * and drive any body, because every body shares the bone names.
 *
 * The crowd wears these bodies in many variants (see Variant); the player wears PLAYER.
 */
export const HUMANS: string[] = ["ch31", "ch01", "ch23", "ch33", "ch42"];
/**
 * The player: Ch42 re-made from Bhargava's photos by blender/player.py (head shape, face, skin tone,
 * curly hair, ear studs, white tee). Scaled to 5'9" (1.753 m, top of the head without hair) and a slim 148 lb build.
 */
export const PLAYER = "player";
const PLAYER_MESH_HEIGHT = 1.764; // Ch42's body, crown to sole, in the GLB
export const PLAYER_SCALE: [number, number, number] = [0.98 * (1.753 / PLAYER_MESH_HEIGHT), 1.753 / PLAYER_MESH_HEIGHT, 0.97 * (1.753 / PLAYER_MESH_HEIGHT)];
const ANIMS = "/models/people/anims.glb";
/** What people do when they stop for a while, from Mesh2Motion (blender/moves.py). */
const MOVES = "/models/people/moves.glb";
const url = (id: string) => `/models/people/${id}.glb`;
/** Every one of the player's hairs, for a camera close behind them; player.glb has two in five. */
const FULL_HAIR = "/models/people/player-hair.glb";

/** Speeds the clips were authored at, in m/s, so feet don't skate when we play them faster. */
const WALK_CLIP_SPEED = 1.45;
// Fallbacks; a clip that travels is played at the speed it travelled (clipSpeed, measured at load).
// Our Run's hips go 3.47 m per 1.30 s loop: 2.67 m/s.
const RUN_CLIP_SPEED = 2.67;
const SPRINT_CLIP_SPEED = 5.5;

/**
 * Call every frame with the frame time, how fast the body moves over the ground (m/s) and, optionally,
 * how far to turn the head from the body (radians, + is to the person's left), to look at someone.
 */
export type HumanHandle = {
  update: (dt: number, speed: number, look?: number) => void;
  /**
   * Play a clip over the walk/run blend: once (then back to walking), looped, or held on its last
   * frame (lying on the ground). Returns its length in seconds, or 0 if this build has no such clip,
   * so callers can fall back gracefully.
   */
  play: (name: string, opts?: PlayOpts) => number;
  /** Where in a jump they are, 0 pushing off .. 1 landed and upright, or null on the ground (the player only). */
  jump: (phase: number | null) => void;
  /** Fade an override clip out, back to walking. */
  release: (fade?: number) => void;
  /** Tuck the shins away. The cars' footwells are shallower than the driving pose, so feet would hang below the floor. */
  tuckShins: (on: boolean) => void;
  has: (name: string) => boolean;
  /** Put a phone in their right hand, or take it away. */
  phone: (on: boolean) => void;
  /** Sit them on a bike: hips, hands and feet go where `pose` says, every update, until null. */
  ride: (pose: RidePose | null) => void;
  /** A crash helmet in this colour, or none. */
  helmet: (color: string | null) => void;
};

/* ---------- Riding ---------- */

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const posW = (o: THREE.Object3D, out: THREE.Vector3) => out.setFromMatrixPosition(o.matrixWorld);
/** Turn a bone so the segment to its child points along a world direction (unit length). */
function aimW(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) {
  posW(child, v1).sub(posW(bone, v2)).normalize();
  q1.setFromUnitVectors(v1, dir);
  bone.getWorldQuaternion(q2).premultiply(q1);
  bone.parent!.getWorldQuaternion(q3).invert();
  bone.quaternion.copy(q3.multiply(q2));
  bone.updateWorldMatrix(false, true);
}
/** Two bones to a point: the knee or elbow bends towards `pole`. */
function reach(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
  const a = posW(upper, new THREE.Vector3());
  const l1 = posW(lower, new THREE.Vector3()).distanceTo(a);
  const l2 = posW(end, new THREE.Vector3()).distanceTo(posW(lower, v1));
  const to = target.clone().sub(a);
  const d = THREE.MathUtils.clamp(to.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.998);
  to.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = pole.clone().addScaledVector(to, -pole.dot(to)).normalize();
  const mid = a.clone().addScaledVector(to, along).addScaledVector(out, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
  aimW(upper, lower, mid.sub(a).normalize());
  aimW(lower, end, posW(lower, new THREE.Vector3()).negate().add(target).normalize());
}

const helmetShell = new THREE.SphereGeometry(16.5, 24, 16, 1.05 + Math.PI / 2, Math.PI * 2 - 2.1, 0, 2.15);
const helmetTop = new THREE.SphereGeometry(16.4, 24, 8, 0, Math.PI * 2, 0, 1.12);
const visor = new THREE.SphereGeometry(16.1, 16, 8, Math.PI / 2 - 1.1, 2.2, 1.05, 0.62);
const chin = new THREE.SphereGeometry(16.5, 16, 6, Math.PI / 2 - 1.1, 2.2, 1.62, 0.5);
const visorMat = new THREE.MeshStandardMaterial({ color: "#0a0d12", roughness: 0.08, metalness: 0.6 });

// A phone, in the hand bone's centimetres: long side across the palm.
const phoneGeometry = new THREE.BoxGeometry(14.5, 7.2, 0.9);
const phoneMaterial = new THREE.MeshStandardMaterial({ color: "#111214", roughness: 0.25, metalness: 0.4 });

type PlayOpts = {
  loop?: boolean;
  hold?: boolean;
  speed?: number;
  fade?: number;
  /** A clip to cut to when this one ends (sit down, then sit). */
  then?: { name: string; loop?: boolean; hold?: boolean };
};

/**
 * How one person in the crowd differs from the base body: colours are sRGB hex, `null` keeps the
 * texture's own. `skin` multiplies the skin texture; `height` and `width` scale the whole body.
 */
export type Variant = {
  skin: [number, number, number];
  hair: string | null;
  top: string | null;
  bottom: string | null;
  shoes: string | null;
  height: number;
  width: number;
  /** A pattern on the top, in a second colour; `scale` is repeats per metre of body. */
  pattern?: { kind: "stripes" | "plaid"; color: string; scale: number };
};

type Part = "skin" | "hair" | "top" | "bottom" | "shoes" | null;
function partOf(name: string, hasSuit: boolean): Part {
  if (/Body/i.test(name)) return "skin";
  if (/Hair|Eyelash/i.test(name)) return "hair";
  if (/Suit|Sweater|Jacket|Hoodie/i.test(name)) return "top";
  if (/Shirt/i.test(name)) return hasSuit ? null : "top"; // a shirt under a jacket keeps its colour
  if (/Pants|Shorts|Jeans|Trousers/i.test(name)) return "bottom";
  if (/Shoes|Sneakers|Boots/i.test(name)) return "shoes";
  return null;
}

// Average brightness of each garment's part of the texture, measured once per body and part, so a
// recolour keeps the fabric's folds and stitching but lands on the colour asked for.
const pixelCache = new Map<string, Uint8ClampedArray | null>();
const meanCache = new Map<string, number>();
const SAMPLE = 128;
const lin = (c: number) => (c <= 0.04045 * 255 ? c / 255 / 12.92 : Math.pow((c / 255 + 0.055) / 1.055, 2.4));
function meanLum(key: string, mesh: THREE.SkinnedMesh, map: THREE.Texture | null): number {
  if (meanCache.has(key)) return meanCache.get(key)!;
  let mean = 0.35;
  const img = map?.image as CanvasImageSource | undefined;
  if (map && img && typeof document !== "undefined") {
    if (!pixelCache.has(map.uuid)) {
      try {
        const cv = document.createElement("canvas");
        cv.width = cv.height = SAMPLE;
        const ctx = cv.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
        pixelCache.set(map.uuid, ctx.getImageData(0, 0, SAMPLE, SAMPLE).data);
      } catch {
        pixelCache.set(map.uuid, null);
      }
    }
    const px = pixelCache.get(map.uuid);
    const uv = mesh.geometry.getAttribute("uv");
    if (px && uv) {
      let sum = 0;
      let n = 0;
      const step = Math.max(1, Math.floor(uv.count / 400));
      for (let i = 0; i < uv.count; i += step) {
        const x = Math.min(SAMPLE - 1, Math.max(0, Math.floor(uv.getX(i) * SAMPLE)));
        const y = Math.min(SAMPLE - 1, Math.max(0, Math.floor((map.flipY ? 1 - uv.getY(i) : uv.getY(i)) * SAMPLE)));
        const o = (y * SAMPLE + x) * 4;
        sum += 0.2126 * lin(px[o]) + 0.7152 * lin(px[o + 1]) + 0.0722 * lin(px[o + 2]);
        n++;
      }
      if (n) mean = Math.max(0.02, sum / n);
    }
  }
  meanCache.set(key, mean);
  return mean;
}

/**
 * A per-person copy of a shared material (the shared one is never touched). "recolor" swaps the
 * texture's colour for `tint` at the texture's own light and shade; "multiply" scales it (skin).
 */
function tinted(base: THREE.Material, mode: "recolor" | "multiply", tint: THREE.Color, mean: number, pattern?: Variant["pattern"]) {
  const m = base.clone();
  const uniforms = {
    uTint: { value: tint },
    uMean: { value: mean },
    uTint2: { value: new THREE.Color(pattern?.color ?? "#000") },
    uScale: { value: pattern?.scale ?? 1 },
  };
  // The pattern is laid out on the body's rest pose (metres, y up), so it follows the cloth as it moves.
  const colour =
    pattern?.kind === "stripes"
      ? "mix(uTint, uTint2, smoothstep(0.42, 0.5, abs(fract(vBind.y * uScale) - 0.5) * 2.0))"
      : pattern?.kind === "plaid"
        ? "mix(uTint, uTint2, clamp(0.55 * step(0.6, fract(vBind.y * uScale)) + 0.55 * step(0.6, fract((vBind.x + vBind.z) * uScale)) + 0.3 * step(0.92, fract(vBind.y * uScale * 3.0)), 0.0, 0.9))"
        : "uTint";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBind;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uTint;\nuniform vec3 uTint2;\nuniform float uScale;\nuniform float uMean;\nvarying vec3 vBind;")
      .replace(
        "#include <map_fragment>",
        mode === "recolor"
          ? `#include <map_fragment>\n{ float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = ${colour} * clamp(l / uMean, 0.4, 1.7); }`
          : "#include <map_fragment>\ndiffuseColor.rgb *= uTint;",
      );
  };
  m.customProgramCacheKey = () => `human-${mode}-${mode === "recolor" ? (pattern?.kind ?? "plain") : ""}`;
  m.userData.perPerson = true;
  return m;
}

/**
 * The capsule moves the body, so a clip must not. Some Mixamo clips travel even when downloaded
 * "In Place" (our Run goes 3.5 m forward per loop, Start Walking 1.8 m), and three.js plays that
 * as a slide forward and a snap back each loop: the player "teleports" as they run. Take the
 * travel out of the hips: the two ground axes keep their sway, minus the straight-line drift
 * from the first frame to the last; the height axis is left alone.
 */
const steadied = new WeakSet<THREE.AnimationClip>();
/** How fast each clip travelled before it was steadied, in m/s (Mixamo hips are in cm): the speed to play it at. */
const clipSpeed = new Map<string, number>();
/**
 * Clips that keep their travel: sitting down backs 0.5 m onto the seat and standing up steps
 * 0.5 m off it. The caller places the body (see seatStep) instead of the capsule carrying it.
 */
const KEEP_TRAVEL = new Set(["SitDown", "StandUp"]);
const travel = new Map<string, number>();
/**
 * How far in front of a seat the hips are where sitting down starts and standing up ends, in
 * metres: where a person stands before they sit, and where the capsule goes when they get up.
 */
export const seatStep = (name: "SitDown" | "StandUp") => travel.get(name) ?? 0;
function hipsGround(clip: THREE.AnimationClip, frame: "first" | "last") {
  const track = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
  if (!track) return null;
  const i = frame === "first" ? 0 : track.times.length - 1;
  return { track, v: [track.values[i * 3], track.values[i * 3 + 1], track.values[i * 3 + 2]] };
}
/** Line the seated clips up on Sit: sitting down ends where Sit sits, standing up starts there. */
function alignSeated(animations: THREE.AnimationClip[]) {
  const sit = animations.find((a) => a.name === "Sit");
  const ref = sit && hipsGround(sit, "first");
  if (!ref) return;
  const up = ref.v.map(Math.abs).indexOf(Math.max(...ref.v.map(Math.abs)));
  for (const [name, frame] of [["SitDown", "last"], ["StandUp", "first"]] as const) {
    const clip = animations.find((a) => a.name === name);
    const at = clip && !travel.has(name) && hipsGround(clip, frame);
    if (!at) continue;
    const { values } = at.track;
    for (let a = 0; a < 3; a++) {
      if (a === up) continue;
      const shift = ref.v[a] - at.v[a];
      for (let i = a; i < values.length; i += 3) values[i] += shift;
    }
    const other = hipsGround(clip, frame === "last" ? "first" : "last")!;
    const ground = [0, 1, 2].filter((a) => a !== up);
    travel.set(name, Math.hypot(...ground.map((a) => other.v[a] - ref.v[a])) / 100);
  }
}

function inPlace(clip: THREE.AnimationClip) {
  if (steadied.has(clip)) return;
  steadied.add(clip);
  if (KEEP_TRAVEL.has(clip.name)) return;
  const track = clip.tracks.find((t) => /Hips\.position$/.test(t.name));
  if (!track) return;
  const v = track.values;
  const t = track.times;
  const n = t.length;
  if (n < 2) return;
  // The height axis is the one far from zero on the first frame (the hips stand ~0.9 m up); the
  // ground axes start near zero. (Mean values would pick the forward axis of a clip that travels.)
  const first = [0, 1, 2].map((a) => Math.abs(v[a]));
  const up = first.indexOf(Math.max(...first));
  const span = t[n - 1] - t[0] || 1;
  const ground = [0, 1, 2].filter((a) => a !== up);
  const travel = Math.hypot(...ground.map((a) => v[(n - 1) * 3 + a] - v[a])) / 100;
  if (travel > 0.3) clipSpeed.set(clip.name, travel / span);
  for (const a of [0, 1, 2]) {
    if (a === up) continue;
    const first = v[a];
    const drift = v[(n - 1) * 3 + a] - first;
    for (let i = 0; i < n; i++) v[i * 3 + a] -= drift * ((t[i] - t[0]) / span);
    // A clip that ends somewhere else (a step-off) would still lean the body off the capsule:
    // for those, pin the ground axes to where the clip starts.
    if (Math.abs(drift) > 30) for (let i = 0; i < n; i++) v[i * 3 + a] = first;
  }
}

/**
 * Fallback poses for sitting and driving, used only when anims.glb lacks the Mixamo clip (it has
 * both since the clips were downloaded), built at load on each body's own skeleton.
 * Start from the idle clip's first frame (relaxed arms, natural hands), then aim chosen bones:
 * each entry turns a bone so the segment to its child points along a direction in the body's
 * frame (+y up, +z the way they face, +x their left). The body is then lowered so the feet stay
 * on the ground, written into the hips track, so the pose carries its own height and fades in
 * and out like any clip. Replace with real clips (blender/people.py names them Sit / Drive) when
 * they're downloaded: a real clip of the same name wins.
 */
type Aim = [bone: string, child: string, dir: [number, number, number]];
const LEGS_SEATED = (thigh: [number, number, number], shin: [number, number, number], foot: [number, number, number]): Aim[] => [
  ["LeftUpLeg", "LeftLeg", [thigh[0], thigh[1], thigh[2]]],
  ["RightUpLeg", "RightLeg", [-thigh[0], thigh[1], thigh[2]]],
  ["LeftLeg", "LeftFoot", [shin[0], shin[1], shin[2]]],
  ["RightLeg", "RightFoot", [-shin[0], shin[1], shin[2]]],
  ["LeftFoot", "LeftToeBase", foot],
  ["RightFoot", "RightToeBase", foot],
];
const POSES: Record<string, { aims: Aim[]; feet: "ground" | number }> = {
  // On a bench: thighs level, shins down, hands resting on the thighs, leaning back a touch.
  Sit: {
    aims: [
      ["Spine", "Spine1", [0, 1, -0.1]],
      ...LEGS_SEATED([0.13, -0.06, 1], [0.04, -1, 0.1], [0, -0.3, 1]),
      ["LeftArm", "LeftForeArm", [0.3, -1, 0.35]],
      ["RightArm", "RightForeArm", [-0.3, -1, 0.35]],
      ["LeftForeArm", "LeftHand", [0.02, -0.35, 1]],
      ["RightForeArm", "RightHand", [-0.02, -0.35, 1]],
    ],
    feet: "ground",
  },
  // Behind a wheel: reclined, legs out to the pedals, both hands up on the rim in front.
  Drive: {
    aims: [
      ["Spine", "Spine1", [0, 1, -0.28]],
      ["Spine1", "Spine2", [0, 1, -0.1]],
      ...LEGS_SEATED([0.12, 0.08, 1], [0.03, -0.7, 0.72], [0, 0.15, 1]),
      ["LeftArm", "LeftForeArm", [0.22, -0.75, 0.6]],
      ["RightArm", "RightForeArm", [-0.22, -0.75, 0.6]],
      ["LeftForeArm", "LeftHand", [-0.3, 0.12, 1]],
      ["RightForeArm", "RightHand", [0.3, 0.12, 1]],
    ],
    // Sat in a car seat: the hips go down this far below where they stand (metres).
    feet: 0.5,
  },
};

function buildPose(body: THREE.Object3D, idle: THREE.AnimationClip | undefined, name: string): THREE.AnimationClip | null {
  const spec = POSES[name];
  const bones: THREE.Bone[] = [];
  body.traverse((o) => void ((o as THREE.Bone).isBone && bones.push(o as THREE.Bone)));
  const by = new Map(bones.map((b) => [b.name, b]));
  const hips = by.get("Hips");
  if (!spec || !hips?.parent) return null;
  const saved = bones.map((b) => b.quaternion.clone());
  const savedHips = hips.position.clone();
  const tmp = new THREE.AnimationMixer(body);
  if (idle) {
    tmp.clipAction(idle).play();
    tmp.update(0);
  }
  body.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const posOf = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(toBody);
  const lowest = () => Math.min(...["LeftToeBase", "RightToeBase", "LeftFoot", "RightFoot"].map((n) => (by.get(n) ? posOf(by.get(n)!).y : Infinity)));
  const footBefore = lowest();
  const hipsBefore = posOf(hips);
  const bodyQ = new THREE.Quaternion().setFromRotationMatrix(body.matrixWorld);
  for (const [bn, cn, d] of spec.aims) {
    const b = by.get(bn);
    const c = by.get(cn);
    if (!b || !c || !b.parent) continue;
    const cur = posOf(c).sub(posOf(b)).normalize();
    const want = new THREE.Vector3(...d).normalize();
    // The turn, in the body's frame, then in world, applied on top of the bone's world rotation.
    const turn = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const turnW = bodyQ.clone().multiply(turn).multiply(bodyQ.clone().invert());
    const boneW = b.getWorldQuaternion(new THREE.Quaternion());
    const parentW = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(parentW.invert().multiply(turnW).multiply(boneW));
    b.updateMatrixWorld(true);
  }
  // Lower the body: feet back on the ground, or the hips a set distance down.
  const drop = spec.feet === "ground" ? lowest() - footBefore : spec.feet;
  const hipsWant = hipsBefore.clone();
  hipsWant.y -= drop;
  const hipsLocal = hips.parent.worldToLocal(hipsWant.applyMatrix4(body.matrixWorld));
  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack("Hips.position", [0, 1], [...hipsLocal.toArray(), ...hipsLocal.toArray()]),
  ];
  for (const b of bones) {
    const q = b.quaternion.toArray();
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, [0, 1], [...q, ...q]));
  }
  tmp.stopAllAction();
  tmp.uncacheRoot(body);
  bones.forEach((b, i) => b.quaternion.copy(saved[i]));
  hips.position.copy(savedHips);
  body.updateMatrixWorld(true);
  return new THREE.AnimationClip(name, 1, tracks);
}

const Human = forwardRef<HumanHandle, { id: string; variant?: Variant; scale?: [number, number, number] }>(function Human(
  { id, variant, scale },
  ref,
) {
  const { scene } = useGLTF(url(id));
  const { animations: basics, scene: rest } = useGLTF(ANIMS);
  const { animations: moves } = useGLTF(MOVES);
  const animations = useMemo(() => [...basics, ...moves], [basics, moves]);

  // Each person needs its own skeleton, so clone with SkeletonUtils (a plain clone shares bones).
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const pack = useMemo(() => unpack(scene), [scene]);
  const body = useMemo(() => {
    const c = SkeletonUtils.clone(scene) as THREE.Group;
    shareSkeleton(c);
    // The clips only turn the bones (and move the hips); how far apart the joints are is the clips' own skeleton's.
    c.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name !== "Hips") o.position.copy(rest.getObjectByName(o.name)?.position ?? o.position);
    });
    let hasSuit = false;
    c.traverse((o) => void (/Suit/i.test(o.name) && (hasSuit = true)));
    c.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.name !== "Shadow") {
        // Hair cards come in alpha-blended, which sorts badly against the head; cut them out instead.
        // (Fixing the shared material once is fine: every copy wants the same.)
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mt) => {
          if (mt.transparent) {
            mt.transparent = false;
            mt.alphaTest = 0.5;
            mt.depthWrite = true;
          }
          // The crowd's materials say half metal, and their roughness maps average 0.2: cloth and skin read
          // as patent leather under a shop's lamps. (The player's body is matched to their face: it stays.)
          const pbr = mt as THREE.MeshPhysicalMaterial;
          if (id !== "player" && pbr.isMeshStandardMaterial) {
            pbr.metalness = 0;
            pbr.metalnessMap = pbr.roughnessMap = null;
            pbr.roughness = 0.72;
            pbr.specularColor?.setScalar(1);
          }
        });
        if (!variant || Array.isArray(m.material)) return;
        const means = m.userData.means as number[] | undefined;
        if (means) {
          const parts = PARTS.map((part, i) => {
            if (part === "keep") return new THREE.Vector4(1, 1, 1, -1);
            if (part === "skin") return new THREE.Vector4(...variant.skin, 0);
            const hex = variant[part];
            if (!hex) return new THREE.Vector4(1, 1, 1, -1);
            const { r, g, b } = new THREE.Color(hex);
            return new THREE.Vector4(r, g, b, means[i]);
          });
          m.material = crowdMaterial(m.material, parts);
          return;
        }
        const part = partOf(m.name, hasSuit);
        if (!part) return;
        const base = m.material as THREE.MeshStandardMaterial;
        if (part === "skin") {
          const [r, g, b] = variant.skin;
          if (r !== 1 || g !== 1 || b !== 1) m.material = tinted(base, "multiply", new THREE.Color(r, g, b), 1);
          return;
        }
        const hex = variant[part];
        if (!hex) return;
        m.material = tinted(base, "recolor", new THREE.Color(hex), meanLum(`${id}/${m.name}`, m, base.map), part === "top" ? variant.pattern : undefined);
      }
    });
    return c;
  }, [scene, rest, pack, variant, id]);
  const phone = useRef<THREE.Mesh | null>(null);
  const helmet = useRef<{ group: THREE.Group; mat: THREE.MeshPhysicalMaterial } | null>(null);
  // Fifty bones a person, and nothing in them is drawn unless they hold a phone or wear a helmet: keep the renderer,
  // which looks at every object several times a frame, out of them.
  const hips = useMemo(() => {
    const h = body.getObjectByName("Hips")!;
    h.visible = id === PLAYER; // what you buy goes in your hand (Shops.tsx)
    return h;
  }, [body, id]);
  const carries = () => void (hips.visible = id === PLAYER || !!phone.current?.visible || !!helmet.current?.group.visible);
  // Someone whose pose isn't being worked out keeps the matrices they have, if nobody can see them.
  const doze = useRef({ asleep: false, missed: false });
  useMemo(() => {
    const go = THREE.Object3D.prototype.updateMatrixWorld;
    body.updateMatrixWorld = function (force) {
      const r = doze.current;
      if (r.asleep) return void (r.missed = true);
      go.call(this, force || r.missed);
      r.missed = false;
    };
  }, [body]);
  /** The meshes that have simpler versions, and which one is showing. */
  const lod = useMemo(() => {
    const list: { mesh: THREE.SkinnedMesh; geos: THREE.BufferGeometry[] }[] = [];
    body.traverse((o) => {
      const geos = pack.lods.get((o as THREE.SkinnedMesh).geometry);
      if (geos) list.push({ mesh: o as THREE.SkinnedMesh, geos: [...geos] });
    });
    return { list, now: 0, lag: 0, tick: Math.floor(Math.random() * 8), wake: true };
  }, [body, pack]);

  const joints = useMemo(() => {
    let h: THREE.Object3D | null = null;
    let n: THREE.Object3D | null = null;
    const shins: THREE.Object3D[] = [];
    body.traverse((o) => {
      if (o.name === "LeftLeg" || o.name === "RightLeg") shins.push(o);
      if (o.name === "Head") h = o;
      if (o.name === "Neck") n = o;
    });
    return { head: h as THREE.Object3D | null, neck: n as THREE.Object3D | null, cur: 0, shins, tucked: false };
  }, [body]);

  const riding = useRef<RidePose | null>(null);
  const bones = useMemo(() => {
    const m = new Map<string, THREE.Object3D>();
    body.traverse((o) => void ((o as THREE.Bone).isBone && m.set(o.name, o)));
    return m;
  }, [body]);

  /** Sit the body on the bike. The bike's own frame says which way is up and forward, so it leans with it. */
  function sitOn(p: RidePose) {
    const b = (n: string) => bones.get(n)!;
    if (!b("Hips")?.parent) return;
    p.hips.node.updateWorldMatrix(true, false);
    body.updateWorldMatrix(true, true);
    const frame = p.hips.node.matrixWorld;
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(frame);
    // The same, keeping its length in metres (transformDirection gives a unit vector).
    const step = (x: number, y: number, z: number) => dir(x, y, z).multiplyScalar(Math.hypot(x, y, z));
    const at = (t: RidePose["hands"][number]) => {
      t.node.updateWorldMatrix(true, false);
      return t.at.clone().applyMatrix4(t.node.matrixWorld);
    };
    const hips = b("Hips");
    hips.position.copy(hips.parent!.worldToLocal(at(p.hips)));
    hips.updateWorldMatrix(false, true);
    const s = p.stoop;
    for (const [bone, child, k] of [["Hips", "Spine", 0.5], ["Spine", "Spine1", 1], ["Spine1", "Spine2", 1.15], ["Spine2", "Neck", 1.2]] as const)
      if (b(bone) && b(child)) aimW(b(bone), b(child), dir(0, Math.cos(s * k), Math.sin(s * k)));
    if (b("Neck") && b("Head")) aimW(b("Neck"), b("Head"), dir(0, 1, 0.3));
    if (b("Head") && b("HeadTop_End")) aimW(b("Head"), b("HeadTop_End"), dir(0, 1, 0.02));
    for (const [i, side] of (["Left", "Right"] as const).entries()) {
      const sg = i ? -1 : 1;
      const hand = at(p.hands[i]);
      // The wrist stops short of the grip; the palm covers the rest.
      hand.add(step(-0.01 * sg, 0.035, -0.075));
      reach(b(`${side}Arm`), b(`${side}ForeArm`), b(`${side}Hand`), hand, dir(sg * 0.75, -0.6, -0.35));
      const mid = b(`${side}HandMiddle1`);
      if (mid) aimW(b(`${side}Hand`), mid, dir(-0.12 * sg, -0.32, 1));
      const foot = at(p.feet[i]).add(step(0, 0.095, -0.1));
      reach(b(`${side}UpLeg`), b(`${side}Leg`), b(`${side}Foot`), foot, dir(sg * 0.22, 0.45, 1));
      const toe = b(`${side}ToeBase`);
      if (toe) aimW(b(`${side}Foot`), toe, dir(sg * 0.12, -0.42, 1));
    }
  }

  // The skeleton (its bones live in a texture) and any variant materials belong to this person
  // alone: free them with it.
  useEffect(
    () => () => {
      body.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isSkinnedMesh) return;
        m.skeleton.dispose();
        if (!Array.isArray(m.material) && m.material.userData.perPerson) m.material.dispose();
      });
    },
    [body, variant],
  );

  const rig = useMemo(() => {
    animations.forEach(inPlace);
    alignSeated(animations);
    const mixer = new THREE.AnimationMixer(body);
    const clip = (name: string) => {
      const c = animations.find((a) => a.name === name) ?? animations.find((a) => a.name.toLowerCase().includes(name.toLowerCase()));
      if (!c) return null;
      // Walk and run are downloaded "In Place", so the capsule, not the clip, moves the body.
      const a = mixer.clipAction(c);
      a.play();
      a.setEffectiveWeight(0);
      return a;
    };
    const idle = clip("Idle");
    const walk = clip("Walk");
    const run = clip("Run");
    // Start walking steps off from a standstill. Played once, then the walk loop takes over.
    const startSrc = animations.find((a) => a.name === "StartWalk");
    let start: THREE.AnimationAction | null = null;
    if (startSrc) {
      start = mixer.clipAction(startSrc);
      start.setLoop(THREE.LoopOnce, 1);
      start.clampWhenFinished = true;
      start.setEffectiveWeight(0);
    }
    idle?.setEffectiveWeight(1);
    // A faster clip for a sprint, when the build has one; otherwise the run plays faster.
    const sprintSrc = animations.find((a) => a.name === "Sprint");
    const sprint = sprintSrc ? mixer.clipAction(sprintSrc) : null;
    if (sprint) {
      sprint.play();
      sprint.setEffectiveWeight(0);
    }
    const byName = new Map(animations.map((a) => [a.name, a]));
    const idleSrc = animations.find((a) => a.name === "Idle");
    for (const name of Object.keys(POSES)) {
      if (byName.has(name)) continue;
      const c = buildPose(body, idleSrc, name);
      if (c) byName.set(name, c);
    }
    // The player jumps; the crowd never does.
    const jump = id === PLAYER && idleSrc ? mixer.clipAction(jumpClip(idleSrc, body)) : null;
    if (jump) {
      jump.play();
      jump.paused = true; // scrubbed by phase, not by time
      jump.setEffectiveWeight(0);
    }
    const over = { action: null as THREE.AnimationAction | null, w: 0, target: 0, fade: 0.25, hold: false, loop: false, then: undefined as PlayOpts["then"] };
    return { mixer, idle, walk, run, sprint, start, jump, air: { phase: null as number | null, w: 0 }, byName, over, still: 1, startW: 0, w: { idle: 1, walk: 0, run: 0, sprint: 0 } };
  }, [body, animations, id]);

  // Strict mode (`npm run dev`) runs this cleanup once right after mount and keeps the memoised rig, so
  // the locomotion clips have to start here too, or everyone stands in a T-pose.
  useEffect(() => {
    for (const a of [rig.idle, rig.walk, rig.run, rig.sprint, rig.jump]) a?.play();
    if (rig.jump) rig.jump.paused = true;
    return () => void rig.mixer.stopAllAction();
  }, [rig]);
  // The player's body, for playtests that check it stays on its capsule.
  useEffect(() => {
    if (id === PLAYER && typeof window !== "undefined") Object.assign(window, { __playerBody: body, __playerRig: rig });
  }, [id, body, rig]);

  // All of the player's hair, once everything else is in.
  useEffect(() => {
    if (id !== PLAYER) return;
    let off = false;
    const fetchHair = () =>
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(FULL_HAIR).then((g) => {
        let hair: THREE.SkinnedMesh | null = null;
        g.scene.traverse((o) => void ((o as THREE.SkinnedMesh).isSkinnedMesh && (hair = o as THREE.SkinnedMesh)));
        const at = lod.list.find((l) => l.mesh.name === "Player_Hair");
        if (off || !hair || !at) return;
        at.geos[0] = (hair as THREE.SkinnedMesh).geometry;
        if (lod.now === 0) at.mesh.geometry = at.geos[0];
      }).catch(() => {}); // they have hair either way
    if (useGame.getState().stage > LAST) void fetchHair();
    const stop = useGame.subscribe((s, was) => s.stage > LAST && was.stage <= LAST && void fetchHair());
    return () => {
      off = true;
      stop();
    };
  }, [id, lod]);

  function play(name: string, opts: PlayOpts = {}) {
    lod.wake = true;
    const src = rig.byName.get(name);
    if (!src) return 0;
    const o = rig.over;
    const a = rig.mixer.clipAction(src);
    if (o.action && o.action !== a) o.action.stop();
    a.reset();
    a.setLoop(opts.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !opts.loop;
    a.timeScale = opts.speed ?? 1;
    a.play();
    // Coming from another override (down -> get up) cuts straight across; from walking it fades.
    const fromOver = o.action != null && o.w > 0.5;
    Object.assign(o, { action: a, target: 1, fade: opts.fade ?? 0.25, hold: !!opts.hold || !!opts.then, loop: !!opts.loop, then: opts.then });
    if (fromOver) o.w = 1;
    return src.duration / (opts.speed ?? 1);
  }

  useImperativeHandle(
    ref,
    () => ({
      update(frame, speed, look = 0) {
        // Further off they get simpler; out of sight, or too far to tell, their pose is worked out less often.
        const at = (body.parent ?? body).matrixWorld.elements;
        const d = Math.hypot(at[12] - camera.position.x, at[13] + 1 - camera.position.y, at[14] - camera.position.z);
        const l = lodFor(d, lod.now);
        if (l !== lod.now) {
          lod.now = l;
          for (const { mesh, geos } of lod.list) mesh.geometry = geos[Math.min(l, geos.length - 1)];
        }
        lod.lag += frame;
        if (id !== PLAYER && !lod.wake) {
          const seen = inView(camera, gl.info.render.frame, at[12], at[13], at[14]);
          const every = seen ? (d < 25 ? 1 : d < 50 ? 2 : 3) : d < 25 ? 3 : 8;
          const skip = ++lod.tick % every !== 0;
          doze.current.asleep = skip && !seen && d > 25;
          if (skip) return;
        }
        doze.current.asleep = false;
        lod.wake = false;
        const dt = Math.min(lod.lag, 0.25);
        lod.lag = 0;
        // Target weights: idle below a stroll, walk up to ~2 m/s, then the run (a jog at 3.4, a sprint at 6.8).
        const moving = THREE.MathUtils.smoothstep(speed, 0.15, 0.9);
        const running = THREE.MathUtils.smoothstep(speed, 2.0, 3.0);
        const sprinting = rig.sprint ? THREE.MathUtils.smoothstep(speed, 4.8, 6.2) : 0;
        const target = {
          idle: 1 - moving,
          walk: moving * (1 - running),
          run: moving * running * (1 - sprinting),
          sprint: moving * running * sprinting,
        };
        const k = Math.min(1, dt * 8);
        // Stepping off after standing a while: lead with the start-walking clip for its first steps.
        if (speed < 0.15) rig.still += dt;
        else if (rig.still > 0.5 && running < 0.5 && rig.start) {
          rig.start.reset().play();
          rig.start.time = 0.25;
          rig.start.timeScale = 1.5;
          rig.startW = 1;
          rig.still = 0;
        } else rig.still = 0;
        if (rig.start) {
          rig.startW = rig.start.isRunning() && rig.start.time < 1.6 && speed > 0.15 ? rig.startW : Math.max(0, rig.startW - dt * 4);
          rig.start.setEffectiveWeight(rig.startW);
        }
        // An override clip (wave, talk, fall, get up, get in a car) fades in over the locomotion.
        const o = rig.over;
        if (o.action && !o.loop && o.then && !o.action.isRunning()) {
          const next = o.then;
          o.then = undefined;
          play(next.name, { loop: next.loop, hold: next.hold, fade: 0.01 });
        }
        if (o.action && !o.loop && !o.hold && !o.action.isRunning()) o.target = 0;
        o.w += Math.sign(o.target - o.w) * Math.min(Math.abs(o.target - o.w), dt / Math.max(0.01, o.fade));
        if (o.action) {
          o.action.setEffectiveWeight(o.w);
          if (o.w <= 0 && o.target === 0) {
            o.action.stop();
            o.action = null;
          }
        }
        const { air, jump } = rig;
        if (jump) {
          air.w = THREE.MathUtils.damp(air.w, air.phase === null ? 0 : 1, air.phase === null ? 19 : 30, dt);
          if (air.phase !== null) jump.time = Math.min(air.phase, 0.999);
          jump.setEffectiveWeight(air.w * (1 - o.w));
        }
        const base = (1 - o.w) * (1 - air.w);
        const rest = (1 - rig.startW) * base;
        if (rig.start) rig.start.setEffectiveWeight(rig.startW * base);
        for (const n of ["idle", "walk", "run", "sprint"] as const) {
          rig.w[n] += (target[n] - rig.w[n]) * k;
          rig[n]?.setEffectiveWeight(rig.w[n] * rest);
        }
        if (rig.walk) rig.walk.timeScale = THREE.MathUtils.clamp(speed / WALK_CLIP_SPEED, 0.6, 2.2);
        if (rig.run) rig.run.timeScale = THREE.MathUtils.clamp(speed / (clipSpeed.get("Run") ?? RUN_CLIP_SPEED), 0.7, 2.6);
        if (rig.sprint) rig.sprint.timeScale = THREE.MathUtils.clamp(speed / (clipSpeed.get("Sprint") ?? SPRINT_CLIP_SPEED), 0.7, 1.6);
        rig.mixer.update(dt);
        if (joints.tucked) joints.shins.forEach((b) => b.scale.setScalar(0.001));
        // Turn the head toward whoever they are looking at, on top of the clip, split over neck and head.
        joints.cur += (THREE.MathUtils.clamp(look, -1.1, 1.1) - joints.cur) * Math.min(1, dt * 5);
        if (Math.abs(joints.cur) > 0.001) {
          joints.neck?.rotateY(joints.cur * 0.4);
          joints.head?.rotateY(joints.cur * 0.6);
        }
        if (riding.current) sitOn(riding.current);
      },
      play,
      jump: (phase) => void (rig.air.phase = phase),
      release(fade = 0.3) {
        lod.wake = true;
        rig.over.target = 0;
        rig.over.fade = fade;
        rig.over.then = undefined;
      },
      tuckShins(on) {
        joints.tucked = on;
        if (!on) joints.shins.forEach((b) => b.scale.setScalar(1));
      },
      has: (name) => rig.byName.has(name),
      phone(on) {
        if (on && !phone.current) {
          const hand = body.getObjectByName("RightHand");
          if (!hand) return;
          phone.current = new THREE.Mesh(phoneGeometry, phoneMaterial);
          phone.current.position.set(1.5, 8.5, 3.2);
          phone.current.rotation.set(0, 0, 0.25);
          hand.add(phone.current);
        }
        if (phone.current) phone.current.visible = on;
        carries();
      },
      ride: (pose) => void (riding.current = pose),
      helmet(color) {
        if (color && !helmet.current) {
          const head = bones.get("Head");
          if (!head) return;
          const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide });
          const group = new THREE.Group();
          group.add(new THREE.Mesh(helmetShell, mat), new THREE.Mesh(helmetTop, mat), new THREE.Mesh(chin, mat), new THREE.Mesh(visor, visorMat));
          group.children.forEach((m) => (m.castShadow = true));
          group.position.set(0, 8.5, 2.2);
          head.add(group);
          helmet.current = { group, mat };
        }
        if (helmet.current) {
          helmet.current.group.visible = !!color;
          if (color) helmet.current.mat.color.set(color);
        }
        carries();
      },
    }),
    [rig, joints, body, bones, lod, camera, gl], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (variant || scale) {
    const s = scale ?? [variant!.width * variant!.height, variant!.height, variant!.width * variant!.height];
    return (
      <group scale={s}>
        <primitive object={body} />
      </group>
    );
  }
  return <primitive object={body} />;
});

export default Human;

export function preloadHumans() {
  if (!HUMANS.length) return;
  // The player's body and the clips first; the crowd's bodies stream in as they appear.
  useGLTF.preload(ANIMS);
  useGLTF.preload(MOVES);
  useGLTF.preload(url(PLAYER));
}

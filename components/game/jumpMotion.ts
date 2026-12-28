import * as THREE from "three";

/**
 * The player's jump, posed in code so it follows the capsule's real rise and fall: Human.tsx scrubs it by phase.
 * (anims.glb also has a captured "Jump", which nothing plays: it carries its own height and timing.)
 */

type LegTarget = readonly [forward: number, lift: number, toeDown: number];
type JumpPose = readonly [
  phase: number, hipDrop: number, lean: number, chestPitch: number, chestTurn: number, armDrive: number, elbowBend: number,
  lead: LegTarget, trail: LegTarget,
];

// The capsule supplies height. These poses only change the body relative to it.
const JUMP: readonly JumpPose[] = [
  [0, -0.13, 14, 14, -5, -32, 35, [0.16, 0, 3], [-0.16, 0, 8]],
  [0.10, -0.02, 9, -12, 3, 86, 39, [0.17, 0.11, 10], [-0.24, 0.08, 31]],
  [0.31, 0.005, 8, -5, 9, 58, 67, [0.34, 0.37, -12], [-0.21, 0.33, 31]],
  [0.54, 0.005, 7, 9, 3, 19, 71, [0.27, 0.31, -9], [-0.14, 0.30, 20]],
  [0.78, -0.01, 8, 3, -6, 49, 33, [0.17, 0.07, -3], [-0.12, 0.11, 7]],
  [0.92, -0.15, 16, 19, -4, 34, 54, [0.18, 0.015, 0], [-0.12, 0.018, 2]],
  [1, -0.02, 2, 0, 0, 2, 17, [0.08, 0.015, 0], [-0.04, 0.015, 0]],
];

const SIDES = ["Left", "Right"] as const;
const X = new THREE.Vector3(1, 0, 0);
const eulerPitch = (degrees: number) => new THREE.Quaternion().setFromAxisAngle(X, THREE.MathUtils.degToRad(degrees));

function worldRotation(bone: THREE.Object3D, rotation: THREE.Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(rotation));
}

function rotateBone(bone: THREE.Object3D, pitch: number, yaw = 0, roll = 0) {
  const rad = THREE.MathUtils.degToRad;
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(pitch), rad(yaw), rad(roll), "YXZ"));
  worldRotation(bone, rotation.multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
}

/** Set the swing plane while preserving the captured shoulder and wrist roll. */
function aimArm(model: THREE.Object3D, side: (typeof SIDES)[number], drive: number, bend = 78) {
  const shoulder = model.getObjectByName(`${side}Arm`)!;
  const elbow = model.getObjectByName(`${side}ForeArm`)!;
  const hand = model.getObjectByName(`${side}Hand`)!;
  const direction = new THREE.Vector3();
  const origin = new THREE.Vector3();
  function aim(joint: THREE.Object3D, next: THREE.Object3D, degrees: number) {
    next.getWorldPosition(direction).sub(joint.getWorldPosition(origin));
    const current = THREE.MathUtils.radToDeg(Math.atan2(direction.z, -direction.y));
    rotateBone(joint, current - degrees);
  }
  aim(shoulder, elbow, drive);
  aim(elbow, hand, drive + bend);
}

function legRig(model: THREE.Object3D, side: (typeof SIDES)[number]) {
  const thigh = model.getObjectByName(`${side}UpLeg`)!;
  const shin = model.getObjectByName(`${side}Leg`)!;
  const foot = model.getObjectByName(`${side}Foot`)!;
  const a = thigh.getWorldPosition(new THREE.Vector3());
  const b = shin.getWorldPosition(new THREE.Vector3());
  const c = foot.getWorldPosition(new THREE.Vector3());
  const direction = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.z - from.z, from.y - to.y);
  return {
    thigh, shin, foot, restHeight: c.y,
    upper: a.distanceTo(b), lower: b.distanceTo(c),
    thighDirection: direction(a, b), shinDirection: direction(b, c),
    thighRest: thigh.getWorldQuaternion(new THREE.Quaternion()),
    shinRest: shin.getWorldQuaternion(new THREE.Quaternion()),
    footRest: foot.getWorldQuaternion(new THREE.Quaternion()),
  };
}

/** Aim the stance foot at the authored contact point and keep the knee bent forward. */
function placeLeg(leg: ReturnType<typeof legRig>, [forward, lift, toeDown]: LegTarget) {
  const hip = leg.thigh.getWorldPosition(new THREE.Vector3());
  const y = hip.y - leg.restHeight - lift;
  const z = forward - hip.z;
  const direction = Math.atan2(z, y);
  const length = THREE.MathUtils.clamp(Math.hypot(y, z), 0.15, leg.upper + leg.lower - 0.008);
  const bend = Math.acos(
    THREE.MathUtils.clamp((leg.upper ** 2 + length ** 2 - leg.lower ** 2) / (2 * leg.upper * length), -1, 1),
  );
  const thigh = direction + bend;
  const shin = Math.atan2(length * Math.sin(direction) - leg.upper * Math.sin(thigh),
    length * Math.cos(direction) - leg.upper * Math.cos(thigh));
  const aim = (rest: THREE.Quaternion, from: number, to: number) =>
    new THREE.Quaternion().setFromAxisAngle(X, from - to).multiply(rest);
  worldRotation(leg.thigh, aim(leg.thighRest, leg.thighDirection, thigh));
  worldRotation(leg.shin, aim(leg.shinRest, leg.shinDirection, shin));
  worldRotation(leg.foot, eulerPitch(toeDown).multiply(leg.footRest));
}

function motionRig(body: THREE.Object3D, base: THREE.AnimationClip) {
  const model = body.clone();
  model.updateWorldMatrix(false, true);
  const hips = model.getObjectByName("Hips")!;
  const hipRest = hips.getWorldPosition(new THREE.Vector3());
  const hipRotation = hips.getWorldQuaternion(new THREE.Quaternion());
  const legs = SIDES.map((side) => legRig(model, side));
  const samples = base.tracks.map((track) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const bone = model.getObjectByName(nodeName)!;
    return {
      interpolant: track.InterpolantFactoryMethodLinear(),
      value: propertyName === "quaternion" ? bone.quaternion : bone.position,
    };
  });
  return {
    model, hips, legs,
    pose(time: number, drop: number, lean: number, hipTurn = 0, hipRoll = 0, sway = 0) {
      for (const { interpolant, value } of samples) value.fromArray(interpolant.evaluate(time));
      const position = hipRest.clone();
      position.y += drop;
      position.x += sway;
      hips.position.copy(hips.parent!.worldToLocal(position));
      worldRotation(hips, eulerPitch(lean).multiply(hipRotation));
      rotateBone(hips, 0, hipTurn, hipRoll);
    },
  };
}

/** Only the tracks whose bone this body has. */
const usable = (clip: THREE.AnimationClip, body: THREE.Object3D) =>
  new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    return (propertyName === "quaternion" || propertyName === "position") && body.getObjectByName(nodeName);
  }));

/** The chest counter-rotates against the pelvis; the clavicles carry each arm forward or back. */
function upperBody(model: THREE.Object3D, bend: number, twist: number, roll: number, headPitch: number) {
  rotateBone(model.getObjectByName("Spine")!, bend * 0.45, twist * 0.42, roll * 0.55);
  rotateBone(model.getObjectByName("Spine2")!, bend * 0.55, twist * 0.58, roll * 0.45);
  for (const side of SIDES) {
    const sign = side === "Left" ? 1 : -1;
    rotateBone(model.getObjectByName(`${side}Shoulder`)!, sign * twist * 0.24, twist * 0.24, sign * roll * 0.35);
  }
  rotateBone(model.getObjectByName("Head")!, headPitch, -0.37 * twist, -0.45 * roll);
}

function sampleTracks(model: THREE.Object3D, base: THREE.AnimationClip, name: string, times: number[], frame: (i: number) => void) {
  const joints = base.tracks.map((track) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    return { track, bone: model.getObjectByName(nodeName)!, rotation: propertyName === "quaternion", values: [] as number[] };
  });
  for (let i = 0; i < times.length; i++) {
    frame(i);
    for (const { bone, rotation, values } of joints) {
      (rotation ? bone.quaternion : bone.position).toArray(values, values.length);
    }
  }
  const tracks = joints.map(({ track, rotation, values }) => rotation
    ? new THREE.QuaternionKeyframeTrack(track.name, times, values)
    : new THREE.VectorKeyframeTrack(track.name, times, values));
  return new THREE.AnimationClip(name, times[times.length - 1], tracks);
}

/** Landing starts here on the clip's 0..1 timeline; before it, phase follows the vertical speed. */
export const LANDING = 0.81;

export function jumpClip(source: THREE.AnimationClip, body: THREE.Object3D) {
  const idle = usable(source, body);
  const rig = motionRig(body, idle);
  return sampleTracks(rig.model, idle, "Jump", JUMP.map(([phase]) => phase), (index) => {
    const [, drop, lean, chestPitch, chestTurn, armDrive, elbowBend, lead, trail] = JUMP[index];
    rig.pose(0.15, drop, lean, -chestTurn * 0.55);
    upperBody(rig.model, chestPitch, chestTurn, chestTurn * 0.25, -(lean + chestPitch) * 0.6);
    aimArm(rig.model, "Left", armDrive, elbowBend);
    aimArm(rig.model, "Right", armDrive * 0.86 - 7, elbowBend + 8);
    placeLeg(rig.legs[0], lead);
    placeLeg(rig.legs[1], trail);
  });
}

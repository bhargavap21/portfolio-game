import * as THREE from "three";

export const WALK_SPEED = 3.1;
export const RUN_SPEED = 7.2;
const WALK_CLIP_SPEED = 1.45;
// One left-right sprint cycle covers about 3.7 metres.
const SPRINT_STRIDE = 3.7;

/** Preserve each skinned model's bone lengths and remove travel from the animation root. */
export function inPlaceClip(clip: THREE.AnimationClip, source: THREE.Object3D, target: THREE.Object3D) {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    const original = source.getObjectByName(nodeName);
    const bone = target.getObjectByName(nodeName);
    if (!original || !bone) continue;
    if (propertyName === "quaternion") {
      const rotation = track.clone();
      const basis = bone.quaternion.clone().multiply(original.quaternion.clone().invert());
      const sample = new THREE.Quaternion();
      for (let i = 0; i < rotation.values.length; i += 4) {
        sample.fromArray(rotation.values, i).premultiply(basis).normalize().toArray(rotation.values, i);
      }
      tracks.push(rotation);
    }
    if (nodeName === "Hips" && propertyName === "position") {
      const position = track.clone();
      source.updateMatrixWorld(true);
      // The Mixamo armature is rotated and scaled. Find vertical in the hips' parent space.
      const up = new THREE.Vector3(0, 1, 0).transformDirection(original.parent!.matrixWorld.clone().invert());
      const first = new THREE.Vector3().fromArray(position.values);
      const last = new THREE.Vector3().fromArray(position.values, position.values.length - 3);
      const drift = last.sub(first);
      const sample = new THREE.Vector3();
      const offset = new THREE.Vector3();
      const times = position.times;
      const duration = times[times.length - 1] - times[0];
      for (let i = 0; i < times.length; i++) {
        const progress = duration > 0 ? (times[i] - times[0]) / duration : 0;
        sample.fromArray(position.values, i * 3).sub(first).addScaledVector(drift, -progress);
        // Retain the pose's initial crouch and subtle cyclic sway, anchored to this body's bind pose.
        offset.copy(first).sub(original.position);
        sample.addScaledVector(up, offset.dot(up)).add(bone.position).toArray(position.values, i * 3);
      }
      tracks.push(position);
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

export function gait(speed: number, sprinting: boolean) {
  return {
    moving: THREE.MathUtils.smoothstep(speed, 0.12, 0.75),
    sprint: sprinting ? THREE.MathUtils.smoothstep(speed, WALK_SPEED * 0.7, WALK_SPEED * 1.5) : 0,
  };
}

export function advanceStride(phase: number, distance: number, sprint: number, walkDuration: number) {
  const strideLength = THREE.MathUtils.lerp(WALK_CLIP_SPEED * walkDuration, SPRINT_STRIDE, sprint);
  return (phase + distance / strideLength) % 1;
}

export function dampAngle(current: number, target: number, rate: number, maxSpeed: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  const step = delta * (1 - Math.exp(-rate * dt));
  return current + THREE.MathUtils.clamp(step, -maxSpeed * dt, maxSpeed * dt);
}

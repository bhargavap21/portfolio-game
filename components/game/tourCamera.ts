import * as THREE from "three";
import { world } from "@/lib/content";
import { tourStops } from "@/lib/tour";

/** Per building shape: how high the camera looks, how high it stands, how far back. */
const VIEW: Record<string, [look: number, y: number, back: number]> = {
  tower: [19, 4, 29],
  hq: [12, 5, 29],
  construction: [9, 7, 29],
  campus: [10, 6, 29],
  exchange: [8, 6, 28],
  lab: [6, 8, 27],
  showroom: [5, 6, 27],
  hall: [6, 6, 27],
  home: [3, 7, 24],
};

let stop = -1;
let t = 0;
const look = new THREE.Vector3();
const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Back to the walking camera's lens. Cheap to call every frame: does nothing unless a tour just ended. */
export function leaveTour(camera: THREE.PerspectiveCamera) {
  if (stop < 0) return;
  stop = -1;
  camera.clearViewOffset();
  camera.fov = 60;
  camera.updateProjectionMatrix();
}

/** Holds the building of this stop in frame, drifting slowly across its front. Called every frame of the tour. */
export function tourCamera(camera: THREE.PerspectiveCamera, at: number, dt: number, size: { width: number; height: number }) {
  if (at !== stop) {
    stop = at;
    t = 0;
  }
  if (!still) t += dt;
  const { at: [x, z], site } = tourStops[at];
  const kind = world.pois.find((p) => p.id === site)?.kind ?? "home";
  const [ly, y, back] = VIEW[kind] ?? VIEW.hall;
  // Frame the building in the space the card leaves: right of it on a wide screen, above it on a phone.
  const { width: w, height: h } = size;
  const tall = h > w;
  camera.fov = tall ? 82 : 60;
  camera.setViewOffset(w, h, tall ? 0 : -w * 0.19, tall ? h * 0.2 : 0, w, h);
  const a = 0.55 - 0.3 * (1 - Math.exp(-t / 7));
  camera.position.set(x + Math.sin(a) * back, y, z + Math.cos(a) * back);
  look.set(x, ly, z);
  camera.lookAt(look);
}

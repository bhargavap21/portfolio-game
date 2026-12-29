import { CAPE, WATER, groundY, inland, isUrban, zoneOf } from "./layout";
import { atOnce, inSlices } from "@/lib/slices";
import { CHUNK } from "./shared";

/**
 * The lie of the island as a picture for the map: sea, shallows, river and lakes, sand, meadow and hills, with
 * a contour line every six metres and the light from the north-west. Painted once, in the browser, from the same
 * `groundY` the ground itself is built from, so the map can't disagree with the place.
 */

/** Metres covered: the square the picture fills, and the part of it the city map shows. */
export const CHART = { x: -408, z: -408, size: 816 };
export const ISLAND = { x: -27, z: -42, span: 380 };

const STEP = 4; // heights are sampled this far apart, then smoothed between
const PX = 816;

type RGB = [number, number, number];
const SEA: RGB = [19, 33, 40];
const SHALLOW: RGB = [29, 52, 60];
const FRESH: RGB = [35, 60, 68];
const SAND: RGB = [98, 88, 64];
const MEADOW: RGB = [43, 49, 33];
const PARK: RGB = [41, 55, 34];
const HIGH: RGB = [84, 80, 62];
const TOWN: RGB = [38, 37, 32];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v: number) => Math.min(1, Math.max(0, v));

let url: string | null = null;
/** The picture, painted now if it hasn't been. */
export const islandChart = () => (url ??= atOnce(paint()));
let painting: Promise<void> | null = null;
/** Paint it a little at a time, for the minimap: it is wanted soon after you start walking, not at once. */
export const chartReady = () => (painting ??= url ? Promise.resolve() : inSlices(paint()).then((u) => void (url ??= u)));
function* paint(): Generator<void, string> {
  const n = CHART.size / STEP + 1;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++, yield) for (let i = 0; i < n; i++) h[j * n + i] = groundY(CHART.x + i * STEP, CHART.z + j * STEP);
  const c = document.createElement("canvas");
  c.width = c.height = PX;
  const g = c.getContext("2d")!;
  const img = g.createImageData(PX, PX);
  const k = (n - 1) / PX;
  const at = (px: number, pz: number) => {
    const u = Math.min(n - 1.001, Math.max(0, px * k));
    const v = Math.min(n - 1.001, Math.max(0, pz * k));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const [a, b] = [u - i, v - j];
    const o = j * n + i;
    return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + n] * (1 - a) + h[o + n + 1] * a) * b;
  };
  const m = CHART.size / PX;
  for (let pz = 0; pz < PX; pz++, yield) {
    for (let px = 0; px < PX; px++) {
      const x = CHART.x + (px + 0.5) * m;
      const z = CHART.z + (pz + 0.5) * m;
      const y = at(px, pz);
      const cx = Math.round(x / CHUNK);
      const cz = Math.round(z / CHUNK);
      let col: RGB;
      if (y < WATER) {
        // River, pond and lake lie inland; at the river's mouth one runs into the other.
        col = mix(mix(SHALLOW, SEA, clamp((WATER - y) / 5)), FRESH, clamp(inland(x, z) / 16));
      } else {
        const dx = at(px + 1.5, pz) - at(px - 1.5, pz);
        const dz = at(px, pz + 1.5) - at(px, pz - 1.5);
        const base = isUrban(cx, cz) ? TOWN : zoneOf(cx, cz) === "P" ? PARK : MEADOW;
        col = mix(base, HIGH, clamp((y - 3) / 44));
        const beach = z > 150 && Math.hypot(x - CAPE.x, z - CAPE.z) > 66 ? clamp((1.2 - y) * 0.8) * clamp((z - 172) / 8) : 0;
        col = mix(col, SAND, Math.max(beach, clamp((WATER + 1.1 - y) * 1.4) * 0.8));
        // Lit from the north-west; a darker line every six metres up.
        const light = 1 + Math.max(-0.38, Math.min(0.42, (dx + dz) * 0.2));
        const slope = Math.max(0.03, Math.hypot(dx, dz) / 3);
        const line = y > 3 ? clamp(1.1 - Math.abs(((y + 3) % 6) - 3) / slope) * 0.2 : 0;
        const f = light * (1 - line);
        col = [col[0] * f, col[1] * f, col[2] * f];
        if (y < WATER + 0.35) col = mix(col, [140, 134, 112], 0.35); // the waterline
      }
      const o = (pz * PX + px) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

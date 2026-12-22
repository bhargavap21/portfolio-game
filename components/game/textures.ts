import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";

/**
 * Curtain wall: one panel 1.5 m wide by one 3.5 m floor, as colour (mullions, spandrel, a few lit
 * offices behind tinted glass), roughness (glass smooth, frames satin) and emissive (lit offices).
 * Repeat it by metres; the glass reflects the sky through the scene environment.
 */
let curtain: { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null = null;
export function curtainTextures() {
  if (curtain) return curtain;
  const W = 64, H = 150, N = 8; // 8 x 8 panels per tile so lit offices don't repeat every panel
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = W * N;
    c.height = H * N;
    return [c, c.getContext("2d")!] as const;
  };
  const [cm, gm] = mk(), [cr, gr] = mk(), [cg, gg] = mk();
  const r = mulberry32(21);
  gg.fillStyle = "#000";
  gg.fillRect(0, 0, cg.width, cg.height);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = i * W, y = j * H;
      const lit = r() < 0.22;
      const shade = 92 + Math.floor(r() * 30);
      // Glass, tinted, slightly varied per pane
      gm.fillStyle = lit ? "#9a9784" : `rgb(${shade},${shade + 12},${shade + 18})`;
      gm.fillRect(x, y, W, H);
      gr.fillStyle = "#0c0c0c";
      gr.fillRect(x, y, W, H);
      if (lit) {
        gg.fillStyle = r() < 0.5 ? "#ffd9a0" : "#dfe9ff";
        gg.globalAlpha = 0.35 + r() * 0.4;
        gg.fillRect(x + 4, y + 4, W - 8, H - 34);
        gg.globalAlpha = 1;
      }
      // Spandrel band at the slab
      gm.fillStyle = "#3a414a";
      gm.fillRect(x, y + H - 26, W, 26);
      gr.fillStyle = "#666";
      gr.fillRect(x, y + H - 26, W, 26);
      // Mullions and transoms
      gm.fillStyle = "#8a9099";
      gm.fillRect(x, y, 3, H);
      gm.fillRect(x, y + H - 28, W, 3);
      gm.fillRect(x, y, W, 2);
      gr.fillStyle = "#888";
      gr.fillRect(x, y, 3, H);
      gr.fillRect(x, y + H - 28, W, 3);
    }
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  curtain = { map: tex(cm, true), rough: tex(cr, false), glow: tex(cg, true) };
  return curtain;
}

/** Site hoarding: painted plywood sheets, 1.2 m wide, with joints, screw heads and weather streaks. */
let hoarding: THREE.CanvasTexture | null = null;
export function hoardingTexture() {
  if (hoarding) return hoarding;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d")!;
  const r = mulberry32(41);
  const N = 7;
  const w = c.width / N;
  for (let i = 0; i < N; i++) {
    const v = 58 + r() * 14;
    g.fillStyle = `rgb(${v * 0.62},${v * 1.02},${v * 1.2})`;
    g.fillRect(i * w, 0, w, 512);
    // Ply grain showing through the paint, and rain streaks from the top edge.
    for (let k = 0; k < 70; k++) {
      g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "200,215,220"},${0.03 + r() * 0.05})`;
      g.fillRect(i * w + r() * w, r() * 512, 1 + r() * 2, 40 + r() * 260);
    }
    for (let k = 0; k < 6; k++) {
      const x = i * w + r() * w;
      const grd = g.createLinearGradient(0, 0, 0, 120 + r() * 200);
      grd.addColorStop(0, "rgba(20,18,14,0.35)");
      grd.addColorStop(1, "rgba(20,18,14,0)");
      g.fillStyle = grd;
      g.fillRect(x, 0, 3 + r() * 8, 330);
    }
    g.fillStyle = "rgba(0,0,0,0.65)";
    g.fillRect(i * w, 0, 3, 512);
    g.fillStyle = "rgba(20,20,20,0.7)";
    for (const y of [24, 180, 336, 488]) for (const x of [12, w - 10]) g.fillRect(i * w + x, y, 3, 3);
  }
  // Mud splashed up from the ground.
  const mud = g.createLinearGradient(0, 512, 0, 400);
  mud.addColorStop(0, "rgba(70,56,40,0.8)");
  mud.addColorStop(1, "rgba(70,56,40,0)");
  g.fillStyle = mud;
  g.fillRect(0, 400, 1024, 112);
  hoarding = new THREE.CanvasTexture(c);
  hoarding.colorSpace = THREE.SRGBColorSpace;
  hoarding.anisotropy = 8;
  return hoarding;
}

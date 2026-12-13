import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";

let windows: THREE.CanvasTexture | null = null;
let dashes: THREE.CanvasTexture | null = null;

/** Facade with lit and dark windows, drawn once and shared by every building. */
export function windowTexture() {
  if (windows) return windows;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  const r = mulberry32(7);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 8; x++) {
      const lit = r() < 0.35;
      g.fillStyle = lit ? "#ffd89a" : "#2a3140";
      g.fillRect(x * 16 + 3, y * 16 + 3, 10, 10);
    }
  }
  windows = new THREE.CanvasTexture(c);
  windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
  windows.colorSpace = THREE.SRGBColorSpace;
  windows.anisotropy = 4;
  return windows;
}

/** Same layout as the facade, black except lit windows, for an emissive map. */
let glow: THREE.CanvasTexture | null = null;
export function windowGlowTexture() {
  if (glow) return glow;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  const r = mulberry32(7);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 8; x++) {
      if (r() < 0.35) {
        g.fillStyle = "#ffcc77";
        g.fillRect(x * 16 + 3, y * 16 + 3, 10, 10);
      }
    }
  }
  glow = new THREE.CanvasTexture(c);
  glow.wrapS = glow.wrapT = THREE.RepeatWrapping;
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

export function dashTexture() {
  if (dashes) return dashes;
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e8c547";
  g.fillRect(0, 0, 4, 34);
  dashes = new THREE.CanvasTexture(c);
  dashes.wrapS = dashes.wrapT = THREE.RepeatWrapping;
  dashes.colorSpace = THREE.SRGBColorSpace;
  dashes.repeat.set(1, 12);
  return dashes;
}

const surfaces = new Map<string, THREE.CanvasTexture>();

/** Speckled asphalt and paving slabs, drawn once; repeat is set per use. */
export function surfaceTexture(kind: "asphalt" | "paving" | "grass") {
  const hit = surfaces.get(kind);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const r = mulberry32(kind.length * 31);
  const base = { asphalt: [58, 60, 65], paving: [160, 156, 148], grass: [86, 128, 62] }[kind];
  g.fillStyle = `rgb(${base.join(",")})`;
  g.fillRect(0, 0, 256, 256);
  const dots = kind === "grass" ? 9000 : 6000;
  for (let i = 0; i < dots; i++) {
    const v = (r() - 0.5) * (kind === "asphalt" ? 40 : 28);
    g.fillStyle = `rgb(${base.map((b) => Math.max(0, Math.min(255, b + v))).join(",")})`;
    const s = kind === "grass" ? 2 : 1 + Math.floor(r() * 2);
    g.fillRect(r() * 256, r() * 256, s, kind === "grass" ? 3 : s);
  }
  if (kind === "paving") {
    g.strokeStyle = "rgba(60,58,54,0.55)";
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  surfaces.set(kind, t);
  return t;
}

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

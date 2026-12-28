import * as THREE from "three";
import { registerGlow } from "../Lighting";
import { lum, type Store } from "./stores";
import type { Trade } from "./trades";

/** Everything lettered in the city: each shop's sign, bracket sign and window, and the posters on the roofs. */
const FONTS = [
  `700 {}px Georgia, "Times New Roman", serif`,
  `800 {}px "Helvetica Neue", Arial, sans-serif`,
  `900 {}px "Arial Rounded MT Bold", "Nunito", Verdana, sans-serif`,
  `italic 700 {}px Georgia, serif`,
  `700 {}px "Courier New", Courier, monospace`,
  `900 {}px "Arial Narrow", Impact, sans-serif`,
  `600 {}px "Gill Sans", "Trebuchet MS", sans-serif`,
  `700 {}px "Palatino Linotype", Palatino, serif`,
  `italic 800 {}px "Trebuchet MS", "Helvetica Neue", sans-serif`,
];
const SCRIPT = `700 {}px "Snell Roundhand", "Brush Script MT", "Segoe Script", cursive`;

/** The sheet, in pixels: the sign along the top, then the bracket sign, then the lettering on the glass. */
export const SIGN = { w: 1024, h: 384, board: [0, 0, 1024, 128], blade: [0, 128, 256, 256], glass: [272, 144, 736, 220] } as const;

type G = CanvasRenderingContext2D;
/** A small picture of the trade, drawn in a 100 x 100 box. */
const ICONS: Record<Trade, (g: G) => void> = {
  cafe: (g) => {
    g.fillRect(22, 40, 44, 34);
    g.beginPath(); g.arc(68, 55, 11, -1.4, 1.4); g.stroke();
    for (const x of [34, 46, 58]) { g.beginPath(); g.moveTo(x, 32); g.quadraticCurveTo(x - 7, 24, x, 16); g.stroke(); }
    g.fillRect(16, 78, 58, 6);
  },
  grocery: (g) => {
    g.beginPath(); g.arc(40, 58, 22, 0, 7); g.arc(62, 58, 22, 0, 7); g.fill();
    g.beginPath(); g.moveTo(51, 38); g.quadraticCurveTo(52, 22, 66, 16); g.stroke();
  },
  books: (g) => {
    g.beginPath(); g.moveTo(50, 28); g.quadraticCurveTo(32, 16, 12, 24); g.lineTo(12, 76); g.quadraticCurveTo(32, 68, 50, 80); g.quadraticCurveTo(68, 68, 88, 76); g.lineTo(88, 24); g.quadraticCurveTo(68, 16, 50, 28); g.stroke();
    g.beginPath(); g.moveTo(50, 28); g.lineTo(50, 80); g.stroke();
  },
  noodles: (g) => {
    g.beginPath(); g.arc(50, 48, 34, 0, Math.PI); g.fill();
    g.fillRect(36, 80, 28, 6);
    g.beginPath(); g.moveTo(40, 44); g.lineTo(76, 8); g.moveTo(54, 44); g.lineTo(88, 14); g.stroke();
  },
  laundry: (g) => {
    g.strokeRect(20, 14, 60, 74);
    g.beginPath(); g.arc(50, 58, 20, 0, 7); g.stroke();
    g.beginPath(); g.arc(50, 58, 14, 0.2, 2.9); g.fill();
    g.fillRect(28, 21, 10, 7);
  },
  barber: (g) => {
    g.beginPath(); g.arc(32, 76, 11, 0, 7); g.moveTo(79, 76); g.arc(68, 76, 11, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(38, 66); g.lineTo(66, 12); g.moveTo(62, 66); g.lineTo(34, 12); g.stroke();
  },
  hardware: (g) => {
    g.save(); g.translate(50, 50); g.rotate(0.7); g.fillRect(-5, -26, 10, 66); g.fillRect(-26, -40, 52, 17); g.restore();
  },
  bakery: (g) => {
    g.beginPath(); g.ellipse(50, 50, 38, 21, -0.4, 0, 7); g.fill();
    g.globalCompositeOperation = "destination-out";
    for (const x of [34, 48, 62]) g.fillRect(x, 34, 4, 28);
    g.globalCompositeOperation = "source-over";
  },
  florist: (g) => {
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(50 + Math.cos(i * 1.05) * 16, 34 + Math.sin(i * 1.05) * 16, 10, 0, 7); g.fill(); }
    g.beginPath(); g.moveTo(50, 50); g.lineTo(50, 90); g.stroke();
    g.beginPath(); g.ellipse(64, 72, 13, 6, -0.6, 0, 7); g.fill();
  },
  antiques: (g) => {
    g.beginPath(); g.arc(50, 50, 34, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(50, 28); g.lineTo(50, 50); g.lineTo(66, 58); g.stroke();
  },
  radio: (g) => {
    g.beginPath(); g.arc(50, 50, 36, 0, 7); g.fill();
    g.globalCompositeOperation = "destination-out";
    g.beginPath(); g.arc(50, 50, 12, 0, 7); g.fill();
    g.globalCompositeOperation = "source-over";
    g.beginPath(); g.arc(50, 50, 5, 0, 7); g.fill();
  },
};

function text(g: G, s: string, font: string, x: number, y: number, maxW: number, size: number, stroke = false) {
  let px = size;
  g.font = font.replace("{}", String(px));
  const w = g.measureText(s).width;
  if (w > maxW) {
    px = (px * maxW) / w;
    g.font = font.replace("{}", String(px));
  }
  if (stroke) g.strokeText(s, x, y);
  else g.fillText(s, x, y);
}

/** One picture with all of a shop's lettering, as a material. */
export function signMaterial(s: Store, scale: number) {
  const b = s.brand;
  const c = document.createElement("canvas");
  c.width = SIGN.w * scale;
  c.height = SIGN.h * scale;
  const g = c.getContext("2d")!;
  g.scale(scale, scale);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = g.lineCap = "round";
  const font = b.sign === "script" ? SCRIPT : FONTS[b.font];
  const name = b.sign === "script" || b.font === 3 || b.font === 7 ? b.name : b.font % 2 ? b.name.toUpperCase() : b.name;
  const plate = (fill: string, edge: string, r: number) => {
    g.fillStyle = fill;
    g.beginPath(); g.roundRect(4, 4, 1016, 120, r); g.fill();
    g.strokeStyle = edge; g.lineWidth = 5;
    g.beginPath(); g.roundRect(13, 13, 998, 102, Math.max(0, r - 6)); g.stroke();
  };
  const icon = (x: number, y: number, size: number, color: string) => {
    // Drawn on its own first, so cutting holes in it doesn't cut the board behind.
    const t = document.createElement("canvas");
    t.width = t.height = Math.ceil(size * scale);
    const h = t.getContext("2d")!;
    h.scale((size * scale) / 100, (size * scale) / 100);
    h.fillStyle = h.strokeStyle = color;
    h.lineWidth = 6;
    h.lineCap = h.lineJoin = "round";
    ICONS[b.trade](h);
    g.drawImage(t, x - size / 2, y - size / 2, size, size);
  };
  const withIcon = s.brand.sign !== "neon" && b.name.length < 17 && (b.chain || b.font % 3 !== 1);
  const tx = withIcon ? 566 : 512;
  const tw = withIcon ? 800 : 960;
  let ink = b.ink;
  if (b.sign === "lightbox") plate(b.paint, b.second, 14);
  if (b.sign === "board") {
    if (lum(ink) < 0.5) ink = "#f3ead6";
    plate("#2a2623", ink, 4);
  }
  if (b.sign === "plate") {
    plate(b.second, b.paint, 60);
    ink = Math.abs(lum(b.paint) - lum(b.second)) > 0.4 ? b.paint : lum(b.second) > 0.5 ? "#23211f" : "#f3ead6";
  }
  if (b.sign === "neon") {
    const hot = b.chain ? "#ff5a3c" : ["#ff4f6d", "#38e0d0", "#ffb03a", "#8ad0ff", "#d08bff"][b.font % 5];
    g.shadowColor = hot;
    g.strokeStyle = hot;
    g.lineWidth = 7;
    g.shadowBlur = 26 * scale;
    text(g, name, font, 512, 66, 940, 84, true);
    g.shadowBlur = 6 * scale;
    g.strokeStyle = "#fff4ea";
    g.lineWidth = 2.5;
    text(g, name, font, 512, 66, 940, 84, true);
    g.shadowBlur = 0;
    ink = hot;
  } else {
    if (b.sign === "raised") {
      g.fillStyle = "rgba(0,0,0,0.55)";
      text(g, name, font, tx + 5, 72, tw, 92);
    }
    g.fillStyle = ink;
    text(g, name, font, tx, 67, tw, b.sign === "script" ? 104 : 88);
    if (withIcon) {
      const half = Math.min(tw, g.measureText(name).width) / 2 + (b.sign === "script" ? 22 : 0);
      icon(Math.max(70, tx - half - 62), 64, 86, ink);
    }
  }
  // The bracket sign: a disc or a panel with the trade's picture.
  const [bx, by, bw] = SIGN.blade;
  g.save();
  g.translate(bx + bw / 2, by + bw / 2);
  g.fillStyle = b.paint;
  g.strokeStyle = b.ink;
  g.lineWidth = 8;
  g.beginPath();
  if (s.blade === 1) g.arc(0, 0, 116, 0, 7);
  else g.roundRect(-116, -116, 232, 232, 18);
  g.fill();
  g.beginPath();
  if (s.blade === 1) g.arc(0, 0, 103, 0, 7);
  else g.roundRect(-103, -103, 206, 206, 10);
  g.stroke();
  g.restore();
  icon(bx + bw / 2, by + bw / 2, 138, b.ink);
  // On the glass: the name again and what they do.
  const [gx, gy, gw] = SIGN.glass;
  g.fillStyle = "rgba(255,250,238,0.94)";
  text(g, name, font, gx + gw / 2, gy + 70, gw - 40, 88);
  g.fillRect(gx + gw / 2 - 60, gy + 128, 120, 3);
  text(g, b.tag, FONTS[6], gx + gw / 2, gy + 170, gw - 60, 48);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const glow = { neon: 2.2, lightbox: 0.9, plate: 0.35, raised: 0.45, painted: 0.3, script: 0.35, board: 0.35 }[b.sign];
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.02, roughness: 0.45, metalness: 0.05, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.1, polygonOffset: true, polygonOffsetFactor: -2 });
  registerGlow(m, glow);
  return m;
}

const POSTERS = [
  { bg: "#c8452e", ink: "#f6ead2", big: "HOT NOODLES", small: "open till late, two blocks down" },
  { bg: "#17424a", ink: "#f2c14e", big: "SLOW DOWN", small: "have a coffee" },
  { bg: "#e7dcc4", ink: "#23303a", big: "READ MORE", small: "your corner bookshop" },
  { bg: "#2a2a2e", ink: "#e9e4d8", big: "SPACE TO LET", small: "sunny, high ceilings, fast lift" },
];
const posters: THREE.MeshStandardMaterial[] = [];
export function posterMaterial(i: number) {
  if (posters[i]) return posters[i];
  const p = POSTERS[i];
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 482;
  const g = c.getContext("2d")!;
  g.fillStyle = p.bg;
  g.fillRect(0, 0, 1024, 482);
  g.fillStyle = p.ink;
  g.textAlign = "center";
  g.font = `900 128px "Helvetica Neue", Arial, sans-serif`;
  g.fillText(p.big, 512, 245, 940);
  g.font = `400 50px Georgia, serif`;
  g.fillText(p.small, 512, 345, 900);
  // Sheets pasted side by side, and the sun's work on them.
  for (let k = 1; k < 5; k++) {
    g.fillStyle = "rgba(0,0,0,0.12)";
    g.fillRect(k * 205, 0, 2, 482);
  }
  const fade = g.createLinearGradient(0, 0, 0, 482);
  fade.addColorStop(0, "rgba(255,255,255,0.16)");
  fade.addColorStop(1, "rgba(60,40,20,0.14)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 1024, 482);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  posters[i] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.12 });
  return posters[i];
}

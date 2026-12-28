import * as THREE from "three";
import { registerGlow } from "../Lighting";
import { ASPECT, FACES, drawLogo, drawTall, drawWords, loadFace, loadLogo, type Inks } from "./logos";
import { lum, type Store } from "./stores";
import type { Trade } from "./trades";
import type { Words } from "./facades";

/** Everything lettered in the city: each shop's sign, bracket sign and window, the posters on the roofs and the buildings' own names. */

/** Where each piece of a shop's lettering lies on its sheet, in pixels: the sign, then the bracket sign and the glass, then the tall sign. */
export function sheetOf(s: Store) {
  const h = Math.min(400, Math.round(1024 / ASPECT[s.brand.logo.lay]));
  const tall = s.tall ? 176 : 0;
  return { w: 1024, h: h + 256 + tall, board: [0, 0, 1024, h], blade: [0, h, 256, 256], glass: [264, h + 4, 752, 248], tall: [0, h + 260, 1024, 168] } as const;
}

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

/** A second picture for each trade, so two florists needn't share a flower. */
const ICONS_B: Record<Trade, (g: G) => void> = {
  cafe: (g) => { g.save(); g.translate(50, 50); g.rotate(0.6); g.beginPath(); g.ellipse(0, 0, 24, 38, 0, 0, 7); g.fill(); g.globalCompositeOperation = "destination-out"; g.beginPath(); g.moveTo(-3, -36); g.quadraticCurveTo(14, -8, -2, 4); g.quadraticCurveTo(-14, 16, 4, 38); g.stroke(); g.restore(); },
  grocery: (g) => { g.beginPath(); g.moveTo(34, 34); g.lineTo(66, 34); g.quadraticCurveTo(62, 70, 50, 94); g.quadraticCurveTo(38, 70, 34, 34); g.fill(); for (const a of [-14, 0, 14]) { g.beginPath(); g.moveTo(50, 32); g.lineTo(50 + a, 8); g.stroke(); } },
  books: (g) => { for (const [x, h] of [[18, 62], [35, 74], [52, 56]]) g.fillRect(x, 86 - h, 13, h); g.save(); g.translate(76, 56); g.rotate(-0.28); g.fillRect(-7, -32, 13, 64); g.restore(); },
  noodles: (g) => { g.lineWidth = 5; for (let i = 0; i < 4; i++) { g.beginPath(); for (let x = 12; x <= 88; x += 4) g.lineTo(x, 26 + i * 16 + Math.sin(x * 0.16 + i) * 6); g.stroke(); } },
  laundry: (g) => { for (const [x, y, r] of [[38, 58, 26], [70, 38, 15], [70, 74, 9], [44, 18, 8]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); } },
  barber: (g) => { g.beginPath(); g.moveTo(8, 48); g.quadraticCurveTo(28, 26, 50, 44); g.quadraticCurveTo(72, 26, 92, 48); g.quadraticCurveTo(72, 74, 50, 56); g.quadraticCurveTo(28, 74, 8, 48); g.fill(); },
  hardware: (g) => { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(50 + Math.cos(i * 1.047) * 38, 50 + Math.sin(i * 1.047) * 38); g.closePath(); g.fill(); g.globalCompositeOperation = "destination-out"; g.beginPath(); g.arc(50, 50, 18, 0, 7); g.fill(); g.globalCompositeOperation = "source-over"; },
  bakery: (g) => { g.beginPath(); g.moveTo(50, 94); g.lineTo(50, 14); g.stroke(); for (let i = 0; i < 4; i++) for (const e of [-1, 1]) { g.beginPath(); g.ellipse(50 + e * 13, 24 + i * 15, 6, 12, e * 0.6, 0, 7); g.fill(); } },
  florist: (g) => { g.beginPath(); g.moveTo(16, 84); g.quadraticCurveTo(12, 20, 84, 14); g.quadraticCurveTo(86, 82, 16, 84); g.fill(); g.globalCompositeOperation = "destination-out"; g.lineWidth = 4; g.beginPath(); g.moveTo(18, 82); g.lineTo(68, 30); g.stroke(); g.globalCompositeOperation = "source-over"; },
  antiques: (g) => { g.beginPath(); g.arc(36, 34, 19, 0, 7); g.stroke(); g.lineWidth = 9; g.beginPath(); g.moveTo(49, 48); g.lineTo(86, 86); g.moveTo(74, 74); g.lineTo(86, 62); g.stroke(); },
  radio: (g) => { g.beginPath(); g.moveTo(8, 50); g.lineTo(26, 50); for (const [x, y] of [[34, 22], [44, 80], [54, 12], [64, 74], [72, 50], [92, 50]]) g.lineTo(x, y); g.stroke(); },
};

const HOT = ["#ff4f6d", "#38e0d0", "#ffb03a", "#8ad0ff", "#d08bff", "#fff1d6", "#7dff9a"];
/** The colour a neon sign burns in. */
export const neonOf = (s: Store) => (s.brand.chain ? "#ff5a3c" : HOT[s.seed % HOT.length]);

/** One picture with all of a shop's lettering, as a material. It is blank until the shop's typefaces have arrived. */
export function signMaterial(s: Store, scale: number) {
  const b = s.brand;
  const sheet = sheetOf(s);
  const c = document.createElement("canvas");
  c.width = sheet.w * scale;
  c.height = Math.ceil(sheet.h * scale);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const glow = { neon: 2.2, lightbox: 0.9, plate: 0.3, raised: 0.45, painted: 0.25, board: 0.3, canopy: 0.8, awning: 0.1 }[s.sign];
  // `vertexColors`: the sides of letters that stand off the wall are the same picture, darker.
  const m = new THREE.MeshStandardMaterial({ map: t, vertexColors: true, transparent: true, alphaTest: s.sign === "neon" ? 0.03 : 0.35, roughness: 0.45, metalness: 0.05, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.06, polygonOffset: true, polygonOffsetFactor: -2 });
  registerGlow(m, glow);
  loadLogo(b.logo).then(() => {
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.lineJoin = g.lineCap = "round";
    paint(g, s, scale, sheet);
    t.needsUpdate = true;
  });
  return m;
}

function paint(g: G, s: Store, scale: number, sheet: ReturnType<typeof sheetOf>) {
  const b = s.brand;
  const other = s.seed % 2 === 1;
  const icon = (x: number, y: number, size: number, color: string) => {
    // Drawn on its own first, so cutting holes in it doesn't cut the board behind.
    const t = document.createElement("canvas");
    t.width = t.height = Math.ceil(size * scale);
    const h = t.getContext("2d")!;
    h.scale((size * scale) / 100, (size * scale) / 100);
    h.fillStyle = h.strokeStyle = color;
    h.lineWidth = 6;
    h.lineCap = h.lineJoin = "round";
    (other ? ICONS_B : ICONS)[b.trade](h);
    g.drawImage(t, x - size / 2, y - size / 2, size, size);
  };
  const [x, y, w, h] = sheet.board;
  const second = Math.abs(lum(b.second) - lum(s.field)) > 0.2 && b.second !== s.ink ? b.second : lum(s.field) > 0.5 ? "#23211f" : "#c9a25a";
  const ink: Inks = { ink: s.ink, second, field: s.field };
  const round = { oval: 1, arch: 0.18, swash: 0.3 }[b.logo.lay as string] ?? (b.logo.small % 3 ? 0.04 : 0.5);
  if (s.sign === "lightbox" || s.sign === "board" || s.sign === "plate") {
    g.fillStyle = s.field;
    g.beginPath();
    if (s.sign === "plate") g.roundRect(x + 3, y + 3, w - 6, h - 6, h * Math.min(0.5, round));
    else g.rect(x, y, w, h);
    g.fill();
    // About half of them have a line round the edge.
    if (b.logo.lay !== "oval" && s.seed % 5 < 2) {
      g.strokeStyle = s.ink;
      g.lineWidth = 4;
      g.beginPath(); g.roundRect(x + 14, y + 14, w - 28, h - 28, s.sign === "plate" ? h * Math.min(0.42, round) : 0); g.stroke();
    }
  }
  const pad = s.sign === "lightbox" || s.sign === "board" || s.sign === "plate" ? 0.1 : 0.02;
  const [bx, by, bw, bh] = [x + w * pad * 0.4, y + h * pad, w * (1 - pad * 0.8), h * (1 - 2 * pad)];
  if (s.sign === "neon") {
    const hot = neonOf(s);
    const tube = { ink: hot, second: hot, field: "#17181b" };
    g.shadowColor = hot;
    g.shadowBlur = 24 * scale;
    const solid = b.logo.lay === "block" || b.logo.lay === "oval" || b.logo.lay === "tiles";
    drawLogo(g, b.name, b.tag, { ...b.logo, finish: solid ? "flat" : "open" }, bx, by, bw, bh, tube, icon);
    g.shadowBlur = 8 * scale;
    if (!solid) drawLogo(g, b.name, b.tag, { ...b.logo, finish: "open" }, bx, by, bw, bh, { ...tube, ink: "#fff4ea" }, icon);
    g.shadowBlur = 0;
  } else drawLogo(g, b.name, b.tag, b.logo, bx, by, bw, bh, ink, icon);

  // The bracket sign: a disc, a panel or a shingle, with the trade's picture, an initial or the name.
  if (s.blade) {
    const [ax, ay, aw] = sheet.blade;
    const [cx, cy] = [ax + aw / 2, ay + aw / 2];
    const [ground, on] = b.chain || s.seed % 3 ? [b.paint, b.ink] : [s.shell, lum(s.shell) > 0.5 ? "#23211f" : "#f0e6d0"];
    g.fillStyle = ground;
    g.beginPath();
    if (s.blade === 1) g.arc(cx, cy, 122, 0, 7);
    else if (s.blade === 2) g.rect(ax + 6, ay + 6, aw - 12, aw - 12);
    else g.rect(ax + 6, ay + 56, aw - 12, aw - 112);
    g.fill();
    const flat = s.blade === 3;
    const id = FACES[b.logo.face].id;
    if (s.bladeArt === "icon") icon(cx, cy, flat ? 112 : 150, on);
    else if (s.bladeArt === "mono") drawWords(g, b.name.replace(/^The /, "")[0], id, cx, cy, 170, flat ? 96 : 150, on);
    else drawLogo(g, b.name, b.tag, { ...b.logo, lay: flat ? "line" : b.name.includes(" ") ? "stack" : "line", finish: "flat" }, cx - 100, cy - (flat ? 56 : 80), 200, flat ? 112 : 160, { ink: on, second: on, field: ground }, icon);
  }
  // On the glass: gilded or white.
  const [gx, gy, gw, gh] = sheet.glass;
  const gilt = s.seed % 3 ? "#f4eedd" : "#dcbf78";
  // A dark edge, so it reads against a bright room.
  g.shadowColor = "rgba(25,18,10,0.85)";
  g.shadowBlur = 7 * scale;
  drawLogo(g, b.name, b.tag, { ...b.logo, finish: "flat" }, gx + 8, gy + 8, gw - 16, gh - 16, { ink: gilt, second: gilt, field: "#4a453c" }, icon);
  g.shadowBlur = 0;
  if (s.tall) {
    const [tx, ty, tw, th] = sheet.tall;
    const [ground, on] = [b.paint, b.ink];
    g.fillStyle = ground;
    g.fillRect(tx, ty, tw, th);
    drawTall(g, b.name, b.logo, tx, ty, tw, th, { ink: on, second: on, field: ground });
  }
}

const POSTERS = [
  { bg: "#c8452e", ink: "#f6ead2", big: "HOT NOODLES", small: "open till late, two blocks down" },
  { bg: "#17424a", ink: "#f2c14e", big: "SLOW DOWN", small: "have a coffee" },
  { bg: "#e7dcc4", ink: "#23303a", big: "READ MORE", small: "your corner bookshop" },
  { bg: "#2a2a2e", ink: "#e9e4d8", big: "SPACE TO LET", small: "sunny, high ceilings, fast lift" },
];
const POSTER_FACES = [["bangers", "pacifico"], ["bebas-neue", "lobster"], ["abril-fatface", "playfair-display"], ["archivo-black", "special-elite"]];
const posters: THREE.MeshStandardMaterial[] = [];
export function posterMaterial(i: number) {
  if (posters[i]) return posters[i];
  const p = POSTERS[i];
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 482;
  const g = c.getContext("2d")!;
  const t = new THREE.CanvasTexture(c);
  const draw = () => {
    g.fillStyle = p.bg;
    g.fillRect(0, 0, 1024, 482);
    drawWords(g, p.big, POSTER_FACES[i][0], 512, 195, 900, 170, p.ink);
    drawWords(g, p.small, POSTER_FACES[i][1], 512, 355, 760, 62, p.ink);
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
    t.needsUpdate = true;
  };
  g.fillStyle = p.bg;
  g.fillRect(0, 0, 1024, 482);
  Promise.all(POSTER_FACES[i].map(loadFace)).then(draw);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  posters[i] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.12 });
  return posters[i];
}

/** A building's own name (facades.ts), on nothing but its letters unless it has a `ground`. */
export function nameMaterial(w: Words) {
  const c = document.createElement("canvas");
  const px = Math.min(120, 1024 / Math.max(w.w, w.h));
  c.width = Math.ceil(w.w * px);
  c.height = Math.ceil(w.h * px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, roughness: 0.6, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.06, side: w.ground || w.down ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  registerGlow(m, w.glow ?? 0.05);
  loadFace(w.face).then(() => {
    const g = c.getContext("2d");
    if (!g) return;
    const [W, H] = [c.width, c.height];
    if (w.ground) {
      g.fillStyle = w.ground;
      g.fillRect(0, 0, W, H);
    }
    if (w.down) [...w.text].forEach((ch, i) => drawWords(g, ch, w.face, W / 2, (H * (i + 0.5)) / w.text.length, W * 0.8, (H / w.text.length) * 0.78, w.color));
    else drawWords(g, w.text, w.face, W / 2, H / 2, W * (w.ground ? 0.6 : 0.98), H * (w.ground ? 0.7 : 0.86), w.color, w.track ?? 0);
    t.needsUpdate = true;
  });
  return m;
}

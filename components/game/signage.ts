import * as THREE from "three";
import type { Entry } from "@/lib/content";

/**
 * Everything written on an interior's walls, drawn into canvases from the site's profile entry.
 * Nothing here invents a word: headings, roles, dates and bullets all come from content/profile.json.
 * Type follows the UI (app/globals.css): Archivo for reading, Plex Mono for dates and numbers.
 */
const BONE = "#e9e4d8";
const DUST = "#a19c90";
const INK = "#121211";

function fonts() {
  if (typeof document === "undefined") return { sans: "sans-serif", mono: "monospace" };
  const cs = getComputedStyle(document.body);
  const sans = cs.fontFamily || "sans-serif";
  const mono = cs.getPropertyValue("--mono").trim() || "monospace";
  return { sans, mono: mono.replace(/var\([^)]*\),?/g, "").trim() || "monospace" };
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function texture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Break text into lines that fit `max` pixels in the current font. */
function wrap(g: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > max && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** Largest size (down to `min`) at which `text` wraps into at most `rows` lines of `max` px. */
function fit(g: CanvasRenderingContext2D, text: string, max: number, rows: number, size: number, min: number, face: (px: number) => string) {
  for (let s = size; s >= min; s -= 2) {
    g.font = face(s);
    const lines = wrap(g, text, max);
    if (lines.length <= rows && lines.every((l) => g.measureText(l).width <= max)) return { size: s, lines };
  }
  g.font = face(min);
  return { size: min, lines: wrap(g, text, max).slice(0, rows) };
}

/** The feature wall behind reception: section, name, role, dates and place. */
export function heroTexture(entry: Entry, kicker: string, color: string, showMeta = true) {
  const { sans, mono } = fonts();
  const [c, g] = canvas(2048, 768);
  g.fillStyle = INK;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color;
  g.fillRect(0, 0, 22, c.height);
  g.fillStyle = DUST;
  g.font = `500 44px ${mono}`;
  g.fillText(kicker.toUpperCase(), 110, 130);
  // Lay the name and role out to fit the board: shrink the name until name, role and dates all fit.
  const sub = entry.subheading ? fit(g, entry.subheading, 1820, 2, 72, 44, (s) => `500 ${s}px ${sans}`) : null;
  const subH = sub ? sub.lines.length * sub.size * 1.25 : 0;
  const room = c.height - 150 - subH - 150;
  let head = fit(g, entry.heading.toUpperCase(), 1820, 2, 190, 70, (s) => `800 ${s}px ${sans}`);
  while (head.lines.length * head.size * 0.95 > room && head.size > 70) {
    head = fit(g, entry.heading.toUpperCase(), 1820, 2, head.size - 8, 70, (s) => `800 ${s}px ${sans}`);
  }
  g.fillStyle = BONE;
  g.font = `800 ${head.size}px ${sans}`;
  let y = 150;
  for (const l of head.lines) {
    y += head.size * 0.95;
    g.fillText(l, 104, y);
  }
  if (sub) {
    g.font = `500 ${sub.size}px ${sans}`;
    for (const l of sub.lines) {
      y += sub.size * 1.25;
      g.fillText(l, 110, y);
    }
  }
  g.fillStyle = color;
  g.fillRect(110, y + 40, 180, 8);
  g.fillStyle = DUST;
  g.font = `500 46px ${mono}`;
  g.fillText([entry.dates, showMeta ? entry.meta : null].filter(Boolean).join("   ·   "), 110, y + 115);
  return texture(c);
}

/** One framed bullet: a number, and the sentence as written. */
export function boardTexture(n: number, text: string, color: string) {
  const { sans, mono } = fonts();
  const [c, g] = canvas(1024, 704);
  g.fillStyle = "#f2eee4";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, 14);
  g.fillStyle = "#5c5850";
  g.font = `500 34px ${mono}`;
  g.fillText(String(n).padStart(2, "0"), 70, 100);
  g.fillStyle = "#1a1917";
  const body = fit(g, text, 884, 10, 52, 28, (s) => `500 ${s}px ${sans}`);
  let y = 150;
  for (const l of body.lines) {
    y += body.size * 1.32;
    g.fillText(l, 70, y);
  }
  return texture(c);
}

/** A row of labels: a project's stack, a school's detail. */
export function chipsTexture(title: string, items: string[], color: string) {
  const { sans, mono } = fonts();
  const [c, g] = canvas(2048, 256);
  g.fillStyle = INK;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = DUST;
  g.font = `500 34px ${mono}`;
  g.fillText(title.toUpperCase(), 40, 62);
  let x = 40;
  g.font = `600 52px ${sans}`;
  for (const it of items) {
    const w = g.measureText(it).width + 56;
    if (x + w > c.width - 30) break;
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.strokeRect(x, 100, w, 104);
    g.fillStyle = BONE;
    g.fillText(it, x + 28, 170);
    x += w + 24;
  }
  return texture(c);
}

/** What the desk screens show: the site's name on its colour, like a lock screen. */
export function screenTexture(heading: string, sub: string | undefined, color: string) {
  const { sans, mono } = fonts();
  const [c, g] = canvas(512, 320);
  g.fillStyle = "#0d1117";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color;
  g.globalAlpha = 0.85;
  g.fillRect(0, 0, c.width, 10);
  g.fillRect(28, 236, 120, 6);
  g.globalAlpha = 1;
  g.fillStyle = BONE;
  const h = fit(g, heading.toUpperCase(), 456, 2, 64, 30, (s) => `800 ${s}px ${sans}`);
  let y = 70;
  for (const l of h.lines) {
    y += h.size;
    g.fillText(l, 28, y);
  }
  if (sub) {
    g.fillStyle = DUST;
    g.font = `500 22px ${mono}`;
    g.fillText(wrap(g, sub, 456)[0], 28, 280);
  }
  return texture(c);
}

/** A long LED strip (the trading floor's ticker), meant to scroll: the bullets, end to end. */
export function tickerTexture(parts: string[], color: string) {
  const { mono } = fonts();
  const [c, g] = canvas(4096, 96);
  g.fillStyle = "#050607";
  g.fillRect(0, 0, c.width, c.height);
  g.font = `600 52px ${mono}`;
  let x = 30;
  let i = 0;
  while (x < c.width) {
    const p = parts[i++ % parts.length];
    g.fillStyle = i % 2 ? color : "#ffcf6b";
    g.fillText(p.toUpperCase(), x, 66);
    x += g.measureText(p.toUpperCase()).width + 60;
    g.fillStyle = DUST;
    g.fillText("■", x - 42, 66);
  }
  const t = texture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Hand lettering on a site office whiteboard. */
export function whiteboardTexture(lines: string[], color: string) {
  const { sans } = fonts();
  const [c, g] = canvas(1536, 768);
  g.fillStyle = "#f7f7f3";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#b9bbbe";
  g.lineWidth = 18;
  g.strokeRect(0, 0, c.width, c.height);
  let y = 60;
  lines.forEach((l, i) => {
    g.fillStyle = i === 0 ? color : "#1f2a44";
    const f = fit(g, l, 1360, i === 0 ? 2 : 4, i === 0 ? 110 : 56, 36, (s) => `${i === 0 ? 800 : 500} ${s}px ${sans}`);
    for (const line of f.lines) {
      y += f.size * 1.25;
      g.fillText(line, 90, y);
    }
    y += 24;
  });
  return texture(c);
}

// ---------- exhibits: the bullets as pictures (profile.json `exhibit`) ----------

/** Panel ground shared by the exhibits: ink, a hairline frame, and a small label. */
function panel(w: number, h: number) {
  const f = fonts();
  const [c, g] = canvas(w, h);
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#171917");
  bg.addColorStop(1, "#0f100f");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  return { c, g, ...f };
}

/** How it works, as boxes and arrows, left to right (and back round for a loop). */
export function flowTexture(steps: string[], color: string, loop = false) {
  const { c, g, sans, mono } = panel(2048, 640);
  const n = steps.length;
  const gap = 84;
  const bw = (c.width - 120 - gap * (n - 1)) / n;
  const y = loop ? 110 : 150;
  const bh = 340;
  g.lineJoin = "round";
  steps.forEach((s, i) => {
    const x = 60 + i * (bw + gap);
    g.strokeStyle = i === n - 1 ? color : "#6b6a61";
    g.lineWidth = 5;
    if (i === n - 1) {
      g.globalAlpha = 0.16;
      g.fillStyle = color;
      g.fillRect(x, y, bw, bh);
      g.globalAlpha = 1;
    }
    g.strokeRect(x, y, bw, bh);
    g.fillStyle = color;
    g.font = `500 34px ${mono}`;
    g.fillText(String(i + 1), x + 32, y + 62);
    const f = fit(g, s, bw - 64, 4, 60, 34, (px) => `700 ${px}px ${sans}`);
    g.fillStyle = BONE;
    f.lines.forEach((l, k) => g.fillText(l, x + 32, y + bh - 36 - (f.lines.length - 1 - k) * f.size * 1.12));
    if (i < n - 1) arrow(g, x + bw + 12, y + bh / 2, x + bw + gap - 12, y + bh / 2, color);
  });
  if (loop) {
    const x0 = 60 + bw / 2;
    const x1 = c.width - 60 - bw / 2;
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x1, y + bh + 10);
    g.lineTo(x1, 555);
    g.lineTo(x0, 555);
    g.stroke();
    arrow(g, x0, 558, x0, y + bh + 12, color);
  }
  return texture(c);
}

function arrow(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 - Math.cos(a) * 16, y1 - Math.sin(a) * 16);
  g.stroke();
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 - Math.cos(a - 0.5) * 26, y1 - Math.sin(a - 0.5) * 26);
  g.lineTo(x1 - Math.cos(a + 0.5) * 26, y1 - Math.sin(a + 0.5) * 26);
  g.fill();
}

/** The figures, large, one per row. */
export function statsTexture(stats: string[][], color: string) {
  const { c, g, sans } = panel(1024, 1024);
  const row = (c.height - 100) / stats.length;
  stats.forEach(([big, small], i) => {
    const y = 50 + i * row;
    if (i) {
      g.fillStyle = "#3b3c37";
      g.fillRect(70, y, c.width - 140, 3);
    }
    const f = fit(g, big, 884, 1, Math.min(230, row * 0.62), 60, (px) => `800 ${px}px ${sans}`);
    const s = fit(g, small, 884, 2, 52, 34, (px) => `500 ${px}px ${sans}`);
    const top = y + (row - f.size * 0.8 - s.lines.length * s.size * 1.2 - 14) / 2;
    g.fillStyle = color;
    g.font = `800 ${f.size}px ${sans}`;
    g.fillText(f.lines[0], 66, top + f.size * 0.76);
    g.fillStyle = BONE;
    g.font = `500 ${s.size}px ${sans}`;
    s.lines.forEach((l, k) => g.fillText(l, 70, top + f.size * 0.8 + 14 + s.size * (k + 1) * 1.15));
  });
  return texture(c);
}

/** One mark for each thing counted, so the number on the resume is something you can stand in front of. */
export function gridTexture(grid: { kind: string; count: number; lit?: number; caption: string }, color: string) {
  const { c, g, sans } = panel(2048, 1152);
  const { kind, count, caption } = grid;
  const lit = grid.lit ?? count;
  const pad = 70;
  const top = 70;
  const H = c.height - top - 210;
  const W = c.width - pad * 2;
  let seed = count * 7 + 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  if (kind === "reversion") {
    // A price wandering back to its mean, with the bands that trade it. No axes: it is a sketch, not a result.
    const mid = top + H / 2;
    g.fillStyle = color;
    g.globalAlpha = 0.12;
    g.fillRect(pad, mid - H * 0.26, W, H * 0.52);
    g.globalAlpha = 1;
    g.strokeStyle = "#77766d";
    g.lineWidth = 4;
    g.setLineDash([22, 18]);
    for (const k of [-0.26, 0, 0.26]) {
      g.beginPath();
      g.moveTo(pad, mid + k * H);
      g.lineTo(pad + W, mid + k * H);
      g.stroke();
    }
    g.setLineDash([]);
    g.strokeStyle = BONE;
    g.lineWidth = 7;
    g.beginPath();
    let v = 0.1;
    let out = false;
    const marks: [number, number, boolean][] = [];
    for (let i = 0; i <= 260; i++) {
      v += -v * 0.045 + (rnd() - 0.5) * 0.105;
      const x = pad + (i / 260) * W;
      const y = mid - v * H;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
      if (Math.abs(v) > 0.26 && !out) marks.push([x, y, v < 0]);
      out = Math.abs(v) > 0.2;
    }
    g.stroke();
    for (const [x, y, buy] of marks) {
      g.fillStyle = buy ? color : "#e0a03a";
      g.beginPath();
      g.arc(x, y, 17, 0, 7);
      g.fill();
    }
  } else {
    const cols = kind === "questions" ? 20 : Math.max(1, Math.round(Math.sqrt((count * W) / H / (kind === "redacted" ? 2.6 : 1))));
    const rows = Math.ceil(count / cols);
    const cw = W / cols;
    const ch = H / rows;
    for (let i = 0; i < count; i++) {
      const x = pad + (i % cols) * cw;
      const y = top + Math.floor(i / cols) * ch;
      const w = cw * 0.84;
      const h = ch * 0.82;
      // Spread the unlit ones evenly but not in a pattern: a shuffled order with a fixed seed.
      const on = (i * 283 + 91) % count < lit;
      const shade = 0.55 + rnd() * 0.45;
      if (kind === "sparklines") {
        g.fillStyle = "#22251f";
        g.fillRect(x, y, w, h);
        g.strokeStyle = color;
        g.globalAlpha = shade;
        g.lineWidth = 3.5;
        g.beginPath();
        let v = 0.3 + rnd() * 0.4;
        for (let k = 0; k <= 14; k++) {
          v = Math.min(0.9, Math.max(0.1, v + (rnd() - 0.48) * 0.3));
          const px = x + 5 + (k / 14) * (w - 10);
          if (k) g.lineTo(px, y + h - v * h);
          else g.moveTo(px, y + h - v * h);
        }
        g.stroke();
      } else if (kind === "events") {
        g.fillStyle = "#ebe6da";
        g.globalAlpha = 0.75 + rnd() * 0.25;
        g.fillRect(x, y, w, h);
        g.fillStyle = [color, "#d8843b", "#3f8f6b", "#7d6bc4"][Math.floor(rnd() * 4)];
        g.fillRect(x, y, w, h * 0.24);
        g.fillStyle = "#8b877c";
        g.fillRect(x + w * 0.1, y + h * 0.42, w * (0.4 + rnd() * 0.4), h * 0.09);
        g.fillRect(x + w * 0.1, y + h * 0.63, w * (0.3 + rnd() * 0.3), h * 0.09);
      } else if (kind === "redacted") {
        g.fillStyle = "#e9e4d8";
        g.globalAlpha = 0.9;
        g.fillRect(x, y, w, h);
        g.fillStyle = "#101010";
        g.globalAlpha = 1;
        g.fillRect(x + w * 0.06, y + h * 0.2, w * (0.45 + rnd() * 0.42), h * 0.22);
        g.fillRect(x + w * 0.06, y + h * 0.58, w * (0.3 + rnd() * 0.3), h * 0.22);
        g.strokeStyle = color;
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x + w * 0.8, y + h * 0.68);
        g.lineTo(x + w * 0.85, y + h * 0.8);
        g.lineTo(x + w * 0.94, y + h * 0.56);
        g.stroke();
      } else if (kind === "grasps") {
        g.fillStyle = "#22251f";
        g.fillRect(x, y, w, h);
        // A gripper closed on a cube.
        const s = Math.min(w, h) * 0.2;
        const cx = x + w / 2;
        const cy = y + h * 0.62;
        g.fillStyle = color;
        g.fillRect(cx - s / 2, cy - s / 2, s, s);
        g.strokeStyle = BONE;
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(cx - s * 0.75, cy + s * 0.4);
        g.lineTo(cx - s * 0.75, cy - s * 1.1);
        g.lineTo(cx + s * 0.75, cy - s * 1.1);
        g.lineTo(cx + s * 0.75, cy + s * 0.4);
        g.moveTo(cx, cy - s * 1.1);
        g.lineTo(cx, cy - s * 2);
        g.stroke();
      } else {
        g.fillStyle = on ? color : "#33352f";
        g.globalAlpha = on ? shade : 1;
        g.fillRect(x, y, w, h);
      }
      g.globalAlpha = 1;
    }
  }
  const by = c.height - 66;
  let x = pad;
  if (kind !== "reversion" && kind !== "redacted") {
    g.fillStyle = color;
    g.font = `800 130px ${sans}`;
    g.fillText(String(count), x, by);
    x += g.measureText(String(count)).width + 40;
  }
  g.fillStyle = BONE;
  const f = fit(g, caption, c.width - x - pad, 2, 58, 36, (px) => `500 ${px}px ${sans}`);
  f.lines.forEach((l, k) => g.fillText(l, x, by - (f.lines.length - 1 - k) * f.size * 1.15 - (f.lines.length === 1 ? 16 : 0)));
  return texture(c);
}

/** The lecture hall's boards: the courses on one, the kind of thing they teach on the other. */
export function chalkTexture(kind: "courses" | "maths", courses: string[]) {
  const { sans } = fonts();
  const [c, g] = canvas(2048, 896);
  g.fillStyle = "#22352d";
  g.fillRect(0, 0, c.width, c.height);
  // Old chalk, wiped off: soft pale strokes.
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    g.strokeStyle = `rgba(220,230,220,${0.012 + rnd() * 0.022})`;
    g.lineWidth = 40 + rnd() * 90;
    const x = rnd() * 2048;
    const y = rnd() * 896;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 200, y + (rnd() - 0.5) * 260, x + 300 + rnd() * 300, y + (rnd() - 0.5) * 200);
    g.stroke();
  }
  const chalk = "rgba(238,240,228,0.9)";
  const hand = `"Segoe Print", "Bradley Hand", "Chalkboard SE", ${sans}`;
  g.fillStyle = g.strokeStyle = chalk;
  g.lineWidth = 5;
  g.lineCap = "round";
  if (kind === "courses") {
    g.font = `500 62px ${hand}`;
    courses.forEach((t, i) => {
      const col = i % 2;
      const y = 120 + Math.floor(i / 2) * 158;
      const f = fit(g, t, 860, 2, 58, 40, (px) => `500 ${px}px ${hand}`);
      f.lines.forEach((l, k) => g.fillText(l, 110 + col * 990, y + k * f.size * 1.1));
      g.beginPath();
      g.arc(74 + col * 990, y - 18, 9, 0, 7);
      g.fill();
    });
  } else {
    const t = (s: string, x: number, y: number, px: number, it = false) => {
      g.font = `${it ? "italic " : ""}500 ${px}px "Cambria Math", "STIX Two Math", Georgia, serif`;
      g.fillText(s, x, y);
    };
    // Least squares, a bell curve, a parse tree, a binary search tree's worth of nodes.
    t("min ‖Ax − b‖²", 90, 150, 92, true);
    t("AᵀA x = Aᵀb", 90, 280, 84, true);
    t("x* = argmin cᵀx  s.t.  Ax ≤ b", 90, 410, 66, true);
    t("P(A|B) = P(B|A) P(A) / P(B)", 90, 800, 70, true);
    g.beginPath();
    for (let i = 0; i <= 120; i++) {
      const u = i / 120;
      const y = 690 - 210 * Math.exp(-((u - 0.5) ** 2) / 0.028);
      if (i) g.lineTo(100 + u * 760, y);
      else g.moveTo(100, y);
    }
    g.moveTo(80, 692);
    g.lineTo(890, 692);
    g.stroke();
    const node = (x: number, y: number, s: string) => {
      g.beginPath();
      g.arc(x, y, 44, 0, 7);
      g.stroke();
      t(s, x - 16, y + 18, 54);
    };
    const edge = (a: number[], b: number[]) => {
      const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
      g.beginPath();
      g.moveTo(a[0] + Math.cos(an) * 46, a[1] + Math.sin(an) * 46);
      g.lineTo(b[0] - Math.cos(an) * 46, b[1] - Math.sin(an) * 46);
      g.stroke();
    };
    const N = { a: [1560, 130], b: [1330, 310], c: [1790, 310], d: [1210, 500], e: [1450, 500], f: [1680, 500], h: [1900, 500] } as Record<string, number[]>;
    for (const [p, q] of ["ab", "ac", "bd", "be", "cf", "ch"].map((s) => s.split(""))) edge(N[p], N[q]);
    Object.entries({ a: "=", b: "x", c: "+", d: "y", e: "z", f: "2", h: "3" }).forEach(([k, s]) => node(N[k][0], N[k][1], s));
    t("O(n log n)", 1300, 720, 92, true);
    t("∇f = 0", 1300, 830, 76, true);
  }
  return texture(c);
}

/** A cyanotype floor plan for the building that isn't finished: rooms and dimensions lines, no words but the name. */
export function blueprintTexture(name: string, dates: string) {
  const { sans, mono } = fonts();
  const [c, g] = canvas(1536, 1024);
  g.fillStyle = "#1d4a7a";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(255,255,255,0.10)";
  g.lineWidth = 1.5;
  for (let i = 0; i < c.width; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, c.height);
    g.moveTo(0, i);
    g.lineTo(c.width, i);
    g.stroke();
  }
  g.strokeStyle = "#e8f0f8";
  const R = (x: number, y: number, w: number, h: number, lw = 7) => {
    g.lineWidth = lw;
    g.strokeRect(x, y, w, h);
  };
  R(110, 110, 1316, 640, 11);
  const rooms = [[110, 110, 300, 250], [410, 110, 300, 250], [710, 110, 300, 250], [1010, 110, 416, 380], [110, 500, 420, 250], [900, 560, 526, 190]];
  for (const [x, y, w, h] of rooms) R(x, y, w, h);
  // Door swings and an exam couch in each small room.
  g.lineWidth = 3;
  for (const x of [330, 630, 930]) {
    g.beginPath();
    g.moveTo(x, 360);
    g.lineTo(x, 430);
    g.arc(x, 360, 70, Math.PI / 2, 0, true);
    g.stroke();
    g.strokeRect(x - 180, 150, 60, 130);
    g.strokeRect(x - 180, 150, 60, 36);
    g.beginPath();
    g.arc(x - 60, 200, 22, 0, 7);
    g.stroke();
  }
  for (let i = 0; i < 6; i++) g.strokeRect(1060 + (i % 3) * 115, 180 + Math.floor(i / 3) * 130, 80, 50);
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(110, 800);
  g.lineTo(1426, 800);
  for (const x of [110, 410, 710, 1010, 1426]) {
    g.moveTo(x - 10, 812);
    g.lineTo(x + 10, 788);
  }
  g.stroke();
  g.fillStyle = "#f2f7fc";
  g.font = `800 92px ${sans}`;
  g.fillText(name.toUpperCase(), 110, 930);
  g.font = `500 40px ${mono}`;
  g.textAlign = "right";
  g.fillText(dates, 1426, 925);
  return texture(c);
}

/**
 * Four things a screen can show, in one 2 x 2 sheet: the site's name, an editor, a chart, a terminal.
 * The code is bars, not words: nothing to read that the resume doesn't say.
 */
export function screensTexture(heading: string, color: string) {
  const { sans } = fonts();
  const [c, g] = canvas(1024, 640);
  const W = 512;
  const Hh = 320;
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#0d1014";
  g.fillRect(0, 0, 1024, 640);
  // 0: the name
  g.fillStyle = color;
  g.fillRect(0, 0, W, 8);
  const f = fit(g, heading.toUpperCase(), 440, 3, 70, 30, (px) => `800 ${px}px ${sans}`);
  g.fillStyle = BONE;
  f.lines.forEach((l, i) => g.fillText(l, 34, 170 - ((f.lines.length - 1) * f.size) / 2 + i * f.size + f.size * 0.3));
  g.fillStyle = color;
  g.fillRect(34, 262, 90, 6);
  // 1: an editor
  const hues = ["#7fb7e6", "#e2b46a", "#a9cf8a", "#d08fb4", "#c9ccd1"];
  g.fillStyle = "#161a20";
  g.fillRect(W, 0, 96, Hh);
  for (let i = 0; i < 13; i++) {
    g.fillStyle = "#39404a";
    g.fillRect(W + 14 + (i % 3 ? 10 : 0), 20 + i * 22, 40 + rnd() * 24, 7);
  }
  let indent = 0;
  for (let i = 0; i < 20; i++) {
    let x = W + 122 + indent * 20;
    const n = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < n && x < 990; k++) {
      const w = 18 + rnd() * 66;
      g.fillStyle = hues[Math.floor(rnd() * hues.length)];
      g.globalAlpha = 0.8;
      g.fillRect(x, 16 + i * 15, Math.min(w, 1000 - x), 7);
      x += w + 9;
    }
    g.globalAlpha = 1;
    indent = Math.max(0, Math.min(4, indent + Math.floor(rnd() * 3) - 1));
  }
  // 2: a chart
  g.strokeStyle = "#262b33";
  g.lineWidth = 2;
  for (let i = 1; i < 6; i++) {
    g.beginPath();
    g.moveTo(24, Hh + i * 40);
    g.lineTo(488, Hh + i * 40);
    g.stroke();
  }
  let v = 0.4;
  g.beginPath();
  for (let i = 0; i <= 58; i++) {
    const o = v;
    v = Math.min(0.92, Math.max(0.1, v + (rnd() - 0.47) * 0.13));
    const x = 28 + i * 7.9;
    g.fillStyle = v > o ? color : "#c65b4a";
    g.fillRect(x, Hh + 245 - Math.max(v, o) * 215, 5, Math.max(4, Math.abs(v - o) * 215));
    g.fillRect(x + 2, Hh + 245 - (Math.max(v, o) + rnd() * 0.05) * 215, 1.5, 20);
    g.globalAlpha = 0.5;
    g.fillRect(x, Hh + 300 - rnd() * 36, 5, 40);
    g.globalAlpha = 1;
  }
  // 3: a terminal
  for (let i = 0; i < 17; i++) {
    g.fillStyle = i % 4 === 0 ? color : "#8d949c";
    g.globalAlpha = 0.85;
    g.fillRect(W + 24, Hh + 18 + i * 17, 10, 8);
    g.fillRect(W + 44, Hh + 18 + i * 17, 60 + rnd() * 330, 7);
    g.globalAlpha = 1;
  }
  return texture(c);
}

/** The configurator on its phone: the keyboard, swatches and a checkout bar. The words are the resume's. */
export function phoneTexture(heading: string, color: string) {
  const { sans } = fonts();
  const [c, g] = canvas(512, 1084);
  g.fillStyle = "#f3efe6";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#1a1917";
  const f = fit(g, heading, 420, 2, 54, 30, (px) => `800 ${px}px ${sans}`);
  f.lines.forEach((l, i) => g.fillText(l, 46, 130 + i * f.size * 1.1));
  g.save();
  g.translate(256, 480);
  g.rotate(-0.32);
  g.fillStyle = "#26272b";
  g.beginPath();
  g.roundRect(-205, -84, 410, 168, 18);
  g.fill();
  for (let r = 0; r < 5; r++)
    for (let k = 0; k < 13; k++) {
      g.fillStyle = (r + k * 3) % 7 === 0 ? color : "#fbf8f1";
      g.beginPath();
      g.roundRect(-190 + k * 29.5, -70 + r * 28.5, 25, 24, 5);
      g.fill();
    }
  g.restore();
  [color, "#26272b", "#b4533c", "#4d7f86", "#c9cbcc"].forEach((s, i) => {
    g.fillStyle = s;
    g.beginPath();
    g.arc(84 + i * 86, 760, 30, 0, 7);
    g.fill();
    if (!i) {
      g.strokeStyle = "#1a1917";
      g.lineWidth = 5;
      g.beginPath();
      g.arc(84, 760, 39, 0, 7);
      g.stroke();
    }
  });
  g.fillStyle = "#1a1917";
  g.beginPath();
  g.roundRect(46, 890, 420, 100, 16);
  g.fill();
  g.fillStyle = "#f3efe6";
  g.font = `700 42px ${sans}`;
  g.textAlign = "center";
  g.fillText("Checkout", 256, 955);
  return texture(c);
}

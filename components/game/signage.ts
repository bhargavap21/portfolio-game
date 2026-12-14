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
    if (lines.length <= rows) return { size: s, lines };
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

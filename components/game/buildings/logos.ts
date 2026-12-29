import { asset } from "@/lib/assets";
import { TRADES, type Trade } from "./trades";

/**
 * How a name is lettered: about fifty typefaces, and the ways a sign painter sets a name in one. A shop's logo
 * is a face, a layout and a finish; `drawLogo` paints it into any box. Pure canvas, no three.js.
 */

/** What sort of hand a face has; which trades would pick it is in SUITS. */
type Hand = "serif" | "fine" | "slab" | "sans" | "round" | "script" | "deco" | "hand" | "loud";
/** `k` evens out how big faces look at one size; `caps`: it only looks right in capitals. */
type Face = { id: string; hand: Hand; caps?: true; weight?: number };
export const FACES: Face[] = [
  { id: "playfair-display", hand: "serif" }, { id: "cinzel", hand: "serif", caps: true }, { id: "abril-fatface", hand: "serif" }, { id: "dm-serif-display", hand: "serif" },
  { id: "libre-baskerville", hand: "serif" }, { id: "fraunces", hand: "serif" }, { id: "gravitas-one", hand: "serif" },
  { id: "cormorant-garamond", hand: "fine" }, { id: "poiret-one", hand: "fine", caps: true }, { id: "montserrat", hand: "fine", caps: true }, { id: "josefin-sans", hand: "fine", caps: true },
  { id: "ultra", hand: "slab" }, { id: "alfa-slab-one", hand: "slab" }, { id: "holtwood-one-sc", hand: "slab" }, { id: "rye", hand: "slab" }, { id: "vast-shadow", hand: "slab" },
  { id: "bebas-neue", hand: "sans", caps: true }, { id: "oswald", hand: "sans", caps: true }, { id: "archivo-black", hand: "sans" }, { id: "anton", hand: "sans", caps: true }, { id: "poppins", hand: "sans" },
  { id: "krona-one", hand: "sans" }, { id: "syncopate", hand: "sans", caps: true }, { id: "big-shoulders-display", hand: "sans", caps: true }, { id: "staatliches", hand: "sans", caps: true },
  { id: "fredoka", hand: "round" }, { id: "titan-one", hand: "round" }, { id: "chango", hand: "round" }, { id: "righteous", hand: "round" }, { id: "tilt-neon", hand: "round" },
  { id: "pacifico", hand: "script" }, { id: "yellowtail", hand: "script" }, { id: "kaushan-script", hand: "script" }, { id: "oleo-script", hand: "script" }, { id: "mr-dafoe", hand: "script" },
  { id: "grand-hotel", hand: "script" }, { id: "playball", hand: "script" }, { id: "sacramento", hand: "script" }, { id: "lobster", hand: "script" },
  { id: "limelight", hand: "deco" }, { id: "monoton", hand: "deco", caps: true }, { id: "fascinate", hand: "deco" }, { id: "audiowide", hand: "deco" },
  { id: "special-elite", hand: "hand" }, { id: "permanent-marker", hand: "hand" }, { id: "amatic-sc", hand: "hand", caps: true }, { id: "space-mono", hand: "hand" }, { id: "unifrakturcook", hand: "hand" },
  { id: "bungee", hand: "loud", caps: true }, { id: "bungee-inline", hand: "loud", caps: true }, { id: "shrikhand", hand: "loud" }, { id: "rubik-mono-one", hand: "loud", caps: true },
];
export const SUITS: Record<Trade, Hand[]> = {
  cafe: ["script", "serif", "fine", "hand", "sans", "round"],
  grocery: ["round", "sans", "slab", "script", "loud", "hand"],
  books: ["serif", "hand", "slab", "fine"],
  noodles: ["loud", "hand", "sans", "deco", "round"],
  laundry: ["round", "sans", "script", "loud"],
  barber: ["slab", "deco", "script", "sans", "serif"],
  hardware: ["slab", "sans", "loud"],
  bakery: ["script", "serif", "round", "fine", "hand"],
  florist: ["fine", "script", "serif", "hand"],
  antiques: ["serif", "deco", "slab", "hand", "fine"],
  radio: ["deco", "sans", "loud", "round"],
};
/** A quiet face for the small line, to go with a loud one. */
const SMALL = ["josefin-sans", "oswald", "montserrat", "libre-baskerville", "space-mono", "poppins"];

export type Lay = "line" | "spaced" | "split" | "side" | "stack" | "arch" | "oval" | "block" | "tiles" | "mono" | "icon" | "swash";
export type Finish = "flat" | "shade" | "outline" | "open" | "two";
export type Logo = { face: number; small: number; lay: Lay; finish: Finish };
/** How wide each layout is for its height. */
export const ASPECT: Record<Lay, number> = { line: 7.5, spaced: 9, split: 4.6, side: 6, stack: 3.4, arch: 3.6, oval: 2.6, block: 5, tiles: 8, mono: 6.5, icon: 6.5, swash: 4.2 };
export const SMALLS = SMALL.length;

/** Layouts a name can be set in, given its length and its face. */
export function laysFor(name: string, face: number): Lay[] {
  const f = FACES[face];
  const { main, minor } = parts(name);
  const words = main.split(" ").length;
  const out: Lay[] = ["line", "split", "block"];
  if (f.hand === "script") return minor || main.length < 13 ? ["swash", "swash", "line", "split", "oval"] : ["swash", "line"];
  if (f.hand === "fine" || f.id === "syncopate" || f.id === "cinzel") out.push("spaced", "spaced");
  if (words > 1) out.push("stack", "stack");
  if (minor) out.push("side", "split");
  if (main.length > 6 && main.length < 17 && f.hand !== "deco") out.push("arch");
  if (main.length < 15) out.push("oval", "mono");
  if (main.replace(/ /g, "").length < 11 && words < 3 && (f.hand === "sans" || f.hand === "slab" || f.hand === "loud")) out.push("tiles");
  if (main.length < 14) out.push("icon");
  return out;
}

const loading = new Map<string, Promise<unknown>>();
/** Has a face ready to draw with. A face that won't load leaves the fallback, never a blank sign. */
function load(id: string) {
  let p = loading.get(id);
  if (!p) {
    const f = new FontFace(`sign-${id}`, `url(${asset(`/fonts/signs/${id}.woff2`)})`);
    p = f.load().then((ok) => document.fonts.add(ok), () => {});
    loading.set(id, p);
  }
  return p;
}
export const loadLogo = (l: Logo) => Promise.all([load(FACES[l.face].id), load(SMALL[l.small])]);
export const loadFace = (id: string) => load(id);
export const family = (id: string) => `"sign-${id}", Georgia, serif`;

/** The ways a shop says what it is after its name, longest first. */
const ENDINGS = [...new Set([...Object.values(TRADES).flatMap((t) => t.endings), "Coffee", "Market", "Books", "Hardware", "Bakery", "Flowers", "Antiques", "Tools", "Foods", "Grocer", "Noodle", "Club", "Society"])].sort((a, b) => b.length - a.length);
/** "The Dusty Attic" is a small The over a big Dusty Attic; "Halmore Fine Foods" keeps its trade for the small line. */
export function parts(name: string): { lead: string; main: string; minor: string } {
  const lead = name.startsWith("The ") ? "The" : "";
  let main = lead ? name.slice(4) : name;
  let minor = "";
  const comma = main.indexOf(", ");
  if (comma > 0) [main, minor] = [main.slice(0, comma), main.slice(comma + 2)];
  else {
    const e = ENDINGS.find((v) => main.endsWith(` ${v}`) && main.length > v.length + 1);
    if (e) [main, minor] = [main.slice(0, -e.length - 1), e];
  }
  return { lead, main, minor };
}

type G = CanvasRenderingContext2D;
export type Inks = { ink: string; second: string; field: string };

/** Letters in one face, fitted into a box and centred on what is actually drawn. */
function put(g: G, s: string, id: string, cx: number, cy: number, maxW: number, maxH: number, ink: Inks, finish: Finish = "flat", track = 0) {
  const at = (px: number) => (g.font = `${px}px ${family(id)}`);
  at(100);
  const chars = [...s];
  const wide = () => (track ? chars.reduce((w, c) => w + g.measureText(c).width, 0) + track * 100 * (chars.length - 1) : g.measureText(s).width);
  const m = g.measureText(s);
  const up = m.actualBoundingBoxAscent;
  const down = m.actualBoundingBoxDescent;
  const px = Math.max(4, Math.min((maxW * 100) / Math.max(1, wide()), (maxH * 100) / Math.max(1, up + down)));
  const w = (wide() * px) / 100;
  const y = cy + ((up - down) / 2) * (px / 100);
  at(px);
  g.textBaseline = "alphabetic";
  const draw = (dx: number, dy: number, stroke = false) => {
    if (!track) {
      g.textAlign = "center";
      if (stroke) g.strokeText(s, cx + dx, y + dy);
      else g.fillText(s, cx + dx, y + dy);
      return;
    }
    g.textAlign = "left";
    let x = cx - w / 2 + dx;
    for (const c of chars) {
      if (stroke) g.strokeText(c, x, y + dy);
      else g.fillText(c, x, y + dy);
      x += g.measureText(c).width + track * px;
    }
  };
  if (finish === "shade") {
    g.fillStyle = ink.second;
    const n = Math.max(2, Math.round(px * 0.055));
    for (let i = n; i > 0; i--) draw(i, i);
  }
  if (finish === "outline") {
    g.strokeStyle = ink.second;
    g.lineWidth = px * 0.13;
    draw(0, 0, true);
  }
  if (finish === "open") {
    g.strokeStyle = ink.ink;
    g.lineWidth = Math.max(1.5, px * 0.03);
    draw(0, 0, true);
  } else {
    g.fillStyle = ink.ink;
    draw(0, 0);
  }
  return { w, px };
}

/** Letters round the top of a circle. */
function arched(g: G, s: string, id: string, cx: number, base: number, w: number, h: number, ink: Inks, finish: Finish) {
  g.font = `100px ${family(id)}`;
  const chars = [...s];
  const len = chars.reduce((t, c) => t + g.measureText(c).width, 0) * 1.04;
  // A gentle arc: about 80 degrees of it.
  const span = 1.25;
  let px = Math.min(h * 0.62, (w * 100) / len);
  const R = (len * px) / 100 / span;
  if (R * (1 - Math.cos(span / 2)) + px > h) px *= 0.9;
  g.font = `${px}px ${family(id)}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  let a = -span / 2;
  for (const c of chars) {
    const cw = (g.measureText(c).width * 1.04) / R;
    g.save();
    g.translate(cx + Math.sin(a + cw / 2) * R, base + R - Math.cos(a + cw / 2) * R);
    g.rotate(a + cw / 2);
    if (finish === "outline" || finish === "shade") {
      g.strokeStyle = ink.second;
      g.lineWidth = px * 0.12;
      g.strokeText(c, 0, 0);
    }
    g.fillStyle = ink.ink;
    g.fillText(c, 0, 0);
    g.restore();
    a += cw;
  }
}

const caps = (s: string, id: string) => (FACES.find((f) => f.id === id)?.caps ? s.toUpperCase() : s);

/** Paints a logo into the box (x, y, w, h). `icon` draws the trade's picture, `tag` is what they say they do. */
export function drawLogo(g: G, name: string, tag: string, l: Logo, x: number, y: number, w: number, h: number, ink: Inks, icon: (cx: number, cy: number, size: number, color: string) => void) {
  const id = FACES[l.face].id;
  const small = SMALL[l.small];
  const { lead, main, minor } = parts(name);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const full = caps(name, id);
  const big = caps(lead && l.lay !== "stack" ? main : lead ? `${lead} ${main}` : main, id);
  const sub = (minor || tag).toUpperCase();
  const plain = { ...ink, second: ink.ink };
  const quiet = (s: string, sx: number, sy: number, mw: number, mh: number, c: Inks = plain) => put(g, s, small, sx, sy, mw, mh, c, "flat", 0.16);
  const rule = (x0: number, x1: number, ry: number, t: number, c = ink.ink) => {
    g.fillStyle = c;
    if (x1 > x0) g.fillRect(x0, ry - t / 2, x1 - x0, t);
  };
  switch (l.lay) {
    case "line":
      put(g, full, id, cx, cy, w * 0.96, h * 0.86, ink, l.finish);
      break;
    case "spaced":
      put(g, name.toUpperCase(), id, cx, cy, w * 0.96, h * 0.5, ink, "flat", 0.32);
      break;
    case "split": {
      put(g, big, id, cx, y + h * 0.37, w * 0.94, h * 0.62, ink, l.finish);
      const t = quiet(sub, cx, y + h * 0.86, w * 0.6, h * 0.13);
      if (l.small % 2) {
        rule(x + w * 0.05, cx - t.w / 2 - h * 0.1, y + h * 0.86, h * 0.02);
        rule(cx + t.w / 2 + h * 0.1, x + w * 0.95, y + h * 0.86, h * 0.02);
      }
      break;
    }
    case "side": {
      const words = sub.split(/ (?=[^·]*$)/);
      put(g, big, id, x + w * 0.36, cy, w * 0.66, h * 0.82, ink, l.finish);
      rule(x + w * 0.725, x + w * 0.73, cy, h * 0.6);
      words.slice(0, 2).forEach((s, i, a) => quiet(s, x + w * 0.865, cy + (i - (a.length - 1) / 2) * h * 0.3, w * 0.23, h * 0.18));
      break;
    }
    case "stack": {
      const ws = (minor ? big : full).split(" ");
      // The break that leaves the two lines closest in length.
      let cut = 1;
      for (let i = 1; i < ws.length; i++) if (Math.abs(ws.slice(0, i).join(" ").length - ws.slice(i).join(" ").length) < Math.abs(ws.slice(0, cut).join(" ").length - ws.slice(cut).join(" ").length)) cut = i;
      const [a, b] = [ws.slice(0, cut).join(" "), ws.slice(cut).join(" ") || caps(minor, id)];
      put(g, a, id, cx, y + h * 0.26, w * 0.9, h * 0.42, ink, l.finish);
      put(g, b, id, cx, y + h * 0.75, w * 0.9, h * 0.42, l.finish === "two" ? { ...ink, ink: ink.second } : ink, l.finish);
      break;
    }
    case "arch":
      arched(g, big, id, cx, y + h * 0.5, w * 0.92, h * 0.74, ink, l.finish);
      quiet(sub, cx, y + h * 0.85, w * 0.5, h * 0.13);
      break;
    case "oval":
      g.fillStyle = ink.ink;
      g.beginPath(); g.ellipse(cx, cy, w * 0.485, h * 0.48, 0, 0, 7); g.fill();
      g.strokeStyle = ink.field;
      g.lineWidth = h * 0.018;
      g.beginPath(); g.ellipse(cx, cy, w * 0.455, h * 0.44, 0, 0, 7); g.stroke();
      put(g, big, id, cx, y + h * 0.46, w * 0.78, h * 0.4, { ...ink, ink: ink.field }, "flat");
      quiet(sub, cx, y + h * 0.77, w * 0.44, h * 0.085, { ...ink, ink: ink.field });
      break;
    case "block":
      g.fillStyle = ink.ink;
      g.fillRect(x + w * 0.02, y + h * 0.08, w * 0.96, h * 0.84);
      put(g, full, id, cx, cy, w * 0.88, h * 0.56, { ...ink, ink: ink.field }, "flat");
      break;
    case "tiles": {
      const cs = [...main.toUpperCase().replace(/[^A-Z0-9 ]/g, "")];
      const n = cs.length;
      const s = Math.min((w * 0.98) / n, h * 0.92);
      cs.forEach((c, i) => {
        if (c === " ") return;
        const tx = cx + (i - (n - 1) / 2) * s;
        g.fillStyle = ink.ink;
        g.beginPath(); g.roundRect(tx - s * 0.46, cy - s * 0.46, s * 0.92, s * 0.92, l.small % 2 ? s * 0.46 : s * 0.05); g.fill();
        put(g, c, id, tx, cy, s * 0.62, s * 0.55, { ...ink, ink: ink.field });
      });
      break;
    }
    case "mono": {
      const r = h * 0.44;
      const mx = x + r + w * 0.02;
      g.strokeStyle = ink.ink;
      g.lineWidth = h * 0.035;
      g.beginPath();
      if (l.small % 2) g.arc(mx, cy, r, 0, 7);
      else g.rect(mx - r, cy - r, r * 2, r * 2);
      g.stroke();
      put(g, main[0].toUpperCase(), id, mx, cy, r * 1.3, r * 1.15, ink);
      const left = mx + r + h * 0.2;
      put(g, full, id, (left + x + w * 0.98) / 2, cy, x + w * 0.98 - left, h * 0.62, ink, l.finish);
      break;
    }
    case "icon": {
      icon(x + h * 0.5, cy, h * 0.88, ink.ink);
      const left = x + h * 1.1;
      put(g, full, id, (left + x + w * 0.98) / 2, cy, x + w * 0.98 - left, h * 0.7, ink, l.finish);
      break;
    }
    case "swash": {
      const t = put(g, big, id, cx, y + h * 0.4, w * 0.92, h * 0.68, ink, l.finish);
      const s = Math.max(t.w, w * 0.4) / 2;
      const sy = y + h * 0.82;
      g.fillStyle = l.finish === "shade" ? ink.second : ink.ink;
      g.beginPath();
      g.moveTo(cx - s * 0.9, sy);
      g.quadraticCurveTo(cx, sy - h * 0.1, cx + s * 1.02, sy - h * 0.05);
      g.quadraticCurveTo(cx, sy - h * 0.03, cx - s * 0.9, sy);
      g.fill();
      quiet(sub, cx + s * 0.25, y + h * 0.93, w * 0.5, h * 0.1);
      break;
    }
  }
}

/** One word down a sign: turned on its side, or a letter under a letter. Drawn along x, with the top of the sign at the left. */
export function drawTall(g: G, name: string, l: Logo, x: number, y: number, w: number, h: number, ink: Inks) {
  const id = FACES[l.face].id;
  const word = parts(name).main;
  const upright = word.length < 12 && FACES[l.face].hand !== "script";
  if (!upright) return void put(g, caps(word, id), id, x + w / 2, y + h / 2, w * 0.88, h * 0.62, ink, "flat", FACES[l.face].hand === "script" ? 0 : 0.06);
  const cs = [...word.toUpperCase()];
  const step = Math.min((w * 0.92) / cs.length, h * 0.95);
  cs.forEach((c, i) => {
    g.save();
    g.translate(x + w / 2 + (i - (cs.length - 1) / 2) * step, y + h / 2);
    g.rotate(-Math.PI / 2);
    put(g, c, id, 0, 0, h * 0.66, step * 0.74, ink);
    g.restore();
  });
}

/** Plain lettering for the buildings' own names. */
export function drawWords(g: G, s: string, id: string, cx: number, cy: number, w: number, h: number, color: string, track = 0, finish: Finish = "flat", second = color) {
  put(g, s, id, cx, cy, w, h, { ink: color, second, field: color }, finish, track);
}

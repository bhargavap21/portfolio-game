import * as THREE from "three";

/**
 * The clock and the weather, as plain numbers that the sky, the lights, the rain and the HUD read in
 * their own frame loops. Lighting advances it from the game clock (`live.t`), so it stops while paused.
 *
 * Time: `hour` runs 0..24. A whole day takes `dayMinutes` real minutes of play (24 by default, so one
 * game hour per minute). The game opens in late morning, so the first thing a visitor sees is daylight.
 * T fast-forwards to the next part of the day; `?tod=` sets it (a name, or an hour such as 14.5);
 * `?clock=local` follows the visitor's own clock instead.
 *
 * Weather: each kind is a set of targets the live values ease toward over about half a minute, so a
 * change of weather rolls in rather than switching. In auto mode a new kind is picked every few minutes.
 */

export type WeatherKind = "clear" | "cloudy" | "overcast" | "rain" | "storm" | "fog";
export const WEATHERS: WeatherKind[] = ["clear", "cloudy", "overcast", "rain", "storm", "fog"];

export type WeatherState = {
  /** 0..1 sky covered by cloud. */
  cover: number;
  /** 0..1 how grey and heavy the cloud is: dims the sun, flattens shadows. */
  gloom: number;
  /** 0..1 falling rain. */
  rain: number;
  /** 0..1 lightning chance. */
  storm: number;
  /** 0..1 ground fog: pulls the fog in close. */
  mist: number;
};

const PRESETS: Record<WeatherKind, WeatherState> = {
  clear: { cover: 0.24, gloom: 0, rain: 0, storm: 0, mist: 0 },
  cloudy: { cover: 0.5, gloom: 0.15, rain: 0, storm: 0, mist: 0 },
  overcast: { cover: 0.9, gloom: 0.55, rain: 0, storm: 0, mist: 0.15 },
  rain: { cover: 1, gloom: 0.75, rain: 0.65, storm: 0, mist: 0.3 },
  storm: { cover: 1, gloom: 0.92, rain: 1, storm: 1, mist: 0.35 },
  fog: { cover: 0.7, gloom: 0.4, rain: 0, storm: 0, mist: 1 },
};

/** What auto weather may turn into next, with weights: mostly fair, rain comes after cloud. */
const NEXT: Record<WeatherKind, [WeatherKind, number][]> = {
  clear: [["clear", 3], ["cloudy", 3], ["fog", 0.6]],
  cloudy: [["clear", 3], ["cloudy", 1], ["overcast", 2]],
  overcast: [["cloudy", 2], ["rain", 2.5], ["fog", 0.8]],
  rain: [["overcast", 2], ["storm", 1], ["cloudy", 1]],
  storm: [["rain", 3], ["overcast", 1]],
  fog: [["clear", 2], ["cloudy", 2]],
};

/** Named parts of the day, for T and `?tod=`. */
export const PHASES: { name: string; hour: number }[] = [
  { name: "dawn", hour: 6.6 },
  { name: "day", hour: 12.5 },
  { name: "sunset", hour: 18 },
  { name: "night", hour: 22.5 },
];

export const atmos = {
  hour: 10.5,
  dayMinutes: 24,
  /** Follow the visitor's local clock instead of the game clock. */
  local: false,
  /** Fast-forward target: the hour T asked for, reached at a few game hours per second. */
  skipTo: null as number | null,
  kind: "clear" as WeatherKind,
  auto: true,
  /** Live, eased weather. */
  w: { ...PRESETS.clear },
  /** 0..1 how wet the ground is: follows rain up quickly and dries slowly. */
  wet: 0,
  /** 0..1 lightning flash, decays in a fraction of a second. */
  flash: 0,
  /** Game time of the next automatic weather change. */
  nextChange: 150,
  /** Game time of the next lightning strike. */
  nextStrike: 0,
};

const rand = Math.random;

export function setWeather(kind: WeatherKind | "auto") {
  if (kind === "auto") {
    atmos.auto = true;
    return;
  }
  atmos.auto = false;
  atmos.kind = kind;
}

export function cycleWeather() {
  // auto -> clear -> cloudy -> ... -> fog -> auto
  if (atmos.auto) return setWeather(WEATHERS[0]);
  const i = WEATHERS.indexOf(atmos.kind);
  setWeather(i === WEATHERS.length - 1 ? "auto" : WEATHERS[i + 1]);
}

/** Settle the weather at once (no easing): for links that ask for it and for screenshots. */
export function snapWeather() {
  Object.assign(atmos.w, PRESETS[atmos.kind]);
  atmos.wet = atmos.w.rain > 0.08 ? 1 : 0;
}

/** Jump the clock: to the next named part of the day, fast-forwarding through the hours between. */
export function skipTime() {
  atmos.local = false;
  const h = atmos.skipTo ?? atmos.hour;
  const next = PHASES.find((p) => p.hour > h + 0.25) ?? PHASES[0];
  atmos.skipTo = next.hour;
}

/** How many real minutes of play a whole day takes. */
export const atmosDay = (minutes: number) => (atmos.dayMinutes = minutes);

/** Set the clock at once: a phase name or an hour. Returns false if it reads as neither. */
export function setTime(v: string) {
  if (v === "local") {
    atmos.local = true;
    return true;
  }
  const phase = PHASES.find((p) => p.name === v);
  const h = phase ? phase.hour : Number(v);
  if (!Number.isFinite(h)) return false;
  atmos.hour = ((h % 24) + 24) % 24;
  atmos.skipTo = null;
  atmos.local = false;
  return true;
}

function pickNext(k: WeatherKind): WeatherKind {
  const opts = NEXT[k];
  let r = rand() * opts.reduce((s, [, w]) => s + w, 0);
  for (const [o, w] of opts) if ((r -= w) <= 0) return o;
  return opts[0][0];
}

const ease = (cur: number, target: number, k: number) => cur + (target - cur) * k;

/** Advance clock and weather by dt game seconds (t is the game clock). */
export function stepAtmosphere(dt: number, t: number) {
  // Clock.
  if (atmos.local) {
    const d = new Date();
    atmos.hour = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  } else if (atmos.skipTo != null) {
    const target = atmos.skipTo < atmos.hour ? atmos.skipTo + 24 : atmos.skipTo;
    const h = Math.min(target, atmos.hour + dt * 4);
    atmos.hour = h % 24;
    if (h >= target) atmos.skipTo = null;
  } else {
    atmos.hour = (atmos.hour + (dt * 24) / (atmos.dayMinutes * 60)) % 24;
  }

  // Weather.
  if (atmos.auto && t >= atmos.nextChange) {
    atmos.kind = pickNext(atmos.kind);
    atmos.nextChange = t + 120 + rand() * 180;
  }
  const p = PRESETS[atmos.kind];
  const k = 1 - Math.exp(-dt / 9); // ~30 s to settle
  const w = atmos.w;
  w.cover = ease(w.cover, p.cover, k);
  w.gloom = ease(w.gloom, p.gloom, k);
  // Rain starts after the cloud has gathered, and stops before it clears.
  w.rain = ease(w.rain, p.rain * THREE.MathUtils.smoothstep(w.gloom, 0.45, 0.7), k * 1.5);
  w.storm = ease(w.storm, p.storm, k);
  w.mist = ease(w.mist, p.mist, k);
  // The ground soaks through in a quarter of a minute of rain and takes over a minute to dry.
  const wetTarget = w.rain > 0.08 ? 1 : 0;
  atmos.wet = ease(atmos.wet, wetTarget, 1 - Math.exp(-dt / (wetTarget > atmos.wet ? 12 : 70)));

  // Lightning: a strike is two or three quick pulses.
  atmos.flash *= Math.exp(-dt * 9);
  if (w.storm > 0.5 && t >= atmos.nextStrike) {
    atmos.flash = 1;
    atmos.nextStrike = t + (rand() < 0.35 ? 0.12 + rand() * 0.15 : 5 + rand() * 12);
    onStrike?.();
  }
}

let onStrike: (() => void) | null = null;
export const setStrikeHandler = (f: (() => void) | null) => (onStrike = f);

/** The label the HUD shows for the weather. */
export const weatherLabel = () => (atmos.auto ? `${cap(atmos.kind)} (auto)` : cap(atmos.kind));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export const clockLabel = (h = atmos.hour) => {
  const m = Math.floor((h % 1) * 60);
  return `${String(Math.floor(h)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

/* ---------- Sun and moon ---------- */

const TILT = THREE.MathUtils.degToRad(32);
/**
 * Where the sun is at an hour: it rises in the east (+x) at 6:00, stands highest a little after noon
 * (about 58 degrees, over the
 * shoulder of someone standing at the spawn looking at the house) and sets in the west at 18:30.
 */
export function sunDirection(hour: number, out = new THREE.Vector3()) {
  return fromAngle(sunAngle(hour), out);
}

/** The moon: across the sky from the sun, a little off so it isn't a mirror image. */
export function moonDirection(hour: number, out = new THREE.Vector3()) {
  fromAngle(sunAngle(hour) + Math.PI + 0.12, out);
  return out.set(out.x, out.y * 0.92, out.z + 0.2).normalize();
}

/** 0 at sunrise, PI at sunset, 2 PI at the next sunrise: 12.5 hours of day, 11.5 of night. */
function sunAngle(hour: number) {
  const h = (((hour - 6) % 24) + 24) % 24;
  return h < 12.5 ? (h / 12.5) * Math.PI : Math.PI + ((h - 12.5) / 11.5) * Math.PI;
}

/** The sun's path turned about the vertical, so midday light rakes across the spawn view instead of flattening it. */
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(70));
const fromAngle = (a: number, out: THREE.Vector3) =>
  out.set(Math.cos(a), Math.sin(a) * Math.cos(TILT), Math.sin(a) * Math.sin(TILT) + 0.12).normalize().applyQuaternion(TURN);

/* ---------- Colour ramps by sun height ---------- */

type Stop = [number, number[]];
/** Piecewise-linear ramp over sun elevation (sin of the angle above the horizon). */
function ramp(stops: Stop[], e: number, out: number[] = []) {
  if (e <= stops[0][0]) return copy(stops[0][1], out);
  for (let i = 1; i < stops.length; i++) {
    const [e1, v1] = stops[i];
    if (e <= e1) {
      const [e0, v0] = stops[i - 1];
      const f = (e - e0) / (e1 - e0);
      for (let j = 0; j < v0.length; j++) out[j] = v0[j] + (v1[j] - v0[j]) * f;
      out.length = v0.length;
      return out;
    }
  }
  return copy(stops[stops.length - 1][1], out);
}
const copy = (a: number[], out: number[]) => {
  for (let j = 0; j < a.length; j++) out[j] = a[j];
  out.length = a.length;
  return out;
};

// Linear RGB. Picked by eye against reference photos of clear days, golden hour and city nights.
export const RAMPS = {
  zenith: [
    [-0.3, [0.004, 0.007, 0.02]],
    [-0.12, [0.02, 0.035, 0.1]],
    [-0.02, [0.07, 0.1, 0.25]],
    [0.06, [0.16, 0.26, 0.55]],
    [0.25, [0.1, 0.26, 0.75]],
    [0.8, [0.08, 0.22, 0.72]],
  ] as Stop[],
  horizon: [
    [-0.3, [0.012, 0.016, 0.035]],
    [-0.12, [0.09, 0.08, 0.16]],
    [-0.03, [0.45, 0.22, 0.16]],
    [0.03, [0.95, 0.5, 0.25]],
    [0.12, [0.85, 0.72, 0.6]],
    [0.3, [0.5, 0.66, 0.9]],
    [0.8, [0.46, 0.64, 0.92]],
  ] as Stop[],
  sun: [
    [-0.05, [1.0, 0.35, 0.12]],
    [0.04, [1.0, 0.5, 0.22]],
    [0.15, [1.0, 0.76, 0.5]],
    [0.35, [1.0, 0.93, 0.84]],
    [0.8, [1.0, 0.97, 0.93]],
  ] as Stop[],
  /** [direct sun, hemisphere sky light, environment (sky reflections and fill), exposure] */
  light: [
    [-0.3, [0, 0.45, 0.55, 1.35]],
    [-0.1, [0, 0.42, 0.6, 1.3]],
    [-0.02, [0, 0.36, 0.75, 1.15]],
    [0.05, [1.1, 0.42, 0.85, 1.05]],
    [0.2, [2.6, 0.42, 0.8, 1.0]],
    [0.5, [3.5, 0.45, 0.8, 1.0]],
    [0.8, [3.8, 0.48, 0.8, 1.0]],
  ] as Stop[],
  hemiSky: [
    [-0.2, [0.16, 0.21, 0.38]],
    [-0.02, [0.3, 0.3, 0.5]],
    [0.05, [0.9, 0.7, 0.6]],
    [0.3, [0.75, 0.85, 1.0]],
  ] as Stop[],
  hemiGround: [
    [-0.2, [0.05, 0.055, 0.07]],
    [0.05, [0.3, 0.24, 0.2]],
    [0.3, [0.42, 0.38, 0.32]],
  ] as Stop[],
};
export { ramp };

// Playtests set the clock and weather from the console without reloading.
if (typeof window !== "undefined") Object.assign(window, { __atmos: { atmos, setTime, setWeather, snapWeather } });

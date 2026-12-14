import { create } from "zustand";

export type Interactable = {
  id: string;
  title: string;
  /** "resume" opens the whole resume, otherwise a content ref like "projects:velora". */
  ref: string;
  x: number;
  z: number;
};

/** A pedestrian you are talking to (or who reacted to you): what they say and until when (game time). */
export type Talk = { npc: number; text: string; until: number };

export type Overlay = "map" | "journal" | "help" | "credits" | "pause" | null;
export type TimeOfDay = "day" | "sunset" | "night";

type GameState = {
  started: boolean;
  overlay: Overlay;
  /** Fast-travel request, consumed by the player on its next frame. */
  teleport: { x: number; z: number } | null;
  camFar: boolean;
  nearby: Interactable | null;
  /** Index of the pedestrian close enough to talk to, when no site is nearer. */
  nearNpc: number | null;
  talk: Talk | null;
  openRef: string | null;
  /** Throttled copy of the player's position, for HUD and streaming. */
  player: { x: number; z: number; yaw: number; heading: number };
  chunk: [number, number];
  visited: string[];
  /** Coarse part of the day, from the sun's height (greetings, headlights). Written by Lighting. */
  tod: TimeOfDay;
  /** The HUD's clock ("14:30") and weather label, written by Lighting as they change. */
  clock: string;
  weather: string;
  /** The car being driven, by id, or null on foot. */
  driving: string | null;
  /** The car close enough to get into. */
  nearCar: string | null;
  setDriving: (id: string | null) => void;
  setNearCar: (id: string | null) => void;
  setSky: (s: { clock: string; weather: string; tod: TimeOfDay }) => void;
  start: () => void;
  setOverlay: (o: Overlay) => void;
  travel: (x: number, z: number) => void;
  clearTeleport: () => void;
  toggleCam: () => void;
  setNearby: (i: Interactable | null) => void;
  setNearNpc: (i: number | null) => void;
  say: (t: Talk | null) => void;
  open: (ref: string | null) => void;
  setPlayer: (p: GameState["player"]) => void;
  setChunk: (c: [number, number]) => void;
  visit: (id: string) => void;
};

export const useGame = create<GameState>((set) => ({
  started: false,
  overlay: null,
  teleport: null,
  camFar: false,
  nearby: null,
  nearNpc: null,
  talk: null,
  openRef: null,
  player: { x: 0, z: 10, yaw: 0, heading: 0 },
  chunk: [0, 0],
  visited: [],
  tod: "day",
  clock: "10:30",
  weather: "Clear (auto)",
  driving: null,
  nearCar: null,
  setDriving: (driving) => set({ driving }),
  setNearCar: (nearCar) => set({ nearCar }),
  setSky: (sky) => set(sky),
  start: () => set({ started: true }),
  setOverlay: (overlay) => set({ overlay, openRef: null }),
  travel: (x, z) => set({ teleport: { x, z }, overlay: null, openRef: null }),
  clearTeleport: () => set({ teleport: null }),
  toggleCam: () => set((s) => ({ camFar: !s.camFar })),
  setNearby: (nearby) => set({ nearby }),
  setNearNpc: (nearNpc) => set({ nearNpc }),
  say: (talk) => set({ talk }),
  open: (openRef) => set({ openRef, overlay: null }),
  setPlayer: (player) => set({ player }),
  setChunk: (chunk) => set({ chunk }),
  visit: (id) => set((s) => (s.visited.includes(id) ? s : { visited: [...s.visited, id] })),
}));

// For automated playtests: drive the game (travel, talk) without a mouse.
if (typeof window !== "undefined") Object.assign(window, { __store: useGame });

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
export const TIMES: TimeOfDay[] = ["day", "sunset", "night"];

type GameState = {
  started: boolean;
  overlay: Overlay;
  /** Fast-travel request, consumed by the player on its next frame. */
  teleport: { x: number; z: number } | null;
  camFar: boolean;
  nearby: Interactable | null;
  /** Index of the pedestrian close enough to talk to, when no site is nearer. */
  nearNpc: number | null;
  /** A free seat in reach (bench, chair), when nothing nearer; and whether the player is sitting. */
  nearSeat: string | null;
  seated: boolean;
  talk: Talk | null;
  openRef: string | null;
  /** Throttled copy of the player's position, for HUD and streaming. */
  player: { x: number; z: number; yaw: number; heading: number };
  chunk: [number, number];
  visited: string[];
  tod: TimeOfDay;
  /** The car being driven, by id, or null on foot. */
  driving: string | null;
  /** The car close enough to get into. */
  nearCar: string | null;
  setDriving: (id: string | null) => void;
  setNearCar: (id: string | null) => void;
  setTod: (t: TimeOfDay) => void;
  cycleTod: () => void;
  start: () => void;
  setOverlay: (o: Overlay) => void;
  travel: (x: number, z: number) => void;
  clearTeleport: () => void;
  toggleCam: () => void;
  setNearby: (i: Interactable | null) => void;
  setNearNpc: (i: number | null) => void;
  setNearSeat: (id: string | null) => void;
  setSeated: (seated: boolean) => void;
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
  nearSeat: null,
  seated: false,
  talk: null,
  openRef: null,
  player: { x: 0, z: 10, yaw: 0, heading: 0 },
  chunk: [0, 0],
  visited: [],
  tod: "sunset",
  driving: null,
  nearCar: null,
  setDriving: (driving) => set({ driving }),
  setNearCar: (nearCar) => set({ nearCar }),
  setTod: (tod) => set({ tod }),
  cycleTod: () => set((s) => ({ tod: TIMES[(TIMES.indexOf(s.tod) + 1) % TIMES.length] })),
  start: () => set({ started: true }),
  setOverlay: (overlay) => set({ overlay, openRef: null }),
  travel: (x, z) => set({ teleport: { x, z }, overlay: null, openRef: null }),
  clearTeleport: () => set({ teleport: null }),
  toggleCam: () => set((s) => ({ camFar: !s.camFar })),
  setNearby: (nearby) => set({ nearby }),
  setNearNpc: (nearNpc) => set({ nearNpc }),
  setNearSeat: (nearSeat) => set({ nearSeat }),
  setSeated: (seated) => set({ seated }),
  say: (talk) => set({ talk }),
  open: (openRef) => set({ openRef, overlay: null }),
  setPlayer: (player) => set({ player }),
  setChunk: (chunk) => set({ chunk }),
  visit: (id) => set((s) => (s.visited.includes(id) ? s : { visited: [...s.visited, id] })),
}));

// For automated playtests: drive the game (travel, talk) without a mouse.
if (typeof window !== "undefined") Object.assign(window, { __store: useGame });

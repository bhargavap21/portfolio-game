import { create } from "zustand";

export type Interactable = {
  kind: "read";
  id: string;
  title: string;
  /** "resume" opens the whole resume, otherwise a content ref like "projects:velora". */
  ref: string;
  x: number;
  z: number;
};

type StreetTarget = { id: string; x: number; z: number };
export type Bench = StreetTarget & { kind: "bench"; yaw: number };
export type Vehicle = StreetTarget & { kind: "car"; yaw: number; speed: number };
export type Door = StreetTarget & { kind: "door"; prompt: string; toggle: () => void };
export type Neighbor = StreetTarget & { kind: "neighbor"; name: string; talk: () => void };
export type Interaction = Neighbor | Interactable | Bench | Vehicle | Door;
export type Activity = Bench | Vehicle;

export type Overlay = "map" | "journal" | "help" | "pause" | null;

type GameState = {
  started: boolean;
  overlay: Overlay;
  /** Fast-travel request, consumed by the player on its next frame. */
  teleport: { x: number; z: number } | null;
  camFar: boolean;
  nearby: Interaction | null;
  activity: Activity | null;
  interactionRequested: boolean;
  interactionNotice: string | null;
  openRef: string | null;
  /** Throttled copy of the player's position, for HUD and streaming. */
  player: { x: number; z: number; yaw: number; heading: number };
  chunk: [number, number];
  visited: string[];
  start: () => void;
  setOverlay: (o: Overlay) => void;
  travel: (x: number, z: number) => void;
  clearTeleport: () => void;
  toggleCam: () => void;
  setNearby: (i: Interaction | null) => void;
  setActivity: (activity: Activity | null) => void;
  requestInteraction: () => void;
  clearInteraction: () => void;
  setInteractionNotice: (notice: string) => void;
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
  activity: null,
  interactionRequested: false,
  interactionNotice: null,
  openRef: null,
  player: { x: 0, z: 10, yaw: 0, heading: 0 },
  chunk: [0, 0],
  visited: [],
  start: () => set({ started: true }),
  setOverlay: (overlay) => set({ overlay, openRef: null, interactionRequested: false, interactionNotice: null }),
  travel: (x, z) => set({ teleport: { x, z }, overlay: null, openRef: null, nearby: null, interactionRequested: false, interactionNotice: null }),
  clearTeleport: () => set({ teleport: null }),
  toggleCam: () => set((s) => ({ camFar: !s.camFar })),
  setNearby: (nearby) => set({ nearby, interactionNotice: null }),
  setActivity: (activity) => set({ activity, nearby: null, interactionNotice: null }),
  requestInteraction: () => set({ interactionRequested: true }),
  clearInteraction: () => set({ interactionRequested: false, interactionNotice: null }),
  setInteractionNotice: (interactionNotice) => set({ interactionNotice }),
  open: (openRef) => set({ openRef, overlay: null }),
  setPlayer: (player) => set({ player }),
  setChunk: (chunk) => set({ chunk }),
  visit: (id) => set((s) => (s.visited.includes(id) ? s : { visited: [...s.visited, id] })),
}));

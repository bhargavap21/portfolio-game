import { create } from "zustand";
import { tourStops } from "./tour";

export type Interactable = {
  id: string;
  title: string;
  /** "resume" opens the whole resume, otherwise a content ref like "projects:velora". */
  ref: string;
  /** What E does: read `ref` (the default), open and shut the door with this id, or buy something in the shop `ref`. */
  action?: "read" | "door" | "shop";
  x: number;
  z: number;
  /** Floor height, for things upstairs: only reachable from that floor. */
  y?: number;
};

const OUTFIT_KEY = "pg-outfit";
const savedOutfit = () => {
  try {
    return (typeof window !== "undefined" && window.localStorage.getItem(OUTFIT_KEY)) || "classic";
  } catch {
    return "classic";
  }
};

/** A pedestrian you are talking to (or who reacted to you): what they say and until when (game time). */
export type Talk = { npc: number; text: string; until: number };

export type Overlay = "map" | "journal" | "help" | "credits" | "pause" | null;
export type TimeOfDay = "day" | "sunset" | "night";

type GameState = {
  started: boolean;
  /** There is ground to walk on: the loading screen is gone. The rest of the city may still be coming in. */
  ready: boolean;
  /** How many stages of the world are in place (components/game/Stages.tsx). */
  stage: number;
  /** The guided tour (Tour.tsx): which stop, and whether it moves on by itself. Null in free roam. */
  tour: { stop: number; playing: boolean } | null;
  overlay: Overlay;
  /** Fast-travel request, consumed by the player on its next frame. */
  teleport: { x: number; z: number; y?: number; yaw?: number } | null;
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
  /** Coarse part of the day, from the sun's height (greetings, headlights). Written by Lighting. */
  tod: TimeOfDay;
  /** The HUD's clock ("14:30") and weather label, written by Lighting as they change. */
  clock: string;
  weather: string;
  /** The car being driven, by id, or null on foot. */
  driving: string | null;
  /** The car close enough to get into. */
  nearCar: string | null;
  /** The outfit the player wears (an id from components/game/outfits.ts), kept in localStorage. */
  outfit: string;
  /** The closet's outfit picker is open (the game keeps running, so you see yourself change). */
  wardrobe: boolean;
  setOutfit: (id: string) => void;
  setWardrobe: (open: boolean) => void;
  setDriving: (id: string | null) => void;
  setNearCar: (id: string | null) => void;
  setSky: (s: { clock: string; weather: string; tod: TimeOfDay }) => void;
  start: () => void;
  setReady: () => void;
  setStage: (stage: number) => void;
  /** Go to a stop of the tour, starting it if need be. */
  tourTo: (stop: number, playing?: boolean) => void;
  tourPlay: (playing: boolean) => void;
  endTour: () => void;
  setOverlay: (o: Overlay) => void;
  travel: (x: number, z: number, y?: number, yaw?: number) => void;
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
  ready: false,
  stage: 0,
  tour: null,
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
  tod: "day",
  clock: "10:30",
  weather: "Clear (auto)",
  driving: null,
  nearCar: null,
  outfit: savedOutfit(),
  wardrobe: false,
  setOutfit: (outfit) => {
    try {
      window.localStorage.setItem(OUTFIT_KEY, outfit);
    } catch {}
    set({ outfit });
  },
  setWardrobe: (wardrobe) => set({ wardrobe }),
  setDriving: (driving) => set({ driving }),
  setNearCar: (nearCar) => set({ nearCar }),
  setSky: (sky) => set(sky),
  start: () => set({ started: true }),
  setReady: () => set({ ready: true }),
  setStage: (stage) => set({ stage }),
  tourTo: (stop, playing) =>
    set((s) => {
      const at = tourStops[Math.max(0, Math.min(tourStops.length - 1, stop))];
      return {
        started: true,
        tour: { stop: tourStops.indexOf(at), playing: playing ?? s.tour?.playing ?? true },
        teleport: { x: at.stand[0], z: at.stand[1], yaw: 0 },
        overlay: null,
        openRef: null,
        wardrobe: false,
        visited: at.site && !s.visited.includes(at.site) ? [...s.visited, at.site] : s.visited,
      };
    }),
  tourPlay: (playing) => set((s) => (s.tour ? { tour: { ...s.tour, playing } } : s)),
  endTour: () => set({ tour: null }),
  setOverlay: (overlay) => set({ overlay, openRef: null, wardrobe: false }),
  travel: (x, z, y, yaw) => set({ teleport: { x, z, y, yaw }, tour: null, overlay: null, openRef: null }),
  clearTeleport: () => set({ teleport: null }),
  toggleCam: () => set((s) => ({ camFar: !s.camFar })),
  setNearby: (nearby) => set({ nearby }),
  setNearNpc: (nearNpc) => set({ nearNpc }),
  setNearSeat: (nearSeat) => set({ nearSeat }),
  setSeated: (seated) => set({ seated }),
  say: (talk) => set({ talk }),
  // The closet is not a page to read: it opens the outfit picker instead.
  open: (openRef) => set(openRef === "wardrobe" ? { wardrobe: true, overlay: null } : { openRef, overlay: null }),
  setPlayer: (player) => set({ player }),
  setChunk: (chunk) => set({ chunk }),
  visit: (id) => set((s) => (s.visited.includes(id) ? s : { visited: [...s.visited, id] })),
}));

// For automated playtests: drive the game (travel, talk) without a mouse.
if (typeof window !== "undefined") Object.assign(window, { __store: useGame });

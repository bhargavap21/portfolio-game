"use client";
import { Suspense, useEffect, useMemo } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { KeyboardControls, type KeyboardControlsEntry } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { useGame, type Overlay } from "@/lib/store";
import { tourStops } from "@/lib/tour";
import City from "./City";
import Grass from "./Grass";
import Home from "./Home";
import Neighborhood from "./Neighborhood";
import Wardrobe from "./Wardrobe";
import Pois from "./Pois";
import Player from "./Player";
import Traffic from "./Traffic";
import Outdoors from "./Outdoors";
import Pedestrians from "./Pedestrians";
import Hud from "./Hud";
import Effects from "./Effects";
import Lighting from "./Lighting";
import Weather from "./Weather";
import { WEATHERS, atmosDay, cycleWeather, setTime, setWeather, snapWeather, skipTime, type WeatherKind } from "./atmosphere";
import Loading from "./Loading";
import ShopMenu from "./buildings/ShopMenu";
import { openShop } from "./buildings/shopping";
import ContactBooth from "./ContactBooth";
import Cars from "./Cars";
import { engineSound } from "./engineSound";
import { LOW, budget, doors } from "./shared";
import { talkTo } from "./npcTalk";
import { startTour } from "./Tour";
import { requestSit, seatsNear, sitting } from "./seats";

export default function Game() {
  const keyMap = useMemo<KeyboardControlsEntry[]>(
    () => [
      { name: "forward", keys: ["KeyW", "ArrowUp"] },
      { name: "back", keys: ["KeyS", "ArrowDown"] },
      { name: "left", keys: ["KeyA"] },
      { name: "right", keys: ["KeyD"] },
      { name: "turnLeft", keys: ["ArrowLeft"] },
      { name: "turnRight", keys: ["ArrowRight"] },
      { name: "jump", keys: ["Space"] },
      { name: "sprint", keys: ["ShiftLeft", "ShiftRight"] },
    ],
    [],
  );

  // Links and playtests: `?tod=dawn|day|sunset|night|local` or an hour (`?tod=14.5`),
  // `?weather=clear|cloudy|overcast|rain|storm|fog|auto`, `?day=<minutes a whole day takes>`.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tod");
    if (t) setTime(t);
    const w = q.get("weather");
    if (w && (w === "auto" || (WEATHERS as string[]).includes(w))) {
      setWeather(w as WeatherKind | "auto");
      snapWeather();
    }
    const day = Number(q.get("day"));
    if (day > 0) atmosDay(day);
    // `/?tour` starts the guided tour straight away (the resume page links to it).
    if (q.has("tour")) startTour();
  }, []);

  // Shortcuts. Each overlay key toggles its overlay; Esc closes whatever is open, else pauses.
  useEffect(() => {
    const toggle = (o: Overlay) => {
      const s = useGame.getState();
      s.setOverlay(s.overlay === o ? null : o);
      if (o) document.exitPointerLock?.();
    };
    const onKey = (e: KeyboardEvent) => {
      const s = useGame.getState();
      if (!s.started || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      // In a car these keys belong to driving (gears, camera, reset).
      if (s.driving && (e.code === "KeyE" || e.code === "KeyR" || e.code === "KeyC" || e.code === "KeyQ")) return;
      // On the tour: arrows change stop, Space holds it, E opens the full text, Esc hands you the controls.
      if (s.tour && !s.openRef && !s.overlay) {
        const { stop, playing } = s.tour;
        const act = {
          ArrowRight: () => s.tourTo(stop + 1),
          ArrowLeft: () => s.tourTo(stop - 1),
          Space: () => s.tourPlay(!playing),
          KeyE: () => s.open(tourStops[stop].ref),
          Escape: () => s.endTour(),
        }[e.code];
        if (act) {
          e.preventDefault(); // Space would also press whichever button has focus
          return act();
        }
      }
      switch (e.code) {
        case "KeyE":
          if (s.openRef) s.open(null);
          else if (s.nearby?.action === "door" && !s.overlay) {
            const d = doors.get(s.nearby.id);
            if (d) d.want = !d.want;
          } else if (s.nearby?.action === "shop" && !s.overlay) openShop(s.nearby.ref);
          else if (s.nearby && !s.overlay) {
            s.visit(s.nearby.id);
            s.open(s.nearby.ref);
            document.exitPointerLock?.();
          } else if (s.seated) sitting.stand = true;
          else if (s.nearNpc != null && !s.overlay) talkTo(s.nearNpc);
          else if (s.nearSeat && !s.overlay) {
            const seat = seatsNear(s.player.x, s.player.z, 3).find((x) => x.id === s.nearSeat);
            if (seat) requestSit(seat);
          }
          break;
        case "KeyR":
          if (s.openRef === "resume") s.open(null);
          else {
            s.open("resume");
            document.exitPointerLock?.();
          }
          break;
        case "KeyM":
          toggle("map");
          break;
        case "KeyJ":
          toggle("journal");
          break;
        case "KeyH":
        case "Slash":
          toggle("help");
          break;
        case "KeyC":
          s.toggleCam();
          break;
        case "KeyT":
          skipTime();
          break;
        case "KeyY":
          cycleWeather();
          break;
        case "KeyI":
          toggle("credits");
          break;
        case "Escape":
          if (s.openRef) s.open(null);
          else if (s.overlay) s.setOverlay(null);
          else toggle("pause");
          break;
      }
    };
    // Switching tabs or windows pauses the game.
    const onAway = () => {
      const s = useGame.getState();
      if (s.started && !s.overlay && !s.openRef) s.setOverlay("pause");
    };
    const onVis = () => document.hidden && onAway();
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onAway);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onAway);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // The world stands still while the game is paused or you're reading.
  const frozen = useGame((s) => s.overlay !== null || s.openRef !== null);
  const driving = useGame((s) => s.driving);
  useEffect(() => engineSound.setMuted(frozen || !driving), [frozen, driving]);

  return (
    <div className="game">
      <KeyboardControls map={keyMap}>
        <Canvas
          frameloop={frozen ? "never" : "always"}
          shadows
          dpr={budget.dpr}
          camera={{ fov: 60, near: 0.1, far: 1100, position: [0, 6, 22] }}
          gl={{ antialias: LOW, powerPreference: "high-performance", stencil: false }}
          onCreated={({ gl, scene, camera }) => {
            Object.assign(window, { __three: { gl, scene, camera } }); // for scripts/room-shots.cjs and dump-rooms.cjs
            // With post-processing on, tone mapping happens in the last effect instead.
            gl.toneMapping = LOW ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
          }}
        >
          <Lighting shadowSize={budget.shadowSize} />
          <Weather drops={budget.rain} />
          <Suspense fallback={null}>
            <Physics gravity={[0, -20, 0]} timeStep={1 / 60} paused={frozen}>
              <City />
              <Home />
              <Outdoors>
                {!LOW && <Grass />}
                <Neighborhood />
                <Traffic count={budget.traffic} />
              </Outdoors>
              <ContactBooth />
              <Cars />
              <Pois />
              <Pedestrians count={budget.crowd} />
              <Player />
            </Physics>
          </Suspense>
          {!LOW && <Effects />}
        </Canvas>
      </KeyboardControls>
      <Hud />
      <Wardrobe />
      <ShopMenu />
      <Loading />
    </div>
  );
}

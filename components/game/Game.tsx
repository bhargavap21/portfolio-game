"use client";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, KeyboardControls, Lightformer, type KeyboardControlsEntry } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { useGame, type Overlay } from "@/lib/store";
import City from "./City";
import Home from "./Home";
import CampusPassage from "./CampusPassage";
import Pois from "./Pois";
import Player from "./Player";
import Traffic from "./Traffic";
import Pedestrians from "./Pedestrians";
import Hud from "./Hud";
import { live } from "./shared";
import Effects from "./Effects";

/** `?q=low` skips post-processing for slow machines. */
const LOW = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("q") === "low";

// Bound full-screen post-processing cost on Retina and other high-DPI displays.
const MAX_RENDER_DPR = 1.15;

/** Drop pixel density when the browser misses the frame budget for a sustained stretch. */
function AdaptiveResolution() {
  const sample = useRef({ seconds: 0, frames: 0, slow: 0 });

  useFrame(({ viewport, setDpr }, delta) => {
    if (viewport.initialDpr <= 1 || delta <= 0) return;
    const stats = sample.current;
    if (delta > 0.20) {
      stats.seconds = stats.frames = stats.slow = 0;
      return;
    }
    stats.seconds += delta;
    stats.frames++;
    if (stats.seconds < 0.7) return;

    const fps = stats.frames / stats.seconds;
    stats.seconds = stats.frames = 0;
    stats.slow = fps < 57 ? stats.slow + 1 : 0;
    if (stats.slow < 2 || viewport.dpr <= 1) return;
    setDpr(Math.max(1, viewport.dpr - (fps < 49 ? 0.25 : 0.125)));
    stats.slow = 0;
  });

  return null;
}

const SUN = new THREE.Vector3(-0.46, 0.85, -0.38).normalize();

/** The shadow-casting sun follows the player, so shadows stay sharp wherever you walk. */
function Sun() {
  const light = useRef<THREE.DirectionalLight>(null);
  const nextShadow = useRef(0);
  useFrame(({ clock }) => {
    const l = light.current;
    if (!l) return;
    // Refresh shadows immediately on map travel, otherwise at 30 Hz.
    const teleported = l.target.position.distanceToSquared(live.pos) > 4;
    const now = clock.elapsedTime;
    if (!teleported && now + 0.001 < nextShadow.current) return;
    nextShadow.current = Math.max(nextShadow.current + 1 / 30, now);
    l.position.copy(live.pos).addScaledVector(SUN, 80);
    l.target.position.copy(live.pos);
    l.target.updateMatrixWorld();
    l.shadow.needsUpdate = true;
  });
  return (
    <directionalLight
      ref={light}
      color="#d8dde6"
      intensity={1.2}
      castShadow
      shadow-autoUpdate={false}
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-60}
      shadow-camera-right={60}
      shadow-camera-top={60}
      shadow-camera-bottom={-60}
      shadow-camera-far={220}
      shadow-bias={-0.0004}
    />
  );
}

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
      switch (e.code) {
        case "KeyE":
          if (s.openRef) s.open(null);
          else if (!s.overlay) {
            if (!s.activity && s.nearby?.kind === "read") {
              s.visit(s.nearby.id);
              s.open(s.nearby.ref);
              document.exitPointerLock?.();
            } else if (s.activity || s.nearby) s.requestInteraction();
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

  return (
    <div className="game">
      <KeyboardControls map={keyMap}>
        <Canvas
          frameloop={frozen ? "never" : "always"}
          shadows
          dpr={[1, MAX_RENDER_DPR]}
          camera={{ fov: 60, near: 0.1, far: 420, position: [0, 6, 22] }}
          gl={{ antialias: LOW, powerPreference: "high-performance", stencil: false }}
          onCreated={({ gl, scene }) => {
            // With post-processing on, tone mapping happens in the last effect instead.
            gl.toneMapping = LOW ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
            gl.toneMappingExposure = 1;
            scene.fog = new THREE.FogExp2("#9aa3b0", 0.012);
          }}
        >
          <AdaptiveResolution />
          <color attach="background" args={["#aab4c3"]} />
          <hemisphereLight args={["#aab4c3", "#3d3f45", 0.9]} />
          <ambientLight intensity={0.35} />
          <Sun />
          {/* A daylight studio for reflections: no HDR download, glass towers still catch the light. */}
          <Environment resolution={128} frames={1}>
            <Lightformer form="rect" intensity={2.5} color="#d6deea" position={[-30, 8, -40]} scale={[60, 12, 1]} />
            <Lightformer form="rect" intensity={1.2} color="#dce7f2" position={[0, 40, 0]} rotation-x={Math.PI / 2} scale={[80, 80, 1]} />
            <Lightformer form="rect" intensity={0.6} color="#b8c2cd" position={[40, 5, 30]} scale={[40, 8, 1]} />
          </Environment>
          <Suspense fallback={null}>
            <Physics gravity={[0, -20, 0]} timeStep="vary" paused={frozen}>
              <City />
              <Home />
              <Pois />
              <CampusPassage />
              <Traffic />
              <Pedestrians />
              <Player />
            </Physics>
          </Suspense>
          {!LOW && <Effects />}
        </Canvas>
      </KeyboardControls>
      <Hud />
    </div>
  );
}

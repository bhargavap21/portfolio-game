"use client";
import { cycleWeather, skipTime } from "./atmosphere";
import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store";
import { doors, touch } from "./shared";
import { bikeOf, carTouch } from "./vehicles";
import { TouchDrive } from "./DriveHud";
import { enterCar } from "./Cars";
import { talkTo } from "./npcTalk";
import { openShop } from "./buildings/shopping";
import { requestSit, seatsNear, sitting } from "./seats";

const R = 56; // stick travel in px

/**
 * Phone and tablet controls: a stick on the left to walk (push to the rim to run), drag anywhere on
 * the right to look, and buttons for the things keys do on a desktop.
 */
export default function TouchControls() {
  const [on, setOn] = useState(false);
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const look = useRef<{ x: number; y: number; id: number } | null>(null);
  const nearby = useGame((s) => s.nearby);
  const nearNpc = useGame((s) => s.nearNpc);
  const started = useGame((s) => s.started && !s.tour);
  const driving = useGame((s) => s.driving);
  const nearCar = useGame((s) => s.nearCar);
  const nearSeat = useGame((s) => s.nearSeat);
  const seated = useGame((s) => s.seated);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)").matches || new URLSearchParams(location.search).has("touch");
    setOn(coarse);
    touch.active = coarse;
    document.documentElement.classList.toggle("is-touch", coarse);
  }, []);

  if (!on || !started) return null;

  const stickDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    base.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    setKnob({ x: 0, y: 0 });
  };
  const stickMove = (e: React.PointerEvent) => {
    const b = base.current;
    if (!b || b.id !== e.pointerId) return;
    let dx = e.clientX - b.x;
    let dy = e.clientY - b.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    touch.mx = dx / R;
    carTouch.steer = dx / R;
    touch.my = dy / R;
    touch.run = d > R * 1.15;
    setKnob({ x: dx, y: dy });
  };
  const stickUp = () => {
    base.current = null;
    touch.mx = touch.my = 0;
    carTouch.steer = 0;
    touch.run = false;
    setKnob(null);
  };
  const lookDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    look.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const lookMove = (e: React.PointerEvent) => {
    const l = look.current;
    if (!l || l.id !== e.pointerId) return;
    touch.lookX += e.clientX - l.x;
    touch.lookY += e.clientY - l.y;
    l.x = e.clientX;
    l.y = e.clientY;
  };
  const lookUp = () => (look.current = null);
  const s = useGame.getState;

  return (
    <div className="touch">
      <div className="touch-look" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} />
      <div className="touch-stick" onPointerDown={stickDown} onPointerMove={stickMove} onPointerUp={stickUp} onPointerCancel={stickUp}>
        <div className="touch-ring" />
        <div className="touch-knob" style={knob ? { transform: `translate(${knob.x}px, ${knob.y}px)` } : undefined} />
      </div>
      {driving ? (
        <TouchDrive />
      ) : (
      <div className="touch-buttons">
        {nearCar && !nearby && (
          <button className="touch-btn primary" onClick={() => enterCar(nearCar)}>
            {bikeOf(nearCar) ? "Ride" : "Drive"}
          </button>
        )}
        {nearby && (
          <button
            className="touch-btn primary"
            onClick={() => {
              if (nearby.action === "door") {
                const d = doors.get(nearby.id);
                if (d) d.want = !d.want;
                return;
              }
              if (nearby.action === "shop") return openShop(nearby.ref);
              s().visit(nearby.id);
              s().open(nearby.ref);
            }}
          >
            {nearby.action === "door" ? "Door" : nearby.action === "shop" ? "Buy" : "Read"}
          </button>
        )}
        {!nearby && nearNpc != null && (
          <button className="touch-btn primary" onClick={() => talkTo(nearNpc)}>
            Talk
          </button>
        )}
        {!nearby && nearNpc == null && (nearSeat || seated) && (
          <button
            className="touch-btn primary"
            onClick={() => {
              if (seated) sitting.stand = true;
              else {
                const g = s();
                const seat = seatsNear(g.player.x, g.player.z, 3).find((x) => x.id === nearSeat);
                if (seat) requestSit(seat);
              }
            }}
          >
            {seated ? "Stand" : "Sit"}
          </button>
        )}
        <button className="touch-btn" onClick={() => s().setOverlay("map")}>
          Map
        </button>
        <button className="touch-btn" onClick={() => s().setOverlay("journal")}>
          Journal
        </button>
        <button className="touch-btn" onClick={skipTime}>
          Time
        </button>
        <button className="touch-btn" onClick={cycleWeather}>
          Weather
        </button>
      </div>
      )}
    </div>
  );
}

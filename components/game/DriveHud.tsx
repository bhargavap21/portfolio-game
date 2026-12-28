"use client";
import { useEffect, useRef } from "react";
import { useGame } from "@/lib/store";
import { CAM_NAMES, bikeOf, carTouch, currentSpec, drive } from "./vehicles";
import { exitCar } from "./Cars";

/**
 * The dashboard while driving: speed, a rev bar with the redline, gear, boost, transmission mode,
 * camera and lights, read from the live driving state every frame (no React re-renders).
 */
export default function DriveHud() {
  const driving = useGame((s) => s.driving);
  const bike = bikeOf(driving);
  const pedals = bike?.engine === 0; // a bicycle has no engine to read
  const speed = useRef<HTMLSpanElement>(null);
  const unit = useRef<HTMLSpanElement>(null);
  const gear = useRef<HTMLSpanElement>(null);
  const revs = useRef<HTMLDivElement>(null);
  const boost = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const drift = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!driving) return;
    let raf = 0;
    const two = bikeOf(driving);
    const spec = two ? { name: two.name, redline: 9000 } : currentSpec();
    const tick = () => {
      const kmh = Math.abs(drive.speed) * 3.6;
      if (speed.current) speed.current.textContent = String(Math.round(kmh));
      if (unit.current) unit.current.textContent = `km/h · ${Math.round(kmh / 1.609)} mph`;
      if (gear.current) gear.current.textContent = drive.gear < 0 ? "R" : Math.abs(drive.speed) < 0.3 && drive.throttle === 0 ? "N" : String(drive.gear);
      if (revs.current) {
        const r = Math.min(1, drive.rpm / (spec.redline + 200));
        revs.current.style.width = `${r * 100}%`;
        revs.current.classList.toggle("red", drive.rpm > spec.redline * 0.9);
      }
      if (boost.current) {
        boost.current.style.width = `${drive.boost * 100}%`;
        boost.current.classList.toggle("on", drive.boosting);
      }
      if (status.current)
        status.current.textContent = `${spec.name}${two ? "" : drive.auto ? " · Auto" : " · Manual"} · ${two && drive.cam > 1 ? "Rider" : CAM_NAMES[drive.cam]} · Lights ${drive.lights ? "on" : "off"}${drive.handbrake ? (two ? " · Skidding" : " · Handbrake") : ""}`;
      if (drift.current) drift.current.style.opacity = drive.drifting ? "1" : "0";
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [driving]);

  if (!driving) return null;
  return (
    <>
      <div className={`dash ${pedals ? "dash-pedals" : ""}`}>
        <div className="dash-speed">
          <span ref={speed}>0</span>
          <small ref={unit}>km/h</small>
        </div>
        {!pedals && (
          <div className="dash-gear">
            <span ref={gear}>N</span>
          </div>
        )}
        <div className="dash-bars">
          {!pedals && (
            <>
              <div className="dash-bar">
                <div ref={revs} className="dash-revs" />
                <i className="dash-redline" />
              </div>
              <label>RPM</label>
            </>
          )}
          <div className="dash-bar">
            <div ref={boost} className="dash-boost" />
          </div>
          <label>{pedals ? "Legs" : "Boost"}</label>
        </div>
        <div ref={status} className="dash-status" />
      </div>
      <div ref={drift} className="drift-tag">
        Drifting
      </div>
      <div className="drive-help">
        <span className="key">W</span>
        <span className="key">S</span> {pedals ? "pedal" : "gas"} / brake · <span className="key">A</span>
        <span className="key">D</span> steer · <span className="key">Space</span> {bike ? "skid" : "handbrake"} · <span className="key">Shift</span>{" "}
        {pedals ? "sprint" : "boost"} · <span className="key">C</span> camera · <span className="key">L</span> lights · <span className="key">G</span>{" "}
        {pedals ? "bell" : "horn"} · <span className="key">V</span> look back ·{" "}
        {!bike && (
          <>
            <span className="key">X</span> auto/manual · <span className="key">Q</span>
            <span className="key">E</span> gears ·{" "}
          </>
        )}
        <span className="key">R</span> reset · <span className="key">F</span> get {bike ? "off" : "out"}
      </div>
    </>
  );
}

/** Phone controls in a car or on a bike: the stick steers, pedals and buttons on the right. */
export function TouchDrive() {
  const bike = bikeOf(useGame((s) => s.driving));
  const pedals = bike?.engine === 0;
  const hold = (k: "gas" | "brake" | "handbrake" | "boost", v: boolean) => () => {
    if (k === "gas" || k === "brake") carTouch[k] = v ? 1 : 0;
    else carTouch[k] = v;
  };
  const btn = (label: string, k: "gas" | "brake" | "handbrake" | "boost", cls = "") => (
    <button
      className={`touch-btn ${cls}`}
      onPointerDown={hold(k, true)}
      onPointerUp={hold(k, false)}
      onPointerCancel={hold(k, false)}
      onPointerLeave={hold(k, false)}
    >
      {label}
    </button>
  );
  return (
    <div className="touch-drive">
      <div className="touch-pedals">
        {btn(pedals ? "Sprint" : "Boost", "boost")}
        {btn(bike ? "Skid" : "Drift", "handbrake")}
        {btn("Brake", "brake", "pedal")}
        {btn(pedals ? "Pedal" : "Gas", "gas", "pedal primary")}
      </div>
      <div className="touch-drive-top">
        <button className="touch-btn" onClick={() => (drive.cam = (drive.cam + 1) % 4)}>
          Cam
        </button>
        <button className="touch-btn" onClick={() => (drive.lights = !drive.lights)}>
          Lights
        </button>
        <button className="touch-btn" onClick={exitCar}>
          Exit
        </button>
      </div>
    </div>
  );
}

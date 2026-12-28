"use client";
import { useEffect, useState } from "react";
import { profile, resolveRef } from "@/lib/content";
import { tourStops } from "@/lib/tour";
import { useGame } from "@/lib/store";
import Highlight from "@/components/Highlight";
import { exitCar } from "./Cars";

export function startTour() {
  if (useGame.getState().driving) exitCar();
  document.exitPointerLock?.();
  useGame.getState().tourTo(0, true);
}

const TICK = 100; // ms

/**
 * The guided tour: the whole resume, one building at a time, moving on by itself. It runs on real
 * time, not game time, so a slow machine takes no longer; it waits while the city loads, while you
 * hold it, and while anything is open over it.
 */
export default function Tour() {
  const { stop, playing } = useGame((s) => s.tour)!;
  const running = useGame((s) => s.ready && !s.overlay && !s.openRef) && playing;
  const { tourTo, tourPlay, endTour, open } = useGame.getState();
  const [spent, setSpent] = useState({ stop, ms: 0 });
  const { site, ref, seconds } = tourStops[stop];
  const ms = spent.stop === stop ? spent.ms : 0;
  const last = stop === tourStops.length - 1;

  useEffect(() => {
    if (!running) return;
    let before = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const step = now - before;
      before = now;
      setSpent((s) => ({ stop, ms: (s.stop === stop ? s.ms : 0) + step }));
    }, TICK);
    return () => clearInterval(id);
  }, [running, stop]);

  const over = ms >= seconds * 1000;
  useEffect(() => {
    if (over && !last) tourTo(stop + 1);
    else if (over && playing) tourPlay(false); // the last card stays up
  }, [over, last, playing, stop, tourTo, tourPlay]);

  const entry = site ? resolveRef(ref) : null;
  return (
    <>
      <div key={stop} className="tour-cut" aria-hidden />
      <section className="tour" aria-label="Guided tour">
        <ol className="tour-bar">
          {tourStops.map((s, i) => (
            <li key={s.ref}>
              <button onClick={() => tourTo(i)} aria-label={`Stop ${i + 1}: ${resolveRef(s.ref)?.heading ?? "Skills and links"}`} aria-current={i === stop ? "step" : undefined}>
                <i style={{ width: `${i < stop ? 100 : i === stop ? Math.min(100, ms / seconds / 10) : 0}%` }} />
              </button>
            </li>
          ))}
        </ol>
        <div className="tour-text" aria-live="polite">
          {entry ? (
            <>
              <p className="tour-dates">{entry.dates}</p>
              <h2>{entry.heading}</h2>
              <p className="tour-sub">{entry.subheading}</p>
              <p className="tour-line">
                <Highlight text={entry.highlight} />
              </p>
            </>
          ) : (
            <>
              <h2>Skills</h2>
              <dl className="tour-skills">
                {profile.skills.map((s) => (
                  <div key={s.group}>
                    <dt>{s.group}</dt>
                    <dd>{s.items.join(", ")}</dd>
                  </div>
                ))}
              </dl>
              <div className="tour-links">
                {profile.identity.links.map((l) => (
                  <a key={l.url} className="btn" href={l.url} target="_blank" rel="noreferrer">
                    {l.label} <span aria-hidden>↗</span>
                  </a>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="tour-controls">
          <button className="btn" onClick={() => tourTo(stop - 1)} disabled={stop === 0}>
            Back
          </button>
          {last ? (
            <button className="btn" onClick={() => tourTo(0, true)}>
              Replay
            </button>
          ) : (
            <>
              <button className="btn" onClick={() => tourPlay(!playing)}>
                {playing ? "Pause" : "Play"}
              </button>
              <button className="btn btn-primary" onClick={() => tourTo(stop + 1)}>
                Next
              </button>
            </>
          )}
          <button className="btn" onClick={() => open(ref)}>
            {last ? "Resume" : "Full text"}
          </button>
          <button className="btn btn-ghost" onClick={endTour}>
            Exit tour
          </button>
        </div>
      </section>
    </>
  );
}

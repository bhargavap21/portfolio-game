"use client";
import { useEffect, useState } from "react";
import { useGame } from "@/lib/store";
import { LOW, MOBILE, live, touch } from "./shared";
import { setTime, setWeather, snapWeather } from "./atmosphere";

/**
 * `/?bench`: a fixed run through five parts of the island, timed frame by frame, so the same numbers can be
 * read on any phone or computer before and after a change. Same route, hour and weather every time.
 * scripts/perf.cjs drives this too. Results are left on `window.__bench`.
 */
const LEGS = [
  { name: "Home street", x: 24, z: 44, yaw: 0 },
  { name: "Downtown", x: 120, z: -74, yaw: 0 },
  { name: "Old Town", x: -120, z: 70, yaw: 0 },
  { name: "Midtown", x: 72, z: 164, yaw: 0 },
  { name: "Meadow Park", x: -72, z: -120, yaw: 0 },
];
/** Seconds: standing still after arriving (streets are being built), then running. */
const SETTLE = 2;
const RUN = 6;

export type LegResult = { name: string; fps: number; p95: number; worst: number; slow: number; arrive: number; dist: number };
export type BenchResult = { fps: number; low1: number; p95: number; worst: number; slow: number; long: number; legs: LegResult[]; loadMs: number; device: string; dpr: number; size: string; sky: number | undefined };

const at = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const asc = (a: number[]) => [...a].sort((x, y) => x - y);

function gpuName() {
  const gl = (window as unknown as { __three?: { gl: { getContext(): WebGL2RenderingContext } } }).__three?.gl.getContext();
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "?";
}

async function run(say: (s: string) => void): Promise<BenchResult> {
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
  const loadMs = performance.now();
  setTime("14.5");
  setWeather("clear");
  snapWeather();
  const mark = (window as unknown as { __benchMark?: (s: string) => void }).__benchMark;
  const all: number[] = [];
  const legs: LegResult[] = [];
  for (const [n, leg] of LEGS.entries()) {
    say(`${leg.name} (${n + 1} of ${LEGS.length})`);
    useGame.getState().travel(leg.x, leg.z, 1.5, leg.yaw);
    mark?.(`arrive ${leg.name}`);
    const times: number[][] = [[], []];
    let from = { x: 0, z: 0 };
    for (const [k, secs] of [SETTLE, RUN].entries()) {
      if (k) {
        mark?.(`run ${leg.name}`);
        from = { x: live.pos.x, z: live.pos.z };
        Object.assign(touch, { active: true, mx: 0, my: -1, run: true });
      }
      const t0 = performance.now();
      let last = await frame();
      while (performance.now() - t0 < secs * 1000) {
        const t = await frame();
        times[k].push(t - last);
        last = t;
      }
    }
    Object.assign(touch, { active: MOBILE, mx: 0, my: 0, run: false });
    const s = asc(times[1]);
    all.push(...times[1]);
    legs.push({
      name: leg.name,
      fps: (1000 * s.length) / sum(s),
      p95: at(s, 0.95),
      worst: s[s.length - 1] ?? 0,
      slow: s.filter((t) => t > 34).length,
      arrive: Math.max(0, ...times[0]),
      dist: Math.hypot(live.pos.x - from.x, live.pos.z - from.z),
    });
  }
  mark?.("end");
  const s = asc(all);
  const tail = s.slice(Math.floor(s.length * 0.99));
  return {
    fps: (1000 * s.length) / sum(s),
    low1: (1000 * tail.length) / Math.max(1, sum(tail)),
    p95: at(s, 0.95),
    worst: s[s.length - 1] ?? 0,
    slow: s.filter((t) => t > 34).length,
    long: s.filter((t) => t > 100).length,
    legs,
    loadMs,
    device: `${gpuName()}${LOW ? ", light build" : ""}`,
    dpr: window.devicePixelRatio,
    size: `${window.innerWidth}x${window.innerHeight}`,
    sky: (window as unknown as { __skyStep?: number }).__skyStep,
  };
}

export default function Bench() {
  const ready = useGame((s) => s.ready);
  const [status, setStatus] = useState("loading");
  const [res, setRes] = useState<BenchResult | null>(null);
  useEffect(() => useGame.getState().start(), []);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    run((s) => live && setStatus(s)).then((r) => {
      Object.assign(window, { __bench: r });
      if (live) setRes(r);
    });
    return () => void (live = false);
  }, [ready]);
  const f = (n: number, d = 0) => n.toFixed(d);
  return (
    <div className="bench">
      {!res ? (
        <p>Speed test: {status}</p>
      ) : (
        <>
          <p>
            <b>{f(res.fps)} fps</b> average, {f(res.low1)} in the slowest 1%
          </p>
          <p>
            Playable after {f(res.loadMs / 1000, 1)} s. Longest freeze {f(res.worst)} ms. {res.slow} slow frames, {res.long} over 0.1 s.
          </p>
          <table>
            <tbody>
              {res.legs.map((l) => (
                <tr key={l.name}>
                  <td>{l.name}</td>
                  <td>{f(l.fps)} fps</td>
                  <td>worst {f(l.worst)} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            {res.device} · {res.size} @{res.dpr} · sky {res.sky ?? "-"}
          </small>
        </>
      )}
    </div>
  );
}

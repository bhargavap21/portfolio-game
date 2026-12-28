import { useEffect, useState } from "react";
import { useGame } from "@/lib/store";
import { live } from "../shared";

/**
 * Building walls, shopfronts, signs and shop rooms takes milliseconds each, and a new street needs dozens
 * at once. Jobs wait here and are done a few milliseconds a frame, nearest to you first. A job that is a
 * generator is put down at each `yield` when the frame's time is up. `runWork` is called once a frame.
 */
type At = { x: number; z: number };
type Job = { at: At; run: () => void | Generator<void, void> };
const jobs = new Set<Job>();
let current: { job: Job; it: Generator<void, void> } | null = null;

export function queueWork(at: At, run: Job["run"]) {
  const job = { at, run };
  jobs.add(job);
  return () => {
    jobs.delete(job);
    if (current?.job === job) current = null;
  };
}

const far = (j: Job) => Math.hypot(j.at.x - live.pos.x, j.at.z - live.pos.z);

/** Travelling drops you in a street with nothing built: for a moment, spend most of each frame on what is near. */
const last = { x: 0, z: 0, rush: 0 };

export function runWork(dt: number) {
  const { x, z } = live.pos;
  if (Math.hypot(x - last.x, z - last.z) > 30) last.rush = 1.5;
  last.x = x;
  last.z = z;
  if (!jobs.size && !current) return;
  last.rush -= dt; // counts from when there is something to build: laying out the streets comes first
  // Behind the loading screen nobody minds a long frame; right in front of you, waiting looks worse than one.
  const loading = !useGame.getState().ready;
  const queue = [...jobs].map((job) => ({ job, d: far(job) })).sort((a, b) => b.d - a.d);
  const nearest = queue.length ? queue[queue.length - 1].d : Infinity;
  // Where frames are long anyway (a slow computer) a fixed few milliseconds would take many seconds to fill a street.
  const share = Math.min(dt * 1000, 200) * (nearest < 30 ? 0.25 : 0.12);
  const until = performance.now() + (loading ? 60 : last.rush > 0 && nearest < 70 ? 30 : Math.max(nearest < 30 ? 8 : 4, share));
  while (performance.now() < until) {
    if (!current) {
      const next = queue.pop()?.job;
      if (!next) return;
      if (!jobs.has(next)) continue;
      const it = next.run();
      if (!it) {
        jobs.delete(next);
        continue;
      }
      current = { job: next, it };
    }
    const { job, it } = current;
    if (it.next().done) {
      jobs.delete(job);
      current = null;
    }
  }
}

/** Something slow to make for a thing standing at `at`: null until its turn comes, or at once if `have` finds it made already. */
export function useWork<T>(at: At, have: () => T | undefined, make: () => unknown): T | null {
  const [, done] = useState(0);
  const got = have();
  const missing = got === undefined;
  useEffect(() => {
    if (missing)
      return queueWork(at, () => {
        make();
        done((n) => n + 1);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, at]);
  return got ?? null;
}

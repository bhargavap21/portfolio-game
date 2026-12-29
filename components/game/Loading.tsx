"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useProgress } from "@react-three/drei";
import { useGame } from "@/lib/store";
import { LAST } from "./Stages";

/** Links that drop you somewhere other than home, and the speed test, wait for all of it. */
const wantsAll = () => ["tour", "at", "bench"].some((k) => new URLSearchParams(window.location.search).has(k));

/**
 * Covers the city, once you enter, until there is ground to walk on (Stages.tsx), with a real progress bar
 * (files loaded out of files requested, from three's loading manager).
 */
export default function Loading() {
  const { progress, loaded, total, item } = useProgress();
  const [need] = useState(() => (wantsAll() ? LAST : 0));
  const started = useGame((s) => s.started);
  const done = useGame((s) => s.stage > need);
  useEffect(() => {
    if (!done) return;
    useGame.getState().setReady();
    performance.mark("playable");
  }, [done]);

  if (done) return null;
  // The intro shows a slim bar while you read it; the full screen covers the city only if you enter early.
  if (!started)
    return (
      <div className="intro-progress" aria-hidden>
        <div style={{ width: `${progress}%` }} />
      </div>
    );
  const name = item ? item.split("/").pop()?.split("?")[0] : "";
  return (
    <div className="loading" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
      <div className="loading-box">
        <p>Building the city</p>
        <div className="loading-bar">
          <div style={{ width: `${progress}%` }} />
        </div>
        <small>
          {Math.round(progress)}% · {loaded} of {Math.max(total, loaded)} files{name ? ` · ${name}` : ""}
        </small>
        <Link className="btn loading-skip" href="/resume">
          Read the resume instead
        </Link>
      </div>
    </div>
  );
}

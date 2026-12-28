"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useProgress } from "@react-three/drei";
import { useGame } from "@/lib/store";

/**
 * Covers the city, once you enter, while its models and textures download, with a real progress bar
 * (files loaded out of files requested, from three's loading manager).
 */
export default function Loading() {
  const { active, progress, loaded, total, item } = useProgress();
  const [gone, setGone] = useState(false);
  const started = useGame((s) => s.started);
  const done = !active && total > 0 && progress >= 100;

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => {
      setGone(true);
      useGame.getState().setReady();
    }, 700);
    return () => clearTimeout(t);
  }, [done]);

  if (gone) return null;
  // The intro shows a slim bar while you read it; the full screen covers the city only if you enter early.
  if (!started)
    return (
      <div className="intro-progress" aria-hidden>
        <div style={{ width: `${progress}%` }} />
      </div>
    );
  const name = item ? item.split("/").pop()?.split("?")[0] : "";
  return (
    <div className={`loading${done ? " done" : ""}`} role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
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

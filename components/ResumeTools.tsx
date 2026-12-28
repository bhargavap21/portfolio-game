"use client";
import { useEffect, useRef, useState } from "react";
import { READ_TIME } from "@/lib/tour";

/** How long the page takes, and two buttons: open every "Full detail" at once, and print the lot. */
export default function ResumeTools() {
  const root = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const setEvery = (open: boolean) =>
    root.current?.closest(".resume")?.querySelectorAll("details").forEach((d) => (d.open = open));

  // Paper has no "Full detail" to click: print everything, whichever way printing starts.
  useEffect(() => {
    const before = () => {
      setEvery(true);
      setAll(true);
    };
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, []);

  return (
    <div className="rs-tools" ref={root}>
      <p>Highlights, a {READ_TIME} read</p>
      <button
        onClick={() => {
          setEvery(!all);
          setAll(!all);
        }}
      >
        {all ? "Show highlights only" : "Show all detail"}
      </button>
      <button onClick={() => window.print()}>Print or save as PDF</button>
    </div>
  );
}

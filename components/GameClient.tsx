"use client";
import dynamic from "next/dynamic";

const load = () => import("./game/Game");
if (typeof window !== "undefined") void load(); // now, not once React gets to it
const Game = dynamic(load, {
  ssr: false,
  loading: () => <div className="boot">Loading the city…</div>,
});

export default function GameClient() {
  return <Game />;
}

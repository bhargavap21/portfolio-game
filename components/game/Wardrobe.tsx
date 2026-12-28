"use client";
import { useEffect } from "react";
import { useGame } from "@/lib/store";
import { OUTFITS } from "./outfits";

/**
 * The closet's outfit picker. The game keeps running behind it (the camera turns to face you), so a
 * choice shows on the body at once; it is saved for the next visit. Number keys pick, arrows step,
 * E, Enter or Esc close.
 */
export default function Wardrobe() {
  const open = useGame((s) => s.wardrobe);
  const outfit = useGame((s) => s.outfit);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const s = useGame.getState();
      const i = OUTFITS.findIndex((o) => o.id === s.outfit);
      let used = true;
      if (e.code === "Escape" || e.code === "KeyE" || e.code === "Enter") s.setWardrobe(false);
      else if (e.code === "ArrowRight" || e.code === "ArrowDown" || e.code === "KeyD" || e.code === "KeyS") s.setOutfit(OUTFITS[(i + 1) % OUTFITS.length].id);
      else if (e.code === "ArrowLeft" || e.code === "ArrowUp" || e.code === "KeyA" || e.code === "KeyW") s.setOutfit(OUTFITS[(i - 1 + OUTFITS.length) % OUTFITS.length].id);
      else if (/^Digit[1-9]$/.test(e.code) && OUTFITS[+e.code.slice(5) - 1]) s.setOutfit(OUTFITS[+e.code.slice(5) - 1].id);
      else used = false;
      // Capture phase: these keys belong to the closet while it is open, not to the game's shortcuts.
      if (used) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;
  const close = () => useGame.getState().setWardrobe(false);
  return (
    <aside className="wardrobe" aria-label="Closet: choose an outfit">
      <div className="panel-head">
        <span className="panel-kicker label">Closet</span>
        <button className="btn btn-ghost" onClick={close}>
          Done <span className="key">E</span>
        </button>
      </div>
      <h2>Change outfit</h2>
      <ol className="wardrobe-list">
        {OUTFITS.map((o, i) => (
          <li key={o.id}>
            <button className={o.id === outfit ? "wardrobe-item on" : "wardrobe-item"} aria-pressed={o.id === outfit} onClick={() => useGame.getState().setOutfit(o.id)}>
              <span className="wardrobe-swatch" aria-hidden>
                {o.swatch.map((c, k) => (
                  <i key={k} style={{ background: c }} />
                ))}
              </span>
              <span className="wardrobe-name">
                <b>{o.name}</b>
                <small>{o.note}</small>
              </span>
              <span className="key" aria-hidden>
                {i + 1}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="wardrobe-foot label">Saved on this device for your next visit</p>
    </aside>
  );
}

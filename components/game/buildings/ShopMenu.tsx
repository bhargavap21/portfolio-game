"use client";
import { useEffect } from "react";
import { useGame } from "@/lib/store";
import { live } from "../shared";
import { buy, closeShop, PER_SITE, useShopping, wallet } from "./shopping";
import { TRADES } from "./trades";

/** What a shop sells, beside the game while it carries on. Number keys buy; E, Esc or walking off closes it. */
export default function ShopMenu() {
  const shop = useShopping((s) => s.shop);
  const spent = useShopping((s) => s.spent);
  const money = wallet(useGame((s) => s.visited), spent);
  const covered = useGame((s) => s.overlay !== null || s.openRef !== null || s.driving !== null);
  const items = shop ? TRADES[shop.store.brand.trade].items : [];

  useEffect(() => {
    if (covered) closeShop();
  }, [covered]);
  useEffect(() => {
    if (!shop) return;
    const x = live.pos.x;
    const z = live.pos.z;
    const left = window.setInterval(() => Math.hypot(live.pos.x - x, live.pos.z - z) > 1.6 && closeShop(), 200);
    const onKey = (e: KeyboardEvent) => {
      const n = /^Digit[1-9]$/.test(e.code) ? items[+e.code.slice(5) - 1] : null;
      if (n) buy(n);
      else if (e.code === "Escape" || e.code === "KeyE") closeShop();
      else return;
      // Capture phase: these keys are the shop's while its menu is open.
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearInterval(left);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [shop, items]);

  if (!shop) return null;
  const { brand } = shop.store;
  return (
    <aside className="shop" aria-label={`${brand.name}: what they sell`}>
      <div className="panel-head">
        <span className="panel-kicker label">{brand.tag}</span>
        <button className="btn btn-ghost" onClick={closeShop}>
          Leave <span className="key">E</span>
        </button>
      </div>
      <h2 style={{ borderColor: brand.paint }}>{brand.name}</h2>
      <ol className="shop-list">
        {items.map((it, i) => (
          <li key={it.name}>
            <button className="shop-item" disabled={money < it.price} onClick={() => buy(it)}>
              <span className="key" aria-hidden>
                {i + 1}
              </span>
              <span className="shop-name">
                <b>{it.name}</b>
                {it.boost && <small>Puts a spring in your step</small>}
              </span>
              <span className="shop-price">${it.price}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="shop-foot label">
        In your pocket: <b>${money}</b>. Every site you visit adds ${PER_SITE}.
      </p>
    </aside>
  );
}

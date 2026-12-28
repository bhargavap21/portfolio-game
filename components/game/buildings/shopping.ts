import { create } from "zustand";
import { useGame } from "@/lib/store";
import { live } from "../shared";
import type { Store } from "./stores";
import { TRADES, type Item } from "./trades";

/** Buying things: which shop's menu is open, what is left in your pocket, and what you are carrying. */
const START = 40;
/** Every landmark you visit is worth this much: a reason to go and see one. */
export const PER_SITE = 20;

type Shopping = {
  shop: { store: Store; npc: number } | null;
  spent: number;
  holding: { kind: NonNullable<Item["hold"]>; color: string; until: number } | null;
};
export const useShopping = create<Shopping>(() => ({ shop: null, spent: 0, holding: null }));

/** Shops with someone behind the counter right now, by store id; Shops.tsx keeps it. */
export const staffed = new Map<string, { store: Store; npc: number }>();

export function openShop(id: string) {
  const shop = staffed.get(id);
  if (!shop) return;
  document.exitPointerLock?.();
  useShopping.setState({ shop });
  const t = TRADES[shop.store.brand.trade];
  say(shop.npc, t.hello[Math.floor(Math.random() * t.hello.length)]);
}
export const closeShop = () => useShopping.setState({ shop: null });

const sites = (visited: string[]) => visited.filter((v) => v !== "home" && v !== "contact" && v !== "closet").length;
export const wallet = (visited: string[], spent: number) => START + PER_SITE * sites(visited) - spent;

const say = (npc: number, text: string) => useGame.getState().say({ npc, text, until: live.t + 2.6 + text.length * 0.055 });

export function buy(item: Item) {
  const { shop, spent } = useShopping.getState();
  if (!shop) return;
  if (wallet(useGame.getState().visited, spent) < item.price) {
    say(shop.npc, `You're a little short. That's $${item.price}.`);
    return;
  }
  say(shop.npc, item.line);
  if (item.boost) live.boost = live.t + item.boost;
  useShopping.setState({ spent: spent + item.price, holding: item.hold ? { kind: item.hold, color: shop.store.brand.paint, until: live.t + 90 } : useShopping.getState().holding });
}

import { useGame } from "@/lib/store";
import { openShop, useShopping } from "./buildings/shopping";
import { talkTo } from "./npcTalk";
import { requestSit, seatsNear, sitting } from "./seats";
import { doors, live } from "./shared";

type State = ReturnType<typeof useGame.getState>;
/** What E (or the touch button) does right now: the prompt's words, the button's word, and the deed. */
export type Action = { does: string; name?: string; then?: string; button: string; run: () => void };

/**
 * The one place that decides what E does, so the key, the touch button and the prompt can't disagree.
 * Player.tsx picks the nearest thing in reach and sets one of `nearby`, `nearNpc` and `nearSeat`; from a
 * seat the only thing to do is get up.
 */
export function actionFor(s: Pick<State, "driving" | "seated" | "wardrobe" | "nearby" | "nearNpc" | "nearSeat">): Action | null {
  if (s.driving || s.wardrobe) return null;
  if (s.seated) return { does: "or move to stand up", button: "Stand", run: () => void (sitting.stand = true) };
  const it = s.nearby;
  if (it?.action === "door") {
    return {
      does: "to open or shut",
      name: it.title,
      button: "Door",
      run: () => {
        const d = doors.get(it.id);
        if (d) d.want = !d.want;
      },
    };
  }
  if (it?.action === "shop") return { does: "to buy something at", name: it.title, button: "Buy", run: () => openShop(it.ref) };
  if (it) {
    const closet = it.ref === "wardrobe";
    const contact = it.ref === "contact";
    return {
      does: closet ? "to open" : contact ? "to use" : "to read",
      name: it.title,
      then: closet ? "and change outfit" : undefined,
      button: closet ? "Change" : contact ? "Contact" : "Read",
      run: () => {
        const g = useGame.getState();
        g.visit(it.id);
        g.open(it.ref);
        document.exitPointerLock?.();
      },
    };
  }
  const npc = s.nearNpc;
  if (npc != null) return { does: "to talk", button: "Talk", run: () => talkTo(npc) };
  const id = s.nearSeat;
  if (id) {
    return {
      does: "to sit",
      button: "Sit",
      run: () => {
        const seat = seatsNear(live.pos.x, live.pos.z, 4).find((x) => x.id === id);
        if (seat) requestSit(seat);
      },
    };
  }
  return null;
}

/** The same, for components: null while a page, an overlay or a shop's menu is up. */
export function useAction(): Action | null {
  const driving = useGame((s) => s.driving);
  const seated = useGame((s) => s.seated);
  const wardrobe = useGame((s) => s.wardrobe);
  const nearby = useGame((s) => s.nearby);
  const nearNpc = useGame((s) => s.nearNpc);
  const nearSeat = useGame((s) => s.nearSeat);
  const busy = useGame((s) => s.openRef !== null || s.overlay !== null);
  const shopping = useShopping((s) => s.shop !== null);
  return busy || shopping ? null : actionFor({ driving, seated, wardrobe, nearby, nearNpc, nearSeat });
}

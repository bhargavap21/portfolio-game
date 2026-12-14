import type { Variant } from "./Human";

/**
 * What the player can wear, from the closet upstairs. Each outfit recolours the player's own tee,
 * shorts and sneakers (Human's recolour keeps the fabric's folds and stitching); a pattern is drawn on
 * the tee in the body's own space, so stripes stay level on the chest as the arms swing.
 */
export type Outfit = { id: string; name: string; note: string; variant: Variant | undefined; swatch: string[] };

const v = (top: string | null, bottom: string | null, shoes: string | null, pattern?: Variant["pattern"]): Variant => ({
  skin: [1, 1, 1],
  hair: null,
  top,
  bottom,
  shoes,
  height: 1,
  width: 1,
  pattern,
});

export const OUTFITS: Outfit[] = [
  { id: "classic", name: "White tee", note: "The usual: white tee, grey shorts", variant: undefined, swatch: ["#e8e6e1", "#6f6f72", "#d9d9d9"] },
  { id: "midnight", name: "All black", note: "Black tee, charcoal shorts, white sneakers", variant: v("#151517", "#2c2d31", "#e6e3dc"), swatch: ["#151517", "#2c2d31", "#e6e3dc"] },
  {
    id: "breton",
    name: "Stripes",
    note: "Navy and cream stripes, navy shorts",
    variant: v("#efe9dc", "#232a3d", "#e6e3dc", { kind: "stripes", color: "#1d2740", scale: 22 }),
    swatch: ["#efe9dc", "#1d2740", "#232a3d"],
  },
  {
    id: "flannel",
    name: "Flannel",
    note: "Red check, denim shorts, brown boots",
    variant: v("#8e1f1c", "#3b4f6e", "#5a3b24", { kind: "plaid", color: "#1a1615", scale: 9 }),
    swatch: ["#8e1f1c", "#1a1615", "#3b4f6e"],
  },
  { id: "olive", name: "Olive", note: "Olive tee, khaki shorts", variant: v("#5b6236", "#b59f74", "#2a2a2a"), swatch: ["#5b6236", "#b59f74", "#2a2a2a"] },
  { id: "sky", name: "Sky blue", note: "Pale blue tee, navy shorts", variant: v("#9fc0dc", "#1f2a44", "#ebe8e1"), swatch: ["#9fc0dc", "#1f2a44", "#ebe8e1"] },
  { id: "rust", name: "Rust", note: "Rust tee, cream shorts, tan shoes", variant: v("#b5532e", "#d8cdb5", "#8a6a45"), swatch: ["#b5532e", "#d8cdb5", "#8a6a45"] },
  { id: "gym", name: "Gym", note: "Grey marl, black shorts, red trainers", variant: v("#8c8f94", "#1a1a1c", "#b3261e"), swatch: ["#8c8f94", "#1a1a1c", "#b3261e"] },
];

export const outfitById = (id: string) => OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];

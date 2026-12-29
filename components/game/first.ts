import { useGLTF } from "@react-three/drei";
import { FIRST_MODELS, FIRST_PICTURES } from "@/lib/first";
import { useImages } from "./images";

/**
 * Everything stage 0 waits for (Stages.tsx), asked for at once. Game.tsx imports this before anything else: working
 * out the island takes a while, and the downloads can run meanwhile.
 */
if (typeof window !== "undefined") {
  void import("@dimforge/rapier3d-compat");
  FIRST_MODELS.forEach((m) => useGLTF.preload(m));
  useImages.preload(FIRST_PICTURES);
}

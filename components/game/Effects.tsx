"use client";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode, type EffectComposer as Composer } from "postprocessing";
import { useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";

/** Film look: ambient occlusion in the corners, bloom on lit windows and beacons, a neutral grade. */
export default function Effects() {
  const composer = useRef<Composer>(null);
  const dpr = useThree((state) => state.viewport.dpr);
  const size = useThree((state) => state.size);

  // Resize the postprocessing buffers when only the render scale changes.
  useLayoutEffect(() => {
    composer.current?.setSize(size.width, size.height);
  }, [dpr, size]);

  return (
    <EffectComposer ref={composer} multisampling={0} enableNormalPass={false}>
      <N8AO aoRadius={2.2} intensity={1.6} distanceFalloff={0.6} halfRes quality="performance" />
      <Bloom mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.45} />
      <HueSaturation saturation={-0.06} />
      <BrightnessContrast contrast={0.035} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.35} />
      <SMAA />
    </EffectComposer>
  );
}

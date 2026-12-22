"use client";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";

/** Film look: ambient occlusion in the corners, bloom on lit windows and beacons, a warm grade. */
export default function Effects() {
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO aoRadius={2.2} intensity={1.7} distanceFalloff={0.6} halfRes quality="performance" />
      <Bloom mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={0.7} />
      <HueSaturation saturation={-0.04} />
      <BrightnessContrast contrast={0.03} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.38} />
      <SMAA />
    </EffectComposer>
  );
}

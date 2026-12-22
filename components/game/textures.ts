import * as THREE from "three";
import { mulberry32 } from "@/lib/rng";

let grass: THREE.CanvasTexture | null = null;

export function grassTexture() {
  if (grass) return grass;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const random = mulberry32(155);
  const base = [86, 128, 62];
  context.fillStyle = `rgb(${base.join(",")})`;
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const variation = (random() - 0.5) * 28;
    context.fillStyle = `rgb(${base.map((channel) => channel + variation).join(",")})`;
    context.fillRect(random() * 256, random() * 256, 2, 3);
  }
  grass = new THREE.CanvasTexture(canvas);
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.anisotropy = 8;
  return grass;
}

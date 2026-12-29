import { useMemo } from "react";
import * as THREE from "three";
import { useLoader } from "@react-three/fiber";
import { asset } from "@/lib/assets";
import { later } from "./later";

// Everything three.js fetches (models, textures) asks for the fingerprinted address.
THREE.DefaultLoadingManager.setURLModifier(asset);

/** Before Safari 17 a decoded picture can't be handed over the right way up. */
const OLD_SAFARI = typeof navigator !== "undefined" && /^((?!chrome|android).)*safari/i.test(navigator.userAgent) && Number(/Version\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 99) < 17;
const DECODE = { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;

/**
 * Textures decoded off the main thread. three's own loader leaves the decoding to the moment of first use, in the
 * middle of a frame. A download that fails is tried twice more: one lost file must not cost the whole city.
 */
const files = new Map<string, Promise<THREE.Texture>>();
class Pictures extends THREE.Loader<THREE.Texture> {
  /** One texture a file, whoever asks and in whatever company. */
  load(url: string, onLoad?: (t: THREE.Texture) => void, _?: unknown, onError?: (e: unknown) => void) {
    let p = files.get(url);
    if (!p) files.set(url, (p = new Promise((ok, no) => this.get(url, ok, no))));
    p.then(onLoad, onError);
  }
  private get(url: string, onLoad: (t: THREE.Texture) => void, onError: (e: unknown) => void) {
    const t = new THREE.Texture();
    let tries = 0;
    const got = (image: ImageBitmap | HTMLImageElement) => {
      t.image = image;
      t.flipY = OLD_SAFARI;
      t.needsUpdate = true;
      onLoad(t);
    };
    const lost = (e: unknown) => (++tries < 3 ? void setTimeout(go, 500 * tries) : onError(e));
    const go = () => (OLD_SAFARI ? new THREE.ImageLoader(this.manager).load(url, got, undefined, lost) : new THREE.ImageBitmapLoader(this.manager).setOptions(DECODE).load(url, got, undefined, lost));
    go();
  }
}

const dressed = new WeakSet<THREE.Texture>();
/** Load textures. `dress` sets each one up (wrapping, colour space), once, however many things use it. */
export function useImages(urls: string[], dress?: (t: THREE.Texture, i: number) => void) {
  const tex = useLoader(Pictures, urls) as THREE.Texture[];
  return useMemo(() => {
    tex.forEach((t, i) => {
      if (dressed.has(t)) return;
      dressed.add(t);
      dress?.(t, i);
    });
    return tex;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex]);
}
const pictures = new Pictures();
useImages.preload = (urls: string[]) => urls.forEach((u) => pictures.load(u, undefined, undefined, () => {}));

/** A texture that is blank until its file arrives: for things too far off, at first, to see the difference. */
export function lateImage(url: string, dress: (t: THREE.Texture) => void) {
  const t = new THREE.Texture();
  dress(t);
  later(() =>
    pictures.load(url, (from) => {
      t.image = from.image;
      t.flipY = from.flipY;
      t.needsUpdate = true;
    }),
  );
  return t;
}

/** The same picture with its own repeat or wrapping. A plain clone marks the picture as changed, and it is sent to the graphics card again. */
export function share(src: THREE.Texture) {
  const v = src.source.version;
  const t = src.clone();
  src.source.version = Math.max(1, v);
  return t;
}

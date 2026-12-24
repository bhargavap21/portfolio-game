"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type * as THREE from "three";
import { outdoors } from "./shared";

/**
 * Scenery that isn't drawn while you are inside a landmark facing away from its door. Physics carries on.
 * Never put a light in here: hiding one changes the light count, and every shader recompiles.
 */
export default function Outdoors({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useEffect(() => {
    const g = ref.current!;
    outdoors.add(g);
    return () => void outdoors.delete(g);
  }, []);
  return <group ref={ref}>{children}</group>;
}

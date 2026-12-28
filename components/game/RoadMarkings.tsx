"use client";
import * as THREE from "three";
import { CHUNK } from "./shared";

/**
 * Paint on one chunk's road along its +x or its +z side, as a mesh every chunk shares: a dashed
 * yellow centre line that stops short of the junction, white edge lines, and a stop line and zebra
 * crossing on each approach. `bend` lifts it onto a bridge's arch (height by metres along the road).
 */
const KERB = 3.5; // half the carriageway between the kerbs
const YELLOW = new THREE.Color("#c99a2e");
const WHITE = new THREE.Color("#c9c7bf");

const built = new Map<string, THREE.BufferGeometry>();
export function markingsGeometry(side: "x" | "z", bend?: (along: number) => number) {
  const key = side + (bend ? "~" : "");
  const hit = built.get(key);
  if (hit) return hit;
  const pos: number[] = [];
  const col: number[] = [];
  // (across, along) are in the road's own frame; `turn` lays it on the +z road instead of the +x one.
  const quad = (across: number, along: number, w: number, len: number, c: THREE.Color, turn: boolean) => {
    if (bend && len > 2.5) {
      // Long lines in short pieces, to follow the arch.
      const n = Math.ceil(len / 1.5);
      for (let i = 0; i < n; i++) quad(across, along - len / 2 + ((i + 0.5) * len) / n, w, len / n, c, turn);
      return;
    }
    const y = (v: number) => (bend ? bend(v) + 0.012 : 0);
    const at = (u: number, v: number) => (turn ? [v, y(v), CHUNK / 2 + u] : [CHUNK / 2 + u, y(v), v]);
    const [a, b] = [across - w / 2, across + w / 2];
    const [n, f] = [along - len / 2, along + len / 2];
    const p = [at(a, n), at(a, f), at(b, f), at(b, n)];
    for (const i of turn ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]);
      col.push(c.r, c.g, c.b);
    }
  };
  const junction = CHUNK / 2 - KERB; // where the crossing street's kerb line is
  const zebra = junction - 1.9;
  const stop = zebra - 1.9;
  for (const turn of [side === "z"]) {
    for (let v = -stop + 2; v < stop - 2; v += 4.5) quad(0, v + 1, 0.13, 2.4, YELLOW, turn);
    for (const s of [-1, 1]) {
      quad(s * (KERB - 0.28), 0, 0.1, 2 * stop, WHITE, turn);
      for (let u = -KERB + 0.55; u <= KERB - 0.4; u += 0.95) quad(u, s * zebra, 0.48, 2.4, WHITE, turn);
      // Traffic keeps right, so only the lane coming up to the junction gets the stop line.
      quad((turn ? 1 : -1) * s * (KERB / 2), s * stop, KERB - 0.5, 0.35, WHITE, turn);
    }
  }
  const geo = new THREE.BufferGeometry();
  built.set(key, geo);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return geo;
}

/** Road paint, worn through to the asphalt in patches. */
export function markingsMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPaint;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaint = (modelMatrix * vec4(transformed, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vPaint;
        float pHash(vec2 p) { p = fract(p * vec2(133.7, 451.3)); p += dot(p, p + 31.7); return fract(p.x * p.y); }
        float pNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float chips = pNoise(vPaint * 14.0) * 0.6 + pNoise(vPaint * 37.0) * 0.4;
        float wear = pNoise(vPaint * 0.9);
        diffuseColor.a *= 0.9 * smoothstep(wear * 0.62 - 0.12, wear * 0.62 + 0.08, chips);`,
      );
  };
  return m;
}

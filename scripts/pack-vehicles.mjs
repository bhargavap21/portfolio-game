#!/usr/bin/env node
/**
 * One small shape per vehicle for the shadow map, in place of a dozen meshes: node shadow_<id>, in the vehicle's own
 * frame (rideModel.ts, castFrom). In place; run it after rebuilding cars.glb or rides.glb.
 *
 *   node scripts/pack-vehicles.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const TRIS = 1400;

/** a * b, column-major like glTF. */
const mul = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
const ONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

for (const name of ["cars.glb", "rides.glb"]) {
  const file = path.join(import.meta.dirname, "..", "public", "models", name);
  const doc = await io.read(file);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  for (const n of root.listNodes())
    if (n.getName().startsWith("shadow_")) {
      for (const p of n.getMesh().listPrimitives()) p.getIndices().dispose(), p.getAttribute("POSITION").dispose(), p.dispose();
      n.getMesh().dispose();
      n.dispose();
    }
  for (const v of root.listNodes().filter((n) => /^(car|ride)_/.test(n.getName()))) {
    const pos = [];
    const index = [];
    const walk = (n, m) => {
      const mesh = n.getMesh();
      for (const p of mesh?.listPrimitives() ?? []) {
        const a = p.getAttribute("POSITION");
        const base = pos.length / 3;
        const e = [];
        for (let i = 0; i < a.getCount(); i++) {
          a.getElement(i, e);
          for (let k = 0; k < 3; k++) pos.push(m[k] * e[0] + m[4 + k] * e[1] + m[8 + k] * e[2] + m[12 + k]);
        }
        const ix = p.getIndices();
        for (let i = 0; i < ix.getCount(); i++) index.push(base + ix.getScalar(i));
      }
      for (const c of n.listChildren()) walk(c, mul(m, c.getMatrix()));
    };
    // The vehicle's own turn and size stay on it; only its place in the file goes.
    walk(v, ONE);
    const [out] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(index), Float32Array.from(pos), 3, null, TRIS * 3, 0.03);
    const used = new Map();
    const ix = Uint16Array.from(out, (i) => used.get(i) ?? (used.set(i, used.size), used.size - 1));
    const p = Float32Array.from([...used.keys()].flatMap((i) => pos.slice(i * 3, i * 3 + 3)).map((x) => Math.round(x * 4096) / 4096));
    const buffer = root.listBuffers()[0];
    const prim = doc.createPrimitive().setIndices(doc.createAccessor().setType("SCALAR").setArray(ix).setBuffer(buffer)).setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(p).setBuffer(buffer));
    scene.addChild(doc.createNode(v.getName().replace(/^(car|ride)_/, "shadow_")).setMesh(doc.createMesh().addPrimitive(prim)));
    console.log(`  ${v.getName()}: ${index.length / 3} -> ${ix.length / 3} triangles; scale ${v.getScale()} rot ${v.getRotation()}`);
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
  console.log(`${name}: ${(fs.statSync(file).size / 1024) | 0} KB`);
}

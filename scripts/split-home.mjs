#!/usr/bin/env node
/**
 * Moves the furniture out of home.glb into home-inside.glb, so the house can stand before its rooms are furnished
 * (Home.tsx). Run it after rebuilding home.glb; on a file already split it does nothing.
 *
 *   node scripts/split-home.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const at = (f) => path.join(import.meta.dirname, "..", "public", "models", f);
const INSIDE = /^([GU]_furniture|G_garage)$/;
const src = fs.readFileSync(at("home.glb"));
if (!(await io.readBinary(src)).getRoot().listNodes().some((n) => INSIDE.test(n.getName()))) {
  console.log("home.glb is already split");
  process.exit(0);
}
for (const [file, keep] of [["home.glb", (n) => !INSIDE.test(n)], ["home-inside.glb", (n) => INSIDE.test(n)]]) {
  const doc = await io.readBinary(src);
  for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) if (!keep(n.getName())) n.dispose();
  await doc.transform(prune({ keepAttributes: true }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(at(file), doc);
  console.log(`${file}: ${(fs.statSync(at(file)).size / 1024) | 0} KB`);
}

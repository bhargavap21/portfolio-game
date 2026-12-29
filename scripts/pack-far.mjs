#!/usr/bin/env node
/**
 * Adds a simpler shape for each heavy prop, to draw it at a distance and to throw its shadow (cull.ts, Scatter).
 *
 *   node scripts/pack-far.mjs            # every file below, in place; run it after rebuilding one
 *
 * A node X gets a twin X__far beside it: the same vertices and materials, fewer triangles. Running it again replaces
 * the twins. Leaves and petals (loose cards) are thinned evenly instead of collapsed.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { thin } from "./mesh-tools.mjs";

const DIR = path.join(import.meta.dirname, "..", "public", "models");
const FILES = ["street.glb", "greens.glb", "wild.glb"];
/** Below this a mesh is cheap enough as it is. */
const WORTH = 500;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

for (const name of process.argv.length > 2 ? process.argv.slice(2) : FILES) {
  const file = path.join(DIR, name);
  const doc = await io.read(file);
  const root = doc.getRoot();
  const before = fs.statSync(file).size;
  const buffer = root.listBuffers()[0];
  for (const n of root.listNodes()) if (/__far$/.test(n.getName())) {
    for (const p of n.getMesh()?.listPrimitives() ?? []) p.getIndices().dispose(), p.dispose();
    n.getMesh()?.dispose();
    n.dispose();
  }
  const twins = new Map();
  let was = 0, now = 0;
  const twin = (mesh) => {
    if (twins.has(mesh)) return twins.get(mesh);
    const prims = mesh.listPrimitives();
    let out = null;
    let left = 0;
    if (prims.reduce((s, p) => s + p.getIndices().getCount() / 3, 0) >= WORTH) {
      out = doc.createMesh();
      for (const p of prims) {
        const index = Uint32Array.from(p.getIndices().getArray());
        const pos = p.getAttribute("POSITION");
        const at = new Float32Array(pos.getCount() * 3);
        const v = [];
        for (let i = 0; i < pos.getCount(); i++) at.set(pos.getElement(i, v), i * 3);
        const nor = p.getAttribute("NORMAL");
        const uv = p.getAttribute("TEXCOORD_0");
        const extra = new Float32Array(pos.getCount() * 5);
        const e = [];
        for (let i = 0; i < pos.getCount(); i++) {
          if (nor) extra.set(nor.getElement(i, e).slice(0, 3), i * 5);
          if (uv) extra.set(uv.getElement(i, e).slice(0, 2), i * 5 + 3);
        }
        const tris = index.length / 3;
        const cards = /^(Leaves|Petals|Frond)|leaves|foliage/i.test(p.getMaterial()?.getName() ?? "");
        const goal = Math.max(Math.min(tris, 60), Math.round(tris * (tris > 1500 ? 0.14 : 0.3)));
        const less = cards ? thin({ index, position: at }, Math.max(0.3, goal / tris)) : MeshoptSimplifier.simplifyWithAttributes(index, at, 3, extra, 5, [0.3, 0.3, 0.3, 0.5, 0.5], null, goal * 3, 0.03, [])[0];
        left += less.length / 3;
        const q = doc.createPrimitive().setMaterial(p.getMaterial());
        for (const s of p.listSemantics()) q.setAttribute(s, p.getAttribute(s));
        q.setIndices(doc.createAccessor().setType("SCALAR").setBuffer(buffer).setArray(pos.getCount() < 65536 ? Uint16Array.from(less) : less));
        out.addPrimitive(q);
      }
      const had = prims.reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
      if (left > had * 0.7) {
        out.listPrimitives().forEach((p) => p.dispose());
        out.dispose();
        out = null;
      } else {
        was += had;
        now += left;
      }
    }
    twins.set(mesh, out);
    return out;
  };
  for (const n of root.listNodes()) {
    const mesh = n.getMesh() && twin(n.getMesh());
    if (!mesh) continue;
    const t = doc.createNode(`${n.getName()}__far`).setMesh(mesh).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale());
    const up = n.getParentNode();
    if (up) up.addChild(t);
    else root.listScenes()[0].addChild(t);
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
  console.log(`${name}: triangles ${was} -> ${now} far off; ${(before / 1024) | 0} -> ${(fs.statSync(file).size / 1024) | 0} KB`);
}

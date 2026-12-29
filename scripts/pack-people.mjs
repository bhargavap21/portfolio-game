#!/usr/bin/env node
/**
 * Packs the people for the web: fewer bytes, fewer draw calls, and simpler versions for when they are far away.
 *
 *   node scripts/pack-people.mjs                 # every body and anims.glb, in place
 *   node scripts/pack-people.mjs ch42 player     # just these
 *
 * Run it on the files blender/people.py and blender/player.py write (it skips one it has already packed).
 *
 * The crowd's bodies come out as two meshes, Body (one opaque material) and Hair (cut-out), with a `_part` number on
 * every vertex so one material can still tint skin, hair and each garment (Human.tsx, crowdMaterial), and the average
 * brightness of each part in the mesh's extras. The player keeps their meshes by name.
 * Every mesh M gets simpler versions M__L1, M__L2, M__L3 that share its vertices, and the whole body one small
 * "Shadow" mesh, the only thing drawn into the shadow map.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, quantize, resample, dedup } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const DIR = path.join(import.meta.dirname, "..", "public", "models", "people");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** Triangles each simpler version aims for, as a share of the original, and how far (share of body size) it may stray. */
const LODS = [
  { ratio: 0.4, error: 0.0025 },
  { ratio: 0.13, error: 0.008 },
  { ratio: 0.045, error: 0.03 },
];
const SHADOW = { tris: 2200, error: 0.02 };
const PARTS = ["keep", "skin", "hair", "top", "bottom", "shoes"];

function partOf(name, hasSuit) {
  if (/Body/i.test(name)) return "skin";
  if (/Hair|Eyelash/i.test(name)) return "hair";
  if (/Suit|Sweater|Jacket|Hoodie/i.test(name)) return "top";
  if (/Shirt/i.test(name)) return hasSuit ? "keep" : "top"; // a shirt under a jacket keeps its colour
  if (/Pants|Shorts|Jeans|Trousers/i.test(name)) return "bottom";
  if (/Shoes|Sneakers|Boots/i.test(name)) return "shoes";
  return "keep";
}

const lin = (c) => (c <= 0.04045 * 255 ? c / 255 / 12.92 : Math.pow((c / 255 + 0.055) / 1.055, 2.4));
/** Average brightness of a garment's part of the texture, so a recolour keeps the folds but lands on the colour asked for. */
async function meanLum(map, uv) {
  if (!map || !uv) return 0.35;
  const N = 128;
  const { data } = await sharp(Buffer.from(map.getImage())).removeAlpha().resize(N, N, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const at = (v) => Math.min(N - 1, Math.max(0, Math.floor(v * N)));
  let sum = 0;
  const n = uv.length / 2;
  for (let i = 0; i < n; i++) {
    const o = (at(uv[i * 2 + 1]) * N + at(uv[i * 2])) * 3;
    sum += 0.2126 * lin(data[o]) + 0.7152 * lin(data[o + 1]) + 0.0722 * lin(data[o + 2]);
  }
  return Math.max(0.02, sum / n);
}

/** One mesh's arrays out of a primitive, dropping the fourth-rate influences' noise. */
const read = (prim) => ({
  index: Uint32Array.from(prim.getIndices().getArray()),
  position: Float32Array.from(prim.getAttribute("POSITION").getArray()),
  normal: Float32Array.from(prim.getAttribute("NORMAL").getArray()),
  uv: prim.getAttribute("TEXCOORD_0") ? Float32Array.from(prim.getAttribute("TEXCOORD_0").getArray()) : null,
  joints: Uint8Array.from(prim.getAttribute("JOINTS_0").getArray()),
  weights: Float32Array.from(prim.getAttribute("WEIGHTS_0").getArray()),
});
const cat = (T, arrays) => {
  const out = new T(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) out.set(a, at), (at += a.length);
  return out;
};

/** Order triangles and vertices for the GPU's caches and for compression. */
function reorder(m) {
  const [remap, count] = MeshoptEncoder.reorderMesh(m.index, true, true);
  const move = (a, k) => {
    if (!a) return a;
    const out = new a.constructor(count * k);
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let j = 0; j < k; j++) out[remap[i] * k + j] = a[i * k + j];
    return out;
  };
  return { ...m, position: move(m.position, 3), normal: move(m.normal, 3), uv: move(m.uv, 2), joints: move(m.joints, 4), weights: move(m.weights, 4), part: move(m.part, 1) };
}

function simplify(m, ratio, error, cards) {
  const target = Math.floor((m.index.length * ratio) / 3) * 3;
  // Loose hair cards can't be collapsed without tearing: leave some out instead, the way a painter would.
  if (cards) return thin(m, ratio);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(m.index, m.position, 3, m.normal, 3, [0.25, 0.25, 0.25], null, target, error, []);
  return out;
}
/** Keep an even spread of the connected pieces (hair cards) until `ratio` of the triangles is left. */
function thin(m, ratio) {
  const root = Int32Array.from({ length: m.position.length / 3 }, (_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let t = 0; t < m.index.length; t += 3) for (const k of [1, 2]) root[find(m.index[t + k])] = find(m.index[t]);
  const pieces = new Map();
  for (let t = 0; t < m.index.length; t += 3) {
    const r = find(m.index[t]);
    if (!pieces.has(r)) pieces.set(r, []);
    pieces.get(r).push(m.index[t], m.index[t + 1], m.index[t + 2]);
  }
  const all = [...pieces.values()];
  const out = [];
  let want = 0;
  for (const p of all) {
    want += p.length * ratio;
    if (out.length < want) out.push(...p);
  }
  return Uint32Array.from(out);
}

/** Only the vertices the index uses. */
function compact(m) {
  const to = new Map();
  const index = m.index.map((i) => to.get(i) ?? (to.set(i, to.size), to.size - 1));
  const from = [...to.keys()];
  const move = (a, k) => {
    if (!a) return a;
    const out = new a.constructor(from.length * k);
    from.forEach((i, j) => out.set(a.subarray(i * k, i * k + k), j * k));
    return out;
  };
  return { index, position: move(m.position, 3), normal: move(m.normal, 3), uv: move(m.uv, 2), joints: move(m.joints, 4), weights: move(m.weights, 4) };
}

async function shrinkTextures(doc, player) {
  for (const t of doc.getRoot().listTextures()) {
    const img = Buffer.from(t.getImage());
    if (img.byteLength < 90_000) continue;
    const meta = await sharp(img).metadata();
    const { width } = meta;
    // Hair with lossless edges: the same picture at ordinary quality (on the player only the eyelashes use it).
    const out = await sharp(img).resize(Math.min(width, player ? 256 : 512)).webp({ quality: 82, alphaQuality: 80, effort: 6 }).toBuffer();
    if (out.byteLength < img.byteLength) t.setImage(out);
  }
}

async function packBody(id) {
  const file = path.join(DIR, `${id}.glb`);
  const doc = await io.read(file);
  const root = doc.getRoot();
  if (root.listNodes().some((n) => n.getName() === "Shadow")) return console.log(`${id}: already packed`);
  const before = fs.statSync(file).size;
  const player = id === "player";
  const buffer = root.listBuffers()[0];
  const nodes = root.listNodes().filter((n) => n.getMesh() && n.getSkin());
  const skin = nodes[0].getSkin();
  const parent = nodes[0].getParentNode();
  const hasSuit = nodes.some((n) => /Suit/i.test(n.getName()));

  // What will be drawn: [name, material, arrays, extras].
  const meshes = [];
  if (player) {
    for (const n of nodes) for (const p of n.getMesh().listPrimitives()) meshes.push({ name: n.getName(), material: p.getMaterial(), m: read(p), prims: n.getMesh().listPrimitives().length });
    const seen = {};
    for (const x of meshes) if (x.prims > 1) x.name += `_${(seen[x.name] = (seen[x.name] ?? 0) + 1)}`;
  } else {
    const groups = new Map();
    for (const n of nodes)
      for (const p of n.getMesh().listPrimitives()) {
        const part = partOf(n.getName(), hasSuit);
        const k = part === "hair" ? "Hair" : "Body";
        if (!groups.has(k)) groups.set(k, { material: p.getMaterial(), list: [], means: PARTS.map(() => 0.35) });
        const g = groups.get(k);
        if (g.material !== p.getMaterial()) throw new Error(`${id}: ${n.getName()} has its own material`);
        const m = read(p);
        g.means[PARTS.indexOf(part)] = await meanLum(p.getMaterial().getBaseColorTexture(), m.uv);
        g.list.push({ ...m, part: new Uint8Array(m.position.length / 3).fill(PARTS.indexOf(part)) });
      }
    for (const [name, g] of groups) {
      let base = 0;
      const index = cat(Uint32Array, g.list.map((m) => { const out = m.index.map((i) => i + base); base += m.position.length / 3; return out; }));
      const pick = (T, k) => cat(T, g.list.map((m) => m[k]));
      meshes.push({ name, material: g.material, extras: { means: g.means.map((v) => +v.toFixed(4)) }, m: { index, position: pick(Float32Array, "position"), normal: pick(Float32Array, "normal"), uv: pick(Float32Array, "uv"), joints: pick(Uint8Array, "joints"), weights: pick(Float32Array, "weights"), part: pick(Uint8Array, "part") } });
    }
  }
  for (const n of nodes) {
    n.getMesh().listPrimitives().forEach((p) => p.dispose());
    n.getMesh().dispose();
    n.dispose();
  }

  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const idx = (a, n) => accessor("SCALAR", n < 65536 ? Uint16Array.from(a) : a);
  const add = (name, prim, extras) => {
    const mesh = doc.createMesh().addPrimitive(prim); // named by its node
    const node = doc.createNode(name).setMesh(mesh).setSkin(skin);
    if (extras) mesh.setExtras(extras);
    parent.addChild(node);
  };
  const report = [];
  const shadow = [];
  // The player's 80,000 hairs are for a camera right behind them: their file carries enough of them for the usual view,
  // and the rest come later in a file of their own (Human.tsx, FULL_HAIR).
  const hair = meshes.find((x) => x.name === "Player_Hair");
  if (hair) {
    fs.copyFileSync(file, path.join(DIR, "player.tmp.glb"));
    hair.m = compact({ ...hair.m, index: thin(hair.m, 0.4) });
  }
  for (const x of meshes) {
    const m = reorder(x.m);
    const n = m.position.length / 3;
    const attrs = { POSITION: accessor("VEC3", m.position), NORMAL: accessor("VEC3", m.normal), JOINTS_0: accessor("VEC4", m.joints), WEIGHTS_0: accessor("VEC4", m.weights) };
    if (m.uv) attrs.TEXCOORD_0 = accessor("VEC2", m.uv);
    if (m.part) attrs._PART = accessor("SCALAR", m.part);
    const prim = (index) => {
      const p = doc.createPrimitive().setMaterial(x.material).setIndices(idx(index, n));
      for (const [k, a] of Object.entries(attrs)) p.setAttribute(k, a);
      return p;
    };
    add(x.name, prim(m.index), x.extras);
    const cards = /Hair|Eyelash/i.test(x.name);
    const counts = [m.index.length / 3];
    LODS.forEach((l, i) => {
      const s = simplify(m, l.ratio, l.error, cards);
      counts.push(s.length / 3);
      add(`${x.name}__L${i + 1}`, prim(s));
    });
    report.push(`${x.name} ${counts.join("/")}`);
    if (!/Eyelash|Studs|Eyes/i.test(x.name)) shadow.push({ m, cards });
  }

  // One small mesh for the shadow map: position and bones only.
  const total = shadow.reduce((n, s) => n + s.m.index.length / 3, 0);
  let base = 0;
  const parts = shadow.map(({ m, cards }) => {
    const share = Math.min(1, SHADOW.tris / total);
    const index = cards ? thin(m, Math.max(share, 900 / (m.index.length / 3) > 1 ? 1 : 900 / (m.index.length / 3))) : MeshoptSimplifier.simplifySloppy ? MeshoptSimplifier.simplify(m.index, m.position, 3, Math.floor((m.index.length * share) / 3) * 3, SHADOW.error, ["Permissive"])[0] : m.index;
    // Weld by position: without normals and uvs most seams go.
    const key = new Map();
    const from = [];
    const out = index.map((i) => {
      const k = `${m.position[i * 3]},${m.position[i * 3 + 1]},${m.position[i * 3 + 2]}`;
      if (!key.has(k)) key.set(k, from.push(i) - 1);
      return key.get(k);
    });
    const move = (a, k) => a.constructor.from(from.flatMap((i) => [...a.subarray(i * k, i * k + k)]));
    const r = { index: out.map((i) => i + base), position: move(m.position, 3), joints: move(m.joints, 4), weights: move(m.weights, 4) };
    base += from.length;
    return r;
  });
  const s = reorder({ index: cat(Uint32Array, parts.map((p) => p.index)), position: cat(Float32Array, parts.map((p) => p.position)), joints: cat(Uint8Array, parts.map((p) => p.joints)), weights: cat(Float32Array, parts.map((p) => p.weights)) });
  add("Shadow", doc.createPrimitive().setIndices(idx(s.index, s.position.length / 3)).setAttribute("POSITION", accessor("VEC3", s.position)).setAttribute("JOINTS_0", accessor("VEC4", s.joints)).setAttribute("WEIGHTS_0", accessor("VEC4", s.weights)));
  report.push(`Shadow ${s.index.length / 3}`);

  await shrinkTextures(doc, player);
  await save(doc, file);
  if (hair) await packFullHair();
  console.log(`${id}: ${(before / 1024) | 0} -> ${(fs.statSync(file).size / 1024) | 0} KB; triangles ${report.join(", ")}`);
}

/** Every one of the player's hairs, alone in a file: the same mesh on the same skeleton. */
async function packFullHair() {
  const tmp = path.join(DIR, "player.tmp.glb");
  const doc = await io.read(tmp);
  fs.rmSync(tmp);
  for (const n of doc.getRoot().listNodes()) if (n.getMesh() && n.getName() !== "Player_Hair") n.dispose();
  for (const m of doc.getRoot().listMaterials()) if (m.getName() === "Hair") m.dispose();
  const node = doc.getRoot().listNodes().find((n) => n.getMesh());
  const p = node.getMesh().listPrimitives()[0];
  const m = reorder(read(p));
  const buffer = doc.getRoot().listBuffers()[0];
  const set = (k, type, a) => p.setAttribute(k, doc.createAccessor().setType(type).setArray(a).setBuffer(buffer));
  set("POSITION", "VEC3", m.position);
  set("NORMAL", "VEC3", m.normal);
  set("TEXCOORD_0", "VEC2", m.uv);
  set("JOINTS_0", "VEC4", m.joints);
  set("WEIGHTS_0", "VEC4", m.weights);
  p.setIndices(doc.createAccessor().setType("SCALAR").setArray(Uint16Array.from(m.index)).setBuffer(buffer));
  await save(doc, path.join(DIR, "player-hair.glb"));
}

async function save(doc, file) {
  // A tenth of a millimetre is plenty: round positions so they compress (they stay floats, which skinning wants).
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) {
      const a = p.getAttribute("POSITION").getArray();
      for (let i = 0; i < a.length; i++) a[i] = Math.round(a[i] * 8192) / 8192;
    }
  await doc.transform(prune({ keepExtras: true, keepLeaves: true, keepAttributes: true }), quantize({ pattern: /^(NORMAL|TEXCOORD_\d+|WEIGHTS_\d+)$/, quantizeNormal: 10, quantizeTexcoord: 13, quantizeWeight: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
}

/** The clips turn bones; only the hips also move. The rest of their tracks never change and only cost time and bytes. */
async function packClips(name) {
  const file = path.join(DIR, `${name}.glb`);
  const doc = await io.read(file);
  const before = fs.statSync(file).size;
  let dropped = 0;
  for (const a of doc.getRoot().listAnimations())
    for (const c of a.listChannels()) {
      const kind = c.getTargetPath();
      if (kind === "rotation" || (kind === "translation" && c.getTargetNode().getName() === "Hips")) continue;
      const s = c.getSampler();
      c.dispose();
      s.dispose();
      dropped++;
    }
  if (!dropped) return console.log(`${name}: already packed`);
  await doc.transform(resample({ tolerance: 1e-5 }), prune({ keepLeaves: true }));
  for (const a of doc.getRoot().listAnimations())
    for (const c of a.listChannels())
      if (c.getTargetPath() === "rotation") {
        const o = c.getSampler().getOutput();
        const q = o.getArray();
        if (q instanceof Float32Array) o.setArray(Int16Array.from(q, (v) => Math.round(v * 32767))).setNormalized(true);
      }
  await doc.transform(dedup());
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
  console.log(`${name}: ${(before / 1024) | 0} -> ${(fs.statSync(file).size / 1024) | 0} KB, ${dropped} still tracks dropped`);
}

const only = process.argv.slice(2);
for (const id of ["ch01", "ch23", "ch31", "ch33", "ch42", "player"]) if (!only.length || only.includes(id)) await packBody(id);
if (!only.length || only.includes("anims")) await packClips("anims");

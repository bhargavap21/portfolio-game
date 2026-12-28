#!/usr/bin/env node
/**
 * Records every landmark's room as the game builds it (meshes, average colours, lamps) into
 * .cache/rooms/<id>.json, for blender/bake_rooms.py to light. Needs a build: it starts `next start` itself.
 *
 *   npm run build && node scripts/dump-rooms.cjs [--only mobius,uw]
 */
const fs = require("node:fs");
const path = require("node:path");
const { withGame, arg } = require("./game-page.cjs");

const OUT = path.join(__dirname, "..", ".cache", "rooms");

/** Runs in the page: the mounted room as plain arrays, in the site's own frame. */
function record() {
  const { id, group, lamps, lamp, atlas } = window.__room;
  group.updateWorldMatrix(true, true);
  const inv = group.matrixWorld.clone().invert();
  const b64 = (a) => {
    const u = new Uint8Array(a.buffer);
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const cv = document.createElement("canvas");
  cv.width = cv.height = 8;
  const g2 = cv.getContext("2d", { willReadFrequently: true });
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const means = new Map();
  const mean = (t) => {
    if (!t?.image) return [1, 1, 1];
    if (!means.has(t.image)) {
      g2.clearRect(0, 0, 8, 8);
      g2.drawImage(t.image, 0, 0, 8, 8);
      const d = g2.getImageData(0, 0, 8, 8).data;
      const m = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) (n++, m.forEach((_, k) => (m[k] += lin(d[i + k] / 255))));
      means.set(t.image, m.map((v) => v / Math.max(1, n)));
    }
    return means.get(t.image);
  };
  const geos = [];
  const seen = new Map();
  const items = [];
  group.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const m = o.material;
    if (m.name === "lamp" || o.name === "rug") return; // lamps are given as lights; rugs take the floor's light
    if (!seen.has(o.geometry)) {
      const p = o.geometry.attributes.position;
      const pos = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) pos.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
      const uv = o.name === "bake" && o.geometry.attributes.uv1;
      const x = o.geometry.index;
      seen.set(o.geometry, geos.length);
      geos.push({ pos: b64(pos), index: x ? b64(Uint32Array.from(x.array)) : null, uv: uv ? b64(Float32Array.from(uv.array)) : null });
    }
    const map = mean(m.map);
    const color = [m.color.r, m.color.g, m.color.b].map((v, k) => v * map[k]);
    let emit = null;
    if (m.type === "MeshBasicMaterial") emit = color;
    else if (m.emissiveIntensity > 0 && m.emissiveMap) emit = mean(m.emissiveMap).map((v, k) => v * m.emissiveIntensity * [m.emissive.r, m.emissive.g, m.emissive.b][k]);
    const base = inv.clone().multiply(o.matrixWorld);
    const mats = [];
    if (o.isInstancedMesh) {
      const im = base.clone();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, im);
        mats.push(base.clone().multiply(im).toArray());
      }
    } else mats.push(base.toArray());
    items.push({ geo: seen.get(o.geometry), mats, color, emit, glass: m.name === "glass", bake: o.name === "bake" });
  });
  return { id, lamps, lamp, atlas, geos, items };
}

withGame({ query: "bake&weather=clear&tod=12", size: "480x300" }, async ({ page, sleep }) => {
  fs.mkdirSync(OUT, { recursive: true });
  // Nothing here needs a picture, and software rendering is what makes this slow.
  await page.evaluate(() => (window.__three.gl.render = () => {}));
  const ids = arg("only", "") ? arg("only", "").split(",") : await page.evaluate(() => Object.keys(window.__sites));
  const count = (i) => page.evaluate((id) => {
    let n = 0;
    if (window.__room?.id === id) window.__room.group.traverse((o) => (n += o.isInstancedMesh ? 1 : 0));
    return n;
  }, i);
  for (const id of ids) {
    await page.evaluate((i) => window.__store.getState().travel(window.__sites[i].desk.x, window.__sites[i].desk.z, 1, 0), id);
    // The furniture arrives after the walls: wait until it is there and has stopped growing.
    for (let last = -1, n = 0, i = 0; !(n > 3 && n === last); i++) {
      if (i > 90) throw new Error(`${id} never finished loading`);
      await sleep(700);
      last = n;
      n = await count(id);
    }
    const room = await page.evaluate(record);
    fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(room));
    console.log(id.padEnd(12), room.items.length, "meshes,", room.items.reduce((s, i) => s + i.mats.length, 0), "pieces,", room.lamps.length, "lamps");
  }
});

#!/usr/bin/env node
/**
 * Photographs the landmarks' rooms from fixed spots, without the player or the HUD, and counts what each
 * room costs to draw. Run it before and after changing rooms.ts.
 *
 *   npm run build && node scripts/room-shots.cjs --out /tmp/rooms [--only mobius,uw] [--views back,left,right,front]
 *   node scripts/room-shots.cjs --play          # what a player sees at reception, HUD and all
 */
const fs = require("node:fs");
const path = require("node:path");
const { withGame, arg } = require("./game-page.cjs");

const OUT = arg("out", "/tmp/rooms");
const VIEWS = arg("views", "back,left,right,front").split(",");
const PLAY = process.argv.includes("--play");
const DEVICE = arg("device", null);

withGame({ query: `weather=clear&tod=${arg("tod", "13")}`, size: arg("size", "1280x760"), device: DEVICE }, async ({ page, sleep }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const ids = arg("only", "") ? arg("only", "").split(",") : await page.evaluate(() => Object.keys(window.__sites));
  for (const id of ids) {
    await page.evaluate((i) => window.__store.getState().travel(window.__sites[i].desk.x, window.__sites[i].desk.z, 1, 0), id);
    // Software rendering takes seconds a frame, so don't draw until the room has arrived and stopped growing.
    await page.evaluate(() => {
      const { gl } = window.__three;
      window.__draw ??= gl.render;
      gl.render = () => {};
    });
    const pieces = () => page.evaluate(() => {
      let walls = 0;
      let n = 0;
      window.__three.scene.traverse((o) => ((walls += o.name === "bake" ? 1 : 0), (n += o.isMesh ? 1 : 0)));
      return walls ? n : 0;
    });
    for (let last = -1, n = 0, i = 0; i < 40 && !(n && n === last); i++) {
      await sleep(900);
      last = n;
      n = await pieces();
    }
    await page.evaluate(() => (window.__three.gl.render = window.__draw));
    await sleep(PLAY ? 5000 : 100);
    if (PLAY) {
      await page.screenshot({ path: path.join(OUT, `${id}-play.png`) });
      console.log(id);
      continue;
    }
    // Stop the game, then draw single frames from cameras of our own.
    await page.evaluate(() => window.__store.getState().setOverlay("pause"));
    await sleep(300);
    const out = await page.evaluate(
      ([i, views]) => {
        const { gl, scene, camera } = window.__three;
        const s = window.__sites[i];
        const { x0, x1, z0, z1, y1 } = s.room;
        const cx = (x0 + x1) / 2;
        const cam = camera.clone();
        cam.clearViewOffset();
        cam.fov = 66;
        cam.updateProjectionMatrix();
        const P = {
          back: [[cx + 1.6, 2.5, z1 - 0.7], [cx - 0.3, 1.7, z0]],
          left: [[cx + (x1 - cx) * 0.5, 2.2, z1 - 2], [x0, 1.4, z0 + (z1 - z0) * 0.3]],
          right: [[cx - (x1 - cx) * 0.5, 2.2, z1 - 2], [x1, 1.4, z0 + (z1 - z0) * 0.3]],
          front: [[cx - 1.5, 2.6, z0 + 0.8], [cx + 0.5, 1.2, z1]],
          top: [[cx, y1 + 40, (z0 + z1) / 2 + 0.01], [cx, 0, (z0 + z1) / 2]],
        };
        return views.map((v) => {
          cam.position.set(...P[v][0]);
          cam.lookAt(...P[v][1]);
          cam.updateMatrixWorld();
          window.__street?.(cam);
          gl.info.reset();
          gl.shadowMap.autoUpdate = false;
          gl.render(scene, cam);
          gl.shadowMap.autoUpdate = true;
          const url = gl.domElement.toDataURL("image/jpeg", 0.92);
          return { v, url, calls: gl.info.render.calls, tris: gl.info.render.triangles };
        });
      },
      [id, VIEWS],
    );
    for (const o of out) fs.writeFileSync(path.join(OUT, `${id}-${o.v}.jpg`), Buffer.from(o.url.split(",")[1], "base64"));
    console.log(id.padEnd(12), out.map((o) => `${o.v}: ${o.calls} draws, ${Math.round(o.tris / 1000)}k tris`).join("  "));
    await page.evaluate(() => window.__store.getState().setOverlay(null));
  }
});

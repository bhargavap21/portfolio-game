#!/usr/bin/env node
/**
 * Screenshots of the same spot at several times of day and weathers, from one page load.
 *
 *   npm run build && node scripts/sky-shots.cjs
 *   node scripts/sky-shots.cjs --at mobius --turn 1120 --walk 2500 --shots "7:clear,12:clear,12:rain,18.4:storm,23:clear" --out /tmp/sky
 *
 * Each shot is hour:weather ("storm!" adds a lightning strike). The camera is tilted up a little so the sky is in frame. Exits 1 on a
 * page error. Uses window.__atmos (atmosphere.ts) to set the clock and settle the weather at once.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg("port", 3101));
const OUT = arg("out", "/tmp/sky-shots");
const SHOTS = arg("shots", "7:clear,10:clear,13:clear,16.5:cloudy,18.4:clear,19.2:clear,23:clear,13:overcast,13:rain,21:rain,17:storm,9:fog");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = `http://localhost:${PORT}`;
  const next = path.join(__dirname, "..", "node_modules", ".bin", "next");
  const server = spawn(next, ["start", "-p", String(PORT)], { cwd: path.join(__dirname, ".."), stdio: "ignore" });
  let failed = false;
  let browser;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base)).ok) break;
      } catch {}
      await sleep(500);
    }
    browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
    const [vw, vh] = arg("size", "1100x700").split("x").map(Number);
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const q = new URLSearchParams({ q: arg("quality", "high"), weather: "clear" });
    if (arg("at", "")) q.set("at", arg("at", ""));
    await page.goto(`${base}/?${q}`);
    await page.getByText("Explore the city").click({ timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector(".loading"), null, { timeout: 240000 });
    await require("./game-page.cjs").filled(page);
    await sleep(1500);
    // Tilt the camera up so the sky is in frame (synthetic drag: headless has no pointer lock).
    await page.evaluate((turn) => {
      document.querySelector("canvas").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      for (let i = 0; i < 12; i++) window.dispatchEvent(new MouseEvent("mousemove", { movementX: turn / 12, movementY: -30 }));
      window.dispatchEvent(new MouseEvent("mouseup"));
    }, Number(arg("turn", 0)));
    // Walk forward first (--walk ms), e.g. out of a site's marker and onto the street.
    if (Number(arg("walk", 0)) > 0) {
      await page.keyboard.down("w");
      await sleep(Number(arg("walk", 0)));
      await page.keyboard.up("w");
      await sleep(800);
    }
    for (const s of SHOTS.split(",")) {
      const [hour, weather] = s.split(":");
      await page.evaluate(
        ([h, w]) => {
          const a = window.__atmos;
          a.setTime(h);
          a.setWeather(w.replace("!", ""));
          a.snapWeather();
          // No random lightning in a shot; "storm!" asks for a strike right as it is taken.
          a.atmos.nextStrike = 1e9;
          a.atmos.flash = 0;
        },
        [hour, weather],
      );
      await sleep(2500);
      if (weather.endsWith("!")) {
        await page.evaluate(() => (window.__atmos.atmos.flash = 1));
        await sleep(60);
      }
      const file = path.join(OUT, `${String(hour).replace(".", "_")}-${weather.replace("!", "-flash")}.png`);
      await page.screenshot({ path: file });
      console.log(s.padEnd(14), file);
    }
    if (errors.length) {
      failed = true;
      console.log(`\n${errors.length} page error(s):`);
      [...new Set(errors)].slice(0, 10).forEach((e) => console.log("  " + e));
    } else console.log("\nno page errors");
  } catch (e) {
    failed = true;
    console.error(String(e));
  } finally {
    await browser?.close();
    server.kill();
  }
  process.exit(failed ? 1 : 0);
})();

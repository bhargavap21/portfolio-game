#!/usr/bin/env node
/**
 * Headless walk-through of the built game. Starts `next start` itself, drives the keyboard,
 * prints the player's position after every step and saves a screenshot per step.
 *
 *   npm run build && node scripts/playtest.cjs
 *   node scripts/playtest.cjs --at mobius --keys "s:1500,Shift+s:1500,e:800" --out /tmp/shots
 *   node scripts/playtest.cjs --url http://localhost:3000        # use a server you already run
 *
 * --keys is a comma list of steps. "w:1500" holds W for 1.5 s; "Shift+w:1500" sprints;
 * a step without a time ("m", "Escape") is a single press. Exits 1 on any page error.
 * --early starts walking at once, while the city is still filling in.
 * --tod dawn|day|sunset|night or an hour (14.5) sets the clock; --weather clear|rain|storm|fog|... the weather; --size 1280x720 the viewport; --quality high turns post on.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  console.error("playwright is not installed. Run: npm i -D playwright && npx playwright install chromium");
  process.exit(2);
}

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg("port", 3100));
const OUT = arg("out", "/tmp/playtest");
const AT = arg("at", "");
const KEYS = arg("keys", "w:1500,Shift+w:1500,ArrowLeft:600,m,Escape,j,Escape,h,Escape");
const EXTERNAL = arg("url", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error(`no server at ${url}; did you run npm run build?`);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = EXTERNAL || `http://localhost:${PORT}`;
  let server = null;
  if (!EXTERNAL) {
    const next = path.join(__dirname, "..", "node_modules", ".bin", "next");
    server = spawn(next, ["start", "-p", String(PORT)], { cwd: path.join(__dirname, ".."), stdio: "ignore" });
  }
  let failed = false;
  let browser;
  try {
    await waitFor(base);
    browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
    const [vw, vh] = arg("size", "1100x700").split("x").map(Number);
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    const q = new URLSearchParams({ q: arg("quality", "low") });
    if (AT) q.set("at", AT);
    if (arg("tod", "")) q.set("tod", arg("tod", ""));
    if (arg("weather", "")) q.set("weather", arg("weather", ""));
    await page.goto(`${base}/?${q}`);
    await page.getByText("Explore the city").click({ timeout: 30000 });
    // Wait for the loading screen (models, textures, sky) to clear before the first step.
    await page.waitForFunction(() => !document.querySelector(".loading"), null, { timeout: 240000 });
    // Then for the rest of the city, unless the first seconds are what you want to see (--early).
    if (!process.argv.includes("--early")) await require("./game-page.cjs").filled(page);
    await sleep(2000);

    const where = () =>
      page.evaluate(() => (window.__game ? window.__game.pos.toArray().map((v) => +v.toFixed(2)) : null));
    const shot = async (name) => {
      const file = path.join(OUT, `${name}.png`);
      await page.screenshot({ path: file });
      return file;
    };
    console.log("start", JSON.stringify(await where()), await shot("00-start"));

    let n = 0;
    for (const step of KEYS.split(",").map((s) => s.trim()).filter(Boolean)) {
      n++;
      const [combo, ms] = step.split(":");
      const keys = combo.split("+");
      if (ms) {
        for (const k of keys) await page.keyboard.down(k);
        await sleep(Number(ms));
      } else {
        await page.keyboard.press(combo);
        await sleep(700);
      }
      const label = `${String(n).padStart(2, "0")}-${step.replace(/[^a-z0-9]+/gi, "_")}`;
      const file = await shot(label); // taken while the keys are still held, so motion is visible
      if (ms) for (const k of keys.reverse()) await page.keyboard.up(k);
      const pos = await where();
      const fell = pos && pos[1] < -5 ? "  <-- FELL" : "";
      console.log(step.padEnd(16), JSON.stringify(pos), file + fell);
      if (fell) failed = true;
    }
    if (errors.length) {
      failed = true;
      console.log(`\n${errors.length} page error(s):`);
      [...new Set(errors)].slice(0, 10).forEach((e) => console.log("  " + e));
    } else console.log("\nno page errors");
    console.log(`screenshots in ${OUT} — open them: a clean log with a blank canvas is still a failure`);
  } catch (e) {
    failed = true;
    console.error(String(e));
  } finally {
    await browser?.close();
    server?.kill();
  }
  process.exit(failed ? 1 : 0);
})();

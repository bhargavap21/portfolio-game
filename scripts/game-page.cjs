/** Shared by the room scripts: the built game, open in a headless browser, past the loading screen. */
const { spawn } = require("node:child_process");
const path = require("node:path");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withGame({ query = "", size = "1280x760", device = null }, fn) {
  const { chromium, devices } = require("playwright");
  const port = Number(arg("port", 3100 + Math.floor(Math.random() * 800)));
  const root = arg("root", path.join(__dirname, ".."));
  const server = spawn(path.join(root, "node_modules", ".bin", "next"), ["start", "-p", String(port)], { cwd: root, stdio: "ignore" });
  let browser;
  const errorsSoFar = [];
  let failed = false;
  try {
    const base = `http://localhost:${port}`;
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(base)).ok) break;
      } catch {}
      if (i > 60) throw new Error("no server: did you run npm run build?");
      await sleep(300);
    }
    browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
    const [width, height] = size.split("x").map(Number);
    const context = await browser.newContext(device ? devices[device] : { viewport: { width, height } });
    const page = await context.newPage();
    const errors = errorsSoFar;
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`${base}/?q=${arg("quality", "low")}&${query}`);
    await page.getByText("Explore the city").click({ timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector(".loading"), null, { timeout: 240000 });
    await sleep(800);
    await fn({ page, sleep, errors });
    if (errors.length) {
      failed = true;
      console.log(`${errors.length} page error(s):\n  ${[...new Set(errors)].slice(0, 8).join("\n  ")}`);
    } else console.log("no page errors");
  } catch (e) {
    failed = true;
    console.error(String(e), errorsSoFar.slice(0, 5));
  } finally {
    await browser?.close();
    server.kill();
  }
  process.exit(failed ? 1 : 0);
}

module.exports = { withGame, arg, sleep };

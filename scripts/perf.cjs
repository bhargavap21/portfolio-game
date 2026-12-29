#!/usr/bin/env node
/**
 * Speed measurements that can be repeated: how long until you can walk, how much is downloaded before that,
 * and what a frame costs on the fixed route of `/?bench` (components/game/Bench.tsx).
 *
 *   npm run build && node scripts/perf.cjs --label "baseline"
 *   node scripts/perf.cjs --label x --only load|frames --root <another built checkout> --runs 3
 *
 * Load: the build is served the way Vercel does (HTTP/2, Brotli, its cache headers) to Chromium with the network
 * held to a profile. "Playable" is the moment the player has moved after W is held down, with no loading screen
 * over the game. "All in place" is when the last of the city has come in round you. Drawing is skipped (`--draw` keeps it): a cloud machine has no graphics card, and drawing in
 * software takes seconds a frame. So the graphics card's own share is missing from every number here.
 *
 * --read 3000 presses Explore 3 s after the page is asked for, like someone who reads the first screen, not at once.
 *
 * Frames: draw calls and triangles sent per frame, and the main thread's milliseconds per frame. No frame rate:
 * open `/?bench` on a real device for that. Appends one line of JSON per run to --out (default /tmp/perf.jsonl).
 */
const { spawn, execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const http2 = require("node:http2");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { chromium } = require("playwright");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const ROOT = arg("root", path.join(__dirname, ".."));
const LABEL = arg("label", "unnamed");
const OUT = arg("out", "/tmp/perf.jsonl");
const RUNS = Number(arg("runs", 3));
const ONLY = arg("only", "");
const DRAW = process.argv.includes("--draw");
const READ = Number(arg("read", 0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mbps = (n) => (n * 1e6) / 8;

/** Download speed, round trip, processor slowdown, screen. */
const PROFILES = {
  "Laptop, fast fibre (300 Mbps)": { down: mbps(300), rtt: 10, cpu: 1 },
  "Laptop, home wifi (50 Mbps)": { down: mbps(50), rtt: 30, cpu: 1 },
  "Phone, 4G (12 Mbps)": { down: mbps(12), rtt: 60, cpu: 4, phone: true },
};

/** HTTP/2 and Brotli in front of `next start`, which has neither. */
function front(port, upstream) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "perf-"));
  const [key, cert] = [path.join(dir, "k.pem"), path.join(dir, "c.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
  const spki = crypto.createHash("sha256").update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  const packed = new Map();
  const server = http2.createSecureServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!k.startsWith(":") && k !== "accept-encoding") headers[k] = v;
    http.get({ port: upstream, path: req.url, headers, agent: false }, (up) => {
      const parts = [];
      up.on("data", (d) => parts.push(d));
      up.on("end", () => {
        let body = Buffer.concat(parts);
        const h = { ...up.headers };
        for (const k of ["connection", "keep-alive", "transfer-encoding", "content-length"]) delete h[k];
        if (up.statusCode === 200 && /javascript|text|json|gltf|octet/.test(h["content-type"] ?? "") && !/\.bin/.test(req.url)) {
          const id = req.url + body.length;
          if (!packed.has(id)) packed.set(id, zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }));
          body = packed.get(id);
          h["content-encoding"] = "br";
        }
        if (body.length) h["content-length"] = body.length;
        res.writeHead(up.statusCode, h);
        res.end(body);
      });
    }).on("error", () => res.destroy());
  });
  return new Promise((ok) => server.listen(port, () => ok({ spki, close: () => server.close() })));
}

/** In the page before anything else: count what is drawn, time each frame, and note when you can walk. */
function probe({ draw, read }) {
  const S = (window.__perf = { calls: 0, tris: 0, texBytes: 0, frames: [], marks: [], links: 0 });
  const P = WebGL2RenderingContext.prototype;
  const add = (mode, n, k) => {
    S.calls++;
    if (mode === 4) S.tris += (n / 3) * k;
    else if (mode === 5 || mode === 6) S.tris += (n - 2) * k;
  };
  const wrap = (name, count) => {
    const real = P[name];
    P[name] = function (...a) {
      count(a);
      if (draw) return real.apply(this, a);
    };
  };
  wrap("drawElements", (a) => add(a[0], a[1], 1));
  wrap("drawArrays", (a) => add(a[0], a[2], 1));
  wrap("drawElementsInstanced", (a) => add(a[0], a[1], a[4]));
  wrap("drawArraysInstanced", (a) => add(a[0], a[2], a[3]));
  const link = P.linkProgram;
  P.linkProgram = function (p) {
    S.links++;
    return link.call(this, p);
  };
  // Every callback of one frame runs with the same timestamp.
  const raf = window.requestAnimationFrame.bind(window);
  let cur = null;
  window.requestAnimationFrame = (fn) =>
    raf((t) => {
      if (!cur || cur.t !== t) {
        cur = { t, ms: 0, calls: 0, tris: 0, links: 0 };
        S.frames.push(cur);
      }
      const [c, tr, l, t0] = [S.calls, S.tris, S.links, performance.now()];
      try {
        fn(t);
      } finally {
        cur.ms += performance.now() - t0;
        cur.calls += S.calls - c;
        cur.tris += S.tris - tr;
        cur.links += S.links - l;
      }
    });
  window.__benchMark = (name) => S.marks.push({ name, t: performance.now() });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => (S.long ??= []).push({ t: e.startTime, ms: e.duration }))).observe({ entryTypes: ["longtask"] });
  if (new URLSearchParams(location.search).has("bench")) return;
  // Go in the moment the button is there, hold W, and wait to have moved.
  const tick = () => {
    const now = performance.now();
    const button = [...document.querySelectorAll(".intro button")].find((b) => /Explore/.test(b.textContent));
    if (button) S.intro ??= now;
    if (button && !S.click && now >= read) {
      S.click = now;
      button.click();
      return void raf(tick);
    }
    const g = window.__game;
    if (S.click && g && !document.querySelector(".loading") && !document.querySelector(".intro")) {
      if (!S.from) {
        S.from = g.pos.toArray();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", key: "s", bubbles: true }));
      } else if (Math.hypot(g.pos.x - S.from[0], g.pos.z - S.from[2]) > 0.05) {
        S.playable = now;
        return void raf(whole);
      }
    }
    raf(tick);
  };
  // Then the rest of the city comes in round you (Stages.tsx). Builds from before that had it all at once.
  const whole = () => {
    const st = window.__store?.getState();
    if (st?.stage === undefined || st.stage > 5) S.whole = performance.now();
    else raf(whole);
  };
  raf(tick);
}

const at = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const median = (a) => at(a, 0.5);

async function open(browser, p, url, context) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  let bytes = 0;
  let requests = 0;
  const urls = new Map();
  cdp.on("Network.responseReceived", (e) => urls.set(e.requestId, e.response.url));
  const byFile = {};
  cdp.on("Network.loadingFinished", (e) => {
    bytes += e.encodedDataLength;
    requests++;
    const u = new URL(urls.get(e.requestId) ?? "x:/").pathname;
    byFile[u] = (byFile[u] ?? 0) + e.encodedDataLength;
  });
  if (p) {
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: p.rtt, downloadThroughput: p.down, uploadThroughput: p.down / 4 });
    if (p.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.cpu });
  }
  await page.addInitScript(probe, { draw: DRAW, read: READ });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: "commit" });
  return { page, errors, net: () => ({ bytes, requests, byFile }) };
}

const contextOf = (browser, phone) => {
  const { devices } = require("playwright");
  return browser.newContext({ ...(phone ? devices["Pixel 7"] : { viewport: { width: 1440, height: 900 } }), ignoreHTTPSErrors: false });
};

(async () => {
  const port = 4100 + Math.floor(Math.random() * 800);
  const server = spawn(path.join(ROOT, "node_modules", ".bin", "next"), ["start", "-p", String(port)], { cwd: ROOT, stdio: "ignore" });
  const proxy = await front(port + 1000, port);
  const base = `https://localhost:${port + 1000}`;
  let browser;
  const record = { label: LABEL, when: new Date().toISOString(), load: {}, frames: null };
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(`http://localhost:${port}`).then((r) => r.ok, () => false)) break;
      await sleep(300);
    }
    const launch = () => chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", `--ignore-certificate-errors-spki-list=${proxy.spki}`] });
    if (ONLY !== "frames")
      for (const [name, p] of Object.entries(PROFILES)) {
        const first = [];
        const again = [];
        for (let r = 0; r < RUNS; r++) {
          browser = await launch();
          const context = await contextOf(browser, p.phone);
          for (const list of [first, again]) {
            const { page, net, errors } = await open(browser, p, `${base}/`, context);
            await page.waitForFunction(() => window.__perf?.whole, null, { timeout: 240000, polling: 100 }).catch(() => {});
            const s = await page.evaluate(() => ({ intro: window.__perf.intro, playable: window.__perf.playable, wait: window.__perf.playable - window.__perf.click, whole: window.__perf.whole, hitch: Math.max(0, ...(window.__perf.long ?? []).filter((l) => l.t > window.__perf.playable).map((l) => l.ms)), busy: (window.__perf.long ?? []).reduce((a, l) => a + l.ms, 0) }));
            const n = net();
            list.push({ ...s, ...n });
            if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 4));
            if (process.argv.includes("--stages")) console.log("  ", (await page.evaluate(() => performance.getEntriesByType("mark").map((m) => `${m.name} ${Math.round(m.startTime)}`))).filter((m) => m.startsWith("stage")).join(", "));
            if (process.argv.includes("--files") && list === first && r === 0)
              for (const [u, b] of Object.entries(n.byFile).sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`   ${(b / 1024).toFixed(0).padStart(6)} KB  ${u}`);
            await sleep(1500); // let the cache write what it has
            await page.close();
          }
          await browser.close();
        }
        const of = (l) => ({ playable: Math.round(median(l.map((x) => x.playable ?? 1e9))), whole: Math.round(median(l.map((x) => x.whole ?? 1e9))), hitch: Math.round(median(l.map((x) => x.hitch))), intro: Math.round(median(l.map((x) => x.intro ?? 1e9))), wait: Math.round(median(l.map((x) => x.wait ?? 1e9))), busy: Math.round(median(l.map((x) => x.busy))), mb: +(median(l.map((x) => x.bytes)) / 1048576).toFixed(2), requests: median(l.map((x) => x.requests)) });
        record.load[name] = { first: of(first), again: of(again) };
        for (const [k, v] of Object.entries(record.load[name])) console.log(`${name.padEnd(32)} ${k.padEnd(6)} playable ${(v.playable / 1000).toFixed(2)} s (${(v.wait / 1000).toFixed(2)} s after the click)  all in place ${(v.whole / 1000).toFixed(2)} s  longest freeze after ${v.hitch} ms  intro ${(v.intro / 1000).toFixed(2)} s  main thread busy ${(v.busy / 1000).toFixed(2)} s  ${v.mb} MB in ${v.requests} requests`);
      }
    if (ONLY !== "load") {
      record.frames = {};
      for (const phone of [false, true]) {
        browser = await launch();
        const context = await contextOf(browser, phone);
        const { page, errors } = await open(browser, null, `${base}/?bench&sky=medium`, context);
        await page.waitForFunction(() => window.__bench, null, { timeout: 400000, polling: 500 });
        const { frames, marks, bench } = await page.evaluate(() => ({ frames: window.__perf.frames, marks: window.__perf.marks, bench: window.__bench }));
        const legs = {};
        const run = [];
        const arrive = [];
        marks.slice(0, -1).forEach((m, i) => {
          const f = frames.filter((x) => x.t > m.t && x.t <= marks[i + 1].t);
          (m.name.startsWith("run") ? run : arrive).push(...f);
          if (m.name.startsWith("run")) legs[m.name.slice(4)] = { calls: Math.round(mean(f.map((x) => x.calls))), ktris: Math.round(mean(f.map((x) => x.tris)) / 1000), ms: +mean(f.map((x) => x.ms)).toFixed(1), worst: Math.round(Math.max(...f.map((x) => x.ms))) };
        });
        const ms = run.map((x) => x.ms);
        const r = (record.frames[phone ? "phone" : "desktop"] = {
          calls: Math.round(mean(run.map((x) => x.calls))), ktris: Math.round(mean(run.map((x) => x.tris)) / 1000),
          ms: +mean(ms).toFixed(1), p95: +at(ms, 0.95).toFixed(1), p99: +at(ms, 0.99).toFixed(1), worst: Math.round(Math.max(...ms)), over33: ms.filter((x) => x > 33).length, frames: ms.length,
          arriveWorst: Math.round(Math.max(...arrive.map((x) => x.ms))), links: run.reduce((a, x) => a + x.links, 0) + arrive.reduce((a, x) => a + x.links, 0), legs, dist: bench.legs.map((l) => Math.round(l.dist)),
        });
        console.log(phone ? "phone  " : "desktop", JSON.stringify(r));
        if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 4));
        await browser.close();
      }
    }
    fs.appendFileSync(OUT, JSON.stringify(record) + "\n");
  } finally {
    await browser?.close().catch(() => {});
    proxy.close();
    server.kill();
  }
  process.exit(0);
})();

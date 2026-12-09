// Checks the game's saves logic against a stand-in for the Arcadible SDK, so
// each failure the real one can report is met on purpose:
//   node tools/savestest.mjs        (after npm run build)
//
// The package shares the page's `arcadible` when one is already there, so a
// stand-in set before the game's script runs is the one the game uses. The
// real SDK, in a real play page, is tools/sdktest.mjs's job.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

const DIST = ".arcadible-public";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };
const PLAYS = JSON.parse(readFileSync(new URL("./plays.json", import.meta.url), "utf8"));
const OLD_PROGRESS = '{"format":1,"current":4,"levels":{"dawn-1":{"done":true,"dew":0,"scorches":0},"dawn-2":{"done":true,"dew":0,"scorches":0},"dawn-3":{"done":true,"dew":0,"scorches":0},"dawn-4":{"done":true,"dew":3,"scorches":0}}}';
const OLD_SETTINGS = '{"format":1,"sound":false}';
const old = (version = "1.0.0") => ({
  progress: { data: OLD_PROGRESS, version, savedAt: "2026-11-05T10:00:00.000Z" },
  settings: { data: OLD_SETTINGS, version, savedAt: "2026-11-05T10:00:00.000Z" },
});

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const f = join(DIST, p);
  if (!existsSync(f) || statSync(f).isDirectory()) return res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  headless: true,
  protocolTimeout: 600000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--use-gl=angle", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
});

// The stand-in: the calls the game makes, a store it keeps, and switches.
function standIn(opts) {
  const fake = {
    store: opts.store || {},
    where: opts.where === undefined ? "game" : opts.where,
    build: opts.build === undefined ? { version: "1.1.0", channel: "production" } : opts.build,
    failRead: opts.failRead || null, // a code, while reads fail
    failWrite: opts.failWrite || null, // [code, retry], while writes fail
    reads: 0,
    writes: [],
    listeners: { pause: [], resume: [] },
    splash: [],
  };
  const error = (code, retry) => Object.assign(new Error(code), { name: "ArcadibleError", code, retry });
  const infoOf = (name) => (fake.store[name] ? { name, version: fake.store[name].version, savedAt: fake.store[name].savedAt } : null);
  globalThis.__fake = fake;
  globalThis.arcadible = {
    version: "1.7.5",
    get build() {
      return fake.build;
    },
    context: null,
    system: null,
    init: async (o) => void fake.splash.push(o?.splash ? "init:splash" : "init"),
    splash: { progress: (n) => void fake.splash.push(`progress:${n}`), hide: async () => void fake.splash.push("hide") },
    on(name, listener) {
      fake.listeners[name].push(listener);
      return () => {};
    },
    saves: {
      get where() {
        return fake.where;
      },
      async read(name) {
        fake.reads++;
        if (fake.failRead) throw error(fake.failRead, "yes");
        return fake.store[name]?.data ?? null;
      },
      async info(name) {
        if (fake.failRead) throw error(fake.failRead, "yes");
        return infoOf(name);
      },
      async write(name, data) {
        if (fake.failWrite) throw error(...fake.failWrite);
        fake.store[name] = { data, version: fake.build?.version ?? null, savedAt: new Date().toISOString() };
        fake.writes.push({ name, data });
        return infoOf(name);
      },
      async remove(name) {
        delete fake.store[name];
      },
      async list() {
        return { items: Object.keys(fake.store).sort().map(infoOf), next: null };
      },
    },
    players: { primary: null },
  };
}

async function open(opts = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.evaluateOnNewDocument(standIn, opts);
  await page.goto(origin, { waitUntil: "load" });
  await page.waitForFunction(() => globalThis.__gnomon && __gnomon.state.mode !== "loading", { timeout: 60000 });
  await page.evaluate(() => __gnomon.setManual(true));
  return page;
}

async function play(page, index) {
  const id = await page.evaluate((index) => {
    __gnomon.startLevel(index);
    return __gnomon.LEVELS[index].id;
  }, index);
  for (const [seconds, dAz, dEl] of PLAYS[id]) {
    await page.evaluate(
      (n, dAz, dEl) => {
        for (let i = 0; i < n; i++) {
          if (dAz || dEl) __gnomon.game().rotate(dAz / 30, dEl / 30);
          __gnomon.frame(1 / 30);
        }
      },
      Math.round(seconds * 30),
      dAz,
      dEl,
    );
  }
  if ((await page.evaluate(() => __gnomon.state.mode)) !== "won") throw new Error(`${id} wasn't won`);
  await settle(page);
}

const settle = (page, ms = 250) => page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), ms);
const look = (page) =>
  page.evaluate(() => ({
    title: document.querySelector("#ui .screen:not(.hidden) .primary")?.textContent ?? null,
    sound: document.querySelector("#ui .screen:not(.hidden) button[aria-pressed]")?.textContent ?? null,
    toast: document.querySelector("#ui .toast:not(.hidden) span")?.textContent ?? null,
    writes: __fake.writes.map((w) => w.name),
    progress: __fake.store.progress?.data ?? null,
    stamp: __fake.store.progress?.version ?? null,
    held: __gnomon.saves().progress,
    error: __gnomon.saves().error,
    readOnly: __gnomon.saves().readOnly,
    splash: __fake.splash,
  }));

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "\n     " + JSON.stringify(detail)}`);
  if (!ok) failures++;
}
const done = (text, id) => JSON.parse(text).levels[id]?.done === true;

// 1. A save 1.0.0 wrote opens as it is, and isn't written on arrival.
{
  const page = await open({ store: old() });
  let s = await look(page);
  check("a 1.0.0 save continues at level 5, muted", s.title === "Continue: level 5" && s.sound === "Muted", s);
  check("arriving writes nothing", s.writes.length === 0 && s.progress === OLD_PROGRESS && s.stamp === "1.0.0", s);
  check("the splash is asked for first, and hidden after the first frame", s.splash[0] === "init:splash" && s.splash.at(-1) === "hide", s.splash);
  await play(page, 4);
  s = await look(page);
  check("the next level adds to it, stamped by this version", done(s.progress, "dawn-5") && done(s.progress, "dawn-1") && JSON.parse(s.progress).levels["dawn-4"].dew === 3 && JSON.parse(s.progress).current === 5 && s.stamp === "1.1.0", s);
  // Going back to a finished level moves where Continue points, as it did in
  // 1.0.0, and nothing else; starting it once more has nothing new to keep.
  await page.evaluate(() => __gnomon.startLevel(0));
  await settle(page);
  const back = await look(page);
  const bp = JSON.parse(back.progress);
  check("going back to a finished level only moves where to continue", back.writes.length === s.writes.length + 1 && bp.current === 0 && done(back.progress, "dawn-5") && bp.levels["dawn-4"].dew === 3, back);
  await page.evaluate(() => __gnomon.startLevel(0));
  await settle(page);
  const again = await look(page);
  check("starting it again writes nothing new", again.writes.length === back.writes.length, again.writes);
  check("no page errors", page.errors.length === 0, page.errors);
  await page.close();
}

// 2. Saves that can't be read aren't taken for "no save": nothing is written
//    over them, and what's played meanwhile joins them once they load.
{
  const page = await open({ store: old(), failRead: "unavailable" });
  let s = await look(page);
  check("unreachable saves: the title says Play, with a notice", s.title === "Play" && s.error === "unavailable" && /Couldn't load your progress/.test(s.toast || ""), s);
  await play(page, 0);
  s = await look(page);
  check("unreachable saves: playing writes nothing", s.writes.length === 0 && s.progress === OLD_PROGRESS, s);
  await page.evaluate(() => (__fake.failRead = null));
  await page.waitForFunction(() => __gnomon.saves().error === null, { timeout: 20000 });
  await settle(page, 500);
  s = await look(page);
  check("once they load, nothing is lost", s.held.current === 4 && done(s.progress, "dawn-4") && done(s.progress, "dawn-1") && JSON.parse(s.progress).levels["dawn-4"].dew === 3, s);
  await page.close();
}

// 2b. On Arcadible, a play page that never answers: the SDK (1.7.5 and
//     later) fails every call and has no facts, rather than standing alone.
{
  const page = await open({ store: old(), build: null, where: null, failRead: "unavailable" });
  let s = await look(page);
  const reload = await page.evaluate(() => document.querySelector("#ui .toast:not(.hidden) button")?.textContent ?? null);
  check("no play page: the title says Play, and offers a reload", s.title === "Play" && s.error === "unavailable" && /Reload to try again/.test(s.toast || "") && reload === "Reload", { ...s, reload });
  await play(page, 0);
  s = await look(page);
  check("no play page: playing writes nothing", s.writes.length === 0 && s.progress === OLD_PROGRESS, s);
  check("no page errors", page.errors.length === 0, page.errors);
  await page.close();
}

// 3. A save from a newer version is never written over.
{
  const page = await open({ store: old("9.0.0") });
  await play(page, 4);
  await page.evaluate(() => document.querySelector("#ui .screen:not(.hidden) button")?.click());
  const s = await look(page);
  check("a newer version's save is read, not written", s.readOnly === true && s.writes.length === 0 && s.progress === OLD_PROGRESS && s.stamp === "9.0.0", s);
  await page.close();
}

// 3b. …also when it turns newer after the game started (another tab updated).
{
  const page = await open({ store: old() });
  await page.evaluate((data) => (__fake.store.progress = { data, version: "9.0.0", savedAt: new Date().toISOString() }), OLD_PROGRESS);
  await play(page, 4);
  const s = await look(page);
  check("a save that turned newer meanwhile isn't written over", s.readOnly === true && !s.writes.includes("progress") && s.stamp === "9.0.0", s);
  await page.close();
}

// 4. Another tab's progress is merged, not replaced.
{
  const page = await open({ store: old() });
  await page.evaluate(() => {
    const p = JSON.parse(__fake.store.progress.data);
    p.levels["dawn-5"] = { done: true, dew: 0, scorches: 2 };
    p.levels["noon-1"] = { done: true, dew: 0, scorches: 0 };
    p.current = 6;
    __fake.store.progress = { data: JSON.stringify(p), version: "1.1.0", savedAt: new Date().toISOString() };
  });
  await play(page, 1);
  const s = await look(page);
  const p = JSON.parse(s.progress);
  // Where to continue is this tab's: the level after the one just played.
  check("another tab's levels survive this tab's write", p.current === 2 && p.levels["noon-1"]?.done && p.levels["dawn-5"]?.scorches === 2 && p.levels["dawn-2"]?.done, s);
  await page.close();
}

// 5. A write that fails is kept for later, the player is told, and a pause sends it.
{
  const page = await open({ store: old() });
  await page.evaluate(() => (__fake.failWrite = ["full", "later"]));
  await play(page, 4);
  let s = await look(page);
  check("a full device: the player is told, and nothing is lost in the game", /no room/.test(s.toast || "") && s.held.levels["dawn-5"]?.done === true && s.progress === OLD_PROGRESS, s);
  await page.evaluate(async () => {
    __fake.failWrite = null;
    await Promise.all(__fake.listeners.pause.map((l) => l()));
  });
  s = await look(page);
  check("the pause listener's promise settles with the save kept", done(s.progress, "dawn-5"), s);
  const state = await page.evaluate(() => {
    const paused = __gnomon.state.suspended;
    __fake.listeners.resume.forEach((l) => l());
    return { paused, resumed: !__gnomon.state.suspended };
  });
  check("pause stops the game, and resume carries on", state.paused && state.resumed, state);
  await page.close();
}

// 5b. unavailable is tried again by itself.
{
  const page = await open({ store: old() });
  await page.evaluate(() => {
    __fake.failWrite = ["unavailable", "yes"];
    setTimeout(() => (__fake.failWrite = null), 500);
  });
  await play(page, 4);
  await settle(page, 2500);
  const s = await look(page);
  check("a write that fails with unavailable is tried again", done(s.progress, "dawn-5"), s);
  await page.close();
}

// 6. Saves kept only in memory: the player is told.
{
  const page = await open({ where: "memory" });
  const s = await look(page);
  check("where is memory: the player is told", /won't keep your progress/.test(s.toast || ""), s);
  await page.close();
}

// 7. Off Arcadible (build is null, saves unstamped), and a save that isn't JSON.
{
  const page = await open({ build: null, where: "build", store: { progress: { data: "{oops", version: null, savedAt: "2026-11-05T10:00:00.000Z" } } });
  let s = await look(page);
  check("standing alone, with an unreadable save: the game starts fresh", s.title === "Play" && s.error === null && s.readOnly === false, s);
  await play(page, 0);
  s = await look(page);
  check("standing alone: progress is kept", done(s.progress, "dawn-1"), s);
  check("no page errors", page.errors.length === 0, page.errors);
  await page.close();
}

await browser.close();
server.close();
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);

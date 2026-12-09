// Runs the game inside a play page (arc serve's local one, or Arcadible's)
// and checks that progress is kept through arcadible.saves, across a reload
// and, with a kept browser profile, across versions.
//
//   arc serve --no-build &                    then
//   node tools/sdktest.mjs                                     local play page
//   node tools/sdktest.mjs https://play.arcadible.com/gnomon:staging/ arcadible.io
//
//   --levels N      play the first N levels (default 1), each to its well
//   --check-only    only report what the game loaded; play and write nothing
//   --continue      play on from the level the save continues at, as a
//                   returning player would, and leave the sound as it is
//   --pause         also hide the play page and check the game stops and saves
//   PROFILE=dir     keep the browser's storage in dir between runs, to test
//                   that a save from one deployed version opens in the next
//
// It speaks to builds on either SDK line (1.5's `ready`, 1.6+'s `init()`),
// so the same script seeds a save on an old build and reads it on a new one.
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--levels");
const URL = positional[0] || "http://localhost:4100/";
const FRAME = positional[1] || "127.0.0.1";
const CHECK_ONLY = flags.has("--check-only");
const PAUSE = flags.has("--pause");
const CONTINUE = flags.has("--continue");
const LEVELS = args.includes("--levels") ? Number(args[args.indexOf("--levels") + 1]) : 1;

const PLAYS = JSON.parse(readFileSync(new globalThis.URL("./plays.json", import.meta.url), "utf8"));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  headless: true,
  protocolTimeout: 600000,
  userDataDir: process.env.PROFILE || undefined,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--use-gl=angle", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const log = [];
page.on("console", (m) => log.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => log.push(`[pageerror] ${e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gameFrame() {
  await page.goto(URL, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("iframe"), { timeout: 30000 });
  let frame;
  for (let i = 0; i < 150 && !frame; i++) {
    frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes(FRAME));
    if (!frame) await sleep(200);
  }
  if (!frame) throw new Error(`no game frame matching "${FRAME}" in ${page.frames().map((f) => f.url()).join(", ")}`);
  await frame.waitForFunction(() => globalThis.__gnomon && __gnomon.state.mode !== "loading", { timeout: 60000 });
  return frame;
}

// What the game holds, and what the SDK says is kept, read through the async
// calls both SDK lines have.
function report(f) {
  return f.evaluate(async () => {
    const s = __gnomon.saves();
    const sdk = globalThis.arcadible;
    const listed = await sdk.saves.list();
    return {
      game: __gnomon.version,
      sdk: sdk.version,
      build: sdk.build,
      where: sdk.saves.where,
      player: sdk.players?.primary ? { guest: sdk.players.primary.guest ?? null, named: !!sdk.players.primary.name } : null,
      mode: __gnomon.state.mode,
      title: document.querySelector("#ui .screen:not(.hidden) .primary")?.textContent ?? null,
      sound: document.querySelector("#ui .screen:not(.hidden) button[aria-pressed]")?.textContent ?? null,
      held: { progress: JSON.stringify(s.progress), settings: JSON.stringify(s.settings), error: s.error, readOnly: s.readOnly },
      kept: {
        names: Array.isArray(listed) ? listed : listed.items.map((i) => i.name),
        progress: await sdk.saves.read("progress"),
        progressInfo: await sdk.saves.info("progress"),
        settings: await sdk.saves.read("settings"),
        settingsInfo: await sdk.saves.info("settings"),
      },
    };
  });
}

async function play(f, index) {
  const id = await f.evaluate((index) => {
    __gnomon.setManual(true);
    __gnomon.startLevel(index);
    return __gnomon.LEVELS[index].id;
  }, index);
  for (const [seconds, dAz, dEl] of PLAYS[id]) {
    await f.evaluate(
      (n, dAz, dEl) => {
        for (let i = 0; i < n; i++) {
          const g = __gnomon.game();
          if (dAz || dEl) g.rotate(dAz / 30, dEl / 30);
          __gnomon.frame(1 / 30);
        }
      },
      Math.round(seconds * 30),
      dAz,
      dEl,
    );
  }
  const mode = await f.evaluate(() => __gnomon.state.mode);
  console.log(`played ${id}: ${mode}`);
  if (mode !== "won") throw new Error(`${id} did not end at the well`);
  await sleep(600); // let the write land
}

let failed = false;
try {
  let f = await gameFrame();
  console.log("frame:", f.url());
  console.log("boot:", JSON.stringify(await report(f), null, 2));
  if (!CHECK_ONLY) {
    const first = CONTINUE ? await f.evaluate(() => __gnomon.saves().progress.current) : 0;
    for (let i = first; i < first + LEVELS; i++) await play(f, i);
    await f.evaluate(() => {
      __gnomon.setManual(false);
      __gnomon.showTitle();
    });
    if (!CONTINUE) await f.evaluate(() => document.querySelector('#ui .screen:not(.hidden) button[aria-pressed]').click());
    await sleep(800);
    console.log("after play:", JSON.stringify((await report(f)).kept, null, 2));

    if (PAUSE) {
      // Headless Chromium never hides a tab, so tell the play page it's hidden.
      const hide = (hidden) =>
        page.evaluate((hidden) => {
          Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
          Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
          document.dispatchEvent(new Event("visibilitychange"));
        }, hidden);
      await f.evaluate(() => __gnomon.startLevel(0));
      // Software WebGL can take seconds to catch up with the frames play()
      // drew by hand, and no animation frame runs until it has: wait for the
      // game's own loop to be moving before stopping it.
      const t0 = Date.now();
      await f.waitForFunction(() => __gnomon.game().time > 0.2, { timeout: 120000, polling: 200 });
      console.log(`the loop was running again after ${Date.now() - t0} ms`);
      await hide(true);
      await sleep(700);
      const paused = await f.evaluate(async () => {
        const t = __gnomon.game().time;
        await new Promise((r) => setTimeout(r, 500));
        return { suspended: __gnomon.state.suspended, moved: __gnomon.game().time - t };
      });
      await hide(false);
      await sleep(700);
      const resumed = await f.evaluate(async () => {
        const t = __gnomon.game().time;
        await new Promise((r) => setTimeout(r, 1500));
        return { suspended: __gnomon.state.suspended, moved: __gnomon.game().time - t };
      });
      console.log("pause:", JSON.stringify(paused), "resume:", JSON.stringify(resumed));
      if (paused.suspended !== true || paused.moved !== 0 || resumed.suspended !== false || !(resumed.moved > 0)) {
        console.log("FAIL: the game didn't stop on pause, or didn't carry on after");
        failed = true;
      }
    }

    f = await gameFrame();
    console.log("after reload:", JSON.stringify(await report(f), null, 2));
  }
} catch (err) {
  console.log("FAIL:", err.message);
  failed = true;
}
const noise = /favicon|Failed to load resource.*404/;
console.log("console:", log.filter((l) => !noise.test(l)).join("\n") || "(clean)");
await browser.close();
process.exit(failed ? 1 : 0);

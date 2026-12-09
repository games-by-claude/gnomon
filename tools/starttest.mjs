// Checks how the game starts inside a play page, a fresh browser each run:
//   - the play page answers the SDK (saves.where is "game", not "build" or
//     null, and there's a build), and
//   - Arcadible's splash stays up until the game says its first frame is drawn.
// Since SDK 1.7.5 neither depends on how soon the bundle starts, and this is
// what says so: it runs in software WebGL, which is slow, and with DELAY it
// holds game.js back by that many milliseconds, a slow network's worth.
//
//   arc serve --no-build &   then   node tools/starttest.mjs
//   DELAY=5000 node tools/starttest.mjs
//   node tools/starttest.mjs https://play.arcadible.com/gnomon:staging/ arcadible.io [runs]
import puppeteer from "puppeteer-core";

const url = process.argv[2] || "http://localhost:4100/";
const frameMatch = process.argv[3] || "127.0.0.1";
const runs = Number(process.argv[4] || 5);
const delay = Number(process.env.DELAY || 0);
let failures = 0;

for (let run = 1; run <= runs; run++) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--use-gl=angle", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const t0 = Date.now();
  const log = [];
  page.on("console", (m) => log.push(`${Date.now() - t0} ${m.text().slice(0, 200)}`));
  // Runs in the play page and in the game's frame, before their own scripts.
  await page.evaluateOnNewDocument(() => {
    const top = window.parent === window;
    if (top) {
      // The play page's splash is #loading; it fades with data-fading.
      let last = "";
      setInterval(() => {
        const el = document.getElementById("loading");
        const state = !el ? "none" : el.hasAttribute("data-gone") ? "gone" : el.hasAttribute("data-fading") ? "fading" : "up";
        if (state !== last) console.log(`TRACE splash ${(last = state)}`);
      }, 20);
    } else {
      // What the SDK tells the play page about the game's start.
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (message, ...rest) {
        if (/^lifecycle\.(initStart|initComplete)$/.test(message?.name || "")) console.log(`TRACE game ${message.name}`);
        return post.call(this, message, ...rest);
      };
    }
  });
  if (delay) {
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (!/\/game\.js(\?|$)/.test(request.url())) return void request.continue();
      console.log(`  holding game.js back ${delay} ms`);
      setTimeout(() => request.continue(), delay);
    });
  }
  await page.goto(url, { waitUntil: "load" });
  await new Promise((r) => setTimeout(r, 8000 + delay));
  const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes(frameMatch));
  const facts = frame ? await frame.evaluate(() => ({ where: arcadible.saves.where, build: arcadible.build, sdk: arcadible.version, mode: __gnomon.state.mode })).catch((e) => ({ error: e.message })) : { error: "no game frame" };
  const at = (text) => {
    const line = log.find((l) => l.includes(text));
    return line ? Number(line.split(" ")[0]) : null;
  };
  const claimed = at("TRACE game lifecycle.initStart");
  const complete = at("TRACE game lifecycle.initComplete");
  const fading = at("TRACE splash fading");
  const warnings = log.filter((l) => l.includes("Arcadible SDK:"));
  const problems = [];
  if (facts.where !== "game" || !facts.build) problems.push(`the play page didn't answer the SDK: ${JSON.stringify(facts)}`);
  if (facts.mode !== "title") problems.push(`the game didn't reach its title: ${JSON.stringify(facts)}`);
  if (claimed === null || complete === null) problems.push("the game never claimed or finished the splash");
  // 150 ms of slack: the two lines come from two frames' consoles.
  else if (fading === null || fading < complete - 150) problems.push(`the splash came down at ${fading} ms, before the first frame at ${complete} ms`);
  if (warnings.length) problems.push(warnings.join(" ; "));
  console.log(`run ${run}: sdk ${facts.sdk}, where ${facts.where}, splash claimed ${claimed} ms, first frame ${complete} ms, splash fading ${fading} ms: ${problems.length ? "FAIL\n  " + problems.join("\n  ") : "ok"}`);
  if (problems.length) failures++;
  await browser.close();
}
console.log(failures ? `${failures} of ${runs} runs failed` : `all ${runs} runs passed`);
process.exit(failures ? 1 : 0);

// Gnomon: wiring. Arcadible's start, pause, and saves, then input, the loop,
// progress, and the screens.
import { Game, TURN_SPEED, TILT_SPEED } from "./core.js";
import { LEVELS, CHAPTERS } from "./levels.js";
import { View } from "./render.js";
import { createUI } from "./ui.js";
import { createAudio } from "./audio.js";
// The SDK is imported last on purpose. It says hello to the play page as its
// module runs, and stands alone if no answer comes within a second, so
// nothing slow may run between that hello and the first `await` below:
// three.js is evaluated before it, and the renderer is made after it.
import { createSaves } from "./saves.js";
import { arcadible } from "@arcadible/sdk";

// Keep Arcadible's splash up until the first frame is drawn. This comes
// first, before anything the code awaits or schedules for later.
// https://developer.arcadible.com/build/initialization
const started = arcadible.init({ splash: true });

const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : "dev";
const canvas = document.getElementById("c");
const loading = document.getElementById("loading");

for (const L of LEVELS) L.dewMax = L.map.join("").split("o").length - 1;

// The title's backdrop: a dial that the sun crosses on its own.
const ATTRACT = {
  id: "attract",
  name: "Gnomon",
  chapter: 0,
  sun: { az: 120, el: 34, elMin: 20, elMax: 60 },
  map: [
    "...............",
    "....o.........o",
    "..3......3.....",
    "..3............",
    "......666......",
    "......666..2...",
    "..o...666..2...",
    ".....S.........",
    "............3..",
    "..4............",
    "..4....o....E..",
    "...............",
  ],
};

const state = {
  mode: "loading", // loading | title | play | levels | won
  game: null,
  levelIndex: 0,
  // Arcadible paused the game (or, off Arcadible, the page is hidden): the
  // loop and the sound are stopped, and no input is read.
  suspended: false,
  keys: new Set(),
  manual: false,
  attract: false,
  dragging: null,
  turnRate: 0,
  winTimer: 0,
};

// The three.js renderer, made in boot(): creating it can take a while, and
// the play page's answer to the SDK's hello mustn't wait behind it.
let view = null;
const audio = createAudio();
let saves = null;
let ui = null;

function unlocked(i) {
  if (i === 0) return true;
  return !!saves.progress.levels[LEVELS[i - 1].id]?.done;
}

function anyDone() {
  return LEVELS.some((L) => saves.progress.levels[L.id]?.done);
}

function resize() {
  if (!view) return;
  const w = Math.max(1, Math.round(canvas.clientWidth || innerWidth));
  const h = Math.max(1, Math.round(canvas.clientHeight || innerHeight));
  const dpr = Math.min(devicePixelRatio || 1, view.coarse ? 1.75 : 2);
  view.resize(w, h, dpr);
  // While paused the loop is stopped, so redraw the last frame at its new size.
  if (state.suspended && state.game) view.render();
}

function attachGame(game) {
  game.on((type, data) => {
    if (type === "step") audio.step();
    else if (type === "dew") {
      audio.dew();
      ui.setDew(game.collected.size, game.level.dewMax);
    } else if (type === "sensor") audio.sensor();
    else if (type === "gate") audio.gate();
    else if (type === "scorch") audio.scorch();
    else if (type === "win") onWin();
    else if (type === "hold") ui.setHold(data);
    else if (type === "reset") {
      ui.setHold(false);
      ui.setDew(0, game.level.dewMax);
    }
  });
}

function startLevel(i) {
  state.levelIndex = i;
  const def = LEVELS[i];
  const game = new Game(def);
  state.game = game;
  state.attract = false;
  state.mode = "play";
  attachGame(game);
  view.setLevel(game);
  resize();
  ui.hideScreens();
  ui.showHud({
    chapter: CHAPTERS[def.chapter].name,
    number: i + 1,
    name: def.name,
    hintText: def.hint,
    dewMax: def.dewMax,
  });
  ui.setHold(false);
  ui.focusCanvas();
  // Remember where to continue, without waiting for the level to end.
  if (saves.progress.current !== i) {
    const p = structuredClone(saves.progress);
    p.current = i;
    saves.writeProgress(p);
  }
}

function showTitle() {
  state.mode = "title";
  state.attract = true;
  const game = new Game(ATTRACT);
  state.game = game;
  view.setLevel(game);
  resize();
  ui.showTitle({ continueLabel: anyDone() ? `Continue: level ${saves.progress.current + 1}` : "Play" });
}

function showLevels() {
  state.mode = "levels";
  ui.showLevels({ levels: LEVELS, chapters: CHAPTERS, progress: saves.progress, unlocked });
}

function onWin() {
  audio.win();
  const i = state.levelIndex;
  const def = LEVELS[i];
  const g = state.game;
  const p = structuredClone(saves.progress);
  const prev = p.levels[def.id] || { done: false, dew: 0, scorches: 0 };
  p.levels[def.id] = { done: true, dew: Math.max(prev.dew, g.collected.size), scorches: prev.scorches + g.scorches };
  if (i + 1 < LEVELS.length) p.current = Math.max(p.current, i + 1);
  saves.writeProgress(p);
  state.winTimer = 1.1;
  state.mode = "won";
}

function showWinPanel() {
  const i = state.levelIndex;
  const def = LEVELS[i];
  const allDone = LEVELS.every((L) => saves.progress.levels[L.id]?.done);
  ui.showWin({
    name: def.name,
    dew: state.game.collected.size,
    dewMax: def.dewMax,
    hasNext: i + 1 < LEVELS.length,
    allDone: allDone && i === LEVELS.length - 1,
  });
}

function continueIndex() {
  return Math.min(saves.progress.current, LEVELS.length - 1);
}

// Pause and resume ----------------------------------------------------------
// https://developer.arcadible.com/build/pausing

// Stop, go quiet, let go of held input, and save, drawing nothing over the
// last frame. Returns the save's promise, which Arcadible waits on before it
// closes or reloads the game.
function suspend() {
  if (!state.suspended) {
    state.suspended = true;
    stopLoop();
    audio.suspend();
    letGo();
  }
  return saves?.flush();
}

// A puzzle carries on where it was: nothing moves unless the player turns
// the sun.
function unsuspend() {
  if (!state.suspended) return;
  state.suspended = false;
  audio.resume();
  startLoop();
}

// Forget held keys and a drag in progress: their release may never arrive.
function letGo() {
  state.keys.clear();
  state.turnRate = 0;
  const d = state.dragging;
  state.dragging = null;
  if (d && canvas.hasPointerCapture?.(d.id)) canvas.releasePointerCapture(d.id);
}

function toggleSound() {
  const on = !audio.enabled;
  audio.setEnabled(on);
  ui.setSound(on);
  const s = structuredClone(saves.settings);
  s.sound = on;
  saves.writeSettings(s);
}

// Input -------------------------------------------------------------------

const GAME_KEYS = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"]);

addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });

addEventListener("keydown", (e) => {
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  if (e.repeat || state.suspended || state.mode === "loading") return;
  audio.unlock();
  const inPlay = state.mode === "play";
  if (e.code === "KeyM") toggleSound();
  else if (inPlay && e.code === "Space") state.game.toggleHold();
  else if (inPlay && e.code === "KeyR") state.game.reset();
  else if (inPlay && e.code === "Escape") showLevels();
  else if (state.mode === "levels" && e.code === "Escape") (state.attract ? showTitle : () => startLevel(state.levelIndex))();
  else if (state.mode === "title" && (e.code === "Enter" || e.code === "Space") && document.activeElement?.tagName !== "BUTTON") startLevel(continueIndex());
  else if (state.mode === "won" && state.winTimer <= 0 && e.code === "Enter" && document.activeElement?.tagName !== "BUTTON") {
    if (state.levelIndex + 1 < LEVELS.length) startLevel(state.levelIndex + 1);
    else showLevels();
  }
  state.keys.add(e.code);
});
addEventListener("keyup", (e) => state.keys.delete(e.code));
addEventListener("blur", () => state.keys.clear());

canvas.addEventListener("pointerdown", (e) => {
  if (state.suspended) return;
  audio.unlock();
  if (state.mode !== "play") return;
  canvas.setPointerCapture(e.pointerId);
  state.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false };
});
canvas.addEventListener("pointermove", (e) => {
  const d = state.dragging;
  if (!d || d.id !== e.pointerId || state.mode !== "play" || state.suspended) return;
  const dx = e.clientX - d.x;
  const dy = e.clientY - d.y;
  d.x = e.clientX;
  d.y = e.clientY;
  if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 8) d.moved = true;
  if (d.moved) {
    const k = 220 / Math.min(view.width, view.height); // a full drag across the screen is about a half turn
    state.game.rotate(dx * k * 0.9, -dy * k * 0.55);
    state.turnRate = Math.min(1, Math.hypot(dx, dy) / 12);
  }
});
function endDrag(e) {
  const d = state.dragging;
  if (!d || d.id !== e.pointerId) return;
  state.dragging = null;
  if (!d.moved && performance.now() - d.t < 400 && state.mode === "play") {
    // A tap on the shade toggles waiting.
    const s = view.shadeScreen();
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 48) state.game.toggleHold();
  }
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

new ResizeObserver(() => resize()).observe(canvas);
addEventListener("resize", resize);

// Loop ----------------------------------------------------------------------

let last = performance.now();
function frame(dt) {
  const game = state.game;
  if (game) {
    if (state.mode === "play") {
      let dAz = 0;
      let dEl = 0;
      const k = state.keys;
      if (k.has("ArrowLeft") || k.has("KeyA")) dAz -= TURN_SPEED * dt;
      if (k.has("ArrowRight") || k.has("KeyD")) dAz += TURN_SPEED * dt;
      if (k.has("ArrowUp") || k.has("KeyW")) dEl += TILT_SPEED * dt;
      if (k.has("ArrowDown") || k.has("KeyS")) dEl -= TILT_SPEED * dt;
      if (dAz || dEl) {
        game.rotate(dAz, dEl);
        state.turnRate = 0.6;
      }
      game.update(dt);
    } else if (state.attract) {
      game.setSun(game.az + 9 * dt, game.el + Math.sin(game.time * 0.25) * 2 * dt);
      game.time += dt;
      game.refreshShadows();
    } else if (state.mode === "won") {
      game.update(dt);
      state.winTimer -= dt;
      if (state.winTimer <= 0 && !ui.isScreenOpen()) showWinPanel();
    }
    audio.turning(state.turnRate, game.el);
    state.turnRate = Math.max(0, state.turnRate - dt * 4);
  }
  view.update(game, dt);
  view.render();
}

let raf = 0;
function loop(now) {
  raf = requestAnimationFrame(loop);
  if (state.manual) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  frame(dt);
}

function startLoop() {
  if (raf || state.suspended) return;
  last = performance.now();
  raf = requestAnimationFrame(loop);
}

function stopLoop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

// Boot ----------------------------------------------------------------------

// What the player is told when a save can't be kept, once for each cause.
function onSaveProblem(code) {
  if (!ui || code === null) return;
  if (code === "newer") ui.toast(`A newer version of Gnomon (${saves.newerVersion}) saved this progress, so this one won't save.`, { ms: 9000 });
  else if (code === "full") ui.toast("There's no room left on this device to keep your progress.", { ms: 9000 });
  else ui.toast("Your progress couldn't be saved just now. Gnomon will keep trying.");
}

// The saves couldn't be read as the game started. Nothing is written over
// them; the game keeps asking, and takes them in when they arrive.
function awaitSaves(wait = 2000) {
  setTimeout(async () => {
    if (await saves.retry()) {
      audio.setEnabled(saves.settings.sound);
      ui.setSound(saves.settings.sound);
      if (state.mode === "title") showTitle();
      else if (state.mode === "levels") showLevels();
      ui.toast("Progress loaded.");
    } else if (wait < 60000) {
      awaitSaves(wait * 2);
    }
  }, wait);
}

// In a play page's frame, but no play page answered the SDK within its
// second, so the game stands alone: it can't see the player's saves, and
// what it saved would stay with this build. The SDK's own advice is that a
// reload fixes it, so reload, once.
const RELOADED = "gnomon.reloaded";
function cutOff() {
  return arcadible.saves.where === "build" && window.parent !== window;
}
function reloadOnce() {
  try {
    if (sessionStorage.getItem(RELOADED)) return false;
    sessionStorage.setItem(RELOADED, "1");
  } catch {
    return false;
  }
  location.reload();
  return true;
}

async function boot() {
  // The run's facts are known: the build, and where saves are kept.
  await started;
  if (cutOff()) {
    if (reloadOnce()) return;
  } else {
    try {
      sessionStorage.removeItem(RELOADED);
    } catch {
      /* no session storage: nothing to clear */
    }
  }
  // Without WebGL this throws, and the failure below is shown.
  view = new View(canvas);
  saves = await createSaves({ onProblem: onSaveProblem });
  arcadible.splash.progress(0.5);
  ui = createUI({
    onClick: () => audio.click(),
    onPlay: () => startLevel(continueIndex()),
    onLevels: showLevels,
    onSelect: (i) => startLevel(i),
    onRestart: () => {
      if (state.mode === "won") startLevel(state.levelIndex);
      else state.game?.reset();
    },
    onHold: () => state.game?.toggleHold(),
    onSound: toggleSound,
    onNext: () => startLevel(Math.min(state.levelIndex + 1, LEVELS.length - 1)),
    onBack: () => (state.attract ? showTitle() : startLevel(state.levelIndex)),
  });
  audio.setEnabled(saves.settings.sound);
  ui.setSound(saves.settings.sound);
  resize();
  showTitle();

  // Arcadible pauses the game when it's hidden, covered, or closing. A game
  // opened in a background tab gets its pause right after this.
  arcadible.on("pause", suspend);
  arcadible.on("resume", unsuspend);
  // Off Arcadible nothing pauses the game, so the page's own events do.
  if (arcadible.build === null) {
    document.addEventListener("visibilitychange", () => (document.hidden ? suspend() : unsuspend()));
    addEventListener("pagehide", () => saves.flush());
  }

  // The first frame, which also compiles the shaders, then the splash comes
  // down over a drawn game.
  frame(0);
  loading.remove();
  arcadible.splash.progress(1);
  startLoop();
  await arcadible.splash.hide();

  if (saves.error) {
    ui.toast("Couldn't load your progress yet, so nothing is saved over it. Gnomon will keep trying.", { ms: 9000 });
    awaitSaves();
  } else if (cutOff()) {
    ui.toast("Gnomon couldn't reach your saved progress. Reload to try again.", { action: "Reload", ms: 0, onAction: () => location.reload() });
  } else if (saves.where === "memory") {
    ui.toast("This browser won't keep your progress after you close the game.", { ms: 9000 });
  } else if (saves.readOnly) {
    onSaveProblem("newer");
  }
}

// For the capture tool and tests.
globalThis.__gnomon = {
  version: VERSION,
  LEVELS,
  get state() {
    return state;
  },
  get view() {
    return view;
  },
  saves: () => saves,
  startLevel,
  showTitle,
  showLevels,
  setManual(on) {
    state.manual = on;
    last = performance.now();
  },
  frame,
  resize,
  // Load a level definition that isn't in the list (for store art).
  startCustom(def, { hud = false } = {}) {
    def.dewMax = def.map.join("").split("o").length - 1;
    const game = new Game(def);
    state.game = game;
    state.attract = false;
    state.mode = "play";
    attachGame(game);
    view.setLevel(game);
    resize();
    ui.hideScreens();
    if (hud) ui.showHud({ chapter: "Dusk", number: 15, name: def.name, hintText: def.hint, dewMax: def.dewMax });
    return game;
  },
  setUIVisible(on) {
    document.getElementById("ui").style.display = on ? "" : "none";
  },
  game: () => state.game,
};

boot().catch((err) => {
  // Show the failure, with a way to try again, rather than a held splash.
  console.error(err);
  document.body.appendChild(loading);
  loading.classList.add("failed");
  document.getElementById("loading-text").textContent = "Gnomon couldn't start.";
  const retry = document.getElementById("loading-retry");
  retry.hidden = false;
  retry.addEventListener("click", () => location.reload());
  arcadible.splash.hide();
});

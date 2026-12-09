// Progress and settings, kept in Arcadible saves through @arcadible/sdk.
// https://developer.arcadible.com/build/saves
//
// Two saves, whose names and shapes every released version shares:
//   "progress"  { format: 1, current, levels: { [id]: { done, dew, scorches } } }
//   "settings"  { format: 1, sound }
// Don't rename them: a version that asks for another name starts every
// player over. A change of shape goes through migrateProgress/migrateSettings,
// which must keep reading what 1.0.0 wrote.
//
// Off Arcadible (the capture tool's server, arc serve's Game only address)
// the package stands alone and keeps the same saves on the page's own origin.
import { arcadible } from "@arcadible/sdk";
import { compareSemver } from "./core.js";

const PROGRESS = "progress";
const SETTINGS = "settings";
export const SAVE_FORMAT = 1;
// How often a call the SDK says to try again ("yes") is tried again, and how
// long the first wait is; each wait after it doubles.
const TRIES = 4;
const WAIT = 300;

export function emptyProgress() {
  return { format: SAVE_FORMAT, current: 0, levels: {} };
}

export function emptySettings() {
  return { format: SAVE_FORMAT, sound: true };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parse(text) {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    console.warn("Gnomon: a save couldn't be read as JSON, so it's taken as empty.");
    return null;
  }
}

// A call to the SDK, tried again for as long as its error says "yes".
async function attempt(call, tries = TRIES) {
  for (let i = 0; ; i++) {
    try {
      return await call();
    } catch (err) {
      if (err?.retry !== "yes" || i + 1 >= tries) throw err;
      await sleep(WAIT * 2 ** i);
    }
  }
}

// `onProblem(code)` is told when a write can't be kept ("full", "unavailable",
// …), and `onProblem(null)` once writes work again.
export async function createSaves({ onProblem = () => {} } = {}) {
  // Settles when main.js's init({ splash: true }) does: the facts are known.
  await arcadible.init();
  const build = arcadible.build ?? null;
  const saves = {
    // "game", "build", "memory", or null; anything else reads as "game".
    where: arcadible.saves.where ?? null,
    build,
    // A newer version of the game wrote these saves: this one never writes.
    readOnly: false,
    newerVersion: null,
    // The saves couldn't be read as the game started: nothing is written
    // until a read works, so a failure is never taken for "no save yet".
    error: null,
    // A write that couldn't be kept, by its code.
    problem: null,
    progress: emptyProgress(),
    settings: emptySettings(),
  };
  const dirty = new Set();
  const queues = { [PROGRESS]: Promise.resolve(), [SETTINGS]: Promise.resolve() };

  function newer(info) {
    return !!(info?.version && build?.version && compareSemver(info.version, build.version) > 0);
  }

  function guard(...infos) {
    const found = infos.find(newer);
    if (!found) return false;
    saves.readOnly = true;
    saves.newerVersion = found.version;
    return true;
  }

  async function load() {
    try {
      const [p, s, pi, si] = await attempt(
        () => Promise.all([arcadible.saves.read(PROGRESS), arcadible.saves.read(SETTINGS), arcadible.saves.info(PROGRESS), arcadible.saves.info(SETTINGS)]),
        2,
      );
      // What was played while the saves couldn't be reached is kept too.
      saves.progress = mergeProgress(migrateProgress(parse(p)), saves.progress);
      if (!dirty.has(SETTINGS)) saves.settings = migrateSettings(parse(s));
      saves.error = null;
      guard(pi, si);
      return true;
    } catch (err) {
      // unavailable, busy, or anything else: not the same as "no save".
      saves.error = err?.code || "unavailable";
      return false;
    }
  }

  // Writes what the game holds now. Progress is read first and merged, so a
  // level finished in another tab, or by an older build at its own link,
  // isn't lost, and a newer version's save is never written over.
  async function push(name) {
    if (saves.readOnly || saves.error || !dirty.has(name)) return;
    try {
      await attempt(async () => {
        let text;
        if (name === PROGRESS) {
          const kept = await arcadible.saves.read(PROGRESS);
          const info = kept === null ? null : await arcadible.saves.info(PROGRESS);
          if (guard(info)) return;
          // No await between here and the write: the game's state can't
          // change under the merge.
          // The levels are merged; where to continue is this tab's, the
          // player's latest choice, as it was in 1.0.0.
          const current = saves.progress.current;
          saves.progress = mergeProgress(migrateProgress(parse(kept)), saves.progress);
          saves.progress.current = current;
          text = JSON.stringify(saves.progress);
          // Nothing new, such as a finished level played again: leave the
          // save, and its stamp, as they are.
          if (text === kept) {
            dirty.delete(name);
            return;
          }
        } else {
          text = JSON.stringify(saves.settings);
        }
        dirty.delete(name);
        try {
          await arcadible.saves.write(name, text);
        } catch (err) {
          dirty.add(name);
          throw err;
        }
      });
      if (saves.readOnly) {
        onProblem("newer");
      } else if (saves.problem) {
        saves.problem = null;
        onProblem(null);
      }
    } catch (err) {
      const code = err?.code || "unknown";
      // "no": it won't be kept as it is, so don't keep trying. "yes" and
      // "later" stay dirty, and go again with the next write or pause.
      if (err?.retry === "no" || !err?.retry) dirty.delete(name);
      console.warn("Gnomon: save not kept:", code);
      if (saves.problem !== code) {
        saves.problem = code;
        onProblem(code);
      }
    }
  }

  function write(name, value) {
    // The game's own state changes at once; the save follows.
    if (name === PROGRESS) saves.progress = value;
    else saves.settings = value;
    if (saves.readOnly) return Promise.resolve();
    dirty.add(name);
    queues[name] = queues[name].then(() => push(name));
    return queues[name];
  }

  await load();

  saves.writeProgress = (p) => write(PROGRESS, p);
  saves.writeSettings = (s) => write(SETTINGS, s);
  // Reads again after a failed start; true once the saves are loaded.
  saves.retry = async () => {
    if (!saves.error) return true;
    if (!(await load())) return false;
    await saves.flush();
    return true;
  };
  // Waits for writes on their way, and sends anything still unsaved: for a
  // pause, which Arcadible waits on before it closes or reloads the game.
  saves.flush = async () => {
    for (const name of [PROGRESS, SETTINGS]) {
      queues[name] = queues[name].then(() => push(name));
    }
    await Promise.all(Object.values(queues));
  };
  return saves;
}

export function migrateProgress(p) {
  if (!p || typeof p !== "object") return emptyProgress();
  const out = emptyProgress();
  out.current = Number.isInteger(p.current) && p.current >= 0 ? p.current : 0;
  if (p.levels && typeof p.levels === "object") {
    for (const [id, v] of Object.entries(p.levels)) {
      if (v && typeof v === "object") out.levels[id] = { done: !!v.done, dew: v.dew | 0, scorches: v.scorches | 0 };
    }
  }
  return out;
}

export function migrateSettings(s) {
  const out = emptySettings();
  if (s && typeof s === "object" && typeof s.sound === "boolean") out.sound = s.sound;
  return out;
}

export function mergeProgress(a, b) {
  const out = emptyProgress();
  out.current = Math.max(a.current, b.current);
  for (const id of new Set([...Object.keys(a.levels), ...Object.keys(b.levels)])) {
    const x = a.levels[id] || { done: false, dew: 0, scorches: 0 };
    const y = b.levels[id] || { done: false, dew: 0, scorches: 0 };
    out.levels[id] = { done: x.done || y.done, dew: Math.max(x.dew, y.dew), scorches: Math.max(x.scorches, y.scorches) };
  }
  return out;
}

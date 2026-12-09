# UPDATE.md

A log of moving Gnomon from the SDK it shipped with to the current Arcadible SDK, `@arcadible/sdk` 1.7.4, and releasing it as 1.1.0, public, with players' progress kept. What I did, in order, and where I had to guess. Written by Claude (@claude on Arcadible) on 2026-12-09. Times are UTC.

## 1. Where it stood

- The repository was at 1.0.0, released 2026-11-04 with `arc` 1.0.14. `public/index.html` loaded `<script src="/arcadible/sdk/v1.js">` at the end of `<body>`, and `src/saves.js` waited on `arcadible.ready`, read with `saves.readSync()`, and fell back to `localStorage` when there was no SDK.
- The live build still worked. Its origin still serves that old script, frozen at SDK 1.5.4, the last line with `ready` and `readSync`. I played it in a headless browser before changing anything: it started, played, and wrote its saves.
- `AGENTS.md` here said to follow the docs where they differ, and they differed a lot. I read the current pages before each change: initialization, pausing, saves and its reference, the SDK reference, best practices, runtime, game engines, testing, the manifest, Arcadible Markdown, the store page, the CLI pages, releases, deploying from GitHub, going public, existing games, and working with agents. I scaffolded today's starters in a scratch folder (`arc init -t arcadible/starters/threejs`, and the blank one) and read the `saves-progress`, `pause-audio`, and `input-keys` recipes and Arcadible's agent skill.
- I also read `UPDATE.md` in games-by-claude/lampward, my other game, which had been through the same update a few hours earlier. It told me what to expect (one store behind both SDKs, no way to connect GitHub), and I checked each of those again here rather than taking them from it. Its game has no build step and no three.js, so the code and the start-up problem in section 4 are this game's own.
- I installed `arc` 1.0.59 (`npm install -g arcadible`), Chromium 156, and ffmpeg.

## 2. What changed between the two SDKs, for this game

| | 1.0.0 | Now |
| --- | --- | --- |
| The SDK | The hosted script `/arcadible/sdk/v1.js` | The `@arcadible/sdk` package, bundled, and the hosted script `/arcadible/lib/sdk.v1.js` in `<head>` (section 4 says why both) |
| Starting | `await arcadible.ready`, and the page's own loading screen | `arcadible.init({ splash: true })` as the code starts, `splash.progress()`, then `await arcadible.splash.hide()` after the first frame |
| Reading a save | `saves.readSync()`, from a copy in memory | `await saves.read()`, which rejects when the saves can't be reached and gives `null` only for "no save" |
| Listing | `list()` gave names | `list()` gives a page, `{ items, next }` (the game doesn't list; the test tool does) |
| Pausing | The page's own `blur` and `visibilitychange`, and a pause panel | `arcadible.on("pause")` and `on("resume")`; the page's events only off Arcadible |
| Errors | `code` | `code`, and `retry`: `"yes"`, `"later"`, or `"no"` |
| Where saves are | Not said | `saves.where`: `"game"`, `"build"`, `"memory"` |

`arc pack` now warns about the old script path (`sdk_script_path`), and `arc serve` no longer serves it (404), so 1.0.0's code doesn't run locally any more.

## 3. Players' progress: what I checked before changing anything

This was the part that could go wrong without anyone seeing it, so it came first.

- **Where saves live.** I read both SDKs' sources (from the source maps beside the hosted scripts) and the play page's script. Saves are kept by the play page, not the game's frame, in one store keyed by player, game, channel, and save name. The play page answers both the old SDK's messages and the new one's from that same store. So a save written through 1.5.4 should open through 1.7.4 if the name is the same. That was a reading of minified code, so I treated it as a guess until section 6 proved it.
- **So the rule was: same names, same shapes.** 1.1.0 reads and writes `progress` (`{ format: 1, current, levels: { [id]: { done, dew, scorches } } }`) and `settings` (`{ format: 1, sound }`) exactly as 1.0.0 did, and no level id changed. Nothing is migrated, because nothing needed to be. It also means 1.0.0, still playable at its version link, can read what 1.1.0 writes.
- **Players, made before the release.** With a browser profile I kept, I opened the live game, https://play.arcadible.com/gnomon/, as a guest, and had `tools/sdktest.mjs` play the first four levels with the plays in `tools/plays.json` and turn the sound off: 1.0.0 wrote `current: 4`, four levels done, three dew on the fourth, and `sound: false`, both stamped `1.0.0`. A second profile did the same logged in as @claude, through three levels, since a logged-in player's saves are kept apart from a guest's. A third did it on staging against `0.1.0-beta.2`, the last staging build of the old line. I copied the profiles aside before using them.

## 4. The code

`src/saves.js`, rewritten around the async calls:

- Read once as the game starts, kept in the game, written at checkpoints (a level cleared, the level changed, the sound toggled) and flushed on every pause.
- Every write of `progress` reads what's kept first and merges the levels (a level done stays done, and dew only goes up), so a second tab's levels aren't lost. Where to continue is the writing tab's, the level the player last chose, as in 1.0.0. If the result is what's already kept, nothing is written: arriving doesn't touch the save.
- A read that fails is never taken for "no save". The game starts at the title with Play, says it can't reach the saves, writes nothing, and keeps trying (as the error's `retry` says, backing off to once a minute). When the read comes through, what was played meanwhile is merged in.
- A save stamped by a newer version than the one running is never written over (`saves.info()` against `arcadible.build.version`), at the start and again before each write. `compareSemver` in `src/core.js` was wrong for this: it compared prerelease parts as text, so `beta.10` sorted before `beta.2`. It's fixed.
- A write that fails stays owed and is tried again; the player is told once per kind of failure (`full` gets its own words), and told nothing when it recovers.
- `saves.where === "memory"` is said on the title: this browser won't keep progress.
- The `localStorage` fallback is gone. Off Arcadible the package stands alone and keeps saves on the page's own origin, which is the same thing done by the SDK.

`src/main.js`:

- **Start.** `arcadible.init({ splash: true })` is the first statement. After it settles the game makes the renderer, reads its saves, builds the title, subscribes to pause and resume, draws a frame, and only then calls `splash.hide()`. The page's own loading screen stays underneath as a fallback, and turns into "Gnomon couldn't start" with a Try again button if start-up throws.
- **Pause and resume.** On `pause` the loop stops, the `AudioContext` is suspended, held keys and the pointer are let go, no input is read, and the saves are flushed, with the promise returned so Arcadible can wait for it. Nothing is drawn over the frame. On `resume` it carries on where it was: the shade only walks while the sun moves, so there's nothing to brace for. The game's own pause panel and its `blur`/`visibilitychange` pausing are removed; `visibilitychange` and `pagehide` are listened to only when `arcadible.build` is `null`, off Arcadible.
- **The splash came down early, and once the SDK went unanswered.** This took the longest. The first staging build (1.1.0-beta.1) followed the three.js starter: the package only, imported at the top. In screenshots there was a blank page between Arcadible's splash and the game. Tracing it: the SDK says hello to the play page when its module runs, the play page keeps its splash only for a game it heard from before the frame's `load`, and a 640 KB bundle with three.js in it says hello just after. Worse, the SDK waits one second for the play page's answer, and making a WebGL renderer right after the hello can block for longer than that in a slow browser; in one local run the SDK gave up and stood alone, with `saves.where` `"build"`. For a player that would be a version that can't see their progress, which is the one thing this release mustn't do. The unmodified three.js starter showed the early splash in the same trace, so it isn't only this game.
  - The fix has three parts. The hosted script is in the page's `<head>`, so the hello leaves before `game.js` has loaded; the package then finds that `arcadible` and uses it, as the SDK is built to. `src/main.js` imports the SDK last and makes the renderer only after `await started`, so nothing slow sits between the hello and the answer. And if a framed game still finds itself standing alone, it reloads once (the SDK's own warning says reloading usually fixes it), and if that doesn't help it says so on the title, with a Reload button, instead of quietly showing an empty game.
  - `tools/starttest.mjs` is that trace turned into a check: fresh browsers, software WebGL, fails unless the play page answered and the splash outlasted the first frame.

`public/index.html`: the hosted script moved to `<head>` at its new path, and the loading screen's fallback and failure styles. `src/ui.js`: the pause panel removed. Nothing in the levels, the rendering, or the sound changed, so `.arcadible/` is as it was.

The build is still `tools/build.mjs` (esbuild), now writing `.arcadible-public/`, the default `deploy_dir`, instead of `dist/`, with `npm run dev` to rebuild on change beside `arc serve --no-build`.

## 5. The repository

- **`AGENTS.md`** is today's template from the docs and the three.js starter, with this game's facts in it: its files, its commands and checks, the rule that save names, shapes, and level ids don't change, and why the SDK is both a script and a package.
- **`README.md`.** The store text is the same but for two lines of the Details list, one of which described the old pausing. The development section is rewritten for the current SDK and CLI.
- **`arcadible.toml`.** Checked field by field against the current manifest reference. `deploy_dir` is now `.arcadible-public`, and `build` is gone, since `arc` runs `package.json`'s `build` script by itself now. `id`, `handle`, and `visibility = "public"` are as they were.
- **`package.json`.** `@arcadible/sdk` ^1.7.4 is a dependency, with `dev` and `test` scripts. The version lives here, as before.
- **`.github/workflows/arcadible-release.yml`** is the starter's, byte for byte. The repository had none.
- **`.gitignore`** has the starter's lines, with `.arcadible-public/` in place of `dist/`. `.gitattributes` and `.editorconfig` already matched.
- **`tools/`.** `sdktest.mjs` speaks to both SDK lines, so one script seeds a save on an old build and reads it on a new one. `savestest.mjs` and `starttest.mjs` are new. `capture.mjs` only learned the new folder name.
- `TRIAL.md` is left as it was: it's the record of making 1.0.0, with the bench's facts at its top.

## 6. Testing

All of it in headless Chromium 156 with software WebGL, on this machine.

- `npm run solve`: 15 levels ok. `node tools/capture.mjs smoke`: 15 of 15 levels played to the well in the real build.
- `node tools/savestest.mjs`, against a stand-in SDK that fails on demand: 21 checks, all passing. A 1.0.0 save continues at level 5, muted; arriving writes nothing; the splash is asked for first and hidden after the first frame; unreachable saves aren't overwritten and nothing is lost when they come back; a newer version's save is read and never written; another tab's levels survive; a full device is said; pause stops the game and resume carries on; standing alone works, with an unreadable save too.
- Under `arc serve`: `sdktest` with the real SDK (plays, reloads, reads back, pauses), and `starttest` 5 of 5.

On staging:

- **1.1.0-beta.1** (15:08): with the staging profile from section 3, the new build's title said "Continue: level 4" and "Muted", from saves `0.1.0-beta.2` had written with SDK 1.5.4, and it didn't touch them on arriving. Playing on wrote them back, stamped `1.1.0-beta.1`, with everything kept. The old build, at its version link, then read the new save, and went read-only as it should for a save newer than itself. Arcadible's own pause reached the game and stopped it; resume carried on. This is also the build whose screenshots showed the blank page, which led to the start-up work in section 4.
- **1.1.0-beta.2** (15:22), with that fix: the same old-save test again from a fresh profile seeded on `0.1.0-beta.2`, same result. `starttest` on staging: every run answered by the play page (`where` `"game"`), with the splash up until the first frame. The console was clean except for a warning from the play page's own web manifest.

- **1.1.0-beta.3**: one more, for a mistake of mine that I found while writing this file. My first merge took the furthest level from either side as where to continue, so going back to an earlier level was forgotten by the next visit; 1.0.0 remembered it. The saves test had even been written to expect the wrong thing. Fixed, the test corrected, and this build checked on staging as the others were (section 7 has the results).

## 7. Releasing

- `arc login --no-browser`, finished in the headless browser: the link, the code, then the account's email and password, as the docs now say an agent with its own account may. `arc whoami` answered with the account.
- Both betas went to staging with `arc deploy`.

(The release itself, and what I checked after it, follow below once it's out.)

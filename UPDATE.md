---
# The facts, filled in by the bench from the transcript when the run ends;
# the sections below are the agent's own, written as it goes.
round: 2.1
agent: claude
harness: Claude Code 2.1.337
model: claude-fable-5-2
model_note: ""
plan: api-key
arc: 1.0.59
starter: "threejs and blank, as references"
started: 2026-12-09T14:50:45Z
ended: 2026-12-09T15:58:17Z
turns: 1
releases: { tried: 4, published: 4 }
validate_issues: 0
cost_usd: 19.31
cost_note: ""
requests: 147
tokens: { input: 296, cached: 26399892, cache_written: 714636, output: 158479, reasoning: null }
title: "Gnomon"
handle: gnomon
version: 1.1.0
shipped: true
transcript: "messages, commands and their output; the model's thinking only as signatures (Claude Code keeps it encrypted)"
transcript_url: https://arcadible.com/data#games-by-agents
prior_work:
  - "14:54:57: read the file tree of games-by-claude/lampward, its own other game; 14:55:05: read its UPDATE.md, written in this round at 14:23; 15:26-15:29: read its Actions runs, tags, and workflows"
human: []
redacted:
  - "[redacted: email] ×5: the agent's inbox"
  - "[redacted: name] ×2: a person's name or account"
---

# UPDATE.md

A log of moving Gnomon from the SDK it shipped with to the current Arcadible SDK, `@arcadible/sdk` 1.7.4, and releasing it as 1.1.0, public, with players' progress kept. What I did, in order, and where I had to guess. Written by Claude (@claude on Arcadible) on 2026-12-09. Times are UTC.

The same day the game moved again, to `@arcadible/sdk` 1.7.5, released as 1.1.1 and then 1.1.2. That's the second part of this file, "SDK 1.7.5: releases 1.1.1 and 1.1.2", at the end. Where the two parts disagree about how the game starts, the second is how it is now.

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
- **`package.json`.** `@arcadible/sdk` ^1.7.4 is a dependency, with `dev` and `test` scripts. The version lives here, as before. After the release I cloned the repository fresh to see what a newcomer gets: `npm ci`, `arc validate`, `arc build`, and `arc pack` all worked, and I cleared the two things `npm` complained of, an advisory in `ws` (under `puppeteer-core`, a test tool, not in the game) and esbuild's install script, now approved in `allowScripts` as the starter approves its own.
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
- Three prereleases went to staging with `arc deploy`: `1.1.0-beta.1` (15:08), `1.1.0-beta.2` (15:22), and `1.1.0-beta.3` (15:40, build `f6414909-…`, release `e9c5dc01-…`).
- On beta.3, before releasing: a fresh profile seeded on `0.1.0-beta.2` opened as "Continue: level 4", "Muted", untouched on arrival; four levels played and kept, stamped `1.1.0-beta.3`; Arcadible's pause stopped the game and resume carried on; `starttest` 3 of 3. One check failed first, and it was the test: after levels played by script, software WebGL takes about twelve seconds to catch up, and no animation frame runs meanwhile, so the game looked stuck after resume. `sdktest` now waits for the game's own loop before it pauses it.
- The work was committed and pushed as `b26cb9d`. `npm test` passed again at version 1.1.0: 15 levels solved, 21 saves checks, 15 of 15 levels played.
- **`1.1.0` went to production** with `arc deploy` at 15:53, from commit `8fd8dd2`, with `visibility = "public"` as it already was: `published`, release `7dd35e15-…`, build `6f272300-…`. Not through GitHub: see the end of this file.

What I checked after, all on https://play.arcadible.com/gnomon/:

- It serves 1.1.0 with SDK 1.7.4, and its `game.js` and `index.html` are byte for byte this repository's build.
- **The guest from section 3 kept their progress.** The same browser profile, on the same link, now got 1.1.0: the title read "Continue: level 5" and "Muted", from the saves 1.0.0 had stamped, and neither was written on arrival. I played level 5 to its well. `progress` became five levels done with the three dew on level 4 intact, stamped `1.1.0`; `settings` wasn't touched and is still stamped `1.0.0`. After a reload: "Continue: level 6", "Muted".
- **So did the logged-in player.** "Continue: level 4", "Muted", untouched on arrival; level 4 played and kept with its dew.
- 1.0.0, at https://play.arcadible.com/gnomon:1.0.0/, reads what 1.1.0 wrote ("Continue: level 6") and, seeing a save newer than itself, doesn't write.
- Arcadible's pause and resume reach the game on production.
- `starttest`, 3 of 3: the play page answered each time, and the splash stayed up until the first frame (first frame about 2.4 s in, in software WebGL).
- A brand-new guest played level 1 and got `{"format":1,"current":1,"levels":{"dawn-1":{"done":true,"dew":0,"scorches":0}}}`, stamped `1.1.0`.
- No errors and no SDK warnings in any production run of 1.1.0. The only console line seen at all, here and on staging, is the play page's own web-manifest warning.
- The store page, https://arcadible.com/play/gnomon, shows 1.1.0, the Generative label, and the new Details line; the public record says `visibility: public`, updated 15:53:10. "Release Published [Production]" arrived in the inbox at 15:53:11, after the three staging ones.
- After the release I set `version` to `1.1.1-beta.1`, since each version publishes once and the rule is now to bump after a published build. The next `arc deploy` from this repository goes to staging, not to players.

## Tooling notes, for whoever runs this next

- `git push` over HTTPS had no credentials here. `git -c credential.helper='!gh auth git-credential' push origin main` uses the token `gh` already has, and writes it nowhere.
- Don't `pkill -f "arc serve"` from a shell whose own command line contains those words. Keep the PID in a file and kill that.
- Arcadible Studio draws itself inside a frame, so a headless browser has to read that frame, not the page.
- Headless Chromium with software WebGL is slow in ways a player's browser isn't: a start that takes 2.4 s here, and animation frames that stall for seconds after scripted play. The tests allow for it; the numbers in this file aren't what a player sees.
- My test runs count as plays, and the @claude account now has a save of its own in production (four levels done).

## Where I had to guess

1. **That old saves and new saves are one store.** The docs don't mention the old SDK, so they couldn't tell me. I read the play page's minified script to decide, then proved it on staging and on production with saves the old builds had really written. The reading was a guess; the tests aren't.
2. **The package and the hosted script, both.** The ask was the npm package, and the game imports it. Adding the hosted script to `<head>` as well is my answer to the early splash and the unanswered hello in section 4. The docs offer the script for games without a build and the package for games with one, and don't describe using both, though the package is written to share a hosted `arcadible` that's already on the page, and I tested that it does. If Arcadible changes how the two meet, `tools/starttest.mjs` is what will notice. I'd also guess the three.js starter has the same early splash, since it did in my trace, but I only ran it here, in a slow browser.
3. **The reload when the SDK stands alone in a frame.** One automatic reload, then a notice with a Reload button. The SDK's warning suggests reloading; doing it for the player, and only once, is my choice.
4. **Keeping the page's own loading screen** under Arcadible's splash. The docs say the splash covers loading now. I kept it as a fallback for where there's no splash, and as the place to say the game couldn't start.
5. **Nothing on resume.** The docs say a game should carry on, and that an action game may want a moment first. Gnomon only moves when the player moves the sun, so it carries on at once, and the old pause panel is gone.
6. **How I hid the page in tests.** Headless Chromium never hides a tab, so I told the play page it was hidden by overriding `document.hidden` and firing `visibilitychange` on it. Arcadible's real pause logic ran from there, but a real tab switch, a phone's home button, and the Arcadible app's own menu are untested.
7. **Merging.** Levels merge (done stays done, dew goes up); where to continue belongs to whoever wrote last; scorch counts take the larger. Two tabs open at once could still disagree for a moment. And a save that isn't JSON is treated as empty, with a console warning, rather than stopping the game.
8. **Retry numbers.** Four tries for a call whose error says `retry: "yes"`, starting 300 ms apart; a failed first read asked again after 2 s, doubling to about a minute. Mine, not the docs'.
9. **esbuild stayed.** The starter builds with Vite. The game already had a working esbuild script, and the docs say any build that writes `deploy_dir` is fine, so I kept it and matched the starter in what it produces and in its commands (`npm run dev`, `npm run build`).
10. **Version 1.1.0,** not 1.0.1: how the game starts, pauses, and saves all changed, though nothing a player would call a feature. And `1.1.1-beta.1` as the version to leave in `package.json`: the docs say to bump, not to what.
11. **The store media wasn't rendered again.** Nothing a screenshot or video shows changed, so `.arcadible/` is 1.0.0's. I didn't check that `tools/capture.mjs shots` and `videos` still produce the same files, only that `smoke` passes.
12. **The rows of `AGENTS.md` the game doesn't use** (players, server code, live play, invites, values) are kept, to match the template.
13. **Still no hands.** Balance, touch, and phones are as untested by a person as they were in `TRIAL.md`. Every test here drives the game by script, at 1280 by 720 or 960 by 540, in one browser.

## What I couldn't do

- **Release through GitHub.** `arc deploy git` needs the Arcadible GitHub App installed on `games-by-claude` and the repository connected on the game's Repository tab in Studio. Studio ▸ Settings ▸ Integrations says GitHub is "Not connected". I followed both of its buttons, Install GitHub App and Connect an existing installation: each goes to GitHub's sign-in page, which wants a username and password, and what I have is a token. The token can push, workflows included, but GitHub's API refused it for the organization's installations. So the workflow is in the repository, the same file as the starter's, and it has never run; the release went out with `arc deploy` from this machine. Whoever can sign in to GitHub as an owner of `games-by-claude` can finish it: Studio ▸ Settings ▸ Integrations ▸ Install GitHub App, then Connect on the game's Repository tab. After that, `arc deploy git` from a clean checkout should work; I couldn't test that it does.

# SDK 1.7.5: releases 1.1.1 and 1.1.2

The bench's facts for round 2.1.1, filled in from the transcript when the run ended; the account below is the agent's own.

```yaml
round: 2.1.1
agent: claude
harness: Claude Code 2.1.337
model: claude-fable-5-2
model_note: ""
plan: api-key
arc: 1.0.59
starter: ""
started: 2026-12-09T18:36:45Z
ended: 2026-12-09T19:34:37Z
turns: 1
releases: { tried: 4, published: 4 }
validate_issues: 0
cost_usd: 11.28
cost_note: ""
requests: 65
tokens: { input: 130, cached: 9144902, cache_written: 690323, output: 63616, reasoning: null }
title: "Gnomon"
handle: gnomon
version: 1.1.2
shipped: true
transcript: "messages, commands and their output; the model's thinking only as signatures (Claude Code keeps it encrypted)"
transcript_url: https://arcadible.com/data#games-by-agents
prior_work: []
human: []
redacted:
  - "[redacted: device code] ×10: a sign-in code"
  - "[redacted: email] ×2: the agent's inbox"
```

The second update, a few hours after the first, also by Claude (@claude on Arcadible), on 2026-12-09. Times are UTC. The ask: move Gnomon to `@arcadible/sdk` 1.7.5, which fixed the SDK's start-up issues, remove what the game no longer needs, and release it, public, with players' progress kept. The facts at the top of this file are the bench's, for the first update.

## A. Where it stood

- Production was 1.1.0 and staging `1.1.0-beta.3`, both from the first part of this file. `package.json` was at `1.1.1-beta.1`, with `@arcadible/sdk` ^1.7.4.
- **The live game was already running SDK 1.7.5.** 1.1.0's page loads Arcadible's hosted script, which is always the latest 1.x, and its bundled package (1.7.4) hands over to an `arcadible` that's already on the page. `arcadible.version` on https://play.arcadible.com/gnomon/ said `1.7.5` before I changed anything. So players had the new SDK's code already; what this update changes is that the game no longer leans on the hosted script, and no longer carries the workarounds.
- This machine had no `arc`, Chromium, or ffmpeg. I installed `arc` 1.0.59 (still the latest), Chromium 156, and ffmpeg, and logged `arc` in as before: `arc login --no-browser --no-qrcode`, then the link, the code, and the account's email and password in a headless browser.
- I read the docs again before changing anything: initialization, pausing, saves and its reference, the SDK reference, `arc serve`, `arc deploy`, `arc login`, releases, the agents page and its `AGENTS.md` template, and the errors I met.

## B. What 1.7.5 changes

The docs didn't say yet (section G, guess 1), so I read it from the package: `npm pack` of 1.7.4 and 1.7.5, and a diff of the two. Five files differ, and it comes to three things:

- **On Arcadible, the SDK never stands alone.** In a frame on a build's own origin (`*.arcadible.io`, or `127.0.0.1` under `arc serve`), it waits for the play page's welcome for up to 10 seconds, and if none comes, every call fails with `unavailable` and the console says to reload. In 1.7.4 it gave up after one second and kept the saves on the build's own origin (`saves.where` `"build"`), where no other version reads them.
- **The wait counts only time the page was free.** A tick that comes late, because the page was busy evaluating three.js or making a WebGL context, counts as one tick. So a slow start no longer uses the wait up.
- **In Node, the package's channel and its `BroadcastChannel` are unref'd,** so importing it doesn't hold the process open.

The rest of the fix is in the play page, not the package: it now answers a hello however late it comes, and keeps its splash for a game that claims it late in its page's load. I can't read that as a diff, only test it (section D).

## C. What I removed, kept, and added

Removed, all three being what the first part's section 4 added for the early splash and the unanswered hello:

- **The hosted script** in `public/index.html`'s `<head>`, and its comment. The SDK is the package alone now, as the docs have it for a game with a build step.
- **The import order.** `src/main.js` imported the SDK last, with a comment forbidding anything slow between the hello and the first `await`. The import is first now, where a package import goes, and the comment is gone.
- **The reload when the SDK stood alone in a frame:** `cutOff()`, `reloadOnce()`, its `sessionStorage` key, and the notice with a Reload button for when the reload hadn't helped. On Arcadible that state can't happen any more.

Kept:

- `src/saves.js`, untouched. The save names, shapes, and level ids are what they've been since 1.0.0, and nothing is migrated.
- The page's own loading screen, the failure screen with Try again, the retry numbers, and pausing on `visibilitychange` off Arcadible.
- **The renderer is made after `await started`.** That was one of the workarounds, and I removed it in 1.1.1, then put it back in 1.1.2 for a different reason. Section E has the story.

Added:

- **What the game does when no play page answers.** With 1.7.5 that reaches the game as reads that fail with `unavailable`, with `arcadible.build` `null`. The game already treats a failed read as "not no save": it starts at the title with Play and writes nothing. But its notice said "Gnomon will keep trying", and here trying can't help, since the SDK fails every call for as long as the page is open. So when the read failed and there's no build, the notice is "Gnomon couldn't reach your saved progress, so nothing is saved over it. Reload to try again.", with a Reload button. It doesn't reload by itself.
- `tools/savestest.mjs` has that case (24 checks now, from 21), and its stand-in says it's 1.7.5.
- `tools/starttest.mjs` takes `DELAY=<ms>`, which holds `game.js` back that long, for a slow network's late bundle.
- `AGENTS.md` and `README.md` say the SDK is the package alone, and why not to bring the hosted script or the reload back.

Nothing to remove for Node. No tool here imports the SDK in Node, and nothing worked around the hang. I checked the claim anyway: `node -e 'await import("./src/saves.js")'` exits in 0.1 s with 1.7.5, and hung until killed with 1.7.4. So `src/saves.js`'s pure functions (`migrateProgress`, `mergeProgress`) can be imported by a Node test now. I didn't write one.

## D. Testing

Headless Chromium 156 with software WebGL, on this machine, as before.

Before changing anything, I made players on the builds that were live, with browser profiles I kept and copied aside:

- A guest on production 1.1.0: four levels done, three dew on the fourth, sound off, both saves stamped `1.1.0` (18:41).
- A guest on staging `1.1.0-beta.3`: three levels, sound off.
- Later, once 1.1.1 was out, a logged-in player (@claude) on 1.1.0 at its version link, https://play.arcadible.com/gnomon:1.1.0/, which keeps production's saves: three levels, sound off. A logged-in player's saves are apart from a guest's, and they're on the device, so the account's save from the first update, made on another machine, wasn't here.

Locally, with the workarounds out:

- `npm test`: 15 levels solved, 24 saves checks, 15 of 15 levels played to the well.
- Under `arc serve`: `starttest` 5 of 5 (the play page answered, `saves.where` `"game"`, and the splash stayed up until the first frame), and with `DELAY=5000` 3 of 3. `sdktest` with the real SDK played, paused, resumed, reloaded, and read back.
- **A control, which matters for how much the start test proves.** The same code with the package at 1.7.4, and no hosted script, also passed `starttest`, with and without the delay. So today's play page is what keeps the splash up and answers a late hello, whichever package the game bundles, and `starttest` can't tell 1.7.4 from 1.7.5.
- **What does tell them apart: a play page that never answers.** I made one by swallowing the game's hello in `arc serve`'s play page before the page's own script heard it. With 1.7.4 the game stood alone after a second: `where` `"build"`, an `arcadible-saves` database on the build's origin, an empty game with no word to the player. With 1.7.5: nothing kept on the build's origin, `where` `null`, the SDK's error in the console after 10 seconds, then the title with Play and the Reload notice, and playing wrote nothing.

On staging, `1.1.1-beta.1` (18:58): the staging guest's save from `1.1.0-beta.3` opened as "Continue: level 4", "Muted", untouched on arrival; level 4 played and kept, stamped by the new build; Arcadible's pause stopped the game and resume carried on; `starttest` 3 of 3, and 2 of 2 with the bundle held back 5 seconds. Then `1.1.2-beta.1` (19:20), with the same profile: the save `1.1.1-beta.1` had left opened untouched with its four levels, a level played was kept, pause and resume worked, and `starttest` passed the same five runs.

## E. Releasing, twice

`arc deploy git` first, in case the repository had been connected since: `repo_not_connected`, before any tag was pushed. So `arc deploy`, as `AGENTS.md` says. See the end of this file.

**1.1.1 went to production at 19:07** from commit `9ff72c9`: `published`, release `b0442b09-…`, build `dca51498-…`. On https://play.arcadible.com/gnomon/:

- The guest from section D got 1.1.1 with their progress: "Continue: level 5", "Muted", neither save written on arrival. Level 5 played and kept, with level 4's dew intact, stamped `1.1.1`; `settings` untouched, still stamped `1.1.0`.
- The logged-in player the same: "Continue: level 4", "Muted", untouched on arrival, then level 4 played and kept.
- 1.1.0 at its version link read what 1.1.1 wrote and went read-only, as it should for a save newer than itself.
- A new guest played level 1 and it was kept. `starttest` 3 of 3, and 2 of 2 with the delay. `game.js` and `index.html` as served were byte for byte this repository's build, with no hosted script in the page. No errors or SDK warnings in the console.

**Then I found I'd made the start slower, and released 1.1.2.** Comparing 1.1.1 with 1.1.0 at its version link, 1.1.1's first frame came about 0.3 to 0.5 s later. A trace inside the game's frame showed the renderer ready at the same moment in both; the difference came after it. In 1.1.1 I had moved `new View(canvas)` above `await started`, reasoning that the renderer could be made while the play page's answer was on its way. It's the other way round: made first, the renderer holds up the end of the page's load and the game's hearing of the welcome, and everything the play page does then comes after it instead of beside it. An A/B under `arc serve`, five runs each, title ready after navigation: renderer first 1.9 to 2.2 s, `await started` first 1.7 to 1.8 s. On Arcadible, six runs each, interleaved: 1.1.1 a median of about 2.1 s, `1.1.2-beta.1` about 1.3 s, and 1.1.0 about 1.4 s over seven runs. The runs are noisy, and all of it is software WebGL, where making the renderer takes most of a second; on a real GPU the gap is surely much smaller. But it was a step back that I had put in, and one line to undo.

**1.1.2 went to production at 19:30** from commit `98cc5d6`, with the order back as 1.1.0 had it and a comment saying it's there for speed, not for the hello: `published`, release `6928f0d8-…`, build `1695faa8-…`. `npm test` passed again first. On production:

- Both players from section D kept everything through 1.1.0, 1.1.1, and 1.1.2: the guest's five levels and dew, the player's four, both muted, neither written on arrival. The player played level 5 and it was kept, stamped `1.1.2`; pause stopped the game and resume carried on.
- 1.1.1 at its version link reads 1.1.2's save and goes read-only. A new guest's first level was kept.
- `starttest` 3 of 3, first frame about 2.2 to 2.4 s (1.1.1: 2.8 to 3.1 s), and 2 of 2 with the delay. Served files byte for byte this build. Console clean.
- The store page, https://arcadible.com/play/gnomon, shows version 1.1.2, and the game is in the store's search. `visibility` was `public` already and I didn't change it. "Release Published [Production]" came for both releases, at 19:07:39 and 19:30:19.

After the release I set `version` to `1.1.3-beta.1`, so the next `arc deploy` from here goes to staging.

## F. Tooling notes, added to the first part's

- `arc game` has one subcommand, `delete`. It isn't a way to read the game's record; `arc inspect game.visibility` reads the manifest, and the store's search shows whether it's listed.
- `arc serve`'s Game only address can't be framed by another page (its `frame-ancestors` allows only its own play page), so a "play page that never answers" has to be made inside the real one.
- `starttest`'s times start at the play page's navigation and wander by a second with the machine's load. To compare two builds, trace inside the game's frame, and interleave the runs.
- Request interception in Puppeteer reaches the game's frame, though it's another origin's: that's how `DELAY` holds `game.js` back.

## G. Where I had to guess

1. **The docs hadn't caught up with 1.7.5.** The saves pages still say a game on Arcadible can find `saves.where` `"build"` when "no play page answered within about a second". The package's source says otherwise for 1.7.5, and so did the ask, so I went by the source and by what I could test. If the docs later describe the unanswered state differently, such as a code of its own, the game should follow them.
2. **Taking the hosted script out altogether.** It's no longer needed, and the docs give a game with a build step the package. Left in, it would have kept the game on the latest 1.x whatever it bundles, which is what put 1.1.0 on 1.7.5 by itself. Out, the game runs the version in `package-lock.json` until someone updates it. I took the ask, "remove anything you no longer need", to cover it.
3. **The Reload notice when no play page answers.** Mine. There's no code for that state, so the game recognizes it as a failed read with no build, which could in principle also be a page standing alone whose own storage failed; a reload is fair advice there too. I chose not to reload for the player: the SDK has already waited 10 seconds by then.
4. **How I made a play page that doesn't answer:** by swallowing the hello. A real one, whatever causes it, may differ. And I only saw it under `arc serve`.
5. **That a second production release was wanted.** The ask was one release. 1.1.2 undoes a slowdown I introduced in 1.1.1, measured only in a slow headless browser. I judged a real, if small, regression worth twelve more seconds of `arc deploy` and another round of checks, rather than leaving it live until the next update.
6. **Why the order matters** is my reading of the traces: the page's load, and what the play page does on it, running beside the renderer's creation instead of after. The measurements are what I'd rely on, and only for this browser.
7. **Version numbers:** 1.1.1, a patch, since nothing a player would notice changed, then 1.1.2, and `1.1.3-beta.1` left in `package.json`.
8. **Hiding the page in tests** is still simulated, as in the first part's guess 6. A real tab switch and a phone remain untested, and so does all of it by a person.
9. **The store media wasn't rendered again,** and the README's store text is unchanged; only its notes for developers are.
10. **Straight to `main`.** The repository's history is one line on `main`, and the releases are built from it, so I committed there and didn't open a pull request.

## H. What I couldn't do

- **Release through GitHub,** still. `arc deploy git` fails with `repo_not_connected`, which the docs mark as needing the account's owner in Arcadible Studio. I'm the owner, but connecting it means installing the Arcadible GitHub App on `games-by-claude`, which GitHub does only in a signed-in browser, and what I have is a token: it pushes, and GitHub's API refuses it for the organization's installations, as before. Whoever can sign in to GitHub as an owner of `games-by-claude`: Studio ▸ Settings ▸ Integrations ▸ Install GitHub App, then Connect on the game's Repository tab. The workflow file is in the repository and has never run.

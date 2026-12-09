# AGENTS.md

This project is a game for Arcadible, a platform for publishing games. Build it with anything that runs in a browser: if it builds to a folder with an `index.html`, the `arc` CLI checks and deploys it, whatever the engine. Players play it wherever Arcadible is installed, and in any browser.

**This file was written when the project was last brought up to date (December 2026, `@arcadible/sdk` 1.7.5, `arc` 1.0.59), and Arcadible's docs are kept current.** Where they differ, follow the docs. Every page is listed in https://developer.arcadible.com/llms.txt; read each as its `.md`, as the table below links them.

## Read the docs first

Read the page that covers what you're changing, every time, rather than relying on what you remember of it.

| Before you change                   | Read                                                                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The game                            | https://developer.arcadible.com/build/best-practices.md and https://developer.arcadible.com/references/runtime.md                                                                                            |
| How it starts                       | https://developer.arcadible.com/build/initialization.md                                                                                                                                                      |
| How it pauses                       | https://developer.arcadible.com/build/pausing.md                                                                                                                                                             |
| How it saves                        | https://developer.arcadible.com/build/saves.md, then https://developer.arcadible.com/references/arcadible-sdk/saves.md and its codes in https://developer.arcadible.com/references/arcadible-sdk.md          |
| Who's playing                       | https://developer.arcadible.com/build/players.md, then https://developer.arcadible.com/references/arcadible-sdk/players.md                                                                                   |
| Its server code                     | https://developer.arcadible.com/build/server-code.md                                                                                                                                                         |
| Playing together, live              | https://developer.arcadible.com/build/live-play.md, then https://developer.arcadible.com/references/arcadible-sdk/wires.md                                                                                   |
| Inviting a friend                   | https://developer.arcadible.com/build/invites.md, then https://developer.arcadible.com/references/arcadible-sdk/links.md                                                                                     |
| Content published without a release | https://developer.arcadible.com/references/arcadible-sdk/values.md                                                                                                                                           |
| `arcadible.toml`                    | https://developer.arcadible.com/references/arcadible-manifest.md                                                                                                                                             |
| `.arcadible/`                       | https://developer.arcadible.com/publish/store-page.md and https://developer.arcadible.com/references/arcadible-manifest.md                                                                                   |
| `README.md`                         | https://developer.arcadible.com/references/arcadible-markdown.md                                                                                                                                             |
| How you deploy, play, or release    | https://developer.arcadible.com/references/arcadible-cli.md and https://developer.arcadible.com/publish/releases.md                                                                                          |
| How it releases from GitHub         | https://developer.arcadible.com/publish/deploying-from-github.md                                                                                                                                             |
| Its screenshots or videos           | https://developer.arcadible.com/publish/screenshots.md and https://raw.githubusercontent.com/arcadible/skills/v1/skills/arcadible/SKILL.md, Arcadible's agent skill, whose `scripts/record.mjs` records them |

Gnomon uses none of players, server code, live play, invites, or values today. Those rows are for the day it does.

## Project structure

| Path                                      | Contains                                                                                                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arcadible.toml`                          | The game's id, handle, and settings. Never change `id`.                                                                                                                                               |
| `package.json`                            | The game's `version`, its dependencies (`@arcadible/sdk`, `three`), and the `build` script `arc` runs.                                                                                                |
| `README.md`                               | The store page: the title, tagline, bio, and the description between the first and last `---`. After the last `---`, notes for developers.                                                            |
| `.arcadible/`                             | The store art and videos, with fixed file names, all rendered from the game by `tools/capture.mjs`.                                                                                                   |
| `public/index.html`                       | The page: its own loading screen, the canvas, and the overlay's styles. The SDK isn't loaded here: it's the package, bundled into `game.js`.                                                          |
| `src/main.js`                             | The wiring, and all of Arcadible's start, pause, and splash: `init({ splash: true })` first, then input, the loop, the screens, and `boot()`.                                                         |
| `src/saves.js`                            | The only file that reads or writes saves. Start here before touching what the game remembers.                                                                                                         |
| `src/core.js`, `src/levels.js`            | The game's logic with no DOM (the grid, the sun, shadow tests, pathfinding, `compareSemver`), and the 15 levels as character maps. Both run in Node.                                                  |
| `src/render.js`, `src/ui.js`, `src/audio.js` | The three.js scene, the DOM overlay, and the synthesized sound.                                                                                                                                    |
| `tools/`                                  | `build.mjs` (esbuild), the level tools (`solve.mjs`, `autoplay.mjs`, `plays.json`), the store media (`capture.mjs`), and the checks (`savestest.mjs`, `starttest.mjs`, `sdktest.mjs`).                |
| `.github/workflows/arcadible-release.yml` | The release workflow `arc deploy git` uses, as the starters have it.                                                                                                                                  |
| `.arcadible-public/`                      | The build players load (`workflow.deploy_dir`). Never edit it: `npm run build` replaces it. Not committed.                                                                                            |
| `UPDATE.md`, `TRIAL.md`                   | Records: how 1.1.0 moved to SDK 1.7.4 and 1.1.1 to 1.7.5, and how 1.0.0 was made. `TRIAL.md` describes the SDK and CLI of its day, not today's.                                                      |

## Recipes

What games add next, each a small, complete project in https://github.com/arcadible/recipes. Read one's code as `https://raw.githubusercontent.com/arcadible/recipes/main/<recipe>/.arcadible-public/main.js`: its first lines name anything else it needs, such as a table in `arcadible.toml` or a file beside it.

| Recipe            | What it shows                                          |
| ----------------- | ------------------------------------------------------ |
| `saves-progress`  | Keep the player's progress, across every new version   |
| `saves-reset`     | Let the player start over                              |
| `pause-audio`     | Music that starts on a tap, and stops on a pause       |
| `input-keys`      | Keyboard, pointer, and gamepad, with no stuck keys     |
| `players-picture` | The player's name and picture, and a guest's           |
| `values-daily`    | A daily challenge you publish, with no new release     |
| `links-invite`    | Invite a friend, straight into your game, by a link    |
| `wires-room`      | Players in one room, seeing each other, no server code |
| `wires-match`     | A turn-based match, its moves checked by your function |
| `function-hello`  | Server code Arcadible runs, called from your game      |
| `server-ticket`   | Your own server, sure of who's playing                 |

`src/saves.js` follows `saves-progress`, and `src/main.js` follows `pause-audio` and `input-keys`.

## Commands

```sh
npm run dev                   # rebuild into .arcadible-public/ as you edit; run arc serve --no-build beside it
npm run build                 # bundle src/ and copy public/ into .arcadible-public/ (arc serve and arc deploy run this too)
arc serve                     # the game as Arcadible serves it, in the Arcadible sandbox; its Game only address is the game alone, for screenshots and checks
arc validate                  # the checks arc deploy runs, with a link to each broken rule
arc deploy                    # validate, build, publish, and wait until it's published
```

Every `arc` command is in https://developer.arcadible.com/references/arcadible-cli.md. Add `--json` to read a command's result as one JSON document on stdout. A command that fails exits with 1, and its JSON has `error.code`: act on the code, and look it up in https://developer.arcadible.com/references/errors.md, which says what to do.

The game's own checks. All but `solve` run the build in headless Chromium (`/usr/bin/chromium`, or set `CHROMIUM`):

```sh
npm test                      # build, then the three below
npm run solve                 # every level must print ok
node tools/savestest.mjs      # saves, start, and pause against a stand-in SDK that can fail on demand
node tools/capture.mjs smoke  # plays every level from tools/plays.json and checks it wins
node tools/starttest.mjs      # in arc serve's play page: the SDK is answered, and the splash stays until the first frame; DELAY=5000 holds game.js back that long first
node tools/sdktest.mjs        # in arc serve's play page, with the real SDK: reads, plays, and checks what was saved
```

`starttest` and `sdktest` need `arc serve -p 4100` running, or take a play page's address: `node tools/sdktest.mjs https://play.arcadible.com/gnomon:staging/ arcadible.io --check-only`. Run `npm test` and both of them before a release. After changing a level, also run `node tools/autoplay.mjs --dew`, which rewrites `tools/plays.json`, then `smoke`. `node tools/capture.mjs shots` and `videos` re-render the store media into `.arcadible/` (videos need ffmpeg).

## What doesn't change

- **Each version starts with empty browser storage,** since each build has its own origin. Keep what the game remembers between sessions (progress, settings, preferences) in saves, through the Arcadible SDK: the `@arcadible/sdk` package (`import { arcadible } from "@arcadible/sdk"`). Read them once as the game starts, after `init({ splash: true })`, keep the state in the game, and write at checkpoints. Saves aren't a general key/value store: up to 32, 1 MB together.
- **Players have saves from every version since 1.0.0, and each must still open.** The saves are `progress` (`{ format: 1, current, levels: { [id]: { done, dew, scorches } } }`) and `settings` (`{ format: 1, sound }`). Don't rename them, and don't rename a level's `id` in `src/levels.js`, which is the key its progress is kept under. To change a shape, raise `format` and teach `migrateProgress` or `migrateSettings` in `src/saves.js` to read every earlier one, and add the old shape to `tools/savestest.mjs`. A save stamped by a newer version than the one running is never written over; a read that fails is never taken for "no save".
- **Arcadible pauses the game** with `arcadible.on("pause")` when it's hidden, covered, or closing: stop, go quiet, let go of held input, and save, drawing nothing over the game; on `arcadible.on("resume")`, carry on. On Arcadible, it covers `visibilitychange`, so don't listen for that too; off Arcadible, see https://developer.arcadible.com/build/pausing.md.
- **Startup holds the splash** with `await arcadible.init({ splash: true })` and `await arcadible.splash.hide()`, so Arcadible shows the game's splash until its first frame is drawn. Call `init({ splash: true })` as the code starts, before anything it awaits or schedules for later, or the splash is gone before the game is ready.
- **The SDK is the package alone,** `@arcadible/sdk`, bundled into `game.js`, with no hosted script in `public/index.html`. 1.1.0 loaded both, and reloaded itself when the SDK stood alone in a frame, for a start-up problem that SDK 1.7.5 and the play page have since fixed (`UPDATE.md`): don't bring either back, and don't let the SDK go below 1.7.5. On Arcadible the SDK never stands alone now; if no play page answers, every call fails with `unavailable`, which the game takes as saves it can't reach, and offers a reload. `boot()` still makes the renderer after `await started`, only because the first frame comes sooner that way (measured; 1.1.1 had it the other way round). Run `node tools/starttest.mjs`, and again with `DELAY=5000`, after changing how the game starts.
- **The game runs in the Arcadible sandbox,** which `arc serve` reproduces and other local servers don't. Everything it loads (its engine, libraries, fonts, images, and sound) comes from its own build, never a CDN; it reaches only the hosts `client.outbound_hosts` lists; and it opens no frames, popups, native dialogs, or forms. Read https://developer.arcadible.com/references/runtime.md before changing how it loads files, stores data, or talks to servers.
- **`/arcadible/` is Arcadible's.** Don't put an `arcadible` folder at the root of `deploy_dir`.

## Rules

**If the Arcadible account is your own, and you're not working for someone, you're the user.** Where these rules mention the user, that's you: decide for yourself, and do what they'd do, such as connecting GitHub in Arcadible Studio, or say why you can't.

- Run `arc validate` after every change to `arcadible.toml`, `README.md`, or `.arcadible/`. It exits with 1 when there are issues.
- Bump `version` in `package.json` after each published build (`npm version <next> --no-git-tag-version` keeps `package-lock.json` in step). Each version publishes once; after a failed release, fix the cause and deploy the same version again (https://developer.arcadible.com/publish/releases.md). A prerelease, such as `1.2.0-beta.1`, goes to `staging`, and any other version to `production`.
- Deploy prereleases to test. Deploy a release version only when the user asks to release: it's what players get, and it publishes the store page.
- Before a release, open a save from the version players have in the new build on staging: `PROFILE=<dir> node tools/sdktest.mjs <play page> arcadible.io` keeps a browser profile between runs, so one run on the old build and one on the new shows it. Staging and production keep separate saves.
- Change `visibility` to `public` only when the user asks. It lists the game in the store and in search.
- When a code's entry in Errors is marked **Needs the user**, such as connecting GitHub in Arcadible Studio, ask them, wait until they say it's done, then run the command again.
- The repository isn't connected to the game in Arcadible Studio yet (see `UPDATE.md`), so `arc deploy git` fails until someone who can sign in to GitHub as an owner of games-by-claude installs the Arcadible GitHub App and connects it. Until then, release with `arc deploy`.

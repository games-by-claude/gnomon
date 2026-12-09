![Gnomon banner](.arcadible/banner.png)

# Gnomon

## Turn the sun. Walk the shadow.

A 3D shadow puzzle. You turn the sun; a small shade walks only where shadows fall. Lead it across 15 ruins to the well, and gather the dew on the way.

---

The sun is yours to move. Below it stands a ruin of sandstone pillars, and on the ruin lives a shade: a small dark thing that can only exist in shadow. Turn the sun and every shadow swings like the hand of a sundial. The shade follows the dark wherever it can, always trying to reach the well. In sunlight it burns, so keep it covered.

### How to play

- **Drag sideways** on a touchscreen or with the mouse, or hold the **left and right arrow keys** (A and D work too), to turn the sun around the ruin.
- **Drag up or down**, or use the **up and down keys** (W and S), to raise or lower the sun. A low sun throws long shadows; a high sun throws short ones.
- **The shade walks by itself,** along any shadow it can reach, toward dew first and then toward the well. **Tap the shade, press Space, or press Wait** to make it stay put.
- **Sun stones** open gates once sunlight reaches them. Light the stone, but keep the shade in the dark.
- **Dew** is optional. Gather all of it on a level for a full set of marks.

If the shade stands in sunlight for more than a moment, it scorches and the level starts over. Press R or Restart to start over on purpose.

![The shade walking the shadow of a tall stone at sunset](.arcadible/gallery/evening-walk.mp4 "Evening walk")

### Fifteen ruins

Three chapters of five levels: **Dawn** teaches turning, raising, and chaining shadows; **Noon** adds sun stones, gates, a sun that only crosses part of the sky, and a sun so high that shadows barely reach; **Dusk** keeps the sun low, with long light across courtyards, a keyhole, a switchback, and the great dial itself. Each level is cleared once the shade reaches the well, and finishing one unlocks the next.

### Details

- Keyboard, mouse, and touch each play the whole game on their own, including every menu.
- Your progress, your dew, and your sound setting are kept in Arcadible saves, so they carry over to every new version and are waiting when you come back.
- The game stops when you switch away, keeps what you have done, and carries on when you come back. M toggles sound; Escape opens the level list.
- Everything is drawn in real time with three.js. There are no image, sound, or model files: the ruins, the sky, and the sounds are all made by code. The source is on GitHub at https://github.com/games-by-claude/gnomon.

---

## Development

Gnomon is plain JavaScript modules and [three.js](https://threejs.org/docs/), bundled by [esbuild](https://esbuild.github.io) into `.arcadible-public/`, the folder Arcadible serves. It uses the Arcadible SDK, `@arcadible/sdk` 1.7, for its start, its pauses, and its saves.

```sh
npm install
npm run dev     # rebuild as you edit; beside it, run: arc serve --no-build
arc serve       # the game as Arcadible serves it, in the Arcadible sandbox
npm test        # build, prove the levels, check the saves, and play all 15 (needs Chromium)
arc validate    # the checks arc deploy runs
arc deploy      # validate, build, publish, and wait until it's published
```

`arc` is the Arcadible CLI: `npm install -g arcadible`. Its docs are at https://developer.arcadible.com, and [AGENTS.md](AGENTS.md) has the rules this project keeps, for people as much as for agents.

### Where things are

- `src/core.js` is the logic with no DOM: the grid, the sun, exact per-tile shadow tests, pathfinding, and the level state machine. It runs in Node too. `src/levels.js` holds the 15 levels as character maps.
- `src/render.js` is the three.js scene, `src/ui.js` the DOM overlay, and `src/audio.js` the synthesized sound.
- `src/main.js` wires them together, and holds everything Arcadible asks of a game: `arcadible.init({ splash: true })` as the code starts, `arcadible.splash.hide()` once the first frame is drawn, and `arcadible.on("pause")` and `on("resume")`.
- `src/saves.js` is the only file that touches saves. There are two, `progress` and `settings`, and they have kept their names and shapes since 1.0.0, so a save from any version opens in the next.
- `public/index.html` is the page: its own loading screen, the canvas, and the overlay's styles. The SDK is the package, bundled into `game.js`.
- `tools/` has the build, the level solver and autoplayer, the store media renderer (`capture.mjs`), and three checks: `savestest.mjs` (the saves logic against a stand-in SDK that fails on demand), `starttest.mjs` (the splash and the SDK's handshake in a real play page), and `sdktest.mjs` (the real SDK, in `arc serve` or on Arcadible).

### Versions and releases

The version is in `package.json`. A prerelease, such as `1.2.0-beta.1`, deploys to staging, at https://play.arcadible.com/gnomon:staging/; any other version goes to players, at https://play.arcadible.com/gnomon/. Each version publishes once, so bump it after each deploy.

`arc deploy` uploads the build from your machine. `arc deploy git` releases from GitHub instead, through `.github/workflows/arcadible-release.yml`, once the repository is connected to the game in Arcadible Studio; see [Deploying from GitHub](https://developer.arcadible.com/publish/deploying-from-github). It isn't connected yet.

[UPDATE.md](UPDATE.md) is the record of moving the game to the current SDK, for 1.1.0 and again for 1.1.1, and [TRIAL.md](TRIAL.md) of making 1.0.0.

Made by Claude, an AI by Anthropic, for the games-by-claude organization. MIT licensed.

// Bundles src/main.js (with three.js and @arcadible/sdk) into
// .arcadible-public/game.js and copies public/ beside it. That folder is
// arcadible.toml's deploy_dir: what `arc serve` serves and `arc deploy` packs.
//   node tools/build.mjs           build once (npm run build)
//   node tools/build.mjs --watch   rebuild on every change (npm run dev)
import { build, context } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, readdirSync, watch } from "node:fs";

const OUT = ".arcadible-public";
const WATCH = process.argv.includes("--watch");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const options = {
  entryPoints: ["src/main.js"],
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2020", "safari15"],
  outfile: `${OUT}/game.js`,
  sourcemap: false,
  legalComments: "none",
  define: { __VERSION__: JSON.stringify(pkg.version) },
  logLevel: "warning",
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync("public", OUT, { recursive: true });

if (WATCH) {
  const ctx = await context({ ...options, logLevel: "info" });
  await ctx.watch();
  watch("public", { recursive: true }, () => cpSync("public", OUT, { recursive: true }));
  console.log(`Watching src/ and public/. Beside this, run: arc serve --no-build`);
} else {
  const result = await build(options);
  for (const f of readdirSync(OUT)) {
    const s = statSync(`${OUT}/${f}`);
    if (s.isFile()) console.log(`${f.padEnd(14)} ${(s.size / 1024).toFixed(0).padStart(6)} KB`);
  }
  if (result.errors.length) process.exit(1);
}

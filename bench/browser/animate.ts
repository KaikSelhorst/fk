// Animations benchmark: N = 1,000 rows fading in as they are added and out as
// they are removed (200 ms, opacity), each framework in its own documented way
// (see animate/shared.ts): fk enter/leave with fk/animate's fade, Svelte
// in:/out: fade, Vue <TransitionGroup> and its CSS classes, Solid
// solid-transition-group with Web Animations, React Motion's AnimatePresence,
// and by hand (Web Animations) as the floor.
//   - enter / exit seen: from the call to the first frame where the last row's
//     opacity has moved (the animation on the screen). Not the end of the
//     framework's script: a CSS transition's style is computed in a later
//     frame (Vue: its script 65 ms, its exit seen at 426), Web Animations'
//     before the next task (fk's script 24 ms, the browser starting 1,000
//     animations ~190 more)
//   - exit done: from the call until no row is left in the page
//   - smoothness: the longest frame, and the frames dropped (at 60 fps), while
//     the rows enter, and while they leave
//   - bundle: the app with its animations, and its difference from the same
//     list without them (animate/<fw>/plain), gzip
// The browser paints at the display's pace (cdp.ts `--frames`): the flags the
// other benchmarks use to time script alone stall animations.
// Usage: bun animate.ts [--runs 10] [--throttle 4] [--only fk,svelte]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import type { BunPlugin } from "bun";
import { svelte, vue } from "./build";
import { fk } from "../../src/build/plugin";
import { N } from "./animate/shared";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "4"));
const ALL = ["vanilla", "fk", "solid", "svelte", "vue", "react"];
const ONLY = opt("only", ALL.join(",")).split(",").filter(Boolean);
const DIR = join(import.meta.dir, "animate");
const OUT = join(import.meta.dir, "dist-animate");

// ------------------------------------------------------------------ build
const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /animate\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};
const sizes: Record<string, { gzip: number; plain: number }> = {};
const page = (await Bun.file(join(import.meta.dir, "shared/page.html")).text()).replace("__EXT__", "js");
const build = async (fw: string, entry: string) => {
  const ext = (await Bun.file(join(DIR, fw, `${entry}.tsx`)).exists()) ? "tsx" : "ts";
  const r = await Bun.build({
    entrypoints: [join(DIR, fw, `${entry}.${ext}`)],
    outdir: join(OUT, fw),
    target: "browser",
    minify: true,
    conditions: ["browser", "production"],
    define: {
      "process.env.NODE_ENV": '"production"',
      __VUE_OPTIONS_API__: "false",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
    plugins: [fk({ filter: /animate\/fk\/.*\.tsx$/ }), solid, svelte, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw} ${entry}`);
  return Bun.gzipSync(await r.outputs.find((o) => o.kind === "entry-point")!.arrayBuffer()).length;
};
for (const fw of ONLY) {
  const plain = await build(fw, "plain");
  const gzip = await build(fw, "main");
  sizes[fw] = { gzip, plain };
  await Bun.write(join(OUT, fw, "index.html"), page.replace("__NAME__", `animate ${fw}`));
}

// ------------------------------------------------------------------ measure
const server = serveDir(OUT);
const browser = await openBrowser(opt("browser", await defaultBrowser()), ["--frames"]);
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

// measure(op): the operation, and the frames until it settles (all gone for
// hide; `settle` ms for show, and at least until its rows are seen)
const HARNESS = `
  window.rows = () => document.querySelectorAll(".row").length;
  window.measure = (op, settle) => new Promise((resolve, reject) => {
    const frames = [];
    let done = 0;
    let t0 = 0;
    let seen = 0;
    // the row watched: the last one; it is seen entering once its opacity has
    // left 0, leaving once it has left 1 (or it is gone)
    const last = () => { const r = document.querySelectorAll(".row"); return r[r.length - 1]; };
    const gone = op === "hide" ? last() : null;
    const moved = () => {
      const el = gone ?? last();
      if (!el || !el.isConnected) return op === "hide";
      const o = +getComputedStyle(el).opacity;
      return op === "hide" ? o < 0.99 : o > 0.01;
    };
    const tick = (t) => {
      frames.push(t);
      const now = performance.now();
      if (seen === 0 && moved()) seen = now - t0;
      if (op === "hide" ? rows() === 0 : now - t0 > settle && seen !== 0) {
        if (op === "hide") done = now - t0;
        const gaps = frames.slice(1).map((f, i) => f - frames[i]);
        const dropped = gaps.reduce((s, g) => s + Math.max(0, Math.round(g / (1000 / 60)) - 1), 0);
        if (seen === 0) return reject(new Error(op + " never seen"));
        resolve({ seen, done, longest: Math.max(...gaps), dropped });
        return;
      }
      if (now - t0 > 5000) return reject(new Error(op + " never settled: " + rows() + " rows"));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame((t) => {
      frames.push(t);
      t0 = performance.now();
      app[op]();
      requestAnimationFrame(tick);
    });
  });
`;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

interface Step {
  seen: number;
  done: number;
  longest: number;
  dropped: number;
}
type Result = { enterSeen: number; enterLongest: number; enterDropped: number; exitSeen: number; exitDone: number; exitLongest: number; exitDropped: number };
const results: Record<string, Result> = {};

for (const fw of ONLY) {
  const runs: Result[] = [];
  const once = async (i: number): Promise<Result> => {
    await cdp.navigate("about:blank");
    await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/?run=${i}`);
    await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
    await cdp.eval(HARNESS);
    // warm up: in and out once
    await cdp.eval(`measure("show", 400)`);
    await cdp.eval(`measure("hide")`);
    const enter = await cdp.eval<Step>(`measure("show", 400)`);
    if ((await cdp.eval<number>("rows()")) !== N) throw new Error(`${fw}: ${await cdp.eval("rows()")} rows shown`);
    await cdp.eval(`new Promise((r) => setTimeout(r, 200))`);
    const exit = await cdp.eval<Step>(`measure("hide")`);
    return {
      enterSeen: enter.seen,
      enterLongest: enter.longest,
      enterDropped: enter.dropped,
      exitSeen: exit.seen,
      exitDone: exit.done,
      exitLongest: exit.longest,
      exitDropped: exit.dropped,
    };
  };
  for (let i = 0; i < RUNS; i++) {
    for (let attempt = 1; ; attempt++) {
      try {
        runs.push(await once(i));
        break;
      } catch (e) {
        if (attempt === 3) throw e;
        console.warn(`  ${fw} run ${i + 1}: ${(e as Error).message}, retrying`);
      }
    }
  }
  const keys = Object.keys(runs[0]!) as (keyof Result)[];
  results[fw] = Object.fromEntries(keys.map((k) => [k, median(runs.map((r) => r[k]))])) as Result;
  process.stdout.write(`  ${fw} done\n`);
}

console.log(`\nAnimations · ${N} rows, 200 ms fade · CPU ${THROTTLE}x · 60 fps · median of ${RUNS} runs\n`);
const W = 10;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(30) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
const num = (k: keyof Result, d = 1) => (fw: string) => results[fw]![k].toFixed(d);
line("", (fw) => fw);
line("enter: seen (ms)", num("enterSeen"));
line("enter: longest frame (ms)", num("enterLongest"));
line("enter: frames dropped", num("enterDropped", 0));
line("exit: seen (ms)", num("exitSeen"));
line("exit: longest frame (ms)", num("exitLongest"));
line("exit: frames dropped", num("exitDropped", 0));
line("exit: all removed (ms)", num("exitDone"));
line("bundle gzip (kB)", (fw) => (sizes[fw]!.gzip / 1024).toFixed(2));
line("for animating (gzip, B)", (fw) => String(sizes[fw]!.gzip - sizes[fw]!.plain));
await Bun.write(join(import.meta.dir, "animate.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, n: N, results, sizes }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

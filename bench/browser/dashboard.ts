// Dashboard benchmark: 1,000 × 10 grid of reactive numbers (10,000 cells),
// then 300 ticks in a row, each changing 1,000 random cells (same seeded
// sequence everywhere), one tick per frame.
//
// Measures, per framework:
//   - create: time to build the grid, and JS heap retained per cell (after GC)
//   - sustained updates: script time per tick (median and p95), and the JS
//     memory the 300 ticks allocate (V8's sampling heap profiler, counting
//     objects already collected; in a pass of its own, as the profiler slows
//     the page; minus the same loop without the ticks).
//     Not the GC pauses: on this page they are the browser's collections of
//     V8's and the DOM's heaps together, set off by the DOM text the ticks
//     write (the same for every framework) and spaced by the size of the heap
//     left after the last one, so an app that keeps more memory per cell
//     collected less often (plain JS with 1 kB more per cell, never touched:
//     31 → 16 collections, 140 → 95 ms). They measured what an app keeps, not
//     the garbage it makes.
// Usage: bun dashboard.ts [--runs 5] [--ticks 300] [--throttle 1] [--only fk,solid]
import type { BunPlugin } from "bun";
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/build/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "5"));
const TICKS = Number(opt("ticks", "300"));
const THROTTLE = Number(opt("throttle", "1"));
const ALL = ["vanilla", "fk", "solid", "svelte", "vue", "react"];
const ONLY = opt("only", ALL.join(",")).split(",").filter(Boolean);
const DIR = join(import.meta.dir, "dashboard");
const OUT = join(import.meta.dir, "dist-dashboard");

// ------------------------------------------------------------------ build
const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /dashboard\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};
const svelte: BunPlugin = {
  name: "svelte",
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { compile } = await import("svelte/compiler");
      return { contents: compile(await Bun.file(path).text(), { filename: path, dev: false }).js.code, loader: "js" };
    });
  },
};
const vue: BunPlugin = {
  name: "vue",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      return { contents: sfc.compileScript(descriptor, { id: "app", inlineTemplate: true }).content, loader: "js" };
    });
  },
};

const page = (await Bun.file(join(import.meta.dir, "shared/page.html")).text()).replace("__EXT__", "js");
for (const fw of ONLY) {
  const ext = (await Bun.file(join(DIR, fw, "main.tsx")).exists()) ? "tsx" : "ts";
  const r = await Bun.build({
    entrypoints: [join(DIR, fw, `main.${ext}`)],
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
    plugins: [fk({ filter: /dashboard\/fk\/.*\.tsx$/ }), solid, svelte, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw}`);
  await Bun.write(join(OUT, fw, "index.html"), page.replace("__NAME__", `dashboard ${fw}`));
}

// ------------------------------------------------------------------ measure
const server = serveDir(OUT);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await cdp.send("HeapProfiler.enable");

const HARNESS = `
  window.frameStart = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  window.painted = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  window.cells = () => document.querySelectorAll("tbody td").length;
`;

const heap = async () => {
  await cdp.send("HeapProfiler.collectGarbage");
  return (await cdp.send("Runtime.getHeapUsage")).usedSize as number;
};

// the tick loop runs inside the page: no DevTools round trip per tick
const loop = (tick: string) => `(async () => {
  const times = [];
  for (let t = 0; t < ${TICKS}; t++) {
    const t0 = performance.now();
    ${tick}
    const t1 = await frameStart();
    await painted();
    times.push(t1 - t0);
  }
  return times;
})()`;

const SAMPLING = 2048; // bytes between heap samples: ±10% at fk's 0.5 MB, Vue's 590 MB sampled in seconds
/** JS memory (MB) a loop allocates, collected or not, from the sampling heap profiler. */
async function allocated(tick: string): Promise<number> {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.startSampling", {
    samplingInterval: SAMPLING,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  await cdp.eval(loop(tick));
  const { profile } = await cdp.send("HeapProfiler.stopSampling");
  // each sample stands for ~SAMPLING bytes allocated
  return (profile.samples.length * SAMPLING) / 1024 / 1024;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)]!;

interface Result { create: number; bytesPerCell: number; tickMedian: number; tickP95: number; allocated: number }
const results: Record<string, Result> = {};

for (const fw of ONLY) {
  const runs: Result[] = [];
  // a run occasionally loses the DevTools target ("navigated or closed"):
  // retry it on a fresh page instead of aborting the whole benchmark
  const once = async (i: number): Promise<Result> => {
    // settle on a blank page first, so a late load event cannot be mistaken for the app's
    await cdp.navigate("about:blank");
    await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/?run=${i}`);
    await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
    await cdp.eval(HARNESS);
    await cdp.eval(`frameStart()`);
    // warm up
    for (let w = 0; w < 2; w++) await cdp.eval(`(async () => { await app.create(); await frameStart(); await app.clear(); await frameStart(); })()`);
    const empty = await heap();
    const create = await cdp.eval<number>(`(async () => { const t0 = performance.now(); await app.create(); return (await frameStart()) - t0; })()`);
    if ((await cdp.eval<number>("cells()")) !== 10000) throw new Error(`${fw}: expected 10,000 cells`);
    const full = await heap();
    await cdp.eval(`app.prepare(${TICKS})`); // test data, generated before measuring
    const ticks = await cdp.eval<number[]>(loop("await app.tick(t);"));
    // the ticks again (the same changes), sampled: what they allocate beyond the loop's
    // own. Once per framework, the first run: every run makes the same changes. At full
    // speed: the bytes allocated do not depend on the CPU's, the profiler's cost does.
    let alloc = NaN;
    if (i === 0) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      alloc = Math.max(0, (await allocated("await app.tick(t);")) - (await allocated("")));
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
    }
    return {
      create,
      bytesPerCell: (full - empty) / 10000,
      tickMedian: median(ticks),
      tickP95: p95(ticks),
      allocated: alloc,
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
        // a failure during the sampled phase leaves the profiler on
        await cdp.send("HeapProfiler.stopSampling").catch(() => {});
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
      }
    }
  }
  const pick = (k: keyof Result) => median(runs.map((r) => r[k]));
  results[fw] = {
    create: pick("create"),
    bytesPerCell: pick("bytesPerCell"),
    tickMedian: pick("tickMedian"),
    tickP95: pick("tickP95"),
    allocated: runs[0]!.allocated,
  };
  process.stdout.write(`  ${fw} done\n`);
}

console.log(`\nDashboard · 1,000 × 10 cells · ${TICKS} ticks of 1,000 changes · CPU ${THROTTLE}x · median of ${RUNS} runs\n`);
const W = 12;
const fws = ONLY;
const line = (label: string, f: (r: Result) => string) => console.log(label.padEnd(30) + fws.map((fw) => f(results[fw]!).padStart(W)).join(""));
console.log("".padEnd(30) + fws.map((f) => f.padStart(W)).join(""));
line("create grid (ms)", (r) => r.create.toFixed(1));
line("JS heap per cell (bytes)", (r) => r.bytesPerCell.toFixed(0));
line("tick, median (ms)", (r) => r.tickMedian.toFixed(2));
line("tick, p95 (ms)", (r) => r.tickP95.toFixed(2));
line(`allocated over ${TICKS} ticks (MB)`, (r) => r.allocated.toFixed(2));
await Bun.write(join(import.meta.dir, "dashboard.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, ticks: TICKS, results }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

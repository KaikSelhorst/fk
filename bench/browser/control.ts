// Control-flow benchmark: dynamic components, switches, portals and lazy components,
// N = 1,000 of each (see control/shared.ts for what each framework uses).
//   - dynamic mount / switch (every slot to another component) / unmount
//   - switch (two cases and a fallback) mount / change (every switch to its
//     other case) / unmount
//   - portal mount / unmount (into one target outside the app)
//   - lazy: from mounting N instances in one Suspense to the loaded component
//     in the DOM (the module arrives when the harness responds), and unmount
//   - JS heap per dynamic slot, mounted
// Each operation is timed up to the moment the harness sees its result in the
// DOM (it checks after every task), not to the next frame.
// Usage: bun control.ts [--runs 10] [--throttle 1] [--only fk,solid]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import type { BunPlugin } from "bun";
import { svelte, vue } from "./build";
import { fk } from "../../src/build/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "1"));
const ALL = ["vanilla", "fk", "solid", "svelte", "vue", "react"];
const ONLY = opt("only", ALL.join(",")).split(",").filter(Boolean);
const DIR = join(import.meta.dir, "control");
const OUT = join(import.meta.dir, "dist-control");
const N = 1000;

// ------------------------------------------------------------------ build
const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /control\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};
const sizes: Record<string, number> = {};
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
    plugins: [fk({ filter: /control\/fk\/.*\.tsx$/ }), solid, svelte, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw}`);
  const js = r.outputs.find((o) => o.kind === "entry-point")!;
  sizes[fw] = Bun.gzipSync(await js.arrayBuffer()).length;
  await Bun.write(join(OUT, fw, "index.html"), page.replace("__NAME__", `control ${fw}`));
}

// ------------------------------------------------------------------ measure
const server = serveDir(OUT);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await cdp.send("HeapProfiler.enable");

const OPS = ["dynamicMount", "dynamicSwitch", "dynamicUnmount", "switchMount", "switchChange", "switchUnmount", "portalMount", "portalUnmount", "lazyMount", "lazyUnmount"] as const;
type Op = (typeof OPS)[number];

// done(op): whether the operation's result is in the DOM
const HARNESS = `
  window.frameStart = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  window.task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  const count = (s) => document.querySelectorAll(s).length;
  const last = (s, v) => { const n = document.querySelectorAll(s); return n.length === ${N} && n[0].textContent === "0" && n[${N - 1}].textContent === "${N - 1}"; };
  window.done = (op) => {
    switch (op) {
      case "dynamicMount": return last("#main .a");
      case "dynamicSwitch": return last("#main .b") && count(".a") === 0;
      case "dynamicUnmount": return count(".a") + count(".b") === 0;
      case "switchMount": return last("#main .sa");
      case "switchChange": return last("#main .sb") && count(".sa") === 0;
      case "switchUnmount": return count(".sa") + count(".sb") === 0;
      case "portalMount": return last("#target .p");
      case "portalUnmount": return count(".p") === 0;
      case "lazyMount": return last("#main .l") && count(".loading") === 0;
      case "lazyUnmount": return count(".l") + count(".loading") === 0;
    }
  };
  window.cycle = async (op) => {
    const t0 = performance.now();
    app[op]();
    const limit = t0 + 10000;
    while (!done(op)) {
      if (performance.now() > limit) throw new Error(op + " never finished: " + document.body.innerHTML.slice(0, 300));
      await task();
      respond();
    }
    const t1 = performance.now();
    await frameStart();
    return t1 - t0;
  };
`;

const heap = async () => {
  await cdp.send("HeapProfiler.collectGarbage");
  return (await cdp.send("Runtime.getHeapUsage")).usedSize as number;
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

type Result = Partial<Record<Op, number>> & { bytesPerSlot: number };
const results: Record<string, Result> = {};

for (const fw of ONLY) {
  const runs: Result[] = [];
  /** `before` runs on the loaded page before the warm-up */
  const open = async (i: number, before?: () => Promise<void>) => {
    await cdp.navigate("about:blank");
    await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/?run=${i}`);
    await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
    await cdp.eval(HARNESS);
    const has = await cdp.eval<string[]>(`${JSON.stringify(OPS)}.filter((op) => typeof app[op] === "function")`);
    await cdp.eval(`frameStart()`);
    if (before !== undefined) await before();
    // warm up: every operation once
    await cdp.eval(`(async () => { for (const op of ${JSON.stringify(has)}) await cycle(op); await frameStart(); })()`);
    return has as Op[];
  };
  const once = async (i: number): Promise<Result> => {
    const r: Result = { bytesPerSlot: 0 };
    // the timings on a page that no forced GC went through: one between two
    // operations, or after the warm-up, slowed the next ones (fk's dynamic
    // switch +11%, Solid's -4%, measured), which a real page never has
    for (const op of await open(i)) r[op] = await cdp.eval<number>(`cycle(${JSON.stringify(op)})`);
    // the heap on a page of its own: the page empty before the warm-up, then
    // N slots mounted after it. Measured empty after the warm-up, a framework
    // that keeps what it unmounted (React's fibers) looked smaller than a slot
    // is: React 86 to 312 B per slot from run to run, 591 B mounted on a fresh
    // page, 706 to 849 B this way (fk 417, 522 and 546 B)
    let empty = 0;
    await open(i, async () => void (empty = await heap()));
    await cdp.eval(`cycle("dynamicMount")`);
    r.bytesPerSlot = ((await heap()) - empty) / N;
    return r;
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
  const res: Result = { bytesPerSlot: median(runs.map((r) => r.bytesPerSlot)) };
  for (const op of OPS) if (runs[0]![op] !== undefined) res[op] = median(runs.map((r) => r[op]!));
  results[fw] = res;
  process.stdout.write(`  ${fw} done\n`);
}

console.log(`\nControl flow · ${N} of each · CPU ${THROTTLE}x · median of ${RUNS} runs\n`);
const W = 10;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(28) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
const ms = (op: Op) => (fw: string) => (results[fw]![op] === undefined ? "—" : results[fw]![op]!.toFixed(1));
line("", (fw) => fw);
line("dynamic mount (ms)", ms("dynamicMount"));
line("dynamic switch (ms)", ms("dynamicSwitch"));
line("dynamic unmount (ms)", ms("dynamicUnmount"));
line("switch mount (ms)", ms("switchMount"));
line("switch change (ms)", ms("switchChange"));
line("switch unmount (ms)", ms("switchUnmount"));
line("portal mount (ms)", ms("portalMount"));
line("portal unmount (ms)", ms("portalUnmount"));
line("lazy mount → loaded (ms)", ms("lazyMount"));
line("lazy unmount (ms)", ms("lazyUnmount"));
line("JS heap per slot (bytes)", (fw) => results[fw]!.bytesPerSlot.toFixed(0));
line("bundle gzip (kB)", (fw) => (sizes[fw]! / 1024).toFixed(2));
await Bun.write(join(import.meta.dir, "control.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, results, sizes }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

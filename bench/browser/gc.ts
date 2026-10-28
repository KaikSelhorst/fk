// Garbage collection cost per operation, measured with the browser's own
// tracing (the events the DevTools Performance panel shows): every MinorGC
// (young generation scavenge) and MajorGC pause on the page's main thread
// while the operation runs and paints. Concurrent GC work on helper threads is
// not counted: only main-thread pauses block the page.
//
// GC triggers when the young generation fills up, so a given run either pays a
// pause or not: the expected cost is the MEAN over many runs (a median would
// often be 0). Alongside, the bytes allocated by the operation (what makes GC
// trigger) are estimated with V8's sampling heap profiler, counting objects
// that were already collected. The two are measured in separate runs: the
// sampling profiler slows allocation and GC down, so it must not run while
// pauses are timed.
// Usage: bun gc.ts [--runs 20] [--throttle 1] [--only fk,solid] [--ops create,append]
import { join } from "node:path";
import { FRAMEWORKS } from "./build";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "20"));
const SAMPLING = 256; // bytes between heap samples
const ALLOC_RUNS = 5; // allocation volume is stable: fewer runs are enough
const THROTTLE = Number(opt("throttle", "1"));
const ONLY = opt("only", "vanilla,fk,solid").split(",").filter(Boolean);
const OPS_ONLY = opt("ops", "").split(",").filter(Boolean);
const frameworks = FRAMEWORKS.filter((f) => ONLY.includes(f));

const OPS = [
  { name: "create 1,000 rows", setup: "", run: "click('#run')" },
  { name: "replace 1,000 rows", setup: "click('#run'); await frame();", run: "click('#run')" },
  { name: "update every 10th row", setup: "click('#run'); await frame();", run: "click('#update')" },
  { name: "create 10,000 rows", setup: "", run: "click('#runlots')" },
  { name: "append 1,000 to 1,000", setup: "click('#run'); await frame();", run: "click('#add')" },
  { name: "clear 1,000 rows", setup: "click('#run'); await frame();", run: "click('#clear')" },
].filter((o) => !OPS_ONLY.length || OPS_ONLY.some((k) => o.name.includes(k)));

const HARNESS = `
  window.click = (s) => document.querySelector(s).click();
  window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
  window.warmup = async () => { for (let i = 0; i < 3; i++) { click('#run'); await frame(); click('#clear'); await frame(); } };
`;

const server = serveDir(join(import.meta.dir, "dist"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await cdp.send("HeapProfiler.enable");

interface TraceEvent { name: string; ph: string; pid: number; tid: number; dur?: number; args?: any }

/** Bytes allocated by `run` (MB), from the sampling heap profiler. */
async function allocatedBy(run: string): Promise<number> {
  await cdp.send("HeapProfiler.startSampling", {
    samplingInterval: SAMPLING,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  await cdp.eval(`(async () => { ${run}; await frame(); })()`);
  const { profile } = await cdp.send("HeapProfiler.stopSampling");
  // each sample stands for ~SAMPLING bytes allocated
  return (profile.samples.length * SAMPLING) / 1024 / 1024;
}

/** GC pauses on the main thread while `run` runs and paints (no profiler attached). */
async function traced(run: string): Promise<{ gc: number; count: number; total: number }> {
  const events: TraceEvent[] = [];
  cdp.on("Tracing.dataCollected", (p) => events.push(...p.value));
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,disabled-by-default-devtools.timeline,v8,disabled-by-default-v8.gc,__metadata",
    transferMode: "ReportEvents",
  });
  const total = await cdp.eval<number>(`(async () => { const t0 = performance.now(); ${run}; await frame(); return performance.now() - t0; })()`);
  const done = cdp.once("Tracing.tracingComplete");
  await cdp.send("Tracing.end");
  await done;
  cdp.on("Tracing.dataCollected", null);
  // the page's main thread is the renderer thread named CrRendererMain
  const main = events.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const isMain = (e: TraceEvent) => main.some((m) => m.pid === e.pid && m.tid === e.tid);
  const pauses = events.filter((e) => (e.name === "MinorGC" || e.name === "MajorGC") && e.ph === "X" && isMain(e));
  return { gc: pauses.reduce((a, e) => a + (e.dur ?? 0), 0) / 1000, count: pauses.length, total };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const out: Record<string, Record<string, { gc: number; count: number; total: number; allocated: number }>> = {};

for (const fw of frameworks) {
  out[fw] = {};
  for (const op of OPS) {
    const gc: number[] = [];
    const count: number[] = [];
    const total: number[] = [];
    const allocated: number[] = [];
    const fresh = async () => {
      const loaded = cdp.once("Page.loadEventFired");
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${fw}/` });
      await loaded;
      await cdp.eval(HARNESS);
      await cdp.eval("warmup()");
      await cdp.eval(`(async () => { ${op.setup} })()`);
    };
    for (let i = 0; i < RUNS; i++) {
      await fresh();
      const r = await traced(op.run);
      gc.push(r.gc);
      count.push(r.count);
      total.push(r.total);
    }
    for (let i = 0; i < ALLOC_RUNS; i++) {
      await fresh();
      allocated.push(await allocatedBy(op.run));
    }
    out[fw][op.name] = { gc: mean(gc), count: mean(count), total: median(total), allocated: median(allocated) };
  }
}

console.log(`CPU ${THROTTLE}x · ${RUNS} runs per cell\n`);
const W = 30;
console.log("".padEnd(24) + frameworks.map((f) => f.padStart(W)).join(""));
for (const op of OPS) {
  const cells = frameworks.map((f) => {
    const r = out[f]![op.name]!;
    return `${r.allocated.toFixed(2)} MB · GC ${r.gc.toFixed(2)} ms ×${r.count.toFixed(1)}`.padStart(W);
  });
  console.log(op.name.padEnd(24) + cells.join(""));
}
console.log("\nMB = bytes allocated by the operation (median, sampled) · GC = mean main-thread pause per run · ×n = mean collections per run");
await Bun.write(join(import.meta.dir, "gc.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, results: out }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

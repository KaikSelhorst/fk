// Where the total time of an operation goes (click → painted frame), per
// phase, from the browser's own tracing: the main-thread events the DevTools
// Performance panel shows. Answers why two frameworks with close script times
// are far apart in total time.
// Events can nest (a GC inside a script, a layout forced by a script read), so
// the columns are not meant to add up; "gc" is also counted inside "script".
// Usage: bun experiments/phases.ts [--runs 5] [--throttle 4] [--only vanilla,fk,solid] [--ops 10,000]
import { join } from "node:path";
import { FRAMEWORKS } from "../build";
import { defaultBrowser, openBrowser, serveDir } from "../cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "5"));
const THROTTLE = Number(opt("throttle", "4"));
const ONLY = opt("only", "vanilla,fk,solid").split(",").filter(Boolean);
const OPS_ONLY = opt("ops", "").split(",").filter(Boolean);
const frameworks = FRAMEWORKS.filter((f) => ONLY.includes(f));

const OPS = [
  { name: "create 1,000 rows", setup: "", run: "click('#run')" },
  { name: "replace 1,000 rows", setup: "click('#run'); await frame();", run: "click('#run')" },
  { name: "create 10,000 rows", setup: "", run: "click('#runlots')" },
  { name: "append 1,000 to 1,000", setup: "click('#run'); await frame();", run: "click('#add')" },
  { name: "remove row", setup: "click('#run'); await frame();", run: "document.querySelector('tbody tr:nth-child(5) td:nth-child(3) a').click()" },
].filter((o) => !OPS_ONLY.length || OPS_ONLY.some((k) => o.name.includes(k)));

// phase → trace event names
const PHASES: Record<string, string[]> = {
  script: ["EventDispatch", "FunctionCall", "TimerFire", "FireAnimationFrame", "RunMicrotasks"],
  gc: ["MinorGC", "MajorGC"],
  style: ["UpdateLayoutTree"],
  layout: ["Layout"],
  prepaint: ["PrePaint"],
  paint: ["Paint", "PaintImage"],
  layerize: ["Layerize", "UpdateLayer", "UpdateLayerTree"],
  commit: ["Commit"],
};

const HARNESS = `
  window.click = (s) => document.querySelector(s).click();
  window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
  window.warmup = async () => { for (let i = 0; i < 3; i++) { click('#run'); await frame(); click('#clear'); await frame(); } };
`;

interface TraceEvent { name: string; ph: string; pid: number; tid: number; ts: number; dur?: number; args?: any }

const server = serveDir(join(import.meta.dir, "..", "dist"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

async function traced(run: string): Promise<Record<string, number>> {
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
  const main = events.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const isMain = (e: TraceEvent) => main.some((m) => m.pid === e.pid && m.tid === e.tid);
  const out: Record<string, number> = { total };
  for (const [phase, names] of Object.entries(PHASES)) {
    // outermost events only, so nested ones of the same phase are not counted twice
    const evs = events.filter((e) => e.ph === "X" && names.includes(e.name) && isMain(e)).sort((a, b) => a.ts - b.ts);
    let sum = 0;
    let until = -1;
    for (const e of evs) {
      if (e.ts < until) continue;
      sum += e.dur ?? 0;
      until = e.ts + (e.dur ?? 0);
    }
    out[phase] = sum / 1000;
  }
  return out;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const cols = ["total", ...Object.keys(PHASES)];
console.log(`CPU ${THROTTLE}x · median of ${RUNS} runs · ms\n`);
for (const op of OPS) {
  console.log(op.name);
  console.log("".padEnd(10) + cols.map((c) => c.padStart(10)).join(""));
  for (const fw of frameworks) {
    const runs: Record<string, number>[] = [];
    for (let i = 0; i < RUNS; i++) {
      const loaded = cdp.once("Page.loadEventFired");
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${fw}/` });
      await loaded;
      await cdp.eval(HARNESS);
      // the app may mount after the load event
      await cdp.eval("(async () => { while (!document.querySelector('#run')) await new Promise((r) => setTimeout(r, 10)); })()");
      await cdp.eval("warmup()");
      await cdp.eval(`(async () => { ${op.setup} })()`);
      runs.push(await traced(op.run));
    }
    console.log(fw.padEnd(10) + cols.map((c) => median(runs.map((r) => r[c]!)).toFixed(1).padStart(10)).join(""));
  }
  console.log();
}

await browser.close();
server.stop(true);
process.exit(0);

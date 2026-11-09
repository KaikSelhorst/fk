// An operation measured as control.ts measures it: a new page each time,
// every operation once to warm up, then the operation once (its second run
// ever); then `--warm` more runs of it on that page (median).
// Usage: bun experiments/control-split/cold.ts [--ops lazyMount,dynamicSwitch] [--only fk,solid] [--runs 10] [--warm 10] [--gc]
//   --gc: a full GC through the DevTools protocol before each measured run
//   (what control.ts's heap() does after dynamicMount, before dynamicSwitch)
//   --profile: CPU profile of the second runs only (self time per function, summed)
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "../../cdp";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const OPS = opt("ops", "dynamicSwitch,lazyMount").split(",");
const ONLY = opt("only", "fk,solid").split(",");
const RUNS = Number(opt("runs", "10"));
const WARM = Number(opt("warm", "10"));
const GC = args.includes("--gc");
const server = serveDir(join(import.meta.dir, "../../dist-control"));
// --js-flags "--trace-deopt": V8 flags (Chromium; with BROWSER_STDOUT=file to keep the trace)
const browser = await openBrowser(opt("browser", await defaultBrowser()), args.includes("--js-flags") ? [`--js-flags=${opt("js-flags", "")}`, "--no-sandbox"] : []);
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", "4")) });
await cdp.send("HeapProfiler.enable");
const pre: Record<string, string> = { dynamicSwitch: "dynamicMount", switchChange: "switchMount", dynamicUnmount: "dynamicMount", lazyUnmount: "lazyMount" };
const ALL = ["dynamicMount", "dynamicSwitch", "dynamicUnmount", "switchMount", "switchChange", "switchUnmount", "portalMount", "portalUnmount", "lazyMount", "lazyUnmount"];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

const HELPERS = `
  window.task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  window.frame = () => new Promise((r) => requestAnimationFrame(() => task().then(r)));
  window.ready = (op) => op === "lazyMount" ? document.querySelectorAll("#main .l").length === 1000 && !document.querySelector(".loading") : true;
  window.run = async (op) => { const t0 = performance.now(); app[op](); while (!ready(op)) { await task(); respond(); } return performance.now() - t0; };
  window.prepare = async (op) => {
    app.dynamicUnmount(); app.switchUnmount(); app.portalUnmount(); app.lazyUnmount(); await frame();
    const p = ${JSON.stringify(pre)}[op];
    if (p) { await run(p); await frame(); }
  };
`;

const PROFILE = args.includes("--profile");
if (PROFILE) {
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 50 });
}
interface PNode { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }
let self = new Map<string, number>();

/** Prepares `op`, optionally collects garbage, and times it (profiled with `profile`). */
async function measure(op: string, profile = false): Promise<number> {
  await cdp.eval(`prepare(${JSON.stringify(op)})`);
  if (GC) await cdp.send("HeapProfiler.collectGarbage");
  if (profile) await cdp.send("Profiler.start");
  const t = await cdp.eval<number>(`run(${JSON.stringify(op)})`);
  if (profile) {
    const { profile: p } = await cdp.send("Profiler.stop");
    const nodes = new Map<number, PNode>((p.nodes as PNode[]).map((n) => [n.id, n]));
    const dt: number[] = p.timeDeltas;
    for (let i = 0; i < p.samples.length; i++) {
      const f = nodes.get(p.samples[i])!.callFrame;
      if (f.functionName === "(idle)" || f.functionName === "(program)") continue;
      const k = `${f.functionName || "(anonymous)"}${f.url ? ` :${f.lineNumber + 1}` : ""}`;
      self.set(k, (self.get(k) ?? 0) + (dt[i + 1] ?? 0) / 1000);
    }
  }
  return t;
}

for (const fw of ONLY) {
  for (const op of OPS) {
    const cold: number[] = [];
    const warm: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await cdp.navigate("about:blank");
      await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/?r=${i}`);
      await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
      await cdp.eval(HELPERS);
      await cdp.eval(`(async () => { for (const op of ${JSON.stringify(ALL)}) { await prepare(op); await run(op); } })()`);
      cold.push(await measure(op, PROFILE));
      const w: number[] = [];
      for (let k = 0; k < WARM; k++) w.push(await measure(op));
      warm.push(median(w));
    }
    if (PROFILE) {
      const total = [...self.values()].reduce((a, b) => a + b, 0);
      console.log(`${fw} ${op}, second runs, self time (ms per run):`);
      for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`  ${((v / total) * 100).toFixed(1).padStart(5)}%  ${(v / RUNS).toFixed(2).padStart(6)}  ${k}`);
      self = new Map();
    }
    console.log(`${fw.padEnd(6)} ${op.padEnd(14)} second run ${median(cold).toFixed(2)} ms · warm ${median(warm).toFixed(2)} ms${GC ? " (GC before each)" : ""}`);
  }
}
await browser.close();
server.stop();

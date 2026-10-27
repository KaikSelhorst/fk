// Experiment: For (identity) vs For with `by` vs Index on refetch-like updates.
// Usage: bun lists.ts [--runs 10] [--throttle 1]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "1"));

const outdir = join(import.meta.dir, "dist-lists");
const r = await Bun.build({
  entrypoints: [join(import.meta.dir, "experiments/lists.tsx")],
  outdir,
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [fk({ filter: /experiments\/.*\.tsx$/ })],
});
if (!r.success) throw new AggregateError(r.logs);
await Bun.write(join(outdir, "index.html"), (await Bun.file(join(import.meta.dir, "shared/page.html")).text()).replace("__NAME__", "lists").replace("./main.__EXT__", "./lists.js"));

const server = serveDir(outdir);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

const OPS = ["load", "refetch, unchanged", "refetch, 1 in 10 changed", "refetch, reversed"];
const MODES = ["identity", "by", "index"];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const results: Record<string, Record<string, number>> = {};

for (const mode of MODES) {
  results[mode] = {};
  for (const op of OPS) {
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const loaded = cdp.once("Page.loadEventFired");
      // a query string (not a #hash) so every run is a real page load
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/index.html?mode=${mode}&run=${i}` });
      await loaded;
      await cdp.eval(`window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }))`);
      // warm up, then put 1,000 rows on screen unless measuring the load itself
      await cdp.eval(`(async () => { for (let i = 0; i < 3; i++) { ops.load(); await frame(); ops.clear(); await frame(); } ${op === "load" ? "" : "ops.load(); await frame();"} })()`);
      const t = await cdp.eval<number>(`(async () => { const t0 = performance.now(); ops[${JSON.stringify(op)}](); let t1 = 0; await new Promise((r) => requestAnimationFrame(() => { t1 = performance.now(); r(); })); return t1 - t0; })()`);
      const ok = await cdp.eval<boolean>(`document.querySelectorAll("tbody tr").length === 1000`);
      if (!ok) throw new Error(`${mode}: wrong row count after "${op}"`);
      times.push(t);
    }
    results[mode][op] = median(times);
  }
}

console.log(`CPU ${THROTTLE}x · median of ${RUNS} · script time in ms (click → next frame)\n`);
console.log("".padEnd(28) + MODES.map((m) => m.padStart(12)).join(""));
for (const op of OPS) console.log(op.padEnd(28) + MODES.map((m) => results[m]![op]!.toFixed(1).padStart(12)).join(""));

await browser.close();
server.stop(true);
process.exit(0);

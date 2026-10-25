// CPU profile of fk inside the browser: where time is spent in each operation.
// Usage: bun prof.ts [--browser edge|chromium] [--iterations 15]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fkCompiler } from "./build";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ITER = Number(opt("iterations", "15"));
const FW = opt("framework", "fk");

// unminified build to keep function names
const outdir = join(import.meta.dir, "dist-prof", FW);
const ext = (await Bun.file(`frameworks/${FW}/main.tsx`).exists()) ? "tsx" : "ts";
const r = await Bun.build({
  entrypoints: [`frameworks/${FW}/main.${ext}`],
  outdir,
  target: "browser",
  minify: { whitespace: true, syntax: true, identifiers: false },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [fkCompiler],
});
if (!r.success) throw new AggregateError(r.logs);
await Bun.write(join(outdir, "index.html"), (await Bun.file("shared/page.html").text()).replace("__NAME__", FW).replace("__EXT__", "js"));

const OPS = [
  { name: "create 1,000 rows", before: "click('#clear')", run: "click('#run')" },
  { name: "replace 1,000 rows", before: "click('#run')", run: "click('#run')" },
  { name: "update every 10th row", before: "click('#run')", run: "click('#update')" },
  { name: "select row", before: "click('#run')", run: "click('tbody tr:nth-child(' + (2 + (window.__i = ((window.__i || 0) + 1) % 900)) + ') td:nth-child(2) a')" },
  { name: "clear 1,000 rows", before: "click('#run')", run: "click('#clear')" },
];

const server = serveDir(join(import.meta.dir, "dist-prof"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 25 });

const loaded = cdp.once("Page.loadEventFired");
await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${FW}/` });
await loaded;
await cdp.eval(`
  window.click = (s) => document.querySelector(s).click();
  window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
  (async () => { for (let i = 0; i < 5; i++) { click('#run'); await frame(); click('#clear'); await frame(); } })()
`);

interface Node { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; hitCount: number }

for (const op of OPS) {
  const self = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < ITER; i++) {
    await cdp.eval(`(async () => { ${op.before}; await frame(); })()`);
    await cdp.send("Profiler.start");
    // only the framework's synchronous work + microtasks (no layout/paint)
    await cdp.eval(`(async () => { ${op.run}; await Promise.resolve(); })()`);
    const { profile } = await cdp.send("Profiler.stop");
    const nodes: Node[] = profile.nodes;
    const dt: number[] = profile.timeDeltas;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (let s = 0; s < profile.samples.length; s++) {
      const n = byId.get(profile.samples[s])!;
      const f = n.callFrame;
      if (f.functionName === "(idle)" || f.functionName === "(program)") continue;
      const file = f.url.split("/").pop() || "";
      const key = f.url ? `${f.functionName || "(anonymous)"}  ${file}:${f.lineNumber + 1}` : f.functionName;
      const t = (dt[s + 1] ?? 0) / 1000;
      self.set(key, (self.get(key) ?? 0) + t);
      total += t;
    }
  }
  console.log(`\n## ${op.name} — ${(total / ITER).toFixed(2)} ms/iteration (self time)`);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14))
    console.log(`  ${((v / total) * 100).toFixed(1).padStart(5)}%  ${(v / ITER).toFixed(3).padStart(7)} ms  ${k}`);
}

await browser.close();
server.stop(true);
process.exit(0);

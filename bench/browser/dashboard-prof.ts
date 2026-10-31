// CPU profile of the dashboard's sustained updates: where the time of a tick
// goes, split into native browser work, the framework, the benchmark's own code
// and GC. Built unminified so functions keep their names and modules.
// With `--phase create`, profiles creating the grid instead (`--ticks` times,
// cleared in between, outside the profile).
// Usage: bun dashboard-prof.ts [--framework fk] [--ticks 200] [--throttle 1] [--phase tick|create]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const FW = opt("framework", "fk");
const TICKS = Number(opt("ticks", "200"));
const THROTTLE = Number(opt("throttle", "1"));
const PHASE = opt("phase", "tick");
const OUT = join(import.meta.dir, "dist-dashboard-prof", FW);

// Vue for comparison (the others need their own compilers: see dashboard.ts)
const vue: import("bun").BunPlugin = {
  name: "vue",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      return { contents: sfc.compileScript(descriptor, { id: "app", inlineTemplate: true }).content, loader: "js" };
    });
  },
};
const ext = (await Bun.file(join(import.meta.dir, "dashboard", FW, "main.tsx")).exists()) ? "tsx" : "ts";
const r = await Bun.build({
  entrypoints: [join(import.meta.dir, "dashboard", FW, `main.${ext}`)],
  outdir: OUT,
  target: "browser",
  minify: false,
  conditions: ["browser", "production"],
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "false",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
  plugins: [fk({ filter: /dashboard\/fk\/.*\.tsx$/ }), vue],
});
if (!r.success) throw new AggregateError(r.logs);
await Bun.write(join(OUT, "index.html"), (await Bun.file(join(import.meta.dir, "shared/page.html")).text()).replace("__NAME__", FW).replace("__EXT__", "js"));

const bundle = (await Bun.file(join(OUT, "main.js")).text()).split("\n");
const moduleAt: string[] = [];
let current = "?";
bundle.forEach((line, i) => {
  const m = /^\/\/ (\S+\.(?:tsx?|jsx?))$/.exec(line.trim());
  if (m) current = m[1]!;
  moduleAt[i] = current;
});
const category = (url: string, line: number, name: string) => {
  if (name === "(garbage collector)") return "gc";
  if (!url) return name.startsWith("(") ? "other" : "native";
  if (name.startsWith("_wire$") || name.startsWith("_tmpl$")) return "framework";
  return (moduleAt[line] ?? "?").includes("dashboard/") ? "benchmark" : "framework";
};

const server = serveDir(join(import.meta.dir, "dist-dashboard-prof"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 25 });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

const blank = cdp.once("Page.loadEventFired");
await cdp.send("Page.navigate", { url: "about:blank" });
await blank;
const loaded = cdp.once("Page.loadEventFired");
await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${FW}/` });
await loaded;
await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
await cdp.eval(`window.frame = () => new Promise((r) => requestAnimationFrame(() => r()))`);
interface PNode { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }
const self = new Map<string, number>();
const split: Record<string, number> = { native: 0, framework: 0, benchmark: 0, gc: 0, other: 0 };
let total = 0;
function collect(profile: { nodes: PNode[]; samples: number[]; timeDeltas: number[] }) {
  const nodes = new Map<number, PNode>(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  for (let s = 0; s < profile.samples.length; s++) {
    const f = nodes.get(profile.samples[s]!)!.callFrame;
    if (f.functionName === "(idle)" || f.functionName === "(program)") continue;
    const t = (dt[s + 1] ?? 0) / 1000;
    total += t;
    split[category(f.url, f.lineNumber, f.functionName)]! += t;
    const key = f.url ? `${f.functionName || "(anonymous)"}  [${(moduleAt[f.lineNumber] ?? "?").replace(/^.*\/(src|dashboard)\//, "$1/")}]` : f.functionName;
    self.set(key, (self.get(key) ?? 0) + t);
  }
}

if (PHASE === "create") {
  await cdp.eval(`(async () => { for (let i = 0; i < 3; i++) { await app.create(); await frame(); await app.clear(); await frame(); } })()`);
  for (let i = 0; i < TICKS; i++) {
    await cdp.send("Profiler.start");
    await cdp.eval(`(async () => { await app.create(); })()`);
    collect((await cdp.send("Profiler.stop")).profile);
    await cdp.eval(`(async () => { await frame(); await app.clear(); await frame(); })()`);
  }
} else {
  await cdp.eval(`(async () => { await app.create(); await frame(); app.prepare(${TICKS + 50}); for (let t = 0; t < 50; t++) { await app.tick(t); await frame(); } })()`);
  await cdp.send("Profiler.start");
  // only the ticks themselves (their synchronous work and microtasks), not the frames
  await cdp.eval(`(async () => { for (let t = 50; t < ${TICKS + 50}; t++) { await app.tick(t); await frame(); } })()`);
  collect((await cdp.send("Profiler.stop")).profile);
}
const pct = (v: number) => `${((v / total) * 100).toFixed(1).padStart(5)}%`;
const unit = PHASE === "create" ? "create" : "tick";
console.log(`${FW} · CPU ${THROTTLE}x · ${TICKS} ${unit}s · ${(total / TICKS).toFixed(3)} ms of CPU per ${unit}\n`);
console.log(`split: native ${pct(split.native!)} · framework ${pct(split.framework!)} · benchmark ${pct(split.benchmark!)} · gc ${pct(split.gc!)}\n`);
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 24)) console.log(`  ${pct(v)}  ${((v / TICKS) * 1000).toFixed(1).padStart(6)} µs/${unit}  ${k}`);

await browser.close();
server.stop(true);
process.exit(0);

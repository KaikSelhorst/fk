// Benchmark driver: a real browser controlled through the Chrome DevTools
// Protocol, using only Bun's WebSocket (no Playwright/Puppeteer).
//
// Methodology (inspired by js-framework-benchmark):
// - every measurement runs on a freshly loaded page, and each framework in
//   a browser of its own: one tab that loaded the earlier frameworks' pages
//   (180 loads by the third) kept their renderer process, and GCs landed in
//   the short operations (OPTIMIZATIONS.md 26.4)
// - warmup: 3 cycles of "create 1,000 / clear" before measuring
// - two metrics: "script" (JS + DOM until microtasks are drained, before
//   layout/paint) and "total" (until the next painted frame)
// - --throttle N makes the CPU N times slower
// - result = median of N runs
// - --report <file.json> reprints the report of a saved result
import { join } from "node:path";
import { FRAMEWORKS } from "./build";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";

const args = Bun.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]! : def;
};
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "1"));
const ONLY = opt("only", "").split(",").filter(Boolean);
const frameworks = FRAMEWORKS.filter((f) => !ONLY.length || ONLY.includes(f));

// ---------------------------------------------------------------- operations
const tr = (n: number) => `document.querySelector('tbody tr:nth-child(${n})')`;
interface Op { name: string; setup: string; run: string; check: string }
const OPS: Op[] = [
  { name: "create 1,000 rows", setup: "", run: "click('#run')", check: "rows() === 1000" },
  { name: "replace 1,000 rows", setup: "click('#run'); await frame();", run: "click('#run')", check: "rows() === 1000" },
  { name: "update every 10th row", setup: "click('#run'); await frame();", run: "click('#update')", check: `${tr(1)}.textContent.includes('!!!') && !${tr(2)}.textContent.includes('!!!')` },
  { name: "select row", setup: "click('#run'); await frame();", run: "click('tbody tr:nth-child(2) td:nth-child(2) a')", check: `${tr(2)}.className === 'danger' && document.querySelectorAll('tr.danger').length === 1` },
  { name: "swap 2 rows", setup: "click('#run'); await frame(); window.__a = " + tr(2) + ".textContent;", run: "click('#swaprows')", check: `${tr(999)}.textContent === window.__a` },
  { name: "remove row", setup: "click('#run'); await frame(); window.__a = " + tr(5) + ".textContent;", run: "click('tbody tr:nth-child(4) td:nth-child(3) a')", check: `rows() === 999 && ${tr(4)}.textContent === window.__a` },
  { name: "create 10,000 rows", setup: "", run: "click('#runlots')", check: "rows() === 10000" },
  { name: "append 1,000 to 1,000", setup: "click('#run'); await frame();", run: "click('#add')", check: "rows() === 2000" },
  { name: "clear 1,000 rows", setup: "click('#run'); await frame();", run: "click('#clear')", check: "rows() === 0" },
];

const HARNESS = `
  window.click = (s) => document.querySelector(s).click();
  window.rows = () => document.querySelectorAll('tbody tr').length;
  window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
  window.warmup = async () => { for (let i = 0; i < 3; i++) { click('#run'); await frame(); click('#clear'); await frame(); } };
`;

// ---------------------------------------------------------------- report
type Results = Record<string, { script: Record<string, number>; total: Record<string, number>; memory: number }>;
interface Saved { version: string; throttle: number; runs: number; results: Results; sizes: Record<string, { raw: number; gzip: number }> }

function printReport({ version, throttle, runs, results, sizes }: Saved) {
  const fws = Object.keys(results);
  const W = 18;
  const header = () => console.log("".padEnd(26) + fws.map((f) => f.padStart(W)).join(""));
  const row = (label: string, vals: number[], fmt: (v: number) => string) => {
    const best = Math.min(...vals);
    console.log(label.padEnd(26) + vals.map((v) => `${fmt(v)} (${(v / best).toFixed(2)})`.padStart(W)).join(""));
  };
  const geomean = (kind: "script" | "total") =>
    fws.map((f) => Math.exp(OPS.reduce((a, o) => a + Math.log(results[f]![kind][o.name]! / Math.min(...fws.map((g) => results[g]![kind][o.name]!))), 0) / OPS.length));

  console.log(`${version} · CPU ${throttle}x · ${runs} runs per test (median)`);
  for (const kind of ["script", "total"] as const) {
    console.log(kind === "script"
      ? "\nSCRIPT: framework time in ms (JS + DOM, no layout/paint). In parentheses: × the best."
      : "\nTOTAL: click → painted frame, in ms. In parentheses: × the best.");
    header();
    for (const op of OPS) row(op.name, fws.map((f) => results[f]![kind][op.name]!), (v) => v.toFixed(1));
    console.log("geometric mean".padEnd(26) + geomean(kind).map((g) => g.toFixed(2).padStart(W)).join(""));
  }
  console.log();
  header();
  row("memory (1,000 rows)", fws.map((f) => results[f]!.memory), (v) => `${v.toFixed(1)}MB`);
  row("bundle gzip", fws.map((f) => sizes[f]!.gzip / 1024), (v) => `${v.toFixed(1)}kB`);
}

const REPORT = opt("report", "");
if (REPORT) {
  printReport(await Bun.file(REPORT).json());
  process.exit(0);
}

// ---------------------------------------------------------------- main
const server = serveDir(join(import.meta.dir, "dist"));
const BROWSER = opt("browser", await defaultBrowser());
let browser = await openBrowser(BROWSER);
let cdp = browser.cdp;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

async function open(fw: string) {
  await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/`);
  await cdp.eval(HARNESS);
  await cdp.eval("frame()");
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const version = (await cdp.send("Browser.getVersion", {}, true)).product;
console.log(`${version} · CPU ${THROTTLE}x · ${RUNS} runs per test (median)\n`);

// script = click → start of the next frame (rAF runs before style/layout,
// and all React/Vue/Svelte microtasks have already run); total = after paint
const MEASURE = (run: string) => `(async () => {
  const t0 = performance.now(); let t1 = 0;
  ${run};
  await new Promise((r) => requestAnimationFrame(() => { t1 = performance.now(); const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
  return [t1 - t0, performance.now() - t0];
})()`;

const results: Results = {};
for (const fw of frameworks) {
  if (fw !== frameworks[0]) {
    await browser.close();
    browser = await openBrowser(BROWSER);
    cdp = browser.cdp;
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
  }
  results[fw] = { script: {}, total: {}, memory: 0 };
  for (const op of OPS) {
    const script: number[] = [];
    const total: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await open(fw);
      await cdp.eval("warmup()");
      await cdp.eval(`(async () => { ${op.setup} })()`);
      const [s, t] = await cdp.eval<[number, number]>(MEASURE(op.run));
      if (!(await cdp.eval<boolean>(`(() => ${op.check})()`))) throw new Error(`${fw}: wrong result in "${op.name}"`);
      script.push(s);
      total.push(t);
    }
    results[fw].script[op.name] = median(script);
    results[fw].total[op.name] = median(total);
    console.log(`  ${fw.padEnd(8)} ${op.name.padEnd(26)} script ${median(script).toFixed(1).padStart(7)} ms   total ${median(total).toFixed(1).padStart(7)} ms`);
  }
  await open(fw);
  await cdp.eval("click('#run'); frame()");
  await cdp.send("HeapProfiler.collectGarbage");
  results[fw].memory = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1024 / 1024;
  console.log();
}

const sizes = await Bun.file(join(import.meta.dir, "dist/sizes.json")).json();
const saved: Saved = { version, throttle: THROTTLE, runs: RUNS, results, sizes };
console.log();
printReport(saved);
await Bun.write(join(import.meta.dir, "results.json"), JSON.stringify(saved, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

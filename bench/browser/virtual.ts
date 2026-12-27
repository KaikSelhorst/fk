// A virtual list of 100,000 rows (600 px viewport, 30 px rows, overscan 5)
// in six versions:
//   fk-virtual      fk/virtual's VirtualList, as an app writes it
//   fk              fk with its own VirtualList (rows keyed by index, each placed on its own)
//   fk-pool         a fixed pool of rows: moving by one row changes one row
//   fk-index        the same with Index rows (kept while scrolling, their item changes)
//   fk + tanstack   fk with @tanstack/virtual-core (rows keyed by index)
//   solid + tanstack Solid with @tanstack/solid-virtual (the official adapter)
// Measures, on fresh pages: mounting the list (call → next frame), scrolling
// (600 steps of 17 px; each step sets scrollTop, fires the scroll event and
// forces layout, so it counts the DOM work), the JS heap the list adds (the
// data is created first, outside both measures), and
// each page's bundle. Checks that the right rows are on screen.
// Usage: bun virtual.ts [--runs 7] [--throttle 4]
import { join } from "node:path";
import type { BunPlugin } from "bun";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/build/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "7"));
const THROTTLE = Number(opt("throttle", "4"));
const N = 100_000;
const STEPS = 600;
const STEP = 17;

const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /experiments\/virtual\/solid-.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};

const PAGES = ["fk-virtual", "fk", "fk-pool", "fk-index", "fk-tanstack", "solid-tanstack"];
const outdir = join(import.meta.dir, "dist-virtual");
const page = await Bun.file(join(import.meta.dir, "shared/page.html")).text();
const sizes: Record<string, number> = {};
for (const name of PAGES) {
  const r = await Bun.build({
    entrypoints: [join(import.meta.dir, `experiments/virtual/${name}.tsx`)],
    outdir: join(outdir, name),
    target: "browser",
    minify: true,
    conditions: ["browser", "production"],
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [fk({ filter: /experiments\/virtual\/fk.*\.tsx$/ }), solid],
  });
  if (!r.success) throw new AggregateError(r.logs);
  const js = r.outputs.find((o) => o.kind === "entry-point")!;
  sizes[name] = Bun.gzipSync(new Uint8Array(await js.arrayBuffer())).length;
  await Bun.write(join(outdir, name, "index.html"), page.replace("__NAME__", name).replace("./main.__EXT__", `./${name}.js`));
}

const server = serveDir(outdir);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await cdp.send("HeapProfiler.enable");

const FRAME = `window.frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));`;
// the row whose label is `row k` exists and is inside the viewport
const CHECK = `(k) => {
  const s = document.getElementById("scroller").getBoundingClientRect();
  return [...document.querySelectorAll(".row")].some((r) => {
    const b = r.getBoundingClientRect();
    return r.textContent === "row " + k && b.bottom > s.top && b.top < s.bottom;
  });
}`;
/** JS heap in use after collecting garbage (twice: a first pass can leave work behind). */
async function usedHeap(): Promise<number> {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  return (await cdp.send("Runtime.getHeapUsage")).usedSize;
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const out: Record<string, { mount: number; step: number; heap: number; rows: number }> = {};

for (const name of PAGES) {
  const mount: number[] = [];
  const step: number[] = [];
  const heap: number[] = [];
  let rows = 0;
  for (let i = 0; i < RUNS; i++) {
    await cdp.navigate(`http://127.0.0.1:${server.port}/${name}/index.html?run=${i}`);
    await cdp.eval(FRAME);
    // the data exists before the list: neither its creation time nor its
    // memory are the list's
    await cdp.eval(`(async () => { ops.prepare(${N}); await frame(); })()`);
    const before = await usedHeap();
    mount.push(await cdp.eval<number>(`(async () => { const t0 = performance.now(); ops.mount(); await frame(); return performance.now() - t0; })()`));
    await cdp.eval(`frame()`);
    rows = await cdp.eval<number>(`[...document.querySelectorAll(".row")].filter((r) => r.parentElement.style.display !== "none").length`);
    if (!(await cdp.eval<boolean>(`(${CHECK})(0)`))) throw new Error(`${name}: row 0 not on screen after mounting`);
    heap.push((await usedHeap()) - before);
    const t = await cdp.eval<number>(`(() => {
      const s = document.getElementById("scroller");
      const t0 = performance.now();
      for (let k = 1; k <= ${STEPS}; k++) {
        s.scrollTop = k * ${STEP};
        s.dispatchEvent(new Event("scroll"));
        s.getBoundingClientRect(); document.querySelector(".row").getBoundingClientRect();
      }
      return performance.now() - t0;
    })()`);
    await cdp.eval(`frame()`);
    const last = Math.floor((STEPS * STEP) / 30);
    if (!(await cdp.eval<boolean>(`(${CHECK})(${last})`))) throw new Error(`${name}: row ${last} not on screen after scrolling`);
    step.push((t / STEPS) * 1000);
  }
  out[name] = { mount: median(mount), step: median(step), heap: median(heap), rows };
}

console.log(`Virtual list · ${N.toLocaleString("en")} rows · CPU ${THROTTLE}x · median of ${RUNS}\n`);
console.log("".padEnd(30) + PAGES.map((p) => p.padStart(16)).join(""));
const row = (label: string, f: (p: string) => string) => console.log(label.padEnd(30) + PAGES.map((p) => f(p).padStart(16)).join(""));
row("mount 100k (ms)", (p) => out[p]!.mount.toFixed(1));
row("scroll step (µs)", (p) => out[p]!.step.toFixed(0));
row("rows in the DOM", (p) => String(out[p]!.rows));
row("JS heap of the list (kB)", (p) => (out[p]!.heap / 1024).toFixed(0));
row("bundle gzip (kB)", (p) => (sizes[p]! / 1024).toFixed(2));

// for bench/collect.ts: fk/virtual against Solid with TanStack Virtual (the experiments stay here)
const pick = (p: string) => ({ ...out[p]!, bundle: sizes[p]! });
await Bun.write(
  join(import.meta.dir, "virtual.json"),
  JSON.stringify({ throttle: THROTTLE, runs: RUNS, results: { fk: pick("fk-virtual"), solid: pick("solid-tanstack") }, pages: out, sizes }, null, 2),
);

await browser.close();
server.stop(true);
process.exit(0);

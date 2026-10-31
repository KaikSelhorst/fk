// Async data benchmark: 1,000 cards, each loading its own item through the
// framework's async primitive inside one Suspense boundary (fk resource,
// Solid createResource, React use(), Vue async setup; Svelte has no stable
// equivalent and is left out; vanilla is the hand-written floor).
//
// The page's fake API answers when the harness calls respond(), so each
// measure covers the framework's work only, no network:
//   - mount: from mounting (fallback, requests) to the data in the DOM
//   - refetch: from a new data version (every card reloads, keeping its
//     content) to the new data in the DOM
// Each is timed up to the moment the harness sees the data (it checks after
// every task), not to the next frame, whose vsync phase would dominate.
//   - unmount
//   - JS heap retained per card, with the data shown
// Usage: bun async.ts [--runs 10] [--throttle 1] [--only fk,solid]
import type { BunPlugin } from "bun";
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "1"));
const ALL = ["vanilla", "fk", "solid", "vue", "react"];
const ONLY = opt("only", ALL.join(",")).split(",").filter(Boolean);
const DIR = join(import.meta.dir, "async");
const OUT = join(import.meta.dir, "dist-async");
const N = 1000;

// ------------------------------------------------------------------ build
const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /async\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};
const vue: BunPlugin = {
  name: "vue",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      return { contents: sfc.compileScript(descriptor, { id: path, inlineTemplate: true }).content, loader: "js" };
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
    plugins: [fk({ filter: /async\/fk\/.*\.tsx$/ }), solid, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw}`);
  const js = r.outputs.find((o) => o.kind === "entry-point")!;
  sizes[fw] = Bun.gzipSync(await js.arrayBuffer()).length;
  await Bun.write(join(OUT, fw, "index.html"), page.replace("__NAME__", `async ${fw}`));
}

// ------------------------------------------------------------------ measure
const server = serveDir(OUT);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await cdp.send("HeapProfiler.enable");

// settle(v): answers the requests made so far, yields a task, and repeats until
// every card shows data version v (the first and the last card are checked)
const HARNESS = `
  window.frameStart = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  window.task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  window.shows = (v) => {
    const n = document.querySelectorAll(".name");
    return n.length === ${N} && !document.querySelector(".loading") &&
      n[0].textContent === "item 0 v" + v && n[${N - 1}].textContent === "item ${N - 1} v" + v;
  };
  window.settle = async (v) => {
    const limit = performance.now() + 10000;
    while (performance.now() < limit) {
      await task();
      respond();
      if (shows(v)) return;
    }
    const n = document.querySelectorAll(".name"); throw new Error("the data never showed up: " + n.length + " cards, first " + (n[0] && n[0].textContent) + ", loading " + !!document.querySelector(".loading") + ", html " + document.getElementById("main").innerHTML.slice(0, 200));
  };
  window.cycle = async (op, v) => {
    const t0 = performance.now();
    op === "mount" ? app.mount() : op === "refetch" ? app.refetch() : app.unmount();
    if (op === "unmount") {
      const limit = performance.now() + 10000;
      do await task(); while (document.querySelector(".card") && performance.now() < limit);
      if (document.querySelector(".card")) throw new Error("still mounted");
    }
    else await settle(v);
    // the moment the data is in the DOM: waiting for the next frame would add
    // up to a frame of vsync phase, the same for everyone and larger than the work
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

interface Result { mount: number; refetch: number; unmount: number; bytesPerCard: number }
const results: Record<string, Result> = {};

for (const fw of ONLY) {
  const runs: Result[] = [];
  const once = async (i: number): Promise<Result> => {
    const blank = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: "about:blank" });
    await blank;
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${fw}/?run=${i}` });
    await loaded;
    await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
    await cdp.eval(HARNESS);
    await cdp.eval(`frameStart()`);
    // warm up (versions 0 and 1), then measure with version 2 and 3
    await cdp.eval(`(async () => { await cycle("mount", 0); await cycle("refetch", 1); await cycle("unmount"); await frameStart(); })()`);
    const empty = await heap();
    const mount = await cdp.eval<number>(`cycle("mount", 1)`);
    const full = await heap();
    const refetch = await cdp.eval<number>(`cycle("refetch", 2)`);
    const unmount = await cdp.eval<number>(`cycle("unmount")`);
    await cdp.eval(`(async () => { for (let i = 0; i < 3; i++) await frameStart(); })()`);
    // the heap with the cards against the heap after they are gone (the one
    // before mounting can still hold what a framework kept from the warm-up)
    const after = await heap();
    return { mount, refetch, unmount, bytesPerCard: (full - Math.min(empty, after)) / N };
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
  const pick = (k: keyof Result) => median(runs.map((r) => r[k]));
  results[fw] = { mount: pick("mount"), refetch: pick("refetch"), unmount: pick("unmount"), bytesPerCard: pick("bytesPerCard") };
  process.stdout.write(`  ${fw} done\n`);
}

console.log(`\nAsync data · ${N} cards, one request each, one Suspense · CPU ${THROTTLE}x · median of ${RUNS} runs\n`);
const W = 12;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(34) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
line("", (fw) => fw);
line("mount → data in the DOM (ms)", (fw) => results[fw]!.mount.toFixed(1));
line("refetch → new data in DOM (ms)", (fw) => results[fw]!.refetch.toFixed(1));
line("unmount (ms)", (fw) => results[fw]!.unmount.toFixed(1));
line("JS heap per card (bytes)", (fw) => results[fw]!.bytesPerCard.toFixed(0));
line("bundle gzip (kB)", (fw) => (sizes[fw]! / 1024).toFixed(2));
await Bun.write(join(import.meta.dir, "async.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, results, sizes }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

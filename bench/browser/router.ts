// Router benchmark: fk/router against @solidjs/router, vue-router and
// react-router (Svelte has no router outside SvelteKit), and hand-written
// History API code. See router/shared.ts for the app each one builds.
//   - page change: 100 navigations between two pages of 50 items
//     (programmatic: each router's navigate/push)
//   - parameter change: 100 navigations /users/1 → /users/2 → … (the same
//     route, only its parameter changes)
//   - link click: 100 clicks on the nav links (each router's link handling)
//   - bundle size
// Each navigation is timed until the harness sees the new page in the DOM
// (it checks after every task), then it waits for a frame.
// Usage: bun router.ts [--runs 10] [--throttle 1] [--only fk,solid]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import type { BunPlugin } from "bun";
import { vue } from "./build";
import { fk } from "../../src/build/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "1"));
const ALL = ["vanilla", "fk", "solid", "vue", "react"];
const ONLY = opt("only", ALL.join(",")).split(",").filter(Boolean);
const DIR = join(import.meta.dir, "router");
const OUT = join(import.meta.dir, "dist-router");
const STEPS = 100;

// ------------------------------------------------------------------ build
const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /router\/solid\/.*\.tsx$/ }, async ({ path }) => {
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
    plugins: [fk({ filter: /router\/fk\/.*\.tsx$/ }), solid, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw}`);
  const js = r.outputs.find((o) => o.kind === "entry-point")!;
  sizes[fw] = Bun.gzipSync(await js.arrayBuffer()).length;
  await Bun.write(join(OUT, fw, "index.html"), page.replace("__NAME__", `router ${fw}`));
}

// ------------------------------------------------------------------ measure
const server = serveDir(OUT);
// the browser ignores pushState past ~200 calls in 10 s (IPC flooding
// protection): a run makes 600
const browser = await openBrowser(opt("browser", await defaultBrowser()), ["--disable-ipc-flooding-protection"]);
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

const OPS = ["pageChange", "paramChange", "linkClick"] as const;
type Op = (typeof OPS)[number];

const HARNESS = `
  window.frameStart = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  window.task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  const one = (s) => document.querySelectorAll("#main " + s).length === 1;
  const none = (s) => document.querySelector("#main " + s) === null;
  // whether the page for path p shows
  window.shows = (p) =>
    p === "/" ? one(".home") && none(".about") && document.querySelectorAll("#main .home li").length === ${50}
    : p === "/about" ? one(".about") && none(".home") && document.querySelectorAll("#main .about li").length === ${50}
    : one(".users") && one(".user") && document.querySelector("#main .user").textContent === p.slice(7);
  // one navigation: start it, wait until it shows
  window.step = async (start, p) => {
    const t0 = performance.now();
    start();
    const limit = t0 + 10000;
    while (!shows(p)) {
      if (performance.now() > limit) throw new Error("navigation to " + p + " never finished: " + document.getElementById("main").innerHTML.slice(0, 300));
      await task();
    }
    return performance.now() - t0;
  };
  const click = (id) => () => document.getElementById(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  window.run = async (op) => {
    const plan = [];
    if (op === "pageChange") for (let i = 0; i < ${STEPS}; i++) plan.push(i % 2 ? ["/", () => app.go("/")] : ["/about", () => app.go("/about")]);
    if (op === "paramChange") for (let i = 1; i <= ${STEPS}; i++) plan.push(["/users/" + i, () => app.go("/users/" + i)]);
    if (op === "linkClick") for (let i = 0; i < ${STEPS}; i++) plan.push(i % 2 ? ["/", click("l-home")] : ["/about", click("l-about")]);
    // from a known page
    const first = op === "paramChange" ? "/users/0" : "/";
    await step(() => app.go(first), first);
    await frameStart();
    let total = 0;
    for (const [p, start] of plan) {
      total += await step(start, p);
      await frameStart();
    }
    return total;
  };
`;

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const results: Record<string, Partial<Record<Op, number>>> = {};

for (const fw of ONLY) {
  const runs: Partial<Record<Op, number>>[] = [];
  for (let i = 0; i < RUNS; i++) {
    await cdp.navigate("about:blank");
    await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/`);
    await cdp.eval(`new Promise((r) => { const wait = () => (window.app ? r() : setTimeout(wait, 5)); wait(); })`);
    await cdp.eval(HARNESS);
    // warm up
    for (const op of OPS) await cdp.eval(`run(${JSON.stringify(op)})`);
    const r: Partial<Record<Op, number>> = {};
    for (const op of OPS) r[op] = await cdp.eval<number>(`run(${JSON.stringify(op)})`);
    runs.push(r);
  }
  results[fw] = {};
  for (const op of OPS) results[fw]![op] = median(runs.map((r) => r[op]!));
  process.stdout.write(`  ${fw} done\n`);
}

console.log(`\nRouter · ${STEPS} navigations per row · CPU ${THROTTLE}x · median of ${RUNS} runs · ms\n`);
const W = 10;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(28) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
line("", (fw) => fw);
line("page change", (fw) => results[fw]!.pageChange!.toFixed(1));
line("parameter change", (fw) => results[fw]!.paramChange!.toFixed(1));
line("link click", (fw) => results[fw]!.linkClick!.toFixed(1));
line("bundle gzip (kB)", (fw) => (sizes[fw]! / 1024).toFixed(2));
await Bun.write(join(import.meta.dir, "router.json"), JSON.stringify({ throttle: THROTTLE, runs: RUNS, results, sizes }, null, 2));

await browser.close();
server.stop(true);
process.exit(0);

// Hydration benchmark: the page of ssr.ts (a header and N rows of a Row
// component), rendered on the server by each framework, then hydrated in the
// browser by the same framework: fk (hydrate), Solid (hydrate, compiled
// hydratable), React (hydrateRoot), Vue (createSSRApp().mount) and Svelte 5
// (hydrate).
//   - hydration (ms): from the call to the moment the framework is done
//     (its microtasks; React: when it commits), on a new page each run (the
//     first hydration of a page is the one that counts)
//   - the client bundle (gzip)
// Each run checks that the server's rows are still the nodes in the page.
// Usage: bun hydrate.ts [--rows 1000] [--runs 10] [--throttle 4] [--only fk,solid]
import type { BunPlugin } from "bun";
import { join } from "node:path";
import { fk } from "../../src/build/plugin";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { buildLabels } from "./shared/data";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ROWS = Number(opt("rows", "1000"));
const RUNS = Number(opt("runs", "10"));
const THROTTLE = Number(opt("throttle", "4"));
const ONLY = opt("only", "fk,solid,react,vue,svelte").split(",");
const OUT = join(import.meta.dir, "dist-hydrate");

const solid = (generate: "ssr" | "dom"): BunPlugin => ({
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /ssr\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", { generate, hydratable: true }], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
});
const svelte = (generate: "server" | "client"): BunPlugin => ({
  name: "svelte",
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { compile } = await import("svelte/compiler");
      const out = compile(await Bun.file(path).text(), { filename: path, generate, dev: false });
      return { contents: out.js.code, loader: "js" };
    });
  },
});
const vue = (ssr: boolean): BunPlugin => ({
  name: "vue",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      const script = sfc.compileScript(descriptor, { id: path, inlineTemplate: true, templateOptions: { ssr }, isProd: true });
      return { contents: script.content, loader: "ts" };
    });
  },
});
const define = { "process.env.NODE_ENV": '"production"', __VUE_OPTIONS_API__: "false", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" };
const file = (fw: string, name: string) => join(import.meta.dir, "ssr", fw, `${name}.${fw === "vue" || fw === "svelte" ? "ts" : "tsx"}`);

const sizes: Record<string, number> = {};
// once: the generator is seeded, and every client makes the first rows it gives
const props = { title: "rows", rows: buildLabels(ROWS), selected: 5 };
for (const fw of ONLY) {
  // the server's markup
  const server = await Bun.build({
    entrypoints: [file(fw, "app")],
    outdir: join(OUT, "server", fw),
    target: "bun",
    define,
    plugins: fw === "fk" ? [fk({ ssr: true })] : [solid("ssr"), svelte("server"), vue(true)],
  });
  if (!server.success) throw new AggregateError(server.logs, `failed to build ${fw} (server)`);
  const { render, head } = await import(server.outputs.find((o) => o.kind === "entry-point")!.path);
  const html = await render(props);
  // the browser's bundle
  const client = await Bun.build({
    entrypoints: [file(fw, "client")],
    outdir: join(OUT, fw),
    target: "browser",
    minify: true,
    conditions: ["browser", "production"],
    define,
    plugins: fw === "fk" ? [fk()] : [solid("dom"), svelte("client"), vue(false)],
  });
  if (!client.success) throw new AggregateError(client.logs, `failed to build ${fw} (client)`);
  const js = client.outputs.find((o) => o.kind === "entry-point")!;
  sizes[fw] = Bun.gzipSync(await js.arrayBuffer()).length;
  await Bun.write(join(OUT, fw, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><title>hydrate ${fw}</title>${head?.() ?? ""}</head><body><div id="main">${html}</div><script type="module" src="client.js"></script></body></html>`);
}

const server = serveDir(OUT);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const results: Record<string, number> = {};
for (const fw of ONLY) {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    await cdp.navigate("about:blank");
    await cdp.navigate(`http://127.0.0.1:${server.port}/${fw}/?rows=${ROWS}&run=${i}`);
    await cdp.eval(`new Promise((r) => { const wait = () => (window.go ? r() : setTimeout(wait, 5)); wait(); })`);
    const r = await cdp.eval<{ ms: number; kept: boolean; rows: number }>(`(async () => {
      const before = document.querySelectorAll("#main tr");
      const ms = await go();
      const after = document.querySelectorAll("#main tr");
      // the server's rows are the page's rows: taken over, not created again
      return { ms, kept: after.length === before.length && after[0] === before[0] && after[after.length - 1] === before[before.length - 1], rows: after.length };
    })()`);
    if (!r.kept || r.rows !== ROWS) throw new Error(`${fw}: hydration did not keep the server's rows (${r.rows} rows)`);
    times.push(r.ms);
  }
  results[fw] = median(times);
  process.stdout.write(`  ${fw} done\n`);
}
await browser.close();
server.stop();

const best = Math.min(...Object.values(results));
console.log(`\nHydration · ${ROWS} rows · CPU ${THROTTLE}x · median of ${RUNS} page loads\n`);
const W = 13;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(24) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
line("", (fw) => fw);
line("hydration (ms)", (fw) => `${results[fw]!.toFixed(1)} (${(results[fw]! / best).toFixed(2)})`);
line("client bundle gzip (kB)", (fw) => (sizes[fw]! / 1024).toFixed(1));
await Bun.write(join(import.meta.dir, "hydrate.json"), JSON.stringify({ rows: ROWS, runs: RUNS, throttle: THROTTLE, results, sizes }, null, 2));

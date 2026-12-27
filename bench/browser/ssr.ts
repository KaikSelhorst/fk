// Server rendering benchmark: the same page (ssr/shared.ts: a header and a
// table of N rows, a Row component each) rendered to a string by fk
// (fk/server), Solid (solid-js/web, hydratable), React (react-dom/server),
// Vue (vue/server-renderer) and Svelte 5 (svelte/server), each compiled by its
// own SSR compiler, all in this Bun process.
//   - ms per render (median of --runs batches, after a warm-up)
//   - the markup's size (hydration markers included), raw and gzip
// Every framework's page is checked against fk's: the same text in the same
// elements, once the markup of each (comments, hydration attributes) is
// stripped.
//   - ms to stream the whole page through each one's streaming API (read to
//     its end: the cost of streaming itself; Svelte 5 has none)
// Usage: bun ssr.ts [--rows 1000] [--runs 10] [--only fk,solid]
import type { BunPlugin } from "bun";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../../src/build/plugin";
import { buildLabels } from "./shared/data";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ROWS = Number(opt("rows", "1000"));
const RUNS = Number(opt("runs", "10"));
const ALL = ["fk", "solid", "react", "vue", "svelte"];
const ONLY = opt("only", ALL.join(",")).split(",");

const solid: BunPlugin = {
  name: "solid-ssr",
  setup(b) {
    b.onLoad({ filter: /ssr\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", { generate: "ssr", hydratable: true }], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};
const svelte: BunPlugin = {
  name: "svelte-ssr",
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { compile } = await import("svelte/compiler");
      const out = compile(await Bun.file(path).text(), { filename: path, generate: "server", dev: false });
      return { contents: out.js.code, loader: "js" };
    });
  },
};
const vue: BunPlugin = {
  name: "vue-ssr",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      const script = sfc.compileScript(descriptor, { id: path, inlineTemplate: true, templateOptions: { ssr: true }, isProd: true });
      return { contents: script.content, loader: "ts" };
    });
  },
};

const entry = (fw: string) => join(import.meta.dir, "ssr", fw, fw === "vue" || fw === "svelte" ? "app.ts" : "app.tsx");
const out = mkdtempSync(join(tmpdir(), "fk-ssr-bench-"));
const renderers: Record<string, (p: any) => string | Promise<string>> = {};
/** the page through each framework's streaming API, read to its end (Svelte 5 has none) */
const streams: Record<string, ((p: any) => ReadableStream | Promise<ReadableStream>) | undefined> = {};
for (const fw of ONLY) {
  const r = await Bun.build({
    entrypoints: [entry(fw)],
    outdir: join(out, fw),
    target: "bun",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"', __VUE_OPTIONS_API__: "false", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" },
    plugins: fw === "fk" ? [fk({ ssr: true })] : [solid, svelte, vue],
  });
  if (!r.success) throw new AggregateError(r.logs, `failed to build ${fw}`);
  const mod = await import(r.outputs.find((o) => o.kind === "entry-point")!.path);
  renderers[fw] = mod.render;
  streams[fw] = mod.stream;
}

const props = { title: "rows", rows: buildLabels(ROWS), selected: 5 };
// the page's text in its elements, without what each framework adds for hydration
const shape = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s(data-hk|data-v-[\w-]+)(="[^"]*")?/g, "")
    .replace(/\sclass=""/g, "")
    .replace(/>\s+</g, "><")
    .replace(/<script[\s\S]*?<\/script>/g, "");
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

const results: Record<string, { ms: number; stream: number | null; raw: number; gzip: number }> = {};
/** ms per call of `run`, timed in batches after a warm-up (median of RUNS) */
async function time(run: () => Promise<unknown>): Promise<number> {
  const batch = Math.max(1, Math.round(20000 / ROWS));
  for (let i = 0; i < batch * 3; i++) await run();
  const times: number[] = [];
  for (let n = 0; n < RUNS; n++) {
    Bun.gc(true);
    const t0 = performance.now();
    for (let i = 0; i < batch; i++) await run();
    times.push((performance.now() - t0) / batch);
  }
  return median(times);
}
let reference: string | null = null;
for (const fw of ONLY) {
  const render = renderers[fw]!;
  const html = await render(props);
  const s = shape(html);
  if (reference === null) reference = s;
  else if (s !== reference) {
    let i = 0;
    while (s[i] === reference[i]) i++;
    console.warn(`  ${fw}: a different page than ${ONLY[0]} at ${i}: …${s.slice(i - 40, i + 60)}… vs …${reference.slice(i - 40, i + 60)}…`);
  }
  const ms = await time(async () => render(props));
  const stream = streams[fw];
  let streamed: number | null = null;
  if (stream !== undefined) {
    const text = await new Response(await stream(props)).text();
    if (shape(text) !== s) console.warn(`  ${fw}: its stream is not the page it renders`);
    streamed = await time(async () => new Response(await stream(props)).text());
  }
  results[fw] = { ms, stream: streamed, raw: html.length, gzip: Bun.gzipSync(html).length };
  process.stdout.write(`  ${fw} done\n`);
}

const best = Math.min(...Object.values(results).map((r) => r.ms));
console.log(`\nServer rendering · ${ROWS} rows · Bun ${Bun.version} · median of ${RUNS} batches\n`);
const W = 12;
const line = (label: string, f: (fw: string) => string) => console.log(label.padEnd(26) + ONLY.map((fw) => f(fw).padStart(W)).join(""));
line("", (fw) => fw);
line("ms per render", (fw) => `${results[fw]!.ms.toFixed(2)} (${(results[fw]!.ms / best).toFixed(2)})`);
line("renders per second", (fw) => (1000 / results[fw]!.ms).toFixed(0));
const bestStream = Math.min(...Object.values(results).flatMap((r) => (r.stream === null ? [] : [r.stream])));
line("ms streamed (whole page)", (fw) => (results[fw]!.stream === null ? "—" : `${results[fw]!.stream!.toFixed(2)} (${(results[fw]!.stream! / bestStream).toFixed(2)})`));
line("markup (kB)", (fw) => (results[fw]!.raw / 1024).toFixed(1));
line("markup gzip (kB)", (fw) => (results[fw]!.gzip / 1024).toFixed(1));
await Bun.write(join(import.meta.dir, "ssr.json"), JSON.stringify({ rows: ROWS, runs: RUNS, results }, null, 2));

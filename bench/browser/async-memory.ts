// Memory breakdown per card of the async benchmark (async.ts): heap snapshots
// with no cards and with 1,000 cards showing their data, per object type, and
// the closures grouped by what they capture (the names of their context's
// variables), which tells where each closure comes from.
// Usage: bun async-memory.ts [--framework fk]
import type { BunPlugin } from "bun";
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fk } from "../../src/plugin";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const FW = opt("framework", "fk");
const N = 1000;

// ------------------------------------------------------------------ build
// identifiers are kept, so closures' contexts show variable names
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
const root = join(import.meta.dir, "dist-async-memory");
const ext = (await Bun.file(join(import.meta.dir, `async/${FW}/main.tsx`)).exists()) ? "tsx" : "ts";
const r = await Bun.build({
  entrypoints: [join(import.meta.dir, `async/${FW}/main.${ext}`)],
  outdir: join(root, FW),
  target: "browser",
  minify: { whitespace: true, syntax: true, identifiers: false },
  conditions: ["browser", "production"],
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "false",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
  plugins: [fk({ filter: /async\/fk\/.*\.tsx$/ }), solid, vue],
});
if (!r.success) throw new AggregateError(r.logs);
const page = await Bun.file(join(import.meta.dir, "shared/page.html")).text();
await Bun.write(join(root, FW, "index.html"), page.replace("__NAME__", FW).replace("__EXT__", "js"));

// ------------------------------------------------------------------ measure
const server = serveDir(root);
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("HeapProfiler.enable");
const loaded = cdp.once("Page.loadEventFired");
await cdp.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${FW}/` });
await loaded;
await cdp.eval(`new Promise((r) => { const w = () => (window.app ? r() : setTimeout(w, 5)); w(); })`);
await cdp.eval(`
  window.task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  window.settle = async () => {
    const limit = performance.now() + 10000;
    while (performance.now() < limit) {
      await task();
      respond();
      const n = document.querySelectorAll(".name");
      if (n.length === ${N} && n[0].textContent) return;
    }
    throw new Error("the data never showed up");
  };
  window.gone = async () => { const limit = performance.now() + 10000; do await task(); while (document.querySelector(".card") && performance.now() < limit); };
`);

interface Snapshot {
  types: Map<string, { count: number; size: number }>;
  closures: Map<string, number>;
}

async function snapshot(): Promise<Snapshot> {
  await cdp.send("HeapProfiler.collectGarbage");
  let json = "";
  cdp.on("HeapProfiler.addHeapSnapshotChunk", (p) => (json += p.chunk));
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.on("HeapProfiler.addHeapSnapshotChunk", null);
  const snap = JSON.parse(json);
  const nf: string[] = snap.snapshot.meta.node_fields;
  const ef: string[] = snap.snapshot.meta.edge_fields;
  const ntypes: string[] = snap.snapshot.meta.node_types[0];
  const etypes: string[] = snap.snapshot.meta.edge_types[0];
  const NF = nf.length;
  const EF = ef.length;
  const [iT, iN, iS, iE] = ["type", "name", "self_size", "edge_count"].map((f) => nf.indexOf(f)) as [number, number, number, number];
  const [eT, eN, eTo] = ["type", "name_or_index", "to_node"].map((f) => ef.indexOf(f)) as [number, number, number];
  const nodes: number[] = snap.nodes;
  const edges: number[] = snap.edges;
  const str: string[] = snap.strings;
  const firstEdge: number[] = [];
  for (let i = 0, e = 0; i < nodes.length; i += NF) {
    firstEdge.push(e);
    e += nodes[i + iE]! * EF;
  }
  /** [edge type, edge name, target node index] of node `n` (an index into `nodes`) */
  const edgesOf = (n: number) => {
    const out: [string, string, number][] = [];
    const e0 = firstEdge[n / NF]!;
    for (let k = 0; k < nodes[n + iE]!; k++) {
      const e = e0 + k * EF;
      const t = etypes[edges[e + eT]!]!;
      out.push([t, t === "element" || t === "hidden" ? String(edges[e + eN]) : str[edges[e + eN]!]!, edges[e + eTo]!]);
    }
    return out;
  };
  const types: Snapshot["types"] = new Map();
  const closures: Snapshot["closures"] = new Map();
  for (let i = 0; i < nodes.length; i += NF) {
    const type = ntypes[nodes[i + iT]!]!;
    if (type === "synthetic" || type === "code" || type === "hidden") continue;
    let name: string = str[nodes[i + iN]!]!;
    if (type === "string" || type === "concatenated string" || type === "sliced string") name = "(string)";
    else if (type === "number") name = "(number)";
    const key = `${type.padEnd(8)} ${name.slice(0, 60)}`;
    const b = types.get(key) ?? { count: 0, size: 0 };
    b.count++;
    b.size += nodes[i + iS]!;
    types.set(key, b);
    if (type === "closure") {
      const ctx = edgesOf(i).find(([, n]) => n === "context");
      const vars = ctx ? edgesOf(ctx[2]).filter(([t]) => t === "context").map(([, n]) => n).join(", ") : "";
      const k = `${name || "(anonymous)"} [${vars}]`;
      closures.set(k, (closures.get(k) ?? 0) + 1);
    }
  }
  return { types, closures };
}

await cdp.eval(`(async () => { app.mount(); await settle(); app.unmount(); await gone(); })()`); // warm up
const empty = await snapshot();
await cdp.eval(`(async () => { app.mount(); await settle(); })()`);
const full = await snapshot();

const diff = [...full.types]
  .map(([k, v]) => {
    const e = empty.types.get(k) ?? { count: 0, size: 0 };
    return { k, count: (v.count - e.count) / N, size: (v.size - e.size) / N };
  })
  .filter((d) => d.count >= 0.5 || d.size >= 8)
  .sort((a, b) => b.size - a.size);
const js = diff.filter((d) => !d.k.startsWith("native"));
const sum = (xs: typeof diff) => xs.reduce((a, d) => a + d.size, 0);
console.log(`${FW}, ${N} cards, bytes retained per card:`);
console.log(`  JS heap   ${sum(js).toFixed(0).padStart(6)}   (framework objects, closures, arrays, strings)`);
console.log(`  native    ${sum(diff.filter((d) => d.k.startsWith("native"))).toFixed(0).padStart(6)}   (DOM + layout)\n`);
console.log("  bytes/card  objs/card  type     name");
for (const d of js.slice(0, 20)) console.log(`  ${d.size.toFixed(0).padStart(10)}  ${d.count.toFixed(1).padStart(9)}  ${d.k}`);
const perCard = [...full.closures]
  .map(([k, n]) => [k, (n - (empty.closures.get(k) ?? 0)) / N] as const)
  .filter(([, n]) => n >= 0.5)
  .sort((a, b) => b[1] - a[1]);
console.log("\n  closures per card, by what they capture:");
for (const [k, n] of perCard) console.log(`  ${n.toFixed(1).padStart(10)}  ${k.slice(0, 100)}`);

await browser.close();
server.stop(true);
process.exit(0);

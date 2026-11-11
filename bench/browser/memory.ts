// Memory breakdown per row: takes browser heap snapshots with 0 and with N rows
// and reports, per object type, how much each rendered row retains.
// Usage: bun memory.ts [--framework fk] [--rows 1000] [--browser edge|chromium]
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "./cdp";
import { fkCompiler, solid, svelte, vue } from "./build";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const FW = opt("framework", "fk");
const ROWS = Number(opt("rows", "1000"));

// unminified build so closures keep their names
const outdir = join(import.meta.dir, "dist-prof", FW);
const ext = (await Bun.file(join(import.meta.dir, `frameworks/${FW}/main.tsx`)).exists()) ? "tsx" : "ts";
const r = await Bun.build({
  entrypoints: [join(import.meta.dir, `frameworks/${FW}/main.${ext}`)],
  outdir,
  target: "browser",
  minify: { whitespace: true, syntax: true, identifiers: false },
  conditions: ["browser", "production"],
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "false",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
  plugins: [fkCompiler, solid, svelte, vue],
});
if (!r.success) throw new AggregateError(r.logs);
const page = await Bun.file(join(import.meta.dir, "shared/page.html")).text();
await Bun.write(join(outdir, "index.html"), page.replace("__NAME__", FW).replace("__EXT__", "js"));

const server = serveDir(join(import.meta.dir, "dist-prof"));
const browser = await openBrowser(opt("browser", await defaultBrowser()));
const { cdp } = browser;
await cdp.send("HeapProfiler.enable");

await cdp.navigate(`http://127.0.0.1:${server.port}/${FW}/`);
await cdp.eval(`
  window.click = (s) => document.querySelector(s).click();
  window.frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
`);

type Bucket = Map<string, { count: number; size: number }>;

async function snapshot(): Promise<Bucket> {
  await cdp.send("HeapProfiler.collectGarbage");
  let json = "";
  cdp.on("HeapProfiler.addHeapSnapshotChunk", (p) => (json += p.chunk));
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.on("HeapProfiler.addHeapSnapshotChunk", null);
  const snap = JSON.parse(json);
  const fields: string[] = snap.snapshot.meta.node_fields;
  const types: string[] = snap.snapshot.meta.node_types[0];
  const F = fields.length;
  const iType = fields.indexOf("type");
  const iName = fields.indexOf("name");
  const iSize = fields.indexOf("self_size");
  const out: Bucket = new Map();
  const nodes: number[] = snap.nodes;
  for (let i = 0; i < nodes.length; i += F) {
    const type = types[nodes[i + iType]!]!;
    if (type === "synthetic" || type === "code" || type === "hidden") continue;
    let name: string = snap.strings[nodes[i + iName]!];
    if (type === "string" || type === "concatenated string" || type === "sliced string") name = "(string)";
    else if (type === "number") name = "(number)";
    const key = `${type.padEnd(8)} ${name.slice(0, 60)}`;
    const b = out.get(key) ?? { count: 0, size: 0 };
    b.count++;
    b.size += nodes[i + iSize]!;
    out.set(key, b);
  }
  return out;
}

await cdp.eval(`click('#run'); frame().then(() => { click('#clear'); return frame(); })`); // warm up
const empty = await snapshot();
await cdp.eval(`(async () => { ${ROWS === 1000 ? "click('#run')" : "click('#runlots')"}; await frame(); })()`);
const full = await snapshot();

const diff = [...full]
  .map(([k, v]) => {
    const e = empty.get(k) ?? { count: 0, size: 0 };
    return { k, count: (v.count - e.count) / ROWS, size: (v.size - e.size) / ROWS };
  })
  .filter((d) => d.count >= 0.5 || d.size >= 8)
  .sort((a, b) => b.size - a.size);

const js = diff.filter((d) => !d.k.startsWith("native"));
const sum = (xs: typeof diff) => xs.reduce((a, d) => a + d.size, 0);
console.log(`${FW}, ${ROWS} rows, bytes retained per row:`);
console.log(`  JS heap   ${sum(js).toFixed(0).padStart(6)}   (framework objects, closures, arrays, strings)`);
console.log(`  native    ${sum(diff.filter((d) => d.k.startsWith("native"))).toFixed(0).padStart(6)}   (DOM + layout, mostly the same for every framework)\n`);
console.log("  bytes/row  objs/row  type     name");
for (const d of js.slice(0, 25))
  console.log(`  ${d.size.toFixed(0).padStart(9)}  ${d.count.toFixed(1).padStart(8)}  ${d.k}`);

// for bench/all.sh: memory-<framework>.json
await Bun.write(
  join(import.meta.dir, `memory-${FW}.json`),
  JSON.stringify({ rows: ROWS, js: sum(js), native: sum(diff.filter((d) => d.k.startsWith("native"))) }, null, 2),
);

await browser.close();
server.stop(true);
process.exit(0);

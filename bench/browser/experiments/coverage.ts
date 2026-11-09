// What of fk the benchmark app carries and never runs: the app built
// unminified, every operation of the benchmark clicked (create, update,
// select, swap, remove, append, clear, create 10,000), and V8's function
// coverage read back. Each fk function that never ran is listed with its
// minified size (the size bundle.ts reports would shrink by about that).
// Usage: bun experiments/coverage.ts
import { join } from "node:path";
import { defaultBrowser, openBrowser, serveDir } from "../cdp";
import { fkCompiler } from "../build";

const HERE = join(import.meta.dir, "..");
const OUT = join(HERE, "dist-coverage");
const r = await Bun.build({
  entrypoints: [join(HERE, "frameworks/fk/main.tsx")],
  outdir: OUT,
  target: "browser",
  minify: false,
  conditions: ["browser", "production"],
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [fkCompiler],
});
if (!r.success) throw new AggregateError(r.logs);
await Bun.write(join(OUT, "index.html"), (await Bun.file(join(HERE, "shared/page.html")).text()).replace("__NAME__", "fk").replace("__EXT__", "js"));
const source = await Bun.file(join(OUT, "main.js")).text();

const server = serveDir(OUT);
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
await cdp.send("Profiler.enable");
await cdp.send("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
await cdp.navigate(`http://127.0.0.1:${server.port}/`);
await cdp.eval(`new Promise((r) => { const wait = () => (document.getElementById("run") ? r() : setTimeout(wait, 5)); wait(); })`);
await cdp.eval(`(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  const click = async (el) => { el.click(); await frame(); };
  const $ = (s) => document.querySelector(s);
  for (const id of ["run", "update", "swaprows"]) await click($("#" + id));
  await click($("tbody tr:nth-child(3) td:nth-child(2) a"));
  await click($("tbody tr:nth-child(4) td:nth-child(3) a"));
  for (const id of ["add", "clear", "runlots", "run", "clear"]) await click($("#" + id));
})()`);
const { result } = await cdp.send("Profiler.takePreciseCoverage");
await browser.close();
server.stop();

// the functions of the bundle that never ran (count 0), by the module comment Bun writes before each file
const script = (result as any[]).find((s) => s.url.endsWith("/main.js"))!;
const moduleAt = (offset: number) => {
  const before = source.slice(0, offset);
  const m = [...before.matchAll(/^\/\/ (\S+\.tsx?)$/gm)].pop();
  return m ? m[1]!.replace(/^.*\/(src|frameworks|shared)\//, "$1/") : "?";
};
const unused: { name: string; module: string; text: string }[] = [];
for (const f of script.functions as any[]) {
  const range = f.ranges[0];
  if (range.count !== 0 || !f.functionName) continue;
  const text = source.slice(range.startOffset, range.endOffset);
  unused.push({ name: f.functionName, module: moduleAt(range.startOffset), text });
}
// minified size of each: transpile the function alone
const sized = await Promise.all(
  unused.map(async (u) => {
    // a function, an arrow, or a method / getter (only valid inside an object)
    const t = new Bun.Transpiler({ loader: "js", minifyWhitespace: true, minifySyntax: true });
    for (const wrap of [`(${u.text})`, `({${u.text}})`, `(function ${u.text})`]) {
      try {
        // assigned, or the transpiler drops it as unused
        return { ...u, size: t.transformSync(`x=${wrap}`).length - 5 };
      } catch {}
    }
    return { ...u, size: u.text.length };
  }),
);
sized.sort((a, b) => b.size - a.size);
let total = 0;
console.log("fk functions in the benchmark app that never ran (minified bytes, approximate):");
for (const u of sized) {
  if (!u.module.startsWith("src/")) continue;
  total += u.size;
  console.log(`  ${String(u.size).padStart(5)}  ${u.module} ${u.name}`);
}
console.log(`  ${String(total).padStart(5)}  in all (raw, before gzip)`);

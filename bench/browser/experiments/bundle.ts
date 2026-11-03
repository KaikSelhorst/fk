// What the benchmark app's fk bundle is made of, and what renaming fk's
// internal properties would save.
//
// 1. Builds the fk app as build.ts does (minified, production), with a source
//    map, and attributes every byte of the bundle to the top-level
//    declaration of the source it came from (a function, a class…). Raw bytes
//    are exact; the gzip cost of a declaration is marginal: how much the
//    gzipped bundle shrinks without its bytes (they do not add up to the
//    total, since gzip shares repeated text between declarations).
// 2. Renames fk's internal property names (class fields and internal object
//    keys, never public API nor DOM names) in the minified output to short
//    names, and measures the gzipped size: what mangling them would save.
// Usage: bun experiments/bundle.ts [--top 25]
import { join } from "node:path";
import { fkCompiler } from "../build";

const args = Bun.argv.slice(2);
const TOP = Number(args.includes("--top") ? args[args.indexOf("--top") + 1] : 25);
const HERE = join(import.meta.dir, "..");
const OUT = join(HERE, "dist-bundle");

const r = await Bun.build({
  entrypoints: [join(HERE, "frameworks/fk/main.tsx")],
  outdir: OUT,
  target: "browser",
  minify: true,
  sourcemap: "external",
  conditions: ["browser", "production"],
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [fkCompiler],
});
if (!r.success) throw new Error(r.logs.join("\n"));
const js = await r.outputs.find((o) => o.kind === "entry-point")!.text();
const map = JSON.parse(await r.outputs.find((o) => o.kind === "sourcemap")!.text());
const gz = (s: string) => Bun.gzipSync(Buffer.from(s), { level: 9 }).length;
const total = gz(js);

// ---------------------------------------------------------------- source map
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function vlq(s: string): number[] {
  const out: number[] = [];
  let v = 0;
  let shift = 0;
  for (const ch of s) {
    const d = B64.indexOf(ch);
    v += (d & 31) << shift;
    if (d & 32) shift += 5;
    else {
      out.push(v & 1 ? -(v >> 1) : v >> 1);
      v = 0;
      shift = 0;
    }
  }
  return out;
}

// top-level declarations of each source, by line: the enclosing one owns a line
const sources: string[] = map.sources;
const decls = sources.map((_, i) => {
  const text: string = map.sourcesContent?.[i] ?? "";
  const out: { line: number; name: string }[] = [];
  text.split("\n").forEach((l, line) => {
    const m = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+([\w$]+)|class\s+([\w$]+)|(?:const|let|var)\s+([\w$]+)|interface\s+([\w$]+)|type\s+([\w$]+))/.exec(l);
    if (m) out.push({ line, name: m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]! });
  });
  return out;
});
const owner = (src: number, line: number) => {
  const d = decls[src]!;
  let name = "(module)";
  for (const x of d) {
    if (x.line > line) break;
    name = x.name;
  }
  return name;
};
const shortSource = (s: string) => s.replace(/^.*\/(src|frameworks|shared)\//, "$1/");

// attribute each generated character
const lines = js.split("\n");
const lineStart: number[] = [];
let pos = 0;
for (const l of lines) {
  lineStart.push(pos);
  pos += l.length + 1;
}
const tag: string[] = new Array(js.length).fill("(unmapped)");
let src = 0;
let oline = 0;
map.mappings.split(";").forEach((group: string, gl: number) => {
  let col = 0;
  const segs = group === "" ? [] : group.split(",").map(vlq);
  const at: { col: number; key: string }[] = [];
  for (const s of segs) {
    col += s[0]!;
    if (s.length >= 4) {
      src += s[1]!;
      oline += s[2]!;
      at.push({ col, key: `${shortSource(sources[src]!)} ${owner(src, oline)}` });
    } else at.push({ col, key: "(unmapped)" });
  }
  const len = lines[gl]?.length ?? 0;
  for (let k = 0; k < at.length; k++) {
    const end = k + 1 < at.length ? at[k + 1]!.col : len;
    for (let c = at[k]!.col; c < end; c++) tag[lineStart[gl]! + c] = at[k]!.key;
  }
});

const bytes = new Map<string, number>();
for (const t of tag) bytes.set(t, (bytes.get(t) ?? 0) + 1);
const marginal = (keep: (t: string) => boolean) => {
  let s = "";
  for (let i = 0; i < js.length; i++) if (keep(tag[i]!)) s += js[i];
  return total - gz(s);
};

console.log(`fk benchmark app: ${js.length} B raw, ${total} B gzip\n`);
const byFile = new Map<string, number>();
for (const [k, n] of bytes) {
  const f = k.split(" ")[0]!;
  byFile.set(f, (byFile.get(f) ?? 0) + n);
}
console.log("by file                                  raw    gzip (marginal)");
for (const [f, n] of [...byFile].sort((a, b) => b[1] - a[1]))
  console.log(`  ${f.padEnd(36)} ${String(n).padStart(6)}  ${String(marginal((t) => t.split(" ")[0] !== f)).padStart(6)}`);

console.log(`\ntop ${TOP} declarations                     raw    gzip (marginal)`);
for (const [k, n] of [...bytes].sort((a, b) => b[1] - a[1]).slice(0, TOP))
  console.log(`  ${k.padEnd(36)} ${String(n).padStart(6)}  ${String(marginal((t) => t !== k)).padStart(6)}`);

// ------------------------------------------------------- property mangling
// internal names: declared class fields and the keys of internal objects
// (owners, rows, bindings, boundaries…), minus anything public or a DOM name
const PUBLIC = new Set([
  "value", "peek", "loading", "error", "refetch", "mutate", "latest", "children", "fallback", "when", "each", "by",
  "data", "length", "push", "type", "props", "key", "ref", "Provider", "id", "defaultValue", "count", "signal",
  "item", "index", "next", "first", "last", "style", "classList", "state", "text", "src", "el", "fn",
]);
const fields = new Set<string>();
for (const f of ["src/reactive.ts", "src/dom.ts", "src/resource.ts"]) {
  const t = await Bun.file(join(HERE, "../..", f)).text();
  for (const m of t.matchAll(/^\s+declare\s+(?:readonly\s+)?([a-zA-Z_$][\w$]*)\s*[:?]/gm)) fields.add(m[1]!);
  for (const m of t.matchAll(/^\s+([a-zA-Z_$][\w$]*)\??:\s/gm)) fields.add(m[1]!);
}
const internal = [...fields].filter((n) => !PUBLIC.has(n) && n.length > 2 && new RegExp(`\\.${n}\\b`).test(js));
let mangled = js;
const used = new Set((js.match(/[\w$]+/g) ?? []).filter((w) => w.length <= 2));
let next = 0;
const shortName = () => {
  for (;;) {
    const n = (next++).toString(36);
    const name = /^\d/.test(n) ? `_${n}` : n;
    if (!used.has(name) && !used.has(`$${name}`)) return `$${name}`;
  }
};
const renames: [string, string, number][] = [];
for (const n of internal.sort((a, b) => b.length - a.length)) {
  const s = shortName();
  const re = new RegExp(`(?<=[.{,])${n}\\b(?=\\s*[:=(.,;)\\]}?!&|+<>-]|$)|(?<=\\b(?:this|[\\w$]+)\\.)${n}\\b`, "g");
  const count = (mangled.match(re) ?? []).length;
  mangled = mangled.replace(re, s);
  renames.push([n, s, count]);
}
const after = gz(mangled);
console.log(`\nmangling ${renames.length} internal property names (raw ${js.length} → ${mangled.length} B):`);
console.log(`  gzip ${total} → ${after} B (${after - total} B, ${(((after - total) / total) * 100).toFixed(1)}%)`);
console.log(
  "  most used: " +
    renames
      .sort((a, b) => b[2] - a[2])
      .slice(0, 15)
      .map(([n, , c]) => `${n}×${c}`)
      .join(", "),
);

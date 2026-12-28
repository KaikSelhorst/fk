// The data files (.json, .toml, .yaml, a text) the browser's modules read (#548).
//
// Bun writes a file's default import as one object with all of it: a page that shows `config.title` sent the
// `config.url` its load connects to. Imported by name, what is not named is left out. So a default import, or
// `import * as`, that the module reads only by name (`config.title`) is written so, for the browser's build:
//
//     import config from "./config.json"            import { title as $fk_0_config_title } from "./config.json"
//     config.title                             →    $fk_0_config_title
//
// One read in any other way (`config[key]`, `Object.keys(config)`) is sent whole, and the build says so where a
// value in it looks like a secret. So is one another module takes whole (`whole`): it may write to it
// (`config.theme = "dark"`), and a name is the value the file has (#551). Nothing more is sent for it: the bundler
// has a file in one place, with all that any page takes of it.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { dataSecret, isURLWithPassword } from "./kept";
import { mask } from "./server-fns";
import { type ImportDecl, importsOf, quoted, scan } from "./split";

/** What a module takes of a data file: the names, or null for all of it. */
interface Use {
  path: string;
  names: string[] | null;
  data: unknown;
}

const DATA = /\b(?:from|import|require)\s*\(?\s*["'][^"'\n]+(?:\.(?:jsonc?|json5|toml|ya?ml|txt)["']|["']\s*,?\s*\{?\s*(?:with|assert)\b)/;
const PARSERS: Record<string, (text: string) => unknown> = {
  json: (t) => JSON.parse(t),
  jsonc: (t) => (Bun as any).JSONC.parse(t),
  json5: (t) => (Bun as any).JSON5.parse(t),
  toml: (t) => Bun.TOML.parse(t),
  yaml: (t) => (Bun as any).YAML.parse(t),
  yml: (t) => (Bun as any).YAML.parse(t),
  text: (t) => t,
  txt: (t) => t,
};

/** Each file read: parsed once, by however many modules it is imported. */
const files = new Map<string, { text: string; parse: (text: string) => unknown; data: unknown }>();

/** The file an import names, read, if it is one of data. `tail`: the statement after the module's name (`with { type: "json" }`). */
function readData(spec: string, tail: string, dir: string, theirs: (path: string) => boolean): { path: string; data: unknown } | null {
  const type = /\b(?:with|assert)\s*\{\s*["']?type["']?\s*:\s*["'](\w+)["']/.exec(tail)?.[1];
  const parse = PARSERS[type ?? extname(spec).slice(1)];
  if (parse === undefined) return null;
  try {
    const path = Bun.resolveSync(spec, dir);
    if (theirs(path)) return null;
    const text = readFileSync(path, "utf8");
    let file = files.get(path);
    if (file?.text !== text || file.parse !== parse) files.set(path, (file = { text, parse, data: parse(text) }));
    return { path, data: file.data };
  } catch {
    // (its own error comes with the build)
    return null;
  }
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const escaped = (n: string) => n.replace(/\$/g, "\\$&");
/** `name` where it may be a reference: not a member (`x.config`), a spread's is (`...config.list`). */
const REF = (name: string, then = "") => new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${escaped(name)}(?![\\w$\\u0080-\\uffff])${then}`, "g");
const MEMBER = "(?:\\s*!)?\\s*(?:\\?\\s*)?\\.\\s*([A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*)";
const ASSIGNED = /^\s*(?:=(?![=>])|\+\+|--|(?:[-+%&|^/]|\*\*?|<<|>>>?|&&|\|\||\?\?)=)/;

/** A module of the browser's build (`code`, in `dir`), its data files imported by name, and what it takes of each. `theirs`: a file a plugin of the app's reads, which fk does not know the names of; `whole`: those left as imported. */
export function dataByName(code: string, loader: "tsx" | "ts" | "js", dir: string, theirs: (path: string) => boolean = () => false, whole?: Set<string>): { code: string; uses: Use[] } {
  const none = { code, uses: [] };
  if (!DATA.test(code)) return none;
  const uses: Use[] = [];
  const read = (spec: string, tail: string) => readData(spec, tail, dir, theirs);
  const a = scan(code);
  const m = mask(code, loader === "tsx");
  const decls = (typeof a === "string" ? importsOf(code) : a.imports).flatMap((d) => {
    const file = read(d.spec, code.slice(d.start, d.end).split(d.spec).at(-1)!);
    return file === null ? [] : [{ d, ...file, local: d.ns ?? d.named.find(([n]) => n === "default")?.[1] }];
  });
  for (const x of m.matchAll(/(?<![\w$.])(?:import|require)\s*\(\s*(["'])/g)) {
    const q = x.index + x[0].length;
    const end = code.indexOf(x[1]!, q);
    const file = read(code.slice(q, end), code.slice(end, end + 60));
    if (file !== null) uses.push({ ...file, names: null });
  }
  if (typeof a !== "string") {
    for (const [, e] of a.exports) {
      const file = e.kind === "local" ? null : read(e.spec, "");
      if (file !== null) uses.push({ ...file, names: e.kind === "re" && e.name !== "default" ? [e.name] : null });
    }
    for (const spec of a.stars) {
      const file = read(spec, "");
      if (file !== null) uses.push({ ...file, names: null });
    }
  }
  for (const { d, path, data } of decls) {
    const names = d.named.flatMap(([n]) => (n === "default" ? [] : [n]));
    if (names.length > 0) uses.push({ path, data, names });
  }
  const found = decls.filter((x) => x.local !== undefined && !whole?.has(x.path)) as ((typeof decls)[number] & { local: string })[];
  if (found.length === 0) return { code, uses };

  // each such name as a global, the file's import gone: Bun's parser puts another in its place, but where a local has it
  const values = (text: string, imports: ImportDecl[]): string => {
    let out = "";
    let last = 0;
    for (const { start, end } of [...imports].sort((x, y) => x.start - y.start)) (out += text.slice(last, start) + text.slice(start, end).replace(/[^\n]/g, " ")), (last = end);
    const define = Object.fromEntries(found.map(({ local }, i) => [local, `$fk_data_${i}_`]));
    return mask(new Bun.Transpiler({ loader, define, deadCodeElimination: false, autoImportJSX: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(out + text.slice(last)), false);
  };
  let seen: string;
  try {
    seen = values(code, found.map(({ d }) => d));
  } catch {
    // (its own error comes with the build)
    return { code, uses };
  }
  let sure = true;
  const edits: { start: number; end: number; text: string }[] = [];
  const named: typeof found = [];
  const taken: Use[] = [];
  found.forEach((x, i) => {
    const { d, path, data, local } = x;
    const at = [...seen.matchAll(REF(`$fk_data_${i}_`, `(?:${MEMBER})?`))];
    // (`export { config }` is the file's, exported again)
    const given = typeof a !== "string" && [...a.exports.values()].some((e) => (e.kind === "local" ? e.local === local : e.spec === d.spec && (e.kind === "ns" || e.name === "default")));
    // (for a type only, or not at all)
    if (at.length === 0 && !given) return;
    const names = [...new Set(at.map((r) => r[1]))] as string[];
    const byName =
      isObject(data) &&
      typeof a !== "string" &&
      // (`export { config }`: another module reads it)
      !given &&
      names.every((n) => n !== undefined && n !== "default" && Object.hasOwn(data, n)) &&
      !at.some((r) => ASSIGNED.test(seen.slice(r.index + r[0].length)) || /(?:\+\+|--|\bdelete)\s*$/.test(seen.slice(Math.max(0, r.index - 12), r.index))) &&
      // (a local of that name: which is which is not told apart in the text)
      ![...seen.matchAll(REF(local, "(\\s*:)?"))].some((r) => r[1] === undefined || !/[{,]\s*$/.test(seen.slice(Math.max(0, r.index - 40), r.index)));
    if (!byName) return void taken.push({ path, data, names: null });
    taken.push({ path, data, names });
    named.push(x);
    // (by its place: `menu.en_title` and `menu_en.title` join the same way)
    const as = (n: string) => `$fk_${i}_${local}_${n}`;
    const from = d.start + /\bfrom\s*["']/.exec(m.slice(d.start, d.end))!.index;
    const others = d.named.flatMap(([n, l]) => (n === "default" ? [] : [n === l ? n : `${quoted(n)} as ${l}`]));
    const lead = code.slice(d.start, from);
    edits.push({ start: d.start, end: from, text: `${/^\s*/.exec(lead)![0]}import { ${[...others, ...names.map((n) => `${n} as ${as(n)}`)].join(", ")} } ${"\n".repeat(lead.trimStart().split("\n").length - 1)}` });
    const refs = [...m.matchAll(REF(local, `(?:${MEMBER})?`))].filter((r) => r.index < d.start || r.index >= d.end);
    for (const r of refs) if (r[1] !== undefined) edits.push({ start: r.index, end: r.index + r[0].length, text: as(r[1]!) });
    // (each the text has is one Bun saw: none is a type, or in a way the text does not show, `(config as any).title`)
    if (refs.length !== at.length || refs.some((r) => r[1] === undefined)) sure = false;
  });
  if (named.length === 0) return { code, uses: [...uses, ...taken] };
  let out = "";
  let last = 0;
  for (const e of edits.sort((x, y) => x.start - y.start)) (out += code.slice(last, e.start) + e.text), (last = e.end);
  out += code.slice(last);
  if (sure) return { code: out, uses: [...uses, ...taken] };
  // read again: none is left but by the name it has now
  let left: string | null;
  try {
    left = values(out, importsOf(out).filter((d) => found.some((x) => x.d.spec === d.spec)));
  } catch {
    left = null;
  }
  if (left === null || named.some((x) => REF(`$fk_data_${found.indexOf(x)}_`).test(left))) return { code, uses: [...uses, ...taken.map((u) => ({ ...u, names: null }))] };
  return { code: out, uses: [...uses, ...taken] };
}

/** Where what a module takes of a data file looks like a secret: `db.url`; "" for a text. */
export function secretsIn({ data, names }: Use): string[] {
  if (typeof data === "string") return data.split("\n").some((line) => isURLWithPassword(line.trim().replace(/^[\w. ]+=\s*["']?/, ""))) ? [""] : [];
  const out: string[] = [];
  const walk = (x: unknown, name: string, path: string) => {
    if (typeof x === "string") {
      if (dataSecret(x, name)) out.push(path);
    } else if (Array.isArray(x)) x.forEach((y, i) => walk(y, name, `${path}[${i}]`));
    else if (isObject(x)) for (const [k, y] of Object.entries(x)) walk(y, k, path === "" ? k : `${path}.${k}`);
  };
  if (names === null || !isObject(data)) walk(data, "", "");
  else for (const n of names) walk(data[n], n, n);
  return out;
}

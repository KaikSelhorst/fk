// The data files (.json, .toml, .yaml, a text) the browser's modules read (#548).
//
// Bun writes a file's default import as one object with all of it: a page that shows `config.title` sent the
// `config.url` its load connects to. Imported by name, what is not named is left out. So a default import, or
// `import * as`, that the module reads only by name (`config.title`) is written so, for the browser's build:
//
//     import config from "./config.json"            import { title as $fk_0_config_title } from "./config.json"
//     config.title                             →    $fk_0_config_title
//     const { title } = config                      const title = $fk_0_config_title
//
// One read in any other way (`config[key]`, `Object.keys(config)`) is sent whole, and the build says so where a
// value in it looks like a secret. So is one another module takes whole (`whole`): it may write to it
// (`config.theme = "dark"`), and a name is the value the file has (#551). Nothing more is sent for it: the bundler
// has a file in one place, with all that any page takes of it.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { dataSecret, isSecret } from "./kept";
import { mask } from "./server-fns";
import { type ImportDecl, importsOf, quoted, scan } from "./split";

/** What a module takes of a data file: the names, or null for all of it. */
interface Use {
  path: string;
  names: string[] | null;
  data: unknown;
}

/** A file of data, by its path. */
export const DATA_FILE = /\.(?:jsonc?|json5|toml|ya?ml|txt)$/;
/** An import that says what its file is, whatever its name (`with { type: "text" }`). */
export const TYPED = /\b(?:with|assert)\s*\{\s*["']?type["']?\s*:\s*["'](\w+)["']/;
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

/** What is no data file by its name alone: not looked for. */
const NO_DATA = /\.(?:[cm]?[jt]sx?|css)$|^(?:fk(?:\/|$)|node:|bun(?::|$))/;

/** Whether an import of a module in `dir` is of a data file. */
export function isDataFile(spec: string, dir: string): boolean {
  if (NO_DATA.test(spec)) return false;
  try {
    return DATA_FILE.test(Bun.resolveSync(spec, dir));
  } catch {
    return false;
  }
}

/** Each file read: parsed once, by however many modules it is imported. */
const files = new Map<string, { text: string; parse: (text: string) => unknown; data: unknown }>();

/** The file an import names, read, if it is one of data. `tail`: the statement after the module's name (`with { type: "json" }`). */
function readData(spec: string, tail: string, dir: string, theirs: (path: string) => boolean): { path: string; data: unknown } | null {
  const type = TYPED.exec(tail)?.[1];
  if (type === undefined && NO_DATA.test(spec)) return null;
  try {
    // (the file's name, not the import's: "../lib/config" may be config.json)
    const path = Bun.resolveSync(spec, dir);
    const parse = PARSERS[type ?? extname(path).slice(1)];
    if (parse === undefined || theirs(path)) return null;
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
const ID = "[A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*";
const TAKEN = new RegExp(`(?<![\\w$.])(export\\s+)?(?:const|let|var)(\\s*\\{(\\s*${ID}(?:\\s*:\\s*${ID})?(?:\\s*,\\s*${ID}(?:\\s*:\\s*${ID})?)*)\\s*,?\\s*\\}\\s*(?::[^=;]*)?=\\s*)$`);

/** `const { title, db: base } = `, before the file's name at `at`: from where, and each key with its local. Plain names only. */
function takenAt(text: string, at: number): { start: number; exported: boolean; names: [string, string][] } | null {
  const x = TAKEN.exec(text.slice(Math.max(0, at - 1000), at));
  return x && { start: at - x[2]!.length, exported: x[1] !== undefined, names: x[3]!.split(",").map((n) => n.split(":").map((p) => p.trim())).map(([n, l]) => [n!, l ?? n!]) };
}
const ASSIGNED = /^\s*(?:=(?![=>])|\+\+|--|(?:[-+%&|^/]|\*\*?|<<|>>>?|&&|\|\||\?\?)=)/;

/** A module of the browser's build (`code`, in `dir`), its data files imported by name, and what it takes of each. `theirs`: a file a plugin of the app's reads, which fk does not know the names of; `whole`: those left as imported. */
export function dataByName(code: string, loader: "tsx" | "ts" | "js", dir: string, theirs: (path: string) => boolean = () => false, whole?: Set<string>): { code: string; uses: Use[] } {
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
    // (`const { title, url } = config`: what nothing names after it is left out)
    const lists = at.map((r) => (r[1] === undefined && /^\s*[;,]/.test(seen.slice(r.index + r[0].length)) ? takenAt(seen, r.index) : null));
    const idle = new Set(lists.flatMap((t) => (t === null || t.exported ? [] : t.names.map(([, l]) => l))));
    for (const l of idle) if ([...seen.matchAll(REF(l))].some((o) => !lists.some((t, k) => t !== null && o.index >= t.start && o.index < at[k]!.index))) idle.delete(l);
    for (const t of lists) if (t?.exported) for (const [, l] of t.names) idle.delete(l);
    const kept = (names: [string, string][]) => names.filter(([, l]) => !idle.has(l));
    const names = [...new Set(at.flatMap((r, k) => (lists[k] ? kept(lists[k].names).map(([n]) => n) : [r[1]])))] as string[];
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
    for (const r of refs) {
      const end = r.index + r[0].length;
      const list = r[1] === undefined ? takenAt(m, r.index) : null;
      if (r[1] !== undefined) edits.push({ start: r.index, end, text: as(r[1]) });
      else if (list === null) sure = false;
      else edits.push({ start: list.start, end, text: ` ${kept(list.names).map(([n, l]) => `${l} = ${as(n)}`).join(", ") || `$fk_${i}_at${r.index} = 0`}${"\n".repeat(m.slice(list.start, end).split("\n").length - 1)}` });
    }
    // (each the text has is one Bun saw: none is a type, or in a way the text does not show, `(config as any).title`)
    if (refs.length !== at.length) sure = false;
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

/** Where to connect: `{ "host": "db.internal", "port": 5432 }`, not a form's texts (`{ "host": "Host" }`). */
const isLogin = (x: Record<string, unknown>) => Object.entries(x).some(([k, y]) => /^(?:host(?:name)?|port)$/i.test(k) && (typeof y === "number" || (typeof y === "string" && /^[a-z\d][\w.-]*(?::\d+)?$/.test(y))));

/** Where what a module takes of a data file looks like a secret: `db.url`; "" for a text. */
export function secretsIn({ data, names }: Use): string[] {
  if (typeof data === "string") return data.split("\n").some((line) => isSecret(line.trim().replace(/^[\w. ]+=\s*["']?|["']$/g, ""))) ? [""] : [];
  const out: string[] = [];
  const walk = (x: unknown, name: string, path: string, login: boolean) => {
    if (typeof x === "string") {
      if (dataSecret(x, name, login)) out.push(path);
    } else if (Array.isArray(x)) x.forEach((y, i) => walk(y, name, `${path}[${i}]`, login));
    else if (isObject(x)) for (const [k, y] of Object.entries(x)) walk(y, k, path === "" ? k : `${path}.${k}`, isLogin(x));
  };
  if (names === null || !isObject(data)) walk(data, "", "", false);
  else for (const n of names) walk(data[n], n, n, isLogin(data));
  return out;
}

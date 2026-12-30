// The app's modules as a build reads them, each once: their code as JavaScript, what they declare, import and export
// (see scan). And what of an object the app's code may change: with `const config = { server: isServer }`,
// `config.server` is the question of the side it was made with only while nothing writes to it (#585).
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { sidesOf } from "./side";
import { type Scan, scan } from "./split";

/** A module of the app's, as JavaScript without JSX, read by scan. */
export interface File {
  source: string;
  code: string;
  read: Scan | string;
  sides?: ReturnType<typeof sidesOf>;
}
/** `read`: the modules by path (null: not one Bun or fk reads); `entries`: where the app's code starts. */
export interface Files {
  entries: string[];
  read: Map<string, File | null>;
  /** what an import's text is the path of, by who imports it */
  at: Map<string, string | undefined>;
  changed?: Changed;
}
export const newFiles = (entries: string[] = []): Files => ({ entries, read: new Map(), at: new Map() });

/** The keys a code writes to (`x.server = …`), whatever the object, and the objects it uses whole (`setup(config)`), which may be changed there. */
export interface Changed {
  keys: Set<string>;
  given: Set<string>;
  /** the functions that use their `this` whole, and what each object has by a name: `{ set }`, called as `config.set(…)`, changes `config` */
  selves: Set<string>;
  has: Map<string, Set<string>>;
}

const NAME = "[A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*";
const WRITTEN = "\\s*(?:=(?![=>])|\\+\\+|--|(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)=)";
/** `x.key = …`, `x["key"] += …` (a text is blank in the masked code) */
const WRITES = new RegExp(`\\.\\s*(${NAME})(?=${WRITTEN})`, "g");
const WRITES_TEXT = new RegExp(`\\[\\s*(["'\`])([^"'\`\\n]+)\\1\\s*\\](?=${WRITTEN})`, "g");
/** `++x.key`, `delete x.key` */
const WRITES_AFTER = new RegExp(`(?:\\+\\+|--|(?<![\\w$\\u0080-\\uffff.])delete\\s)\\s*[\\w$\\u0080-\\uffff.\\s?]*?\\.\\s*(${NAME})(?!\\s*\\??\\.)(?![\\w$\\u0080-\\uffff])`, "g");
/** `for (x.key of …)` */
const WRITES_EACH = new RegExp(`(?<![\\w$\\u0080-\\uffff.])for\\s*(?:await\\s*)?\\(\\s*[\\w$\\u0080-\\uffff.\\s?]*?\\.\\s*(${NAME})\\s+(?:of|in)(?![\\w$\\u0080-\\uffff])`, "g");
/** The end of what is taken apart: `[x.key] = …`, `({ a: x.key } = …)`, `for ([x.key] of …)`; and a key in it (not one a default reads). */
const TAKEN_APART = /[\]}]\s*(?:=(?![=>])|(?:of|in)(?![\w$\u0080-\uffff]))/g;
const TAKEN_KEY = new RegExp(`\\.\\s*(${NAME})(?=\\s*(?:[,\\]}]|=(?![=>])))`, "g");
/** `this[k] = v`, `Object.assign(this, …)`: not `this.key` */
const THIS = /(?<![\w$\u0080-\uffff.])this(?![\w$\u0080-\uffff])(?!\s*\??\.\s*[#A-Za-z_$\u0080-\uffff])/;
/** A name used whole: not by a key of its (`config.server`), nor as one. */
const WHOLE = new RegExp(`(?<![\\w$\\u0080-\\uffff.]|\\.\\s)(${NAME})(?![\\w$\\u0080-\\uffff])(?!\\s*\\??\\.\\s*[A-Za-z_$\\u0080-\\uffff])`, "g");
/** What only reads the object after it. */
const READS = /(?:\.\.\.|(?<![\w$\u0080-\uffff.])(?:typeof|export\s+default)\s+|[}\]]\s*=\s*|(?<![\w$\u0080-\uffff.])(?:Object\s*\.\s*(?:keys|values|entries|freeze)|JSON\s*\.\s*stringify|console\s*\.\s*\w+)\s*\(\s*)$/;

/** What a module's own code may change, by its names. */
export function changedIn(code: string, { m, items }: Pick<Scan, "m" | "items">): Changed {
  const [keys, given, selves, has] = [new Set<string>(), new Set<string>(), new Set<string>(), new Map<string, Set<string>>()];
  for (const it of items) {
    const from = it.eq !== undefined && it.eq >= 0 ? it.eq + 1 : it.start;
    const masked = m.slice(from, it.end);
    if (THIS.test(masked)) for (const n of it.names) given.add(n), selves.add(n);
    for (const x of masked.matchAll(TAKEN_APART)) {
      let [i, depth] = [x.index, 0];
      for (; i >= 0; i--) if (")]}".includes(masked[i]!)) depth++;
      else if ("([{".includes(masked[i]!) && --depth === 0) break;
      // (`list[x.key] = …`: read)
      if (i < 0 || (masked[i] === "[" && /[\w$\u0080-\uffff)\]]\s*$/.test(masked.slice(0, i)) && !/(?<![\w$\u0080-\uffff.])(?:of|in)\s*$/.test(masked.slice(0, i)))) continue;
      const taken = masked.slice(i, x.index + 1);
      for (const k of taken.matchAll(TAKEN_KEY)) if (!/=\s*[\w$\u0080-\uffff.\s?]*$/.test(taken.slice(0, k.index))) keys.add(k[1]!);
    }
    for (const re of [WRITES, WRITES_AFTER, WRITES_EACH]) for (const x of masked.matchAll(re)) keys.add(x[1]!);
    for (const x of code.slice(from, it.end).matchAll(WRITES_TEXT)) keys.add(x[2]!);
    for (const x of masked.matchAll(WHOLE)) {
      const [before, after] = [masked.slice(0, x.index), masked.slice(x.index + x[0].length)];
      // (`export default config`: the word)
      if (it.eq !== undefined && it.names.length === 1) has.set(it.names[0]!, (has.get(it.names[0]!) ?? new Set()).add(x[1]!));
      if (x[1] !== "default" && !given.has(x[1]!) && !READS.test(before.slice(-60)) && !(/^\s*:/.test(after) && /[{,]\s*$/.test(before.slice(-60)))) given.add(x[1]!);
    }
  }
  for (const [n, its] of has) if ([...its].some((x) => selves.has(x))) given.add(n);
  return { keys, given, selves, has };
}

const transpilers = new Map<string, Bun.Transpiler>();
/** A module of the app's from its file. */
export function fileOf(path: string, { read }: Files): File | null {
  let file = read.get(path);
  if (file !== undefined) return file;
  const loader = /\.tsx$/.test(path) ? "tsx" : /\.m?ts$/.test(path) ? "ts" : "jsx";
  let t = transpilers.get(loader);
  // (`trimUnusedImports`: one only a type names is not in the build)
  if (t === undefined) transpilers.set(loader, (t = new Bun.Transpiler({ loader, trimUnusedImports: loader !== "jsx", define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } })));
  try {
    const source = readFileSync(path, "utf8");
    const code = t.transformSync(source);
    file = { source, code, read: scan(code) };
  } catch {
    // (its own error comes with the build)
    file = null;
  }
  read.set(path, file);
  return file;
}

/** The path of a module of the app's that `from` imports (undefined: a package's, fk's own, or not a script). */
export function pathOf(spec: string, from: string, { at }: Files): string | undefined {
  if (/^fk(?:\/|$)/.test(spec)) return undefined;
  const key = `${from}\n${spec}`;
  if (!at.has(key)) {
    let path: string | undefined;
    try {
      path = Bun.resolveSync(spec, dirname(from));
    } catch {
      // (its own error comes with the build)
    }
    at.set(key, path !== undefined && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/[\\/]node_modules[\\/]/.test(path) ? path : undefined);
  }
  return at.get(key);
}

/** Whose an export is: the module that declares it and its name there, through those that give it on (`member`: a key of it, or of the namespace it is). */
export function originOf(from: string, spec: string, name: string, member: string | undefined, files: Files, seen: string[] = []): { path: string; local: string; member?: string } | undefined {
  const path = pathOf(spec, from, files);
  const key = `${path}\n${name}`;
  const read = path === undefined || seen.includes(key) ? undefined : fileOf(path, files)?.read;
  if (path === undefined || read === undefined || typeof read === "string") return undefined;
  const e = read.exports.get(name);
  const next = [...seen, key];
  if (e?.kind === "local") {
    // (`import { db } from "./db"; export { db }`)
    const d = read.declared.has(e.local) ? undefined : read.imports.find((d) => d.ns === e.local || d.named.some(([, l]) => l === e.local));
    if (d === undefined) return { path, local: e.local, member };
    return d.ns !== e.local ? originOf(path, d.spec, d.named.find(([, l]) => l === e.local)![0], member, files, next) : member === undefined ? undefined : originOf(path, d.spec, member, undefined, files, next);
  }
  if (e?.kind === "re") return originOf(path, e.spec, e.name, member, files, next);
  if (e !== undefined) return e.kind === "ns" && member !== undefined ? originOf(path, e.spec, member, undefined, files, next) : undefined;
  for (const star of read.stars) {
    const o = originOf(path, star, name, member, files, next);
    if (o !== undefined) return o;
  }
  return undefined;
}

/** What any module of the app's may change, its `given` as "path\nname". Undefined: one of them is not read, and may change any. */
function changedBy(files: Files): Changed | undefined {
  if (files.changed !== undefined) return files.changed;
  const [keys, given, selves, has] = [new Set<string>(), new Set<string>(), new Set<string>(), new Map<string, Set<string>>()];
  const todo = new Set(files.entries);
  // (a Set gives what is added to it on the way too)
  for (const path of todo) {
    const file = fileOf(path, files);
    if (file === null) continue;
    if (typeof file.read === "string") return undefined;
    for (const { path: spec } of new Bun.Transpiler({ loader: "js" }).scanImports(file.code)) {
      const at = pathOf(spec, path, files);
      if (at !== undefined) todo.add(at);
    }
    const own = changedIn(file.code, file.read);
    for (const k of own.keys) keys.add(k);
    for (const n of own.given) if (file.read.declared.has(n)) given.add(`${path}\n${n}`);
    for (const n of own.selves) selves.add(`${path}\n${n}`);
    for (const [n, its] of own.has)
      for (const { spec, named } of file.read.imports)
        for (const [name, l] of named) {
          const o = its.has(l) ? originOf(path, spec, name, undefined, files) : undefined;
          if (o !== undefined) has.set(`${path}\n${n}`, (has.get(`${path}\n${n}`) ?? new Set()).add(`${o.path}\n${o.local}`));
        }
    for (const { spec, ns, named } of file.read.imports) {
      const whole = named.filter(([, l]) => own.given.has(l)).map(([n]) => n);
      // (`setup(all.config)`)
      if (ns !== undefined) for (const x of file.read.m.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff.])${ns.replace(/\$/g, "\\$")}\\s*\\.\\s*(${NAME})(?!\\s*\\??\\.)`, "g"))) whole.push(x[1]!);
      for (const n of whole) {
        const o = originOf(path, spec, n, undefined, files);
        if (o !== undefined) given.add(`${o.path}\n${o.local}`);
      }
    }
  }
  for (const [n, its] of has) if ([...its].some((x) => selves.has(x))) given.add(n);
  return (files.changed = { keys, given, selves, has });
}

/** Whether the app's code may change a key of an object, by who declares that. */
export function mayChange(path: string, local: string, member: string, files: Files): boolean {
  const all = changedBy(files);
  return all === undefined || all.keys.has(member) || all.given.has(`${path}\n${local}`);
}

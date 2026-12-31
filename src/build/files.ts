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
  /** the objects with a key written to by their name, "env\nserver" (`env.server = …`, `Object.assign(env, { server })`); of a namespace's, "all.env\nserver" */
  writes: Set<string>;
  /** the same, by a text given to a method of theirs with a value (`env.set("server", …)`), or a key of an object given with them (`env.put({ server })`, `merge(env, { server })`): a write when `given` */
  texts: Set<string>;
  /** the keys written to in an object with no such name: a function's parameter, another name of it (`e.server = …`) */
  loose: Set<string>;
  /** the objects whose parts get another name (`const { side } = config`, `{ ...config }`): `config` is not changed there, and `config.side` may be */
  parts: Set<string>;
}
const noChange = (): Changed => ({ keys: new Set(), given: new Set(), selves: new Set(), has: new Map(), writes: new Set(), texts: new Set(), loose: new Set(), parts: new Set() });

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
/** A name, and the keys after it: `env`, `all.env`, `config.side`. */
const PATH = `${NAME}(?:\\s*\\??\\.\\s*${NAME})*`;
const pathIn = (text: string) => text.replace(/[\s?]/g, "");
/** A name whose keys, one or more, are texts (blank in the masked code): `config["side"].server`. */
const TEXT_KEYS = new RegExp(`(?<![\\w$\\u0080-\\uffff.])(${NAME})((?:\\s*\\??\\.\\s*${NAME})*(?:\\s*(?:\\?\\.\\s*)?\\[\\s*(["'\`]) *\\3\\s*\\](?:\\s*\\??\\.\\s*${NAME})*)+)`, "g");
const IS_NAME = new RegExp(`^${NAME}$`);
/** `config!`, `config.side!`: TypeScript's. */
const SURE = new RegExp(`(?<![\\w$\\u0080-\\uffff.]|\\.\\s)(${PATH})!(?!=)`, "g");
/** `(config as any)`, `(<any>config)`, `(config.side)`, with a key after it, called, or in others; and what may go before one that is no call's, nor an `if`'s. */
const CAST = new RegExp(`\\(\\s*(?:<([^()]*)>\\s*)?(${PATH})\\s*((?:as|satisfies)(?![\\w$\\u0080-\\uffff])[^()]*)?\\)(?=\\s*(?:\\?\\.|[.[(!)]|(?:as|satisfies)(?![\\w$\\u0080-\\uffff])))`, "g");
const BEFORE_CAST = /(?:^|=>|[=([{,;:?&|+\-*%^~]|(?<![\w$\u0080-\uffff)\]])!|(?<![\w$\u0080-\uffff.])(?:return|typeof|await|void|delete|case|in|else|do|yield|throw|default|new))\s*$/;
/** Whether what comes after an `as` is a type, and nothing but: `any`, `Record<string, boolean>`, not `any || other`. */
const isType = (text: string): boolean => {
  for (let was = ""; was !== text; ) (was = text), (text = text.replace(/<[^<>{}[\]]*>|\{[^<>{}[\]]*\}|\[[^<>{}[\]]*\]/g, " "));
  return /^[\w$\u0080-\uffff\s.|&"'`]*$/.test(text) && !/\|\||&&/.test(text);
};
/**
 * A code, and it masked, with the keys of the names that `own` tells written one way: `config["side"]`, `config!.side`
 * and `(config as any).side` as `config.side`. All else stays at its place, and each starts and ends where it did.
 */
export function withKeys(code: string, m: string, own: (name: string) => boolean): [code: string, m: string] {
  const ours = (path: string) => own(/^[\w$\u0080-\uffff]+/.exec(path)![0]);
  const put = (at: number, text: string) => ([code, m] = [code, m].map((t) => t.slice(0, at) + text + t.slice(at + text.length)) as [string, string]);
  for (let was = ""; was !== m; ) {
    was = m;
    for (const x of m.matchAll(SURE)) if (ours(x[1]!)) put(x.index + x[1]!.length, " ");
    for (const x of m.matchAll(TEXT_KEYS)) {
      if (!own(x[1]!)) continue;
      const start = x.index + x[1]!.length;
      const keys = x[2]!.replace(/(\?\.\s*)?\[\s*(["'`]) *\2\s*\]/g, (all, dot: string | undefined, quote: string, at: number) => {
        const text = code.slice(start + at, start + at + all.length);
        const key = text.slice(text.indexOf(quote) + 1, text.lastIndexOf(quote));
        // (its last letter where the `]` was)
        return IS_NAME.test(key) ? `${dot === undefined ? "." : "?."}${key}`.padStart(all.length) : all;
      });
      put(start, keys);
    }
    for (const [all, before = "", path, after = "", at] of [...m.matchAll(CAST)].map((x) => [...x, x.index] as unknown as [string, string | undefined, string, string | undefined, number]))
      if (ours(path) && isType(before) && isType(after) && BEFORE_CAST.test(m.slice(0, at).trimEnd().slice(-40))) put(at, path.padEnd(all.length));
  }
  return [code, m];
}
/** The object a key is of, up to its `.`. */
const OBJECT = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.\\s?)(${PATH})\\s*$`);
/** `Object.assign(env, …)`; `Object.defineProperty(env, "server", …)`, `Reflect.set(env, "server", …)` */
const ASSIGNS = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)Object\\s*\\.\\s*assign\\s*\\(\\s*(${PATH})\\s*,`, "g");
const SETS = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(?:Object|Reflect)\\s*\\.\\s*(?:defineProperty|set|deleteProperty)\\s*\\(\\s*(${PATH})\\s*,\\s*(["'\`])([^"'\`\\n]+)\\2`, "g");
/** The keys an object is written with. */
const KEYS = new RegExp(`(?<=[{,]\\s*)(${NAME})(?=\\s*[:,}(])`, "g");
/** What makes an object of its own, or a function: no other name of one. */
const MAKES = /^\s*(?:[{[]|(?:export\s+(?:default\s+)?)?class(?![\w$\u0080-\uffff])|new(?![\w$\u0080-\uffff]))/;
/** `env.set("server", …)` */
const TELLS = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.\\s?)(${PATH})\\s*\\??\\.\\s*${NAME}\\s*\\(\\s*(["'\`])([^"'\`\\n]+)\\2\\s*,`, "g");
/** `env.put({ server: … })`, `merge(env, { server: … })` */
const PUTS = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.\\s?)(${PATH})\\s*\\??\\.\\s*${NAME}\\s*\\(\\s*(?=\\{)`, "g");
const MERGES = new RegExp(`(?<=\\(\\s*)(${PATH})\\s*,\\s*(?=\\{)`, "g");
/** `this[k] = v`, `Object.assign(this, …)`: not `this.key` */
const THIS = /(?<![\w$\u0080-\uffff.])this(?![\w$\u0080-\uffff])(?!\s*\??\.\s*[#A-Za-z_$\u0080-\uffff])/;
/** A name used whole: not by a key of its (`config.server`), nor as one. */
const WHOLE = new RegExp(`(?<![\\w$\\u0080-\\uffff.]|\\.\\s)(${NAME})(?![\\w$\\u0080-\\uffff])(?!\\s*\\??\\.\\s*[A-Za-z_$\\u0080-\\uffff])`, "g");
/** The same of an object in another, by its keys: `config.side`. */
const WHOLE_PART = new RegExp(`(?<![\\w$\\u0080-\\uffff.]|\\.\\s)(${NAME}(?:\\s*\\??\\.\\s*${NAME})+)(?![\\w$\\u0080-\\uffff]|\\s*\\??\\.\\s*[A-Za-z_$\\u0080-\\uffff])`, "g");
/** What gives the parts of the object after it another name. */
const PARTS = /(?:\.\.\.|[}\]]\s*=\s*|(?<![\w$\u0080-\uffff.])Object\s*\.\s*(?:values|entries|freeze)\s*\(\s*)$/;
/** What only reads the object after it. */
const READS = /(?:\.\.\.|(?<![\w$\u0080-\uffff.])(?:typeof|export\s+default)\s+|[}\]]\s*=\s*|(?<![\w$\u0080-\uffff.])(?:Object\s*\.\s*(?:keys|values|entries|freeze)|JSON\s*\.\s*stringify|console\s*\.\s*\w+)\s*\(\s*)$/;

/** What a module's own code may change, by its names. */
export function changedIn(source: string, { m: masks, items, imports }: Pick<Scan, "m" | "items" | "imports">): Changed {
  const names = new Set([...items.flatMap((it) => it.names), ...imports.flatMap((d) => [d.ns, ...d.named.map(([, l]) => l)])]);
  const [code, m] = withKeys(source, masks, (n) => names.has(n));
  const its = noChange();
  const { keys, given, selves, has, writes, texts, loose, parts } = its;
  for (const it of items) {
    const from = it.eq !== undefined && it.eq >= 0 ? it.eq + 1 : it.start;
    const masked = m.slice(from, it.end);
    /** a key written to, whose `.` or `[` is at `at` */
    const wrote = (key: string, at: number) => {
      keys.add(key);
      const object = OBJECT.exec(masked.slice(Math.max(0, at - 200), at))?.[1];
      const of = object === undefined ? undefined : pathIn(object);
      if (of !== undefined) writes.add(`${of}\n${key}`);
      const [first, ...inner] = of?.split(".") ?? [];
      // (`this.server = …` in a method of the object's, or of one in it)
      if (first === "this") for (const n of it.names) writes.add(`${n}\n${key}`), writes.add(`${[n, ...inner].join(".")}\n${key}`);
      // (an import's: told where it is declared, see changedBy; what is in it may have another name)
      if (imports.some((d) => (d.ns === first ? inner.length < 2 : inner.length === 0 && d.named.some(([, l]) => l === first)))) return;
      const own = of === undefined ? undefined : items.find((o) => o.names.includes(of));
      if (of === "this" ? it.names.length > 0 && MAKES.test(masked) : own !== undefined && own.eq !== undefined && MAKES.test(m.slice(own.eq + 1, own.end))) return;
      loose.add(key);
    };
    if (THIS.test(masked)) for (const n of it.names) given.add(n), selves.add(n);
    for (const x of masked.matchAll(TAKEN_APART)) {
      let [i, depth] = [x.index, 0];
      for (; i >= 0; i--) if (")]}".includes(masked[i]!)) depth++;
      else if ("([{".includes(masked[i]!) && --depth === 0) break;
      // (`list[x.key] = …`: read)
      if (i < 0 || (masked[i] === "[" && /[\w$\u0080-\uffff)\]]\s*$/.test(masked.slice(0, i)) && !/(?<![\w$\u0080-\uffff.])(?:of|in)\s*$/.test(masked.slice(0, i)))) continue;
      const taken = masked.slice(i, x.index + 1);
      for (const k of taken.matchAll(TAKEN_KEY)) if (!/=\s*[\w$\u0080-\uffff.\s?]*$/.test(taken.slice(0, k.index))) wrote(k[1]!, i + k.index);
    }
    for (const re of [WRITES, WRITES_AFTER, WRITES_EACH]) for (const x of masked.matchAll(re)) wrote(x[1]!, x.index + x[0].lastIndexOf("."));
    const text = code.slice(from, it.end);
    for (const x of text.matchAll(WRITES_TEXT)) wrote(x[2]!, x.index);
    for (const x of text.matchAll(SETS)) writes.add(`${pathIn(x[1]!)}\n${x[3]}`);
    for (const x of text.matchAll(TELLS)) texts.add(`${pathIn(x[1]!)}\n${x[3]}`);
    for (const [re, into] of [[ASSIGNS, writes], [PUTS, texts], [MERGES, texts]] as const)
      for (const x of masked.matchAll(re)) {
        let [to, depth] = [x.index + x[0].length, 0];
        for (; to < masked.length; to++) if ("([{".includes(masked[to]!)) depth++;
          else if (")]}".includes(masked[to]!) && depth-- === 0) break;
        for (const k of masked.slice(x.index + x[0].length, to).matchAll(KEYS)) into.add(`${pathIn(x[1]!)}\n${k[1]}`);
      }
    for (const x of masked.matchAll(WHOLE)) {
      const [before, after] = [masked.slice(0, x.index), masked.slice(x.index + x[0].length)];
      // (`export default config`: the word)
      if (it.eq !== undefined && it.names.length === 1) has.set(it.names[0]!, (has.get(it.names[0]!) ?? new Set()).add(x[1]!));
      if (PARTS.test(before.slice(-60))) parts.add(x[1]!);
      if (x[1] !== "default" && !given.has(x[1]!) && !READS.test(before.slice(-60)) && !(/^\s*:/.test(after) && /[{,]\s*$/.test(before.slice(-60)))) given.add(x[1]!);
    }
    for (const x of masked.matchAll(WHOLE_PART)) {
      const before = masked.slice(Math.max(0, x.index - 60), x.index);
      if (PARTS.test(before)) parts.add(pathIn(x[1]!));
      if (!READS.test(before)) given.add(pathIn(x[1]!));
    }
  }
  for (const [n, its] of has) if ([...its].some((x) => selves.has(x))) given.add(n);
  return its;
}

const transpilers = new Map<string, Bun.Transpiler>();
/** A module's source as JavaScript, with no types and no JSX. */
export function plain(source: string, path: string): string {
  const loader = /\.tsx$/.test(path) ? "tsx" : /\.m?ts$/.test(path) ? "ts" : "jsx";
  let t = transpilers.get(loader);
  // (`trimUnusedImports`: one only a type names is not in the build)
  if (t === undefined) transpilers.set(loader, (t = new Bun.Transpiler({ loader, trimUnusedImports: loader !== "jsx", define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } })));
  return t.transformSync(source);
}
/** A module of the app's from its file. */
export function fileOf(path: string, { read }: Files): File | null {
  let file = read.get(path);
  if (file !== undefined) return file;
  try {
    const source = readFileSync(path, "utf8");
    const code = plain(source, path);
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

/** The first of some keys, and the others: `side.isServer`, `side` and `isServer`. */
const firstOf = (keys: string): [string, string | undefined] => {
  const at = keys.indexOf(".");
  return at < 0 ? [keys, undefined] : [keys.slice(0, at), keys.slice(at + 1)];
};

/** Whose an export is: the module that declares it and its name there, through those that give it on (`member`: a key of it, or of the namespace it is; one in another as `side.isServer`). */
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
    return d.ns !== e.local ? originOf(path, d.spec, d.named.find(([, l]) => l === e.local)![0], member, files, next) : member === undefined ? undefined : originOf(path, d.spec, ...firstOf(member), files, next);
  }
  if (e?.kind === "re") return originOf(path, e.spec, e.name, member, files, next);
  if (e !== undefined) return e.kind === "ns" && member !== undefined ? originOf(path, e.spec, ...firstOf(member), files, next) : undefined;
  for (const star of read.stars) {
    const o = originOf(path, star, name, member, files, next);
    if (o !== undefined) return o;
  }
  return undefined;
}

/** What any module of the app's may change, its `given` as "path\nname". Undefined: one of them is not read, and may change any. */
function changedBy(files: Files): Changed | undefined {
  if (files.changed !== undefined) return files.changed;
  const changed = noChange();
  const { keys, given, selves, has, writes, texts, loose, parts } = changed;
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
    const { declared, imports } = file.read;
    const own = changedIn(file.code, file.read);
    for (const k of own.keys) keys.add(k);
    for (const k of own.loose) loose.add(k);
    /** what a module's name, and the keys after it, is where it is declared: an import's, or a key of a namespace, is another's */
    const originIn = (name: string): { path: string; local: string; inner: string[] } | undefined => {
      const [first, ...inner] = name.split(".") as [string, ...string[]];
      if (declared.has(first)) return { path, local: first, inner };
      const d = imports.find((d) => d.ns === first || d.named.some(([, l]) => l === first));
      const as = d === undefined ? undefined : d.ns === first ? inner.shift() : d.named.find(([, l]) => l === first)![0];
      const o = as === undefined ? undefined : originOf(path, d!.spec, as, undefined, files);
      return o && { path: o.path, local: o.local, inner };
    };
    for (const [some, all] of [[own.given, given], [own.parts, parts]] as const)
      for (const n of some) {
        const o = originIn(n);
        if (o !== undefined) all.add(`${o.path}\n${[o.local, ...o.inner].join(".")}`);
      }
    for (const n of own.selves) selves.add(`${path}\n${n}`);
    for (const [n, its] of own.has)
      for (const { spec, named } of imports)
        for (const [name, l] of named) {
          const o = its.has(l) ? originOf(path, spec, name, undefined, files) : undefined;
          if (o !== undefined) has.set(`${path}\n${n}`, (has.get(`${path}\n${n}`) ?? new Set()).add(`${o.path}\n${o.local}`));
        }
    // (`env.server = …`, by who declares `env`: this module, or the one it is imported from)
    for (const [some, all] of [[own.writes, writes], [own.texts, texts]] as const)
      for (const w of some) {
        const [of, key] = w.split("\n") as [string, string];
        const o = originIn(of);
        if (o === undefined) continue;
        all.add(`${o.path}\n${[o.local, ...o.inner].join(".")}\n${key}`);
        if (declared.has(firstOf(of)[0])) continue;
        // (`export const config = env`)
        const its = fileOf(o.path, files)?.read;
        const it = its === undefined || typeof its === "string" ? undefined : its.items.find((i) => i.names.includes(o.local));
        if (all === writes && it?.eq !== undefined && !MAKES.test((its as Scan).m.slice(it.eq + 1, it.end))) loose.add(key);
      }
  }
  for (const [n, its] of has) if ([...its].some((x) => selves.has(x))) given.add(n);
  return (files.changed = changed);
}

/** The objects that `member` of `object` goes by, each with the key taken of it: `side.isServer` of `env` is `side` of `env`, and `isServer` of `env.side`. */
const stepsOf = (object: string, member: string) => member.split(".").map((key, i, keys) => ({ of: [object, ...keys.slice(0, i)].join("."), key, inner: i > 0 }));

/** Whether a key of an object may be changed. */
export const mayBeChanged = ({ keys, given, parts }: Changed, object: string, member: string): boolean =>
  stepsOf(object, member).some(({ of, key }, i, all) => keys.has(key) || given.has(of) || (i < all.length - 1 && parts.has(of)));

/** The same of an object that the module at `path` declares, by the app's code. */
export function mayChange(path: string, local: string, member: string, files: Files): boolean {
  const all = changedBy(files);
  return all === undefined || mayBeChanged(all, `${path}\n${local}`, member);
}

/**
 * Whether the app's code does change it (#591): writes to the key by the object's name, or gives the object to a
 * function, or another name, and writes to that key of one. What only may change it (`read(env)`) does not count.
 */
export const isChanged = ({ given, writes, texts, loose, parts }: Changed, object: string, member: string): boolean => {
  // (what is in an object that a function has, it has too)
  let has = false;
  return stepsOf(object, member).some(({ of, key, inner }) => {
    has ||= given.has(of);
    // (`this.server = …` in a method of `env.side`'s is written down as `env`'s)
    const is = writes.has(`${of}\n${key}`) || (inner && writes.has(`${object}\n${key}`)) || (has && (loose.has(key) || texts.has(`${of}\n${key}`)));
    has ||= parts.has(of);
    return is;
  });
};

/** The same of an object that the module at `path` declares. */
export function doesChange(path: string, local: string, member: string, files: Files): boolean {
  const all = changedBy(files);
  return all !== undefined && isChanged(all, `${path}\n${local}`, member);
}

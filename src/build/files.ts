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
  /** the other names of an object, each way: `side` and "config.side" with `config = { side }`, `const { side } = config` or `const side = config.side`; "config.*" and "all.*" with `all = { ...config }`: of what is in it */
  links: Map<string, Set<string>>;
}
const noChange = (): Changed => ({ keys: new Set(), given: new Set(), selves: new Set(), has: new Map(), writes: new Set(), texts: new Set(), loose: new Set(), parts: new Set(), links: new Map() });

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
const THIS = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)this(?![\w$\u0080-\uffff])(?!\s*\??\.\s*[#A-Za-z_$\u0080-\uffff])/;
/** A name used whole: not by a key of its (`config.server`), nor as one. */
const WHOLE = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.\\s?)(${NAME})(?![\\w$\\u0080-\\uffff])(?!\\s*\\??\\.\\s*[A-Za-z_$\\u0080-\\uffff])`, "g");
/** The same of an object in another, by its keys: `config.side`. */
const WHOLE_PART = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.\\s?)(${NAME}(?:\\s*\\??\\.\\s*${NAME})+)(?![\\w$\\u0080-\\uffff]|\\s*\\??\\.\\s*[A-Za-z_$\\u0080-\\uffff])`, "g");
/** What gives the parts of the object after it another name. */
const PARTS = /(?:\.\.\.|[}\]]\s*=\s*|(?<![\w$\u0080-\uffff.])Object\s*\.\s*(?:values|entries|freeze)\s*\(\s*)$/;
/** What only reads the object after it. */
const READS = /(?:\.\.\.|(?<![\w$\u0080-\uffff.])(?:typeof|export\s+default)\s+|[}\]]\s*=\s*|(?<![\w$\u0080-\uffff.])(?:Object\s*\.\s*(?:keys|values|entries|freeze)|JSON\s*\.\s*stringify|console\s*\.\s*\w+)\s*\(\s*)$/;

/** The key each name of a pattern (masked, what is in its braces) is taken by; undefined when it has more than names. */
export function takenBy(pattern: string): Map<string, string> | undefined {
  const by = new Map<string, string>();
  for (const part of pattern.split(",")) {
    if (part.trim() === "") continue;
    const [, key, name = key] = new RegExp(`^\\s*(${NAME})(?:\\s*:\\s*(${NAME}))?\\s*$`).exec(part) ?? [];
    if (key === undefined) return undefined;
    by.set(name!, key);
  }
  return by;
}
/** `{ side, …`, `{ side: …`: a key of an object, and its value when it is only a name. */
const ENTRY = new RegExp(`\\s*(${NAME})\\s*(:|(?=[,}]))`, "y");
const NAMED = new RegExp(`\\s*(${PATH})\\s*(?=[,;)}]|$)`, "y");
const SPREAD = new RegExp(`\\s*\\.\\.\\.\\s*(${PATH})\\s*(?=[,}])`, "y");
const OPENS = /\s*(?:Object\s*\.\s*freeze\s*)?\(/y;
/** The objects a value (masked) holds by their names, each by where it is, with its keys there: `config` at "", `side` at `a.side` of `{ a: { side } }`; what is in one, at `*` (`{ ...config }`). */
function heldIn(masked: string, from: number): Map<number, string[]> {
  const held: [at: number, keys: string[]][] = [];
  const at = (re: RegExp, i: number) => ((re.lastIndex = i), re.exec(masked));
  /** reads the value at `i`, and gives where it ends (undefined: it is more than a name or an object) */
  const value = (i: number, keys: string[]): number | undefined => {
    const open = at(OPENS, i);
    const inner = i + (open?.[0].length ?? 0);
    const name = at(NAMED, inner);
    let end: number | undefined;
    if (name !== null) {
      // (a frozen one is changed by no name)
      if (open !== null && open[0].includes("freeze")) return undefined;
      held.push([inner + name[0].indexOf(name[1]!), keys]), (end = inner + name[0].length);
    } else if (open !== null) end = value(inner, keys);
    else if (/\s*\{/y.test(masked.slice(i, i + 40))) end = object(masked.indexOf("{", i), keys);
    if (end === undefined || open === null) return end;
    const close = /\s*\)/y.exec(masked.slice(end, end + 40));
    return close === null ? undefined : end + close[0].length;
  };
  const object = (i: number, keys: string[]): number | undefined => {
    for (i++; ; i++) {
      const entry = at(ENTRY, i);
      if (entry !== null && entry[2] === "") held.push([i + entry[0].indexOf(entry[1]!), [...keys, entry[1]!]]);
      const spread = at(SPREAD, i);
      if (spread !== null) held.push([i + spread[0].indexOf(spread[1]!), [...keys, "*"]]);
      const had = held.length;
      const start = i + (entry?.[0].length ?? 0);
      let end = entry?.[2] === ":" ? value(start, [...keys, entry[1]!]) : undefined;
      if (end === undefined || !/^\s*[,}]/.test(masked.slice(end, end + 40))) {
        // (what is in it is not all of its value: `{ side: { a } && b }`)
        held.length = had;
        let depth = 0;
        for (end = start; end < masked.length; end++)
          if ("([{".includes(masked[end]!)) depth++;
          else if (depth === 0 && ",}".includes(masked[end]!)) break;
          else if (")]}".includes(masked[end]!)) depth--;
      }
      for (; end < masked.length && !",}".includes(masked[end]!); end++);
      if (end >= masked.length) return undefined;
      if (masked[end] === "}") return end + 1;
      i = end;
    }
  };
  const end = value(from, []);
  return end !== undefined && /^[\s;]*$/.test(masked.slice(end)) ? new Map(held) : new Map();
}
/** `const { side } = ` and `const side = `, before an object's name, and what ends it. */
const TAKES = /(?<![\w$\u0080-\uffff.])(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*$/;
const ANOTHER = new RegExp(`(?<![\\w$\\u0080-\\uffff.])(?:const|let|var)\\s+(${NAME})\\s*=\\s*$`);
const ENDS = /^\s*(?:[;,]|$)|^[^\S\n]*\n\s*(?!(?:in|instanceof|as|satisfies)(?![\w$\u0080-\uffff]))[\w$\u0080-\uffff}]/;
/** What a `const` declares, before its value: names, and keys. */
const DECLARES = new RegExp(`(?<![\\w$\\u0080-\\uffff.])(?:const|let|var)(?:\\s+${NAME}|\\s*\\{([^{}]*)\\})(?=\\s*=)`, "g");

const linker = (links: Changed["links"]) => (a: string, b: string) => {
  for (const [x, y] of [[a, b], [b, a]] as const) links.set(x, (links.get(x) ?? new Set()).add(y));
};

/** What a module's own code may change, by its names. */
export function changedIn(source: string, { m: masks, items, imports }: Pick<Scan, "m" | "items" | "imports">): Changed {
  const names = new Set([...items.flatMap((it) => it.names), ...imports.flatMap((d) => [d.ns, ...d.named.map(([, l]) => l)])]);
  const [code, m] = withKeys(source, masks, (n) => names.has(n));
  const its = noChange();
  const { keys, given, selves, has, writes, texts, loose, parts, links } = its;
  const link = linker(links);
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
    const held = it.names.length === 1 ? heldIn(masked, /^\s*export\s+default\s/.exec(masked)?.[0].length ?? 0) : new Map<number, string[]>();
    /** whether an object there (`name`, or in another: `config.side`) is only given another name, which is written down */
    const goesBy = (name: string, at: number, end: number): boolean => {
      const keys = held.get(at);
      if (keys !== undefined) return link(keys.at(-1) === "*" ? `${name}.*` : name, [it.names[0]!, ...keys].join(".")), true;
      const before = masked.slice(Math.max(0, at - 300), at);
      if (!/=\s*$/.test(before) || !ENDS.test(masked.slice(end, end + 40))) return false;
      const other = ANOTHER.exec(before)?.[1];
      if (other !== undefined) return link(name, other), true;
      const taken = TAKES.exec(before);
      const by = taken === null ? undefined : takenBy(taken[1]!);
      for (const [n, key] of by ?? []) link(`${name}.${key}`, n);
      return by !== undefined;
    };
    // (a name that is declared is not used there)
    const declares = [...masked.matchAll(DECLARES)].filter((x) => x[1] === undefined || takenBy(x[1]) !== undefined).map((x) => [x.index, x.index + x[0].length] as const);
    let next = 0;
    for (const x of masked.matchAll(WHOLE)) {
      while (next < declares.length && declares[next]![1] <= x.index) next++;
      if (next < declares.length && declares[next]![0] <= x.index) continue;
      const [before, after] = [masked.slice(0, x.index), masked.slice(x.index + x[0].length)];
      // (`export default config`: the word)
      if (it.eq !== undefined && it.names.length === 1) has.set(it.names[0]!, (has.get(it.names[0]!) ?? new Set()).add(x[1]!));
      if (goesBy(x[1]!, x.index, x.index + x[0].length)) continue;
      if (PARTS.test(before.slice(-60))) parts.add(x[1]!);
      if (x[1] !== "default" && !given.has(x[1]!) && !READS.test(before.slice(-60)) && !(/^\s*:/.test(after) && /[{,]\s*$/.test(before.slice(-60)))) given.add(x[1]!);
    }
    for (const x of masked.matchAll(WHOLE_PART)) {
      const before = masked.slice(Math.max(0, x.index - 60), x.index);
      if (goesBy(pathIn(x[1]!), x.index, x.index + x[0].length)) continue;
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

/** A module's namespace (`import * as config`), as a name of its own: an object with its exports in it. */
const SPACE = "*";
/** Whose an export is: the module that declares it and its name there, through those that give it on (`member`: a key of it, or of the namespace it is; one in another as `side.isServer`). A namespace itself: SPACE. */
export function originOf(from: string, spec: string, name: string, member: string | undefined, files: Files, seen: string[] = []): { path: string; local: string; member?: string } | undefined {
  const path = pathOf(spec, from, files);
  const key = `${path}\n${name}`;
  const read = path === undefined || seen.includes(key) ? undefined : fileOf(path, files)?.read;
  if (path === undefined || read === undefined || typeof read === "string") return undefined;
  const e = read.exports.get(name);
  const next = [...seen, key];
  const space = (from: string, spec: string) => {
    const path = pathOf(spec, from, files);
    return path === undefined ? undefined : { path, local: SPACE };
  };
  if (e?.kind === "local") {
    // (`import { db } from "./db"; export { db }`)
    const d = read.declared.has(e.local) ? undefined : read.imports.find((d) => d.ns === e.local || d.named.some(([, l]) => l === e.local));
    if (d === undefined) return { path, local: e.local, member };
    return d.ns !== e.local ? originOf(path, d.spec, d.named.find(([, l]) => l === e.local)![0], member, files, next) : member === undefined ? space(path, d.spec) : originOf(path, d.spec, ...firstOf(member), files, next);
  }
  if (e?.kind === "re") return originOf(path, e.spec, e.name, member, files, next);
  if (e !== undefined) return member === undefined ? space(path, e.spec) : originOf(path, e.spec, ...firstOf(member), files, next);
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
  const { keys, given, selves, has, writes, texts, loose, parts, links } = changed;
  const spaces = new Set<string>();
  const link = linker(links);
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
      // (a local, another name of an object: `const { side } = config` in a function)
      if (d === undefined && own.links.has(first)) return { path, local: first, inner };
      if (d === undefined) return undefined;
      const as = d.ns === first ? inner.shift() : d.named.find(([, l]) => l === first)![0];
      const at = as === undefined ? pathOf(d.spec, path, files) : undefined;
      const o = as === undefined ? at && { path: at, local: SPACE } : originOf(path, d.spec, as, undefined, files);
      if (!o) return undefined;
      if (o.local === SPACE) spaces.add(o.path);
      return { path: o.path, local: o.local, inner };
    };
    for (const [some, all] of [[own.given, given], [own.parts, parts]] as const)
      for (const n of some) {
        const o = originIn(n);
        if (o !== undefined) all.add(`${o.path}\n${[o.local, ...o.inner].join(".")}`);
      }
    for (const [a, its] of own.links)
      for (const b of its) {
        const [x, y] = [originIn(a), originIn(b)].map((o) => o && `${o.path}\n${[o.local, ...o.inner].join(".")}`);
        if (x !== undefined && y !== undefined) link(x, y);
        // (another name of what is not read: a package's)
        else if (x !== undefined) x.endsWith(".*") ? parts.add(x.slice(0, -2)) : given.add(x);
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
  // (a namespace used whole: what is done to what is in it is done to the module's exports)
  for (const path of spaces) {
    const names = new Set<string>();
    const inside = (at: string, seen: string[]) => {
      const read = seen.includes(at) ? undefined : fileOf(at, files)?.read;
      if (read === undefined || typeof read === "string") return;
      for (const n of read.exports.keys()) names.add(n);
      for (const spec of read.stars) inside(pathOf(spec, at, files) ?? "", [...seen, at]);
    };
    inside(path, []);
    for (const n of names) {
      const o = originOf(path, path, n, undefined, files);
      if (o !== undefined) link(`${path}\n${SPACE}.${n}`, `${o.path}\n${o.local}`);
      if (o?.local === SPACE) spaces.add(o.path);
    }
  }
  for (const [n, its] of has) if ([...its].some((x) => selves.has(x))) given.add(n);
  return (files.changed = changed);
}

/** The objects that `member` of `object` goes by, each with the key taken of it: `side.isServer` of `env` is `side` of `env`, and `isServer` of `env.side`. */
const stepsOf = (object: string, member: string) => member.split(".").map((key, i, keys) => ({ of: [object, ...keys.slice(0, i)].join("."), key }));

/** An object's name, "path\nconfig.side", and those it is in: "path\nconfig". */
const around = (name: string): string[] => {
  const all = [name];
  for (let i = name.lastIndexOf("."); i > name.lastIndexOf("\n"); i = name.lastIndexOf(".", i - 1)) all.push(name.slice(0, i));
  return all;
};
/** The names an object goes by: `side`, and "config.side" with `config = { side }`. Undefined: there is no end of them. */
const namesOf = ({ links }: Changed, object: string): Set<string> | undefined => {
  const all = new Set([object]);
  // (a Set gives what is added to it on the way too)
  for (const n of all) {
    for (const of of around(n)) {
      for (const other of links.get(of) ?? []) all.add(other + n.slice(of.length));
      // (a copy is another object, with the same ones in it)
      if (of !== n) for (const other of links.get(`${of}.*`) ?? []) all.add(other.slice(0, -1) + n.slice(of.length + 1));
    }
    if (all.size > 200) return undefined;
  }
  return all;
};
/** Whether what has the object by a name, or one it is in, may change it. */
const isGiven = ({ given, parts }: Changed, name: string): boolean => around(name).some((n, i) => given.has(n) || (i > 0 && parts.has(n)));

/** Whether a key of an object may be changed. */
export const mayBeChanged = (changed: Changed, object: string, member: string): boolean =>
  stepsOf(object, member).some(({ of, key }) => {
    if (changed.keys.has(key)) return true;
    const names = namesOf(changed, of);
    return names === undefined || [...names].some((n) => isGiven(changed, n));
  });

/** The same of an object that the module at `path` declares, by the app's code. */
export function mayChange(path: string, local: string, member: string, files: Files): boolean {
  const all = changedBy(files);
  return all === undefined || mayBeChanged(all, `${path}\n${local}`, member);
}

/**
 * Whether the app's code does change it (#591): writes to the key by the object's name, or gives the object to a
 * function, or another name, and writes to that key of one. What only may change it (`read(env)`) does not count.
 */
export const isChanged = (changed: Changed, object: string, member: string): boolean => {
  const { writes, loose, texts } = changed;
  // (what is in an object that a function has, it has too)
  let has = false;
  return stepsOf(object, member).some(({ of, key }) => {
    const names = [...(namesOf(changed, of) ?? [of])];
    has ||= names.some((n) => isGiven(changed, n));
    // (`this.server = …` in a method of `env.side`'s is written down as `env`'s)
    return (has && loose.has(key)) || names.some((n) => writes.has(`${n}\n${key}`) || writes.has(`${around(n).at(-1)}\n${key}`) || (has && texts.has(`${n}\n${key}`)));
  });
};

/** The same of an object that the module at `path` declares. */
export function doesChange(path: string, local: string, member: string, files: Files): boolean {
  const all = changedBy(files);
  return all !== undefined && isChanged(all, `${path}\n${local}`, member);
}

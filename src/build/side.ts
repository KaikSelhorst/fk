// Which side a question is about: `if (isServer) db.on(…); else start()` (#566).
//
// Only a question whose answer in a page is certain, and another where there is no window, tells the server's code
// from the page's. It may be asked through a constant, a function that returns it, an object's key or an import of
// the app's: each is read for what it is worth on the two sides, and Bun works out the rest. `config.verbose` or
// `existsSync(…)` says nothing of whose the arms are, and the page is not to be given what it names.
//
// Bun answers `typeof window` before it reads the imports, and a constant after: `if (isServer) db.on(…)` left `db`'s
// module, and its key, in the page (#585). So the question a name stands for is written in its place, wherever it is
// used (see asWindow), by both of a build's readings of a module.
import { type Changed, changedIn, doesChange, fileOf, type Files, isChanged, mayBeChanged, mayChange, newFiles, originOf, takenBy, withKeys } from "./files";
import { reached } from "./kept";
import { armsOf, doing, type Either, eithersOf, type Item, neverRun, type Scan, scan, statementOf } from "./split";
import { ACTS, ofServer, SERVER } from "./whose";

type Loader = "tsx" | "ts" | "js";

/** What a name is worth, or what calling it gives, in a page and where there is no window, when it is not the same: written out (undefined: fk cannot tell). */
interface Worth {
  call: boolean;
  page: string | undefined;
  server: string | undefined;
  /** a key of an object that the app's code may change (see files.ts), or made with one: not to be asked in its place */
  changes?: boolean;
}
/** An export of a module's (`member`: a key of it, one in another as `side.isServer`). */
export interface Imported {
  (spec: string, name: string, member?: string): Worth | undefined;
  /** whether the app's code may change a key of an object the module declares */
  changes?(name: string, member: string): boolean;
  /** whether it does */
  changed?(name: string, member: string): boolean;
}

const NAME = "[A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*";
/** A name, and the keys after it. (`...isServer`: a name; `x.isServer`: a key) */
const USES = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(${NAME})((?:\\s*\\??\\.\\s*${NAME})*)`, "g");
const pathOf = (text: string) => text.replace(/[\s?]/g, "").split(".") as [string, ...string[]];
/** What writes to what is before it, or after it. */
const WRITTEN_TO = /^\s*(?:=(?![=>])|\+\+|--|(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)=)/;
const WRITES = /(?:\+\+|--|(?<![\w$\u0080-\uffff.])delete)\s*$/;
/** What takes a `!x` before it as another thing than `x`: `x.key`, `x[0]`, `x()`, `x ** 2`. */
const TAKES = /^\s*!?\s*(?:\??\.|[[(`]|\*\*)/;
/** A value written out as a text, a number, a yes or no. */
const PLAIN = /^(?:!0|!1|true|false|void 0|-?[\d.]+|"(?:[^"\\]|\\.)*")$/;
/** The question itself, and nothing else. */
const ASKS = /^\s*\(?\s*(?:typeof\s*\(?\s*(?:window|document)\s*\)?\s*[!=]==?\s*["'`]\s*["'`]|["'`]\s*["'`]\s*[!=]==?\s*typeof\s*\(?\s*(?:window|document)\s*\)?)\s*\)?\s*$/;
/** A function that takes nothing, up to what it returns. */
const RETURNS = new RegExp(`^\\s*(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>(?!\\s*\\{)|(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>|(?:export\\s+(?:default\\s+)?)?function(?:\\s+${NAME})?\\s*\\(\\s*\\)(?:\\s*:\\s*\\w+)?)\\s*(\\{)\\s*return(?![\\w$\\u0080-\\uffff]))`);
/** The same of a method, from its `(`. */
const METHOD = /^\s*\(\s*\)(?:\s*:\s*\w+)?\s*\{\s*return(?![\w$\u0080-\uffff])/;
/** What it returns, up to the function's end. */
const RETURNED = /^([^;{}]*);?\s*\}$/;
/** What is taken from an object, and what comes after the `=`: `const { isServer, ssr: s } = env`. */
const TAKEN = /^\s*(?:export\s+)?(?:(?:const|let|var)(?![\w$\u0080-\uffff])\s*)?\{([^{}]*)\}\s*=\s*/;
/** `const { side } = config`, `const side = config.side`: an object, or one in it, by another name; its type may be written, before the `=` or after (`as any`). */
const LOCAL = new RegExp(
  `(?<![\\w$\\u0080-\\uffff.])const(?:\\s*\\{([^{}]*)\\}|\\s+(${NAME}))(?:\\s*:[^=;()]*)?\\s*=\\s*(${NAME}(?:\\s*\\??\\.\\s*${NAME})*)` +
    `(?:[^\\S\\n]+(?:as|satisfies)[^\\S\\n](?![^;\\n]*[^\\w$](?:in|instanceof)[^\\w$])[\\w$\\u0080-\\uffff \\t.,:<>[\\]{}|"']*)?` +
    `(?=\\s*(?:[;,}]|$)|[^\\S\\n]*\\n\\s*(?!(?:in|instanceof|as|satisfies)(?![\\w$\\u0080-\\uffff]))[\\w$\\u0080-\\uffff}])`,
  "g",
);
const LITERAL = /^\$fk_is\((!0|!1|true|false|void 0|\{\}|\(\) => \{\}|-?[\d.]+|"(?:[^"\\]|\\.)*")\);?$/;

const writers = new Map<string, Bun.Transpiler>();
/** What writes a code as it is, but for the names of `define` (an app asks with the same few, in most modules). */
function writes(loader: Loader, define: Record<string, string>): Bun.Transpiler {
  const key = loader + JSON.stringify(define);
  let t = writers.get(key);
  if (t === undefined) {
    if (writers.size > 200) writers.clear();
    writers.set(key, (t = new Bun.Transpiler({ loader, define: { ...define, "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false })));
  }
  return t;
}

/**
 * `js` with what is known in it worked out. `window` and the others are a `{}` there, a function `() => {}`: Bun
 * does not say what they are compared to nothing, nor what `{}` is, and a text in their place would be a wrong
 * answer (`typeof document.createElement`). Two of them compared are not told.
 */
function folded(js: string): string {
  for (;;) {
    const out = reached(js).trim();
    js = out
      .replace(/typeof \{\}(?![.[(?])/g, '"object"')
      .replace(/(?:\{\}|\(\(\) => \{\}\)) ([!=])==? (?:void 0|null)(?![\w$.[(?])/g, (_, is) => String(is === "!"))
      .replace(/(?<=\(|&& |\|\| |\? |: )(?:\{\}|\(\(\) => \{\}\)) && /g, "");
    if (js === out) return out;
  }
}

/** What an object may be in: `( … )`, `Object.freeze( … )`. */
const AROUND = /^\s*(?:Object\s*\.\s*freeze\s*(?:<[^(){}]*>\s*)?)?\(/;
/** A key, up to its value: `isServer:`, a text (`"isServer":`, `["isServer"]:`, blank in the masked code), its name alone, which is its value too, or a method. */
const KEY = new RegExp(`^\\s*(?:(\\.\\.\\.)|([\\w$\\u0080-\\uffff]+)\\s*:|\\[?\\s*(["'\`]) *\\3\\s*\\]?\\s*:|(${NAME})\\s*$|((?:(?:get|set|async)\\s+|\\*\\s*)*)(${NAME})\\s*(?=\\())`);

/** Where a value is: a key's, what a `...` spreads, or a method or a getter, from its `(`. */
interface Place {
  from: number;
  to: number;
  as: "value" | "spread" | "method" | "get";
}
/** Where a key's value is in the object that starts at `from` in `m` (`code` masked), and where that ends. What says nothing of the key, and may be it, comes undefined: `[name]: true`. */
function keyOf(code: string, m: string, from: number, to: number, key: string): { end: number; is: Place | undefined } | undefined {
  let is: Place | undefined;
  for (let i = from, depth = 0, start = from + 1; i < to; i++) {
    if ("([{".includes(m[i]!)) depth++;
    else if (")]}".includes(m[i]!)) depth--;
    if (depth === 0 || (depth === 1 && m[i] === ",")) {
      // (the `,` of a type: `{ side: x as Record<string, boolean> }`)
      const type = depth === 0 ? undefined : /(?<![\w$\u0080-\uffff.])(?:as|satisfies)(?![\w$\u0080-\uffff])[^]*$/.exec(m.slice(start, i))?.[0].replace(/=>/g, "");
      if (type !== undefined && type.split("<").length > type.split(">").length) continue;
      const [all = "", rest, name, quote, alone, kind, method] = KEY.exec(m.slice(start, i)) ?? [];
      const at = start + all.length;
      if (rest !== undefined) is = { from: at, to: i, as: "spread" };
      else if (all === "") is = m.slice(start, i).trim() === "" ? is : undefined;
      else if (method === key) is = kind === "" ? { from: at, to: i, as: "method" } : /^get\s+$/.test(kind!) ? { from: at, to: i, as: "get" } : undefined;
      else if ((quote === undefined ? (name ?? alone) : code.slice(start + all.indexOf(quote) + 1, start + all.lastIndexOf(quote))) === key) is = { from: alone === undefined ? at : start, to: i, as: "value" };
      if (depth === 0) return { end: i + 1, is };
      start = i + 1;
    }
  }
  return undefined;
}

interface Edit {
  from: number;
  to: number;
  by: string;
}
/** A code with some of it written another way. */
function edited(code: string, edits: Edit[]): string {
  let [r, at] = ["", 0];
  for (const { from, to, by } of [...edits].sort((a, b) => a.from - b.from)) {
    // (a line break in it stays one)
    (r += code.slice(at, from) + by + "\n".repeat(Math.max(0, code.slice(from, to).split("\n").length - by.split("\n").length))), (at = to);
  }
  return r + code.slice(at);
}

/** What the questions of a module (`code`, read by scan) answer. */
export function sidesOf(source: string, { m: masks, items, declared, imports }: Pick<Scan, "m" | "items" | "declared" | "imports">, loader: Loader, imported: Imported) {
  const known = new Map<string, Worth | undefined>();
  const taken = new Set(imports.flatMap((d) => [...d.named.map(([, l]) => l), ...(d.ns === undefined ? [] : [d.ns])]));
  const own = (n: string) => declared.has(n) || taken.has(n);
  const [code, m] = withKeys(source, masks, own);

  /** `text` as Bun writes it, with what it names written out, for each side; `masked`: it, masked */
  const written = (text: string, masked: string, as: (e: string) => string) => {
    const define: Record<string, string> = {};
    const worth: Worth[] = [];
    const names: string[] = [];
    for (const [, name, keys] of masked.matchAll(USES)) {
      const is = told(name!, keys!);
      if (is !== undefined) define[(names[worth.length] = is.path)] = `$fk_v${worth.push(is.worth) - 1}_`;
    }
    for (const n of ["window", "document"]) {
      if (!own(n)) define[n] = `$fk_${n}`;
      if (!own("globalThis")) define[`globalThis.${n}`] = `$fk_${n}`;
    }
    const js = writes(loader, define).transformSync(as(`${text}\n`));
    return (side?: "page" | "server") => {
      if (side === undefined) return js;
      const there = side === "page";
      return js
        .replace(/(?<![\w$\u0080-\uffff.])Boolean\(/g, (all) => (own("Boolean") ? all : "!!("))
        .replace(/\$fk_window\??\.document(?![\w$\u0080-\uffff])/g, "$fk_document")
        .replace(/\$fk_document\??\.(createElement|documentElement)(?![\w$\u0080-\uffff.[(?])/g, (all, key) => (!there ? all : key === "createElement" ? "(() => {})" : "({})"))
        .replace(/typeof Bun(?![\w$\u0080-\uffff.[(?])/g, (all) => (own("Bun") ? all : there ? '"undefined"' : '"object"'))
        .replace(/(["'])(?:window|document)\1 in globalThis(?![\w$\u0080-\uffff.[(?])/g, (all) => (own("globalThis") ? all : String(there)))
        .replace(/\$fk_(?:window|document)(?![\w$\u0080-\uffff.[(])/g, there ? "({})" : "(void 0)")
        .replace(/\$fk_v(\d+)_(\(\))?/g, (_, i, call) => {
          const w = worth[i]!;
          // (one that cannot be told there is its name again: a page may run it)
          return w[side] === undefined || w.call !== (call !== undefined) ? `${names[i]}${call ?? ""}` : `(${w[side]})`;
        });
    };
  };
  const worthOf = (text: string, masked: string): { page?: string; server?: string } => {
    const of = written(text, masked, (e) => `$fk_is((${e}));`);
    const value = (side: "page" | "server") => LITERAL.exec(folded(of(side)))?.[1];
    return { page: value("page"), server: value("server") };
  };

  /** What a name of the module's is worth, or a key of it (`side.isServer`: of an object in it). */
  const of = (name: string, member?: string): Worth | undefined => {
    const key = `${name}.${member ?? ""}`;
    // (one that names itself is not told)
    if (!known.has(key)) known.set(key, undefined), known.set(key, read(name, member));
    return known.get(key);
  };
  const read = (name: string, member?: string): Worth | undefined => {
    const d = imports.find((d) => d.ns === name || d.named.some(([, l]) => l === name));
    if (d !== undefined) {
      if (d.ns !== name) return imported(d.spec, d.named.find(([, l]) => l === name)![0], member);
      const [first, ...inner] = member?.split(".") ?? [];
      return first === undefined ? undefined : imported(d.spec, first, inner.length === 0 ? undefined : inner.join("."));
    }
    const it = declared.get(name)?.length === 1 ? items[declared.get(name)![0]!]! : undefined;
    const taken = it === undefined || it.eq !== undefined ? null : TAKEN.exec(m.slice(it.start, it.end));
    if (it === undefined || (it.mutable && it.eq === undefined && taken === null) || (it.names.length !== 1 && taken === null) || (it.eq ?? 0) < 0) return undefined;
    let from = it.eq === undefined ? it.start : it.eq + 1;
    const value = it.eq === undefined && /^\s*export\s+default\s+(?!(?:async|function|class)(?![\w$\u0080-\uffff]))/.exec(m.slice(from, it.end));
    if (taken !== null) from += taken[0].length;
    else if (value) from += value[0].length;
    const end = from + m.slice(from, it.end).replace(/[\s;]+$/, "").length;
    let w: Worth | undefined;
    if (taken !== null) {
      const key = takenBy(taken[1]!)?.get(name);
      w = key === undefined ? undefined : inValue(from, end, [...key.split("."), ...(member?.split(".") ?? [])]);
    } else if (it.eq === undefined && !value && (member !== undefined || !RETURNS.test(m.slice(from, end)))) return undefined;
    else w = member === undefined ? worthIn({ from, to: end, as: "value" }) : inValue(from, end, member.split("."));
    if (w === undefined || (it.mutable && isWritten(it, name))) return undefined;
    if (member === undefined) return w;
    // (`config.server = true`: it is not what it was; nor when the app's code changes it another way)
    const path = [name, ...member.split(".")].map((n) => n.replace(/\$/g, "\\$")).join("\\s*\\??\\.\\s*");
    if ([...m.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff.])${path}(?![\\w$\\u0080-\\uffff])`, "g"))].some((x) => WRITTEN_TO.test(m.slice(x.index + x[0].length)) || WRITES.test(m.slice(0, x.index)))) return undefined;
    return changed(name, member) ? undefined : { ...w, changes: w.changes || changes(name, member) };
  };

  /** What a value, or what a function there returns, is worth: when it is not the same on the two sides. */
  const worthIn = ({ from, to, as }: Place): Worth | undefined => {
    const fn = as === "value" ? RETURNS.exec(m.slice(from, to)) : METHOD.exec(m.slice(from, to));
    if (fn === null && as !== "value") return undefined;
    if (fn !== null) {
      from += fn[0].length;
      if (as !== "value" || fn[1] !== undefined) to = from + (RETURNED.exec(m.slice(from, to).trimEnd())?.[1]?.length ?? -1);
    }
    // (most say nothing of the side, and are not parsed)
    if (to <= from || !asks(m.slice(from, to))) return undefined;
    try {
      const { page, server } = worthOf(code.slice(from, to), m.slice(from, to));
      // (the same on both: a setting. What a question answers must not change with it: `if (isServer && verbose)`)
      return page === server ? undefined : { call: fn !== null && as !== "get", page, server, changes: changing(m.slice(from, to)) };
    } catch {
      // (not told)
      return undefined;
    }
  };
  /** What a key is worth of the object that is there: written out, or by its name (`side`, `config.side`). */
  const inValue = (from: number, to: number, keys: string[]): Worth | undefined => {
    let at = from;
    for (let x; (x = AROUND.exec(m.slice(at, to))) !== null; ) at += x[0].length;
    at += /^\s*/.exec(m.slice(at, to))![0].length;
    const [key, ...inner] = keys as [string, ...string[]];
    const its = m[at] === "{" ? keyOf(code, m, at, to, key) : undefined;
    const named = its === undefined ? new RegExp(`^${NAME}(?:\\s*\\??\\.\\s*${NAME})*`).exec(m.slice(at, to))?.[0] : undefined;
    const end = its?.end ?? at + (named?.length ?? 0);
    if (end === at || (named !== undefined && !own(pathOf(named)[0])) || !isAll(from, at, end, to)) return undefined;
    if (named !== undefined) {
      const [name, ...path] = pathOf(named);
      return of(name, [...path, ...keys].join("."));
    }
    const is = its!.is;
    if (is === undefined || (is.as === "spread" ? false : inner.length > 0 && is.as !== "value")) return undefined;
    return is.as === "spread" ? inValue(is.from, is.to, keys) : inner.length > 0 ? inValue(is.from, is.to, inner) : worthIn(is);
  };
  /** Whether a value (`from` to `to`) is what is from `at` to `end` in it, the rest being parentheses, `Object.freeze()` and types. The parser tells, where there is any. */
  const isAll = (from: number, at: number, end: number, to: number): boolean => {
    const [before, after] = [code.slice(from, at), code.slice(end, to)];
    if ((m.slice(from, at) + m.slice(end, to)).trim() === "") return true;
    try {
      return /^\$fk_is\((?:\(|Object\.freeze\()*\$fk_it\)*;?$/.test(writes(loader, {}).transformSync(`$fk_is((${before}$fk_it${after}\n));\n`).trim());
    } catch {
      return false;
    }
  };
  /** What a name and the keys after it (`keys`, as written) are worth, by as many of them as say it; `path`: those, and `length`: of what is written. */
  const told = (name: string, keys: string): { path: string; length: number; worth: Worth } | undefined => {
    if (!own(name)) return undefined;
    for (let text = keys; text !== ""; text = text.slice(0, /\s*\??\.\s*[^.?]*$/.exec(text)!.index)) {
      const path = pathOf(name + text);
      const worth = of(name, path.slice(1).join("."));
      if (worth !== undefined) return { path: path.join("."), length: name.length + text.length, worth };
    }
    const worth = of(name);
    return worth && { path: name, length: name.length, worth };
  };

  /** Whether the module writes to what it declares with `let`. The parser tells: with another name given to the declaration, what is not a local's is free, and what a value cannot be put in place of is written to. */
  const isWritten = (it: Item, name: string): boolean => {
    const head = m.slice(it.start, it.eq ?? it.start + TAKEN.exec(m.slice(it.start, it.end))![0].length);
    const at = [...head.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff])${name.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`, "g"))].at(it.eq === undefined ? -1 : 0)?.index;
    if (at === undefined) return true;
    try {
      const free = writes(loader, { [name]: "true" }).transformSync(`${code.slice(0, it.start + at)}$fk_let${code.slice(it.start + at + name.length)}`);
      return writes("js", { [name]: "$fk_left" }).transformSync(free).includes("$fk_left");
    } catch {
      return true;
    }
  };

  let its: Changed | undefined;
  const changes = (name: string, member: string): boolean => {
    if (imported.changes !== undefined) return imported.changes(name, member);
    its ??= changedIn(code, { m, items, imports });
    return mayBeChanged(its, name, member);
  };
  /** (that key says nothing of the side) */
  const changed = (name: string, member: string): boolean => (imported.changed !== undefined ? imported.changed(name, member) : isChanged((its ??= changedIn(code, { m, items, imports })), name, member));
  /** Whether a code of the module's (masked) names a key that may be changed. */
  const changing = (masked: string): boolean =>
    [...masked.matchAll(USES)].some(([, name, keys]) => told(name!, keys!)?.worth.changes === true);

  /** Whether a code of the module's (masked) names something that is not the same on the two sides. */
  const asks = (masked: string): boolean =>
    /(?<![\w$\u0080-\uffff.])(?:window|document|globalThis|Bun)(?![\w$\u0080-\uffff])/.test(masked) || [...masked.matchAll(USES)].some(([, name, keys]) => told(name!, keys!) !== undefined);

  const answer = (from: number, to: number): boolean | undefined => {
    if (!asks(m.slice(from, to))) return undefined;
    try {
      const [yes, no] = ["", "!"].map((not) => written(code.slice(from, to), m.slice(from, to), (e) => `if (${not}(${e})) $fk_arm();`));
      const says = (side: "page" | "server") => (!folded(yes!(side)).includes("$fk_arm") ? false : !folded(no!(side)).includes("$fk_arm") ? true : undefined);
      const page = says("page");
      return page === undefined || page === says("server") ? undefined : page;
    } catch {
      return undefined;
    }
  };
  /** (a statement's is asked more than once) */
  const answers = new Map<string, boolean | undefined>();

  const inPage = (from: number, to: number): boolean | undefined => {
    const at = `${from} ${to}`;
    if (!answers.has(at)) answers.set(at, answer(from, to));
    return answers.get(at);
  };

  /** Where an item's statement (`text`, see statementOf) starts in the code. */
  const leadOf = (it: Item, text: string) => it.start - (text.length - (it.decl === undefined ? 0 : 1) - (it.end - it.start));
  /** The question, by what it answers in a page. With no `(` at its start: below a line that has no `;`, it would call what that ends with. */
  const asked = (says: boolean) => `!(typeof window ${says ? "===" : "!=="} "undefined")`;
  /** Whether a `(` there may go on with the line above it. */
  const goesOn = (at: number): boolean => {
    const above = m.slice(0, at).trimEnd();
    // (a regexp is blank in the masked code, as a comment is)
    const between = code.slice(above.length, at);
    return between.includes("\n") && (!/(?:[;{,([=+\-*%&|^~?:!<]|=>)$/.test(above) || between.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, "").trim() !== "");
  };
  /** Whether a page that asks a test does something besides, which is not to go with it: `say() && isServer`, and not `isServer && say()`, nor `existsSync(…) && isServer`. */
  const does = (from: number, to: number): boolean =>
    acts(from, to) && ![...m.slice(from, to).matchAll(USES)].some(([, n]) => (own(n!) ? imports.some((d) => ofServer(d.spec) && (d.ns === n || d.named.some(([, l]) => l === n))) : SERVER.includes(n!)));
  const acts = (from: number, to: number): boolean => {
    const x = armsOf(m, from, to);
    if (x !== null) {
      const says = inPage(...x.test);
      return acts(...x.test) || x.arms.some((arm, i) => (says === undefined || x.when[i] === says) && acts(...arm));
    }
    const masked = m.slice(from, to);
    const not = /^\s*!(?!=)/.exec(masked);
    if (not !== null) return acts(from + not[0].length, to);
    return ACTS.test(masked.replace(new RegExp(`(?<![\\w$\\u0080-\\uffff.])(${NAME})((?:\\s*\\??\\.\\s*${NAME})*)(\\s*\\(\\s*\\))?`, "g"), (all, name: string, keys: string, call?: string) => {
      if (/^(?:typeof|in|void|instanceof)$/.test(name) || (name === "Boolean" && !own(name))) return "!";
      const is = call === undefined ? undefined : told(name, keys);
      return is?.worth.call === true && is.length === name.length + keys.length ? "x" : all;
    }));
  };

  /** What a name stands for, asked in its place: a yes or no (`says`: in a page), or the value of each side. */
  const asking = ({ page, server }: Worth, apart: boolean): [says: boolean | undefined, by: string] => {
    const [no, yes] = [/^(?:!1|false)$/, /^(?:!0|true)$/];
    const says = no.test(page!) && yes.test(server!) ? false : yes.test(page!) && no.test(server!) ? true : undefined;
    return [says, says === undefined ? `(typeof window === "undefined" ? ${server} : ${page})` : apart ? `(${asked(says)})` : asked(says)];
  };
  /** `const { isServer, other } = env` inside a function, the object's name being from `at` to `to`: as `const { other } = env, isServer = …` (undefined: nothing of it asks). */
  const takenIn = (masked: string, at: number, to: number): Edit | undefined => {
    const x = /(?<![\w$\u0080-\uffff.])(?:const|let)\s*\{([^{}]*)\}\s*=\s*$/.exec(masked.slice(0, at));
    // (at the top of the file, `of` tells its names)
    if (x === null || !/^\s*(?:[;,}]|\n|$)/.test(masked.slice(to)) || !/[{(]/.test(masked.slice(0, x.index).replace(/^\s*export/, ""))) return undefined;
    const keys = takenBy(x[1]!);
    if (keys === undefined) return undefined;
    const [object, ...path] = pathOf(masked.slice(at, to));
    const its = [...keys].flatMap(([name, key]) => {
      const w = of(object, [...path, key].join("."));
      return w === undefined || w.changes || w.call || !PLAIN.test(w.page ?? "") || !PLAIN.test(w.server ?? "") ? [] : [{ name, by: asking(w, false)[1] }];
    });
    if (its.length === 0) return undefined;
    const left = [...keys].filter(([name]) => !its.some((i) => i.name === name)).map(([name, key]) => (name === key ? name : `${key}: ${name}`));
    return { from: x.index + x[0].indexOf("{"), to, by: `{ ${left.join(", ")} } = ${masked.slice(at, to)}${its.map(({ name, by }) => `, ${name} = ${by}`).join("")}` };
  };

  /** Where a code uses a name that stands for a question: `at` to `to` (`end`, with its call), as the parser is told of it (`key`). */
  interface Use {
    at: number;
    to: number;
    end: number;
    key: string;
    name: string;
    worth: Worth;
    taken?: Edit;
  }
  /** A name with the keys after it (`x`, see USES), when it stands for a question that nothing changes. */
  const useOf = (x: RegExpMatchArray, masked: string, is: ReturnType<typeof told>): Use | undefined => {
    if (is === undefined || is.worth.changes || !PLAIN.test(is.worth.page ?? "") || !PLAIN.test(is.worth.server ?? "")) return undefined;
    const to = x.index! + is.length;
    const call = /^\s*\(\s*\)/.exec(masked.slice(to));
    return is.worth.call === (call !== null) ? { at: x.index!, to, end: to + (call?.[0].length ?? 0), key: is.path, name: x[1]!, worth: is.worth } : undefined;
  };
  /** The questions in the place of those uses that are free in the code: not a local's of that name, a key or a type. */
  const asIs = (text: string, masked: string, found: Use[], lead: number): Edit[] => {
    if (found.length === 0) return [];
    const define = Object.fromEntries(found.map((u) => [u.key, "$fk_free"]));
    /** how many of them the parser finds (a local's are its own) */
    const count = (text: string) => writes(loader, define).transformSync(`${text}\n`).split("$fk_free").length - 1;
    /** `{ isServer }`: an object's, which has no place for a value (a template's `${isServer}` and JSX's `{isServer}` do) */
    const isShort = ({ at, end }: Use) => {
      if (!/[{,]\s*$/.test(masked.slice(0, at)) || !/^\s*[,}]/.test(masked.slice(end))) return false;
      try {
        return count(`${text.slice(0, at)}(0)${text.slice(end)}`) < 0;
      } catch {
        return true;
      }
    };
    try {
      const all = count(text);
      const without = [...found].sort((a, b) => b.at - a.at).reduce((t, u) => `${t.slice(0, u.at)}$fk_one${t.slice(u.to)}`, text);
      const free = all === found.length && count(without) === 0 ? found : found.filter((u) => count(`${text.slice(0, u.at)}$fk_one${text.slice(u.to)}`) === all - 1);
      return free.flatMap((u) => {
        const { at, end, name, worth } = u;
        if (u.taken !== undefined) return { from: lead + u.taken.from, to: lead + u.taken.to, by: u.taken.by };
        const [says, by] = asking(worth, TAKES.test(masked.slice(end)));
        if (isShort(u)) return { from: lead + at, to: lead + end, by: `${name}: ${by}` };
        return by.startsWith("(") && goesOn(lead + at) ? [] : { from: lead + at, to: lead + end, by };
      });
    } catch {
      // (its own error comes with the build)
      return [];
    }
  };
  /**
   * The same of an object that a function gives another name: `const { side } = config; if (side.isServer)`. With the
   * name declared as another one there, those that were it are free.
   */
  const usesOfLocals = (text: string, masked: string, lead: number): Edit[] =>
    [...masked.matchAll(LOCAL)].flatMap((d) => {
      const [all, pattern, whole, object] = d as unknown as [string, string | undefined, string | undefined, string];
      const [first, ...path] = pathOf(object) as [string, ...string[]];
      if (!own(first) || !/[{(]/.test(masked.slice(0, d.index).replace(/^\s*export/, ""))) return [];
      const names = whole !== undefined ? [[whole, undefined] as const] : [...(takenBy(pattern!) ?? [])];
      const from = d.index + all.search(/[\s{]/);
      return names.flatMap(([name, key]) => {
        // (the module has one of that name: it is free too)
        if (own(name)) return [];
        const object = [...path, ...(key === undefined ? [] : [key])];
        const found = [...masked.matchAll(USES)].flatMap((x): Use[] => {
          if (x[1] !== name || x.index < d.index + all.length) return [];
          for (let keys = x[2]!; keys !== ""; keys = keys.slice(0, /\s*\??\.\s*[^.?]*$/.exec(keys)!.index)) {
            const [, ...inner] = pathOf(name + keys);
            const worth = of(first, [...object, ...inner].join("."));
            const use = worth && useOf(x, masked, { path: [name, ...inner].join("."), length: name.length + keys.length, worth });
            if (use !== undefined) return [use];
          }
          return [];
        });
        // (one there that is not the function's: the page's own `name`)
        if (found.length === 0 || asIs(text, masked, found, lead).length > 0) return [];
        const head = all.slice(from - d.index, all.lastIndexOf("="));
        const at = from + head.search(new RegExp(`(?<![\\w$\\u0080-\\uffff])${name.replace(/\$/g, "\\$")}${whole === undefined ? "\\s*(?=[,}\\s]|$)(?!\\s*:)" : "(?![\\w$\\u0080-\\uffff])"}`));
        const by = whole === undefined && key === name ? `${name}: $fk_local` : "$fk_local";
        const more = by.length - name.length;
        const other = (t: string) => t.slice(0, at) + by + t.slice(at + name.length);
        return asIs(other(text), other(masked), found.map((u) => ({ ...u, at: u.at + more, to: u.to + more, end: u.end + more })), lead - more);
      });
    });
  /** Where an item's code uses a name that stands for a question, as itself: not a local of that name, a key or a type. */
  const uses = (it: Item): Edit[] => {
    const [text, masked] = [statementOf(code, it), statementOf(m, it)];
    const found: Use[] = [];
    for (const x of masked.matchAll(USES)) {
      const [, name, keys] = x;
      if (!own(name!) || it.names.includes(name!)) continue;
      const taken = takenIn(masked, x.index, x.index + x[0].length);
      if (taken !== undefined) found.push({ at: x.index, to: x.index + name!.length, end: x.index + name!.length, key: name!, name: name!, worth: { call: false, page: undefined, server: undefined }, taken });
      const use = useOf(x, masked, told(name!, keys!));
      if (use !== undefined) found.push(use);
    }
    const lead = leadOf(it, text);
    return [...asIs(text, masked, found, lead), ...usesOfLocals(text, masked, lead)];
  };

  /**
   * The `b` of each `a || b`, `a ?? b` and `a && b` that is `a` in a page, wherever it is in an item: it is asked for
   * where there is no window. `const w = globalThis.window || db.x`: `w` is the window, and not a yes or no, so no
   * question can be written in its place (`its`: those that are).
   */
  const spares = (it: Item, its: Edit[]): Edit[] => {
    const [text, masked] = [statementOf(code, it), statementOf(m, it)];
    if (!/\|\||\?\?|&&/.test(masked) || !asks(masked)) return [];
    const lead = leadOf(it, text);
    const trimmed = ([from, to]: [number, number]): [number, number] => [from + /^\s*/.exec(masked.slice(from, to))![0].length, from + masked.slice(from, to).trimEnd().length];
    const found = eithersOf(masked).filter(({ a, b, when }) => {
      const [test, [from, to]] = [masked.slice(...a), trimmed(a)];
      if (!asks(test) || ![...masked.slice(...b).matchAll(USES)].some(([, n]) => own(n!))) return false;
      // (Bun answers it by itself)
      if (ASKS.test(test) || its.some((e) => e.from <= lead + from && lead + to <= e.to && /^\(?!?\(typeof window [^?]*$/.test(e.by))) return false;
      const says = inPage(lead + a[0], lead + a[1]);
      return says !== undefined && says !== when && !changing(test);
    });
    if (found.length === 0) return [];
    /** whether they are the two of it: the parser reads the same with each in parentheses */
    const same = (some: Either[], open: string) => {
      const marks = some.flatMap(({ a, b, starts }) => [trimmed(a), trimmed(b)].flatMap(([from, to], i) => [{ at: from, by: i === 0 && starts ? open : "(" }, { at: to, by: ")" }]));
      let [r, at] = ["", 0];
      for (const x of marks.sort((a, b) => a.at - b.at)) (r += text.slice(at, x.at) + x.by), (at = x.at);
      try {
        return writes(loader, {}).transformSync(`${r}${text.slice(at)}\n`) === as;
      } catch {
        return false;
      }
    };
    /** whether what `a` names is the module's, or the page's: not a parameter's, or a local's */
    const free = ({ a }: Either) => {
      const names = [...masked.slice(...a).matchAll(USES)].filter(([, n]) => own(n!) || /^(?:window|document|globalThis|Bun)$/.test(n!));
      const define = Object.fromEntries(names.map(([, n]) => [n!, "$fk_free"]));
      const count = (text: string) => writes(loader, define).transformSync(`${text}\n`).split("$fk_free").length;
      const without = names.reduceRight((t, { index, 1: n }) => `${t.slice(0, a[0] + index)}$fk_one${t.slice(a[0] + index + n!.length)}`, text);
      return count(text) - count(without) === names.length;
    };
    let as: string;
    try {
      as = writes(loader, {}).transformSync(`${text}\n`);
      const right = (same(found, ";(") ? found : found.filter((x) => same([x], ";(") || same([x], "("))).filter(free);
      return right
        .filter(({ b }) => !right.some((o) => o.b !== b && o.b[0] <= b[0] && b[1] <= o.b[1]))
        .map(({ b: [from, end] }) => {
          const to = trimmed([from, end])[1];
          return { from: lead + from, to: lead + to, by: ` (typeof window === "undefined" ? (${text.slice(from, to).trim()}) : undefined)` };
        });
    } catch {
      // (its own error comes with the build)
      return [];
    }
  };

  /** An edit up to the end of the parentheses it starts in: `(env as any)` is read as `env`, at its start. */
  const whole = ({ from, to, by }: Edit): Edit => {
    const open = (text: string) => text.split("(").length - text.split(")").length;
    let left = open(masks.slice(from, to));
    for (; left > 0 && to < masks.length; to++) left -= +(masks[to] === ")") - +(masks[to] === "(");
    return { from, to, by };
  };
  /** Those of an item's edits whose `window` is the page's: not a parameter's, or a local's. */
  const itsWindow = (it: Item, edits: Edit[]): Edit[] => {
    const text = statementOf(code, it);
    if (edits.length === 0 || !/(?<![\w$\u0080-\uffff.])window(?![\w$\u0080-\uffff])/.test(statementOf(m, it).replace(/(?<![\w$\u0080-\uffff.])typeof\s+window(?![\w$\u0080-\uffff])/g, ""))) return edits;
    const lead = leadOf(it, text);
    const count = (some: Edit[], as: string) =>
      writes(loader, { window: "$fk_free" }).transformSync(`${edited(text, some.map(({ from, to, by }) => ({ from: from - lead, to: to - lead, by: by.replace("typeof window", `typeof ${as}`) })))}\n`).split("$fk_free").length;
    const all = (some: Edit[]) => count(some, "window") - count(some, "$fk_one") === some.length;
    try {
      return all(edits) ? edits : edits.filter((e) => all([e]));
    } catch {
      // (its own error comes with the build)
      return [];
    }
  };

  return {
    of,
    /**
     * The module's code with the question asked where a name stands for it, or where a statement asks it another way
     * (`!globalThis.window`): `if (typeof window === "undefined") db.on(…)`. Its lines are kept. The same code when
     * there is none, or `window` is another there (a parameter of that name…).
     */
    asWindow(): string {
      if (own("window") || /(?<![\w$\u0080-\uffff.])var\s+window(?![\w$\u0080-\uffff])/.test(m)) return source;
      const edits = items.flatMap((it) => {
        const tests = neverRun(m, doing(it), inPage, true)
          .filter(({ by, range }) => by !== undefined && !ASKS.test(m.slice(...range)) && !does(...range) && !changing(m.slice(...range)))
          // (an `if`'s has its parentheses in it)
          .map(({ range: [from, to], by }) => ({ from, to, by: by!.startsWith("(") ? `(typeof window ${by!.includes("true") ? "!==" : "==="} "undefined")` : asked(by!.includes("true")) }));
        const used = uses(it).filter((u) => !tests.some((t) => t.from <= u.from && u.to <= t.to));
        const its = [...tests, ...used];
        const spare = spares(it, its);
        return itsWindow(it, [...spare, ...its.filter((u) => !spare.some((t) => t.from <= u.from && u.to <= t.to))]);
      });
      return edited(source, edits.map(whole));
    },
    asks,
    does,
    /** What a page runs of a statement (`text`, and it masked), its constants' answers written in it wherever it asks, and `all` of it (undefined: it cannot be read). */
    run(text: string, masked: string): { page: string; all: string } | undefined {
      try {
        const js = written(text, masked, (e) => e);
        return { page: folded(js("page")), all: reached(js()) };
      } catch {
        return undefined;
      }
    },
    /** What a question of the module's (`code` from `from` to `to`) answers in a page: undefined when it is not certain, or does not depend on the side. */
    inPage,
  };
}

/** A module's code (see asWindow), and it read by scan; as it came when it is not read. */
export function askingWindow(code: string, loader: Loader, worth: Imported, read: Scan | string = scan(code, undefined, loader === "tsx")): { code: string; read: Scan | string } {
  if (typeof read === "string") return { code, read };
  const asked = sidesOf(code, read, loader, worth).asWindow();
  return asked === code ? { code, read } : { code: asked, read: scan(asked, undefined, loader === "tsx") };
}

/** What the exports of the app's modules that `path` imports are worth, read from their files (a build's: each once). */
export function importedBy(path: string, files: Files = newFiles([path])): Imported {
  const imported: Imported = (spec, name, member) => {
    const o = originOf(path, spec, name, member, files);
    const file = o === undefined ? null : fileOf(o.path, files);
    if (o === undefined || file === null || typeof file.read === "string") return undefined;
    return (file.sides ??= sidesOf(file.code, file.read, "js", importedBy(o.path, files))).of(o.local, o.member);
  };
  imported.changes = (name, member) => mayChange(path, name, member, files);
  imported.changed = (name, member) => doesChange(path, name, member, files);
  return imported;
}

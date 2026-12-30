// Which side a question is about: `if (isServer) db.on(…); else start()` (#566).
//
// Only a question whose answer in a page is certain, and another where there is no window, tells the server's code
// from the page's. It may be asked through a constant, a function that returns it, an object's key or an import of
// the app's: each is read for what it is worth on the two sides, and Bun works out the rest. `config.verbose` or
// `existsSync(…)` says nothing of whose the arms are, and the page is not to be given what it names.
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { reached } from "./kept";
import { type Scan, scan } from "./split";

type Loader = "tsx" | "ts" | "js";

/** What a name is worth, or what calling it gives, in a page and where there is no window, when it is not the same: written out (undefined: fk cannot tell). */
interface Worth {
  call: boolean;
  page: string | undefined;
  server: string | undefined;
}
/** An export of a module's (`member`: a key of it). */
export type Imported = (spec: string, name: string, member?: string) => Worth | undefined;

const NAME = "[A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*";
const USES = new RegExp(`(?<![\\w$\\u0080-\\uffff.])(${NAME})(?:\\s*(?:\\?\\.|\\.)\\s*(${NAME}))?`, "g");
/** A function that takes nothing, up to what it returns. */
const RETURNS = new RegExp(`^\\s*(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>(?!\\s*\\{)|(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>|(?:export\\s+(?:default\\s+)?)?function(?:\\s+${NAME})?\\s*\\(\\s*\\)(?:\\s*:\\s*\\w+)?)\\s*(\\{)\\s*return(?![\\w$\\u0080-\\uffff]))`);
const LITERAL = /^\$fk_is\((!0|!1|true|false|void 0|\{\}|\(\) => \{\}|-?[\d.]+|"(?:[^"\\]|\\.)*")\);?$/;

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

/** Where a key's value is in the object `m` has from `from` to `to`, masked; undefined when it has a `...` or no such key. */
function keyOf(m: string, from: number, to: number, key: string): [number, number] | undefined {
  from += /^\s*/.exec(m.slice(from, to))![0].length;
  if (m[from] !== "{") return undefined;
  let found: [number, number] | undefined;
  for (let i = from, depth = 0, start = from + 1; i < to; i++) {
    if ("([{".includes(m[i]!)) depth++;
    else if (")]}".includes(m[i]!)) depth--;
    if (depth === 0 || (depth === 1 && m[i] === ",")) {
      const [all, name] = /^\s*(\.\.\.|[\w$\u0080-\uffff]+(?=\s*:))\s*:?/.exec(m.slice(start, i)) ?? [];
      if (name === "...") return undefined;
      if (name === key) found = [start + all!.length, i];
      if (depth === 0) return /^\s*(?:as\s+const\s*)?$/.test(m.slice(i + 1, to)) ? found : undefined;
      start = i + 1;
    }
  }
  return undefined;
}

/** What the questions of a module (`code`, read by scan) answer. */
export function sidesOf(code: string, { m, items, declared, imports }: Pick<Scan, "m" | "items" | "declared" | "imports">, loader: Loader, imported: Imported) {
  const known = new Map<string, Worth | undefined>();
  const own = (n: string) => declared.has(n) || imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));

  /** `text` as Bun writes it, with what it names written out, for each side; `masked`: it, masked */
  const written = (text: string, masked: string, as: (e: string) => string) => {
    const define: Record<string, string> = {};
    const worth: Worth[] = [];
    const names: string[] = [];
    for (const [, name, member] of masked.matchAll(USES)) {
      if (!own(name!)) continue;
      for (const key of member === undefined ? [undefined] : [member, undefined]) {
        const w = of(name!, key);
        if (w === undefined) continue;
        define[(names[worth.length] = key === undefined ? name! : `${name}.${key}`)] = `$fk_v${worth.push(w) - 1}_`;
        break;
      }
    }
    for (const n of ["window", "document"]) {
      if (!own(n)) define[n] = `$fk_${n}`;
      if (!own("globalThis")) define[`globalThis.${n}`] = `$fk_${n}`;
    }
    const js = new Bun.Transpiler({ loader, define: { ...define, "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false }).transformSync(as(`${text}\n`));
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

  /** What a name of the module's is worth, or a key of it. */
  const of = (name: string, member?: string): Worth | undefined => {
    const key = `${name}.${member ?? ""}`;
    if (known.has(key)) return known.get(key);
    // (one that names itself is not told)
    known.set(key, undefined);
    let w: Worth | undefined;
    const d = imports.find((d) => d.ns === name || d.named.some(([, l]) => l === name));
    if (d !== undefined) w = d.ns !== name ? imported(d.spec, d.named.find(([, l]) => l === name)![0], member) : member === undefined ? undefined : imported(d.spec, member);
    else {
      const it = declared.get(name)?.length === 1 ? items[declared.get(name)![0]!]! : undefined;
      if (it === undefined || it.mutable || it.names.length !== 1 || (it.eq ?? 0) < 0) return undefined;
      let from = it.eq === undefined ? it.start : it.eq + 1;
      const value = it.eq === undefined && /^\s*export\s+default\s+(?!(?:async|function|class)(?![\w$\u0080-\uffff]))/.exec(m.slice(from, it.end));
      if (value) from += value[0].length;
      let end = from + m.slice(from, it.end).replace(/[\s;]+$/, "").length;
      const fn = RETURNS.exec(m.slice(from, end));
      if (fn !== null) {
        if (member !== undefined) return undefined;
        from += fn[0].length;
        if (fn[1] !== undefined) end = from + (/^([^;{}]*);?\s*\}$/.exec(m.slice(from, end))?.[1]?.length ?? -1);
      } else if (it.eq === undefined && !value) return undefined;
      else if (member !== undefined) {
        const at = keyOf(m, from, end, member);
        if (at === undefined) return undefined;
        [from, end] = at;
      }
      if (end <= from) return undefined;
      try {
        const { page, server } = worthOf(code.slice(from, end), m.slice(from, end));
        // (the same on both: a setting. What a question answers must not change with it: `if (isServer && verbose)`)
        w = page === server ? undefined : { call: fn !== null, page, server };
      } catch {
        // (not told)
      }
    }
    known.set(key, w);
    return w;
  };

  const answer = (from: number, to: number): boolean | undefined => {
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

  return {
    of,
    /** Whether a code of the module's (masked) names something that is not the same on the two sides. */
    asks: (masked: string): boolean => /(?<![\w$\u0080-\uffff.])(?:window|document|globalThis|Bun)(?![\w$\u0080-\uffff])/.test(masked) || [...masked.matchAll(USES)].some(([, name, member]) => own(name!) && ((member !== undefined && of(name!, member) !== undefined) || of(name!) !== undefined)),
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
    inPage(from: number, to: number): boolean | undefined {
      const at = `${from} ${to}`;
      if (!answers.has(at)) answers.set(at, answer(from, to));
      return answers.get(at);
    },
  };
}

/** What the exports of the app's modules that `path` imports are worth, read from their files. */
export function importedBy(path: string, seen: string[] = []): Imported {
  return (spec, name, member) => {
    try {
      const at = Bun.resolveSync(spec, dirname(path));
      const key = `${at}\n${name}`;
      const loader = /\.([cm]?[jt]s|[jt]sx)$/.exec(at)?.[1];
      if (loader === undefined || /[\\/]node_modules[\\/]/.test(at) || seen.includes(key)) return undefined;
      const code = new Bun.Transpiler({ loader: loader.endsWith("x") ? (loader as "tsx" | "jsx") : loader.includes("t") ? "ts" : "js", trimUnusedImports: true, define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(readFileSync(at, "utf8"));
      const s = scan(code);
      if (typeof s === "string") return undefined;
      const next = importedBy(at, [...seen, key]);
      const e = s.exports.get(name);
      if (e?.kind === "local") return sidesOf(code, s, "js", next).of(e.local, member);
      if (e?.kind === "re") return next(e.spec, e.name, member);
      if (e !== undefined) return e.kind === "ns" && member !== undefined ? next(e.spec, member) : undefined;
      for (const star of s.stars) {
        const w = next(star, name, member);
        if (w !== undefined) return w;
      }
    } catch {
      // (not told: its own error comes with the build)
    }
    return undefined;
  };
}

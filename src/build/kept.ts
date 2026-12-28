// What a module still runs as it loads in the browser, with a value that looks like a secret (#531).
//
// fk leaves out what only the server uses when it can tell whose it is (server-only.ts, server-exports.ts).
// `globalThis.db ??= connect({ key })`, or an export nobody imports, it cannot: the page may count on it to run.
// It stays, and the build says so where a text in it looks like a key. One in code a component uses is the app's
// to send, and one read from process.env is an error of its own.
import { mask } from "./server-fns";
import { importsOf, scan, type Scan } from "./split";

/** What only a browser has. */
const BROWSER = ["window", "document", "navigator", "localStorage", "sessionStorage", "location", "history", "customElements", "matchMedia"];
const PROBE = "fk:probe";

/**
 * Which of `names` the code names, by Bun's parser: each an import, the ones it keeps are used. An option of that
 * name (`{ location: "eu" }`), a local or a parameter is no use of it.
 */
export function named(code: string, names: string[], loader: "tsx" | "ts" | "js"): Set<string> {
  if (names.length === 0 || code.trim() === "") return new Set();
  const out = new Bun.Transpiler({ loader, trimUnusedImports: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(`import { ${names.join(", ")} } from "${PROBE}";\n${code}`);
  return new Set(importsOf(out).flatMap((d) => (d.spec === PROBE ? d.named.map(([, l]) => l) : [])));
}

/** The test that says "on the server" (`typeof window === "undefined"`), as Bun writes it: it names the browser's, and is not for it. */
const ON_SERVER = new RegExp(`(?<![\\w$\\u0080-\\uffff.])typeof (?:${BROWSER.join("|")}) ===? (["'\`])undefined\\1|(["'\`])undefined\\2 ===? typeof (?:${BROWSER.join("|")})(?![\\w$\\u0080-\\uffff])`, "g");

/** Whether the code is for the browser only: it names what only a browser has (`if (typeof window !== "undefined")`), and not a name of the module's own (`own`). */
export function forBrowser(code: string, own: (name: string) => boolean, loader: "tsx" | "ts" | "js"): boolean {
  // (its text first: most name none, and are not parsed)
  const names = BROWSER.filter((n) => code.includes(n) && !own(n));
  if (names.length === 0) return false;
  if (/\btypeof\b/.test(code)) code = (asJavaScript(code, loader) ?? code).replace(ON_SERVER, "true");
  return named(code, names, loader).size > 0;
}

/** What a secret is called (`key: "…"`, `const token = "…"`). */
const NAMED = /secret|passw|pwd|token|credential|private|api_?key|access_?key|^key$|(?:^|_)pass$/i;
const PASS = /[a-z]Pass$/;

/**
 * A token that says by its start that it is secret (Stripe's, GitHub's, GitLab's, Slack's, AWS's, SendGrid's, npm's,
 * an AI provider's), and a private key. A key made to be public starts in none of these ways.
 */
const TOKEN =
  "(?:(?:[rs]k_(?:live|test)_|whsec_|gh[oprsu]_|github_pat_|glpat-|xox[a-z]-|xapp-)[\\w-]{10,}|sk-(?=[\\w-]*\\d)(?=[\\w-]*[A-Z])[\\w-]{32,}|npm_[A-Za-z\\d]{30,}|A[KS]IA[A-Z\\d]{16}|SG\\.[\\w-]{16,}\\.[\\w-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*)";
const SECRET = new RegExp(`^(?:[\\w+.-]+://[^/\\s:@]*:[^/\\s@]+@\\S+|${TOKEN})$`);
const HAS_SECRET = new RegExp(`://[^/\\s:@"'\`]*:[^/\\s@"'\`]+@|${TOKEN}`);

/** A URL with a password in it, a secret token or a private key, and nothing else: never the browser's to have, whoever uses it and whatever its name. */
export const isSecret = (text: string) => SECRET.test(text);

/** Whether `text`, given as `name`, looks like a secret: one by itself, a long random text, or one called so. */
export function looksSecret(text: string, name: string): boolean {
  if (/:\/\/[^/\s:@]*:[^/\s@]+@/.test(text) || isSecret(text)) return true;
  // (a key made to be public says it: Stripe's, PostHog's)
  if (/\s/.test(text) || /^(?:https?:|[./#]|pk_|phc_|\d{4}-\d\d-\d\d)/.test(text)) return false;
  if (NAMED.test(name) || PASS.test(name)) return text.length >= 6;
  return text.length >= 16 && /^[\w\-+/=.:]+$/.test(text) && /\d/.test(text) && /[a-z]/i.test(text);
}

/**
 * Whether a data file's value looks like a secret: less does than in code (a file of texts has a `password`,
 * "Password"; one of posts, ids). `login`: it is beside a host or a port, where a password with no digit is one too.
 */
export const dataSecret = (text: string, name: string, login = false) =>
  isSecret(text) || (/passw|pwd|secret|credential|private|(?:^|_)pass$/i.test(name) && (/\d/.test(text) || (login && text.toLowerCase() !== name.toLowerCase())) && looksSecret(text, "password"));

/** `code` as JavaScript, for what scan() cannot read (a namespace); undefined when Bun cannot either. */
export function asJavaScript(code: string, loader: "tsx" | "ts" | "js"): string | undefined {
  try {
    return new Bun.Transpiler({ loader, trimUnusedImports: loader !== "js", define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(code);
  } catch {
    return undefined;
  }
}

/** A name of the page's, where the code means the global: Bun's parser puts it there, in place of `window`. */
const GLOBAL = /\$fk_(window|document)(?![\w$\u0080-\uffff])/g;
const TYPEOF = /typeof \$fk_(?:window|document)(?![\w$\u0080-\uffff]|\s*(?:\??\.|\[|\())/g;

/** A module that asks `typeof window` or `typeof document`: as Bun writes it, and with the answer given. */
export interface Asked {
  code: string;
  /** `typeof window` as "object", and as "undefined" */
  page: string;
  server: string;
}

/** (its text first: most modules do not ask, and are not read) */
const asksWindow = (code: string) => /\btypeof\b/.test(code) && /\b(?:window|document)\b/.test(code);

/**
 * `typeof window` and `typeof document`, answered (undefined: the code does not ask). With "object", what they are
 * in a page, the minifier drops what is for the server (`if (typeof window === "undefined") connect(key)`), and
 * the secrets in it (#540). Read from what Bun writes, not from the text: it has one way to write them, whichever
 * the app's is (`typeof(window)`, a comment between), and tells the global from a local of that name (#544). `own`:
 * the names of the module `code` is a statement of.
 */
export function askWindow(code: string, loader: "tsx" | "ts" | "js", own: (name: string) => boolean = () => false): Asked | undefined {
  if (!asksWindow(code)) return undefined;
  let out: string;
  try {
    const names = ["window", "document"].filter((n) => !own(n)).map((n) => [n, `$fk_${n}`]);
    out = new Bun.Transpiler({ loader, define: { ...Object.fromEntries(names), "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false, autoImportJSX: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(code);
  } catch {
    // (its own error comes with the build)
    return undefined;
  }
  const as = (is?: string) => (is === undefined ? out : out.replace(TYPEOF, is)).replace(GLOBAL, "$1");
  const page = as('"object"');
  const plain = as();
  return page === plain ? undefined : { code: plain, page, server: as('"undefined"') };
}

/** `code` without what never runs (`if ("object" === "undefined")`, or what follows such a `return`). */
export const reached = (code: string) => new Bun.Transpiler({ loader: "js", minify: { syntax: true }, define: { "process.env.NODE_ENV": "process.env.NODE_ENV" } } as Bun.TranspilerOptions).transformSync(code);

/** An `if` that always leaves: what follows it never runs. */
const LEAVES = /\bif \((?:true\)|false\)\s*(?:;|\{\s*\})\s*else\b)\s*(?:\{[^{}]*)?\b(?:return|throw|break|continue)\b/;
const trimmed = (code: string) => new Bun.Transpiler({ loader: "js", trimUnusedImports: true, deadCodeElimination: true, define: { "process.env.NODE_ENV": "process.env.NODE_ENV" } }).transformSync(code);

/**
 * JavaScript without the branches never taken, and the imports only they used. Both of a build's readings of a module
 * ask this: what one leaves out, the other does not import (#544).
 */
export function live(code: string): string {
  const out = trimmed(code);
  // (only then: it also joins the declarations side by side, which the bundler then takes together)
  return LEAVES.test(out) ? trimmed(reached(out)) : out;
}

/** What Bun does not write again: a call's `@__PURE__`, by which the bundler drops what is unused, and an import's `with { type: "text" }`. */
const PURE = /\/\*\s*[@#]__PURE__\s*\*\/\s*(new\s+)?(?:(?!(?:async|await|class|function|import|new|yield)\b)([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*(?:\.[\w$\u0080-\uffff]+)*)|(?=\())/g;
const WITH = /(\bfrom\s*|\bimport\s*)(["'])([^"'\n]+)\2(\s*with\s*\{[^}]*\})/g;

/**
 * A module for the browser's build, without what it asks `typeof window` to run on the server only (#540), nor the
 * imports only that used: their module may not have them any more (see server-exports.ts). Written by Bun as a
 * whole: no statement is told from the next by its text (#547).
 */
export function forPage(code: string, loader: "tsx" | "ts" | "js"): string {
  if (!asksWindow(code)) return code;
  // (as code Bun does write, the names in it still used: `$fk_pure_0_[signal](0)`; put back as each was, as an
  // example in a text is the text's (#551))
  const withs: string[] = [];
  const pures: string[] = [];
  let m: string | undefined;
  const marked = code
    .replace(WITH, (all, from, q, spec, attributes, at: number) => ((m ??= mask(code, loader === "tsx"))[at] === code[at] ? `${from}${q}${spec}?fk_with_${withs.push(attributes) - 1}_${q}` : all))
    .replace(PURE, (all: string, made, name = "") => {
      const lead = all.slice(0, all.length - name.length);
      // (a line break may end what is before it, a `return`)
      return `${lead.includes("\n") ? "\n" : ""}${made ? "new " : ""}$fk_pure_${pures.push(lead) - 1}_${name && `[${name}]`}`;
    });
  const asked = askWindow(marked, loader);
  if (asked === undefined) return code;
  return live(asked.page)
    .replace(/(\n)?(\bnew )?\$fk_pure_(\d+)_(?:\[([\w$\u0080-\uffff.]+)\])?/g, (_, line = "", made = "", k, name = "") => {
      const lead = pures[k]!;
      return (lead.includes("\n") ? "" : line) + (lead.includes("new") ? "" : made) + lead + name;
    })
    .replace(/\?fk_with_(\d+)_(["'])/g, (_, k, q) => q + withs[Number(k)]);
}

/** What is left of a statement in a page, and of it where there is no window (undefined: it does not ask). */
export function eachSide(statement: string, loader: "tsx" | "ts" | "js", own: (name: string) => boolean): { page: string; server: string } | undefined {
  const asked = askWindow(statement, loader, own);
  if (asked === undefined) return undefined;
  try {
    return { page: reached(asked.page), server: reached(asked.server) };
  } catch {
    return undefined;
  }
}

/** Whether both sides name it: one only the page does is for the browser, one only the server does is not sent. */
export function onBoth(sides: { page: string; server: string } | undefined, name: string): boolean {
  if (sides === undefined) return true;
  const it = new RegExp(`(?<![\\w$\\u0080-\\uffff])${name.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`);
  return it.test(sides.page) && it.test(sides.server);
}

/** The items a module runs as it loads: its statements, and the constants with a call nothing uses (`used`: the browser's code imports the export). */
export function runsAtLoad({ m, items, exports, imports }: Scan, used: (name: string) => boolean): number[] {
  const own = new Set(["$fkServer", ...imports.filter((d) => /^fk(?:\/|$)/.test(d.spec)).flatMap((d) => d.named.map(([, l]) => l))]);
  const taken = new Set([...exports].flatMap(([name, e]) => (e.kind === "local" && (name === "default" || used(name)) ? [e.local] : [])));
  return items.flatMap((it, k) => {
    if (it.names.length === 0) return [k];
    if (it.pure || it.names.some((n) => taken.has(n) || items.some((o) => o.refs.has(n)))) return [];
    // (a signal, a server function)
    return it.eq !== undefined && it.eq >= 0 && own.has(/^\s*([\w$\u0080-\uffff]*)/.exec(m.slice(it.eq + 1, it.end))![1]!) ? [] : [k];
  });
}

/**
 * The lines of `source` with such a value, in what `code` (the module as the browser gets it) runs as it loads:
 * its statements, the constants nothing uses, and the functions these call. `used`: whether the browser's code
 * imports an export; `ran`: whether what another module runs as it loads names it.
 *
 * And of a secret by itself (see isSecret) in an object the page's code uses (`whole`): a component that reads
 * `config.title` is sent all of `config`.
 */
export function keptSecrets(code: string, source: string, loader: "tsx" | "ts" | "js", used: (name: string) => boolean, ran: (name: string) => boolean): { line: number | undefined; whole: boolean }[] {
  // (most modules have no such text: not read)
  let some = false;
  for (const x of code.matchAll(/(["'`])([^"'`\s]{6,})\1/g))
    if (looksSecret(x[2]!, /([\w$\u0080-\uffff]+)["']?\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(code.slice(Math.max(0, x.index - 60), x.index))?.[1] ?? "")) {
      some = true;
      break;
    }
  if (!some && !/["'`]-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(code)) return [];
  let a = scan(code);
  if (typeof a === "string") {
    code = asJavaScript(code, loader) ?? "";
    a = scan(code);
    if (typeof a === "string") return [];
  }
  const { m, items, declared, exports, imports } = a;
  const runs = runsAtLoad(a, used);
  for (const [name, e] of exports) if (e.kind === "local" && ran(name)) runs.push(...(declared.get(e.local) ?? []));
  const mine = (n: string) => declared.has(n) || imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));
  const seen = new Set<number>();
  const at = new Set<number>();
  const objects = new Set<number>();
  if (HAS_SECRET.test(code)) {
    const live = new Set<number>();
    const next = [...runs, ...[...exports].flatMap(([name, e]) => (e.kind === "local" && (name === "default" || used(name)) ? (declared.get(e.local) ?? []) : []))];
    for (let k = next.pop(); k !== undefined; k = next.pop()) {
      if (live.has(k)) continue;
      live.add(k);
      const { start, end, refs, names, decl } = items[k]!;
      const text = m.slice(start, end);
      const page = refs.size === 0 ? undefined : askWindow(decl === undefined ? code.slice(start, end) : `const ${code.slice(start, end)};`, loader, mine)?.page;
      const left = page === undefined ? undefined : reached(page);
      for (const r of refs) if (left === undefined || left.includes(r)) next.push(...(declared.get(r) ?? []));
      // (a text in a function is what the function shows, or sends, itself)
      if (names.length === 0 || /=>|\bfunction\b|\bclass\b/.test(text)) continue;
      for (const x of text.matchAll(/[{,]\s*(?:[\w$\u0080-\uffff]+|(["'])\s*\1)\s*:\s*(["'`])[^"'`]*?\2/g)) {
        const from = start + x.index + x[0].lastIndexOf(x[2]!, x[0].length - 2);
        if (isSecret(code.slice(from + 1, start + x.index + x[0].length - 1))) objects.add(from);
      }
    }
  }
  for (let k = runs.pop(); k !== undefined; k = runs.pop()) {
    if (seen.has(k)) continue;
    seen.add(k);
    const { start, end, refs } = items[k]!;
    const text = m.slice(start, end);
    // (masked: a text's quotes, blank between them)
    const texts = [...text.matchAll(/(["'`])[^"'`]*?\1/g)].flatMap((x) => {
      const from = start + x.index;
      const to = from + x[0].length;
      const name = /(?:([\w$\u0080-\uffff]+)|(["'])\s*\2)\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(text.slice(0, x.index));
      const key = name === null ? "" : (name[1] ?? code.slice(start + name.index + 1, start + name.index + name[0].lastIndexOf(name[2]!)));
      return looksSecret(code.slice(from + 1, to - 1), key) ? [{ from, to }] : [];
    });
    // (each text under a name of its own: Bun may write it another way, `${HOST}` as its value, an emoji as \u)
    let whole = items[k]!.decl === undefined ? "" : "const ";
    let last = start;
    texts.forEach(({ from, to }, i) => ((whole += `${code.slice(last, from)}"fk_text_${i}"`), (last = to)));
    whole += code.slice(last, end) + (items[k]!.decl === undefined ? "" : ";");
    const sides = eachSide(whole, loader, mine);
    try {
      if (forBrowser(sides?.server ?? whole, mine, sides === undefined ? loader : "js")) continue;
    } catch {
      // (not told: said)
    }
    for (const r of refs) if (onBoth(sides, r)) runs.push(...(declared.get(r) ?? []));
    texts.forEach(({ from }, i) => onBoth(sides, `fk_text_${i}`) && at.add(from));
  }
  // the file's lines are the code's, but where Bun wrote the module again: then the text itself, found in the file
  const same = code.split("\n").length === source.split("\n").length;
  const lineOf = (from: number) => {
    const i = same ? from : source.indexOf(code.slice(from + 1, mask(code, false).indexOf(code[from]!, from + 1)));
    return i === -1 ? undefined : (same ? code : source).slice(0, i).split("\n").length;
  };
  const lines = new Map<number | undefined, boolean>();
  for (const from of objects) lines.set(lineOf(from), true);
  for (const from of at) lines.set(lineOf(from), false);
  return [...lines].map(([line, whole]) => ({ line, whole })).sort((x, y) => (x.line ?? 0) - (y.line ?? 0));
}

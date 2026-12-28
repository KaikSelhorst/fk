// What a module still runs as it loads in the browser, with a value that looks like a secret (#531).
//
// fk leaves out what only the server uses when it can tell whose it is (server-only.ts, server-exports.ts).
// `globalThis.db ??= connect({ key })`, or an export nobody imports, it cannot: the page may count on it to run.
// It stays, and the build says so where a text in it looks like a key. One in code a component uses is the app's
// to send, and one read from process.env is an error of its own.
import { mask } from "./server-fns";
import { importsOf, scan } from "./split";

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

/** The test that says "on the server" (`typeof window === "undefined"`): it names the browser's, and is not for it. */
const ON_SERVER = new RegExp(`(?<![\\w$.])typeof\\s+(?:${BROWSER.join("|")})\\s*===?\\s*(["'])undefined\\1|(["'])undefined\\2\\s*===?\\s*typeof\\s+(?:${BROWSER.join("|")})(?![\\w$])`, "g");

/** Whether the code is for the browser only: it names what only a browser has (`if (typeof window !== "undefined")`), and not a name of the module's own (`own`). */
export function forBrowser(code: string, own: (name: string) => boolean, loader: "tsx" | "ts" | "js"): boolean {
  code = code.replace(ON_SERVER, "true");
  // (its text first: most name none, and are not parsed)
  return named(code, BROWSER.filter((n) => code.includes(n) && !own(n)), loader).size > 0;
}
/** What a secret is called (`key: "…"`, `const token = "…"`). */
const NAMED = /secret|passw|pwd|token|credential|private|api_?key|access_?key|^key$|(?:^|_)pass$/i;
const PASS = /[a-z]Pass$/;

/** Whether `text`, given as `name`, looks like a secret: a URL with a password, a long random text, or one called so. */
export function looksSecret(text: string, name: string): boolean {
  if (/:\/\/[^/\s:@]*:[^/\s@]+@/.test(text)) return true;
  // (a key made to be public says it: Stripe's, PostHog's)
  if (/\s/.test(text) || /^(?:https?:|[./#]|pk_|phc_|\d{4}-\d\d-\d\d)/.test(text)) return false;
  if (NAMED.test(name) || PASS.test(name)) return text.length >= 6;
  return text.length >= 16 && /^[\w\-+/=.:]+$/.test(text) && /\d/.test(text) && /[a-z]/i.test(text);
}

/** `code` as JavaScript, for what scan() cannot read (a namespace); undefined when Bun cannot either. */
export function asJavaScript(code: string, loader: "tsx" | "ts" | "js"): string | undefined {
  try {
    return new Bun.Transpiler({ loader, trimUnusedImports: loader !== "js", define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(code);
  } catch {
    return undefined;
  }
}

/** A name of the page's, where the code means the global: Bun's parser puts it there, in place of `window`. */
const GLOBAL = /\$fk_(window|document)(?![\w$])/g;
const TYPEOF = /typeof \$fk_(?:window|document)(?![\w$]|\s*(?:\??\.|\[|\())/g;

/** A module that asks `typeof window` or `typeof document`: as Bun writes it, and with the answer given. */
export interface Asked {
  code: string;
  /** `typeof window` as "object", and as "undefined" */
  page: string;
  server: string;
}

/**
 * `typeof window` and `typeof document`, answered (undefined: the code does not ask). With "object", what they are
 * in a page, the minifier drops what is for the server (`if (typeof window === "undefined") connect(key)`), and
 * the secrets in it (#540). Read from what Bun writes, not from the text: it has one way to write them, whichever
 * the app's is (`typeof(window)`, a comment between), and tells the global from a local of that name (#544). `own`:
 * the names of the module `code` is a statement of.
 */
export function askWindow(code: string, loader: "tsx" | "ts" | "js", own: (name: string) => boolean = () => false): Asked | undefined {
  if (!/\btypeof\b/.test(code) || !/\b(?:window|document)\b/.test(code)) return undefined;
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

/**
 * A module for the browser's build, without what it asks `typeof window` to run on the server only (#540). Only the
 * statements that ask are written again: Bun writes none of the `@__PURE__` the bundler drops what is unused by.
 */
export function forPage(code: string, loader: "tsx" | "ts" | "js"): string {
  const asked = askWindow(code, loader);
  if (asked === undefined) return code;
  const a = scan(code);
  if (typeof a === "string") return reached(asked.page);
  const own = (n: string) => a.declared.has(n) || a.imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));
  let out = "";
  let last = 0;
  for (const { start, end, decl } of a.items) {
    const text = code.slice(start, end);
    const page = askWindow(decl === undefined ? text : `const ${text};`, loader, own)?.page;
    if (page === undefined) continue;
    // (JSX fk did not compile, which imports its runtime)
    if (/^import .*jsx-(?:dev-)?runtime"/m.test(page)) return reached(asked.page);
    const left = reached(page).trim();
    out += code.slice(last, start) + (decl === undefined ? `;${left}` : left.replace(/^const /, "").replace(/;$/, ""));
    last = end;
  }
  return out + code.slice(last);
}

/** A value found by keptSecrets: its text, and its line in the file (undefined: not found there). */
export interface Kept {
  text: string;
  line: number | undefined;
}

/** What is left of an item where there is no window (undefined: it does not ask). */
function asOnServer(item: string, declares: boolean, loader: "tsx" | "ts" | "js"): string | undefined {
  const asked = askWindow(declares ? `const ${item};` : item, loader);
  if (asked === undefined) return undefined;
  try {
    return new Bun.Transpiler({ loader: "js", minify: { syntax: true } } as Bun.TranspilerOptions).transformSync(asked.server);
  } catch {
    return undefined;
  }
}

/**
 * The lines of `source` with such a value, in what `code` (the module as the browser gets it) runs as it loads:
 * its statements, the constants nothing uses, and the functions these call. `used`: whether the browser's code
 * imports an export.
 */
export function keptSecrets(code: string, source: string, loader: "tsx" | "ts" | "js", used: (name: string) => boolean): Kept[] {
  // (most modules have no such text: not read)
  let some = false;
  for (const x of code.matchAll(/(["'`])([^"'`\s]{6,})\1/g))
    if (looksSecret(x[2]!, /([\w$]+)["']?\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(code.slice(Math.max(0, x.index - 60), x.index))?.[1] ?? "")) {
      some = true;
      break;
    }
  if (!some) return [];
  let a = scan(code);
  if (typeof a === "string") {
    code = asJavaScript(code, loader) ?? "";
    a = scan(code);
    if (typeof a === "string") return [];
  }
  const { m, items, declared, exports, imports } = a;
  const own = new Set(["$fkServer", ...imports.filter((d) => /^fk(?:\/|$)/.test(d.spec)).flatMap((d) => d.named.map(([, l]) => l))]);
  const taken = new Set([...exports].flatMap(([name, e]) => (e.kind === "local" && (name === "default" || used(name)) ? [e.local] : [])));
  const runs = items.flatMap((it, k) => {
    if (it.names.length === 0) return [k];
    if (it.pure || it.names.some((n) => taken.has(n) || items.some((o) => o.refs.has(n)))) return [];
    // (a signal, a server function)
    return it.eq !== undefined && it.eq >= 0 && own.has(/^\s*([\w$]*)/.exec(m.slice(it.eq + 1, it.end))![1]!) ? [] : [k];
  });
  const mine = (n: string) => declared.has(n) || imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));
  const seen = new Set<number>();
  const at = new Set<number>();
  for (let k = runs.pop(); k !== undefined; k = runs.pop()) {
    if (seen.has(k)) continue;
    seen.add(k);
    const { start, end, refs } = items[k]!;
    const text = m.slice(start, end);
    const whole = code.slice(start, end);
    try {
      if (forBrowser(items[k]!.decl === undefined ? whole : `const ${whole};`, mine, loader)) continue;
    } catch {
      // (not told: said)
    }
    for (const r of refs) runs.push(...(declared.get(r) ?? []));
    // (`typeof window === "undefined" ? null : start(key)`: a text not there on the server is for the browser)
    const onServer = asOnServer(whole, items[k]!.decl !== undefined, loader);
    // (masked: a text's quotes, blank between them)
    for (const x of text.matchAll(/(["'`])[^"'`]*?\1/g)) {
      const from = start + x.index;
      const name = /(?:([\w$]+)|(["'])\s*\2)\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(text.slice(0, x.index));
      const key = name === null ? "" : (name[1] ?? code.slice(start + name.index + 1, start + name.index + name[0].lastIndexOf(name[2]!)));
      const value = code.slice(from + 1, from + x[0].length - 1);
      if (looksSecret(value, key) && (onServer === undefined || value.includes("\\") || onServer.includes(value))) at.add(from);
    }
  }
  // the file's lines are the code's, but where Bun wrote the module again: then the text itself, found in the file
  const same = code.split("\n").length === source.split("\n").length;
  const found = [...at].map((from): Kept => {
    const text = code.slice(from + 1, mask(code, false).indexOf(code[from]!, from + 1));
    const i = same ? from : source.indexOf(text);
    return { text, line: i === -1 ? undefined : (same ? code : source).slice(0, i).split("\n").length };
  });
  return found.sort((x, y) => (x.line ?? 0) - (y.line ?? 0));
}

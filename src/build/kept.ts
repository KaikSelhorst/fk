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

/** Whether the code is for the browser only: it names what only a browser has (`if (typeof window !== "undefined")`), and not a name of the module's own (`own`). */
export function forBrowser(code: string, own: (name: string) => boolean, loader: "tsx" | "ts" | "js"): boolean {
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

/**
 * The lines of `source` with such a value, in what `code` (the module as the browser gets it) runs as it loads:
 * its statements, the constants nothing uses, and the functions these call. `used`: whether the browser's code
 * imports an export.
 */
export function keptSecrets(code: string, source: string, loader: "tsx" | "ts" | "js", used: (name: string) => boolean): (number | undefined)[] {
  // (most modules have no such text: not read)
  let some = false;
  for (const x of code.matchAll(/(["'`])([^"'`\s]{6,})\1/g))
    if (looksSecret(x[2]!, /([\w$]+)["']?\s*[:=]\s*$/.exec(code.slice(Math.max(0, x.index - 60), x.index))?.[1] ?? "")) {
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
    // (masked: a text's quotes, blank between them)
    for (const x of text.matchAll(/(["'`])[^"'`]*?\1/g)) {
      const from = start + x.index;
      const name = /(?:([\w$]+)|(["'])\s*\2)\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(text.slice(0, x.index));
      const key = name === null ? "" : (name[1] ?? code.slice(start + name.index + 1, start + name.index + name[0].lastIndexOf(name[2]!)));
      if (looksSecret(code.slice(from + 1, from + x[0].length - 1), key)) at.add(from);
    }
  }
  // the file's lines are the code's, but where Bun wrote the module again: then the text itself, found in the file
  const same = code.split("\n").length === source.split("\n").length;
  const lines = [...at].map((from) => {
    const text = code.slice(from + 1, mask(code, false).indexOf(code[from]!, from + 1));
    const i = same ? from : source.indexOf(text);
    return i === -1 ? undefined : (same ? code : source).slice(0, i).split("\n").length;
  });
  return [...new Set(lines)].sort((x, y) => (x ?? 0) - (y ?? 0));
}

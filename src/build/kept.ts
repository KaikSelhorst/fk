// What a module still runs as it loads in the browser, with a value that looks like a secret (#531).
//
// fk leaves out what only the server uses when it can tell whose it is (server-only.ts, server-exports.ts).
// `globalThis.db ??= connect({ key })`, or an export nobody imports, it cannot: the page may count on it to run.
// It stays, and the build says so where a text in it looks like a key. One in code a component uses is the app's
// to send, and one read from process.env is an error of its own.
import { mask } from "./server-fns";
import { EVAL, importsOf, scan, type Scan, statementOf } from "./split";

/** What only a browser has. */
export const BROWSER = ["window", "document", "navigator", "localStorage", "sessionStorage", "location", "history", "customElements", "matchMedia"];
const PROBE = "fk:probe";

/**
 * Which of `names` the code names, by Bun's parser: each an import, the ones it keeps are used. An option of that
 * name (`{ location: "eu" }`), a local or a parameter is no use of it. A name in an `eval`'s text is.
 */
export function named(code: string, names: string[], loader: "tsx" | "ts" | "js"): Set<string> {
  if (names.length === 0 || code.trim() === "") return new Set();
  const out = new Bun.Transpiler({ loader, trimUnusedImports: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(`import { ${names.join(", ")} } from "${PROBE}";\n${code}`);
  const found = new Set(importsOf(out).flatMap((d) => (d.spec === PROBE ? d.named.map(([, l]) => l) : [])));
  // (an eval's text is code: what has one names what is in its texts too. Bun's output has no comments)
  if (EVAL.test(out)) for (const n of names) if (new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${n.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`).test(out)) found.add(n);
  return found;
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
const STARTS =
  "(?:[rs]k_(?:live|test)_|whsec_|gh[oprsu]_|github_pat_|glpat-|xox[a-z]-|xapp-)[\\w-]{10,}|sk-(?=[\\w-]*\\d)(?=[\\w-]*[A-Z])[\\w-]{32,}|npm_[A-Za-z\\d]{30,}|A[KS]IA[A-Z\\d]{16}|SG\\.[\\w-]{16,}\\.[\\w-]{16,}";
const TOKEN = `(?:${STARTS}|-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*)`;
const SECRET = new RegExp(`^(?:[\\w+.-]+://[^/\\s:@]*:[^/\\s@]+@\\S+|${TOKEN})$`);
const HAS_SECRET = new RegExp(`://[^/\\s:@"'\`]*:[^/\\s@"'\`]+@|${TOKEN}`);

const IN_TEXT = new RegExp(`(?:(?<![\\w-])|(?<=\\\\[nrt]))(?:${STARTS})(?![\\w-])`, "g");
/** Whether a token is one, not written to show its form (`sk_live_xxxxxxxxxxxx`, `sk_live_your_key_here`), as a field's placeholder is. */
const isReal = (token: string) => {
  const body = token.replace(/^(?:[rs]k_(?:live|test)|whsec|gh[oprsu]|github_pat|glpat|xox[a-z]|xapp|npm)[_-]/, "");
  // (AWS's are capitals, and one in thirty has no digit)
  return !/(.)\1{4}/.test(body) && /\d|^A[KS]IA|[a-z][^]*[A-Z]|[A-Z][^]*[a-z]/.test(body);
};
/** The tokens anywhere in `text`, as the code writes it (`Bearer sk_live_…`). Not a private key: the build stops at one by itself. */
const tokensIn = (text: string) => (text.match(IN_TEXT) ?? []).filter(isReal);

/** A URL with a password in it, a secret token or a private key, and nothing else: never the browser's to have, whoever uses it and whatever its name. */
export const isSecret = (text: string) => SECRET.test(text) && (/:\/\/|^-----/.test(text) || isReal(text));

/** Whether `text`, given as `name`, looks like a secret: one by itself, a long random text, or one called so. */
export function looksSecret(text: string, name: string): boolean {
  if (/:\/\/[^/\s:@]*:[^/\s@]+@/.test(text) || isSecret(text)) return true;
  // (a key made to be public says it: Stripe's, PostHog's)
  if (/\s/.test(text) || /^(?:https?:|[./#]|pk_|phc_|\d{4}-\d\d-\d\d)/.test(text)) return false;
  if (NAMED.test(name) || PASS.test(name)) return text.length >= 6;
  return text.length >= 16 && /^[\w\-+/=.:]+$/.test(text) && /\d/.test(text) && /[a-z]/i.test(text);
}

const TEXTS = /(["'`])([^"'`\s]{6,})\1/g;
/** Whether the code has a text that looks like a secret, by itself or under the name it is given (`name`: of what it declares). */
export const holdsSecret = (code: string, name = "") =>
  HAS_SECRET.test(code) || [...code.matchAll(TEXTS)].some((x) => looksSecret(x[2]!, name) || looksSecret(x[2]!, /([\w$\u0080-\uffff]+)["']?\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(code.slice(Math.max(0, x.index - 60), x.index))?.[1] ?? ""));

/**
 * Whether a data file's value looks like a secret: less does than in code (a file of texts has a `password`,
 * "Password"; one of posts, ids). `login`: it is beside a host or a port, where a password with no digit is one too.
 */
export const dataSecret = (text: string, name: string, login = false) =>
  isSecret(text) || (/passw|pwd|secret|credential|private|(?:^|_)pass$/i.test(name) && (/\d/.test(text) || (login && text.toLowerCase() !== name.toLowerCase())) && looksSecret(text, "password"));

/** Where to connect: a `host` or a `port` with a value of one, not a form's text (`host: "Host"`). */
export const isHost = (name: string, value: string | number) => /^(?:host(?:name)?|port)$/i.test(name) && (typeof value === "number" || /^[a-z\d][\w.-]*(?::\d+)?$/.test(value));

/** `code` as JavaScript, for what scan() cannot read (a namespace); undefined when Bun cannot either. */
export function asJavaScript(code: string, loader: "tsx" | "ts" | "js"): string | undefined {
  try {
    return new Bun.Transpiler({ loader, trimUnusedImports: loader !== "js", autoImportJSX: true, define: { "process.env.NODE_ENV": "process.env.NODE_ENV" }, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(code);
  } catch {
    return undefined;
  }
}

/** A name of the page's, where the code means the global: Bun's parser puts it there, in place of `window` (`globalThis.window`: `$fk_at_window`). */
const GLOBAL = /\$fk_(window|document|globalThis)(?![\w$\u0080-\uffff])/g;
const AT = /(?:globalThis\.)?\$fk_at_(window|document)(?![\w$\u0080-\uffff])/g;
/** (a key of it, or a call of it, is not it) */
const IT = "(?:window|document)(?![\\w$\\u0080-\\uffff.[(\u0060?])";
const TYPEOF = new RegExp(`typeof \\$fk_(?:at_)?${IT}`, "g");
/** What a value starts after: `a === globalThis.window ? …` is not `globalThis.window ? …`. */
const VALUE = "(?<=(?:^|[)\\]}([{,;:?]|&&|\\|\\||\\?\\?|=>|[^=!<>]=|(?<![\\w$\\u0080-\\uffff.])(?:return|else|do|case))\\s*)";
const NOTHING = new RegExp(`${VALUE}\\$fk_at_${IT} ([!=])==? (?:undefined|null|void 0)(?![\\w$\\u0080-\\uffff.[(])`, "g");
const TRUTHY = new RegExp(`(?<=!|\\b(?:if|while) \\()\\$fk_at_${IT}(?=\\)|(?<=!\\$fk_at_\\w+))|${VALUE}\\$fk_at_${IT}(?= (?:\\?|&&) )`, "g");
const IN = new RegExp(`${VALUE}"(?:window|document)" in \\$fk_globalThis(?![\\w$\\u0080-\\uffff.[(])`, "g");

/** The question asked by `globalThis`, answered: `!globalThis.window`, `globalThis.window === undefined`, `"window" in globalThis` (#589). */
const answeredAt = (js: string, page: boolean) =>
  js
    .replace(NOTHING, (_, is) => String((is === "=") !== page))
    .replace(TRUTHY, page ? "true" : "(void 0)")
    .replace(IN, String(page));

/** A constant declared inside a function that asks, as Bun writes it: `  const isServer = typeof $fk_window === "undefined";`. */
const DECLARED = /^([ \t]+)((const|let) (?:[^;\n]*, )?)((?!\$fk_[dw]\d)[\w$\u0080-\uffff]+) = [^,;\n]*\$fk_/gm;
const MARKS = /(?:\$fk_[udw]\d+_)+/g;
const IS = /^\$fk_is\((!0|!1|true|false|-?\d+|"(?:[^"\\]|\\.)*")\);?$/;
const defining = (js: string, define: Record<string, string>) => new Bun.Transpiler({ loader: "js", define: { ...define, "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false }).transformSync(js);

/** Where the bracket around `at` opens (-1: none), and closes, in the masked code. */
function around(m: string, at: number): [number, number] {
  let [from, to] = [at - 1, at];
  for (let depth = 0; from >= 0; from--) if (")]}".includes(m[from]!)) depth++;
    else if ("([{".includes(m[from]!) && depth-- === 0) break;
  for (let depth = 0; to < m.length; to++) if ("([{".includes(m[to]!)) depth++;
    else if (")]}".includes(m[to]!) && depth-- === 0) break;
  return [from, to];
}

/**
 * `js`, as Bun writes it, with the constants that ask inside a function named apart (`$fk_d0_isServer`), and what
 * names them in their block, or is called so there, too (`$fk_u0_isServer`): Bun then tells the first of these from
 * a parameter or a key (see `given`).
 */
function apart(js: string): string {
  // (few modules have one. A bound: a bundled package may have many)
  for (let k = 0; k < 100 && js.search(DECLARED) !== -1; k++) {
    const m = mask(js, false);
    let marked: ((use: string, declared?: string) => string) | undefined;
    let kind: string | undefined;
    let named = "";
    for (const x of js.matchAll(DECLARED)) {
      const word = x.index + x[1]!.length;
      const at = word + x[2]!.length;
      const [from, to] = around(m, at);
      // (a parameter's default, a key's: `const f = (a, b = …) => b`)
      if (from === -1 || from > word) continue;
      [kind, named] = [x[3], x[4]!];
      const its = [...m.slice(from, to).matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff])${named.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`, "g"))].map((n) => from + n.index);
      marked = (use, declared = use) => {
        let [r, last] = ["", 0];
        for (const i of its) (r += js.slice(last, i) + (i === at ? declared : use)), (last = i);
        return r + js.slice(last);
      };
      break;
    }
    if (marked === undefined) return js;
    const [use, all] = [`$fk_u${k}_${named}`, marked(`$fk_u${k}_`, `$fk_d${k}_`)];
    // (one that is written to is not what it was: it keeps its name, whatever one around it is)
    js = kind === "let" && defining(defining(all, { [use]: "true" }), { [use]: "$fk_left" }).includes("$fk_left") ? marked(`$fk_w${k}_`) : all;
  }
  return js;
}

/** `js` (see apart) with what its constants are written where they are named. */
function given(js: string): string {
  const known: Record<string, string> = {};
  for (let more = true; more; ) {
    more = false;
    for (const [, k, value] of js.matchAll(/\$fk_d(\d+)_[\w$\u0080-\uffff]+ = ([^,;\n]*)/g)) {
      const use = `$fk_u${k}_`;
      if (use in known) continue;
      try {
        const is = IS.exec(reached(`$fk_is(${value});`).trim())?.[1];
        if (is !== undefined) (known[use] = is === "!0" ? "true" : is === "!1" ? "false" : is), (more = true);
      } catch {
        // (cut at a comma of its own: not told)
      }
    }
    if (more) js = defining(js, Object.fromEntries([...js.matchAll(/(\$fk_u\d+_)[\w$\u0080-\uffff]+/g)].filter(([, use]) => use! in known).map(([name, use]) => [name, known[use!]!])));
  }
  return js.replace(MARKS, "");
}

/** A module that asks `typeof window` or `typeof document`: as Bun writes it, and with the answer given. */
export interface Asked {
  code: string;
  /** `typeof window` as "object", and as "undefined" */
  page: string;
  server: string;
}

/** (its text first: most modules do not ask, and are not read) */
export const asksWindow = (code: string) => /\b(?:typeof|globalThis)\b/.test(code) && /\b(?:window|document)\b/.test(code);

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
    const names = ["window", "document", "globalThis"].filter((n) => !own(n)).map((n) => [n, `$fk_${n}`]);
    if (!own("globalThis")) names.push(...["window", "document"].map((n) => [`globalThis.${n}`, `$fk_at_${n}`]));
    out = new Bun.Transpiler({ loader, define: { ...Object.fromEntries(names), "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false, autoImportJSX: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(code);
    // (as it writes `typeof globalThis.window`)
    out = out.replace(/typeof \(0, (\$fk_at_\w+)\)/g, "typeof $1");
  } catch {
    // (its own error comes with the build)
    return undefined;
  }
  const back = (js: string) => js.replace(AT, "globalThis.$1").replace(GLOBAL, "$1");
  const plain = back(out);
  const as = (js: string, page: boolean) => answeredAt(js.replace(TYPEOF, page ? '"object"' : '"undefined"'), page);
  if (as(out, true) === out) return undefined;
  try {
    const marked = apart(out);
    const [page, server] = [true, false].map((side) => (marked === out ? as(out, side) : given(as(marked, side))));
    return { code: plain, page: back(page!), server: back(server!) };
  } catch {
    return { code: plain, page: back(as(out, true)), server: back(as(out, false)) };
  }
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

/** A text of the code: where its quotes are, and the object it is a value in (undefined: in none, or in a function). */
interface Text {
  from: number;
  to: number;
  /** its key there, a list's for what is in the list; "" for what a call is given */
  key: string;
  object: { login: boolean } | undefined;
}

/** A cast before a value (`<Config>{ … }`), not a function's type before its body (`): Promise<void> {`). */
const CAST = /(?:^|[=([,:?&|])\s*<[^()=;]*>\s*$/;

/** The texts of `code` from `start` to `end`. `m`: it masked (see mask), each text's quotes with blanks between. `typed`: a declaration's type may be before its value. */
function textsOf(code: string, m: string, start: number, end: number, typed: boolean): Text[] {
  interface Frame {
    /** what opened it: `{` of an object, `(`, `[`, or a block, a function's body, a template's `${` */
    kind: "object" | "(" | "[" | "block" | "$";
    /** in a function's code */
    fn: boolean;
    /** past a `=>`, up to the next comma */
    arrow: boolean;
    object: { login: boolean } | undefined;
    key: string;
    /** where what is after the last comma starts; undefined past its key */
    at: number | undefined;
  }
  const texts: Text[] = [];
  const stack: Frame[] = [{ kind: "block", fn: false, arrow: false, object: undefined, key: "", at: undefined }];
  const templates: number[] = [];
  const text = (from: number, to: number) => {
    const f = stack.at(-1)!;
    texts.push({ from, to, key: f.key, object: f.fn || f.arrow ? undefined : f.object });
  };
  /** Past a template's text, from `i`: to its `${`, or its end. */
  const template = (i: number): number => {
    while (i < end && m[i] !== "`" && !(m[i] === "$" && m[i + 1] === "{")) i++;
    const from = templates.at(-1)!;
    if (m[i] !== "$") {
      templates.pop();
      if (i < end) text(from, i + 1);
      return i + 1;
    }
    const f = stack.at(-1)!;
    stack.push({ ...f, kind: "$", fn: f.fn || f.arrow, arrow: false, key: "", at: undefined });
    return i + 2;
  };
  let before = "";
  for (let i = start; i < end; ) {
    const c = m[i]!;
    const f = stack.at(-1)!;
    const at = i++;
    if (/\s/.test(c)) continue;
    if (c === '"' || c === "'") {
      const close = m.indexOf(c, i);
      if (close === -1 || close >= end) break;
      text(at, (i = close + 1));
    } else if (c === "`") {
      templates.push(at);
      i = template(i);
    } else if (c === "{" || c === "(" || c === "[") {
      const fn = f.fn || f.arrow;
      // (a body comes after its `)`, its type or its name; an object, where a value does)
      // (nor is a declarator's pattern one: `{ a = "x" } = b`, at the start and with no `=` before it)
      const object = c === "{" && (before === "" ? !typed : "=([,:?&|.".includes(before) || (before === ">" ? CAST : /\bdefault\s*$/).test(m.slice(Math.max(start, at - 200), at)));
      if (object) stack.push({ kind: "object", fn, arrow: false, object: { login: false }, key: "", at: i });
      else if (c === "{") stack.push({ kind: "block", fn: true, arrow: false, object: undefined, key: "", at: undefined });
      else stack.push({ kind: c, fn, arrow: false, object: f.object, key: c === "[" ? f.key : "", at: undefined });
    } else if (c === "}" || c === ")" || c === "]") {
      if (stack.length > 1) stack.pop();
      if (f.kind === "$") i = template(i);
    } else if (c === "=" && m[i] === ">") {
      f.arrow = true;
      i++;
    } else if (typed && stack.length === 1 && c === "=" && m[i] !== "=") {
      // (`const { db }: Config<string, () => void> = { … }`: the `=>` is the type's)
      f.arrow = typed = false;
    } else if (c === "," || c === ";") {
      f.arrow = false;
      if (f.kind === "object") (f.key = ""), (f.at = i);
    } else if (c === ":" && f.at !== undefined) {
      // (where they are is asked of the masked text: a comment may be beside them)
      const key = /(?:[\w$\u0080-\uffff]+|(["'])\s*\1)\s*$/.exec(m.slice(f.at, at));
      f.key = key === null ? "" : code.slice(f.at + key.index, f.at + key.index + key[0].trimEnd().length).replace(/^(["'])(.*)\1$/, "$2");
      f.at = undefined;
      const value = /^(\s*)(?:(\d+)|(["'`])\s*\3)/.exec(m.slice(i, Math.min(end, i + 300)));
      if (value !== null && isHost(f.key, value[2] !== undefined ? Number(value[2]) : code.slice(i + value[1]!.length + 1, i + value[0].length - 1))) f.object!.login = true;
    }
    before = m[i - 1]!;
  }
  return texts;
}

/** A line with a secret: in code that runs as the module loads, in an object sent whole, or a token anywhere in what the page uses. */
export interface Kept {
  line: number | undefined;
  as: "runs" | "object" | "used";
}

/** A name of a password, and of a host: most modules do not have both. */
const PASSWORD_KEY = /pass|pwd|secret|credential|private/i;
const HOST_KEY = /\b(?:host(?:name)?|port)\b/i;

/**
 * The lines of `source` with such a value, in what `code` (the module as the browser gets it) runs as it loads:
 * its statements, the constants nothing uses, and the functions these call. `used`: whether the browser's code
 * imports an export; `ran`: whether what another module runs as it loads names it; `shared`: what a statement
 * used on both sides, and uses on the page's only now that its arm for the server is out (see withoutServerOnly).
 *
 * And, in what the page's code uses, those of a token by its start, in any text, a function's too (`used`); and of a
 * URL with a password, a private key or a login's password in an object (`object`): a component that reads
 * `config.title` is sent all of `config`. Such a URL in a function, or alone, may be an example the page shows.
 */
export function keptSecrets(code: string, source: string, loader: "tsx" | "ts" | "js", used: (name: string) => boolean, ran: (name: string) => boolean, shared: (() => string[])[] = []): Kept[] {
  // (most modules have no such text: not read)
  let some = false;
  for (const x of code.matchAll(/(["'`])([^"'`\s]{6,})\1/g))
    if (looksSecret(x[2]!, /([\w$\u0080-\uffff]+)["']?\s*(?:\?\?=|\|\|=|[:=])\s*$/.exec(code.slice(Math.max(0, x.index - 60), x.index))?.[1] ?? "")) {
      some = true;
      break;
    }
  const inUse = HAS_SECRET.test(code) || (PASSWORD_KEY.test(code) && HOST_KEY.test(code));
  if (!some && !inUse) return [];
  let a = scan(code, undefined, loader === "tsx");
  if (typeof a === "string") {
    // (CommonJS, sent whole: read as a module that exports nothing)
    code = `${asJavaScript(code, loader) ?? ""}\nexport {};`;
    a = scan(code);
    if (typeof a === "string") return [];
  }
  const { m, items, declared, exports, imports } = a;
  const runs = runsAtLoad(a, used);
  for (const [name, e] of exports) if (e.kind === "local" && ran(name)) runs.push(...(declared.get(e.local) ?? []));
  for (const names of shared) for (const n of names()) runs.push(...(declared.get(n) ?? []));
  const mine = (n: string) => declared.has(n) || imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));
  const seen = new Set<number>();
  const at = new Set<number>();
  const objects = new Set<number>();
  const tokens = new Set<number>();
  if (inUse) {
    // (a tag the compiler leaves as JSX: its attributes' texts are texts here)
    const masked = loader === "tsx" ? mask(code, true, undefined, true) : m;
    const live = new Set<number>();
    const next = [...runs, ...[...exports].flatMap(([name, e]) => (e.kind === "local" && (name === "default" || used(name)) ? (declared.get(e.local) ?? []) : []))];
    for (let k = next.pop(); k !== undefined; k = next.pop()) {
      if (live.has(k)) continue;
      live.add(k);
      const { start, end, refs, names, eq } = items[k]!;
      const page = askWindow(statementOf(code, items[k]!), loader, mine)?.page;
      const left = page === undefined ? undefined : reached(page);
      for (const r of refs) if (left === undefined || left.includes(r)) next.push(...(declared.get(r) ?? []));
      const valued = eq !== undefined && eq >= 0;
      for (const { from, to, key, object } of textsOf(code, masked, valued ? eq + 1 : start, end, !valued)) {
        const text = code.slice(from + 1, to - 1);
        // (one for the server only is not sent. Asked by its start, up to what Bun may write another way)
        if (left !== undefined && !left.includes(/^[^"'`\\$<\x00-\x1f\x7f-\uffff]*/.exec(text)![0])) continue;
        if (object !== undefined && names.length > 0 && (object.login ? dataSecret(text, key, true) : isSecret(text))) objects.add(from);
        else if (tokensIn(text).some((t) => left === undefined || left.includes(t))) tokens.add(from);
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
  const lines = new Map<number | undefined, Kept["as"]>();
  for (const from of tokens) lines.set(lineOf(from), "used");
  for (const from of objects) lines.set(lineOf(from), "object");
  for (const from of at) lines.set(lineOf(from), "runs");
  return [...lines].map(([line, as]) => ({ line, as })).sort((x, y) => (x.line ?? 0) - (y.line ?? 0));
}

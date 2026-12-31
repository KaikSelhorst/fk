// Server functions at build time (run by the fk plugin, src/build/plugin.ts): a
// module's `const name = server(fn)` at its top level, `server` imported from
// fk/routes. Each gets an id, its file (relative to the app's folder) and its
// name: "lib/posts.ts#like".
//
//   the server   `server(fn)` becomes `server("lib/posts.ts#like", fn)`: it
//                registers the function under its id (an insertion, the
//                lines stay)
//   the browser  `server(fn)` becomes `server("lib/posts.ts#like")`, its
//                `server` fk/internal/fn's: a call to the server; the function's code
//                is gone, and with it what only it imports (the plugin trims
//                the imports after, fk/routes' too when nothing else of it is used)
//
// A `server(` anywhere else (inside a function, passed as a value, unnamed)
// is an error: a function made there could close over a component's
// variables, and would have no stable id.
//
// Not a parser: it tracks what it must to find a call's end (strings,
// comments, template literals, regexes, JSX, brackets).
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { matching } from "../compiler/props";
import { FN } from "../fn";

const EXPR_KEYWORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await", "default", "extends"]);
const isIdentStart = (c: string) => /[A-Za-z_$\u0080-\uffff]/.test(c);
const isIdentPart = (c: string) => /[\w$\u0080-\uffff]/.test(c);

const lineOf = (code: string, at: number) => code.slice(0, at).split("\n").length;
/** A generic arrow function's type parameters in a .tsx module (`<T,>(x: T) =>`, `<T extends X>(…`), not markup. */
const GENERIC = /^<\s*(?:const\s+)?[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*\s*(?:,|extends\b)/;
/** One type parameter then a `(`: a function type's (`<T>(x: T) => T`, `<T = any>(…)`), or an element with text (see isType). */
const TYPE_PARAMETER = /<\s*(?:const\s+)?([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(=[^;()]*?)?>\s*(?=\()/y;
/** Words whose `( … )` is followed by a statement, which may start with a regex. */
const CONDITION_WORDS = new Set(["if", "while", "for", "with"]);

/**
 * The modules with server functions the browser's build has seen, by their
 * path from the app's folder (their absolute path): a build's server imports
 * them, a dev server loads one when it is called (see fnResponse in fk/internal/routes).
 */
export const serverFiles = (): Map<string, string> => ((globalThis as any)[Symbol.for("fk.serverFiles")] ??= new Map());

/**
 * `code` with what is not code blanked (strings' and templates' text,
 * comments, regexes, JSX's markup and text): spaces of the same length, the
 * line breaks kept, so a position is the same in both. A string keeps its
 * quotes; a template's `${…}` and JSX's `{…}` stay code. `jsx`: false for a
 * .ts or .js module, where `<T>x` is a cast, not markup. `tags`, given: each
 * JSX element's name and where it starts (its `<`), pushed as they are met.
 * `attributes`: the quotes of JSX's attributes are kept too, as a string's.
 * `values`, given: where each value blanked is, a template, a regex, an
 * element, or a string over two lines (see statements).
 */
export function mask(code: string, jsx = true, tags?: { name: string; at: number }[], attributes = false, values?: [number, number][]): string {
  const s = code;
  const out = s.split("");
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < s.length; k++) if (out[k] !== "\n") out[k] = " ";
  };

  const string = (q: string) => {
    const from = ++i;
    while (i < s.length && s[i] !== q) {
      if (s[i] === "\\") i++;
      else if (s[i] === "\n") break;
      i++;
    }
    blank(from, i);
    i++;
    if (values !== undefined && s.slice(from, i).includes("\n")) values.push([from - 1, i]);
  };
  const template = () => {
    const start = i++;
    let from = i;
    while (i < s.length && s[i] !== "`") {
      if (s[i] === "\\") i += 2;
      else if (s[i] === "$" && s[i + 1] === "{") {
        blank(from, i);
        i += 2;
        scan("}");
        from = i;
      } else i++;
    }
    blank(from, i);
    i++;
    values?.push([start, i]);
  };
  const regex = () => {
    const from = i++;
    let cls = false;
    while (i < s.length) {
      const c = s[i]!;
      if (c === "\\") i++;
      else if (c === "[") cls = true;
      else if (c === "]") cls = false;
      else if ((c === "/" && !cls) || c === "\n") break;
      i++;
    }
    i++;
    while (i < s.length && isIdentPart(s[i]!)) i++;
    blank(from, i);
    values?.push([from, i]);
  };
  /**
   * Whether the `<` at `i` starts a function type's parameter, not an element:
   * `<T>(x: T) => T`, as JSX's text has no `=>`, or nothing closes a `<T>`.
   */
  const isType = (): boolean => {
    if (GENERIC.test(s.slice(i, i + 80))) return true;
    TYPE_PARAMETER.lastIndex = i;
    const m = TYPE_PARAMETER.exec(s);
    if (m === null) return false;
    if (m[2] !== undefined) return true;
    const end = matching(s, i + m[0].length);
    if (end !== null && /^\s*=>/.test(s.slice(end, end + 80))) return true;
    return !new RegExp(`</\\s*${m[1]!.replace(/\$/g, "\\$")}\\s*>`).test(s.slice(i));
  };
  /** Past the comment at `i`, a tag's. */
  const comment = () => {
    const line = s[i + 1] === "/";
    const end = s.indexOf(line ? "\n" : "*/", i + 2);
    i = end < 0 ? s.length : line ? end : end + 2;
  };
  /** A JSX element or fragment at `<`: blanked but for its `{…}` expressions. */
  const markup = () => {
    let from = i++;
    while (i < s.length && /[\w$\u0080-\uffff.:-]/.test(s[i]!)) i++;
    if (tags !== undefined && i > from + 1) tags.push({ name: s.slice(from + 1, i), at: from });
    // its type arguments: `<List<Item> each={…}>`
    if (s[i] === "<")
      for (let depth = 0; i < s.length; ) {
        const c = s[i]!;
        if (c === '"' || c === "'" || c === "`") {
          i++;
          while (i < s.length && s[i] !== c) i += s[i] === "\\" ? 2 : 1;
        } else if (c === "/" && (s[i + 1] === "/" || s[i + 1] === "*")) {
          comment();
          continue;
        } else if (c === "<") depth++;
        else if (c === ">" && s[i - 1] !== "=") depth--;
        i++;
        if (depth === 0) break;
      }
    for (;;) {
      while (i < s.length && /\s/.test(s[i]!)) i++;
      if (i >= s.length) return blank(from, i);
      const c = s[i]!;
      if (c === "/" && s[i + 1] === ">") {
        i += 2;
        return blank(from, i);
      }
      if (c === "/" && (s[i + 1] === "/" || s[i + 1] === "*")) {
        comment();
        continue;
      }
      if (c === ">") {
        i++;
        break;
      }
      if (c === '"' || c === "'") {
        const quote = i++;
        while (i < s.length && s[i] !== c) i++;
        i++;
        if (attributes) blank(from, quote), blank(quote + 1, i - 1), (from = i);
      } else if (c === "{") {
        blank(from, i);
        i++;
        scan("}");
        from = i;
      } else i++;
    }
    while (i < s.length) {
      const c = s[i]!;
      if (c === "{") {
        blank(from, i);
        i++;
        scan("}");
        from = i;
      } else if (c === "<" && s[i + 1] === "/") {
        while (i < s.length && s[i] !== ">") i++;
        i++;
        return blank(from, i);
      } else if (c === "<") {
        blank(from, i);
        markup();
        from = i;
      } else i++;
    }
    blank(from, i);
  };

  /** Up to the bracket `close` (consumed), or the end. */
  function scan(close: string | null): void {
    let exprStart = true;
    // the word just read is an `if`, a `while`…: after its `( … )`, a statement
    let condition = false;
    while (i < s.length) {
      const c = s[i]!;
      const next = s[i + 1];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") i++;
      else if (c === "/" && next === "/") {
        const end = s.indexOf("\n", i);
        const stop = end < 0 ? s.length : end;
        blank(i, stop);
        i = stop;
      } else if (c === "/" && next === "*") {
        const end = s.indexOf("*/", i + 2);
        const stop = end < 0 ? s.length : end + 2;
        blank(i, stop);
        i = stop;
      } else if (c === '"' || c === "'") {
        string(c);
        exprStart = false;
      } else if (c === "`") {
        template();
        exprStart = false;
      } else if (c === "/" && exprStart) {
        regex();
        exprStart = false;
      } else if (c === "<" && next === "<") {
        // (a shift: `1<<n` has no tag `<n`)
        i += 2;
        exprStart = true;
      } else if (jsx && c === "<" && exprStart && next !== undefined && (next === ">" || isIdentStart(next)) && !isType()) {
        const from = i;
        markup();
        values?.push([from, i]);
        exprStart = false;
      } else if (c === "(" || c === "[" || c === "{") {
        i++;
        scan(c === "(" ? ")" : c === "[" ? "]" : "}");
        exprStart = c === "{" || (c === "(" && condition);
        condition = false;
      } else if (c === ")" || c === "]" || c === "}") {
        i++;
        if (c === close) return;
      } else if (isIdentStart(c)) {
        const start = i;
        while (i < s.length && isIdentPart(s[i]!)) i++;
        const word = s[start - 1] === "." ? "" : s.slice(start, i);
        exprStart = EXPR_KEYWORDS.has(word);
        condition = CONDITION_WORDS.has(word);
      } else if (c >= "0" && c <= "9") {
        while (i < s.length && /[\w.]/.test(s[i]!)) i++;
        exprStart = false;
      } else if ((c === "+" || c === "-") && next === c && !exprStart) {
        // a postfix `++`/`--` (after an operand): what follows is an operator, `i++ / 2` a division
        i += 2;
      } else if (c === "!" && !exprStart && next !== "=" && !/\n\s*$/.test(s.slice(Math.max(0, i - 80), i))) {
        // a non-null `x!`, on its operand's line: `x! / 2` divides
        i++;
      } else {
        i++;
        exprStart = true;
      }
    }
  }

  scan(null);
  return out.join("");
}

/** The string literal starting at `at` in `code` (its quote there), without its quotes. */
const literal = (code: string, at: number) => {
  const q = code[at]!;
  const end = code.indexOf(q, at + 1);
  return end < 0 ? "" : code.slice(at + 1, end);
};

/** The name `server` is imported under from fk/routes (`masked`: see mask), or null. */
export function serverName(code: string, masked: string): string | null {
  for (const m of masked.matchAll(/\bimport\s*(type\s+)?\{([^}]*)\}\s*from\s*(["'])/g)) {
    if (m[1] !== undefined) continue;
    if (literal(code, m.index! + m[0].length - 1) !== "fk/routes") continue;
    for (const spec of m[2]!.split(",")) {
      const as = /^server(?:\s+as\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*))?$/.exec(spec.trim());
      if (as) return as[1] ?? "server";
    }
  }
  return null;
}

/**
 * Throws when fk/routes is imported whole (`import * as routes`) and its
 * `server` used through it: a server function fk cannot find (its code would
 * ship to the browser).
 */
export function checkNamespace(code: string, masked: string, file: string): void {
  for (const m of masked.matchAll(/\bimport\s*\*\s*as\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*from\s*(["'])/g)) {
    if (literal(code, m.index! + m[0].length - 1) !== "fk/routes") continue;
    const use = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${m[1]!.replace(/\$/g, "\\$")}\\s*\\.\\s*server\\b`).exec(masked);
    if (use !== null)
      throw new ServerFnError(
        `${file}:${lineOf(masked, use.index)}: server is used through \`import * as ${m[1]}\`: import it by name (\`import { server } from "fk/routes"\`), ` +
          `as fk finds server functions by \`const name = server(…)\`; one made otherwise would ship its code to the browser.`,
      );
  }
}

/** Whether a module for the browser still uses fk/routes' `server` (by name): a server function fk did not take out. */
export const leftover = (code: string, jsx: boolean) => serverName(code, mask(code, jsx)) !== null;

/** A server function found: its name, and where its call's arguments start and end in the code. */
export interface ServerCall {
  name: string;
  /** just after the call's `(` */
  open: number;
  /** at the call's `)` */
  close: number;
}

export class ServerFnError extends Error {}

/**
 * The server functions of a module (`masked`: see mask; `server` imported as
 * `local`). Throws a ServerFnError for a `server(` that is not
 * `const name = server(…)` at the module's top level.
 */
export function findServerCalls(masked: string, local: string, file: string): ServerCall[] {
  const s = masked;
  const calls: ServerCall[] = [];
  const word = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${local.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`, "g");
  // the bracket depth at each position, counted once
  const depthAt = new Int32Array(s.length + 1);
  let d = 0;
  for (let k = 0; k < s.length; k++) {
    depthAt[k] = d;
    const c = s[k]!;
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") d--;
  }
  depthAt[s.length] = d;
  // import { … } and export { … } lists, where the name is no use
  const lists = [...s.matchAll(/\b(?:import|export)\s*(?:type\s+)?\{[^}]*\}/g)].map((m) => [m.index!, m.index! + m[0].length] as const);
  const inBraces = (at: number) => lists.some(([a, b]) => at > a && at < b);
  for (const m of s.matchAll(word)) {
    const start = m.index!;
    let j = start + m[0].length;
    while (j < s.length && /\s/.test(s[j]!)) j++;
    if (s[j] === "<") {
      // type arguments: to the matching >
      let t = 0;
      for (; j < s.length; j++) {
        if (s[j] === "<") t++;
        else if (s[j] === ">" && --t === 0) break;
      }
      j++;
      while (j < s.length && /\s/.test(s[j]!)) j++;
    }
    if (s[j] !== "(") {
      // its import (or an export list), or a type (`typeof server`): not a use
      if (inBraces(start) || /\btypeof\s*$/.test(s.slice(Math.max(0, start - 20), start))) continue;
      throw new ServerFnError(
        `${file}:${lineOf(s, start)}: server is used here other than called as \`const name = server(…)\`. ` +
          `fk finds server functions by that call: one made through another name would ship its code to the browser.`,
      );
    }
    // `const name = server(` (or with `export`, a type annotation) at the top level
    // (what is in brackets left out: an annotation's `{ a: string; b: number }`)
    let before = "";
    if (depthAt[start] === 0) for (let k = Math.max(0, start - 4000); k < start; k++) before += depthAt[k] === 0 || (depthAt[k] === 1 && /[)\]}]/.test(s[k]!)) ? s[k] : s[k] === "\n" ? "\n" : " ";
    const decl = depthAt[start] === 0 ? /(?:^|[\n;}])\s*(?:export\s+)?const\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?::(?:[^=;]|=>)*)?=\s*$/.exec(before) : null;
    if (decl === null)
      throw new ServerFnError(
        `${file}:${lineOf(s, start)}: server() is called here, not as \`const name = server(…)\` at the module's top level. ` +
          `A server function has a name (its id) and is made once: move it out of the function or expression it is in, to a const of the module.`,
      );
    // its closing parenthesis
    const open = j + 1;
    let k = open;
    for (let t = 1; k < s.length; k++) {
      if (s[k] === "(") t++;
      else if (s[k] === ")" && --t === 0) break;
    }
    calls.push({ name: decl[1]!, open, close: k });
  }
  return calls;
}

/** The file's id prefix: its path from the app's folder, with forward slashes. */
export const fileId = (root: string, path: string) => {
  const norm = (p: string) => p.split("\\").join("/").replace(/\/+$/, "");
  // (a Windows drive's letter in either case)
  const under = (r: string, p: string) => (p.toLowerCase().startsWith(r.toLowerCase() + "/") ? p.slice(r.length + 1) : null);
  const r = norm(root);
  const p = norm(path);
  let id = under(r, p);
  if (id === null) {
    // reached through a link (the app's folder, or one inside it): by their real paths
    let real = [r, p];
    try {
      real = [norm(realpathSync(root)), norm(realpathSync(path))];
    } catch {}
    // a file of a folder linked into routes/ (routes/admin → ../shared/admin): its path through
    // the link, as the routes are scanned, so that folder's middleware runs for it too
    // outside the app (a package beside it): its path from the app, never
    // the machine's (an id is in the browser's code); the root's middleware only
    id = under(real[0]!, real[1]!) ?? linked(root, real[1]!, norm, under) ?? norm(relative(real[0]!, real[1]!));
  }
  return id;
};

/** `path` (a real one) through a link in the app's routes/ to it or a folder holding it: its path from the app, or null. */
function linked(root: string, path: string, norm: (p: string) => string, under: (r: string, p: string) => string | null): string | null {
  const walk = (dir: string, rel: string, depth: number): string | null => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return null;
    }
    for (const n of names) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const at = join(dir, n);
      let link = false;
      try {
        link = lstatSync(at).isSymbolicLink();
        if (!link && !lstatSync(at).isDirectory()) continue;
      } catch {
        continue;
      }
      if (link) {
        let real: string;
        try {
          real = norm(realpathSync(at));
        } catch {
          continue;
        }
        if (real === path) return `${rel}/${n}`;
        const inside = under(real, path);
        if (inside !== null) return `${rel}/${n}/${inside}`;
      } else if (depth < 32) {
        const found = walk(at, `${rel}/${n}`, depth + 1);
        if (found !== null) return found;
      }
    }
    return null;
  };
  return walk(join(root, "routes"), "routes", 0);
}

/**
 * The module for the server: each server function given its id
 * (`server("lib/posts.ts#like", fn)`), lines kept.
 */
export function serverSide(code: string, masked: string, local: string, file: string, id: string): string {
  const calls = findServerCalls(masked, local, file);
  let out = code;
  for (let k = calls.length - 1; k >= 0; k--) {
    const c = calls[k]!;
    out = out.slice(0, c.open) + `${JSON.stringify(id + "#" + c.name)}, ` + out.slice(c.open);
  }
  return out;
}

/**
 * The module for the browser: each server function a call to the server
 * (`server("lib/posts.ts#like")`), its code removed. The imports only that
 * code used are left for the caller to trim.
 */
export function browserSide(code: string, masked: string, local: string, file: string, id: string, module = "fk"): { code: string; count: number; bodies: string[] } {
  const calls = findServerCalls(masked, local, file);
  let out = code;
  for (let k = calls.length - 1; k >= 0; k--) {
    const c = calls[k]!;
    // the lines of the removed code kept as blank lines: what follows keeps its line numbers
    const lines = out.slice(c.open, c.close).split("\n").length - 1;
    // the call from fk/internal/fn, not fk/routes: a page that only calls one does not carry the routes' code
    // (`server` …( → `$fkServer` …(, fk/internal/fn's remote, the type arguments kept)
    const head = out.lastIndexOf(local, c.open);
    out = out.slice(0, head) + "$fkServer" + out.slice(head + local.length, c.open) + JSON.stringify(FN + encodeURIComponent(id + "#" + c.name)) + "\n".repeat(lines) + out.slice(c.close);
  }
  if (calls.length > 0) out += `\nimport { remote as $fkServer } from ${JSON.stringify(module + "/internal/fn")};\n`;
  return { code: out, count: calls.length, bodies: calls.map((c) => code.slice(c.open, c.close)) };
}

/**
 * `locals<"/admin">()` in a file: each folder key must be the file's own
 * folder in routes/ or one above it (its middleware ran); outside routes/,
 * only "/" (the root's). Throws a ServerFnError otherwise.
 */
export function checkLocals(code: string, masked: string, rel: string): void {
  const folder = rel.startsWith("routes/") ? "/" + rel.split("/").slice(1, -1).join("/") : null;
  for (const m of masked.matchAll(/(?<![\w$\u0080-\uffff.])locals\s*<\s*(["'`])/g)) {
    const key = literal(code, m.index! + m[0].length - 1);
    const k = key === "/" ? "/" : key.replace(/\/+$/, "");
    const ok = k === "/" || (folder !== null && (folder === k || folder.startsWith(k + "/")));
    if (!ok)
      throw new ServerFnError(
        `${rel}:${lineOf(code, m.index!)}: locals<${JSON.stringify(key)}>(): the middleware that runs for this file's server functions is ${
          folder === null ? 'the root\'s only (it is outside routes/): use locals() or locals<"/">()' : `that of ${folder} and the folders above it`
        }, not ${JSON.stringify(key)}'s`,
      );
  }
}

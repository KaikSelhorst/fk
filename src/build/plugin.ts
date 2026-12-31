// Bun plugin that runs the fk JSX compiler on .tsx/.jsx files.
//
//   Bun.build({ plugins: [fk()] })                 // builds
//   bunfig.toml: [serve.static] plugins = ["fk/plugin"]   // dev server
//   bunfig.toml: [test] preload = [...]            // tests (Bun.plugin(fk()))
//   Bun.build({ plugins: [fk({ ssr: true })] })    // a server build (fk/server)
//   bunfig.toml: preload = ["fk/ssr-plugin"]       // a server run with Bun
//
// FK_COMPILE=0 disables it, for fk's own tests of the JSX runtime (apps are compiled).
import type { BunPlugin } from "bun";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve as resolvePath, sep } from "node:path";
import { compile } from "../compiler";
import { dataByName, isDataFile, secretsIn } from "./data";
import { newFiles } from "./files";
import { asksWindow, forPage, keptSecrets, named } from "./kept";
import { inRoutes, serverExports } from "./server-exports";
import { withoutIdle, withoutServerOnly } from "./server-only";
import { browserSide, checkLocals, checkNamespace, fileId, leftover, mask, serverFiles, serverName, ServerFnError, serverSide } from "./server-fns";
import { askingWindow, importedBy } from "./side";
import { analyze, type Edit, ended, facadeCode, importsOf, local, partCode, quoted, scan, type Analysis, type ImportDecl } from "./split";
import { ofServer } from "./whose";

/** fk's own source, src/: its modules are not an app's. */
const SRC = dirname(import.meta.dir);

/** The compiler's output; its build error (`fk: <p className>…`) said with the file it is in. */
function compiled(source: string, path: string, options: Parameters<typeof compile>[1]): string {
  try {
    return compile(source, options);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("fk: ")) e.message = `${path}: ${e.message}`;
    throw e;
  }
}

/** A module of the app's: its file's text, and its code without what is the server's. */
interface Page {
  source: string;
  contents: string;
}

export interface FkPluginOptions {
  /** The deploy base (fk build --base: "/repo"): absolute URLs written in templates get it (see CompileOptions.base). */
  base?: string;
  /** Files to compile (default: every .tsx/.jsx outside node_modules). */
  filter?: RegExp;
  /** Module the compiled code imports its helpers from (default: "fk"). */
  module?: string;
  /**
   * For the server (renderToString, fk/server): templates are compiled to
   * strings, and fk's DOM layer is the server's (src/server/dom.ts).
   */
  ssr?: boolean;
  /**
   * Each warning of the compiler (a prop read once, an `if` decided once),
   * with its file; default: written to the console (`fk check` collects them).
   */
  warn?: (file: string, message: string) => void;
  /** The files the app's own plugins read (their filters, added as they are set up): a data file of theirs is imported as the app wrote it (see data.ts). */
  reads?: RegExp[];
  /**
   * The app's `routes/` folder (file-based routing, fk/routes): in the
   * browser's build, its files lose their `load` export and what only it
   * imports (it runs on the server).
   */
  routes?: string;
  /**
   * The app's own server (fk build server.tsx), without `routes`: in the
   * browser's build, what it uses and the browser does not is left out.
   */
  server?: string;
  /**
   * Hot components (development: fk dev turns it on): each module registers
   * its components, and one that exports only components accepts its own
   * updates (see src/dev/hot.ts).
   */
  hot?: boolean;
  /**
   * The app's folder: a server function's id is its file's path from it
   * (default: the routes option's parent, else the working directory). The
   * browser's build and the server's must have the same.
   */
  root?: string;
  /**
   * Marks each `<a href>` for fk/router (`aria-current` on the link to the
   * current page). Default: on in development and without `root`; for a
   * build with `root`, on only when the app uses the router (a `routes/`
   * folder, or a module importing fk/router or fk/routes), so an app
   * without it carries nothing for its links.
   */
  links?: boolean;
  /**
   * The browser's production build (fk build): the app's modules split by
   * export, so a page loads the exports it imports, not every one some page
   * uses (see src/build/split.ts). Off by default.
   */
  split?: boolean;
  /**
   * The URL of an image, a font, a sound or a video the server's code
   * imports, given its path (fk dev, which serves it there): where code runs
   * as it is, Bun gives the path itself. Default: Bun's.
   */
  asset?: (path: string) => string;
}

/**
 * The files that go to the browser when only the server's code imports them
 * (a `load`'s): images, fonts, sounds, videos and their captions. Any other
 * may be a secret (a key, a mail's template), and stays on the server.
 */
export const MEDIA = /\.(png|apng|jpe?g|jfif|gif|webp|avif|jxl|heic|bmp|svg|ico|cur|woff2?|ttf|otf|eot|mp3|m4a|aac|og[gav]|opus|wav|flac|weba|mp4|m4v|webm|mov|vtt)$/i;

/** What names a module in masked code (its text blanked): `from "…"`, `import("…")`, `require("…")`, and what follows it. */
const NAMED_FILE = /(?:\bfrom\s*|\b(import|require)\s*\(\s*)(["'])( +)\2(?=(\s*(?:with|assert)\s*\{)?)(?=(\s*\))?)/g;

/**
 * A server's module where code runs as it is, the MEDIA files it imports by
 * their URL (`asset`), not their path on the disk: each import named as a
 * module of its URL alone. One `with { type: "file" }` is a path, as written.
 */
function assetUrls(code: string, path: string, asset: (path: string) => string, jsx: boolean): string {
  if (!/\.\w+["']/.test(code)) return code;
  let out = "";
  let at = 0;
  for (const m of mask(code, jsx).matchAll(NAMED_FILE)) {
    const end = m.index + m[0].length - 1;
    const start = end - m[3]!.length;
    const spec = code.slice(start, end);
    if (!MEDIA.test(spec) || m[4] !== undefined || (m[1] !== undefined && m[5] === undefined)) continue;
    let file: string;
    try {
      file = Bun.resolveSync(spec, dirname(path));
    } catch {
      // (no such file: Bun's error names it)
      continue;
    }
    out += code.slice(at, start) + "data:text/javascript," + encodeURIComponent(`export default ${JSON.stringify(asset(file))}`);
    at = end;
  }
  return out + code.slice(at);
}

/** Whether the app in `root` uses fk's router: a `routes/` folder, or a module importing fk/router or fk/routes. */
function usesRouter(root: string): boolean {
  if (existsSync(join(root, "routes"))) return true;
  const imports = /\b(?:from|import)\s*\(?\s*["']fk\/(?:router|routes)["']/;
  const walk = (dir: string): boolean => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist") continue;
      const path = join(dir, e.name);
      if (e.isDirectory() ? walk(path) : /\.[jt]sx?$/.test(e.name) && imports.test(readFileSync(path, "utf8"))) return true;
    }
    return false;
  };
  try {
    return walk(root);
  } catch {
    // unreadable: mark them (correct either way, a few bytes more)
    return true;
  }
}

/** A module's top-level components: capitalized functions, classes and constants. */
const COMPONENT = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+|const\s+|let\s+|var\s+|class\s+)(\p{Lu}[\w$\u0080-\uffff]*)/gmu;
/** Exports that are not components (a store, a signal, a helper): the module cannot take its update alone. */
const OTHER_EXPORT = /^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+(?!(?:load|paths)\b)[a-z_$]|^export\s*(?:\{|\*)/m;
/** `export default` of an expression (an anonymous component), at a line's start or after a `;` (the compiler writes its templates on line 1, before it, so every other line stays: #143). */
const DEFAULT_EXPR = /(?:^|;)[ \t]*export\s+default\s+(?!(?:async\s+)?function\s*\*?\s*[A-Za-z_$\u0080-\uffff]|class\s+[A-Za-z_$\u0080-\uffff])/m;

/** A module's code with its components registered for hot updates (see the hot option). */
function hotModule(source: string, code: string, path: string, module: string, ssr: boolean): string {
  const names = new Set<string>();
  // (the source with its strings, comments and JSX text blanked: a component in a code sample is none)
  const written = mask(source, /x$/.test(path));
  for (const m of written.matchAll(COMPONENT)) names.add(m[1]!);
  const left = mask(code);
  // (one that only `load` renders is not in the browser's code)
  const entries = [...names].filter((n) => new RegExp(`(?:(?:function\\s*\\*?|const|let|var|class)\\s+|,\\s*)${n.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`).test(left));
  // an anonymous default export: named, so it can be registered
  // (found in the code with its strings and comments blanked: a `;export default` in a string is none)
  const at = DEFAULT_EXPR.exec(left);
  if (at !== null) {
    const start = at.index + at[0].indexOf("export");
    code = code.slice(0, start) + "const $$default = " + code.slice(at.index + at[0].length) + "\nexport default $$default;";
    entries.push("default: $$default");
  }
  if (entries.length === 0) return code;
  // in Bun's dev bundler, called directly (it reads the call; behind a test
  // it does not take it); on the server, registered only (the same regions)
  const accept = !ssr && !OTHER_EXPORT.test(written);
  return (
    code +
    // from fk/internal/hot, which only this code imports: Bun's dev server sends a
    // module shared by the app (fk's index) again with an update that changes
    // what an importer uses of it, and that update would reload the page
    `\n;import { $register as _$register } from ${JSON.stringify(module + "/internal/hot")};\n_$register(${JSON.stringify(path)}, { ${entries.join(", ")} });\n` +
    (accept ? "import.meta.hot.accept();\n" : "")
  );
}

/**
 * A module for the browser: its `load` and `paths` removed (a route file, see the routes
 * option), and the imports only the removed code used (`load`'s, a server
 * function's).
 */
const dropLoad = (code: string, load = true, loader: "tsx" | "ts" | "js" = "tsx") => {
  const out = new Bun.Transpiler({
    loader,
    exports: { eliminate: load ? ["load", "paths"] : [] },
    trimUnusedImports: true,
    deadCodeElimination: true,
    // (its output may be what is used: the JSX the compiler left is calls in it, of what it imports)
    autoImportJSX: true,
    // left for the build's define: the transpiler would write this process's value
    define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
    tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } },
  }).transformSync(code);
  return inPlace(code, out, load, loader) ?? out;
};

/** A file of data: it does nothing as it loads. */
const DATA_SPEC = /\.(?:jsonc?|json5|toml|ya?ml|txt|md)(?:[?#].*)?$/;

/**
 * `code` with `import "./elements"` beside an import that nothing in the file names (`source`: it, as it came): in
 * JavaScript that loads its module all the same, for what it does then (`customElements.define(…)`), and the steps
 * after this take it out, as TypeScript does (#590). One that the file only exports, too. Not one only a server has,
 * nor what the server's code uses (`servers`, see server-exports.ts), as for one only `load` names.
 */
function loadingUnnamed(code: string, source: string, loader: "tsx" | "jsx" | "ts" | "js", servers: (local: string) => boolean): string {
  const typed = loader.startsWith("ts");
  if (typed && !/(?<![\w$\u0080-\uffff])export\s*\{/.test(source)) return code;
  try {
    const was = scan(source, undefined, /x$/.test(loader));
    const a = scan(code, undefined, /x$/.test(loader));
    if (typeof was === "string" || typeof a === "string") return code;
    const refs = (l: string) => was.items.some((it) => it.refs.has(l));
    const localsOf = ({ named, ns }: ImportDecl) => [...named.map(([, l]) => l), ...(ns === undefined ? [] : [ns])];
    // (most are named, and nothing is parsed)
    if (was.imports.every((d) => localsOf(d).length === 0 || localsOf(d).every(refs)) && typed) return code;
    const out = new Bun.Transpiler({ loader, trimUnusedImports: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(source);
    const used = new Set(importsOf(out).flatMap(localsOf));
    const unnamed = (l: string) => (used.has(l) ? !refs(l) : !typed);
    let res = code;
    for (const d of [...a.imports].reverse()) {
      const locals = localsOf(d);
      if (locals.length === 0 || !locals.every(unnamed) || ofServer(d.spec) || DATA_SPEC.test(d.spec) || /\}\s*;?\s*$/.test(a.m.slice(d.start, d.end)) || locals.some(servers)) continue;
      res = `${res.slice(0, d.end)}${/;\s*$/.test(res.slice(d.start, d.end)) ? "" : ";"} import ${JSON.stringify(d.spec)};${res.slice(d.end)}`;
    }
    return res;
  } catch {
    // (its own error comes with the build)
    return code;
  }
}

/**
 * What the transpiler dropped (`out`: its output), blanked in the file's own
 * text: the browser's lines and columns stay the file's (the transpiler
 * prints the module again, its blank lines and dropped statements gone, and
 * DevTools, a stack, Bun's source map would point lines above: #138). Kept:
 * every statement whose names `out` still has, an import's names `out`
 * imports, what declares nothing (the module's code that runs, its default
 * export). Null, and the transpiler's output used, for a module fk cannot read
 * for certain (see scan), or one whose kept code still names a dropped
 * import.
 */
function inPlace(code: string, out: string, load: boolean, loader: "tsx" | "ts" | "js"): string | null {
  const a = scan(code, undefined, loader === "tsx");
  if (typeof a === "string") return null;
  const used = new Set(mask(out, false).match(IDENTS) ?? []);
  const kept = importsOf(out);
  const keptLocal = new Set(kept.flatMap((d) => [...d.named.map((n) => n[1]), ...(d.ns !== undefined ? [d.ns] : [])]));
  const keptSpec = new Set(kept.map((d) => d.spec));
  const cuts: Edit[] = [];
  /** `code` from `start` to `end` replaced by `text` and as many newlines as it held, its lines kept */
  const cut = (start: number, end: number, text = "") => {
    const lines = code.slice(start, end).split("\n").length - 1;
    cuts.push({ start, end, text: text + "\n".repeat(Math.max(0, lines - (text.split("\n").length - 1))) });
  };
  const gone = (it: (typeof a.items)[number]) => it.names.length > 0 && ((load && it.exported === "named" && it.names.some((n) => n === "load" || n === "paths")) || it.names.every((n) => !used.has(n)));
  // a `const`/`let`/`var`: its declarators all gone (the statement cut, `export` and all), or those that are, each with a comma
  const decls = new Map<number, (typeof a.items)[number][]>();
  for (const it of a.items) {
    if (it.decl === undefined) {
      if (gone(it)) cut(it.start, it.end);
      continue;
    }
    decls.set(it.decl.kw[0], [...(decls.get(it.decl.kw[0]) ?? []), it]);
    if (it.decl.last) {
      const all = decls.get(it.decl.kw[0])!;
      const first = all.findIndex((d) => !gone(d));
      if (first === -1) cut(it.decl.kw[0], it.decl.stmtEnd);
      else {
        // (not left to the transpiler: it keeps a `load` in a pattern, `{ load } = blog(url)`, and what it is given)
        if (first > 0) cut(all[0]!.start, all[first]!.start, /[\w$]/.test(code[all[0]!.start - 1]!) ? " " : "");
        for (let k = first + 1; k < all.length; k++) if (gone(all[k]!)) cut(all[k - 1]!.end, all[k]!.end);
      }
    }
  }
  /** `code` with the cuts made; null when two are one over the other */
  const edited = (cuts: Edit[]): string | null => {
    let res = "";
    let at = 0;
    for (const c of ended(code, a.stmts, cuts).sort((x, y) => x.start - y.start || x.end - y.end)) {
      if (c.start < at) return null;
      res += code.slice(at, c.start) + c.text;
      at = c.end;
    }
    return res + code.slice(at);
  };
  // `out` still has a `load` in a pattern (`{ load } = blog(url)`), and the imports it names: they stay if what is left names them
  if (a.items.some((it) => gone(it) && it.names.some((n) => used.has(n)))) {
    const rest = edited([...cuts, ...a.imports.map(({ start, end }) => ({ start, end, text: "" }))]);
    if (rest === null) return null;
    try {
      const still = named(rest, [...keptLocal], loader);
      for (const l of keptLocal) if (!still.has(l)) keptLocal.delete(l);
    } catch {
      return null;
    }
  }
  const dropped = new Set<string>();
  for (const d of a.imports) {
    const locals = [...d.named.map((n) => n[1]), ...(d.ns !== undefined ? [d.ns] : [])];
    const stay = d.named.filter((n) => keptLocal.has(n[1]));
    for (const l of locals) if (!keptLocal.has(l)) dropped.add(l);
    if (locals.length === 0) {
      if (!keptSpec.has(d.spec)) cut(d.start, d.end);
    } else if (stay.length === 0 && (d.ns === undefined || !keptLocal.has(d.ns))) cut(d.start, d.end);
    else if (stay.length < d.named.length || (d.ns !== undefined && !keptLocal.has(d.ns))) {
      const def = stay.find((n) => n[0] === "default");
      const named = stay.filter((n) => n[0] !== "default").map((n) => (n[0] === n[1] ? n[1] : `${quoted(n[0])} as ${n[1]}`));
      const rest = d.ns !== undefined && keptLocal.has(d.ns) ? `* as ${d.ns}` : named.length > 0 ? `{ ${named.join(", ")} }` : "";
      cut(d.start, d.end, `import ${[def?.[1] ?? "", rest].filter((x) => x !== "").join(", ")} from ${JSON.stringify(d.spec)};`);
    }
  }
  // `export { load }`: a list fk does not cut
  if (load && (a.exports.has("load") || a.exports.has("paths")) && !used.has("load") && !used.has("paths") && a.items.every((it) => it.exported !== "named" || !it.names.some((n) => n === "load" || n === "paths"))) return null;
  const res = edited(cuts);
  if (res === null) return null;
  // a dropped import still named by kept code (a reference the transpiler saw go with what it
  // dropped), its types aside (a name imported for a type only is no reference)
  try {
    const plain = new Bun.Transpiler({ loader, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(res);
    const left = new Set(mask(plain, false).match(IDENTS) ?? []);
    // (by its parser: `site.db` and `{ db: 1 }` do not name an import `db`)
    if (named(plain, [...dropped].filter((d) => left.has(d) && !keptLocal.has(d)), "js").size > 0) return null;
  } catch {
    return null;
  }
  return res;
}

const IDENTS = /[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/g;

/**
 * fk dev: each `const count = signal(0)` (a memo, a store) of the module as
 * `$named(signal(0), "count", "routes/x.tsx:6")`, for the assistant tools to
 * name the signals alive on the page (see src/dev/hot.ts). In the browser's
 * bundle of fk dev only; its lines kept (what is added is on the
 * declaration's lines, the import on the last).
 */
function namedSignals(code: string, file: string, module: string, jsx = true): string {
  const fns = new Set<string>();
  for (const d of importsOf(code)) if (d.spec === module) for (const [name, local] of d.named) if (name === "signal" || name === "memo" || name === "store") fns.add(local);
  if (fns.size === 0) return code;
  const m = mask(code, jsx);
  const edits: { at: number; text: string }[] = [];
  // the braces open where each declaration starts (0: the module's level), counted as the matches come
  let braces = 0;
  let from = 0;
  for (const x of m.matchAll(NAMED_DECL)) {
    for (; from < x.index!; from++) {
      const c = m[from];
      if (c === "{") braces++;
      else if (c === "}") braces--;
    }
    if (!fns.has(x[2]!)) continue;
    const open = x.index! + x[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let i = open; i < m.length; i++) {
      const c = m[i];
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (--depth === 0) {
          close = i;
          break;
        }
      }
    }
    if (close === -1) continue;
    const line = code.slice(0, x.index!).split("\n").length;
    // (the call's name: after the declaration's `=`)
    const start = x.index! + x[0].indexOf(x[2]!, x[0].indexOf("=") + 1);
    edits.push({ at: start, text: "_$named(" }, { at: close + 1, text: `, ${JSON.stringify(x[1])}, ${JSON.stringify(`${file}:${line}`)}${braces === 0 ? ", 1" : ""})` });
  }
  if (edits.length === 0) return code;
  edits.sort((a, b) => b.at - a.at);
  for (const e of edits) code = code.slice(0, e.at) + e.text + code.slice(e.at);
  // (on a line of its own: the file may end in a // comment)
  return code + `\n;import { $named as _$named } from ${JSON.stringify(module + "/internal/hot")};`;
}

/** `const name = fn(` (`let`, `var`; a type annotation, type arguments, nested ones too): name, fn. */
const NAMED_DECL = /\b(?:const|let|var)\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?::[^=;]+?)?=\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?:<[^;]*?>)?\s*\(/g;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A CSS module's class names as a module (`export default { card: "card_x" }`),
 * from Bun's bundler: a module of one line that imports it, bundled in
 * memory (~2 ms). Its CSS is the browser's: here only the names.
 */
async function cssModule(path: string): Promise<string> {
  const entry = join(dirname(path), "__fk_css_module.js");
  const out = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: `export { default } from ${JSON.stringify(path)};` },
    target: "bun",
    throw: false,
    // a URL it names (public/'s url(/img/bg.svg)) not looked for: only the names are read
    // (the entry given back: a plugin that resolves nothing for it, Bun looks for it on the disk)
    plugins: [{ name: "fk-css-names", setup: (b) => void b.onResolve({ filter: /^\/(?!\/)/ }, (a) => (/\.css$/.test(a.importer) ? { path: a.path, external: true } : a.path === entry ? { path: entry } : undefined)) }],
  });
  const js = out.outputs.find((o) => o.kind === "entry-point");
  if (!out.success || js === undefined) throw new Error(`${relative(process.cwd(), path)}: ${out.logs.map(String).join("\n") || "not a CSS module Bun can bundle"}`);
  return js.text();
}

/**
 * A module of the browser's bundle in Bun's dev server, its CSS modules'
 * names written in: that bundler keeps a CSS module's stylesheet and drops
 * its JavaScript (`import s from "./a.module.css"` leaves `s` not defined).
 * The import stays for the stylesheet; the names are cssModule's, the
 * server's. A class added while the module is not bundled again gets its
 * name too: the suffix is the file's (`card_x`), the same for every class.
 */
async function cssModuleNames(code: string, path: string): Promise<string> {
  if (!code.includes(".module.css")) return code;
  const decls = importsOf(code).filter((d) => /\.module\.css$/.test(d.spec) && (d.named.length > 0 || d.ns !== undefined));
  for (let i = decls.length - 1; i >= 0; i--) {
    const d = decls[i]!;
    const js = await cssModule(Bun.resolveSync(d.spec, dirname(path)));
    const m = /=\s*(\{[^]*?\});?\s*export\s*\{\s*[\w$\u0080-\uffff]+\s+as\s+default\s*\}/.exec(js);
    if (m === null) throw new Error(`${relative(process.cwd(), path)}: the names of ${d.spec} were not found in Bun's output`);
    const names = new Function(`return ${m[1]}`)() as Record<string, string>;
    const first = Object.keys(names)[0];
    const suffix = first === undefined ? null : names[first]!.split(" ").at(-1)!.slice(first.length);
    const value = `new Proxy(${JSON.stringify(names)}, { get: (t, k) => t[k] ?? (typeof k === "string" && ${JSON.stringify(suffix)} !== null ? k + ${JSON.stringify(suffix)} : undefined) })`;
    const binds = d.named.map(([name, local]) => `const ${local} = ${name === "default" ? "__fk_css" : `__fk_css[${JSON.stringify(name)}]`};`);
    if (d.ns !== undefined) binds.push(`const ${d.ns} = { default: __fk_css };`);
    // on one line: the module's line numbers stay
    code = code.slice(0, d.start) + `import ${JSON.stringify(d.spec)}; ` + `const __fk_css${i} = ${value}; ` + binds.join(" ").replaceAll("__fk_css", `__fk_css${i}`) + code.slice(d.end);
  }
  return code;
}

const PRAGMA = /@jsxImportSource\s+(\S+)/;

/** A read of the environment: `process.env`, `import.meta.env` or `Bun.env`, and the name read (`.NAME` or `["NAME"]`), if any. */
const ENV_READ = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(process\s*\.\s*env|import\s*\.\s*meta\s*\.\s*env|Bun\s*\.\s*env)\b(?:\s*\.\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)|\s*(\[))?/g;

/**
 * `process.env.PUBLIC_NAME` of a variable that is not set, as `undefined`
 * (Bun's bundler writes in only those that are: in the browser the read
 * would throw, `process` is not defined). For a bundle: the browser's, a
 * built server's (the same value as the browser's).
 */
function unsetPublicEnv(code: string, jsx: boolean): string {
  if (!/\bPUBLIC_/.test(code)) return code;
  const reads = [...mask(code, jsx).matchAll(/(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)process\s*\.\s*env\s*\.\s*(PUBLIC_[\w$\u0080-\uffff]*)/g)].filter((m) => process.env[m[1]!] === undefined);
  for (let i = reads.length - 1; i >= 0; i--) {
    const m = reads[i]!;
    code = code.slice(0, m.index) + "undefined" + code.slice(m.index + m[0].length);
  }
  return code;
}

/**
 * The browser's module checked for environment variables: only
 * `process.env.PUBLIC_NAME` (written into the bundle when it is built, by
 * Bun's `env: "PUBLIC_*"`) and `process.env.NODE_ENV` reach it. Any other
 * read is a build error naming the variable and where it is: in the browser
 * it is not there (`process` is not defined), and its value must not be. `code`
 * is the module as the browser gets it (a route's `load`, a server
 * function's body removed); `source`, the file as written (for the line).
 */
function checkBrowserEnv(code: string, source: string, file: string, jsx: boolean): void {
  if (!/\benv\b/.test(code)) return;
  const masked = mask(code, jsx);
  for (const m of masked.matchAll(ENV_READ)) {
    const [, what, name, bracket] = m;
    const kind = what!.replace(/\s+/g, "");
    if (kind === "process.env" && name !== undefined && (name === "NODE_ENV" || name.startsWith("PUBLIC_"))) continue;
    const read = code.slice(m.index, m.index + m[0].length).replace(/\s+/g, "");
    // the line in the file as written (the browser's module may have lost lines above it)
    const at = source.indexOf(read);
    const line = (at >= 0 ? source : code).slice(0, at >= 0 ? at : m.index).split("\n").length;
    const where = `${file}:${line}: ${bracket !== undefined ? read + "…]" : read}`;
    const wanted = name !== undefined && name.startsWith("PUBLIC_") ? name : `PUBLIC_${name ?? "NAME"}`;
    throw new Error(
      name === undefined
        ? `${where} is read whole in code that runs in the browser. fk expected process.env.PUBLIC_NAME, written out for each variable: only those are written into the browser's bundle (when it is built). Write process.env.${wanted} for each one the page needs.`
        : kind !== "process.env"
          ? `${where} in code that runs in the browser. fk expected process.env.${wanted}: variables are read through process.env, and only PUBLIC_ ones reach the browser (written into its bundle when it is built). Write process.env.${wanted}.`
          : `${where} in code that runs in the browser. fk expected only PUBLIC_ variables there: they are written into the browser's bundle when it is built, so a secret would be public. Read ${name} on the server, in the page's load or a server() function, and pass the page what it needs; or name it ${wanted} if its value may be public.`,
    );
  }
}

/** The local names of fk's functions whose call has no effect (a signal made), for the split's (see src/build/split.ts). */
const pureCalls = (imports: ImportDecl[]) =>
  new Set(imports.filter((d) => d.spec === "fk").flatMap((d) => d.named.filter(([i]) => i === "signal").map(([, l]) => l)));

export function fk(options: FkPluginOptions = {}): BunPlugin {
  const module = options.module ?? "fk";
  const ssr = options.ssr === true;
  const root = options.root ?? (options.routes !== undefined ? dirname(options.routes) : process.cwd());
  // with the router, every <a href> is marked; without it, nothing is (see links)
  const links = options.links ?? (options.hot === true || (options.root === undefined && options.routes === undefined) || usesRouter(root));
  /**
   * A module's server functions (see src/build/server-fns.ts): on the server, each
   * given its id; in the browser, each a call to the server, its code and
   * what only it imports removed (`bodies`: that code). `trim`: the browser's
   * code needs its imports trimmed.
   */
  const serverFns = (code: string, path: string): { code: string; trim: boolean; bodies: string[] } => {
    if (/[\\/]node_modules[\\/]/.test(path) || !/\bserver\b/.test(code)) return { code, trim: false, bodies: [] };
    const jsx = /x$/.test(path);
    const masked = mask(code, jsx);
    const rel = fileId(root, path);
    checkNamespace(code, masked, rel);
    const local = serverName(code, masked);
    if (local === null) return { code, trim: false, bodies: [] };
    if (ssr) {
      checkLocals(code, masked, rel);
      return { code: serverSide(code, masked, local, rel, rel), trim: false, bodies: [] };
    }
    const out = browserSide(code, masked, local, rel, rel, module);
    if (out.count > 0) serverFiles().set(rel, path);
    // trimmed even with none found: what checks that server is no longer used
    return { code: out.code, trim: true, bodies: out.bodies };
  };
  /**
   * The browser's module, trimmed: it must not use fk/routes' server any more
   * (a use fk did not see would ship a server function's code). A real
   * parser's verdict (Bun's transpiler kept the import), whatever the scan
   * found.
   */
  const checked = (code: string, path: string, jsx: boolean) => {
    if (leftover(code, jsx))
      throw new ServerFnError(
        `${fileId(root, path)}: server is used in a way fk does not see as \`const name = server(…)\` at the module's top level; its code would ship to the browser. Write each server function so.`,
      );
    return code;
  };
  return {
    name: "fk",
    setup(build) {
      // the server's DOM layer in place of the browser's, for every module
      // that imports it (fk's index, the router, the JSX runtime)
      if (ssr) {
        const dom = `${SRC}/dom.ts`;
        build.onLoad({ filter: new RegExp(`^${escape(dom)}$`) }, () => ({
          contents: `export * from ${JSON.stringify(`${SRC}/server/dom.ts`)};`,
          loader: "ts",
        }));
      }
      // the browser's bundle (fk build's, Bun's dev server's): its modules checked for environment variables
      const config = (build as { config?: { target?: string } }).config;
      const browser = !ssr && config?.target === "browser";
      // a bundle, whose PUBLIC_ variables are written in (see unsetPublicEnv)
      const bundle = browser || (ssr && config !== undefined);
      // fk's own modules in a browser's bundle: its variables written in, as fk build's `define` does
      // (Bun's dev server takes no define: `process` is not there, and reading it threw)
      const defined = (build as { config?: { define?: Record<string, string> } }).config?.define ?? {};
      if (!ssr && (browser || options.hot))
        build.onLoad({ filter: new RegExp(`^${escape(SRC)}[\\\\/](routes|routes[\\\\/]\\w+|jsx-runtime|dom|head|fn|resource|router)\\.ts$`) }, async ({ path }) => ({
          // (a value the build defines wins: fk build's FK_BASE; Bun's dev server defines none)
          contents: (await Bun.file(path).text()).replace(/process\.env\.(FK_[A-Z_]+)/g, (_, name: string) => defined[`process.env.${name}`] ?? (name === "FK_BROWSER" ? '"1"' : "undefined")),
          loader: "ts",
        }));
      // the exports only the server uses, of a build's modules (not fk dev's: a save changes who uses what)
      const entrypoints = (build as { config?: { entrypoints?: string[] } }).config?.entrypoints ?? [];
      const whose = browser && !options.hot && options.root !== undefined && entrypoints.every((e) => /\.[jt]sx?$/.test(e));
      let sides: ReturnType<typeof serverExports> | undefined;
      const NONE = new Set<string>();
      const NOTHING = new Map<string, boolean>();
      const sidesOf = () => (sides ??= serverExports(entrypoints.map((e) => resolvePath(e)), options.routes, options.server, SRC, files));
      const goneOf = (path: string) => (!whose || /[\\/]node_modules[\\/]/.test(path) ? NONE : sidesOf().gone(path));
      /** Whether a module is a page's or a layout's (see inRoutes), with a `load` or `paths` in it: the browser's has neither. */
      const isPage = (path: string, code: string) => !ssr && inRoutes(path, options.routes) && /\b(?:load|paths)\b/.test(code);
      const idleOf = (path: string) => (!whose || /[\\/]node_modules[\\/]/.test(path) ? NOTHING : sidesOf().idle(path));
      const importsIn = (path: string) => (whose ? (local: string) => sidesOf().imports(path, local) : () => false);
      /** whether a module of the app's asks which side it is on: its part for the server is taken out */
      const asked = (path: string, code: string) => whose && !/[\\/]node_modules[\\/]/.test(path) && (asksWindow(code) || sidesOf().asks(path));
      const usedOf = (path: string) => (whose ? (name: string) => sidesOf().used(path, name) : undefined);
      const files = newFiles();
      /** what the exports a module imports are worth on each side (a build's files are read once; fk dev's change) */
      const worthOf = (path: string) => (whose ? (sidesOf(), importedBy(path, files)) : importedBy(path));
      const neededOf = (path: string) => (whose ? (name: string) => sidesOf().needed(path, name) : undefined);
      const loadsOf = (path: string) => (whose ? (name: string) => sidesOf().loads(path, name) : undefined);
      /** Warns of what a module still runs in the browser with a value that looks like a secret (see kept.ts). */
      const sayKept = (code: string, source: string, path: string, loader: "tsx" | "ts" | "js", shared: (() => string[])[]) => {
        if (!whose || path.startsWith(SRC + sep) || /[\\/]node_modules[\\/]/.test(path)) return;
        for (const { line, as } of keptSecrets(code, source, loader, usedOf(path)!, (name) => sidesOf().ran(path, name), shared)) {
          const at = line === undefined ? "" : ` (line ${line})`;
          const message =
            as === "object"
              ? `a secret (a password, a URL with one, a token) is in an object the page's code uses, which is sent whole: anyone can read it. fk expected it in a constant of its own, which only the server uses, or read from process.env${at}`
              : as === "used"
                ? `a secret token is in what the page's code uses, sent to the browser: anyone can read it. fk expected the call that needs it in load or a server() function, and the token in a constant only they use, or read from process.env${at}`
                : `a value that looks like a secret is in code that runs as the module loads, in the browser too: anyone can read it. fk expected it in what only the server uses (a constant that load or a server() function uses, or a module only they import), or read from process.env; for the browser only, inside if (typeof window !== "undefined")${at}`;
          if (options.warn !== undefined) options.warn(path, message);
          else console.warn(`\x1b[33mfk\x1b[0m ${fileId(options.root ?? "", path)}: ${message}`);
        }
      };
      /** The data files a module of the browser's takes by name, imported so; a warning of one with what looks like a secret in what is taken (see data.ts). */
      const withData = async (code: string, path: string) => {
        if (!whose || path.startsWith(SRC + sep) || /[\\/]node_modules[\\/]/.test(path) || !sidesOf().readsData(path)) return code;
        const { code: out, uses } = await takes(path);
        for (const use of uses) {
          const found = secretsIn(use);
          if (found.length === 0) continue;
          const by = fileId(root, path);
          const what = found[0] === "" ? "" : ` (${found.slice(0, 3).join(", ")}${found.length > 3 ? ", …" : ""})`;
          const message = `a value that looks like a secret${what} is in the browser's bundle, by ${by}: anyone can read it. ${use.names === null && typeof use.data !== "string" ? `The file is sent whole, as ${by} reads it other than by name (config.title, const { title } = config): fk expected each value named, or the secret in a file only the server's code imports` : "fk expected it in a file only the server's code imports"}, or read from process.env`;
          if (options.warn !== undefined) options.warn(use.path, message);
          else console.warn(`\x1b[33mfk\x1b[0m ${fileId(root, use.path)}: ${message}`);
        }
        if (out === code) return code;
        // (a module that fails says so when it is its turn)
        whole ??= Promise.all(sidesOf().data().map((at) => takes(at).catch(() => ({ uses: [] })))).then((all) => new Set(all.flatMap((t) => t.uses.flatMap((u) => (u.names === null ? [u.path] : [])))));
        const files = await whole;
        return uses.some((u) => files.has(u.path)) ? dataByName(code, loaderOf(path), dirname(path), theirs, files, usedOf(path)).code : out;
      };
      const loaderOf = (path: string) => (jsxFilter.test(path) ? "tsx" : /\.m?ts$/.test(path) ? "ts" : "js");
      const theirs = (file: string) => options.reads?.some((r) => new RegExp(r.source, r.flags.replace(/[gy]/g, "")).test(file)) === true;
      /** What each module takes of the data files, and the files one takes whole. */
      const took = new Map<string, Promise<ReturnType<typeof dataByName>>>();
      const takes = (path: string) => {
        let t = took.get(path);
        if (t === undefined) took.set(path, (t = pageOf(path).then(({ contents }) => dataByName(contents, loaderOf(path), dirname(path), theirs, undefined, usedOf(path)))));
        return t;
      };
      let whole: Promise<Set<string>> | undefined;
      /** A module's code for the page, its data files as it imports them: once a build, as what one takes of a file is asked by the others. */
      const pages = new Map<string, Promise<Page>>();
      const pageOf = (path: string) => {
        let p = pages.get(path);
        if (p !== undefined) return p;
        p = jsxFilter.test(path) ? jsxPage(path) : plainPage(path);
        if (whose) pages.set(path, p);
        return p;
      };
      const jsxPage = async (path: string): Promise<Page> => {
        const source = await Bun.file(path).text();
        const pragma = PRAGMA.exec(source);
        const skip =
          process.env.FK_COMPILE === "0" ||
          // either separator: Windows paths use backslashes
          /[\\/]node_modules[\\/]/.test(path) ||
          (pragma !== null && pragma[1] !== module);
        const warn = (message: string) => (options.warn !== undefined ? options.warn(path, message) : console.warn(`${path}: ${message}`));
        let contents = skip ? source : compiled(source, path, { module, warn, ssr, links, base: options.base, data: whose ? (spec) => isDataFile(spec, dirname(path)) : undefined });
        const fns = serverFns(contents, path);
        const before = contents;
        contents = fns.code;
        const route = isPage(path, contents);
        const servers = goneOf(path);
        const shared: (() => string[])[] = [];
        if (route || fns.trim || servers.size > 0 || asked(path, contents)) contents = loadingUnnamed(contents, before, path.endsWith(".jsx") ? "jsx" : "tsx", importsIn(path));
        if (route || fns.trim || servers.size > 0) contents = dropLoad(withoutServerOnly(contents, fns.bodies, route, "tsx", fileId(root, path), servers, usedOf(path), worthOf(path), shared, neededOf(path), loadsOf(path)), route);
        else if (whose && !/[\\/]node_modules[\\/]/.test(path) && sidesOf().asks(path)) contents = askingWindow(contents, "tsx", worthOf(path)).code;
        if (fns.trim) contents = checked(contents, path, true);
        // the app's modules, compiled or not (a package's are as Bun bundles them)
        const own = !/[\\/]node_modules[\\/]/.test(path);
        if (browser && own) checkBrowserEnv(contents, source, fileId(root, path), true), sayKept(contents, source, path, "tsx", shared);
        return { source, contents: whose && own ? withoutIdle(forPage(contents, "tsx"), idleOf(path), "tsx") : contents };
      };
      /** A .tsx/.jsx module, compiled. */
      const jsxModule = async (path: string): Promise<{ contents: string; loader: "tsx" | "jsx" | "ts" | "js" }> => {
        const { source, contents: page } = await pageOf(path);
        const loader = path.endsWith(".tsx") ? "tsx" : "jsx";
        const pragma = PRAGMA.exec(source);
        const own = !/[\\/]node_modules[\\/]/.test(path);
        let contents = await withData(page, path);
        if (bundle && own) contents = unsetPublicEnv(contents, true);
        if (options.hot && browser && own) contents = await cssModuleNames(contents, path);
        if (options.hot && browser && own) contents = namedSignals(contents, fileId(root, path), module);
        if (options.asset !== undefined && own) contents = assetUrls(contents, path, options.asset, true);
        if (options.hot && !/[\\/]node_modules[\\/]/.test(path)) contents = hotModule(source, contents, path, module, ssr);
        // what stays JSX goes to fk's runtime: a plugin's output loaded at
        // runtime (Bun.plugin) does not get the tsconfig's jsxImportSource
        // (on the first line, so line numbers stay)
        return { contents: pragma === null && !/[\\/]node_modules[\\/]/.test(path) ? `/** @jsxImportSource ${module} */ ${contents}` : contents, loader };
      };
      // a stylesheet's url(/img/bg.svg): a file of public/, served at that path (under the
      // deploy base), as an <img src> names it; Bun would look for it on the disk's root
      // (a bundle's: where code runs as it is, Bun never reads a stylesheet's URLs)
      if (config !== undefined)
        // (never a module's path: a hook that takes those, though it gives them back, costs fk dev its
        // hot updates, every save a reload of the page)
        build.onResolve({ filter: /^\/(?!\/)(?!.*\.(?:[cm]?[jt]sx?|json)$)/ }, ({ path, importer, kind }) => {
          if (kind?.startsWith("entry-point") || !/\.css$/.test(importer ?? "") || existsSync(path)) return;
          const file = path.replace(/[?#].*$/, "");
          let name: string | undefined;
          try {
            name = decodeURIComponent(file);
          } catch {}
          if (name !== undefined && existsSync(join(root, "public", name))) return { path: (options.base ?? "") + path, external: true };
          throw new Error(
            `${fileId(root, importer)}: url(${path}): fk expected a file of public/ at that path (an absolute URL is one of public/'s), or a path from the stylesheet (url("./bg.svg"), bundled with it), and found no public${file}`,
          );
        });
      // CSS modules where code runs as it is (fk dev's server, tests,
      // fk/ssr-plugin), not bundled: Bun gives them no names there ({}), a
      // bundle (the browser's, a built server) does. Their names, as a bundle
      // would give them (from the file's path: the same in every build of
      // this folder, and in Bun's dev server)
      if ((build as { config?: unknown }).config === undefined)
        build.onLoad({ filter: /\.module\.css$/ }, async ({ path }) => ({ contents: await cssModule(path), loader: "js" }));
      // server functions in modules without JSX (lib/posts.ts); the others as they are
      // (packages not, nor fk's own modules when it is not one: Bun loads
      // them as it does, each a call into JavaScript less)
      const plainPage = async (path: string): Promise<Page> => {
        const source = await Bun.file(path).text();
        const loader = /\.m?ts$/.test(path) ? "ts" : "js";
        const fns = serverFns(source, path);
        const route = isPage(path, fns.code);
        const servers = goneOf(path);
        const shared: (() => string[])[] = [];
        const code = route || fns.trim || servers.size > 0 || asked(path, fns.code) ? loadingUnnamed(fns.code, source, loader, importsIn(path)) : fns.code;
        let contents = route || fns.trim || servers.size > 0 ? dropLoad(withoutServerOnly(code, fns.bodies, route, loader, fileId(root, path), servers, usedOf(path), worthOf(path), shared, neededOf(path), loadsOf(path)), route, loader) : whose && sidesOf().asks(path) ? askingWindow(code, loader, worthOf(path)).code : code;
        if (fns.trim) contents = checked(contents, path, false);
        if (browser) checkBrowserEnv(contents, source, fileId(root, path), false), sayKept(contents, source, path, loader, shared);
        return { source, contents: whose ? withoutIdle(forPage(contents, loader), idleOf(path), loader) : contents };
      };
      /** A .ts/.js module of the app's. */
      const plainModule = async (path: string): Promise<{ contents: string; loader: "tsx" | "jsx" | "ts" | "js" }> => {
        const loader = /\.m?ts$/.test(path) ? "ts" : "js";
        let contents = await withData((await pageOf(path)).contents, path);
        if (bundle) contents = unsetPublicEnv(contents, false);
        if (options.hot && browser) contents = await cssModuleNames(contents, path);
        if (options.hot && browser) contents = namedSignals(contents, fileId(root, path), module, false);
        if (options.asset !== undefined) contents = assetUrls(contents, path, options.asset, false);
        return { contents, loader };
      };
      const jsxFilter = options.filter ?? /\.[jt]sx$/;
      const plainFilter = new RegExp(`^(?!.*[\\\\/]node_modules[\\\\/])(?!${escape(SRC)}[\\\\/]).*\\.m?[jt]s$`);
      if (!(options.split === true && browser && !options.hot)) {
        build.onLoad({ filter: jsxFilter }, ({ path }) => jsxModule(path));
        build.onLoad({ filter: plainFilter }, ({ path }) => plainModule(path));
        return;
      }
      // split by export (see src/build/split.ts): each module as compiled, once a build
      const loaded = new Map<string, Promise<{ contents: string; loader: "tsx" | "jsx" | "ts" | "js" }>>();
      const load = (path: string) => {
        let l = loaded.get(path);
        if (l === undefined) loaded.set(path, (l = jsxFilter.test(path) ? jsxModule(path) : plainModule(path)));
        return l;
      };
      const routesDir = options.routes;
      // the build's entries are loaded whole (a page's module, the client's)
      const entries = new Set(entrypoints.map((e) => resolvePath(e)));
      /** A module fk may split: the app's own (not a package's, not fk's, not a route file: those are loaded whole). */
      const splittable = (path: string) =>
        path.startsWith(root + "/") &&
        !/[\\/]node_modules[\\/]/.test(path) &&
        !path.startsWith(SRC + "/") &&
        !/[\\/]\.fk[\\/]/.test(path) &&
        !entries.has(path) &&
        (routesDir === undefined || !path.startsWith(routesDir + "/")) &&
        (jsxFilter.test(path) || plainFilter.test(path));
      const self = (path: string) => (k: number) => `${path}?fk-part=${k}`;
      const analyses = new Map<string, Promise<Analysis | null>>();
      /** The module's parts, or null: it stays whole (cannot be split, or one part fails to parse: never a broken part). */
      const analysis = (path: string) => {
        let a = analyses.get(path);
        if (a === undefined)
          analyses.set(
            path,
            (a = (async () => {
              if (!splittable(path)) return null;
              const { contents, loader } = await load(path);
              const r = analyze(contents, pureCalls, undefined, loader === "tsx" || loader === "jsx");
              if (typeof r === "string") return null;
              const t = new Bun.Transpiler({ loader });
              try {
                // its exports, as Bun's parser reads them, are those fk read
                const scanned = new Set(t.scan(contents).exports);
                const ours = new Set(r.exports.keys());
                if (scanned.size !== ours.size || [...scanned].some((n) => !ours.has(n))) return null;
                for (let k = 0; k < r.parts; k++) t.transformSync(partCode(contents, r, k, self(path)));
              } catch {
                return null;
              }
              return r;
            })()),
          );
        return a;
      };
      /** Where an export of `path`'s module is: a part's specifier and name, a module's namespace, or null (the module as a whole). */
      const target = async (path: string, name: string, seen = new Set<string>()): Promise<{ spec: string; name: string } | { ns: string } | null> => {
        if (seen.has(path)) return null;
        seen.add(path);
        const a = await analysis(path);
        if (a === null) return null;
        const e = a.exports.get(name);
        if (e?.kind === "local") {
          const t = local(a, name, e.local);
          return { spec: self(path)(t.part), name: t.name };
        }
        const dir = dirname(path);
        const via = async (spec: string, n: string): Promise<{ spec: string; name: string } | null> => {
          const abs = resolveFrom(spec, dir);
          if (abs === null) return null;
          if (!/^[./]/.test(spec)) return { spec, name: n };
          const deeper = await target(abs, n, seen);
          if (deeper !== null) return "ns" in deeper ? null : deeper;
          return { spec: abs, name: n };
        };
        if (e?.kind === "re") return via(e.spec, e.name);
        if (e?.kind === "ns") {
          const abs = resolveFrom(e.spec, dir);
          return abs === null ? null : { ns: /^[./]/.test(e.spec) ? abs : e.spec };
        }
        if (name === "default") return null;
        // export *: the one module among them that has it (none or two: the whole module)
        const found: { spec: string; name: string }[] = [];
        for (const spec of a.stars) {
          const abs = resolveFrom(spec, dir);
          if (abs === null || !/^[./]/.test(spec)) return null;
          const names = await exportNames(abs);
          if (names === null) return null;
          if (names.has(name)) {
            const t = await via(spec, name);
            if (t === null) return null;
            found.push(t);
          }
        }
        return found.length === 1 ? found[0]! : null;
      };
      /** A module's export names (without `export *`'s), or null when fk cannot tell. */
      const exportNames = async (path: string): Promise<Set<string> | null> => {
        const a = await analysis(path);
        if (a !== null) return a.stars.length > 0 ? null : new Set(a.exports.keys());
        if (!splittable(path) && !path.startsWith(root + "/")) return null;
        try {
          const { contents, loader } = await load(path);
          const s = new Bun.Transpiler({ loader }).scan(contents);
          return /\bexport\s*\*/.test(contents) ? null : new Set(s.exports);
        } catch {
          return null;
        }
      };
      /** A specifier from `dir`, as a path (a package's too, to compare), or null. */
      const resolveFrom = (spec: string, dir: string) => {
        try {
          return Bun.resolveSync(spec, dir);
        } catch {
          return null;
        }
      };
      /**
       * `code`'s imports of modules fk splits, each pointed at the parts it
       * names (and the module's base: what it runs runs as it did); any it
       * cannot place stays an import of the whole module.
       */
      const rewrite = async (code: string, path: string) => {
        // (no import of a file by path: nothing to point at a part)
        if (!/(?:from|import)\s*["'][./]/.test(code)) return code;
        const decls = importsOf(code);
        if (decls.length === 0) return code;
        const dir = dirname(path);
        let out = code;
        for (const d of [...decls].reverse()) {
          if (!/^[./]/.test(d.spec) || d.ns !== undefined) continue;
          const abs = resolveFrom(d.spec, dir);
          if (abs === null) continue;
          const a = await analysis(abs);
          if (a === null) continue;
          const lines: string[] = [];
          if (a.base) lines.push(`import ${JSON.stringify(self(abs)(0))};`);
          const whole: [string, string][] = [];
          for (const [imported, as] of d.named) {
            const t = await target(abs, imported);
            if (t === null) whole.push([imported, as]);
            else if ("ns" in t) lines.push(`import * as ${as} from ${JSON.stringify(t.ns)};`);
            else lines.push(`import { ${quoted(t.name)} as ${as} } from ${JSON.stringify(t.spec)};`);
          }
          if (whole.length > 0) lines.push(`import { ${whole.map(([i, l]) => `${quoted(i)} as ${l}`).join(", ")} } from ${JSON.stringify(d.spec)};`);
          // (none: what is below it does not go on with what is above, see ended)
          if (lines.length === 0) lines.push(";");
          // the statement's lines kept: what follows keeps its line numbers
          const breaks = code.slice(d.start, d.end).split("\n").length - 1;
          out = out.slice(0, d.start) + lines.join(" ") + "\n".repeat(breaks) + out.slice(d.end);
        }
        return out;
      };
      build.onResolve({ filter: /\?fk-part=\d+$/ }, ({ path }) => ({ path, namespace: "file" }));
      build.onLoad({ filter: /\?fk-part=\d+$/ }, async ({ path }) => {
        const at = path.lastIndexOf("?fk-part=");
        const file = path.slice(0, at);
        const a = (await analysis(file))!;
        const { contents, loader } = await load(file);
        // a part's imports are all in its end (its file's are blanked): only that is read
        const code = partCode(contents, a, Number(path.slice(at + 9)), self(file));
        const tail = code.lastIndexOf("\n;");
        return { contents: code.slice(0, tail) + (await rewrite(code.slice(tail), file)), loader };
      });
      const own = async ({ path }: { path: string }) => {
        const a = await analysis(path);
        if (a !== null) return { contents: await rewrite(facadeCode(a, self(path)), path), loader: "ts" as const };
        const { contents, loader } = await load(path);
        return { contents: await rewrite(contents, path), loader };
      };
      build.onLoad({ filter: jsxFilter }, own);
      build.onLoad({ filter: plainFilter }, own);
    },
  };
}

export default fk();

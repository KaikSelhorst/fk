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
import { dirname, join, relative } from "node:path";
import { compile } from "./compiler";
import { browserSide, checkLocals, checkNamespace, fileId, leftover, mask, serverName, ServerFnError, serverSide } from "./server-fns";

export interface FkPluginOptions {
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
   * The app's `routes/` folder (file-based routing, fk/routes): in the
   * browser's build, its files lose their `load` export and what only it
   * imports (it runs on the server).
   */
  routes?: string;
  /**
   * Hot components (development: fk dev turns it on): each module registers
   * its components, and one that exports only components accepts its own
   * updates (see src/hot.ts).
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

/**
 * The modules with server functions the browser's build has seen, by their
 * path from the app's folder (their absolute path): a build's server imports
 * them, a dev server loads one when it is called (see fnResponse in fk/routes).
 */
export const serverFiles = (): Map<string, string> => ((globalThis as any)[Symbol.for("fk.serverFiles")] ??= new Map());

/** A module's top-level components: capitalized functions, classes and constants. */
const COMPONENT = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+|const\s+|let\s+|var\s+|class\s+)([A-Z][\w$]*)/gm;
/** Exports that are not components (a store, a signal, a helper): the module cannot take its update alone. */
const OTHER_EXPORT = /^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+(?!(?:load|paths)\b)[a-z_$]|^export\s*(?:\{|\*)/m;
/** `export default` of an expression (an anonymous component), at the start of a line. */
const DEFAULT_EXPR = /^export\s+default\s+(?!(?:async\s+)?function\s*\*?\s*[A-Za-z_$]|class\s+[A-Za-z_$])/m;

/** A module's code with its components registered for hot updates (see the hot option). */
function hotModule(source: string, code: string, path: string, module: string, ssr: boolean): string {
  const names = new Set<string>();
  for (const m of source.matchAll(COMPONENT)) names.add(m[1]!);
  let entries = [...names];
  // an anonymous default export: named, so it can be registered
  if (DEFAULT_EXPR.test(code)) {
    code = code.replace(DEFAULT_EXPR, () => "const $$default = ") + "\nexport default $$default;";
    entries.push("default: $$default");
  }
  if (entries.length === 0) return code;
  // in Bun's dev bundler, called directly (it reads the call; behind a test
  // it does not take it); on the server, registered only (the same regions)
  const accept = !ssr && !OTHER_EXPORT.test(source);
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
const dropLoad = (code: string, load = true, loader: "tsx" | "ts" | "js" = "tsx") =>
  new Bun.Transpiler({
    loader,
    exports: { eliminate: load ? ["load", "paths"] : [] },
    trimUnusedImports: true,
    deadCodeElimination: true,
    tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } },
  }).transformSync(code);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A CSS module's class names as a module (`export default { card: "card_x" }`),
 * from Bun's bundler: a module of one line that imports it, bundled in
 * memory (~2 ms). Its CSS is the browser's: here only the names.
 */
async function cssModule(path: string): Promise<string> {
  const entry = join(dirname(path), "__fk_css_module.js");
  const out = await Bun.build({ entrypoints: [entry], files: { [entry]: `export { default } from ${JSON.stringify(path)};` }, target: "bun", throw: false });
  const js = out.outputs.find((o) => o.kind === "entry-point");
  if (!out.success || js === undefined) throw new Error(`${relative(process.cwd(), path)}: ${out.logs.map(String).join("\n") || "not a CSS module Bun can bundle"}`);
  return js.text();
}

const PRAGMA = /@jsxImportSource\s+(\S+)/;

export function fk(options: FkPluginOptions = {}): BunPlugin {
  const module = options.module ?? "fk";
  const ssr = options.ssr === true;
  const root = options.root ?? (options.routes !== undefined ? dirname(options.routes) : process.cwd());
  // with the router, every <a href> is marked; without it, nothing is (see links)
  const links = options.links ?? (options.hot === true || (options.root === undefined && options.routes === undefined) || usesRouter(root));
  /**
   * A module's server functions (see src/server-fns.ts): on the server, each
   * given its id; in the browser, each a call to the server, its code and
   * what only it imports removed. `trim`: the browser's code needs its
   * imports trimmed.
   */
  const serverFns = (code: string, path: string): { code: string; trim: boolean } => {
    if (/[\\/]node_modules[\\/]/.test(path) || !/\bserver\b/.test(code)) return { code, trim: false };
    const jsx = /x$/.test(path);
    const masked = mask(code, jsx);
    const rel = fileId(root, path);
    checkNamespace(code, masked, rel);
    const local = serverName(code, masked);
    if (local === null) return { code, trim: false };
    if (ssr) {
      checkLocals(code, masked, rel);
      return { code: serverSide(code, masked, local, rel, rel), trim: false };
    }
    const out = browserSide(code, masked, local, rel, rel, module);
    if (out.count > 0) serverFiles().set(rel, path);
    // trimmed even with none found: what checks that server is no longer used
    return { code: out.code, trim: true };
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
        const dom = `${import.meta.dir}/dom.ts`;
        build.onLoad({ filter: new RegExp(`^${escape(dom)}$`) }, () => ({
          contents: `export * from ${JSON.stringify(`${import.meta.dir}/server/dom.ts`)};`,
          loader: "ts",
        }));
      }
      build.onLoad({ filter: options.filter ?? /\.[jt]sx$/ }, async ({ path }) => {
        const source = await Bun.file(path).text();
        const loader = path.endsWith(".tsx") ? "tsx" : "jsx";
        const pragma = PRAGMA.exec(source);
        const skip =
          process.env.FK_COMPILE === "0" ||
          // either separator: Windows paths use backslashes
          /[\\/]node_modules[\\/]/.test(path) ||
          (pragma !== null && pragma[1] !== module);
        const warn = (message: string) => console.warn(`${path}: ${message}`);
        let contents = skip ? source : compile(source, { module, warn, ssr, links });
        const fns = serverFns(contents, path);
        contents = fns.code;
        const route = !ssr && options.routes !== undefined && path.startsWith(options.routes) && /\b(?:load|paths)\b/.test(contents);
        if (route || fns.trim) contents = dropLoad(contents, route);
        if (fns.trim) contents = checked(contents, path, true);
        if (options.hot && !/[\\/]node_modules[\\/]/.test(path)) contents = hotModule(source, contents, path, module, ssr);
        // what stays JSX goes to fk's runtime: a plugin's output loaded at
        // runtime (Bun.plugin) does not get the tsconfig's jsxImportSource
        // (on the first line, so line numbers stay)
        return { contents: pragma === null && !/[\\/]node_modules[\\/]/.test(path) ? `/** @jsxImportSource ${module} */ ${contents}` : contents, loader };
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
      build.onLoad({ filter: new RegExp(`^(?!.*[\\\\/]node_modules[\\\\/])(?!${escape(import.meta.dir)}[\\\\/]).*\\.m?[jt]s$`) }, async ({ path }) => {
        const source = await Bun.file(path).text();
        const loader = /\.m?ts$/.test(path) ? "ts" : "js";
        const fns = serverFns(source, path);
        return { contents: fns.trim ? checked(dropLoad(fns.code, false, loader), path, false) : fns.code, loader };
      });
    },
  };
}

export default fk();

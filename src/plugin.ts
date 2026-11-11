// Bun plugin that runs the fk JSX compiler on .tsx/.jsx files.
//
//   Bun.build({ plugins: [fk()] })                 // builds
//   bunfig.toml: [serve.static] plugins = ["fk/plugin"]   // dev server
//   bunfig.toml: [test] preload = [...]            // tests (Bun.plugin(fk()))
//   Bun.build({ plugins: [fk({ ssr: true })] })    // a server build (fk/server)
//   bunfig.toml: preload = ["fk/ssr-plugin"]       // a server run with Bun
//
// Set FK_COMPILE=0 to disable it (everything then goes through the JSX runtime).
import type { BunPlugin } from "bun";
import { compile } from "./compiler";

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
}

/** A route file for the browser: its `load` and the imports only `load` used removed (see the routes option). */
const dropLoad = (code: string) =>
  new Bun.Transpiler({
    loader: "tsx",
    exports: { eliminate: ["load"] },
    trimUnusedImports: true,
    deadCodeElimination: true,
    tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } },
  }).transformSync(code);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PRAGMA = /@jsxImportSource\s+(\S+)/;

export function fk(options: FkPluginOptions = {}): BunPlugin {
  const module = options.module ?? "fk";
  const ssr = options.ssr === true;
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
        let contents = skip ? source : compile(source, { module, warn, ssr });
        if (!ssr && options.routes !== undefined && path.startsWith(options.routes) && /\bload\b/.test(contents)) contents = dropLoad(contents);
        // what stays JSX goes to fk's runtime: a plugin's output loaded at
        // runtime (Bun.plugin) does not get the tsconfig's jsxImportSource
        // (on the first line, so line numbers stay)
        return { contents: pragma === null && !/[\\/]node_modules[\\/]/.test(path) ? `/** @jsxImportSource ${module} */ ${contents}` : contents, loader };
      });
    },
  };
}

export default fk();

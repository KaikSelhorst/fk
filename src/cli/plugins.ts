// The app's own Bun plugins (bunfig.toml), beside fk's.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { PLUGIN, stop } from "./report";

/**
 * The app's own Bun plugins: bunfig.toml's `[serve.static] plugins`, Bun's
 * place for them (`bun ./index.html` reads it; Tailwind's docs put
 * `bun-plugin-tailwind` there), each resolved from the app's folder, fk's
 * own left out. fk adds them after its own to the browser's builds and to
 * fk dev's server.
 */
export function appPluginPaths(root: string): string[] {
  const file = join(root, "bunfig.toml");
  if (!existsSync(file)) return [];
  let list: unknown;
  try {
    list = (Bun.TOML.parse(readFileSync(file, "utf8")) as { serve?: { static?: { plugins?: unknown } } }).serve?.static?.plugins;
  } catch (e) {
    stop(`bunfig.toml: ${(e as Error).message}`);
  }
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.some((x) => typeof x !== "string"))
    stop(`bunfig.toml: [serve.static] plugins: fk expected a list of module names (["bun-plugin-tailwind"]) and found ${JSON.stringify(list)}`);
  const own = new Set([PLUGIN, resolve(import.meta.dir, "../build/plugin.ts")]);
  const out: string[] = [];
  for (const name of list as string[]) {
    let path: string;
    try {
      path = Bun.resolveSync(name, root);
    } catch {
      stop(`bunfig.toml: [serve.static] plugins: fk expected "${name}" installed in ${relative(process.cwd(), root) || "."} and found it nowhere. Install it: bun add -d ${name}`);
    }
    if (!own.has(path) && !/^fk\/(dev-)?plugin$/.test(name)) out.push(path);
  }
  return out;
}

const loadedPlugins = new Map<string, Bun.BunPlugin[]>();

/** The app's plugins (see appPluginPaths), loaded once; `check`: its CSS checked for Tailwind without its plugin (a build's error). */
export async function appPlugins(root: string, check = false): Promise<Bun.BunPlugin[]> {
  let plugins = loadedPlugins.get(root);
  if (plugins === undefined) {
    const paths = appPluginPaths(root);
    if (check) checkTailwind(root, paths, true);
    plugins = await Promise.all(
      paths.map(async (p) => {
        const m = (await import(p)) as { default?: unknown };
        const plugin = (m.default ?? m) as Bun.BunPlugin;
        if (typeof plugin?.setup !== "function") stop(`bunfig.toml: [serve.static] plugins: fk expected ${relative(root, p)} to export a Bun plugin (a { name, setup } object) and found ${typeof plugin}`);
        return plugin;
      }),
    );
    loadedPlugins.set(root, plugins);
  }
  return plugins;
}

/** An app's plugin, the files it reads itself (its onLoad's filters) added to `reads`: fk leaves how those are imported (see FkPluginOptions.reads). */
export const noted = (plugin: Bun.BunPlugin, reads: RegExp[]): Bun.BunPlugin => ({
  ...plugin,
  setup: (build) =>
    plugin.setup(
      new Proxy(build, {
        get(on, key) {
          const own = Reflect.get(on, key, on);
          if (typeof own !== "function") return own;
          return (...args: unknown[]) => {
            if (key === "onLoad") reads.push((args[0] as { filter: RegExp }).filter);
            return own.apply(on, args);
          };
        },
      }),
    ),
});

/** CSS importing Tailwind (v4's `@import "tailwindcss"`, v3's `@tailwind`). */
const TAILWIND = /@import\s+(?:url\()?["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)\b/;

/**
 * Tailwind's classes come from its plugin, which reads the app's files:
 * without it the CSS has Tailwind's base and none of the classes used, and
 * the page shows unstyled, nothing said. The CSS that imports it found, and
 * no plugin of Tailwind's in bunfig.toml: a build stops (`strict`), fk dev
 * warns, each saying what to add.
 */
export function checkTailwind(root: string, plugins: string[], strict: boolean) {
  if (plugins.some((p) => /tailwind/i.test(p))) return;
  const using = cssFiles(root).find((f) => TAILWIND.test(readFileSync(f, "utf8")));
  if (using === undefined) return;
  const message = `${relative(process.cwd(), using)} imports Tailwind, but no plugin makes its classes: fk expected bun-plugin-tailwind in bunfig.toml's [serve.static] plugins and found ${existsSync(join(root, "bunfig.toml")) ? "it missing" : "no bunfig.toml"}; without it the page has none of the classes it uses. Add it: bun add -d bun-plugin-tailwind, then in bunfig.toml:\n  [serve.static]\n  plugins = ["bun-plugin-tailwind"]`;
  if (strict) stop(message);
  console.warn(`\x1b[33mfk\x1b[0m ${message}`);
}

/** The app's own CSS files, to import: the .css files outside public/, its packages, its builds and hidden folders. */
export function cssFiles(dir: string, out: string[] = [], top = true): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile()) {
      if (e.name.endsWith(".css")) out.push(join(dir, e.name));
    } else if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && !(top && (e.name === "public" || e.name === "dist"))) cssFiles(join(dir, e.name), out, false);
  }
  return out;
}

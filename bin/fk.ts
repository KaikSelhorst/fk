#!/usr/bin/env bun
// fk CLI — uses only Bun.serve and Bun.build (no Vite, Babel, esbuild...).
import { type Dirent, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve, relative, sep } from "node:path";
import { format as formatArgs, promisify } from "node:util";
import { brotliCompress, constants, gzip as gzipCb } from "node:zlib";

const brotli = promisify(brotliCompress);
const gzip = promisify(gzipCb);
import { fk, MEDIA } from "../src/plugin";
import { findServerCalls, mask, serverFiles, serverName } from "../src/server-fns";
import { appFile, guarded, manifest, routeTypes, scanRoutes, sessionFile } from "../src/routes-scan";
import { fileId } from "../src/server-fns";
import { overlay, type DevError } from "../src/dev-overlay";
import { browserError, browserLine, devErrorOf, formatError, parseStack, requestLine, SourceMaps, type BrowserLog } from "../src/dev-log";
import { relay } from "../src/dev-relay";
import { callTool, mcp, Ring, routesOf, TOOLS, type DevState } from "../src/dev-state";
import { formatProblems, fromBuild, habits, sorted, type Problem } from "../src/check";
import { covers, cssImages, fitFonts, rangeOf } from "../src/fonts";
import { AsyncLocalStorage } from "node:async_hooks";
import { COMPRESSIBLE, disk, sockets as bunSockets } from "../src/platform/bun";
import type { Platform } from "../src/routes";

/** fk check is running: what would stop fk is one of its problems (see check). (Declared before any code that may stop.) */
let checking = false;
class Stopped extends Error {}

// in development: the plugin with hot components (see src/hot.ts)
const PLUGIN = resolve(import.meta.dir, "../src/dev-plugin.ts");

const USAGE = `usage:
  fk dev   [index.html] [--port 3000] [--host]   development server with hot components
                                                 (--host: reachable from the network, not only this machine)
  fk build [index.html] [--outdir dist]          minified production build

  with a routes/ folder (file-based routing, fk/routes), in that folder or
  given as the entry; fk writes the server and the client into .fk/:
  fk dev   [folder] [--port 3000] [--host]       pages rendered on the server, hot components
  fk build [folder] [--outdir dist]              dist/server.js (run it: bun dist/server.js) and dist/client/
  fk build [folder] --static [--base /repo/]     dist/: a folder of files for any static host (GitHub Pages),
                                                 no server; --base: the path the site is served under
  fk build [folder] --compile                    dist/server: the server as one executable, its client in it
                                                 (starts ~3× faster; run it: ./dist/server)
  fk build [folder] --target cloudflare          dist/: a Cloudflare Worker (worker.js, assets/, wrangler.json);
                                                 deploy it: wrangler deploy -c dist/wrangler.json

  with a server entry (a .tsx/.ts module whose default export is the
  request handler, renderToResponse from fk/server), the app is rendered
  on the server and hydrated in the browser:
  fk dev   server.tsx [--client client.tsx] [--port 3000] [--host]
                                                 hot components; the app's modules load again in place
  fk build server.tsx [--client client.tsx] [--outdir dist]
                                                 dist/server.js (run it: bun dist/server.js) and dist/client/

  what is wrong, found without running the app (after an edit, in CI, by an assistant):
  fk check [folder | server.tsx | index.html] [--json]
                                                 the build's errors and warnings and other frameworks' habits
                                                 (useState, "use client", <Show>), each at its file and line
                                                 with the fix; exits 1 on an error. --json: as JSON

  with locales (routes/i18n.ts, messages/<locale>.ts), for translators:
  fk messages export                             translations/<locale>.json: each locale's messages as text
  fk messages import translations/pt.json        its texts written back into messages/pt.ts`;

// Flags may come before or after the entry: `fk dev --port 4000` has none.
const VALUE_FLAGS = new Set(["--port", "--outdir", "--client", "--base", "--target"]);
const BOOLEAN_FLAGS = new Set(["--host", "--static", "--json", "--compile"]);
const [command, ...args] = Bun.argv.slice(2);
// no command, or help: how fk is used; a command it does not have is an error (a typo in a CI step must not pass)
if (command === undefined || command === "help" || command === "--help" || command === "-h") {
  console.log(USAGE);
  process.exit(0);
}
if (command !== "dev" && command !== "build" && command !== "check" && command !== "messages") fail(`fk expected a command, dev, build, check or messages, and found ${command}`);
// the app's server knows it runs under fk dev (its cookies over plain HTTP: see isLocal in fk/routes)
if (command === "dev") process.env.FK_DEV = "1";
// fk messages export | import <file>: its own arguments (see messagesCommand)
if (command === "messages") {
  messagesCommand(args);
  process.exit(0);
}
const flags = new Map<string, string | true>();
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  // help on a command: the usage
  if (a === "--help" || a === "-h") {
    console.log(USAGE);
    process.exit(0);
  }
  if (VALUE_FLAGS.has(a)) {
    const v = args[++i];
    // (a value is no option: --outdir -x is a mistake, not a folder)
    if (v === undefined || v.startsWith("-")) fail(`${a} needs a value${v === undefined ? "" : `, and found ${v}`}`);
    flags.set(a, v);
  } else if (BOOLEAN_FLAGS.has(a)) flags.set(a, true);
  else if (a.startsWith("-") && a !== "-") fail(`unknown option ${a}`);
  else positional.push(a);
}
if (positional.length > 1) fail(`one entry file, got ${positional.join(", ")}`);
// the options each command takes (--json, --static, --base and --target: said below, with what to write)
const TAKES: Record<string, string[]> = { dev: ["--port", "--host", "--client"], build: ["--outdir", "--client", "--base", "--static", "--target", "--compile"], check: ["--json", "--client"] };
for (const f of flags.keys())
  if (!TAKES[command]!.includes(f) && f !== "--json" && f !== "--static" && f !== "--base" && f !== "--target" && f !== "--compile")
    fail(`${f} is not an option of fk ${command}: fk ${command} takes ${TAKES[command]!.join(", ")}`);
const givenPort = flags.get("--port");
if (typeof givenPort === "string" && (!/^\d+$/.test(givenPort) || Number(givenPort) > 65535)) fail(`--port ${givenPort}: fk expected a port number, 0 to 65535 (--port 3000)`);
// a folder with routes/ (or none given, in one): file-based routing (fk/routes)
const given = positional[0];
const routesRoot =
  given !== undefined
    ? existsSync(join(given, "routes")) && statSync(given).isDirectory()
      ? resolve(given)
      : null
    : existsSync("routes") && !existsSync("index.html")
      ? resolve(".")
      : null;
const entry = given ?? "index.html";
// --client: a server entry's client (fk dev server.tsx --client app.tsx); routes/ and an index.html find their own
if (flags.has("--client") && (routesRoot !== null || !/\.[jt]sx?$/.test(entry)))
  fail(`--client names a server entry's client (fk ${command} server.tsx --client app.tsx): fk expected a server's .tsx entry, and found ${routesRoot !== null ? "an app of routes/, which finds its own" : entry}`);
// nothing to run: say what fk looks for, not a module resolution error
if (flags.has("--json") && command !== "check") fail(`--json is for fk check: fk expected fk check [folder] --json, and found fk ${command}`);
if ((command === "dev" || command === "build" || command === "check") && routesRoot === null && given !== undefined && existsSync(given) && statSync(given).isDirectory()) {
  const pages = existsSync(join(given, "pages")) ? `\n  (${join(given, "pages")}/ found: fk's pages go in ${join(given, "routes")}/)` : "";
  stop(`${given} has no routes/ folder: fk ${command} <folder> runs the pages in <folder>/routes/${pages}`);
}
if ((command === "dev" || command === "build" || command === "check") && routesRoot === null && !existsSync(entry)) {
  if (given !== undefined) stop(`${given}: fk expected a folder holding routes/, an index.html or a server's .tsx, and found nothing there`);
  const near = ["src/routes", "pages", "src/pages", "app", "src/app"].find((d) => existsSync(d) && statSync(d).isDirectory());
  stop(
    `nothing to ${command === "check" ? "check" : "run"} in ${process.cwd()}: fk ${command} looks for a routes/ folder or an index.html here` +
      (near !== undefined ? `\n  (${near}/ found: fk's pages go in routes/ at the app's root, or run fk ${command} <folder> with the folder holding routes/)` : "") +
      `\n  or give the entry: fk ${command} index.html, fk ${command} server.tsx, fk ${command} <folder>`,
  );
}
const flag = (name: string, fallback: string) => {
  const v = flags.get(`--${name}`);
  return typeof v === "string" ? v : fallback;
};

// the app's .env files, as Bun loads the current folder's: an app in another folder (fk build app) reads its own too
// (.env, .env.<NODE_ENV>, .env.local, each over the one before; a variable already set is kept). Bun's
// bundler reads the variables it started with (PUBLIC_ ones written in): fk runs again with them
{
  const dir = routesRoot ?? dirname(resolve(entry));
  if (dir !== process.cwd()) {
    const found: Record<string, string> = {};
    for (const name of [".env", `.env.${process.env.NODE_ENV || "development"}`, ".env.local"]) {
      const file = join(dir, name);
      if (existsSync(file)) Object.assign(found, envFile(readFileSync(file, "utf8")));
    }
    const added = Object.entries(found).filter(([k]) => process.env[k] === undefined);
    if (added.length > 0) {
      const again = Bun.spawn([process.execPath, ...process.execArgv, import.meta.path, ...Bun.argv.slice(2)], { env: { ...process.env, ...Object.fromEntries(added) }, stdio: ["inherit", "inherit", "inherit"] });
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => again.kill(signal));
      process.exit(await again.exited);
    }
  }
}

// --static: a folder of files any static host serves, no server; --base /repo: the path the
// app is served under (a project's GitHub Pages site), every absolute URL it writes under it
const staticBuild = flags.has("--static");
const givenBase = flags.get("--base");
if ((staticBuild || givenBase !== undefined) && command !== "build")
  fail(`${staticBuild ? "--static" : "--base"} is for fk build: fk expected fk build [folder] ${staticBuild ? "--static" : "--base /repo"}, and found fk ${command}`);
if ((staticBuild || givenBase !== undefined) && routesRoot === null)
  stop(`${staticBuild ? "--static" : "--base"} builds an app of routes/: fk expected a routes/ folder${given !== undefined ? ` in ${given}` : " here"}, and found ${given ?? "index.html"}`);
// (not //host: another site's, a protocol-relative URL)
if (typeof givenBase === "string" && (!givenBase.startsWith("/") || givenBase.startsWith("//") || /[?#\\]|\/\.\.?(\/|$)/.test(givenBase)))
  stop(`--base ${givenBase}: fk expected a path from the site's root, as the app's URL starts (--base /repo, for https://user.github.io/repo/)`);
/** The deploy base: "/repo" (its trailing slash off); "" without one. */
const deployBase = typeof givenBase === "string" ? givenBase.replace(/\/+$/, "") : "";

// --target cloudflare: the server built for a platform that does not run Bun (Bun's, the default, runs in Docker too)
const givenTarget = flags.get("--target");
if (givenTarget !== undefined) {
  if (command !== "build") fail(`--target is for fk build: fk expected fk build [folder] --target cloudflare, and found fk ${command}`);
  if (givenTarget !== "cloudflare")
    fail(`--target ${givenTarget}: fk expected cloudflare (a Worker). Bun's server needs no target: fk build, then bun dist/server.js (a Docker image runs that too)`);
  if (staticBuild) fail(`--static and --target: --static writes a site with no server, for any host; --target cloudflare builds a server for Workers. fk expected one of them`);
  if (routesRoot === null) stop(`--target cloudflare builds an app of routes/: fk expected a routes/ folder${given !== undefined ? ` in ${given}` : " here"}, and found ${given ?? "index.html"}`);
}
/** The platform the server is built for: Cloudflare's Workers, or Bun (undefined). */
const target = givenTarget === "cloudflare" ? "cloudflare" : undefined;

// --compile: Bun's server as one executable, the client's files in it (it starts ~3× faster)
const compileBuild = flags.has("--compile");
if (compileBuild) {
  if (command !== "build") fail(`--compile is for fk build: fk expected fk build [folder] --compile, and found fk ${command}`);
  if (staticBuild || target !== undefined)
    fail(`--compile and ${staticBuild ? "--static" : "--target cloudflare"}: --compile builds Bun's server into one executable; ${staticBuild ? "--static writes a site with no server" : "--target cloudflare builds a Worker"}. fk expected one of them`);
  if (routesRoot === null && !/\.[jt]sx?$/.test(entry))
    stop(`--compile builds a server into one executable: fk expected a routes/ folder or a server's .tsx entry, and found ${entry}, a page with no server (fk build writes its files for any static host)`);
}

/** fk dev's server process could not listen: its parent (fk dev itself) stops too, instead of waiting for a save. */
const NO_SERVER = 3;
/** fk dev's server process asking to be started again (a module Bun's loader keeps failed: see serveSSR's update). */
const RESTART = 4;

/** Bun.serve's failure to listen, said as what fk tried; the process exits (NO_SERVER: see above). */
function cannotListen(e: unknown, port: number, host: string): never {
  const inUse = (e as { code?: string }).code === "EADDRINUSE";
  console.error(
    `\x1b[31mfk\x1b[0m ${inUse ? `port ${port} is in use: another server listens there (another fk dev?). Stop it, or give another port: fk dev --port ${port + 1}` : `fk could not listen on ${host}:${port}: ${(e as Error).message}`}`,
  );
  process.exit(NO_SERVER);
}

/** A command written wrong (an unknown option, a value missing): what is wrong, then how fk is used. */
function fail(message: string): never {
  console.error(`\x1b[31mfk\x1b[0m ${message}\n${USAGE}`);
  process.exit(1);
}

/** Anything else that stops fk (a folder, a file, a config, the build): what fk expected, what it found and the fix, without the usage (the command was right). */
function stop(message: string): never {
  // (fk check: one of its problems, in its list)
  if (checking) throw new Stopped(message);
  console.error(`\x1b[31mfk\x1b[0m ${message}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Server rendering: a server entry (.tsx/.ts) and its client
// ---------------------------------------------------------------------------

/** The server entry's client: --client, else client.tsx (or .ts, .jsx, .js) next to it. */
function clientOf(server: string): string {
  const given = flags.get("--client");
  if (typeof given === "string") {
    if (!existsSync(given)) stop(`no client entry ${given}`);
    return resolve(given);
  }
  for (const ext of ["tsx", "ts", "jsx", "js"]) {
    const f = join(dirname(resolve(server)), `client.${ext}`);
    if (existsSync(f)) return f;
  }
  stop(`no client entry next to ${server} (client.tsx), nor --client`);
}

/**
 * The app's own Bun plugins: bunfig.toml's `[serve.static] plugins`, Bun's
 * place for them (`bun ./index.html` reads it; Tailwind's docs put
 * `bun-plugin-tailwind` there), each resolved from the app's folder, fk's
 * own left out. fk adds them after its own to the browser's builds and to
 * fk dev's server.
 */
function appPluginPaths(root: string): string[] {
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
  const own = new Set([PLUGIN, resolve(import.meta.dir, "../src/plugin.ts")]);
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
async function appPlugins(root: string, check = false): Promise<Bun.BunPlugin[]> {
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

/** CSS importing Tailwind (v4's `@import "tailwindcss"`, v3's `@tailwind`). */
const TAILWIND = /@import\s+(?:url\()?["']tailwindcss["']|@tailwind\s+(?:base|components|utilities)\b/;

/**
 * Tailwind's classes come from its plugin, which reads the app's files:
 * without it the CSS has Tailwind's base and none of the classes used, and
 * the page shows unstyled, nothing said. The CSS that imports it found, and
 * no plugin of Tailwind's in bunfig.toml: a build stops (`strict`), fk dev
 * warns, each saying what to add.
 */
function checkTailwind(root: string, plugins: string[], strict: boolean) {
  if (plugins.some((p) => /tailwind/i.test(p))) return;
  const using = cssFiles(root).find((f) => TAILWIND.test(readFileSync(f, "utf8")));
  if (using === undefined) return;
  const message = `${relative(process.cwd(), using)} imports Tailwind, but no plugin makes its classes: fk expected bun-plugin-tailwind in bunfig.toml's [serve.static] plugins and found ${existsSync(join(root, "bunfig.toml")) ? "it missing" : "no bunfig.toml"}; without it the page has none of the classes it uses. Add it: bun add -d bun-plugin-tailwind, then in bunfig.toml:\n  [serve.static]\n  plugins = ["bun-plugin-tailwind"]`;
  if (strict) stop(message);
  console.warn(`\x1b[33mfk\x1b[0m ${message}`);
}

/** The app's own CSS files, to import: the .css files outside public/, its packages, its builds and hidden folders. */
function cssFiles(dir: string, out: string[] = [], top = true): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile()) {
      if (e.name.endsWith(".css")) out.push(join(dir, e.name));
    } else if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && !(top && (e.name === "public" || e.name === "dist"))) cssFiles(join(dir, e.name), out, false);
  }
  return out;
}

/** The platform's rule for a page load's view transitions, which the router's navigations follow too (see viewTransitions). */
const VIEW_TRANSITION = /@view-transition\s*\{[^}]*\bnavigation\s*:\s*auto\b/;
/** CSS that reads the router's transition type `layout` (see layoutTypes). */
const LAYOUT_TYPE = /:active-view-transition-type\([^)]*\blayout\b/;

/**
 * routes/i18n.ts's locales and each one's messages file (messages/<locale>.ts),
 * every locale's checked against the default's: a key, or a message's
 * parameters, missing or added. In a build an error; in development a
 * warning (a translation under way).
 */
function readLocales(root: string, config: string, strict: boolean): { def: string; locales: string[]; files: Record<string, string>; names: string[]; source: (l: string, name: string) => string } {
  const read = localesOf(root, config);
  const c = read.config as { default?: string; others?: string[]; fallback?: Record<string, string> } | undefined;
  if (c === undefined || typeof c.default !== "string" || !Array.isArray(c.others))
    stop(`routes/i18n.ts: fk expected its default export to be locales({ default: "en", others: ["pt"] }), and found ${c === undefined ? "none" : "another value"}`);
  const files: Record<string, string> = {};
  const problems: string[] = [];
  for (const l of [c.default, ...c.others]) {
    const f = appFile(join(root, "messages"), l);
    if (f === null) problems.push(`messages/${l}.ts: fk expected the ${l === c.default ? "default locale's" : `"${l}"`} messages (routes/i18n.ts names it) and found no such file`);
    else files[l] = f;
  }
  // each message an export of its own (the browser's bundle keeps a page's only)
  const exportsOf = (l: string) => {
    const m = read.messages[l] ?? { default: false, keys: {} };
    if (m.default)
      stop(
        `${relative(root, files[l]!)}: fk expected each message as an export of its own (\`export const hello = (name: string) => …\`) and found a default export: a page's bundle keeps only the messages it reads, and a bundler cannot take some of an object's properties`,
      );
    return m.keys;
  };
  const all = [c.default, ...c.others];
  for (const [from, to] of Object.entries(c.fallback ?? {}))
    if (!all.includes(from) || !all.includes(to)) stop(`routes/i18n.ts: fallback { "${from}": "${to}" }: fk expected locales it names (${all.join(", ")})`);
  /** a locale's chain: itself, then its fallback's, as far as it goes */
  const chain = (l: string) => {
    const out = [l];
    for (let f = c.fallback?.[l]; f !== undefined && !out.includes(f); f = c.fallback?.[f]) out.push(f);
    return out;
  };
  const loaded = new Map<string, Record<string, number>>();
  const exp = (l: string) => {
    if (!loaded.has(l)) loaded.set(l, files[l] === undefined ? {} : exportsOf(l));
    return loaded.get(l)!;
  };
  const def = files[c.default] === undefined ? undefined : exp(c.default);
  if (def !== undefined)
    for (const l of c.others) {
      if (files[l] === undefined) continue;
      const m = exp(l);
      const name = relative(root, files[l]!);
      for (const k of Object.keys(def)) {
        // a variant's: from its fallback, when the chain has it
        if (!(k in m) && chain(l).slice(1).some((f) => k in exp(f))) continue;
        if (!(k in m)) problems.push(`${name}: fk expected \`${k}\` (in ${relative(root, files[c.default]!)}) and found none: add it, or a page in "${l}" shows nothing there${c.fallback?.[l] === undefined ? ` (or name a fallback for "${l}" in routes/i18n.ts)` : ""}`);
        else if (def[k]! >= 0 && m[k] !== def[k])
          problems.push(`${name}: \`${k}\` takes ${m[k]! >= 0 ? m[k] : "no"} parameter(s) where ${relative(root, files[c.default]!)}'s takes ${def[k]}`);
      }
      for (const k of Object.keys(m)) if (!(k in def)) problems.push(`${name}: \`${k}\` is not in ${relative(root, files[c.default]!)}: the default locale's messages name every key (a typo?)`);
    }
  if (problems.length > 0) {
    if (strict) stop(problems.join("\n"));
    for (const p of problems) console.warn(`\x1b[33mfk\x1b[0m ${p}`);
  }
  // the file a locale's message comes from: its own, or the chain's first that has it
  const source = (l: string, n: string) => files[chain(l).find((x) => n in exp(x)) ?? l]!;
  return { def: c.default, locales: all, files, names: def === undefined ? [] : Object.keys(def), source };
}

/** What a child process read of routes/i18n.ts and messages/: the locales, and each locale's messages (a message's parameter count; -1, not a function). */
interface LocalesRead {
  config: unknown;
  messages: Record<string, { default: boolean; keys: Record<string, number> }>;
}
/** The last read, by routes/i18n.ts's path: with its files' times, read again once one changes (a function: `fk messages` runs before this file's constants are set). */
function localesRead(): Map<string, { stamp: string; read: LocalesRead }> {
  return ((globalThis as { [k: symbol]: any })[Symbol.for("fk.localesRead")] ??= new Map());
}

/**
 * routes/i18n.ts's locales and their messages' exports, loaded in a child
 * process: loaded in this one, they would load fk's runtime with them, before
 * fk dev's plugin compiles it for the server (every page then renders as
 * [object Object]), and with it a save's `require` of them fails (#140).
 */
function localesOf(root: string, config: string): LocalesRead {
  const dir = join(root, "messages");
  const files = [config, ...(existsSync(dir) ? readdirSync(dir).map((f) => join(dir, f)) : [])];
  const stamp = files.map((f) => {
    try {
      return f + " " + statSync(f).mtimeMs;
    } catch {
      return f;
    }
  }).join("\n");
  const was = localesRead().get(config);
  if (was?.stamp === stamp) return was.read;
  const script = `
    const { appFile } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes-scan.ts"))});
    const c = (await import(${JSON.stringify(config)})).default?.config;
    const out = { config: c ?? null, messages: {} };
    if (c && typeof c.default === "string" && Array.isArray(c.others))
      for (const l of [c.default, ...c.others]) {
        const f = appFile(${JSON.stringify(dir)}, l);
        if (f === null) continue;
        const m = await import(f);
        const keys = {};
        for (const k of Object.keys(m)) if (k !== "default") keys[k] = typeof m[k] === "function" ? m[k].length : -1;
        out.messages[l] = { default: "default" in m, keys };
      }
    process.stdout.write(JSON.stringify(out));`;
  const r = Bun.spawnSync([process.execPath, "-e", script], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`routes/i18n.ts and messages/: fk could not load them:\n${r.stderr.toString().trim()}`);
  const read = JSON.parse(r.stdout.toString()) as LocalesRead;
  if (read.config === null) read.config = undefined;
  localesRead().set(config, { stamp, read });
  return read;
}

/** A message written as text: its parameters as declared, their names, and its text with `{name}` for each ("Olá, {name}"); undefined with logic (a plural, JSX, a condition). */
interface Declared {
  params: string;
  names: string[];
  text: string | undefined;
  /** A text message's declaration as written, whole (its literal may span lines): what an import replaces. */
  written?: string;
}

/** Every message a locale's file exports, read from its source: those that are text, and those with logic. */
function declaredMessages(file: string): Map<string, Declared> {
  // a JavaScript string's escape (after its backslash), and one or a template's `${`
  // (here: the messages command runs before the module's constants are set)
  const ESCAPE = /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g;
  const ESCAPE_OR_HOLE = /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])|\$\{/g;
  const out = new Map<string, Declared>();
  const code = readFileSync(file, "utf8");
  for (const m of code.matchAll(/^export const ([A-Za-z_$][\w$]*)\s*=\s*(.*)$/gm)) out.set(m[1]!, { params: "", names: [], text: undefined });
  const simple = /^export const ([A-Za-z_$][\w$]*)\s*=\s*\(([^)]*)\)\s*(?::\s*string\s*)?=>\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*;?\s*$/gm;
  for (const m of code.matchAll(simple)) {
    const params = m[2]!.trim();
    const names = params === "" ? [] : params.split(",").map((p) => p.split(":")[0]!.trim());
    let lit = m[3]!;
    let text: string | undefined;
    if (lit.startsWith("`")) {
      lit = lit.slice(1, -1);
      // only its parameters put in: any other expression is logic
      const rest = lit.replace(/\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g, (all, n: string) => (names.includes(n) ? `{${n}}` : all));
      let logic = false;
      // escapes read back in one pass: an escaped `\${` is text, one not escaped is logic
      const read = rest.replace(ESCAPE_OR_HOLE, (all, e: string | undefined) => (e === undefined ? ((logic = true), all) : unescaped(e)));
      text = logic ? undefined : read;
    } else text = lit.slice(1, -1).replace(ESCAPE, (_, e: string) => unescaped(e));
    out.set(m[1]!, { params, names, text, written: m[0] });
  }
  return out;
}

/** An escape's character, as JavaScript reads it: \n, \t, \x41, \u0041, \u{1F600}, a line continued (nothing), any other the character itself. */
function unescaped(e: string): string {
  if (e[0] === "u" || e[0] === "x") return e.length > 1 ? String.fromCodePoint(parseInt(e[1] === "{" ? e.slice(2, -1) : e.slice(1), 16)) : e;
  const simple: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0", "\n": "", "\r\n": "", "\r": "", "\u2028": "", "\u2029": "" };
  return simple[e] ?? e;
}

/**
 * A message's text as TypeScript: `{name}` its parameter, the rest written
 * as it is, on one line: a line break in a translator's text is `\n`, so
 * nothing of it is ever a line of code of its own.
 */
function asTemplate(text: string, names: string[]): string {
  const escaped = text.replace(/[\\`\n\r\u2028\u2029]|\$\{/g, (c) => (c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\u2028" ? "\\u2028" : c === "\u2029" ? "\\u2029" : "\\" + c));
  return "`" + escaped.replace(/\{([A-Za-z_$][\w$]*)\}/g, (all, n: string) => (names.includes(n) ? "${" + n + "}" : all)) + "`";
}

/**
 * fk messages export: translations/<locale>.json, each locale's messages as
 * text ("Olá, {name}"), the default's in the order of its file, "" for one a
 * locale has not translated; a message with logic (a plural, JSX) listed, to
 * edit in its file. fk messages import <file>: a translator's texts written
 * back into messages/<locale>.ts (the locale its file's name), each with the
 * default's parameters; the locales then checked as fk build does.
 */
function messagesCommand(a: string[]) {
  const root = process.cwd();
  const config = appFile(join(root, "routes"), "i18n");
  if (config === null) stop("fk messages: fk expected routes/i18n.ts in this folder (the app's locales: run it in the app's folder) and found none");
  const loc = readLocales(root, config, false);
  const def = declaredMessages(loc.files[loc.def]!);
  const [what, file] = a;
  if (what === "export" && file === undefined) {
    mkdirSync(join(root, "translations"), { recursive: true });
    const logic = [...def].filter(([, d]) => d.text === undefined).map(([k]) => k);
    for (const [l, f] of Object.entries(loc.files)) {
      const own = declaredMessages(f);
      const out: Record<string, string> = {};
      for (const [k, d] of def) if (d.text !== undefined) out[k] = own.get(k)?.text ?? "";
      writeFileSync(join(root, "translations", `${l}.json`), JSON.stringify(out, null, 2) + "\n");
      const missing = Object.values(out).filter((t) => t === "").length;
      console.log(`  translations/${l}.json  ${Object.keys(out).length} messages${missing > 0 ? `, ${missing} to translate` : ""}`);
    }
    if (logic.length > 0) console.log(`  with logic, edited in messages/<locale>.ts: ${logic.join(", ")}`);
    return;
  }
  if (what === "import" && file !== undefined) {
    const l = basename(file).replace(/\.json$/, "");
    // a locale of routes/i18n.ts (its file made if it has none), not the default one: its messages are the source the texts come from
    if (!loc.locales.includes(l)) stop(`fk messages import: "${l}" (its file's name) is not a locale of routes/i18n.ts: fk expected one of ${loc.locales.filter((x) => x !== loc.def).join(", ")}`);
    if (l === loc.def) stop(`fk messages import: "${l}" is the default locale, whose messages (${relative(root, loc.files[l]!)}) are the source every translation is made from: fk expected another locale (${loc.locales.filter((x) => x !== loc.def).join(", ")}); edit ${relative(root, loc.files[l]!)} itself`);
    const target = loc.files[l] ?? join(root, "messages", `${l}.ts`);
    const texts = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    let code = existsSync(target) ? readFileSync(target, "utf8") : "";
    const own = existsSync(target) ? declaredMessages(target) : new Map<string, Declared>();
    let written = 0;
    for (const [k, text] of Object.entries(texts)) {
      if (text === "") continue;
      if (typeof text !== "string") {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` is ${JSON.stringify(text)}, where fk expected its text (a string): left out`);
        continue;
      }
      const d = def.get(k);
      if (d === undefined) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` is not in ${relative(root, loc.files[loc.def]!)}: left out`);
        continue;
      }
      if (d.text === undefined || (own.has(k) && own.get(k)!.text === undefined)) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` has logic (a plural, JSX): edit it in ${relative(root, target)}`);
        continue;
      }
      const unknown = [...text.matchAll(/\{([A-Za-z_$][\w$]*)\}/g)].map((m) => m[1]!).filter((n) => !d.names.includes(n));
      if (unknown.length > 0) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` names {${unknown.join("}, {")}}, which \`${k}\` does not take (${d.names.join(", ") || "none"}): left as text`);
      }
      const line = `export const ${k} = (${d.params}) => ${asTemplate(text, d.names)};`;
      // the declaration whole, as read (a literal written over lines too)
      const was = own.get(k)?.written;
      code = was !== undefined && code.includes(was) ? code.replace(was, () => line) : code + (code === "" || code.endsWith("\n") ? "" : "\n") + line + "\n";
      written++;
    }
    writeFileSync(target, code);
    console.log(`  ${relative(root, target)}: ${written} messages written`);
    readLocales(root, config, false);
    return;
  }
  fail("fk messages: fk expected `export`, or `import <file.json>` (translations/pt.json: the locale is its name)");
}

/**
 * The messages a route reads: each name found in the route file or in a file
 * of the app it imports (following its imports); every one when one of them
 * reads the messages dynamically (\`t[key]\`, \`...t\`). More than it reads,
 * never fewer.
 */
function routeMessages(file: string, names: string[], root: string, skip: string): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  const todo = [file];
  while (todo.length > 0) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    let code: string;
    try {
      code = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    // what messages() gives, read by a computed key or spread: every message
    const vars = [...code.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*messages\(\)/g)].map((m) => m[1]!);
    if (/messages\(\)\s*\[/.test(code) || vars.some((v) => new RegExp(`(?:\\b${v}\\s*\\[|\\.\\.\\.${v}\\b)`).test(code))) return names;
    for (const n of names) if (!found.has(n) && new RegExp(`\\b${n.replace(/\$/g, "\\$")}\\b`).test(code)) found.add(n);
    const loader = f.endsWith(".tsx") ? "tsx" : f.endsWith(".jsx") ? "jsx" : f.endsWith(".js") ? "js" : "ts";
    for (const i of new Bun.Transpiler({ loader }).scanImports(code)) {
      try {
        const r = Bun.resolveSync(i.path, dirname(f));
        // (code only: a stylesheet, an image or JSON it imports is no module to read)
        if (/\.[cm]?[jt]sx?$/.test(r) && r.startsWith(root + sep) && !r.includes(`${sep}node_modules${sep}`) && !r.startsWith(skip)) todo.push(r);
      } catch {}
    }
  }
  return [...found];
}

/** Whether a page of the app is one a navigation asks the server for though it has no load (see guarded): the client's code for them only then. */
let guards = false;

/**
 * File-based routing: the server and the client of `routes/`, written into
 * `.fk/` (the routes scanned now: a dev restart picks up new files).
 */
function generate(root: string, strict = false): { server: string; client: string } {
  const routes = scanRoutes(join(root, "routes"), (m) => console.warn(`\x1b[33mfk\x1b[0m routes/${m}`));
  guards = !staticBuild && routes.some((r) => guarded(routes, r));
  const dir = join(root, ".fk");
  mkdirSync(dir, { recursive: true });
  // the routes' types, and the file that brings them into the app's TypeScript
  // (.fk/ is out of tsconfig's default include, as a hidden folder)
  const types = join(dir, "routes.d.ts");
  // routes/session.ts: how its sessions work, and their data's type
  const sessionConfig = sessionFile(join(root, "routes"));
  // routes/i18n.ts: the app's languages, their messages checked
  const i18nConfig = appFile(join(root, "routes"), "i18n");
  const locales = i18nConfig === null ? null : readLocales(root, i18nConfig, strict);
  const msgs = locales === null ? [] : Object.entries(locales.files);
  // each route's messages, per locale: .fk/messages/<locale>/<route id>.ts re-exporting the ones it reads
  const routeMsgs = new Map<string, Record<string, string>>();
  if (locales !== null)
    for (const r of routes) {
      if (r.kind !== "page" && r.kind !== "layout" && r.kind !== "error") continue;
      const used = routeMessages(r.file, locales.names, root, join(root, "messages") + sep);
      const each: Record<string, string> = {};
      for (const [l] of msgs) {
        const out = join(dir, "messages", l, r.id + ".ts");
        mkdirSync(dirname(out), { recursive: true });
        // each from its file: a variant's own, the rest from its fallback's
        const by = new Map<string, string[]>();
        for (const n of used) {
          const src = locales.source(l, n);
          by.set(src, [...(by.get(src) ?? []), n]);
        }
        writeIfChanged(out, by.size === 0 ? "export {};\n" : [...by].map(([src, ns]) => `export { ${ns.join(", ")} } from ${JSON.stringify(src)};\n`).join(""));
        each[l] = out;
      }
      routeMsgs.set(r.id, each);
    }
  writeIfChanged(types, routeTypes(join(root, "routes"), routes, types, sessionConfig, locales?.files[locales.def] ?? null, locales === null ? null : i18nConfig));
  writeIfChanged(join(root, "fk-env.d.ts"), FK_ENV);
  const server = join(dir, "server.ts");
  const client = join(dir, "client.ts");
  const errors = routes.some((r) => r.kind === "error");
  // the routes' CSS files only for an app that has CSS (see routeStyles); view
  // transitions only for one whose CSS asks for them, their type `layout` for one whose CSS reads it
  const sheets = cssFiles(root);
  const css = sheets.length > 0;
  // (public/'s too: a stylesheet linked by hand is the app's CSS as much)
  const pub = join(root, "public");
  const styles = [...sheets, ...(existsSync(pub) ? cssFiles(pub, [], false) : [])].map((f) => readFileSync(f, "utf8"));
  const transitions = styles.some((c) => VIEW_TRANSITION.test(c));
  const layoutType = transitions && styles.some((c) => LAYOUT_TYPE.test(c));
  // WebSockets: an app with a socket (the handshakes' code only then)
  const sockets = routes.some((r) => r.socket);
  writeIfChanged(
    server,
    `// written by fk from routes/ (do not edit)\nimport { renderToResponse } from "fk/server";\nimport { ${sessionConfig === null ? "" : "configureSessions, openSession, "}${sockets ? "handshakes, " : ""}${deployBase === "" ? "" : "baseRequest, "}dataRequest, dataResponse, endpointResponse, errorPages, FileRouter, fnResponse, formFlash, pageResponse, respond, routeHead, serverLoad${locales === null ? "" : ", configureLocales, localize, localeBase, localeHead, requestLocale"} } from "fk/internal/routes";\n${sessionConfig === null ? "" : `import sessions from ${JSON.stringify(sessionConfig)};\n`}${manifest(routes, "server")}\n` +
      // the app's languages: every locale's messages on the server
      (locales === null ? "" : `import i18n from ${JSON.stringify(i18nConfig)};\n${msgs.map(([, f], i) => `import * as msg${i} from ${JSON.stringify(f)};\n`).join("")}configureLocales(i18n, { ${msgs.map(([l], i) => `${JSON.stringify(l)}: msg${i}`).join(", ")} });\n`) +
      // sessions read before the request's code runs: with routes/session.ts (its store's are async); without, session() opens its cookie
      (sessionConfig === null ? "" : `configureSessions(sessions);\n`) +
      `// what renders (the loads run with the whole manifest: their middleware)\nconst pages = routes.filter((r) => r.kind === "page" || r.kind === "layout" || r.kind === "error");\nconst load: typeof serverLoad = (_, ...args) => serverLoad(routes, ...args);\n` +
      // the request's session opened first: its middleware, loads and handlers read it at once
      `export const answer = async (request: Request, server?: Parameters<typeof endpointResponse>[2]) => {\n${sessionConfig === null ? "" : "  // (no session cookie: nothing to wait for)\n  const opening = openSession(request);\n  if (opening !== undefined) await opening;\n"}  return (request.headers.has("x-fk-data") ? await dataResponse(routes, request) : null) ??\n  (request.method === "POST" ? await fnResponse(routes, request) : null) ??\n  (await endpointResponse(routes, request, server${sockets ? ", handshakes" : ""})) ??\n  pageResponse(routes, request, (failure) => renderToResponse(() => FileRouter({ routes: pages, request, load, form: formFlash, failure, errors: errorPages${locales === null ? (deployBase === "" ? "" : `, base: ${JSON.stringify(deployBase)}`) : ", base: localeBase(request)"} }), { request, head: routeHead(routes, request, failure)${locales === null ? "" : " + localeHead(request), lang: requestLocale(request)"} }));\n};\n` +
      // with locales, the request as the routes see it (its locale's prefix read and taken off), or the redirect to send
      // the request as the routes see it: without the deploy base (fk build --base), a navigation's data
      // request (by path: see dataPath) as its page's, its locale's prefix read and taken off; or the answer to send
      `export default (request: Request, server?: Parameters<typeof endpointResponse>[2]) => {\n` +
      (deployBase === "" ? "" : `  const based = baseRequest(request);\n  if (based instanceof Response) return based;\n`) +
      `  const ${locales === null ? "r" : "d"} = dataRequest(${deployBase === "" ? "request" : "based"});\n` +
      (locales === null ? "  return respond(r, answer(r, server));\n" : "  const r = localize(d);\n  return r instanceof Response ? r : respond(r, answer(r, server));\n") +
      `};\n` +
      // the platform (a disk for uploads; publish() goes through it in an app with a socket), given by the server once it serves
      `export { serving } from "fk/internal/routes";\n` +
      // routes/session.ts: the built server checks its secret as it starts
      (sessionConfig === null ? "" : `export { checkSessions } from "fk/internal/routes";\n`),
  );
  writeIfChanged(
    client,
    // the error pages' code only for an app that has some, the CSS files' for one with CSS
    `// written by fk from routes/ (do not edit)\nimport { hydrate } from "fk";\nimport { FileRouter, preloadRoutes${errors ? ", errorPages, sentFailure" : ""}${css ? ", routeStyles" : ""}${transitions ? ", viewTransitions" : ""}${layoutType ? ", layoutTypes" : ""}${locales === null ? "" : ", configureLocales, localBase, localPath, withMessages"} } from "fk/internal/routes";\n` +
      // with locales, each route's module and its messages, in the page's locale, together
      (locales === null ? "" : `import i18n from ${JSON.stringify(i18nConfig)};\nconfigureLocales(i18n);\n`) +
      `${manifest(routes, "client", locales === null ? undefined : (r, load) => `withMessages(${load}, { ${Object.entries(routeMsgs.get(r.id)!).map(([l, f]) => `${JSON.stringify(l)}: () => import(${JSON.stringify(f)})`).join(", ")} })`, guards)}\n` +

      `${transitions ? `viewTransitions(${layoutType ? "true, layoutTypes" : ""});\n` : ""}await preloadRoutes(routes${errors ? ", sentFailure()" : locales !== null ? ", undefined" : ""}${locales === null ? "" : ", localPath()"});\nhydrate(() => FileRouter({ routes${errors ? ", errors: errorPages" : ""}${css ? ", styles: routeStyles" : ""}${locales === null ? (deployBase === "" ? "" : `, base: ${JSON.stringify(deployBase)}`) : ", base: localBase()"} }));\n`,
  );
  return { server, client };
}

/** fk-env.d.ts, in the app's folder: brings the routes' types in (commit it; fk dev and fk build write what it points to). */
const FK_ENV = `// written by fk: the routes' types, which fk dev and fk build write into .fk/ (commit this file)
/// <reference path="./.fk/routes.d.ts" />

// CSS imported from code: a CSS module's classes, by their names in the file
// (each the name it has on the page, unique to the file), and global CSS
declare module "*.module.css" {
  const classes: { readonly [name: string]: string };
  export default classes;
}
declare module "*.css" {}
`;

/** The app's folder: public/ is there (the routes' folder, or the server entry's). */
const appRoot = (server: string) => routesRoot ?? dirname(resolve(server));

/**
 * A built asset's name (an imported image), the same in the browser's bundle and in every build of
 * the server's code: its URL is one. (for Workers, under /_fk/: one rule of its _headers makes them
 * immutable, as Bun's server sends them)
 */
const ASSET_NAME = target === "cloudflare" ? "_fk/[name]-[hash].[ext]" : "[name]-[hash].[ext]";

/** The client's bundle, named as renderToResponse refers to it (`/<name>.js`). */
// (split: by export, production's own, see src/split.ts; fk check builds without it: it finds nothing of the app's, 110 of 370 ms for the docs)
const clientBuild = async (client: string, production: boolean, outdir?: string, root?: string, warn?: (file: string, message: string) => void, split = production) =>
  Bun.build({
    entrypoints: [client],
    outdir,
    // a file the code imports (import logo from "./logo.svg") by its URL from the site's
    // root, the same on any page (Bun's own, "./logo-1a2b.svg", is /docs/a's /docs/logo-1a2b.svg)
    publicPath: deployBase + "/",
    target: "browser",
    minify: production,
    splitting: true,
    // in production none: a map would serve the build machine's paths (its `sources`) and the code unminified
    sourcemap: production ? "none" : "inline",
    // in production every file is named by its content, the entry too: a
    // browser keeps them for good (see buildSSR)
    naming: { entry: production ? ASSET_NAME : "[name].[ext]", chunk: ASSET_NAME, asset: ASSET_NAME },
    // FK_BROWSER: fk's code for the server alone left out of the browser's (see routes.ts' locale())
    define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development"), "process.env.FK_BROWSER": '"1"', "process.env.FK_BASE": JSON.stringify(deployBase), ...(staticBuild ? { "process.env.FK_STATIC": '"1"' } : {}), ...(guards ? {} : { "process.env.FK_UNGUARDED": '"1"' }) },
    // process.env.PUBLIC_NAME written in; any other variable is the plugin's build error
    env: "PUBLIC_*",
    // which CSS file is the entry's (see entryCSS)
    metafile: true,
    // fk's, then the app's own (bunfig.toml's: Tailwind's)
    // (split by export in production: a page loads the exports it imports, see src/split.ts)
    plugins: [fk({ routes: routesRoot !== null ? join(routesRoot, "routes") : undefined, root, base: deployBase, split, warn }), ...(await appPlugins(root ?? process.cwd(), true))],
  });

/**
 * The client's CSS, as the page links it: the entry's CSS file, which Bun
 * fills with the CSS of every module the client reaches, those it loads
 * later (a route's) too (one file for the app, as for a page Bun bundles
 * from its HTML). Null without CSS.
 */
function entryCSS(built: Awaited<ReturnType<typeof clientBuild>>, dir: string): string | null {
  const entry = built.outputs.find((o) => o.kind === "entry-point" && o.path.endsWith(".js"));
  if (entry === undefined) return null;
  // (the metafile names its outputs from the build's folder: "./client-1a2b.js")
  const css = built.metafile?.outputs["./" + relative(dir, entry.path).replaceAll("\\", "/")]?.cssBundle;
  return css === undefined ? null : "/" + relative(dir, resolve(dir, css)).replaceAll("\\", "/");
}

/**
 * The largest stylesheet (gzip) written into each page instead of linked:
 * with the HTML, it arrives in the first round trip (a slow 4G network: the
 * first paint 70 ms sooner), and costs little on each page (Astro inlines
 * under 4 kB too).
 */
const INLINE_CSS = 4096;

/**
 * What the client's build gives the pages: the scripts the entry imports as
 * it loads (itself first), and with routes/, each route file's (a layout's,
 * a page's) own CSS (its chunk's CSS file, with the CSS of every module the
 * file reaches; escaped for a <style>) and scripts (its chunk and what it
 * imports as it loads, the entry's left out), by its id. The page names
 * them in its head: the browser fetches them side by side, not each after
 * the one importing it. `cssFile`: each route file's CSS file, by its id,
 * for the pages a navigation goes to (their CSS is fetched with their code).
 */
function clientAssets(built: Awaited<ReturnType<typeof clientBuild>>, dir: string) {
  const outputs = built.metafile?.outputs ?? {};
  const url = (file: string) => "/" + relative(dir, resolve(dir, file)).replaceAll("\\", "/");
  /** A chunk and every chunk it imports as it loads (not those it loads later, import()). */
  const loaded = (file: string, into = new Set<string>()) => {
    if (into.has(file)) return into;
    into.add(file);
    for (const i of outputs[file]?.imports ?? []) if (i.kind === "import-statement") loaded(i.path, into);
    return into;
  };
  const main = built.outputs.find((o) => o.kind === "entry-point" && o.path.endsWith(".js"));
  const entry = main === undefined ? new Set<string>() : loaded("./" + relative(dir, main.path).replaceAll("\\", "/"));
  const css: Record<string, string> = {};
  const cssFile: Record<string, string> = {};
  const js: Record<string, string[]> = {};
  /** each locale's messages, its chunks (messages/<locale>.ts): the page announces its own (see localeHead) */
  const locales: Record<string, string[]> = {};
  if (routesRoot !== null) {
    const routes = scanRoutes(join(routesRoot, "routes"), () => {});
    // .fk/messages/<locale>/<route id>.ts: a route's messages in a locale ("pt 3")
    const messages = join(routesRoot, ".fk", "messages") + sep;
    for (const [file, o] of Object.entries(outputs)) {
      if (o.entryPoint === undefined || !file.endsWith(".js")) continue;
      const source = resolve(o.entryPoint);
      if (source.startsWith(messages)) {
        const [l, id] = relative(messages, source).replace(/\.ts$/, "").split(sep);
        locales[`${l} ${id}`] = [...loaded(file)].filter((f) => !entry.has(f)).map(url);
        continue;
      }
      const r = routes.find((x) => (x.kind === "page" || x.kind === "layout" || x.kind === "error") && x.file === resolve(o.entryPoint!));
      if (r === undefined) continue;
      js[r.id] = [...loaded(file)].filter((f) => !entry.has(f)).map(url);
      if (o.cssBundle !== undefined) {
        css[r.id] = readFileSync(resolve(dir, o.cssBundle), "utf8").replace(/<\/style/gi, "<\\/style");
        cssFile[r.id] = url(o.cssBundle);
      }
    }
  }
  return { entry: [...entry].map(url), css, cssFile, js, locales };
}

/**
 * The built stylesheets' fonts, and images past 4 kB, as files of their own (after every plugin,
 * Tailwind's too: see fonts.ts), all of them at once (a family declared in
 * one is fitted in the others'): each font written to `dir`/_fk/font/,
 * named by its content (sent as immutable), each family's fallbacks fitted;
 * a line for each in the build's output. Gives the fonts' URLs.
 */
function builtFonts(outputs: { path: string; kind: string }[], dir: string, base: string): string[] {
  const sheets = outputs.filter((o) => o.path.endsWith(".css")).map((o) => o.path);
  const before = sheets.map((f) => readFileSync(f, "utf8"));
  const written = new Set<string>();
  const { sheets: after, fonts } = fitFonts(
    before,
    base,
    (url, i) => {
      const path = url.replace(/[?#].*$/, "");
      // (a file the bundle wrote: by its URL from the site's root, under the base, see clientBuild)
      const f = path.startsWith(base + "/") ? join(dir, path.slice(base.length)) : resolve(dirname(sheets[i]!), path);
      return existsSync(f) ? new Uint8Array(readFileSync(f)) : null;
    },
    (name, bytes) => {
      mkdirSync(join(dir, "_fk", "font"), { recursive: true });
      writeFileSync(join(dir, "_fk", "font", name), bytes);
      written.add("/_fk/font/" + name);
    },
  );
  // and its images past 4 kB (Bun writes any up to 128 kB into the CSS, as base64): files of their own too
  after.forEach((css, i) => {
    const done = cssImages(css, base, (name, bytes) => {
      mkdirSync(join(dir, "_fk", "asset"), { recursive: true });
      writeFileSync(join(dir, "_fk", "asset", name), bytes);
      written.add("/_fk/asset/" + name);
    });
    if (done !== before[i]) writeFileSync(sheets[i]!, done);
  });
  for (const f of fonts)
    console.log(`  font ${JSON.stringify(f.family)} → _fk/font/${f.file}, fallback ${f.fallbacks.map((x) => `${x.local}${x.size === null ? " (no width: its lines fitted)" : " " + x.size}`).join(", ")}`);
  return [...written];
}

/**
 * The preload links for the fonts a stylesheet's regular faces use (not
 * italic, their weight 400 or a range holding it, for Latin text: no
 * unicode-range, or one with its letters): what a page shows first,
 * fetched with the page instead of after its CSS is read. woff2 only (every
 * browser that preloads reads it).
 */
function fontPreloads(css: string): string {
  let out = "";
  for (const face of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    if (/font-style\s*:\s*(italic|oblique)/i.test(face)) continue;
    // a family split by unicode-range: its Latin face alone (a Chinese font's hundred slices are fetched as the text needs them)
    if (!covers(rangeOf(face), 0x61)) continue;
    const w = /font-weight\s*:\s*([^;}]+)/i.exec(face)?.[1]?.trim().split(/\s+/).map((x) => (x === "normal" ? 400 : x === "bold" ? 700 : Number(x)));
    if (w !== undefined && !(w.length === 2 ? w[0]! <= 400 && 400 <= w[1]! : w[0] === 400)) continue;
    const url = /url\(\s*["']?([^"')]*\/_fk\/font\/[^"')]+\.woff2)["']?\s*\)/i.exec(face)?.[1];
    if (url !== undefined && !out.includes(url)) out += `<link rel="preload" as="font" type="font/woff2" crossorigin href="${url}">`;
  }
  return out;
}

/**
 * A built stylesheet's relative URLs made absolute (an image, a cursor: a
 * file Bun wrote beside it, `url(./hero-1a2b.jpg)`), for CSS written in a
 * page: there a relative URL is read from the page's address, so a page at
 * /blog/post would ask for /blog/hero-1a2b.jpg. `base`: the deploy base.
 */
function absoluteUrls(css: string, base: string): string {
  return css.replace(/url\(\s*(["']?)(?![a-z][\w+.-]*:|\/|#)([^"')]+)\1\s*\)/gi, (_, q: string, url: string) => `url(${q}${base}/${url.replace(/^\.\//, "")}${q})`);
}

/**
 * The files the server's code imports and the browser's bundle does not have (a `load`'s image), to
 * be sent with the client's: their names, from the build's folder (`outdir`) as from the client's.
 * Images, fonts, sounds and videos (MEDIA) imported as such. Any other stays the server's: one
 * imported `with { type: "file" }` (a key, a template read from the disk), and one of another type,
 * with a warning (it may be a secret).
 */
function serverAssets(result: Bun.BuildOutput, outdir: string, clientDir: string): string[] {
  // each file imported by code for its URL: the modules that do (a stylesheet's url() is the client's)
  const importers = new Map<string, string[]>();
  for (const [file, input] of Object.entries(result.metafile?.inputs ?? {}))
    for (const i of input.imports)
      if (i.with === undefined && /^(import-statement|dynamic-import|require-call)$/.test(i.kind)) importers.set(i.path, [...(importers.get(i.path) ?? []), file]);
  const names: string[] = [];
  for (const o of result.outputs) {
    if (o.kind !== "asset") continue;
    const name = relative(outdir, o.path).replaceAll("\\", "/");
    if (existsSync(join(clientDir, name))) continue;
    const sources = Object.keys(result.metafile?.outputs["./" + name]?.inputs ?? {}).filter((f) => importers.has(f));
    if (sources.length === 0) continue;
    if (MEDIA.test(name)) names.push(name);
    else {
      // (a package's own files, a native module's, are its business)
      const by = importers.get(sources[0]!)!.find((f) => !/(^|[\\/])node_modules[\\/]/.test(f));
      if (by !== undefined && !/\.(css|node)$/.test(name))
        console.warn(
          `\x1b[33mfk\x1b[0m ${by}: ${basename(sources[0]!)} is not sent to the browser: fk expected an image, a font, a sound or a video there, and any other file only the server's code imports stays private. ` +
            `Read by the server: import it with { type: "file" }. For the browser: put it in public/, and name it by its path there`,
        );
    }
  }
  return names;
}

/** Those files copied into the client's folder: the server keeps its own, which its code may read from the disk. */
function sendAssets(names: string[], outdir: string, clientDir: string): string[] {
  return names.map((n) => {
    const to = join(clientDir, n);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(outdir, n), to);
    return to;
  });
}

// the server a build writes for Bun (dist/server.js imports it)
const BUN_PLATFORM = resolve(import.meta.dir, "../src/platform/bun.ts");

/**
 * Writes a brotli (`.br`) and a gzip (`.gz`) copy beside each compressible
 * file of `dir` that they make smaller (done once, at build time; the server
 * finds them beside their files), and returns each file's gzip size.
 * `files`: those alone (default: every one there).
 */
async function compress(dir: string, files = readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((e) => (e.isFile() ? [join(e.parentPath, e.name)] : []))): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  // each file in Bun's thread pool, side by side
  await Promise.all(
    files.filter((f) => COMPRESSIBLE.test(f)).map(async (file) => {
      const data = readFileSync(file);
      // brotli at 11: with Bun 1.5's brotli, the docs' 100 files in 35 ms (10: 31 ms, 0.8% larger)
      const [br, gz] = await Promise.all([
        brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }),
        gzip(data, { level: 9 }),
      ]);
      // only a copy at least 10% smaller is worth it
      if (br.length < data.length * 0.9) writeFileSync(file + ".br", br);
      if (gz.length < data.length * 0.9) writeFileSync(file + ".gz", gz);
      // by absolute path, as Bun.build names its outputs
      sizes.set(resolve(file), gz.length);
    }),
  );
  return sizes;
}

/**
 * The static pages' copies, as compress() writes the client's: brotli 11 and
 * gzip 6, as many pages at once as the machine has cores (1,000 pages of
 * 8 kB: 13.5% smaller than at brotli 5, the build 1.0 → 1.1 s), and none for
 * a file under 1 kB (a load's data, mostly: a packet either way).
 */
async function compressPages(dir: string) {
  const names = readdirSync(dir).filter((n) => /\.(html|json|res)$/.test(n));
  let next = 0;
  // as many at once as the machine has cores (each lane waits for its own)
  const lane = async () => {
    while (next < names.length) {
      const file = join(dir, names[next++]!);
      const data = readFileSync(file);
      if (data.length < 1024) continue;
      const br = await brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
      const gz = Bun.gzipSync(data, { level: 6 });
      if (br.length < data.length * 0.9) writeFileSync(file + ".br", br);
      if (gz.length < data.length * 0.9) writeFileSync(file + ".gz", gz);
    }
  };
  await Promise.all(Array.from({ length: navigator.hardwareConcurrency }, lane));
}

/**
 * In development: the page reloads when the server restarts (it loses this
 * connection, then reloads once it answers again); a message tells it the
 * server's modules were loaded again (routes load their data again); fk dev
 * asks it what it shows ("state <id>", for the assistant tools: see
 * src/dev-state.ts).
 */
const LIVE =
  '<script>(()=>{const s=new EventSource("/__fk/live");s.onmessage=(m)=>{if(m.data==="css")for(const l of document.querySelectorAll("link[rel=stylesheet]")){const u=new URL(l.href);if(u.origin===location.origin){u.searchParams.set("fk",Date.now());l.href=u.href}}else if(m.data==="reload")location.reload();else if(m.data.startsWith("error "))dispatchEvent(new CustomEvent("fk:error",{detail:JSON.parse(m.data.slice(6))}));else if(m.data.startsWith("state "))dispatchEvent(new CustomEvent("fk:state",{detail:m.data.slice(6)}));else if(m.data==="ok")dispatchEvent(new Event("fk:loaded"));else{dispatchEvent(new Event("fk:server"));dispatchEvent(new Event("fk:data"))}};s.onerror=()=>{s.close();const t=()=>fetch("/__fk/live",{method:"HEAD"}).then(()=>location.reload(),()=>setTimeout(t,100));setTimeout(t,100)}})()</script>';

/**
 * What a page that failed with none of the client's code on it (a plain 500, a plain 404) ends with:
 * nothing on it can load its data again, so a save that loads loads the page again, once. One that
 * answered a form is asked for as a link is: a reload would post the form again.
 */
const AGAIN = (method: string) =>
  `<script>addEventListener("fk:server",()=>{if(!document.querySelector("script[type=module]"))location.${method === "GET" ? "reload()" : "replace(location.pathname+location.search)"}})</script>`;

/** fk dev's error overlay (src/dev-overlay.ts), its source as a script each page ends with. */
const OVERLAY = `<script>(${overlay.toString()})()</script>`;

/**
 * fk dev's relay (src/dev-relay.ts), its source as a script: the page's console and its errors
 * to fk dev's terminal, with the app's files and lines (#137). Written before the app's modules
 * run (they are deferred), so what they log as they start is sent too.
 */
const RELAY = `<script>(${relay.toString()})()</script>`;

/** Whether `host` (a Host header, an Origin's host) names this machine: localhost, a name under .localhost, an IP address. */
function localName(host: string): boolean {
  let name: string;
  try {
    name = new URL("http://" + host).hostname;
  } catch {
    return false;
  }
  return name === "localhost" || name.endsWith(".localhost") || /^\d{1,3}(\.\d{1,3}){3}$/.test(name) || name.startsWith("[");
}

/**
 * Why fk dev refuses `request` (null: it does not): its Host not a name of
 * this machine (a DNS rebinding), or a WebSocket opened by a page of another
 * site. As Bun's dev server does for its own bundles.
 */
function devForeign(request: Request): string | null {
  const host = request.headers.get("host") ?? "";
  if (!localName(host)) return `fk dev: fk expected a request to localhost, a name under .localhost or an IP address, and found one to ${JSON.stringify(host)}: refused (another site's name pointed at this machine). Open the app at http://localhost`;
  const origin = request.headers.get("origin");
  if (request.headers.get("upgrade")?.toLowerCase() === "websocket" && origin !== null) {
    let o: URL | null = null;
    try {
      o = new URL(origin);
    } catch {}
    if (o === null || !localName(o.host)) return `fk dev: fk expected a WebSocket from a page of this app, and found one from ${JSON.stringify(origin)}: refused`;
  }
  return null;
}

/**
 * The development server for a server entry (in the child). On a save, the
 * app's modules are loaded again in this process: only them (its files, and
 * those it imports from outside its folder), the packages and fk itself stay
 * as they are, so a save costs what the app's own modules cost to evaluate. The client is a bundle
 * of Bun's dev server, with hot module replacement: a saved component
 * updates in place on the page (see src/hot.ts). Its script tags go into
 * each page.
 */
async function serveSSR(server: string, client: string, regenerate?: () => void) {
  const pages = new Set<ReadableStreamDefaultController>();
  /** Sends `message` to the open pages (see LIVE). */
  const tell = (message: string) => {
    const m = new TextEncoder().encode(`data: ${message}\n\n`);
    for (const c of pages)
      try {
        c.enqueue(m);
      } catch {
        pages.delete(c);
      }
  };
  const root = appRoot(server);
  const dir = join(root, ".fk");
  mkdirSync(dir, { recursive: true });
  // the images, fonts, sounds and videos the server's modules import, by their URL (never a path a request
  // names: any file of this machine would be read)
  const assets = new Map<string, string>();
  const asset = (path: string) => {
    const url = `/__fk/asset/${Bun.hash(fileId(root, path)).toString(36)}${extname(path)}`;
    assets.set(url, path);
    return url;
  };
  // the server's modules compiled for the server
  Bun.plugin(fk({ ssr: true, hot: true, root, asset }));
  // a probe (see loadsAfresh): the code loads, or not; nothing served
  if (process.env.FK_DEV_PROBE) {
    try {
      await import(resolve(server));
      process.exit(0);
    } catch {
      process.exit(1);
    }
  }
  // the overlay's errors: those fk/routes catches while a request is answered
  // (a load, a render, a middleware, a server function, an endpoint), kept for
  // the request's page or sent to the open pages; the server's code failing to
  // load after a save, shown on every page until a save that loads. Each is
  // written in the terminal as the overlay has it (formatError), once the
  // request is answered: with the request, the app's file and line, its frames
  const answering = new AsyncLocalStorage<{ request: Request; errors: unknown[]; done?: boolean }>();
  let broken: DevError | null = null;
  // (a navigation's data request as the terminal names it: its page's path, "(data)")
  const where = (r: Request) => {
    const p = new URL(r.url).pathname;
    const data = /^(.*?)\/__fk\/[\w-]+\.json$/.exec(p);
    return data !== null ? `${r.method} ${data[1] || "/"} (data)` : `${r.method} ${p}`;
  };
  // for the assistant tools (src/dev-state.ts): the errors seen, and the terminal's last lines
  const errorsSeen = new Ring<DevError & { time: string; otherFrames?: number }>(50);
  const lines = new Ring<string>(500);
  /** An error written in the terminal as the overlay shows it, and kept for the `errors` tool. */
  const report = (e: DevError) => {
    console.error(formatError(e));
    // (the app's frames only, the others counted: as the terminal has it)
    const others = (e.stack ?? []).filter((f) => !f.app).length;
    errorsSeen.push({ ...e, ...(e.stack !== undefined ? { stack: e.stack.filter((f) => f.app) } : {}), ...(others > 0 ? { otherFrames: others } : {}), time: new Date().toISOString() });
  };
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      for (const l of formatArgs(...args).replace(/\x1b\[[0-9;]*m/g, "").split("\n")) lines.push(l);
    };
  }
  (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")] = (error: unknown, at?: string) => {
    const store = answering.getStore();
    // while its request is answered: printed with it, on its page; after (an after() callback): now, on the open pages
    if (store !== undefined && !store.done) {
      if (!store.errors.includes(error)) store.errors.push(error);
      return;
    }
    // (a socket's event: where, from the platform, see src/platform/bun.ts)
    const e = devErrorOf(error, "request", at ?? (store !== undefined ? `${where(store.request)}, after its response` : "outside a request"), root, ours);
    report(e);
    tell("error " + JSON.stringify(e));
  };
  /** The dev server's platform (its sockets: Bun's), once it serves. */
  let platform: Platform | undefined;
  /** The server module's routes (the assistant tools' `routes`). */
  let manifest: Parameters<typeof routesOf>[1] = [];
  /** The server module's hook for it (an app with sockets: see generate). */
  let serving: ((p: Platform) => void) | undefined;
  const load = async () => {
    const mod = await import(resolve(server));
    const h = mod.default;
    if (typeof h !== "function") stop(`${server}: its default export must be the request handler, (request) => renderToResponse(…)`);
    serving = mod.serving;
    manifest = Array.isArray(mod.routes) ? mod.routes : [];
    // (once serving: after a save, the new module's)
    if (platform !== undefined) serving?.(platform);
    return h as (request: Request, platform?: Platform) => Promise<Response>;
  };
  // the app's modules: its own files, and any it imports from outside its
  // folder (a monorepo's shared code), but not packages nor fk itself
  const own = root + sep;
  // (fk's code: its src/ and this CLI; in an app, under node_modules anyway)
  const fkOwn = [resolve(import.meta.dir, "../src") + sep, import.meta.dir + sep];
  // (a file's path: not node:fs nor bun:sqlite)
  const ours = (key: string) =>
    (key.startsWith("/") || /^[A-Za-z]:[\\/]/.test(key)) && !/[\\/]node_modules[\\/]/.test(key) && (key.startsWith(own) || !fkOwn.some((d) => key.startsWith(d)));
  /** The folders out of the app's that its modules come from, watched too (once each). */
  const outside = new Set<string>();
  const watchOutside = () => {
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(own) || !ours(key)) continue;
      const d = dirname(key);
      if (outside.has(d)) continue;
      outside.add(d);
      watch(d, (_, file) => {
        if (file !== null && /\.([mc]?[jt]sx?|json)$|\.module\.css$/.test(file)) changed(join(d, file));
      });
    }
  };
  // every module of the app seen, and every file saved: a module that failed
  // to load is kept by Bun out of require.cache's keys, and only its path
  // takes it out
  const known = new Set<string>();
  const seen = () => {
    for (const key of Object.keys(require.cache)) if (ours(key)) known.add(key);
    watchOutside();
  };
  // the server's code failing to load as it starts (a route file added with an error restarts it): it
  // still serves, a 500 with the overlay on every page, and the next save that loads takes over
  const notLoaded = async () => new Response("<!doctype html><title>500 Internal Server Error</title><h1>500 Internal Server Error</h1>", { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
  let handler: (request: Request, platform?: Platform) => Promise<Response>;
  try {
    handler = await load();
  } catch (e) {
    broken = devErrorOf(e, "load", "starting (no code has loaded yet: the next save that loads serves it)", root, ours);
    report(broken);
    handler = notLoaded;
  }
  seen();
  /** Whether the server's code loads in a new process (fk dev's own, FK_DEV_PROBE: see serveSSR's start). */
  const loadsAfresh = async () => {
    const p = Bun.spawn([process.execPath, import.meta.path, ...Bun.argv.slice(2)], { env: { ...process.env, FK_DEV_PROBE: "1" }, stdout: "ignore", stderr: "ignore" });
    return (await p.exited) === 0;
  };
  /** The app's modules evaluated again (the routes written again first), the pages told: they load their routes' data again. */
  const update = async () => {
    regenerate?.();
    for (const key of Object.keys(require.cache)) if (ours(key)) known.add(key);
    for (const key of known) delete require.cache[key];
    // their server functions too: those still there register again as the
    // modules load (a module only the browser imports, when it is called);
    // one deleted or renamed answers no more
    const fns = (globalThis as any)[Symbol.for("fk.serverFns")] as Map<string, unknown> | undefined;
    if (fns !== undefined) {
      const files = new Set([...known].map((k) => fileId(root, k)));
      for (const id of fns.keys()) if (files.has(id.slice(0, id.lastIndexOf("#")))) fns.delete(id);
    }
    try {
      handler = await load();
      seen();
      broken = null;
      tell("server");
    } catch (e) {
      // the same error again, after one: a module whose first load failed as another's import
      // (a named import it does not export) stays failed in Bun's loader, whatever is saved and
      // whatever require.cache holds; a new process loads it as it is now
      // (and the old code serves on): a process of its own tells, loading the code as it is now
      const before = broken;
      const now = devErrorOf(e, "load", "a save (the last code that loaded still answers)", root, ours);
      if (before !== null && before.message === now.message && (await loadsAfresh())) {
        console.error(`\x1b[36mfk\x1b[0m dev: the server's code loads in a new process, not in this one (Bun keeps a module whose first load failed as an import failed): starting it again`);
        process.exit(RESTART);
      }
      // the last good code keeps serving until the next save; the pages show why
      report(now);
      broken = now;
      tell("error " + JSON.stringify(broken));
    }
  };
  // saves while one is loading: one more update after it, with all of them
  let running: Promise<void> | null = null;
  let again = false;
  /** A file saved: `file` relative to the app's folder, or absolute out of it. */
  const changed = (file: string) => {
    // (not the app's code: packages, and in the app's folder a dot folder's (.git, .cache) and a build's
    // output, dist/ or another fk build wrote; a module out of it, which it imports, is its code)
    const inside = !isAbsolute(file) && !file.startsWith("..");
    if (/(^|[\\/])(node_modules|\.fk|dist)[\\/]/.test(file) || (inside && (/(^|[\\/])\.[^\\/]+[\\/]/.test(file) || builtHere(root, file)))) return;
    // public/: a stylesheet loaded again in place, anything else reloads the page
    if (/^public[\\/]/.test(file)) return tell(file.endsWith(".css") ? "css" : "reload");
    // a CSS module: its names again (a class added); its CSS reaches the
    // page through Bun's hot module replacement, as global CSS does
    if (!/\.([mc]?[jt]sx?|json)$|\.module\.css$/.test(file)) return;
    known.add(resolve(root, file));
    if (running !== null) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        await update();
      } while (again);
      running = null;
    })();
  };
  watch(root, { recursive: true }, (_, file) => {
    if (file !== null) changed(file);
  });
  // the client as Bun's dev server bundles it, from a page of its own
  const shellPath = join(dir, "shell.html");
  writeIfChanged(shellPath, `<!doctype html><html><head></head><body><script type="module" src="${relative(dir, client)}"></script></body></html>\n`);
  const shell = (await import(shellPath)).default;
  const pub = join(appRoot(server), "public");
  const enc = new TextEncoder();
  const live = enc.encode(RELAY + LIVE + OVERLAY);
  // a browser's stacks mapped through the dev bundle's source maps (this server's own)
  const maps = new SourceMaps(() => `http://localhost:${s!.port}`);
  /** What the page's relay sent, written in the terminal: the app's file and line of a warning, an error (see src/dev-log.ts). */
  const logged = async (log: BrowserLog) => {
    const frames = (await maps.map(parseStack(log.stack ?? ""))).map((f) => ({
      ...f,
      // (its code read and shown only for a file of the app's: in its folder, or a module it loaded; a
      // stack is the page's to write, and any other file it names is not the app's to show)
      app: ours(f.file) && (f.file.startsWith(root + sep) || known.has(f.file)),
      file: f.file.startsWith(root + sep) ? relative(root, f.file) : f.file,
    }));
    if (log.level === "uncaught" || log.level === "rejection" || log.level === "caught") {
      const title = log.level === "uncaught" ? "Browser error" : log.level === "caught" ? "Browser error (its error page shown)" : "Browser error (a promise rejected, not handled)";
      report(browserError(title, log.page, log.args.join(" "), frames, root));
      return;
    }
    const line = browserLine(log, frames.find((f) => f.app));
    if (log.level === "warn" || log.level === "error") console.error(line);
    else console.log(line);
  };
  // the assistant tools (src/dev-state.ts): the open pages asked what they show, their answers by the question's id
  const asked = new Map<string, unknown[]>();
  const tools: DevState = {
    errors: errorsSeen,
    logs: lines,
    routes: async () => {
      // the server functions: those registered (their modules loaded), and those of the modules the browser's
      // bundle has seen (one only the browser imports loads on the server when first called): built first
      await fetch(`http://localhost:${s!.port}/__fk/shell`).then((r) => r.arrayBuffer(), () => {});
      const ids = new Set(((globalThis as { [k: symbol]: unknown })[Symbol.for("fk.serverFns")] as Map<string, unknown> | undefined)?.keys() ?? []);
      for (const [rel, abs] of serverFiles()) {
        try {
          // (found as the compiler finds them: a type annotation, type arguments, `server` imported under another name)
          const code = readFileSync(abs, "utf8");
          const masked = mask(code, /x$/.test(abs));
          const local = serverName(code, masked);
          if (local !== null) for (const c of findServerCalls(masked, local, rel)) ids.add(`${rel}#${c.name}`);
        } catch {}
      }
      return { routes: routesOf(readFileSync(resolve(server), "utf8"), manifest, (f) => (f.startsWith(root + sep) ? relative(root, f) : f)), serverFunctions: [...ids].sort() };
    },
    pages: async () => {
      if (pages.size === 0) return [];
      const id = crypto.randomUUID();
      const got: unknown[] = [];
      asked.set(id, got);
      tell("state " + id);
      // each open page answers in a few ms; a connection that is no page (a script's) never does: a second at most
      for (let i = 0; i < 20 && got.length < pages.size; i++) await Bun.sleep(50);
      asked.delete(id);
      return got;
    },
    url: () => `http://localhost:${s!.port}/`,
    check: async () => {
      // in a process of its own: the app built aside, nothing of this server's modules touched
      const env: Record<string, string | undefined> = { ...process.env, FK_SSR_CHILD: undefined, FK_DEV: undefined };
      const p = Bun.spawn([process.execPath, import.meta.path, "check", routesRoot ?? server, "--json"], { env, stdout: "pipe", stderr: "pipe" });
      const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      try {
        return JSON.parse(out);
      } catch {
        return { ok: false, note: `fk check stopped: ${err.replace(/\x1b\[[0-9;]*m/g, "").trim()}` };
      }
    },
  };
  const version = (JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")) as { version: string }).version;
  const options = {
    port: Number(flag("port", "3000")),
    hostname: flags.has("--host") ? "0.0.0.0" : "localhost",
    // the reload's connection stays open
    idleTimeout: 0,
    // (not Bun's console relay: fk's own sends every level, with the app's files: see RELAY)
    development: { hmr: true, console: false },
    routes: { "/__fk/shell": shell },
    // a connection's events to the socket it was opened for (after a save, a new connection gets the new module's)
    websocket: bunSockets.websocket,
    async fetch(request: Request) {
      // a name this machine is reached by: another site's (its DNS pointed here, a
      // rebinding) reads the app's pages and calls its functions as a same-origin page
      const foreign = devForeign(request);
      if (foreign !== null) return new Response(foreign, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
      const path = new URL(request.url).pathname;
      // (a page of another site: a browser sends its Origin; an assistant's client, none)
      const foreignPage = () => {
        const origin = request.headers.get("origin");
        return origin !== null && origin !== new URL(request.url).origin;
      };
      // the assistant tools: MCP, and the same answers as JSON with a GET (src/dev-state.ts)
      // (an assistant's: from this machine, even with --host, and from no page of another site; an
      // <img> of one sends no Origin, its Sec-Fetch-Site says so)
      const tool = /^\/__fk\/dev\/([a-z]+)$/.exec(path);
      const isTool = path === "/__fk/mcp" || (tool !== null && request.method === "GET" && TOOLS.some((t) => t.name === tool[1]));
      if (isTool && !loopback(s!.requestIP(request)?.address))
        return new Response("fk dev: the assistant tools answer this machine only (--host opens the app to the network, not them)", { status: 403 });
      const site = request.headers.get("sec-fetch-site");
      if (isTool && (foreignPage() || site === "cross-site" || site === "same-site"))
        return new Response("fk dev: fk expected an assistant's request, and found one from a page of another site", { status: 403 });
      if (path === "/__fk/mcp") return mcp(tools, request, version);
      // (every MCP tool, by its name)
      if (tool !== null && isTool) {
        const last = Number(new URL(request.url).searchParams.get("last"));
        const out = await callTool(tools, tool[1]!, last > 0 ? { last } : {});
        return typeof out === "string" ? new Response(out, { headers: { "content-type": "text/plain; charset=utf-8" } }) : Response.json(out);
      }
      // (a page of this app's: its POST has its Origin, as every browser sends one; none, a process that is no page)
      const ownPage = () => request.headers.get("origin") === new URL(request.url).origin;
      // a page's answer to what it shows
      if (path === "/__fk/dev/state" && request.method === "POST") {
        if (!ownPage()) return new Response(null, { status: 403 });
        const got = asked.get(new URL(request.url).searchParams.get("id") ?? "");
        const body = await request.text();
        if (got === undefined || body.length > 512 * 1024) return new Response(null, { status: got === undefined ? 404 : 413 });
        try {
          got.push(JSON.parse(body));
        } catch {
          return new Response(null, { status: 400 });
        }
        return new Response(null, { status: 204 });
      }
      // the page's relay: from a page of this app only (another site's page could write in the terminal)
      if (path === "/__fk/dev/log" && request.method === "POST") {
        if (!ownPage()) return new Response("fk dev: fk expected a log from a page of this app (its Origin)", { status: 403 });
        const body = await request.text();
        if (body.length > 64 * 1024) return new Response(null, { status: 413 });
        try {
          await logged(JSON.parse(body) as BrowserLog);
        } catch {
          return new Response(null, { status: 400 });
        }
        return new Response(null, { status: 204 });
      }
      if (path === "/__fk/live")
        return request.method === "HEAD"
          ? new Response(null, { status: 204 })
          : new Response(
              new ReadableStream({
                start: (c) => {
                  pages.add(c);
                  // the server's code as it is now: a page that (re)connects after a save hears whether it loaded
                  c.enqueue(enc.encode(broken === null ? "data: ok\n\n" : `data: error ${JSON.stringify(broken)}\n\n`));
                },
                cancel: () => {
                  for (const c of pages) if (c.desiredSize === null) pages.delete(c);
                },
              }),
              { headers: { "content-type": "text/event-stream" } },
            );
      // an image the server's code imports (asked again each time: the file may have changed)
      const imported = assets.get(path);
      if (imported !== undefined && (await Bun.file(imported).exists())) return new Response(Bun.file(imported), { headers: { "cache-control": "no-cache" } });
      // public/'s files; a path that is not valid percent-encoding names none
      const file = path === "/" ? null : decoded(path);
      if (file !== null && !file.includes("..") && !hidden(file)) {
        const f = Bun.file(join(pub, file));
        if (await f.exists()) return new Response(f);
      }
      // a page: the client's script tags as Bun's dev server writes them now
      // (with its hot module replacement). They name the bundle's version:
      // once the client's code changes, older tags make Bun's client reload
      // the page, again and again
      // (a page: not a navigation's data, a call, the reload's stream, all under /__fk/)
      if (request.method === "GET" && !request.url.includes("/__fk/")) {
        // (from this server itself: the request's URL has the host its sender wrote)
        const shell = await (await fetch(`http://localhost:${s!.port}/__fk/shell`)).text();
        process.env.FK_CLIENT_HTML = (shell.match(/<script[\s\S]*?<\/script>/g) ?? []).join("");
        // and its CSS (the CSS the client's modules import), for the head
        process.env.FK_CLIENT_HEAD = (shell.match(/<link rel="stylesheet"[^>]*>/g) ?? []).join("");
      }
      const store: { request: Request; errors: unknown[]; done?: boolean } = { request, errors: [] };
      const started = performance.now();
      let res: Response;
      try {
        res = await answering.run(store, () => handler(request, platform));
      } catch (e) {
        // thrown past fk/routes (respond gives it back after its callbacks): a 500, its page the overlay's
        if (!store.errors.includes(e)) store.errors.push(e);
        // a page asked by the browser: one the overlay shows on; a navigation's data, a call, a fetch: a 500 as a server sends it
        const page = request.method === "GET" && !request.headers.has("x-fk-data") && !request.url.includes("/__fk/") && (request.headers.get("accept") ?? "").includes("text/html");
        res = page ? await notLoaded() : new Response("Internal Server Error", { status: 500 });
      }
      const html = res.body !== null && !!res.headers.get("content-type")?.includes("text/html");
      // what failed while answering: on this page when it is one, else on the open pages (a navigation's data, a call, a fetch)
      store.done = true;
      const failed = store.errors.length > 0 ? devErrorOf(store.errors[0], "request", where(request), root, ours) : broken;
      // the terminal: what failed while answering, then the request
      for (const e of store.errors) report(e === store.errors[0] ? failed! : devErrorOf(e, "request", where(request), root, ours));
      console.log(requestLine(request, res.status, performance.now() - started));
      if (!html) {
        if (store.errors.length > 0) tell("error " + JSON.stringify(failed));
        return res;
      }
      // a page: the reload's script and the overlay at its end, and what failed for it
      const again = res.status >= 400 ? AGAIN(request.method) : "";
      const tail = failed === null && again === "" ? live : enc.encode(`${failed === null ? "" : `<script type="application/json" id="fk-error">${JSON.stringify(failed).replace(/</g, "\\u003c")}</script>`}${RELAY}${LIVE}${OVERLAY}${again}`);
      const body = res.body!.pipeThrough(new TransformStream({ flush: (c) => c.enqueue(tail) }));
      return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    },
  };
  const s = (() => {
    try {
      return Bun.serve(options);
    } catch (e) {
      return cannotListen(e, options.port, options.hostname);
    }
  })();
  platform = { disk, ...bunSockets.platform(s) };
  serving?.(platform);
  console.log(`\x1b[36mfk\x1b[0m dev → ${s.url} (server rendering ${relative(process.cwd(), server)}, hydrating ${relative(process.cwd(), client)}, hot components)`);
}

/** A URL's path decoded ("a%20b" is "a b"); null when it is not valid percent-encoding, or holds a NUL (`%00`: no file's name has one, and Bun.file throws on it). */
/**
 * A path of public/ that is not sent: a name that starts with a dot (.env,
 * .git/, .DS_Store), as Express and sirv keep them; .well-known/ (a
 * certificate's challenge, an app's links) is sent.
 */
const hidden = (path: string) => path.split(/[\\/]/).some((s) => s.startsWith(".") && s !== ".well-known" && s !== "." && s !== "..");

function decoded(path: string): string | null {
  try {
    const p = decodeURIComponent(path);
    return p.includes("\0") ? null : p;
  } catch {
    return null;
  }
}

/** Writes `content` unless the file has it already (its watchers left alone). */
function writeIfChanged(path: string, content: string) {
  if (existsSync(path) && readFileSync(path, "utf8") === content) return;
  writeFileSync(path, content);
}

/**
 * `fk dev server.tsx` (or a routes/ folder): the server runs in a child
 * (its app's modules loaded again on a change, the page's components
 * updated in place by Bun's hot module replacement). With
 * routes/, a file added or removed starts it again (the routes change), and
 * the page reloads.
 */
async function devSSR(server: string, _client: string) {
  // Bun's dev server bundles the client with the fk plugin: hot components, and the routes' load dropped;
  // then the app's own (bunfig.toml's: Tailwind's), by their paths (this bunfig is elsewhere)
  const temp = mkdtempSync(join(tmpdir(), "fk-dev-"));
  const config = join(temp, "bunfig.toml");
  const own = appPluginPaths(appRoot(server));
  checkTailwind(appRoot(server), own, false);
  writeFileSync(config, `[serve.static]\nplugins = [${[PLUGIN, ...own].map((p) => JSON.stringify(p)).join(", ")}]\nenv = "PUBLIC_*"\n`);
  let child: ReturnType<typeof Bun.spawn> | null = null;
  // the server fk stops itself (a route added, a signal): its exit is not the app's
  let stopping: ReturnType<typeof Bun.spawn> | null = null;
  const start = () => {
    child = Bun.spawn([process.execPath, `--config=${config}`, import.meta.path, ...Bun.argv.slice(2)], {
      // the app's folder: server functions' ids, the same in the browser's bundle and on the server
      // (its colors kept: its errors come through fk, see withoutRemoved)
      env: { ...process.env, FK_SSR_CHILD: "1", FK_ROUTES: routesRoot !== null ? join(routesRoot, "routes") : "", FK_ROOT: appRoot(server), ...(process.stdout.isTTY ? { FORCE_COLOR: "1" } : {}) },
      stdio: ["inherit", "pipe", "pipe"],
    });
    const routes = routesRoot !== null ? join(routesRoot, "routes") + sep : null;
    withoutRemoved(child.stdout as ReadableStream<Uint8Array>, routes, process.stdout);
    withoutRemoved(child.stderr as ReadableStream<Uint8Array>, routes, process.stderr);
    // its server could not start (the port: it said which), or stopped with an error (it said which):
    // fk dev stops with its code, not left serving nothing, its temporary config removed
    const c = child;
    c.exited.then((code) => {
      if (child !== c || stopping === c) return;
      if (code === RESTART) return start();
      rmSync(temp, { recursive: true, force: true });
      process.exit(code === NO_SERVER ? 1 : (code ?? 1));
    });
  };
  if (routesRoot !== null) {
    // a route added or removed: the routes are written again, the server starts again
    let names = routeFiles(routesRoot);
    let timer: ReturnType<typeof setTimeout> | null = null;
    watch(join(routesRoot, "routes"), { recursive: true }, () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(async () => {
        const now = routeFiles(routesRoot);
        if (now === names) return;
        names = now;
        const c = child;
        if (c !== null) {
          stopping = c;
          c.kill("SIGTERM");
          await c.exited;
        }
        start();
      }, 50);
    });
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, async () => {
      stopping = child;
      child?.kill(signal);
      await child?.exited;
      rmSync(temp, { recursive: true, force: true });
      process.exit(0);
    });
  start();
}

/**
 * The server's output written on (`out`: its stdout or stderr), but Bun's dev server's error for a route
 * file renamed or removed (its ENOENT and the line under it): its own watcher reads the file again as it
 * goes, just before fk starts the server again with the routes as they are now (#250). Everything else
 * as it comes, a line not ended yet too.
 */
/** Whether a request's address is this machine's (none known: a request fk dev made itself). */
const loopback = (ip: string | undefined) => ip === undefined || /^(127\.|::1$|::ffff:127\.)/.test(ip);

function withoutRemoved(stream: ReadableStream<Uint8Array>, routes: string | null, out: NodeJS.WriteStream) {
  const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
  const ERROR = "error: ENOENT";
  let rest = "";
  let skip = false;
  // a line begun and written already (not the one left out): its end written as it comes
  let mid = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const line = (l: string) => {
    const p = plain(l);
    const gone = /ENOENT: no such file or directory, open '([^']+)'/.exec(p);
    // (a route's file, not a helper's: an _-file another imports is the app's error)
    const f = gone?.[1];
    if (f !== undefined && routes !== null && f.startsWith(routes) && !basename(f).startsWith("_") && !existsSync(f)) return void (skip = true);
    if (skip && /^\s*at .*:0\s*$/.test(p)) return void (skip = false);
    skip = false;
    out.write(l);
  };
  const flush = () => (rest !== "" && out.write(rest), (mid = rest !== "" ? true : mid), (rest = ""));
  (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      clearTimeout(timer);
      let text = decoder.decode(chunk, { stream: true });
      if (mid) {
        // the rest of a line already written
        const n = text.indexOf("\n");
        out.write(n < 0 ? text : text.slice(0, n + 1));
        if (n < 0) continue;
        mid = false;
        text = text.slice(n + 1);
      }
      rest += text;
      let n: number;
      while ((n = rest.indexOf("\n")) >= 0) line(rest.slice(0, n + 1)), (rest = rest.slice(n + 1));
      // a line not ended: written at once, unless it may be the error left out (its start, or the line under it)
      const p = plain(rest).trimStart();
      if (rest !== "") skip || ERROR.startsWith(p) || p.startsWith(ERROR) ? (timer = setTimeout(flush, 50)) : flush();
    }
    flush();
  })();
}

/** The route files' names under `root/routes`, as one string (to tell an added or removed one); a name fk cannot read, its message (the server started again says it). */
const routeFiles = (root: string) => {
  try {
    return scanRoutes(join(root, "routes"), () => {})
      .map((r) => r.file)
      .join("\n");
  } catch (e) {
    return String(e);
  }
};

/** What reads routes/, or fk stopped with its message when a route's name is one it cannot read (see scanRoutes). */
function routesOrStop<T>(read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("routes/")) stop(e.message);
    throw e;
  }
}

/** What `fk build` writes into its folder (with a server), files and folders: see builtByFk. */
// (.wrangler: what wrangler writes beside dist/wrangler.json as it deploys or runs the Worker; server, server.exe on Windows: --compile's executable;
// the CSS's maps and _fk, a Worker's copies of its images: written up to 0.57.4, see buildSSR)
const BUILT_FILES = new Set(["server.js", "server.js.map", "server.css.map", "server", "server.exe", "worker.js", "worker.js.map", "worker.css.map", "wrangler.json"]);
const BUILT_FOLDERS = new Set(["client", "static", "assets", "_fk", ".wrangler"]);

/**
 * The entries of a folder that are a server build's of fk's: none unless it has
 * what every one has (server.js, its map and client/; a Worker's worker.js and
 * wrangler.json), then those of its names and kinds, and the files its
 * server.js names. A folder of yours with a server/ and a client/ (a
 * monorepo's packages/) is not one (#273).
 */
function builtByFk(entries: Dirent[]): Set<string> {
  const names = new Set(entries.filter((e) => (e.isFile() && BUILT_FILES.has(e.name)) || (e.isDirectory() && BUILT_FOLDERS.has(e.name))).map((e) => e.name));
  const all = (...of: string[]) => of.every((n) => names.has(n));
  if (!all("server.js", "server.js.map", "client") && !all("worker.js", "wrangler.json")) return new Set();
  // the files its code imports, beside it: named by their content, and by server.js; one sent to the browser, the
  // same as the client's (see serverAssets)
  const files = names.has("server.js") ? entries.filter((e) => e.isFile() && /-[a-z0-9]{8}(\.|$)/.test(e.name)) : [];
  const code = files.length > 0 ? readFileSync(join(files[0]!.parentPath, "server.js"), "utf8") : "";
  for (const e of files) {
    const sent = join(e.parentPath, "client", e.name);
    if (code.includes(`/${e.name}"`) && (!existsSync(sent) || readFileSync(join(e.parentPath, e.name)).equals(readFileSync(sent)))) names.add(e.name);
  }
  return names;
}

/** The first line of the .nojekyll fk writes into a static build, the names it wrote under it. */
const BUILT_LIST = "# written by fk build: GitHub Pages runs no Jekyll here; what it built:";

/** A static build's list of what fk wrote: `.nojekyll` lists the names (a folder emptied only when they are all fk's). */
/**
 * Whether `file` (from the app's folder) is in a folder fk build writes to (`--outdir build`): one
 * with its server (server.js and client/, worker.js and wrangler.json) or its list (.nojekyll), or
 * with its last build set aside in it while it builds again.
 */
function builtHere(root: string, file: string): boolean {
  const top = file.split(/[\\/]/)[0]!;
  if (top === file) return false;
  const dir = join(root, top);
  // (its server with what comes with it: an app's lib/server.js alone is the app's)
  if (existsSync(join(dir, PREVIOUS)) || (existsSync(join(dir, "server.js")) && existsSync(join(dir, "client"))) || (existsSync(join(dir, "worker.js")) && existsSync(join(dir, "wrangler.json")))) return true;
  try {
    return readFileSync(join(dir, ".nojekyll"), "utf8").startsWith(BUILT_LIST);
  } catch {
    return false;
  }
}

function markBuilt(outdir: string) {
  const names = readdirSync(outdir).filter((n) => n !== ".nojekyll" && n !== PREVIOUS);
  writeFileSync(join(outdir, ".nojekyll"), [BUILT_LIST, ...names].join("\n") + "\n");
}

/**
 * The output folder, checked before it is emptied: a new or empty folder,
 * or one an earlier `fk build` wrote. Anything else (`--outdir .`, `routes`,
 * a folder with your files, the app or a folder holding it) is refused:
 * emptying it would delete them.
 */
function checkOutdir(outdir: string, root: string) {
  const out = resolve(outdir);
  const app = resolve(root);
  // the app's folder or one holding it: emptied, the app would go with it
  if (out === app || app.startsWith(out.endsWith(sep) ? out : out + sep))
    stop(`--outdir ${outdir} ${out === app ? "is the app's folder" : `holds the app (${relative(process.cwd(), app) || "."})`}: fk build empties its folder first, and the app would go with it; give a folder of its own (default: dist)`);
  // inside public/ (copied into it) or routes/ (its files would be routes)
  for (const name of ["public", "routes"]) {
    const dir = join(app, name);
    if (out === dir || out.startsWith(dir + "/") || out.startsWith(dir + "\\"))
      stop(`--outdir ${outdir} is inside ${name}/: ${name === "public" ? "public/ is copied into the build" : "its files would be taken for routes"}; give a folder outside it (default: dist)`);
  }
  if (!existsSync(outdir)) return;
  if (!statSync(outdir).isDirectory()) stop(`--outdir ${outdir}: a file, not a folder`);
  // a static build: its .nojekyll lists what fk wrote (one of your own lists nothing)
  const jekyll = join(outdir, ".nojekyll");
  const listed = existsSync(jekyll) ? readFileSync(jekyll, "utf8").split("\n") : [];
  const built = listed[0] === BUILT_LIST ? new Set([".nojekyll", ...listed.slice(1)]) : new Set<string>();
  const entries = readdirSync(outdir, { withFileTypes: true });
  // a build killed as it ran: what it wrote, and the last whole one (see setAside)
  if (entries.some((e) => e.name === PREVIOUS && e.isDirectory())) return;
  const server = builtByFk(entries);
  // the server's copy of an image, up to 0.57.4: named by its content, the same bytes in client/ (any other file is yours)
  const copy = (e: Dirent) => {
    const sent = join(outdir, "client", e.name);
    return server.has("client") && e.isFile() && /-[a-z0-9]{8}\.\w+$/.test(e.name) && existsSync(sent) && readFileSync(join(outdir, e.name)).equals(readFileSync(sent));
  };
  const other = entries.filter((e) => !server.has(e.name) && !built.has(e.name) && !copy(e)).map((e) => e.name);
  if (other.length > 0)
    stop(
      `--outdir ${outdir} has files fk build did not write (${other.slice(0, 5).join(", ")}${other.length > 5 ? ", …" : ""}); ` +
        `fk build empties its folder first: give it a new or empty folder, or one it built (server.js, server.js.map and client/; worker.js and wrangler.json; or a static build listed in its .nojekyll)`,
    );
}

/** The last build's folder inside the outdir while a build runs (see setAside). */
const PREVIOUS = ".fk-previous";

/**
 * The outdir's previous build, moved aside while this one runs: back in its
 * place when the build fails (a failing deploy step still has the last one to
 * serve), deleted when it succeeds. Inside the outdir, whose own folder is
 * never moved: it may be a link, or a volume mounted there (Docker, a CI).
 */
function setAside(outdir: string) {
  if (!existsSync(outdir)) return;
  const out = resolve(outdir);
  const previous = join(out, PREVIOUS);
  const clear = () => {
    for (const n of readdirSync(out)) if (n !== PREVIOUS) rmSync(join(out, n), { recursive: true, force: true });
  };
  // one there already: a build killed as it ran; what it wrote goes, the last whole one stays aside
  if (existsSync(previous)) clear();
  else {
    const names = readdirSync(out);
    mkdirSync(previous);
    for (const n of names) renameSync(join(out, n), join(previous, n));
  }
  process.on("exit", (code) => {
    if (code !== 0) {
      clear();
      for (const n of readdirSync(previous)) renameSync(join(previous, n), join(out, n));
    }
    rmSync(previous, { recursive: true, force: true });
  });
  // stopped (Ctrl+C): put back too
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));
}

/** The build's own files and folders, for it alone (see scratch). */
const scratched = new Set<string>();
/**
 * `path`, a file or a folder the build makes for itself, removed when the
 * process ends however it ends (a failed build's process.exit() runs no
 * `finally`).
 */
function scratch(path: string): string {
  if (scratched.size === 0) {
    process.on("exit", () => {
      for (const p of scratched) rmSync(p, { recursive: true, force: true });
    });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));
  }
  scratched.add(path);
  return path;
}

/**
 * fk build --static: the app as a folder of files any static host serves
 * (GitHub Pages, Netlify, S3), no server running. Every page is a file
 * (`docs/x.html`; one with parameters, each path of its list), each route's
 * data the file a navigation asks for (`docs/x/__fk/2.json`, see dataPath),
 * the error page `404.html`, the client's files beside them (no compressed
 * copies: a host compresses itself). What needs a server is an error that
 * names it; what a static host drops (headers, cookies) a warning.
 */
/**
 * A script the build runs once, on Bun, with the app's server code (the static
 * site's, the pages prerender() names): `outdir`/`name`.js. An error: its logs,
 * and the build stops.
 */
async function buildToRun(entry: string, outdir: string, name: string, names: Record<string, string>, server: string): Promise<Bun.BuildOutput> {
  const built = await Bun.build({
    entrypoints: [entry],
    outdir,
    target: "bun",
    // (an imported file's URL as the browser's bundle has it: see clientBuild)
    naming: { entry: name + ".[ext]", asset: ASSET_NAME },
    publicPath: deployBase + "/",
    // which files its code imports (see serverAssets)
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"', ...names, "process.env.FK_BUILD": '"1"' },
    env: "PUBLIC_*",
    plugins: [fk({ ssr: true, root: appRoot(server), base: deployBase })],
  });
  if (!built.success) {
    for (const log of built.logs) console.error(log);
    process.exit(1);
  }
  return built;
}

async function staticSite(server: string, out: string, names: Record<string, string>, clientDir: string, t0: number) {
  const root = join(routesRoot!, "routes");
  const routes = scanRoutes(root, () => {});
  const at = (f: string) => relative(process.cwd(), f);
  const problems: string[] = [];
  // an endpoint's GET is written as a file (prerenderEndpoints); WebSockets need a server
  for (const r of routes.filter((r) => r.kind === "endpoint" && r.socket))
    problems.push(`${at(r.file)}: WebSockets answer requests, and a static site has no server to run them`);
  for (const f of serverFiles().keys()) problems.push(`${f}: server functions run on a server, and a static site has none: call an API of your own, or deploy where Bun runs (fk build, then bun dist/server.js)`);
  const session = sessionFile(root);
  if (session !== null) problems.push(`${at(session)}: sessions are kept by a server, and a static site has none`);
  if (problems.length > 0) stop(`fk build --static: what needs a server:\n  ${problems.join("\n  ")}\nfk expected an app whose every page is known when it builds; build it for a server instead (fk build, then bun dist/server.js)`);
  if (appFile(root, "i18n") !== null)
    console.warn(`\x1b[33mfk\x1b[0m fk build --static: each locale's pages are files under its prefix; the root shows the default locale (a static host cannot send a reader to theirs: a link to alternate() can)`);
  // beside the generated server: fk/routes found from the app, one module for both
  const entry = scratch(join(dirname(server), "static.ts"));
  writeFileSync(
    entry,
    `// written by fk build --static (do not edit): every page and its data, as files
import { answer, routes } from "./server.ts";
import { prerenderEndpoints, prerenderPages } from "fk/internal/routes";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
const out = resolve(process.env.FK_SITE!);
const write = (path: string, body: string | Uint8Array) => {
  const to = join(out, path);
  // (a page's path from data: never a file out of the site's folder)
  if (!to.startsWith(out + sep)) throw new Error("fk build --static: fk expected a file under " + out + " and found " + to + ": not written");
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, body);
};
// a path's file, as a host finds it: it decodes the URL's path first (/posts/c%2B%2B is the file posts/c++.html)
const fileOf = (path: string) =>
  path
    .split("/")
    .filter((s) => s !== "")
    .map((s) => {
      const name = decodeURIComponent(s);
      if (name.includes("/") || name.includes("\\\\") || name === "." || name === "..")
        throw new Error("fk build --static: " + path + ": a parameter's value " + JSON.stringify(name) + " cannot be a file's name (a host reads a / in it as a folder): fk expected none in it; take it out of prerender()'s list, or use a [...rest] parameter");
      return name;
    })
    .join("/");
// what fk's own answer has; any other header is the app's, which a static host drops
const OWN = new Set(["content-type", "content-length", "vary", "cache-control", "etag", "set-cookie"]);
try {
  const pages = await prerenderPages(routes, answer, true);
  let data = 0;
  let redirects = 0;
  const headers = new Set<string>();
  for (const p of pages) {
    if (p.redirect !== undefined) redirects++;
    const file = fileOf(p.path);
    write(file === "" ? "index.html" : file + ".html", p.html);
    for (const [key, json] of p.data) {
      write((file === "" ? "" : file + "/") + "__fk/" + key.slice(0, key.indexOf(" ")) + ".json", json);
      data++;
    }
    for (const [h] of p.headers) if (!OWN.has(h) && !h.startsWith("x-fk-")) headers.add(h);
  }
  // each endpoint's GET a file at its path (a sitemap's pages() knows the pages by now)
  const files = await prerenderEndpoints(routes, answer);
  for (const f of files) write(fileOf(f.path), f.body);
  // any other path: the error page (a 404), as GitHub Pages and Netlify send it
  const missing = await answer(new Request("http://localhost/__fk/not-found", { headers: { host: "localhost", accept: "text/html" } }));
  write("404.html", await missing.text());
  console.log(JSON.stringify({ pages: pages.length - redirects, redirects, data, files: files.map((f) => fileOf(f.path)), headers: [...headers] }));
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
`,
  );
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-site-")));
  try {
    // (emptied by setAside: its own folder stays, a link or a mounted volume)
    mkdirSync(out, { recursive: true });
    const built = await buildToRun(entry, temp, "static", names, server);
    // (a load's images: with the client's files, copied into the site below)
    sendAssets(serverAssets(built, temp, clientDir), temp, clientDir);
    const run = Bun.spawnSync([process.execPath, join(temp, "static.js")], {
      env: { ...process.env, NODE_ENV: "production", FK_SITE: resolve(out), FK_STATIC: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (run.exitCode !== 0) stop(`fk build --static: the site could not be written: ${run.stderr.toString().trim()}`);
    const made = JSON.parse(run.stdout.toString().trim().split("\n").pop()!) as { pages: number; redirects: number; data: number; files: string[]; headers: string[] };
    if (made.headers.length > 0)
      console.warn(`\x1b[33mfk\x1b[0m fk build --static: the pages' answers have headers of the app's (${made.headers.join(", ")}): a static host sends none of them (Netlify and Cloudflare Pages take a _headers file; GitHub Pages, none)`);
    // the client's files and public/'s, as they are: the host compresses them
    for (const e of readdirSync(clientDir, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || /\.(br|gz|map)$/.test(e.name)) continue;
      const from = join(e.parentPath, e.name);
      const to = join(out, relative(clientDir, from));
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to);
    }
    // GitHub Pages' Jekyll leaves out folders that begin with _ (__fk/): off; it lists what fk wrote
    markBuilt(out);
    console.log(`  ${at(out)}/  ${made.pages} page${made.pages === 1 ? "" : "s"}, ${made.data} data file${made.data === 1 ? "" : "s"}${made.redirects > 0 ? `, ${made.redirects} redirect${made.redirects === 1 ? "" : "s"}` : ""}${made.files.length > 0 ? `, ${made.files.join(", ")}` : ""}, 404.html`);
    console.log(`\x1b[36mfk\x1b[0m build --static in ${(performance.now() - t0).toFixed(0)}ms: ${at(out)}/ for any static host${deployBase === "" ? "" : `, served under ${deployBase}/`}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
    rmSync(entry, { force: true });
  }
}

/**
 * The static pages (prerender() in a route file): the app built as for its
 * server, run once, each page rendered as a request and written into `out`
 * with its loads' data. Gives how many; a failure (a guard, a page that does
 * not answer 200, a list that does not fit the route) stops the build.
 */
async function prerenderBuild(server: string, out: string, names: Record<string, string>, compressed = true): Promise<Record<string, string[]>> {
  if (!scanRoutes(join(routesRoot!, "routes"), () => {}).some((r) => r.paths)) return {};
  // beside the generated server: fk/routes found from the app, one module for both
  const entry = scratch(join(dirname(server), "prerender.ts"));
  writeFileSync(
    entry,
    `// written by fk build (do not edit): the static pages, rendered once
import { answer, routes } from "./server.ts";
import { pathKey, prerenderEndpoints, prerenderPages } from "fk/internal/routes";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const out = process.env.FK_STATIC!;
try {
  const pages = await prerenderPages(routes, answer);
  mkdirSync(out, { recursive: true });
  const m: { pages: Record<string, string>; data: Record<string, string>; files: Record<string, [string, Record<string, string>]> } = { pages: {}, data: {}, files: {} };
  // each route's pages, for the build's summary
  const byRoute: Record<string, string[]> = {};
  let n = 0;
  for (const p of pages) {
    // (by the path's one form: the browser's /tags/c++ is href()'s /tags/c%2B%2B)
    const page = (m.pages[pathKey(p.path)] = n++ + ".html");
    writeFileSync(join(out, page), p.html);
    (byRoute[p.route] ??= []).push(page);
    // a layout's data is the same for the pages under its folder: once
    for (const [k, json] of p.data) {
      const key = k.slice(0, k.indexOf(" ") + 1) + pathKey(k.slice(k.indexOf(" ") + 1));
      if (m.data[key] === undefined) writeFileSync(join(out, (m.data[key] = n++ + ".json")), json);
    }
  }
  // the endpoints written once (paths = prerender()), after the pages: a sitemap's pages() knows them
  for (const f of await prerenderEndpoints(routes, answer, false)) {
    const file = n++ + ".res";
    writeFileSync(join(out, file), f.body);
    m.files[pathKey(f.path)] = [file, Object.fromEntries(f.headers)];
    (byRoute[f.route] ??= []).push(file);
  }
  writeFileSync(join(out, "manifest.json"), JSON.stringify(m));
  console.log(JSON.stringify(byRoute));
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
`,
  );
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-prerender-")));
  try {
    await buildToRun(entry, temp, "prerender", names, server);
    // its own process: the app's modules (a database, timers) end with it
    const run = Bun.spawnSync([process.execPath, join(temp, "prerender.js")], {
      env: { ...process.env, NODE_ENV: "production", FK_STATIC: resolve(out) },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (run.exitCode !== 0) {
      console.error(`\x1b[31mfk\x1b[0m a static page could not be written: ${run.stderr.toString().trim()}`);
      process.exit(1);
    }
    // compressed (a page of 19 kB: 0.8 kB in brotli), unless the platform does it
    if (compressed) await compressPages(out);
    return JSON.parse(run.stdout.toString().trim().split("\n").pop()!);
  } finally {
    rmSync(temp, { recursive: true, force: true });
    rmSync(entry, { force: true });
  }
}

/** fk's module for Workers (src/platform/cloudflare.ts), imported by the Worker's entry. */
const CLOUDFLARE_PLATFORM = resolve(import.meta.dir, "../src/platform/cloudflare.ts");
/** The Workers runtime fk is tested with: the build writes it, so a deploy behaves as the tests did. */
const COMPATIBILITY_DATE = "2026-11-01";
/** What a Worker may weigh compressed: 3 MB on Workers' free plan, 10 MB on the paid one. */
const WORKER_FREE = 3 * 1024 * 1024;
const WORKER_PAID = 10 * 1024 * 1024;
/** The keys of wrangler.json fk writes, and the bindings it names: an app's own would be overwritten. */
const FK_KEYS = ["main", "assets", "compatibility_date", "compatibility_flags"];
const FK_BINDINGS = ["ASSETS", "FK_ROOMS", "FK_SESSIONS"];

/** JSON with comments and trailing commas (wrangler.jsonc), read as JSON. */
function jsonc(text: string): unknown {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      // a string as it is (an escaped quote in it too)
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") while (i < text.length && text[i] !== "\n") i++;
    else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i === -1) break;
      i++;
    } else {
      // (a trailing comma: the last thing before this bracket, never a string's text)
      if (c === "}" || c === "]") out = out.replace(/,\s*$/, "");
      out += c;
    }
  }
  return JSON.parse(out);
}

/**
 * fk build --target cloudflare: the app as a Cloudflare Worker, in dist/.
 * worker.js (the handler, the static pages' manifest, the Durable Objects of
 * sockets and sessions), assets/ (the client's files and public/, served by
 * Cloudflare, the static pages under /_fk/static/ fetched by the Worker
 * after their middleware), wrangler.json (fk's settings, the app's
 * wrangler.jsonc merged in: its bindings, routes, vars).
 */
async function workerBuild(server: string, outdir: string, clientDir: string, names: Record<string, string>, t0: number) {
  const root = appRoot(server);
  const at = (p: string) => relative(process.cwd(), p) || ".";
  // sessions in a file: a Worker has no disk
  const sessionPath = sessionFile(join(routesRoot!, "routes"));
  if (sessionPath !== null && /\bsqliteStore\s*\(/.test(readFileSync(sessionPath, "utf8")))
    stop(
      `${at(sessionPath)}: sqliteStore() keeps sessions in a SQLite file, and a Worker has no disk. fk expected, for --target cloudflare, objectStore() (a Durable Object per session, consistent), d1Store("DB") or kvStore("SESSIONS") from fk/routes`,
    );
  // the app's wrangler.jsonc: its bindings, routes and vars, merged into fk's
  const own = ["wrangler.jsonc", "wrangler.json"].map((f) => join(root, f)).find((f) => existsSync(f));
  if (own === undefined && existsSync(join(root, "wrangler.toml")))
    stop(`${at(join(root, "wrangler.toml"))}: fk reads the app's Workers settings from wrangler.jsonc (or wrangler.json), and found wrangler.toml: write it as wrangler.jsonc`);
  let app: Record<string, any> = {};
  if (own !== undefined)
    try {
      app = jsonc(readFileSync(own, "utf8")) as Record<string, any>;
    } catch (e) {
      stop(`${at(own)}: fk expected JSON (comments allowed), and could not read it: ${(e as Error).message}`);
    }
  const taken = FK_KEYS.filter((k) => k in app);
  if (taken.length > 0)
    stop(
      `${at(own!)}: ${taken.join(", ")} ${taken.length === 1 ? "is" : "are"} fk's: fk build --target cloudflare writes ${taken.length === 1 ? "it" : "them"} (the Worker, its assets, the runtime it is tested with). Take ${taken.length === 1 ? "it" : "them"} out; the rest (bindings, routes, vars) is merged in`,
    );
  const bindings = [...(app.durable_objects?.bindings ?? []), ...(app.kv_namespaces ?? []), ...(app.d1_databases ?? []), ...(app.r2_buckets ?? [])].map((b: any) => b.name ?? b.binding);
  const clash = FK_BINDINGS.filter((b) => bindings.includes(b) || (app.vars && b in app.vars));
  if (clash.length > 0) stop(`${at(own!)}: ${clash.join(", ")}: fk's bindings (the assets, the rooms of sockets, the sessions of objectStore()): fk expected the app's under other names`);
  let name: unknown = app.name;
  // (the nearest package.json: the app's, or its repository's)
  let pkg: string | undefined;
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) {
      pkg = join(dir, "package.json");
      break;
    }
    if (dirname(dir) === dir) break;
  }
  if (name === undefined && pkg !== undefined)
    try {
      name = JSON.parse(readFileSync(pkg, "utf8")).name;
    } catch {}
  if (typeof name !== "string" || name === "")
    stop(`the Worker needs a name: fk expected "name" in ${pkg !== undefined ? at(pkg) : "package.json"} (or in wrangler.jsonc), and found none${pkg === undefined ? " (no package.json)" : ""}`);
  // a Worker's name: lowercase letters, digits and dashes (a scope's @ and / dropped)
  const worker = name.replace(/^@[^/]+\//, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);

  // the static pages, in the assets (Cloudflare serves them only to the Worker: run_worker_first)
  const staticDir = join(clientDir, "_fk", "static");
  const statics = await prerenderBuild(server, staticDir, names, false);
  const manifest = resolve(staticDir, "manifest.json");
  const hasStatics = existsSync(manifest);
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-worker-")));
  // each static file's ETag, made here from its bytes (Cloudflare's binding gives none): a 304 with no fetch.
  // Weak, as Bun's server sends them. (On workers.dev, Cloudflare drops a Worker's ETag from an HTML answer: a
  // static page is then sent again, ~4 kB in brotli; an endpoint's file keeps its tag)
  if (hasStatics)
    writeFileSync(
      join(temp, "tags.json"),
      JSON.stringify(Object.fromEntries(readdirSync(staticDir).filter((f) => f !== "manifest.json").map((f) => [f, `W/"${Bun.hash(readFileSync(join(staticDir, f))).toString(36)}"`]))),
    );
  const main = join(temp, "worker.ts");
  writeFileSync(
    main,
    [...serverFiles().values()].map((f, i) => `export * as __fn${i} from ${JSON.stringify(f)};\n`).join("") +
      `import handler, * as app from ${JSON.stringify(resolve(server))};
import { worker, rooms, FkSession } from ${JSON.stringify(CLOUDFLARE_PLATFORM)};
${hasStatics ? `import manifest from ${JSON.stringify(manifest)} with { type: "json" };\nimport tags from "./tags.json" with { type: "json" };\n` : ""}export default worker({ handler, app${hasStatics ? `, statics: { manifest, tags, at: ${JSON.stringify(deployBase + "/_fk/static/")} }` : ""} });
// the Durable Objects: a socket's room (one per path), a session of objectStore()
export const FkRoom = rooms(app.routes);
export { FkSession };
`,
  );
  // (a module Bun's bundler refuses for a browser-like target, bun:sqlite, throws: read as a failed build)
  const failed = (e: unknown) => ({ success: false as const, logs: ((e as AggregateError).errors ?? [e]) as BuildMessage[], outputs: [], metafile: undefined });
  const result = await Bun.build({
    entrypoints: [main],
    outdir,
    // workerd: web APIs, node:* with nodejs_compat, cloudflare:* its own
    target: "browser",
    conditions: ["workerd", "worker", "browser"],
    format: "esm",
    minify: true,
    sourcemap: "linked",
    // (an imported file's URL as the browser's bundle has it, under /_fk/: see clientBuild)
    naming: { entry: "worker.[ext]", asset: ASSET_NAME },
    publicPath: deployBase + "/",
    external: ["node:*", "cloudflare:*"],
    metafile: true,
    // (Bun's global renamed where code reads it, not in a string: what is left of it found below; `typeof Bun` checks pass)
    define: { "process.env.NODE_ENV": '"production"', ...names, Bun: "__FK_BUN__" },
    env: "PUBLIC_*",
    plugins: [fk({ ssr: true, root, base: deployBase })],
  }).catch(failed);
  rmSync(temp, { recursive: true, force: true });
  // a load's images, to the assets; a Worker has no disk to read its own copies from
  if (result.success) sendAssets(serverAssets(result, outdir, clientDir), outdir, clientDir);
  rmSync(join(outdir, "_fk"), { recursive: true, force: true });
  if (!result.success) {
    // a module of Bun's (bun:sqlite): named with the file that imports it
    const bun = result.logs.filter((l) => /\bbun:[a-z]+|Bun builtin/.test(l.message));
    if (bun.length > 0)
      stop(
        bun.map((l) => `${l.position?.file ? at(l.position.file) + ": " : ""}${l.message}`).join("\n") +
          `\na Worker does not run Bun: fk expected no bun:* module in the code the server runs (bun:sqlite → D1, Bun.file → R2 or the assets)`,
      );
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  // the server's copies of what its modules import (the CSS and its map, images): the pages ask for the client's, in
  // assets/, and a Worker has no disk to read them from
  for (const n of ["worker.css", "worker.css.map", "_fk"]) rmSync(join(outdir, n), { recursive: true, force: true });
  const file = join(outdir, "worker.js");
  const code = readFileSync(file, "utf8");
  // Bun's own API in the app's code: undefined on Workers
  const used = [...new Set((code.match(/\b__FK_BUN__\.[A-Za-z]+/g) ?? []).map((u) => "Bun" + u.slice(10)))];
  if (used.length > 0) {
    const files: string[] = [];
    const look = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist") continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) look(p);
        else if (/\.[jt]sx?$/.test(e.name) && used.some((u) => readFileSync(p, "utf8").includes(u))) files.push(at(p));
      }
    };
    look(root);
    stop(`the server's code uses ${used.join(", ")}${files.length > 0 ? ` (${files.join(", ")})` : ""}, and a Worker does not run Bun: fk expected web APIs there (fetch, crypto, Response), or Cloudflare's (R2, D1, KV)`);
  }
  if (hasStatics) rmSync(manifest);
  // what a Worker may weigh: its biggest modules named
  const size = Bun.gzipSync(code).length;
  if (size > WORKER_FREE) {
    const meta = result.metafile?.outputs[Object.keys(result.metafile.outputs).find((k) => k.endsWith("worker.js"))!]?.inputs ?? {};
    const big = Object.entries(meta)
      .sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput)
      .slice(0, 3)
      .map(([f, v]) => `${f} ${(v.bytesInOutput / 1024).toFixed(0)} kB`)
      .join(", ");
    const msg = `dist/worker.js is ${(size / 1024 / 1024).toFixed(1)} MB compressed: Workers take 3 MB on the free plan, 10 MB on the paid one (its biggest modules: ${big})`;
    if (size > WORKER_PAID) stop(msg);
    console.warn(`\x1b[33mfk\x1b[0m ${msg}`);
  }
  // the client's files named by their content (under /_fk/), kept by a browser for good; the rest Cloudflare revalidates (its ETags)
  const assetsDir = join(outdir, "assets");
  const headersFile = join(assetsDir, "_headers");
  const rule = `${deployBase}/_fk/*\n  Cache-Control: public, max-age=31536000, immutable\n`;
  writeFileSync(headersFile, existsSync(headersFile) ? readFileSync(headersFile, "utf8").replace(/\n*$/, "\n\n") + rule : rule);
  // a D1's migrations: where the app keeps them (this file is in dist/)
  const d1 = (app.d1_databases ?? []).map((d: any) => ({ ...d, migrations_dir: relative(outdir, join(root, d.migrations_dir ?? "migrations")) }));
  const config = {
    name: worker,
    main: "worker.js",
    compatibility_date: COMPATIBILITY_DATE,
    // node:crypto (sessions), node:async_hooks (locals(), cookies()), process.env from the bindings
    compatibility_flags: ["nodejs_compat"],
    upload_source_maps: true,
    ...app,
    ...(d1.length > 0 ? { d1_databases: d1 } : {}),
    // Cloudflare serves the files; the static pages only to the Worker, after their middleware
    assets: { directory: "assets", binding: "ASSETS", html_handling: "none", not_found_handling: "none", run_worker_first: [`${deployBase}/_fk/static/*`] },
    durable_objects: {
      bindings: [{ name: "FK_ROOMS", class_name: "FkRoom" }, { name: "FK_SESSIONS", class_name: "FkSession" }, ...(app.durable_objects?.bindings ?? [])],
    },
    // fk's classes first, every build the same (a migration once applied stays): the app's own after
    migrations: [{ tag: "fk-1", new_sqlite_classes: ["FkRoom", "FkSession"] }, ...(app.migrations ?? [])],
  };
  writeFileSync(join(outdir, "wrangler.json"), JSON.stringify(config, null, 2) + "\n");
  const count = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(dir, e.name)) : 1), 0);
  console.log(`  ${at(file).padEnd(40)} ${(code.length / 1024).toFixed(2)} kB  (gzip ${(size / 1024).toFixed(2)} kB)`);
  console.log(`  ${(at(assetsDir) + "/").padEnd(40)} ${count(assetsDir)} files`);
  for (const [key, files] of Object.entries(statics)) console.log(`  ${(at(staticDir) + " routes" + (key === "/" ? "/index" : key)).padEnd(40)} ${files.length} ${files[0]!.endsWith(".res") ? "file" : "page"}${files.length === 1 ? "" : "s"}`);
  console.log(`  ${at(join(outdir, "wrangler.json")).padEnd(40)} the Worker "${worker}"${own !== undefined ? `, with ${at(own)}` : ""}`);
  const config_ = at(join(outdir, "wrangler.json"));
  console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: deploy it with wrangler deploy -c ${config_} (run it here: wrangler dev -c ${config_}, on Node)`);
}

/** A file's path from here, to write in a command: `before` it (`./`), quoted if it has a space; as it is on another drive. */
function runnable(file: string, before = ""): string {
  const path = relative(process.cwd(), file);
  const at = isAbsolute(path) || path.startsWith("..") ? path : before + path;
  return /\s/.test(at) ? `"${at}"` : at;
}

/**
 * `fk build server.tsx`: dist/client/ (the client, minified, and public/)
 * and dist/server.js, a server of its own (the handler behind Bun.serve,
 * serving the client's files; PORT and HOST from the environment).
 */
async function buildSSR(server: string, client: string, outdir: string, site?: string) {
  const t0 = performance.now();
  // a static site (fk build --static): the app built aside, rendered into `site`
  if (site !== undefined) {
    checkOutdir(site, appRoot(server));
    setAside(site);
    outdir = scratch(mkdtempSync(join(tmpdir(), "fk-static-")));
  } else {
    checkOutdir(outdir, appRoot(server));
    setAside(outdir);
  }
  // the client's files: Bun's server sends dist/client; for Workers, Cloudflare serves dist/assets (under the deploy base)
  const clientDir = target === "cloudflare" ? join(outdir, "assets", deployBase) : join(outdir, "client");
  const built = await clientBuild(client, true, clientDir, appRoot(server));
  if (!built.success) {
    for (const log of built.logs) console.error(log);
    process.exit(1);
  }
  // its stylesheets' fonts as files, each family's fallback fitted (before the pages read their CSS)
  const fonts = builtFonts(built.outputs, clientDir, deployBase);
  // the CSS the pages get. With routes/: each page's head has its own and
  // its layouts' (each route file's chunk has its CSS: written in the page,
  // see routeHead); a navigation fetches the next page's file with its code
  // (each route file's CSS file kept, the entry's with all of it dropped:
  // no page gets the CSS of pages it is not). Without: the entry's, small
  // (INLINE_CSS) written in each page's head, larger linked. Every other
  // CSS file is used by none
  const entry = entryCSS(built, clientDir);
  const assets = clientAssets(built, clientDir);
  const byRoute = entry !== null ? assets.css : {};
  const routed = Object.keys(byRoute).length > 0;
  const files = new Set(routed ? Object.values(assets.cssFile) : []);
  // a font's faces for other scripts (unicode-range without Latin letters: a Chinese font's hundred slices) out of
  // the page's head, in a stylesheet at its body's end: they no longer hold the first paint back (a page of Chinese,
  // Edge, a slow 4G: 1,344 → 300 ms), the Latin face and the fallbacks still in the head (the line's height from the
  // start: no shift). `text` without them, and their stylesheet's URL (none: undefined)
  const lateFaces = (text: string): [string, string | undefined] => {
    const late = (text.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter((f) => rangeOf(f) !== undefined && !covers(rangeOf(f), 0x61));
    if (late.length === 0) return [text, undefined];
    const body = late.join("");
    const name = `late-${Bun.hash(body).toString(36).slice(0, 8)}.css`;
    mkdirSync(join(clientDir, "_fk", "font"), { recursive: true });
    writeFileSync(join(clientDir, "_fk", "font", name), body);
    hashed.push("/_fk/font/" + name);
    let critical = text;
    for (const f of late) critical = critical.replace(f, "");
    return [critical, "/_fk/font/" + name];
  };
  const full = entry === null || routed ? null : readFileSync(join(clientDir, entry), "utf8");
  // the hashed files the server sends as immutable (filled below, its late faces' first)
  const hashed: string[] = [];
  // without routes/: the client's CSS split the same way, its late faces linked at each page's end
  const [text, clientLate] = full === null ? [null, undefined] : lateFaces(full);
  const inline = text !== null && Bun.gzipSync(text).length <= INLINE_CSS ? text : null;
  let css = inline === null && !routed ? entry : null;
  // (what is left past INLINE_CSS, once its late faces are out: a file of its own, linked in the head)
  if (css !== null && clientLate !== undefined) {
    css = `/_fk/font/critical-${Bun.hash(text!).toString(36).slice(0, 8)}.css`;
    writeFileSync(join(clientDir, css.slice(1)), text!);
    hashed.push(css);
  }
  const outputs = built.outputs.filter((o) => {
    const u = "/" + relative(clientDir, o.path).replaceAll("\\", "/");
    if (o.kind !== "asset" || !o.path.endsWith(".css") || u === css || files.has(u)) return true;
    rmSync(o.path, { force: true });
    return false;
  });
  // the built files, each named by its content (the entry too): the server
  // sends them as immutable; public/'s, named by you, are revalidated
  hashed.push(...outputs.map((o) => "/" + relative(clientDir, o.path).replaceAll("\\", "/")), ...fonts);
  // each page's fonts, fetched with it: its routes' CSS's (or the app's, without routes/)
  const routeFonts = Object.fromEntries(Object.entries(byRoute).map(([id, text]) => [id, fontPreloads(text)]).filter(([, l]) => l !== ""));
  // a route file's CSS past INLINE_CSS (a font's hundreds of @font-face, a large Tailwind): linked to its file, kept by the
  // browser for every page, as an app without routes/ links its own; the smaller written in the page as before.
  // Its faces for other scripts at the body's end (lateFaces); a route file's own CSS file keeps every face, for a
  // navigation to its page
  const routeLate: Record<string, string> = {};
  for (const [id, text] of Object.entries(byRoute)) {
    const [critical, late] = lateFaces(text);
    if (late === undefined) continue;
    routeLate[id] = deployBase + late;
    byRoute[id] = critical;
  }
  // (what a page will have written in it: its relative URLs made absolute, read from its own address otherwise)
  for (const [id, text] of Object.entries(byRoute)) byRoute[id] = absoluteUrls(text, deployBase);
  const routeLinks: Record<string, string> = {};
  for (const [id, text] of Object.entries(byRoute))
    if (assets.cssFile[id] !== undefined && Bun.gzipSync(text).length > INLINE_CSS) {
      // (its own file, unless its faces for other scripts were taken out: then what is left, a file of its own)
      let file = assets.cssFile[id]!;
      if (routeLate[id] !== undefined) {
        file = `/_fk/font/critical-${Bun.hash(text).toString(36).slice(0, 8)}.css`;
        writeFileSync(join(clientDir, file.slice(1)), text);
        hashed.push(file);
      }
      routeLinks[id] = deployBase + file;
      delete byRoute[id];
    }
  const appFonts = routed ? "" : fontPreloads(inline ?? text ?? "");
  // the entry's script (a CSS file imported by the client is an entry too)
  const entryURL = hashed[outputs.findIndex((o) => o.kind === "entry-point" && o.path.endsWith(".js"))]!;
  // what the server's pages name: the client's script, and its CSS (none: the page links none)
  // (the URLs a page names: under the deploy base; the files' own names, for the server to find them, without)
  const at = (u: string) => deployBase + u;
  const atAll = <T extends string | string[]>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? v.map(at) : at(v as string)]));
  // an endpoint written once (paths = prerender()): its file sent by the server; none, and that code is not in it
  const scanned = routesRoot !== null ? scanRoutes(join(routesRoot, "routes"), () => {}) : [];
  const endpointFiles = scanned.some((r) => r.kind === "endpoint" && r.paths);
  // an app with a socket: Bun's side of them in its server (the others carry none)
  const socketApp = scanned.some((r) => r.socket);
  const names = {
    "process.env.FK_BASE": JSON.stringify(deployBase),
    "process.env.FK_ENDPOINT_FILES": endpointFiles ? '"1"' : '"0"',
    // no routes/i18n.ts: the code for locales is not in the server (sitemap()'s alternates)
    "process.env.FK_LOCALES": routesRoot !== null && appFile(join(routesRoot, "routes"), "i18n") !== null ? '"1"' : '"0"',
    // the server's (the builds that render it set "1"): an error a developer reads in full in fk dev and in a build, short in a server
    "process.env.FK_BUILD": '"0"',
    "process.env.FK_CLIENT": JSON.stringify(at(entryURL)),
    "process.env.FK_CLIENT_CSS": JSON.stringify(css === null ? "" : at(css)),
    "process.env.FK_ROUTE_CSS": JSON.stringify(JSON.stringify(byRoute)),
    "process.env.FK_ROUTE_CSS_FILE": JSON.stringify(JSON.stringify(routed ? atAll(assets.cssFile) : {})),
    // the scripts each page fetches side by side: the entry's, and its routes' (routeHead)
    "process.env.FK_CLIENT_PRELOAD": JSON.stringify(appFonts + assets.entry.map((u) => `<link rel="preload" as="script" crossorigin href="${at(u)}">`).join("")),
    // each route's faces for other scripts, a stylesheet at the body's end, by its id; none: "" (no code for them)
    "process.env.FK_ROUTE_LATE": JSON.stringify(Object.keys(routeLate).length > 0 ? JSON.stringify(routeLate) : ""),
    // without routes/: the client's faces for other scripts, a stylesheet at each page's end; none: ""
    "process.env.FK_CLIENT_LATE": JSON.stringify(clientLate === undefined ? "" : at(clientLate)),
    // each route's stylesheet linked, by its id (its CSS past INLINE_CSS); none: "" (and routeHead has no code for them)
    "process.env.FK_ROUTE_CSS_LINK": JSON.stringify(Object.keys(routeLinks).length > 0 ? JSON.stringify(routeLinks) : ""),
    // each route's fonts' preloads, by its id; none: "" (and routeHead has no code for them)
    "process.env.FK_ROUTE_FONTS": JSON.stringify(Object.keys(routeFonts).length > 0 ? JSON.stringify(routeFonts) : ""),
    "process.env.FK_ROUTE_JS": JSON.stringify(JSON.stringify(atAll(assets.js))),
    // each locale's messages' scripts: a page fetches its own with the entry, not after it
    "process.env.FK_LOCALE_JS": JSON.stringify(JSON.stringify(atAll(assets.locales))),
    // (a "</style" in it would end the element: escaped, as CSS reads it the same)
    "process.env.FK_CLIENT_STYLE": JSON.stringify(inline === null ? "" : absoluteUrls(inline, deployBase).replace(/<\/style/gi, "<\\/style")),
  };
  const pub = join(appRoot(server), "public");
  if (existsSync(pub))
    try {
      // a link's file or folder copied in its place: a link would name this machine's path (another one,
      // a Docker image, has none there), and the server would send a linked folder's files and not a linked file
      cpSync(pub, clientDir, { recursive: true, dereference: true, filter: (from) => !hidden(relative(pub, from)) });
    } catch (e) {
      const at = (e as { path?: string }).path;
      if ((e as { code?: string }).code !== "ENOENT" || at === undefined || !lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw e;
      stop(`public/${relative(pub, at).replaceAll("\\", "/")}: a link to ${readlinkSync(at)}, and fk found nothing there (the build copies what a link names): point it at a file or a folder, or remove it`);
    }
  if (site !== undefined) {
    try {
      await staticSite(server, site, names, clientDir, t0);
    } finally {
      rmSync(outdir, { recursive: true, force: true });
    }
    return;
  }
  // a Worker: Cloudflare compresses what it serves
  if (target === "cloudflare") return workerBuild(server, outdir, clientDir, names, t0);
  // compressed while the server builds (it finds the copies when it starts)
  const compressing = compress(clientDir);
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-build-")));
  const main = join(temp, "server.ts");
  const bundle = () => {
    writeFileSync(
      main,
      // the modules with server functions the client calls: each registers them
      // (exported: a bundle keeps them where a package says it has no side effects)
      [...serverFiles().values()].map((f, i) => `export * as __fn${i} from ${JSON.stringify(f)};\n`).join("") +
        `import handler, * as app from ${JSON.stringify(resolve(server))};
import { serve${socketApp ? ", sockets" : ""} } from ${JSON.stringify(BUN_PLATFORM)};
serve({ handler, app, root: import.meta.dir, hashed: ${JSON.stringify(hashed)}${socketApp ? ", sockets" : ""} });
`,
    );
    return Bun.build({
      entrypoints: [main],
      outdir,
      target: "bun",
      minify: true,
      sourcemap: "linked",
      naming: { entry: "server.[ext]", asset: ASSET_NAME },
      publicPath: deployBase + "/",
      // which files its code imports (see serverAssets)
      metafile: true,
      define: { "process.env.NODE_ENV": '"production"', ...names },
      // the PUBLIC_ variables as the browser's bundle has them (written in at the
      // build), so a page and its hydration agree; the others read when it runs
      env: "PUBLIC_*",
      plugins: [fk({ ssr: true, root: appRoot(server), base: deployBase })],
    });
  };
  let result = await bundle();
  // a load's images, sent with the client's files: with one, the server is built again, naming it among the immutable
  const sent = result.success ? serverAssets(result, outdir, clientDir) : [];
  if (sent.length > 0) {
    hashed.push(...sent.map((n) => "/" + n));
    result = await bundle();
  }
  rmSync(temp, { recursive: true, force: true });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  // the server's copies of what its modules import (the CSS and its map, images): the pages ask for the client's
  // (a file the client does not have, imported by the server's code alone, stays: that code may read it)
  const serverOut = result.outputs.filter((o) => {
    if (!/\.css(\.map)?$/.test(o.path) && !(o.kind === "asset" && existsSync(join(clientDir, relative(outdir, o.path))))) return true;
    rmSync(o.path, { force: true });
    return false;
  });
  await compress(clientDir, sendAssets(sent, outdir, clientDir));
  const statics = routesRoot !== null ? await prerenderBuild(server, join(outdir, "static"), names) : {};
  const gzipped = await compressing;
  for (const out of [...outputs, ...serverOut]) {
    if (out.kind === "sourcemap") continue;
    const gz = gzipped.get(resolve(out.path)) ?? Bun.gzipSync(await out.arrayBuffer()).length;
    console.log(`  ${relative(process.cwd(), out.path).padEnd(40)} ${(out.size / 1024).toFixed(2)} kB  (gzip ${(gz / 1024).toFixed(2)} kB)`);
  }
  // each route's static pages: how many, and their size (each, on average) as written and in brotli
  for (const [key, files] of Object.entries(statics)) {
    const at = (f: string) => join(outdir, "static", f);
    const raw = files.reduce((sum, f) => sum + statSync(at(f)).size, 0) / files.length;
    const br = files.reduce((sum, f) => sum + statSync(existsSync(at(f) + ".br") ? at(f) + ".br" : at(f)).size, 0) / files.length;
    const label = `${relative(process.cwd(), join(outdir, "static"))} routes${key === "/" ? "/index" : key}`;
    console.log(`  ${label.padEnd(40)} ${(raw / 1024).toFixed(2)} kB  (br ${(br / 1024).toFixed(2)} kB)  ${files.length} ${files[0]!.endsWith(".res") ? "file" : "page"}${files.length === 1 ? "" : "s"}${files.length > 1 ? ", each" : ""}`);
  }
  if (compileBuild) {
    // the server compiled ahead of time with Bun's runtime, the client's files and the static pages
    // in it (read beside the server as before: its folder is inside the executable); its .env read
    // where it runs, as bun dist/server.js reads it
    const assets = ["client", "static"].map((d) => join(outdir, d)).filter((d) => existsSync(d));
    const made = await Bun.build({ entrypoints: [join(outdir, "server.js")], compile: { aot: true, outfile: join(outdir, "server"), assets, autoloadDotenv: true }, throw: false });
    if (!made.success) {
      for (const log of made.logs) console.error(log);
      process.exit(1);
    }
    // (as Bun named it: server.exe on Windows)
    const exe = made.outputs[0]!.path;
    console.log(`  ${relative(process.cwd(), exe).padEnd(40)} ${(statSync(exe).size / 1024 / 1024).toFixed(1)} MB  (the server, its client and Bun's runtime)`);
    console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: run it with ${runnable(exe, "./")} (the one file to deploy)`);
    return;
  }
  console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: run it with bun ${runnable(join(outdir, "server.js"))}`);
}

const ssr = routesRoot !== null || /\.[jt]sx?$/.test(entry);

/** The app's own modules under `dir` (not node_modules, a dot folder, dist/ or public/), to read for other frameworks' habits. */
function appModules(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist" || e.name === "public") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) appModules(p, out);
    else if (/\.[cm]?[jt]sx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

/**
 * fk check: the app built as fk build builds it, no build written (the
 * routes' types are, as fk dev writes them): the compiler's errors and
 * warnings, the routes', the server functions', an import that is not
 * there; and its modules read for other frameworks' habits. The list
 * printed (--json: as JSON), exit 1 on an error.
 */
async function check(): Promise<never> {
  const root = routesRoot ?? dirname(resolve(entry));
  const problems: Problem[] = [];
  const t0 = performance.now();
  checking = true;
  // fk's warnings (a route, a locale, Tailwind), written as "fk <message>": collected
  const consoleWarn = console.warn;
  console.warn = (...a: unknown[]) => {
    const text = formatArgs(...a).replace(/\x1b\[[0-9;]*m/g, "").replace(/^fk /, "");
    problems.push(fromBuild({ message: text, level: "warning" }, root));
  };
  const warn = (file: string, message: string) => problems.push(fromBuild({ message: `${file}: ${message}`, level: "warning" }, root));
  /** A build's messages, a failed one's thrown or returned (Bun's `throw` option either way). */
  const build = async (run: () => Promise<Bun.BuildOutput>) => {
    try {
      const r = await run();
      for (const log of r.logs) if (log.level === "error" || log.level === "warning") problems.push(fromBuild(log as never, root));
    } catch (e) {
      const logs = e instanceof AggregateError ? e.errors : [e];
      for (const log of logs) problems.push(fromBuild(log instanceof Error || typeof log === "object" ? (log as never) : { message: String(log) }, root));
    }
  };
  try {
    let server: string | undefined;
    let client: string | undefined;
    if (routesRoot !== null) {
      try {
        ({ server, client } = generate(routesRoot, true));
      } catch (e) {
        if (!(e instanceof Stopped || (e instanceof Error && e.message.startsWith("routes/")))) throw e;
        problems.push(fromBuild({ message: e.message }, root));
      }
    } else if (ssr) {
      server = entry;
      client = clientOf(entry);
    }
    if (client !== undefined) await build(() => clientBuild(client, true, undefined, root, warn, false));
    if (server !== undefined)
      await build(() =>
        Bun.build({ entrypoints: [server], target: "bun", define: { "process.env.NODE_ENV": '"production"' }, env: "PUBLIC_*", plugins: [fk({ ssr: true, root, base: deployBase, warn })] }),
      );
    if (!ssr)
      await build(async () =>
        Bun.build({ entrypoints: [entry], target: "browser", splitting: true, define: { "process.env.NODE_ENV": '"production"', "process.env.FK_BROWSER": '"1"' }, env: "PUBLIC_*", plugins: [fk({ warn }), ...(await appPlugins(root, true))] }),
      );
  } catch (e) {
    if (!(e instanceof Stopped)) throw e;
    problems.push(fromBuild({ message: e.message }, root));
  } finally {
    console.warn = consoleWarn;
    checking = false;
  }
  // the habits first: one is the cause of the build's error at its line (useState imported from fk)
  const found: Problem[] = [];
  for (const file of appModules(root)) found.push(...habits(readFileSync(file, "utf8"), relative(root, file).replaceAll("\\", "/")));
  const list = sorted([...found, ...problems]);
  const errors = list.filter((p) => p.level === "error").length;
  if (flags.has("--json")) console.log(JSON.stringify({ ok: errors === 0, errors, warnings: list.length - errors, problems: list }, null, 2));
  else console.log(formatProblems(list, process.stdout.isTTY === true) + (list.length === 0 ? ` (${(performance.now() - t0).toFixed(0)}ms)` : ""));
  process.exit(errors > 0 ? 1 : 0);
}

switch (command) {
  case "check":
    await check();
    break;
  case "dev": {
    if (routesRoot !== null) {
      // the child writes the server and the client from routes/ (anew on each restart)
      const gen = join(routesRoot, ".fk");
      const files = { server: join(gen, "server.ts"), client: join(gen, "client.ts") };
      if (process.env.FK_SSR_CHILD) {
        // (a route's name fk cannot read: said, and the next rename in routes/ starts this again)
        routesOrStop(() => generate(routesRoot));
        // a save: the routes written again (a load or a middleware added changes them)
        await serveSSR(files.server, files.client, () => generate(routesRoot));
      } else await devSSR(files.server, files.client);
      break;
    }
    if (ssr) {
      const client = clientOf(entry);
      if (process.env.FK_SSR_CHILD) await serveSSR(entry, client);
      else await devSSR(entry, client);
      break;
    }
    // The dev server only loads bundler plugins from bunfig.toml, so the CLI
    // re-runs itself with a config that enables the fk compiler.
    if (!process.env.FK_DEV_SERVER) {
      // the entry's folder's bunfig.toml, as fk build reads it (fk dev sub/index.html: sub's)
      const dir = dirname(resolve(entry));
      const own = join(dir, "bunfig.toml");
      let config = own;
      // a config of our own lives in a temporary folder, removed on exit
      let temp: string | null = null;
      if (!existsSync(own) || dir !== process.cwd()) {
        // (the app's own plugins in it by their paths, from its folder: Bun reads this one from elsewhere)
        const plugins = existsSync(own) ? appPluginPaths(dir) : [];
        if (existsSync(own)) checkTailwind(dir, plugins, false);
        temp = mkdtempSync(join(tmpdir(), "fk-dev-"));
        config = join(temp, "bunfig.toml");
        writeFileSync(config, `[serve.static]\nplugins = [${[PLUGIN, ...plugins].map((p) => JSON.stringify(p)).join(", ")}]\nenv = "PUBLIC_*"\n`);
      } else {
        // the app's bunfig.toml: fk's plugin among its own (Tailwind's alone would leave JSX uncompiled)
        const listed = (Bun.TOML.parse(await Bun.file(own).text()) as { serve?: { static?: { plugins?: unknown } } }).serve?.static?.plugins;
        if (!Array.isArray(listed) || !listed.some((p) => typeof p === "string" && /^fk\/(dev-)?plugin$/.test(p)))
          console.warn(
            `\x1b[33mfk\x1b[0m bunfig.toml: fk expected "fk/plugin" in [serve.static] plugins and found ${Array.isArray(listed) ? JSON.stringify(listed) : "none"}: JSX is not compiled in dev without it. Add it before the others: plugins = ${JSON.stringify(["fk/plugin", ...(Array.isArray(listed) ? listed : [])])} (and env = "PUBLIC_*")`,
          );
        checkTailwind(process.cwd(), appPluginPaths(process.cwd()), false);
      }
      const child = Bun.spawn([process.execPath, `--config=${config}`, import.meta.path, ...Bun.argv.slice(2)], {
        env: { ...process.env, FK_DEV_SERVER: "1" },
        stdio: ["inherit", "inherit", "inherit"],
      });
      // the server runs in the child: pass on every signal that stops this
      // process, or the child is left running with the port taken
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
      const code = await child.exited;
      if (temp !== null) rmSync(temp, { recursive: true, force: true });
      process.exit(code === NO_SERVER ? 1 : code);
    }
    const html = (await import(resolve(entry))).default;
    const port = Number(flag("port", "3000"));
    // only this machine unless asked: Bun.serve listens on every interface by default
    const hostname = flags.has("--host") ? "0.0.0.0" : "localhost";
    const server = (() => {
      try {
        return Bun.serve({ port, hostname, routes: { "/*": html }, development: { hmr: true, console: true } });
      } catch (e) {
        return cannotListen(e, port, hostname);
      }
    })();
    console.log(`\x1b[36mfk\x1b[0m dev → ${server.url}${flags.has("--host") ? " (reachable from the network)" : ""}`);
    break;
  }
  case "build": {
    const outdir = flag("outdir", "dist");
    if (routesRoot !== null) {
      const files = routesOrStop(() => generate(routesRoot, true));
      await buildSSR(files.server, files.client, outdir, staticBuild ? outdir : undefined);
      break;
    }
    if (ssr) {
      await buildSSR(entry, clientOf(entry), outdir);
      break;
    }
    const t0 = performance.now();
    // the same folder rules as with a server: never the app's, emptied (the last build's chunks gone)
    checkOutdir(outdir, dirname(resolve(entry)));
    setAside(outdir);
    const result = await Bun.build({
      entrypoints: [entry],
      outdir,
      target: "browser",
      minify: true,
      // a dynamic import() (lazy components) becomes its own chunk
      splitting: true,
      // none: a map beside the files would serve the build machine's paths and the code unminified (see clientBuild)
      sourcemap: "none",
      define: { "process.env.NODE_ENV": '"production"', "process.env.FK_BROWSER": '"1"' },
      env: "PUBLIC_*",
      plugins: [fk(), ...(await appPlugins(dirname(resolve(entry)), true))],
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      process.exit(1);
    }
    // the fonts its stylesheets carry, files beside it (any static host serves them)
    builtFonts(result.outputs, outdir, "");
    // what it wrote, for the next build to empty (and GitHub Pages runs no Jekyll)
    markBuilt(outdir);
    for (const out of result.outputs) {
      const size = out.size;
      const gz = Bun.gzipSync(await out.arrayBuffer()).length;
      console.log(`  ${relative(process.cwd(), out.path).padEnd(40)} ${(size / 1024).toFixed(2)} kB  (gzip ${(gz / 1024).toFixed(2)} kB)`);
    }
    console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms`);
    break;
  }
}

/** A .env file's variables, as Bun reads one: KEY=value, `export ` before it, # comments, quoted values (\n in double quotes), ${VAR} of those before or the environment. */
function envFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const expand = (v: string) => v.replace(/\$\{([\w.]+)\}|\$([A-Za-z_]\w*)/g, (_, a: string | undefined, b: string | undefined) => out[(a ?? b)!] ?? process.env[(a ?? b)!] ?? "");
  for (const m of text.matchAll(/^[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*=[ \t]*(?:"((?:\\.|[^"\\])*)"|'([^']*)'|`([^`]*)`|([^\r\n#]*))/gm)) {
    const [, k, dq, sq, bq, bare] = m;
    out[k!] = dq !== undefined ? expand(dq.replace(/\\n/g, "\n").replace(/\\(.)/g, "$1")) : sq ?? bq ?? expand(bare!.trim());
  }
  return out;
}

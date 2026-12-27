// The command line: the command, its options and the app they name, checked
// as this module loads (before any command's code runs).
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { messagesCommand } from "./messages";
import { CLI, fail, stop, USAGE } from "./report";

// Flags may come before or after the entry: `fk dev --port 4000` has none.
const VALUE_FLAGS = new Set(["--port", "--outdir", "--client", "--base", "--target"]);
const BOOLEAN_FLAGS = new Set(["--host", "--static", "--json", "--compile"]);
export const [command, ...args] = Bun.argv.slice(2);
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
export const flags = new Map<string, string | true>();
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
export const given = positional[0];
export const routesRoot =
  given !== undefined
    ? existsSync(join(given, "routes")) && statSync(given).isDirectory()
      ? resolve(given)
      : null
    : existsSync("routes") && !existsSync("index.html")
      ? resolve(".")
      : null;
export const entry = given ?? "index.html";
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
export const flag = (name: string, fallback: string) => {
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
      const again = Bun.spawn([process.execPath, ...process.execArgv, CLI, ...Bun.argv.slice(2)], { env: { ...process.env, ...Object.fromEntries(added) }, stdio: ["inherit", "inherit", "inherit"] });
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => again.kill(signal));
      process.exit(await again.exited);
    }
  }
}

// --static: a folder of files any static host serves, no server; --base /repo: the path the
// app is served under (a project's GitHub Pages site), every absolute URL it writes under it
export const staticBuild = flags.has("--static");
const givenBase = flags.get("--base");
if ((staticBuild || givenBase !== undefined) && command !== "build")
  fail(`${staticBuild ? "--static" : "--base"} is for fk build: fk expected fk build [folder] ${staticBuild ? "--static" : "--base /repo"}, and found fk ${command}`);
if ((staticBuild || givenBase !== undefined) && routesRoot === null)
  stop(`${staticBuild ? "--static" : "--base"} builds an app of routes/: fk expected a routes/ folder${given !== undefined ? ` in ${given}` : " here"}, and found ${given ?? "index.html"}`);
// (not //host: another site's, a protocol-relative URL)
if (typeof givenBase === "string" && (!givenBase.startsWith("/") || givenBase.startsWith("//") || /[?#\\]|\/\.\.?(\/|$)/.test(givenBase)))
  stop(`--base ${givenBase}: fk expected a path from the site's root, as the app's URL starts (--base /repo, for https://user.github.io/repo/)`);
/** The deploy base: "/repo" (its trailing slash off); "" without one. */
export const deployBase = typeof givenBase === "string" ? givenBase.replace(/\/+$/, "") : "";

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
export const target = givenTarget === "cloudflare" ? "cloudflare" : undefined;

// --compile: Bun's server as one executable, the client's files in it (it starts ~3× faster)
export const compileBuild = flags.has("--compile");
if (compileBuild) {
  if (command !== "build") fail(`--compile is for fk build: fk expected fk build [folder] --compile, and found fk ${command}`);
  if (staticBuild || target !== undefined)
    fail(`--compile and ${staticBuild ? "--static" : "--target cloudflare"}: --compile builds Bun's server into one executable; ${staticBuild ? "--static writes a site with no server" : "--target cloudflare builds a Worker"}. fk expected one of them`);
  if (routesRoot === null && !/\.[jt]sx?$/.test(entry))
    stop(`--compile builds a server into one executable: fk expected a routes/ folder or a server's .tsx entry, and found ${entry}, a page with no server (fk build writes its files for any static host)`);
}

/** The server entry's client: --client, else client.tsx (or .ts, .jsx, .js) next to it. */
export function clientOf(server: string): string {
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

/** The app's folder: public/ is there (the routes' folder, or the server entry's). */
export const appRoot = (server: string) => routesRoot ?? dirname(resolve(server));

export const ssr = routesRoot !== null || /\.[jt]sx?$/.test(entry);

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

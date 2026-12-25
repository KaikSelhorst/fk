// The route files of a `routes/` folder (for the fk CLI, at build time):
// what fk/routes runs, as a manifest the CLI writes into a server and a
// client module.
//
//   layout.tsx       a layout (reserved name), not a page; a page at /layout is layout/index.tsx
//   middleware.ts    runs first for every request under its folder (reserved
//                    name, server only); a page at /middleware is middleware/index.tsx
//   error.tsx        what its folder shows when a route below fails (reserved
//                    name): a load's error(), an unknown path; a page at /error is error/index.tsx
//   index.tsx        the folder's own page
//   about.tsx        /about
//   [slug].tsx       a parameter;   [...rest].tsx   the rest of the path
//   _name.tsx, .x    not routes (helpers next to the pages)
//   api/likes.ts     an endpoint: no default export, and `GET`, `POST`… or
//                    `fetch` (a router's, mounted: every request under its path)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { mask } from "./server-fns";

/** A path as a message shows it: from `from`, with / on every platform (Windows' \\ too: fk check's --json and links the same everywhere). */
const shown = (from: string, to: string) => relative(from, to).split(sep).join("/");

export interface ScannedRoute {
  id: string;
  kind: "page" | "layout" | "endpoint" | "middleware" | "error";
  dir: string[];
  seg: string;
  load: boolean;
  /** whether it exports `paths` (prerender(): a static page, an endpoint written once) */
  paths: boolean;
  /** a page that is no sitemap's (pages()): its own JSX asks not to be indexed, or its load only redirects */
  noindex: boolean;
  /** whether it exports `socket` (an endpoint) */
  socket: boolean;
  /** its file, absolute */
  file: string;
}

const EXT = /\.(tsx|ts|jsx|js)$/;
/** whether a module exports `name` (a declaration, or in an export list under that name: `{ load }`, `{ getData as load }`, not `{ load as getData }`; or taken out of an object: `const { GET, POST } = handlers`) */
const exports = (name: string) =>
  new RegExp(`export\\s+(?:const|let|var|async\\s+function|function)\\s+(?:${name})\\b|export\\s*\\{(?:[^}]*,)?\\s*(?:[\\w$]+\\s+as\\s+)?(?:${name})\\s*[,}]|export\\s+(?:const|let|var)\\s*\\{(?:[^}]*,)?\\s*(?:[\\w$]+\\s*:\\s*)?(?:${name})\\s*[,}=]`);
const LOAD = exports("load");
const PATHS = exports("paths");
/** `export const <name> = prerender(` or `prerender<…>(`: the name it is exported as */
const PRERENDERED = /export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*prerender\s*[<(]/;
/** an endpoint's exports: the HTTP methods, a router's `fetch`, or a WebSocket's `socket` */
const HANDLERS = exports("GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|fetch|socket");
/** a socket's WebSocket handler (its server then takes connections, see generate) */
const SOCKETS = exports("socket");
/** a router's own WebSocket handler (Hono's from hono/bun): no longer taken */
const ROUTER_SOCKETS = exports("websocket");
/** `<meta name="robots" content="… noindex …">` in a page's JSX, its attributes in any order (see noindexed) */
const NOINDEX = /<meta\b(?=[^>]*\bname=["']robots["'])(?=[^>]*\bcontent=["'][^"']*\b(?:noindex|none)\b)[^>]*>/gi;
/** a load that only redirects: `load = (…) => redirect(`, `load(…) { return redirect(` (in the masked code: its strings blanked) */
const REDIRECTS =
  /export\s+(?:const\s+load\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+?)?=>\s*(?:\{\s*return\s+)?redirect\s*\(|(?:async\s+)?function\s+load\s*\([^)]*\)\s*(?::[^{]+)?\{\s*return\s+redirect\s*\()/;
/** whether a page's JSX holds that meta as code, not in a string or a comment (a docs page's example): masked as plain code, which keeps its tags */
const noindexed = (source: string) => {
  const matches = [...source.matchAll(NOINDEX)];
  if (matches.length === 0) return false;
  const code = mask(source, false);
  // as code, and always rendered: after a condition (`draft && <meta …>`, `a ? <meta …> : …`) it is not the page's
  // mark (listed, and a static build that renders it says so), never left out on a guess
  return matches.some((m) => code.startsWith("<meta", m.index) && !/(?:&&|\|\||\?\?|\?|:)[\s(]*$/.test(code.slice(Math.max(0, m.index! - 200), m.index)));
};
const DEFAULT = /export\s+default\b|export\s*\{[^}]*\bas\s+default\b[^}]*\}|export\s*\{(?:[^}]*,)?\s*default\s*[,}]/;

/** A parameter in a route's name: `[slug]` or `[...rest]`, a file's with an extension after it (`[slug].json`). */
const PARAM_NAME = /^\[(?:\.{3})?[A-Za-z_$][\w$]*\](?:\.[\w-]+)*$/;

/** A folder's or a file's name with a `[` or `]` that is not a parameter fk reads: an error that shows the ones it does. */
function checkName(root: string, path: string, segment: string, folder: boolean): void {
  if (!/[[\]]/.test(segment)) return;
  const ext = /\](\.[\w.-]+)$/.exec(segment)?.[1];
  if (PARAM_NAME.test(segment) && !(folder && ext !== undefined) && !(folder && segment.startsWith("[...")))
    return;
  throw new Error(
    `routes/${shown(root, path)}: fk reads a parameter in a route's name as the whole ${folder ? "folder" : "file"} name, and found "${segment}". ` +
      (folder
        ? segment.startsWith("[...")
          ? `A rest ([...name]) is the path's end: make it a file, ${segment}.tsx or .ts`
          : `A folder is [name], with no extension after it: put the extension on the file inside ([name].json.ts)`
        : `Write [name] or [...name] for the rest of the path, either with an extension after it: [slug].tsx, [...path].tsx, [slug].json.ts, [...path].md.ts`),
  );
}

/** The route files under `root`, in a stable order; `warn` gets names that look like a mistake. */
export function scanRoutes(root: string, warn: (message: string) => void = console.warn): ScannedRoute[] {
  const out: ScannedRoute[] = [];
  const walk = (dir: string, segs: string[]) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith("_") || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        checkName(root, path, name, true);
        walk(path, [...segs, name]);
        continue;
      }
      if (!EXT.test(name) || name.endsWith(".d.ts") || /\.(test|spec)\./.test(name)) continue;
      const base = name.replace(EXT, "");
      checkName(root, path, base, false);
      // routes/session.ts and routes/i18n.ts: how the app's sessions and languages work, not pages (see appFile)
      if (segs.length === 0 && (base === "session" || base === "i18n")) continue;
      for (const reserved of ["layout", "middleware", "error"])
        if (base !== reserved && new RegExp(`^${reserved}s?$`, "i").test(base))
          warn(`${shown(root, path)}: ${reserved === "error" ? "an error page" : "a " + reserved} is \`${reserved}\` + its extension, in lowercase (this one is a page at /${[...segs, base].join("/")})`);
      // its exports read from its code, not from its strings and comments: a page that shows
      // `export const load` in an example (a docs page) has no load
      const source = readFileSync(path, "utf8");
      const code = mask(source, /\.(tsx|jsx)$/.test(name));
      const handlers = HANDLERS.test(code);
      const page = DEFAULT.test(code);
      // prerender() under another name: the build would write nothing, and say nothing
      const named = PRERENDERED.exec(code);
      if (named !== null && named[1] !== "paths")
        warn(`${shown(root, path)}: prerender() is exported as \`${named[1]}\`: a static page's is \`paths\` (export const paths = prerender(…)); as it is, fk build does not write this page`);
      if (base === "middleware" && !page)
        warn(`${shown(root, path)}: a middleware's default export is the function that runs before the routes of its folder; this file has none`);
      else if (base === "error" && !page)
        warn(`${shown(root, path)}: an error page's default export is the component its folder shows when a route below fails; this file has none`);
      else if (base === "error" && LOAD.test(code))
        warn(`${shown(root, path)}: an error page has no load (it shows because a load or a middleware failed): its \`load\` never runs; read what failed from its props (status, body)`);
      else if (ROUTER_SOCKETS.test(code))
        warn(
          `${shown(root, path)}: exports \`websocket\`, a router's own WebSocket handler, which fk no longer passes connections to (it works on Bun only). fk opens WebSockets through a socket file, the same on every platform: ${posix.join("routes", posix.dirname(shown(root, path)), "socket.ts")} exporting \`socket\` (see /docs/websockets)`,
        );
      else if (handlers && page && base !== "middleware" && base !== "error")
        warn(`${shown(root, path)}: a page's GET, POST… or fetch are not answered: an endpoint is a file of its own, with no default export`);
      else if (!handlers && !page && base !== "middleware" && base !== "error")
        warn(
          `${shown(root, path)}: has no default export (a page's component) and no GET, POST… or fetch (an endpoint's): as it is, /${[...segs, base === "index" || base === "layout" ? "" : base].filter(Boolean).join("/")} answers an error. A module of helpers goes outside routes/, or in a file whose name starts with _ (${posix.join(shown(root, dir), "_" + name)})`,
        );
      const kind = base === "layout" ? "layout" : base === "middleware" ? "middleware" : base === "error" ? "error" : handlers && !page ? "endpoint" : "page";
      out.push({
        id: String(out.length),
        kind,
        dir: segs,
        seg: kind === "layout" || kind === "middleware" || kind === "error" || base === "index" ? "" : base,
        load: (kind === "page" || kind === "layout") && LOAD.test(code),
        paths: (kind === "page" || kind === "endpoint") && PATHS.test(code),
        noindex: kind === "page" && (REDIRECTS.test(code) || noindexed(source)),
        socket: kind === "endpoint" && SOCKETS.test(code),
        file: path,
      });
    }
  };
  walk(root, []);
  const beside = new Set<ScannedRoute>();
  // a file beside a guarded folder, named as it (routes/admin.tsx beside
  // routes/admin/middleware.ts), answers its path without the folder's middleware
  for (const m of out)
    if (m.kind === "middleware" && m.dir.length > 0)
      for (const r of out)
        if ((r.kind === "page" || r.kind === "endpoint") && r.seg === m.dir[m.dir.length - 1] && r.dir.length === m.dir.length - 1 && r.dir.every((d, i) => d === m.dir[i])) {
          beside.add(r);
          warn(
            `${shown(root, r.file)}: answers /${[...m.dir].join("/")} without ${shown(root, m.file)}, which runs only for its folder's files: move it to ${posix.join(...m.dir, "index" + r.file.match(EXT)![0])}`,
          );
        }
  // two files for one path (about.tsx and about/index.tsx, [id].tsx and [slug].tsx): one of them is never answered
  const byPath = new Map<string, ScannedRoute>();
  for (const r of out) {
    if (r.kind !== "page" && r.kind !== "endpoint") continue;
    const key = [...r.dir, r.seg].filter(Boolean).map((s) => s.replace(/^\[(\.\.\.)?[^\]]*\]/, "[$1]")).join("/");
    const other = byPath.get(key);
    if (other === undefined) byPath.set(key, r);
    // (a file beside a guarded folder: said above, with the fix)
    else if (!beside.has(r) && !beside.has(other)) warn(`${shown(root, other.file)} and ${shown(root, r.file)} answer the same path (/${[...r.dir, r.seg].filter(Boolean).join("/")}): only one of them is ever answered; keep one`);
  }
  return out;
}

/** A module's path from `from`, as an import names it ("./x", "../routes/y"), without its extension. */
const modPath = (from: string, file: string) => {
  const mod = relative(from, file).split(sep).join("/").replace(EXT, "");
  return mod.startsWith(".") ? mod : "./" + mod;
};

/** routes/session.ts (how the app's sessions work: fk/routes' sessions()), if the app has one; a page at /session is routes/session/index.tsx. */
export const sessionFile = (root: string) => appFile(root, "session");

/** A module of the app's by its name without extension (routes/i18n, messages/pt), if there is one. */
export function appFile(root: string, name: string): string | null {
  for (const ext of [".ts", ".tsx", ".js", ".jsx"]) {
    const f = join(root, name + ext);
    try {
      if (statSync(f).isFile()) return f;
    } catch {}
  }
  return null;
}

/** The middleware files above `r` (their folders hold its own), the outermost first. */
const middlewareAbove = (routes: ScannedRoute[], r: ScannedRoute) =>
  routes
    .filter((m) => m.kind === "middleware" && m !== r && m.dir.length <= r.dir.length && m.dir.every((d, i) => d === r.dir[i]))
    .sort((a, b) => a.dir.length - b.dir.length);

/**
 * A route file's key, its path in routes/ without the extension, as the
 * types and the calls name it: "/posts/[slug]"; an index is its folder's
 * ("/", "/posts"); a layout keeps its name ("/posts/layout").
 */
export function routeKey(root: string, file: string): string {
  const path = relative(root, file).split(sep).join("/").replace(EXT, "");
  return "/" + (path === "index" ? "" : path.replace(/\/index$/, ""));
}

/**
 * The routes' types (`.fk/routes.d.ts`): each file's key, its kind and its
 * module, for fk/router's Register (typed keys, parameters, links, calls).
 */
export function routeTypes(root: string, routes: ScannedRoute[], out: string, session: string | null = null, messages: string | null = null, i18n: string | null = null): string {
  const from = dirname(out);
  const entries = routes.map((r) => {
    let mod = relative(from, r.file).split(sep).join("/").replace(EXT, "");
    if (!mod.startsWith(".")) mod = "./" + mod;
    // the middleware above it, whose returns are its locals
    const mws = middlewareAbove(routes, r).map((m) => JSON.stringify(routeKey(root, m.file)));
    const middleware = mws.length > 0 ? `; middleware: [${mws.join(", ")}]` : "";
    return `      ${JSON.stringify(routeKey(root, r.file))}: { kind: ${JSON.stringify(r.kind)}; module: typeof import(${JSON.stringify(mod)})${middleware} };`;
  });
  // the folders with a middleware, and the root: what locals() names in a server function
  const folders = new Map<string, string[]>([["/", []]]);
  for (const m of routes)
    if (m.kind === "middleware") {
      const key = "/" + m.dir.join("/");
      folders.set(
        key,
        routes
          .filter((o) => o.kind === "middleware" && o.dir.length <= m.dir.length && o.dir.every((d, i) => d === m.dir[i]))
          .sort((a, b) => a.dir.length - b.dir.length)
          .map((o) => JSON.stringify(routeKey(root, o.file))),
      );
    }
  const folderTypes = [...folders].map(([key, mws]) => `      ${JSON.stringify(key)}: { middleware: [${mws.join(", ")}] };`);
  return `// written by fk from routes/ (do not edit): fk-env.d.ts brings it in
export {};

declare module "fk/router" {
  interface Register {
    routes: {
${entries.join("\n")}
    };
    folders: {
${folderTypes.join("\n")}
    };${session === null ? "" : `\n    session: typeof import(${JSON.stringify(modPath(from, session))})["default"];`}${messages === null ? "" : `\n    messages: typeof import(${JSON.stringify(modPath(from, messages))});`}${i18n === null ? "" : `\n    locales: typeof import(${JSON.stringify(modPath(from, i18n))})["default"];`}
  }
}
`;
}

/** A page without a load, under a middleware: a navigation to it asks the server for the middleware's answer (a guard's redirect), as no data request runs it. */
export const guarded = (routes: ScannedRoute[], r: ScannedRoute) => r.kind === "page" && !r.load && middlewareAbove(routes, r).length > 0;

/**
 * The manifest's code: the server imports every module, the browser each when
 * it is needed (an endpoint or a middleware, never). The browser's marks the
 * pages that are `guarded`; `guards` false: none (a site with no server, where
 * nothing would answer).
 */
export function manifest(routes: ScannedRoute[], side: "server" | "client", wrap?: (r: ScannedRoute, load: string) => string, guards = true): string {
  const asking = side === "client" && guards ? routes.filter((r) => guarded(routes, r)) : [];
  if (side === "client") routes = routes.filter((r) => r.kind === "page" || r.kind === "layout" || r.kind === "error");
  const entries = routes.map((r) => {
    // (the browser's: its import, wrapped by `wrap` when given: a route's messages with it)
    const load = `() => import(${JSON.stringify(r.file)})`;
    const mod = side === "server" ? `m${r.id}` : wrap === undefined ? load : wrap(r, load);
    return `  { id: ${JSON.stringify(r.id)}, kind: ${JSON.stringify(r.kind)}, dir: ${JSON.stringify(r.dir)}, seg: ${JSON.stringify(r.seg)}, load: ${r.load}${r.noindex ? ", noindex: true" : ""}${asking.includes(r) ? ", guarded: true" : ""}, mod: ${mod} },`;
  });
  const imports = side === "server" ? routes.map((r) => `import * as m${r.id} from ${JSON.stringify(r.file)};`).join("\n") + "\n" : "";
  return `${imports}export const routes = [\n${entries.join("\n")}\n];\n`;
}

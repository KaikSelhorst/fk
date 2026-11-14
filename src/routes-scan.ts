// The route files of a `routes/` folder (for the fk CLI, at build time):
// what fk/routes runs, as a manifest the CLI writes into a server and a
// client module.
//
//   layout.tsx       a layout (reserved name), not a page; a page at /layout is layout/index.tsx
//   index.tsx        the folder's own page
//   about.tsx        /about
//   [slug].tsx       a parameter;   [...rest].tsx   the rest of the path
//   _name.tsx, .x    not routes (helpers next to the pages)
//   api/likes.ts     an endpoint: no default export, and `GET`, `POST`… or
//                    `fetch` (a router's, mounted: every request under its path)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

export interface ScannedRoute {
  id: string;
  kind: "page" | "layout" | "endpoint";
  dir: string[];
  seg: string;
  load: boolean;
  /** its file, absolute */
  file: string;
}

const EXT = /\.(tsx|ts|jsx|js)$/;
/** a file or folder name as a route segment */
const segment = (name: string) => {
  const m = /^\[(\.\.\.)?([^\]]+)\]$/.exec(name);
  if (m === null) return name;
  return m[1] ? "*" + m[2] : ":" + m[2];
};
/** whether a module exports `name` (a declaration, or in an export list) */
const exports = (name: string) =>
  new RegExp(`export\\s+(?:const|let|var|async\\s+function|function)\\s+(?:${name})\\b|export\\s*\\{[^}]*\\b(?:${name})\\b[^}]*\\}`);
const LOAD = exports("load");
/** an endpoint's exports: the HTTP methods, or a router's `fetch` */
const HANDLERS = exports("GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|fetch");
const DEFAULT = /export\s+default\b|export\s*\{[^}]*\bas\s+default\b[^}]*\}/;

/** The route files under `root`, in a stable order; `warn` gets names that look like a mistake. */
export function scanRoutes(root: string, warn: (message: string) => void = console.warn): ScannedRoute[] {
  const out: ScannedRoute[] = [];
  const walk = (dir: string, segs: string[]) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith("_") || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path, [...segs, segment(name)]);
        continue;
      }
      if (!EXT.test(name) || name.endsWith(".d.ts") || /\.(test|spec)\./.test(name)) continue;
      const base = name.replace(EXT, "");
      if (base !== "layout" && /^layouts?$/i.test(base))
        warn(`${relative(root, path)}: a layout is \`layout\` + its extension, in lowercase (this one is a page at /${[...segs, base].join("/")})`);
      const code = readFileSync(path, "utf8");
      const handlers = HANDLERS.test(code);
      const page = DEFAULT.test(code);
      if (handlers && page)
        warn(`${relative(root, path)}: a page's GET, POST… or fetch are not answered: an endpoint is a file of its own, with no default export`);
      const kind = base === "layout" ? "layout" : handlers && !page ? "endpoint" : "page";
      out.push({
        id: String(out.length),
        kind,
        dir: segs,
        seg: kind === "layout" || base === "index" ? "" : segment(base),
        load: kind !== "endpoint" && LOAD.test(code),
        file: path,
      });
    }
  };
  walk(root, []);
  return out;
}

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
export function routeTypes(root: string, routes: ScannedRoute[], out: string): string {
  const from = dirname(out);
  const entries = routes.map((r) => {
    let mod = relative(from, r.file).split(sep).join("/").replace(EXT, "");
    if (!mod.startsWith(".")) mod = "./" + mod;
    return `      ${JSON.stringify(routeKey(root, r.file))}: { kind: ${JSON.stringify(r.kind)}; module: typeof import(${JSON.stringify(mod)}) };`;
  });
  return `// written by fk from routes/ (do not edit): fk-env.d.ts brings it in
export {};

declare module "fk/router" {
  interface Register {
    routes: {
${entries.join("\n")}
    };
  }
}
`;
}

/** The manifest's code: the server imports every module, the browser each when it is needed (an endpoint, never). */
export function manifest(routes: ScannedRoute[], side: "server" | "client"): string {
  if (side === "client") routes = routes.filter((r) => r.kind !== "endpoint");
  const entries = routes.map((r) => {
    const mod = side === "server" ? `m${r.id}` : `() => import(${JSON.stringify(r.file)})`;
    return `  { id: ${JSON.stringify(r.id)}, kind: ${JSON.stringify(r.kind)}, dir: ${JSON.stringify(r.dir)}, seg: ${JSON.stringify(r.seg)}, load: ${r.load}, mod: ${mod} },`;
  });
  const imports = side === "server" ? routes.map((r) => `import * as m${r.id} from ${JSON.stringify(r.file)};`).join("\n") + "\n" : "";
  return `${imports}export const routes = [\n${entries.join("\n")}\n];\n`;
}

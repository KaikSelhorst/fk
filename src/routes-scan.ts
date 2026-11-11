// The route files of a `routes/` folder (for the fk CLI, at build time):
// what fk/routes runs, as a manifest the CLI writes into a server and a
// client module.
//
//   layout.tsx       a layout (reserved name), not a page; a page at /layout is layout/index.tsx
//   index.tsx        the folder's own page
//   about.tsx        /about
//   [slug].tsx       a parameter;   [...rest].tsx   the rest of the path
//   _name.tsx, .x    not routes (helpers next to the pages)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface ScannedRoute {
  id: string;
  kind: "page" | "layout";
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
const LOAD = /export\s+(?:const|let|var|async\s+function|function)\s+load\b|export\s*\{[^}]*\bload\b[^}]*\}/;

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
      const kind = base === "layout" ? "layout" : "page";
      out.push({
        id: String(out.length),
        kind,
        dir: segs,
        seg: kind === "layout" || base === "index" ? "" : segment(base),
        load: LOAD.test(readFileSync(path, "utf8")),
        file: path,
      });
    }
  };
  walk(root, []);
  return out;
}

/** The manifest's code: the server imports every module, the browser each when it is needed. */
export function manifest(routes: ScannedRoute[], side: "server" | "client"): string {
  const entries = routes.map((r) => {
    const mod = side === "server" ? `m${r.id}` : `() => import(${JSON.stringify(r.file)})`;
    return `  { id: ${JSON.stringify(r.id)}, kind: ${JSON.stringify(r.kind)}, dir: ${JSON.stringify(r.dir)}, seg: ${JSON.stringify(r.seg)}, load: ${r.load}, mod: ${mod} },`;
  });
  const imports = side === "server" ? routes.map((r) => `import * as m${r.id} from ${JSON.stringify(r.file)};`).join("\n") + "\n" : "";
  return `${imports}export const routes = [\n${entries.join("\n")}\n];\n`;
}

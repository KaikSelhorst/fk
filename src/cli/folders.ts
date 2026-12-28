// The folders a build writes: whether one may be emptied, the last build kept
// until the new one is there, the temporary ones.
import { type Dirent, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { stop } from "./report";

/** A URL's path decoded ("a%20b" is "a b"); null when it is not valid percent-encoding, or holds a NUL (`%00`: no file's name has one, and Bun.file throws on it). */
/**
 * A path of public/ that is not sent: a name that starts with a dot (.env,
 * .git/, .DS_Store), as Express and sirv keep them; .well-known/ (a
 * certificate's challenge, an app's links) is sent.
 */
export const hidden = (path: string) => path.split(/[\\/]/).some((s) => s.startsWith(".") && s !== ".well-known" && s !== "." && s !== "..");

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
export function builtHere(root: string, file: string): boolean {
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

export function markBuilt(outdir: string) {
  const names = readdirSync(outdir).filter((n) => n !== ".nojekyll" && n !== PREVIOUS);
  writeFileSync(join(outdir, ".nojekyll"), [BUILT_LIST, ...names].join("\n") + "\n");
}

/**
 * The output folder, checked before it is emptied: a new or empty folder,
 * or one an earlier `fk build` wrote. Anything else (`--outdir .`, `routes`,
 * a folder with your files, the app or a folder holding it) is refused:
 * emptying it would delete them.
 */
export function checkOutdir(outdir: string, root: string) {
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
 * With none there before, what a failed build wrote goes.
 */
export function setAside(outdir: string) {
  const out = resolve(outdir);
  if (!existsSync(out)) {
    process.on("exit", (code) => {
      if (code !== 0) rmSync(out, { recursive: true, force: true });
    });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));
    return;
  }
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
export function scratch(path: string): string {
  if (scratched.size === 0) {
    process.on("exit", () => {
      for (const p of scratched) rmSync(p, { recursive: true, force: true });
    });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(130));
  }
  scratched.add(path);
  return path;
}

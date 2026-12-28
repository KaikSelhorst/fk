// The app's server modules under fk dev: loaded, and loaded again in this process on a save.
import { watch } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileId } from "../../build/server-fns";
import type { routesOf } from "../../dev/state";
import { sockets as bunSockets } from "../../platform/bun";
import type { Platform } from "../../routes";
import { builtHere } from "../folders";
import { CLI, RESTART, stop } from "../report";
import { type Errors, notLoaded } from "./errors";
import type { AppFiles } from "./files";
import type { OpenPages } from "./page";

type Handler = (request: Request, platform?: Platform) => Promise<Response>;

/**
 * The server module (`server`) and the app's it imports, loaded, then again on each save of one: only them, the
 * packages and fk stay as they are. `regenerate` writes the routes again before.
 */
export async function appModules(server: string, files: AppFiles, errors: Errors, pages: OpenPages, regenerate?: () => void) {
  const { root, own, ours } = files;
  /** The dev server's platform (its sockets: Bun's), once it serves. */
  let platform: Platform | undefined;
  /** The server module's routes (the assistant tools' `routes`). */
  let manifest: Parameters<typeof routesOf>[1] = [];
  /** The server module's hook for it (an app with sockets: see generate). */
  let serving: ((p: Platform) => void) | undefined;
  let socketQueue = bunSockets.limits([]).backpressureLimit;
  const load = async () => {
    const mod = await import(resolve(server));
    const h = mod.default;
    if (typeof h !== "function") stop(`${server}: its default export must be the request handler, (request) => renderToResponse(…)`);
    serving = mod.serving;
    manifest = Array.isArray(mod.routes) ? mod.routes : [];
    // (Bun takes a server's limits as it starts: a save that changes maxQueue starts it again)
    const { backpressureLimit: queue } = bunSockets.limits(manifest);
    if (platform !== undefined && queue !== socketQueue) process.exit(RESTART);
    socketQueue = queue;
    // (once serving: after a save, the new module's)
    if (platform !== undefined) serving?.(platform);
    return h as Handler;
  };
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
  let handler: Handler;
  try {
    handler = await load();
  } catch (e) {
    errors.broken = errors.ofLoad(e, "starting (no code has loaded yet: the next save that loads serves it)");
    errors.report(errors.broken);
    handler = notLoaded;
  }
  seen();
  /** Whether the server's code loads in a new process (fk dev's own, FK_DEV_PROBE: see serveSSR's start). */
  const loadsAfresh = async () => {
    const p = Bun.spawn([process.execPath, CLI, ...Bun.argv.slice(2)], { env: { ...process.env, FK_DEV_PROBE: "1" }, stdout: "ignore", stderr: "ignore" });
    return (await p.exited) === 0;
  };
  /** The app's modules evaluated again (the routes written again first), the pages told: they load their routes' data again. */
  const update = async () => {
    regenerate?.();
    for (const key of Object.keys(require.cache)) if (ours(key)) known.add(key);
    // their server functions too: those still there register again as the
    // modules load (a module only the browser imports, when it is called);
    // one deleted or renamed answers no more
    const fns = (globalThis as any)[Symbol.for("fk.serverFns")] as Map<string, unknown> | undefined;
    if (fns !== undefined) {
      const files = new Set([...known].map((k) => fileId(root, k)));
      for (const id of fns.keys()) if (files.has(id.slice(0, id.lastIndexOf("#")))) fns.delete(id);
    }
    /** The modules out of Bun's loader, and loaded as they are now. */
    const fresh = async () => {
      for (const key of Object.keys(require.cache)) if (ours(key)) known.add(key);
      for (const key of known) delete require.cache[key];
      handler = await load();
      seen();
      errors.broken = null;
      pages.tell("server");
    };
    try {
      await fresh();
    } catch (e) {
      // the same error again, after one: a module whose first load failed as another's import
      // (a named import it does not export) stays failed in Bun's loader, whatever is saved and
      // whatever require.cache holds; a new process loads it as it is now
      // (and the old code serves on): a process of its own tells, loading the code as it is now
      const before = errors.broken;
      const now = errors.ofLoad(e, "a save (the last code that loaded still answers)");
      if (before !== null && before.message === now.message && (await loadsAfresh())) {
        // (or the error was corrected by a save made meanwhile, which that process read: this one loads it too,
        // and is not started again, its connections refused)
        try {
          return await fresh();
        } catch (x) {
          // (another error: that save's own update, which waits for this one, says it)
          if (errors.ofLoad(x, "").message !== now.message) return;
        }
        console.error(`\x1b[36mfk\x1b[0m dev: the server's code loads in a new process, not in this one (Bun keeps a module whose first load failed as an import failed): starting it again`);
        process.exit(RESTART);
      }
      // the last good code keeps serving until the next save; the pages show why
      errors.report(now);
      errors.broken = now;
      pages.tell("error " + JSON.stringify(now));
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
    if (/^public[\\/]/.test(file)) return pages.tell(file.endsWith(".css") ? "css" : "reload");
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
  return {
    /** The app's answer, by the last code that loaded. */
    handle: (request: Request) => handler(request, platform),
    /** The server module's routes. */
    get manifest() {
      return manifest;
    },
    /** Whether a file is one the server loaded, or saved since. */
    has: (file: string) => known.has(file),
    /** The server's platform, once it serves: given to the app's module, and to each one loaded after. */
    serve(p: Platform) {
      platform = p;
      serving?.(p);
    },
  };
}

export type AppModules = Awaited<ReturnType<typeof appModules>>;

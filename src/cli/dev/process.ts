// fk dev's own process: it runs the server (server.ts) in a child, and starts it again when the routes change.
import { existsSync, mkdtempSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { scanRoutes } from "../../build/routes-scan";
import { appRoot, routesRoot } from "../args";
import { appPluginPaths, checkTailwind } from "../plugins";
import { CLI, NO_SERVER, PLUGIN, RESTART } from "../report";

/**
 * `fk dev server.tsx` (or a routes/ folder): the server runs in a child
 * (its app's modules loaded again on a change, the page's components
 * updated in place by Bun's hot module replacement). With
 * routes/, a file added or removed starts it again (the routes change), and
 * the page reloads.
 */
export async function devSSR(server: string) {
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
    child = Bun.spawn([process.execPath, `--config=${config}`, CLI, ...Bun.argv.slice(2)], {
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
        const now = routeFiles(routesRoot!);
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

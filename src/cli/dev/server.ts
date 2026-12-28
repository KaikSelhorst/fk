// fk dev's server, in its child process: the app rendered here, its client bundled by Bun's dev server.
import { mkdirSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fk } from "../../build/plugin";
import { fileId } from "../../build/server-fns";
import { disk, sockets as bunSockets } from "../../platform/bun";
import { appRoot, flag, flags } from "../args";
import { hidden } from "../folders";
import { writeIfChanged } from "../generate";
import { cannotListen } from "../report";
import { devErrors } from "./errors";
import { appFiles } from "./files";
import { appModules } from "./modules";
import { OpenPages } from "./page";
import { devForeign, devRequests } from "./requests";

/** A path's percent-encoding read (null: it is not valid, or names a NUL). */
function decoded(path: string): string | null {
  try {
    const p = decodeURIComponent(path);
    return p.includes("\0") ? null : p;
  } catch {
    return null;
  }
}

/**
 * The development server for a server entry (in the child). On a save, the
 * app's modules are loaded again in this process: only them (its files, and
 * those it imports from outside its folder), the packages and fk itself stay
 * as they are, so a save costs what the app's own modules cost to evaluate. The client is a bundle
 * of Bun's dev server, with hot module replacement: a saved component
 * updates in place on the page (see src/dev/hot.ts). Its script tags go into
 * each page.
 */
export async function serveSSR(server: string, client: string, regenerate?: () => void) {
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
  const pages = new OpenPages();
  const files = appFiles(root);
  const errors = devErrors(files, pages);
  const modules = await appModules(server, files, errors, pages, regenerate);
  // the client as Bun's dev server bundles it, from a page of its own
  const shellPath = join(dir, "shell.html");
  writeIfChanged(shellPath, `<!doctype html><html><head></head><body><script type="module" src="${relative(dir, client)}"></script></body></html>\n`);
  const shell = (await import(shellPath)).default;
  const pub = join(root, "public");
  const own = devRequests({ server, files, modules, errors, pages, port: () => s!.port! });
  const limits = bunSockets.limits(modules.manifest);
  const options = {
    port: Number(flag("port", "3000")),
    hostname: flags.has("--host") ? "0.0.0.0" : "localhost",
    // the reload's connection stays open
    idleTimeout: 0,
    // (not Bun's console relay: fk's own sends every level, with the app's files: see RELAY)
    development: { hmr: true, console: false },
    routes: { "/__fk/shell": shell },
    // a connection's events to the socket it was opened for (after a save, a new connection gets the new module's)
    // (a message up to Bun's 16 MB arrives, so that one past its socket's maxSize is said)
    websocket: { ...bunSockets.websocket, ...limits, maxPayloadLength: Math.max(16 * 1024 * 1024, limits.maxPayloadLength) },
    async fetch(request: Request) {
      // a name this machine is reached by: another site's (its DNS pointed here, a
      // rebinding) reads the app's pages and calls its functions as a same-origin page
      const foreign = devForeign(request);
      if (foreign !== null) return new Response(foreign, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
      const path = new URL(request.url).pathname;
      const answer = await own(request, path, s!.requestIP(request)?.address);
      if (answer !== null) return answer;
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
      return errors.answer(request, () => modules.handle(request));
    },
  };
  const s = (() => {
    try {
      return Bun.serve(options);
    } catch (e) {
      return cannotListen(e, options.port, options.hostname);
    }
  })();
  // a promise the app left with nothing waiting for it, that fails: said, the server kept, as the built one does (#489)
  process.on("unhandledRejection", (e) => errors.failed(e, "a promise nothing waited for (await it, or give it to after())"));
  modules.serve({ disk, ...bunSockets.platform(s) });
  console.log(`\x1b[36mfk\x1b[0m dev → ${s.url} (server rendering ${relative(process.cwd(), server)}, hydrating ${relative(process.cwd(), client)}, hot components)`);
}

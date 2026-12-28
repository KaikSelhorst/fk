// fk dev.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { format as formatArgs } from "node:util";
import { browserError, browserLine, browserLog, type BrowserLog, devErrorOf, formatError, parseStack, requestLine, SourceMaps } from "../dev/log";
import { type DevError, overlay } from "../dev/overlay";
import { relay } from "../dev/relay";
import { sharedWrites } from "../dev/shared";
import { callTool, type DevState, mcp, Ring, routesOf, TOOLS } from "../dev/state";
import { disk, sockets as bunSockets } from "../platform/bun";
import { fk } from "../build/plugin";
import type { Platform } from "../routes";
import { scanRoutes } from "../build/routes-scan";
import { fileId, findServerCalls, mask, serverFiles, serverName } from "../build/server-fns";
import { appRoot, clientOf, entry, flag, flags, routesRoot, ssr } from "./args";
import { builtHere, hidden } from "./folders";
import { generate, routesOrStop, writeIfChanged } from "./generate";
import { appPluginPaths, checkTailwind } from "./plugins";
import { cannotListen, CLI, NO_SERVER, PLUGIN, RESTART, stop } from "./report";

/**
 * In development: the page reloads when the server restarts (it loses this
 * connection, then reloads once it answers again); a message tells it the
 * server's modules were loaded again (routes load their data again); fk dev
 * asks it what it shows ("state <id>", for the assistant tools: see
 * src/dev/state.ts).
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

/** fk dev's error overlay (src/dev/overlay.ts), its source as a script each page ends with. */
const OVERLAY = `<script>(${overlay.toString()})()</script>`;

/**
 * fk dev's relay (src/dev/relay.ts), its source as a script: the page's console and its errors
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
 * updates in place on the page (see src/dev/hot.ts). Its script tags go into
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
  // for the assistant tools (src/dev/state.ts): the errors seen, and the terminal's last lines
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
    return h as (request: Request, platform?: Platform) => Promise<Response>;
  };
  // the app's modules: its own files, and any it imports from outside its
  // folder (a monorepo's shared code), but not packages nor fk itself
  const own = root + sep;
  // (fk's code: its src/ and this CLI; in an app, under node_modules anyway)
  const fkOwn = [resolve(import.meta.dir, "..") + sep, dirname(CLI) + sep];
  // (a file's path: not node:fs nor bun:sqlite)
  const ours = (key: string) =>
    (key.startsWith("/") || /^[A-Za-z]:[\\/]/.test(key)) && !/[\\/]node_modules[\\/]/.test(key) && (key.startsWith(own) || !fkOwn.some((d) => key.startsWith(d)));
  // a module's signal or store written for a request: every reader's (see src/dev/shared.ts)
  (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devShared")] = sharedWrites({
    inRequest: () => answering.getStore() !== undefined,
    fks: (file) => fkOwn.some((d) => file.startsWith(d)) && !file.startsWith(own),
    apps: ours,
    said: ({ file, line }) => {
      let text = "";
      try {
        text = readFileSync(file, "utf8").split("\n")[line - 1]?.trim().slice(0, 200) ?? "";
      } catch {}
      console.warn(
        `\x1b[33mfk\x1b[0m ${relative(root, file)}:${line}: a signal or a store of a module is written while a request is answered${text === "" ? "" : `:\n    ${text}\n `} The server has one for every reader: what it is given for this one is sent to the others. fk expected a request's data in its load (data, layoutData()), its middleware's locals() or a context(); a signal made in the component is this page's alone.`,
      );
    },
  });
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
      broken = null;
      tell("server");
    };
    try {
      await fresh();
    } catch (e) {
      // the same error again, after one: a module whose first load failed as another's import
      // (a named import it does not export) stays failed in Bun's loader, whatever is saved and
      // whatever require.cache holds; a new process loads it as it is now
      // (and the old code serves on): a process of its own tells, loading the code as it is now
      const before = broken;
      const now = devErrorOf(e, "load", "a save (the last code that loaded still answers)", root, ours);
      if (before !== null && before.message === now.message && (await loadsAfresh())) {
        // (or the error was corrected by a save made meanwhile, which that process read: this one loads it too,
        // and is not started again, its connections refused)
        try {
          return await fresh();
        } catch (x) {
          // (another error: that save's own update, which waits for this one, says it)
          if (devErrorOf(x, "load", "", root, ours).message !== now.message) return;
        }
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
  /** What the page's relay sent, written in the terminal: the app's file and line of a warning, an error (see src/dev/log.ts). */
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
  // the assistant tools (src/dev/state.ts): the open pages asked what they show, their answers by the question's id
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
      const p = Bun.spawn([process.execPath, CLI, "check", routesRoot ?? server, "--json"], { env, stdout: "pipe", stderr: "pipe" });
      const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      try {
        return JSON.parse(out);
      } catch {
        return { ok: false, note: `fk check stopped: ${err.replace(/\x1b\[[0-9;]*m/g, "").trim()}` };
      }
    },
  };
  const version = (JSON.parse(readFileSync(join(import.meta.dir, "../../package.json"), "utf8")) as { version: string }).version;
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
    websocket: { ...bunSockets.websocket, ...bunSockets.limits(manifest), maxPayloadLength: Math.max(16 * 1024 * 1024, bunSockets.limits(manifest).maxPayloadLength) },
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
      // the assistant tools: MCP, and the same answers as JSON with a GET (src/dev/state.ts)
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
        const log = browserLog(body);
        if (log === undefined) return new Response(null, { status: 400 });
        await logged(log);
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
      // (the page's policy lets the scripts with its nonce run: fk dev's too, each at the start of what it is)
      const nonce = /'nonce-([\w+/=-]+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
      const end = nonce === undefined ? tail : enc.encode(new TextDecoder().decode(tail).replace(/<script>(?=\(|addEventListener)/g, `<script nonce="${nonce}">`));
      const body = res.body!.pipeThrough(new TransformStream({ flush: (c) => c.enqueue(end) }));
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
  // a promise the app left with nothing waiting for it, that fails: said, the server kept, as the built one does (#489)
  process.on("unhandledRejection", (e) => (globalThis as unknown as Record<symbol, (e: unknown, at: string) => void>)[Symbol.for("fk.devError")]!(e, "a promise nothing waited for (await it, or give it to after())"));
  platform = { disk, ...bunSockets.platform(s) };
  serving?.(platform);
  console.log(`\x1b[36mfk\x1b[0m dev → ${s.url} (server rendering ${relative(process.cwd(), server)}, hydrating ${relative(process.cwd(), client)}, hot components)`);
}

function decoded(path: string): string | null {
  try {
    const p = decodeURIComponent(path);
    return p.includes("\0") ? null : p;
  } catch {
    return null;
  }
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

/** fk dev: an app of routes/, a server entry, or a page. */
export async function dev(): Promise<void> {
  if (routesRoot !== null) {
    // the child writes the server and the client from routes/ (anew on each restart)
    const gen = join(routesRoot, ".fk");
    const files = { server: join(gen, "server.ts"), client: join(gen, "client.ts") };
    if (process.env.FK_SSR_CHILD) {
      // (a route's name fk cannot read: said, and the next rename in routes/ starts this again)
      routesOrStop(() => generate(routesRoot!));
      // a save: the routes written again (a load or a middleware added changes them)
      await serveSSR(files.server, files.client, () => generate(routesRoot!));
    } else await devSSR(files.server, files.client);
    return;
  }
  if (ssr) {
    const client = clientOf(entry);
    if (process.env.FK_SSR_CHILD) await serveSSR(entry, client);
    else await devSSR(entry, client);
    return;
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
    const child = Bun.spawn([process.execPath, `--config=${config}`, CLI, ...Bun.argv.slice(2)], {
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
}

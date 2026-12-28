// The requests fk dev answers itself (/__fk/…): the assistant tools, the page's logs, its live connection.
import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { findServerCalls, mask, serverFiles, serverName } from "../../build/server-fns";
import { browserError, browserLine, browserLog, type BrowserLog, parseStack, SourceMaps } from "../../dev/log";
import { callTool, type DevState, mcp, routesOf, TOOLS } from "../../dev/state";
import { routesRoot } from "../args";
import { CLI } from "../report";
import type { Errors } from "./errors";
import type { AppFiles } from "./files";
import type { AppModules } from "./modules";
import type { OpenPages } from "./page";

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
export function devForeign(request: Request): string | null {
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

/** Whether a request's address is this machine's (none known: a request fk dev made itself). */
const loopback = (ip: string | undefined) => ip === undefined || /^(127\.|::1$|::ffff:127\.)/.test(ip);

/** What the tools and the logs read: the app's modules and errors, the open pages, and the port served on, once it is. */
interface Dev {
  server: string;
  files: AppFiles;
  modules: AppModules;
  errors: Errors;
  pages: OpenPages;
  port: () => number;
}

/** What a page's relay sent, written in the terminal: the app's file and line of a warning, an error (see src/dev/log.ts). */
function browserLogs({ files: { root, ours }, modules, errors, port }: Dev) {
  // a browser's stacks mapped through the dev bundle's source maps (this server's own)
  const maps = new SourceMaps(() => `http://localhost:${port()}`);
  return async (log: BrowserLog) => {
    const frames = (await maps.map(parseStack(log.stack ?? ""))).map((f) => ({
      ...f,
      // (its code read and shown only for a file of the app's: in its folder, or a module it loaded; a
      // stack is the page's to write, and any other file it names is not the app's to show)
      app: ours(f.file) && (f.file.startsWith(root + sep) || modules.has(f.file)),
      file: f.file.startsWith(root + sep) ? relative(root, f.file) : f.file,
    }));
    if (log.level === "uncaught" || log.level === "rejection" || log.level === "caught") {
      const title = log.level === "uncaught" ? "Browser error" : log.level === "caught" ? "Browser error (its error page shown)" : "Browser error (a promise rejected, not handled)";
      errors.report(browserError(title, log.page, log.args.join(" "), frames, root));
      return;
    }
    const line = browserLine(log, frames.find((f) => f.app));
    if (log.level === "warn" || log.level === "error") console.error(line);
    else console.log(line);
  };
}

/** The assistant tools' answers (src/dev/state.ts), and `asked`: the open pages asked what they show, their answers by the question's id. */
function devTools({ server, files: { root }, modules, errors, pages, port }: Dev) {
  const asked = new Map<string, unknown[]>();
  const tools: DevState = {
    errors: errors.seen,
    logs: errors.lines,
    routes: async () => {
      // the server functions: those registered (their modules loaded), and those of the modules the browser's
      // bundle has seen (one only the browser imports loads on the server when first called): built first
      await fetch(`http://localhost:${port()}/__fk/shell`).then((r) => r.arrayBuffer(), () => {});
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
      return { routes: routesOf(readFileSync(resolve(server), "utf8"), modules.manifest, (f) => (f.startsWith(root + sep) ? relative(root, f) : f)), serverFunctions: [...ids].sort() };
    },
    pages: async () => {
      if (pages.size === 0) return [];
      const id = crypto.randomUUID();
      const got: unknown[] = [];
      asked.set(id, got);
      pages.tell("state " + id);
      // each open page answers in a few ms; a connection that is no page (a script's) never does: a second at most
      for (let i = 0; i < 20 && got.length < pages.size; i++) await Bun.sleep(50);
      asked.delete(id);
      return got;
    },
    url: () => `http://localhost:${port()}/`,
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
  return { tools, asked };
}

/** Answers a request of fk dev's own; null for any other. `address`: whose it is. */
export function devRequests(dev: Dev) {
  const { errors, pages } = dev;
  const logged = browserLogs(dev);
  const { tools, asked } = devTools(dev);
  const version = (JSON.parse(readFileSync(join(import.meta.dir, "../../../package.json"), "utf8")) as { version: string }).version;
  return async (request: Request, path: string, address: string | undefined): Promise<Response | null> => {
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
    if (isTool && !loopback(address))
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
    if (path === "/__fk/live") return request.method === "HEAD" ? new Response(null, { status: 204 }) : pages.connect(errors.broken);
    return null;
  };
}

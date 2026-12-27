/**
 * The server `fk build` writes for Bun (dist/server.js, in a container too):
 * the app's handler behind Bun.serve, with the build's files sent from
 * dist/client (their compressed copies, ETags), the static pages prerender()
 * wrote sent after their middleware, and pages gzipped as they are rendered.
 *
 * The build's entry imports it and calls serve(); what differs per build is
 * written in as constants (process.env.FK_BASE, FK_ENDPOINT_FILES), so the
 * minifier drops what an app does not use.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, createGzip, deflateRawSync, constants as Z } from "node:zlib";
import type { Disk } from "../routes/form-body";
import type { Platform, RouteEntry, Socket, SocketData, SocketPeer, SocketSend } from "../routes";
import { pastSize, socketLimits, TOO_BIG } from "../routes/socket-limits";
import { fresh } from "./fresh";

/** The files worth compressing: text a page downloads (scripts, styles, markup, data); not source maps, the devtools' alone. */
export const COMPRESSIBLE = /\.(js|mjs|css|html|json|svg|txt|xml|wasm|ico)$/;

type Handler = (request: Request, platform?: Platform) => Response | Promise<Response>;

/** What the build's entry passes: the app's server module and where dist/ is. */
export interface BunServe {
  /** The app's handler (.fk/server.ts's default export). */
  handler: Handler;
  /** The app's server module: its sessions' check, the `serving` hook the platform is given to. */
  app: {
    serving?: (platform: Platform) => void;
    checkSessions?: () => void;
    routes?: RouteEntry[];
  };
  /** dist/, where client/ and static/ are. */
  root: string;
  /** The client's files named by their content: kept by a browser for good. */
  hashed: string[];
  /** An app with a socket: Bun's side of them (imported only then). */
  sockets?: typeof sockets;
}

/**
 * A request's uploads past 1 MB, each in a temporary file as its bytes
 * arrive (in a folder of the request's, its user's only, deleted once its call answered).
 */
export function disk(): Disk {
  let dir: string | null = null;
  return {
    file(type) {
      // (a folder only this user can open, 0700: on a shared machine another user reads none of its files)
      if (dir === null) dir = mkdtempSync(join(tmpdir(), "fk-upload-"));
      const path = join(dir, crypto.randomUUID());
      const sink = Bun.file(path).writer({ highWaterMark: 1 << 20 });
      return {
        write: (bytes) => void sink.write(bytes),
        end: async () => {
          await sink.end();
          return Bun.file(path, { type });
        },
      };
    },
    done() {
      if (dir !== null) rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A topic of a room, as Bun's server names it (a path has no line break). */
const topicOf = (room: string, topic: string) => room + "\n" + topic;

/**
 * A connection as a socket's events get it, and what Bun keeps with it
 * (`ws.data`): one object per connection, its room, its data and its
 * socket's events; its topics its room's.
 */
class Peer implements SocketPeer<any> {
  ws!: BunSocket;
  constructor(
    readonly room: string,
    readonly data: SocketData<any>,
    readonly socket: Socket<any>,
  ) {}
  send(message: SocketSend) {
    this.ws.send(message);
  }
  subscribe(topic: string) {
    this.ws.subscribe(topicOf(this.room, topic));
  }
  unsubscribe(topic: string) {
    this.ws.unsubscribe(topicOf(this.room, topic));
  }
  publish(topic: string, message: SocketSend) {
    this.ws.publish(topicOf(this.room, topic), message);
  }
  close(code?: number, reason?: string) {
    this.ws.close(code, reason);
  }
}
type BunSocket = Bun.ServerWebSocket<Peer>;

/**
 * A socket's event run, what it throws (or its promise rejects with) logged:
 * Bun stops the whole process on an error a WebSocket handler lets through, so
 * one connection's bad message would take every page down. In fk dev, its
 * error hook writes it as the overlay shows it, and keeps it for the
 * assistant tools; elsewhere, the server's log. As on Cloudflare (report).
 */
const report = (p: Peer, what: string, run: () => unknown): void => {
  const failed = (e: unknown) => {
    const hook = process.env.NODE_ENV !== "production" ? (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")] : undefined;
    if (typeof hook === "function") hook(e, `WS ${p.room}, ${what}`);
    else console.error(`fk: socket ${what}:`, e);
  };
  try {
    const r = run();
    if (r instanceof Promise) r.catch(failed);
  } catch (e) {
    failed(e);
  }
};

/** Bun's side of an app's sockets: the server's one WebSocket handler, and the platform fk/routes opens and publishes through. */
export const sockets = {
  /** Each connection's events to the socket it was opened for (binary as ArrayBuffer, as on every platform). */
  websocket: {
    open(ws) {
      ws.binaryType = "arraybuffer";
      const p = ws.data;
      p.ws = ws;
      report(p, "open", () => p.socket.open?.(p));
    },
    message: (ws, message) => {
      const p = ws.data;
      if (pastSize(p.socket, message as string | ArrayBuffer)) {
        if (process.env.NODE_ENV !== "production") console.warn(`\x1b[33mfk\x1b[0m WS ${p.room}: a message past its socket's maxSize (${p.socket.maxSize ?? "1 MB, the default"}): its connection closed`);
        return ws.close(...TOO_BIG);
      }
      report(p, "message", () => p.socket.message?.(p, message as string | ArrayBuffer));
    },
    close: (ws, code, reason) => report(ws.data, "close", () => ws.data.socket.close?.(ws.data, code, reason)),
  } satisfies Bun.WebSocketHandler<Peer>,
  /**
   * What the server takes, for the app's sockets (Bun has one limit of each for all; a file's own maxSize is
   * checked above). Bun's defaults are 16 MB of both, kept for a reader that stopped: one message to 80 of them took 1.3 GB (#483).
   */
  limits: (routes: Parameters<typeof socketLimits>[0]) => {
    const { size, queue } = socketLimits(routes);
    return { maxPayloadLength: size, backpressureLimit: queue, closeOnBackpressureLimit: true };
  },
  /** The platform for a Bun server. */
  platform: (server: Bun.Server<Peer>): Platform => ({
    // (upgraded: Bun answers the handshake itself, the Response returned is not sent)
    upgrade: (request, room, data, socket) => (server.upgrade(request, { data: new Peer(room, data, socket) }) ? new Response(null) : null),
    publish: (room, topic, message) => {
      server.publish(topicOf(room, topic), message);
    },
  }),
};

const EXT = { br: ".br", gzip: ".gz" } as const;
type Encoding = keyof typeof EXT;
const REFUSED = { br: /\bbr\s*;\s*q=0(?:\.0*)?\s*(?:,|$)/i, gzip: /\bgzip\s*;\s*q=0(?:\.0*)?\s*(?:,|$)/i };
/** Whether an Accept-Encoding takes `enc`: named in it, and not refused (`gzip;q=0`; most headers have no q). */
const takes = (accept: string, enc: Encoding) => accept.includes(enc) && !(accept.includes("=") && REFUSED[enc].test(accept));
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * The static pages the build wrote (prerender()): fk/routes sends them after
 * their middleware, never as files of client/ (a guard would be passed by).
 */
function staticPages(statics: string) {
  if (!existsSync(join(statics, "manifest.json"))) return;
  const m = JSON.parse(readFileSync(join(statics, "manifest.json"), "utf8"));
  // each file's headers, made when first sent: a page's ETag (size and
  // time: a new build, a new tag), the compressed copies the build wrote
  const heads = new Map<string, { page: boolean; tag: string; encodings: Encoding[] }>();
  const head = (f: string) => {
    let h = heads.get(f);
    if (h === undefined) {
      const s = statSync(join(statics, f));
      const page = f.endsWith(".html");
      h = {
        page,
        tag: `W/"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`,
        encodings: (["br", "gzip"] as const).filter((enc) => existsSync(join(statics, f + EXT[enc]))),
      };
      heads.set(f, h);
    }
    return h;
  };
  // (each FK_ENDPOINT_FILES test written out: the build's constant folds it, and the minifier drops the code an app does not use)
  const sent: Record<string, unknown> = ((globalThis as any)[Symbol.for("fk.static")] = {
    pages: new Map(Object.entries(m.pages)),
    data: new Map(Object.entries(m.data)),
    send(f: string, request: Request, own?: Record<string, string>) {
      const h = head(f);
      // a page: kept by the browser, asked again (a 304 while the build is
      // the same); a navigation's data: never kept, as a rendered page's;
      // an endpoint's: the headers it answered with (a cache-control of its own kept), and a tag
      const headers: Record<string, string> = h.page
        ? { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", etag: h.tag }
        : process.env.FK_ENDPOINT_FILES === "1" && own !== undefined
          ? { "cache-control": "no-cache", ...own, etag: h.tag }
          : { "content-type": "application/json", "cache-control": "no-store" };
      if (h.encodings.length > 0) headers.vary = process.env.FK_ENDPOINT_FILES === "1" && own?.vary ? own.vary + ", accept-encoding" : "accept-encoding";
      if ((h.page || (process.env.FK_ENDPOINT_FILES === "1" && own !== undefined)) && fresh(request, h.tag)) return new Response(null, { status: 304, headers });
      const accept = request.headers.get("accept-encoding") ?? "";
      const enc = h.encodings.includes("br") && takes(accept, "br") ? "br" : h.encodings.includes("gzip") && takes(accept, "gzip") ? "gzip" : null;
      if (enc !== null) headers["content-encoding"] = enc;
      return new Response(Bun.file(join(statics, enc === null ? f : f + EXT[enc])), { headers });
    },
  });
  // an endpoint written once (paths = prerender()): its files; none, and that code is not in the server
  if (process.env.FK_ENDPOINT_FILES === "1") sent.files = new Map(Object.entries(m.files));
}

interface ClientFile {
  headers: Record<string, string>;
  variants: Partial<Record<Encoding, Record<string, string>>>;
}

/**
 * The client's files and public/, listed once (they do not change): a request
 * is looked up here, with no file system call for the others; public/'s with
 * an ETag (size and time), so a browser asks again and gets a 304.
 */
function clientFiles(dir: string, hashed: Set<string>): Map<string, ClientFile> {
  const names = new Set<string>();
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true }))
    if (e.isFile()) names.add("/" + join(e.parentPath ?? (e as any).path, e.name).slice(dir.length + 1).replaceAll("\\", "/"));
  const copy = (path: string, ext: string) => path.endsWith(ext) && names.has(path.slice(0, -3)) && COMPRESSIBLE.test(path.slice(0, -3));
  const files = new Map<string, ClientFile>();
  for (const path of names) {
    // a compressed copy is sent for its file, never by its own name
    if (copy(path, ".br") || copy(path, ".gz")) continue;
    const s = statSync(dir + path);
    const encodings = COMPRESSIBLE.test(path) ? (["br", "gzip"] as const).filter((enc) => names.has(path + EXT[enc])) : [];
    const tag = `${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}`;
    const headers: Record<string, string> = hashed.has(path) ? { "cache-control": IMMUTABLE } : { "cache-control": "no-cache", etag: `W/"${tag}"` };
    if (encodings.length > 0) headers.vary = "accept-encoding";
    const type = Bun.file(dir + path).type;
    const variants: ClientFile["variants"] = {};
    for (const enc of encodings)
      variants[enc] = { ...headers, "content-type": type, "content-encoding": enc, ...(headers.etag ? { etag: `W/"${tag}-${enc}"` } : {}) };
    files.set(path, { headers, variants });
  }
  return files;
}

// pages rendered per request, gzipped for a browser that takes it (the
// rest is compressed at build time). gzip at level 1: on a slow network a
// page of 30 kB paints as soon as at brotli 4, for half the CPU. A page
// rendered at once (no Suspense waiting) is compressed in one call; one that
// streams, each part as it is rendered (its shell is not held back for what
// follows). A page under a packet (1,400 bytes) is sent as it is.

// a page that fits in one packet (~1,460 bytes, the HTTP headers aside) is
// one packet compressed or not: compressing it costs ~10 µs for nothing
const SMALL = 1400;
const LATER = Symbol();
const later = () => new Promise<typeof LATER>((r) => setImmediate(() => r(LATER)));
const PAGE = Symbol.for("fk.page");
const START = Symbol.for("fk.start");
interface Start {
  lead: string;
  head: string;
}
// a page's start every request shares (its head before the page's own tags,
// its CSS there), compressed once per route: a gzip stream can be cut where
// a part ends (a sync flush), and each page is that part, then its rest
// compressed alone, its checksum carried on from the start's
const starts = new Map<string, { lead: string; size: number; deflated: Uint8Array; crc: number }>();
const GZIP = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff]);
const encoder = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
type Read = Awaited<ReturnType<ReadableStreamDefaultReader<Bytes>["read"]>>;

function gzipped(page: string | Bytes, start: Start | undefined): Bytes {
  const bytes = typeof page === "string" ? encoder.encode(page) : page;
  if (start === undefined) return Bun.gzipSync(bytes, { level: 1 });
  let s = starts.get(start.head);
  if (s === undefined || s.lead !== start.lead) {
    const head = encoder.encode(start.lead + start.head);
    s = { lead: start.lead, size: head.length, deflated: deflateRawSync(head, { level: 9, finishFlush: Z.Z_SYNC_FLUSH }), crc: crc32(head) };
    // (a head that changes on every request, from a server of one's own: not kept past a bound)
    if (starts.size < 1000) starts.set(start.head, s);
  }
  const rest = bytes.subarray(s.size);
  // (Bun's deflate: a whole stream, its last part as the gzip ends; ~8 µs
  // less than node:zlib's per page in a server)
  const tail = Bun.deflateSync(rest, { level: 1 });
  const out = new Uint8Array(GZIP.length + s.deflated.length + tail.length + 8);
  out.set(GZIP, 0);
  out.set(s.deflated, GZIP.length);
  out.set(tail, GZIP.length + s.deflated.length);
  const end = new DataView(out.buffer, out.length - 8);
  end.setUint32(0, crc32(rest, s.crc), true);
  end.setUint32(4, bytes.length >>> 0, true);
  return out;
}

// sync up to a body that must be read: a response passed as it is (an API
// route's JSON, a small page) stays off a promise, Bun's faster path
function compressed(request: Request, res: Response): Response | Promise<Response> {
  const body = res.body;
  // a page renderToResponse rendered whole, or a sitemap(): its body at hand, whatever its type
  const page = (res as any)[PAGE] as string | Bytes | undefined;
  if (body === null || res.headers.has("content-encoding") || (page === undefined && !(res.headers.get("content-type") ?? "").startsWith("text/html"))) return res;
  if (!takes(request.headers.get("accept-encoding") ?? "", "gzip")) return res;
  if (page !== undefined) {
    if (page.length < SMALL) return res;
    const h = new Headers(res.headers);
    h.append("vary", "accept-encoding");
    h.set("content-encoding", "gzip");
    return new Response(gzipped(page, (res as any)[START]), { status: res.status, statusText: res.statusText, headers: h });
  }
  return read(body as ReadableStream<Bytes>, res);
}

async function read(body: ReadableStream<Bytes>, res: Response): Promise<Response> {
  const headers = new Headers(res.headers);
  headers.append("vary", "accept-encoding");
  const reader = body.getReader();
  const parts: Bytes[] = [];
  let size = 0;
  for (;;) {
    const next = reader.read();
    const r = await Promise.race([next, later()]);
    // a part still on its way (a Suspense): streamed
    if (r === LATER) return streamed(parts, next, reader, res, headers);
    if (r.done) break;
    parts.push(r.value);
    size += r.value.length;
  }
  const all: Bytes = parts.length === 1 ? parts[0]! : Buffer.concat(parts);
  if (size < SMALL) return new Response(all, { status: res.status, statusText: res.statusText, headers });
  headers.set("content-encoding", "gzip");
  return new Response(Bun.gzipSync(all, { level: 1 }), { status: res.status, statusText: res.statusText, headers });
}

function streamed(
  parts: Bytes[],
  pending: Promise<Read>,
  reader: ReadableStreamDefaultReader<Bytes>,
  res: Response,
  headers: Headers,
): Response {
  const z = createGzip({ level: 1 });
  headers.set("content-encoding", "gzip");
  headers.delete("content-length");
  // each part flushed as it comes: the browser shows it at once
  const flush = () => new Promise<void>((ok) => z.flush(Z.Z_SYNC_FLUSH, () => ok()));
  const out = new ReadableStream<Uint8Array>({
    start(c) {
      z.on("data", (d: Buffer) => c.enqueue(new Uint8Array(d.buffer, d.byteOffset, d.byteLength)));
      z.on("end", () => c.close());
      z.on("error", (e) => c.error(e));
      (async () => {
        try {
          for (const p of parts) z.write(p);
          if (parts.length > 0) await flush();
          for (let r = await pending; !r.done; r = await reader.read()) {
            z.write(r.value);
            await flush();
          }
          z.end();
        } catch (e) {
          z.destroy(e as Error);
        }
      })();
    },
    cancel() {
      reader.cancel();
      z.destroy();
    },
  });
  return new Response(out, { status: res.status, statusText: res.statusText, headers });
}

/** Starts the app's server on PORT (3000) and HOST (every interface). */
export function serve({ handler, app, root, hashed, sockets }: BunServe): Bun.Server<any> {
  const dir = join(root, "client");
  staticPages(join(root, "static"));
  const files = clientFiles(dir, new Set(hashed));
  // sessions with the data in the cookie and no secret: an error now, not at the first sign-in
  app.checkSessions?.();
  // the work after() keeps running past a response: waited for before the process stops
  const pending = new Set<Promise<unknown>>();
  const waitUntil = (work: Promise<unknown>) => {
    pending.add(work);
    work.finally(() => pending.delete(work));
  };
  // its disk, its work after responses, and with sockets Bun's server for them, once it serves
  let platform: Platform = { disk, waitUntil };
  const port = process.env.PORT ?? "3000";
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error(`fk: PORT=${port}: fk expected a port number, 0 to 65535 (PORT=3000)`);
  const server = Bun.serve({
    port: Number(port),
    hostname: process.env.HOST ?? "0.0.0.0",
    // a build is production whatever NODE_ENV says: an error is a bare 500,
    // never Bun's development page (its stack, the files' paths and code)
    development: false,
    // an app with WebSockets: its connections' events
    websocket: (sockets === undefined ? undefined : { ...sockets.websocket, ...sockets.limits(app.routes ?? []) }) as Bun.WebSocketHandler<any>,
    fetch(request) {
      const url = request.url;
      const start = url.indexOf("/", url.indexOf("//") + 2);
      const end = url.indexOf("?", start);
      let path = end === -1 ? url.slice(start) : url.slice(start, end);
      if (path.includes("%"))
        try {
          path = decodeURIComponent(path);
        } catch {}
      // under the deploy base: a file's path without it (outside it, the app answers a 404)
      if (process.env.FK_BASE)
        path = path === process.env.FK_BASE || path.startsWith(process.env.FK_BASE + "/") ? path.slice(process.env.FK_BASE.length) || "/" : "";
      const f = files.get(path);
      if (f !== undefined) {
        let headers = f.headers;
        let file = path;
        // the compressed copy the browser takes: brotli, else gzip
        const v = f.variants;
        if (v.br !== undefined || v.gzip !== undefined) {
          const accept = request.headers.get("accept-encoding") ?? "";
          const enc = v.br !== undefined && takes(accept, "br") ? "br" : v.gzip !== undefined && takes(accept, "gzip") ? "gzip" : null;
          if (enc !== null) {
            headers = v[enc]!;
            file = path + EXT[enc];
          }
        }
        return headers.etag !== undefined && fresh(request, headers.etag)
          ? new Response(null, { status: 304, headers })
          : new Response(Bun.file(dir + file), { headers });
      }
      const res = handler(request, platform);
      return res instanceof Promise ? res.then((r) => compressed(request, r)) : compressed(request, res);
    },
  });
  if (sockets !== undefined) platform = { disk, waitUntil, ...sockets.platform(server) };
  app.serving?.(platform);
  // a promise the app left with nothing waiting for it (a mail sent without await), that fails: logged. Bun would end
  // the process, and one page's mistake every reader's server (#489). From here on: one failing as the server starts ends it
  process.on("unhandledRejection", (e) => console.error("fk: a promise nothing waited for failed (await it, or give it to after()):", e));
  // a container stopping (SIGTERM: Docker, Fly, Railway) or Ctrl-C: no new connection, the requests
  // being answered and the work after them finished, then out (the platform's own grace period is the
  // deadline: it kills what is still running); a second signal: out at once
  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(`fk: stopping (${pending.size} after() task${pending.size === 1 ? "" : "s"} running)`);
    await Promise.all([server.stop(), Promise.allSettled(pending)]);
    // (work started by the requests that were still being answered)
    while (pending.size > 0) await Promise.allSettled(pending);
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  console.log("fk → " + server.url);
  return server;
}

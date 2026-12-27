// fk/routes: file-based routing. The fk CLI scans `routes/` (see
// routes-scan.ts) and builds a server and a client from it; this is what
// they run.
//
//   routes/layout.tsx        a layout (reserved name): wraps its folder's pages
//   routes/index.tsx         /
//   routes/posts/[slug].tsx  /posts/:slug
//   routes/[...rest].tsx     anything else
//   routes/api/likes.ts      an endpoint: exports GET, POST… (no component)
//   routes/api/[...rest].ts  exports fetch: a router (Hono…) gets every request under /api
//   routes/chat/socket.ts    exports socket: a WebSocket's events, after the folder's middleware (the path is the room)
//   routes/admin/middleware.ts  runs first for every request under /admin (pages, their data, endpoints)
//   routes/error.tsx         what shows when a route below fails (a load's error(), an unknown path)
//
// A page or a layout may export `load`, which runs on the server only (the
// browser's build drops it, and what only it imports): its result is the
// component's `data`. On the server the page waits for its data and sends
// it with the page (a resource: hydration does not load it again); in the
// browser, a navigation fetches the next route's data and code, and keeps
// the page it leaves until both are there.
import { baseUrl, scriptUrl } from "./elements";
import { ErrorBoundary, FkElement, resolve, Status, type AnyComponent } from "./dom";
import { effect, memo, onCleanup, renderEffect, runWithContext, signal, untrack, readContext, type ContextKey, type ReadonlySignal } from "./reactive";
import { resource, shared, type Called, type Resource } from "./resource";
import { failedAhead, href, linkRoute, matched, matchPattern, navigate, otherDocuments, parse, Route, Router, routerBase, segments, specific, url, params, type Params, type ParamsOf, type Pattern, type RouteKey, type MaybeLazy, type Register, type RouteMap, type Segment, type To, type WithParams } from "./router";
import type { Json } from "./api";
import { errors, FILE, FN, limits, loading, MAX_SIZE, senders, serverFns } from "./fn";
import { BadBody, formBody, jsonBody, TooLarge, type Disk } from "./form-body";

export { server } from "./fn";

export { href, layoutTypes, viewTransitions, type ParamsOf, type RouteKey } from "./router";

/**
 * What `load` gets. `LoadArgs<"/posts/[slug]">`, the file's own key (its
 * path in routes/), types its parameters (`params.slug: string`): with fk's
 * types, a key that is no file is an error.
 */
export interface LoadArgs<K extends RouteKey = never> {
  params: ParamsOf<K>;
  url: URL;
  /** the request (on the server; a data request when navigating) */
  request: Request;
  /** what the middleware of the folders above this file returned (see MiddlewareArgs), typed by them */
  locals: LocalsOf<K>;
  /**
   * The data of a layout above this route, by its file's key
   * (`await parent("/posts/layout")`), typed by its load: that load runs once
   * per request, shared with the layout itself. A Response it gives (a
   * redirect) is thrown here too. Called late, the two loads run side by side.
   */
  parent<P extends RouteKey<"layout">>(key: P): Promise<LoadedOf<P>>;
}

/**
 * A page's or a layout's props: `PageProps<typeof load>` (its data and its
 * parameters from its load), or `PageProps<"/posts/[slug]">` for one
 * without a load. A Response the load returns (a redirect) is not data.
 */
export interface PageProps<L extends ((args: never) => unknown) | RouteKey = () => undefined> {
  /** as it reaches the browser: JSON (a Date a string, see Json) */
  data: L extends (args: never) => infer D ? Wired<Exclude<Awaited<D>, Response>> : undefined;
  params: L extends string ? ParamsOf<L> : L extends (args: { params: infer P }) => unknown ? (unknown extends P ? Params : P) : Params;
  children?: any;
}

/**
 * The data a route file's `load` gives, by its key (`DataOf<"/posts/layout">`),
 * as the browser gets it (JSON: a Date is a string); undefined without a
 * load. A Response it returns (a redirect) is not data.
 */
export type DataOf<K extends RouteKey> = Wired<LoadedOf<K>>;

/** What a route file's `load` returns, on the server (not yet sent: a Date is a Date); what `parent()` gives. */
type LoadedOf<K extends RouteKey> = RouteMap[K & keyof RouteMap] extends { module: { load: (...args: never[]) => infer D } }
  ? Exclude<Awaited<D>, Response>
  : undefined;

/** A value as it crosses the network (JSON, see Json); `unknown` and `any` as they are. */
type Wired<T> = unknown extends T ? T : Json<T>;

/** The layouts around a component, the nearest first: each one's folder and data (see layoutData; what the hook needs is made there, so apps without it carry little). */
interface LayoutScope {
  dir: string[];
  read: () => unknown;
  up: LayoutScope | null;
}

const LayoutContext: ContextKey<LayoutScope | null> = { id: /* @__PURE__ */ Symbol("fk.layout"), defaultValue: null };

/**
 * The data of a layout around this component, by its file's key
 * (`layoutData("/posts/layout")` in a page under routes/posts/), as a
 * signal: typed by that layout's load, the same data its own props get (no
 * second request). With fk's types, a key that is no layout is an error; at
 * runtime, a layout that is not around the component throws.
 */
export function layoutData<K extends RouteKey<"layout">>(key: K): ReadonlySignal<DataOf<K>> {
  const around: string[] = [];
  for (let s = readContext(LayoutContext); s !== null; s = s.up) {
    const at = "/" + [...s.dir, "layout"].join("/");
    if (at === key) {
      const read = s.read as () => DataOf<K>;
      return { get value() { return read(); }, peek: () => untrack(read) };
    }
    around.push(at);
  }
  throw new Error(`layoutData(${JSON.stringify(key)}): no such layout around this component (around it: ${around.length > 0 ? around.join(", ") : "none"})`);
}

/** What middleware passes on: the fields each returned, merged (the inner one wins). */
export type Locals = Record<string, unknown>;

/**
 * What a folder's `middleware.ts` gets (`MiddlewareArgs<"/admin/middleware">`):
 * the request, its route's parameters, and what the middleware of the
 * folders above returned (`locals`). It runs before every request under its
 * folder; a Response it throws or returns is the answer (a redirect, a 401),
 * and an object it returns is in the `locals` of everything under it.
 */
export interface MiddlewareArgs<K extends RouteKey<"middleware"> = never> {
  params: ParamsOf<K>;
  url: URL;
  request: Request;
  locals: LocalsOf<K>;
  /**
   * Runs `fn` on the way out, with the request's answer: set a cookie or a
   * header on it, time it, or return another Response to replace it. Given
   * the error too when the route threw (the response a 500 then; the error
   * goes on unless `fn` returns a Response). The innermost middleware's
   * first; a streamed page's before its body is sent.
   */
  onResponse(fn: OnResponse): void;
}

/** What `onResponse` runs: the answer (its headers can be changed), and the error the route threw, if any. */
export type OnResponse = (response: Response, error?: unknown) => Response | void | Promise<Response | void>;

/** What a middleware file returns, as locals (nothing for a Response or no value). */
type LocalsFrom<M> = RouteMap[M & keyof RouteMap] extends { module: { default: (...args: never[]) => infer R } }
  ? Exclude<Awaited<R>, Response | void | undefined | null>
  : never;
type Merged<L> = L extends readonly [infer H, ...infer T] ? ([LocalsFrom<H>] extends [never] ? {} : LocalsFrom<H>) & Merged<T> : {};

/**
 * The locals of a route file, by its key (`LocalsOf<"/admin/users">`): what
 * the middleware of the folders above it return, merged; `{}` with none.
 */
export type LocalsOf<K extends string> = [K] extends [never]
  ? Locals
  : string extends K
    ? Locals
    : RouteMap[K & keyof RouteMap] extends { middleware: infer L } ? { [P in keyof Merged<L>]: Merged<L>[P] } : {};

/** What an endpoint's handler gets: what `load` gets but parent (an endpoint has no layout) (`HandlerArgs<"/api/posts/[slug]">`). */
export type HandlerArgs<K extends RouteKey = never> = Omit<LoadArgs<K>, "parent">;

/** A Response whose JSON body is `T` and status `S`, for the caller's types (see error and fk/api). */
export interface TypedResponse<T, S extends number> extends Response {
  readonly status: S;
  json(): Promise<T>;
}

/**
 * A JSON response with a status, its body typed for the caller:
 * `return error({ code: "AUTH" }, 401)` in an endpoint, and `api.get` gives
 * `{ code: string }` when the status is 401. Returned, it is typed; thrown,
 * it is sent the same, but TypeScript does not type what is thrown. Its
 * headers as a third argument: `error({ tag: "BUSY" }, 503, { headers: { "retry-after": "5" } })`.
 */
export const error = <const T, const S extends number>(body: T, status: S, init?: { headers?: HeadersInit }): TypedResponse<T, S> => {
  const res = Response.json(body, { status, headers: init?.headers }) as TypedResponse<T, S>;
  errors.set(res, body);
  return res;
};

/**
 * A redirect (302) to a page, by key and `params` like `href`, or to any
 * path or URL: `return redirect("/login")` from a load, a middleware, an
 * endpoint or a server function (thrown from a helper they call). On the
 * server the response is sent as it is; in a navigation the router goes
 * there instead.
 */
export function redirect<T extends string>(to: To<T>, ...options: WithParams<T>): Response {
  const location = href<string>(to, ...(options as unknown as []));
  // (a navigation goes there in the page, a static build writes it as a link: never code)
  if (scriptUrl("href", location))
    throw new Error(`redirect(${JSON.stringify(location.length > 60 ? location.slice(0, 60) + "…" : location)}): fk expected a path or a URL to send the reader to, and found a javascript: URL (one from data would run as code)`);
  // (an app's absolute path under the deploy base and the request's locale prefix, once: href() adds
  // them only where a router renders; a navigation's router then finds it under its base already)
  const s = i18n !== undefined ? scope?.getStore() : undefined;
  const base = s !== undefined ? localeBase(s.request) : BASE;
  return new Response(null, { status: 302, headers: { location: asHeader(base !== "" ? baseUrl(base, "href", location) : location) } });
}

/**
 * A URL as a header carries it: what is not printable ASCII (a space, `é`,
 * `日本`) percent-encoded as UTF-8, as a browser encodes a link; the rest,
 * a `%2B` already there too, as written. A header holds bytes: `日本` as is
 * throws, and `é` is sent as one Latin-1 byte, which a browser reads as
 * broken UTF-8.
 */
const asHeader = (url: string) => url.replace(/[^\x21-\x7e]+/g, (c) => encodeURI(c.toWellFormed()));

/**
 * What an `error.tsx` gets: the status of what failed and its body, what
 * `error(body, status)` was given (`ErrorProps<{ message: string }>` types
 * it); `undefined` for an unknown path (404) or an Error thrown (500: its
 * message stays in the server's log).
 */
export interface ErrorProps<B = unknown> {
  status: number;
  body: B | undefined;
}

/**
 * An endpoint's handler: a Response, or data sent as JSON (`undefined`: 204
 * No Content).
 */
export type Handler = { bivariance(args: HandlerArgs): unknown }["bivariance"];

/** A route module: a page's or a layout's component and, maybe, its `load`; an endpoint's handlers; a middleware's function; an error page's component. */
export interface RouteModule {
  /** a page's, a layout's or an error page's component; a middleware's function */
  default?: AnyComponent;
  // a method's parameter is bivariant: a load typed by its key's params fits
  load?(args: LoadArgs): unknown;
  GET?: Handler;
  POST?: Handler;
  PUT?: Handler;
  PATCH?: Handler;
  DELETE?: Handler;
  HEAD?: Handler;
  OPTIONS?: Handler;
  /** a router's handler (Hono's `app.fetch`…): every request under the file's path, unchanged (its WebSockets: a socket file of their own) */
  fetch?: (request: Request) => Response | Promise<Response>;
  /** a WebSocket's events, for a connection to the file's path (see Socket) */
  socket?: Socket<any>;
  /** sites (origins) whose writes this endpoint (or router) accepts besides its own; `"*"`: any */
  origins?: readonly string[] | "*";
}

/** A route file, as the CLI writes the manifest (see routes-scan.ts). */
export interface RouteEntry {
  id: string;
  kind: "page" | "layout" | "endpoint" | "middleware" | "error";
  /** its folder's segments, as patterns ("posts", "[slug]") */
  dir: string[];
  /** a page's own segment ("" for index, "[slug]", "[...rest]") */
  seg: string;
  /** whether it exports load */
  load: boolean;
  /** a page left out of pages() (a sitemap): its own JSX asks not to be indexed, or its load only redirects (read from its code, see routes-scan.ts) */
  noindex?: boolean;
  /** in the browser's manifest: a page without a load, under a middleware. A navigation to it asks the server all the same, for the middleware's answer (see routes-scan.ts) */
  guarded?: boolean;
  /** the module (the server imports them all), or its import (the browser loads it when needed) */
  mod: RouteModule | (() => Promise<RouteModule>);
}

/** The modules the browser has loaded, by route id. */
const mods = new Map<string, RouteModule>();
/**
 * What a route's data depends on: a page's, its path and query; a layout's,
 * its folder's part of the path ("/", "/posts", "/users/42"), so a layout's
 * load runs again only when that part changes, not on every navigation
 * under it.
 */
function dataKey(e: RouteEntry, path: string): string {
  // in the browser, a location's path (with the router's base: the deploy base, a locale's
  // prefix) and the router's (without) are one key: the path as the routes see it
  const base = typeof window !== "undefined" ? routerBase() : "";
  // ("/pt/x", "/pt", "/pt?q" under "/pt"; "/pt-guide" is a path of its own)
  if (base !== "" && path.startsWith(base) && "/?".includes(path[base.length] ?? "/")) path = "/" + path.slice(base.length).replace(/^\//, "");
  if (e.kind === "page") return path;
  const segs = path.split("?")[0]!.split("/").filter(Boolean);
  return "/" + segs.slice(0, e.dir.length).join("/");
}

/** Whether route `e` renders at `pathname` (a page: its pattern matches; a layout, an error page: the path is in its folder). */
const covers = (e: RouteEntry, pathname: string) => matchPattern(patternOf(e), segments(pathname), e.kind !== "page") !== null;

/** A load that threw at once, kept so every caller in the request throws it again. */
class Thrown {
  constructor(readonly error: unknown) {}
}

/** On the server, a request's loads by route id: each runs once, shared by the route and the routes below it (parent); its middleware's runs too. */
const loads = new WeakMap<Request, Map<string, unknown>>();
const runs = (request: Request) => {
  let done = loads.get(request);
  if (done === undefined) loads.set(request, (done = new Map()));
  return done;
};

// frozen: shared by every request, a load cannot write into it
const NONE: Locals = /* @__PURE__ */ Object.freeze({});

/** The middleware files above route file `e` (their folders hold its own), the outermost first (once per file). */
const above = new WeakMap<RouteEntry, RouteEntry[]>();
function middlewareOf(routes: RouteEntry[], e: RouteEntry): RouteEntry[] {
  let m = above.get(e);
  if (m === undefined)
    above.set(
      e,
      (m = routes
        .filter((r) => r.kind === "middleware" && r !== e && r.dir.length <= e.dir.length && r.dir.every((d, i) => d === e.dir[i]))
        .sort((a, b) => a.dir.length - b.dir.length)),
    );
  return m;
}

/**
 * Runs middleware `mws` (the outermost first) for `request`, each once per
 * request whoever asks (the page, its data, a load, parent()): each gets the
 * locals of those before it. Resolves with the locals after the last; a
 * Response one throws or returns rejects it.
 */
function localsOf(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<Locals> {
  const done = runs(request);
  let p: Promise<Locals> = Promise.resolve(NONE);
  for (const m of mws) {
    let q = done.get("m" + m.id) as Promise<Locals> | undefined;
    if (q === undefined) {
      q = p.then(async (locals) => {
        const fn = (m.mod as RouteModule).default as unknown as (args: MiddlewareArgs) => unknown;
        const out = await inScope(locals, request, () => fn({ params, url, request, locals, onResponse: (f: OnResponse) => responseFns(done).push(f) } as MiddlewareArgs));
        if (out instanceof Response) throw out;
        const next = out == null ? locals : { ...locals, ...(out as Locals) };
        // for a load that reads them at once
        done.set("=" + m.id, next);
        return next;
      });
      done.set("m" + m.id, q);
    }
    p = q;
  }
  return p;
}

/** A request's onResponse callbacks, in the order registered (the outermost middleware's first). */
const responseFns = (done: Map<string, unknown>) => {
  let fns = done.get("after") as OnResponse[] | undefined;
  if (fns === undefined) done.set("after", (fns = []));
  return fns;
};

/** fk dev: an error the router caught in the browser, its error page shown instead, given to the relay (src/dev-relay.ts sets the hook): whether it took it. */
function devCaught(error: unknown): boolean {
  const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devCaught")];
  if (typeof hook !== "function") return false;
  hook(error);
  return true;
}

/** fk dev: an error caught while a request is answered, for its overlay (bin/fk.ts sets the hook; none elsewhere). */
function devError(error: unknown): void {
  const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")];
  if (typeof hook === "function") hook(error);
}

/**
 * An error caught while answering, logged: in fk dev, its hook writes it in
 * the terminal as the overlay shows it (the request, the app's file and line,
 * its frames: see src/dev-log.ts) and shows it on the page; elsewhere (a
 * build's server, a test), the server's log as it is (`label` before it).
 */
export function logError(error: unknown, label?: string): void {
  const hook = process.env.NODE_ENV !== "production" ? (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")] : undefined;
  if (typeof hook === "function") hook(error);
  else if (label !== undefined) console.error(label, error);
  else console.error(error);
}

/**
 * On the server, the answer to `request` once `out` settles: as it is when
 * no middleware called onResponse; otherwise given to each callback, the
 * innermost first, with headers that can be changed (a copy of the
 * Response), and replaced by a Response one returns. An error thrown is
 * given as a 500 with the error; it goes on unless a callback replaced it.
 */
export async function respond(request: Request, out: Promise<Response>): Promise<Response> {
  let res: Response;
  let error: unknown;
  let failed = false;
  try {
    res = await out;
  } catch (e) {
    if (e instanceof Response) res = e;
    else {
      failed = true;
      error = e;
      if (process.env.NODE_ENV !== "production") devError(e);
      res = new Response("Internal Server Error", { status: 500 });
    }
  }
  // its session's writes (its store's) before the cookies they set
  try {
    await sessionWrites(request);
  } catch (e) {
    failed = true;
    error = e;
    res = new Response("Internal Server Error", { status: 500 });
  }
  // the cookies its middleware, loads and handlers set (a failure's 500 too)
  res = withCookies(request, res);
  const fns = loads.get(request)?.get("after") as OnResponse[] | undefined;
  if (fns === undefined) {
    if (failed) throw finish === undefined ? error : finish(request, null, error);
    return finish === undefined ? own(request, res) : finish(request, own(request, res));
  }
  // a redirect's or a fetch's headers are immutable
  res = copy(res);
  for (let i = fns.length - 1; i >= 0; i--) {
    const next = await fns[i]!(res, error);
    if (next instanceof Response) {
      res = next === res ? res : new Response(next.body, { status: next.status, statusText: next.statusText, headers: next.headers });
      // handled: the callbacks outside see the new answer, no error
      failed = false;
      error = undefined;
    }
  }
  if (failed) throw finish === undefined ? error : finish(request, null, error);
  return finish === undefined ? own(request, res) : finish(request, own(request, res));
}

/** The step that starts after()'s work, set by its first call (an app that never imports after() carries none of it). */
let finish: typeof afterwards | undefined;

/** Each request's after() work, in the order it was asked for. */
const laterWork = /* @__PURE__ */ new WeakMap<Request, { locals: Locals; fn: () => unknown }[]>();

/**
 * Runs `fn` once the response is sent, whole (a streamed page's last part
 * too): a log, an e-mail, an analytics call the reader does not wait for.
 * Called while a request is answered (a middleware, a load, an endpoint, a
 * server function). The platform keeps it running past the response (Bun:
 * its process, which waits for it before it stops; Cloudflare and Vercel:
 * their waitUntil); its locals and the request's cookies() to read are
 * there. Several run together, started in the order asked; an error is
 * logged (fk dev's overlay), never sent to the reader.
 */
export function after(fn: () => unknown): void {
  const s = fnScope().getStore();
  if (s === undefined)
    throw new Error(
      "after(): no request being answered. fk expected it in a middleware, a load, an endpoint or a server function (the work then runs once their response is sent); found none: at a module's top, or in work already running after a response.",
    );
  finish ??= afterwards;
  let work = laterWork.get(s.request);
  if (work === undefined) laterWork.set(s.request, (work = []));
  work.push({ locals: s.locals, fn });
}

/** The request's after() work, started once `res` is sent (its body read to its end), kept running by the platform; `res` returned (null: `error` returned, to be thrown). */
function afterwards<T extends Response | null>(request: Request, res: T, error?: unknown): T extends null ? unknown : Response {
  const work = laterWork.get(request);
  if (work === undefined) return (res ?? error) as never;
  laterWork.delete(request);
  // given to the platform now (a Worker's waitUntil is called while the request is answered), begun once the response is sent
  let begin!: () => void;
  const begun = new Promise<void>((r) => (begin = r));
  const settled = begun
    .then(() =>
      Promise.allSettled(
        work.map(({ locals, fn }) =>
          // (in the request's scope: its locals, its cookies to read; a cookie set says the response is gone)
          fnScope().run({ locals, request, after: true }, async () => fn()),
        ),
      ),
    )
    .then((results) => {
      for (const r of results)
        if (r.status === "rejected") {
          logError(r.reason, "after():");
        }
    });
  platformNow?.waitUntil?.(settled);
  const body = res?.body;
  // a page rendered whole, a JSON, no body: sent as soon as the server has it
  if (res === null || body == null || (res as unknown as Record<symbol, unknown>)[PAGE] !== undefined) {
    setTimeout(begin, 0);
    return (res ?? error) as never;
  }
  // a streamed one: once its last part is read (or the reader left)
  const reader = body.getReader();
  const out = new ReadableStream({
    async pull(c) {
      const r = await reader.read().catch((e) => {
        begin();
        throw e;
      });
      if (r.done) {
        c.close();
        begin();
      } else c.enqueue(r.value);
    },
    cancel(reason) {
      begin();
      return reader.cancel(reason);
    },
  });
  return new Response(out, { status: res.status, statusText: res.statusText, headers: res.headers }) as never;
}

/** A page rendered whole: its body and its shared start, for a server that compresses it (see renderToResponse). */
const PAGE = Symbol.for("fk.page");
const START = Symbol.for("fk.start");

/** A Response with headers of its own (they can change), the same body: a page rendered whole stays one. */
function copy(res: Response): Response {
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
  const from = res as unknown as Record<symbol, unknown>;
  const to = out as unknown as Record<symbol, unknown>;
  if (from[PAGE] !== undefined) to[PAGE] = from[PAGE];
  if (from[START] !== undefined) to[START] = from[START];
  return out;
}

/**
 * A page rendered with a form's result is one user's (what they typed):
 * `no-store`, whatever the page or a callback set, so no cache keeps it for
 * another visitor.
 */
function own(request: Request, res: Response): Response {
  if (loads.get(request)?.get(FLASH) != null) res.headers.set("cache-control", "no-store");
  return res;
}

/** The middleware's answer for a request (a Response one gave: a redirect, a 401), or null to go on. */
async function stopped(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<Response | null> {
  if (mws.length === 0) return null;
  try {
    await localsOf(mws, params, url, request);
    return null;
  } catch (err) {
    if (err instanceof Response) return err;
    throw err;
  }
}

/** Whether a manifest has middleware (once per manifest). */
const guarded = new WeakMap<RouteEntry[], boolean>();

/**
 * On the server, before a page is rendered: runs the middleware of the
 * folders above the page that answers the request. Gives the Response one
 * gave (a redirect, a 401), or null: render the page (its loads get the
 * locals). A navigation's data and endpoints run theirs themselves.
 */
export async function middlewareResponse(routes: RouteEntry[], request: Request): Promise<Response | null> {
  let has = guarded.get(routes);
  if (has === undefined) guarded.set(routes, (has = routes.some((e) => e.kind === "middleware")));
  if (!has) return null;
  const url = new URL(request.url);
  const found = findPage(routes, url.pathname);
  return found === null ? null : stopped(middlewareOf(routes, found.page), found.params, url, request);
}

/** On the server, what failed while a request's page rendered, and the route file whose load it was (null: something else threw); see rendered. */
const failedOn = new WeakMap<Request, { error: unknown; route: RouteEntry | null }>();
/** On the server, the errors of the loads that failed while the request's page rendered, each with its route. */
const failedRoute = new WeakMap<Request, Map<unknown, RouteEntry>>();
/** On the server, a request's page being streamed: what answers a failure once its start is sent (see pageResponse). */
const late = new WeakMap<Request, (error: unknown) => Promise<Response>>();
/** The same, for fk/server (undefined: a request pageResponse does not answer). */
export const lateAnswer = (request: Request) => late.get(request);
/** Requests for a path outside a prerender() list with `only`: a 404 (see staticResponse). */
const unlisted = new WeakSet<Request>();

/**
 * Runs middleware `mws` for `request`: null, or what one threw or returned
 * (a Response, an error) and which it was.
 */
async function guard(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<[unknown, RouteEntry] | null> {
  if (mws.length === 0) return null;
  try {
    await localsOf(mws, params, url, request);
    return null;
  } catch (err) {
    const done = runs(request);
    return [err, mws.find((m) => !done.has("=" + m.id))!];
  }
}

/**
 * On the server, a page's answer: its middleware first (a redirect it
 * gives is the answer), its static file if the build wrote one, else
 * `render()`. When something fails (a load's or a middleware's error(), an
 * Error, an unknown path), the page is rendered again with the nearest
 * error page in place of what failed (`render(failure)`), with its status;
 * none: a plain page with the status. An error page renders inside the
 * layouts above it that ran: one whose load failed, or behind the
 * middleware that failed, is not rendered (nor any below it), and the next
 * error page up shows it. A failure once the page's start is streamed gets
 * the same page, which fk/server puts in place of the one sent (`late`); its
 * status is the one sent.
 */
export async function pageResponse(routes: RouteEntry[], request: Request, render: (failure?: RouteFailure) => Promise<Response>): Promise<Response> {
  const found = pageOf(routes, request);
  // the URL parsed when a middleware or an error page needs it
  let u: URL | undefined;
  const url = () => (u ??= new URL(request.url));
  // what failed, and where: a page, a layout or a middleware (null: an unknown path, a 404)
  let fail: [unknown, RouteEntry | null] | null = null;
  if (found !== null) {
    const mws = middlewareOf(routes, found.page);
    fail = mws.length === 0 ? null : await guard(mws, found.params, url(), request);
    if (fail === null) {
      const s = await staticResponse(routes, request);
      if (s !== null) return s;
      if (!unlisted.has(request)) {
        // (a page written by the build: its failure is the build's)
        const build = runs(request).get("build") === true;
        late.set(request, async (e) => {
          if (build) throw e;
          return failurePage(routes, request, render, found, [e, failedRoute.get(request)?.get(e) ?? found.page]);
        });
        const res = await rendered(request, render);
        if (!failedOn.has(request)) {
          // a redirect and a status are the load's: redirect() and error(), not a
          // <Navigate> or a <Status> rendered (fk/server's, for a server of one's own)
          const navigates = navigated.has(res!);
          if (redirects(res) && !navigates) {
            // fk dev: what a sitemap listing this page should hear (a redirect; a noindex from outside the page's file)
            if (process.env.NODE_ENV !== "production") devSeen(request, res!, found.page);
            return res!;
          }
          fail = [navigates ? navigateError(found.page, res!) : new Error(`routes${keyOf(found.page)}: <Status code={${res!.status}} /> in routes/ is not read: give the status from the page's load, \`return error(body, ${res!.status})\`, and its folder's error.tsx shows it`), found.page];
        } else {
          const f = failedOn.get(request)!;
          fail = [f.error, f.route ?? found.page];
        }
      }
    }
  }
  return failurePage(routes, request, render, found, fail);
}

/** What pageResponse answers for what failed (`before`: the failure whose error page was being shown when this one came, streamed). */
async function failurePage(
  routes: RouteEntry[],
  request: Request,
  render: (failure?: RouteFailure) => Promise<Response>,
  found: ReturnType<typeof pageOf>,
  fail: [unknown, RouteEntry | null] | null,
  before?: { props: ErrorProps; blocked: string[][]; tried: Set<string> },
): Promise<Response> {
  let u: URL | undefined;
  const url = () => (u ??= new URL(request.url));
  if (fail !== null && redirects(fail[0])) {
    if (process.env.NODE_ENV !== "production" && found !== null) devSeen(request, fail[0] as Response, found.page);
    return fail[0] as Response;
  }
  const error = fail?.[0] ?? null;
  if (error !== null && !(error instanceof Response)) logError(error);
  const props: ErrorProps = before !== undefined ? before.props : error === null ? { status: 404, body: undefined } : error instanceof Response ? { status: error.status, body: parsed(await error.text()) } : { status: 500, body: undefined };
  // the folders whose layouts are not rendered (a failed one's, a failed middleware's), the error pages tried
  const blocked = before?.blocked ?? [];
  const tried = before?.tried ?? new Set<string>();
  const from = fail?.[1] ?? null;
  if (from !== null && from.kind !== "page") blocked.push(from.dir);
  for (;;) {
    const at = errorPage(routes, url().pathname, found?.page ?? null, blocked, tried);
    if (at === null) return plainError(props.status);
    tried.add(at.e.id);
    // a path no page takes: the middleware above its error page, first
    if (found === null) {
      const g = await guard(middlewareOf(routes, at.e), at.params, url(), request);
      if (g !== null) {
        if (redirects(g[0])) return g[0] as Response;
        if (!(g[0] instanceof Response)) logError(g[0]);
        Object.assign(props, g[0] instanceof Response ? { status: g[0].status, body: parsed(await g[0].text()) } : { status: 500, body: undefined });
        blocked.push(g[1].dir);
        continue;
      }
    }
    // (failing too once its start is streamed: the next one up)
    late.set(request, (e) => failurePage(routes, request, render, found, [e, failedRoute.get(request)?.get(e) ?? null], { props, blocked, tried }));
    const res = await rendered(request, () => render({ at: at.e.id, ...props }));
    const f = failedOn.get(request);
    if (f === undefined && navigated.has(res!)) {
      logError(navigateError(at.e, res!));
      return plainError(props.status);
    }
    if (f === undefined) return res!;
    if (redirects(f.error)) return f.error as Response;
    logError(f.error);
    // a layout above it failed: the next error page up
    if (f.route !== null) blocked.push(f.route.dir);
  }
}

/**
 * fk dev: a page's answer a sitemap should not list, though fk could not read
 * it in the page's file: a redirect, or a noindex meta from a layout or a
 * component (in a page rendered whole). Warned about at once if a sitemap
 * already listed the path, else when one does (sitemap()).
 */
function devSeen(request: Request, res: Response, page: RouteEntry): void {
  let why: string;
  let fix: string;
  if (res.status >= 300 && res.status < 400) {
    why = `answered a redirect (to ${res.headers.get("location")})`;
    fix = "have its load return redirect() at once (export const load = () => redirect(…)), which fk reads in the page's code and leaves out of pages()";
  } else {
    // (a page rendered whole: its body under fk.page, a string or its bytes; one still streaming its Suspense, not read)
    const body = (res as unknown as Record<symbol, unknown>)[PAGE];
    if (page.noindex === true || body === undefined) return;
    const html = typeof body === "string" ? body : body instanceof Uint8Array ? new TextDecoder().decode(body) : "";
    if (!NOINDEX.test(html)) return;
    why = 'renders <meta name="robots" content="noindex"> from outside its file (a layout, a component)';
    fix = `write the meta in routes${keyOf(page)}'s own file, which fk reads and leaves out of pages()`;
  }
  // as pages() writes it: no base, no locale's prefix
  let path = new URL(request.url).pathname;
  if (BASE !== "" && path.startsWith(BASE)) path = path.slice(BASE.length) || "/";
  if (i18n !== undefined) path = underLocale(path)[1];
  const message = `\x1b[33mfk\x1b[0m sitemap(): ${path} ${why} in fk dev, and a sitemap lists pages for search engines to index: ${fix}, or leave the path out of sitemap()'s list`;
  if (sitemapped.has(path)) console.warn(message);
  else seen.set(path, message);
}

/** The page that answers a request (its path read without parsing the whole URL), found once for it (pageResponse, routeHead). */
const pageFound = new WeakMap<Request, { page: RouteEntry; params: Params } | null>();
function pageOf(routes: RouteEntry[], request: Request): { page: RouteEntry; params: Params } | null {
  let found = pageFound.get(request);
  if (found === undefined) {
    const href = request.url;
    const start = href.indexOf("/", href.indexOf("//") + 2);
    const end = href.indexOf("?", start);
    pageFound.set(request, (found = findPage(routes, start === -1 ? "/" : end === -1 ? href.slice(start) : href.slice(start, end))));
  }
  return found;
}

/**
 * `render()`, and what it ended with: its answer, or what failed (in
 * failedOn: the Response thrown it gave back, or the error it threw). A
 * pass that threw while its data was on its way, then rendered, did not fail.
 */
async function rendered(request: Request, render: () => Promise<Response>): Promise<Response | undefined> {
  failedOn.delete(request);
  failedRoute.delete(request);
  let res: Response;
  const at = () => failedRoute.get(request)?.get(error) ?? null;
  let error: unknown;
  try {
    res = await render();
  } catch (e) {
    error = e;
    failedOn.set(request, { error, route: at() });
    return undefined;
  }
  // a load's error() (renderToResponse gives back the Response thrown, as the answer)
  error = res;
  const route = at();
  if (route !== null) failedOn.set(request, { error, route });
  return res;
}

/**
 * The error page for what failed at `path` (in `page`'s folders, or a path
 * no page takes), the nearest, whose layouts are not in a blocked folder;
 * and its folder's parameters.
 */
function errorPage(routes: RouteEntry[], path: string, page: RouteEntry | null, blocked: string[][], tried: Set<string>): { e: RouteEntry; params: Params } | null {
  const ss = segments(path);
  const under = (dir: string[], d: string[]) => dir.length >= d.length && d.every((x, i) => x === dir[i]);
  let best: { e: RouteEntry; params: Params; pattern: Segment[] } | null = null;
  for (const e of routes) {
    if (e.kind !== "error" || tried.has(e.id)) continue;
    // its layouts (its folder's and above): none in a blocked folder
    if (routes.some((l) => l.kind === "layout" && under(e.dir, l.dir) && blocked.some((b) => under(l.dir, b)))) continue;
    let params: Params | null;
    if (page !== null) params = under(page.dir, e.dir) ? (matchPattern(patternOf(e), ss, true) ?? {}) : null;
    else params = matchPattern(patternOf(e), ss, true);
    if (params === null) continue;
    // the nearest: the deepest folder (for a path no page takes, as the router ranks its 404 routes)
    const pattern = parse([...e.dir, "[...notFound]"].join("/"));
    if (best === null || (page !== null ? e.dir.length > best.e.dir.length : specific(pattern, best.pattern) < 0)) best = { e, params, pattern };
  }
  return best;
}

/** The answer when no error page shows what failed: its status, as a page. */
function plainError(status: number): Response {
  const text = statusLine(status);
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${text}</title></head><body><h1>${text}</h1></body></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
/** A status as a page with nothing better says it: "404 Not Found". */
export const statusLine = (status: number): string => `${status} ${STATUS[status] ?? "Error"}`;
const STATUS: Record<number, string> = { 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 410: "Gone", 422: "Unprocessable Content", 429: "Too Many Requests", 500: "Internal Server Error", 503: "Service Unavailable" };

/** A layout's key: "/posts/layout" for routes/posts/layout.tsx. */
const layoutKey = (e: RouteEntry) => "/" + [...e.dir, "layout"].join("/");

/** What runs a route's load on the server: serverLoad, which fk's server passes to FileRouter (`load`). */
type Loader = typeof serverLoad;

/**
 * Runs route `e`'s load for `request` (on the server), once: a second call,
 * from a page's parent() or another render pass, gets the same result. fk's
 * generated server passes it to FileRouter (`load`), so the browser's bundle,
 * which never imports it, carries none of it.
 */
export function serverLoad(routes: RouteEntry[], e: RouteEntry, params: Params, url: URL, request: Request): unknown {
  const done = runs(request);
  if (done.has(e.id)) {
    const v = done.get(e.id);
    if (v instanceof Thrown) throw v.error;
    return v;
  }
  let out: unknown;
  // (in the request's scope: a server function it calls reads its locals)
  const run = (locals: Locals) => {
    // (a server function it calls is where a page's data belongs: no hint, see fn.ts)
    loading.n++;
    try {
      return inScope(locals, request, () => (e.mod as RouteModule).load!({ params, url, request, locals, parent: (key: string) => parentData(routes, e, key, params, url, request) } as LoadArgs));
    } finally {
      loading.n--;
    }
  };
  try {
    // its middleware's locals: already there (fk's server runs the middleware
    // first), else the load waits for them; a Response one gives is thrown
    const mws = middlewareOf(routes, e);
    const now = mws.length === 0 ? NONE : (done.get("=" + mws[mws.length - 1]!.id) as Locals | undefined);
    out = now !== undefined ? run(now) : localsOf(mws, params, url, request).then(run);
  } catch (err) {
    done.set(e.id, new Thrown(err));
    throw err;
  }
  done.set(e.id, out);
  return out;
}

/** What parent(key) gives route `e`: the data of a layout above it, its load run once for the request. */
async function parentData(routes: RouteEntry[], e: RouteEntry, key: string, params: Params, url: URL, request: Request): Promise<unknown> {
  // the layouts above e: their folders hold its own (a layout is not above itself)
  const above = routes.filter((r) => r.kind === "layout" && r !== e && r.dir.length <= e.dir.length && r.dir.every((d, i) => d === e.dir[i]));
  const layout = above.find((r) => layoutKey(r) === key);
  if (layout === undefined)
    throw new Error(`parent(${JSON.stringify(key)}): no such layout above this route (above it: ${above.length > 0 ? above.map(layoutKey).join(", ") : "none"})`);
  if (!layout.load) return undefined;
  const data = await serverLoad(routes, layout, params, url, request);
  // a redirect the layout returned: this route goes there too
  if (data instanceof Response) throw data;
  return data;
}

/** A load's result on the server: a Response it returned is thrown, so the page is not rendered with it as data. */
const sent = (v: unknown) => {
  if (v instanceof Response) throw v;
  return v;
};

/** Each route's data for the key it was last fetched for (see dataKey): the one shown, or the one a navigation goes to. */
const cache = new Map<string, { key: string; data: unknown; failed?: unknown }>();
const cached = (e: RouteEntry, path: string) => cache.get(e.id)?.key === dataKey(e, path);

/**
 * The routes of the page shown that are not in it for now, their data kept: a
 * layout hid its children, or makes them again (see routeComponent).
 */
const hidden = new Set<string>();
/** Drops the hidden routes' data, but for the routes `on` the page. */
function dropHidden(ctx: Ctx, on: unknown[] = []) {
  for (const id of hidden) if (!on.includes(ctx.comps.get(id))) (hidden.delete(id), cache.delete(id));
}

/**
 * In development, the routes' data shown: fk dev reloads the server's modules
 * on a save and tells the page ("fk:data"), which loads them again (a
 * changed load shows, the page keeps its state).
 */
const live = new Set<{ refetch(): void }>();
/** In development, the last save the page was told of: the server's code loaded again ("data"), or a component's new code here ("hot"). */
const saved = /* @__PURE__ */ signal<{ by: "data" | "hot" } | null>(null);
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  addEventListener("fk:hot", () => (saved.value = { by: "hot" }));
  addEventListener("fk:data", () => {
    cache.clear();
    // (a request on its way is answered by the code before the save)
    fetching.clear();
    latest = undefined;
    for (const r of live) r.refetch();
    saved.value = { by: "data" };
  });
}

/** Each route's data request on its way, for its key: one request, however many ask. */
const fetching = new Map<string, { key: string; p: Promise<unknown> }>();

/** The routes on the page, by id: their data stays while they are, and while a layout hides them (see hidden, routeComponent). */
const mounted = new Set<string>();

/**
 * The data a visit left behind, dropped: the reader is at `loc` now, so what
 * was loaded, or is on its way, for a page they left before it showed is not
 * a later visit's. `ended`: an error page shows there, and the routes below
 * what failed never will.
 */
function forget(routes: RouteEntry[], loc: { pathname: string; search: string }, ended?: boolean) {
  for (const e of routes) {
    const c = cache.get(e.id);
    const f = fetching.get(e.id);
    if (c === undefined && f === undefined) continue;
    const on = mounted.has(e.id) || hidden.has(e.id);
    const key = (on || !ended) && covers(e, loc.pathname) ? dataKey(e, loc.pathname + loc.search) : null;
    if (f?.key !== key) fetching.delete(e.id);
    if (!on && c?.key !== key) cache.delete(e.id);
  }
}

/**
 * Requests sent ahead of a link's click (by route and key), when the mouse
 * stays over it or it is pressed: the navigation the click starts takes the
 * answer if it was asked for less than 3 s before (else asks again);
 * with no click, dropped when the pointer is released. Never kept for later.
 */
const ahead = new Map<string, { res: Promise<Response>; at: number; path: string; data?: unknown }>();
const fresh = (a: { at: number } | undefined) => a !== undefined && performance.now() - a.at < 3e3;

/**
 * Whether a navigation to route `e` asks the server: for its data, or for its
 * middleware's answer alone (see RouteEntry's guarded). FK_UNGUARDED: fk
 * build's client for an app with no such page, which then carries no code for
 * them (read where it is used: Bun writes no constant of ours in).
 */
const asks = (e: RouteEntry) => (process.env.FK_UNGUARDED ? e.load : e.load || e.guarded === true);
/** The last data request on its way, and the page's path it was sent for. */
let latest: { path: string; p: Promise<unknown> } | undefined;
/**
 * What was asked for ahead for route `e` at `path`. For a page without a
 * load, a layout's request for the same path is as good: each data request
 * runs all of its page's middleware.
 */
const sentAhead = (e: RouteEntry, path: string) => {
  const own = ahead.get(e.id + " " + dataKey(e, path));
  return process.env.FK_UNGUARDED || e.load ? own : (own ?? [...ahead.values()].find((a) => a.path === path));
};

/**
 * Route `e`'s data for `path` asked for ahead and already read: taken as
 * fetched (the navigation renders it in the click's own task; reading it
 * then waited a task more).
 */
const took = (e: RouteEntry, path: string) => {
  const key = dataKey(e, path);
  const a = sentAhead(e, path);
  // (JSON is never undefined: undefined is not read yet)
  return a?.data !== undefined && fresh(a) && !!cache.set(e.id, { key, data: a.data });
};

/**
 * Where a route's data for a page is: its path, the route's id ("/posts/x" →
 * "/posts/x/__fk/2.json"), the same URL with fk's server (which answers it)
 * or as a file (fk build --static writes it there).
 */
export const dataPath = (path: string, id: string): string => {
  const q = path.indexOf("?");
  const p = q === -1 ? path : path.slice(0, q);
  return (p.endsWith("/") ? p : p + "/") + "__fk/" + id + ".json" + (q === -1 ? "" : path.slice(q));
};
const ask = (e: RouteEntry, path: string) => fetch(dataPath(path, e.id));

const DATA = /^(.*?)\/__fk\/([\w-]+)\.json$/;
/**
 * On the server: a data request (see dataPath) as the request for its page,
 * the route's id in `x-fk-data` (what dataResponse reads); any other request
 * as it is. A cheap check first: a page's request costs ~5 ns here.
 */
export function dataRequest(request: Request): Request {
  const href = request.url;
  const q = href.indexOf("?", href.indexOf("//") + 2);
  const end = q === -1 ? href.length : q;
  if (!href.endsWith(".json", end) || href.lastIndexOf("/__fk/", end) === -1 || (request.method !== "GET" && request.method !== "HEAD")) return notData(request);
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const m = DATA.exec(href.slice(from, end));
  if (m === null) return notData(request);
  const headers = new Headers(request.headers);
  headers.set("x-fk-data", m[2]!);
  const r = new Request(href.slice(0, from) + (m[1] || "/") + href.slice(end), { method: request.method, headers, signal: request.signal });
  carry(request, r);
  return r;
}

/** A request that is no data request (see dataRequest) without an `x-fk-data` header it came with: a page or an endpoint, as without one. */
function notData(request: Request): Request {
  if (!request.headers.has("x-fk-data")) return request;
  const headers = new Headers(request.headers);
  headers.delete("x-fk-data");
  const r = new Request(request.url, { method: request.method, headers, body: request.body, signal: request.signal, ...(request.body ? { duplex: "half" } : {}) } as RequestInit);
  carry(request, r);
  return r;
}

/** The deploy base fk build writes in (`--base /repo`: "/repo"); "" without one. */
const BASE: string = process.env.FK_BASE ?? "";

/** A path of this site as the app's routes see it: without the deploy base ("/repo/docs" → "/docs"). */
const unbase = (path: string): string => {
  // (read here: a build's define writes "" in, and an app without a base keeps the path as it is)
  const b = process.env.FK_BASE ?? "";
  return b !== "" && (path === b || path.startsWith(b + "/")) ? path.slice(b.length) || "/" : path;
};

/**
 * On the server, first: a request under the deploy base as the routes see it
 * (its path without the base; its URL as asked kept for the router, see
 * FileRouter); one outside it, a 404. Without a base, the request as it is.
 */
export function baseRequest(request: Request): Request | Response {
  if (BASE === "") return request;
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const path = q === -1 ? href.slice(from) : href.slice(from, q);
  if (path !== BASE && !path.startsWith(BASE + "/")) return new Response("Not found", { status: 404 });
  const r = new Request(href.slice(0, from) + unbase(path) + (q === -1 ? "" : href.slice(q)), request);
  runs(r).set("url", href);
  return r;
}

/** A request made again from another (localize, dataRequest): the URL it was asked with goes with it, and whether the build rendered it. */
const carry = (from: Request, to: Request) => {
  const runs0 = loads.get(from);
  const url = runs0?.get("url");
  if (url !== undefined) runs(to).set("url", url);
  if (runs0?.get("build") === true) runs(to).set("build", true);
};

/** Whether the browser is still at `path` (a page's, with the base or without): its navigation is the latest. */
const here = (path: string): boolean => dataKey(A_PAGE, location.pathname + location.search) === dataKey(A_PAGE, path);
const A_PAGE = { kind: "page" } as RouteEntry;

/** The data of route `e` at `path` (the page's, with the base), from the server: a navigation in the browser. */
function fetchData(e: RouteEntry, path: string): Promise<unknown> {
  const key = dataKey(e, path);
  const k = e.id + " " + key;
  const on = fetching.get(e.id);
  let p = on?.key === key ? on.p : undefined;
  // a page without a load: a layout's request for the same path runs its middleware (asked for just before, see
  // chainOf). Gone elsewhere since, it was a redirect: nothing kept
  if (!process.env.FK_UNGUARDED && p === undefined && !e.load && latest?.path === path) {
    const own: Promise<unknown> = latest.p
      .then(() => {
        if (!here(path)) return undefined;
        if (fetching.get(e.id)?.p === own) cache.set(e.id, { key, data: null });
        return null;
      })
      .finally(() => fetching.get(e.id)?.p === own && fetching.delete(e.id));
    fetching.set(e.id, { key, p: (p = own) });
  }
  if (p === undefined) {
    // (dropped since, the reader gone elsewhere: its answer is kept for no one, see forget)
    const keep = (data: unknown, failed?: unknown) => fetching.get(e.id)?.p === p && cache.set(e.id, { key, data, failed });
    const done = () => fetching.get(e.id)?.p === p && fetching.delete(e.id);
    const sent = ahead.get(k);
    ahead.delete(k);
    p = (fresh(sent) ? sent!.res : ask(e, path))
      .then((r) => {
        // the load redirected: go there instead (the route it leaves never shows), if the reader is still
        // going there (a slow answer for a page left since: nothing, it would take them away from where they went;
        // left and gone to again: that visit's own answer says)
        const to = r.headers.get("x-fk-redirect");
        if (to !== null) {
          if (here(path) && (fetching.get(e.id)?.p ?? p) === p) navigate(to, { replace: true });
          return undefined;
        }
        // a status the load answered (a Response it threw or returned), or its
        // failure: the nearest error page gets it, with its body read now (it
        // shows at once)
        if (!r.ok) {
          // no error page above it: the page loaded, the server's answer (the router waits for it);
          // on a static host (fk build --static), no file there: the host's answer for the page (a redirect's file)
          if ((process.env.FK_STATIC !== undefined || !covered(e)) && !(here(path) && asOpened())) {
            done();
            // (a page left since: not loaded again where the reader is now)
            return here(path) ? new Promise<never>(() => reload()) : undefined;
          }
          return r.json().then(
            (b) => b,
            () => undefined,
          ).then((b) => {
            (r as { [BODY]?: unknown })[BODY] = b;
            // kept as data is: the page the router then shows starts failed
            keep(undefined, r);
            throw r;
          });
        }
        return r.json().then((d) => {
          keep(d);
          return d;
        });
      })
      .finally(() => {
        done();
        if (!process.env.FK_UNGUARDED && latest?.p === p) latest = undefined;
      });
    fetching.set(e.id, { key, p });
    if (!process.env.FK_UNGUARDED) latest = { path, p };
  }
  return p;
}

/** In the browser, built by the fk CLI: each route file's CSS file, by its id (see routeHead). */
let cssFiles: Record<string, string> | undefined;
/** Each route file's CSS: 0 on the page (written in it, or applied), else its stylesheet linked ahead. */
const sheets = new Map<string, HTMLLinkElement | 0>();

/**
 * A route file's stylesheet while its CSS is not on the page (undefined:
 * none, or applied). Linked once, for no media: fetched and parsed when a
 * link to its page is pointed at or followed, the page on screen keeping
 * its look; applied when its route renders (applyStyle). Its `sheet` is
 * there once it has loaded.
 */
function sheetOf(e: RouteEntry): HTMLLinkElement | undefined {
  if (cssFiles === undefined) {
    const [files, inline] = JSON.parse(document.getElementById("fk-css")?.textContent ?? "[{},[]]") as [Record<string, string>, string[]];
    cssFiles = files;
    for (const id of inline) sheets.set(id, 0);
  }
  let l = sheets.get(e.id);
  if (l === undefined && cssFiles[e.id] !== undefined) {
    sheets.set(e.id, (l = document.createElement("link")));
    l.rel = "stylesheet";
    l.media = "not all";
    // (a stylesheet for no media is fetched last otherwise: after the data)
    l.fetchPriority = "high";
    l.href = cssFiles[e.id]!;
    document.head.append(l);
  }
  return l || undefined;
}

/** Whether a route file's CSS can apply now: none, on the page, or loaded. */
const styleReady = (e: RouteEntry) => (sheetOf(e)?.sheet ?? 0) !== null;

/** A route file's stylesheet loaded, to wait for (null: nothing to wait for; failed: it holds back nothing). */
function styleLoad(e: RouteEntry): Promise<unknown> | null {
  const l = sheetOf(e);
  return l === undefined || l.sheet !== null
    ? null
    : new Promise((r) => {
        l.addEventListener("load", r);
        l.addEventListener("error", r);
      });
}

/** A route file's CSS applied, as its route renders (in the same task: no frame without it). */
function applyStyle(e: RouteEntry) {
  const l = sheets.get(e.id);
  if (l) l.removeAttribute("media");
  sheets.set(e.id, 0);
}

/**
 * The routes' CSS files in the browser, which the generated client passes
 * to FileRouter (`styles`) only when the app has CSS: the others carry none
 * of it.
 */
export const routeStyles = { ready: styleReady, load: styleLoad, apply: applyStyle };
/** FileRouter's, in the browser. */
let styles: typeof routeStyles | undefined;

const moduleOf = (e: RouteEntry) => (typeof e.mod === "function" ? mods.get(e.id) : e.mod);

/** What a layout wraps, with its scope around (see layoutData). */
const InLayout = (p: { scope: LayoutScope; children?: unknown }) => runWithContext(LayoutContext, p.scope, () => resolve(p.children));

/**
 * A route's component: its module's component with `data` (its load's,
 * live) and `params`. In the browser it can be preloaded for a path (its
 * module and data), and the router waits for that before showing it.
 */
function routeComponent(e: RouteEntry, ctx: Ctx, err: RouteEntry | null = null): AnyComponent {
  const { request, routes, load } = ctx;
  // (the browser's bundle leaves out what is the server's alone)
  const C: MaybeLazy = (props: { children?: unknown }) => {
    if (process.env.FK_BROWSER === "1" || request === undefined) {
      styles?.apply(e);
      if (shared.data === null) opened = undefined;
    }
    const ps = params();
    const loc = url();
    const m = moduleOf(e)!;
    let data: Resource<unknown> | null = null;
    // (on the server, and hydrating what it sent, at once)
    let shown = (process.env.FK_BROWSER !== "1" && request !== undefined) || shared.data !== null;
    if (asks(e)) {
      // a page without a load asks as one with: only for its middleware's answer. The server's HTML has no place
      // for it, and the page it rendered is one its middleware let through
      const hydrating = process.env.FK_UNGUARDED ? null : shared.data;
      if (!process.env.FK_UNGUARDED && !e.load) {
        if (hydrating !== null) cache.set(e.id, { key: dataKey(e, location.pathname + location.search), data: null });
        shared.data = null;
      }
      // what its data depends on, while the location is one it renders (a
      // page being left does not load for the next page's path: made again
      // there, it shows what was kept, or nothing)
      let last: string | undefined = "";
      data = resource(
        () => {
          const l = loc.value;
          if (covers(e, l.pathname)) last = dataKey(e, l.pathname + l.search);
          else if (!shown) {
            const c = cache.get(e.id);
            last = c?.failed === undefined ? c?.key : undefined;
          }
          return last;
        },
        () => {
          if (process.env.FK_BROWSER !== "1" && request !== undefined) {
            // fk's server passes serverLoad (once per request, with parent);
            // without it, the load alone, as written
            const url = new URL(request.url);
            const out = load !== undefined ? load(routes, e, ps.value, url, request) : m.load!({ params: ps.value, url, request } as LoadArgs);
            // a Response returned (a redirect) is thrown, as one thrown is: it is
            // sent instead of the page (see fk/server)
            return out instanceof Promise ? out.then(sent) : sent(out);
          }
          // fetched ahead (the router waited for it), else now
          // (a page a build wrote, opened with a query: `last` has none until it is hydrated)
          const c = cache.get(e.id);
          if (c === undefined || (c.key !== last && !cached(e, location.pathname + location.search))) {
            const get = (): Promise<unknown> => {
              const path = location.pathname + location.search;
              // (no data, a redirect: to a page this layout is around too, its data there)
              return fetchData(e, path).then((d) => (d === undefined && last === dataKey(e, location.pathname + location.search) ? get() : d));
            };
            return get();
          }
          if (c.failed !== undefined) throw c.failed;
          return c.data;
        },
      );
      if (!process.env.FK_UNGUARDED) shared.data = hydrating;
      // on the server, a load that failed fails the page even when it does
      // not read its data: its Response (a 404, a redirect) is the answer,
      // an error the nearest ErrorBoundary's (a load's 404 was a 200 page)
      if (process.env.FK_BROWSER !== "1" && request !== undefined && data.error !== undefined) {
        let failed = failedRoute.get(request);
        if (failed === undefined) failedRoute.set(request, (failed = new Map()));
        if (!failed.has(data.error)) failed.set(data.error, e);
        // (an ErrorBoundary that shows it tells the browser, see src/server/dom.ts)
        if (shared.failed !== null) ((shared.failed["!"] ??= new Map()) as Map<unknown, unknown>).set(data.error, data.error);
        throw data.error;
      }
      if (process.env.FK_BROWSER === "1" || request === undefined) {
        // in the browser, what the server sent counts as fetched for its key
        if (!cache.has(e.id)) {
          const d = untrack(() => data!.value);
          if (d !== undefined) cache.set(e.id, { key: last!, data: d });
        }
        // its data lives while its route is the page's, hidden by a layout or
        // not: a later visit loads it again (and so does a failure's reset)
        mounted.add(e.id);
        hidden.delete(e.id);
        onCleanup(() => {
          mounted.delete(e.id);
          if (ctx.on!.peek().includes(C) && cache.get(e.id)?.failed === undefined) hidden.add(e.id);
          else cache.delete(e.id);
        });
        // here too a load that failed fails the page, read or not: as it shows, or
        // later (it stays while its parameters change); not once the reader has
        // left for another page, which this one waits for
        const d = data;
        renderEffect(() => {
          if (d.error !== undefined && !d.loading && last === dataKey(e, loc.value.pathname + loc.value.search)) {
            failedAhead();
            throw d.error;
          }
        });
        if (process.env.NODE_ENV !== "production") {
          const r = data;
          live.add(r);
          onCleanup(() => live.delete(r));
        }
      }
    }
    const read = () => data?.value;
    // a layout: what it wraps finds its data by its key (layoutData)
    const scope: LayoutScope | null = e.kind === "layout" ? { dir: e.dir, read, up: readContext(LayoutContext) } : null;
    const page = () => untrack(
      () =>
        new FkElement(m.default!, {
          get data() {
            return !process.env.FK_UNGUARDED && !e.load ? undefined : read();
          },
          get params() {
            return ps.value;
          },
          get children() {
            // rendered where the layout puts them (inside its ErrorBoundary,
            // a branch…), with its scope around: a component, so it renders
            // when inserted there (hydrating, the server's nodes taken over in
            // the layout's slot; a function resolving them at once took over
            // those at the layout's start, and the page showed twice)
            // its folder's error page shows in its place when a route below fails
            const inner = err !== null ? new FkElement(ctx.errors!, { err, ctx, get children() { return props.children; } }) : null;
            return scope !== null ? new FkElement(InLayout, { scope, get children() { return inner ?? props.children; } }) : props.children;
          },
        }),
    );
    if (data === null || shown || (shown = untrack(() => data!.value) !== undefined)) return page();
    // made again by a layout, with no navigation to wait for its data (one that
    // starts with its children hidden never had it): shown once it is there
    const ready = memo(() => {
      if (shown) return true;
      if (data!.error !== undefined) throw data!.error;
      return (shown = data!.value !== undefined);
    });
    return () => (ready.value ? page() : null);
  };
  if (process.env.FK_BROWSER === "1" || request === undefined) {
    // the router waits for these before showing the route (see fk/router)
    // the router asks for the code alone when the pointer is over a link,
    // and for the data too when it navigates
    // its code's import, once (a link's click and the router both ask for
    // it); a failed one is asked for again next time
    let importing: Promise<unknown> | undefined;
    C.preload = (path: string, data = true) =>
      // both settled: a failed load's route shows with its code (its error page then shows)
      Promise.allSettled([
        // the data first: the server's answer is the one that comes last
        data && asks(e) && !cached(e, path) ? fetchData(e, path) : null,
        styles?.load(e),
        mods.has(e.id) || typeof e.mod !== "function" ? null : (importing ??= e.mod().then(
              (m) => mods.set(e.id, m),
              (err) => {
                importing = undefined;
                throw err;
              },
            )),
      ]).then((rs) => {
        // its code gone (a deploy since this page loaded: the server has another
        // build's files): a navigation loads the page whole, the new build's, at
        // the location the router went to; the page left stays until it comes
        if (data && rs[2]!.status === "rejected") {
          location.reload();
          return new Promise(() => {});
        }
        for (const r of rs) if (r.status === "rejected") throw r.reason;
      });
    // a link pointed at or pressed: its data is asked for now, for the
    // click that follows (an answer asked for long before, asked again)
    C.press = (path: string) => {
      const key = dataKey(e, path);
      const k = e.id + " " + key;
      if (asks(e) && !cached(e, path) && fetching.get(e.id)?.key !== key && !fresh(sentAhead(e, path))) {
        const res = ask(e, path);
        const a: { res: Promise<Response>; at: number; path: string; data?: unknown } = { res, at: performance.now(), path };
        // the page's data read as it arrives (not at the click, a task later); the Response itself kept for the rest
        res.then((r) => r.ok && !r.headers.has("x-fk-redirect") && r.clone().json().then((d) => (a.data = d)), () => {}).catch(() => {});
        ahead.set(k, a);
      }
    };

    C.ready = (path: string, take?: boolean) => (typeof e.mod !== "function" || mods.has(e.id)) && (!asks(e) || cached(e, path) || (take !== false && took(e, path))) && (styles?.ready(e) ?? true);
  }
  ctx.comps.set(e.id, C);
  return C;
}

/** What the routes of a FileRouter share: on the server its request (and the failure it renders), in the browser each route's component by id. */
interface Ctx {
  request: Request | undefined;
  routes: RouteEntry[];
  load: Loader | undefined;
  failure: RouteFailure | undefined;
  comps: Map<string, MaybeLazy>;
  /** the error pages' boundary, when the app has any (see errorPages) */
  errors: typeof Fallible | undefined;
  /** in the browser: the route components of the page shown */
  on?: ReadonlySignal<unknown[]>;
}

interface Folder {
  layout: RouteEntry | null;
  error: RouteEntry | null;
  pages: RouteEntry[];
  kids: Map<string, Folder>;
}

/** The folders of the route files, as a tree. */
function folders(routes: RouteEntry[]): Folder {
  const root: Folder = { layout: null, error: null, pages: [], kids: new Map() };
  for (const e of routes) {
    let f = root;
    for (const seg of e.dir) {
      let k = f.kids.get(seg);
      if (k === undefined) f.kids.set(seg, (k = { layout: null, error: null, pages: [], kids: new Map() }));
      f = k;
    }
    if (e.kind === "layout") f.layout = e;
    else if (e.kind === "error") f.error = e;
    else f.pages.push(e);
  }
  return root;
}

/**
 * A folder as <Route>s: its layout (or a group) around its pages and its
 * folders, and with an error page, the path no page of it takes (a 404).
 */
function routesOf(f: Folder, seg: string, ctx: Ctx): FkElement {
  const children: FkElement[] = [];
  for (const p of f.pages) children.push(new FkElement(Route, { path: "/" + p.seg, component: routeComponent(p, ctx) }));
  for (const [s, k] of f.kids) children.push(routesOf(k, s, ctx));
  const err = ctx.errors !== undefined ? f.error : null;
  // a path no page of it takes: its error page's 404; with none at the
  // root, in the browser, the server's answer (the page loaded)
  if ((err !== null || (seg === "" && (process.env.FK_BROWSER === "1" || ctx.request === undefined))) && !f.pages.some((p) => p.seg.startsWith("[...")))
    children.push(new FkElement(Route, { path: "/[...notFound]", component: err !== null ? NotFound : reload }));
  const component =
    f.layout !== null
      ? routeComponent(f.layout, ctx, err)
      : err !== null
        ? (props: { children?: unknown }) => new FkElement(ctx.errors!, { err, ctx, get children() { return props.children; } })
        : undefined;
  return new FkElement(Route, { path: "/" + seg, component, children });
}

/** A path no page takes: a 404 for the nearest error page. */
const NotFound = (): never => {
  throw new Response(null, { status: 404 });
};

/** In the browser, a failure no error page shows: the page loaded, the server's answer for it (its error page, or a plain one). */
const reload = (): null => (asOpened() || location.reload(), null);

/** The path the server's page was hydrated at, until the reader leaves it or a route renders again (a `reset`): loaded again, its answer would be the same. */
let opened: string | undefined;
const asOpened = () => location.pathname + location.search === opened;

/** In the browser, the app's error pages (when FileRouter is given them): which shows a failure of a route (see fetchData). */
let errorFiles: RouteEntry[] = [];
const covered = (e: RouteEntry) => errorFiles.some((x) => x.dir.length <= e.dir.length - (e.kind === "page" ? 0 : 1) && x.dir.every((d, i) => d === e.dir[i]));

/** A failure's body, read from its Response on the server: JSON as error() sends it, else undefined (as the browser reads it, see fetchData). */
const parsed = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

/** A Response's body, once read (see fetchData, pageResponse). */
const BODY = /* @__PURE__ */ Symbol.for("fk.body");

/** What an error page gets from what was thrown: a Response's status and body, else a 500. */
const propsOf = (e: unknown): ErrorProps =>
  e instanceof Response ? { status: e.status, body: (e as { [BODY]?: unknown })[BODY] } : { status: 500, body: undefined };

/**
 * fk's generated server and client pass it to FileRouter (`errors`) when
 * the app has an error page: an app without carries none of it.
 */
export const errorPages = (p: { err: RouteEntry; ctx: Ctx; children?: unknown }) => Fallible(p);

/**
 * A folder's error page around what its layout wraps (or the folder's
 * routes): it shows in their place when one fails. On the server, fk's
 * server renders the page again with what failed (see pageResponse), and
 * it shows that; the browser starts with it (sent with the page's data,
 * "!"). In the browser, a route below that throws (its data's failure, an
 * unknown path's 404, an error) shows it; the next navigation renders the
 * routes again, once its route's code and data are in.
 */
function Fallible(p: { err: RouteEntry; ctx: Ctx; children?: unknown }) {
  const { err, ctx } = p;
  // (on the server, shaped as in the browser: a region, and in it the
  // boundary's or the error page's, so hydrating takes the nodes over)
  if (ctx.request !== undefined) {
    const f = ctx.failure;
    // (what fails goes on to fk's server, see pageResponse)
    if (f === undefined || f.at !== err.id)
      return () =>
        new FkElement(ErrorBoundary, {
          fallback: (e: unknown) => {
            throw e;
          },
          get children() {
            return p.children;
          },
        });
    if (shared.data !== null) shared.data["!"] = f;
    return () => () => [new FkElement(Status, { code: f.status }), new FkElement(moduleOf(err)!.default!, { status: f.status, body: f.body } as Record<string, unknown>)];
  }
  const sent = shared.data?.["!"] as RouteFailure | undefined;
  const failed = signal<ErrorProps | null>(sent !== undefined && sent.at === err.id ? sent : null);
  const loc = url();
  const shown = (f: ErrorProps, reset: () => void) => {
    // a navigation from it: the routes render again once the route there is ready (as the router waits)
    let from = loc.peek();
    // (what was below it too: asked for again)
    dropHidden(ctx);
    // (one of a page being left, for a navigation out of its folder: that one goes on)
    if (covers(err, from.pathname)) forget(ctx.routes, from, true);
    effect(() => {
      const l = loc.value;
      if (l === from) return;
      from = l;
      // (the browser's: with the router's base, a locale's prefix, the path its data is asked at, as the page's own)
      const path = location.pathname + location.search;
      const found = findPage(ctx.routes, l.pathname);
      Promise.allSettled(found === null ? [] : chainOf(ctx.routes, found.page).map((e) => ctx.comps.get(e.id)?.preload?.(path))).then(() =>
        setTimeout(() => from === l && reset()),
      );
    });
    // (the boundary's own reset came first: see ErrorBoundary)
    onCleanup(() => (from = null!));
    const m = signal(moduleOf(err));
    if (m.value === undefined)
      Promise.all([(err.mod as () => Promise<RouteModule>)(), styles?.load(err)]).then(([x]) => {
        mods.set(err.id, x);
        styles?.apply(err);
        m.value = x;
      });
    return () => (m.value === undefined ? null : new FkElement(m.value.default!, { status: f.status, body: f.body } as Record<string, unknown>));
  };
  return () => {
    const f = failed.value;
    if (process.env.NODE_ENV !== "production" && f !== null) retry(ctx, f.status, () => (failed.value = null), false);
    if (f !== null) return untrack(() => shown(f, () => (failed.value = null)));
    return untrack(
      () =>
        new FkElement(ErrorBoundary, {
          fallback: (e: unknown, reset: () => void) => {
            // (fk dev: an error of the browser's, in its terminal and the assistant tools, see src/dev-relay.ts)
            if (!(e instanceof Response)) (process.env.NODE_ENV !== "production" && devCaught(e)) || console.error(e);
            if (process.env.NODE_ENV !== "production") retry(ctx, propsOf(e).status, reset, !(e instanceof Response));
            return shown(propsOf(e), reset);
          },
          get children() {
            return p.children;
          },
        }),
    );
  };
}

/**
 * In development, while an error page shows: at a save (what failed may be
 * fixed), the routes render again in its place, once their code and data are
 * in, as a navigation from it does; the layouts around it keep their state.
 * Still failing, the error page shows again, until the next save. What a
 * component threw here (`threw`) waits for its new code too, which can come
 * after the server's.
 */
function retry(ctx: Ctx, status: number, reset: () => void, threw: boolean) {
  const loc = url();
  const before = saved.peek();
  let last = 0;
  onCleanup(() => last++);
  effect(() => {
    const save = saved.value;
    if (save === before || save === null || (save.by === "hot" && !threw)) return;
    const l = loc.peek();
    const found = findPage(ctx.routes, l.pathname);
    // a path no page takes: its 404 is right (a page added restarts fk dev)
    if (found === null && status === 404) return;
    const n = ++last;
    const path = location.pathname + location.search;
    Promise.allSettled(found === null ? [] : chainOf(ctx.routes, found.page).map((e) => ctx.comps.get(e.id)?.preload?.(path))).then(() =>
      // (not if the reader has left, nor for a save since: that one's own try)
      setTimeout(() => loc.peek() === l && last === n && reset()),
    );
  });
}

/** A route's failure as its error page shows it (sent to the browser with the page, see Fallible). */
export interface RouteFailure extends ErrorProps {
  /** the error page's id */
  at: string;
}

/**
 * In the browser, once: a link the mouse stays over (65 ms: one it passes
 * over asks for nothing) or that is pressed asks for its route files' data
 * ahead of the click, whose navigation takes it (see ahead). On a slow 4G
 * network a round trip is ~150 ms: pressed alone (~100 ms ahead), the click
 * still waited for it. The pointer released ends the wait (a link gone with
 * its page gets no pointerout in Firefox: it would ask again after the click)
 * and, once the click's handler has run, drops what was not taken. A touch
 * presses at once; the focus asks for the code alone (the router's): a key
 * moving through links would ask for each one's data.
 */
let pressing = false;
function listenPress() {
  if (pressing) return;
  pressing = true;
  const press = (r: ReturnType<typeof linkRoute>) => {
    if (r !== null) for (const c of r[0]) (c as { press?: (path: string) => void } | undefined)?.press?.(r[1]);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("pointerdown", (e) => e.button === 0 && press(linkRoute(e)));
  // the wait starts again on a child of the link (out of one, over the other)
  window.addEventListener("pointerover", (e) => e.pointerType !== "touch" && (timer = setTimeout(press, 65, linkRoute(e))));
  window.addEventListener("pointerout", () => clearTimeout(timer));
  const drop = () => (clearTimeout(timer), setTimeout(() => ahead.clear()));
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", drop);
}

/**
 * The app of a `routes/` folder: a Router whose routes are its files (pages
 * and layouts: the server's manifest leaves its endpoints out of it). On the
 * server, `request` is the one being answered.
 */
export function FileRouter(props: { routes: RouteEntry[]; request?: Request; load?: Loader; form?: typeof formFlash; failure?: RouteFailure; errors?: typeof errorPages; styles?: typeof routeStyles; base?: string }) {
  const request = props.request;
  const ctx: Ctx = { request, routes: props.routes, load: props.load, failure: props.failure, comps: new Map(), errors: props.errors };
  if (process.env.FK_BROWSER === "1" || request === undefined) {
    listenPress();
    if (shared.data !== null) opened = location.pathname + location.search;
    errorFiles = props.errors !== undefined ? props.routes.filter((e) => e.kind === "error") : [];
    styles = props.styles;
    const on = (ctx.on = matched());
    effect(() => dropHidden(ctx, on.value));
    onCleanup(() => dropHidden(ctx));
    const loc = url();
    effect(() => {
      forget(props.routes, loc.value);
      if (!asOpened()) opened = undefined;
    });
    if (process.env.NODE_ENV !== "production") (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRoutes")] = () => shownRoutes(props.routes);
  }
  const app = new FkElement(Router, {
    // the URL as it was asked (under the deploy base, a locale's prefix): the router takes its base off itself
    url: process.env.FK_BROWSER === "1" || request === undefined ? undefined : ((loads.get(request)?.get("url") as string | undefined) ?? request.url),
    // a locale's pages are under its prefix (see locales): links and navigations keep it
    base: props.base,
    // on the server, a <Navigate> rendered ends the page (a Response thrown:
    // see fk/server), which pageResponse answers with a 500 that names the
    // load's redirect() (marked in navigated, apart from a load's own)
    onRedirect:
      process.env.FK_BROWSER === "1"
        ? undefined
        : (to: string) => {
            const res = new Response(null, { status: 302, headers: { location: asHeader(to) } });
            navigated.add(res);
            throw res;
          },
    children: routesOf(folders(props.routes), "", ctx),
  });
  if (process.env.FK_BROWSER === "1" || request === undefined) return app;
  // on the server, with what a form posted without JavaScript brought back
  // for formResult (`form`: formFlash, which fk's server passes; the
  // browser's bundle never imports it)
  return props.form !== undefined ? props.form(request, app) : app;
}

/**
 * fk dev, for the assistant tools (see src/dev-state.ts): the layouts and the
 * page that render the location, outermost first, each with its params and
 * the data its load returned (or how it failed), as the browser holds them.
 */
function shownRoutes(routes: RouteEntry[]) {
  // as the router sees it: without the deploy base, nor the locale's prefix ("/pt/about" is /about)
  const local = i18n !== undefined ? underLocale(unbase(location.pathname))[1] : unbase(location.pathname);
  const path = local + location.search;
  const segs = segments(local);
  const page = rankedOf(routes).find((e) => e.kind === "page" && matchPattern(patternOf(e), segs, false) !== null);
  const shown = routes.filter((e) => e.kind === "layout" && matchPattern(patternOf(e), segs, true) !== null).sort((a, b) => a.dir.length - b.dir.length);
  if (page !== undefined) shown.push(page);
  return shown.map((e) => {
    const c = cache.get(e.id);
    const fresh = c !== undefined && c.key === dataKey(e, path);
    return {
      route: e.kind === "layout" ? "/" + e.dir.join("/") : keyOf(e),
      kind: e.kind,
      params: matchPattern(patternOf(e), segs, e.kind === "layout") ?? {},
      // (none held: not loaded yet, or the page failed and an error page took its place, its data gone with it)
      ...(!e.load ? {} : !fresh ? { data: "(none held: not loaded yet, or an error page shows instead)" } : c.failed !== undefined ? { failed: c.failed instanceof Response ? `a Response, status ${c.failed.status}` : String(c.failed) } : { data: c.data }),
    };
  });
}

/** A Response that is the answer as it is: a redirect, or any status under 400. */
const redirects = (e: unknown): boolean => e instanceof Response && e.status < 400;

/** The Responses a <Navigate> rendered on the server threw (FileRouter): not followed, its page's load redirects. */
const navigated = new WeakSet<Response>();
const navigateError = (e: RouteEntry, res: Response) => {
  const to = JSON.stringify(res.headers.get("location"));
  return new Error(`routes${keyOf(e)}: <Navigate href=${to} /> in routes/ is not followed on the server: redirect from the page's load, \`return redirect(${to})\` (a <Navigate> is for the browser, after a change on the page)`);
};

/** A route's pattern, parsed once: a page's or an endpoint's ("/posts/[slug]"), a layout's or an error page's folder ("/posts"). */
const patterns = new WeakMap<RouteEntry, Segment[]>();
function patternOf(e: RouteEntry): Segment[] {
  let p = patterns.get(e);
  if (p === undefined) patterns.set(e, (p = parse([...e.dir, e.kind === "layout" || e.kind === "error" ? "" : e.seg].join("/"))));
  return p;
}

/** The pages and endpoints of a manifest, the most specific first (once per manifest), as fk/router ranks its routes. */
const ranked = new WeakMap<RouteEntry[], RouteEntry[]>();
function rankedOf(routes: RouteEntry[]): RouteEntry[] {
  let r = ranked.get(routes);
  if (r === undefined) ranked.set(routes, (r = routes.filter((e) => e.kind === "page" || e.kind === "endpoint").sort((a, b) => specific(patternOf(a), patternOf(b)))));
  return r;
}

/** Whether a manifest has endpoints (once per manifest). */
const apis = new WeakMap<RouteEntry[], boolean>();

/** The page or endpoint that answers `path` (the most specific), and its parameters. */
function find(routes: RouteEntry[], path: string, kind?: "page"): { e: RouteEntry; params: Params } | null {
  const ss = segments(path);
  for (const e of rankedOf(routes)) {
    if (kind !== undefined && e.kind !== kind) continue;
    const params = matchPattern(patternOf(e), ss, false);
    if (params !== null) return { e, params };
  }
  return null;
}

/** The page that answers `path`, and its parameters. */
export function findPage(routes: RouteEntry[], path: string): { page: RouteEntry; params: Params } | null {
  const found = find(routes, path, "page");
  return found === null ? null : { page: found.e, params: found.params };
}

type Method = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";

/**
 * A write from another site (a form or a fetch on a page elsewhere, with this
 * site's cookies): its `Origin` names a host other than the one asked, and
 * the endpoint does not list it. Requests with no `Origin` (curl, servers)
 * are not a browser's, and pass.
 */
function foreign(request: Request, allowed: RouteModule["origins"]): boolean {
  if (allowed === "*") return false;
  const origin = request.headers.get("origin");
  // none: a browser sends one with a cross-site write; a client that says it is cross-site without one is refused too
  if (origin === null) return request.headers.get("sec-fetch-site") === "cross-site";
  if (allowed?.includes(origin)) return false;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return true;
  }
  if (u.host !== askedHost(request)) return true;
  // its scheme too, where the server knows the one asked: a proxy's X-Forwarded-Proto, or TLS ended here
  // (behind a proxy that says nothing, the request's own is not the browser's)
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]!.trim().toLowerCase() ?? (request.url.startsWith("https:") ? "https" : null);
  return proto !== null && u.protocol !== proto + ":";
}

/** The host the browser asked for: behind a proxy (which ends TLS, and asks another host and scheme), the one it passes on. */
const askedHost = (request: Request) => request.headers.get("x-forwarded-host")?.split(",")[0]!.trim() ?? request.headers.get("host") ?? new URL(request.url).host;


/** What a socket's connection carries, `ws.data`: its path's params and the locals of the middleware above it. */
export interface SocketData<K extends RouteKey = never> {
  params: ParamsOf<K>;
  locals: LocalsOf<K>;
}

/** A message as a browser sends it: text, or bytes. */
export type SocketMessage = string | ArrayBuffer;
/** What a connection sends: text or bytes. */
export type SocketSend = string | ArrayBuffer | Uint8Array<ArrayBuffer>;

/**
 * One connection, as a socket's events get it. Its topics are its room's:
 * the room is the path the browser opened (`/chat/lobby/socket`), so
 * `subscribe("chat")` in one room never hears another's "chat".
 */
export interface SocketPeer<K extends RouteKey = never> {
  /** Its path's params and its middleware's locals: plain data (it is kept with the connection, 2 kB at most). */
  readonly data: SocketData<K>;
  /** To this connection. */
  send(message: SocketSend): void;
  /** Puts it on one of its room's topics. */
  subscribe(topic: string): void;
  unsubscribe(topic: string): void;
  /** To every other connection on one of its room's topics (not this one: `send` for it). */
  publish(topic: string, message: SocketSend): void;
  close(code?: number, reason?: string): void;
}

/**
 * A route file's `socket`, for the connections a browser opens to the file's
 * path (`new WebSocket("/chat/lobby/socket")`), after the folder's
 * middleware. `Socket<"/chat/[room]/socket">`, the file's key, types
 * `ws.data.params` and `ws.data.locals`. The same on every platform fk
 * builds for.
 */
export interface Socket<K extends RouteKey = never> {
  open?(ws: SocketPeer<K>): unknown;
  message?(ws: SocketPeer<K>, message: SocketMessage): unknown;
  close?(ws: SocketPeer<K>, code: number, reason: string): unknown;
}

/**
 * What the server an app runs on gives fk/routes (src/platform/: Bun's
 * server, a Cloudflare Worker), which knows no platform itself: its sockets
 * (an app with one), and a disk for large uploads (none: in memory).
 */
export interface Platform {
  /**
   * Opens the connection the request asks for, in `room`, its events to
   * `socket` (the file's key: `key`): the answer to send (Bun: an empty
   * one, its server answers; Workers: the room's 101), or null: not a handshake.
   */
  upgrade?(request: Request, room: string, data: SocketData<any>, socket: Socket<any>, key: string): Response | Promise<Response> | null;
  /** To every connection on `topic` in `room`. */
  publish?(room: string, topic: string, message: SocketSend): void | Promise<void>;
  /** A request's temporary files, for an upload past 1 MB. */
  disk?: () => Disk;
  /** Keeps work running past the response (after()): Workers' and Vercel's waitUntil; Bun's process, which waits for it on SIGTERM. */
  waitUntil?(work: Promise<unknown>): void;
  /** The platform's bindings by name (Cloudflare's env: a D1, a KV namespace), for d1Store() and kvStore(). */
  env?: Record<string, unknown>;
  /** Sessions kept by the platform itself (Cloudflare: a Durable Object per session), for objectStore(). */
  sessions?: SessionStore;
  /** The largest body the platform itself takes, for a 413's message ("Bun's 128 MB" without one). */
  maxBody?: string;
}

/** The platform fk serves the app on (see serving, publish). */
let platformNow: Platform | undefined;

/** The server's platform, given once it serves (fk dev, a built server): publish() sends through it, an upload spills to its disk. */
export const serving = (platform: Platform) => {
  platformNow = platform;
};

/** The keys of the files with a socket (any string without fk's types). */
type SocketKey = keyof RouteMap extends never
  ? string
  : { [K in keyof RouteMap]: RouteMap[K] extends { module: { socket: object } } ? K : never }[keyof RouteMap] & string;

/**
 * A socket's room, checked against the app's socket files (fk's types): a
 * path one of them matches ("/chat/lobby/socket", `/chat/${room}/socket`),
 * or a string built at runtime; a key ("/chat/[room]/socket") or a path no
 * socket has is an error.
 */
export type SocketPath<P extends string> = string extends P ? P : P extends `${string}[${string}]${string}` ? never : P extends Pattern<SocketKey> ? P : Pattern<SocketKey>;

const DONE = Promise.resolve();

/**
 * Sends a message to every connection on `topic` in the room at `path` (a
 * socket's path, as the browser opened it), from a load, an endpoint, a
 * server function or a middleware. The browsers get it, not the socket's
 * `message`. Delivered whether or not it is awaited.
 */
export function publish<P extends string>(path: SocketPath<P>, topic: string, message: SocketSend): Promise<void> {
  if (platformNow?.publish === undefined)
    throw new Error(
      `fk/routes: publish("${path}", "${topic}") with no server: fk expected the server it serves the app with (fk dev, or fk build's server), and found none started. publish() runs on the server once it serves: in a load, an endpoint, a server function or a socket, not while modules load nor in a script of its own.`,
    );
  if (process.env.NODE_ENV !== "production" && known !== undefined) {
    const found = find(known, path);
    if (found === null || !(found.e.mod as RouteModule).socket)
      throw new Error(`fk/routes: publish("${path}", …): fk expected a socket's path (a file exporting socket matches it, as /chat/lobby/socket matches routes/chat/[room]/socket.ts) and found ${found === null ? "no route" : fileName(found.e)} there.`);
  }
  const sent = platformNow.publish!(roomOf(path), topic, message);
  if (sent === undefined) return DONE;
  // (delivered whether awaited or not: the request is kept alive for it, as for after())
  platformNow.waitUntil?.(sent);
  return sent;
}

/**
 * A path in one form: its segments as the routes match them (decoded), each
 * encoded again. The ways one path can be written are one key: as the
 * browser sends it (`/tags/c++`, `/caf%c3%a9`) and as href() writes it
 * (`/tags/c%2B%2B`, `/caf%C3%A9`); a segment's `%2F` stays in it, not a
 * `/`. A socket's room (`/chat/a%2Fb/socket` is not `/chat/a/b/socket`, a
 * room of another socket file), a static page's file.
 */
export const pathKey = (path: string): string => "/" + segments(path).map(encodeURIComponent).join("/");
const roomOf = pathKey;

/** A route file's name, for an error ("routes/api/[...rest]"). */
const fileName = (e: RouteEntry) => ["routes", ...e.dir, e.seg === "" ? "index" : e.seg].join("/");

/**
 * Whether `value` is plain data (what a connection keeps across platforms:
 * objects, arrays, strings, numbers, booleans, null, undefined), and its size as JSON.
 */
function plainSize(value: unknown): number {
  const seen = new Set<object>();
  const check = (v: unknown): boolean => {
    if (v == null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return true;
    if (typeof v !== "object" || seen.has(v)) return false;
    seen.add(v);
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null && !Array.isArray(v)) return false;
    // (one inside itself is refused, one met twice is not)
    return Object.values(v).every(check) && seen.delete(v);
  };
  return check(value) ? JSON.stringify(value).length : -1;
}

/**
 * WebSocket handshakes, for an app with a socket (the CLI's server passes
 * them to endpointResponse; an app without carries none of this).
 */
export const handshakes = {
  /** A socket's: opened after the middleware (its answer instead: a redirect, a 401). */
  async socket(e: RouteEntry, params: Record<string, string>, mws: RouteEntry[], href: string, path: string, request: Request, m: RouteModule, platform?: Platform): Promise<Response> {
    let locals = NONE;
    if (mws.length > 0)
      try {
        locals = await localsOf(mws, params, new URL(href), request);
      } catch (err) {
        if (err instanceof Response) return err;
        throw err;
      }
    const data = { params, locals };
    // what a Durable Object keeps with a connection (2 kB, its topics too): plain data, 1.5 kB; checked here too, so a socket that works in fk dev works there
    if (process.env.NODE_ENV !== "production") {
      const size = plainSize(data);
      if (size < 0 || size > SOCKET_DATA)
        throw new Error(
          `${fileName(e)}: a connection keeps its params and its middleware's locals (ws.data), and fk expected plain data under 1.5 kB (objects, arrays, strings, numbers): found ${size < 0 ? "a value that is not (a class instance, a function, a Date, a Map…)" : `${size} bytes`}. Keep an id in locals and read the rest where it is needed.`,
        );
    }
    const room = roomOf(path);
    // the platform answers the handshake (Bun itself; a Worker with its room's 101)
    return platform?.upgrade?.(request, room, data, m.socket!, keyOf(e)) ?? new Response("expected a WebSocket handshake", { status: 400 });
  },
};

/** What a connection's data may weigh, as JSON (a Durable Object keeps 2 kB with it, its topics' names too). */
const SOCKET_DATA = 1536;

/** The socket of the route file with this key ("/chat/[room]/socket"): a platform's, for a connection woken up (a Durable Object). */
export function socketOf(routes: RouteEntry[], key: string): Socket<any> | undefined {
  for (const e of routes) if (e.kind === "endpoint" && keyOf(e) === key) return (e.mod as RouteModule).socket;
  return undefined;
}

/**
 * On the server: answers a request for an endpoint (a route file with `GET`,
 * `POST`… or `fetch`), when one is the most specific route for its path;
 * null otherwise (a page answers it).
 */
export async function endpointResponse(routes: RouteEntry[], request: Request, platform?: Platform, ws?: typeof handshakes): Promise<Response | null> {
  // (what pages() lists: the routes fk serves, known from the first request; a page's too, which comes through here)
  known = routes;
  // an app of pages only has nothing here
  let has = apis.get(routes);
  if (has === undefined) apis.set(routes, (has = routes.some((e) => e.kind === "endpoint")));
  if (!has) return null;
  // the path, without parsing the whole URL
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  // (a request's URL has no #fragment)
  const q = href.indexOf("?", from);
  // a page more specific than an endpoint answers its path
  const found = find(routes, from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q));
  if (found === null || found.e.kind !== "endpoint") return null;
  const m = found.e.mod as RouteModule;
  const mws = middlewareOf(routes, found.e);
  const method = request.method.toUpperCase();
  const write = method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
  // a router mounted: the request as it came, every method and path under it
  // (after the middleware above it; a write from another site refused first, as an endpoint's: its file's `origins` let some in)
  if (m.fetch !== undefined)
    return write && foreign(request, m.origins) ? new Response("a write from another site", { status: 403 }) : ((await stopped(mws, found.params, new URL(href), request)) ?? m.fetch(request));
  // a WebSocket's handshake to a socket (the server's handshakes given: an app with one)
  // (a page of another site opening one, with the reader's cookies: refused, as a write is; its file's `origins` let some in)
  if (ws !== undefined && m.socket !== undefined && method === "GET" && request.headers.get("upgrade")?.toLowerCase() === "websocket")
    return foreign(request, m.origins)
      ? new Response("a WebSocket from another site", { status: 403 })
      : ws.socket(found.e, found.params, mws, href, from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q), request, m, platform);
  if (write && foreign(request, m.origins)) return new Response("a write from another site", { status: 403 });
  let url: URL | undefined;
  let locals = NONE;
  if (mws.length > 0)
    try {
      locals = await localsOf(mws, found.params, (url = new URL(href)), request);
    } catch (err) {
      // its answer instead of the handler's: a redirect, a 401
      if (err instanceof Response) return err;
      throw err;
    }
  // an endpoint written once (paths = prerender()): its file, after its middleware
  // (a build with none: FK_ENDPOINT_FILES "0", and this is not in the server; fk dev: unset, here)
  if (process.env.FK_ENDPOINT_FILES !== "0" && (method === "GET" || method === "HEAD") && m.GET !== undefined) {
    const p = prerenderOf(found.e);
    if (p !== null) {
      const path = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
      const s = staticFiles();
      const file = s?.files?.get(pathKey(path));
      if (file !== undefined) {
        const res = await s!.send(file[0], request, file[1]);
        return method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
      }
      // outside its list: with `only`, a 404 (built: every listed path has its file); else run, as a page is
      if (p.only && (s?.files !== undefined || !(await pathsOf(found.e, p)).some((x) => pathKey(x) === pathKey(path)))) return new Response("Not Found", { status: 404 });
    }
  }
  const handler = m[method as Method] ?? (method === "HEAD" ? m.GET : undefined);
  // a socket's path asked without a handshake (a link, a fetch): it takes WebSockets
  if (handler === undefined && m.socket !== undefined && method === "GET") return new Response("expected a WebSocket handshake", { status: 426, headers: { upgrade: "websocket" } });
  if (handler === undefined) {
    const methods: Method[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
    const allow = methods.filter((k) => m[k] !== undefined || (k === "HEAD" && m.GET !== undefined) || k === "OPTIONS").join(", ");
    return new Response(null, { status: method === "OPTIONS" ? 204 : 405, headers: { allow } });
  }
  let out: unknown;
  try {
    out = await inScope(locals, request, () =>
      handler({
        params: found.params,
        // parsed when a handler reads it
        get url() {
          return (url ??= new URL(href));
        },
        request,
        locals,
      }),
    );
  } catch (e) {
    // a Response thrown (redirect(), error()) is the answer, as one returned
    if (!(e instanceof Response)) throw e;
    out = e;
  }
  const res = out instanceof Response ? out : out === undefined ? new Response(null, { status: 204 }) : Response.json(out);
  // HEAD from GET: its headers, no body
  return method === "HEAD" && m.HEAD === undefined ? new Response(null, { status: res.status, headers: res.headers }) : res;
}

// ---------------------------------------------------------------- server functions

/** The folders with a middleware, by their path ("/", "/admin"): each one's middleware and those above it. */
type FolderMap = Register extends { folders: infer F } ? F : {};
/** A folder of routes/ whose locals `locals()` can name: "/" or one with a middleware (with fk's types). */
export type FolderKey = [keyof FolderMap] extends [never] ? string : keyof FolderMap & string;
/** The locals of the server functions in a folder: what its middleware and those above it return. */
export type FolderLocals<F extends string> = string extends F
  ? Locals
  : [keyof FolderMap] extends [never]
    ? Locals
  : FolderMap[F & keyof FolderMap] extends { middleware: infer L } ? { [P in keyof Merged<L>]: Merged<L>[P] } : {};

/** What a server function's argument can be: what JSON carries as it is (no Date, Map, function nor class instance), Files and Blobs anywhere in it (a FormData only alone, see ServerFn). */
export type Wire<T> = unknown extends T
  ? T
  : T extends string | number | boolean | null | undefined | Blob
  ? T
  : T extends (...args: never[]) => unknown
    ? never
    : T extends Date | RegExp | Map<unknown, unknown> | Set<unknown> | bigint | symbol | Promise<unknown>
      ? never
      : T extends readonly unknown[]
        ? { [I in keyof T]: Wire<T[I]> }
        : T extends object
          ? { [K in keyof T]: Wire<T[K]> }
          : never;

/**
 * A server function as the browser calls it: its arguments JSON can carry (or
 * a FormData), its result as JSON gives it back; `url`, a form's action.
 */
export type ServerFn<A extends unknown[], R, E = Failure<R>> = ((...args: Args<A>) => Promise<CallResult<R, E>>) & {
  /** where it is called: `<form method="post" action={like.url}>` posts the form to it, without JavaScript */
  readonly url: string;
  /** (types only: the error()s it gives, for formResult) */
  readonly [failures]?: E;
};
/** A server function's arguments as the browser sends them: JSON's (see Wire), or a FormData alone, a form's body. */
type Args<A extends unknown[]> = A extends [infer X] ? (FormData extends X ? [Wire<Exclude<X, FormData>> | FormData] : [Wire<X>]) : { [I in keyof A]: Wire<A[I]> };
/** What a call resolves: `{ data }`, or `{ error, status }` for an error() it gave (check `error` first: `data` is then undefined). */
export type CallResult<R, E> = Outcome<Answer<Exclude<Awaited<R>, Response>>, E> & Called<Answer<Exclude<Awaited<R>, Response>>>;
/** A call's `{ data }` or `{ error, status }`, as formResult gives it (without the mark a resource reads). */
type Outcome<D, E> = { data: D; error?: undefined; status?: undefined } | Exclusive<E>;

/** Each error's body with the others' keys as `?: undefined`: `error?.tag` reads across them all, and narrows. */
type Exclusive<E> = Bodies<E> extends infer B ? (E extends { error: infer X; status: infer S } ? { error: Fill<X, KeysOf<B>>; status: S; data?: undefined } : E) : never;
type Bodies<E> = E extends { error: infer X } ? X : never;
type KeysOf<U> = U extends object ? keyof U : never;
type Fill<X, All extends PropertyKey> = X extends object
  ? [Exclude<All, keyof X>] extends [never]
    ? X
    : X & { readonly [K in Exclude<All, keyof X>]?: undefined }
  : X;

/** A schema fk checks a server function's input with: the Standard Schema interface (standardschema.dev), which Zod, Valibot and ArkType implement. */
export interface StandardSchema<I = unknown, O = I> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<O> | Promise<StandardResult<O>>;
    readonly types?: { readonly input: I; readonly output: O } | undefined;
  };
}
type StandardResult<O> =
  | { readonly value: O; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string; readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined }> };
/** What a schema takes, and what it gives (`server(schema, fn)`: the call's argument, and `fn`'s). */
export type SchemaInput<S extends StandardSchema> = NonNullable<S["~standard"]["types"]>["input"];
export type SchemaOutput<S extends StandardSchema> = NonNullable<S["~standard"]["types"]>["output"];
/** A schema's failure, as a call gives it: each issue's message and path (`["address", "street"]`, `["items", 0]`). */
export type Invalid = { error: { issues: { message: string; path: (string | number)[] }[] }; status: 422; data?: undefined };
/** A server function's result in the browser: JSON's, and undefined when it returns nothing (an answer with no body). */
type Answer<R> = unknown extends R ? R : Wired<Exclude<R, void | undefined>> | (undefined extends R ? undefined : void extends R ? undefined : never);

/** What a server function's call runs with: its middleware's locals and the request. */
interface FnScope {
  locals: Locals;
  request: Request;
  /** running after the response (after()): its cookies are sent */
  after?: boolean;
}
type Scope = { getStore(): FnScope | undefined; run<T>(s: FnScope, fn: () => T): T };
let scope: Scope | undefined;
/**
 * The scope `locals()` reads, made once and at once (the first calls of a
 * server may come together: each must run in the same one). Server only:
 * the browser's bundle never gets here.
 */
const fnScope = (): Scope =>
  (scope ??= new (process.getBuiltinModule("node:async_hooks") as typeof import("node:async_hooks")).AsyncLocalStorage<FnScope>());
/**
 * Runs `f` in the request's scope, with the locals `locals()` gives: a
 * middleware, a load, an endpoint's handler, a server function's call (and
 * the server functions they call). `cookies()` reads the request there.
 */
const inScope = <T>(locals: Locals, request: Request, f: () => T): T => fnScope().run({ locals, request }, f);

/** A cookie's options: `path` "/", `httpOnly`, `sameSite` "lax" and `secure` (but under fk dev over plain HTTP, or on localhost outside a build) unless given. */
export interface CookieOptions {
  path?: string;
  domain?: string;
  /** seconds */
  maxAge?: number;
  expires?: Date;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none";
}

/** The request's cookies, and those its answer sets (see cookies()). */
export interface Cookies {
  /** a cookie the request sent, or one set since */
  get(name: string): string | undefined;
  getAll(): Record<string, string>;
  /** set on the answer (`Set-Cookie`), with safe defaults (see CookieOptions) */
  set(name: string, value: string, options?: CookieOptions): void;
  /** removed from the browser (its path and domain as it was set with) */
  delete(name: string, options?: Pick<CookieOptions, "path" | "domain">): void;
}

/** A request's cookies: what it sent, what its answer sets (by name, path and domain), and whether that answer has gone. */
interface Jar {
  out: Map<string, string>;
  sent: boolean;
  /** whether the request's cookies were read (its answer is that visitor's: see withCookies) */
  seen: boolean;
  api: Cookies;
}

/**
 * Whether a request's cookies go without Secure (no HTTPS there): outside a
 * build, one for this machine itself, by the host the browser asked for (a
 * build's server: always Secure, a proxy's localhost Host or not); under fk dev, any
 * plain HTTP request (the app opened by the machine's IP, from a phone: the
 * browser would drop a Secure cookie, a sign-in lost without a word). Never
 * when the browser came by HTTPS (a proxy on this machine asks for
 * http://localhost, the site's cookies still Secure).
 */
const isLocal = (request: Request) =>
  request.headers.get("x-forwarded-proto")?.split(",")[0]!.trim() !== "https" &&
  !request.url.startsWith("https:") &&
  // (a build's server: never; behind a proxy on this machine its Host is localhost too, and Chrome
  // and Firefox take a Secure cookie on http://localhost)
  (process.env.FK_DEV === "1" || (process.env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(askedHost(request))));

/** What a cookie's path or domain cannot have. */
const ATTR = /[;\x00-\x1f\x7f]/;

/** A cookie's name: an HTTP token. */
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const parsedCookies = /* @__PURE__ */ new WeakMap<Request, Map<string, string>>();

/** The cookies a request sent, by name (the first of a name), their values decoded. */
function sentCookies(request: Request): Map<string, string> {
  // read once per request (the locale's, the session's, cookies()' reads)
  let read = parsedCookies.get(request);
  if (read !== undefined) return read;
  parsedCookies.set(request, (read = new Map<string, string>()));
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const name = part.slice(0, eq).trim();
    let value = part.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      value = decodeURIComponent(value);
    } catch {}
    if (!read.has(name)) read.set(name, value);
  }
  return read;
}

function jarOf(request: Request): Jar {
  // the Cookie header parsed when first read (a set reads it too: get() sees what was set)
  let sent: Map<string, string> | null = null;
  // its own copy: its writes are what its reads see (the request's parsed cookies shared, never changed)
  const read = () => ((jar.seen = true), (sent ??= new Map(sentCookies(request))));
  const jar: Jar = {
    out: new Map(),
    sent: false,
    seen: false,
    api: {
      get: (name) => read().get(name),
      getAll: () => Object.fromEntries(read()),
      set(name, value, o = {}) {
        if (!TOKEN.test(name)) throw new Error(`cookies().set(${JSON.stringify(name)}): not a cookie name (letters, digits and !#$%&'*+-.^_\`|~)`);
        if (jar.sent)
          throw new Error(
            fnScope().getStore()?.after
              ? `cookies().set(${JSON.stringify(name)}) in after(): the response is sent, its cookies with it. Set it before after() runs: in the middleware, the load or the function that called after()`
              : `cookies().set(${JSON.stringify(name)}): the answer's headers are sent (a streamed page's part under Suspense): set it in the middleware, a server function, or a load outside Suspense`,
          );
        const sameSite = o.sameSite ?? "lax";
        const path = o.path ?? "/";
        // a ";" would start another attribute (a Domain, a SameSite=None of someone else's choosing)
        if (ATTR.test(path) || (o.domain !== undefined && ATTR.test(o.domain)))
          throw new Error(`cookies().set(${JSON.stringify(name)}): its path or domain has a ";" or a control character: ${JSON.stringify(ATTR.test(path) ? path : o.domain)}`);
        // a Max-Age or an Expires that is no time: the browser ignores it, a cookie kept until it closes
        if (o.maxAge !== undefined && !Number.isFinite(o.maxAge))
          throw new Error(`cookies().set(${JSON.stringify(name)}): maxAge ${typeof o.maxAge === "string" ? JSON.stringify(o.maxAge) : String(o.maxAge)}: fk expected seconds, a finite number (an environment variable unset is NaN: give it a default)`);
        if (o.expires !== undefined && !(o.expires instanceof Date && Number.isFinite(o.expires.getTime())))
          throw new Error(`cookies().set(${JSON.stringify(name)}): expires ${o.expires instanceof Date ? "Invalid Date" : JSON.stringify(o.expires)}: fk expected a Date that is a time (new Date(…) of a valid date, or maxAge in seconds)`);
        let c = `${name}=${encodeURIComponent(value)}; Path=${path}`;
        if (o.domain !== undefined) c += `; Domain=${o.domain}`;
        if (o.maxAge !== undefined) c += `; Max-Age=${Math.floor(o.maxAge)}`;
        if (o.expires !== undefined) c += `; Expires=${o.expires.toUTCString()}`;
        if (o.httpOnly ?? true) c += "; HttpOnly";
        // SameSite=None needs Secure
        if ((o.secure ?? !isLocal(request)) || sameSite === "none") c += "; Secure";
        c += `; SameSite=${sameSite[0]!.toUpperCase()}${sameSite.slice(1)}`;
        jar.out.set(`${name};${path};${o.domain ?? ""}`, c);
        if (o.maxAge === 0 || (o.expires !== undefined && o.expires.getTime() <= Date.now())) read().delete(name);
        else read().set(name, value);
      },
      delete: (name, o = {}) => jar.api.set(name, "", { ...o, maxAge: 0, expires: new Date(0) }),
    },
  };
  return jar;
}

/**
 * On the server: the request's cookies (in a middleware, a server function,
 * a load or an endpoint): `cookies().get("session")`, and
 * `cookies().set("session", id)` on the answer, with safe defaults
 * (HttpOnly, SameSite=Lax, Path=/, Secure but on localhost).
 */
export function cookies(): Cookies {
  const s = scope?.getStore();
  if (s === undefined) throw new Error("cookies(): fk expected a request to read them from (a middleware, a server function, a load or an endpoint, while it runs), and found none: call it inside one of those, not at a module's top level nor after an await outside it");
  return jarFor(s.request).api;
}

/** A request's jar, made once. */
function jarFor(request: Request): Jar {
  const done = runs(request);
  let jar = done.get("cookies") as Jar | undefined;
  if (jar === undefined) {
    done.set("cookies", (jar = jarOf(request)));
    // its answer gone already, with none set: a set now is an error
    jar.sent = answered.has(request);
  }
  return jar;
}

/** The requests answered with no cookie set (see withCookies). */
const answered = new WeakSet<Request>();

/** `res` with the cookies the request's answer sets (once: after it, a set is an error). */
function withCookies(request: Request, res: Response): Response {
  const jar = loads.get(request)?.get("cookies") as Jar | undefined;
  if (jar === undefined) {
    // none set: a set after this is an error, not a cookie lost
    answered.add(request);
    return res;
  }
  if (jar.sent) return res;
  jar.sent = true;
  if (jar.out.size === 0 && !jar.seen) return res;
  // a copy: a redirect's or a fetch's headers are immutable, and a Response
  // the app shares between requests (a constant 204) must not keep one user's cookies
  res = copy(res);
  for (const c of jar.out.values()) res.headers.append("set-cookie", c);
  // an answer made from the visitor's cookies (a session read, a cookie set): that visitor's, never a
  // shared cache's (a CDN caching pages) for another, unless the app said how it is cached
  if (!res.headers.has("cache-control")) res.headers.set("cache-control", "private");
  if (!/(^|,)\s*(cookie|\*)\s*(,|$)/i.test(res.headers.get("vary") ?? "")) res.headers.append("vary", "Cookie");
  return res;
}

// ---------------------------------------------------------------------------
// Locales: the language in the URL, its messages, its formats (routes/i18n.ts)
// ---------------------------------------------------------------------------

/** How an app's languages work (routes/i18n.ts). */
export interface LocalesConfig<L extends string = string> {
  /** the default locale: its pages have no prefix (`/posts/x`) */
  default: L;
  /** the others: each under its prefix (`/pt/posts/x`) */
  others: readonly L[];
  /** the time zone dates are formatted in (format.date), the same on the server and in the browser; the server's by default */
  timeZone?: string;
  /**
   * Where a locale's missing messages come from (`{ "pt-PT": "pt-BR" }`: a
   * variant's file holds only what differs); one locale after another, as
   * far as the chain goes. Without it, every locale has every message.
   */
  fallback?: Partial<Record<L, L>>;
  /**
   * The site's origin (`"https://acme.com"`): each page's hreflang links are
   * full URLs on it, as search engines ask. Without it they go from the
   * site's root (`/pt/about`): never from a request's Host or
   * X-Forwarded-Host, which a cache would keep for everyone.
   */
  origin?: string;
}

/** routes/i18n.ts's default export (see locales): its locales' names, the type of `locale()` and `alternate()`. */
export interface Locales<L extends string = string> {
  readonly config: LocalesConfig<L>;
}

/** One of the app's locales, as routes/i18n.ts names them (`"en" | "pt"`); any string without fk's types. */
export type Locale = Register extends { locales: Locales<infer L> } ? L : string;

/**
 * The app's languages, as routes/i18n.ts exports it: `export default
 * locales({ default: "en", others: ["pt"] })`. Each locale's messages are
 * `messages/<locale>.ts`, the default's typing the others'.
 */
export const locales = <const D extends string, const O extends string = never>(config: {
  default: D;
  others: readonly O[];
  timeZone?: string;
  fallback?: Partial<Record<O, D | O>>;
  origin?: string;
}): Locales<D | O> => ({ config: config as LocalesConfig<D | O> });

/** A locale's messages, as messages/<default>.ts types them. */
export type Messages = Register extends { messages: infer M } ? M : Record<string, unknown>;

/** The app's locales and their messages (see configureLocales). */
interface I18n {
  def: string;
  all: string[];
  timeZone: string | undefined;
  /** the site's origin, for hreflang links ("": from the site's root) */
  origin: string;
  /** each locale's messages: the server's all, the browser's its page's (loaded before hydrating) */
  messages: Record<string, unknown>;
  /** the browser's: each locale's module, loaded when needed */
  load: Record<string, () => Promise<{ default: unknown }>> | undefined;
  /** the browser's locale */
  current: string | undefined;
}
let i18n: I18n | undefined;

/**
 * The CLI's server and client: routes/i18n.ts's export and each locale's
 * messages (the server's modules; the browser's imports, its page's loaded
 * here, before it hydrates).
 */
export function configureLocales(l: Locales, messages: Record<string, unknown> = {}): void {
  const c = l.config as LocalesConfig;
  if (process.env.FK_BROWSER !== "1" && c.origin !== undefined && !/^https?:\/\/[^/?#]+\/?$/.test(c.origin))
    throw new Error(`routes/i18n.ts: locales()'s origin: fk expected the site's origin, as "https://acme.com", and found ${JSON.stringify(c.origin)}${/^https?:\/\/[^/?#]+\/./.test(c.origin) ? ": a path after it is the deploy base, which fk adds (fk build --base)" : ""}`);
  i18n = { def: c.default, all: [c.default, ...c.others], timeZone: c.timeZone, origin: c.origin?.replace(/\/$/, "") ?? "", messages: {}, load: undefined, current: undefined };
  // the server: every locale's module (each message an export), a variant's
  // missing ones from its fallback's (the chain's first that has each)
  if (process.env.FK_BROWSER !== "1" && typeof window === "undefined")
    for (const k in messages) {
      const chain = [k];
      for (let f = c.fallback?.[k]; f !== undefined && !chain.includes(f); f = c.fallback?.[f]) chain.push(f);
      i18n.messages[k] = Object.assign({}, ...chain.reverse().map((x) => messages[x]));
    }
  else {
    // the browser: its page's locale, its messages arriving with each route's code (see routeMessages)
    const first = unbase(location.pathname).split("/")[1]!;
    const cur = (i18n.current = i18n.all.includes(first) && first !== c.default ? first : c.default);
    i18n.messages[cur] = {};
    // a link to another locale's page: loaded whole, with its messages (not a navigation in this one)
    otherDocuments((p) => underLocale(unbase(p))[0] !== cur);
  }
}

/**
 * In the browser: a route's module loaded with its messages, in the page's
 * locale (the CLI's client wraps each route's import with it): only the
 * messages the route and what it imports read (see the CLI's routeMessages).
 */
export const withMessages =
  (load: () => Promise<RouteModule>, each: Record<string, () => Promise<object>>) =>
  async (): Promise<RouteModule> => {
    const [m, own] = await Promise.all([load(), each[i18n!.current!]!()]);
    Object.assign(i18n!.messages[i18n!.current!] as object, own);
    return m;
  };

/** A locale's prefix: "" for the default, "/pt" for another. */
const prefixOf = (l: string) => (i18n === undefined || l === i18n.def ? "" : "/" + l);

/**
 * A load's data key at a page's public path (a built file's): under a locale's prefix, the key of the
 * path without it, then prefixed (a folder's parameters where the routes see them: /pt/users/1 and
 * /pt/users/2 are two keys, the root layout's data in each locale its own).
 */
function publicDataKey(e: RouteEntry, path: string): string {
  if (i18n === undefined) return dataKey(e, path);
  const [l, rest] = underLocale(path);
  const key = dataKey(e, rest);
  return prefixOf(l) + (key === "/" && l !== i18n.def ? "" : key);
}

/** A path's first segment ("/pt/posts/x": "pt"), without splitting it whole. */
const firstSegment = (path: string) => {
  const end = path.indexOf("/", 1);
  return end === -1 ? path.slice(1) : path.slice(1, end);
};

/** The locale a path is under ("/pt/posts/x": "pt"), and the path without it; the default's with no prefix. */
function underLocale(path: string): [string, string] {
  const first = firstSegment(path);
  if (first !== i18n!.def && i18n!.all.includes(first)) return [first, path.slice(first.length + 1) || "/"];
  return [i18n!.def, path];
}

const LOCALE_COOKIE = /(?:^|;)\s*locale=([^;]*)/;
/** How long it is kept: a year. */
const LOCALE_KEPT = { maxAge: 60 * 60 * 24 * 365 };

/** The `locale` cookie's value, read alone (a locale's name: nothing to decode; the request's other cookies left unparsed). */
function localeCookie(request: Request): string | undefined {
  const c = request.headers.get("cookie");
  return c === null ? undefined : LOCALE_COOKIE.exec(c)?.[1]!.trim();
}

/** The reader's language among the app's: their choice (the `locale` cookie), or Accept-Language's first the app has. */
function preferred(request: Request): string | undefined {
  const chosen = localeCookie(request);
  if (chosen !== undefined && i18n!.all.includes(chosen)) return chosen;
  // (RFC 9110: `tag;q=0.5`, with spaces around the `;` too and `Q` in any case; q=0 is "not this one")
  const asked = (request.headers.get("accept-language") ?? "")
    .split(",")
    .map((x) => {
      const [tag, ...params] = x.split(";").map((p) => p.trim());
      const w = params.find((p) => /^q\s*=/i.test(p));
      return { tag: tag!.toLowerCase(), q: w === undefined ? 1 : Number(w.slice(w.indexOf("=") + 1).trim()) };
    })
    .filter((a) => a.q > 0 && a.q <= 1)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of asked) {
    // as asked, then with its last part off, one by one (RFC 4647: zh-Hant-TW, zh-Hant, zh)
    for (let t = tag; t !== ""; t = t.slice(0, Math.max(t.lastIndexOf("-"), 0))) {
      const hit = i18n!.all.find((l) => l.toLowerCase() === t);
      if (hit !== undefined) return hit;
    }
    // another region's of the same language and script (pt or pt-PT: pt-BR; zh-TW: zh-Hant, never zh-Hans)
    const want = written(tag);
    const near = want === undefined ? undefined : i18n!.all.find((l) => written(l) === want);
    if (near !== undefined) return near;
  }
  return undefined;
}

/** A tag's language and script ("pt-Latn"), the script its region implies when it names none; undefined for no tag (`*`, a malformed one). */
function written(tag: string): string | undefined {
  try {
    const l = new Intl.Locale(tag).maximize();
    return l.language + "-" + l.script;
  } catch {
    return undefined;
  }
}

/**
 * On the server, before anything (the CLI's server calls it): the request's
 * locale from its path's prefix (a call or a form from a page: that page's),
 * and the request as the routes see it, without the prefix. A page with the
 * default's prefix redirects to it without; the root sends a reader to their
 * language. A page asked for remembers its locale (the `locale` cookie), and
 * so does the default's prefix alone (`/en/`), on its way to the root.
 */
export function localize(request: Request): Request | Response {
  if (i18n === undefined) return request;
  // the path, without parsing the whole URL (as endpointResponse)
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const pathname = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
  const h = request.headers;
  const get = request.method === "GET" && !h.has("x-fk-data");
  // a page a browser asked for (not an endpoint, a call or its data): its locale remembered, its root redirected
  const page = get && (h.get("accept")?.includes("text/html") ?? false);
  const first = firstSegment(pathname);
  // the default's prefix: the path without it (its leading slashes one: /en//evil.com is /evil.com, never another site's //evil.com)
  if ((get || (request.method === "HEAD" && !h.has("x-fk-data"))) && first === i18n.def && i18n.all.length > 1) {
    const to = pathname.slice(first.length + 1).replace(/^[/\\]+/, "/") || "/";
    const location = BASE + to + (q === -1 ? "" : href.slice(q));
    if (to !== "/") return new Response(null, { status: 301, headers: { location } });
    // its home (alternate()'s link): the reader's choice, or the root sends them back to the locale they leave.
    // Never kept: a redirect from a cache sets no cookie. One fetched ahead of a click is no choice: refused, the click asks
    if (/\bprefetch\b/.test(h.get("sec-purpose") ?? "")) return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
    if (page) jarFor(request).api.set("locale", first, LOCALE_KEPT);
    return withCookies(request, new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } }));
  }
  // a call or a form from a page: that page's locale (its path in a header)
  const call = pathname.startsWith("/__fk/fn/");
  const by = call ? (h.get("x-fk-page") ?? h.get("referer")) : null;
  // (a value that is no path nor URL: no page, as without one; never the request's error)
  const byPath = by === null ? null : unbase(by.startsWith("/") ? by : (URL.parse(by)?.pathname ?? ""));
  const [l, path] = underLocale(byPath ?? pathname);
  if (page && pathname === "/") {
    const want = preferred(request);
    if (want !== undefined && want !== i18n.def) return new Response(null, { status: 302, headers: { location: BASE + "/" + want + (q === -1 ? "" : href.slice(q)), vary: "accept-language, cookie" } });
  }
  let r = request;
  if (l !== i18n.def) {
    // a call keeps its path and the page it names (its form's answer goes back there, prefix and query
    // kept: the page's path for the routes is read without them, see routesPath)
    if (byPath === null) {
      r = new Request(href.slice(0, from) + path + (q === -1 ? "" : href.slice(q)), request);
      // the URL as it was asked, for the router (its links' aria-current): with the prefix
      runs(r).set("url", (loads.get(request)?.get("url") as string | undefined) ?? request.url);
      if (loads.get(request)?.get("build") === true) runs(r).set("build", true);
    }
    runs(r).set("locale", l);
  }
  // a page in a locale: the reader's choice for the root's next visit (set once: a browser keeps it)
  if (page && localeCookie(request) !== l) jarFor(r).api.set("locale", l, LOCALE_KEPT);
  return r;
}

/** A page's path as the browser has it (a call's x-fk-page, a form's Referer) as the routes see it: without the deploy base and the locale's prefix. */
const routesPath = (path: string): string => {
  const p = unbase(path);
  return i18n === undefined ? p : underLocale(p)[1];
};

/** In the browser: the page's path without its locale's prefix, and that prefix (the router's base), for the CLI's client. */
export const localPath = (): string => underLocale(unbase(location.pathname))[1];
export const localBase = (): string => (process.env.FK_BASE ?? "") + prefixOf(i18n!.current!);

/** A request's locale (see localize): its page's `<html lang>`. */
export const requestLocale = (request: Request): string | undefined => (runs(request).get("locale") as string | undefined) ?? i18n?.def;

/** The base a request's routes render under: its locale's prefix (see FileRouter). */
export const localeBase = (request: Request): string => BASE + prefixOf((runs(request).get("locale") as string | undefined) ?? i18n?.def ?? "");

/** Each route's messages' scripts by locale ("pt 3"), as the build wrote them (`process.env.FK_LOCALE_JS`); none in fk dev. */
let localeJs: Record<string, string[]> | undefined;

/**
 * A page's hreflang links (each locale's version of it, and the default's as
 * x-default), and its locale's messages' script announced: fetched with the
 * entry, not once the entry asks for it (it waits for them to hydrate).
 */
export function localeHead(request: Request): string {
  if (i18n === undefined) return "";
  // (its messages' scripts are announced with its routes': see routeHead)
  // the path and query from the URL's text, each escaped once (not a URL parsed, per page)
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const path = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
  // the site's origin as the app gives it (locales({ origin })), else from its root: never the request's
  // Host or X-Forwarded-Host (a cache keeps the page for everyone, its links to whatever host one asked)
  const origin = esc(i18n.origin);
  const tail = esc(path) + (q === -1 ? "" : esc(href.slice(q)));
  const root = path === "/" ? (q === -1 ? "" : esc(href.slice(q))) : tail;
  const at = (l: string) => origin + BASE + prefixOf(l) + (l !== i18n!.def ? root : tail);
  let out = "";
  for (const l of i18n.all) out += `<link rel="alternate" hreflang="${l}" href="${at(l)}">`;
  return out + `<link rel="alternate" hreflang="x-default" href="${at(i18n.def)}">`;
}

/** An attribute's value written safely. */
const esc = (s: string) => (/[&"<]/.test(s) ? s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;") : s);

/**
 * The current locale: the page's (its URL's prefix), in a component, a load,
 * an endpoint, a server function or a middleware. Without routes/i18n.ts, an
 * error saying so.
 */
export function locale(): Locale {
  if (i18n === undefined)
    throw new Error(process.env.NODE_ENV !== "production" ? "locale(): fk expected routes/i18n.ts (export default locales({ default: \"en\", others: [\"pt\"] })) and found none" : "locale(): no routes/i18n.ts");
  // the browser's: known since it started (the server's part below left out of its build)
  if (i18n.current !== undefined || process.env.FK_BROWSER === "1") return i18n.current! as Locale;
  const st = scope?.getStore();
  if (st !== undefined) return ((runs(st.request).get("locale") as string | undefined) ?? i18n.def) as Locale;
  // rendering on the server: the router's base is its locale's prefix (after the deploy base: see localeBase)
  const b = routerBase().slice(BASE.length);
  return (b === "" ? i18n.def : b.slice(1)) as Locale;
}

/** The current locale's messages (messages/<locale>.ts), typed by the default's. */
export function messages(): Messages {
  const l = locale();
  return i18n!.messages[l] as Messages;
}

/**
 * The current page in another locale (`alternate("pt")`: "/pt/posts/x"): a
 * language switcher's link (a full load, its messages; `hreflang` on it for
 * search engines and screen readers). The home page in the default locale,
 * from another's, is "/en/": the server remembers the choice and sends the
 * reader to "/", which alone sends them to the language they chose before.
 */
export function alternate(l: Locale): string {
  const where = url().value;
  // (a static host has no such answer, nor sends a reader from "/": the page itself)
  if (process.env.FK_STATIC !== "1" && where.pathname === "/" && l === i18n?.def && l !== locale()) return `/${l}/` + where.search;
  return prefixOf(l) + (where.pathname === "/" && prefixOf(l) !== "" ? "" : where.pathname) + where.search;
}

const rules = new Map<string, Intl.PluralRules>();
/**
 * The form of `n` in the current locale (`Intl.PluralRules`: one, few,
 * many, other… as each language has them): `plural(n, { one: `${n} item`,
 * other: `${n} items` })`. A form is a language's category, not a number:
 * 0 is `one` in Portuguese and French, `other` in English. `zero`, given,
 * is an exact 0 in every language (and the category of those that have
 * one: Arabic, Latvian): `plural(n, { zero: "No items", … })`.
 */
export function plural<T>(n: number, forms: { zero?: T; one?: T; two?: T; few?: T; many?: T; other: T }): T {
  if (n === 0 && forms.zero !== undefined) return forms.zero;
  const l = locale();
  let r = rules.get(l);
  if (r === undefined) rules.set(l, (r = new Intl.PluralRules(l)));
  return forms[r.select(n) as keyof typeof forms] ?? forms.other;
}

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
const formatter = <F>(kind: string, options: object | undefined, make: (l: string, o: object) => F): F => {
  const l = locale();
  const o = options ?? NO_OPTIONS;
  // the same options object as the last call (a constant, a loop): no key to build
  if (o === last.o && kind === last.kind && l === last.l) return last.f as F;
  const key = kind + l + JSON.stringify(o);
  let f = formats.get(key) as F | undefined;
  if (f === undefined) formats.set(key, (f = make(l, o)) as never);
  last.o = o;
  last.kind = kind;
  last.l = l;
  last.f = f;
  return f;
};
const NO_OPTIONS = {};
/** The last formatter asked for, by its options object, kind and locale. */
const last: { o: object | undefined; kind: string; l: string; f: unknown } = { o: undefined, kind: "", l: "", f: undefined };

/**
 * The current locale's numbers and dates (`Intl`), each formatter made once:
 * `format.number(9.9, { style: "currency", currency: "BRL" })`,
 * `format.date(d, { dateStyle: "long" })`, dates in the app's time zone
 * (routes/i18n.ts): the same text on the server and in the browser.
 */
export const format = {
  number: (n: number | bigint, options?: Intl.NumberFormatOptions): string => formatter("n", options, (l, o) => new Intl.NumberFormat(l, o)).format(n),
  date: (d: Date | number, options?: Intl.DateTimeFormatOptions): string =>
    formatter("d", options, (l, o) => new Intl.DateTimeFormat(l, { timeZone: i18n?.timeZone, ...o })).format(d),
};

// ---------------------------------------------------------------------------
// Sessions: who a request is, kept between requests (routes/session.ts)
// ---------------------------------------------------------------------------

/**
 * An app's own store for sessions (Redis, Postgres): each session's data
 * as a string by its id, until `expires`. Its methods may be async.
 */
export interface SessionStore {
  get(id: string): string | null | undefined | Promise<string | null | undefined>;
  set(id: string, value: string, expires: Date): unknown;
  delete(id: string): unknown;
}

/** How an app's sessions work (routes/session.ts): every field optional. */
export interface SessionsConfig<T> {
  /**
   * What seals them: one secret, or several to rotate (the first seals, each
   * opens). `SESSION_SECRET` by default. Needed with the data in the cookie
   * (no store); with a store, the cookie holds a random id and a secret, if
   * given, seals it too.
   */
  secret?: string | readonly (string | undefined)[];
  /** seconds a session lasts, unless `set` says otherwise: 7 days by default */
  maxAge?: number;
  /**
   * Whether a session in use lasts (true by default): one past half its
   * lifetime is renewed for its whole lifetime again by the next request
   * that reads it (one write per half-life, not one per request). False: it
   * ends `maxAge` after `set`, used or not.
   */
  rolling?: boolean;
  /** the cookie: its name ("session" by default), path ("/") and domain (`.example.com`: its subdomains too) */
  cookie?: { name?: string; path?: string; domain?: string };
  /**
   * Where the data lives: by default in the cookie, encrypted (~4 kB at
   * most), on every platform. A store keeps it on the server, and a session
   * can be ended at once: `sqliteStore("sessions.sqlite")` on Bun, or the
   * app's own `{ get, set, delete }` (Redis, Postgres, Cloudflare's D1).
   */
  store?: SessionStore;
  /**
   * What is read checked (a session kept from before a deploy that changed
   * its fields): returns the data, or throws to drop it. Its return type is
   * the session's.
   */
  data?: (stored: unknown) => T;
}

declare const SESSION: unique symbol;
/** routes/session.ts's default export (see sessions): its data's type reaches every `session()` through fk's types. */
export interface Sessions<T> {
  readonly config: SessionsConfig<T>;
  readonly [SESSION]?: T;
}

/** A session's data, as routes/session.ts types it (`sessions<{ userId: string }>()`); without it, any object. */
export type SessionData = Register extends { session: Sessions<infer T> } ? T : Record<string, unknown>;

/** The current request's session (see session()). */
export interface Session<T> {
  /** its data, or undefined: none, expired, changed by hand, or dropped by `data` */
  readonly value: T | undefined;
  /** keeps `data` (a new seal, or a new id: never the one the request came with), for `maxAge` seconds or the app's */
  set(data: T, options?: { maxAge?: number }): void;
  /** changes some of its fields, keeping the others, its lifetime and, with a store, its id: an error with no session (`set` starts one) */
  update(fields: Partial<T>): void;
  /** ends it: the cookie removed, and with a store its data deleted, so the cookie, replayed from anywhere, opens nothing (the user's other sessions, on other devices, go on) */
  clear(): void;
}

/**
 * How an app's sessions work, as routes/session.ts exports it (optional:
 * without it, the defaults): `export default sessions<{ userId: string
 * }>({ maxAge: 86400, store: sqliteStore("sessions.sqlite") })`. Its type is every
 * `session()`'s.
 */
export function sessions<T = Record<string, unknown>>(config: SessionsConfig<T> = {}): Sessions<T> {
  return { config };
}

/** The app's sessions, resolved once (see configureSessions). */
interface Resolved {
  name: string;
  path: string;
  domain: string | undefined;
  maxAge: number;
  rolling: boolean;
  data: ((stored: unknown) => unknown) | undefined;
  /** the secrets given (the cookie needs one; a store's id is sealed only with one) */
  secrets: string[];
  keys: Buffer[] | undefined;
  store: SessionStore | undefined;
  /** the store as a promise, made once (the code that uses it awaits it) */
  opened: Promise<SessionStore> | undefined;
}
let sess: Resolved | undefined;

/** The CLI's server: routes/session.ts's export, or none (the defaults). */
export function configureSessions(s?: Sessions<unknown>): void {
  const c = s?.config ?? {};
  if (typeof c.store === "string")
    throw new Error(
      `routes/session.ts: store: ${JSON.stringify(c.store)}, a string. fk expected a store object: sqliteStore(${JSON.stringify(c.store)}) from fk/routes for a SQLite file on Bun, or the app's own { get, set, delete }.`,
    );
  const given = c.secret === undefined ? [process.env.SESSION_SECRET] : typeof c.secret === "string" ? [c.secret] : c.secret;
  sess = {
    name: c.cookie?.name ?? "session",
    path: c.cookie?.path ?? "/",
    domain: c.cookie?.domain,
    maxAge: c.maxAge ?? 7 * 24 * 60 * 60,
    rolling: c.rolling ?? true,
    data: c.data,
    secrets: given.filter((x): x is string => typeof x === "string" && x !== ""),
    keys: undefined,
    store: c.store,
    opened: c.store === undefined ? undefined : Promise.resolve(c.store),
  };
}

/** Node's crypto in Bun, at run time (the browser's build bundles this module too): AES-GCM synchronous, ~1 µs a seal where Web Crypto's async one takes ~80. */
const nodeCrypto = () => process.getBuiltinModule("node:crypto") as typeof import("node:crypto");

/**
 * The fewest characters a secret has: a key is its SHA-256, one hash, so a short
 * one is guessed from a cookie in moments, and with it any session written.
 * (`openssl rand -base64 32` makes 44.)
 */
const SECRET_MIN = 32;

/**
 * The keys that seal: one per secret (its SHA-256). None in development: one
 * made now, its sessions lasting until the server restarts; none in
 * production: an error naming what to set. A short secret: in production an
 * error, in development a warning.
 */
function keysOf(c: Resolved): Buffer[] {
  if (c.keys !== undefined) return c.keys;
  const crypto = nodeCrypto();
  if (c.secrets.length > 0) {
    const short = c.secrets.find((x) => x.length < SECRET_MIN);
    if (short !== undefined) {
      const why = `session(): a secret of ${short.length} characters. fk expected a long random string, ${SECRET_MIN} characters or more (\`openssl rand -base64 32\`): a short one is guessed from a cookie, and with it anyone's session written`;
      if (process.env.NODE_ENV === "production") throw new Error(why);
      console.warn(`\x1b[33mfk\x1b[0m ${why}`);
    }
    return (c.keys = c.secrets.map((x) => crypto.createHash("sha256").update(x).digest()));
  }
  if (process.env.NODE_ENV === "production")
    throw new Error(
      "session(): no secret to seal sessions with. fk expected SESSION_SECRET in the environment (or `secret` in routes/session.ts): a long random string, the same on every server (`openssl rand -base64 32`). With a store, none is needed.",
    );
  console.warn("\x1b[33mfk\x1b[0m sessions: no SESSION_SECRET, one made for this run (sessions end when the server restarts)");
  return (c.keys = [crypto.randomBytes(32)]);
}

/**
 * At the built server's start (routes/session.ts given): with the data in
 * the cookie and no secret, or with a short one, the error a first sign-in
 * would give, now, so a deploy fails at once and not at its first user. With
 * a store, no secret is needed: only one given is checked.
 */
export function checkSessions(): void {
  if (sess !== undefined && (sess.store === undefined || sess.secrets.length > 0)) keysOf(sess);
}

/** `text` encrypted and authenticated with the first key: "1." and the nonce, ciphertext and tag, base64url. */
function seal(c: Resolved, text: string): string {
  const crypto = nodeCrypto();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keysOf(c)[0]!, iv);
  return "1." + Buffer.concat([iv, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

/** What `seal` made, opened by any of the keys; undefined if none does (changed, another secret, not a seal). */
function unseal(c: Resolved, sealed: string): string | undefined {
  if (!sealed.startsWith("1.")) return undefined;
  const bytes = Buffer.from(sealed.slice(2), "base64url");
  if (bytes.length < 28) return undefined;
  const crypto = nodeCrypto();
  for (const key of keysOf(c))
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      d.setAuthTag(bytes.subarray(bytes.length - 16));
      return Buffer.concat([d.update(bytes.subarray(12, bytes.length - 16)), d.final()]).toString("utf8");
    } catch {}
  return undefined;
}

/**
 * Sessions in a SQLite file, on a server with a disk that lasts (Bun, a
 * container with a volume): `store: sqliteStore("sessions.sqlite")` in
 * routes/session.ts. The file is made when the first session is read or
 * written; an expired session is deleted as new ones come.
 */
export function sqliteStore(file: string): SessionStore {
  let swept = 0;
  type Queries = { get(id: string): string | undefined; put(id: string, value: string, expires: number): void; del(id: string): void };
  let q: Queries | undefined;
  let opening: Promise<Queries> | undefined;
  const open = async (): Promise<Queries> => {
    // (named at run time, joined so no build folds it: the browser's build, which bundles this module too, would refuse a Bun builtin)
    const sqlite = ["bun", "sqlite"].join(":");
    const { Database } = (await import(sqlite)) as typeof import("bun:sqlite");
    const db = new Database(file, { create: true });
    // (another process writing the file is waited for: SQLite's own wait is 0, an error at once. A few ms as a rule, the
    // whole server waiting; 5 s at most, as with 1 s two processes writing without a pause still met the error)
    db.run("PRAGMA busy_timeout = 5000");
    db.run("CREATE TABLE IF NOT EXISTS fk_sessions (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
    db.run(EXPIRES_INDEX);
    const get = db.query<{ value: string }, [string, number]>("SELECT value FROM fk_sessions WHERE id = ? AND expires > ?");
    const put = db.query("INSERT OR REPLACE INTO fk_sessions (id, value, expires) VALUES (?, ?, ?)");
    const del = db.query("DELETE FROM fk_sessions WHERE id = ?");
    const expired = db.query("DELETE FROM fk_sessions WHERE expires <= ?");
    return (q = {
      get: (id) => get.get(id, Date.now())?.value,
      put: (id, value, expires) => {
        // the expired ones go as new ones come (by the index, a minute apart at most: not a scan per new session)
        const now = Date.now();
        if (now - swept >= SWEEP) (swept = now), expired.run(now);
        put.run(id, value, expires);
      },
      del: (id) => void del.run(id),
    });
  };
  // (synchronous once open: a request with a session waits for no promise)
  // (one that fails is not kept: the next request opens it again)
  const ready = () => q ?? (opening ??= open().catch((e) => ((opening = undefined), Promise.reject(e))));
  return {
    get(id) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.get(id)) : r.get(id);
    },
    set(id, value, expires) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.put(id, value, expires.getTime())) : r.put(id, value, expires.getTime());
    },
    delete(id) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.del(id)) : r.del(id);
    },
  };
}

/** The stores fk dev keeps in memory for a platform's own (objectStore, d1Store, kvStore), by their name. */
const devStores = new Map<string, SessionStore>();

/**
 * A store the platform holds (`which` says it for an error): `own()` once
 * it serves; in fk dev on Bun, without it, one in memory (warned once: its
 * sessions end with the process); built for a server without it, an error.
 */
function platformStore(which: string, own: () => SessionStore | undefined, missing: string): SessionStore {
  const store = (): SessionStore => {
    const s = own();
    if (s !== undefined) return s;
    if (process.env.NODE_ENV === "production") throw new Error(`routes/session.ts: ${which}: ${missing}`);
    let m = devStores.get(which);
    if (m === undefined) {
      console.warn(`\x1b[33mfk\x1b[0m sessions: ${which} kept in memory in fk dev (they end when it restarts); built with fk build --target cloudflare, they are Cloudflare's`);
      const data = new Map<string, [string, number]>();
      devStores.set(
        which,
        (m = {
          get: (id) => {
            const v = data.get(id);
            return v !== undefined && v[1] > Date.now() ? v[0] : undefined;
          },
          set: (id, value, expires) => void data.set(id, [value, expires.getTime()]),
          delete: (id) => void data.delete(id),
        }),
      );
    }
    return m;
  };
  return { get: (id) => store().get(id), set: (id, value, expires) => store().set(id, value, expires), delete: (id) => store().delete(id) };
}

/** A binding of the platform's (Cloudflare's env), by its name. */
const bindingOf = <T>(name: string): T | undefined => platformNow?.env?.[name] as T | undefined;

/**
 * Sessions in Cloudflare Durable Objects, one per session (fk build
 * --target cloudflare writes the class and its binding): read and written
 * where they are, consistent at once (a session ended is ended
 * everywhere), deleted when they expire. `store: objectStore()` in
 * routes/session.ts; in fk dev, in memory.
 */
export function objectStore(): SessionStore {
  return platformStore("objectStore()", () => platformNow?.sessions, "fk expected Cloudflare's Durable Objects (fk build --target cloudflare), and the server has none: on Bun, sqliteStore(file) keeps sessions in a file");
}

/** What fk uses of a D1 database (Cloudflare's), by its shape. */
interface D1Like {
  prepare(sql: string): { bind(...values: unknown[]): { first<T>(column: string): Promise<T | null>; run(): Promise<unknown> } };
  exec(sql: string): Promise<unknown>;
}

/** The stores' index on when a session ends, and how far apart (ms) their expired are deleted at most. */
const EXPIRES_INDEX = "CREATE INDEX IF NOT EXISTS fk_sessions_expires ON fk_sessions (expires)";
const SWEEP = 60_000;

/**
 * Sessions in a Cloudflare D1 database, the binding named `binding` in the
 * app's wrangler.jsonc (`d1_databases`): a table fk makes (fk_sessions),
 * the expired deleted as new ones come. In fk dev, in memory.
 */
export function d1Store(binding: string): SessionStore {
  let made: Promise<unknown> | undefined;
  let swept = 0;
  const own = (): SessionStore | undefined => {
    const db = bindingOf<D1Like>(binding);
    if (db === undefined) return undefined;
    const ready = () => (made ??= db.exec("CREATE TABLE IF NOT EXISTS fk_sessions (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)").then(() => db.exec(EXPIRES_INDEX)).catch((e) => ((made = undefined), Promise.reject(e))));
    return {
      get: async (id) => (await ready(), (await db.prepare("SELECT value FROM fk_sessions WHERE id = ? AND expires > ?").bind(id, Date.now()).first<string>("value")) ?? undefined),
      set: async (id, value, expires) => {
        await ready();
        // the expired ones go as new ones come (by the index, a minute apart at most)
        const now = Date.now();
        if (now - swept >= SWEEP) (swept = now), await db.prepare("DELETE FROM fk_sessions WHERE expires <= ?").bind(now).run();
        await db.prepare("INSERT OR REPLACE INTO fk_sessions (id, value, expires) VALUES (?, ?, ?)").bind(id, value, expires.getTime()).run();
      },
      delete: async (id) => (await ready(), await db.prepare("DELETE FROM fk_sessions WHERE id = ?").bind(id).run()),
    };
  };
  return platformStore(`d1Store("${binding}")`, own, `fk expected a D1 database bound as ${binding} (d1_databases in wrangler.jsonc, built with fk build --target cloudflare), and found none`);
}

/** What fk uses of a KV namespace (Cloudflare's), by its shape. */
interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options: { expiration: number }): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

/**
 * Sessions in a Cloudflare KV namespace, the binding named `binding` in
 * the app's wrangler.jsonc (`kv_namespaces`), each expiring with its
 * session. KV is eventually consistent: a session ended may still open for
 * up to a minute elsewhere (objectStore() is consistent). In fk dev, in memory.
 */
export function kvStore(binding: string): SessionStore {
  const own = (): SessionStore | undefined => {
    const kv = bindingOf<KVLike>(binding);
    if (kv === undefined) return undefined;
    return {
      get: async (id) => (await kv.get(id)) ?? undefined,
      // (KV's expiry: seconds, a minute ahead at least)
      set: (id, value, expires) => kv.put(id, value, { expiration: Math.max(Math.ceil(expires.getTime() / 1000), Math.ceil(Date.now() / 1000) + 60) }),
      delete: (id) => kv.delete(id),
    };
  };
  return platformStore(`kvStore("${binding}")`, own, `fk expected a KV namespace bound as ${binding} (kv_namespaces in wrangler.jsonc, built with fk build --target cloudflare), and found none`);
}

/** The store as a promise (the code that uses it awaits it), or none: the data in the cookie. */
const storeOf = (c: Resolved) => c.opened;

/** A request's session: what it came with, and the writes its answer waits for. */
interface SessionState {
  /** its cookie read (by openSession, or by session()'s first call) */
  read: boolean;
  value: unknown;
  /** with a store, the id its data is under */
  id: string | undefined;
  /** its lifetime, in seconds (set's, or the app's) */
  maxAge: number;
  pending: Promise<unknown>[];
  /** its store's writes, one after another (the last is pending's last) */
  chain: Promise<unknown>;
  /** how many times it was written: a write sees whether a later one superseded it */
  writes: number;
  api: Session<unknown>;
}

/**
 * Opens the request's session before its middleware, loads and handlers run
 * (the CLI's server calls it first): its cookie opened, or its data read
 * from the store, so `session().value` is there at once. A request with no
 * session cookie costs a header read.
 */
export function openSession(request: Request): Promise<void> | undefined {
  const c = (sess ??= (configureSessions(), sess!));
  // no session cookie: nothing to read, nothing made (session(), if called, makes its state)
  if (!request.headers.get("cookie")?.includes(c.name + "=")) return undefined;
  return readSession(request, c);
}

/** A request's session state, made once: when its cookie is read, or when session() is first called. */
function stateOf(request: Request, c: Resolved): SessionState {
  let st = runs(request).get("session") as SessionState | undefined;
  if (st === undefined) {
    st = { read: false, value: undefined, id: undefined, maxAge: c.maxAge, pending: [], chain: Promise.resolve(), writes: 0, api: null! };
    st.api = sessionApi(request, c, st);
    runs(request).set("session", st);
  }
  return st;
}

/** The session the request's cookie holds: opened, or read from the store. */
async function readSession(request: Request, c: Resolved): Promise<void> {
  const st = stateOf(request, c);
  st.read = true;
  const raw = sentCookies(request).get(c.name);
  if (raw === undefined || raw === "") return;
  let text: string | null | undefined;
  const store = storeOf(c);
  if (store !== undefined) {
    const id = c.secrets.length > 0 ? unseal(c, raw) : raw;
    // an id fk made (sessionId: 22 characters), or none: any other cookie of that
    // name (sent by hand, another app's on the domain) never reaches the store,
    // where it could fail (KV takes keys of 512 bytes at most: a 1101, every request)
    if (id === undefined || !SESSION_ID.test(id)) return;
    text = await (await store).get(id);
    if (text != null) st.id = id;
  } else text = unseal(c, raw);
  stored(c, st, text);
}

/**
 * The session in the request's cookie, opened now (synchronous: the data is
 * in the cookie): session()'s first call, in an app without routes/session.ts,
 * whose server does not open sessions before it answers (an app that never
 * calls session() carries none of this).
 */
function readCookie(request: Request, c: Resolved, st: SessionState): void {
  st.read = true;
  const raw = sentCookies(request).get(c.name);
  if (raw !== undefined && raw !== "") stored(c, st, unseal(c, raw));
}

/** A session's stored text, into its state: parsed, unexpired, checked by `data`; renewed past half its lifetime. */
function stored(c: Resolved, st: SessionState, text: string | null | undefined): void {
  if (text == null) return;
  let stored: { d: unknown; e: number; m?: number };
  try {
    stored = JSON.parse(text);
  } catch {
    return;
  }
  if (!(stored.e > Date.now())) return;
  if (c.data === undefined) st.value = stored.d;
  else
    try {
      st.value = c.data(stored.d);
    } catch {
      return;
    }
  if (stored.m !== undefined) st.maxAge = stored.m;
  // in use past half its lifetime: renewed for all of it, its data and id the same
  if (c.rolling && stored.m !== undefined && stored.e - Date.now() < (stored.m * 1000) / 2) st.api.update({});
}

/** What sessionId makes: 16 bytes, base64url. */
const SESSION_ID = /^[\w-]{22}$/;

/** A new session id: 128 random bits, no one guesses it. */
const sessionId = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");

/** The largest session cookie value browsers keep for sure (4 kB, with its name and attributes). */
const SESSION_MAX = 3800;

/** A store's write, after the session's earlier ones (a write then a delete of the same id, in order). */
function later(st: SessionState, work: () => Promise<unknown>): void {
  st.chain = st.chain.catch(() => {}).then(work);
  st.pending.push(st.chain);
}

function sessionApi(request: Request, c: Resolved, st: SessionState): Session<unknown> {
  const options = (maxAge: number) => ({ path: c.path, domain: c.domain, maxAge });
  /** Keeps `data` for `maxAge` seconds; `fresh`: a new session (a new id with a store, the old one deleted). */
  const write = (data: unknown, maxAge: number, fresh: boolean) => {
    const text = JSON.stringify({ d: data, e: Date.now() + maxAge * 1000, m: maxAge });
    const store = storeOf(c);
    // its sealed size known now: base64url of the nonce, the text and the tag
    if (store === undefined && Math.ceil(((28 + new TextEncoder().encode(text).length) * 4) / 3) + 2 > SESSION_MAX)
      throw new Error(
        `session(): its data is too big for a cookie (${new TextEncoder().encode(text).length} bytes; a browser keeps 4 kB with the seal). fk expected less: keep an id and read the rest from the database, or give routes/session.ts a store (\`store: sqliteStore("sessions.sqlite")\`).`,
      );
    const jar = jarFor(request).api;
    if (store === undefined) jar.set(c.name, seal(c, text), options(maxAge));
    else {
      // the cookie set now (an answer already sent is an error here, not lost later), its value once stored
      jar.set(c.name, "", options(maxAge));
      const old = st.id;
      // a new session, a new id: a sign-in never keeps the id the request came with
      const id = fresh || old === undefined ? sessionId() : old;
      st.id = id;
      const write = ++st.writes;
      later(st, async () => {
        const s = await store;
        if (old !== undefined && old !== id) await s.delete(old);
        // a later set() or clear() in the same request (a renewal, then a sign-in or a sign-out): its data, not this
        if (write !== st.writes) return;
        await s.set(id, text, new Date(Date.now() + maxAge * 1000));
        jar.set(c.name, c.secrets.length > 0 ? seal(c, id) : id, options(maxAge));
      });
    }
    st.value = data;
    st.maxAge = maxAge;
  };
  return {
    get value() {
      // read: the answer is this visitor's, as one that reads cookies() is (see withCookies)
      jarFor(request).seen = true;
      return st.value;
    },
    set(data, o) {
      write(data, o?.maxAge ?? c.maxAge, true);
    },
    update(fields) {
      if (st.value === undefined) throw new Error("session().update(): no session to update. set() starts one (on sign-in), with all its data");
      write({ ...(st.value as object), ...fields }, st.maxAge, false);
    },
    clear() {
      jarFor(request).api.delete(c.name, { path: c.path, domain: c.domain });
      st.value = undefined;
      const store = storeOf(c);
      st.writes++;
      if (store !== undefined && st.id !== undefined) {
        const id = st.id;
        later(st, async () => (await store).delete(id));
      }
      st.id = undefined;
    },
  };
}

/**
 * On the server: the request's session (in a middleware, a load, an endpoint
 * or a server function): `session().value` (typed by routes/session.ts),
 * `session().set(data)`, `session().clear()`. Written as the request answers:
 * nothing to commit.
 */
export function session(): Session<SessionData> {
  const s = scope?.getStore();
  if (s === undefined) throw new Error("session(): fk expected a request to read it from (a middleware, a server function, a load or an endpoint, while it runs), and found none: call it inside one of those, not at a module's top level nor after an await outside it");
  const c = (sess ??= (configureSessions(), sess!));
  const st = stateOf(s.request, c);
  // not opened before the request's code ran (no routes/session.ts): its cookie, now
  if (!st.read) {
    // a store's is read before (openSession, async); with no cookie, there is none
    if (c.store === undefined) readCookie(s.request, c, st);
    else if (sentCookies(s.request).has(c.name)) throw new Error("session(): its store was not read for this request. fk expected the server it generates from routes/ (which reads it first) to answer the request");
    else st.read = true;
  }
  return st.api as Session<SessionData>;
}

/** The writes the request's session waits for (its store's), done before its cookies are. */
async function sessionWrites(request: Request): Promise<void> {
  const st = loads.get(request)?.get("session") as SessionState | undefined;
  if (st !== undefined && st.pending.length > 0) await Promise.all(st.pending.splice(0));
}

/**
 * In a server function: what the middleware returned for this call
 * (`locals<"/admin">()`: typed by the middleware of routes/admin and the
 * folders above; the build checks it is the file's folder or one above it).
 * `locals()`: the root's. Called by a load or an endpoint on the server, the
 * request's (those of the load's or the endpoint's middleware).
 */
export function locals<F extends FolderKey = "/">(): FolderLocals<F> {
  const s = scope?.getStore();
  if (s === undefined) throw new Error("locals(): fk expected a request whose middleware ran (a server function, a load or an endpoint, while it runs), and found none: call it inside one of those; it is what the middleware returned for that request");
  return s.locals as FolderLocals<F>;
}

/** A server function's folder in routes/ (by its id's file): its pattern and the middleware there and above; outside routes/, none and the root's. */
const fnFolders = new WeakMap<RouteEntry[], Map<string, { pattern: Segment[] | null; mws: RouteEntry[] }>>();

/** A body with no temporary files to delete (see fnResponse). */
const noDone = () => {};

/**
 * On the server: answers a server function's call (`POST /__fk/fn/<id>`),
 * or null for any other request. fk's server calls it, and renderToResponse
 * (a server of one's own, with no routes: `fnResponse([], request)`).
 *
 * A call from fk's code (`x-fk-call`) gets the result; a form posted by the
 * browser itself (no JavaScript, or before it) is shown its page again: a
 * 303 to where it came from, or to the redirect the function gave.
 */
export async function fnResponse(routes: RouteEntry[], request: Request): Promise<Response | null> {
  // (none: renderToResponse's, which has no routes; those known stay)
  if (routes.length > 0) known = routes;
  if (request.method !== "POST") return null;
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  if (from === -1 || !href.startsWith(FN, from)) return null;
  let id: string;
  try {
    id = decodeURIComponent(href.slice(from + FN.length).split("?")[0]!);
  } catch {
    return new Response("no such server function", { status: 404 });
  }
  // another site's call refused first: before its id is looked up (nor its module loaded), so it learns none
  if (foreign(request, undefined)) return new Response("a call from another site", { status: 403 });
  const file = id.slice(0, id.lastIndexOf("#"));
  // in development: its module as it is now (the browser's build saw it; a
  // save evicted it), which registers its functions
  const path = ((globalThis as any)[Symbol.for("fk.serverFiles")] as Map<string, string> | undefined)?.get(file);
  if (path !== undefined) await import(path);
  const fn = serverFns().get(id);
  if (fn === undefined) return new Response(`no server function ${id}`, { status: 404 });
  const h = request.headers;
  // (a media type in any case: Application/JSON is JSON)
  const type = (h.get("content-type") ?? "").toLowerCase();
  const byCode = h.has("x-fk-call");
  // its body as it comes, within its limit (a form's large files on disk, deleted once it has answered)
  const limit = limits().get(id) ?? MAX_SIZE;
  let args: unknown;
  let done = noDone;
  try {
    if (type.startsWith("application/json")) {
      // its size declared and within the limit (a browser's call): parsed at once by Bun; else counted as it comes
      const declared = Number(h.get("content-length") ?? NaN);
      // (not request.body: reading it makes a stream, and json() then reads through it, slower)
      if (declared >= 0 && declared <= limit)
        try {
          args = await request.json();
        } catch {
          args = null;
        }
      else args = await jsonBody(request, limit);
    } else if (type.startsWith("multipart/form-data") || type.startsWith("application/x-www-form-urlencoded")) {
      const read = await formBody(request, limit, platformNow?.disk);
      done = read.done;
      const form = read.value as FormData;
      if (byCode && h.has("x-fk-files")) {
        // a call's arguments with files: its JSON (each file's place `{ "fk:file": n }`), the files by their number
        try {
          args = placeFiles(JSON.parse(String(form.get("args"))), form, new Set());
        } catch {
          done();
          return new Response("a server function's arguments with files: fk expected its JSON and each file at a place it left for it", { status: 400 });
        }
      } else args = [form];
    } else return new Response("a server function takes JSON, or a form", { status: 415 });
  } catch (e) {
    if (e instanceof TooLarge)
      return new Response(
        `server function ${id}: its call's body is past its limit, ${limit} bytes: fk refused the rest. To take more: server(fn, { maxSize: ${Math.max(limit * 2, 50 * 1024 * 1024)} }) (bytes), up to ${platformNow?.maxBody ?? "Bun's 128 MB"}`,
        { status: 413 },
      );
    if (e instanceof BadBody) return new Response(`server function ${id}: ${e.message}`, { status: 400 });
    throw e;
  }
  // (its temporary files, if any, deleted once it has answered; none: a no-op)
  try {
    if (!Array.isArray(args)) return new Response("a server function's arguments are a JSON array", { status: 400 });
    // the arguments given as undefined, which JSON has as null (see callServer): a default parameter applies
    const none = byCode ? h.get("x-fk-undefined") : null;
    if (none !== null) for (const i of none.split(",")) if (args[i as unknown as number] === null) args[i as unknown as number] = undefined;
    // the page it was called from: fk's call says, a form's browser gives its
    // Referer (the site's own; the page it is shown again)
    let back: string | null = null;
    if (!byCode) {
      // the site's own, by its host as the browser knows it (behind a proxy the
      // request's URL has another host and scheme); its path with one slash:
      // "//evil.test" or "/\\evil.test" would be another site's URL in a Location
      const m = /^https?:\/\/([^/?#]+)(\/[^#]*)?/.exec(h.get("referer") ?? "");
      if (m !== null && m[1] === askedHost(request)) back = "/" + (m[2] ?? "").replace(/^[/\\]+/, "");
    }
    // (per manifest: fk dev makes a new one on a save)
    let folders = fnFolders.get(routes);
    if (folders === undefined) fnFolders.set(routes, (folders = new Map()));
    let folder = folders.get(file);
    if (folder === undefined) {
      // its folder in routes/: the middleware there and above; outside it, the root's
      const dir = file.startsWith("routes/") ? file.split("/").slice(1, -1) : [];
      folders.set(
        file,
        (folder = {
          pattern: dir.some((d) => d.startsWith("[")) ? parse("/" + dir.join("/")) : null,
          mws: routes.filter((r) => r.kind === "middleware" && r.dir.length <= dir.length && r.dir.every((d, i) => d === dir[i])).sort((a, b) => a.dir.length - b.dir.length),
        }),
      );
    }
    // a folder with parameters (routes/posts/[slug]/): its middleware gets them from the page
    let params: Params = {};
    if (folder.pattern !== null) {
      const by = byCode ? h.get("x-fk-page") : back === null ? null : back.split(/[?#]/)[0]!;
      const page = by === null ? null : routesPath(by);
      const got = page === null ? null : matchPattern(folder.pattern, segments(page), true);
      if (got === null)
        return new Response(`server function ${id} is called from ${page ?? "no page"}, outside its folder: its middleware needs the folder's parameters`, { status: 400 });
      params = got;
    }
    let out: unknown;
    try {
      const locals = folder.mws.length > 0 ? await localsOf(folder.mws, params, new URL(href), request) : NONE;
      out = await fnScope().run({ locals, request }, () => fn!(...(args as unknown[])));
    } catch (e) {
      // a Response thrown (error(), redirect(), the middleware's) is the answer
      if (!(e instanceof Response)) throw e;
      out = e;
    }
    // its answer, with the cookies set (a server of one's own has no respond())
    const answer = (res: Response) => withCookies(request, res);
    const to = out instanceof Response ? out.headers.get("location") : null;
    const redirected = to !== null && (out as Response).status >= 300 && (out as Response).status < 400;
    // a form the browser posted: a page to show (the redirect, or the one it
    // came from, with what the function gave in a cookie read once: see formResult)
    if (!byCode) {
      let cookie: string | null = null;
      if (!redirected && back !== null) {
        if (out instanceof Response) {
          // an error() (its body kept: not read again); any other Response is the answer as it is
          const body = errors.get(out);
          if (body !== undefined) cookie = flash(request, id, back, { e: body, s: out.status });
          else if ((out.headers.get("content-type") ?? "").toLowerCase().includes("json")) cookie = flash(request, id, back, { e: await out.json(), s: out.status });
          else return answer(out);
        } else if (out !== undefined) cookie = flash(request, id, back, { d: out });
      } else if (out instanceof Response && !redirected) return answer(out);
      const res = answer(new Response(null, { status: 303, headers: { location: redirected ? to! : (back ?? "/"), "cache-control": "no-store" } }));
      if (cookie !== null) res.headers.append("set-cookie", cookie);
      return res;
    }
    if (out instanceof Response) {
      if (redirected) return answer(new Response(null, { status: 204, headers: { "x-fk-redirect": to!, "cache-control": "no-store" } }));
      // an error() it gave: the call's `{ error, status }` (any other Response: the call rejects with it)
      if (errors.has(out)) out.headers.set("x-fk-error", "1");
      return answer(out);
    }
    return answer(out === undefined ? new Response(null, { status: 204, headers: { "cache-control": "no-store" } }) : Response.json(out, { headers: { "cache-control": "no-store" } }));
  } finally {
    done();
  }
}

/**
 * A call's arguments with each file in its place: an object that is only
 * `{ "fk:file": n }` becomes the form's file "n". A number with no file, a
 * file placed twice, or a text where a file goes is refused (thrown).
 */
function placeFiles(v: unknown, form: FormData, used: Set<string>): unknown {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) return v.map((x) => placeFiles(x, form, used));
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === FILE) {
    const n = String((v as Record<string, unknown>)[FILE]);
    const file = form.get(n);
    if (!/^\d+$/.test(n) || typeof file === "string" || file === null || used.has(n)) throw 0;
    used.add(n);
    return file;
  }
  // (a key "__proto__" left as JSON made it: assigned, it would be the object's prototype)
  for (const k of keys) if (k !== "__proto__") (v as Record<string, unknown>)[k] = placeFiles((v as Record<string, unknown>)[k], form, used);
  return v;
}

/**
 * What a server function gave a form posted without JavaScript, on its way
 * back to the page (a cookie read once: `FLASH`): the function's id, the
 * page's path, and its data (`d`), or its error()'s body and status (`e`, `s`).
 */
interface Flash {
  i: string;
  p: string;
  d?: unknown;
  e?: unknown;
  s?: number;
}

const FLASH = "fk-form";
const FLASH_VALUE = /(?:^|;)\s*fk-form=([\w.-]*)/;
/**
 * The secrets that sign a form's result (the sessions': SESSION_SECRET, or
 * routes/session.ts's): another site of the same one (a subdomain) can set
 * a cookie, not one this server takes. None: as it is, unsigned.
 */
const flashSecrets = (): readonly string[] => sess?.secrets ?? (process.env.SESSION_SECRET ? [process.env.SESSION_SECRET] : []);
const flashSign = (secret: string, value: string) => nodeCrypto().createHmac("sha256", secret).update("fk-form." + value).digest("base64url");
/** What a browser keeps of one cookie (its name and value): RFC 6265's least, where browsers stop. */
const COOKIE_MAX = 4096;
/** A path a cookie's Path can be (else "/": the page's path is in the cookie anyway). */
const cookiePath = (p: string) => (/^\/[^;,\s]*$/.test(p) ? p : "/");

/** The cookie (its Set-Cookie) that takes `f` back to the page at `back`; one too large for a browser is an error, not a result lost. */
function flash(request: Request, id: string, back: string, f: Omit<Flash, "i" | "p">): string {
  // the page's path in the browser (its cookie's Path), and as the routes see it, which flashOf compares
  const at = back.split(/[?#]/)[0]!;
  const p = routesPath(at);
  const data = Buffer.from(JSON.stringify({ i: id, p, ...f })).toString("base64url");
  const secrets = flashSecrets();
  const value = secrets.length > 0 ? data + "." + flashSign(secrets[0]!, data) : data;
  const size = FLASH.length + 1 + value.length;
  if (size > COOKIE_MAX)
    throw new Error(
      `server function ${id}: what it gave a form posted without JavaScript goes back to the page in a cookie, and this is ${size} bytes: a browser keeps ${COOKIE_MAX} (and drops more without a word). Give back less (not a long text), or call it from JavaScript, where nothing limits it`,
    );
  // as cookies().set writes it (base64url needs no escape), without a jar
  return `${FLASH}=${value}; Path=${cookiePath(at)}; Max-Age=60; HttpOnly${isLocal(request) ? "" : "; Secure"}; SameSite=Lax`;
}

/**
 * On the server: the app with what a form posted without
 * JavaScript brought back to this page (see flash), for formResult: read,
 * and deleted on the page's answer.
 */
export function formFlash(request: Request, app: FkElement): unknown {
  const f = flashOf(request);
  return f === null ? app : runWithContext(FlashContext, f, () => resolve(app));
}

/** What a form brought back to this request's page, once; null with none, or one for another page. */
function flashOf(request: Request): Flash | null {
  // most requests have none: nothing made for them
  const h = request.headers.get("cookie");
  if (h === null || !h.includes(FLASH + "=")) return null;
  const done = runs(request);
  if (done.has(FLASH)) return done.get(FLASH) as Flash | null;
  let f: Flash | null = null;
  // its value as it was set (base64url: nothing to decode; by its whole
  // name: "my-fk-form" is another's), the page's path from the URL as it came
  const m = FLASH_VALUE.exec(h);
  const url = request.url;
  const from = url.indexOf("/", url.indexOf("//") + 2);
  const path = from === -1 ? "/" : url.slice(from).split(/[?#]/)[0]!;
  // signed (a secret given): taken only with its signature, by any of the secrets
  let raw = m === null ? "" : m[1]!;
  const secrets = flashSecrets();
  if (secrets.length > 0) {
    const dot = raw.lastIndexOf(".");
    const sig = Buffer.from(raw.slice(dot + 1));
    const signed = (x: string) => {
      const want = Buffer.from(flashSign(x, raw.slice(0, dot)));
      return want.length === sig.length && nodeCrypto().timingSafeEqual(want, sig);
    };
    raw = dot !== -1 && secrets.some(signed) ? raw.slice(0, dot) : "";
  }
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString()) as Flash;
    if (typeof v === "object" && v !== null && typeof v.i === "string" && v.p === path) f = v;
  } catch {}
  // deleted on the page's answer, as cookies().delete writes it, at the path it was set (the page's in the browser: base and prefix)
  if (f !== null) {
    const asked = (loads.get(request)?.get("url") as string | undefined) ?? url;
    const at = asked.indexOf("/", asked.indexOf("//") + 2);
    const p = cookiePath(at === -1 ? "/" : asked.slice(at).split(/[?#]/)[0]!);
    jarFor(request).out.set(`${FLASH};${p};`, `${FLASH}=; Path=${p}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly${isLocal(request) ? "" : "; Secure"}; SameSite=Lax`);
  }
  done.set(FLASH, f);
  return f;
}

const FlashContext: ContextKey<Flash | null> = { id: /* @__PURE__ */ Symbol("fk.form"), defaultValue: null };

/**
 * What a server function last gave this page, for a form (`formResult(subscribe)`),
 * as a signal: `{ data }` (what it returned), `{ error, status }` (an
 * error() it returned or threw, typed by those it returns), or undefined.
 * Posted without JavaScript, it is what it gave the form, brought back to
 * the page with its 303 (a cookie, read and deleted once: limited to a
 * browser's 4 kB); called from code on this page (`onSubmit`), what that
 * call gave. Nothing kept: another visit of the page starts with none.
 */
export function formResult<F extends ((...args: never) => Promise<unknown>) & { readonly url: string }>(fn: F): ReadonlySignal<FormResult<F> | undefined> {
  const url = fn.url;
  const f = readContext(FlashContext);
  // a resource: the server's value reaches the page's hydration
  const r = resource(() => (f === null || FN + encodeURIComponent(f.i) !== url ? undefined : f.s === undefined ? { data: f.d } : { error: f.e, status: f.s })) as Resource<unknown>;
  if (typeof window !== "undefined") {
    // a call from code (fk/internal/fn tells each one's end)
    const heard = (ev: Event) => {
      const [at, out] = (ev as CustomEvent<[string, { data?: unknown; error?: unknown }?]>).detail;
      // (a call's start, its url alone: its first letter is no url; no
      // result: the network or a bug, the call rejected, nothing to show)
      if (at !== url || out === undefined) return;
      r.mutate(out.error === undefined && out.data === undefined ? undefined : out);
    };
    addEventListener("fk:fn", heard);
    onCleanup(() => removeEventListener("fk:fn", heard));
  }
  return r as ReadonlySignal<FormResult<F> | undefined>;
}

/**
 * Whether a call to server function `fn` from this page is on its way, as
 * a signal (`pending(subscribe)`): true from the call, or from the submit of
 * a form whose action is `fn.url`, to its answer. A form the browser posts
 * leaves the page: true until the next page shows (and false again if the
 * back button brings this one back). False on the server.
 */
export function pending(fn: { readonly url: string }): ReadonlySignal<boolean> {
  const calls = signal(0);
  if (typeof window !== "undefined") {
    const url = fn.url;
    // a call's start (its url) or its end ([its url, …]; see fk/internal/fn)
    const told = (ev: Event) => {
      const d = (ev as CustomEvent<string | [string]>).detail;
      if (d === url) calls.value++;
      else if (d[0] === url && calls.value > 0) calls.value--;
    };
    // on the window: after the page's own handlers, so a form sent by code
    // (preventDefault, then a call) is counted once, by its call
    const submit = (ev: Event) => {
      if (ev.defaultPrevented) return;
      const form = ev.target as HTMLFormElement;
      const action = (ev as SubmitEvent).submitter?.getAttribute("formaction") ?? form.getAttribute?.("action");
      if (action != null && new URL(action, window.location.href).pathname === url) calls.value++;
    };
    const shown = (ev: Event) => {
      if ((ev as PageTransitionEvent).persisted) calls.value = 0;
    };
    addEventListener("fk:fn", told);
    addEventListener("submit", submit);
    addEventListener("pageshow", shown);
    onCleanup(() => {
      removeEventListener("fk:fn", told);
      removeEventListener("submit", submit);
      removeEventListener("pageshow", shown);
    });
  }
  return memo(() => calls.value > 0);
}

/** How much of a call's body has gone up: its bytes sent and in all. */
export interface Progress {
  loaded: number;
  total: number;
}

/**
 * How much of a call to `fn` from this page has gone up, as a signal
 * (`progress(upload)`): `{ loaded, total }` (bytes) while its body goes up,
 * undefined before and once it has answered. For a file: `fetch` tells
 * nothing of an upload, so a function a page watches is sent by
 * XMLHttpRequest (that code only in a page that calls progress()). A form
 * the browser posts itself shows its own. Undefined on the server.
 */
export function progress(fn: { readonly url: string }): ReadonlySignal<Progress | undefined> {
  const at = signal<Progress | undefined>(undefined);
  if (typeof window !== "undefined") {
    const url = fn.url;
    const heard = (ev: Event) => {
      const d = (ev as CustomEvent<[string, number, number] | [string, unknown?] | string>).detail;
      if (d[0] !== url || typeof d === "string") return;
      // its bytes sent ([url, loaded, total]), or its end ([url, result?]: fk:fn)
      at.value = d.length === 3 ? { loaded: d[1] as number, total: d[2] as number } : undefined;
    };
    senders.set(url, upload);
    addEventListener("fk:up", heard);
    addEventListener("fk:fn", heard);
    onCleanup(() => {
      removeEventListener("fk:up", heard);
      removeEventListener("fk:fn", heard);
    });
  }
  return at;
}

/** A call sent by XMLHttpRequest, its upload told (fk:up: [url, loaded, total]): what fetch would give. */
const upload = (url: string, init: RequestInit) =>
  new Promise<Response>((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    for (const [k, v] of Object.entries(init.headers as Record<string, string>)) x.setRequestHeader(k, v);
    x.responseType = "arraybuffer";
    x.upload.onprogress = (e) => dispatchEvent(new CustomEvent("fk:up", { detail: [url, e.loaded, e.total] }));
    x.onload = () => {
      const headers = new Headers();
      for (const line of x.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const i = line.indexOf(":");
        if (i > 0) headers.append(line.slice(0, i), line.slice(i + 1).trim());
      }
      ok(new Response(x.status === 204 ? null : x.response, { status: x.status, headers }));
    };
    x.onerror = () => fail(new TypeError("Failed to fetch"));
    x.send(init.body as XMLHttpRequestBodyInit);
  });

declare const failures: unique symbol;
/** The error()s a server function returns, as a call and formResult give them (any JSON object, with none typed: a middleware's). */
export type Failure<R> = [Typed<Awaited<R>>] extends [never] ? Untyped : Typed<Awaited<R>>;
/** An error() none of the function's own types (a middleware's): any JSON object, its fields read as unknown. */
export type Untyped = { error: { readonly [key: string]: unknown }; status: number; data?: undefined };
/** With a schema: the function's typed error()s and the schema's, or the untyped one when it types none. */
export type SchemaFailure<R> = [Typed<Awaited<R>>] extends [never] ? Invalid : Typed<Awaited<R>> | Invalid;
type Typed<R> = R extends TypedResponse<infer B, infer S> ? (number extends S ? never : { error: Wired<B>; status: S; data?: undefined }) : never;

/** What formResult(fn) gives: `{ data }` or `{ error, status }`, the other fields undefined (`r.value?.error?.email`). */
export type FormResult<F> = F extends ((...args: never) => Promise<Called<infer D>>) & { readonly [failures]?: infer E } ? Outcome<D, E> : never;

/** The route files that render `path`: its page and the layouts around it (outermost first). */
export function chainOf(routes: RouteEntry[], page: RouteEntry): RouteEntry[] {
  const layouts = routes.filter((e) => e.kind === "layout" && e.dir.length <= page.dir.length && e.dir.every((s, i) => s === page.dir[i]));
  return [...layouts.sort((a, b) => a.dir.length - b.dir.length), page];
}

/** Each page's head, by its id (see routeHead). */
const pageHeads = new Map<string, string>();
let routeCss: Record<string, string> | undefined;
let routeJs: Record<string, string[]> | undefined;
/** Each route file's CSS file, as JSON for the page (see sheetOf); "" without. */
let cssMap: string | undefined;

/** A page's stylesheet for the end of its body (its fonts' faces for other scripts: see routeHead), by its request. */
const tails = new WeakMap<Request, string>();
/** What a page has at its body's end, routeHead's (fk/server writes it before </body>). */
export const routeTail = (request: Request): string => tails.get(request) ?? "";

/**
 * On the server, built by the fk CLI: what the head of the page a request
 * renders needs from the build, for the page and its layouts: their CSS, as
 * a `<style>` (each route file's own, `process.env.FK_ROUTE_CSS`), and their
 * scripts to fetch at once (`<link rel="preload" as="script">`,
 * `process.env.FK_ROUTE_JS`), not once the entry asks for them. With them,
 * each route file's CSS file and those written in the page: a navigation
 * links the next page's (`process.env.FK_ROUTE_CSS_FILE`, see sheetOf), so
 * no page gets the CSS of the others. "" in fk dev.
 */
export function routeHead(routes: RouteEntry[], request: Request, failure?: RouteFailure): string {
  routeCss ??= JSON.parse(process.env.FK_ROUTE_CSS || "{}") as Record<string, string>;
  routeJs ??= JSON.parse(process.env.FK_ROUTE_JS || "{}") as Record<string, string[]>;
  cssMap ??= process.env.FK_ROUTE_CSS_FILE && process.env.FK_ROUTE_CSS_FILE !== "{}" ? process.env.FK_ROUTE_CSS_FILE : "";
  if (Object.keys(routeJs).length === 0 && Object.keys(routeCss).length === 0 && process.env.FK_LOCALE_JS === undefined) return "";
  // a failure: its error page's, and the layouts above it
  const err = failure !== undefined ? routes.find((e) => e.id === failure.at) : undefined;
  const found = err !== undefined ? { page: err } : pageOf(routes, request);
  // with locales, a page's head per locale: its messages' scripts
  const l = i18n === undefined ? undefined : requestLocale(request);
  const key = (found?.page.id ?? "") + (l === undefined ? "" : " " + l);
  let head = pageHeads.get(key);
  // its fonts' faces for other scripts, at its body's end (a build with none: FK_ROUTE_LATE "", and this is not in the server)
  if (process.env.FK_ROUTE_LATE) {
    const late = JSON.parse(process.env.FK_ROUTE_LATE) as Record<string, string>;
    const chain = found !== null ? chainOf(routes, found.page) : routes.filter((e) => e.kind === "layout" && e.dir.length === 0);
    const tail = chain.map((e) => (late[e.id] === undefined ? "" : `<link rel="stylesheet" href="${late[e.id]}">`)).join("");
    if (tail !== "") tails.set(request, tail);
  }
  if (head === undefined) {
    const chain = found !== null ? chainOf(routes, found.page) : routes.filter((e) => e.kind === "layout" && e.dir.length === 0);
    const css = chain.map((e) => routeCss![e.id] ?? "").join("");
    localeJs ??= JSON.parse(process.env.FK_LOCALE_JS || "{}") as Record<string, string[]>;
    // each route's code, and its messages in the page's locale (they load together: see withMessages)
    const js = new Set(chain.flatMap((e) => [...(routeJs![e.id] ?? []), ...(l === undefined ? [] : (localeJs![l + " " + e.id] ?? []))]));
    // ("<" escaped: a file named "</script" would end the element)
    const inline = JSON.stringify(chain.filter((e) => routeCss![e.id] !== undefined).map((e) => e.id));
    const files = cssMap === "" ? "" : `<script type="application/json" id="fk-css">${`[${cssMap},${inline}]`.replace(/</g, "\\u003c")}</script>`;
    head = (css === "" ? "" : `<style>${css}</style>`) + files + [...js].map((u) => `<link rel="preload" as="script" crossorigin href="${u}">`).join("");
    // a route file's CSS past fk build's INLINE_CSS: its file linked, in the chain's order, and on the page for the
    // router as a written one is (a build with none: FK_ROUTE_CSS_LINK "", and this is not in the server)
    if (process.env.FK_ROUTE_CSS_LINK) {
      const links = JSON.parse(process.env.FK_ROUTE_CSS_LINK) as Record<string, string>;
      let styles = "";
      let run = "";
      for (const e of chain) {
        const href = links[e.id];
        if (href === undefined) run += routeCss![e.id] ?? "";
        else {
          if (run !== "") styles += `<style>${run}</style>`;
          run = "";
          styles += `<link rel="stylesheet" href="${href}">`;
        }
      }
      if (run !== "") styles += `<style>${run}</style>`;
      const present = JSON.stringify(chain.filter((e) => routeCss![e.id] !== undefined || links[e.id] !== undefined).map((e) => e.id));
      head = styles + (cssMap === "" ? "" : `<script type="application/json" id="fk-css">${`[${cssMap},${present}]`.replace(/</g, "\\u003c")}</script>`) + [...js].map((u) => `<link rel="preload" as="script" crossorigin href="${u}">`).join("");
    }
    // the fonts its routes' CSS uses (a build with none: FK_ROUTE_FONTS "", and this is not in the server)
    // (read once per page: its head is kept)
    if (process.env.FK_ROUTE_FONTS) {
      const fonts = JSON.parse(process.env.FK_ROUTE_FONTS) as Record<string, string>;
      head = [...new Set(chain.map((e) => fonts[e.id] ?? ""))].join("") + head;
    }
    pageHeads.set(key, head);
  }
  return head;
}

/**
 * On the server: answers a navigation's data request (the header
 * `x-fk-data` names the route file), or null for any other request. For a
 * page without a load, its middleware's answer: `null` when it lets it through.
 */
export async function dataResponse(routes: RouteEntry[], request: Request): Promise<Response | null> {
  known = routes;
  const id = request.headers.get("x-fk-data");
  if (id === null) return null;
  const url = new URL(request.url);
  const e = routes.find((r) => r.id === id);
  // the page there, or for a path no page takes, its error page (the layouts above it render)
  const page = findPage(routes, url.pathname);
  const nf = page === null ? errorPage(routes, url.pathname, null, [], new Set()) : null;
  const found = page !== null ? page : nf !== null ? { page: nf.e, params: nf.params } : null;
  // only a file that renders this path: another route's load is not run with
  // this path's params (a page under a guarding layout, asked from elsewhere)
  // (a page without a load is asked for its middleware's answer: without one, no browser asks)
  if (e === undefined || !(e.load || (e.kind === "page" && middlewareOf(routes, e).length > 0)) || found === null || !chainOf(routes, found.page).includes(e))
    return new Response("no such data", { status: 404 });
  // a page outside its prerender() list with `only`: a 404, as the page is (its load not run; see staticResponse)
  const p = page !== null ? prerenderOf(page.page) : null;
  if (p !== null && p.only) {
    const s = staticFiles();
    const listed = s !== undefined ? s.pages.has(pathKey(i18n === undefined ? url.pathname : prefixOf(requestLocale(request)!) + url.pathname)) : (await pathsOf(page!.page, p)).some((x) => pathKey(x) === pathKey(url.pathname));
    if (!listed) return new Response("Not Found", { status: 404 });
  }
  let data: unknown;
  try {
    // the middleware above the page first, as when the page is opened: its
    // redirect is the navigation's
    await localsOf(middlewareOf(routes, found.page), found.params, url, request);
    // a static page's: as the build wrote it
    const s = staticFiles();
    const pub = pathKey(i18n === undefined ? url.pathname : prefixOf(requestLocale(request)!) + url.pathname);
    const file = s !== undefined && s.pages.has(pub) ? s.data.get(e.id + " " + pathKey(publicDataKey(e, pub))) : undefined;
    if (file !== undefined) return s!.send(file, request);
    data = e.load ? await serverLoad(routes, e, found.params, url, request) : null;
  } catch (err) {
    if (!(err instanceof Response)) throw err;
    data = err;
  }
  if (data instanceof Response) {
    // a redirect: the navigation goes there (fetch would follow it, and the
    // browser would not tell where); any other status as it is
    const to = data.headers.get("location");
    return to !== null && data.status >= 300 && data.status < 400
      ? new Response(null, { status: 204, headers: { "x-fk-redirect": to, "cache-control": "no-store" } })
      : data;
  }
  return Response.json(data ?? null, { headers: { "cache-control": "no-store" } });
}

/**
 * In the browser, before hydrating, in an app with error pages (fk's
 * generated client passes it to preloadRoutes): the error page the server
 * rendered, its id (its failure in the page's data, see Fallible).
 */
export function sentFailure(): string | undefined {
  const s = document.getElementById("app")?.lastChild as Element | null | undefined;
  return s?.nodeName === "SCRIPT" && s.getAttribute("type") === "fk/data" ? (JSON.parse(s.textContent!) as { "!"?: RouteFailure })["!"]?.at : undefined;
}

/** In the browser, before hydrating: loads the modules of the page being shown (and its layouts; an error page's, `at`). */
export async function preloadRoutes(routes: RouteEntry[], at?: string, path: string = unbase(location.pathname)): Promise<void> {
  // an error page the server rendered (see sentFailure): its modules
  const err = at !== undefined ? routes.find((e) => e.id === at) : undefined;
  const found = err !== undefined ? { page: err } : findPage(routes, path);
  if (found === null) return;
  try {
    await Promise.all(
      chainOf(routes, found.page).map(async (e) => {
        if (typeof e.mod === "function" && !mods.has(e.id)) mods.set(e.id, await e.mod());
      }),
    );
  } catch (err) {
    // its code gone: the HTML of one build, the files of the next (a deploy
    // spreading, a page kept by the browser). Loaded again, once: the page
    // the server sends now, with its files; a second failure within 10 s is
    // the error it is (no reload after reload)
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOADED) ?? 0);
      if (Date.now() - last > 10_000) sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch {
      throw err;
    }
    if (Date.now() - last <= 10_000) throw err;
    location.reload();
    return new Promise(() => {});
  }
}

/** When the page was last loaded again for its code (see preloadRoutes). */
const RELOADED = "fk:reloaded";

// ---------------------------------------------------------------------------
// Static pages: prerender()
// ---------------------------------------------------------------------------

const PRERENDER = /* @__PURE__ */ Symbol.for("fk.prerender");

/** What `prerender()` gives: a page's or an endpoint's static paths (see prerender). */
export interface Prerender<P extends Params = Params> {
  readonly [PRERENDER]: true;
  /** its parameters' list; null: a route without parameters */
  readonly list: (() => P[] | Promise<P[]>) | null;
  /** a path outside the list is a 404 (else rendered on each request) */
  readonly only: boolean;
}

/**
 * A page written to files by `fk build`: `export const paths = prerender()`
 * in its route file (a page without parameters), or with the list of its
 * parameters (`prerender(async () => slugs.map((slug) => ({ slug })))`;
 * `prerender<"/posts/[slug]">(…)` types them by the file's key). The build
 * renders each path as a request would (its middleware, its loads, its
 * resources), and writes its HTML and its loads' data; fk's server sends
 * them after the page's middleware (its guards, its onResponse), and a
 * navigation reads the data the same way. A path outside the list is
 * rendered on each request, as any page (`{ only: true }`: a 404). Nothing
 * changes them until the next build. The browser's build drops it, as it
 * drops `load`. In an endpoint (`routes/sitemap.xml.ts`, a feed), the same:
 * its GET run once per path at the build, written with the headers it
 * answered, and sent as a file after its middleware; its other methods run.
 */
export function prerender<K extends RouteKey<"page" | "endpoint"> = never>(
  list?: () => ParamsOf<K>[] | Promise<ParamsOf<K>[]>,
  options?: { only?: boolean },
): Prerender<ParamsOf<K>> {
  return { [PRERENDER]: true, list: (list as Prerender<ParamsOf<K>>["list"]) ?? null, only: options?.only === true };
}

/** A page's prerender(), if its module exports one as `paths`. */
const prerenderOf = (e: RouteEntry): Prerender | null => {
  const p = (e.mod as RouteModule & { paths?: Prerender }).paths;
  return typeof p === "object" && p !== null && p[PRERENDER] === true ? p : null;
};

/** A route file's key, as written in messages ("/posts/[slug]"; an index, its folder's). */
const keyOf = (e: RouteEntry) => "/" + [...e.dir, e.seg].filter(Boolean).join("/");

/** The paths a page's prerender() lists, checked against its parameters: once per route and prerender() (the list run once for each). */
const listed = new WeakMap<Prerender, Map<RouteEntry, Promise<string[]>>>();
export function pathsOf(e: RouteEntry, p: Prerender): Promise<string[]> {
  // by the route too: the paths are its own (its key), and two routes may export one prerender() (a re-export)
  let byRoute = listed.get(p);
  if (byRoute === undefined) listed.set(p, (byRoute = new Map()));
  let out = byRoute.get(e);
  if (out === undefined) {
    byRoute.set(e, (out = listPaths(e, p)));
    // (a list that fails is not kept: the next request asks again)
    out.catch(() => byRoute.delete(e));
  }
  return out;
}

async function listPaths(e: RouteEntry, p: Prerender): Promise<string[]> {
  const key = keyOf(e);
  const names = [...key.matchAll(/\[(?:\.{3})?([^\]]+)\]/g)].map((m) => m[1]!);
  if (p.list === null) {
    if (names.length > 0) throw new Error(`routes${key}: prerender() with no list, for a page with parameters (${names.join(", ")}): give it the list, prerender(() => [{ ${names.map((n) => `${n}: "…"`).join(", ")} }])`);
    return [key];
  }
  const items = await p.list();
  if (!Array.isArray(items)) throw new Error(`routes${key}: prerender()'s list: fk expected an array of parameters ([{ slug: "a" }, …]) and found ${items === null ? "null" : typeof items}: return the array from its function (prerender(() => [{ … }]))`);
  const paths = new Set<string>();
  items.forEach((item, i) => {
    const got = typeof item === "object" && item !== null ? Object.keys(item) : [];
    const ok =
      got.length === names.length && names.every((n) => typeof (item as Params)[n] === "string" && (item as Params)[n] !== "");
    if (!ok)
      throw new Error(
        `routes${key}: prerender()'s list gave ${JSON.stringify(item)} at ${i}: each item is the page's parameters, ${names.map((n) => `${n}: a string`).join(", ")}`,
      );
    // (encoded, a parameter's `..` stays `..`: a folder up, for a URL and for fk build --static's files; before href(), whose error has no list to name)
    if (names.some((n) => (item as Params)[n]!.split("/").some((s) => s === "." || s === "..")))
      throw new Error(`routes${key}: prerender()'s list gave ${JSON.stringify(item)} at ${i}: fk expected a path under the page's and found ${key.replace(/\[(?:\.{3})?([^\]]+)\]/g, (_, n) => (item as Params)[n]!)}, with a "." or ".." part (a folder up): take it out of the list`);
    paths.add((href as (to: string, o: { params: Params }) => string)(key, { params: item as Params }));
  });
  return [...paths];
}

/** The static pages a build wrote (dist/static), as the built server registers them. */
interface StaticFiles {
  /** a page's path → its HTML's file */
  pages: Map<string, string>;
  /** a route's data ("<id> <key>") → its JSON's file */
  data: Map<string, string>;
  /** an endpoint's path (prerender()) → its file and the headers it answered with */
  files?: Map<string, [string, Record<string, string>]>;
  /** a file's answer to `request`: compressed as the browser takes it, a page's and an endpoint's with an ETag (a 304 when the browser has it) */
  send(file: string, request: Request, headers?: Record<string, string>): Response | Promise<Response>;
}
const staticFiles = (): StaticFiles | undefined => (globalThis as { [k: symbol]: StaticFiles | undefined })[Symbol.for("fk.static")];

/** Whether a manifest has static pages (once per manifest). */
const prerendering = new WeakMap<RouteEntry[], boolean>();
/** The paths fk dev warned about, once each. */
const outside = new Set<string>();

/**
 * On the server, after the page's middleware: a static page's file (the
 * build wrote it), or null: render it (a path outside a list with `only`:
 * its 404, see pageResponse). In fk dev (no files), a path outside the list is warned about.
 */
export async function staticResponse(routes: RouteEntry[], request: Request): Promise<Response | null> {
  let has = prerendering.get(routes);
  if (has === undefined) prerendering.set(routes, (has = routes.some((e) => e.kind === "page" && prerenderOf(e) !== null)));
  if (!has || (request.method !== "GET" && request.method !== "HEAD")) return null;
  // the path, without parsing the whole URL (as endpointResponse)
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const path = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
  // a file the build wrote: sent at once, no route to find (its middleware
  // ran before); a form's result for this page (formResult) renders it
  const s = staticFiles();
  // (a locale's page under its prefix: its own file, see prerenderPages)
  const file = s?.pages.get(pathKey(i18n === undefined ? path : prefixOf(requestLocale(request)!) + path));
  if (file !== undefined) return flashOf(request) !== null ? null : s!.send(file, request);
  // none: a page with a list, outside it (built), or fk dev's (no files)
  const found = findPage(routes, path);
  const p = found === null ? null : prerenderOf(found.page);
  if (p === null || (s === undefined && (await pathsOf(found!.page, p)).some((x) => pathKey(x) === pathKey(path)))) return null;
  // outside a list with `only`: a 404, for its error page (see pageResponse)
  if (p.only) {
    unlisted.add(request);
    return null;
  }
  if (s === undefined && !outside.has(path)) {
    outside.add(path);
    console.warn(
      `\x1b[33mfk\x1b[0m ${path} is not in routes${keyOf(found!.page)}'s prerender() list: fk build does not write it, fk's server renders it on each request ({ only: true } makes it a 404)`,
    );
  }
  return null;
}

/**
 * At build time: each static page rendered by `answer` (the app's, as a
 * request), its route file's key, its HTML and its loads' data. A page whose middleware answers
 * (a guard), or that answers anything but a 200, is an error: its file
 * would be public, or wrong.
 */
export async function prerenderPages(
  routes: RouteEntry[],
  answer: (request: Request) => Promise<Response>,
  /** every page, not only those with prerender() (fk build --static): one with parameters needs its list */
  all = false,
): Promise<{ route: string; path: string; html: string; data: [string, string][]; headers: [string, string][]; redirect?: string }[]> {
  // each request as the browser asks it: under the deploy base (the router reads that URL: its links' aria-current)
  const ask = (path: string, headers: Record<string, string> = {}) => {
    const r = new Request("http://localhost" + path, { headers: { host: "localhost", ...headers } });
    if (BASE !== "") runs(r).set("url", "http://localhost" + BASE + path);
    // (rendered for the build: no host is known, see localeHead)
    runs(r).set("build", true);
    return r;
  };
  // every page of every list, then rendered several at once: a load that
  // waits on a database overlaps the others' (16: a pool of connections,
  // not a thousand at once); written in the lists' order
  const jobs: [RouteEntry, string, string][] = [];
  for (const e of routes) {
    let p = e.kind === "page" ? prerenderOf(e) : null;
    // the whole site: a page without parameters is its one path; with some, its list is needed
    if (all && e.kind === "page" && p === null) {
      if (keyOf(e).includes("[")) throw new Error(`routes${keyOf(e)}: a page with parameters, and fk build --static writes every page as a file: fk expected its paths and found none. List them: export const paths = prerender<"${keyOf(e)}">(() => [/* { ${keyOf(e).match(/\[(?:\.\.\.)?([^\]]+)\]/)![1]}: "…" } */])`);
      p = prerender() as Prerender;
    }
    // with locales, each page once per locale, under its prefix
    if (p !== null) for (const path of await pathsOf(e, p)) for (const l of i18n?.all ?? [""]) jobs.push([e, (l === "" ? "" : prefixOf(l)) + (prefixOf(l) !== "" && path === "/" ? "" : path), path]);
  }
  const out: { route: string; path: string; html: string; data: [string, string][]; headers: [string, string][]; redirect?: string }[] = new Array(jobs.length);
  const render = async (e: RouteEntry, path: string, written: string) => {
    const key = keyOf(e);
    // (its locale read, as fk's server does: localize)
    const asked = localize(ask(path, { accept: "text/html" }));
    if (asked instanceof Response) throw new Error(`routes${key}: ${path}: fk expected a page to write, and found a redirect to ${asked.headers.get("location")} (a locale's prefix on the default locale): take the path out of prerender()'s list, or list it as it is served`);
    const request = asked;
    const stop = await middlewareResponse(routes, request);
    if (stop !== null) {
      const to = stop.headers.get("location");
      throw new Error(
        `routes${key}: ${path}: its middleware answered ${stop.status}${to !== null ? ` (to ${to})` : ""} with no user, as a guard does: a page behind a guard cannot be a file (anyone would get it); remove prerender() from it`,
      );
    }
    const res = await answer(request);
    // the whole site: a load's redirect is a page that sends the reader on (a static host sends no 302)
    const to = res.headers.get("location");
    if (all && to !== null && res.status >= 300 && res.status < 400) {
      // (a Location made by hand: never a link that runs code)
      if (scriptUrl("href", to)) throw new Error(`routes${key}: ${path}: it redirects to a javascript: URL, which the page sending the reader on would write as a link that runs code: redirect to a path or a URL`);
      const at = esc(to);
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${at}"><link rel="canonical" href="${at}"><meta name="robots" content="noindex"></head><body><a href="${at}">${at}</a></body></html>`;
      built.set(written, `routes${key}: ${written} redirects (to ${to})`);
      return { route: key, path, html, data: [], headers: [], redirect: to };
    }
    if (res.status !== 200) throw new Error(`routes${key}: ${path} answered ${res.status} when rendered for the build: a static page answers 200 (take it out of prerender()'s list)`);
    const html = await res.text();
    // a page that asks not to be indexed is no sitemap's: checked by sitemap() (its mark is in its code, see pages())
    if (NOINDEX.test(html)) built.set(written, `routes${key}: ${written} renders <meta name="robots" content="noindex">`);
    // its loads' data: what the render's loads gave (each ran once for the
    // request), as a navigation's data request answers it; else asked for
    const done = runs(request);
    const data: [string, string][] = [];
    for (const r of chainOf(routes, e)) {
      if (!r.load) continue;
      let json: string;
      if (done.has(r.id) && !(done.get(r.id) instanceof Thrown)) json = JSON.stringify((await done.get(r.id)) ?? null);
      else {
        const d = await dataResponse(routes, localize(ask(path, { "x-fk-data": r.id })) as Request);
        if (d === null || d.status !== 200) throw new Error(`routes${key}: ${path}: the load of routes${keyOf(r)} answered ${d?.status} when run for the build: a static page's loads give its data (take it out of prerender()'s list)`);
        json = await d.text();
      }
      data.push([r.id + " " + publicDataKey(r, path), json]);
    }
    return { route: key, path, html, data, headers: [...res.headers] };
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(16, jobs.length) }, async () => {
      for (let i = next++; i < jobs.length; i = next++) out[i] = await render(...jobs[i]!);
    }),
  );
  return out;
}

/** prerender() with no list: a route without parameters, its one path. */
const ONE = /* @__PURE__ */ prerender() as Prerender;

/**
 * An endpoint's GET written once, after the pages (a sitemap's pages() then
 * knows which ones they left out). fk build --static (`all`): every
 * endpoint, a file at its path (`routes/sitemap.xml.ts`: `sitemap.xml`), as
 * every page is; one with parameters lists its paths (`paths = prerender(() =>
 * …)`), and one that has no GET, or answers another status, needs a server:
 * an error naming it. fk build: those that export `paths = prerender(…)`,
 * which the built server then sends as files (see endpointResponse), with
 * the headers they answered (their content type).
 */
export async function prerenderEndpoints(
  routes: RouteEntry[],
  answer: (request: Request) => Promise<Response>,
  all = true,
): Promise<{ route: string; path: string; body: Uint8Array; headers: [string, string][] }[]> {
  const out: { route: string; path: string; body: Uint8Array; headers: [string, string][] }[] = [];
  for (const e of routes) {
    if (e.kind !== "endpoint") continue;
    const key = keyOf(e);
    const listed = prerenderOf(e);
    if (!all && listed === null) continue;
    const p = listed ?? (key.includes("[") ? null : ONE);
    if (p === null) throw new Error(`routes${key}: an endpoint with parameters, and fk build --static writes each endpoint's GET as a file: fk expected its paths and found none. List them: export const paths = prerender(() => [/* { … } */])`);
    for (const path of await pathsOf(e, p)) {
      const res = await answer(new Request("http://localhost" + path, { headers: { host: "localhost" } }));
      if (res.status !== 200)
        throw new Error(
          all
            ? `routes${key}: ${path} answered ${res.status} to the build's GET: a static site writes each endpoint's GET as a file, and has no server to answer anything else (a POST, an error); build it for a server (fk build)`
            : `routes${key}: ${path} answered ${res.status} when its GET ran for the build: an endpoint written once answers 200 (take the path out of prerender()'s list)`,
        );
      const body = new Uint8Array(await res.arrayBuffer());
      if (built.size > 0) unindexed(key, body);
      // what its file is sent with: the endpoint's own headers, not a request's (its length, a cookie, a date)
      const headers = [...res.headers].filter(([h]) => !["content-length", "content-encoding", "set-cookie", "date", "etag"].includes(h));
      out.push({ route: key, path, body, headers });
    }
  }
  return out;
}

/**
 * A sitemap a static build wrote (`<urlset>`), checked against the pages it
 * wrote: one that redirects or asks not to be indexed, listed, is an error
 * with the fix (pages() leaves out only what a page's code says). Here, not
 * in sitemap(): the built server never has these to check, so it carries none of it.
 */
function unindexed(key: string, body: Uint8Array) {
  const xml = new TextDecoder().decode(body);
  if (!xml.includes("<urlset")) return;
  for (const m of xml.matchAll(/<loc>([^<]*)<\/loc>/g)) {
    let path = new URL(m[1]!.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'" })[e as string]!)).pathname;
    if (BASE !== "" && path.startsWith(BASE)) path = path.slice(BASE.length) || "/";
    if (i18n !== undefined) path = underLocale(path)[1];
    const why = built.get(path);
    if (why === undefined) continue;
    const fix = why.includes("redirect")
      ? "have its load return redirect() at once (export const load = () => redirect(…)), which fk reads in the page's code and leaves out of pages(), or leave the path out of sitemap()'s list"
      : "write the meta in the page's own file (not a layout's or a component's), which fk reads and leaves out of pages(), or leave the path out of sitemap()'s list";
    throw new Error(`routes${key}: its sitemap lists ${path}, and ${why}: a sitemap lists pages for search engines to index: ${fix}`);
  }
}

// ---------------------------------------------------------------------------
// pages() and sitemap(): the app's pages, and the list search engines read
// ---------------------------------------------------------------------------

/** The routes fk's server answers with, set by the first request (every one passes an endpoint's, a data's or a server function's check): what pages() lists. */
let known: RouteEntry[] | undefined;
/**
 * The paths a static build wrote that no sitemap should list (a redirect, a
 * page asking not to be indexed), with why. pages() leaves out what a page's
 * code says (its noindex mark), the same with a server and without: these are
 * only checked (unindexed), so a sitemap never differs by where it runs.
 */
const built = new Map<string, string>();
/** fk dev's: the pages a sitemap should not list (see devSeen), each one's warning for sitemap(); the paths a sitemap listed. */
const seen = new Map<string, string>();
const sitemapped = new Set<string>();
/** A page asking search engines not to index it: `<meta name="robots" content="noindex">`, its attributes in any order. */
const NOINDEX = /<meta\b(?=[^>]*\bname=["']?robots["'\s>])(?=[^>]*\bcontent=["'][^"']*\b(?:noindex|none)\b)[^>]*>/i;

/**
 * The paths of the app's pages, as links write them (no base, no locale's
 * prefix): each page without parameters, and each path its prerender()
 * lists. A page with parameters and no list is not there (its paths are the
 * app's: add them). A page whose own code asks not to be indexed (`<meta
 * name="robots" content="noindex">` in its JSX) or whose load only redirects
 * (`load = () => redirect(…)`) is left out, read from its file: the same list
 * with a server and as a static site. A page behind a middleware is asked
 * for as a search engine would (a GET, no cookie), its middleware run once
 * per path: one that answers (a guard) leaves it out. Called while a
 * request is answered (a sitemap's GET, a load).
 */
export async function pages(): Promise<string[]> {
  if (known === undefined)
    throw new Error(process.env.NODE_ENV !== "production" ? "pages(): fk expected it called while a request is answered (an endpoint such as routes/sitemap.xml.ts, a load, a server function), and found none yet: it lists the routes fk serves" : "pages(): outside an endpoint");
  const out: string[] = [];
  for (const e of known) {
    if (e.kind !== "page") continue;
    const p = prerenderOf(e) ?? (keyOf(e).includes("[") ? null : ONE);
    if (p === null || e.noindex === true) continue;
    const paths = await pathsOf(e, p);
    const mws = middlewareOf(known, e);
    if (mws.length === 0) {
      out.push(...paths);
      continue;
    }
    // behind a middleware: asked as a search engine would (a GET, no cookie), once; one that answers (a guard's
    // redirect to the login, a 401) keeps the page out, as a static build refuses it
    for (const path of paths) {
      const url = new URL("http://localhost" + path);
      const params = matchPattern(patternOf(e), segments(url.pathname), false) ?? {};
      if ((await stopped(mws, params, url, new Request(url, { headers: { host: "localhost", accept: "text/html" } }))) === null) out.push(path);
    }
  }
  return out;
}

/** A sitemap's entry: a page's path, or with the day it last changed (`lastmod`: a Date, or "2026-12-23"). */
export type SitemapEntry<P extends string = string> = P | { path: P; lastmod?: Date | string };

/**
 * A sitemap's path, checked against the app's pages (fk's types): one a page
 * matches ("/about", `/posts/${slug}`, with a query), or a string built at
 * runtime (a database's); a literal no page matches ("/abuot") or a key
 * ("/posts/[slug]", not a path) is an error offering the pages' paths.
 */
export type SitemapPath<P extends string> = string extends P
  ? P
  : P extends `${string}[${string}]${string}`
    ? Exclude<RouteKey<"page">, `${string}[${string}`>
    : P extends Pattern<RouteKey<"page">> | `${Pattern<RouteKey<"page">>}?${string}`
      ? P
      : Exclude<RouteKey<"page">, `${string}[${string}`>;

/** Each entry of a sitemap's list, its path checked (SitemapPath). */
type CheckedEntry<E> = E extends string ? SitemapPath<E> : E extends { path: infer P extends string } ? Omit<E, "path"> & { path: SitemapPath<P> } : E;

/** What XML escapes in a URL: most paths have none (the router's paths are percent-encoded). */
const XML_SPECIAL = /[&<>"']/;
/** What a URL cannot hold as is (RFC 3986): beyond ASCII, a space, `"<>\\^\`{|}`, a `%` that starts no escape. */
const UNENCODED = /[^\x21-\x7e]|["<>\\^`{|}]|%(?![0-9a-fA-F]{2})/gu;
/** Whether a path may need either, encoding or XML's escapes: a character outside the ones a URL takes as they are, `%` included (its escape kept by UNENCODED) */
const RAW = /[^!#$()*+,\-./0-9:;=?@A-Z[\]_a-z~]/;
/** W3C Datetime, as sitemaps take it: "2026", "2026-12", "2026-12-01", or with a time and its zone. */
const W3C_DATE = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/;
/** A sitemap past the protocol's limits: one message for both. */
const tooBig = (found: string) => new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): ${found}, and a sitemap holds 50,000 URLs and 50 MB at most: split the list across several endpoints (each a part of it) and list them in robots.txt` : `sitemap(): ${found}, over 50,000 URLs or 50 MB`);
const lastmodOf = (d: Date | string, path: string) => {
  if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString();
  if (typeof d === "string" && W3C_DATE.test(d)) return d;
  throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): ${path}'s lastmod: fk expected a Date or a W3C date ("2026-12-01", "2026-12-01T10:00:00Z"), and found ${d instanceof Date ? "an invalid Date" : JSON.stringify(d)}` : `sitemap(): ${path}: lastmod not a W3C date`);
};

/**
 * A sitemap (sitemaps.org) as an endpoint's answer: `urls` (by default every
 * page, see pages()) as absolute URLs of `site` (its origin, "https://acme.com":
 * fk adds the deploy base), escaped, each with its other locales' versions
 * (hreflang). `export const GET = () => sitemap("https://acme.com")` in
 * routes/sitemap.xml.ts; a static build writes it as a file.
 */
export async function sitemap<const U extends readonly SitemapEntry[] = SitemapEntry[]>(site: string, urls?: { [I in keyof U]: CheckedEntry<U[I]> }): Promise<Response> {
  if (!/^https?:\/\/[^/?#]+\/?$/.test(site))
    throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): fk expected the site's origin, as "https://acme.com", and found ${JSON.stringify(site)}${/^https?:\/\/[^/?#]+\/./.test(site) ? ": a path after it is the deploy base, which fk adds (fk build --base)" : ""}` : `sitemap(): ${site} not an origin`);
  const list = (urls as readonly SitemapEntry[] | undefined) ?? (await pages());
  // (a build with no routes/i18n.ts: FK_LOCALES "0", and the alternates' code is not in the server)
  const loc = process.env.FK_LOCALES === "0" ? undefined : i18n;
  const locales = loc?.all ?? [""];
  if (list.length * locales.length > 50000)
    throw tooBig(`${list.length * locales.length} URLs`);
  // each locale's start of a URL (the origin, the base, its prefix), escaped once; a path escaped only when it needs it
  const origin = site.replace(/\/$/, "") + BASE;
  const heads = process.env.FK_LOCALES === "0" ? [esc(origin)] : locales.map((l) => esc(origin + prefixOf(l)));
  const def = process.env.FK_LOCALES === "0" || loc === undefined ? -1 : locales.indexOf(loc.def);
  const prefixed = def === -1 ? [] : locales.map((l) => prefixOf(l) !== "");
  const locs: string[] = new Array(locales.length);
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${loc ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ""}>\n`;
  for (const u of list) {
    const path = typeof u === "string" ? u : u.path;
    if (typeof path !== "string" || path[0] !== "/")
      throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): fk expected each entry a page's path ("/posts/x") or { path, lastmod }, and found ${JSON.stringify(u)}` : `sitemap(): ${JSON.stringify(u)} not a path`);
    // fk dev: a page it saw redirect or render a noindex, listed (a static build's are checked where it writes the file: unindexed)
    if (process.env.NODE_ENV !== "production") {
      sitemapped.add(path);
      const message = seen.get(path);
      if (message !== undefined) {
        seen.delete(path);
        console.warn(message);
      }
    }
    // a URL as the protocol takes it: percent-encoded (a path the app wrote as "/posts/olá" too), then XML-escaped
    // (one test for the common path, which needs neither)
    let tail = path;
    if (RAW.test(path)) {
      tail = path.replace(UNENCODED, (c) => encodeURIComponent(c));
      if (XML_SPECIAL.test(tail)) tail = esc(tail);
    }
    // (each entry one template, its date inside: no string nested in another for the Response to flatten)
    const lastmod = typeof u === "string" || u.lastmod === undefined ? null : lastmodOf(u.lastmod, path);
    // (written so the bundler drops what follows when FK_LOCALES is "0")
    if (process.env.FK_LOCALES === "0" || def === -1) {
      xml += lastmod === null ? `<url><loc>${heads[0]}${tail}</loc></url>\n` : `<url><loc>${heads[0]}${tail}</loc><lastmod>${lastmod}</lastmod></url>\n`;
      continue;
    }
    const when = lastmod === null ? "" : `<lastmod>${lastmod}</lastmod>`;
    let other = "";
    for (let i = 0; i < locales.length; i++) {
      locs[i] = heads[i] + (prefixed[i] && path === "/" ? "" : tail);
      other += `<xhtml:link rel="alternate" hreflang="${locales[i]}" href="${locs[i]}"/>`;
    }
    other += `<xhtml:link rel="alternate" hreflang="x-default" href="${locs[def]}"/>`;
    for (let i = 0; i < locales.length; i++) xml += `<url><loc>${locs[i]}</loc>${when}${other}</url>\n`;
  }
  xml += "</urlset>\n";
  // (ASCII only: every URL percent-encoded, so its length is its bytes)
  if (xml.length > 50 * 1024 * 1024)
    throw tooBig(`${(xml.length / 1024 / 1024).toFixed(1)} MB`);
  const res = new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
  // its body at hand, as a page rendered whole: fk's server gzips it without reading a stream (5 MB to ~150 kB for a crawler)
  (res as unknown as Record<symbol, string>)[PAGE] = xml;
  return res;
}

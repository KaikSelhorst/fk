// What answers a request on the server, whichever route it is for: error()
// and redirect(), the middleware, after(), the response's last step.
import { baseUrl, scriptUrl } from "../elements";
import { errors } from "../fn";
import { href, type Params, type To, type WithParams } from "../router";
import { i18n, localeBase } from "./locales";
import { above, BASE, findPage, keyOf } from "./paths";
import { askedHost, copy, fnScope, inScope, loads, own, PAGE, platformNow, runs, scope, withCookies } from "./request";
import { sessionWrites } from "./sessions";
import type { FolderKey, FolderLocals, Locals, MiddlewareArgs, OnResponse, RouteEntry, RouteModule, TypedResponse } from "./types";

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
export const asHeader = (url: string) => url.replace(/[^\x21-\x7e]+/g, (c) => encodeURI(c.toWellFormed()));

/** The modules the browser has loaded, by route id. */
export const mods = new Map<string, RouteModule>();

/** A load that threw at once, kept so every caller in the request throws it again. */
export class Thrown {
  constructor(readonly error: unknown) {}
}

// frozen: shared by every request, a load cannot write into it
export const NONE: Locals = /* @__PURE__ */ Object.freeze({});

export function middlewareOf(routes: RouteEntry[], e: RouteEntry): RouteEntry[] {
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
export function localsOf(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<Locals> {
  const done = runs(request);
  let p: Promise<Locals> = Promise.resolve(NONE);
  for (const m of mws) {
    let q = done.get("m" + m.id) as Promise<Locals> | undefined;
    if (q === undefined) {
      q = p.then(async (locals) => {
        const fn = (m.mod as RouteModule).default as unknown as (args: MiddlewareArgs) => unknown;
        const out = await inScope(locals, request, () => fn({ params, url, request, locals, onResponse: (f: OnResponse) => responseFns(done).push((res, error) => inScope(locals, request, () => f(res, error))) } as MiddlewareArgs));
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

/** fk dev: an error the router caught in the browser, its error page shown instead, given to the relay (src/dev/relay.ts sets the hook): whether it took it. */
export function devCaught(error: unknown): boolean {
  const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devCaught")];
  if (typeof hook !== "function") return false;
  hook(error);
  return true;
}

/** fk dev: an error caught while a request is answered, for its overlay (src/cli/dev/errors.ts sets the hook; none elsewhere). */
function devError(error: unknown): void {
  const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devError")];
  if (typeof hook === "function") hook(error);
}

/**
 * An error caught while answering, logged: in fk dev, its hook writes it in
 * the terminal as the overlay shows it (the request, the app's file and line,
 * its frames: see src/dev/log.ts) and shows it on the page; elsewhere (a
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
    if (process.env.NODE_ENV !== "production") sharedCookie(request, res);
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
  if (process.env.NODE_ENV !== "production") sharedCookie(request, res);
  if (failed) throw finish === undefined ? error : finish(request, null, error);
  return finish === undefined ? own(request, res) : finish(request, own(request, res));
}

/** The paths fk dev warned about, once each. */
const sharedPaths = new Set<string>();
/** fk dev: one visitor's cookie on an answer the app lets a shared cache keep for all, said (#484). */
function sharedCookie(request: Request, res: Response): void {
  if (!res.headers.has("set-cookie") || !/\b(?:public|s-maxage)\b/i.test(res.headers.get("cache-control") ?? "")) return;
  const { pathname } = new URL(request.url);
  if (sharedPaths.has(pathname)) return;
  sharedPaths.add(pathname);
  const names = res.headers.getSetCookie().map((c) => c.slice(0, c.indexOf("=")));
  console.warn(
    `\x1b[33mfk\x1b[0m ${pathname}: its answer sets a cookie (${names.join(", ")}) and says "cache-control: ${res.headers.get("cache-control")}": a CDN may give one visitor's cookie to the next, or not keep the page. Leave out what sets it (a session read is renewed past half its lifetime), or answer "private".`,
  );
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

/** The middleware's answer for a request (a Response one gave: a redirect, a 401), or null to go on. */
export async function stopped(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<Response | null> {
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
export const guarded = new WeakMap<RouteEntry[], boolean>();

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
export const failedOn = new WeakMap<Request, { error: unknown; route: RouteEntry | null }>();

/** On the server, the errors of the loads that failed while the request's page rendered, each with its route. */
export const failedRoute = new WeakMap<Request, Map<unknown, RouteEntry>>();

/** On the server, a request's page being streamed: what answers a failure once its start is sent (see pageResponse). */
export const late = new WeakMap<Request, (error: unknown) => Promise<Response>>();

/** The same, for fk/server (undefined: a request pageResponse does not answer). */
export const lateAnswer = (request: Request) => late.get(request);

/** Requests for a path outside a prerender() list with `only`: a 404 (see staticResponse). */
export const unlisted = new WeakSet<Request>();

/**
 * Runs middleware `mws` for `request`: null, or what one threw or returned
 * (a Response, an error) and which it was.
 */
export async function guard(mws: RouteEntry[], params: Params, url: URL, request: Request): Promise<[unknown, RouteEntry] | null> {
  if (mws.length === 0) return null;
  try {
    await localsOf(mws, params, url, request);
    return null;
  } catch (err) {
    const done = runs(request);
    return [err, mws.find((m) => !done.has("=" + m.id))!];
  }
}

/** A failure's body, read from its Response on the server: JSON as error() sends it, else undefined (as the browser reads it, see fetchData). */
export const parsed = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

/** A Response that is the answer as it is: a redirect, or any status under 400. */
export const redirects = (e: unknown): boolean => e instanceof Response && e.status < 400;

/** The Responses a <Navigate> rendered on the server threw (FileRouter): not followed, its page's load redirects. */
export const navigated = new WeakSet<Response>();

export const navigateError = (e: RouteEntry, res: Response) => {
  const to = JSON.stringify(res.headers.get("location"));
  return new Error(`routes${keyOf(e)}: <Navigate href=${to} /> in routes/ is not followed on the server: redirect from the page's load, \`return redirect(${to})\` (a <Navigate> is for the browser, after a change on the page)`);
};

/**
 * A write from another site (a form or a fetch on a page elsewhere, with this
 * site's cookies): its `Origin` names a host other than the one asked, and
 * the endpoint does not list it. Requests with no `Origin` (curl, servers)
 * are not a browser's, and pass.
 */
export function foreign(request: Request, allowed: RouteModule["origins"]): boolean {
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

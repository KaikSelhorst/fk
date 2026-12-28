// A request on the server, for the rest of fk/routes: what is kept for it
// while it is answered (its loads, its middleware's runs, its scope), the
// platform it runs on, its cookies. It runs none of the other files' code.
import type { Locals, Platform } from "./types";

/** On the server, a request's loads by route id: each runs once, shared by the route and the routes below it (parent); its middleware's runs too. */
export const loads = new WeakMap<Request, Map<string, unknown>>();

export const runs = (request: Request) => {
  let done = loads.get(request);
  if (done === undefined) loads.set(request, (done = new Map()));
  return done;
};

/** A page rendered whole: its body and its shared start, for a server that compresses it (see renderToResponse). */
export const PAGE = Symbol.for("fk.page");

export const START = Symbol.for("fk.start");

/** A Response with headers of its own (they can change), the same body: a page rendered whole stays one. */
export function copy(res: Response): Response {
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
  const from = res as unknown as Record<symbol, unknown>;
  const to = out as unknown as Record<symbol, unknown>;
  if (from[PAGE] !== undefined) to[PAGE] = from[PAGE];
  if (from[START] !== undefined) to[START] = from[START];
  return out;
}

/** The host the browser asked for: behind a proxy (which ends TLS, and asks another host and scheme), the one it passes on. */
export const askedHost = (request: Request) => request.headers.get("x-forwarded-host")?.split(",")[0]!.trim() ?? request.headers.get("host") ?? new URL(request.url).host;

/** The platform fk serves the app on (see serving, publish). */
export let platformNow: Platform | undefined;

/** The server's platform, given once it serves (fk dev, a built server): publish() sends through it, an upload spills to its disk. */
export const serving = (platform: Platform) => {
  platformNow = platform;
};

/** What a server function's call runs with: its middleware's locals and the request. */
export interface FnScope {
  locals: Locals;
  request: Request;
  /** running after the response (after()): its cookies are sent */
  after?: boolean;
}
type Scope = { getStore(): FnScope | undefined; run<T>(s: FnScope, fn: () => T): T };
export let scope: Scope | undefined;
/**
 * The scope `locals()` reads, made once and at once (the first calls of a
 * server may come together: each must run in the same one). Server only:
 * the browser's bundle never gets here.
 */
export const fnScope = (): Scope =>
  (scope ??= new (process.getBuiltinModule("node:async_hooks") as typeof import("node:async_hooks")).AsyncLocalStorage<FnScope>());
/**
 * Runs `f` in the request's scope, with the locals `locals()` gives: a
 * middleware, a load, an endpoint's handler, a server function's call (and
 * the server functions they call). `cookies()` reads the request there.
 */
export const inScope = <T>(locals: Locals, request: Request, f: () => T): T => fnScope().run({ locals, request }, f);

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
export const isLocal = (request: Request) =>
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
export function sentCookies(request: Request): Map<string, string> {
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

/** Whether the build asks, to write the answer in a file (see prerenderPages). */
export const forFile = (request: Request): boolean => loads.get(request)?.get("build") === true;

/** A request's nonce, made when first asked: 128 random bits. */
export function nonceOf(request: Request): string {
  const done = runs(request);
  let n = done.get("nonce") as string | undefined;
  if (n === undefined) done.set("nonce", (n = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))));
  return n;
}

/**
 * On the server: the request's nonce, for a Content-Security-Policy's
 * `script-src 'nonce-…'`: the one fk writes on the scripts a streamed page
 * puts its content in place with. The same however many times it is asked.
 */
export function nonce(): string {
  const s = scope?.getStore();
  if (s === undefined) throw new Error("nonce(): fk expected a request to give one to (a middleware or its onResponse, a load, an endpoint or a server function, while it runs), and found none: call it inside one of those, not at a module's top level");
  return nonceOf(s.request);
}

/** A request's jar, made once. */
export function jarFor(request: Request): Jar {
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
export const answered = new WeakSet<Request>();

/** `res` with the cookies the request's answer sets (once: after it, a set is an error). */
export function withCookies(request: Request, res: Response): Response {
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

/**
 * A page rendered with a form's result is one user's (what they typed):
 * `no-store`, whatever the page or a callback set, so no cache keeps it for
 * another visitor.
 */
export function own(request: Request, res: Response): Response {
  if (loads.get(request)?.get(FLASH) != null) res.headers.set("cache-control", "no-store");
  return res;
}

export const FLASH = "fk-form";

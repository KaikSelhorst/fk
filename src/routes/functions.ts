// Server functions: a call answered, a form's result kept for the page it
// goes back to, and what the browser shows of both (pending, progress).
import { FkElement, resolve } from "../dom";
import { errors, FILE, FN, limits, MAX_FIELDS, MAX_SIZE, senders, serverFns } from "../fn";
import { BadBody, formBody, jsonBody, TooLarge, TooMany } from "./form-body";
import { type ContextKey, memo, onCleanup, readContext, type ReadonlySignal, runWithContext, signal } from "../reactive";
import { type Called, resource, type Resource } from "../resource";
import { matchPattern, type Params, parse, type Segment, segments } from "../router";
import { foreign, localsOf, NONE } from "./answers";
import { routesPath } from "./locales";
import { setKnown } from "./paths";
import { askedHost, FLASH, fnScope, isLocal, jarFor, loads, platformNow, runs, withCookies } from "./request";
import { nodeCrypto, sess, sessionWrites } from "./sessions";
import type { RouteEntry, TypedResponse, Wired } from "./types";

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
  if (routes.length > 0) setKnown(routes);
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
  if (!/^(?:application\/(?:json|x-www-form-urlencoded)|multipart\/form-data)/.test(type)) return new Response("a server function takes JSON, or a form", { status: 415 });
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
  let done = noDone;
  // (its temporary files, if any, deleted once it has answered; none: a no-op)
  try {
    let out: unknown;
    try {
      const locals = folder.mws.length > 0 ? await localsOf(folder.mws, params, new URL(href), request) : NONE;
      // its body only now: what the middleware refuses is not read (nor its files kept)
      const read = await argsOf(request, id, type, byCode);
      if (read instanceof Response) return read;
      done = read.done;
      out = await fnScope().run({ locals, request }, () => fn!(...read.args));
    } catch (e) {
      // a Response thrown (error(), redirect(), the middleware's) is the answer
      if (!(e instanceof Response)) throw e;
      out = e;
    }
    // its session's writes (its store's) before the cookies they set, as respond() does (#481)
    await sessionWrites(request);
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

/** A call's arguments, read from its body as it comes, within the function's limits (a form's large files on disk until done()); or the answer that refuses it. */
async function argsOf(request: Request, id: string, type: string, byCode: boolean): Promise<{ args: unknown[]; done: () => void } | Response> {
  const h = request.headers;
  const { size: limit, fields } = limits().get(id) ?? { size: MAX_SIZE, fields: MAX_FIELDS };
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
    } else {
      // (a call with files: its JSON is a part of its own)
      const read = await formBody(request, limit, platformNow?.disk, byCode && h.has("x-fk-files") ? fields + 1 : fields);
      done = read.done;
      const form = read.value as FormData;
      if (byCode && h.has("x-fk-files")) {
        // a call's arguments with files: its JSON (each file's place `{ "fk:file": n }`), the files by their number
        try {
          // (read in one pass: get() scans the form from its start, for each file)
          const files = new Map<string, FormDataEntryValue>();
          for (const [k, v] of form) if (!files.has(k)) files.set(k, v);
          args = placeFiles(JSON.parse(String(files.get("args"))), files, new Set());
        } catch {
          done();
          return new Response("a server function's arguments with files: fk expected its JSON and each file at a place it left for it", { status: 400 });
        }
      } else args = [form];
    }
  } catch (e) {
    if (e instanceof TooLarge)
      return new Response(
        `server function ${id}: its call's body is past its limit, ${limit} bytes: fk refused the rest. To take more: server(fn, { maxSize: ${Math.max(limit * 2, 50 * 1024 * 1024)} }) (bytes), up to ${platformNow?.maxBody ?? "Bun's 128 MB"}`,
        { status: 413 },
      );
    if (e instanceof TooMany)
      return new Response(`server function ${id}: a form of more than ${fields} fields (a call's files count): fk refused it. To take more: server(fn, { maxFields: ${fields * 5} })`, { status: 413 });
    if (e instanceof BadBody) return new Response(`server function ${id}: ${e.message}`, { status: 400 });
    throw e;
  }
  if (!Array.isArray(args)) return new Response("a server function's arguments are a JSON array", { status: 400 });
  // the arguments given as undefined, which JSON has as null (see callServer): a default parameter applies
  const none = byCode ? h.get("x-fk-undefined") : null;
  if (none !== null) for (const i of none.split(",")) if (args[i as unknown as number] === null) args[i as unknown as number] = undefined;
  return { args, done };
}

/**
 * A call's arguments with each file in its place: an object that is only
 * `{ "fk:file": n }` becomes the form's file "n". A number with no file, a
 * file placed twice, or a text where a file goes is refused (thrown).
 */
function placeFiles(v: unknown, files: Map<string, FormDataEntryValue>, used: Set<string>): unknown {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) return v.map((x) => placeFiles(x, files, used));
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === FILE) {
    const n = String((v as Record<string, unknown>)[FILE]);
    const file = files.get(n);
    if (!/^\d+$/.test(n) || typeof file === "string" || file === undefined || used.has(n)) throw 0;
    used.add(n);
    return file;
  }
  // (a key "__proto__" left as JSON made it: assigned, it would be the object's prototype)
  for (const k of keys) if (k !== "__proto__") (v as Record<string, unknown>)[k] = placeFiles((v as Record<string, unknown>)[k], files, used);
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
  /** when it ends (ms): signed with the rest, as a cookie's Max-Age is only the browser's word */
  t: number;
}

/** How long a form's result may take to reach its page, in seconds. */
const FLASH_AGE = 60;

/**
 * The cookie's name and its value in a Cookie header. Where it is Secure,
 * `__Host-`: a browser refuses one another host sets (a sibling subdomain,
 * with Domain=), which its signature alone does not (one the server made
 * for someone else is signed too: #480).
 */
const flashName = (request: Request) => (isLocal(request) ? FLASH : "__Host-" + FLASH);
const FLASH_VALUE = /(?:^|;)\s*fk-form=([\w.-]*)/;
const FLASH_HOST_VALUE = /(?:^|;)\s*__Host-fk-form=([\w.-]*)/;

/**
 * The secrets that sign a form's result (the sessions': SESSION_SECRET, or
 * routes/session.ts's): another site of the same one (a subdomain) can set
 * a cookie, not one this server takes. None: as it is, unsigned.
 */
const flashSecrets = (): readonly string[] => sess?.secrets ?? (process.env.SESSION_SECRET ? [process.env.SESSION_SECRET] : []);

const flashSign = (secret: string, value: string) => nodeCrypto().createHmac("sha256", secret).update("fk-form." + value).digest("base64url");

/** What a browser keeps of one cookie (its name and value): RFC 6265's least, where browsers stop. */
const COOKIE_MAX = 4096;

/** The cookie (its Set-Cookie) that takes `f` back to the page at `back`; one too large for a browser is an error, not a result lost. */
function flash(request: Request, id: string, back: string, f: Omit<Flash, "i" | "p" | "t">): string {
  // the page's path as the routes see it, which flashOf compares (the cookie's own is "/", as __Host- asks)
  const p = routesPath(back.split(/[?#]/)[0]!);
  const data = Buffer.from(JSON.stringify({ i: id, p, ...f, t: Date.now() + FLASH_AGE * 1000 })).toString("base64url");
  const secrets = flashSecrets();
  const value = secrets.length > 0 ? data + "." + flashSign(secrets[0]!, data) : data;
  const name = flashName(request);
  const size = name.length + 1 + value.length;
  if (size > COOKIE_MAX)
    throw new Error(
      `server function ${id}: what it gave a form posted without JavaScript goes back to the page in a cookie, and this is ${size} bytes: a browser keeps ${COOKIE_MAX} (and drops more without a word). Give back less (not a long text), or call it from JavaScript, where nothing limits it`,
    );
  // as cookies().set writes it (base64url needs no escape), without a jar
  return `${name}=${value}; Path=/; Max-Age=${FLASH_AGE}; HttpOnly${isLocal(request) ? "" : "; Secure"}; SameSite=Lax`;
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
export function flashOf(request: Request): Flash | null {
  // most requests have none: nothing made for them
  const h = request.headers.get("cookie");
  if (h === null || !h.includes(FLASH + "=")) return null;
  const done = runs(request);
  if (done.has(FLASH)) return done.get(FLASH) as Flash | null;
  let f: Flash | null = null;
  // its value as it was set (base64url: nothing to decode; by its whole
  // name: "my-fk-form" is another's), the page's path from the URL as it came
  const name = flashName(request);
  const m = (name === FLASH ? FLASH_VALUE : FLASH_HOST_VALUE).exec(h);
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
    if (typeof v === "object" && v !== null && typeof v.i === "string" && v.p === path && v.t > Date.now()) f = v;
  } catch {}
  // deleted on the page's answer, as cookies().delete writes it
  if (f !== null) jarFor(request).out.set(`${name};/;`, `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly${name === FLASH ? "" : "; Secure"}; SameSite=Lax`);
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

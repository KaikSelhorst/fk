// Server functions at runtime (fk/routes re-exports `server`): in the
// browser, a call to the server; on the server, the functions by their id.
// A module of its own: a page that calls one carries this, not fk/routes.
// See src/build/server-fns.ts for what the plugin does with them, and fnResponse
// in src/routes/functions.ts for the server's answer.
import type { SchemaFailure, SchemaInput, SchemaOutput, ServerFn, StandardSchema } from "./routes";
import { shared } from "./resource";

/** The results of server functions' calls (callServer's, direct's): a resource holds their data (see unwrap). */
const calls = new WeakSet<object>();
/** A call's result, marked: what a resource unwraps. */
const mark = <T extends object>(out: T): T => (calls.add(out), out);
/** A call's result as a resource holds it: its data, or its error() as the Response the resource fails with (status and body, as an error page reads it). */
const held = (v: any) => (!calls.has(v) ? v : v.error === undefined ? v.data : Promise.reject(Response.json(v.error, { status: v.status })));
/**
 * In a resource, what its fetcher gave (a call is always a promise): set once
 * a page has a server function (resource.ts calls it), an app with none never has it.
 */
const unwrap = (p: unknown) => (p instanceof Promise ? p.then(held) : p);

/**
 * A server function: `fn` runs on the server, the browser calls it over the
 * network. `const like = server(async (slug: string) => …)` at a module's
 * top level (any module, several per module; fk's plugin gives each its id,
 * its file and its name, and the browser's build keeps none of its code, nor
 * what only it imports). Each is a public endpoint: its arguments come from
 * the network, a call from another site is refused, and the middleware of
 * the folders above its file runs first (`locals()`).
 *
 * With a schema first (`server(SignIn, async (input) => …)`: Zod, Valibot,
 * ArkType or any Standard Schema), its one argument is checked before `fn`
 * runs, `fn` getting the schema's output; a failure is the call's error,
 * `{ issues }` with a 422, and `fn` is not called. A form posted to it (its
 * FormData) becomes the schema's object first: a name with dots nested
 * (`address.street`, `items.0.name`), one sent twice or ending in `[]` a
 * list, an empty field absent, the rest as sent (text and files).
 *
 * The call resolves `{ data }`, or `{ error, status }` for an `error()` the
 * function returns or throws (typed by those it returns): no try/catch for
 * what it expects. A bug (500) and the network reject. A redirect takes the
 * browser there. Arguments and result go as JSON; a File or Blob in them is
 * sent as it is (multipart); a FormData alone is a form's body. Nothing is
 * kept nor run again after it. `fn.url` is where it is called: a form's
 * action (`<form method="post" action={like.url}>`), which works without
 * JavaScript, the page shown again after it.
 */
export function server<A extends unknown[], R>(fn: (...args: A) => R, options?: ServerOptions): ServerFn<A, R>;
export function server<S extends StandardSchema, R>(schema: S, fn: (input: SchemaOutput<S>) => R, options?: ServerOptions): ServerFn<[SchemaInput<S> | FormData], R, SchemaFailure<R>>;
export function server(id: unknown, a?: unknown, b?: unknown, c?: unknown): unknown {
  if (typeof id !== "string")
    throw new Error("server(): fk's plugin did not give this server function its id. Write it as `const name = server(…)` at a module's top level, built by fk (fk dev, fk build, or the plugin)");
  // in the browser: a call to the server (fk's plugin calls remote() there)
  if (a === undefined) return remote(FN + encodeURIComponent(id));
  shared.c = unwrap;
  const schema = typeof a === "function" ? null : (a as StandardSchema);
  const fn = (schema === null ? a : b) as (...args: unknown[]) => unknown;
  const options = (schema === null ? b : c) as ServerOptions | undefined;
  if (schema !== null && typeof schema?.["~standard"]?.validate !== "function")
    throw new Error(`server function ${id}: server(schema, fn) takes a Standard Schema first (Zod, Valibot, ArkType…), and found ${typeof schema}. Without one: server(fn)`);
  if (typeof fn !== "function") throw new Error(`server function ${id}: fk expected the function to run (server(fn) or server(schema, fn)), and found ${typeof fn}`);
  const max = options?.maxSize;
  if (max !== undefined && !(Number.isInteger(max) && max > 0))
    throw new Error(`server function ${id}: maxSize is the largest body its call takes, in bytes (a whole number above 0: 50 * 1024 * 1024 for 50 MB), and found ${max}`);
  const fields = options?.maxFields ?? MAX_FIELDS;
  if (!(Number.isInteger(fields) && fields > 0))
    throw new Error(`server function ${id}: maxFields is the most fields a form sent to it has (a whole number above 0: 5000), and found ${fields}`);
  limits().set(id, { size: max ?? MAX_SIZE, fields });
  // on the server: the function, found by its id when the browser calls it
  // (with a schema: its input checked first, a form's fields made its object)
  const run =
    schema === null
      ? fn
      : async (...args: unknown[]) => {
          const input = args[0] instanceof FormData ? formObject(args[0], fields) : args[0];
          const r = await schema["~standard"].validate(input);
          if (r.issues !== undefined) return invalid(r.issues);
          return fn(r.value);
        };
  serverFns().set(id, run);
  // and called there (a load, an endpoint, another server function), what
  // the browser would get: `{ data }` through JSON (a Date a string, as its
  // type says) or `{ error, status }`; another Response (a redirect) thrown,
  // the answer of what called it
  const direct = async (...args: unknown[]) => {
    if (process.env.NODE_ENV !== "production") hint(id);
    let out: unknown;
    try {
      out = await run(...args);
    } catch (e) {
      if (!(e instanceof Response) || !errors.has(e)) throw e;
      out = e;
    }
    if (out instanceof Response) {
      if (errors.has(out)) return mark({ error: JSON.parse(JSON.stringify(errors.get(out) ?? null)), status: out.status });
      throw out;
    }
    return mark({ data: out === undefined ? undefined : JSON.parse(JSON.stringify(out)) });
  };
  direct.url = FN + encodeURIComponent(id);
  return direct;
}

/** What a server function takes, past its arguments. */
export interface ServerOptions {
  /**
   * The largest body a call takes, in bytes: its arguments, a form and its
   * files (10 MB by default). A larger one is refused (413) as it comes,
   * its message naming the function. Bun's server takes 128 MB at most
   * (its maxRequestBodySize).
   */
  maxSize?: number;
  /**
   * The most fields a form sent to it has, or files a call has (1000 by
   * default). More is refused (413) before the form is made, its message
   * naming the function.
   */
  maxFields?: number;
}

/** A call's body at most (ServerOptions.maxSize's default): 10 MB. */
export const MAX_SIZE = 10 * 1024 * 1024;
/** A form's fields at most (ServerOptions.maxFields's default), and the parts of a field's name (address.street: 2). */
export const MAX_FIELDS = 1000;
const MAX_DEPTH = 32;
/** What each server function's call takes, by its id: its body's bytes (maxSize) and its form's fields (maxFields). */
export const limits = (): Map<string, { size: number; fields: number }> => ((globalThis as any)[Symbol.for("fk.serverFnLimits")] ??= new Map());

/** The bodies of error()'s Responses (fk/routes' error() keeps each): a call's error, a form's result. */
export const errors = new WeakMap<Response, unknown>();

/** A schema's failure as the call's error: 422, `{ issues }`, each with its message and its path (keys and indexes). */
function invalid(issues: ReadonlyArray<{ message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }>): Response {
  const body = { issues: issues.map((i) => ({ message: i.message, path: (i.path ?? []).map((p) => (typeof p === "object" ? p.key : p)).map((k) => (typeof k === "number" ? k : String(k))) })) };
  const res = Response.json(body, { status: 422 });
  errors.set(res, body);
  return res;
}

/** A name part that would reach an object's prototype: refused. */
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/**
 * A form's FormData as the object its schema checks: a name with dots
 * nested (`address.street`), a number part an index (`items.0.name`); a
 * name sent more than once, or ending in `[]`, a list; an empty text ("")
 * and an empty file input (no name, no bytes) absent, so a required field
 * says so and an optional one passes (an empty number field is not 0).
 * A list's indexes are its items' order, not their places: `items.3` and
 * `items.7` (rows removed in the page, the others keeping their names) are
 * `[0]` and `[1]`, no holes; a list never has more items than the form has
 * fields. The rest as the browser sent it: text and Files, coercion the
 * schema's. A name reaching a prototype, or a part of a list that is no
 * index (`items.length`), is the request's error (400).
 */
export function formObject(form: FormData, maxFields = MAX_FIELDS): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // the lists being built: their items by index (as text: "3"), packed in order at the end
  const lists = new Set<Record<string, unknown>>();
  const list = (items: unknown[] = []) => {
    const l: Record<string, unknown> = {};
    items.forEach((v, i) => (l[i] = v));
    lists.add(l);
    return l;
  };
  // each name's values, in one pass (not one pass over the form per name: a form of many names
  // would take the server's time for good); past the fields it takes, refused before any is read
  const seen = new Map<string, { count: number; values: FormDataEntryValue[] }>();
  let n = 0;
  for (const [k, v] of form) {
    if (++n > maxFields)
      throw new Response(`a form of more than ${maxFields} fields: fk refused it. To take more: server(schema, fn, { maxFields: ${maxFields * 5} })`, { status: 413 });
    const e = seen.get(k) ?? (seen.set(k, { count: 0, values: [] }), seen.get(k)!);
    e.count++;
    // (an empty file input: no bytes, no name; Bun reads its filename="" as none)
    if (!(v === "" || (typeof v !== "string" && !v.name && v.size === 0))) e.values.push(v);
  }
  for (const [raw, { count, values }] of seen) {
    const many = raw.endsWith("[]");
    const name = many ? raw.slice(0, -2) : raw;
    const value = many || count > 1 ? values : values[0];
    if (value === undefined) continue;
    const path = name.split(".");
    if (path.length > MAX_DEPTH)
      throw new Response(`a form's field ${JSON.stringify(raw.slice(0, 80))}: fk expected a name of at most ${MAX_DEPTH} parts (address.street: 2), and found ${path.length}`, { status: 400 });
    if (path.some((p) => UNSAFE.has(p)))
      throw new Response(`a form's field ${JSON.stringify(raw)}: fk expected names of fields (address.street, items.0.name), and found one reaching an object's prototype`, { status: 400 });
    let at: Record<string, unknown> = out;
    for (let i = 0; ; i++) {
      let key = path[i]!;
      if (lists.has(at)) {
        // a list's parts are indexes: `items.length` would be its length
        // (`items.length=4294967295`, a list a validator loops over for good)
        if (!/^\d+$/.test(key))
          throw new Response(`a form's field ${JSON.stringify(raw)}: fk expected an index after ${JSON.stringify(path.slice(0, i).join("."))}, a list (items.0.name), and found ${JSON.stringify(key)}`, { status: 400 });
        key = String(Number(key)); // "00" and "0": one index
      }
      if (i === path.length - 1) {
        at[key] = value;
        break;
      }
      const next = at[key];
      const index = /^\d+$/.test(path[i + 1]!);
      // a list sent as `tags[]` (or repeated), gone into by index: its items kept, at theirs
      at = at[key] = (Array.isArray(next) ? list(next) : typeof next === "object" && next !== null && !(next instanceof Blob) ? next : index ? list() : {}) as Record<string, unknown>;
    }
  }
  // the lists packed: their items in their indexes' order
  const pack = (v: unknown): unknown => {
    if (typeof v !== "object" || v === null || v instanceof Blob || Array.isArray(v)) return v;
    const o = v as Record<string, unknown>;
    if (lists.has(o)) return Object.keys(o).sort((a, b) => Number(a) - Number(b)).map((k) => pack(o[k]));
    for (const k of Object.keys(o)) o[k] = pack(o[k]);
    return o;
  };
  return pack(out) as Record<string, unknown>;
}

declare const process: { env: { NODE_ENV?: string; FK_BASE?: string } };

/** On the server, while a route's load runs (its first part): a call from it is where a page's data belongs (see hint). */
export const loading = { n: 0 };
const hinted = new Set<string>();

/**
 * In development: a server function called while a page renders on the
 * server, not from a load (a resource in a component), said once. On a
 * navigation it is fetched after the page shows (a loading state), where a
 * load's data comes with the link pointed at, before the click.
 */
function hint(id: string) {
  if (shared.data === null || loading.n > 0 || hinted.has(id)) return;
  hinted.add(id);
  const [file, name] = id.split("#");
  console.warn(
    `\x1b[33mfk\x1b[0m ${name}() (${file}) is called while a page renders on the server: on a navigation it is fetched once the page shows, with a loading state. A page's own data belongs in its route's load, fetched when a link is pointed at, before the click; keep the call in the component for what comes after the page shows (a search, more items).`,
  );
}

/** The server functions registered, by id ("lib/posts.ts#like"). */
export const serverFns = (): Map<string, (...args: unknown[]) => unknown> => ((globalThis as any)[Symbol.for("fk.serverFns")] ??= new Map());

/** The path a server function is called at. */
export const FN = "/__fk/fn/";
/** A file's place in a call's JSON (`{ "fk:file": 0 }`, the form's field "0" holding it): see callServer, placeFiles. */
export const FILE = "fk:file";

/**
 * In the browser: the server function at `url` (`/__fk/fn/` and its id,
 * encoded: written so by fk's plugin in place of `server(fn)`), as a call to the server.
 */
export const remote = (path: string) => {
  // (under the deploy base, fk build --base: the call's URL and a form's action)
  // (written so the build drops it without a base: "" is falsy)
  const url = process.env.FK_BASE ? process.env.FK_BASE + path : path;
  shared.c = unwrap;
  const call = (...args: unknown[]) => callServer(url, args);
  call.url = url;
  return call;
};

/** The server functions whose upload a page shows (progress(fn)): each one's sender, by its url. */
export const senders = new Map<string, (url: string, init: RequestInit) => Promise<Response>>();

/** Tells the page a call's start or end (see callServer). */
const tell = (detail: unknown) => dispatchEvent(new CustomEvent("fk:fn", { detail }));

/** In the browser: calls the server function at `url` with `args`. */
async function callServer(url: string, args: unknown[]): Promise<unknown> {
  // the page it is called from: the parameters of its folder's middleware
  const headers: Record<string, string> = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  // a FormData goes as a form's body (alone, as its type says); the rest as
  // JSON, a File or Blob in it beside it (multipart), its place `{ "fk:file": n }`
  let body: FormData | string = args[0] as FormData;
  if (!(body instanceof FormData)) {
    const files: Blob[] = [];
    // (JSON has no undefined, and writes null: which arguments are, beside it)
    const none = args.flatMap((a, i) => (a === undefined ? i : [])).join();
    if (none) headers["x-fk-undefined"] = none;
    body = JSON.stringify(args, (_, v) => (v instanceof Blob ? { [FILE]: files.push(v) - 1 } : v));
    if (files[0] === undefined) headers["content-type"] = "application/json";
    else {
      const form = new FormData();
      form.append("args", body);
      files.forEach((f, i) => form.append("" + i, f));
      headers["x-fk-files"] = "1";
      body = form;
    }
  }
  // its start told to the page (pending: its url), and its end ([its url,
  // its result]; [its url] alone when it failed: the network, a bug)
  tell(url);
  const r = await (senders.get(url) ?? fetch)(url, { method: "POST", headers, body }).catch((e) => {
    tell([url]);
    throw e;
  });
  // a redirect: the browser goes there, and the call does not return
  const to = r.headers.get("x-fk-redirect");
  if (to !== null) {
    // its end told (a page that stays, a layout's button, no longer waits on it)
    tell([url]);
    // a link clicked: the router takes it (a navigation in the app), or the
    // browser loads the page (no router; nothing of it imported here). A
    // page only: a `javascript:` URL clicked would run as this page's code
    if (/^https?:$/.test(new URL(to, window.location.href).protocol)) {
      const a = document.body.appendChild(document.createElement("a"));
      a.setAttribute("href", to);
      a.click();
      a.remove();
    }
    return new Promise(() => {});
  }
  // its data (JSON, or none), or an error() it gave (fk's server marks those);
  // anything else (a failure, a Response of its own: a CSV, a file) rejects with the Response
  let out: { data?: unknown; error?: unknown; status?: number } | undefined;
  try {
    if (r.ok) {
      if (r.status === 204) out = { data: undefined };
      else if ((r.headers.get("content-type") ?? "").includes("json")) out = { data: await r.json() };
    } else if (r.headers.has("x-fk-error")) out = { error: await r.json(), status: r.status };
  } finally {
    // its end told, whatever came (its body unreadable too)
    tell(out === undefined ? [url] : [url, out]);
  }
  if (out === undefined) throw r;
  return mark(out);
}

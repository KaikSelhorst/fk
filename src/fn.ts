// Server functions at runtime (fk/routes re-exports `server`): in the
// browser, a call to the server; on the server, the functions by their id.
// A module of its own: a page that calls one carries this, not fk/routes.
// See src/server-fns.ts for what the plugin does with them, and fnResponse
// in src/routes.ts for the server's answer.
import type { ServerFn } from "./routes";
import { shared } from "./resource";

/**
 * A server function: `fn` runs on the server, the browser calls it over the
 * network. `const like = server(async (slug: string) => …)` at a module's
 * top level (any module, several per module; fk's plugin gives each its id,
 * its file and its name, and the browser's build keeps none of its code, nor
 * what only it imports). Each is a public endpoint: its arguments come from
 * the network (check them), a call from another site is refused, and the
 * middleware of the folders above its file runs first (`locals()`).
 * Arguments and result go as JSON, or a FormData as a form's body. A
 * Response it throws or returns (`error()`, `redirect()`) is the answer: the
 * call rejects with it, or the browser goes to the redirect. Nothing is kept
 * nor run again after it. `fn.url` is where it is called: a form's action
 * (`<form method="post" action={like.url}>`), which works without
 * JavaScript, the page shown again after it.
 */
export function server<A extends unknown[], R>(fn: (...args: A) => R): ServerFn<A, R>;
export function server(id: unknown, fn?: (...args: unknown[]) => unknown): unknown {
  if (typeof id !== "string")
    throw new Error("server(): fk's plugin did not give this server function its id. Write it as `const name = server(…)` at a module's top level, built by fk (fk dev, fk build, or the plugin)");
  // in the browser: a call to the server (fk's plugin calls remote() there)
  if (fn === undefined) return remote(FN + encodeURIComponent(id));
  // on the server: the function, found by its id when the browser calls it
  serverFns().set(id, fn);
  // and called there (a load, an endpoint, another server function), what
  // the browser would get: its result through JSON (a Date a string, as its
  // type says), a Response it returns thrown (the answer of what called it)
  const direct = async (...args: unknown[]) => {
    if (process.env.NODE_ENV !== "production") hint(id);
    const out = await fn(...args);
    if (out instanceof Response) throw out;
    return out === undefined ? undefined : JSON.parse(JSON.stringify(out));
  };
  direct.url = FN + encodeURIComponent(id);
  return direct;
}

declare const process: { env: { NODE_ENV?: string } };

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

/**
 * In the browser: the server function at `url` (`/__fk/fn/` and its id,
 * encoded: written so by fk's plugin in place of `server(fn)`), as a call to the server.
 */
export const remote = (url: string) => {
  const call = (...args: unknown[]) => callServer(url, args);
  call.url = url;
  return call;
};

/** Tells the page a call's start or end (see callServer). */
const tell = (detail: unknown) => dispatchEvent(new CustomEvent("fk:fn", { detail }));

/** In the browser: calls the server function at `url` with `args`. */
async function callServer(url: string, args: unknown[]): Promise<unknown> {
  // the page it is called from: the parameters of its folder's middleware
  // (a FormData goes as a form's body, alone as its type says, the rest as JSON)
  const form = args[0] instanceof FormData;
  const headers: Record<string, string> = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  if (!form) headers["content-type"] = "application/json";
  // its start told to the page (pending: its url), and its end ([its url,
  // the answer, its data]; [its url] alone when the network fails)
  tell(url);
  const r = await fetch(url, { method: "POST", headers, body: form ? (args[0] as FormData) : JSON.stringify(args) }).catch((e) => {
    tell([url]);
    throw e;
  });
  // a redirect: the browser goes there, and the call does not return
  const to = r.headers.get("x-fk-redirect");
  if (to !== null) {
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
  const data = r.ok && r.status !== 204 ? await r.json() : undefined;
  tell([url, r, data]);
  if (!r.ok) throw r;
  return data;
}

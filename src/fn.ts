// Server functions at runtime (fk/routes re-exports `server`): in the
// browser, a call to the server; on the server, the functions by their id.
// A module of its own: a page that calls one carries this, not fk/routes.
// See src/server-fns.ts for what the plugin does with them, and fnResponse
// in src/routes.ts for the server's answer.
import type { ServerFn } from "./routes";

/**
 * A server function: `fn` runs on the server, the browser calls it over the
 * network. `const like = server(async (slug: string) => …)` at a module's
 * top level (any module, several per module; fk's plugin gives each its id,
 * its file and its name, and the browser's build keeps none of its code, nor
 * what only it imports). Each is a public endpoint: its arguments come from
 * the network (check them), a call from another site is refused, and the
 * middleware of the folders above its file runs first (`locals()`).
 * Arguments and result go as JSON. A Response it throws or returns
 * (`error()`, `redirect()`) is the answer: the call rejects with it, or the
 * browser goes to the redirect. Nothing is kept nor run again after it.
 */
export function server<A extends unknown[], R>(fn: (...args: A) => R): ServerFn<A, R>;
export function server(id: unknown, fn?: (...args: unknown[]) => unknown): unknown {
  if (typeof id !== "string")
    throw new Error("server(): fk's plugin did not give this server function its id. Write it as `const name = server(…)` at a module's top level, built by fk (fk dev, fk build, or the plugin)");
  // in the browser: a call to the server (fk's plugin calls remote() there)
  if (fn === undefined) return remote(id);
  // on the server: the function, found by its id when the browser calls it
  serverFns().set(id, fn);
  return fn;
}

/** The server functions registered, by id ("lib/posts.ts#like"). */
export const serverFns = (): Map<string, (...args: unknown[]) => unknown> => ((globalThis as any)[Symbol.for("fk.serverFns")] ??= new Map());

/** The path a server function is called at. */
export const FN = "/__fk/fn/";

/** In the browser: server function `id`, as a call to the server (what fk's plugin puts in place of `server(fn)`). */
export const remote =
  (id: string) =>
  (...args: unknown[]): Promise<unknown> =>
    callServer(id, args);

/** In the browser: calls server function `id` with `args`. */
async function callServer(id: string, args: unknown[]): Promise<unknown> {
  const r = await fetch(FN + encodeURIComponent(id), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) });
  // a redirect: the browser goes there, and the call does not return
  const to = r.headers.get("x-fk-redirect");
  if (to !== null) {
    // a link clicked: the router takes it (a navigation in the app), or the
    // browser loads the page (no router; nothing of it imported here)
    const a = document.createElement("a");
    a.setAttribute("href", to);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return new Promise(() => {});
  }
  if (!r.ok) throw r;
  return r.status === 204 ? undefined : r.json();
}


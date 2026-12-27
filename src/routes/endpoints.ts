// Endpoints: a request answered by a route file's GET, POST….

import { foreign, localsOf, middlewareOf, NONE, stopped } from "./answers";
import { apis, find, pathKey, setKnown } from "./paths";
import { inScope } from "./request";
import { handshakes } from "./sockets";
import { pathsOf, prerenderOf, staticFiles } from "./static";
import type { Platform, RouteEntry, RouteModule } from "./types";

type Method = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";

/**
 * On the server: answers a request for an endpoint (a route file with `GET`,
 * `POST`… or `fetch`), when one is the most specific route for its path;
 * null otherwise (a page answers it).
 */
export async function endpointResponse(routes: RouteEntry[], request: Request, platform?: Platform, ws?: typeof handshakes): Promise<Response | null> {
  // (what pages() lists: the routes fk serves, known from the first request; a page's too, which comes through here)
  setKnown(routes);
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

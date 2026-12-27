// The app's routes by their paths: which file a URL is, the names each one is
// known by, a navigation's data request, the base the app is served under.
import { matchPattern, type Params, parse, routerBase, type Segment, segments, specific } from "../router";
import { loads, runs } from "./request";
import type { RouteEntry } from "./types";

/**
 * What a route's data depends on: a page's, its path and query; a layout's,
 * its folder's part of the path ("/", "/posts", "/users/42"), so a layout's
 * load runs again only when that part changes, not on every navigation
 * under it.
 */
export function dataKey(e: RouteEntry, path: string): string {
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
export const covers = (e: RouteEntry, pathname: string) => matchPattern(patternOf(e), segments(pathname), e.kind !== "page") !== null;

/** The middleware files above route file `e` (their folders hold its own), the outermost first (once per file). */
export const above = new WeakMap<RouteEntry, RouteEntry[]>();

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
export const BASE: string = process.env.FK_BASE ?? "";

/** A path of this site as the app's routes see it: without the deploy base ("/repo/docs" → "/docs"). */
export const unbase = (path: string): string => {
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

export interface Folder {
  layout: RouteEntry | null;
  error: RouteEntry | null;
  pages: RouteEntry[];
  kids: Map<string, Folder>;
}

/** The folders of the route files, as a tree. */
export function folders(routes: RouteEntry[]): Folder {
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

/** A route's pattern, parsed once: a page's or an endpoint's ("/posts/[slug]"), a layout's or an error page's folder ("/posts"). */
const patterns = new WeakMap<RouteEntry, Segment[]>();

export function patternOf(e: RouteEntry): Segment[] {
  let p = patterns.get(e);
  if (p === undefined) patterns.set(e, (p = parse([...e.dir, e.kind === "layout" || e.kind === "error" ? "" : e.seg].join("/"))));
  return p;
}

/** The pages and endpoints of a manifest, the most specific first (once per manifest), as fk/router ranks its routes. */
const ranked = new WeakMap<RouteEntry[], RouteEntry[]>();

export function rankedOf(routes: RouteEntry[]): RouteEntry[] {
  let r = ranked.get(routes);
  if (r === undefined) ranked.set(routes, (r = routes.filter((e) => e.kind === "page" || e.kind === "endpoint").sort((a, b) => specific(patternOf(a), patternOf(b)))));
  return r;
}

/** Whether a manifest has endpoints (once per manifest). */
export const apis = new WeakMap<RouteEntry[], boolean>();

/** The page or endpoint that answers `path` (the most specific), and its parameters. */
export function find(routes: RouteEntry[], path: string, kind?: "page"): { e: RouteEntry; params: Params } | null {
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

/**
 * A path in one form: its segments as the routes match them (decoded), each
 * encoded again. The ways one path can be written are one key: as the
 * browser sends it (`/tags/c++`, `/caf%c3%a9`) and as href() writes it
 * (`/tags/c%2B%2B`, `/caf%C3%A9`); a segment's `%2F` stays in it, not a
 * `/`. A socket's room (`/chat/a%2Fb/socket` is not `/chat/a/b/socket`, a
 * room of another socket file), a static page's file.
 */
export const pathKey = (path: string): string => "/" + segments(path).map(encodeURIComponent).join("/");

/** A route file's name, for an error ("routes/api/[...rest]"). */
export const fileName = (e: RouteEntry) => ["routes", ...e.dir, e.seg === "" ? "index" : e.seg].join("/");

/** A path's first segment ("/pt/posts/x": "pt"), without splitting it whole. */
export const firstSegment = (path: string) => {
  const end = path.indexOf("/", 1);
  return end === -1 ? path.slice(1) : path.slice(1, end);
};

/** A tag's language and script ("pt-Latn"), the script its region implies when it names none; undefined for no tag (`*`, a malformed one). */
export function written(tag: string): string | undefined {
  try {
    const l = new Intl.Locale(tag).maximize();
    return l.language + "-" + l.script;
  } catch {
    return undefined;
  }
}

/** The route files that render `path`: its page and the layouts around it (outermost first). */
export function chainOf(routes: RouteEntry[], page: RouteEntry): RouteEntry[] {
  const layouts = routes.filter((e) => e.kind === "layout" && e.dir.length <= page.dir.length && e.dir.every((s, i) => s === page.dir[i]));
  return [...layouts.sort((a, b) => a.dir.length - b.dir.length), page];
}

/** A route file's key, as written in messages ("/posts/[slug]"; an index, its folder's). */
export const keyOf = (e: RouteEntry) => "/" + [...e.dir, e.seg].filter(Boolean).join("/");

/** The routes fk's server answers with, set by the first request (every one passes an endpoint's, a data's or a server function's check): what pages() lists. */
export let known: RouteEntry[] | undefined;
export const setKnown = (routes: RouteEntry[]): void => {
  known = routes;
};

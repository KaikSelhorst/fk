// Static pages: prerender(), and a built page's file as the answer.
import { href, type Params, type ParamsOf, type RouteKey } from "../router";
import { unlisted } from "./answers";
import { flashOf } from "./functions";
import { i18n, prefixOf, requestLocale } from "./locales";
import { findPage, keyOf, pathKey } from "./paths";
import type { RouteEntry, RouteModule } from "./types";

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
export const prerenderOf = (e: RouteEntry): Prerender | null => {
  const p = (e.mod as RouteModule & { paths?: Prerender }).paths;
  return typeof p === "object" && p !== null && p[PRERENDER] === true ? p : null;
};

/** The paths a page's prerender() lists, checked against its parameters: once per route and prerender() (the list run once for each). */
export const listed = new WeakMap<Prerender, Map<RouteEntry, Promise<string[]>>>();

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

export const staticFiles = (): StaticFiles | undefined => (globalThis as { [k: symbol]: StaticFiles | undefined })[Symbol.for("fk.static")];

/** Whether a manifest has static pages (once per manifest). */
const prerendering = new WeakMap<RouteEntry[], boolean>();

/** The paths fk dev warned about, once each. */
export const outside = new Set<string>();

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

/** prerender() with no list: a route without parameters, its one path. */
export const ONE = /* @__PURE__ */ prerender() as Prerender;

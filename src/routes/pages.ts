// Pages on the server: a page rendered with its loads, its failure's page,
// its head, and its data for a navigation.
import { loading } from "../fn";
import { matchPattern, type Params, parse, type Segment, segments, specific } from "../router";
import { failedOn, failedRoute, guard, late, localsOf, logError, middlewareOf, navigated, navigateError, NONE, parsed, redirects, Thrown, unlisted } from "./answers";
import { i18n, prefixOf, publicDataKey, requestLocale, underLocale } from "./locales";
import { BASE, chainOf, findPage, keyOf, pathKey, patternOf, setKnown } from "./paths";
import { inScope, PAGE, runs } from "./request";
import { NOINDEX, seen, sitemapped } from "./sitemap";
import { pathsOf, prerenderOf, staticFiles, staticResponse } from "./static";
import type { ErrorProps, LoadArgs, Locals, RouteEntry, RouteFailure, RouteModule } from "./types";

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
export async function rendered(request: Request, render: () => Promise<Response>): Promise<Response | undefined> {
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
export type Loader = typeof serverLoad;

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

/** Each route's messages' scripts by locale ("pt 3"), as the build wrote them (`process.env.FK_LOCALE_JS`); none in fk dev. */
let localeJs: Record<string, string[]> | undefined;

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
  setKnown(routes);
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

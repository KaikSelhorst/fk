// The routes as the page runs them: FileRouter, a route's data and CSS as
// the reader navigates, its error pages. The server renders with it too.
import { type AnyComponent, ErrorBoundary, FkElement, resolve, Status } from "../dom";
import { type ContextKey, effect, memo, onCleanup, readContext, type ReadonlySignal, renderEffect, runWithContext, signal, untrack } from "../reactive";
import { resource, type Resource, shared } from "../resource";
import { failedAhead, linkRoute, matched, matchPattern, type MaybeLazy, navigate, params, Route, type RouteKey, Router, segments, url } from "../router";
import { asHeader, devCaught, failedRoute, mods, navigated } from "./answers";
import { formFlash } from "./functions";
import { i18n, underLocale } from "./locales";
import type { Loader } from "./pages";
import { chainOf, covers, dataKey, dataPath, findPage, type Folder, folders, keyOf, patternOf, rankedOf, unbase } from "./paths";
import { loads } from "./request";
import type { DataOf, ErrorProps, LoadArgs, RouteEntry, RouteFailure, RouteModule } from "./types";

/** The layouts around a component, the nearest first: each one's folder and data (see layoutData; what the hook needs is made there, so apps without it carry little). */
interface LayoutScope {
  dir: string[];
  read: () => unknown;
  up: LayoutScope | null;
}

const LayoutContext: ContextKey<LayoutScope | null> = { id: /* @__PURE__ */ Symbol("fk.layout"), defaultValue: null };

/**
 * The data of a layout around this component, by its file's key
 * (`layoutData("/posts/layout")` in a page under routes/posts/), as a
 * signal: typed by that layout's load, the same data its own props get (no
 * second request). With fk's types, a key that is no layout is an error; at
 * runtime, a layout that is not around the component throws.
 */
export function layoutData<K extends RouteKey<"layout">>(key: K): ReadonlySignal<DataOf<K>> {
  const around: string[] = [];
  for (let s = readContext(LayoutContext); s !== null; s = s.up) {
    const at = "/" + [...s.dir, "layout"].join("/");
    if (at === key) {
      const read = s.read as () => DataOf<K>;
      return { get value() { return read(); }, peek: () => untrack(read) };
    }
    around.push(at);
  }
  throw new Error(`layoutData(${JSON.stringify(key)}): no such layout around this component (around it: ${around.length > 0 ? around.join(", ") : "none"})`);
}

/** A load's result on the server: a Response it returned is thrown, so the page is not rendered with it as data. */
export const sent = (v: unknown) => {
  if (v instanceof Response) throw v;
  return v;
};

/** Each route's data for the key it was last fetched for (see dataKey): the one shown, or the one a navigation goes to. */
const cache = new Map<string, { key: string; data: unknown; failed?: unknown }>();

const cached = (e: RouteEntry, path: string) => cache.get(e.id)?.key === dataKey(e, path);

/**
 * The routes of the page shown that are not in it for now, their data kept: a
 * layout hid its children, or makes them again (see routeComponent).
 */
const hidden = new Set<string>();

/** Drops the hidden routes' data, but for the routes `on` the page. */
function dropHidden(ctx: Ctx, on: unknown[] = []) {
  for (const id of hidden) if (!on.includes(ctx.comps.get(id))) (hidden.delete(id), cache.delete(id));
}

/**
 * In development, the routes' data shown: fk dev reloads the server's modules
 * on a save and tells the page ("fk:data"), which loads them again (a
 * changed load shows, the page keeps its state).
 */
const live = new Set<{ refetch(): void }>();

/** In development, the last save the page was told of: the server's code loaded again ("data"), or a component's new code here ("hot"). */
const saved = /* @__PURE__ */ signal<{ by: "data" | "hot" } | null>(null);
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  addEventListener("fk:hot", () => (saved.value = { by: "hot" }));
  addEventListener("fk:data", () => {
    cache.clear();
    // (a request on its way is answered by the code before the save)
    fetching.clear();
    latest = undefined;
    for (const r of live) r.refetch();
    saved.value = { by: "data" };
  });
}

/** Each route's data request on its way, for its key: one request, however many ask. */
const fetching = new Map<string, { key: string; p: Promise<unknown> }>();

/** The routes on the page, by id: their data stays while they are, and while a layout hides them (see hidden, routeComponent). */
const mounted = new Set<string>();

/**
 * The data a visit left behind, dropped: the reader is at `loc` now, so what
 * was loaded, or is on its way, for a page they left before it showed is not
 * a later visit's. `ended`: an error page shows there, and the routes below
 * what failed never will.
 */
function forget(routes: RouteEntry[], loc: { pathname: string; search: string }, ended?: boolean) {
  for (const e of routes) {
    const c = cache.get(e.id);
    const f = fetching.get(e.id);
    if (c === undefined && f === undefined) continue;
    const on = mounted.has(e.id) || hidden.has(e.id);
    const key = (on || !ended) && covers(e, loc.pathname) ? dataKey(e, loc.pathname + loc.search) : null;
    if (f?.key !== key) fetching.delete(e.id);
    if (!on && c?.key !== key) cache.delete(e.id);
  }
}

/**
 * Requests sent ahead of a link's click (by route and key), when the mouse
 * stays over it or it is pressed: the navigation the click starts takes the
 * answer if it was asked for less than 3 s before (else asks again);
 * with no click, dropped when the pointer is released. Never kept for later.
 */
const ahead = new Map<string, { res: Promise<Response>; at: number; path: string; data?: unknown }>();

const fresh = (a: { at: number } | undefined) => a !== undefined && performance.now() - a.at < 3e3;

/**
 * Whether a navigation to route `e` asks the server: for its data, or for its
 * middleware's answer alone (see RouteEntry's guarded). FK_UNGUARDED: fk
 * build's client for an app with no such page, which then carries no code for
 * them (read where it is used: Bun writes no constant of ours in).
 */
const asks = (e: RouteEntry) => (process.env.FK_UNGUARDED ? e.load : e.load || e.guarded === true);

/** The last data request on its way, and the page's path it was sent for. */
let latest: { path: string; p: Promise<unknown> } | undefined;

/**
 * What was asked for ahead for route `e` at `path`. For a page without a
 * load, a layout's request for the same path is as good: each data request
 * runs all of its page's middleware.
 */
const sentAhead = (e: RouteEntry, path: string) => {
  const own = ahead.get(e.id + " " + dataKey(e, path));
  return process.env.FK_UNGUARDED || e.load ? own : (own ?? [...ahead.values()].find((a) => a.path === path));
};

/**
 * Route `e`'s data for `path` asked for ahead and already read: taken as
 * fetched (the navigation renders it in the click's own task; reading it
 * then waited a task more).
 */
const took = (e: RouteEntry, path: string) => {
  const key = dataKey(e, path);
  const a = sentAhead(e, path);
  // (JSON is never undefined: undefined is not read yet)
  return a?.data !== undefined && fresh(a) && !!cache.set(e.id, { key, data: a.data });
};

export const ask = (e: RouteEntry, path: string) => fetch(dataPath(path, e.id));

/** Whether the browser is still at `path` (a page's, with the base or without): its navigation is the latest. */
const here = (path: string): boolean => dataKey(A_PAGE, location.pathname + location.search) === dataKey(A_PAGE, path);

const A_PAGE = { kind: "page" } as RouteEntry;

/** The data of route `e` at `path` (the page's, with the base), from the server: a navigation in the browser. */
function fetchData(e: RouteEntry, path: string): Promise<unknown> {
  const key = dataKey(e, path);
  const k = e.id + " " + key;
  const on = fetching.get(e.id);
  let p = on?.key === key ? on.p : undefined;
  // a page without a load: a layout's request for the same path runs its middleware (asked for just before, see
  // chainOf). Gone elsewhere since, it was a redirect: nothing kept
  if (!process.env.FK_UNGUARDED && p === undefined && !e.load && latest?.path === path) {
    const own: Promise<unknown> = latest.p
      .then(() => {
        if (!here(path)) return undefined;
        if (fetching.get(e.id)?.p === own) cache.set(e.id, { key, data: null });
        return null;
      })
      .finally(() => fetching.get(e.id)?.p === own && fetching.delete(e.id));
    fetching.set(e.id, { key, p: (p = own) });
  }
  if (p === undefined) {
    // (dropped since, the reader gone elsewhere: its answer is kept for no one, see forget)
    const keep = (data: unknown, failed?: unknown) => fetching.get(e.id)?.p === p && cache.set(e.id, { key, data, failed });
    const done = () => fetching.get(e.id)?.p === p && fetching.delete(e.id);
    const sent = ahead.get(k);
    ahead.delete(k);
    p = (fresh(sent) ? sent!.res : ask(e, path))
      .then((r) => {
        // the load redirected: go there instead (the route it leaves never shows), if the reader is still
        // going there (a slow answer for a page left since: nothing, it would take them away from where they went;
        // left and gone to again: that visit's own answer says)
        const to = r.headers.get("x-fk-redirect");
        if (to !== null) {
          if (here(path) && (fetching.get(e.id)?.p ?? p) === p) navigate(to, { replace: true });
          return undefined;
        }
        // a status the load answered (a Response it threw or returned), or its
        // failure: the nearest error page gets it, with its body read now (it
        // shows at once)
        if (!r.ok) {
          // no error page above it: the page loaded, the server's answer (the router waits for it);
          // on a static host (fk build --static), no file there: the host's answer for the page (a redirect's file)
          if ((process.env.FK_STATIC !== undefined || !covered(e)) && !(here(path) && asOpened())) {
            done();
            // (a page left since: not loaded again where the reader is now)
            return here(path) ? new Promise<never>(() => reload()) : undefined;
          }
          return r.json().then(
            (b) => b,
            () => undefined,
          ).then((b) => {
            (r as { [BODY]?: unknown })[BODY] = b;
            // kept as data is: the page the router then shows starts failed
            keep(undefined, r);
            throw r;
          });
        }
        return r.json().then((d) => {
          keep(d);
          return d;
        });
      })
      .finally(() => {
        done();
        if (!process.env.FK_UNGUARDED && latest?.p === p) latest = undefined;
      });
    fetching.set(e.id, { key, p });
    if (!process.env.FK_UNGUARDED) latest = { path, p };
  }
  return p;
}

/** In the browser, built by the fk CLI: each route file's CSS file, by its id (see routeHead). */
let cssFiles: Record<string, string> | undefined;

/** Each route file's CSS: 0 on the page (written in it, or applied), else its stylesheet linked ahead. */
const sheets = new Map<string, HTMLLinkElement | 0>();

/**
 * A route file's stylesheet while its CSS is not on the page (undefined:
 * none, or applied). Linked once, for no media: fetched and parsed when a
 * link to its page is pointed at or followed, the page on screen keeping
 * its look; applied when its route renders (applyStyle). Its `sheet` is
 * there once it has loaded.
 */
function sheetOf(e: RouteEntry): HTMLLinkElement | undefined {
  if (cssFiles === undefined) {
    const [files, inline] = JSON.parse(document.getElementById("fk-css")?.textContent ?? "[{},[]]") as [Record<string, string>, string[]];
    cssFiles = files;
    for (const id of inline) sheets.set(id, 0);
  }
  let l = sheets.get(e.id);
  if (l === undefined && cssFiles[e.id] !== undefined) {
    sheets.set(e.id, (l = document.createElement("link")));
    l.rel = "stylesheet";
    l.media = "not all";
    // (a stylesheet for no media is fetched last otherwise: after the data)
    l.fetchPriority = "high";
    l.href = cssFiles[e.id]!;
    document.head.append(l);
  }
  return l || undefined;
}

/** Whether a route file's CSS can apply now: none, on the page, or loaded. */
const styleReady = (e: RouteEntry) => (sheetOf(e)?.sheet ?? 0) !== null;

/** A route file's stylesheet loaded, to wait for (null: nothing to wait for; failed: it holds back nothing). */
function styleLoad(e: RouteEntry): Promise<unknown> | null {
  const l = sheetOf(e);
  return l === undefined || l.sheet !== null
    ? null
    : new Promise((r) => {
        l.addEventListener("load", r);
        l.addEventListener("error", r);
      });
}

/** A route file's CSS applied, as its route renders (in the same task: no frame without it). */
function applyStyle(e: RouteEntry) {
  const l = sheets.get(e.id);
  if (l) l.removeAttribute("media");
  sheets.set(e.id, 0);
}

/**
 * The routes' CSS files in the browser, which the generated client passes
 * to FileRouter (`styles`) only when the app has CSS: the others carry none
 * of it.
 */
export const routeStyles = { ready: styleReady, load: styleLoad, apply: applyStyle };

/** FileRouter's, in the browser. */
export let styles: typeof routeStyles | undefined;

const moduleOf = (e: RouteEntry) => (typeof e.mod === "function" ? mods.get(e.id) : e.mod);

/** What a layout wraps, with its scope around (see layoutData). */
const InLayout = (p: { scope: LayoutScope; children?: unknown }) => runWithContext(LayoutContext, p.scope, () => resolve(p.children));

/**
 * A route's component: its module's component with `data` (its load's,
 * live) and `params`. In the browser it can be preloaded for a path (its
 * module and data), and the router waits for that before showing it.
 */
function routeComponent(e: RouteEntry, ctx: Ctx, err: RouteEntry | null = null): AnyComponent {
  const { request, routes, load } = ctx;
  // (the browser's bundle leaves out what is the server's alone)
  const C: MaybeLazy = (props: { children?: unknown }) => {
    if (process.env.FK_BROWSER === "1" || request === undefined) {
      styles?.apply(e);
      if (shared.data === null) opened = undefined;
    }
    const ps = params();
    const loc = url();
    const m = moduleOf(e)!;
    let data: Resource<unknown> | null = null;
    // (on the server, and hydrating what it sent, at once)
    let shown = (process.env.FK_BROWSER !== "1" && request !== undefined) || shared.data !== null;
    if (asks(e)) {
      // a page without a load asks as one with: only for its middleware's answer. The server's HTML has no place
      // for it, and the page it rendered is one its middleware let through
      const hydrating = process.env.FK_UNGUARDED ? null : shared.data;
      if (!process.env.FK_UNGUARDED && !e.load) {
        if (hydrating !== null) cache.set(e.id, { key: dataKey(e, location.pathname + location.search), data: null });
        shared.data = null;
      }
      // what its data depends on, while the location is one it renders (a
      // page being left does not load for the next page's path: made again
      // there, it shows what was kept, or nothing)
      let last: string | undefined = "";
      data = resource(
        () => {
          const l = loc.value;
          if (covers(e, l.pathname)) last = dataKey(e, l.pathname + l.search);
          else if (!shown) {
            const c = cache.get(e.id);
            last = c?.failed === undefined ? c?.key : undefined;
          }
          return last;
        },
        () => {
          if (process.env.FK_BROWSER !== "1" && request !== undefined) {
            // fk's server passes serverLoad (once per request, with parent);
            // without it, the load alone, as written
            const url = new URL(request.url);
            const out = load !== undefined ? load(routes, e, ps.value, url, request) : m.load!({ params: ps.value, url, request } as LoadArgs);
            // a Response returned (a redirect) is thrown, as one thrown is: it is
            // sent instead of the page (see fk/server)
            return out instanceof Promise ? out.then(sent) : sent(out);
          }
          // fetched ahead (the router waited for it), else now
          // (a page a build wrote, opened with a query: `last` has none until it is hydrated)
          const c = cache.get(e.id);
          if (c === undefined || (c.key !== last && !cached(e, location.pathname + location.search))) {
            const get = (): Promise<unknown> => {
              const path = location.pathname + location.search;
              // (no data, a redirect: to a page this layout is around too, its data there)
              return fetchData(e, path).then((d) => (d === undefined && last === dataKey(e, location.pathname + location.search) ? get() : d));
            };
            return get();
          }
          if (c.failed !== undefined) throw c.failed;
          return c.data;
        },
      );
      if (!process.env.FK_UNGUARDED) shared.data = hydrating;
      // on the server, a load that failed fails the page even when it does
      // not read its data: its Response (a 404, a redirect) is the answer,
      // an error the nearest ErrorBoundary's (a load's 404 was a 200 page)
      if (process.env.FK_BROWSER !== "1" && request !== undefined && data.error !== undefined) {
        let failed = failedRoute.get(request);
        if (failed === undefined) failedRoute.set(request, (failed = new Map()));
        if (!failed.has(data.error)) failed.set(data.error, e);
        // (an ErrorBoundary that shows it tells the browser, see src/server/dom.ts)
        if (shared.failed !== null) ((shared.failed["!"] ??= new Map()) as Map<unknown, unknown>).set(data.error, data.error);
        throw data.error;
      }
      if (process.env.FK_BROWSER === "1" || request === undefined) {
        // in the browser, what the server sent counts as fetched for its key
        if (!cache.has(e.id)) {
          const d = untrack(() => data!.value);
          if (d !== undefined) cache.set(e.id, { key: last!, data: d });
        }
        // its data lives while its route is the page's, hidden by a layout or
        // not: a later visit loads it again (and so does a failure's reset)
        mounted.add(e.id);
        hidden.delete(e.id);
        onCleanup(() => {
          mounted.delete(e.id);
          if (ctx.on!.peek().includes(C) && cache.get(e.id)?.failed === undefined) hidden.add(e.id);
          else cache.delete(e.id);
        });
        // here too a load that failed fails the page, read or not: as it shows, or
        // later (it stays while its parameters change); not once the reader has
        // left for another page, which this one waits for
        const d = data;
        renderEffect(() => {
          if (d.error !== undefined && !d.loading && last === dataKey(e, loc.value.pathname + loc.value.search)) {
            failedAhead();
            throw d.error;
          }
        });
        if (process.env.NODE_ENV !== "production") {
          const r = data;
          live.add(r);
          onCleanup(() => live.delete(r));
        }
      }
    }
    const read = () => data?.value;
    // a layout: what it wraps finds its data by its key (layoutData)
    const scope: LayoutScope | null = e.kind === "layout" ? { dir: e.dir, read, up: readContext(LayoutContext) } : null;
    const page = () => untrack(
      () =>
        new FkElement(m.default!, {
          get data() {
            return !process.env.FK_UNGUARDED && !e.load ? undefined : read();
          },
          get params() {
            return ps.value;
          },
          get children() {
            // rendered where the layout puts them (inside its ErrorBoundary,
            // a branch…), with its scope around: a component, so it renders
            // when inserted there (hydrating, the server's nodes taken over in
            // the layout's slot; a function resolving them at once took over
            // those at the layout's start, and the page showed twice)
            // its folder's error page shows in its place when a route below fails
            const inner = err !== null ? new FkElement(ctx.errors!, { err, ctx, get children() { return props.children; } }) : null;
            return scope !== null ? new FkElement(InLayout, { scope, get children() { return inner ?? props.children; } }) : props.children;
          },
        }),
    );
    if (data === null || shown || (shown = untrack(() => data!.value) !== undefined)) return page();
    // made again by a layout, with no navigation to wait for its data (one that
    // starts with its children hidden never had it): shown once it is there
    const ready = memo(() => {
      if (shown) return true;
      if (data!.error !== undefined) throw data!.error;
      return (shown = data!.value !== undefined);
    });
    return () => (ready.value ? page() : null);
  };
  if (process.env.FK_BROWSER === "1" || request === undefined) {
    // the router waits for these before showing the route (see fk/router)
    // the router asks for the code alone when the pointer is over a link,
    // and for the data too when it navigates
    // its code's import, once (a link's click and the router both ask for
    // it); a failed one is asked for again next time
    let importing: Promise<unknown> | undefined;
    C.preload = (path: string, data = true) =>
      // both settled: a failed load's route shows with its code (its error page then shows)
      Promise.allSettled([
        // the data first: the server's answer is the one that comes last
        data && asks(e) && !cached(e, path) ? fetchData(e, path) : null,
        styles?.load(e),
        mods.has(e.id) || typeof e.mod !== "function" ? null : (importing ??= e.mod().then(
              (m) => mods.set(e.id, m),
              (err) => {
                importing = undefined;
                throw err;
              },
            )),
      ]).then((rs) => {
        // its code gone (a deploy since this page loaded: the server has another
        // build's files): a navigation loads the page whole, the new build's, at
        // the location the router went to; the page left stays until it comes
        if (data && rs[2]!.status === "rejected") {
          location.reload();
          return new Promise(() => {});
        }
        for (const r of rs) if (r.status === "rejected") throw r.reason;
      });
    // a link pointed at or pressed: its data is asked for now, for the
    // click that follows (an answer asked for long before, asked again)
    C.press = (path: string) => {
      const key = dataKey(e, path);
      const k = e.id + " " + key;
      if (asks(e) && !cached(e, path) && fetching.get(e.id)?.key !== key && !fresh(sentAhead(e, path))) {
        const res = ask(e, path);
        const a: { res: Promise<Response>; at: number; path: string; data?: unknown } = { res, at: performance.now(), path };
        // the page's data read as it arrives (not at the click, a task later); the Response itself kept for the rest
        res.then((r) => r.ok && !r.headers.has("x-fk-redirect") && r.clone().json().then((d) => (a.data = d)), () => {}).catch(() => {});
        ahead.set(k, a);
      }
    };

    C.ready = (path: string, take?: boolean) => (typeof e.mod !== "function" || mods.has(e.id)) && (!asks(e) || cached(e, path) || (take !== false && took(e, path))) && (styles?.ready(e) ?? true);
  }
  ctx.comps.set(e.id, C);
  return C;
}

/** What the routes of a FileRouter share: on the server its request (and the failure it renders), in the browser each route's component by id. */
interface Ctx {
  request: Request | undefined;
  routes: RouteEntry[];
  load: Loader | undefined;
  failure: RouteFailure | undefined;
  comps: Map<string, MaybeLazy>;
  /** the error pages' boundary, when the app has any (see errorPages) */
  errors: typeof Fallible | undefined;
  /** in the browser: the route components of the page shown */
  on?: ReadonlySignal<unknown[]>;
}

/**
 * A folder as <Route>s: its layout (or a group) around its pages and its
 * folders, and with an error page, the path no page of it takes (a 404).
 */
function routesOf(f: Folder, seg: string, ctx: Ctx): FkElement {
  const children: FkElement[] = [];
  for (const p of f.pages) children.push(new FkElement(Route, { path: "/" + p.seg, component: routeComponent(p, ctx) }));
  for (const [s, k] of f.kids) children.push(routesOf(k, s, ctx));
  const err = ctx.errors !== undefined ? f.error : null;
  // a path no page of it takes: its error page's 404; with none at the
  // root, in the browser, the server's answer (the page loaded)
  if ((err !== null || (seg === "" && (process.env.FK_BROWSER === "1" || ctx.request === undefined))) && !f.pages.some((p) => p.seg.startsWith("[...")))
    children.push(new FkElement(Route, { path: "/[...notFound]", component: err !== null ? NotFound : reload }));
  const component =
    f.layout !== null
      ? routeComponent(f.layout, ctx, err)
      : err !== null
        ? (props: { children?: unknown }) => new FkElement(ctx.errors!, { err, ctx, get children() { return props.children; } })
        : undefined;
  return new FkElement(Route, { path: "/" + seg, component, children });
}

/** A path no page takes: a 404 for the nearest error page. */
const NotFound = (): never => {
  throw new Response(null, { status: 404 });
};

/** In the browser, a failure no error page shows: the page loaded, the server's answer for it (its error page, or a plain one). */
const reload = (): null => (asOpened() || location.reload(), null);

/** The path the server's page was hydrated at, until the reader leaves it or a route renders again (a `reset`): loaded again, its answer would be the same. */
let opened: string | undefined;

const asOpened = () => location.pathname + location.search === opened;

/** In the browser, the app's error pages (when FileRouter is given them): which shows a failure of a route (see fetchData). */
let errorFiles: RouteEntry[] = [];

const covered = (e: RouteEntry) => errorFiles.some((x) => x.dir.length <= e.dir.length - (e.kind === "page" ? 0 : 1) && x.dir.every((d, i) => d === e.dir[i]));

/** A Response's body, once read (see fetchData, pageResponse). */
const BODY = /* @__PURE__ */ Symbol.for("fk.body");

/** What an error page gets from what was thrown: a Response's status and body, else a 500. */
const propsOf = (e: unknown): ErrorProps =>
  e instanceof Response ? { status: e.status, body: (e as { [BODY]?: unknown })[BODY] } : { status: 500, body: undefined };

/**
 * fk's generated server and client pass it to FileRouter (`errors`) when
 * the app has an error page: an app without carries none of it.
 */
export const errorPages = (p: { err: RouteEntry; ctx: Ctx; children?: unknown }) => Fallible(p);

/**
 * A folder's error page around what its layout wraps (or the folder's
 * routes): it shows in their place when one fails. On the server, fk's
 * server renders the page again with what failed (see pageResponse), and
 * it shows that; the browser starts with it (sent with the page's data,
 * "!"). In the browser, a route below that throws (its data's failure, an
 * unknown path's 404, an error) shows it; the next navigation renders the
 * routes again, once its route's code and data are in.
 */
function Fallible(p: { err: RouteEntry; ctx: Ctx; children?: unknown }) {
  const { err, ctx } = p;
  // (on the server, shaped as in the browser: a region, and in it the
  // boundary's or the error page's, so hydrating takes the nodes over)
  if (ctx.request !== undefined) {
    const f = ctx.failure;
    // (what fails goes on to fk's server, see pageResponse)
    if (f === undefined || f.at !== err.id)
      return () =>
        new FkElement(ErrorBoundary, {
          fallback: (e: unknown) => {
            throw e;
          },
          get children() {
            return p.children;
          },
        });
    if (shared.data !== null) shared.data["!"] = f;
    return () => () => [new FkElement(Status, { code: f.status }), new FkElement(moduleOf(err)!.default!, { status: f.status, body: f.body } as Record<string, unknown>)];
  }
  const sent = shared.data?.["!"] as RouteFailure | undefined;
  const failed = signal<ErrorProps | null>(sent !== undefined && sent.at === err.id ? sent : null);
  const loc = url();
  const shown = (f: ErrorProps, reset: () => void) => {
    // a navigation from it: the routes render again once the route there is ready (as the router waits)
    let from = loc.peek();
    // (what was below it too: asked for again)
    dropHidden(ctx);
    // (one of a page being left, for a navigation out of its folder: that one goes on)
    if (covers(err, from.pathname)) forget(ctx.routes, from, true);
    effect(() => {
      const l = loc.value;
      if (l === from) return;
      from = l;
      // (the browser's: with the router's base, a locale's prefix, the path its data is asked at, as the page's own)
      const path = location.pathname + location.search;
      const found = findPage(ctx.routes, l.pathname);
      Promise.allSettled(found === null ? [] : chainOf(ctx.routes, found.page).map((e) => ctx.comps.get(e.id)?.preload?.(path))).then(() =>
        setTimeout(() => from === l && reset()),
      );
    });
    // (the boundary's own reset came first: see ErrorBoundary)
    onCleanup(() => (from = null!));
    const m = signal(moduleOf(err));
    if (m.value === undefined)
      Promise.all([(err.mod as () => Promise<RouteModule>)(), styles?.load(err)]).then(([x]) => {
        mods.set(err.id, x);
        styles?.apply(err);
        m.value = x;
      });
    return () => (m.value === undefined ? null : new FkElement(m.value.default!, { status: f.status, body: f.body } as Record<string, unknown>));
  };
  return () => {
    const f = failed.value;
    if (process.env.NODE_ENV !== "production" && f !== null) retry(ctx, f.status, () => (failed.value = null), false);
    if (f !== null) return untrack(() => shown(f, () => (failed.value = null)));
    return untrack(
      () =>
        new FkElement(ErrorBoundary, {
          fallback: (e: unknown, reset: () => void) => {
            // (fk dev: an error of the browser's, in its terminal and the assistant tools, see src/dev/relay.ts)
            if (!(e instanceof Response)) (process.env.NODE_ENV !== "production" && devCaught(e)) || console.error(e);
            if (process.env.NODE_ENV !== "production") retry(ctx, propsOf(e).status, reset, !(e instanceof Response));
            return shown(propsOf(e), reset);
          },
          get children() {
            return p.children;
          },
        }),
    );
  };
}

/**
 * In development, while an error page shows: at a save (what failed may be
 * fixed), the routes render again in its place, once their code and data are
 * in, as a navigation from it does; the layouts around it keep their state.
 * Still failing, the error page shows again, until the next save. What a
 * component threw here (`threw`) waits for its new code too, which can come
 * after the server's.
 */
function retry(ctx: Ctx, status: number, reset: () => void, threw: boolean) {
  const loc = url();
  const before = saved.peek();
  let last = 0;
  onCleanup(() => last++);
  effect(() => {
    const save = saved.value;
    if (save === before || save === null || (save.by === "hot" && !threw)) return;
    const l = loc.peek();
    const found = findPage(ctx.routes, l.pathname);
    // a path no page takes: its 404 is right (a page added restarts fk dev)
    if (found === null && status === 404) return;
    const n = ++last;
    const path = location.pathname + location.search;
    Promise.allSettled(found === null ? [] : chainOf(ctx.routes, found.page).map((e) => ctx.comps.get(e.id)?.preload?.(path))).then(() =>
      // (not if the reader has left, nor for a save since: that one's own try)
      setTimeout(() => loc.peek() === l && last === n && reset()),
    );
  });
}

/**
 * In the browser, once: a link the mouse stays over (65 ms: one it passes
 * over asks for nothing) or that is pressed asks for its route files' data
 * ahead of the click, whose navigation takes it (see ahead). On a slow 4G
 * network a round trip is ~150 ms: pressed alone (~100 ms ahead), the click
 * still waited for it. The pointer released ends the wait (a link gone with
 * its page gets no pointerout in Firefox: it would ask again after the click)
 * and, once the click's handler has run, drops what was not taken. A touch
 * presses at once; the focus asks for the code alone (the router's): a key
 * moving through links would ask for each one's data.
 */
let pressing = false;

function listenPress() {
  if (pressing) return;
  pressing = true;
  const press = (r: ReturnType<typeof linkRoute>) => {
    if (r !== null) for (const c of r[0]) (c as { press?: (path: string) => void } | undefined)?.press?.(r[1]);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("pointerdown", (e) => e.button === 0 && press(linkRoute(e)));
  // the wait starts again on a child of the link (out of one, over the other)
  window.addEventListener("pointerover", (e) => e.pointerType !== "touch" && (timer = setTimeout(press, 65, linkRoute(e))));
  window.addEventListener("pointerout", () => clearTimeout(timer));
  const drop = () => (clearTimeout(timer), setTimeout(() => ahead.clear()));
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", drop);
}

/**
 * The app of a `routes/` folder: a Router whose routes are its files (pages
 * and layouts: the server's manifest leaves its endpoints out of it). On the
 * server, `request` is the one being answered.
 */
export function FileRouter(props: { routes: RouteEntry[]; request?: Request; load?: Loader; form?: typeof formFlash; failure?: RouteFailure; errors?: typeof errorPages; styles?: typeof routeStyles; base?: string }) {
  const request = props.request;
  const ctx: Ctx = { request, routes: props.routes, load: props.load, failure: props.failure, comps: new Map(), errors: props.errors };
  if (process.env.FK_BROWSER === "1" || request === undefined) {
    listenPress();
    if (shared.data !== null) opened = location.pathname + location.search;
    errorFiles = props.errors !== undefined ? props.routes.filter((e) => e.kind === "error") : [];
    styles = props.styles;
    const on = (ctx.on = matched());
    effect(() => dropHidden(ctx, on.value));
    onCleanup(() => dropHidden(ctx));
    const loc = url();
    effect(() => {
      forget(props.routes, loc.value);
      if (!asOpened()) opened = undefined;
    });
    if (process.env.NODE_ENV !== "production") (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRoutes")] = () => shownRoutes(props.routes);
  }
  const app = new FkElement(Router, {
    // the URL as it was asked (under the deploy base, a locale's prefix): the router takes its base off itself
    url: process.env.FK_BROWSER === "1" || request === undefined ? undefined : ((loads.get(request)?.get("url") as string | undefined) ?? request.url),
    // a locale's pages are under its prefix (see locales): links and navigations keep it
    base: props.base,
    // on the server, a <Navigate> rendered ends the page (a Response thrown:
    // see fk/server), which pageResponse answers with a 500 that names the
    // load's redirect() (marked in navigated, apart from a load's own)
    onRedirect:
      process.env.FK_BROWSER === "1"
        ? undefined
        : (to: string) => {
            const res = new Response(null, { status: 302, headers: { location: asHeader(to) } });
            navigated.add(res);
            throw res;
          },
    children: routesOf(folders(props.routes), "", ctx),
  });
  if (process.env.FK_BROWSER === "1" || request === undefined) return app;
  // on the server, with what a form posted without JavaScript brought back
  // for formResult (`form`: formFlash, which fk's server passes; the
  // browser's bundle never imports it)
  return props.form !== undefined ? props.form(request, app) : app;
}

/**
 * fk dev, for the assistant tools (see src/dev/state.ts): the layouts and the
 * page that render the location, outermost first, each with its params and
 * the data its load returned (or how it failed), as the browser holds them.
 */
function shownRoutes(routes: RouteEntry[]) {
  // as the router sees it: without the deploy base, nor the locale's prefix ("/pt/about" is /about)
  const local = i18n !== undefined ? underLocale(unbase(location.pathname))[1] : unbase(location.pathname);
  const path = local + location.search;
  const segs = segments(local);
  const page = rankedOf(routes).find((e) => e.kind === "page" && matchPattern(patternOf(e), segs, false) !== null);
  const shown = routes.filter((e) => e.kind === "layout" && matchPattern(patternOf(e), segs, true) !== null).sort((a, b) => a.dir.length - b.dir.length);
  if (page !== undefined) shown.push(page);
  return shown.map((e) => {
    const c = cache.get(e.id);
    const fresh = c !== undefined && c.key === dataKey(e, path);
    return {
      route: e.kind === "layout" ? "/" + e.dir.join("/") : keyOf(e),
      kind: e.kind,
      params: matchPattern(patternOf(e), segs, e.kind === "layout") ?? {},
      // (none held: not loaded yet, or the page failed and an error page took its place, its data gone with it)
      ...(!e.load ? {} : !fresh ? { data: "(none held: not loaded yet, or an error page shows instead)" } : c.failed !== undefined ? { failed: c.failed instanceof Response ? `a Response, status ${c.failed.status}` : String(c.failed) } : { data: c.data }),
    };
  });
}

/**
 * In the browser, before hydrating, in an app with error pages (fk's
 * generated client passes it to preloadRoutes): the error page the server
 * rendered, its id (its failure in the page's data, see Fallible).
 */
export function sentFailure(): string | undefined {
  const s = document.getElementById("app")?.lastChild as Element | null | undefined;
  return s?.nodeName === "SCRIPT" && s.getAttribute("type") === "fk/data" ? (JSON.parse(s.textContent!) as { "!"?: RouteFailure })["!"]?.at : undefined;
}

/** In the browser, before hydrating: loads the modules of the page being shown (and its layouts; an error page's, `at`). */
export async function preloadRoutes(routes: RouteEntry[], at?: string, path: string = unbase(location.pathname)): Promise<void> {
  // an error page the server rendered (see sentFailure): its modules
  const err = at !== undefined ? routes.find((e) => e.id === at) : undefined;
  const found = err !== undefined ? { page: err } : findPage(routes, path);
  if (found === null) return;
  try {
    await Promise.all(
      chainOf(routes, found.page).map(async (e) => {
        if (typeof e.mod === "function" && !mods.has(e.id)) mods.set(e.id, await e.mod());
      }),
    );
  } catch (err) {
    // its code gone: the HTML of one build, the files of the next (a deploy
    // spreading, a page kept by the browser). Loaded again, once: the page
    // the server sends now, with its files; a second failure within 10 s is
    // the error it is (no reload after reload)
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOADED) ?? 0);
      if (Date.now() - last > 10_000) sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch {
      throw err;
    }
    if (Date.now() - last <= 10_000) throw err;
    location.reload();
    return new Promise(() => {});
  }
}

/** When the page was last loaded again for its code (see preloadRoutes). */
const RELOADED = "fk:reloaded";

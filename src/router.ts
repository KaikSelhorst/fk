// fk/router: routing on the History API, ready to render on the server.
//
//   <Router>
//     <Route path="/" component={Home} />
//     <Route path="/users" component={Users}>   // a layout: shows the child in props.children
//       <Route path="/" component={UserList} />
//       <Route path="/[id]" component={User} />
//     </Route>
//     <Route path="/[...rest]" component={NotFound} />
//   </Router>
//
// - Parameters are written as route files name them: `[id]`, and a final
//   `[...rest]` for the rest of the path.
// - The most specific route wins, not the first one written: per segment, a
//   static one beats a `[param]`, which beats a `[...rest]`.
// - A route stays mounted while it matches: going from /users/1 to /users/2
//   only updates `params()`; a layout stays while its children change.
// - Clicks on plain `<a href>` links to the same origin navigate without a
//   page load (not with a modifier key, a `target`, `download` or
//   `rel="external"`). The link to the current page gets `aria-current="page"` (see markLink).
// - A lazy route keeps the page it leaves on screen until it has loaded
//   (`navigating()` is true meanwhile); a link to one starts loading its
//   code when the pointer gets over it or it gets the focus, and a route
//   file's data when it is pressed (used by the click, dropped without one).
// - In the browser, the location is the page's: one router per page. On the
//   server, `<Router url>` renders that URL, with a state of its own (requests
//   render at the same time) and without touching `window`.
//
// It is its own entry point: apps that do not import it pay nothing for it.
import { FkElement, Fragment, resolve, useLinks, type AnyComponent } from "./dom";
import { turned } from "./flow";
import { shared } from "./resource";
import { effect, memo, onCleanup, runWithContext, runWithOwner, signal, tell, untrack, readContext, type ContextKey, type Owner, type ReadonlySignal, type Signal } from "./reactive";
import { decodedHash } from "./elements";

declare const process: { env: { NODE_ENV?: string; FK_BROWSER?: string } };

/** The parameters of the current route: `{ id: "42" }` for `/users/[id]`. */
export type Params = Record<string, string>;

// ---------------------------------------------------------------------------
// Typed routes: the routes/ folder's files, by key
// ---------------------------------------------------------------------------

/**
 * The app's route files, filled by the types fk writes from routes/
 * (`.fk/routes.d.ts`, which `fk-env.d.ts` brings in): `routes` maps each
 * file's key, its path in routes/ without the extension (`"/posts/[slug]"`;
 * an index is its folder's, `"/"`), to its kind and its module. Without it,
 * any string is a route and parameters are untyped.
 */
export interface Register {}

/** The route files by key (empty without fk's types). */
export type RouteMap = Register extends { routes: infer R } ? R : {};
/** Whether the app's route files are known (fk wrote their types). */
type Known = keyof RouteMap extends never ? false : true;
/** The key of a file of `kind`: "page", "layout" or "endpoint". */
export type RouteKey<Kind = "page" | "layout" | "endpoint"> = Known extends true
  ? { [K in keyof RouteMap]: RouteMap[K] extends { kind: Kind } ? K : never }[keyof RouteMap] & string
  : string;

type KeySegment<S extends string> = S extends `[...${infer N}]${string}` ? { [K in N]: string } : S extends `[${infer N}]${string}` ? { [K in N]: string } : {};
type KeySplit<P extends string> = P extends `${infer A}/${infer B}` ? KeySegment<A> & KeySplit<B> : KeySegment<P>;
/** The parameters of a pattern or a route file's key: `ParamsOf<"/posts/[slug]/[...rest]">` is `{ slug: string; rest: string }`; any string, `Params`. */
export type ParamsOf<K extends string> = [K] extends [never] ? Params : string extends K ? Params : { [N in keyof KeySplit<K>]: string };

/** A key as the paths it matches: "/posts/[slug]" is `/posts/${string}`. */
export type Pattern<K extends string> = K extends `${infer A}[${string}]${infer B}` ? `${A}${string}${Pattern<B>}` : K;

/**
 * Where a link, `navigate` or `redirect` may go: a page's key (with its
 * parameters), a path one of the pages matches ("/posts/signals",
 * `/posts/${slug}`, with a query or a hash), a relative one ("?tab=2",
 * "#top", "../"), a URL with a scheme or another host ("//cdn.example"), or
 * a string built at runtime. A path
 * no page matches, or a key no page has, is an error.
 */
export type To<T extends string> = string extends T
  ? T
  : T extends `${string}[${string}]${string}`
    ? // a key ("[slug]"): one of the pages', never a path that happens to match
      T extends RouteKey<"page">
      ? T
      : RouteKey<"page">
    : T extends
        | RouteKey<"page">
        | Pattern<RouteKey<"page">>
        | `${Pattern<RouteKey<"page">>}${"?" | "#"}${string}`
        | `${"?" | "#" | "."}${string}`
        | `${string}:${string}`
        | `//${string}`
    ? T
    : RouteKey<"page">;

/** The parameters `T` needs, if it is a page's key with any. */
export type ParamsFor<T extends string> = T extends RouteKey<"page"> ? ({} extends ParamsOf<T> ? { params?: ParamsOf<T> } : { params: ParamsOf<T> }) : { params?: undefined };

/** A parameter's value as a path's segment, encoded; an empty one, `.` and `..` are errors: a URL reads them (the dots encoded too) as another path. */
const segment = (v: string) => {
  if (v === "" || v === "." || v === "..")
    throw new Error(
      process.env.NODE_ENV !== "production"
        ? `fk: a route's parameter has the segment ${JSON.stringify(v)}, which a URL reads as another path (${v === "" ? "/posts/ is /posts" : "/posts/.. is /"}). fk expected a value a path can hold: check it before the link or the call`
        : `fk: ${JSON.stringify(v)} as a route's parameter`,
    );
  return encodeURIComponent(v);
};

/**
 * `[slug]` and `[...rest]` in `to` filled from `params`, each value encoded.
 * A rest keeps its slashes, but the ones it starts with: the key has its own,
 * and `//evil.com` is another site (a request's `/%2Fevil.com` is the rest
 * "/evil.com"). It may be empty, or have empty parts, as the router reads it.
 */
const fill = (to: string, params?: Params) => {
  if (!params) return to;
  // the path only: a query's or a hash's brackets are theirs (`?filter[tag]=js`)
  const end = to.search(/[?#]/);
  const path = end === -1 ? to : to.slice(0, end);
  return path.replace(/\[(\.{3})?([^\]]+)\]/g, (_, rest, k) => (rest ? params[k]!.replace(/^\/+/, "").split("/").map((s) => s && segment(s)).join("/") : segment(params[k]!))) + (end === -1 ? "" : to.slice(end));
};

/** The options of `T`: its `params`, required when it is a page's key with any. */
export type WithParams<T extends string, O = {}> = T extends RouteKey<"page">
  ? {} extends ParamsOf<T>
    ? [options?: O & ParamsFor<T>]
    : [options: O & ParamsFor<T>]
  : [options?: O & { params?: undefined }];

/**
 * A page's path, from its key and parameters: `href("/posts/[slug]", {
 * params: { slug } })` is "/posts/signals". The key and the parameters are
 * checked against the app's routes (fk's types).
 */
export function href<T extends string>(to: To<T>, ...options: WithParams<T>): string {
  const s = readContext(RouterContext) ?? page;
  return withBase(s?.base ?? "", fill(to, (options[0] as { params?: Params } | undefined)?.params));
}

/** Paths of this site that are another document, loaded whole (another locale's pages: see fk/i18n); undefined without. */
let foreign: ((path: string) => boolean) | undefined;
/** fk/i18n's, in the browser: a link to another locale's page loads it (its messages), with or without hreflang. */
export const otherDocuments = (f: (path: string) => boolean) => {
  foreign = f;
};

/** The router's base where it is read (in a component of its tree, or the browser's router): "" without one. */
export const routerBase = (): string => (readContext(RouterContext) ?? page)?.base ?? "";

/** The location the router follows (as the browser's, without the base). */
export interface RouterLocation {
  /** without the router's base: "/users/42" */
  pathname: string;
  /** "?tab=1", or "" */
  search: string;
  /** "#top", or "" (always "" on the server: browsers do not send it) */
  hash: string;
  /** what was passed as `navigate(to, { state })` */
  state: unknown;
}

export interface NavigateOptions {
  /** the key's parameters (`navigate("/posts/[slug]", { params: { slug } })`) */
  params?: Params;
  /** replaces the current history entry instead of adding one */
  replace?: boolean;
  /** kept with the history entry (`url().value.state`) */
  state?: unknown;
  /** scrolls to the top, or to the `#hash` target (default: true) */
  scroll?: boolean;
}

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

/** What a router follows: the page's in the browser, a request's on the server. */
interface RouterState {
  loc: Signal<RouterLocation>;
  /** the full URL of the location (in the browser: kept, so navigating reads no `window.location`) */
  url: URL;
  base: string;
  /** the match on screen, once a Router is created with this state (behind the location while a lazy route loads) */
  match: ReadonlySignal<Match | null> | null;
  /** the match of the location (ahead of the one on screen while a lazy route loads) */
  want: ReadonlySignal<Match | null> | null;
  /** the Router's routes, and whether one of them is lazy (for the preload of links) */
  list: Branch[];
  lazy: boolean;
  /** the pathname's segments, split once per location for the Router and every link (see path) */
  segs: ReadonlySignal<string[]> | null;
  /** on the server: what a `<Navigate>` asks for */
  redirect: ((href: string) => void) | null;
  /** bumped each time a Router makes `match` and `want`: what read them before (a header above the Router) reads them again (#228) */
  made: Signal<number>;
}

const RouterContext: ContextKey<RouterState | null> = { id: /* @__PURE__ */ Symbol("fk.router"), defaultValue: null };

/** The page's state, created on first use in the browser (with the browser's listeners). */
let page: RouterState | undefined;

function browser(): RouterState {
  if (page !== undefined) return page;
  if (process.env.FK_BROWSER !== "1" && typeof window === "undefined") throw new Error("fk/router: on the server, render inside a <Router url>");
  const s: RouterState = (page = fresh(null!, null!, "", null));
  s.loc = signal(read(s), { equals: false });
  // each history entry's scroll, by its key (the Navigation API; without it, the browser's own
  // restoring): back and forward put it back once that entry's page is drawn, which the browser,
  // restoring it at popstate over the page still showing, would cut to that page's height (#133)
  nav = (window as any).navigation;
  if (nav) {
    // kept in the tab across a reload (back to an entry from before it); storage may be off
    try {
      Object.assign(scrolled, JSON.parse(sessionStorage["fk:scroll"]));
    } catch {}
    window.addEventListener("scroll", () => keep(s));
    // and as an entry is left, by whatever leaves it (a link, one to a #hash, the app's location.hash, back): never
    // scrolled, it was noted by none (#753). One not at its place yet, its page still loading: what it had
    nav.addEventListener("navigate", (e) => {
      back = e.navigationType === "traverse";
      if (later === undefined || scrolled[here(s)] === undefined) keep(s);
    });
    window.addEventListener("pagehide", () => {
      // a reload, a page from another site and back: the browser's own again, for the page it loads
      history.scrollRestoration = "auto";
      try {
        sessionStorage["fk:scroll"] = JSON.stringify(scrolled);
      } catch {}
    });
    // back from the back/forward cache (the page kept, not loaded): its entries' scroll fk's again
    window.addEventListener("pageshow", (e) => (e as PageTransitionEvent).persisted && (history.scrollRestoration = "manual"));
  }
  window.addEventListener("popstate", () => {
    // back or forward: the browser puts the page where it was at once, as a page load does, not
    // sliding it from the top as an app's `scroll-behavior: smooth` (for its anchors) would
    const root = document.documentElement.style;
    if (back && !root.scrollBehavior) {
      root.scrollBehavior = "auto";
      setTimeout(() => (root.scrollBehavior = ""), 300);
    }
    // (an anchor's too, a new entry or the one it is at, followed again: the browser scrolls to it, which Firefox has done by now, #791)
    const loc = read(s);
    const y = nav && back ? scrolled[here(s)] : undefined;
    later = y === undefined ? undefined : () => window.scrollTo({ top: y, behavior: "instant" });
    afterSwap = undefined;
    s.loc.value = loc;
    // its page drawn already: now; else once it is (see Router)
    if (s.want?.peek() === s.match?.peek()) drawn();
  });
  // on window: a click reaches it after every handler of the page (fk's
  // delegated ones are on document), which may have prevented it
  window.addEventListener("click", onClick);
  window.addEventListener("pointerover", onHover);
  window.addEventListener("focusin", onHover);
  // each navigation marks the links to the new page (one pass, no effect per link)
  runWithOwner(null, () =>
    effect(() => {
      s.loc.value;
      for (const a of links) markLink(s, a);
    }),
  );
  return s;
}

/** The page's links, kept to mark them on each navigation (see markLink); each leaves with what made it (its owner's cleanup). */
const links = new Set<Element>();

/**
 * Whether `href` goes to the page at `url` (the same path: `aria-current="page"`, not a section).
 * The same path however it is written: `/tags/c++` and href()'s `/tags/c%2B%2B` are one page.
 */
const isCurrent = (href: string | URL | HTMLAnchorElement, url: URL) => {
  // (an href no URL can be, from data: another page, never the render's error)
  const u = typeof href === "string" ? URL.parse(href, url) : href;
  if (u === null || u.origin !== url.origin) return false;
  const a = u.pathname;
  const b = url.pathname;
  if (a === b) return true;
  if (!a.includes("%") && !b.includes("%")) return false;
  const x = segments(a);
  const y = segments(b);
  return x.length === y.length && x.every((s, i) => s === y[i]);
};

/** A link whose href changes on the same page is marked again (made once, for the first such link). */
let watch: MutationObserver | null = null;

/** `aria-current="page"` on a link to the current page, removed from the others. */
function markLink(s: RouterState, a: Element) {
  const h = a.getAttribute("href");
  // the page's own links: the anchor resolved its href already (an SVG <a> has
  // no pathname). Not one cloned from a template and not in the page yet (a
  // branch's, a list's): it belongs to the template's document, which has no
  // URL, and its pathname is "" (#5)
  const own = s === page && a.ownerDocument === document && typeof (a as HTMLAnchorElement).pathname === "string";
  const on = h !== null && isCurrent(own ? (a as HTMLAnchorElement) : h, s.url);
  if (on !== a.hasAttribute("aria-current")) on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
}

// every <a href> fk makes comes here (see $link): in the browser it is kept
// and marked; on the server, the Router's URL says whether it is the page's
useLinks(
  (a, live) => {
    // inside a <Router url> (a request's), its URL; else the page's, kept for its navigations
    const s = readContext(RouterContext) ?? page;
    if (s === undefined || s === page) {
      links.add(a);
      onCleanup(() => links.delete(a));
      // a link whose href is set once needs no watching
      if (live === 1) {
        watch ??= new MutationObserver((records) => {
          for (const r of records) if (page !== undefined && links.has(r.target as Element)) markLink(page, r.target as Element);
        });
        watch.observe(a, { attributeFilter: ["href"] });
      }
    }
    if (s !== undefined && s !== null) markLink(s, a);
  },
  // (the server's: none in the browser's bundle)
  process.env.FK_BROWSER === "1"
    ? undefined
    : (href) => {
        const s = readContext(RouterContext);
        return s !== null && isCurrent(href, s.url);
      },
);

const fresh = (loc: Signal<RouterLocation>, url: URL, base: string, redirect: RouterState["redirect"]): RouterState => ({
  loc,
  url,
  base,
  match: null,
  want: null,
  segs: null,
  redirect,
  list: [],
  lazy: false,
  made: signal(0),
});

/** The state of the Router around, else the page's (a link outside the Router, in the browser). */
const state = () => readContext(RouterContext) ?? browser();

/** The location of `url` (a path, or a full URL), without `base`. */
function at(url: URL, base: string, state: unknown, hash: string): RouterLocation {
  const p = url.pathname;
  return {
    pathname: base !== "" && (p === base || p.startsWith(base + "/")) ? p.slice(base.length) || "/" : p,
    search: url.search,
    hash,
    state,
  };
}

/** The page's location, read from the browser (on popstate, on a Router's creation). */
function read(s: RouterState): RouterLocation {
  s.url = new URL(window.location.href);
  return at(s.url, s.base, history.state, s.url.hash);
}

/** "/app/" and "app" are "/app"; "/" is "". */
function cleanBase(b: string): string {
  const s = b.replace(/\/+$/, "");
  return s === "" || s.startsWith("/") ? s : "/" + s;
}

/** An app path with the base: "/users" is "/app/users"; one that has it already (from href()) stays. */
const withBase = (base: string, to: string) =>
  // (`//host` and `/\\host` are another site's URL, as a browser reads them: no base)
  base !== "" && to.startsWith("/") && to[1] !== "/" && to[1] !== "\\" && to !== base && !to.startsWith(base + "/") ? (to === "/" ? base : base + to) : to;

/**
 * Goes to `to`, a path in the app ("/users/42", "?tab=2", "#top", "../") or
 * a full URL of the same origin, without a page load. Another origin is a
 * plain page load. In the browser only: on the server, render `<Navigate>`.
 */
export function navigate<T extends string>(to: To<T>, ...options: WithParams<T, Omit<NavigateOptions, "params">>): void {
  const s = browser();
  const o: NavigateOptions = options[0] ?? {};
  go(s, new URL(withBase(s.base, fill(to, o.params)), s.url), o);
}

function go(s: RouterState, url: URL, options: NavigateOptions) {
  if (url.origin !== s.url.origin) {
    // another site's page; a `javascript:` or `data:` URL (from a user: a
    // `?next=`) would run as this page's code, and goes nowhere
    if (/^https?:$/.test(url.protocol)) window.location.assign(url.href);
    return;
  }
  // the router puts back each entry's scroll (see browser)
  if (nav) history.scrollRestoration = "manual";
  // the same URL again adds no entry
  const href = url.href;
  const replace = options.replace || href === s.url.href;
  const state = options.state ?? null;
  history[replace ? "replaceState" : "pushState"](state, "", href);
  later = undefined;
  // the new location from the URL already made: reading `window.location` costs more
  s.url = url;
  s.loc.value = at(url, s.base, state, url.hash);
  if (options.scroll !== false) {
    // at once, as a page load scrolls: an app's `scroll-behavior: smooth` (for its anchors) would
    // otherwise slide the new page up from where the old one was, during its transition
    const scroll = () => {
      // (its page not drawn yet: an element of that id is the one's it leaves)
      const target = url.hash !== "" && s.want?.peek() === s.match?.peek() ? document.getElementById(decodedHash(url.hash)) : null;
      if (target !== null) target.scrollIntoView({ behavior: "instant" });
      else {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
        // a page still loading (a lazy route, its data): its target once it shows (see Router)
        if (url.hash !== "") later = () => document.getElementById(decodedHash(url.hash))?.scrollIntoView({ behavior: "instant" });
      }
    };
    // a page shown in a view transition: scrolled with it, once the old one is captured
    swapping ? (afterSwap = scroll) : scroll();
  }
}

/**
 * With view transitions (see viewTransitions), how the match `m` goes on
 * screen in place of `shown`: true when it takes it (`done` shows it, in
 * the transition), false to let the router show it as without. Undefined without.
 */
let swap: ((m: Match | null, shown: Match | null | undefined, arrived: Signal<Match | null>, to: string, done: () => void, want: ReadonlySignal<Match | null>) => boolean) | undefined;
/** The scroll of a navigation whose page was not drawn yet (its `#hash` target, back's place): once it shows. */
let later: (() => void) | undefined;
const drawn = () => {
  later?.();
  later = undefined;
};
/**
 * The Navigation API, where the browser has it; each entry's scroll by its key. And by its address:
 * at some that it comes back to Firefox has no entry any more, `null`, with the key it had (#709).
 */
let nav: { currentEntry: { key: string } | null; addEventListener(type: "navigate", f: (e: { navigationType: string }) => void): void } | undefined;
/** Whether the last navigation goes back or forward (without the Navigation API, any popstate is taken for one). */
let back = true;
const scrolled: Record<string, number> = {};
const here = (s: RouterState) => nav!.currentEntry?.key ?? s.url.href;
const keep = (s: RouterState) => (scrolled[here(s)] = scrolled[s.url.href] = scrollY);

/** A page waits for its view transition: a navigation's scroll goes with it (see go). */
let swapping: boolean | undefined;
let afterSwap: (() => void) | undefined;

/** What adds a transition's types (see layoutTypes), from the page it leaves and the one it shows. */
type TransitionTypes = (t: { types?: Set<string> }, from: Match | null, to: Match | null) => void;

/**
 * The layout right around a match's page: its nearest route with a
 * component, before the last (one without only groups paths). The routes
 * are a tree, so two pages with the same one have the same layouts.
 * Undefined for a page not found, or none.
 */
const layout = (m: Match | null) => m?.branch.routes.slice(0, -1).findLast((r) => r.component);

/**
 * The type `layout` for a transition whose page has other layouts around
 * it than the one it leaves (a docs page and the home page), for the CSS's
 * `:active-view-transition-type(layout)`. fk/routes passes it to
 * viewTransitions for an app whose CSS reads the type: only those carry it.
 */
export const layoutTypes: TransitionTypes = (t, from, to) => {
  if (layout(from) !== layout(to)) t.types?.add("layout");
};

/**
 * Each navigation's new page shown in a view transition
 * (`document.startViewTransition`), its code and data loaded first: the
 * old page is captured, then the new one shows and the page scrolls;
 * `types` adds the transition's types (see layoutTypes).
 * fk/routes calls it for an app whose CSS has `@view-transition {
 * navigation: auto; }`, the platform's rule for a page load's transitions,
 * followed by the router's navigations too; only those apps carry this
 * code. Where the browser has no view transitions, a page shows at once.
 * `on`: false turns them off (fk's tests).
 */
export function viewTransitions(on = true, types?: TransitionTypes): void {
  swap = !on ? undefined : (m, shown, arrived, to, done, want) => {
    // the first page, a page that came (read: the router shows it then), the same
    // page (a query changed): as without
    if (shown === undefined || m === arrived.value || sameMatch(m, shown)) return (swapping = false);
    swapping = true;
    // loaded or failed (it then shows its error), if the location is still there
    load(m!, to).then(() => {
      if (want.peek() !== m) return;
      const show = () => {
        done();
        swapping = false;
        afterSwap?.();
        afterSwap = undefined;
      };
      // (started first: without types, `types?.(…)` would not evaluate its arguments)
      const t = document.startViewTransition?.(show);
      if (t) types?.(t, shown, m);
      else show();
    });
    return true;
  };
}

/** Where the link around `t` goes, if the router handles it: a link to this app, in this tab. */
function linkTo(s: RouterState, e: Event): URL | null {
  // the link the event went through: in an open shadow root too (its target, at the window, is the host)
  let a: Element | undefined;
  for (const n of e.composedPath()) if (isLink(n)) {
    a = n;
    break;
  }
  if (a === undefined) return null;
  const href = a.getAttribute("href");
  if (href === null || a.hasAttribute("download") || (a.getAttribute("target") ?? "_self") !== "_self") return null;
  if (/(^|\s)external(\s|$)/.test(a.getAttribute("rel") ?? "")) return null;
  // (an href no URL can be: left to the browser, as another site's)
  const url = URL.parse(href, s.url);
  if (url === null) return null;
  // another site's, or another document of this one (another locale's page: its own messages)
  if (url.origin !== s.url.origin || foreign?.(url.pathname)) return null;
  // outside the base: another app on this origin
  const base = s.base;
  return base === "" || url.pathname === base || url.pathname.startsWith(base + "/") ? url : null;
}

/** An `<a>`, HTML's or SVG's (whose nodeName is "a", in lowercase). */
const isLink = (n: EventTarget): n is Element => (n as Element).localName === "a";

/** A click on a link to this app: navigate instead of loading the page. */
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const s = page!;
  const url = linkTo(s, e);
  if (url === null) return;
  // only the hash changes: the browser scrolls (and the router hears popstate). Not with that page still loading (the
  // link clicked twice): the target is not on screen yet
  if (url.pathname === s.url.pathname && url.search === s.url.search && url.hash !== "" && s.want?.peek() === s.match?.peek()) return;
  e.preventDefault();
  // the route it goes to starts loading before the history entry is written
  const r = routeOf(e);
  if (r !== null) load(r[0], r[1]);
  go(s, url, {});
}

/** The route a link (the event's target, or inside it) goes to, if the router loads it: the match and its path. */
function routeOf(e: Event): [Match, string] | null {
  const s = page!;
  if (!s.lazy) return null;
  const url = linkTo(s, e);
  const m = url === null ? null : find(s.list, segments(at(url, s.base, null, "").pathname));
  return m === null ? null : [m, url!.pathname + url!.search];
}

/** The pointer over a link (or the focus on it): the code of the routes it goes to starts loading, not their data. */
function onHover(e: Event) {
  const r = routeOf(e);
  if (r !== null) load(r[0], r[1], false);
}

/**
 * The components of the route a link goes to, and its path: for fk/routes,
 * which asks for a route file's data when a link is pressed (not imported,
 * not in the bundle).
 */
export function linkRoute(e: Event): [(MaybeLazy | undefined)[], string] | null {
  const r = routeOf(e);
  return r === null ? null : [r[0].branch.routes.map((x) => x.component as MaybeLazy | undefined), r[1]];
}

/** The components of the routes on screen (hidden by a layout or not), as a signal: for fk/routes, which keeps their data (not imported, not in the bundle). */
export function matched(): ReadonlySignal<unknown[]> {
  const s = state();
  return memo(() => (s.made.value, s.match?.value?.branch.routes.map((r) => r.component) ?? []));
}

/** The page whose data failed, whether the router shows it yet or not (see failedAhead). */
let ahead: Match | null | undefined;
/**
 * For fk/routes: a route on screen failed to load the location's data, which
 * can come before the router shows that page (its parameters changed). The
 * fallback is that page's already: it stays as the router gets there.
 */
export const failedAhead = () => {
  ahead = page!.want!.peek();
};

/** The pathname's segments, decoded: one memo per state, made on first use (outside any owner: it lives as long as the state). */
const path = (s: RouterState) => (s.segs ??= runWithOwner(null, () => memo(() => segments(s.loc.value.pathname))));

/** The current location (without the base), as a signal. */
export function url(): ReadonlySignal<RouterLocation> {
  return state().loc;
}

/**
 * The query string's values, as a signal: `{ tab: "2" }` for `?tab=2` (the
 * first value of a repeated key). `search<"tab" | "q">()` types the keys.
 */
export function search<K extends string = string>(): ReadonlySignal<Partial<Record<K, string>>> {
  const s = state();
  return memo(() => {
    const out: Params = {};
    for (const [k, v] of new URLSearchParams(s.loc.value.search)) if (!Object.hasOwn(out, k)) out[k] = v;
    return out;
  }, { equals: sameParams }) as ReadonlySignal<Partial<Record<K, string>>>;
}

/**
 * Changes some values of the query string and keeps the others: `null`,
 * `undefined` or `false` removes a key. It does not scroll unless asked
 * (`scroll: true`). In the browser only.
 */
export function setSearch(values: Record<string, string | number | boolean | null | undefined>, options: NavigateOptions = {}): void {
  const s = browser();
  const url = new URL(s.url);
  const q = url.searchParams;
  for (const k in values) {
    const v = values[k];
    if (v == null || v === false) q.delete(k);
    else q.set(k, String(v));
  }
  url.hash = "";
  go(s, url, { scroll: false, ...options });
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

// the weights that rank routes (see specific): a pattern that ends where the
// path ends is more specific than a splat there
// (integers: a double among them would make every comparison a double's)
export const STATIC = 6;
// an extension after a parameter makes it more specific than one without
// (`[slug].json` before `[slug]`); a rest with one, than a plain parameter
// (`/docs/a.md` is `[...path].md`'s beside `[slug]`)
const PARAM_EXT = 5;
export const SPLAT_EXT = 4;
const PARAM = 3;
const END = 2;
export const SPLAT = 1;

/** A path pattern's segments: a static name, `[param]` or a final `[...rest]`, either with an extension after it (`[slug].json`). */
export interface Segment {
  kind: number;
  /** the name to match (static) or the parameter's name */
  name: string;
  /** what the path's (last) segment ends with after the parameter: ".md" of `[...path].md`, "" without */
  ext: string;
}

/** A pattern's segments ("/posts/[slug]"): one parser for fk/router and fk/routes (the server's pages and endpoints). */
export function parse(path: string): Segment[] {
  const out: Segment[] = [];
  for (const s of path.split("/")) {
    if (s === "") continue;
    const end = s.indexOf("]");
    const rest = s.startsWith("[...");
    const ext = s.slice(end + 1);
    out.push(s[0] === "[" ? { kind: ext === "" ? (rest ? SPLAT : PARAM) : rest ? SPLAT_EXT : PARAM_EXT, name: s.slice(rest ? 4 : 1, end), ext } : { kind: STATIC, name: s, ext: "" });
    if (rest) break;
  }
  return out;
}

/** The pathname's segments, decoded ("a%20b" is "a b"). */
export function segments(pathname: string): string[] {
  const out: string[] = [];
  for (const s of pathname.split("/")) {
    if (s === "") continue;
    try {
      out.push(decodeURIComponent(s));
    } catch {
      out.push(s); // malformed: as written
    }
  }
  return out;
}

/** Matches `pattern` against `path`: the parameters, or null. `prefix`: `path` may go on. */
export function matchPattern(pattern: Segment[], path: string[], prefix: boolean): Params | null {
  const params: Params = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i]!;
    if (p.kind === SPLAT) {
      params[p.name] = path.slice(i).join("/");
      return params;
    }
    const s = path[i];
    if (s === undefined) return null;
    if (p.kind === PARAM) params[p.name] = s;
    else if (p.kind === STATIC) {
      if (p.name !== s) return null;
    } else {
      // with an extension: a (last) segment that ends with it, something before it
      const rest = p.kind === SPLAT_EXT;
      const v = rest ? path.slice(i).join("/") : s;
      const n = v.length - p.ext.length;
      if (n <= 0 || v[n - 1] === "/" || !v.endsWith(p.ext)) return null;
      params[p.name] = v.slice(0, n);
      if (rest) return params;
    }
  }
  return prefix || path.length === pattern.length ? params : null;
}

/** A route as written: `<Route path component>`, with its nested routes. */
interface RouteDef {
  path: string;
  component: AnyComponent | undefined;
  children: RouteDef[];
}

/** A way to match: the routes from the outermost to the one that matches, and their joined pattern. */
interface Branch {
  routes: RouteDef[];
  pattern: Segment[];
}

interface Match {
  branch: Branch;
  params: Params;
}

/** The `<Route>`s in `children` (arrays and fragments flattened). */
function collect(c: unknown, out: RouteDef[]): RouteDef[] {
  if (Array.isArray(c)) for (const x of c) collect(x, out);
  else if (c instanceof FkElement && c.type === Route) {
    const p = c.props as Parameters<typeof Route>[0];
    out.push({ path: p.path ?? "/", component: p.component, children: collect(p.children, []) });
  } else if (c instanceof FkElement && c.type === Fragment) collect(c.props.children, out);
  return out;
}

/** Every branch of the tree: a route with nested routes matches only through one of them. */
function branches(routes: RouteDef[], parents: RouteDef[], pattern: Segment[], out: Branch[]): Branch[] {
  for (const r of routes) {
    const chain = [...parents, r];
    const p = [...pattern, ...parse(r.path)];
    if (r.children.length > 0) branches(r.children, chain, p, out);
    else out.push({ routes: chain, pattern: p });
  }
  return out;
}

/** For a sort, more specific first: per segment, static, then `[param]`, then `[...rest]`; the order written on a tie. */
export function specific(a: Segment[], b: Segment[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const ka = a[i]?.kind ?? END;
    const kb = b[i]?.kind ?? END;
    // a rest with an extension before a parameter only where the parameter is the last segment
    // (`/docs/a.md`: `[...path].md`, not `[slug]`); one followed by more is more specific
    // (`/bob/readme.md`: `[user]/readme.md`, not `[...path].md`)
    if (ka === SPLAT_EXT && kb === PARAM && i + 1 < b.length) return 1;
    if (kb === SPLAT_EXT && ka === PARAM && i + 1 < a.length) return -1;
    const d = kb - ka;
    if (d !== 0) return d;
  }
  return 0;
}

/** The match of `segs` among the ranked branches. */
function find(list: Branch[], segs: string[]): Match | null {
  for (const branch of list) {
    const params = matchPattern(branch.pattern, segs, false);
    if (params !== null) return { branch, params };
  }
  return null;
}

/**
 * A route component that loads before it shows: a lazy one (`preload`), or
 * one whose readiness depends on the URL it goes to (`ready`: a file
 * route's data, see fk/routes). `path` is that URL's path and query.
 */
export type MaybeLazy = AnyComponent & {
  preload?: (path: string, data?: boolean) => Promise<unknown>;
  /** `take`: false, only asked (a link pointed at): data asked for ahead is not taken for the page */
  ready?: (path: string, take?: boolean) => boolean;
  /** a link to it pressed: its data asked for ahead of the click (a route file's: see fk/routes) */
  press?: (path: string) => void;
};

/** The lazy components that have loaded (through the router: it cannot see the others). */
const loaded = new WeakSet<object>();

/** The components of a match still to load for `path`. */
const toLoad = (m: Match, path: string, data?: boolean) =>
  m.branch.routes
    .map((r) => r.component as MaybeLazy | undefined)
    .filter((c): c is MaybeLazy => typeof c?.preload === "function" && !(c.ready !== undefined ? c.ready(path, data) : loaded.has(c)));

/**
 * Loads the components of a match for `path` (a lazy one's load starts
 * once: see lazy); `data`: false, their code alone. Never rejects: a
 * route that failed to load shows, and its error is its error page's. Done
 * once every one settles: a layout still loading would render without its data.
 */
const load = (m: Match, path: string, data?: boolean) =>
  Promise.allSettled(toLoad(m, path, data).map((c) => c.preload!(path, data).then(() => c.ready === undefined && loaded.add(c))));

const sameParams = (a: Params, b: Params) => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
};

const noParams: Params = {};

const sameMatch = (a: Match | null, b: Match | null) => a === b || (a !== null && b !== null && a.branch === b.branch && sameParams(a.params, b.params));

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

/**
 * Renders the route that matches the location. Its `<Route>` children are
 * read once, when it is created. `base`: the path the app is served under
 * ("/app"), left out of every route and added by `href()` and `navigate()`.
 * On the server, `url` is the request's (a path or a full URL), and
 * `onRedirect` gets where a `<Navigate>` rendered in it sends the request
 * (with the base).
 */
export function Router(props: { base?: string; url?: string; onRedirect?: (href: string) => void; children?: any }) {
  const base = cleanBase(props.base ?? "");
  let s: RouterState;
  // while an ErrorBoundary around the routes shows its fallback, the query it shows it at (see shared.page)
  let failedAt: string | undefined;
  if (props.url !== undefined) {
    const url = new URL(props.url, "http://localhost");
    s = fresh(signal(at(url, base, null, "")), url, base, props.onRedirect ?? (() => {}));
    // the query the page was rendered with, for the browser to hydrate with (see below)
    if (url.search !== "" && shared.data !== null) shared.data["?"] = url.search;
  } else {
    s = browser();
    s.base = base;
    shared.page = () => {
      failedAt = s.loc.peek().search;
      onCleanup(() => (failedAt = undefined));
      const m = s.match!.value;
      return ahead === s.want!.peek() ? ahead : m;
    };
    const real = (s.loc.value = read(s));
    // hydrating: the location the HTML was rendered at first (no hash; no query for
    // a page the build wrote once), then the browser's, so what reads search() or
    // url() shows it instead of keeping the server's text
    const sent = shared.data === null ? undefined : ((shared.data["?"] as string | undefined) ?? "");
    if (sent !== undefined && (sent !== real.search || real.hash !== "")) {
      const shown = (s.loc.value = { ...real, search: sent, hash: "" });
      // (unless the page navigated while it rendered: its location then is the one, as history's)
      queueMicrotask(() => {
        if (s.loc.peek() !== shown) return;
        // (the same page: a fallback it shows stays)
        if (failedAt !== undefined) failedAt = real.search;
        s.loc.value = real;
      });
    }
  }
  const list = (s.list = branches(collect(props.children, []), [], [], []).sort((a, b) => specific(a.pattern, b.pattern)));
  s.lazy = list.some((b) => b.routes.some((r) => typeof (r.component as MaybeLazy | undefined)?.preload === "function"));
  // the match of the location, and the one on screen: a lazy route that has
  // not loaded waits off screen, behind the page it leaves
  // while a fallback shows, another query is another page too, waited for as a route is: the page that failed is
  // not there to ask for its data
  const want = (s.want = memo(() => find(list, path(s).value), {
    equals: (a, b) => {
      const at = failedAt;
      // (kept for another route too: the next query is compared with the last one asked for)
      if (at !== undefined) failedAt = s.loc.peek().search;
      return sameMatch(a, b) && at === failedAt;
    },
  }));
  const arrived = signal(null as Match | null, { equals: false });
  let shown: Match | null | undefined;
  // (no equality of its own: what `want` takes for another page is one, see shared.page)
  const match = (s.match = memo<Match | null>(
    () => {
      const m = want.value;
      const to = s.url.pathname + s.url.search;
      // loaded or failed (the route then throws its error), it shows if the location is still there
      const done = () => {
        if (want.peek() !== m) return;
        arrived.value = m;
        // the navigation's scroll, now that its page is there (and it is still the location)
        drawn();
      };
      if (swap?.(m, shown, arrived, to, done, want)) return shown!;
      // the first page shows at once (a Suspense around shows its fallback)
      if (!s.lazy || shown === undefined || m === null || m === arrived.value || toLoad(m, to).length === 0) return (shown = m);
      load(m, to).then(done);
      return shown;
    },
  ));
  // what read the match before it was there (a header above the Router) reads this one now
  s.made.value++;
  // the routes render inside the state's context: their hooks find it
  return runWithContext(RouterContext, s, () => resolve(level(match, 0, [])));
}

/**
 * What shows at depth `i`: the route there, kept while it is the same
 * route, with the next depth as its `children`. `shown`: the route last shown
 * at each depth (a layout makes its next one again as its region runs);
 * `other`: this one goes in the place of another's.
 */
function level(match: ReadonlySignal<Match | null>, i: number, shown: (RouteDef | undefined)[], other = false): Level {
  const route = memo(() => match.value?.branch.routes[i]);
  const show: Level = () => {
    const r = route.value;
    // (the same route shown again, by a branch around it, is no other page)
    const turn = other || (shown.length > i && shown[i] !== r);
    if (shown[i] !== r) shown.length = i;
    shown[i] = r;
    // (the boundaries around: another page here takes their fallback away)
    tell(shared);
    // (none: an empty list, which no branch of the app gives too)
    if (r === undefined) return turn ? (turned.to = []) : null;
    if (r.component === undefined) return level(match, i + 1, shown, turn);
    let next: Level | undefined;
    const c = r.component;
    // made again when what first showed it is gone (an ErrorBoundary reset
    // around a layout's children: its memo went with it)
    const page = untrack(() => new FkElement(c, { get children() { return next !== undefined && !next.gone() ? next : (next = level(match, i + 1, shown)); } }));
    return turn ? (turned.to = page) : page;
  };
  show.gone = () => (route as unknown as Owner).disposed;
  return show;
}
type Level = (() => unknown) & { gone: () => boolean };

/**
 * A route of a `<Router>`: `component` shows when `path` matches. Paths take
 * `[name]` parameters and a final `[...name]` for the rest. Nested
 * routes add to their parent's path; the parent's component shows the
 * matching child as its `children` (a route without a component only groups
 * its children under its path). It renders nothing by itself: the Router
 * reads its props.
 */
export function Route(_props: { path?: string; component?: AnyComponent; children?: any }): null {
  return null;
}

/**
 * Goes to `href` (a path, or a page's key with its `params`) when it renders,
 * replacing the entry (a redirect: `{user.value ? <Account /> : <Navigate
 * href="/login" />}`). On the server, the Router's `onRedirect` gets it
 * (with file routing: a 302 instead of the page).
 */
export function Navigate<T extends string>(props: LinkTarget<T> & { replace?: boolean; state?: unknown }): null;
export function Navigate(props: { href: string; params?: Params; replace?: boolean; state?: unknown }): null {
  const s = state();
  const href = fill(props.href, props.params);
  const replace = props.replace ?? true;
  if (s.redirect !== null) s.redirect(withBase(s.base, href));
  else queueMicrotask(() => navigate(href, { replace, state: props.state }));
  return null;
}

/**
 * The current route's parameters (with its parents'), as a signal.
 * `params<"/posts/[slug]">()` types them from the route's pattern (with
 * file routing, its file's key, checked against the app's routes).
 */
export function params<P extends string = string>(): ReadonlySignal<ParamsAt<P>> {
  const s = state();
  return memo(() => (s.made.value, s.match?.value?.params ?? noParams), { equals: sameParams }) as ReadonlySignal<ParamsAt<P>>;
}

/** The parameters of a pattern ("/posts/[slug]"); with fk's types, one that is no route file's key: never. */
type ParamsAt<P extends string> = P extends `${string}[${string}]${string}` ? (P extends RouteKey<"page" | "layout"> ? ParamsOf<P> : never) : ParamsOf<P>;

/** Whether a navigation waits for a lazy route to load (the page it leaves is still on screen), as a signal. */
export function navigating(): ReadonlySignal<boolean> {
  const s = state();
  return memo(() => (s.made.value, s.want !== null && s.want.value !== s.match!.value));
}

/**
 * Whether the location matches `path` (a pattern, like a route's), as a
 * signal of its parameters, or null. `end: false` also matches what is
 * below it: "/users" then matches "/users/42".
 */
export function match<P extends string>(pattern: P | (() => P), end = true): ReadonlySignal<ParamsOf<P> | null> {
  const segs = path(state());
  // parsed once (again only when a live pattern changes)
  const p = typeof pattern === "function" ? memo(() => parse(pattern())) : { value: parse(pattern) };
  return memo(() => matchPattern(p.value, segs.value, !end), {
    equals: (a, b) => a === b || (a !== null && b !== null && sameParams(a, b)),
  }) as ReadonlySignal<ParamsOf<P> | null>;
}

/** Where a `<Navigate>` goes: `href`, a path or a page's key (checked, see To), with the key's `params`. */
type LinkTarget<T extends string> = { href: To<T> } & ParamsFor<T>;

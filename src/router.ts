// fk/router: routing on the History API, ready to render on the server.
//
//   <Router>
//     <Route path="/" component={Home} />
//     <Route path="/users" component={Users}>   // a layout: shows the child in props.children
//       <Route path="/" component={UserList} />
//       <Route path="/:id" component={User} />
//     </Route>
//     <Route path="*" component={NotFound} />
//   </Router>
//
// - The most specific route wins, not the first one written: per segment, a
//   static one beats a `:param`, which beats a `*splat`.
// - A route stays mounted while it matches: going from /users/1 to /users/2
//   only updates `useParams()`; a layout stays while its children change.
// - Clicks on plain `<a href>` links to the same origin navigate without a
//   page load (not with a modifier key, a `target`, `download` or
//   `rel="external"`). `<A>` adds the base and marks the active link.
// - In the browser, the location is the page's: one router per page. On the
//   server, `<Router url>` renders that URL, with a state of its own (requests
//   render at the same time) and without touching `window`.
//
// It is its own entry point: apps that do not import it pay nothing for it.
import { $attr, $child, FkElement, Fragment, resolve, type Component } from "./dom";
import { memo, runWithContext, runWithOwner, signal, untrack, useContext, type Context, type ReadonlySignal, type Signal } from "./reactive";

/** The parameters of the current route: `{ id: "42" }` for `/users/:id`. */
export type Params = Record<string, string>;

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
  /** replaces the current history entry instead of adding one */
  replace?: boolean;
  /** kept with the history entry (`useLocation().value.state`) */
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
  /** the current match, once a Router is created with this state */
  match: ReadonlySignal<Match | null> | null;
  /** the pathname's segments, split once per location for the Router and every link (see path) */
  segs: ReadonlySignal<string[]> | null;
  /** on the server: what a `<Navigate>` asks for */
  redirect: ((href: string) => void) | null;
}

const RouterContext: Context<RouterState | null> = { id: /* @__PURE__ */ Symbol("fk.router"), defaultValue: null };

/** The page's state, created on first use in the browser (with the browser's listeners). */
let page: RouterState | undefined;

function browser(): RouterState {
  if (page !== undefined) return page;
  if (typeof window === "undefined") throw new Error("fk/router: on the server, render inside a <Router url>");
  const s: RouterState = (page = { loc: null!, url: null!, base: "", match: null, segs: null, redirect: null });
  s.loc = signal(read(s), { equals: false });
  window.addEventListener("popstate", () => (s.loc.value = read(s)));
  // on window: a click reaches it after every handler of the page (fk's
  // delegated ones are on document), which may have prevented it
  window.addEventListener("click", onClick);
  return s;
}

/** The state of the Router around, else the page's (a link outside the Router, in the browser). */
const state = () => useContext(RouterContext) ?? browser();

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

/** An app path with the base: "/users" is "/app/users". */
const withBase = (base: string, to: string) => (base !== "" && to.startsWith("/") ? (to === "/" ? base : base + to) : to);

/**
 * Goes to `to`, a path in the app ("/users/42", "?tab=2", "#top", "../") or
 * a full URL of the same origin, without a page load. Another origin is a
 * plain page load. In the browser only: on the server, render `<Navigate>`.
 */
export function navigate(to: string, options: NavigateOptions = {}): void {
  const s = browser();
  go(s, new URL(withBase(s.base, to), s.url), options);
}

function go(s: RouterState, url: URL, options: NavigateOptions) {
  if (url.origin !== s.url.origin) {
    window.location.assign(url.href);
    return;
  }
  // the same URL again adds no entry
  const href = url.href;
  const replace = options.replace || href === s.url.href;
  const state = options.state ?? null;
  history[replace ? "replaceState" : "pushState"](state, "", href);
  // the new location from the URL already made: reading `window.location` costs more
  s.url = url;
  s.loc.value = at(url, s.base, state, url.hash);
  if (options.scroll !== false) {
    const target = url.hash !== "" ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null;
    if (target !== null) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }
}

/** A click on a link to this app: navigate instead of loading the page. */
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  let a = e.target as Element | null;
  while (a !== null && a.nodeName !== "A") a = a.parentNode as Element | null;
  if (a === null) return;
  const href = a.getAttribute("href");
  if (href === null || a.hasAttribute("download") || (a.getAttribute("target") ?? "_self") !== "_self") return;
  if (/(^|\s)external(\s|$)/.test(a.getAttribute("rel") ?? "")) return;
  const s = page!;
  const url = new URL(href, s.url);
  if (url.origin !== s.url.origin) return;
  // outside the base: another app on this origin
  const base = s.base;
  if (base !== "" && url.pathname !== base && !url.pathname.startsWith(base + "/")) return;
  // only the hash changes: the browser scrolls (and the router hears popstate)
  if (url.pathname === s.url.pathname && url.search === s.url.search && url.hash !== "") return;
  e.preventDefault();
  go(s, url, {});
}

/** The pathname's segments, decoded: one memo per state, made on first use (outside any owner: it lives as long as the state). */
const path = (s: RouterState) => (s.segs ??= runWithOwner(null, () => memo(() => segments(s.loc.value.pathname))));

/** The current location (without the base), as a signal. */
export function useLocation(): ReadonlySignal<RouterLocation> {
  return state().loc;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

// the weights that rank routes (see rank): a pattern that ends where the
// path ends is more specific than a splat there
const STATIC = 4;
const PARAM = 3;
const END = 2;
const SPLAT = 1;

/** A path pattern's segments: a static name, `:param` or a final `*splat`. */
interface Segment {
  kind: number;
  /** the name to match (static) or the parameter's name */
  name: string;
}

function parse(path: string): Segment[] {
  const out: Segment[] = [];
  for (const s of path.split("/")) {
    if (s === "") continue;
    if (s[0] === ":") out.push({ kind: PARAM, name: s.slice(1) });
    else if (s[0] === "*") {
      out.push({ kind: SPLAT, name: s.slice(1) || "*" });
      break;
    } else out.push({ kind: STATIC, name: s });
  }
  return out;
}

/** The pathname's segments, decoded ("a%20b" is "a b"). */
function segments(pathname: string): string[] {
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
function matchPattern(pattern: Segment[], path: string[], prefix: boolean): Params | null {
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
    else if (p.name !== s) return null;
  }
  return prefix || path.length === pattern.length ? params : null;
}

/** A route as written: `<Route path component>`, with its nested routes. */
interface RouteDef {
  path: string;
  component: Component<any> | undefined;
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
    const p = c.props;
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

/** More specific first: per segment, static, then `:param`, then `*splat`; the order written on a tie. */
function rank(a: Branch, b: Branch): number {
  const n = Math.max(a.pattern.length, b.pattern.length);
  for (let i = 0; i < n; i++) {
    const d = (b.pattern[i]?.kind ?? END) - (a.pattern[i]?.kind ?? END);
    if (d !== 0) return d;
  }
  return 0;
}

const sameParams = (a: Params, b: Params) => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
};

const noParams: Params = {};

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

/**
 * Renders the route that matches the location. Its `<Route>` children are
 * read once, when it is created. `base`: the path the app is served under
 * ("/app"), left out of every route and added to `<A>` and `navigate()`.
 * On the server, `url` is the request's (a path or a full URL), and
 * `onRedirect` gets where a `<Navigate>` rendered in it sends the request
 * (with the base).
 */
export function Router(props: { base?: string; url?: string; onRedirect?: (href: string) => void; children?: any }) {
  const base = cleanBase(props.base ?? "");
  let s: RouterState;
  if (props.url !== undefined) {
    const url = new URL(props.url, "http://localhost");
    s = { loc: signal(at(url, base, null, "")), url, base, match: null, segs: null, redirect: props.onRedirect ?? (() => {}) };
  } else {
    s = browser();
    s.base = base;
    s.loc.value = read(s);
  }
  const list = branches(collect(props.children, []), [], [], []).sort(rank);
  const match = (s.match = memo<Match | null>(
    () => {
      const segs = path(s).value;
      for (const branch of list) {
        const params = matchPattern(branch.pattern, segs, false);
        if (params !== null) return { branch, params };
      }
      return null;
    },
    { equals: (a, b) => a === b || (a !== null && b !== null && a.branch === b.branch && sameParams(a.params, b.params)) },
  ));
  // the routes render inside the state's context: their hooks find it
  return runWithContext(RouterContext, s, () => resolve(level(match, 0)));
}

/**
 * What shows at depth `i`: the route there, kept while it is the same
 * route, with the next depth as its `children`.
 */
function level(match: ReadonlySignal<Match | null>, i: number): () => unknown {
  const route = memo(() => match.value?.branch.routes[i]);
  return () => {
    const r = route.value;
    if (r === undefined) return null;
    if (r.component === undefined) return level(match, i + 1);
    let next: (() => unknown) | undefined;
    const c = r.component;
    return untrack(() => new FkElement(c, { get children() { return (next ??= level(match, i + 1)); } }));
  };
}

/**
 * A route of a `<Router>`: `component` shows when `path` matches. Paths take
 * `:name` parameters and a final `*name` (or `*`) for the rest. Nested
 * routes add to their parent's path; the parent's component shows the
 * matching child as its `children` (a route without a component only groups
 * its children under its path). It renders nothing by itself: the Router
 * reads its props.
 */
export function Route(_props: { path?: string; component?: Component<any>; children?: any }): null {
  return null;
}

/**
 * Goes to `href` when it renders, replacing the entry (a redirect:
 * `<Show when={user.value} fallback={<Navigate href="/login" />}>`). On the
 * server, the Router's `onRedirect` gets it.
 */
export function Navigate(props: { href: string; replace?: boolean; state?: unknown }): null {
  const s = state();
  const { href, replace = true } = props;
  if (s.redirect !== null) s.redirect(withBase(s.base, href));
  else queueMicrotask(() => navigate(href, { replace, state: props.state }));
  return null;
}

/** The current route's parameters (with its parents'), as a signal. */
export function useParams(): ReadonlySignal<Params> {
  const s = state();
  return memo(() => s.match?.value?.params ?? noParams, { equals: sameParams });
}

/**
 * Whether the location matches `path` (a pattern, like a route's), as a
 * signal of its parameters, or null. `end: false` also matches what is
 * below it: "/users" then matches "/users/42".
 */
export function useMatch(pattern: string | (() => string), end = true): ReadonlySignal<Params | null> {
  const segs = path(state());
  // parsed once (again only when a live pattern changes)
  const p = typeof pattern === "function" ? memo(() => parse(pattern())) : { value: parse(pattern) };
  return memo(() => matchPattern(p.value, segs.value, !end), {
    equals: (a, b) => a === b || (a !== null && b !== null && sameParams(a, b)),
  });
}

/**
 * A link in the app: an `<a>` with the router's base added to `href`, and
 * `activeClass` (default "active") and `aria-current="page"` while the
 * location matches it (or is below it, unless `end`). Other props are set
 * as attributes (live when they read a signal), and `on…` functions as
 * event listeners.
 */
export function A(props: { href: string; activeClass?: string; end?: boolean; class?: string; children?: any; [key: string]: any }): Element {
  const a = document.createElement("a");
  const s = state();
  const active = useMatch(() => props.href.split(/[?#]/)[0]!, props.end ?? false);
  // read with the location (a Router created after this link sets the base,
  // then the location), in a memo: the attribute is written only when it changes
  const href = memo(() => (s.loc.value, withBase(s.base, props.href)));
  $attr(a, "href", href);
  $attr(a, "class", () => {
    const c = props.class ?? "";
    return (active.value !== null ? (c !== "" ? c + " " : "") + (props.activeClass ?? "active") : c) || null;
  });
  $attr(a, "aria-current", () => (active.value !== null ? "page" : null));
  // the other props: attributes (live when they are getters) and `on…` handlers
  // (not the whole JSX prop logic: it would weigh more than the router)
  for (const k of Object.keys(props)) {
    if (k === "href" || k === "activeClass" || k === "end" || k === "class" || k === "children") continue;
    const d = Object.getOwnPropertyDescriptor(props, k)!;
    if (d.get === undefined && typeof d.value === "function" && k.startsWith("on")) a.addEventListener(k.slice(2).toLowerCase(), d.value);
    else $attr(a, k, d.get !== undefined ? () => props[k] : d.value);
  }
  // live children (a getter) stay live
  const d = Object.getOwnPropertyDescriptor(props, "children");
  $child(a, d?.get !== undefined ? () => props.children : props.children, false);
  return a;
}

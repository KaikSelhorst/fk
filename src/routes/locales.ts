// Locales: the language in the URL, its messages, its formats (routes/i18n.ts).
import { otherDocuments, type Register, routerBase, url } from "../router";
import { BASE, dataKey, firstSegment, unbase, written } from "./paths";
import { jarFor, loads, runs, scope, withCookies } from "./request";
import type { RouteEntry, RouteModule } from "./types";

/** How an app's languages work (routes/i18n.ts). */
export interface LocalesConfig<L extends string = string> {
  /** the default locale: its pages have no prefix (`/posts/x`) */
  default: L;
  /** the others: each under its prefix (`/pt/posts/x`) */
  others: readonly L[];
  /** the time zone dates are formatted in (format.date), the same on the server and in the browser; the server's by default */
  timeZone?: string;
  /**
   * Where a locale's missing messages come from (`{ "pt-PT": "pt-BR" }`: a
   * variant's file holds only what differs); one locale after another, as
   * far as the chain goes. Without it, every locale has every message.
   */
  fallback?: Partial<Record<L, L>>;
  /**
   * The site's origin (`"https://acme.com"`): each page's hreflang links are
   * full URLs on it, as search engines ask. Without it they go from the
   * site's root (`/pt/about`): never from a request's Host or
   * X-Forwarded-Host, which a cache would keep for everyone.
   */
  origin?: string;
}

/** routes/i18n.ts's default export (see locales): its locales' names, the type of `locale()` and `alternate()`. */
export interface Locales<L extends string = string> {
  readonly config: LocalesConfig<L>;
}

/** One of the app's locales, as routes/i18n.ts names them (`"en" | "pt"`); any string without fk's types. */
export type Locale = Register extends { locales: Locales<infer L> } ? L : string;

/**
 * The app's languages, as routes/i18n.ts exports it: `export default
 * locales({ default: "en", others: ["pt"] })`. Each locale's messages are
 * `messages/<locale>.ts`, the default's typing the others'.
 */
export const locales = <const D extends string, const O extends string = never>(config: {
  default: D;
  others: readonly O[];
  timeZone?: string;
  fallback?: Partial<Record<O, D | O>>;
  origin?: string;
}): Locales<D | O> => ({ config: config as LocalesConfig<D | O> });

/** A locale's messages, as messages/<default>.ts types them. */
export type Messages = Register extends { messages: infer M } ? M : Record<string, unknown>;

/** The app's locales and their messages (see configureLocales). */
interface I18n {
  def: string;
  all: string[];
  timeZone: string | undefined;
  /** the site's origin, for hreflang links ("": from the site's root) */
  origin: string;
  /** each locale's messages: the server's all, the browser's its page's (loaded before hydrating) */
  messages: Record<string, unknown>;
  /** the browser's: each locale's module, loaded when needed */
  load: Record<string, () => Promise<{ default: unknown }>> | undefined;
  /** the browser's locale */
  current: string | undefined;
  /** the server's: the first locale of each language and script (see written), made when a tag asks for one */
  near?: Map<string | undefined, string>;
}

export let i18n: I18n | undefined;

/**
 * The CLI's server and client: routes/i18n.ts's export and each locale's
 * messages (the server's modules; the browser's imports, its page's loaded
 * here, before it hydrates).
 */
export function configureLocales(l: Locales, messages: Record<string, unknown> = {}): void {
  const c = l.config as LocalesConfig;
  if (process.env.FK_BROWSER !== "1" && c.origin !== undefined && !/^https?:\/\/[^/?#]+\/?$/.test(c.origin))
    throw new Error(`routes/i18n.ts: locales()'s origin: fk expected the site's origin, as "https://acme.com", and found ${JSON.stringify(c.origin)}${/^https?:\/\/[^/?#]+\/./.test(c.origin) ? ": a path after it is the deploy base, which fk adds (fk build --base)" : ""}`);
  i18n = { def: c.default, all: [c.default, ...c.others], timeZone: c.timeZone, origin: c.origin?.replace(/\/$/, "") ?? "", messages: {}, load: undefined, current: undefined };
  // the server: every locale's module (each message an export), a variant's
  // missing ones from its fallback's (the chain's first that has each)
  if (process.env.FK_BROWSER !== "1" && typeof window === "undefined")
    for (const k in messages) {
      const chain = [k];
      for (let f = c.fallback?.[k]; f !== undefined && !chain.includes(f); f = c.fallback?.[f]) chain.push(f);
      i18n.messages[k] = Object.assign({}, ...chain.reverse().map((x) => messages[x]));
    }
  else {
    // the browser: its page's locale, its messages arriving with each route's code (see routeMessages)
    const first = unbase(location.pathname).split("/")[1]!;
    const cur = (i18n.current = i18n.all.includes(first) && first !== c.default ? first : c.default);
    i18n.messages[cur] = {};
    // a link to another locale's page: loaded whole, with its messages (not a navigation in this one)
    otherDocuments((p) => underLocale(unbase(p))[0] !== cur);
  }
}

/**
 * In the browser: a route's module loaded with its messages, in the page's
 * locale (the CLI's client wraps each route's import with it): only the
 * messages the route and what it imports read (see the CLI's routeMessages).
 */
export const withMessages =
  (load: () => Promise<RouteModule>, each: Record<string, () => Promise<object>>) =>
  async (): Promise<RouteModule> => {
    const [m, own] = await Promise.all([load(), each[i18n!.current!]!()]);
    Object.assign(i18n!.messages[i18n!.current!] as object, own);
    return m;
  };

/** A locale's prefix: "" for the default, "/pt" for another. */
export const prefixOf = (l: string) => (i18n === undefined || l === i18n.def ? "" : "/" + l);

/**
 * A load's data key at a page's public path (a built file's): under a locale's prefix, the key of the
 * path without it, then prefixed (a folder's parameters where the routes see them: /pt/users/1 and
 * /pt/users/2 are two keys, the root layout's data in each locale its own).
 */
export function publicDataKey(e: RouteEntry, path: string): string {
  if (i18n === undefined) return dataKey(e, path);
  const [l, rest] = underLocale(path);
  const key = dataKey(e, rest);
  return prefixOf(l) + (key === "/" && l !== i18n.def ? "" : key);
}

/** The locale a path is under ("/pt/posts/x": "pt"), and the path without it; the default's with no prefix. */
export function underLocale(path: string): [string, string] {
  const first = firstSegment(path);
  if (first !== i18n!.def && i18n!.all.includes(first)) return [first, path.slice(first.length + 1) || "/"];
  return [i18n!.def, path];
}

const LOCALE_COOKIE = /(?:^|;)\s*locale=([^;]*)/;

/** How long it is kept: a year. */
const LOCALE_KEPT = { maxAge: 60 * 60 * 24 * 365 };

/** The `locale` cookie's value, read alone (a locale's name: nothing to decode; the request's other cookies left unparsed). */
function localeCookie(request: Request): string | undefined {
  const c = request.headers.get("cookie");
  return c === null ? undefined : LOCALE_COOKIE.exec(c)?.[1]!.trim();
}

/** What is read of an Accept-Language: its first tags, and none longer (a browser sends fewer than 10; a tag has 35 characters at most as a rule). */
const TAGS = 20;
const TAG_MAX = 35;

/** The reader's language among the app's: their choice (the `locale` cookie), or Accept-Language's first the app has. */
function preferred(request: Request): string | undefined {
  const chosen = localeCookie(request);
  if (chosen !== undefined && i18n!.all.includes(chosen)) return chosen;
  // (RFC 9110: `tag;q=0.5`, with spaces around the `;` too and `Q` in any case; q=0 is "not this one")
  const asked = (request.headers.get("accept-language") ?? "")
    .split(",", TAGS)
    .map((x) => {
      const [tag, ...params] = x.split(";").map((p) => p.trim());
      const w = params.find((p) => /^q\s*=/i.test(p));
      return { tag: tag!.toLowerCase(), q: w === undefined ? 1 : Number(w.slice(w.indexOf("=") + 1).trim()) };
    })
    .filter((a) => a.q > 0 && a.q <= 1 && a.tag.length <= TAG_MAX)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of asked) {
    // as asked, then with its last part off, one by one (RFC 4647: zh-Hant-TW, zh-Hant, zh)
    for (let t = tag; t !== ""; t = t.slice(0, Math.max(t.lastIndexOf("-"), 0))) {
      const hit = i18n!.all.find((l) => l.toLowerCase() === t);
      if (hit !== undefined) return hit;
    }
    // another region's of the same language and script (pt or pt-PT: pt-BR; zh-TW: zh-Hant, never zh-Hans)
    const want = written(tag);
    const near = want === undefined ? undefined : (i18n!.near ??= new Map(i18n!.all.map((l) => [written(l), l] as const).reverse())).get(want);
    if (near !== undefined) return near;
  }
  return undefined;
}

/**
 * On the server, before anything (the CLI's server calls it): the request's
 * locale from its path's prefix (a call or a form from a page: that page's),
 * and the request as the routes see it, without the prefix. A page with the
 * default's prefix redirects to it without; the root sends a reader to their
 * language. A page asked for remembers its locale (the `locale` cookie), and
 * so does the default's prefix alone (`/en/`), on its way to the root.
 */
export function localize(request: Request): Request | Response {
  if (i18n === undefined) return request;
  // the path, without parsing the whole URL (as endpointResponse)
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const pathname = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
  const h = request.headers;
  const get = request.method === "GET" && !h.has("x-fk-data");
  // a page a browser asked for (not an endpoint, a call or its data): its locale remembered, its root redirected
  const page = get && (h.get("accept")?.includes("text/html") ?? false);
  const first = firstSegment(pathname);
  // the default's prefix: the path without it (its leading slashes one: /en//evil.com is /evil.com, never another site's //evil.com)
  if ((get || (request.method === "HEAD" && !h.has("x-fk-data"))) && first === i18n.def && i18n.all.length > 1) {
    const to = pathname.slice(first.length + 1).replace(/^[/\\]+/, "/") || "/";
    const location = BASE + to + (q === -1 ? "" : href.slice(q));
    if (to !== "/") return new Response(null, { status: 301, headers: { location } });
    // its home (alternate()'s link): the reader's choice, or the root sends them back to the locale they leave.
    // Never kept: a redirect from a cache sets no cookie. One fetched ahead of a click is no choice: refused, the click asks
    if (/\bprefetch\b/.test(h.get("sec-purpose") ?? "")) return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
    if (page) jarFor(request).api.set("locale", first, LOCALE_KEPT);
    return withCookies(request, new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } }));
  }
  // a call or a form from a page: that page's locale (its path in a header)
  const call = pathname.startsWith("/__fk/fn/");
  const by = call ? (h.get("x-fk-page") ?? h.get("referer")) : null;
  // (a value that is no path nor URL: no page, as without one; never the request's error)
  const byPath = by === null ? null : unbase(by.startsWith("/") ? by : (URL.parse(by)?.pathname ?? ""));
  const [l, path] = underLocale(byPath ?? pathname);
  if (page && pathname === "/") {
    const want = preferred(request);
    if (want !== undefined && want !== i18n.def) return new Response(null, { status: 302, headers: { location: BASE + "/" + want + (q === -1 ? "" : href.slice(q)), vary: "accept-language, cookie" } });
  }
  let r = request;
  if (l !== i18n.def) {
    // a call keeps its path and the page it names (its form's answer goes back there, prefix and query
    // kept: the page's path for the routes is read without them, see routesPath)
    if (byPath === null) {
      r = new Request(href.slice(0, from) + path + (q === -1 ? "" : href.slice(q)), request);
      // the URL as it was asked, for the router (its links' aria-current): with the prefix
      runs(r).set("url", (loads.get(request)?.get("url") as string | undefined) ?? request.url);
      if (loads.get(request)?.get("build") === true) runs(r).set("build", true);
    }
    runs(r).set("locale", l);
  }
  // a page in a locale: the reader's choice for the root's next visit (set once: a browser keeps it)
  if (page && localeCookie(request) !== l) jarFor(r).api.set("locale", l, LOCALE_KEPT);
  return r;
}

/** A page's path as the browser has it (a call's x-fk-page, a form's Referer) as the routes see it: without the deploy base and the locale's prefix. */
export const routesPath = (path: string): string => {
  const p = unbase(path);
  return i18n === undefined ? p : underLocale(p)[1];
};

/** In the browser: the page's path without its locale's prefix, and that prefix (the router's base), for the CLI's client. */
export const localPath = (): string => underLocale(unbase(location.pathname))[1];

export const localBase = (): string => (process.env.FK_BASE ?? "") + prefixOf(i18n!.current!);

/** A request's locale (see localize): its page's `<html lang>`. */
export const requestLocale = (request: Request): string | undefined => (runs(request).get("locale") as string | undefined) ?? i18n?.def;

/** The base a request's routes render under: its locale's prefix (see FileRouter). */
export const localeBase = (request: Request): string => BASE + prefixOf((runs(request).get("locale") as string | undefined) ?? i18n?.def ?? "");

/**
 * A page's hreflang links (each locale's version of it, and the default's as
 * x-default), and its locale's messages' script announced: fetched with the
 * entry, not once the entry asks for it (it waits for them to hydrate).
 */
export function localeHead(request: Request): string {
  if (i18n === undefined) return "";
  // (its messages' scripts are announced with its routes': see routeHead)
  // the path and query from the URL's text, each escaped once (not a URL parsed, per page)
  const href = request.url;
  const from = href.indexOf("/", href.indexOf("//") + 2);
  const q = href.indexOf("?", from);
  const path = from === -1 ? "/" : q === -1 ? href.slice(from) : href.slice(from, q);
  // the site's origin as the app gives it (locales({ origin })), else from its root: never the request's
  // Host or X-Forwarded-Host (a cache keeps the page for everyone, its links to whatever host one asked)
  const origin = esc(i18n.origin);
  const tail = esc(path) + (q === -1 ? "" : esc(href.slice(q)));
  const root = path === "/" ? (q === -1 ? "" : esc(href.slice(q))) : tail;
  const at = (l: string) => origin + BASE + prefixOf(l) + (l !== i18n!.def ? root : tail);
  let out = "";
  for (const l of i18n.all) out += `<link rel="alternate" hreflang="${l}" href="${at(l)}">`;
  return out + `<link rel="alternate" hreflang="x-default" href="${at(i18n.def)}">`;
}

/** An attribute's value written safely. */
export const esc = (s: string) => (/[&"<]/.test(s) ? s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;") : s);

/**
 * The current locale: the page's (its URL's prefix), in a component, a load,
 * an endpoint, a server function or a middleware. Without routes/i18n.ts, an
 * error saying so.
 */
export function locale(): Locale {
  if (i18n === undefined)
    throw new Error(process.env.NODE_ENV !== "production" ? "locale(): fk expected routes/i18n.ts (export default locales({ default: \"en\", others: [\"pt\"] })) and found none" : "locale(): no routes/i18n.ts");
  // the browser's: known since it started (the server's part below left out of its build)
  if (i18n.current !== undefined || process.env.FK_BROWSER === "1") return i18n.current! as Locale;
  const st = scope?.getStore();
  if (st !== undefined) return ((runs(st.request).get("locale") as string | undefined) ?? i18n.def) as Locale;
  // rendering on the server: the router's base is its locale's prefix (after the deploy base: see localeBase)
  const b = routerBase().slice(BASE.length);
  return (b === "" ? i18n.def : b.slice(1)) as Locale;
}

/** The current locale's messages (messages/<locale>.ts), typed by the default's. */
export function messages(): Messages {
  const l = locale();
  return i18n!.messages[l] as Messages;
}

/**
 * The current page in another locale (`alternate("pt")`: "/pt/posts/x"): a
 * language switcher's link (a full load, its messages; `hreflang` on it for
 * search engines and screen readers). The home page in the default locale,
 * from another's, is "/en/": the server remembers the choice and sends the
 * reader to "/", which alone sends them to the language they chose before.
 */
export function alternate(l: Locale): string {
  const where = url().value;
  // (a static host has no such answer, nor sends a reader from "/": the page itself)
  if (process.env.FK_STATIC !== "1" && where.pathname === "/" && l === i18n?.def && l !== locale()) return `/${l}/` + where.search;
  return prefixOf(l) + (where.pathname === "/" && prefixOf(l) !== "" ? "" : where.pathname) + where.search;
}

const rules = new Map<string, Intl.PluralRules>();

/**
 * The form of `n` in the current locale (`Intl.PluralRules`: one, few,
 * many, other… as each language has them): `plural(n, { one: `${n} item`,
 * other: `${n} items` })`. A form is a language's category, not a number:
 * 0 is `one` in Portuguese and French, `other` in English. `zero`, given,
 * is an exact 0 in every language (and the category of those that have
 * one: Arabic, Latvian): `plural(n, { zero: "No items", … })`.
 */
export function plural<T>(n: number, forms: { zero?: T; one?: T; two?: T; few?: T; many?: T; other: T }): T {
  if (n === 0 && forms.zero !== undefined) return forms.zero;
  const l = locale();
  let r = rules.get(l);
  if (r === undefined) rules.set(l, (r = new Intl.PluralRules(l)));
  return forms[r.select(n) as keyof typeof forms] ?? forms.other;
}

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

const formatter = <F>(kind: string, options: object | undefined, make: (l: string, o: object) => F): F => {
  const l = locale();
  const o = options ?? NO_OPTIONS;
  // the same options object as the last call (a constant, a loop): no key to build
  if (o === last.o && kind === last.kind && l === last.l) return last.f as F;
  const key = kind + l + JSON.stringify(o);
  let f = formats.get(key) as F | undefined;
  if (f === undefined) formats.set(key, (f = make(l, o)) as never);
  last.o = o;
  last.kind = kind;
  last.l = l;
  last.f = f;
  return f;
};

const NO_OPTIONS = {};

/** The last formatter asked for, by its options object, kind and locale. */
export const last: { o: object | undefined; kind: string; l: string; f: unknown } = { o: undefined, kind: "", l: "", f: undefined };

/**
 * The current locale's numbers and dates (`Intl`), each formatter made once:
 * `format.number(9.9, { style: "currency", currency: "BRL" })`,
 * `format.date(d, { dateStyle: "long" })`, dates in the app's time zone
 * (routes/i18n.ts): the same text on the server and in the browser.
 */
export const format = {
  number: (n: number | bigint, options?: Intl.NumberFormatOptions): string => formatter("n", options, (l, o) => new Intl.NumberFormat(l, o)).format(n),
  date: (d: Date | number, options?: Intl.DateTimeFormatOptions): string =>
    formatter("d", options, (l, o) => new Intl.DateTimeFormat(l, { timeZone: i18n?.timeZone, ...o })).format(d),
};

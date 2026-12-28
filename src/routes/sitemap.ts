// pages() and sitemap(): the app's pages, and the list search engines read.
import { matchPattern, type Pattern, type RouteKey, segments } from "../router";
import { middlewareOf, stopped } from "./answers";
import { esc, i18n, locales, prefixOf, underLocale } from "./locales";
import { BASE, keyOf, known, patternOf } from "./paths";
import { PAGE } from "./request";
import { ONE, pathsOf, prerenderOf } from "./static";
import type { RouteEntry } from "./types";

/**
 * A sitemap a static build wrote (`<urlset>`), checked against the pages it
 * wrote: one that redirects or asks not to be indexed, listed, is an error
 * with the fix (pages() leaves out only what a page's code says). Here, not
 * in sitemap(): the built server never has these to check, so it carries none of it.
 */
export function unindexed(key: string, body: Uint8Array) {
  const xml = new TextDecoder().decode(body);
  if (!xml.includes("<urlset")) return;
  for (const m of xml.matchAll(/<loc>([^<]*)<\/loc>/g)) {
    let path = new URL(m[1]!.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'" })[e as string]!)).pathname;
    if (BASE !== "" && path.startsWith(BASE)) path = path.slice(BASE.length) || "/";
    if (i18n !== undefined) path = underLocale(path)[1];
    const why = built.get(path);
    if (why === undefined) continue;
    const fix = why.includes("redirect")
      ? "have its load return redirect() at once (export const load = () => redirect(…)), which fk reads in the page's code and leaves out of pages(), or leave the path out of sitemap()'s list"
      : "write the meta in the page's own file (not a layout's or a component's), which fk reads and leaves out of pages(), or leave the path out of sitemap()'s list";
    throw new Error(`routes${key}: its sitemap lists ${path}, and ${why}: a sitemap lists pages for search engines to index: ${fix}`);
  }
}

/**
 * The paths a static build wrote that no sitemap should list (a redirect, a
 * page asking not to be indexed), with why. pages() leaves out what a page's
 * code says (its noindex mark), the same with a server and without: these are
 * only checked (unindexed), so a sitemap never differs by where it runs.
 */
export const built = new Map<string, string>();

/** fk dev's: the pages a sitemap should not list (see devSeen), each one's warning for sitemap(); the paths a sitemap listed. */
export const seen = new Map<string, string>();

export const sitemapped = new Set<string>();

/** A page asking search engines not to index it: `<meta name="robots" content="noindex">`, its attributes in any order. */
export const NOINDEX = /<meta\b(?=[^>]*\bname=["']?robots["'\s>])(?=[^>]*\bcontent=["'][^"']*\b(?:noindex|none)\b)[^>]*>/i;

/**
 * The paths of the app's pages, as links write them (no base, no locale's
 * prefix): each page without parameters, and each path its prerender()
 * lists. A page with parameters and no list is not there (its paths are the
 * app's: add them). A page whose own code asks not to be indexed (`<meta
 * name="robots" content="noindex">` in its JSX) or whose load only redirects
 * (`load = () => redirect(…)`) is left out, read from its file: the same list
 * with a server and as a static site. A page behind a middleware is asked
 * for as a search engine would (a GET, no cookie), its middleware run once
 * per path: one that answers (a guard) leaves it out. The built server asks
 * again an hour later, not on each call. Called while a request is answered
 * (a sitemap's GET, a load).
 */
export async function pages(): Promise<string[]> {
  if (known === undefined)
    throw new Error(process.env.NODE_ENV !== "production" ? "pages(): fk expected it called while a request is answered (an endpoint such as routes/sitemap.xml.ts, a load, a server function), and found none yet: it lists the routes fk serves" : "pages(): outside an endpoint");
  const routes = known;
  let pass = passes.get(routes);
  if (pass === undefined || pass.until < Date.now()) {
    // one at a time, which the requests that come meanwhile wait for (its middleware runs once per path: a thousand
    // pages are a thousand runs, asked by anyone: #521). Its answer is the same whoever asks: the request is fk's own
    const mine = { list: listPages(routes), until: Infinity };
    passes.set(routes, (pass = mine));
    mine.list.then(
      ({ sure }) => {
        // (fk dev: a middleware edited, a page added, show at once. One that failed for now, a 503: asked again)
        if (process.env.NODE_ENV === "production" && sure) mine.until = Date.now() + PASS_KEPT;
        else passes.delete(routes);
      },
      () => passes.delete(routes),
    );
  }
  // (a copy: the app may sort it, or add to it)
  return [...(await pass.list).paths];
}

/** pages()' last pass over the routes: its paths, and until when they are kept (while it runs, Infinity). */
const passes = new WeakMap<RouteEntry[], { list: Promise<{ paths: string[]; sure: boolean }>; until: number }>();
/** How long the built server keeps them: a sitemap's reader comes a few times a day. */
const PASS_KEPT = 3600_000;

/** The pages, each middleware asked; `sure`: no middleware answered a 5xx. */
async function listPages(routes: RouteEntry[]): Promise<{ paths: string[]; sure: boolean }> {
  const out: string[] = [];
  let sure = true;
  for (const e of routes) {
    if (e.kind !== "page") continue;
    const p = prerenderOf(e) ?? (keyOf(e).includes("[") ? null : ONE);
    if (p === null || e.noindex === true) continue;
    const paths = await pathsOf(e, p);
    const mws = middlewareOf(routes, e);
    if (mws.length === 0) {
      out.push(...paths);
      continue;
    }
    // behind a middleware: asked as a search engine would (a GET, no cookie), once; one that answers (a guard's
    // redirect to the login, a 401) keeps the page out, as a static build refuses it
    for (const path of paths) {
      const url = new URL("http://localhost" + path);
      const params = matchPattern(patternOf(e), segments(url.pathname), false) ?? {};
      const stop = await stopped(mws, params, url, new Request(url, { headers: { host: "localhost", accept: "text/html" } }));
      if (stop === null) out.push(path);
      else if (stop.status >= 500) sure = false;
    }
  }
  return { paths: out, sure };
}

/** A sitemap's entry: a page's path, or with the day it last changed (`lastmod`: a Date, or "2026-12-23"). */
export type SitemapEntry<P extends string = string> = P | { path: P; lastmod?: Date | string };

/**
 * A sitemap's path, checked against the app's pages (fk's types): one a page
 * matches ("/about", `/posts/${slug}`, with a query), or a string built at
 * runtime (a database's); a literal no page matches ("/abuot") or a key
 * ("/posts/[slug]", not a path) is an error offering the pages' paths.
 */
export type SitemapPath<P extends string> = string extends P
  ? P
  : P extends `${string}[${string}]${string}`
    ? Exclude<RouteKey<"page">, `${string}[${string}`>
    : P extends Pattern<RouteKey<"page">> | `${Pattern<RouteKey<"page">>}?${string}`
      ? P
      : Exclude<RouteKey<"page">, `${string}[${string}`>;

/** Each entry of a sitemap's list, its path checked (SitemapPath). */
type CheckedEntry<E> = E extends string ? SitemapPath<E> : E extends { path: infer P extends string } ? Omit<E, "path"> & { path: SitemapPath<P> } : E;

/** What XML escapes in a URL: most paths have none (the router's paths are percent-encoded). */
const XML_SPECIAL = /[&<>"']/;

/** What a URL cannot hold as is (RFC 3986): beyond ASCII, a space, `"<>\\^\`{|}`, a `%` that starts no escape. */
const UNENCODED = /[^\x21-\x7e]|["<>\\^`{|}]|%(?![0-9a-fA-F]{2})/gu;

/** Whether a path may need either, encoding or XML's escapes: a character outside the ones a URL takes as they are, `%` included (its escape kept by UNENCODED) */
const RAW = /[^!#$()*+,\-./0-9:;=?@A-Z[\]_a-z~]/;

/** W3C Datetime, as sitemaps take it: "2026", "2026-12", "2026-12-01", or with a time and its zone. */
const W3C_DATE = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/;

/** A sitemap past the protocol's limits: one message for both. */
const tooBig = (found: string) => new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): ${found}, and a sitemap holds 50,000 URLs and 50 MB at most: split the list across several endpoints (each a part of it) and list them in robots.txt` : `sitemap(): ${found}, over 50,000 URLs or 50 MB`);

const lastmodOf = (d: Date | string, path: string) => {
  if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString();
  if (typeof d === "string" && W3C_DATE.test(d)) return d;
  throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): ${path}'s lastmod: fk expected a Date or a W3C date ("2026-12-01", "2026-12-01T10:00:00Z"), and found ${d instanceof Date ? "an invalid Date" : JSON.stringify(d)}` : `sitemap(): ${path}: lastmod not a W3C date`);
};

/**
 * A sitemap (sitemaps.org) as an endpoint's answer: `urls` (by default every
 * page, see pages()) as absolute URLs of `site` (its origin, "https://acme.com":
 * fk adds the deploy base), escaped, each with its other locales' versions
 * (hreflang). `export const GET = () => sitemap("https://acme.com")` in
 * routes/sitemap.xml.ts; a static build writes it as a file.
 */
export async function sitemap<const U extends readonly SitemapEntry[] = SitemapEntry[]>(site: string, urls?: { [I in keyof U]: CheckedEntry<U[I]> }): Promise<Response> {
  if (!/^https?:\/\/[^/?#]+\/?$/.test(site))
    throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): fk expected the site's origin, as "https://acme.com", and found ${JSON.stringify(site)}${/^https?:\/\/[^/?#]+\/./.test(site) ? ": a path after it is the deploy base, which fk adds (fk build --base)" : ""}` : `sitemap(): ${site} not an origin`);
  const list = (urls as readonly SitemapEntry[] | undefined) ?? (await pages());
  // (a build with no routes/i18n.ts: FK_LOCALES "0", and the alternates' code is not in the server)
  const loc = process.env.FK_LOCALES === "0" ? undefined : i18n;
  const locales = loc?.all ?? [""];
  if (list.length * locales.length > 50000)
    throw tooBig(`${list.length * locales.length} URLs`);
  // each locale's start of a URL (the origin, the base, its prefix), escaped once; a path escaped only when it needs it
  const origin = site.replace(/\/$/, "") + BASE;
  const heads = process.env.FK_LOCALES === "0" ? [esc(origin)] : locales.map((l) => esc(origin + prefixOf(l)));
  const def = process.env.FK_LOCALES === "0" || loc === undefined ? -1 : locales.indexOf(loc.def);
  const prefixed = def === -1 ? [] : locales.map((l) => prefixOf(l) !== "");
  const locs: string[] = new Array(locales.length);
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${loc ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ""}>\n`;
  for (const u of list) {
    const path = typeof u === "string" ? u : u.path;
    if (typeof path !== "string" || path[0] !== "/")
      throw new Error((process.env.NODE_ENV !== "production" || process.env.FK_BUILD !== "0") ? `sitemap(): fk expected each entry a page's path ("/posts/x") or { path, lastmod }, and found ${JSON.stringify(u)}` : `sitemap(): ${JSON.stringify(u)} not a path`);
    // fk dev: a page it saw redirect or render a noindex, listed (a static build's are checked where it writes the file: unindexed)
    if (process.env.NODE_ENV !== "production") {
      sitemapped.add(path);
      const message = seen.get(path);
      if (message !== undefined) {
        seen.delete(path);
        console.warn(message);
      }
    }
    // a URL as the protocol takes it: percent-encoded (a path the app wrote as "/posts/olá" too), then XML-escaped
    // (one test for the common path, which needs neither)
    let tail = path;
    if (RAW.test(path)) {
      tail = path.replace(UNENCODED, (c) => encodeURIComponent(c));
      if (XML_SPECIAL.test(tail)) tail = esc(tail);
    }
    // (each entry one template, its date inside: no string nested in another for the Response to flatten)
    const lastmod = typeof u === "string" || u.lastmod === undefined ? null : lastmodOf(u.lastmod, path);
    // (written so the bundler drops what follows when FK_LOCALES is "0")
    if (process.env.FK_LOCALES === "0" || def === -1) {
      xml += lastmod === null ? `<url><loc>${heads[0]}${tail}</loc></url>\n` : `<url><loc>${heads[0]}${tail}</loc><lastmod>${lastmod}</lastmod></url>\n`;
      continue;
    }
    const when = lastmod === null ? "" : `<lastmod>${lastmod}</lastmod>`;
    let other = "";
    for (let i = 0; i < locales.length; i++) {
      locs[i] = heads[i] + (prefixed[i] && path === "/" ? "" : tail);
      other += `<xhtml:link rel="alternate" hreflang="${locales[i]}" href="${locs[i]}"/>`;
    }
    other += `<xhtml:link rel="alternate" hreflang="x-default" href="${locs[def]}"/>`;
    for (let i = 0; i < locales.length; i++) xml += `<url><loc>${locs[i]}</loc>${when}${other}</url>\n`;
  }
  xml += "</urlset>\n";
  // (ASCII only: every URL percent-encoded, so its length is its bytes)
  if (xml.length > 50 * 1024 * 1024)
    throw tooBig(`${(xml.length / 1024 / 1024).toFixed(1)} MB`);
  const res = new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
  // its body at hand, as a page rendered whole: fk's server gzips it without reading a stream (5 MB to ~150 kB for a crawler)
  (res as unknown as Record<symbol, string>)[PAGE] = xml;
  return res;
}

// fk build's: the static pages and endpoints rendered into their files.
import { scriptUrl } from "../elements";
import { middlewareResponse, Thrown } from "./answers";
import { esc, i18n, localize, prefixOf, publicDataKey } from "./locales";
import { dataResponse } from "./pages";
import { BASE, chainOf, keyOf } from "./paths";
import { runs } from "./request";
import { built, NOINDEX, unindexed } from "./sitemap";
import { ONE, pathsOf, prerender, type Prerender, prerenderOf } from "./static";
import type { RouteEntry } from "./types";

/**
 * At build time: each static page rendered by `answer` (the app's, as a
 * request), its route file's key, its HTML and its loads' data. A page whose middleware answers
 * (a guard), or that answers anything but a 200, is an error: its file
 * would be public, or wrong.
 */
export async function prerenderPages(
  routes: RouteEntry[],
  answer: (request: Request) => Promise<Response>,
  /** every page, not only those with prerender() (fk build --static): one with parameters needs its list */
  all = false,
): Promise<{ route: string; path: string; html: string; data: [string, string][]; headers: [string, string][]; redirect?: string }[]> {
  // each request as the browser asks it: under the deploy base (the router reads that URL: its links' aria-current)
  const ask = (path: string, headers: Record<string, string> = {}) => {
    const r = new Request("http://localhost" + path, { headers: { host: "localhost", ...headers } });
    if (BASE !== "") runs(r).set("url", "http://localhost" + BASE + path);
    // (rendered for the build: no host is known, see localeHead)
    runs(r).set("build", true);
    return r;
  };
  // every page of every list, then rendered several at once: a load that
  // waits on a database overlaps the others' (16: a pool of connections,
  // not a thousand at once); written in the lists' order
  const jobs: [RouteEntry, string, string][] = [];
  for (const e of routes) {
    let p = e.kind === "page" ? prerenderOf(e) : null;
    // the whole site: a page without parameters is its one path; with some, its list is needed
    if (all && e.kind === "page" && p === null) {
      if (keyOf(e).includes("[")) throw new Error(`routes${keyOf(e)}: a page with parameters, and fk build --static writes every page as a file: fk expected its paths and found none. List them: export const paths = prerender<"${keyOf(e)}">(() => [/* { ${keyOf(e).match(/\[(?:\.\.\.)?([^\]]+)\]/)![1]}: "…" } */])`);
      p = prerender() as Prerender;
    }
    // with locales, each page once per locale, under its prefix
    if (p !== null) for (const path of await pathsOf(e, p)) for (const l of i18n?.all ?? [""]) jobs.push([e, (l === "" ? "" : prefixOf(l)) + (prefixOf(l) !== "" && path === "/" ? "" : path), path]);
  }
  const out: { route: string; path: string; html: string; data: [string, string][]; headers: [string, string][]; redirect?: string }[] = new Array(jobs.length);
  const render = async (e: RouteEntry, path: string, written: string) => {
    const key = keyOf(e);
    // (its locale read, as fk's server does: localize)
    const asked = localize(ask(path, { accept: "text/html" }));
    if (asked instanceof Response) throw new Error(`routes${key}: ${path}: fk expected a page to write, and found a redirect to ${asked.headers.get("location")} (a locale's prefix on the default locale): take the path out of prerender()'s list, or list it as it is served`);
    const request = asked;
    const stop = await middlewareResponse(routes, request);
    if (stop !== null) {
      const to = stop.headers.get("location");
      throw new Error(
        `routes${key}: ${path}: its middleware answered ${stop.status}${to !== null ? ` (to ${to})` : ""} with no user, as a guard does: a page behind a guard cannot be a file (anyone would get it); remove prerender() from it`,
      );
    }
    const res = await answer(request);
    // the whole site: a load's redirect is a page that sends the reader on (a static host sends no 302)
    const to = res.headers.get("location");
    if (all && to !== null && res.status >= 300 && res.status < 400) {
      // (a Location made by hand: never a link that runs code)
      if (scriptUrl("href", to)) throw new Error(`routes${key}: ${path}: it redirects to a javascript: URL, which the page sending the reader on would write as a link that runs code: redirect to a path or a URL`);
      const at = esc(to);
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${at}"><link rel="canonical" href="${at}"><meta name="robots" content="noindex"></head><body><a href="${at}">${at}</a></body></html>`;
      built.set(written, `routes${key}: ${written} redirects (to ${to})`);
      return { route: key, path, html, data: [], headers: [], redirect: to };
    }
    if (res.status !== 200) throw new Error(`routes${key}: ${path} answered ${res.status} when rendered for the build: a static page answers 200 (take it out of prerender()'s list)`);
    const html = await res.text();
    // a page that asks not to be indexed is no sitemap's: checked by sitemap() (its mark is in its code, see pages())
    if (NOINDEX.test(html)) built.set(written, `routes${key}: ${written} renders <meta name="robots" content="noindex">`);
    // its loads' data: what the render's loads gave (each ran once for the
    // request), as a navigation's data request answers it; else asked for
    const done = runs(request);
    const data: [string, string][] = [];
    for (const r of chainOf(routes, e)) {
      if (!r.load) continue;
      let json: string;
      if (done.has(r.id) && !(done.get(r.id) instanceof Thrown)) json = JSON.stringify((await done.get(r.id)) ?? null);
      else {
        const d = await dataResponse(routes, localize(ask(path, { "x-fk-data": r.id })) as Request);
        if (d === null || d.status !== 200) throw new Error(`routes${key}: ${path}: the load of routes${keyOf(r)} answered ${d?.status} when run for the build: a static page's loads give its data (take it out of prerender()'s list)`);
        json = await d.text();
      }
      data.push([r.id + " " + publicDataKey(r, path), json]);
    }
    return { route: key, path, html, data, headers: [...res.headers] };
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(16, jobs.length) }, async () => {
      for (let i = next++; i < jobs.length; i = next++) out[i] = await render(...jobs[i]!);
    }),
  );
  return out;
}

/**
 * An endpoint's GET written once, after the pages (a sitemap's pages() then
 * knows which ones they left out). fk build --static (`all`): every
 * endpoint, a file at its path (`routes/sitemap.xml.ts`: `sitemap.xml`), as
 * every page is; one with parameters lists its paths (`paths = prerender(() =>
 * …)`), and one that has no GET, or answers another status, needs a server:
 * an error naming it. fk build: those that export `paths = prerender(…)`,
 * which the built server then sends as files (see endpointResponse), with
 * the headers they answered (their content type).
 */
export async function prerenderEndpoints(
  routes: RouteEntry[],
  answer: (request: Request) => Promise<Response>,
  all = true,
): Promise<{ route: string; path: string; body: Uint8Array; headers: [string, string][] }[]> {
  const out: { route: string; path: string; body: Uint8Array; headers: [string, string][] }[] = [];
  for (const e of routes) {
    if (e.kind !== "endpoint") continue;
    const key = keyOf(e);
    const listed = prerenderOf(e);
    if (!all && listed === null) continue;
    const p = listed ?? (key.includes("[") ? null : ONE);
    if (p === null) throw new Error(`routes${key}: an endpoint with parameters, and fk build --static writes each endpoint's GET as a file: fk expected its paths and found none. List them: export const paths = prerender(() => [/* { … } */])`);
    for (const path of await pathsOf(e, p)) {
      const res = await answer(new Request("http://localhost" + path, { headers: { host: "localhost" } }));
      if (res.status !== 200)
        throw new Error(
          all
            ? `routes${key}: ${path} answered ${res.status} to the build's GET: a static site writes each endpoint's GET as a file, and has no server to answer anything else (a POST, an error); build it for a server (fk build)`
            : `routes${key}: ${path} answered ${res.status} when its GET ran for the build: an endpoint written once answers 200 (take the path out of prerender()'s list)`,
        );
      const body = new Uint8Array(await res.arrayBuffer());
      if (built.size > 0) unindexed(key, body);
      // what its file is sent with: the endpoint's own headers, not a request's (its length, a cookie, a date)
      const headers = [...res.headers].filter(([h]) => !["content-length", "content-encoding", "set-cookie", "date", "etag"].includes(h));
      out.push({ route: key, path, body, headers });
    }
  }
  return out;
}

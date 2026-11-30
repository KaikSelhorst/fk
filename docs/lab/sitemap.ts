// The Lab's study of "A sitemap (sitemap.xml)": /lab/sitemap (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "sitemap",
  title: "A sitemap (sitemap.xml)",
  question: "How does an app give search engines the list of its pages (/sitemap.xml), with a server and as a " +
    "static site, without writing by hand what fk already knows (its routes, their prerender() lists, its " +
    "locales), and still able to add pages only the app knows (a database's posts)?",
  status: "decided",
  chosen: "pages-and-prerendered-endpoints",
  criteria: [
    { key: "static", label: "Static sites", hint: "works with fk build --static, where most sitemaps are needed" },
    {
      key: "complete",
      label: "Complete",
      hint: "every page listed: those fk knows, and those only the app knows (a database's)",
    },
  ],
  notes: [
    "Today, with a server: an endpoint named for the file already works. `routes/sitemap.xml.ts` exporting `GET` " +
      "answers `/sitemap.xml` under `fk dev` and a built server (tried: a 200 with the endpoint's content type). The " +
      "app lists its pages by hand, and they drift from `routes/` as pages are added.",
    "Today, as a static site: no sitemap at all. `fk build --static` refuses the same file (\"routes/sitemap.xml.ts: " +
      "an endpoint answers requests, and a static site has no server to run it\"), and `prerender()` is for pages " +
      "only. The only way left is a `public/sitemap.xml` written by hand. Static sites (docs, blogs, marketing) are " +
      "where a sitemap matters most, so any option must work there.",
    "What fk already knows, enough to list most pages: every route file (scanRoutes), which pages have no " +
      "parameters, the paths each `prerender()` lists (pathsOf, cached per route), the locales (routes/i18n.ts: each " +
      "page's path per locale, as the hreflang links already write them), the base (`--base`), and, after a static " +
      "build, which pages redirect (written as redirect files: they must not be listed). What it cannot know: the " +
      "paths of a page with parameters and no `prerender()` list (a post read from a database per request).",
    "The protocol (sitemaps.org; Google's guide): absolute URLs only (`https://site/path`, so the site's origin " +
      "must be known), at most 50,000 URLs and 50 MB a file (past that, a sitemap index pointing at several), UTF-8, " +
      "`&` `<` `>` `\"` `'` escaped. A page's languages as `<xhtml:link rel=\"alternate\" hreflang>` in its entry. " +
      "Google ignores `priority` and `changefreq` and uses `lastmod` when it is accurate: an API need not offer the " +
      "first two. `robots.txt` names the sitemap with an absolute URL (`Sitemap: https://site/sitemap.xml`): a " +
      "static file in `public/` already serves it.",
    "The origin. A server knows it from each request, but a static build has no request (the hreflang links once " +
      "named `http://localhost`, the build's host, for this reason; they were made root-relative, which a sitemap " +
      "cannot be). So one explicit place for it, the same with a server and without: the app's site, written once. " +
      "The base is not part of it: fk adds `--base` to every absolute URL it writes, here too.",
    "Measured, generating the XML in Bun (a string built in a loop, escaping only when needed): 60 URLs (these " +
      "docs' pages) 0.03 ms and 4 kB; 1,000 URLs 0.19 ms; 50,000 URLs (the protocol's limit) 20 ms, 3.5 MB (134 kB " +
      "gzip); 50,000 URLs with three locales' alternates 271 ms, 18.8 MB (559 kB gzip). Small sites can build it per " +
      "request; a large one should be written once, at the build, by asking for it (`prerender()`), never by a cache " +
      "fk adds on its own (see GUIDELINES: no implicit cache).",
    "Nothing of it reaches the browser in any option: it is the server's or the build's. The cost is in the built " +
      "server (only for an app that imports it) and in the build.",
    "Refined for its DX before building: as written first, the option asked a static site for three lines and " +
      "three names (prerender() in the endpoint, pages(), sitemap()) and a filter for pages not to index. A static " +
      "build already writes every page without prerender(): an endpoint's GET follows the same rule, so the line " +
      "goes. sitemap()'s list defaults to pages(), so pages() is only for filtering or adding. And a page that asks " +
      "not to be indexed says so in its own head (`<meta name=\"robots\" content=\"noindex\">`): the static build " +
      "renders it and leaves it out, no list to keep in sync. What stays explicit is the site's origin: one string.",
    "Built (a prototype, in src/routes.ts and the CLI): `pages()` and `sitemap(site, urls?)` from fk/routes, and " +
      "fk build --static writing each endpoint's GET as a file at its path, after the pages. The docs, built with a " +
      "two-line routes/sitemap.xml.ts under /fk/: 61 URLs for the 62 HTML files written, the one left out the root's " +
      "redirect, none listed that was not written, each under the base once. The XML checked against sitemaps.org's " +
      "schema rules (well-formed, the namespace, one absolute loc of at most 2,048 characters, W3C lastmod): 0 " +
      "errors. Served by a plain file host: `application/xml` from its extension. An app with two locales, a " +
      "noindex page, a list with `a&b` and a page added by hand with lastmod: 10 URLs, each with its alternates and " +
      "x-default, the noindex page out, `a%26b` as the router writes it.",
    "Reviewed for its DX after building: the prototype read noindex and redirects from the pages the static build " +
      "rendered, so the same routes/sitemap.xml.ts listed them with a server and left them out as a static site " +
      "(GUIDELINES: no surprises; the same code everywhere). Now fk reads them in the page's own code, as it reads " +
      "`load` and `paths`: `<meta name=\"robots\" content=\"noindex\">` in its JSX (not in a string or a comment: " +
      "a docs page's example), or a load that only redirects (`load = () => redirect(…)`, `return redirect(…)` " +
      "first). Marked in the manifest (`noindex: true`), so pages() is one list in fk dev, a server and a static " +
      "build. What the code does not say (the meta from a layout or a component, a redirect that depends on the " +
      "request) is checked where it can be: the static build, which rendered every page, stops with the fix " +
      "(write the meta in the page's file, return the redirect at once, or leave the path out); fk dev warns once " +
      "for a listed page it saw redirect. The mark costs the manifest nothing for a page without it.",
    "Its errors, each with what fk expected and the fix: an endpoint with no GET under --static (a 405 to the " +
      "build's GET: build it for a server), one with parameters and no list, a site with a path (the base is fk's), " +
      "an entry that is no path, past 50,000 URLs. Its cost: 0 B in the browser (the client byte-identical); the " +
      "built server +14 B gzip for an app without a sitemap (the three `known = routes` pages() needs), +879 B with one (test/routes-app). Tests: 604 pass.",
    "Its speed, measured against Next's own sitemap code (resolveSitemap, from bench/dev/next), both answering a " +
      "Response, median of 60, four alternating rounds: 1,000 URLs 0.06–0.12 ms each, the same; 50,000 URLs fk " +
      "4.9–7.2 ms, Next 6.7–9.6 ms (fk 20–35% faster, and it escapes `&`, which Next writes as is: invalid XML); with " +
      "a Date lastmod, 14–16 ms each, the same (toISOString is most of it). Before this pass fk took 10.9 ms for " +
      "50,000: each URL's origin escaped again, the checks run for every entry. Now the origin, the base and each " +
      "locale's prefix are escaped once, a path only when it holds `&<>\"'`, and the checks only when a build or " +
      "fk dev found something. 49,998 URLs in three locales (21.9 MB): 16.2 ms, as before (the concatenation is " +
      "the cost). The scan's two new reads (noindex, a redirecting load) are within its noise on these docs' 43 " +
      "route files (6.5–6.8 ms, before and after); the static build's noindex check is 5.6 µs for a 112 kB page.",
    "Its bytes, reviewed: the static build's check (a listed page that redirects or asks not to be indexed) " +
      "first ran in sitemap(), so every built server carried it and its messages, and never had anything to " +
      "check (only a static build fills it). It moved to where the build writes the endpoint's file (it reads the " +
      "sitemap's <loc>s back to paths, under the base and the locales' prefixes): with a sitemap 1,114 B to 879 B. " +
      "fk dev's redirect hook is dev-only code at its call: a production server has no trace of it. Without a " +
      "sitemap, 21 B to 14 B.",
    "Found on the way, fixed: fk build --static refused to build again into its own folder (`dist/`, the second " +
      "run: \"has files fk build did not write\"), since v0.46.0. The static build writes `.nojekyll` first now, " +
      "and a folder holding it is fk's to empty, even after a build that stopped. Seen and not explained: four " +
      "builds of " +
      "the docs in a row whose /benchmarks answered 500, then none in eleven, with and without these changes. " +
      "Looked for again: eight server builds of the docs and three static ones, /benchmarks 200 in every one; its " +
      "page reads nothing at request time (benchmarks.json is bundled), so nothing there can differ between runs. " +
      "Not reproduced: closed until it is seen again.",
    "Bugs found by trying its edges, fixed: a path the app wrote with an accent or a space (`/posts/olá mundo`) " +
      "went out as is, which the protocol forbids: now percent-encoded (an escape kept, a lone `%` encoded); a " +
      "lastmod that is no W3C date (`\"yesterday\"`, an invalid Date) went out as is: an error with the format; " +
      "`content=\"none\"` (noindex and nofollow) was not read as noindex; a noindex meta under a condition " +
      "(`draft && <meta …>`) marked the page for good, leaving it out when it was no draft: a meta after `&&`, " +
      "`||`, `??`, `?` or `:` is no longer the page's mark (listed; a static build that renders it says so); the " +
      "50 MB limit was not checked (20 locales and 2,500 paths: 109 MB): an error, one message with the URLs' " +
      "limit; fk dev's redirect warning compared a path with its base and locale's prefix, so never fired there. " +
      "Duplicates kept (valid in the protocol, a search engine ignores them): a Set to drop them cost 1.5 ms in " +
      "50,000. One test now tells a path that needs nothing (the common one) from one to encode or escape: " +
      "50,000 URLs 3.4–4.1 ms, Next 5.4–6.1 ms (five alternating rounds). +292 B gzip with a sitemap (1,171 B), " +
      "mostly the new errors' text.",
    "A page behind a guard (a middleware that sends a visitor with no cookie to the login) was listed with a " +
      "server, though a static build refuses it: now pages() asks for each path behind a middleware as a search " +
      "engine would (a GET, no cookie), its middleware run once, and one that answers (a redirect, a 401) leaves " +
      "it out; one that only gives locals keeps it. The same list with a server and without. A page with no " +
      "middleware above it costs nothing more. +77 B gzip with a sitemap (1,248 B).",
    "Measured against Next.js and Nuxt in production (bench/sitemap/run.ts; OPTIMIZATIONS.md 32.5): fk first in " +
      "all four cases, 1,000 and 50,000 URLs, made on each request and built once (50,000 on each request: 44 " +
      "req/s, Next.js 40, Nuxt 8; built once: 524, 96, 403). On the way: fk's server gzipped only HTML, so a " +
      "sitemap went out as 5.3 MB of XML; now sitemap()'s Response is gzipped on a page's path. +1,321 B gzip " +
      "with a sitemap.",
    "Its bytes, reviewed again (+1,321 B gzip with a sitemap): the alternates' code (each locale's prefix, " +
      "hreflang) was in every server, with locales or not: the build now says whether routes/i18n.ts exists " +
      "(FK_LOCALES) and the bundler drops it without; its four errors' text was in the server in full, where no " +
      "developer reads it: in full in fk dev and in the builds that render (FK_BUILD, set by the static and the " +
      "prerender builds, which run in production), short in a server, as pages()'s is. +987 B (-25%). Tried and " +
      "kept as it was: prerender() pulled in by pages()'s one-path constant (an object written in its place " +
      "put the prerender symbol in the browser's bundle).",
    "The last difference closed: a noindex meta from a layout or a component was seen only by a static build. fk " +
      "dev now reads each page it renders whole (its body under fk.page, a string or its bytes) and warns when a " +
      "sitemap lists one with that meta and no mark in its file, in either order (rendered first, or listed " +
      "first), naming the file to write it in. On the way: fk dev took every page it rendered for a redirect " +
      "(redirects() is any status under 400), so a sitemap would have warned about a 200; only 3xx now. 0 B in " +
      "production (dev-only code at its calls).",
    "Done after it (the three left): with a server, an endpoint's `paths = prerender()` is written once by fk " +
      "build (dist/static, with the headers its GET answered: its content type, a Cache-Control of its own) and " +
      "sent as a file after its middleware, with an ETag (a 304), brotli and gzip copies; `{ only: true }` a 404 " +
      "outside the list, its other methods run, fk dev runs it on each request. Its code is in the server only " +
      "when an endpoint exports `paths` (FK_ENDPOINT_FILES, set by the build): an app without one, byte-identical " +
      "(67,544 B before and after, test/routes-app). prerender()'s list typed by an endpoint's key as by a page's " +
      "(a layout's key an error). The guide: Static pages (Endpoints written once, A sitemap), Deploy (an " +
      "endpoint's GET a file with --static), API routes (a link to it).",
    "The experiments that decide: the docs' sitemap generated from what fk knows, compared with their 60 pages (none " +
      "missing, none extra: no 404, no redirect, no Lab draft that should stay out); the XML checked against the " +
      "protocol's schema; an endpoint prerendered by `fk build --static` and served by a plain file server with " +
      "the right content type; a server app adding a database's paths to fk's list in one line.",
  ],
  frameworks: [
    {
      name: "Next.js (app/sitemap.ts)",
      code: `// app/sitemap.ts: a special route, its entries returned as objects
import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: "https://acme.com/blog", lastModified: new Date(), changeFrequency: "weekly", priority: 0.5 }];
}
// generateSitemaps() splits a large one; app/robots.ts the same way`,
      complaints: [
        "Every URL listed by hand, the routes it already knows included",
        "Cached by default unless it reads a dynamic API: a new post missing until the next build",
        "generateSitemaps() writes the parts but no sitemap index pointing at them",
      ],
    },
    {
      name: "Nuxt (@nuxtjs/sitemap, a module)",
      code: `// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["@nuxtjs/sitemap"],
  site: { url: "https://acme.com" },
  sitemap: { sources: ["/api/__sitemap__/urls"] }, // the dynamic pages: an endpoint returning them
});`,
      complaints: [
        "A module with many options (sources, exclude, include, per-locale sitemaps, chunks) to learn",
        "Dynamic pages need an endpoint of their own that the module calls",
      ],
    },
    {
      name: "SvelteKit (none built in)",
      code: `// src/routes/sitemap.xml/+server.ts: written by hand
export const prerender = true;
export function GET() {
  return new Response(\`<?xml version="1.0"?><urlset …>\${pages.map(…)}</urlset>\`, {
    headers: { "Content-Type": "application/xml" },
  });
}`,
      complaints: [
        "Pages listed and escaped by hand, kept in sync with routes/ by hand (libraries like super-sitemap fill it)",
      ],
    },
    {
      name: "Astro (@astrojs/sitemap, an integration)",
      code: `// astro.config.mjs
export default defineConfig({
  site: "https://acme.com",
  integrations: [sitemap({ filter: (page) => !page.includes("/secret/") })],
});`,
      complaints: [
        "Only static routes: a server-rendered dynamic route's pages are missing",
        "A sitemap-index.xml and a sitemap-0.xml even for a 5-page site",
      ],
    },
  ],
  options: [
    {
      id: "recipe",
      name: "A recipe only: an endpoint written by hand",
      summary: "Nothing new in fk. The docs show `routes/sitemap.xml.ts` returning the XML, the app listing and " +
        "escaping its pages itself, as SvelteKit's users do.",
      code: `// routes/sitemap.xml.ts
const SITE = "https://acme.com";
const PAGES = ["/", "/about", "/docs/introduction" /* … kept in sync by hand */];

export const GET = () =>
  new Response(
    \`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\` +
      PAGES.map((p) => \`<url><loc>\${SITE}\${p}</loc></url>\`).join("") + "</urlset>",
    { headers: { "content-type": "application/xml" } },
  );`,
      pros: ["0 B and nothing to build", "The app decides everything"],
      cons: [
        "No static site can use it: fk build --static refuses an endpoint",
        "Every page listed by hand, and forgotten as pages are added; the locales and the base by hand too",
        "Escaping left to each app",
      ],
      cost: "0 B; a documentation section.",
      scores: { dx: 2, performance: 4, size: 5, effort: 5, familiar: 4, static: 1, complete: 3 },
    },
    {
      id: "pages-and-prerendered-endpoints",
      name: "sitemap() in an endpoint; a static build writes endpoints as files",
      summary: "An endpoint's GET is written as a file by fk build --static, as every page is " +
        "(`routes/sitemap.xml.ts`: `sitemap.xml`; one with parameters lists its paths with prerender(); one with " +
        "no GET is an error naming the " +
        "fix): RSS feeds, robots.txt and JSON files gain it too. `sitemap(site, urls?)` from fk/routes answers the " +
        "XML: absolute URLs of `site` (its origin; fk adds the base), escaped, each page's languages as alternates, " +
        "an entry a path or `{ path, lastmod }`. Its list defaults to `pages()`: every page fk knows (without " +
        "parameters, and each prerender() list's), less the pages whose own code asks not to be indexed or only " +
        "redirects, the same list with a server and without. With a server, `pages()` is the app's to add to (a database's posts); `prerender()` writes " +
        "it once at the build, the app's choice.",
      code: `// routes/sitemap.xml.ts: a static site's whole sitemap
import { sitemap } from "fk/routes";

export const GET = () => sitemap("https://acme.com");

// or, in an app with a server: what only it knows added, built at each request
import { pages, sitemap } from "fk/routes";

export const GET = async () => {
  const posts = await db.posts.all();
  const urls = posts.map((p) => ({ path: \`/posts/\${p.slug}\`, lastmod: p.updated }));
  return sitemap("https://acme.com", [...(await pages()), ...urls]);
};`,
      pros: [
        "A static site gets a sitemap, from one file of two lines",
        "fk's own knowledge used: no page forgotten, the locales and the base right, redirects left out",
        "No new concept: an endpoint and prerender(), as the app already writes them; built per request or once, " +
          "the app's choice and visible in the file (no implicit cache)",
        "Prerendered endpoints serve more than sitemaps: feeds, robots.txt, search indexes, JSON for other sites",
        "The app's own pages added with plain array code, with no option to learn",
      ],
      cons: [
        "noindex is read in the page's own file: from a layout or a component, a static build stops with the fix, " +
          "and a server lists it (filter it there)",
        "The site's origin written in the file (or read from a PUBLIC_ variable): one more line than a server that " +
          "would take it from the request, but the same line for a static site",
      ],
      cost: "Measured: 0 B in the browser; the built server +987 B gzip with a sitemap, +14 B without. The build: " +
        "one GET per endpoint path, after the pages.",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, static: 5, complete: 5 },
      recommended: true,
    },
    {
      id: "automatic",
      name: "Automatic: fk writes sitemap.xml when given the site",
      summary: "`fk build --site https://acme.com` (or a setting) writes `sitemap.xml` from what fk knows, and the " +
        "server answers `/sitemap.xml` the same way, with no file in the app. Pages to leave out and pages to add " +
        "go in options, as Astro's and Nuxt's integrations do.",
      code: `$ fk build --static --site https://acme.com
  dist/sitemap.xml  60 pages

// leaving pages out, adding others: options, somewhere
// sitemap: { exclude: ["/admin/**"], sources: [...] }`,
      pros: ["Nothing to write for a site whose pages are all known", "Familiar to Astro's users"],
      cons: [
        "Implicit: a file the app did not write, served at a path the app did not choose (GUIDELINES: nothing " +
          "implicit)",
        "Every need becomes an option (exclude, include, sources, lastmod), the configuration Nuxt's users find heavy",
        "The database's pages need a hook into fk's generator instead of an array",
        "A flag only the static build takes, while a server needs the same site another way",
      ],
      cost: "0 B in the browser; ~0.7 kB in every built server that has routes/, used or not.",
      scores: { dx: 4, performance: 5, size: 4, effort: 3, familiar: 3, static: 4, complete: 2 },
    },
    {
      id: "reserved-file",
      name: "A reserved file: routes/sitemap.ts",
      summary: "As `routes/i18n.ts` and `routes/session.ts` configure the app's languages and sessions, " +
        "`routes/sitemap.ts` exports `sitemap({ site, exclude, add })`: fk serves `/sitemap.xml` from it and writes " +
        "it in a static build.",
      code: `// routes/sitemap.ts
import { sitemap } from "fk/routes";
export default sitemap({
  site: "https://acme.com",
  exclude: (path) => path.startsWith("/admin"),
  add: async () => (await db.posts.all()).map((p) => \`/posts/\${p.slug}\`),
});`,
      pros: ["One file, written by the app: not implicit", "Works with --static, the file being fk's own"],
      cons: [
        "A third reserved file name, and options (exclude, add) where an endpoint would be plain code",
        "A sitemap's path fixed by fk, and one sitemap only: a second one (images, news) is an endpoint anyway, a " +
          "second way",
        "Prerendered endpoints still missing: a feed or robots.txt has the same need and no answer",
      ],
      cost: "0 B in the browser; ~0.6 kB in the built server, only with the file.",
      scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 3, static: 5, complete: 4 },
    },
  ],
};

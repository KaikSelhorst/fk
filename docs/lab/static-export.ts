// The Lab's study of "A site with no server (GitHub Pages, any static host)": /lab/static-export (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "static-export",
  title: "A site with no server (GitHub Pages, any static host)",
  question: "How does an app of routes/ whose pages are all known at build time become a folder of files any static host " +
    "serves (GitHub Pages, Netlify, S3, a CDN), navigations and all, with no Bun process running?",
  status: "built",
  chosen: "data-by-path-and-static-build",
  criteria: [
    { key: "hosts", label: "Hosts", hint: "where the result can go: a static host, or only a server running Bun" },
    {
      key: "honest",
      label: "No silent loss",
      hint: "what cannot work without a server is said at build time, not found broken in production",
    },
  ],
  notes: [
    "Today: `prerender()` writes each listed page's HTML and its loads' data, but as numbered files (`0.html`, " +
      "`1.json`) with a `manifest.json` that only fk's server reads; a navigation asks for the next page's data at " +
      "the page's own URL with an `x-fk-data` header (src/routes.ts `ask`). A static host ignores headers and " +
      "answers the HTML: on GitHub Pages the first page shows, and the first click breaks. An app with `index.html` " +
      "and no routes/ already works there (`fk build index.html`: files only).",
    "What a static host can do: send a file for a path (`/about` finds `about.html` or `about/index.html` on " +
      "GitHub Pages), a `404.html` for any other path, and nothing else: no headers set per response, no cookies, no " +
      "code before the file. What needs a server, so cannot be in such a site: server functions and endpoints, " +
      "middleware that decides per request (a session, a guard), pages rendered per request (no `prerender`, or " +
      "outside their list), the root sending a reader to their language (Accept-Language), and onResponse's headers.",
    "A project site lives under a path (`https://user.github.io/repo/`): every URL fk writes (its scripts, styles, " +
      "links, data) needs that base, or the site loads nothing. The router's `base` exists; the build's assets and " +
      "the static pages' links would follow it.",
    "Reviewed for its DX before building, five gaps in the first recommendation: (1) a link written by hand " +
      "ignores the base: the router adds it in href() and navigate() only, and treats `<a href=\"/docs/x\">` under " +
      "the base `/fk` as another app's (src/router.ts), so every hand-written link of a project site points at the " +
      "domain's root, these docs' hundreds of them; (2) `prerender()` in every page file, even without parameters, " +
      "is SvelteKit's `prerender = true`, file by file; (3) the file form depends on the host: `posts/x.html` serves " +
      "`/posts/x` on GitHub Pages, Netlify and Cloudflare, not on S3, and `posts/x/index.html` makes GitHub Pages " +
      "redirect `/posts/x` to `/posts/x/`, a round trip on each first visit; (4) brotli and gzip copies are of no " +
      "use on a host that compresses itself; (5) the build cannot tell a header onResponse sets (lost in silence) " +
      "from a guard (the site broken): only the second is an error.",
    "Measured, a prototype (branch static-prototype): data asked for by path (`/docs/x/__fk/2.json`, the server " +
      "answering it too), the router's link hook giving an absolute link the base, the docs rendered page by page " +
      "into a folder under `/fk/` (58 pages, 54 data files, 404.html; the server's side of the base simulated on the " +
      "HTML). Served by a plain file server with GitHub Pages' rules (a file, or path.html, or 404.html), knowing " +
      "nothing of fk, and clicked through in Edge: 10 of 11 pass, no browser error. The header's, the sidebar's and " +
      "a guide's text's links navigate in the app (those the browser makes after a navigation too), each page's data " +
      "a file; a page with parameters (`/fk/lab/file-routing/__fk/7.json`); the back button; a guide opened directly " +
      "hydrates from its file; a path no page has shows 404.html. The one failing: the layout's `<link " +
      "rel=\"stylesheet\" href=\"/style.css\">` has no base. So the base is every absolute URL the app writes (`<a " +
      "href>`, `<link href>`, `<img src>`, `<script src>`, `<form action>`), not links alone.",
    "Measured, the server: a data request recognized by its path costs 5 ns with a check first (the URL ends in " +
      "`.json` and holds `/__fk/`, then the regex), against 18 ns for today's header read; the regex alone, on every " +
      "page's request, would be 130 ns.",
    "Measured, the build: every server-only feature is known when it builds, from what fk already has: server " +
      "functions (the plugin's ids), endpoints and sockets (scanRoutes), sessions (routes/session.ts), a middleware " +
      "that answers (the build runs it: already an error for prerender), a page with parameters and no list: errors; " +
      "onResponse's headers (the build runs it and sees what it sets) and i18n's root redirect: warnings. The docs " +
      "have none: all of it static.",
    "Built: `fk build --static [--base]` and data by path for every app. A bug review found six, each with its " +
      "test: server functions' calls under a base (the browser's fetch had none), a layout's data asked for again on " +
      "every navigation under a router's base (its key with the base in one place, without in another: a locale's " +
      "prefix had it too), hreflang naming the build's localhost, `aria-current` under a locale's prefix, a srcset's " +
      "data: URI split on its commas, a POST taken for a data request. The docs served under /fk by a plain file " +
      "host, clicked through in Edge: 11 of 11, no browser error. The cost: 0 B for a page without a base; +172 B " +
      "gzip for an app with routes/ (data by path ~88, the layout's key ~76; first measured +434, the URL " +
      "attributes' code kept by a constant the minifier did not see through: read where used, it is gone); the " +
      "server the same.",
    "Found on the way: a view transition that never ends in the test browser was the harness's flags " +
      "(`--disable-gpu-vsync`, `--disable-frame-rate-limit`: animations on the compositor never start); with its " +
      "`--frames` option, real frame pacing, every navigation passes. Not fk's: UI tests use `--frames`.",
    "The experiments that decide: the docs site built as a static folder and served by a plain file server " +
      "(Bun.serve of the folder, no fk), under a base (`/fk/`), clicked through in Edge: every navigation, a " +
      "hand-written link, the back button, a 404; the cost of a data request by path for apps with a server (the " +
      "path recognized on each request); how many of an app's features the build can tell are server-only (server(), " +
      "endpoints, middleware that answers, sessions, i18n's redirect) and name in an error, and which only warn " +
      "(onResponse's headers).",
  ],
  frameworks: [
    {
      name: "Next.js (output: \"export\")",
      code: `// next.config.js
module.exports = { output: "export", basePath: "/repo", trailingSlash: true };
// dynamic routes list their params: generateStaticParams()`,
      complaints: [
        "Many features unsupported in export (middleware, cookies, image optimization, ISR, route handlers beyond " +
          "GET); some found at build, some at run time",
        "basePath and trailingSlash set by hand for GitHub Pages; assets break without them",
      ],
    },
    {
      name: "SvelteKit (adapter-static)",
      code: `// svelte.config.js: adapter: adapter({ fallback: "404.html" }), paths: { base: "/repo" }
// src/routes/+layout.ts
export const prerender = true;
// navigation data: /path/__data.json, the same URL form with a server or without`,
      complaints: [
        "Every route must opt in to prerendering (the root layout's prerender = true)",
        "A route that cannot be prerendered fails the build: the message names it",
      ],
    },
    {
      name: "Nuxt (nuxi generate)",
      code: `// NITRO_PRESET=github_pages nuxi generate: .nojekyll and 404.html written
// app.baseURL: "/repo/"; each page's data as _payload.json beside it`,
      complaints: ["A preset per host to know about", "Server routes silently missing from the generated site"],
    },
    {
      name: "Astro",
      code: `// static by default; for a project site:
// astro.config: site: "https://user.github.io", base: "/repo"
// .github/workflows: withastro/action builds and deploys`,
      complaints: ["Static by default, a server an adapter away: the opposite default of a full-stack app"],
    },
  ],
  options: [
    {
      id: "data-by-path-and-static-build",
      name: "Data by path for every app, and fk build --static",
      summary: "A navigation asks for a route's data at a path of its own (`/posts/x/__fk/1.json`: the page's path, the " +
        "route's id, under the prefix fk already keeps), not with a header: fk's server answers it as today, and a " +
        "static host finds a file there. `fk build --static` writes a folder any static host serves: every page is " +
        "static by the flag itself (a page without parameters writes nothing more; one with parameters lists its " +
        "paths, or the build names it and asks), each page as `posts/x.html` (no redirect on GitHub Pages, Netlify, " +
        "Cloudflare; S3 told in the guide), each data file at the path the router asks, the error page as " +
        "`404.html`, no brotli or gzip copies (the host compresses). `--base /repo/` for a project site, and inside " +
        "the app an absolute path is the app's own: `<a href=\"/docs/x\">` gets the base as it renders, on the " +
        "server and in the browser, as navigate() already does, so the app's code does not know where it is " +
        "published (another app on the same origin is a full URL). What needs a server is a build error naming it " +
        "and the fix (a server function, an endpoint, a middleware that answers when the build renders, sessions); " +
        "what would be lost in silence is a warning (onResponse's headers, with the host's way to set them).",
      code: `$ fk build --static --base /fk/
  dist/index.html, dist/docs/reactivity.html, … (32 pages)
  dist/docs/reactivity/__fk/2.json, …
  dist/404.html
fk build --static: 34 pages, a folder for any static host

# .github/workflows/pages.yml: bunx fk build --static --base /fk/, then upload dist/`,
      pros: [
        "These docs, and any content site, on GitHub Pages, Netlify, S3 or a CDN",
        "One way to ask for data: a path, the same with a server (a CDN can keep it by URL too)",
        "No file to write per page: the flag makes them static, only a page with parameters lists them",
        "The app's links the same at a domain's root or under /repo/",
        "Nothing lost in silence: server-only features an error, lost headers a warning",
      ],
      cons: [
        "Changes the data request's URL for every app (no users yet)",
        "Changes what an absolute link means under a base for every app: another app on the same origin needs its " +
          "full URL",
        "A flag to know (`--static`), as SvelteKit's adapter or Next's output",
      ],
      cost: "Estimate: ~0 B in the browser (a URL built instead of a header set); the build's static step already " +
        "renders the pages",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, hosts: 5, honest: 5 },
      recommended: true,
    },
    {
      id: "static-build-only",
      name: "fk build --static, the header kept for apps with a server",
      summary: "The same folder, but only a static build's router asks for data by path; an app with a server keeps the " +
        "`x-fk-data` header.",
      code: "// the router: if (process.env.FK_STATIC) fetch(dataPath) else fetch(path, { headers: { \"x-fk-data\": id } })",
      pros: ["Nothing changes for apps with a server"],
      cons: ["Two ways to ask for data, two to test", "A CDN in front of a server still cannot keep data by URL"],
      cost: "Estimate: ~20 B more in a static build's bundle",
      scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, hosts: 5, honest: 5 },
    },
    {
      id: "spa-fallback",
      name: "A single-page fallback (no prerendered data)",
      summary: "The static folder has the pages' HTML, and a navigation renders the next page in the browser, its data " +
        "fetched from wherever the app says; `404.html` boots the app for any path.",
      code: "// 404.html = the app's shell; every path renders in the browser",
      pros: ["Any route, listed or not"],
      cons: [
        "Loads run where? A load is the server's: here it would have to become a fetch to some API",
        "Search engines and first paint lose the HTML of every page not prerendered",
      ],
      cost: "Estimate: the loads rewritten as browser fetches",
      scores: { dx: 2, performance: 3, size: 4, effort: 2, familiar: 3, hosts: 5, honest: 2 },
    },
    {
      id: "guide-only",
      name: "A guide: deploy where Bun runs",
      summary: "No static output: the guide shows a Dockerfile and a host that runs Bun (Fly.io, Railway, Render, a VPS); " +
        "GitHub Pages only for apps with index.html.",
      code: "FROM oven/bun:1.4 … CMD [\"bun\", \"dist/server.js\"]",
      pros: ["Nothing to build", "Every feature works, server functions and sessions"],
      cons: ["A content site pays for a server it does not need", "These docs cannot live on GitHub Pages"],
      cost: "0",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 4, hosts: 2, honest: 5 },
    },
  ],
};

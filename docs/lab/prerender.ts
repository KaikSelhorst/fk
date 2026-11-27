// The Lab's study of "Static pages": /lab/prerender (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "prerender",
  title: "Static pages",
  question: "How does an app write some of its pages to files at build time (a blog's posts, an about page), served as they " +
    "are with no render per request, and still navigated in the app?",
  status: "built",
  chosen: "function",
  criteria: [
    {
      key: "coverage",
      label: "Coverage",
      hint: "every page meant to be static is written, a page with no link to it included",
    },
    { key: "mix", label: "Mixed", hint: "static and server-rendered pages in one app, chosen page by page" },
  ],
  notes: [
    "Two questions every framework answers: where a page is said to be static (in its route, or in the app's " +
      "config), and how a route with parameters gets its list (a function that returns it, or a crawler that follows " +
      "the links from the home).",
    "A page's HTML is not enough: a navigation in the app asks the server for the page's load (`x-fk-data`). Each " +
      "static page also writes its load's JSON next to its HTML, or every navigation to it still needs a server. " +
      "Every framework does it (Next.js's RSC payload, SvelteKit's __data.json, Nuxt's _payload.json, React Router's " +
      ".data).",
    "No incremental regeneration (Next.js's revalidate, Nuxt's isr/swr): it is a cache kept by the framework, with " +
      "a time, which fk does not do by itself. A static page changes with the next build; a page whose data changes " +
      "more often is rendered on each request.",
    "A parameter outside the list is rendered on each request, as any page (a post published after the build is " +
      "there before the next one; a slug that does not exist is its load's 404); `{ only: true }` makes the list all " +
      "there is (a 404 for any other), for a closed set. fk dev renders every page and warns once of a path outside " +
      "a list.",
    "Built: the files go into dist/static/, not dist/client/ (served before any route): fk's server sends a static " +
      "page after the middleware of its folders, so its guards and onResponse headers hold as for a rendered page " +
      "(Next.js's model; SvelteKit and Astro run their hooks at build time only, and lose their headers on static " +
      "pages). A page behind a guard is a build error: the build renders with no user, and a middleware that answers " +
      "then would make the page public.",
    "The browser's bundle stays the same: a navigation asks for the data as before, and the server answers from " +
      "the file. A page of 300 items: 10,456 requests per second from its file, 5,084 rendered (p99 11.8 against " +
      "24.5 ms).",
  ],
  frameworks: [
    {
      name: "Next.js (App Router)",
      code: `// app/posts/[slug]/page.tsx: static unless it reads something per request
export async function generateStaticParams() {
  return (await db.posts()).map((p) => ({ slug: p.slug }));
}
export const dynamicParams = false; // a slug outside the list: 404
export const revalidate = 60;       // regenerated at most each minute (ISR)`,
      complaints: [
        "Static or dynamic decided by the build from what the page reads: a cookies() call deep in a component " +
          "turns it dynamic, silently",
        "`dynamic`, `revalidate`, `fetchCache`: configuration exports and a cache whose rules change between versions",
        "ISR needs a platform that keeps its cache (Vercel, or a custom cache handler)",
      ],
    },
    {
      name: "SvelteKit",
      code: `// routes/posts/[slug]/+page.server.ts
export const prerender = true; // inherited from a layout too
export const entries = async () => (await db.posts()).map((p) => ({ slug: p.slug }));
// svelte.config.js: kit.prerender.entries = ["*"], crawl: true`,
      complaints: [
        "A page with no link to it is missed unless entries() lists it",
        "A broken link found while crawling fails the build (handleHttpError to change it)",
        "`prerender` cannot be used with form actions on the same page",
      ],
    },
    {
      name: "Nuxt",
      code: `// nuxt.config.ts: by path, not in the page
export default defineNuxtConfig({
  routeRules: { "/blog/**": { prerender: true }, "/": { prerender: true } },
  nitro: { prerender: { crawlLinks: true, routes: ["/sitemap.xml"] } },
});`,
      complaints: [
        "The config and the pages drift apart: a route renamed keeps its old rule",
        "Payload files and the crawler's misses are hard to debug",
      ],
    },
    {
      name: "Astro",
      code: `// src/pages/posts/[slug].astro: static by default
export async function getStaticPaths() {
  return (await db.posts()).map((p) => ({ params: { slug: p.slug }, props: { post: p } }));
}
// with a server adapter, a page opts out: export const prerender = false;`,
      complaints: [
        "getStaticPaths runs its queries once for every page, the props of all posts held in memory",
        "Mixing static and server pages needs an adapter and per-page flags",
      ],
    },
    {
      name: "React Router v7",
      code: `// react-router.config.ts: one function for the whole app
export default {
  async prerender({ getStaticPaths }) {
    return [...getStaticPaths(), ...(await db.posts()).map((p) => \`/posts/\${p.slug}\`)];
  },
} satisfies Config;`,
      complaints: [
        "The list is far from the routes: paths written by hand, untyped",
        "Everything listed is static, the rest rendered: no per-route view",
      ],
    },
  ],
  options: [
    {
      id: "crawl",
      name: "A crawler only",
      summary: "`fk build --prerender` renders `/` and every same-site link it finds, as HTML files with their loads' JSON " +
        "(SolidStart's and Nuxt's crawlLinks).",
      code: `fk build --prerender
# dist/client/index.html, dist/client/posts/signals/index.html (+ its load's JSON), …`,
      pros: ["Nothing to write in the app", "The links are the list: what users can reach is written"],
      cons: [
        "A page with no link to it is missed (a landing page, a post only in the sitemap)",
        "All static or none: a page that must render per request is crawled too",
      ],
      cost: "build time only; the browser's bundle the same",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 3, coverage: 2, mix: 1 },
    },
    {
      id: "config",
      name: "In the build's options",
      summary: "The paths, or patterns, given to fk build (a list or a function), as React Router and Nuxt do.",
      code: `// fk.config.ts
export default {
  prerender: async () => ["/", "/about", ...(await db.posts()).map((p) => \`/posts/\${p.slug}\`)],
};`,
      pros: ["Every static page in one place", "Exact: what is listed is written"],
      cons: [
        "A config file fk does not have today",
        "Far from the route: a renamed route keeps its old path, untyped strings",
      ],
      cost: "build time only; a config file",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4, coverage: 4, mix: 4 },
    },
    {
      id: "per-route",
      name: "Per route, a flag and its entries",
      summary: "A route file exports `prerender = true` and, with parameters, `entries()` (SvelteKit).",
      code: `// routes/posts/[slug].tsx
export const prerender = true;
export const entries = async () => (await db.posts()).map((p) => ({ slug: p.slug }));`,
      pros: ["Decided by the page itself", "Static and server pages mixed", "Familiar from SvelteKit"],
      cons: [
        "Two exports that must agree, and a flag TypeScript does not check (`prerender = 1`, `entrie`)",
        "Needs file-based routing",
      ],
      cost: "build time only; the browser's bundle the same (the plugin drops them, as `load`)",
      scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 5, coverage: 5, mix: 5 },
    },
    {
      id: "function",
      name: "Per route, prerender() with its list",
      summary: "A route file exports `prerender()` from fk/routes, with no argument for a page without parameters, or with " +
        "a function that lists them, typed by the route's own parameters. `fk build --crawl` adds what the links " +
        "reach.",
      code: `// routes/about.tsx
export const paths = prerender();

// routes/posts/[slug].tsx
export const paths = prerender(async () => (await db.posts()).map((p) => ({ slug: p.slug })));
//                                                          ^ { slug: string }, checked
export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);`,
      pros: [
        "One export, typed: a missing or misspelled parameter is a type error",
        "An imported function, as server() and cookies(): no flag, no directive",
        "Decided by the page: static and server pages mixed, a slug outside the list rendered by the server",
        "The crawler as an extra, for what no list names",
      ],
      cons: [
        "Needs file-based routing (a server of one's own lists paths to the build instead)",
        "A new name to learn, where SvelteKit users expect a flag",
      ],
      cost: "build time only; the browser's bundle the same (the plugin drops it, as `load`)",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, coverage: 5, mix: 5 },
      recommended: true,
    },
  ],
};

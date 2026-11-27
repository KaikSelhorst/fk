// The Lab: the features under study and their implementation options, to
// compare before one is chosen. Each option: how an app would write it,
// what it gives and costs, and a score per criterion (1–5, higher is better;
// estimates until built and measured). Add a feature here and it shows.

export type Criterion = "dx" | "performance" | "size" | "effort" | "familiar";

export interface CriterionInfo {
  key: string;
  label: string;
  hint: string;
}

export const CRITERIA: (CriterionInfo & { key: Criterion })[] = [
  { key: "dx", label: "DX", hint: "how little an app writes and has to know" },
  { key: "performance", label: "Performance", hint: "speed at runtime, server and browser" },
  { key: "size", label: "Size", hint: "what an app carries (higher: smaller)" },
  { key: "effort", label: "Effort", hint: "how much there is to build (higher: less)" },
  { key: "familiar", label: "Familiar", hint: "how close to what developers know" },
];

export interface Option {
  id: string;
  name: string;
  summary: string;
  code: string;
  pros: string[];
  cons: string[];
  /** what it costs, as estimated or measured */
  cost: string;
  /** every criterion's score, the feature's own included */
  scores: Record<Criterion, number> & Record<string, number>;
  recommended?: boolean;
}

/** How a framework does it today. */
export interface Prior {
  name: string;
  code: string;
  /** what its users complain about most (issues, discussions) */
  complaints: string[];
}

export interface Feature {
  slug: string;
  title: string;
  question: string;
  status: "studying" | "decided" | "built";
  /** the option chosen, once decided */
  chosen?: string;
  /** criteria that only matter for this feature, after the common ones */
  criteria?: CriterionInfo[];
  /** what holds whichever option is chosen */
  notes?: string[];
  /** how other frameworks do it today, and what their users complain about */
  frameworks?: Prior[];
  options: Option[];
}

export const FEATURES: Feature[] = [
  {
    slug: "file-routing",
    title: "File-based routing and route data",
    question: "How does an app declare its pages and the data each one needs?",
    status: "built",
    chosen: "load",
    options: [
      {
        id: "load",
        name: "Route files with a load export",
        summary: "A file per route; `load` runs on the server before the page renders, its result is the page's props. `layout.tsx` is a reserved name: a folder's layout, never a page.",
        code: `// routes/layout.tsx        →  wraps every page (children)
// routes/index.tsx         →  /
// routes/posts/[slug].tsx  →  /posts/[slug]
// routes/[...rest].tsx     →  anything else (a 404)
// a page at /layout: routes/layout/index.tsx

// routes/posts/[slug].tsx
export const load = ({ params }) => db.post(params.slug);

export default (p: { data: Post }) => (
  <article>
    <title>{p.data.title}</title>
    <h1>{p.data.title}</h1>
  </article>
);`,
        pros: ["No route table to keep", "Data and page side by side, typed", "Known from SvelteKit and Remix"],
        cons: ["The page waits for its data (no streaming per part unless load returns promises)", "A build step to scan the files"],
        cost: "~1 kB gzip of route manifest and loader glue in the browser",
        scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 5 },
        recommended: true,
      },
      {
        id: "resource",
        name: "Route files, data in the component",
        summary: "A file per route; data stays a `resource` in the component, streamed by its Suspense as today.",
        code: `// routes/posts/[slug].tsx
export default () => {
  const p = params<"/posts/[slug]">();
  const post = resource(() => p.value.slug, getPost);
  return <Suspense fallback={<Spinner />}><Post post={post.value} /></Suspense>;
};`,
        pros: ["Nothing new to learn: today's resource", "Streams each part as its data arrives", "Smallest"],
        cons: ["Data fetched where it is rendered: waterfalls in nested layouts", "The fetch code runs in the browser too (an API to call)"],
        cost: "~0.4 kB gzip (the file router only)",
        scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 3 },
      },
      {
        id: "code",
        name: "Routes in code, a loader prop",
        summary: "Keep `<Route>` in JSX and add `loader`, run before the route renders (on the server first).",
        code: `<Router>
  <Route path="/posts/[slug]" component={Post}
         loader={({ params }) => getPost(params.slug)} />
</Router>

const Post = () => {
  const post = useLoaderData<typeof getPost>();
  return <h1>{post.value.title}</h1>;
};`,
        pros: ["No file scanning, no build step", "Works in apps that already use fk/router"],
        cons: ["A route table to maintain", "Loaders far from their page"],
        cost: "~0.5 kB gzip in fk/router",
        scores: { dx: 3, performance: 4, size: 4, effort: 5, familiar: 4 },
      },
    ],
  },
  {
    slug: "api-routes",
    title: "API routes",
    question: "How does an app answer HTTP requests that are not pages: JSON for its own code, a mobile app, a webhook?",
    status: "built",
    chosen: "methods-and-router",
    criteria: [
      { key: "types", label: "Typed calls", hint: "the browser's call typed from the route, with no code of its own" },
      { key: "web", label: "Web standard", hint: "plain Request in, Response out: code and knowledge carry over to other servers" },
    ],
    notes: [
      "The same paths as pages: `[slug]`, `[...rest]`, folders; a file is never in the browser's bundle.",
      "A method the file does not answer gets 405 with an `Allow` header; `HEAD` comes from `GET`.",
      "A write (`POST`, `PUT`, `PATCH`, `DELETE`) from another site is refused by its `Origin`, with a list of sites to allow per route: SvelteKit's all-or-nothing switch is a frequent complaint.",
      "Nothing is cached unless the route says so: Next.js's cached `GET` (13–14) is the most cited complaint about its route handlers.",
    ],
    frameworks: [
      {
        name: "Next.js (App Router)",
        code: `// app/api/posts/[slug]/route.ts
export async function POST(request: Request, { params }) {
  const { slug } = await params;
  return Response.json(await db.like(slug));
}`,
        complaints: [
          "`GET` handlers were cached by default in 13–14 (built once, served stale); 15 changed the default",
          "Every file is `route.ts`: an editor full of tabs with one name",
          "A `route.ts` and a `page.tsx` cannot share a folder",
          "`params` became a Promise in 15",
          "The Pages Router's `pages/api` used Node's `req`/`res`: two APIs for one thing in the same app",
          "No typed client: the browser's `fetch` knows nothing of the handler",
        ],
      },
      {
        name: "SvelteKit",
        code: `// src/routes/api/posts/[slug]/+server.ts
import { json } from "@sveltejs/kit";

export const POST = async ({ params }) => json(await db.like(params.slug));`,
        complaints: [
          "`+server.ts`, `+page.ts`, `+page.server.ts`, `+layout…`: many files with `+` names in each folder",
          "Cross-site `POST`s refused with 403 by the CSRF check, for long only switchable for the whole app (`csrf.checkOrigin`)",
          "No typed `fetch` for endpoints",
          "Form actions and a `+server.ts` `POST` in one folder: unclear which answers",
        ],
      },
      {
        name: "Nuxt (Nitro)",
        code: `// server/api/posts/[slug].post.ts
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, "slug");
  return db.like(slug);
});`,
        complaints: [
          "h3's `event` and its helpers (`readBody`, `getQuery`, `getRouterParam`) instead of `Request`/`Response`",
          "Auto-imports: `defineEventHandler` comes from nowhere, and what runs where is hard to tell",
          "The typed `$fetch` over every route slows the editor in large apps (\"excessively deep\" type errors)",
          "`server/` apart from `pages/`: two trees to keep in step",
        ],
      },
      {
        name: "SolidStart",
        code: `// src/routes/api/posts/[slug].ts
export async function POST({ params }) {
  return Response.json(await db.like(params.slug));
}`,
        complaints: [
          "Breaking changes between versions (onto Vinxi, then off it), with the docs behind",
          "Less documented than its server functions, which the docs push first",
        ],
      },
      {
        name: "Remix / React Router 7",
        code: `// app/routes/api.posts.$slug.ts (a resource route)
export async function action({ request, params }) {
  if (request.method !== "POST") throw new Response(null, { status: 405 });
  return Response.json(await db.like(params.slug));
}`,
        complaints: [
          "`loader` for `GET`, one `action` for every other method: a switch on `request.method`",
          "Flat file names with dots and `$` (`api.posts.$slug.ts`)",
          "A \"resource route\" is a route without a component: the idea surprises newcomers",
          "The move from Remix to React Router 7 renamed and moved things",
        ],
      },
      {
        name: "Astro",
        code: `// src/pages/api/posts/[slug].ts
export const prerender = false;

export const POST: APIRoute = async ({ params }) => Response.json(await db.like(params.slug));`,
        complaints: [
          "Endpoints are built once into files unless they opt out (`prerender = false`) or the site renders on the server",
          "An adapter is needed for anything at request time",
          "A dynamic `GET` endpoint in a static site needs `getStaticPaths`",
        ],
      },
      {
        name: "Hono / Express",
        code: `const app = new Hono();

app.post("/api/posts/:slug", async (c) => c.json(await db.like(c.req.param("slug"))));`,
        complaints: [
          "Routes in code, not files: a large app splits its routers by hand",
          "Express 4 did not catch errors of async handlers (fixed in 5), and uses Node's `req`/`res`",
          "Hono's typed client slows the editor with many routes (its docs advise compiling the types first)",
        ],
      },
      {
        name: "Bun.serve (what fk runs on)",
        code: `Bun.serve({
  routes: {
    "/api/posts/:slug": { POST: async (req) => Response.json(await db.like(req.params.slug)) },
  },
});`,
        complaints: [
          "Every route in one object: no files, no folders",
          "No middleware: a check shared by routes (a session, a header) wraps each handler by hand",
        ],
      },
    ],
    options: [
      {
        id: "methods",
        name: "Method exports",
        summary: "A file in `routes/` that exports `GET`, `POST`, `PUT`, `PATCH` or `DELETE` (and no component) answers that path: `({ request, params }) => Response`, the `load`'s arguments (Next.js, SvelteKit, SolidStart, Astro).",
        code: `// routes/api/posts/[slug].ts
export const GET = ({ params }) => Response.json(db.post(params.slug));

export const POST = async ({ params, request }) => {
  const user = await session(request);
  if (!user) return new Response(null, { status: 401 });
  return Response.json(await db.like(params.slug, user));
};`,
        pros: [
          "One function per method: no switch",
          "Plain `Request` and `Response`: what Bun, Deno, Workers and Next.js use",
          "Any file name: `routes/api/posts/[slug].ts`, not `route.ts` or `+server.ts`",
          "The arguments of `load`: one thing to learn",
        ],
        cons: ["A path that is a page and an endpoint needs two files (or a folder for the API)", "Untyped `fetch` in the browser, unless typed calls are added"],
        cost: "0 kB in the browser; the server's router learns one kind of file",
        scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 5, types: 3, web: 5 },
      },
      {
        id: "file-method",
        name: "Method in the file name",
        summary: "`likes.post.ts`, `likes.get.ts`: one file per method, its default export the handler (Nuxt).",
        code: `// routes/api/posts/[slug].post.ts
export default async ({ params }) => Response.json(await db.like(params.slug));`,
        pros: ["One handler per file, the method visible in the file tree"],
        cons: ["Many files for one resource", "A naming convention to learn, far from Next.js and SvelteKit"],
        cost: "0 kB in the browser",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3, types: 3, web: 4 },
      },
      {
        id: "resource",
        name: "Resource routes (load and action)",
        summary: "A route file with `load` and no component answers `GET` with its data as JSON; an `action` answers the other methods (Remix's resource routes).",
        code: `// routes/api/posts/[slug].ts
export const load = ({ params }) => db.post(params.slug);

export const action = async ({ request, params }) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  return db.like(params.slug);
};`,
        pros: ["Reuses `load`, which fk already has: the least to build", "Returns data, not a Response: fk serializes it"],
        cons: ["A switch on `request.method` in `action` (Remix's most cited complaint)", "Headers and statuses need a Response anyway"],
        cost: "0 kB in the browser",
        scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3, types: 3, web: 3 },
      },
      {
        id: "router",
        name: "Mount a router",
        summary: "`routes/api/[...rest].ts` exports `fetch`: a Hono app's, or any function from a Request to a Response; fk hands it every request under that path, of any method (`default` stays a page's component).",
        code: `// routes/api/[...rest].ts
import { Hono } from "hono";

const app = new Hono().basePath("/api");
app.post("/posts/:slug", async (c) => c.json(await db.like(c.req.param("slug"))));

export const fetch = app.fetch;`,
        pros: ["Hono's middleware, validators and typed client", "An existing API moves in as it is"],
        cons: ["Two routing systems in one app", "Another dependency to learn and keep"],
        cost: "0 kB in fk; the router's own size on the server (Hono ~14 kB)",
        scores: { dx: 4, performance: 4, size: 5, effort: 5, familiar: 4, types: 5, web: 4 },
      },
      {
        id: "methods-and-router",
        name: "Method exports, and a router when it grows",
        summary: "Both, each file choosing: a file that exports `GET`, `POST`… answers its path; a catch-all that exports `fetch` hands its whole path to a router. An API starts as method files, and one that grows, or that will leave the app, lives in a Hono app mounted in one line, which moves to its own project unchanged.",
        code: `// routes/api/health.ts: a method file, for the small things
export const GET = () => Response.json({ ok: true });

// api/app.ts: the API, in Hono, with nothing of fk in it
export const app = new Hono().basePath("/api");
app.post("/posts/:slug", async (c) => c.json(await db.like(c.req.param("slug"))));

// routes/api/[...rest].ts: mounted in the app
import { app } from "../../api/app";
export const fetch = app.fetch;

// later, its own project: the same app.ts, served by Bun
export default app; // bun run api/app.ts`,
        pros: [
          "The small case stays small: a file and a function, no router to learn",
          "The large case gets Hono's middleware, validators and typed client",
          "The way out is planned: the mounted app has no import of fk, it moves to its own server as it is",
          "The Request reaches the app unchanged (its path keeps `/api`): the same URLs before and after the move, behind the same origin",
          "The most specific file wins, as for pages: a method file next to the catch-all answers its own path",
        ],
        cons: [
          "Two ways to write an endpoint: the docs say when to use which",
          "The mounted app's middleware does not run for method files (and the reverse)",
          "Moved to another origin, the app needs CORS, and the browser's URLs change unless a proxy keeps `/api`",
        ],
        cost: "0 kB in the browser; fk's router learns `fetch` besides the method exports; Hono's own size on the server, only when used",
        scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 5, types: 4, web: 5 },
        recommended: true,
      },
      {
        id: "negotiate",
        name: "Page and endpoint in one file",
        summary: "A page's file may export `GET`, `POST`…; a request that does not ask for HTML (its `Accept`) gets the handler, a browser gets the page (SvelteKit allows `+server.ts` next to `+page`).",
        code: `// routes/posts/[slug].tsx
export const load = ({ params }) => db.post(params.slug);
export const POST = async ({ params }) => Response.json(await db.like(params.slug));

export default (p) => <h1>{p.data.title}</h1>;`,
        pros: ["One file per resource, page and API"],
        cons: ["Which one answers depends on a header: hard to see and to debug", "Mixes page and API code, and their errors"],
        cost: "0 kB in the browser",
        scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 2, types: 3, web: 5 },
      },
    ],
  },
  {
    slug: "typed-routes",
    title: "Typed routes, links and calls",
    question: "How does a change to a route (its file renamed, a parameter renamed, what its GET returns) become a type error at every link and fetch that depends on it, wherever it is?",
    status: "built",
    chosen: "registry",
    criteria: [
      { key: "breaks", label: "Breaks callers", hint: "a route renamed, a parameter renamed or a return changed is an error at every call" },
      { key: "editor", label: "Editor speed", hint: "type checking stays fast with hundreds of routes (measured)" },
    ],
    notes: [
      "TypeScript does not see file names: whatever is chosen, something writes the routes' types from `routes/`, which the CLI already reads for `.fk/server.ts`.",
      "The types must exist for `tsc` in CI, where nothing ran: SvelteKit has `svelte-kit sync`, React Router `typegen`. fk needs no command of its own: `fk build` (63 ms for the blog) writes them, so CI runs `fk build && tsc`.",
      "Nothing reaches the browser's bundle but what a call needs; a helper is its own entry point, nothing for apps without it.",
      "Data crosses as JSON: a `Date` arrives as a string, a `Map` as `{}`. The caller's type is the JSON of the return (`Json<T>`), not the return itself.",
      "A handler returning a `Response` has no typed body; returning data is what types the call.",
      "A request body typed with no check is a lie: it is `unknown` unless a validator gives its type (Hono's `zValidator`).",
      "Errors are Responses, not an fk format: `error(body, status)` is `Response.json` with a status, `redirect(to)` a 302; a load or an endpoint returns or throws them. TypeScript does not type what is thrown: an error's body is typed for the caller when it is returned.",
      "Built: `<A href params>` (TanStack Router's Link was the one liked most), `navigate(to, { params })`, `href()`, `LoadArgs<key>`, `PageProps<typeof load>`, `fk/api`. A literal path is checked against the pages' patterns; a string built at runtime is not. A key renamed is an error that lists the keys there are.",
      "Measured (`bun bench/types/run.ts`): `tsc` over N endpoints and N typed calls (one GET each, a parameter, a JSON return), check time at 100 / 500 / 2,000 routes: a generated map 0.02 / 0.21 / 2.5 s; nested RPC types 0.03 / 0.50 / 7.2 s; URL strings matched against patterns 0.04 / 0.81 / 18.1 s (32 million type instantiations, every call tried against every route).",
    ],
    frameworks: [
      {
        name: "Next.js (typed routes)",
        code: `// next.config.ts: typedRoutes: true
import type { Route } from "next";

<Link href={\`/posts/\${slug}\`}>…</Link>          // checked against the app's paths
export default async function Page(props: PageProps<"/posts/[slug]">) {}`,
        complaints: [
          "Experimental for years (13 to 15): links only, a string built at runtime needs `as Route`",
          "The types are written by `next dev` or `next build` (`next typegen` came later): CI type checks failed without them",
          "A route handler's return is not typed at the `fetch` that calls it",
        ],
      },
      {
        name: "SvelteKit (./$types)",
        code: `// src/routes/posts/[slug]/+page.server.ts
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ params }) => db.post(params.slug); // slug: string`,
        complaints: [
          "`./$types` is a virtual folder (`rootDirs`): editors and tools that do not follow it show errors",
          "After a rename the types lag until `svelte-kit sync` or the dev server runs again",
          "Typed inside the route only: a `fetch(\"/api/…\")` elsewhere knows nothing of it (links typed only recently, with `resolve()`)",
        ],
      },
      {
        name: "React Router 7 (+types)",
        code: `// app/routes/post.tsx
import type { Route } from "./+types/post";

export const loader = ({ params }: Route.LoaderArgs) => db.post(params.slug);
<Link to={href("/posts/:slug", { slug })} />`,
        complaints: [
          "A `typegen` step and a `.react-router/` folder in `rootDirs`",
          "Routes declared in `routes.ts` and in files: two places to keep in step",
          "Resource routes' returns are not typed at a `fetch` elsewhere",
        ],
      },
      {
        name: "Nuxt (typed $fetch)",
        code: `// server/api/posts/[slug].get.ts returns { title, likes }
const post = await $fetch(\`/api/posts/\${slug}\`); // { title: string; likes: number }`,
        complaints: [
          "\"Type instantiation is excessively deep\" and a slow editor in large apps: every URL is matched against every route",
          "Parameters are part of a string: renaming `[slug]` to `[id]` breaks nothing at the call",
          "The body is untyped unless validated by hand",
        ],
      },
      {
        name: "TanStack Router / Start",
        code: `// src/routes/posts.$slug.tsx (createFileRoute's path rewritten by its generator)
export const Route = createFileRoute("/posts/$slug")({
  loader: ({ params }) => db.post(params.slug),
});

<Link to="/posts/$slug" params={{ slug }} />`,
        complaints: [
          "`routeTree.gen.ts` committed and rewritten by a watcher; the path string inside each file kept in step by it",
          "The most complete types (params, search, loaders) and the slowest editor with many routes",
          "A large API to learn: `createFileRoute`, `createRootRoute`, route options for everything",
        ],
      },
      {
        name: "Hono RPC",
        code: `const route = app.get("/api/posts/:slug", (c) => c.json(db.post(c.req.param("slug"))));
export type AppType = typeof route;

const client = hc<AppType>("/");
const post = await (await client.api.posts[":slug"].$get({ param: { slug } })).json();`,
        complaints: [
          "Types flow only through chained routes (`app.get(…).post(…)`): routes added on separate lines are lost",
          "The editor slows with many routes; its docs advise compiling the types before use",
          "Calls look like the URL turned into properties (`client.api.posts[\":slug\"]`)",
        ],
      },
      {
        name: "tRPC",
        code: `const appRouter = router({ post: publicProcedure.input(z.string()).query(({ input }) => db.post(input)) });

const post = await trpc.post.query(slug);`,
        complaints: [
          "Procedures, not URLs: nothing to call from curl, a mobile app or another language without its client",
          "A router, a context and a client to set up before the first call",
        ],
      },
    ],
    options: [
      {
        id: "registry",
        name: "A generated map, typed href() and api",
        summary: "`fk dev` and `fk build` write `.fk/routes.d.ts` (and `fk-env.d.ts`, which brings it in): one entry per file, keyed by the file's own path (`\"/posts/[slug]\"`), with its kind and module; the parameters come from the key. `LoadArgs<\"/posts/[slug]\">`, `<A href params>`, `navigate`, `href` and `api.get` look the key up.",
        code: `// routes/api/posts/[slug].ts
export const GET = async ({ params, request }: HandlerArgs<"/api/posts/[slug]">) => {
  if (!(await sessions.get(request))) return error({ code: "AUTH" }, 401);
  return db.post(params.slug);
};

// anywhere
import { api } from "fk/api";
const res = await api.get("/api/posts/[slug]", { params: { slug } });
if (res.status === 401) (await res.json()).code; // "AUTH"
const post = await res.json(); // { title: string; likes: number }
<A href="/posts/[slug]" params={{ slug }}>{post.title}</A>;

// [slug].ts renamed to [id].ts: every one of these is an error`,
        pros: [
          "The key is the file's path: nothing to translate, a rename breaks every call by name",
          "Parameters, data and returns typed from one place",
          "The fastest to check (a lookup per call): 2.5 s for 2,000 routes and calls",
          "Plain URLs underneath: curl and other clients call the same endpoints",
        ],
        cons: [
          "A generated file: CI runs `fk build` before `tsc`",
          "The route's own key written in its file (`LoadArgs<\"/posts/[slug]\">`), checked by the map",
        ],
        cost: "measured: fk/api 0.39 kB gzip, on its own; fk/router +79 B (a key's parameters filled); the core the same",
        scores: { dx: 5, performance: 5, size: 4, effort: 3, familiar: 4, breaks: 5, editor: 5 },
        recommended: true,
      },
      {
        id: "per-route",
        name: "Types per route file",
        summary: "A generated `./$types` beside each route (SvelteKit, React Router 7): the file imports its own params and data, with no key to write.",
        code: `// routes/posts/[slug].tsx
import type { Load } from "./$types";

export const load: Load = ({ params }) => db.post(params.slug); // slug: string`,
        pros: ["Nothing to write in the route but the import", "Cheap to check: each file sees only its own types"],
        cons: [
          "A virtual folder through `rootDirs`: one more thing in the tsconfig, and tools that do not follow it",
          "Links and fetches elsewhere stay untyped: the change still breaks a call far away at runtime",
        ],
        cost: "types only",
        scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, breaks: 2, editor: 5 },
      },
      {
        id: "rpc",
        name: "An RPC client",
        summary: "A proxy client whose properties follow the URL (Hono's `hc`): `client.api.posts[\":slug\"].$get({ param: { slug } })`, typed from a generated tree.",
        code: `import { client } from "fk/client";

const post = await client.api.posts[":slug"].$get({ param: { slug } });`,
        pros: ["Typed calls with editor completion along the path", "Familiar to Hono users"],
        cons: [
          "A Proxy in the bundle and a property access per path segment",
          "Nested types: 2.9× slower to check than the map (7.2 s for 2,000 routes)",
          "Links are not covered",
        ],
        cost: "a client in the bundle (~1 kB, Hono's hc)",
        scores: { dx: 4, performance: 4, size: 3, effort: 3, familiar: 3, breaks: 5, editor: 3 },
      },
      {
        id: "url",
        name: "A fetch typed by its URL",
        summary: "A global `$fetch(url)` whose return is found by matching the URL string against every route's pattern (Nuxt).",
        code: `const post = await $fetch(\`/api/posts/\${slug}\`); // { title: string; likes: number }`,
        pros: ["Nothing new to learn: write the URL", "Nothing to write in the route"],
        cons: [
          "Renaming a parameter breaks nothing: it is only `${string}` in the URL",
          "Every call is tried against every route: 7.3× slower than the map (18 s and 32 million instantiations for 2,000 routes)",
        ],
        cost: "types only; a fetch wrapper",
        scores: { dx: 5, performance: 5, size: 4, effort: 3, familiar: 4, breaks: 3, editor: 1 },
      },
      {
        id: "import-type",
        name: "Import the route's type, nothing generated",
        summary: "The caller names the route's module in a type: `api.get<typeof import(\"~/routes/api/posts/[slug]\")>(url)`.",
        code: `type Post = typeof import("~/routes/api/posts/[slug]");

const post = await api.get<Post>(\`/api/posts/\${slug}\`);`,
        pros: ["No generated file, no step for CI", "A moved or renamed file breaks the import"],
        cons: [
          "The URL is still written by hand: a renamed parameter breaks nothing",
          "Each call repeats the module's path",
        ],
        cost: "types only",
        scores: { dx: 2, performance: 5, size: 4, effort: 5, familiar: 2, breaks: 3, editor: 5 },
      },
      {
        id: "route-objects",
        name: "Routes as typed objects",
        summary: "Each file exports a route made by a function (`createRoute(\"/posts/[slug]\", { load })`, TanStack): links, params and search typed from a generated tree of them.",
        code: `export const route = createRoute("/posts/[slug]", {
  load: ({ params }) => db.post(params.slug),
  search: (s) => ({ page: Number(s.page ?? 1) }),
});

<Link to="/posts/[slug]" params={{ slug }} search={{ page: 2 }} />`,
        pros: ["The most covered: search parameters too", "Familiar to TanStack users"],
        cons: [
          "A new way to write every route, and a large API",
          "Heavy types: its users report a slow editor in large route trees (not measured here)",
          "Runtime objects for each route in the bundle",
        ],
        cost: "a route object per file in the bundle",
        scores: { dx: 3, performance: 4, size: 2, effort: 1, familiar: 3, breaks: 5, editor: 2 },
      },
    ],
  },
  {
    slug: "layout-data",
    title: "A layout's data below it",
    question: "How do a page, its components and its load use the data a layout above it loaded (the signed-in user, a menu's categories), typed, without loading it twice?",
    status: "built",
    chosen: "hook-and-parent",
    criteria: [
      { key: "inLoad", label: "In load", hint: "a page's load can use it on the server, before the page renders" },
      { key: "clear", label: "Explicit", hint: "where the data comes from is written, no names colliding" },
    ],
    notes: [
      "Built (unreleased): `layoutData(\"/posts/layout\")` in fk/routes, by the layout file's key, in any component below it: a signal of what its load returned (the layout's own data, no second request), typed by that load. A key that is no layout is a type error; a layout not around the component throws, naming the ones that are. +64 B gzip for every app with file routing.",
      "Built (unreleased): `await parent(\"/posts/layout\")` in a page's or a nested layout's load, typed by that layout's load. A request's loads are kept by route (on the Request): the layout's own data and every parent() share one run, across render passes and in a navigation's data request (measured: the layout's load called once). A redirect the layout gives is the page's too. Server only: `serverLoad` is passed to FileRouter by fk's generated server, the browser never imports it (+33 B gzip; +334 B when it lived in FileRouter).",
      "In a navigation where both the layout and the page load, the layout's load runs for its own data request and again for the page's parent(): two requests, each loading it once.",
      "The type cannot tell whether the layout is around the page that calls it: a component does not know which page renders it. Whatever is chosen, that stays a runtime error.",
      "No implicit cache: data used twice is loaded once because the framework passes it along, not because a cache remembered a request.",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `// +layout.server.ts
export const load = async ({ locals }) => ({ user: locals.user });

// +page.server.ts
export const load = async ({ parent, params }) => {
  const { user } = await parent();
  return { posts: await db.posts(user.id) };
};
// +page.svelte: data.user and data.posts, merged`,
        complaints: [
          "Layout and page data merged into one `data`: a key with the same name in both, the page's wins silently",
          "`await parent()` early in a load makes the loads run one after the other (a waterfall), a frequent performance note in its docs",
        ],
      },
      {
        name: "Remix / React Router 7",
        code: `// routes/posts.tsx exports a loader; a child reads it
const { user } = useRouteLoaderData("routes/posts");`,
        complaints: [
          "The id is a string with no type: the data is `unknown` unless cast (typed only with typegen in v7)",
          "A child's loader cannot read its parent's: both load the user, or a cache or context is set up by hand",
        ],
      },
      {
        name: "TanStack Router",
        code: `const { user } = useLoaderData({ from: "/posts" });
// in a child's loader: context from beforeLoad, typed down the tree
loader: ({ context }) => db.posts(context.user.id)`,
        complaints: ["Typed and complete, at the cost of a large API: `beforeLoad`, context, `from` on every hook"],
      },
      {
        name: "Next.js (App Router)",
        code: `// layout.tsx and page.tsx each call it; fetch is deduplicated per request
const user = await getUser();`,
        complaints: [
          "No way to pass data from a layout to its page: each fetches again and relies on request memoization or React's `cache()`",
          "The implicit caching that makes it work is the most complained-about part of the App Router",
        ],
      },
    ],
    options: [
      {
        id: "hook-and-parent",
        name: "The hook, and parent() in load",
        summary: "Components read a layout's data with `layoutData(key)` (built); a page's or a nested layout's load reads it with `await parent(key)`, typed by that layout's load, which runs once per request and navigation.",
        code: `// routes/posts/layout.tsx
export const load = async ({ request }: LoadArgs<"/posts/layout">) => ({ user: await session(request) });

// routes/posts/[slug].tsx
export const load = async ({ params, parent }: LoadArgs<"/posts/[slug]">) => {
  const { user } = await parent("/posts/layout"); // the layout's load, run once
  return db.post(params.slug, user.id);
};

const Sidebar = () => <p>{layoutData("/posts/layout").value.user.name}</p>;`,
        pros: [
          "Covers both places: components and loads",
          "Explicit and typed by the file's key, as the rest of typed routes",
          "Loaded once: the layout's load is shared, no cache",
        ],
        cons: [
          "`await parent()` at the top of a load waits for the layout's (a waterfall), as in SvelteKit: started early, the two run side by side",
          "In a navigation the page's data request needs the layout's result on the server: the layout's load runs there too, or its data is sent with the request",
        ],
        cost: "the hook: +64 B gzip (measured); parent: server only, nothing in the browser (estimated)",
        scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 4, inLoad: 5, clear: 5 },
        recommended: true,
      },
      {
        id: "hook",
        name: "The hook alone (what is built)",
        summary: "`layoutData(key)` in components; a load that needs the layout's data loads it again.",
        code: `const user = layoutData("/posts/layout").value.user;`,
        pros: ["Built and tested", "Nothing more to learn"],
        cons: ["A page's load cannot use it: the signed-in user loaded twice"],
        cost: "+64 B gzip (measured)",
        scores: { dx: 4, performance: 3, size: 4, effort: 5, familiar: 4, inLoad: 1, clear: 5 },
      },
      {
        id: "merged",
        name: "Merged into the page's data",
        summary: "The page's `data` holds its layouts' data too (SvelteKit's `data`), typed by intersecting their loads.",
        code: `export default (p: PageProps<typeof load, "/posts/layout">) => <p>{p.data.user.name} {p.data.title}</p>;`,
        pros: ["Nothing to call in the page", "Familiar to SvelteKit users"],
        cons: [
          "A field with the same name in the layout and the page: one hides the other",
          "Only the page gets it: a component below reads it through props or a hook anyway",
          "Every page carries its layouts' data in its props, used or not",
        ],
        cost: "types; a merge per navigation",
        scores: { dx: 4, performance: 4, size: 4, effort: 3, familiar: 4, inLoad: 2, clear: 2 },
      },
      {
        id: "context",
        name: "The layout passes it down itself",
        summary: "No API: the layout gives its data through a `context()`, the page reads its `.value`.",
        code: `export const User = context<User | null>(null);
// layout: <User value={p.data.user}>{p.children}</User>
const user = User.value;`,
        pros: ["Nothing new in fk: plain context", "The layout decides what it shares"],
        cons: ["A context per layout, written by hand", "Not in a load", "Typed by hand, not by the load"],
        cost: "nothing in fk",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, inLoad: 1, clear: 4 },
      },
      {
        id: "reload",
        name: "Load it again where needed",
        summary: "Each load and component that needs the user gets it again (Next.js), relying on deduplication.",
        code: `export const load = async ({ request }) => ({ user: await session(request), posts: … });`,
        pros: ["No API at all"],
        cons: ["Loaded twice, or an implicit per-request cache: what fk does not do", "The same code in many loads"],
        cost: "a second load per request",
        scores: { dx: 2, performance: 2, size: 5, effort: 5, familiar: 3, inLoad: 3, clear: 3 },
      },
    ],
  },
  {
    slug: "middleware",
    title: "Middleware",
    question: "Where does an app check something once for many routes (the signed-in user of /admin, a header, a locale) before their loads and endpoints run?",
    status: "built",
    chosen: "folder",
    criteria: [
      { key: "security", label: "Covers all", hint: "runs for every way into a route: the page, a navigation's data request, an endpoint (and later actions)" },
      { key: "clear", label: "Visible", hint: "which requests it runs for can be read from the files, no path checks by hand" },
    ],
    notes: [
      "Why: a layout's load is no guard. A navigation asks for each route's data on its own (as in Remix and SvelteKit), so a page's data request does not run the layout's load: a section protected in its layout only leaks its pages' data. Today a page checks in its own load or calls parent(); fk answers a data request only for a file that renders its path (404 otherwise).",
      "Whatever is chosen runs on every way in: the whole page, a navigation's data request (`x-fk-data`), an endpoint, and the actions to come. A check that some of them skip is the hole it was meant to close.",
      "What it finds (the user, a locale) reaches the loads and endpoints under it, typed, without loading it again: as parent() does, once per request.",
      "Server only: nothing of it in the browser's bundle. A guard in the browser (Nuxt's route middleware) only redirects sooner; the server's check is the one that counts.",
      "Built (unreleased): `middleware.ts` per folder. It runs before the page (fk's generated server), the navigation's data (dataResponse, for the path's page whichever file is asked) and endpoints (after the Origin check, before the handler or a mounted router), each once per request, kept on the Request as loads are. `locals` are typed from the generated routes' types, which list the middleware above each file. A file beside a guarded folder and named as it is warned about. The browser's bundle +10 B gzip; requests per second the same (home 10,841 → 11,307/s, API GET 39,541 → 39,515/s).",
      "Code after the route (a cookie or headers on the answer, timing, an error replaced): `onResponse`, see \"Middleware after the route\".",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `// src/hooks.server.ts: every request
export const handle = async ({ event, resolve }) => {
  event.locals.user = await session(event.cookies);
  if (event.url.pathname.startsWith("/admin") && !event.locals.user) redirect(303, "/login");
  return resolve(event);
};`,
        complaints: [
          "One file for the whole app: a section is a path test written by hand (`startsWith(\"/admin\")`), easy to get wrong with a trailing slash or a new folder",
          "Its docs warn that a guard in +layout.server.ts does not protect the pages (layouts do not run again on navigation): users find out after shipping",
          "`locals` is typed by hand in app.d.ts, nothing ties it to what the hook sets",
        ],
      },
      {
        name: "Next.js",
        code: `// middleware.ts at the root, one for the app
export function middleware(request: NextRequest) {
  if (!request.cookies.has("session")) return NextResponse.redirect(new URL("/login", request.url));
}
export const config = { matcher: ["/admin/:path*"] };`,
        complaints: [
          "One file, sections by a `matcher` of path patterns; for years on the Edge runtime only (no database driver, no Node APIs)",
          "It cannot hand data to pages but through headers or cookies: the page loads the user again",
          "A 2025 vulnerability let a header skip it entirely (CVE-2025-29927); its docs now say not to rely on it alone and to check close to the data",
        ],
      },
      {
        name: "Remix / React Router 7",
        code: `// routes/admin.tsx: runs before the loaders below it, on page and data requests
export const middleware = [async ({ request, context }, next) => {
  context.set(userContext, await requireUser(request));
  return next();
}];
// a child's loader
export const loader = ({ context }) => db.secrets(context.get(userContext).id);`,
        complaints: [
          "For years there was none: its FAQ said every loader must check on its own (`requireUser` in each)",
          "The context needs a `context()` per value, and a flag to turn on",
        ],
      },
      {
        name: "Nuxt",
        code: `// server/middleware/auth.ts: every server request
export default defineEventHandler((event) => { event.context.user = getUser(event) });

// middleware/auth.ts: a route guard, also run in the browser
export default defineNuxtRouteMiddleware(() => { if (!useUser().value) return navigateTo("/login") });`,
        complaints: [
          "Two kinds with the same name: route middleware runs in the browser and is no security, server middleware has no route scope",
          "Pages opt in with `definePageMeta({ middleware: \"auth\" })`: a page that forgets it is open",
        ],
      },
      {
        name: "SolidStart",
        code: `// src/middleware.ts, named in app.config.ts
export default createMiddleware({
  onRequest: async (event) => { event.locals.user = await session(event.request) },
});`,
        complaints: ["Global only: sections by path tests by hand", "`locals` typed by hand"],
      },
      {
        name: "Hono",
        code: `app.use("/admin/*", async (c, next) => {
  const user = await session(c.req.raw);
  if (!user) return c.redirect("/login");
  c.set("user", user); // typed by the app's Variables
  await next();
});`,
        complaints: ["Scoped by a path pattern in code, far from the routes it guards"],
      },
    ],
    options: [
      {
        id: "global",
        name: "One hook for the app",
        summary: "`routes/_middleware.ts` (or the server entry) exports `handle(request, next)`, run before every route: SvelteKit's hooks, SolidStart's middleware.",
        code: `// routes/_middleware.ts
export const handle = async ({ request, url, next }) => {
  const user = await session(request);
  if (url.pathname.startsWith("/admin") && !user) throw redirect("/login");
  return next({ user });
};`,
        pros: ["One place, easy to find", "Known from SvelteKit and SolidStart", "Also the place for headers on every response"],
        cons: ["Sections by path tests by hand", "Grows into one long file of ifs", "What it passes on is hard to type per route"],
        cost: "server only; a function call per request",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, clear: 2 },
      },
      {
        id: "folder",
        name: "middleware.ts per folder",
        summary: "A reserved `middleware.ts` in a folder of routes/, as `layout.tsx` is, runs before every request under that folder (page, data request, endpoint), outermost first. It throws a Response to stop (a redirect, a 401) or returns what the routes under it get, typed.",
        code: `// routes/admin/middleware.ts
export default async ({ request }: MiddlewareArgs<"/admin/middleware">) => {
  const user = await session(request);
  if (!user) throw redirect("/login");
  return { user };
};

// routes/admin/secrets.tsx: no check of its own
export const load = ({ locals }: LoadArgs<"/admin/secrets">) => db.secrets(locals.user.id); // user: User`,
        pros: [
          "The section is its folder: no path to write, a new page under it is guarded by being there",
          "Covers the page, its data request and the endpoints alike",
          "Typed from the files, as parent() is: `locals` is what the middlewares above return",
          "fk's own convention (layout.tsx), close to React Router 7's route middleware",
        ],
        cons: ["One more reserved file name", "A check for one page only still lives in its load"],
        cost: "server only, nothing in the browser; one call per middleware above the route, per request",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 3, security: 5, clear: 5 },
        recommended: true,
      },
      {
        id: "layout-guard",
        name: "A guard in the layout",
        summary: "`layout.tsx` exports `guard`, run on every request under it (its pages' data requests too), apart from its `load`, which still runs only when its folder's part of the path changes.",
        code: `// routes/admin/layout.tsx
export const guard = async ({ request }) => {
  if (!(await session(request))) throw redirect("/login");
};
export default (p) => <main>{p.children}</main>;`,
        pros: ["No new file: where users already put the check", "Reads as what it is"],
        cons: ["Endpoints have no layout: a folder of endpoints needs a layout to be guarded", "A layout mixes rendering and access", "Passes nothing on: the user is loaded again by the load"],
        cost: "server only",
        scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 2, security: 4, clear: 4 },
      },
      {
        id: "hono",
        name: "A router in the server entry",
        summary: "Nothing new in fk: an app that needs middleware writes its server (server.tsx) with Hono or plain code around fk's handler.",
        code: `// server.tsx
const app = new Hono();
app.use("/admin/*", requireUser);
app.all("*", (c) => fkHandler(c.req.raw));`,
        pros: ["Nothing to build or learn in fk", "Hono's middleware ecosystem"],
        cons: ["Leaves routes/ for a server of one's own", "Paths by hand, and nothing reaches the loads typed"],
        cost: "nothing in fk",
        scores: { dx: 2, performance: 4, size: 5, effort: 5, familiar: 4, security: 3, clear: 2 },
      },
    ],
  },
  {
    slug: "middleware-after",
    title: "Middleware after the route",
    question:
      "How does a middleware act on the answer too: set a cookie on every response (a session renewed), add headers (CSP, Cache-Control), time the request, or turn an error into another response?",
    status: "built",
    chosen: "on-response",
    criteria: [
      { key: "covers", label: "Covers", hint: "headers, cookies, status, timing and errors, all of them" },
      { key: "typed", label: "Typed", hint: "`locals` stay inferred from what the middleware returns, with one way to pass them" },
    ],
    notes: [
      "Today a middleware runs only before: it stops the request (a Response) or passes `locals` down. It cannot set a cookie on a response it does not make, so a session renewed on every request has no place but each load and endpoint.",
      "Whatever is chosen runs on every way in, as the middleware does: the page, a navigation's data request (its 204 redirect too) and endpoints, a mounted router among them.",
      "Order: the innermost first on the way out (an onion): the folder's own middleware sees the answer before the one of the folder above.",
      "A streamed page sends its status and headers before its body: what runs after sees the Response when it is ready to leave, not when the last Suspense boundary is done. A time measured there is the time to the first byte; an error inside a streamed boundary is the ErrorBoundary's, already in the page.",
      "A Response's headers can be immutable (`Response.redirect()`, one from `fetch`): fk hands over a copy it can change, so `headers.set` never throws.",
      "Server only, as the middleware: nothing in the browser's bundle.",
      "Built (unreleased): `onResponse(fn)` in MiddlewareArgs keeps `fn` on the request; fk's generated server ends with `respond(request, answer)`, which gives the answer untouched when nothing was kept (one map lookup), and otherwise a copy to each callback, the innermost first, an error as a 500 with it (thrown again unless one returns a Response). The browser's bundle the same; requests per second the same (A/B: home 9,977 and 10,200/s before, 10,666 and 9,777/s after; API GET 39,778 and 42,739/s before, 40,623 and 40,378/s after).",
    ],
    frameworks: [
      {
        name: "Hono / Koa",
        code: `app.use("/admin/*", async (c, next) => {
  const start = performance.now();
  await next();
  c.res.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
});`,
        complaints: [
          "Code after `await next()` is easy to forget to await, or to put before it",
          "What it passes on (`c.set`) is typed for the whole app (its Variables), not per route",
        ],
      },
      {
        name: "Astro",
        code: `// src/middleware.ts: every request
export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = await session(context.cookies);
  const response = await next();
  response.headers.set("x-frame-options", "DENY");
  return response;
});`,
        complaints: ["One file for the app: sections by path tests by hand", "`locals` typed by hand in env.d.ts", "Changing the body means reading the whole stream"],
      },
      {
        name: "SvelteKit",
        code: `// src/hooks.server.ts
export const handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set("x-frame-options", "DENY");
  return response;
};
// and in a load: setHeaders({ "cache-control": "max-age=60" }), cookies.set(...)`,
        complaints: [
          "Two ways for headers: `resolve` in the hook, `setHeaders` in a load; `setHeaders` refuses `set-cookie` and a header set twice",
          "Global only",
        ],
      },
      {
        name: "React Router 7",
        code: `export const middleware = [async ({ request }, next) => {
  const response = await next();
  response.headers.set("x-frame-options", "DENY");
  return response;
}];`,
        complaints: ["Values go through `context.set(createContext())`, not what it returns", "Middleware for the server and the browser are two different arrays"],
      },
      {
        name: "SolidStart",
        code: `export default createMiddleware({
  onRequest: (event) => { event.locals.start = performance.now() },
  onBeforeResponse: (event, { body }) => { event.response.headers.set("server-timing", "...") },
});`,
        complaints: ["Before and after are two functions: what they share goes through `locals`", "Global only"],
      },
      {
        name: "Next.js",
        code: `// middleware.ts: before only; headers for the response set ahead
export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  response.headers.set("x-frame-options", "DENY");
  return response;
}
// a page cannot set a cookie: cookies().set() only in actions and route handlers`,
        complaints: ["The middleware never sees the page's response", "A Server Component cannot set a cookie, a common surprise"],
      },
      {
        name: "Nuxt (Nitro)",
        code: `// anywhere on the server
setResponseHeader(event, "cache-control", "max-age=60");
setCookie(event, "session", token);
// after: a Nitro plugin, nitroApp.hooks.hook("afterResponse", ...)`,
        complaints: ["Headers from anywhere, but code after the response lives in a plugin, far from the route"],
      },
    ],
    options: [
      {
        id: "next",
        name: "next() in the middleware",
        summary: "The middleware gets `next` and calls it to run the rest: what it returns is the Response, which it changes or replaces. The onion of Hono, Koa, Astro and React Router 7.",
        code: `// routes/admin/middleware.ts
export default async ({ request, next }: MiddlewareArgs<"/admin/middleware">) => {
  const user = await session(request);
  if (!user) throw redirect("/login");
  const start = performance.now();
  try {
    const response = await next({ user }); // locals go down through next
    response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
    return response;
  } catch (e) {
    return new Response("admin is down", { status: 503 });
  }
};`,
        pros: ["The most known form", "Covers all: before, after, try/catch around the route", "One function, its variables shared by closure"],
        cons: [
          "`locals` inferred from `next`'s argument, not the return: harder to type, and two ways to pass them if returning still works",
          "Forgetting to return `next()`'s Response, or to await it, is a silent bug",
          "Every middleware a frame on the stack around the whole route",
        ],
        cost: "server only; a closure per middleware per request",
        scores: { dx: 3, performance: 4, size: 5, effort: 2, familiar: 5, covers: 5, typed: 2 },
      },
      {
        id: "after-export",
        name: "An `after` export",
        summary: "`middleware.ts` keeps its default (before: stop or return `locals`) and may export `after({ response, error, locals })`, run on the way out, innermost first. SolidStart's onBeforeResponse, per folder.",
        code: `// routes/admin/middleware.ts
export default async ({ request }: MiddlewareArgs<"/admin/middleware">) => {
  const user = await session(request);
  if (!user) throw redirect("/login");
  return { user, start: performance.now() };
};

export const after = ({ response, locals }: AfterArgs<"/admin/middleware">) => {
  response.headers.append("set-cookie", renew(locals.user));
  response.headers.set("server-timing", \`app;dur=\${performance.now() - locals.start}\`);
};`,
        pros: ["The default stays as it is: `locals` typed by what it returns", "Nothing to forget: `after` returns nothing, or a Response to replace", "A folder may have only `after` (headers for a section)"],
        cons: ["What before and after share goes through `locals` (the start time too)", "Two exports to read for one middleware", "Less known"],
        cost: "server only; one call per `after` above the route, per request",
        scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 3, covers: 5, typed: 5 },
      },
      {
        id: "on-response",
        name: "onResponse() inside the middleware",
        summary: "The middleware registers what runs on the way out, as `onCleanup` does in a component: `onResponse((response) => …)`. It keeps returning `locals`; the callback sees its variables by closure.",
        code: `// routes/admin/middleware.ts
export default async ({ request, onResponse }: MiddlewareArgs<"/admin/middleware">) => {
  const user = await session(request);
  if (!user) throw redirect("/login");
  const start = performance.now();
  onResponse((response) => {
    response.headers.append("set-cookie", renew(user));
    response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
  });
  return { user };
};`,
        pros: [
          "One function, its variables shared by closure, and `locals` still typed by the return",
          "fk's own shape: the `onCleanup` of a component, registered where it is needed",
          "Only when called: a middleware that needs no after costs nothing",
        ],
        cons: ["An error is seen only if the callback is given it too (`onResponse((response, error) => …)`)", "Not the onion people know"],
        cost: "server only; a callback per call, per request",
        scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 3, covers: 4, typed: 5 },
        recommended: true,
      },
      {
        id: "headers",
        name: "Response headers in the args",
        summary: "No code after: the middleware, loads and endpoints get `headers` (a Headers) and `cookies`, written into whatever Response the route makes. SvelteKit's setHeaders, Nuxt's setResponseHeader.",
        code: `// routes/admin/middleware.ts
export default async ({ request, headers, cookies }: MiddlewareArgs<"/admin/middleware">) => {
  const user = await session(request);
  if (!user) throw redirect("/login");
  cookies.set("session", renew(user), { httpOnly: true });
  headers.set("x-frame-options", "DENY");
  return { user };
};

// routes/posts/[slug].tsx: a page's own cache
export const load = ({ params, headers }) => {
  headers.set("cache-control", "max-age=60");
  return db.post(params.slug);
};`,
        pros: ["The simplest: a header is set where it is known, a load too", "Covers the most common needs (cookies, headers, cache)", "Nothing runs after: no order to think about"],
        cons: ["No timing, no status, no error turned into another response", "A header set twice, by two loads: which one wins must be defined"],
        cost: "server only; a Headers per request, merged once into the Response",
        scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 4, covers: 2, typed: 5 },
      },
      {
        id: "generator",
        name: "A generator that yields its locals",
        summary: "`export default async function* ()`: what it yields are the `locals`, what comes back from the yield is the Response. Before and after in one function, typed by the yield.",
        code: `// routes/admin/middleware.ts
export default async function* ({ request }: MiddlewareArgs<"/admin/middleware">) {
  const user = await session(request);
  if (!user) throw redirect("/login");
  const start = performance.now();
  const response = yield { user }; // the route runs here
  response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
}`,
        pros: ["One function and one way: yield is next(), `locals` typed by what is yielded", "Errors arrive at the yield: a try/catch around it"],
        cons: ["Generators are rare in app code: few know `yield` gives a value back", "TypeScript types what comes back from a yield loosely (the Response must be annotated)"],
        cost: "server only; a generator object per middleware per request",
        scores: { dx: 3, performance: 4, size: 5, effort: 3, familiar: 1, covers: 5, typed: 4 },
      },
      {
        id: "server-entry",
        name: "Nothing in fk: the server entry",
        summary: "An app that needs it wraps fk's handler in its own server (server.tsx), and changes the Response it returns.",
        code: `// server.tsx
export default {
  async fetch(request) {
    const response = await fk(request);
    response.headers.set("x-frame-options", "DENY");
    return response;
  },
};`,
        pros: ["Nothing to build", "Plain code, all of it visible"],
        cons: ["Leaves routes/ for a server of one's own", "Paths by hand; the user found by the middleware is not there"],
        cost: "nothing in fk",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, covers: 4, typed: 1 },
      },
    ],
  },
  {
    slug: "server-functions",
    title: "Server functions and actions",
    question: "How does the browser call code that must run on the server (a database, a secret)?",
    status: "built",
    chosen: "server-fn",
    criteria: [
      { key: "security", label: "Security", hint: "how hard it is to expose more than meant (each call is a public endpoint)" },
      { key: "noJs", label: "Without JS", hint: "works before hydration, or with JavaScript off" },
    ],
    notes: [
      "Nothing runs again by itself after a call: no cache, no revalidation. The caller uses what the function returns, or asks again (the user chose this over running the page's `load` again, as Remix and SvelteKit do).",
      "Every server function is a public HTTP endpoint: its arguments come from the network and are checked there (a schema, or plain code), and a call from another site is refused (the `Origin` header). The middleware of the folders above its file runs first; a module outside `routes/` gets the root's only.",
      "Arguments and results are JSON, as `load` data is (`JSON.stringify`): the result's type is `Json<R>` (a Date arrives as a string), and an argument that JSON cannot carry (a function, a Map, a class instance) is a type error. `PageProps` is to say the same of `load` data, which it does not today.",
      "Types need nothing generated for the call: the browser imports the same module, and TypeScript reads the function as written. `locals<\"/admin\">()` is typed by the folder's middleware, as `LoadArgs<\"/admin\">` is, and the build checks that the key is the file's own folder.",
      "A file in `routes/` with no default export is an endpoint: server functions live in a page's file, or in a module outside `routes/`.",
      "Measured (`bench/meta/fn.ts`: the same `like(slug)`, the request the browser sent replayed with 64 in flight; JavaScript is the page with the call less the same page without it). Calls per second: fk 22,523, Nuxt 19,394 (an API route and $fetch: it has no server functions), SvelteKit 6,669 (a remote command), SolidStart 5,449 (\"use server\"), Next.js 1,481 (a server action; p99 87 ms). Click to the count shown, CPU 4×: fk 6.2 ms, Nuxt 7.2, SolidStart 8.4, SvelteKit 9.0, Next.js 14. JavaScript for the call: fk 0.38 kB, and 0 B for an app without one; Nuxt 0.03 kB and Next.js 0.21 kB (their runtimes carry it, on every page), SvelteKit 1.56 kB, SolidStart 14.45 kB (its serializer).",
    ],
    options: [
      {
        id: "use-server",
        name: '"use server" functions',
        summary: "A function marked `\"use server\"` is compiled into a typed call to the server; its body never reaches the browser.",
        code: `async function like(slug: string) {
  "use server";
  await db.like(slug);
  return db.likes(slug);
}

<button onClick={async () => (count.value = await like(post.slug))}>Like</button>`,
        pros: ["Just a function, typed end to end", "Known from Next.js and SolidStart", "The compiler already sees every module"],
        cons: [
          "Easy to forget it is a network call (errors, latency) and a public endpoint",
          "Variables it closes over must be sent or refused: the line between server and browser is inside a file",
          "A string directive that changes what code means, the family of Next.js' \"use client\" and \"use cache\"",
        ],
        cost: "~0.6 kB gzip (the client's call and serializer)",
        scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 5, security: 2, noJs: 2 },
      },
      {
        id: "server-fn",
        name: "server() functions",
        summary: "`server(fn)`, an import and no directive, at a module's top level: the browser's build replaces each with a call to the server by its id (the file and the name), and drops what only their bodies import, as it drops `load`. Any module may hold several, imported from anywhere.",
        code: `// lib/posts.ts, or a page's file
import { error, locals, server } from "fk/routes";

export const like = server(async (slug: string) => {
  const { user } = locals(); // the middleware's; locals<"/admin">() in routes/admin/
  if (!user) throw error("Sign in first", 401);
  return db.like(slug, user.id);
});

// any component
import { like } from "../lib/posts";
<button onClick={async () => (count.value = await like(post.slug))}>Like</button>`,
        pros: [
          "Typed end to end with nothing generated: TypeScript reads the function as written",
          "An import instead of a string directive: plain code, visible, found by a search",
          "Top level only: nothing of a component's scope is closed over, and each has a stable id",
          "Several per module, imported from anywhere; the build's table of ids answers no other",
          "A form's action without JavaScript (`<form method=\"post\" action={fn.url}>`): the page shown again after it",
        ],
        cons: ["A network call that reads as a function call (errors, latency)", "Less known than \"use server\""],
        cost: "0.38 kB gzip for the page that calls one, 0 B for an app without (measured; SvelteKit 1.56 kB, SolidStart 14.45)",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 3, security: 3, noJs: 4 },
      },
      {
        id: "action",
        name: "action() in server modules",
        summary: "Server code lives in `*.server.ts` files; `action()` exports become typed calls in the browser.",
        code: `// posts.server.ts
export const like = action(async (slug: string) => {
  await db.like(slug);
  return db.likes(slug);
});

// Post.tsx
import { like } from "./posts.server";
<button onClick={() => like(post.slug)}>Like</button>`,
        pros: ["Server code is visible by its file name: nothing of it can leak by a closure", "No directive inside functions"],
        cons: ["One more file per feature", "A new convention to learn"],
        cost: "~0.6 kB gzip",
        scores: { dx: 4, performance: 4, size: 4, effort: 3, familiar: 3, security: 3, noJs: 2 },
      },
      {
        id: "rpc",
        name: "Typed RPC router",
        summary: "One object of procedures on the server, each with its input's schema; the browser gets a typed client of it (tRPC, Hono RPC).",
        code: `// server/api.ts
export const api = router({
  like: procedure.input(z.string()).mutation(({ input }) => db.like(input)),
});

// Post.tsx
import { client } from "fk/rpc";
const api = client<typeof api>();
<button onClick={async () => (count.value = await api.like(post.slug))}>Like</button>`,
        pros: ["Every endpoint in one place, each input checked", "Typed end to end, known from tRPC"],
        cons: ["A layer of its own to learn and write", "A schema library to choose", "Far from the rest of fk (routes, components)"],
        cost: "~1 kB gzip (the client proxy), plus the schema library on the server",
        scores: { dx: 3, performance: 4, size: 3, effort: 2, familiar: 3, security: 4, noJs: 1 },
      },
      {
        id: "forms",
        name: "Form actions",
        summary: "A route exports named actions; a `<form method=post>` posts to them, working even before hydration.",
        code: `// routes/posts/[slug].tsx
export const actions = { like: async ({ params }) => db.like(params.slug) };

<form method="post" action="?/like"><button>Like</button></form>`,
        pros: ["Works without JavaScript (progressive enhancement)", "Plain HTML forms", "The route's load runs again after it (SvelteKit)"],
        cons: ["Only for forms", "Results come back as a new page or an enhanced submit"],
        cost: "~0.3 kB gzip (form enhancement)",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, noJs: 5 },
      },
      {
        id: "route-actions",
        name: "Route actions, from forms and from code",
        summary: "A route's actions, as in form actions, also callable from code: `useAction(name)` gives a function with `pending`, `result` and `error` as signals; after it, the route's `load` runs again (Remix's fetchers, SolidStart's submissions).",
        code: `// routes/posts/[slug].tsx
export const actions = { like: async ({ params }) => db.like(params.slug) };

export default (p) => {
  const like = useAction("like");
  return (
    <>
      <form method="post" action="?/like"><button>Like</button></form>
      <button onClick={() => like()} disabled={like.pending}>Like {p.data.likes}</button>
    </>
  );
};`,
        pros: [
          "One action for the form (no JavaScript) and the button (no reload)",
          "pending and error are signals: the page shows them with no code of its own",
          "The page's data follows by itself: the load runs again",
          "Server code stays in the route that uses it, in fk/routes' convention",
        ],
        cons: ["Tied to a route: code that several pages call lives in one of them, or in an API route", "Less of a plain function than \"use server\""],
        cost: "~0.5 kB gzip (the call, the signals, the form enhancement)",
        scores: { dx: 5, performance: 5, size: 4, effort: 3, familiar: 4, security: 4, noJs: 5 },
      },
    ],
  },
  {
    slug: "resource-server-functions",
    title: "A resource fetching a server function",
    question: "A server function's call resolves { data } or { error, status }: what does a resource that fetches one hold, and where does its error() go?",
    status: "built",
    chosen: "unwrap",
    criteria: [{ key: "errors", label: "Errors", hint: "an error() the function gives reaches the resource's error state (ErrorBoundary, the error page)" }],
    notes: [
      "Found reviewing the docs (2026-12-22): four of their examples fetched a server function in a resource. Before the call resolved { data, error }, it gave the data and an error() rejected, the resource's error state (its ErrorBoundary, the error page); after, the resource held { data } and an error() was a value no one looked at, silently. The study of server functions had counted the destructure in a load, not in a resource.",
      "An error page reads a failure's status and body from a Response (instanceof Response): the resource fails with the Response the call used to reject with, rebuilt from the error and its status; a plain { error, status } would be a 500.",
      "Measured (gzip, a page of each kind, against the commit before): a page with neither +31 B, of which the resource's hook 10 (the shared chunk has the resource: the router uses it) and the minifier's names the rest; a page that calls a server function +147 B, of which the call's part 119 (the mark, the unwrap, the Response rebuilt, and an import of the shared chunk the call module did not need before: ~30). The tests: the five ways a fetcher is written typed (the call as the fetcher, async, a call in a value of one's own, a value of one's own, anything else), in the browser and on the server.",
    ],
    options: [
      {
        id: "unwrap",
        name: "The resource holds a call's data, its error() its error",
        summary: "A call's result is marked (a WeakSet, and a symbol in its type only fk can name, optional so a plain object still stands for one in a test): a resource whose fetcher gives one holds its data, and fails with its error() as a Response (its status and body). The call module sets the resource's hook when a page has a server function: an app with none pays the hook's check (10 B). From code, the call is { data, error } as before.",
        code: `// the likes after the page shows: a number, its error() the error page's
const likes = resource(() => p.data.slug, countLikes);

// from code, the call as it is
const { data, error } = await countLikes(slug);`,
        pros: ["As before the change: resource(() => slug, countLikes)", "An error() reaches the error page and ErrorBoundary, as an endpoint's does", "Typed in every way the fetcher is written: the data, or what the fetcher made of it"],
        cons: ["119 B on a page that calls a server function, used or not by a resource", "Two shapes for one call: { data, error } in code, the data in a resource (each where it is read)"],
        cost: "+10 B for every app with a resource; +119 B for a page that calls a server function",
        scores: { dx: 5, performance: 5, size: 3, effort: 4, familiar: 5, errors: 5 },
        recommended: true,
      },
      {
        id: "as-is",
        name: "As the call resolves: { data, error } in the resource",
        summary: "Nothing in fk: the resource holds what the fetcher gives, the app unwraps it.",
        code: `const likes = resource(() => p.data.slug, async (slug) => {
  const { data, error } = await countLikes(slug);
  if (error) throw Response.json(error, { status: 500 });
  return data;
});`,
        pros: ["0 B in fk"],
        cons: ["Every resource fetching a server function writes the same five lines (in the app's bundle, each)", "An error() a fetcher forgets is a value no one shows: the error page never sees it"],
        cost: "0 B in fk; the app's code at each resource",
        scores: { dx: 2, performance: 5, size: 4, effort: 5, familiar: 2, errors: 2 },
      },
      {
        id: "adapter",
        name: "An adapter: countLikes(slug).then(orThrow)",
        summary: "A function that unwraps a call (its data, or its error as a Response thrown), written where a resource needs it.",
        code: `import { orThrow } from "fk/routes";
const likes = resource(() => p.data.slug, (slug) => countLikes(slug).then(orThrow));`,
        pros: ["Only where it is used: ~90 B"],
        cons: ["A second way of reading a call (the study of server functions turned down .orThrow() for it: rule 1)"],
        cost: "~90 B where used, 0 elsewhere",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3, errors: 5 },
      },
    ],
  },
  {
    slug: "form-results",
    title: "A form's result, without JavaScript",
    question:
      "A form posted to a server function without JavaScript (before hydration, or with it off): how does the page show the function's error or result (an e-mail refused, \"subscribed!\"), with what was typed still in its fields?",
    status: "built",
    chosen: "flash",
    criteria: [
      { key: "noJs", label: "Without JS", hint: "the error and the result show on the page, the fields kept, with JavaScript off" },
      { key: "refresh", label: "Refresh-safe", hint: "a refresh or the back button does not post the form again" },
    ],
    notes: [
      "Today: a success is a 303 back to the page it came from (its load runs again), a redirect() the function gave is followed; an error() it returns is sent as it is, so without JavaScript the user sees its JSON on a blank page. With JavaScript the caller gets the Response and shows what it wants.",
      "No framework keeps what was typed by itself without JavaScript: the function sends the values back with its error, and the page puts them in the fields (`value=`).",
      "Whatever is chosen, the same reader serves the call from code: `formResult(fn)` gives the last result or error of `fn` on this page, whether the form was posted by the browser or called from onSubmit, so a page writes one code for both.",
      "Nothing is kept for later nor run again by itself (as for server functions): a result is shown once, on the page that posted.",
      "Why nothing does better: for a refresh not to post again, the page in the history must come from a GET; without JavaScript only a redirect turns a POST into one, so a second request is unavoidable. The result then reaches that GET in the URL (public), in a store on the server (state, several instances) or in a cookie: the cookie is the least.",
      "The limit is the browser's, not fk's: a cookie holds ~4 kB (RFC 6265's minimum, where browsers stop), and one larger is dropped without a word. Split in several it meets the proxies' header limits (8 to 16 kB). Kept: a result too large for the cookie is an error that says so, not a result gone; a long text (a textarea) is not sent back.",
      "With JavaScript none of it: the call gets its answer as JSON, no cookie, no limit. The cookie is only the fallback, before hydration or with JavaScript off.",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `// +page.server.ts
export const actions = {
  default: async ({ request }) => {
    const email = (await request.formData()).get("email");
    if (!email) return fail(422, { email, missing: true });
  },
};
// +page.svelte: the action's result, rendered in the POST's answer
<script>let { form } = $props();</script>
{#if form?.missing}<p>The e-mail is required</p>{/if}
<input name="email" value={form?.email ?? ""} />`,
        complaints: [
          "The answer to the POST is the page: a refresh asks to post again",
          "`form` is the last action's, untyped across several actions on a page",
          "use:enhance is needed to keep it without a reload",
        ],
      },
      {
        name: "React Router (Remix)",
        code: `export async function action({ request }) {
  const email = (await request.formData()).get("email");
  if (!email) return data({ error: "required" }, { status: 422 });
  return redirect("/thanks");
}
export default function Page() {
  const result = useActionData<typeof action>();
  return <Form method="post">{result?.error}<input name="email" /></Form>;
}`,
        complaints: ["A route's single action: several forms branch on a hidden field", "The page rendered in the POST's answer, the refresh prompt"],
      },
      {
        name: "Next.js",
        code: `"use client";
const [state, formAction] = useActionState(subscribe, null);
<form action={formAction}>{state?.error}<input name="email" /></form>`,
        complaints: [
          "Without JavaScript only once React has the page's state (progressive only with useActionState and a permalink)",
          "A client component and a directive for a form",
          "The action's signature changes: (prevState, formData)",
        ],
      },
    ],
    options: [
      {
        id: "as-is",
        name: "As today: the error's JSON",
        summary: "Nothing more: without JavaScript an error() is shown as JSON; pages that need better call the function from onSubmit.",
        code: `<form method="post" action={subscribe.url}
  onSubmit={async (e) => {
    e.preventDefault();
    const r = await subscribe(new FormData(e.currentTarget)).catch((r: Response) => r.json());
    message.value = r.message;
  }}>`,
        pros: ["Nothing to build", "Nothing in the browser's bundle"],
        cons: ["Without JavaScript an error is a blank page with JSON", "Each page writes its own result handling"],
        cost: "nothing",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, noJs: 1, refresh: 5 },
      },
      {
        id: "render",
        name: "The page rendered in the POST's answer",
        summary:
          "The server answers the form's POST with the page it came from (its Referer's route), rendered with the function's result: 422 for an error, 200 for a result; `formResult(fn)` reads it (SvelteKit's form actions, Remix's useActionData).",
        code: `const r = formResult(subscribe); // the POST's result, in the page it renders
<input name="email" value={r.value?.error?.email ?? ""} />
<Show when={r.value?.error}>{(e) => <p class="error">{e.message}</p>}</Show>`,
        pros: ["No round trip more", "The result goes through no store", "Familiar from SvelteKit and Remix"],
        cons: [
          "A refresh posts the form again (the browser asks), the back button too",
          "The server renders a page at the function's URL, found by the Referer (missing with Referrer-Policy: no-referrer)",
          "The page's URL in the address bar is the function's",
        ],
        cost: "~0.1 kB gzip (formResult), the server's render path for a POST",
        scores: { dx: 4, performance: 5, size: 4, effort: 2, familiar: 5, noJs: 5, refresh: 2 },
      },
      {
        id: "flash",
        name: "Back to the page, the result in a cookie read once",
        summary:
          "The answer stays a 303 back to the page; the function's result or error goes with it in a short cookie (its id, the JSON), which the page's render reads and deletes: `formResult(fn)`. Post/Redirect/Get, as for a success today.",
        code: `const subscribe = server(async (form: FormData) => {
  const email = String(form.get("email"));
  if (!email.includes("@")) return error({ email, message: "Invalid e-mail" }, 422);
  await db.subscribe(email);
  return { ok: true };
});

const r = formResult(subscribe); // { data } or { error, status }, once
<input name="email" value={r.value?.error?.email ?? ""} />
<Show when={r.value?.error}>{(e) => <p class="error">{e.message}</p>}</Show>
<Show when={r.value?.data?.ok}><p>Subscribed!</p></Show>`,
        pros: [
          "A refresh or the back button posts nothing (the last request is a GET)",
          "The same flow as a success: always a 303, the URL the page's",
          "Built on cookies(): HttpOnly, SameSite=Lax, read and deleted on the next render",
          "A cookie only when there is something to show: a success that returns nothing stays a bare 303",
          "Its Path the page's and Max-Age=60: sent with no other request, gone by itself if never read",
          "Read and deleted before the render starts: works for a streamed page too",
          "Unsigned on purpose: another site cannot set it, and what it holds is shown only to the user who sent it, escaped",
        ],
        cons: [
          "A cookie holds ~4 kB (the browser's limit): an error and a few fields, not a list; larger is an error that says so",
          "One round trip more (the 303's GET), on the same connection",
          "Less known than rendering in the answer",
        ],
        cost: "~0.1 kB gzip (formResult), a cookie on a form's 303",
        scores: { dx: 4, performance: 4, size: 4, effort: 4, familiar: 3, noJs: 5, refresh: 5 },
        recommended: true,
      },
      {
        id: "query",
        name: "Back to the page, the result in the URL",
        summary: "The 303 back carries the result in the query string (`?fk-form=…`), which the page reads and the router then removes.",
        code: `// /news?fk-form=lib%2Fforms.ts%23subscribe:%7B%22message%22…
const r = formResult(subscribe);`,
        pros: ["No cookie", "Refresh-safe after the router removes it"],
        cons: ["What was typed goes in the URL: history, logs, the Referer of the next page", "Without JavaScript nothing removes it: a refresh shows it again", "URLs have limits too"],
        cost: "~0.1 kB gzip",
        scores: { dx: 3, performance: 4, size: 4, effort: 4, familiar: 2, noJs: 4, refresh: 3 },
      },
    ],
  },
  {
    slug: "hmr",
    title: "Hot updates in development",
    question: "What happens in the browser when a file is saved?",
    status: "built",
    chosen: "components",
    options: [
      {
        id: "reload",
        name: "Restart and reload",
        summary: "The server starts again (~150 ms) and the page reloads: always right, the page's state is lost. fk did this until hot components.",
        code: `fk dev server.tsx
# save → server restarted → page reloaded`,
        pros: ["Always consistent: server and browser run the new code", "Simple: ~150 ms"],
        cons: ["Loses what the page had: form input, scroll, open menus"],
        cost: "nothing in the app",
        scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3 },
      },
      {
        id: "components",
        name: "Hot components",
        summary: "A saved component's instances are replaced in place; signals made outside it (a store) keep their values. The server's modules load again in the same process (`bun --hot`).",
        code: `// save Counter.tsx: every <Counter /> re-renders with the new code,
// the store it reads keeps its value
export const Counter = () => <button onClick={inc}>{count.value}</button>;`,
        pros: ["State that lives in stores and signals stays", "Measured: 14 ms save → page, no reload (SvelteKit 21, Nuxt 22, SolidStart 68, Next.js 116)"],
        cons: ["A component's own signals start again", "A module that exports a store with components reloads through its importers"],
        cost: "development only: the hook is a branch removed from a production build",
        scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
        recommended: true,
      },
      {
        id: "modules",
        name: "Bun's module hot reload",
        summary: "Use `import.meta.hot` per module: a module that accepts its update re-runs; others reload the page.",
        code: `if (import.meta.hot) import.meta.hot.accept();`,
        pros: ["Built into Bun", "No framework code"],
        cons: ["Re-running a module re-creates its signals: state lost anyway", "Each module opts in"],
        cost: "nothing in production",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3 },
      },
    ],
  },
  {
    slug: "styles",
    title: "Component styles",
    question: "How does a component carry its own CSS without clashing with others?",
    status: "built",
    chosen: "modules",
    notes: [
      "Bun bundles CSS modules already: a class's name comes from its file's path (from the working folder), not its content, so the browser's bundle, a built server and Bun's dev server give it the same name. Where code runs unbundled (fk dev's server, tests), Bun gives a CSS module no names (`{}`): fk's plugin asks Bun's bundler for them, a module of one line bundled in memory (~2 ms per file).",
      "What Bun gives: the client entry's CSS file has the CSS of every module the client reaches, a route loaded later too; each route file's chunk has a CSS file of its own as well, with what it reaches (its layouts' and its page's CSS, from the metafile's cssBundle). fk builds a page's head from the second and follows the page with the first; no other CSS file is kept.",
      "Measured (bench/meta/css.ts: the blog styled the same way in each framework, a global stylesheet and four modules of ~4 kB; Edge, CPU 4× slower, slow 4G). Linked, every framework pays a round trip for CSS before the first paint but Nuxt, which writes it into the page: fk 404 ms, Next.js 372, Nuxt 244. The whole app's CSS written in fk's pages: 332 ms, but each page carried 28.5 kB of CSS, uncompressed (fk compressed only at build time). Then the page's own CSS in its head (its route file and its layouts', from each chunk's CSS in Bun's metafile), the app's file after the page, and pages rendered per request gzipped (level 1: as quick to paint as brotli 4, for half the CPU): fk 200 ms, Nuxt 240, Next.js 364, SvelteKit 572, SolidStart 664. A navigation with its title styled: fk 181 ms, SvelteKit 199, SolidStart 230, Next.js 362 (Nuxt 26: it fetches the post's data before the click). A module saved in development: fk 8 ms, SvelteKit 19, Next.js and SolidStart 25, Nuxt 160 (it reloads the page). No framework showed a page or a title unstyled.",
      "Per route is a knife with two edges: a navigation that waits for the next route's CSS (Next.js), and a cascade that depends on which page came first (Next.js's oldest complaint about CSS). The app's file after the page keeps both away: every navigation finds all the CSS there, in one order, the one fk dev has.",
      "Compressing per request costs CPU, measured as the server's time per request (the requests per second also count the load generator decompressing): a gzip of 1 kB costs ~10 µs in a server under load, not the 2 µs of a loop, so a page under a packet (1,400 bytes) is sent as it is, one packet either way. A page's start is the same on every request (its head, its CSS): compressed once per route (level 9), the rest per request with Bun's deflate (node:zlib's costs ~8 µs more), the gzip stream joined where the start ends and its checksum carried on. A page of 13 kB: 2.5 kB instead of 3.4, +14 µs instead of +33. A page whose render waits for nothing is sent whole (not streamed): the blog without CSS serves as many requests per second as v0.38.0, with its scripts named in its head.",
      "In fk dev the head gets Bun's dev server's link tags (from the page that bundles the client): its hot module replacement updates them in place on a save. A saved CSS module also loads the server's modules again, so a class added has its name on the server.",
      "Global CSS (`import \"./global.css\"`, from a layout) comes with it: before, CSS imported from code was not applied with a server, and fk warned about it.",
      "Cost: nothing in the browser's bundle (0 B: no runtime, the names are strings in the code); a page carries its own CSS, compressed with it.",
    ],
    options: [
      {
        id: "modules",
        name: "CSS modules",
        summary: "`import s from \"./card.module.css\"` gives class names unique to the file; Bun already bundles them.",
        code: `import s from "./card.module.css";

export const Card = (p: { children?: any }) => <div class={s.card}>{p.children}</div>;`,
        pros: ["Already works with Bun's bundler", "Plain CSS files, typed names"],
        cons: ["A file per component", "Server rendering must load the same names"],
        cost: "nothing at runtime",
        scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 4 },
        recommended: true,
      },
      {
        id: "style-tag",
        name: "<style> in the component",
        summary: "A `<style>` in a component's JSX is scoped by the compiler and extracted to a CSS file.",
        code: `export const Card = () => (
  <>
    <style>{\`.card { padding: 1rem }\`}</style>
    <div class="card">…</div>
  </>
);`,
        pros: ["Styles next to their markup (as Svelte and Vue)", "Scoped automatically"],
        cons: ["Compiler work: scoping, extraction, server output", "Live values in CSS need care"],
        cost: "nothing at runtime once extracted",
        scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
      },
    ],
  },
  {
    slug: "prerender",
    title: "Static pages",
    question:
      "How does an app write some of its pages to files at build time (a blog's posts, an about page), served as they are with no render per request, and still navigated in the app?",
    status: "built",
    chosen: "function",
    criteria: [
      { key: "coverage", label: "Coverage", hint: "every page meant to be static is written, a page with no link to it included" },
      { key: "mix", label: "Mixed", hint: "static and server-rendered pages in one app, chosen page by page" },
    ],
    notes: [
      "Two questions every framework answers: where a page is said to be static (in its route, or in the app's config), and how a route with parameters gets its list (a function that returns it, or a crawler that follows the links from the home).",
      "A page's HTML is not enough: a navigation in the app asks the server for the page's load (`x-fk-data`). Each static page also writes its load's JSON next to its HTML, or every navigation to it still needs a server. Every framework does it (Next.js's RSC payload, SvelteKit's __data.json, Nuxt's _payload.json, React Router's .data).",
      "No incremental regeneration (Next.js's revalidate, Nuxt's isr/swr): it is a cache kept by the framework, with a time, which fk does not do by itself. A static page changes with the next build; a page whose data changes more often is rendered on each request.",
      "A parameter outside the list is rendered on each request, as any page (a post published after the build is there before the next one; a slug that does not exist is its load's 404); `{ only: true }` makes the list all there is (a 404 for any other), for a closed set. fk dev renders every page and warns once of a path outside a list.",
      "Built: the files go into dist/static/, not dist/client/ (served before any route): fk's server sends a static page after the middleware of its folders, so its guards and onResponse headers hold as for a rendered page (Next.js's model; SvelteKit and Astro run their hooks at build time only, and lose their headers on static pages). A page behind a guard is a build error: the build renders with no user, and a middleware that answers then would make the page public.",
      "The browser's bundle stays the same: a navigation asks for the data as before, and the server answers from the file. A page of 300 items: 10,456 requests per second from its file, 5,084 rendered (p99 11.8 against 24.5 ms).",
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
          "Static or dynamic decided by the build from what the page reads: a cookies() call deep in a component turns it dynamic, silently",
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
        complaints: ["The config and the pages drift apart: a route renamed keeps its old rule", "Payload files and the crawler's misses are hard to debug"],
      },
      {
        name: "Astro",
        code: `// src/pages/posts/[slug].astro: static by default
export async function getStaticPaths() {
  return (await db.posts()).map((p) => ({ params: { slug: p.slug }, props: { post: p } }));
}
// with a server adapter, a page opts out: export const prerender = false;`,
        complaints: ["getStaticPaths runs its queries once for every page, the props of all posts held in memory", "Mixing static and server pages needs an adapter and per-page flags"],
      },
      {
        name: "React Router v7",
        code: `// react-router.config.ts: one function for the whole app
export default {
  async prerender({ getStaticPaths }) {
    return [...getStaticPaths(), ...(await db.posts()).map((p) => \`/posts/\${p.slug}\`)];
  },
} satisfies Config;`,
        complaints: ["The list is far from the routes: paths written by hand, untyped", "Everything listed is static, the rest rendered: no per-route view"],
      },
    ],
    options: [
      {
        id: "crawl",
        name: "A crawler only",
        summary: "`fk build --prerender` renders `/` and every same-site link it finds, as HTML files with their loads' JSON (SolidStart's and Nuxt's crawlLinks).",
        code: `fk build --prerender
# dist/client/index.html, dist/client/posts/signals/index.html (+ its load's JSON), …`,
        pros: ["Nothing to write in the app", "The links are the list: what users can reach is written"],
        cons: ["A page with no link to it is missed (a landing page, a post only in the sitemap)", "All static or none: a page that must render per request is crawled too"],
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
        cons: ["A config file fk does not have today", "Far from the route: a renamed route keeps its old path, untyped strings"],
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
        cons: ["Two exports that must agree, and a flag TypeScript does not check (`prerender = 1`, `entrie`)", "Needs file-based routing"],
        cost: "build time only; the browser's bundle the same (the plugin drops them, as `load`)",
        scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 5, coverage: 5, mix: 5 },
      },
      {
        id: "function",
        name: "Per route, prerender() with its list",
        summary:
          "A route file exports `prerender()` from fk/routes, with no argument for a page without parameters, or with a function that lists them, typed by the route's own parameters. `fk build --crawl` adds what the links reach.",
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
        cons: ["Needs file-based routing (a server of one's own lists paths to the build instead)", "A new name to learn, where SvelteKit users expect a flag"],
        cost: "build time only; the browser's bundle the same (the plugin drops it, as `load`)",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, coverage: 5, mix: 5 },
        recommended: true,
      },
    ],
  },
  {
    slug: "outside-bun",
    title: "fk outside Bun",
    question: "How does an app use fk without Bun: built with another tool (Vite), run on Node, Deno or an edge platform?",
    status: "built",
    chosen: "bun-only",
    criteria: [
      { key: "reach", label: "Reach", hint: "who can use it: Node, Deno, an edge platform, another bundler" },
      { key: "bun", label: "Bun's speed", hint: "what Bun gives fk today stays (a build in ~50 ms, a dev start in ~130 ms, a save in 56 ms)" },
    ],
    notes: [
      "Where fk needs Bun today (every `Bun.` in the code): the runtime (signals, the DOM, store, resource, router, fk/virtual), fk/server (renderToString, renderToResponse, streaming: Request, Response and ReadableStream) and fk/routes (loads, middleware, onResponse, endpoints) use web standards only; the JSX compiler (src/compiler/) is plain TypeScript that rewrites text. Bun only: the plugin (src/plugin.ts, ssr-plugin.ts: Bun's plugin API, Bun.Transpiler to drop `load` from the client), the CLI (Bun.serve, Bun.build, Bun.spawn, Bun's dev server and its hot module replacement, plugins named in bunfig.toml) and the dist/server.js it builds.",
      "The package itself: its exports are `.ts`/`.tsx` files. Node does not load TypeScript from node_modules, and its type stripping does not do JSX: before any option below, fk would have to be published as JavaScript (with its .d.ts).",
      "An fk app is compiled (GUIDELINES.md): the JSX runtime only shows what the compiler leaves as written. Another bundler would have to run fk's compiler, not skip it.",
      "The CLI's dev server reloads only the app's modules on a save (an idea of Vite's, its module graph): in Bun by taking them out of require.cache; Node's ES modules cannot be taken out, so it would import them again under a new URL, or let Vite's module runner do it.",
      "What stays whichever is chosen: the runtime, fk/server and fk/routes on web standards only (a test that fails when one of them uses `Bun.` would keep it so).",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `// svelte.config.js: the app built by Vite, its server by an adapter
import adapter from "@sveltejs/adapter-node"; // or -cloudflare, -vercel, -netlify…
export default { kit: { adapter: adapter() } };`,
        complaints: ["An adapter to pick and configure per platform", "Bun is reached through the Node adapter or a community one"],
      },
      {
        name: "Nuxt / SolidStart (Nitro)",
        code: `// nuxt.config.ts: one build, a preset per platform
export default defineNuxtConfig({ nitro: { preset: "bun" } }); // node-server, deno, cloudflare…`,
        complaints: ["Nitro's layer between the app and the platform: its own APIs (h3 events) to learn", "Its builds are the slowest measured (Nuxt 4.9 s, SolidStart 2.5 s against fk's 83 ms)"],
      },
      {
        name: "Next.js",
        code: `// next start: Node; runtime = "edge" per route for edge platforms
export const runtime = "edge";`,
        complaints: ["Node first: other platforms through adapters made by their hosts", "Two runtimes with different APIs in one app"],
      },
      {
        name: "Hono",
        code: `// one app, any runtime: web standards only
const app = new Hono();
export default app; // Bun, Deno, Cloudflare; Node with @hono/node-server`,
        complaints: ["Node needs an adapter (its server is not fetch-based)"],
      },
      {
        name: "Elysia",
        code: `// made for Bun; other runtimes later, through adapters
new Elysia().get("/", () => "hi").listen(3000);`,
        complaints: ["Its speed and some features are Bun's: elsewhere it is slower or has less"],
      },
    ],
    options: [
      {
        id: "bun-only",
        name: "Bun only, said plainly",
        summary: "fk stays a Bun framework: the docs say so first, and why (the numbers). Nothing to build.",
        code: `# the docs' first line
fk runs on Bun: its dev server, builds and production server are Bun's.`,
        pros: ["Nothing to build or keep", "Every number fk shows is Bun's, and stays"],
        cons: ["Who cannot use Bun (a host, a company's rules) cannot use fk", "The runtime, portable already, is held by its packaging"],
        cost: "nothing",
        scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 2, reach: 1, bun: 5 },
      },
      {
        id: "publish-js",
        name: "Published as JavaScript",
        summary: "fk's package built to JavaScript and .d.ts. The runtime, fk/server and fk/routes then load anywhere, built by any bundler with fk's JSX runtime; the compiler stays Bun's.",
        code: `// any bundler: tsconfig "jsxImportSource": "fk"
import { render, signal } from "fk";
// a server of one's own, on Node, Deno or an edge platform
export default { fetch: (request: Request) => renderToResponse(() => <App />, { request }) };`,
        pros: ["Small: a build step for the package, nothing changes for Bun", "The runtime and the server rendering reach every platform"],
        cons: ["No compiled templates outside Bun: slower updates", "No CLI: no file routes, no dev server, no hot components outside Bun"],
        cost: "a build step for the package; the same code",
        scores: { dx: 2, performance: 3, size: 4, effort: 4, familiar: 3, reach: 3, bun: 5 },
      },
      {
        id: "vite",
        name: "A Vite plugin",
        summary: "On top of the package as JavaScript: `fk/vite` runs the compiler on Vite's modules (`load` dropped from the client by the compiler, not Bun.Transpiler), and the file routes through Vite's server rendering (its module runner reloads the app's modules). The CLI stays, Bun's.",
        code: `// vite.config.ts
import { fk } from "fk/vite";
export default { plugins: [fk({ routes: "routes" })] };
// vite dev / vite build: compiled templates, file routes, hot components`,
        pros: [
          "fk whole (compiled templates, file routes, hot components) wherever Vite runs: Node, Deno, Bun",
          "Vite's ecosystem (its plugins, its platform adapters)",
          "The most known setup: SvelteKit's, SolidStart's",
        ],
        cons: [
          "Two ways to build an fk app to keep working alike (the tests run in both)",
          "Vite's numbers, not Bun's, for those who choose it (SvelteKit's dev start 760 ms, build 1.2 s)",
          "Hot components on Vite's HMR, not Bun's: the same API, another code",
        ],
        cost: "the package as JavaScript, then a plugin; the compiler and fk/routes as they are",
        scores: { dx: 4, performance: 4, size: 5, effort: 2, familiar: 5, reach: 5, bun: 5 },
        recommended: true,
      },
      {
        id: "cli-node",
        name: "The CLI on Node",
        summary: "fk's CLI made to run on Node too: node:http behind a fetch handler, esbuild or Rolldown for the builds, a dev server of its own with hot module replacement.",
        code: `npx fk dev   # on Node
bunx fk dev  # on Bun, as today`,
        pros: ["The same commands everywhere", "No Vite to learn"],
        cons: ["A bundler and a dev server with HMR to write and keep: what Bun gives for free", "Two implementations of everything the CLI does"],
        cost: "most of the CLI written twice",
        scores: { dx: 4, performance: 3, size: 5, effort: 1, familiar: 3, reach: 4, bun: 4 },
      },
      {
        id: "adapters",
        name: "Bun to develop, anywhere to run",
        summary: "Development stays on Bun; `fk build --target node|deno|cloudflare` writes the production server for another platform (a fetch handler, wrapped for it), as SvelteKit's adapters do.",
        code: `fk build --target node        # dist/server.js on node:http
fk build --target cloudflare  # dist/worker.js`,
        pros: ["Hosts without Bun reachable, nothing changes in development", "Small: the handler is web standards already"],
        cons: ["The developer still needs Bun", "A target per platform to test"],
        cost: "a wrapper per platform in fk build",
        scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 4, reach: 3, bun: 5 },
      },
    ],
  },
  {
    slug: "env",
    title: "Environment variables",
    question: "How does an app read its configuration and secrets, and how does it keep the secrets out of the browser?",
    status: "built",
    chosen: "process-env-public",
    criteria: [{ key: "safety", label: "Safety", hint: "a secret cannot reach the browser, and a mistake is caught before it ships" }],
    notes: [
      "Bun loads the .env file of the folder a command runs in, and its bundler can write chosen variables into a bundle (`env: \"PUBLIC_*\"`). What it leaves: `process.env.SECRET` in browser code stays as it is, and throws there (`process` is not defined) after rendering fine on the server; a PUBLIC_ variable not set stays too; `process.env[\"X\"]` and destructuring are not written in.",
      "Measured on the way: a route file with a `load` went through Bun.Transpiler (to drop the `load`), which wrote `process.env.NODE_ENV` from the shell that ran the build (\"development\" when unset) before the build's define: its development-only code shipped. Fixed with it.",
      "Cost: 0 B in every bundle (the check is the plugin's, at build time); a build reads each module once more for `env` (a regex, then a mask of strings and comments where it appears).",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `import { DATABASE_URL } from "$env/static/private"; // server modules only
import { PUBLIC_SITE } from "$env/static/public";
import { env } from "$env/dynamic/private"; // read when the server runs`,
        complaints: ["Four modules for one job (static or dynamic, private or public)", "Its own import paths, no `process.env`"],
      },
      {
        name: "Next.js",
        code: `process.env.DATABASE_URL // server
process.env.NEXT_PUBLIC_SITE // inlined in the browser's bundle at build time`,
        complaints: ["A non-public variable in a client component is undefined, silently", "Public values fixed at build time surprise who deploys one build to several places"],
      },
      {
        name: "Nuxt",
        code: `export default defineNuxtConfig({ runtimeConfig: { dbUrl: "", public: { site: "" } } });
const config = useRuntimeConfig(); // config.public.site in the browser`,
        complaints: ["Declared twice (the config and NUXT_ variables)", "A helper to learn for what the platform has"],
      },
    ],
    options: [
      {
        id: "process-env-public",
        name: "process.env, PUBLIC_ by name, a build error otherwise",
        summary: "`process.env` on both sides. Only `process.env.PUBLIC_NAME` reaches the browser, written into its bundle (and the built server's) at the build; any other read in code the browser gets is a build error with the file, the line and the fix.",
        code: `export const load = () => db(process.env.DATABASE_URL).posts(); // server: any
export default () => <h1>{process.env.PUBLIC_SITE}</h1>; // both: PUBLIC_ only
// <p>{process.env.DATABASE_URL}</p> in a component: a build error`,
        pros: ["The platform's API, nothing to import", "A secret in the browser's code stops the build, before it ships", "0 B"],
        cons: ["Public values fixed at the build: one build per set of them", "A read inside a function the browser never calls is an error too (strict, as SvelteKit's)"],
        cost: "0 B; the plugin's check at build time",
        scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 5, safety: 5 },
        recommended: true,
      },
      {
        id: "env-module",
        name: "An env module",
        summary: "`import { env } from \"fk/routes\"`: `env.X` on the server, `env.PUBLIC_X` in the browser, from a JSON the page carries (read when the server runs).",
        code: `import { env } from "fk/routes";
export default () => <h1>{env.PUBLIC_SITE}</h1>;`,
        pros: ["Public values read when the server runs: one build for every place", "Typed from the .env"],
        cons: ["A second way next to process.env, which still works on the server", "Bytes on every page (the values and the reader)"],
        cost: "~100 B gzip, and the values in each page",
        scores: { dx: 3, performance: 4, size: 3, effort: 3, familiar: 3, safety: 4 },
      },
      {
        id: "bun-only",
        name: "Bun's env option alone",
        summary: "`env: \"PUBLIC_*\"` in fk's builds and nothing more.",
        code: `// a secret read in a component: process.env.SECRET left in the bundle, a ReferenceError in the browser`,
        pros: ["One line"],
        cons: ["A mistake found in the browser, after the server rendered it", "A PUBLIC_ variable not set throws there too"],
        cost: "0 B",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, safety: 2 },
      },
    ],
  },
  {
    slug: "page-transitions",
    title: "Page transitions",
    question: "How does an app animate the change from one page to the next?",
    status: "built",
    chosen: "css-rule",
    notes: [
      "The platform: the View Transitions API. `document.startViewTransition(update)` captures the page, runs `update`, and animates from the old picture to the new one (a cross-fade by default, the rest in CSS: `view-transition-name`, `::view-transition-old(…)`). For a page load to another page of the site, the CSS rule `@view-transition { navigation: auto; }` asks the browser to do it, with no JavaScript.",
      "Where the router changes the page: when a navigation's route has loaded (code and data), in one task. With transitions, that change goes in `startViewTransition`'s callback, after the old page's capture (a frame); the scroll to the top too, or the old page would be captured scrolled.",
      "Measured in Edge (a built app): a click starts the transition with the old page on screen, the new one shows in the callback, the page scrolls there; back and forward the same, the browser's scroll restored. Edge started with `--disable-frame-rate-limit` (the benchmarks') never ends a transition: not fk's, the same with `startViewTransition` alone.",
      "Cost: the hand-off is a function the generated client sets only for an app whose CSS has the rule (~120 B gzip with it); every router app carries its call and the scroll's (+35 B gzip).",
      "Two layouts (a docs page with a sidebar, the home page without): a cross-fade draws one page's sidebar across the other's text. The platform's answer is a transition's types (`:active-view-transition-type(name)` in CSS); the router gives its transition the type `layout` when the layout around the page changes. Its comparison (~65 B gzip) only for an app whose CSS reads that type: the CLI looks for it as it does for the rule.",
    ],
    frameworks: [
      {
        name: "SvelteKit",
        code: `onNavigate((navigation) => {
  if (!document.startViewTransition) return;
  return new Promise((resolve) => {
    document.startViewTransition(async () => { resolve(); await navigation.complete; });
  });
});`,
        complaints: ["The same snippet copied into every app", "A hook and a promise to get right"],
      },
      {
        name: "Next.js",
        code: `// experimental: next.config viewTransition: true, then
<ViewTransition><Page /></ViewTransition>`,
        complaints: ["Experimental, React's component on top of the platform's"],
      },
      {
        name: "Astro",
        code: `<ClientRouter /> // in the head: its router, with transition:name directives`,
        complaints: ["Its own directives for what CSS names already"],
      },
    ],
    options: [
      {
        id: "css-rule",
        name: "The platform's CSS rule",
        summary: "`@view-transition { navigation: auto; }` in the app's CSS, the rule that turns on a page load's transitions, turns on the router's too. fk finds it at the build.",
        code: `/* routes/global.css */
@view-transition { navigation: auto; }
.post-title { view-transition-name: title; }`,
        pros: ["Nothing to learn: the platform's rule, the same for page loads", "CSS for all of it", "Only apps with it carry the code"],
        cons: ["Found at the build: a router of one's own (fk/router without routes/) does not get it"],
        cost: "~110 B gzip with it, +44 B without",
        scores: { dx: 5, performance: 5, size: 4, effort: 4, familiar: 4 },
        recommended: true,
      },
      {
        id: "prop",
        name: "A router option",
        summary: "`<FileRouter transitions>` or a `transitions` export from the root layout.",
        code: `export const transitions = true; // routes/layout.tsx`,
        pros: ["Works with a router of one's own too"],
        cons: ["A second switch next to the platform's rule, which still does page loads", "An export with a meaning fk gives it"],
        cost: "the same bytes",
        scores: { dx: 3, performance: 5, size: 4, effort: 4, familiar: 3 },
      },
      {
        id: "hook",
        name: "A navigation hook",
        summary: "`onNavigate(cb)`, where the app calls `startViewTransition` itself (SvelteKit's).",
        code: `onNavigate((n) => new Promise((r) => document.startViewTransition(async () => { r(); await n.complete; })));`,
        pros: ["The app decides per navigation"],
        cons: ["Every app copies the same snippet", "An API for one use"],
        cost: "the hook in every router app",
        scores: { dx: 2, performance: 5, size: 3, effort: 3, familiar: 4 },
      },
    ],
  },
  {
    slug: "websockets",
    title: "Real-time: WebSockets",
    question: "How does an app keep a connection open to push and receive messages, with fk's routes and with a router of its own (Hono)?",
    status: "built",
    chosen: "socket-export",
    criteria: [
      { key: "routers", label: "Routers", hint: "works the same for a router file (Hono's fetch) as for fk's routes" },
      { key: "auth", label: "Same server", hint: "the folder's middleware, cookies and locals apply, as to any request" },
    ],
    notes: [
      "The platform, Bun's: a connection is opened inside `fetch` with `server.upgrade(request, { data })` (`server`: fetch's second argument), and every connection's events go to one `websocket: { open, message, close, drain }` given to `Bun.serve`. One per server: fk owns `Bun.serve` (fk dev, dist/server.js), so fk owns that object and sends each connection's events to its file. Pub/sub is built in: `ws.subscribe(topic)`, `ws.publish(topic, message)`, `server.publish(topic, message)`.",
      "Hono on Bun (4.13.18, read in bench/dev): `upgradeWebSocket` from `hono/bun` takes the server from fetch's second argument (\"env has to include the 2nd argument of fetch\" without it) and upgrades with `data: { events, url, protocol }`; Hono's `websocket` reads `ws.data.events`. fk calls a router file's `fetch(request)` today: it would pass the server too, as Bun does. `hono/bun` is deprecated for `@hono/bun` in Hono 5 (the same two exports).",
      "Which file a connection is for: fk's own connections carry `ws.data.route`. A router's set their own `data` (Hono's must stay as it is), so fk hands the router a server whose `upgrade` notes the `data` object in a WeakMap (data → the file's `websocket`), then upgrades; on each event fk looks `ws.data` up there. `data` that is not an object cannot be a WeakMap key: boxed, or a build error.",
      "Nothing else in the way: fk dev's reload channel is Server-Sent Events (`/__fk/live`), not a WebSocket. The browser side is the platform's `new WebSocket(url)`: 0 B in any bundle; an app without sockets keeps its server as it is.",
      "Already possible today, one way: a route's `GET` returning a `ReadableStream` as `text/event-stream` (Server-Sent Events, `EventSource` in the browser). A WebSocket is for both ways (a chat, a cursor, a game); a feed only the server writes (notifications, progress) needs nothing new.",
      "Topics, not routes: `publish(topic, message)` (Bun's `server.publish`) knows no route. A connection subscribes to topics in its socket's `open` (`ws.subscribe(\"chat:\" + room)`); a publish goes to every connection subscribed, whichever file opened it. The route only decides, once, which socket takes a connection. A publish goes to the browsers, never to a socket's `message` (that runs for what a browser sends).",
      "Topics are the server's, all of them: two socket files on \"lobby\", or a Hono connection on it, all get its messages. Kept as Bun has it, a prefix by convention (`chat:` + room); fk rewriting names per route (Nuxt's namespaces) would make a publish from a load have to name a route, the confusion its users report.",
      "The DX people expect (Socket.IO, PartyKit, Convex, Phoenix) is past option 1's: typed messages, a topic named once, a browser side that reconnects and closes by itself, and, in fk, a message that is a signal. Option 1 is the base either way; the typed topic is a layer on it.",
      "The experiment that decides: the same chat (rooms, a message list, someone joined, sent from a server function too) written with each option and with Nuxt and SolidStart: lines and concepts to know, the browser's bytes, messages per second and memory for 1,000 connections, and what a typo in a topic or a message's shape does (a type error, or nothing).",
      "Built (option 1), measured: an echo, 100 connections of 500 messages each, the built server against `Bun.serve` alone, three alternating rounds: 153,263 / 153,230 / 148,373 messages a second alone, 151,990 / 152,438 / 150,913 through fk (the look-up per event lost in the noise; the load's client, Bun on the same machine, may be what bounds both). The browser's bundles byte for byte the same (test/routes-app); a server without a socket gets no handler (`websocket: undefined`).",
      "Checked with Hono 4.13.18 (bench/dev), its `upgradeWebSocket` and `websocket` from hono/bun unchanged in a router file: its fetch answers, its connection opens and echoes. A router that upgrades with no `websocket` export: refused, its error naming the export (Hono's own complaint, the handler forgotten, made loud).",
      "Against the others (bench/meta/ws.ts, production, Bun; 4 load processes): echo of 100 connections × 16 in flight, messages a second: Bun alone 579,669, fk 583,400, fk + Hono 337,496 (Hono's WSContext per event), Nuxt 166,265 (Nitro's crossws, experimental, its bun preset). 1,000 connections opened: 62 / 77 / 91 / 89 ms (fk's handshake finds the route and its middleware). Publish to 1,000, p99: 55 / 54 / 54 / 57 ms (the receivers bound it: the same everywhere). Memory per connection: 8.8 / 8.1 / 15.0 / 10.9 KB. SolidStart 2 (2.2.2) has no WebSockets: v1's experimental one ran on Vinxi, which v2 dropped. The chat experiment for the typed topic (option 5) stays open, a layer on this one.",
      "To measure before deciding: messages per second and memory for 1,000 connections, raw `Bun.serve` against the same through fk's dispatch (the WeakMap look-up and the call per event), and against Nuxt (Nitro's crossws) and SolidStart on the same machine; a connection's open time with the folder's middleware.",
    ],
    frameworks: [
      {
        name: "Nuxt (Nitro)",
        code: `// nuxt.config.ts: nitro: { experimental: { websocket: true } }
// server/routes/_ws.ts
export default defineWebSocketHandler({
  open(peer) { peer.subscribe("chat"); },
  message(peer, message) { peer.publish("chat", message.text()); },
  close(peer) {},
});`,
        complaints: [
          "Behind an experimental flag, named differently across versions (`nitro.experimental.websocket`, then `features.websocket`)",
          "`peer.publish` skips the sender: a chat sends its own message twice, `publish` and `send`",
          "A peer's namespace limits who a publish reaches; publishing from a normal route needs the handler's peers",
        ],
      },
      {
        name: "SolidStart",
        code: `// app.config.ts: server: { experimental: { websocket: true } },
//   a router { name: "ws", type: "http", handler: "./src/ws.ts", target: "server", base: "/ws" }
// src/ws.ts
import { eventHandler } from "vinxi/http";
export default eventHandler({
  handler() {},
  websocket: {
    async open(peer) {},
    async message(peer, msg) { peer.send(msg.text()); },
  },
});`,
        complaints: [
          "Experimental; the docs warn its config may change",
          "The socket runs in its own Vinxi router: cut off from server functions, middleware and the app's server code",
          "A router to declare in the config, apart from the routes",
        ],
      },
      {
        name: "SvelteKit",
        code: `// no WebSockets in SvelteKit: a server of one's own (adapter-node + ws),
// a custom adapter (adapter-node-ws, svelte-adapter-uws), or the
// socket server on globalThis for the routes to reach`,
        complaints: [
          "Asked for since 2021 (sveltejs/kit #1491), still open",
          "Workarounds outside the routes: no hooks, no locals, globals to share the server",
        ],
      },
      {
        name: "Next.js",
        code: `// route handlers cannot take a WebSocket: a custom server
// (http.createServer + ws on its "upgrade"), or next-ws, which
// patches Next to allow export function SOCKET(client, request, server)`,
        complaints: [
          "A custom server, which Vercel does not run and which turns off optimizations",
          "Community patches that break across versions",
        ],
      },
      {
        name: "Hono on Bun",
        code: `import { Hono } from "hono";
import { upgradeWebSocket, websocket } from "hono/bun";

const app = new Hono();
app.get("/ws", upgradeWebSocket((c) => ({
  onMessage(event, ws) { ws.send(event.data); },
})));

export default { fetch: app.fetch, websocket }; // both given to Bun.serve`,
        complaints: [
          "The `websocket` object must reach `Bun.serve` by hand: forgotten, the upgrade succeeds and no event arrives",
          "`fetch` must get the server as its second argument (an error at the upgrade otherwise)",
        ],
      },
    ],
    options: [
      {
        id: "socket-export",
        name: "A route file exports `socket`; a router file its `websocket`",
        summary: "fk's routes: a file exports `socket` (Bun's handler: open, message, close), reached by a GET with `Upgrade: websocket` after the folder's middleware, `ws.data` with the params and locals; `publish(topic, message)` from fk/routes for loads and server functions. A router file (Hono) gets the server as fetch's second argument and exports its framework's `websocket`, which fk calls for the connections it opened.",
        code: `// routes/chat/[room]/socket.ts
import type { Socket } from "fk/routes";

export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe(ws.data.params.room); },
  message(ws, text) { ws.publish(ws.data.params.room, text); },
};

// anywhere on the server (a load, a server function)
import { publish } from "fk/routes";
publish("lobby", "a new room");

// routes/api/[...rest].ts: Hono, unchanged
import { app } from "../../api/app"; // uses upgradeWebSocket from hono/bun
export { websocket } from "hono/bun";
export const fetch = app.fetch;

// the browser: the platform's
const ws = new WebSocket("/chat/lobby/socket");`,
        pros: ["Bun's own API: nothing to learn past `Bun.serve`'s handler", "The same middleware, cookies and locals as any request", "Hono's code moves to its own server as it is", "0 B in the browser; nothing for an app without sockets"],
        cons: ["Two exports to document (fk's `socket`, a router's `websocket`)", "A dispatch per event (to measure)", "Bun's types for `ws`, not a wrapper of fk's"],
        cost: "Server only: the dispatch and the upgrade's route look-up (estimate: under 1 kB in dist/server.js, 0 B in the browser)",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, routers: 5, auth: 5 },
        recommended: true,
      },
      {
        id: "router-only",
        name: "Only through a router file",
        summary: "fk passes the server to a router file's `fetch` and calls its exported `websocket`; no `socket` of fk's own. An app wanting a socket writes a Hono (or other) route.",
        code: `// routes/ws/[...rest].ts
import { Hono } from "hono";
import { upgradeWebSocket } from "hono/bun";
export { websocket } from "hono/bun";

const app = new Hono().basePath("/ws");
app.get("/chat", upgradeWebSocket(() => ({ onMessage(e, ws) { ws.send(e.data); } })));
export const fetch = app.fetch;`,
        pros: ["The least to build: the server argument and one forwarding", "One way, Hono's, for those who use it"],
        cons: ["A dependency for every real-time app", "No params, middleware or locals of fk's: the router's own", "Hono's wrapper over Bun's (WSContext per event)"],
        cost: "Server only, the smallest; Hono's adapter in the app",
        scores: { dx: 2, performance: 4, size: 4, effort: 5, familiar: 3, routers: 5, auth: 2 },
      },
      {
        id: "app-handler",
        name: "One handler for the whole app",
        summary: "A file (`routes/socket.ts` or `server.ts`) gives fk the app's single `websocket` and decides itself what each connection is for: Bun's model as it is.",
        code: `// server.ts
export const websocket = {
  open(ws) { if (ws.data.room) ws.subscribe(ws.data.room); },
  message(ws, text) { ws.publish(ws.data.room, text); },
};
// and an endpoint that upgrades: server.upgrade(request, { data: { room } })`,
        pros: ["Bun's model with nothing on top", "Nothing to dispatch"],
        cons: ["The app routes its own connections (one switch for every socket)", "A Hono app and fk's sockets cannot both have one", "The upgrade needs the server: another argument for endpoints"],
        cost: "Server only, the smallest of the three in fk",
        scores: { dx: 2, performance: 5, size: 5, effort: 4, familiar: 3, routers: 1, auth: 3 },
      },
      {
        id: "typed-topic",
        name: "A typed topic on option 1: `topic()`, its `publish` and `listen`",
        summary: "Option 1 underneath, and a topic named once with its message's type: the server publishes through it (anywhere: a load, a server function, a socket), a component listens to it as a signal. The browser's side opens one connection for the app's topics, reconnects, and unsubscribes when the component goes. JSON both ways. Only an app that listens carries it.",
        code: `// lib/chat.ts: defined once, the same type on both sides
import { topic } from "fk/routes";
export const chat = topic<{ user: string; text: string }>((room: string) => \`chat:\${room}\`);

// on the server: a load, a server function, a socket
await db.save(room, msg);
chat(room).publish(msg); // a type error for another shape

// in a component: a signal, the last messages; reconnects; closed with the component
const messages = chat(p.room).listen();
<For each={messages.value}>{(m) => <p>{m.user}: {m.text}</p>}</For>`,
        pros: ["Typed both ways, like server functions", "The topic's name in one place: no typo between server and browser", "The message is a signal: no callback, no socket to close", "Option 1 stays for what does not fit (binary, a game's own protocol)"],
        cons: ["A layer of fk's past the platform, to justify by the experiment", "Bytes in the browser for an app that listens (reconnect, the signal, the topic's subscription)", "Two ways for one job unless the docs say when each: a typed topic for app messages, a socket for a protocol of one's own", "Who may listen to which topic: a check on the server (the folder's middleware, or the topic's own) to design"],
        cost: "Estimate: ~0.4–0.6 kB gzip in the browser for an app that listens, 0 B otherwise; the server's option 1 plus the topic's JSON",
        scores: { dx: 5, performance: 4, size: 4, effort: 2, familiar: 4, routers: 4, auth: 4 },
      },
      {
        id: "sse",
        name: "Server-Sent Events only",
        summary: "No WebSockets: a route's GET returns a stream as `text/event-stream`, the browser's `EventSource` reads it; the browser writes with `fetch` or a server function. What fk can already do, written as a guide.",
        code: `// routes/feed.ts
export const GET = () =>
  new Response(new ReadableStream({ start(c) { /* c.enqueue("data: …\\n\\n") */ } }), {
    headers: { "Content-Type": "text/event-stream" },
  });

// the browser
new EventSource("/feed").onmessage = (e) => (last.value = e.data);`,
        pros: ["Nothing to build", "Plain HTTP: middleware, cookies, proxies", "Reconnects by itself"],
        cons: ["One way: the browser's messages are requests", "No pub/sub: the app keeps its streams", "A game or a cursor pays a request per message"],
        cost: "0 B; a guide",
        scores: { dx: 3, performance: 3, size: 5, effort: 5, familiar: 4, routers: 4, auth: 5 },
      },
    ],
  },
  {
    slug: "element-transitions",
    title: "Element enter and exit animations",
    question: "How does an element animate as it appears (a branch shown, a row added) and as it leaves, before fk removes it?",
    status: "built",
    chosen: "enter-leave",
    criteria: [
      { key: "lists", label: "Lists", hint: "what a list pays when nothing animates (1,000 rows cleared)" },
      { key: "platform", label: "Platform", hint: "how much is CSS the browser already runs, and not fk's API" },
    ],
    notes: [
      "The enter is the platform's: CSS `@starting-style` gives a transition its first values when an element is inserted (Baseline since 2024: Chrome 117, Firefox 129, Safari 17.5). Nothing of fk's needed: an fk element inserted transitions from them as any element does.",
      "The exit is not: a node removed is gone at once, its animation with it. `transition-behavior: allow-discrete` animates `display: none`, an element hidden, not one removed. So someone keeps the node in the page until its animation ends: that part is fk's, whatever the option.",
      "Where fk removes nodes (src/dom.ts): a ternary's or `&&`'s branch swapped (`clearRange`), a `For` row (`removeRow`), a whole list at once (`clearRange` over the rows, or `clearAll`: the parent emptied in one call). An exit waits there: the leaving nodes stay in place, out of fk's bookkeeping (their effects stopped, their owner disposed), and are removed when their animations end; the new nodes go in beside them at once.",
      "What to wait for: `element.getAnimations({ subtree: true })` once the leaving style applies, then their `finished`; none (no property changed) removes at once. A timeout in case one never ends.",
      "Only the top of what leaves: a branch's or a row's own elements, not elements deep inside them (Svelte's local default: a parent leaving does not play every child's exit).",
      "The cost to measure: the path that removes nodes is the list benchmarks' hottest (clearing 1,000 rows). An option that checks every removed element for animations pays on every clear; one that knows at the build which elements may leave pays nothing elsewhere.",
      "The tools an app already has, with each form: the CSS (its own, animate.css, `@keyframes`) and Tailwind v4 (`starting:`, `data-leaving:`) through `leave` alone: fk waits for the element's CSS animations. Web Animations (`el.animate`) and Motion's `animate` (Web Animations underneath for most properties) are seen by `getAnimations()` too. GSAP and anime.js animate frame by frame in JavaScript, which the browser does not see as animations: only a function given to `leave` (their tweens can be awaited) tells fk when they end.",
      "An enter in JavaScript needs the element in the page: `onMount` runs once per component (not when a branch or a row appears), and `ref` gives the element when it is made. Hence an `enter` attribute, run once the element is inserted; the CSS needs none (`@starting-style`).",
      "Built (enter-leave), measured on test/routes-app (gzip, the files' hashed names masked): an app without `enter`/`leave` +9 B (18,895 → 18,904; raw −2 B: every removal now goes through `clearRange`, which asks the hook, and a row's own removal loop went). The table's A/B (6 rounds × 10 runs, CPU 4×, against HEAD): every operation the same, remove row −1.3%, clear 1,000 rows −1.0%. With them, against the same component without: `leave` alone +168 B, `leave={fade}` +351 B (the presets' code +183 B), `enter={fly} leave={fade}` +428 B. First written: +37 B for apps without (three checks), `leave` +195 B, the presets +216 B.",
      "The benchmark (bench/browser/animate.ts: 1,000 rows, 200 ms fade, CPU 4×, 60 fps, median of 10) found three slow paths, fixed: a row's exit read `getAnimations({ subtree: true })` right after starting, and the browser goes through the whole document's each time (exit start 2.7 s → 0.4 s: one `document.getAnimations()` per change, only for `leave` alone; a returned Animation is waited for directly); each row's read computed the style again (the reads moved after every start, in one microtask); `inert` on each cost 70 ms per 1,000 (now `data-leaving` on every leaving element, free; `[data-leaving] { pointer-events: none }` in the CSS where clicks must stop). Then: exit start 109 ms (by hand 100, Svelte 104, Vue 65, Solid 152, React 434), its longest frame 111 ms (Vue 313, Svelte 472), 10 frames dropped (Svelte 42, Vue 32), all removed at 262 ms (Svelte 877, Vue 691, React 665, Solid 5,138), 489 B for animating (Svelte 1,286, Solid 1,410, Vue 3,225, React's Motion 51,761). Vue starts faster (enter 131 ms vs 236, exit 65 vs 109): CSS classes cost less to start than a Web Animation per element; its exit's frames come later (313 ms).",
      "Reviewed after: the presets held their end (`fill: \"both\"`), so every element that entered kept a finished animation (1,000 rows: 1,000 in `document.getAnimations()`); now the enter holds its start (`backwards`), the exit its end (`forwards`): none kept. The exit's start went 109 → 244 ms, as by hand without kept animations (252; with them 100): an element whose animation is kept is ready to animate again. Enters in one microtask per change: 226–237 → 213 ms.",
      "Checked in Edge (a built app): `leave` alone sets `data-leaving`, opacity 1 → 0.18 at 150 ms, removed by 400 ms; `@starting-style` enters 0 → 0.77 → 1; `fly` as `enter` 0 → 0.80 → 1; `fade` as `leave` 1 → 0.83, removed; a list's row leaves while the others stay.",
      "Not here: page transitions (built: the platform's view transitions), and moves inside a list (FLIP): a study of their own if this one is built.",
      "The experiment that decides: the same toasts (added, dismissed), a dialog's content and a list's rows removed, written with each option and with Svelte, Vue, Solid (solid-transition-group) and React (Motion's AnimatePresence): lines and concepts, the bytes for it, the frame times while 20 rows leave, and the list benchmark's clear with nothing animating.",
    ],
    frameworks: [
      {
        name: "Svelte",
        code: `<script>
  import { fade, fly } from "svelte/transition";
</script>

{#if open}
  <div class="toast" in:fly={{ y: 8 }} out:fade>Saved</div>
{/if}`,
        complaints: [
          "Global or local: in Svelte 3 an exit played when a parent was destroyed too, and held a page change (SvelteKit #628); Svelte 4 made them local, and those who wanted them on a page change lost them",
          "An exit that stalls and leaves its element in the page, an enter played during a parent's exit (svelte #9198)",
          "Transitions are JavaScript functions (CSS generated per frame), not the app's CSS",
        ],
      },
      {
        name: "Vue",
        code: `<Transition name="fade">
  <div v-if="open" class="toast">Saved</div>
</Transition>

<style>
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-enter-active, .fade-leave-active { transition: opacity 200ms; }
</style>`,
        complaints: [
          "One element at the root of `<Transition>`: a fragment or a text warns, a component with two roots does not animate",
          "`mode=\"out-in\"` with Suspense or async components fails (vuejs/core #7649); TransitionGroup crashes on text nodes and on an async component not loaded (#4621, #7898)",
          "Six class names to learn per transition",
        ],
      },
      {
        name: "Solid",
        code: `import { Transition } from "solid-transition-group"; // a community package

<Transition
  onEnter={(el, done) => el.animate([{ opacity: 0 }, { opacity: 1 }], 200).finished.then(done)}
  onExit={(el, done) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished.then(done)}
>
  <Show when={open()}><div class="toast">Saved</div></Show>
</Transition>`,
        complaints: ["Not in Solid: a package, one element at its root", "Rapid changes not always smooth (its known issues)"],
      },
      {
        name: "React",
        code: `import { AnimatePresence, motion } from "motion/react"; // Motion, a library

<AnimatePresence>
  {open && <motion.div key="toast" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
</AnimatePresence>`,
        complaints: [
          "Nothing in React for an exit: a library (Motion, ~30 kB+), or `<ViewTransition>`, still experimental",
          "A key on every child, and the child must be the presence's direct one",
        ],
      },
    ],
    options: [
      {
        id: "enter-leave",
        name: "`enter` and `leave`: a preset, any library's function, or the CSS",
        summary: "Two attributes with one contract: a function that animates the element (fk waits for what it returns before removing it). fk/animate's presets (fade, fly, scale, slide: Web Animations, reduced motion respected) are such functions, and so is a GSAP, Motion or anime.js call. An app whose animation is in its CSS (Tailwind, animate.css) writes `leave` alone: fk sets `data-leaving` and waits for the element's CSS animations; its enter is `@starting-style`. The compiler sees the attributes: only an app with them carries the code, only the presets imported.",
        code: `import { fade, fly } from "fk/animate";

// the common case: one word each way
<div class="toast" enter={fly({ y: 8 })} leave={fade}>Saved</div>

// a library: the same attributes; fk waits for what leave returns
<div enter={(el) => gsap.from(el, { opacity: 0 })} leave={(el) => animate(el, { opacity: 0 })}>…</div>

// the animation in the CSS (Tailwind): leave alone, the enter @starting-style
<div class="toast transition starting:opacity-0 data-leaving:opacity-0" leave>…</div>

// a list, staggered
<For each={rows.value}>{(r, i) => <li enter={fade({ delay: i.value * 30 })} leave={fade}>{r.name}</li>}</For>`,
        pros: [
          "The common case in one word, as Svelte's `transition:fade`, without its global/local trap: only what is removed itself plays its exit, and a page change waits for none",
          "Any animation tool through the same attribute: CSS, Web Animations, Motion, GSAP, anime.js (they return something to wait for)",
          "Which form is not a choice: where the animation is written decides it (the CSS: `leave`; JavaScript: its function)",
          "Typed, checked at the build (on a component, not an element: an error with the fix); 0 B without them, only the presets imported",
        ],
        cons: [
          "Two attributes and a module to learn",
          "An element shown again while it leaves is a new one entering beside it (Vue's way), not the leaving one reversed (Svelte's): to study",
          "A library's animation does not know reduced motion: the docs say so; the presets do",
        ],
        cost: "Estimate: ~200–300 B gzip for an app with `enter`/`leave` (the hooks, the wait); each preset ~60–100 B; 0 B otherwise",
        scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 5, lists: 5, platform: 4 },
        recommended: true,
      },
      {
        id: "leave-attr",
        name: "A `leave` attribute; the animation in CSS",
        summary: "An element written with `leave` waits, when fk removes it, for its CSS: fk sets `data-leaving` on it and removes it once its animations end. The enter is `@starting-style`. The compiler sees `leave`: only an app with it carries the waiting, and only those elements are checked.",
        code: `<For each={toasts.value}>{(t) => <div class="toast" leave>{t.text}</div>}</For>

/* the app's CSS: the platform for the enter, data-leaving for the exit */
.toast { transition: opacity 200ms, translate 200ms; }
@starting-style { .toast { opacity: 0; translate: 0 8px; } }
.toast[data-leaving] { opacity: 0; translate: 0 8px; }`,
        pros: ["The animation is the app's CSS: any property, any timing, media queries (reduced motion)", "One attribute, no component, no wrapper element", "Nothing for elements without it, nothing for an app without it", "Works the same for a branch, a row, a component's root"],
        cons: ["A new attribute to learn (the compiler's, not HTML's)", "The element leaving still takes its space until removed (the CSS can take it out of the flow)", "Only CSS animations: a JavaScript one needs a ref"],
        cost: "Estimate: ~150–250 B gzip for an app with `leave` (the wait, the hook in the removals); 0 B otherwise",
        scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 3, lists: 5, platform: 4 },
      },
      {
        id: "css-only",
        name: "CSS alone: `[data-leaving]` found in the app's CSS",
        summary: "No attribute: the CLI finds `[data-leaving]` in the app's CSS (as it finds `@view-transition`) and turns the exits on; fk then sets `data-leaving` on every element it removes and waits for those whose style animates.",
        code: `/* the app's CSS only */
.toast { transition: opacity 200ms; }
@starting-style { .toast { opacity: 0; } }
.toast[data-leaving] { opacity: 0; }`,
        pros: ["Nothing in the JSX at all", "The platform's way of thinking: style decides"],
        cons: ["Every element removed is marked and its style computed: a clear of 1,000 rows pays it", "Which elements animate is invisible in the code that removes them", "Only for apps whose CSS the CLI sees (routes/)"],
        cost: "Estimate: ~200 B gzip, and a style recalculation on every removal for an app with the rule",
        scores: { dx: 4, performance: 2, size: 5, effort: 3, familiar: 3, lists: 1, platform: 5 },
      },
      {
        id: "transition-component",
        name: "A `<Transition>` component (Vue's)",
        summary: "A component around what appears and leaves, with class names for each phase (enter-from, leave-to…), as Vue.",
        code: `<Transition name="fade">{open.value && <div class="toast">Saved</div>}</Transition>

.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-enter-active, .fade-leave-active { transition: opacity 200ms; }`,
        pros: ["Known from Vue", "The phases as classes, for frameworks of CSS utilities"],
        cons: ["A wrapper per place, one element inside (Vue's most reported limit)", "Six class names where the platform has `@starting-style`", "Lists need a second component (TransitionGroup)"],
        cost: "Estimate: ~0.5 kB gzip",
        scores: { dx: 3, performance: 4, size: 3, effort: 3, familiar: 4, lists: 3, platform: 2 },
      },
      {
        id: "on-leave",
        name: "An `onLeave` handler (JavaScript)",
        summary: "`onLeave={(el) => promise}`: fk removes the element when the promise settles; the app animates as it likes (Web Animations, a library). The enter: `ref` or `@starting-style`.",
        code: `<div class="toast" onLeave={(el) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished}>
  Saved
</div>`,
        pros: ["Any animation: Web Animations, springs, a library", "Like the `leave` attribute, the compiler knows which elements"],
        cons: ["The animation in JavaScript, not the CSS (no media queries, no :hover)", "An event name for something that is not a DOM event"],
        cost: "Estimate: ~150 B gzip for an app that uses it",
        scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 4, lists: 5, platform: 3 },
      },
      {
        id: "view-transitions",
        name: "View transitions for each change",
        summary: "A change that removes an element runs in `document.startViewTransition`, the element named (`view-transition-name`): the browser animates its old picture away, as for pages.",
        code: `.toast { view-transition-name: match-element; }
::view-transition-old(*):only-child { animation: 200ms fade-out; }`,
        pros: ["The platform's, as page transitions are", "Moves too (positions animated)"],
        cons: ["One transition at a time on the page: two changes close together cut each other", "The page does not answer clicks during one", "Pictures, not elements: text that changes during it does not"],
        cost: "Estimate: the page transitions' code reused, a capture per change",
        scores: { dx: 3, performance: 2, size: 4, effort: 4, familiar: 2, lists: 2, platform: 5 },
      },
    ],
  },
  {
    slug: "testing",
    title: "Testing components and routes",
    question: "How does an app test a component (render it, find an element, act on it, check what it shows) and a route (its load, an endpoint, a server function)?",
    status: "studying",
    criteria: [
      { key: "speed", label: "Speed", hint: "how many tests a second" },
      { key: "fidelity", label: "Fidelity", hint: "how close to a real browser (selectors, events, CSS, layout)" },
    ],
    notes: [
      "Set aside (2026-12-21): the recommended option was built, happy-dom and Testing Library as fk's dev dependencies and an app's optional ones, and taken out: fk takes no dependency, not even for development or as an optional peer. What remains possible without one (fk's own DOM, the option rated lowest) is not worth its upkeep for now. Measured on the way, happy-dom 21: no layout (a 100 px box is 0), no `document.getAnimations()`, no view transitions, no popover; IntersectionObserver and ResizeObserver that never call back; its HTML parser unlike a browser's (no `<tbody>` added, `<p><div>` split otherwise), which fk's templates depend on.",
      "Today: `bun test` compiles fk's JSX once a preload the app writes loads fk's plugin (the CLI guide's Tests section). There is no DOM: an app adds one itself, and nothing renders a component, finds an element or cleans up between tests. fk's own tests run on test/dom-shim.ts (519 lines, no selectors, no styles): fast, but not an app's DOM.",
      "Bun's way (its docs, DOM testing): happy-dom registered in a preload (`@happy-dom/global-registrator`), Testing Library's queries (`@testing-library/dom`: by role, by text, by label), its cleanup after each test. One trap the docs name: a preload that imports Testing Library statically runs it before the DOM exists (await import after register()). Bun 1.4.4 has no option of its own for the DOM (`bun test --help`); a newer page mentions one, to check.",
      "fk needs no `act()`: a signal's write updates the DOM before it returns, so a test reads the page right after a click. Only what is async waits (a resource, a lazy component, a server function): awaiting it, or Testing Library's `findBy…`.",
      "The server side is plain HTTP: a load, an endpoint, a middleware or a server function answers a `Request` with a `Response`. A test can ask the app's routes in-process, no server started (the handler `.fk/server.ts` exports), as fk's own CLI tests do with a built server.",
      "The experiment that decides: the same tests (a counter, a form with an error, a list's row added and removed, a resource behind Suspense, a page's load and an endpoint) written with each option and with Solid's, Vue's, Svelte's and React's testing libraries: lines and setup files, the time for 100 tests, and what a mistake does (a test left mounted, an update not awaited: an error, or a pass that should fail).",
    ],
    frameworks: [
      {
        name: "Solid",
        code: `import { render, screen, fireEvent } from "@solidjs/testing-library";

test("counts", async () => {
  render(() => <Counter />);
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
        complaints: [
          "Vitest's config to get right: Solid's Vite plugin, the browser and development conditions, Solid inlined (two copies of Solid otherwise)",
          "The component passed as a function (`() => <Counter />`), unlike the others",
        ],
      },
      {
        name: "Vue",
        code: `import { mount } from "@vue/test-utils";

test("counts", async () => {
  const wrapper = mount(Counter);
  await wrapper.find("button").trigger("click");
  expect(wrapper.text()).toContain("Clicks: 1");
});`,
        complaints: [
          "Updates are async: every change awaited (`await trigger`, `nextTick`), forgotten, the test reads the old DOM",
          "A wrapper API of its own beside the DOM's; stubs for child components",
        ],
      },
      {
        name: "Svelte",
        code: `import { render, screen, fireEvent } from "@testing-library/svelte";

test("counts", async () => {
  render(Counter);
  await fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
        complaints: [
          "Vitest's config: the browser condition, or Svelte's server build runs (`mount` not available on the server)",
          "Runes in a test file only in `.svelte.test.ts`; updates flushed with `await tick()` / `flushSync`",
        ],
      },
      {
        name: "React",
        code: `import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

test("counts", async () => {
  render(<Counter />);
  await userEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeInTheDocument();
});`,
        complaints: [
          "\"not wrapped in act(...)\": an update after the test thought it was done; `waitFor` misused to hide it",
          "Cleanup automatic only when the setup loads it: tests that see the previous one's DOM",
        ],
      },
    ],
    options: [
      {
        id: "fk-test",
        name: "`fk/test`: render with cleanup, Testing Library's queries, the routes in-process",
        summary: "One preload for bun test (`fk/test/setup`: fk's compiler and happy-dom, in the right order) and a small module: `render(jsx)` mounts into the page and is unmounted after each test; the queries and events are Testing Library's (the standard ones, `screen`), re-exported. `request(path, init)` asks the app's routes in-process (pages, loads, endpoints, middleware, server functions) and gives the Response. Nothing of it in an app's bundle.",
        code: `# bunfig.toml
[test]
preload = ["fk/test/setup"]

// Counter.test.tsx
import { test, expect } from "bun:test";
import { render, screen, click } from "fk/test";

test("counts", () => {
  render(<Counter />);
  click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy(); // no await: the DOM is already updated
});

// routes.test.ts
import { request } from "fk/test";

test("a post", async () => {
  const res = await request("/api/posts/signals");
  expect(await res.json()).toMatchObject({ title: "Signals, not re-renders" });
});`,
        pros: [
          "One line of setup, the order trap handled",
          "The queries everyone knows (by role, by text), not an API of fk's",
          "No act(), no awaiting a click: fk's updates are done when the write returns",
          "The server side tested as HTTP, no server to start or stop",
        ],
        cons: ["happy-dom and @testing-library/dom as the app's dev dependencies", "happy-dom is not a browser: no layout, no CSS animations", "A module to keep in step with Testing Library's"],
        cost: "0 B in an app's bundle; dev dependencies happy-dom (~2 MB) and @testing-library/dom",
        scores: { dx: 5, performance: 4, size: 5, effort: 3, familiar: 5, speed: 4, fidelity: 3 },
        recommended: true,
      },
      {
        id: "guide",
        name: "A guide only: happy-dom, Testing Library and fk's render",
        summary: "No module: the docs show the preload (fk's plugin, happy-dom) and a test with fk's own `render`, Testing Library's `screen`, and the cleanup written by hand.",
        code: `afterEach(() => (dispose?.(), (document.body.innerHTML = "")));

test("counts", () => {
  const root = document.body.appendChild(document.createElement("div"));
  dispose = render(() => <Counter />, root);
  screen.getByRole("button").click();
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
        pros: ["Nothing to build or keep", "Every part is a known tool"],
        cons: ["Each app writes the same setup and cleanup (and the preload's import order trap)", "No way to test the routes without starting a server"],
        cost: "0 B; the same dev dependencies",
        scores: { dx: 3, performance: 4, size: 5, effort: 5, familiar: 4, speed: 4, fidelity: 3 },
      },
      {
        id: "own-dom",
        name: "fk's own DOM and queries",
        summary: "fk's test DOM (test/dom-shim.ts) made public, with queries of its own: no dependency, the fastest.",
        code: `import { render, find, click } from "fk/test";

test("counts", () => {
  const page = render(<Counter />);
  click(find(page, "button"));
  expect(page.text()).toContain("Clicks: 1");
});`,
        pros: ["No dependency", "The fastest tests"],
        cons: ["A DOM that is not one: selectors, attributes and events missing until an app needs them", "Queries of fk's own, not Testing Library's", "A whole DOM to keep"],
        cost: "0 B; a DOM to maintain",
        scores: { dx: 2, performance: 5, size: 5, effort: 1, familiar: 2, speed: 5, fidelity: 1 },
      },
      {
        id: "browser",
        name: "In a real browser",
        summary: "Tests run in a browser (Chromium, through the DevTools protocol fk's benchmarks already use): real CSS, layout, animations and events.",
        code: `import { test, expect } from "fk/test/browser";

test("counts", async ({ page }) => {
  await page.render(<Counter />);
  await page.click("button");
  expect(await page.text("p")).toBe("Clicks: 1");
});`,
        pros: ["What the user gets: layout, CSS, animations, focus", "Catches what a fake DOM cannot"],
        cons: ["Seconds where the others take milliseconds", "A browser on the machine and in CI", "Every step awaited across a process"],
        cost: "0 B; a browser to install",
        scores: { dx: 3, performance: 2, size: 5, effort: 2, familiar: 3, speed: 1, fidelity: 5 },
      },
    ],
  },
  {
    slug: "sessions",
    title: "Sessions",
    question: "How does a request know who is signed in, without each app writing its own signed cookie?",
    status: "built",
    chosen: "configured",
    criteria: [
      { key: "security", label: "Security", hint: "what a mistake costs: a cookie read or changed, a session that cannot be ended" },
      { key: "ops", label: "Operations", hint: "what it asks of the server: a secret, a store, several machines" },
    ],
    notes: [
      "Today: `cookies()` (fk/routes) sets a cookie with safe defaults (HttpOnly, SameSite=Lax, Secure but on localhost) and the writes from another site are refused (their Origin). A session is a cookie the app signs itself, or not: the docs' examples call a `session(request)` each app writes, and a cookie written as is can be read and changed by its user.",
      "Everything needed is in Bun, no package: Web Crypto (`crypto.subtle`: AES-GCM encrypts and authenticates in one step, HMAC signs), `bun:sqlite` for a store on the server, `crypto.randomUUID()` for an id. fk takes no dependency (decided 2026-12-21).",
      "Two families. In the cookie (stateless): the data itself, encrypted; nothing on the server, any machine reads it; but ~4 kB at most, and a session cannot be ended before it expires (a stolen cookie stays good). On the server (stateful): the cookie holds an id, the data a store keeps; a session ended at once (its cookie, replayed, opens nothing: a stolen one revoked), no size limit; but a store to keep, shared by every machine.",
      "Built (configured). Sealed with Node's crypto in Bun (`process.getBuiltinModule(\"node:crypto\")`: AES-256-GCM synchronous, measured ~1 µs to seal or open a session) after a first version on Web Crypto (`crypto.subtle`: async, ~80 µs each). A request's session is opened before its middleware, loads and handlers (the CLI's server calls `openSession` first): a request with no session cookie costs a header read; a store's read is awaited there, so `session().value` stays a plain property. A store's writes are awaited before the answer's cookies. bun:sqlite imported by a name made at run time: the browser's build bundles fk/routes' module too and refuses a Bun builtin. The browser's bundles the same (test/routes-app, 44,816 B raw before and after). Tested on built apps: the cookie sealed, read by a load and an endpoint, a byte changed opening nothing, \"remember me\", rotation (the old secret opens, removed it does not), the data function dropping, the 4 kB error, production without a secret, SQLite's random id, a session ended for a replayed cookie.",
      "Reviewed after it was built: a session expired `maxAge` after its sign-in even in use (now renewed past half its lifetime, `rolling`, one write per half-life); changing a field meant setting all of them (`update(fields)`, its id and lifetime kept); a missing secret showed at the first sign-in (the built server now checks it as it starts, with routes/session.ts and the data in the cookie; with a store none is needed, a sign-in made by an external API included); the guide said `clear()` signed a user out everywhere: it ends that session (replayed, its cookie opens nothing), not the user's others on other devices, which would need the store to find a user's sessions (not done: asked for no `endAll`).",
      "Whichever is chosen: a secret from the environment (`SESSION_SECRET`), several for rotation (the first signs, all are tried), needed only when the data lives in the cookie: with a store the cookie holds a random id (128 bits, `crypto.getRandomValues`) no one can guess, which needs no signing (OWASP's advice), so the secret is optional there (given, the id is signed too). In development one made at start (with a warning), in production none, with the data in the cookie, is an error at the first use, saying what to set. A new id or a new seal on sign-in (session fixation). The data typed once for the app, as `Locals`.",
      "Not here: signing in itself (passwords, OAuth providers): a session is what keeps a sign-in. Lucia, the library many used for it, became a guide in 2025 telling apps to write their sessions by hand.",
      "A sign-in made by another service (an external API answering with its own `Set-Cookie`), three cases. (1) The browser talks to it directly (a cookie for `.example.com`): fk only receives that cookie and sends it on when it calls the API (`headers: { cookie: request.headers.get(\"cookie\") }`); `session()` has no part, the cookie is the API's, in its format. (2) fk's server signs in on the user's behalf (a BFF): it keeps the API's cookie in its own session and adds it to each call; the browser only holds fk's cookie, and the two domains need nothing in common. (3) fk passes the API's cookie on to the browser: its attributes (the API's domain) must be rewritten for fk's site, fiddly; a helper copying a Response's cookies with that done (`cookies().from(res)`) is to consider.",
      "Case 2 with the recommended option, nothing new needed: Bun reads the API's `Set-Cookie` (`res.headers.getSetCookie()`, `Bun.Cookie.parse`, its name, value and maxAge), the session keeps it as a string, `set`'s maxAge follows the API's. The field's name is the app's (`apiCookie` here: the session's shape is the app's choice, nothing of fk's). If the API ends its session first (signed out elsewhere, revoked), fk's still says signed in: the helper calling the API clears it on a 401.",
      "Two secrets then, each known by its own system only: the API's protects its cookie, which fk never reads (an opaque string it keeps and sends back; to check a token the API issued, a JWT, fk would need the API's public key, not a secret); fk's protects fk's cookie. With a store fk needs none: the API's cookie never leaves fk's server, and the browser's cookie is a random id. The most secure BFF, and the one with no secret to rotate.",
      "The worlds the configured option covers. Apps: a simple one with no configuration; one that must end a session at once (admin, finance, a stolen cookie) or keep more than 4 kB, with a store; a sign-in shared by subdomains (the cookie's domain); \"remember me\" beside a short session (`set`'s maxAge). Where it runs: one server either way; several machines with the cookie, or a store the app shares (its own object); secrets rotated, or from a vault. In fk: loads, endpoints, server functions, middleware; WebSockets (the handshake's middleware reads it, `ws.data.locals` carries the user); the browser through its load (the cookie HttpOnly, unread by scripts).",
      "Out of it: signing in itself (passwords, OAuth: a session keeps a sign-in, it does not make one); a token for a mobile app or an API (`Authorization`, not a cookie: another feature); static pages (built before any request: no one to know); Hono's own code in a router file (it imports nothing of fk's: the middleware above it can read the session and pass it on); an app with its own server (fk/router and its Bun.serve: `session()` needs fk to answer the request, as `cookies()`).",
      "The experiment that decides: sign in, read who is signed in in a load, a server function and a middleware, sign out, rotate the secret: lines with each option and with React Router, Nuxt, SvelteKit and Next; what a mistake does (no secret in production, a cookie changed by hand, data over 4 kB); the time per request it adds.",
    ],
    frameworks: [
      {
        name: "React Router (Remix)",
        code: `// as its docs show: a storage, then get and commit in every handler
const { getSession, commitSession } = createCookieSessionStorage({
  cookie: { name: "__session", secrets: [process.env.SECRET], httpOnly: true, sameSite: "lax" },
});

export async function action({ request }) {
  const session = await getSession(request.headers.get("Cookie"));
  session.set("userId", user.id);
  return redirect("/", { headers: { "Set-Cookie": await commitSession(session) } });
}`,
        complaints: [
          "`commitSession` forgotten: the change is lost, nothing says so",
          "Signed, not encrypted: the data readable in the cookie",
          "The same get / commit in every action and loader",
        ],
      },
      {
        name: "Nuxt (nuxt-auth-utils, h3's useSession)",
        code: `// a module; the cookie sealed (encrypted) with NUXT_SESSION_PASSWORD
await setUserSession(event, { user: { id: user.id } });

const { user } = await requireUserSession(event);`,
        complaints: ["A module to add, not Nuxt itself", "A password of at least 32 characters in the environment; without it, errors at run time"],
      },
      {
        name: "SvelteKit",
        code: `// nothing built in: cookies, and the session read in hooks.server.ts
export const handle = async ({ event, resolve }) => {
  event.locals.user = await validateSession(event.cookies.get("session"));
  return resolve(event);
};`,
        complaints: ["Each app writes its sessions (Lucia, which did it, is now a guide to copy)", "Security left to every app"],
      },
      {
        name: "Next.js",
        code: `// nothing built in: a library (iron-session, Auth.js)
const session = await getIronSession(await cookies(), { password: process.env.SECRET, cookieName: "s" });
session.userId = user.id;
await session.save();`,
        complaints: ["A library for it; Auth.js's configuration for a plain session", "`save()` forgotten: nothing kept"],
      },
    ],
    options: [
      {
        id: "configured",
        name: "One `session()`, where the data lives a configuration",
        summary: "`session()` in fk/routes everywhere (`.value`, `.set(data, { maxAge })`, `.clear()`), written as the request answers. How the app's sessions work is said once, in `routes/session.ts`, and only if the defaults do not fit: by default the data in a cookie encrypted with AES-GCM under `SESSION_SECRET`, 7 days; `secret` (one, or several for rotation, from anywhere; needed only with the data in the cookie), `maxAge`, the cookie's name and domain; `store` to keep the data on the server: bun:sqlite's file, or the app's own `{ get, set, delete }` (Redis, Postgres: no dependency of fk's). The app's code never changes with the store: no \"which one\". The data's type comes from the same file, as `locals` come from each middleware's return: the CLI writes it into .fk/routes.d.ts, nothing declared by hand; with a `data` function, what is read is checked too.",
        code: `// routes/session.ts: optional; without it, an encrypted cookie, SESSION_SECRET, 7 days,
// the data untyped (Record<string, unknown>)
import { sessions } from "fk/routes";

// the data's type, here: every session() in the app gets it (as locals from a middleware)
export default sessions<{ userId: string; role: "admin" | "user" }>({
  secret: [process.env.SESSION_KEY, process.env.SESSION_KEY_OLD], // the first seals, both open
  maxAge: 60 * 60 * 24,                          // a day, unless set says otherwise
  cookie: { name: "sid", domain: ".example.com" }, // app. and admin. share it
  store: "sessions.sqlite",                      // omitted: the data in the cookie
});

// or a function that reads what was stored, its type inferred: a session kept from
// before a deploy that changed its fields is fixed or dropped, not a silent error
//   sessions({ data: (raw) => ({ userId: String(raw.userId), role: raw.role === "admin" ? "admin" : "user" }) })

// routes/login.ts: the same with or without a store
export const POST = async ({ request }) => {
  const form = await request.formData();
  const user = await signIn(form);
  session().set({ userId: user.id }, form.has("remember") ? { maxAge: 60 * 60 * 24 * 30 } : undefined);
  return redirect("/");
};

// any load, endpoint, server function or middleware: typed
const userId = session().value?.userId;
session().set({ userId: "1" }); // a type error: role is missing

// a sign-in made by an external API (a BFF): its cookie kept in the session, on the
// server (a store: no SESSION_SECRET needed), sent back on each call to it
//   routes/session.ts:  export default sessions<{ apiCookie: string }>({ store: "sessions.sqlite" });
export const POST = async ({ request }) => {
  const res = await fetch("https://api.example.com/login", { method: "POST", body: await request.formData() });
  if (!res.ok) return error({ message: "Wrong e-mail or password" }, 401);
  const c = Bun.Cookie.parse(res.headers.getSetCookie()[0]!);
  session().set({ apiCookie: \`\${c.name}=\${c.value}\` }, { maxAge: c.maxAge });
  return redirect("/");
};
const api = async (path: string) => {
  const res = await fetch("https://api.example.com" + path, { headers: { cookie: session().value?.apiCookie ?? "" } });
  if (res.status === 401) session().clear(); // the API ended it first
  return res;
};
session().clear(); // with a store: ended at once (this session, not the user's others)`,
        pros: [
          "Opinionated where it protects (encrypted, HttpOnly, SameSite, a new seal on sign-in, nothing to commit, an error with the fix without a secret in production), not where apps differ (where the data lives, how long, the cookie's name and domain, the secret's source)",
          "Revocation and no size limit when a store is set, without changing a line that uses `session()`",
          "Several machines: the cookie anywhere; a store shared through the app's own object",
          "\"Remember me\" per sign-in (`set`'s maxAge); rotation; subdomains",
          "A sign-in made by an external API: its cookie kept in the session (a BFF), its lifetime followed; with a store, no secret of fk's at all",
          "Typed from the file that configures it, as `locals` from their middleware: no `declare module` by hand; a `data` function checks what is read (long sessions across deploys)",
          "Web Crypto and bun:sqlite only; 0 B in the browser",
        ],
        cons: [
          "A configuration file to learn (optional: the defaults need none)",
          "SQLite is one machine's file: several machines need the app's own store",
          "A session per app (a separate admin session: two cookies, the app's)",
        ],
        cost: "Server only: one decryption per request that reads it (cookie), or one store read; one write per change",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 5, security: 5, ops: 4 },
        recommended: true,
      },
      {
        id: "sealed-cookie",
        name: "`session()`: the data in an encrypted cookie",
        summary: "`session()` in fk/routes, beside `cookies()`, for the current request: `.value` (the data, or undefined), `.set(data)`, `.clear()`. The data JSON, encrypted and authenticated with AES-GCM (Web Crypto) under `SESSION_SECRET`, in an HttpOnly cookie written when the request answers: nothing to commit. Typed once (`interface Session`).",
        code: `// fk-env.d.ts: what a session holds, for the whole app
declare module "fk/routes" { interface Session { userId: string } }

// routes/login.ts
import { redirect, session } from "fk/routes";
export const POST = async ({ request }) => {
  const user = await signIn(await request.formData());
  session().set({ userId: user.id }); // a new seal: no fixation
  return redirect("/");
};

// any load, endpoint, server function or middleware
const userId = session().value?.userId;

// routes/logout.ts
export const POST = () => (session().clear(), redirect("/"));`,
        pros: [
          "Nothing on the server: any machine reads it, nothing to store",
          "Encrypted, not only signed: the data unreadable in the browser",
          "Nothing to commit: set is written as the request answers, as cookies() is",
          "Web Crypto only; 0 B in the browser",
        ],
        cons: ["~4 kB of data at most (an error at set, not a cookie silently dropped)", "A session cannot be ended before it expires (a stolen cookie stays good until then)", "A secret to set in production", "Its type declared by hand (`declare module`), where `locals` are inferred"],
        cost: "Server only: one decryption per request that reads it (AES-GCM, microseconds), one encryption per change",
        scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, ops: 5 },
      },
      {
        id: "store",
        name: "An id in the cookie, the data on the server",
        summary: "The same `session()`, its data in a store: bun:sqlite by default (a file), or the app's (a function pair get/set). The cookie holds a random id, signed.",
        code: `// the same API; the store chosen once (fk/routes)
export default sessions({ store: "sessions.sqlite" });

session().set({ userId: user.id });
session().clear(); // ended at once: its cookie, replayed, opens nothing`,
        pros: ["A session ended at once: a stolen id revoked (the user's other sessions, on other devices, go on)", "No size limit", "The data never leaves the server"],
        cons: ["A store to keep, cleaned of expired sessions, shared by every machine (SQLite: one)", "A read per request that has a session", "A configuration where the other has none"],
        cost: "Server only: a SQLite read per request with a session (~µs), a write per change",
        scores: { dx: 4, performance: 4, size: 5, effort: 3, familiar: 4, security: 5, ops: 3 },
      },
      {
        id: "signed-cookie",
        name: "A signed cookie (React Router's way)",
        summary: "The data readable in the cookie, signed with HMAC so a change is refused.",
        code: `session().set({ userId: user.id }); // base64 JSON + its HMAC`,
        pros: ["The simplest code", "The data readable when debugging"],
        cons: ["The data readable by the browser and anything with the cookie", "The same size limit and no ending as the encrypted one"],
        cost: "Server only: an HMAC per read and change",
        scores: { dx: 5, performance: 5, size: 5, effort: 5, familiar: 4, security: 2, ops: 5 },
      },
      {
        id: "guide",
        name: "A guide only",
        summary: "No API: the docs show a session written with `cookies()` and Web Crypto, for the app to copy (Lucia's way now).",
        code: `// lib/session.ts, copied from the docs: ~40 lines of Web Crypto
export const session = { read: (request) => …, write: (data) => … };`,
        pros: ["Nothing in fk", "Every line in the app's hands"],
        cons: ["Security copied by hand into every app: the mistake the feature exists to prevent", "No types, no errors with the fix"],
        cost: "0",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, security: 2, ops: 5 },
      },
    ],
  },
  {
    slug: "i18n",
    title: "Internationalization",
    question: "How does an app speak several languages: the locale in the URL, its messages, its dates and numbers, with only what a page needs in the browser?",
    status: "built",
    chosen: "routes-messages",
    criteria: [
      { key: "bundle", label: "Bundle", hint: "the messages and code a page carries (higher: less)" },
      { key: "translators", label: "Translators", hint: "how a translator, not a developer, works on the messages" },
    ],
    notes: [
      "Today: nothing. An app can put its pages under `routes/[locale]/` and read `params().locale`, but every link must add the locale, nothing detects the reader's language, nothing tells search engines the other versions (hreflang), and the messages are the app's to load.",
      "The platform does the hard half, no package: `Intl` formats numbers and currencies (`NumberFormat`), dates (`DateTimeFormat`), relative times, lists, a language's name (`DisplayNames`), and chooses a plural (`PluralRules`: one, few, many, other, as each language has them). `Accept-Language` says what the reader asked for; `<html lang>` and `dir` (right to left) what a page is in. fk takes no dependency (decided 2026-12-21).",
      "What only a framework can do: the locale in the URL with the file router (`/pt/posts/x` is routes/posts/[slug].tsx, the locale read apart), links and `navigate()` keeping it (`href(\"/posts/[slug]\")` gives `/pt/posts/x` on a Portuguese page), the root sending a reader to their language, hreflang links in every page's head, static pages written once per locale (`prerender()`), and the messages a page needs, in its locale only, sent with it.",
      "Messages as functions, not strings to parse: `hello: (name: string) => 'Olá, ' + name`, a plural through `Intl.PluralRules`. Typed (a parameter missing is an error), no message format to parse in the browser (ICU's parsers weigh kilobytes), and the compiler can tell which messages a page uses (`t.hello`, read statically). A translator's tools speak JSON or ICU, not TypeScript: a file per locale they can open is the trade to weigh.",
      "A trap to avoid: a date formatted on the server with its time zone and again in the browser with the reader's differs, and hydration then shows a mismatch. The locale's time zone set once (or the date formatted where it is shown, in the browser) is part of the design.",
      "Reviewed for its DX before building: `satisfies Messages` by hand (forgotten, a translation missing passes) → the build compares each locale's file with the default's and names what is missing; `plural(\"en\", n) === \"one\" ? …` → `plural(n, { one, other })`; `new Intl.NumberFormat(locale(), …)` at each render (verbose, and Intl's constructors are slow to make) and dates differing between the server's time zone and the browser's → `format.number` / `format.date`, cached, in the app's time zone; no way to switch language → `href(url(), { locale })`, the choice remembered; translators' tools → export and import, not a second format; and a strength to keep: a message returning JSX for a link inside a sentence.",
      "Translated paths left out (decided 2026-12-21). A section's name per locale (`posts` → `artigos`) needs a table checked against the routes, collisions found per locale, the table in the browser for links, and redirects when a name changes; a content's slug per locale (`hello-world` → `ola-mundo`) is data: only the page's load knows the other locales' (an `alternates` it would return for the language switcher and hreflang). A distinct URL per locale (`/pt/…`) and hreflang are what search engines ask; the words of a path weigh little, and large sites (MDN, GitHub's docs, Apple) keep theirs. An app storing a slug per locale already gets `/pt/posts/ola-mundo` from `routes/posts/[slug].tsx`; only switching language on such a page lands on the same slug in the other locale.",
      "Built (routes-messages), a first step. The server reads a request's locale before anything (`localize`): its path's prefix, or, for a server function's call or form, its page's; the request the routes see without it, so the manifest, middleware, loads and endpoints are unchanged. The router's base is the locale's prefix: links, href() and navigate() keep it; a link with `hreflang` is left to the browser (a full load, the other locale's messages). Measured: an app without routes/i18n.ts +14 B gzip (test/routes-app; first +169 B: the base and the path's prefix worked out in FileRouter and preloadRoutes for every app, now passed by the generated client when there are locales). Checked in Edge: /pt hydrated in Portuguese, a click updating a plural (\"2 itens\"), a navigation keeping /pt with its data in Portuguese, the switcher a full load in English. Not yet then: a page's messages only and prerender() per locale (done after, see below), translators' export and import.",
      "Second step built: messages per page and prerender() per locale. Each message an export of its own (a bundler drops exports nobody imports, never some of an object's properties). The CLI follows each route file's imports within the app (Bun.Transpiler's scanImports, Bun.resolveSync) and keeps the messages whose names it finds; a computed read (`t[key]`, `...t`) keeps them all. `.fk/messages/<locale>/<route>.ts` re-exports a route's, and the browser imports them with the route's code (`withMessages`), its locale's only; the page's head announces them with the route's scripts. Tested: a message no page reads is in no browser file. Static pages and their data are keyed by the page's public path (`/pt/about`): before, a request for /pt/… was sent the default locale's static file.",
      "Measured against the others (bench/i18n/size.ts): 2 locales × 500 messages, a page showing 3 in Portuguese, the JavaScript it loads for its translations (gzip, minus the same page written by hand): fk 466 B, Paraglide 3 4,284 B, use-intl 4 (next-intl's core) 15,432 B. Then built: `dir=\"rtl\"` for a right-to-left language, the locales typed (a name not in routes/i18n.ts a type error), and `fallback` (`{ \"pt-PT\": \"pt-BR\" }`: a variant's file holds what differs, the build and each page's messages taking the rest from the chain).",
      "Then: a link to another locale's page is a full load with or without `hreflang` (the router told the app's locales by configureLocales, in place of its hreflang check: +1 B for an app without i18n), and `fk messages export` / `import` for translators (flat JSON, a message's `{name}` its parameter; one with logic listed, to edit in its file).",
      "The experiment that decides: the same blog in two locales (a home, a post, a date, a plural, a link) with each option and with Next (next-intl), Nuxt (@nuxtjs/i18n), SvelteKit (Paraglide) and Astro: lines and files to set it up, the JavaScript and messages a page sends (one locale, three, thirty), what a missing translation or a typo in a key does, and the time to render a page.",
    ],
    frameworks: [
      {
        name: "Next.js (next-intl)",
        code: `// a library; Next's App Router has no i18n of its own
// app/[locale]/layout.tsx, i18n/routing.ts (defineRouting), middleware.ts, i18n/request.ts
const t = useTranslations("Home");
<h1>{t("title")}</h1>`,
        complaints: [
          "No i18n in the App Router: a library, a `[locale]` folder around every page, a middleware, a request config",
          "Its server components opt the page into dynamic rendering unless each page sets the locale for static rendering",
          "Keys as strings: a typo found at run time unless types are set up",
        ],
      },
      {
        name: "Nuxt (@nuxtjs/i18n)",
        code: `// a module (vue-i18n underneath), as its docs show
// nuxt.config: i18n: { locales: [...], strategy: "prefix_except_default", lazy: true }
const { t } = useI18n();
<h1>{{ t("home.title") }}</h1>`,
        complaints: [
          "vue-i18n's runtime and message compiler in the bundle; lazy loading of locale files to configure",
          "Messages as strings in JSON, keys untyped by default",
        ],
      },
      {
        name: "SvelteKit (Paraglide)",
        code: `// a compiler (Svelte's CLI sets it up): messages/*.json compiled to functions
import { m } from "$lib/paraglide/messages.js";
<h1>{m.home_title()}</h1>`,
        complaints: [
          "A compile step and a project file of its own (inlang)",
          "Each message function holds every locale's text: a page sends all locales of the messages it uses",
          "Its SvelteKit adapter deprecated in 2.0: setups changed across versions",
        ],
      },
      {
        name: "Astro",
        code: `// astro.config: i18n: { locales: ["en", "pt"], defaultLocale: "en", routing: { prefixDefaultLocale: false } }
import { getRelativeLocaleUrl } from "astro:i18n";
getRelativeLocaleUrl("pt", "posts/x"); // "/pt/posts/x"`,
        complaints: ["Routing only: the messages and their loading are the app's", "One folder per locale under src/pages"],
      },
    ],
    options: [
      {
        id: "routes-messages",
        name: "Locales in routes/, messages as typed functions, only what a page uses",
        summary: "`routes/i18n.ts` (optional, as routes/session.ts) names the locales, the default and the app's time zone; the router reads the locale from the URL (`/pt/…`, the default with no prefix), `href`, links and `navigate()` keep it, `alternate(locale)` is the same page in another (the choice remembered in a cookie, over Accept-Language), the root sends a reader to their language, every page's head gets its hreflang links, `prerender()` writes each locale. `messages/<locale>.ts` exports functions; the build checks each against the default's (a key or a parameter missing: an error naming it, no `satisfies` to remember). `messages()` gives the current locale's; the build follows a route's imports, sees which messages it reads (`t.hello`) and sends those only, in its locale only. `plural(n, { one, other… })` picks a form with `Intl.PluralRules`; `format.number`, `format.date` are `Intl` cached, in the app's time zone (the same text on the server and in the browser: no hydration mismatch). A message can return JSX (a link inside a sentence). `fk messages export` / `import` hand translators a flat JSON per locale.",
        code: `// routes/i18n.ts
import { locales } from "fk/i18n";
export default locales({ default: "en", others: ["pt", "es"], timeZone: "America/Sao_Paulo" });

// messages/en.ts: the default's, the others checked against it at the build
import { plural } from "fk/i18n";
export const hello = (name: string) => \`Hello, \${name}\`;
export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} items\` });
export const terms = (link: (text: string) => JSX.Element) => <>I agree to the {link("terms")}</>;

// messages/pt.ts: no \`satisfies\`; a key or a parameter missing is a build error
//   messages/pt.ts: fk expected \`items\` (in messages/en.ts) and found none
export const hello = (name: string) => \`Olá, \${name}\`;
export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} itens\` });
export const terms = (link: (text: string) => JSX.Element) => <>Aceito os {link("termos")}</>;

// any component, load or server function: typed, the locale from the URL
const t = messages();
<p>{t.hello(user.name)} · {t.items(cart.length)}</p>
<p>{format.number(total, { style: "currency", currency: "BRL" })} · {format.date(post.date, { dateStyle: "long" })}</p>
<a href={href("/posts/[slug]", { params: { slug } })}>…</a> // /pt/posts/x on a Portuguese page
<a href={alternate("en")} hreflang="en">English</a>        // this page in English, the choice remembered

// translators: a file per locale for their tools, and back
// fk messages export                    →  translations/pt.json
// fk messages import translations/pt.json`,
        pros: [
          "The URL, links, language switching, redirect, hreflang and static pages handled where the router already is",
          "A translation missing is a build error naming the key and the file: nothing to declare",
          "A page sends its messages, in its locale: not every message, not every locale",
          "Plurals for every language (Intl.PluralRules), numbers and dates cached and in one time zone (no hydration mismatch)",
          "A sentence with a link or bold inside is a function returning JSX, typed (ICU and JSON make it markup in a string)",
          "Translators keep their tools: export and import, the code stays the one way",
        ],
        cons: [
          "The compiler's work to find a page's messages (a dynamic `t[key]` sends all of them)",
          "A message with logic (a function beyond text and plurals) exports as a note, not as text to translate",
          "Translated paths not here, by choice (2026-12-21): /pt/posts/x, the same path in every locale (see the notes)",
          "A second reserved file in routes/",
        ],
        cost: "Estimate: the router's locale ~150–300 B gzip for an app with i18n.ts, plural and format ~100 B each when used; each page's messages, its own; 0 B without",
        scores: { dx: 5, performance: 5, size: 5, effort: 1, familiar: 4, bundle: 5, translators: 4 },
        recommended: true,
      },
      {
        id: "routing-only",
        name: "The locale in the URL only (Astro's way)",
        summary: "`routes/i18n.ts` and everything the router does with a locale (the URL, links, redirect, hreflang, static pages); the messages left to the app: plain objects, or any library.",
        code: `export default locales({ default: "en", others: ["pt"] });
// messages: the app's
const t = locale() === "pt" ? pt : en;`,
        pros: ["The part only a framework can do, and nothing more", "Any message tool: a translator's JSON, ICU"],
        cons: ["Each app loads its messages itself, usually all of them, every locale", "No types across locales unless the app writes them"],
        cost: "Estimate: ~150–300 B gzip for the router's part; the messages the app's",
        scores: { dx: 3, performance: 4, size: 4, effort: 4, familiar: 4, bundle: 2, translators: 4 },
      },
      {
        id: "message-functions",
        name: "Every message a function holding every locale (Paraglide's way)",
        summary: "Messages compiled into one function each, `m.hello(name)`, its text for every locale inside, chosen by the current one; only the messages a page imports are bundled.",
        code: `import { m } from "fk/messages"; // written from messages/*.json
<p>{m.hello({ name })}</p>`,
        pros: ["Only the messages used, by the bundler alone", "JSON for translators"],
        cons: ["Every locale's text of each message in every page: 30 locales, 30 texts each", "A generated module to keep in step"],
        cost: "Estimate: per message used, every locale's text",
        scores: { dx: 4, performance: 5, size: 3, effort: 3, familiar: 3, bundle: 3, translators: 4 },
      },
      {
        id: "guide",
        name: "A guide only",
        summary: "`routes/[locale]/` as today, the locale passed to every link by hand, Intl for formats, messages the app's.",
        code: `<a href={\`/\${params().locale}/posts/\${slug}\`}>`,
        pros: ["Nothing in fk"],
        cons: ["Every link written with its locale: one forgotten sends the reader to the default", "No detection, no hreflang, every locale's messages loaded"],
        cost: "0",
        scores: { dx: 1, performance: 4, size: 5, effort: 5, familiar: 3, bundle: 2, translators: 3 },
      },
    ],
  },
  {
    slug: "server-function-input",
    title: "Server functions: input, result, files",
    question: "How does a server function take its input (checked, typed, from a form or from code, files included) and give its result (data, or an error the caller expects), the same with a native form, an onSubmit, or any form library?",
    status: "built",
    chosen: "schema-result",
    criteria: [
      { key: "errors", label: "Expected errors", hint: "a business error (wrong password, captcha needed) handled typed, without try/catch" },
      { key: "libraries", label: "Any form library", hint: "works the same from a native form, an onSubmit, TanStack Form or any other: fk owns no form state" },
      { key: "nojs", label: "Without JavaScript", hint: "a form that posts before (or without) the page's code" },
      { key: "files", label: "Files", hint: "a file in a form or in a call from code: limited, its progress shown" },
    ],
    notes: [
      "Today: `server(fn)` takes JSON arguments, or one FormData as a form's body. Its parameter types are not checked (a public endpoint: anything can arrive); an `error()` it returns makes the call reject with a Response (`await e.json()`, `unknown` in a catch); a `File` inside an object becomes `{}` (JSON); a FormData is parsed whole into memory, the only limit Bun's 128 MB for the whole server; a call tells nothing of its upload's progress (a fetch). `formResult(fn)` and `pending(fn)` give a page `{ data } | { error, status }` and whether a call is on its way.",
      "What a real app does (a shop, about 20 forms, React Hook Form and Zod on Next.js): the schema validates in the browser only, the Server Action takes its DTO unchecked; the form's schema is not the function's (the form has `phone: { ddd, ddi, number }`, the call sends one string); every action returns a hand-written union (`ServerActionSuccess(data)` / `ServerActionFailure({ title, description, status, tag })`), because Next hides a thrown error's message in production and TypeScript does not type what is thrown; the errors are business ones (`HASHER_BUSY` with a 503 and a cooldown, `CAPTCHA_REQUIRED`), field errors come from the form's schema in the browser; the form library owns the state (`isSubmitting`, `setFocus`, `setError`), the framework's form helpers unused.",
      "So, whatever is chosen: fk owns no form state (a native form is one caller, a library another); the schema, when there is one, is the function's (its input, a DTO), not the form's; the error an app returns is its own shape (a `tag`, a message), not forced into fields; field errors only for what fk validates itself.",
      "Standard Schema (standardschema.dev): the interface Zod, Valibot and ArkType implement, `schema[\"~standard\"].validate(value)` → `{ value }` or `{ issues: [{ message, path }] }`, its types in `~standard.types`. fk declares the interface itself: any of them, no package (GUIDELINES: no dependency).",
      "Sub-decisions: (1) the input: a schema optional, `server(schema, fn)`, validated before `fn` runs, its type the parameter's; (2) the result: the call resolves `{ data, error }` for an `error()` the function returns (typed), or rejects as today; a bug (500) and the network still reject either way; (3) a form's FormData turned into the schema's object (`address.street`, repeated names as arrays), so one function serves a form without JavaScript and a call from code; (4) files in a call's object sent as multipart and rebuilt; (5) a limit per function (`maxSize`, bytes; a default near 10 MB, an error naming the function), `progress(fn)`, a warning in fk dev for a form with a file input and no `enctype`.",
      "Measured, the form's fields (`bench/server-fns/formdata.ts`): a FormData turned into an object by four rules, a name with dots nested (`address.street`, `items.0.name` an index), a name sent twice or ending in `[]` an array, an empty text and an empty file input absent, the rest as sent (strings, Files: coercion the schema's). Seven cases (a number, a checkbox checked and not, an optional field empty, a required one empty, a list of one, nested and indexed, a file and an empty file input) pass in Zod, Valibot and ArkType, each written as its docs show (Zod `z.coerce.number()`, `z.stringbool()`; Valibot `v.toNumber()`; ArkType `string.numeric.parse`). Without the empty rule an empty number field is `0` and passes (`z.coerce.number()` of \"\"): a silent bug, so empty is absent. Without `[]` a group with one box checked fails (a string, not an array). An unchecked box is `false` in Zod (`stringbool().default(false)`) and absent in Valibot and ArkType (each refuses a default of another type than its input's).",
      "Measured, the types (`bench/server-fns/types.ts`, tsc over 500 functions with a call site each): the input written by hand from the schema against inferred by `server(schema, fn)`: Zod 0.16 / 0.16 s (instantiations 322k / 392k), Valibot 0.24 / 0.24 s (500k / 498k), ArkType 0.36 / 0.42 s (1.51M / 1.74M). The inference costs ~0 in Zod and Valibot, +17% in ArkType: the schema library's own types are what costs. A wrong call, `data` read before `error` is checked, and the error's type (the function's `tag`, or the validation's `issues`) checked by `@ts-expect-error`.",
      "Measured, a 100 MB upload (`bench/server-fns/upload.ts`, a fresh server each, median of 5): `request.formData()` (today) 222 MB of peak memory, 284 ms; a streaming multipart parser writing a file's bytes to disk as they come (a prototype, Bun only, ~90 lines) 27 MB, 144 ms; the raw body to `Bun.write` 4 MB, 41 ms. Streaming takes 8× less memory and half the time, so one way serves every size: a file over a threshold written to a temporary file, the function getting a `File` either way (`Bun.file`). The prototype checked byte for byte: sizes 0 to 3 MB, chunks of 1 byte to 64 kB, data holding a delimiter's start.",
      "Measured, the browser (`bench/server-fns/size.ts`, gzip of a page calling a server function, against today's 522 B): the `{ data, error }` result +36 B; files in a call's object as multipart +88 B more (+124 B); `progress()` +8 B for every page (its hook), +324 B in a page that imports it. Validation, the form's rules and the streaming parser run on the server only: 0 B in the browser.",
      "Built: schema-result, as recommended. `server(schema, fn, { maxSize })`, a call resolving `{ data }` or `{ error, status }` (on the server too), the four form rules, files in a call, the form's body read as it comes, `progress(fn)`, `error(body, status, { headers })`, and the build's warning for a posted form with a file input and no `enctype`. Changed from the study on the way: a file's place in the call's JSON is a marker, `{ \"fk:file\": n }`, not a path walked in the browser (the walker cost +84 B more: +230 B against +146 B; the marker only read in a call that has files); an error with none typed is any JSON object (`{ [key: string]: unknown }`), not `unknown` (which holds undefined and null: neither `error === undefined` nor `!error` could tell the data), and with a schema it is left out when the function types its own; each error's body has the others' keys as `?: undefined`, so `error?.tag === \"BUSY\"` compiles with a schema's `{ issues }` beside it (found by writing the guide's examples in a probe: three ways people read an error did not compile); a name reaching a prototype (`__proto__.x`) or an index past the form's size is a 400; Bun reads an empty file input's `filename=\"\"` as no name, so the empty rule is no bytes and no name. Measured: 590 tests; the parser byte for byte over files of 0 to 3 MB cut in chunks of 1 byte to 64 kB; the seven form cases through fk's own rules in Zod, Valibot and ArkType; in Edge with Zod, a native form with and without JavaScript, a call's 422 and a typed 503, a 3 MB file in a call's object (its bytes summed on the server) with its progress, a native form with a file: 7 of 7, no browser error. A page that calls a server function: +146 B gzip.",
    ],
    frameworks: [
      {
        name: "Next.js (Server Actions)",
        code: `"use server";
export async function save(prev: State, form: FormData) {
  const parsed = Schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
}
// the page: const [state, action] = useActionState(save, {});`,
        complaints: [
          "A thrown error's message hidden in production (a digest only): every app returns its errors as values, its own union",
          "No validation of its own; the parameters' types unchecked",
          "1 MB body by default for every action (serverActions.bodySizeLimit); no upload progress (a fetch)",
        ],
      },
      {
        name: "SvelteKit (remote functions, since 2.27, experimental)",
        code: `export const save = form(v.object({ title: v.string() }), async ({ title }) => { … });
export const like = command(v.string(), async (id) => { … });
// <form {...save}> … {#each save.fields.title.issues() as issue}…`,
        complaints: ["Three kinds of function (query, command, form) to choose between", "Still experimental: its API changing between minor versions"],
      },
      {
        name: "Astro (Actions)",
        code: `export const server = { save: defineAction({ accept: "form", input: z.object({ title: z.string() }), handler: async ({ title }) => { … } }) };
const { data, error } = await actions.save(formData);
if (isInputError(error)) error.fields.title;
await actions.save.orThrow(formData); // the other way`,
        complaints: ["Zod only for `input`", "Two ways to call (`{ data, error }` and `.orThrow()`)", "Actions in one file, `src/actions`"],
      },
      {
        name: "TanStack Start",
        code: `const save = createServerFn({ method: "POST" })
  .inputValidator(Schema)
  .handler(async ({ data }) => { … });
try { await save({ data: values }); } catch (e) { … }`,
        complaints: ["Errors thrown: a catch, untyped", "A FormData validated by hand (`data instanceof FormData`)"],
      },
    ],
    options: [
      {
        id: "schema-result",
        name: "An optional schema, the call resolving { data, error }",
        summary: "`server(schema, fn)` (Standard Schema, optional: `server(fn)` stays) validates the input before `fn` runs; a failure answers 422 with `{ issues }` (each path and message), the function not called. The call resolves `{ data, error }`: `error` an `error()` the function returned (typed by them) or the validation's; a bug (500) and the network reject. The same shape as `formResult`. A form's FormData becomes the schema's object by four rules (dots nested, `[]` or repeated an array, empty absent, the rest as sent); files in a call's object go as multipart; a form's body read as it comes, a large file written to disk (memory flat, one way for every size). A limit per function in bytes (`maxSize`; a default near 10 MB, its error naming the function and the option), `progress(fn)`, and in fk dev a warning for a form with a file input and no `enctype`.",
        code: `export const signIn = server(SignInInput, async ({ credential, password }) => {
  const r = await api.signIn({ credential, password });
  if (r.busy) return error({ tag: "HASHER_BUSY" }, 503, { headers: { "retry-after": "5" } });
  return redirect("/");
});

// any form library's onSubmit, or a native form's (the same function without JavaScript)
const { data, error } = await signIn(values);
if (error?.tag === "HASHER_BUSY") busy.start();`,
        pros: [
          "A business error typed, no try/catch, no union to write by hand (what the real app built 20 times)",
          "The input checked and typed once, by the function's schema",
          "One function for a form without JavaScript, an onSubmit and any library",
          "The same shape as formResult: one way to read a result",
        ],
        cons: ["A read pays a destructure (`const { data } = await f()`): a page's reads go through `load`", "Changes today's call (it rejects): no users yet"],
        cost: "Measured: +36 B gzip (the result) and +88 B (files in a call) for a page that calls a server function; `progress()` +324 B only where imported (+8 B its hook); the rest on the server. tsc: ~0 with Zod and Valibot, +17% with ArkType. A 100 MB upload: 27 MB of memory against 222 today",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, errors: 5, libraries: 5, nojs: 5, files: 4 },
        recommended: true,
      },
      {
        id: "schema-throw",
        name: "An optional schema, errors rejecting (TanStack Start's, tRPC's way)",
        summary: "The same schema and transport; the call resolves the data, an `error()` rejects with a typed error, read with a guard (`isError(signIn, e)` → `e.data` typed).",
        code: `try {
  await signIn(values);
} catch (e) {
  if (isError(signIn, e) && e.data.tag === "HASHER_BUSY") busy.start();
}`,
        pros: ["A read gets its value directly", "Familiar to tRPC's users"],
        cons: ["A catch and a guard for every expected error", "An error not handled goes unnoticed until it happens", "Two shapes: formResult's and the call's"],
        cost: "Estimate: as schema-result, and the guard",
        scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 4, errors: 3, libraries: 4, nojs: 5, files: 4 },
      },
      {
        id: "both",
        name: "{ data, error } and .orThrow() (Astro's way)",
        summary: "schema-result, and `fn.orThrow(args)` resolving the data, rejecting on an error.",
        code: `const { data, error } = await signIn(values);
const posts = await getPosts.orThrow();`,
        pros: ["Each call site chooses"],
        cons: ["Two ways to call the same function (GUIDELINES: one way)", "Each team's style per file"],
        cost: "Estimate: schema-result + ~40 B",
        scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, errors: 5, libraries: 5, nojs: 5, files: 4 },
      },
      {
        id: "guide",
        name: "As today, a guide",
        summary: "No schema in fk: the guide shows Zod inside the function, `Object.fromEntries(form)`, and `error()` caught as a Response; files only as a whole FormData.",
        code: `const signIn = server(async (input: unknown) => {
  const parsed = SignInInput.safeParse(input);
  if (!parsed.success) return error({ fields: z.flattenError(parsed.error).fieldErrors }, 422);
});`,
        pros: ["Nothing to build"],
        cons: ["The type unchecked unless each app remembers", "try/catch and `await e.json()` for every expected error", "A File in an object lost"],
        cost: "0",
        scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, errors: 1, libraries: 3, nojs: 4, files: 2 },
      },
    ],
  },
  {
    slug: "static-export",
    title: "A site with no server (GitHub Pages, any static host)",
    question: "How does an app of routes/ whose pages are all known at build time become a folder of files any static host serves (GitHub Pages, Netlify, S3, a CDN), navigations and all, with no Bun process running?",
    status: "built",
    chosen: "data-by-path-and-static-build",
    criteria: [
      { key: "hosts", label: "Hosts", hint: "where the result can go: a static host, or only a server running Bun" },
      { key: "honest", label: "No silent loss", hint: "what cannot work without a server is said at build time, not found broken in production" },
    ],
    notes: [
      "Today: `prerender()` writes each listed page's HTML and its loads' data, but as numbered files (`0.html`, `1.json`) with a `manifest.json` that only fk's server reads; a navigation asks for the next page's data at the page's own URL with an `x-fk-data` header (src/routes.ts `ask`). A static host ignores headers and answers the HTML: on GitHub Pages the first page shows, and the first click breaks. An app with `index.html` and no routes/ already works there (`fk build index.html`: files only).",
      "What a static host can do: send a file for a path (`/about` finds `about.html` or `about/index.html` on GitHub Pages), a `404.html` for any other path, and nothing else: no headers set per response, no cookies, no code before the file. What needs a server, so cannot be in such a site: server functions and endpoints, middleware that decides per request (a session, a guard), pages rendered per request (no `prerender`, or outside their list), the root sending a reader to their language (Accept-Language), and onResponse's headers.",
      "A project site lives under a path (`https://user.github.io/repo/`): every URL fk writes (its scripts, styles, links, data) needs that base, or the site loads nothing. The router's `base` exists; the build's assets and the static pages' links would follow it.",
      "Reviewed for its DX before building, five gaps in the first recommendation: (1) a link written by hand ignores the base: the router adds it in href() and navigate() only, and treats `<a href=\"/docs/x\">` under the base `/fk` as another app's (src/router.ts), so every hand-written link of a project site points at the domain's root, these docs' hundreds of them; (2) `prerender()` in every page file, even without parameters, is SvelteKit's `prerender = true`, file by file; (3) the file form depends on the host: `posts/x.html` serves `/posts/x` on GitHub Pages, Netlify and Cloudflare, not on S3, and `posts/x/index.html` makes GitHub Pages redirect `/posts/x` to `/posts/x/`, a round trip on each first visit; (4) brotli and gzip copies are of no use on a host that compresses itself; (5) the build cannot tell a header onResponse sets (lost in silence) from a guard (the site broken): only the second is an error.",
      "Measured, a prototype (branch static-prototype): data asked for by path (`/docs/x/__fk/2.json`, the server answering it too), the router's link hook giving an absolute link the base, the docs rendered page by page into a folder under `/fk/` (58 pages, 54 data files, 404.html; the server's side of the base simulated on the HTML). Served by a plain file server with GitHub Pages' rules (a file, or path.html, or 404.html), knowing nothing of fk, and clicked through in Edge: 10 of 11 pass, no browser error. The header's, the sidebar's and a guide's text's links navigate in the app (those the browser makes after a navigation too), each page's data a file; a page with parameters (`/fk/lab/file-routing/__fk/7.json`); the back button; a guide opened directly hydrates from its file; a path no page has shows 404.html. The one failing: the layout's `<link rel=\"stylesheet\" href=\"/style.css\">` has no base. So the base is every absolute URL the app writes (`<a href>`, `<link href>`, `<img src>`, `<script src>`, `<form action>`), not links alone.",
      "Measured, the server: a data request recognized by its path costs 5 ns with a check first (the URL ends in `.json` and holds `/__fk/`, then the regex), against 18 ns for today's header read; the regex alone, on every page's request, would be 130 ns.",
      "Measured, the build: every server-only feature is known when it builds, from what fk already has: server functions (the plugin's ids), endpoints and sockets (scanRoutes), sessions (routes/session.ts), a middleware that answers (the build runs it: already an error for prerender), a page with parameters and no list: errors; onResponse's headers (the build runs it and sees what it sets) and i18n's root redirect: warnings. The docs have none: all of it static.",
      "Built: `fk build --static [--base]` and data by path for every app. A bug review found six, each with its test: server functions' calls under a base (the browser's fetch had none), a layout's data asked for again on every navigation under a router's base (its key with the base in one place, without in another: a locale's prefix had it too), hreflang naming the build's localhost, `aria-current` under a locale's prefix, a srcset's data: URI split on its commas, a POST taken for a data request. The docs served under /fk by a plain file host, clicked through in Edge: 11 of 11, no browser error. The cost: 0 B for a page without a base; +172 B gzip for an app with routes/ (data by path ~88, the layout's key ~76; first measured +434, the URL attributes' code kept by a constant the minifier did not see through: read where used, it is gone); the server the same.",
      "Found on the way: a view transition that never ends in the test browser was the harness's flags (`--disable-gpu-vsync`, `--disable-frame-rate-limit`: animations on the compositor never start); with its `--frames` option, real frame pacing, every navigation passes. Not fk's: UI tests use `--frames`.",
      "The experiments that decide: the docs site built as a static folder and served by a plain file server (Bun.serve of the folder, no fk), under a base (`/fk/`), clicked through in Edge: every navigation, a hand-written link, the back button, a 404; the cost of a data request by path for apps with a server (the path recognized on each request); how many of an app's features the build can tell are server-only (server(), endpoints, middleware that answers, sessions, i18n's redirect) and name in an error, and which only warn (onResponse's headers).",
    ],
    frameworks: [
      {
        name: "Next.js (output: \"export\")",
        code: `// next.config.js
module.exports = { output: "export", basePath: "/repo", trailingSlash: true };
// dynamic routes list their params: generateStaticParams()`,
        complaints: [
          "Many features unsupported in export (middleware, cookies, image optimization, ISR, route handlers beyond GET); some found at build, some at run time",
          "basePath and trailingSlash set by hand for GitHub Pages; assets break without them",
        ],
      },
      {
        name: "SvelteKit (adapter-static)",
        code: `// svelte.config.js: adapter: adapter({ fallback: "404.html" }), paths: { base: "/repo" }
// src/routes/+layout.ts
export const prerender = true;
// navigation data: /path/__data.json, the same URL form with a server or without`,
        complaints: ["Every route must opt in to prerendering (the root layout's prerender = true)", "A route that cannot be prerendered fails the build: the message names it"],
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
        summary: "A navigation asks for a route's data at a path of its own (`/posts/x/__fk/1.json`: the page's path, the route's id, under the prefix fk already keeps), not with a header: fk's server answers it as today, and a static host finds a file there. `fk build --static` writes a folder any static host serves: every page is static by the flag itself (a page without parameters writes nothing more; one with parameters lists its paths, or the build names it and asks), each page as `posts/x.html` (no redirect on GitHub Pages, Netlify, Cloudflare; S3 told in the guide), each data file at the path the router asks, the error page as `404.html`, no brotli or gzip copies (the host compresses). `--base /repo/` for a project site, and inside the app an absolute path is the app's own: `<a href=\"/docs/x\">` gets the base as it renders, on the server and in the browser, as navigate() already does, so the app's code does not know where it is published (another app on the same origin is a full URL). What needs a server is a build error naming it and the fix (a server function, an endpoint, a middleware that answers when the build renders, sessions); what would be lost in silence is a warning (onResponse's headers, with the host's way to set them).",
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
          "Changes what an absolute link means under a base for every app: another app on the same origin needs its full URL",
          "A flag to know (`--static`), as SvelteKit's adapter or Next's output",
        ],
        cost: "Estimate: ~0 B in the browser (a URL built instead of a header set); the build's static step already renders the pages",
        scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, hosts: 5, honest: 5 },
        recommended: true,
      },
      {
        id: "static-build-only",
        name: "fk build --static, the header kept for apps with a server",
        summary: "The same folder, but only a static build's router asks for data by path; an app with a server keeps the `x-fk-data` header.",
        code: `// the router: if (process.env.FK_STATIC) fetch(dataPath) else fetch(path, { headers: { "x-fk-data": id } })`,
        pros: ["Nothing changes for apps with a server"],
        cons: ["Two ways to ask for data, two to test", "A CDN in front of a server still cannot keep data by URL"],
        cost: "Estimate: ~20 B more in a static build's bundle",
        scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, hosts: 5, honest: 5 },
      },
      {
        id: "spa-fallback",
        name: "A single-page fallback (no prerendered data)",
        summary: "The static folder has the pages' HTML, and a navigation renders the next page in the browser, its data fetched from wherever the app says; `404.html` boots the app for any path.",
        code: `// 404.html = the app's shell; every path renders in the browser`,
        pros: ["Any route, listed or not"],
        cons: ["Loads run where? A load is the server's: here it would have to become a fetch to some API", "Search engines and first paint lose the HTML of every page not prerendered"],
        cost: "Estimate: the loads rewritten as browser fetches",
        scores: { dx: 2, performance: 3, size: 4, effort: 2, familiar: 3, hosts: 5, honest: 2 },
      },
      {
        id: "guide-only",
        name: "A guide: deploy where Bun runs",
        summary: "No static output: the guide shows a Dockerfile and a host that runs Bun (Fly.io, Railway, Render, a VPS); GitHub Pages only for apps with index.html.",
        code: `FROM oven/bun:1.4 … CMD ["bun", "dist/server.js"]`,
        pros: ["Nothing to build", "Every feature works, server functions and sessions"],
        cons: ["A content site pays for a server it does not need", "These docs cannot live on GitHub Pages"],
        cost: "0",
        scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 4, hosts: 2, honest: 5 },
      },
    ],
  },
];

// The Lab's study of "Typed routes, links and calls": /lab/typed-routes (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "typed-routes",
  title: "Typed routes, links and calls",
  question: "How does a change to a route (its file renamed, a parameter renamed, what its GET returns) become a type error " +
    "at every link and fetch that depends on it, wherever it is?",
  status: "built",
  chosen: "registry",
  criteria: [
    {
      key: "breaks",
      label: "Breaks callers",
      hint: "a route renamed, a parameter renamed or a return changed is an error at every call",
    },
    { key: "editor", label: "Editor speed", hint: "type checking stays fast with hundreds of routes (measured)" },
  ],
  notes: [
    "TypeScript does not see file names: whatever is chosen, something writes the routes' types from `routes/`, " +
      "which the CLI already reads for `.fk/server.ts`.",
    "The types must exist for `tsc` in CI, where nothing ran: SvelteKit has `svelte-kit sync`, React Router " +
      "`typegen`. fk needs no command of its own: `fk build` (63 ms for the blog) writes them, so CI runs `fk build " +
      "&& tsc`.",
    "Nothing reaches the browser's bundle but what a call needs; a helper is its own entry point, nothing for apps " +
      "without it.",
    "Data crosses as JSON: a `Date` arrives as a string, a `Map` as `{}`. The caller's type is the JSON of the " +
      "return (`Json<T>`), not the return itself.",
    "A handler returning a `Response` has no typed body; returning data is what types the call.",
    "A request body typed with no check is a lie: it is `unknown` unless a validator gives its type (Hono's " +
      "`zValidator`).",
    "Errors are Responses, not an fk format: `error(body, status)` is `Response.json` with a status, " +
      "`redirect(to)` a 302; a load or an endpoint returns or throws them. TypeScript does not type what is thrown: " +
      "an error's body is typed for the caller when it is returned.",
    "Built: `<A href params>` (TanStack Router's Link was the one liked most), `navigate(to, { params })`, " +
      "`href()`, `LoadArgs<key>`, `PageProps<typeof load>`, `fk/api`. A literal path is checked against the pages' " +
      "patterns; a string built at runtime is not. A key renamed is an error that lists the keys there are.",
    "Measured (`bun bench/types/run.ts`): `tsc` over N endpoints and N typed calls (one GET each, a parameter, a " +
      "JSON return), check time at 100 / 500 / 2,000 routes: a generated map 0.02 / 0.21 / 2.5 s; nested RPC types " +
      "0.03 / 0.50 / 7.2 s; URL strings matched against patterns 0.04 / 0.81 / 18.1 s (32 million type " +
      "instantiations, every call tried against every route).",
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
        "The types are written by `next dev` or `next build` (`next typegen` came later): CI type checks failed " +
          "without them",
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
        "Typed inside the route only: a `fetch(\"/api/…\")` elsewhere knows nothing of it (links typed only " +
          "recently, with `resolve()`)",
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
        "\"Type instantiation is excessively deep\" and a slow editor in large apps: every URL is matched against " +
          "every route",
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
      summary: "`fk dev` and `fk build` write `.fk/routes.d.ts` (and `fk-env.d.ts`, which brings it in): one entry per " +
        "file, keyed by the file's own path (`\"/posts/[slug]\"`), with its kind and module; the parameters come " +
        "from the key. `LoadArgs<\"/posts/[slug]\">`, `<A href params>`, `navigate`, `href` and `api.get` look the " +
        "key up.",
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
      summary: "A generated `./$types` beside each route (SvelteKit, React Router 7): the file imports its own params and " +
        "data, with no key to write.",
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
      summary: "A proxy client whose properties follow the URL (Hono's `hc`): `client.api.posts[\":slug\"].$get({ param: { " +
        "slug } })`, typed from a generated tree.",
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
      code: "const post = await $fetch(`/api/posts/${slug}`); // { title: string; likes: number }",
      pros: ["Nothing new to learn: write the URL", "Nothing to write in the route"],
      cons: [
        "Renaming a parameter breaks nothing: it is only `${string}` in the URL",
        "Every call is tried against every route: 7.3× slower than the map (18 s and 32 million instantiations for " +
          "2,000 routes)",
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
      cons: ["The URL is still written by hand: a renamed parameter breaks nothing", "Each call repeats the module's path"],
      cost: "types only",
      scores: { dx: 2, performance: 5, size: 4, effort: 5, familiar: 2, breaks: 3, editor: 5 },
    },
    {
      id: "route-objects",
      name: "Routes as typed objects",
      summary: "Each file exports a route made by a function (`createRoute(\"/posts/[slug]\", { load })`, TanStack): links, " +
        "params and search typed from a generated tree of them.",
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
};

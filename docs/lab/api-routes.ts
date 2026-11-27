// The Lab's study of "API routes": /lab/api-routes (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "api-routes",
  title: "API routes",
  question: "How does an app answer HTTP requests that are not pages: JSON for its own code, a mobile app, a webhook?",
  status: "built",
  chosen: "methods-and-router",
  criteria: [
    { key: "types", label: "Typed calls", hint: "the browser's call typed from the route, with no code of its own" },
    {
      key: "web",
      label: "Web standard",
      hint: "plain Request in, Response out: code and knowledge carry over to other servers",
    },
  ],
  notes: [
    "The same paths as pages: `[slug]`, `[...rest]`, folders; a file is never in the browser's bundle.",
    "A method the file does not answer gets 405 with an `Allow` header; `HEAD` comes from `GET`.",
    "A write (`POST`, `PUT`, `PATCH`, `DELETE`) from another site is refused by its `Origin`, with a list of sites " +
      "to allow per route: SvelteKit's all-or-nothing switch is a frequent complaint.",
    "Nothing is cached unless the route says so: Next.js's cached `GET` (13–14) is the most cited complaint about " +
      "its route handlers.",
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
        "Cross-site `POST`s refused with 403 by the CSRF check, for long only switchable for the whole app " +
          "(`csrf.checkOrigin`)",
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
        "Endpoints are built once into files unless they opt out (`prerender = false`) or the site renders on the " +
          "server",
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
      summary: "A file in `routes/` that exports `GET`, `POST`, `PUT`, `PATCH` or `DELETE` (and no component) answers that " +
        "path: `({ request, params }) => Response`, the `load`'s arguments (Next.js, SvelteKit, SolidStart, Astro).",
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
      cons: [
        "A path that is a page and an endpoint needs two files (or a folder for the API)",
        "Untyped `fetch` in the browser, unless typed calls are added",
      ],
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
      summary: "A route file with `load` and no component answers `GET` with its data as JSON; an `action` answers the " +
        "other methods (Remix's resource routes).",
      code: `// routes/api/posts/[slug].ts
export const load = ({ params }) => db.post(params.slug);

export const action = async ({ request, params }) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  return db.like(params.slug);
};`,
      pros: ["Reuses `load`, which fk already has: the least to build", "Returns data, not a Response: fk serializes it"],
      cons: [
        "A switch on `request.method` in `action` (Remix's most cited complaint)",
        "Headers and statuses need a Response anyway",
      ],
      cost: "0 kB in the browser",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3, types: 3, web: 3 },
    },
    {
      id: "router",
      name: "Mount a router",
      summary: "`routes/api/[...rest].ts` exports `fetch`: a Hono app's, or any function from a Request to a Response; fk " +
        "hands it every request under that path, of any method (`default` stays a page's component).",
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
      summary: "Both, each file choosing: a file that exports `GET`, `POST`… answers its path; a catch-all that exports " +
        "`fetch` hands its whole path to a router. An API starts as method files, and one that grows, or that will " +
        "leave the app, lives in a Hono app mounted in one line, which moves to its own project unchanged.",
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
        "The Request reaches the app unchanged (its path keeps `/api`): the same URLs before and after the move, " +
          "behind the same origin",
        "The most specific file wins, as for pages: a method file next to the catch-all answers its own path",
      ],
      cons: [
        "Two ways to write an endpoint: the docs say when to use which",
        "The mounted app's middleware does not run for method files (and the reverse)",
        "Moved to another origin, the app needs CORS, and the browser's URLs change unless a proxy keeps `/api`",
      ],
      cost: "0 kB in the browser; fk's router learns `fetch` besides the method exports; Hono's own size on the server, " +
        "only when used",
      scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 5, types: 4, web: 5 },
      recommended: true,
    },
    {
      id: "negotiate",
      name: "Page and endpoint in one file",
      summary: "A page's file may export `GET`, `POST`…; a request that does not ask for HTML (its `Accept`) gets the " +
        "handler, a browser gets the page (SvelteKit allows `+server.ts` next to `+page`).",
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
};

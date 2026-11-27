// The Lab's study of "Middleware": /lab/middleware (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "middleware",
  title: "Middleware",
  question: "Where does an app check something once for many routes (the signed-in user of /admin, a header, a locale) " +
    "before their loads and endpoints run?",
  status: "built",
  chosen: "folder",
  criteria: [
    {
      key: "security",
      label: "Covers all",
      hint: "runs for every way into a route: the page, a navigation's data request, an endpoint (and later actions)",
    },
    {
      key: "clear",
      label: "Visible",
      hint: "which requests it runs for can be read from the files, no path checks by hand",
    },
  ],
  notes: [
    "Why: a layout's load is no guard. A navigation asks for each route's data on its own (as in Remix and " +
      "SvelteKit), so a page's data request does not run the layout's load: a section protected in its layout only " +
      "leaks its pages' data. Today a page checks in its own load or calls parent(); fk answers a data request only " +
      "for a file that renders its path (404 otherwise).",
    "Whatever is chosen runs on every way in: the whole page, a navigation's data request (`x-fk-data`), an " +
      "endpoint, and the actions to come. A check that some of them skip is the hole it was meant to close.",
    "What it finds (the user, a locale) reaches the loads and endpoints under it, typed, without loading it again: " +
      "as parent() does, once per request.",
    "Server only: nothing of it in the browser's bundle. A guard in the browser (Nuxt's route middleware) only " +
      "redirects sooner; the server's check is the one that counts.",
    "Built (unreleased): `middleware.ts` per folder. It runs before the page (fk's generated server), the " +
      "navigation's data (dataResponse, for the path's page whichever file is asked) and endpoints (after the Origin " +
      "check, before the handler or a mounted router), each once per request, kept on the Request as loads are. " +
      "`locals` are typed from the generated routes' types, which list the middleware above each file. A file beside " +
      "a guarded folder and named as it is warned about. The browser's bundle +10 B gzip; requests per second the " +
      "same (home 10,841 → 11,307/s, API GET 39,541 → 39,515/s).",
    "Code after the route (a cookie or headers on the answer, timing, an error replaced): `onResponse`, see " +
      "\"Middleware after the route\".",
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
        "One file for the whole app: a section is a path test written by hand (`startsWith(\"/admin\")`), easy to " +
          "get wrong with a trailing slash or a new folder",
        "Its docs warn that a guard in +layout.server.ts does not protect the pages (layouts do not run again on " +
          "navigation): users find out after shipping",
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
        "One file, sections by a `matcher` of path patterns; for years on the Edge runtime only (no database " +
          "driver, no Node APIs)",
        "It cannot hand data to pages but through headers or cookies: the page loads the user again",
        "A 2025 vulnerability let a header skip it entirely (CVE-2025-29927); its docs now say not to rely on it " +
          "alone and to check close to the data",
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
        "Two kinds with the same name: route middleware runs in the browser and is no security, server middleware " +
          "has no route scope",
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
      summary: "`routes/_middleware.ts` (or the server entry) exports `handle(request, next)`, run before every route: " +
        "SvelteKit's hooks, SolidStart's middleware.",
      code: `// routes/_middleware.ts
export const handle = async ({ request, url, next }) => {
  const user = await session(request);
  if (url.pathname.startsWith("/admin") && !user) throw redirect("/login");
  return next({ user });
};`,
      pros: [
        "One place, easy to find",
        "Known from SvelteKit and SolidStart",
        "Also the place for headers on every response",
      ],
      cons: [
        "Sections by path tests by hand",
        "Grows into one long file of ifs",
        "What it passes on is hard to type per route",
      ],
      cost: "server only; a function call per request",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, clear: 2 },
    },
    {
      id: "folder",
      name: "middleware.ts per folder",
      summary: "A reserved `middleware.ts` in a folder of routes/, as `layout.tsx` is, runs before every request under that " +
        "folder (page, data request, endpoint), outermost first. It throws a Response to stop (a redirect, a 401) or " +
        "returns what the routes under it get, typed.",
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
      summary: "`layout.tsx` exports `guard`, run on every request under it (its pages' data requests too), apart from its " +
        "`load`, which still runs only when its folder's part of the path changes.",
      code: `// routes/admin/layout.tsx
export const guard = async ({ request }) => {
  if (!(await session(request))) throw redirect("/login");
};
export default (p) => <main>{p.children}</main>;`,
      pros: ["No new file: where users already put the check", "Reads as what it is"],
      cons: [
        "Endpoints have no layout: a folder of endpoints needs a layout to be guarded",
        "A layout mixes rendering and access",
        "Passes nothing on: the user is loaded again by the load",
      ],
      cost: "server only",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 2, security: 4, clear: 4 },
    },
    {
      id: "hono",
      name: "A router in the server entry",
      summary: "Nothing new in fk: an app that needs middleware writes its server (server.tsx) with Hono or plain code " +
        "around fk's handler.",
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
};

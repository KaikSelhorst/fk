// The Lab's study of "Middleware after the route": /lab/middleware-after (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "middleware-after",
  title: "Middleware after the route",
  question: "How does a middleware act on the answer too: set a cookie on every response (a session renewed), add headers " +
    "(CSP, Cache-Control), time the request, or turn an error into another response?",
  status: "built",
  chosen: "on-response",
  criteria: [
    { key: "covers", label: "Covers", hint: "headers, cookies, status, timing and errors, all of them" },
    {
      key: "typed",
      label: "Typed",
      hint: "`locals` stay inferred from what the middleware returns, with one way to pass them",
    },
  ],
  notes: [
    "Today a middleware runs only before: it stops the request (a Response) or passes `locals` down. It cannot set " +
      "a cookie on a response it does not make, so a session renewed on every request has no place but each load and " +
      "endpoint.",
    "Whatever is chosen runs on every way in, as the middleware does: the page, a navigation's data request (its " +
      "204 redirect too) and endpoints, a mounted router among them.",
    "Order: the innermost first on the way out (an onion): the folder's own middleware sees the answer before the " +
      "one of the folder above.",
    "A streamed page sends its status and headers before its body: what runs after sees the Response when it is " +
      "ready to leave, not when the last Suspense boundary is done. A time measured there is the time to the first " +
      "byte; an error inside a streamed boundary is the ErrorBoundary's, already in the page.",
    "A Response's headers can be immutable (`Response.redirect()`, one from `fetch`): fk hands over a copy it can " +
      "change, so `headers.set` never throws.",
    "Server only, as the middleware: nothing in the browser's bundle.",
    "Built (unreleased): `onResponse(fn)` in MiddlewareArgs keeps `fn` on the request; fk's generated server ends " +
      "with `respond(request, answer)`, which gives the answer untouched when nothing was kept (one map lookup), and " +
      "otherwise a copy to each callback, the innermost first, an error as a 500 with it (thrown again unless one " +
      "returns a Response). The browser's bundle the same; requests per second the same (A/B: home 9,977 and " +
      "10,200/s before, 10,666 and 9,777/s after; API GET 39,778 and 42,739/s before, 40,623 and 40,378/s after).",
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
      complaints: [
        "One file for the app: sections by path tests by hand",
        "`locals` typed by hand in env.d.ts",
        "Changing the body means reading the whole stream",
      ],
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
        "Two ways for headers: `resolve` in the hook, `setHeaders` in a load; `setHeaders` refuses `set-cookie` " +
          "and a header set twice",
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
      complaints: [
        "Values go through `context.set(createContext())`, not what it returns",
        "Middleware for the server and the browser are two different arrays",
      ],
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
      summary: "The middleware gets `next` and calls it to run the rest: what it returns is the Response, which it changes " +
        "or replaces. The onion of Hono, Koa, Astro and React Router 7.",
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
      pros: [
        "The most known form",
        "Covers all: before, after, try/catch around the route",
        "One function, its variables shared by closure",
      ],
      cons: [
        "`locals` inferred from `next`'s argument, not the return: harder to type, and two ways to pass them if " +
          "returning still works",
        "Forgetting to return `next()`'s Response, or to await it, is a silent bug",
        "Every middleware a frame on the stack around the whole route",
      ],
      cost: "server only; a closure per middleware per request",
      scores: { dx: 3, performance: 4, size: 5, effort: 2, familiar: 5, covers: 5, typed: 2 },
    },
    {
      id: "after-export",
      name: "An `after` export",
      summary: "`middleware.ts` keeps its default (before: stop or return `locals`) and may export `after({ response, " +
        "error, locals })`, run on the way out, innermost first. SolidStart's onBeforeResponse, per folder.",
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
      pros: [
        "The default stays as it is: `locals` typed by what it returns",
        "Nothing to forget: `after` returns nothing, or a Response to replace",
        "A folder may have only `after` (headers for a section)",
      ],
      cons: [
        "What before and after share goes through `locals` (the start time too)",
        "Two exports to read for one middleware",
        "Less known",
      ],
      cost: "server only; one call per `after` above the route, per request",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 3, covers: 5, typed: 5 },
    },
    {
      id: "on-response",
      name: "onResponse() inside the middleware",
      summary: "The middleware registers what runs on the way out, as `onCleanup` does in a component: " +
        "`onResponse((response) => …)`. It keeps returning `locals`; the callback sees its variables by closure.",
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
      cons: [
        "An error is seen only if the callback is given it too (`onResponse((response, error) => …)`)",
        "Not the onion people know",
      ],
      cost: "server only; a callback per call, per request",
      scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 3, covers: 4, typed: 5 },
      recommended: true,
    },
    {
      id: "headers",
      name: "Response headers in the args",
      summary: "No code after: the middleware, loads and endpoints get `headers` (a Headers) and `cookies`, written into " +
        "whatever Response the route makes. SvelteKit's setHeaders, Nuxt's setResponseHeader.",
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
      pros: [
        "The simplest: a header is set where it is known, a load too",
        "Covers the most common needs (cookies, headers, cache)",
        "Nothing runs after: no order to think about",
      ],
      cons: [
        "No timing, no status, no error turned into another response",
        "A header set twice, by two loads: which one wins must be defined",
      ],
      cost: "server only; a Headers per request, merged once into the Response",
      scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 4, covers: 2, typed: 5 },
    },
    {
      id: "generator",
      name: "A generator that yields its locals",
      summary: "`export default async function* ()`: what it yields are the `locals`, what comes back from the yield is the " +
        "Response. Before and after in one function, typed by the yield.",
      code: `// routes/admin/middleware.ts
export default async function* ({ request }: MiddlewareArgs<"/admin/middleware">) {
  const user = await session(request);
  if (!user) throw redirect("/login");
  const start = performance.now();
  const response = yield { user }; // the route runs here
  response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
}`,
      pros: [
        "One function and one way: yield is next(), `locals` typed by what is yielded",
        "Errors arrive at the yield: a try/catch around it",
      ],
      cons: [
        "Generators are rare in app code: few know `yield` gives a value back",
        "TypeScript types what comes back from a yield loosely (the Response must be annotated)",
      ],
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
};

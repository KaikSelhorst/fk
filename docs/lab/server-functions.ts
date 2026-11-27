// The Lab's study of "Server functions and actions": /lab/server-functions (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "server-functions",
  title: "Server functions and actions",
  question: "How does the browser call code that must run on the server (a database, a secret)?",
  status: "built",
  chosen: "server-fn",
  criteria: [
    {
      key: "security",
      label: "Security",
      hint: "how hard it is to expose more than meant (each call is a public endpoint)",
    },
    { key: "noJs", label: "Without JS", hint: "works before hydration, or with JavaScript off" },
  ],
  notes: [
    "Nothing runs again by itself after a call: no cache, no revalidation. The caller uses what the function " +
      "returns, or asks again (the user chose this over running the page's `load` again, as Remix and SvelteKit do).",
    "Every server function is a public HTTP endpoint: its arguments come from the network and are checked there (a " +
      "schema, or plain code), and a call from another site is refused (the `Origin` header). The middleware of the " +
      "folders above its file runs first; a module outside `routes/` gets the root's only.",
    "Arguments and results are JSON, as `load` data is (`JSON.stringify`): the result's type is `Json<R>` (a Date " +
      "arrives as a string), and an argument that JSON cannot carry (a function, a Map, a class instance) is a type " +
      "error. `PageProps` is to say the same of `load` data, which it does not today.",
    "Types need nothing generated for the call: the browser imports the same module, and TypeScript reads the " +
      "function as written. `locals<\"/admin\">()` is typed by the folder's middleware, as `LoadArgs<\"/admin\">` " +
      "is, and the build checks that the key is the file's own folder.",
    "A file in `routes/` with no default export is an endpoint: server functions live in a page's file, or in a " +
      "module outside `routes/`.",
    "Measured (`bench/meta/fn.ts`: the same `like(slug)`, the request the browser sent replayed with 64 in flight; " +
      "JavaScript is the page with the call less the same page without it). Calls per second: fk 22,523, Nuxt 19,394 " +
      "(an API route and $fetch: it has no server functions), SvelteKit 6,669 (a remote command), SolidStart 5,449 " +
      "(\"use server\"), Next.js 1,481 (a server action; p99 87 ms). Click to the count shown, CPU 4×: fk 6.2 ms, " +
      "Nuxt 7.2, SolidStart 8.4, SvelteKit 9.0, Next.js 14. JavaScript for the call: fk 0.38 kB, and 0 B for an app " +
      "without one; Nuxt 0.03 kB and Next.js 0.21 kB (their runtimes carry it, on every page), SvelteKit 1.56 kB, " +
      "SolidStart 14.45 kB (its serializer).",
  ],
  options: [
    {
      id: "use-server",
      name: "\"use server\" functions",
      summary: "A function marked `\"use server\"` is compiled into a typed call to the server; its body never reaches the " +
        "browser.",
      code: `async function like(slug: string) {
  "use server";
  await db.like(slug);
  return db.likes(slug);
}

<button onClick={async () => (count.value = await like(post.slug))}>Like</button>`,
      pros: [
        "Just a function, typed end to end",
        "Known from Next.js and SolidStart",
        "The compiler already sees every module",
      ],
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
      summary: "`server(fn)`, an import and no directive, at a module's top level: the browser's build replaces each with a " +
        "call to the server by its id (the file and the name), and drops what only their bodies import, as it drops " +
        "`load`. Any module may hold several, imported from anywhere.",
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
      summary: "One object of procedures on the server, each with its input's schema; the browser gets a typed client of it " +
        "(tRPC, Hono RPC).",
      code: `// server/api.ts
export const api = router({
  like: procedure.input(z.string()).mutation(({ input }) => db.like(input)),
});

// Post.tsx
import { client } from "fk/rpc";
const api = client<typeof api>();
<button onClick={async () => (count.value = await api.like(post.slug))}>Like</button>`,
      pros: ["Every endpoint in one place, each input checked", "Typed end to end, known from tRPC"],
      cons: [
        "A layer of its own to learn and write",
        "A schema library to choose",
        "Far from the rest of fk (routes, components)",
      ],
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
      pros: [
        "Works without JavaScript (progressive enhancement)",
        "Plain HTML forms",
        "The route's load runs again after it (SvelteKit)",
      ],
      cons: ["Only for forms", "Results come back as a new page or an enhanced submit"],
      cost: "~0.3 kB gzip (form enhancement)",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, noJs: 5 },
    },
    {
      id: "route-actions",
      name: "Route actions, from forms and from code",
      summary: "A route's actions, as in form actions, also callable from code: `useAction(name)` gives a function with " +
        "`pending`, `result` and `error` as signals; after it, the route's `load` runs again (Remix's fetchers, " +
        "SolidStart's submissions).",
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
      cons: [
        "Tied to a route: code that several pages call lives in one of them, or in an API route",
        "Less of a plain function than \"use server\"",
      ],
      cost: "~0.5 kB gzip (the call, the signals, the form enhancement)",
      scores: { dx: 5, performance: 5, size: 4, effort: 3, familiar: 4, security: 4, noJs: 5 },
    },
  ],
};

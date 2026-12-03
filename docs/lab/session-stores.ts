// The Lab's study of "session stores on every platform": /lab/session-stores (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "session-stores",
  title: "Session stores on every platform",
  question:
    "How does an app say where its sessions live, so that the same routes/session.ts works on Bun, Vercel and Cloudflare Workers?",
  status: "decided",
  chosen: "store-object",
  criteria: [
    { key: "same", label: "Same everywhere", hint: "one routes/session.ts for every platform, or a build error that names the change" },
  ],
  notes: [
    "Today (routes/session.ts): with no store, the data is sealed in the cookie (AES-GCM, `SESSION_SECRET`); `store: " +
      "\"sessions.sqlite\"` keeps it in a SQLite file through `bun:sqlite`; `store: { get, set, delete }` is the app's own " +
      "(a `SessionStore`: Redis, Postgres…).",
    "The cookie works on every platform if workerd's `node:crypto` has AES-256-GCM (to verify; Web Crypto is the fallback, " +
      "async: ~80 µs a seal against ~1 µs).",
    "A SQLite file needs a disk that lasts: a Bun server, a container with a volume. Vercel's functions have a `/tmp` that " +
      "goes with the instance; Workers have no disk. On those, a string store cannot work.",
    "Workers' stores are bindings (KV, D1, a Durable Object), read with `import { env } from \"cloudflare:workers\"`. KV is " +
      "eventually consistent between regions: a session written in one may be missed in another for up to a minute (a " +
      "sign-in then a redirect served elsewhere). D1 or a Durable Object are consistent.",
    "A `SessionStore` of the app's already works on every platform: four lines over KV or D1 in the docs, no package.",
    "Chosen by the user, 2026-12-03, with these refinements:",
    "fk's own stores, each imported only by the apps that use it (0 B for the others), with no package: `sqliteStore(file)` " +
      "on Bun; `d1Store(env.DB)` and `kvStore(env.SESSIONS)` taking the binding, typed by its shape (no " +
      "@cloudflare/workers-types needed). They do what four lines in the docs forget: D1's table created once, KV's " +
      "`expirationTtl` from the session's expiry.",
    "`objectStore()`: sessions in a Durable Object fk writes (the one it writes for sockets, or one of its own): consistent, " +
      "where KV is not between regions, and no setup past the binding fk writes. The one the docs recommend on Workers.",
    "A rolling session is already rewritten only past half its lifetime (routes.ts, `stored`): no write per request, which " +
      "matters on KV (one write per second per key, and billed).",
    "Names follow GUIDELINES' scheme: plain nouns with what they are (sqliteStore, d1Store, kvStore, objectStore).",
  ],
  frameworks: [
    {
      name: "Astro",
      code: `// astro.config.mjs: a driver; the Cloudflare adapter picks KV by itself
export default { adapter: cloudflare(), session: { driver: "redis" } };
// pages: await Astro.session.get("cart")`,
      complaints: [
        "A default store chosen by the adapter (KV, binding SESSION): eventually consistent, and nothing in the app says so",
        "Drivers through unstorage: another library's options to learn",
      ],
    },
    {
      name: "Nuxt (h3)",
      code: `// a sealed cookie, the same everywhere
const session = await useSession(event, { password: process.env.SESSION_PASSWORD });
await session.update({ userId });`,
      complaints: ["Only the cookie: a store is a module of one's own (nuxt-auth-utils, unstorage)"],
    },
    {
      name: "React Router (Remix)",
      code: `// one factory per store, per runtime package
import { createWorkersKVSessionStorage } from "@react-router/cloudflare";
const { getSession, commitSession } = createWorkersKVSessionStorage({ kv: env.SESSIONS, cookie });`,
      complaints: ["The import changes with the platform: the app's code is not the same file", "commitSession on every response, by hand"],
    },
    {
      name: "SvelteKit, Next.js",
      code: `// none built in: cookies() and a library (lucia, iron-session, next-auth)`,
      complaints: ["Each app picks and wires a library"],
    },
  ],
  options: [
    {
      id: "store-object",
      name: "One way: store is an object",
      summary:
        "No string. Without a store, the cookie (every platform). With one, an object: fk's SQLite store imported explicitly " +
        "on Bun (`sqliteStore(\"sessions.sqlite\")` from fk/routes), or the app's own over KV, D1, Redis. A target that cannot " +
        "run the imported store (sqlite on Workers) is a build error naming the file.",
      code: `// routes/session.ts on Bun
import { sessions, sqliteStore } from "fk/routes";
export default sessions<{ userId: string }>({ store: sqliteStore("sessions.sqlite") });

// routes/session.ts on Workers: in a Durable Object fk writes (consistent)
import { objectStore, sessions } from "fk/routes";
export default sessions<{ userId: string }>({ store: objectStore() });

// or over D1, its binding from the platform
import { env } from "cloudflare:workers";
export default sessions<{ userId: string }>({ store: d1Store(env.DB) });`,
      pros: [
        "What the code says is what runs: no string with a meaning only on Bun",
        "bun:sqlite only in apps that import sqliteStore (pay for what you use)",
        "The build error points at an import, a line the app wrote",
      ],
      cons: ["Moving from Bun to Workers changes routes/session.ts (the store is the platform's)", "One import more on Bun"],
      cost: "sqliteStore exported; the string removed (no users yet); docs with a KV and a D1 store",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, same: 4 },
      recommended: true,
    },
    {
      id: "string-bun-only",
      name: "Keep the string, Bun only",
      summary: "`store: \"sessions.sqlite\"` stays; a Vercel or Workers build with it stops and says what to use instead.",
      code: `export default session({ store: "sessions.sqlite" });
// fk build --target cloudflare → routes/session.ts: "sessions.sqlite" is a SQLite file, and Workers have no disk: …`,
      pros: ["Shortest on Bun", "Nothing to change today"],
      cons: ["Two ways to give a store (a string, an object): GUIDELINES' first rule", "A string whose meaning depends on the platform"],
      cost: "an error message per target",
      scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 3, same: 3 },
    },
    {
      id: "store-per-target",
      name: "A default store per platform (Astro)",
      summary: "With no store, fk picks one for the platform: SQLite on Bun, KV on Workers (binding SESSION), the cookie on Vercel.",
      code: `export default sessions<{ userId: string }>(); // Bun: sqlite; Workers: KV; Vercel: cookie`,
      pros: ["One file everywhere", "Nothing to write for most apps"],
      cons: [
        "The same line stores sessions three ways: what the code says is not what runs",
        "KV's eventual consistency chosen for the app without a word",
        "Today's default (the cookie, everywhere) would change",
      ],
      cost: "a store per platform, kept by fk",
      scores: { dx: 3, performance: 4, size: 4, effort: 2, familiar: 4, same: 2 },
    },
  ],
};

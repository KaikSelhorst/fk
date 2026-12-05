// The Lab's study of "Sessions": /lab/sessions (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "sessions",
  title: "Sessions",
  question: "How does a request know who is signed in, without each app writing its own signed cookie?",
  status: "built",
  chosen: "configured",
  criteria: [
    {
      key: "security",
      label: "Security",
      hint: "what a mistake costs: a cookie read or changed, a session that cannot be ended",
    },
    { key: "ops", label: "Operations", hint: "what it asks of the server: a secret, a store, several machines" },
  ],
  notes: [
    "Today: `cookies()` (fk/routes) sets a cookie with safe defaults (HttpOnly, SameSite=Lax, Secure but on " +
      "localhost) and the writes from another site are refused (their Origin). A session is a cookie the app signs " +
      "itself, or not: the docs' examples call a `session(request)` each app writes, and a cookie written as is can " +
      "be read and changed by its user.",
    "Everything needed is in Bun, no package: Web Crypto (`crypto.subtle`: AES-GCM encrypts and authenticates in " +
      "one step, HMAC signs), `bun:sqlite` for a store on the server, `crypto.randomUUID()` for an id. fk takes no " +
      "dependency (decided 2026-11-23).",
    "Two families. In the cookie (stateless): the data itself, encrypted; nothing on the server, any machine reads " +
      "it; but ~4 kB at most, and a session cannot be ended before it expires (a stolen cookie stays good). On the " +
      "server (stateful): the cookie holds an id, the data a store keeps; a session ended at once (its cookie, " +
      "replayed, opens nothing: a stolen one revoked), no size limit; but a store to keep, shared by every machine.",
    "Built (configured). Sealed with Node's crypto in Bun (`process.getBuiltinModule(\"node:crypto\")`: " +
      "AES-256-GCM synchronous, measured ~1 µs to seal or open a session) after a first version on Web Crypto " +
      "(`crypto.subtle`: async, ~80 µs each). A request's session is opened before its middleware, loads and " +
      "handlers (the CLI's server calls `openSession` first): a request with no session cookie costs a header read; " +
      "a store's read is awaited there, so `session().value` stays a plain property. A store's writes are awaited " +
      "before the answer's cookies. bun:sqlite imported by a name made at run time: the browser's build bundles " +
      "fk/routes' module too and refuses a Bun builtin. The browser's bundles the same (test/routes-app, 44,816 B " +
      "raw before and after). Tested on built apps: the cookie sealed, read by a load and an endpoint, a byte " +
      "changed opening nothing, \"remember me\", rotation (the old secret opens, removed it does not), the data " +
      "function dropping, the 4 kB error, production without a secret, SQLite's random id, a session ended for a " +
      "replayed cookie.",
    "Reviewed after it was built: a session expired `maxAge` after its sign-in even in use (now renewed past half " +
      "its lifetime, `rolling`, one write per half-life); changing a field meant setting all of them " +
      "(`update(fields)`, its id and lifetime kept); a missing secret showed at the first sign-in (the built server " +
      "now checks it as it starts, with routes/session.ts and the data in the cookie; with a store none is needed, a " +
      "sign-in made by an external API included); the guide said `clear()` signed a user out everywhere: it ends " +
      "that session (replayed, its cookie opens nothing), not the user's others on other devices, which would need " +
      "the store to find a user's sessions (not done: asked for no `endAll`).",
    "Whichever is chosen: a secret from the environment (`SESSION_SECRET`), several for rotation (the first signs, " +
      "all are tried), needed only when the data lives in the cookie: with a store the cookie holds a random id (128 " +
      "bits, `crypto.getRandomValues`) no one can guess, which needs no signing (OWASP's advice), so the secret is " +
      "optional there (given, the id is signed too). In development one made at start (with a warning), in " +
      "production none, with the data in the cookie, is an error at the first use, saying what to set. A new id or a " +
      "new seal on sign-in (session fixation). The data typed once for the app, as `Locals`.",
    "Not here: signing in itself (passwords, OAuth providers): a session is what keeps a sign-in. Lucia, the " +
      "library many used for it, became a guide in 2025 telling apps to write their sessions by hand.",
    "A sign-in made by another service (an external API answering with its own `Set-Cookie`), three cases. (1) The " +
      "browser talks to it directly (a cookie for `.example.com`): fk only receives that cookie and sends it on when " +
      "it calls the API (`headers: { cookie: request.headers.get(\"cookie\") }`); `session()` has no part, the " +
      "cookie is the API's, in its format. (2) fk's server signs in on the user's behalf (a BFF): it keeps the API's " +
      "cookie in its own session and adds it to each call; the browser only holds fk's cookie, and the two domains " +
      "need nothing in common. (3) fk passes the API's cookie on to the browser: its attributes (the API's domain) " +
      "must be rewritten for fk's site, fiddly; a helper copying a Response's cookies with that done " +
      "(`cookies().from(res)`) is to consider.",
    "Case 2 with the recommended option, nothing new needed: Bun reads the API's `Set-Cookie` " +
      "(`res.headers.getSetCookie()`, `Bun.Cookie.parse`, its name, value and maxAge), the session keeps it as a " +
      "string, `set`'s maxAge follows the API's. The field's name is the app's (`apiCookie` here: the session's " +
      "shape is the app's choice, nothing of fk's). If the API ends its session first (signed out elsewhere, " +
      "revoked), fk's still says signed in: the helper calling the API clears it on a 401.",
    "Two secrets then, each known by its own system only: the API's protects its cookie, which fk never reads (an " +
      "opaque string it keeps and sends back; to check a token the API issued, a JWT, fk would need the API's public " +
      "key, not a secret); fk's protects fk's cookie. With a store fk needs none: the API's cookie never leaves fk's " +
      "server, and the browser's cookie is a random id. The most secure BFF, and the one with no secret to rotate.",
    "The worlds the configured option covers. Apps: a simple one with no configuration; one that must end a " +
      "session at once (admin, finance, a stolen cookie) or keep more than 4 kB, with a store; a sign-in shared by " +
      "subdomains (the cookie's domain); \"remember me\" beside a short session (`set`'s maxAge). Where it runs: one " +
      "server either way; several machines with the cookie, or a store the app shares (its own object); secrets " +
      "rotated, or from a vault. In fk: loads, endpoints, server functions, middleware; WebSockets (the handshake's " +
      "middleware reads it, `ws.data.locals` carries the user); the browser through its load (the cookie HttpOnly, " +
      "unread by scripts).",
    "Out of it: signing in itself (passwords, OAuth: a session keeps a sign-in, it does not make one); a token for " +
      "a mobile app or an API (`Authorization`, not a cookie: another feature); static pages (built before any " +
      "request: no one to know); Hono's own code in a router file (it imports nothing of fk's: the middleware above " +
      "it can read the session and pass it on); an app with its own server (fk/router and its Bun.serve: `session()` " +
      "needs fk to answer the request, as `cookies()`).",
    "The experiment that decides: sign in, read who is signed in in a load, a server function and a middleware, " +
      "sign out, rotate the secret: lines with each option and with React Router, Nuxt, SvelteKit and Next; what a " +
      "mistake does (no secret in production, a cookie changed by hand, data over 4 kB); the time per request it " +
      "adds.",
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
      complaints: [
        "A module to add, not Nuxt itself",
        "A password of at least 32 characters in the environment; without it, errors at run time",
      ],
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
      summary: "`session()` in fk/routes everywhere (`.value`, `.set(data, { maxAge })`, `.clear()`), written as the " +
        "request answers. How the app's sessions work is said once, in `routes/session.ts`, and only if the defaults " +
        "do not fit: by default the data in a cookie encrypted with AES-GCM under `SESSION_SECRET`, 7 days; `secret` " +
        "(one, or several for rotation, from anywhere; needed only with the data in the cookie), `maxAge`, the " +
        "cookie's name and domain; `store` to keep the data on the server: bun:sqlite's file, or the app's own `{ " +
        "get, set, delete }` (Redis, Postgres: no dependency of fk's). The app's code never changes with the store: " +
        "no \"which one\". The data's type comes from the same file, as `locals` come from each middleware's return: " +
        "the CLI writes it into .fk/routes.d.ts, nothing declared by hand; with a `data` function, what is read is " +
        "checked too.",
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
        "Opinionated where it protects (encrypted, HttpOnly, SameSite, a new seal on sign-in, nothing to commit, " +
          "an error with the fix without a secret in production), not where apps differ (where the data lives, how " +
          "long, the cookie's name and domain, the secret's source)",
        "Revocation and no size limit when a store is set, without changing a line that uses `session()`",
        "Several machines: the cookie anywhere; a store shared through the app's own object",
        "\"Remember me\" per sign-in (`set`'s maxAge); rotation; subdomains",
        "A sign-in made by an external API: its cookie kept in the session (a BFF), its lifetime followed; with a " +
          "store, no secret of fk's at all",
        "Typed from the file that configures it, as `locals` from their middleware: no `declare module` by hand; a " +
          "`data` function checks what is read (long sessions across deploys)",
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
      summary: "`session()` in fk/routes, beside `cookies()`, for the current request: `.value` (the data, or undefined), " +
        "`.set(data)`, `.clear()`. The data JSON, encrypted and authenticated with AES-GCM (Web Crypto) under " +
        "`SESSION_SECRET`, in an HttpOnly cookie written when the request answers: nothing to commit. Typed once " +
        "(`interface Session`).",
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
      cons: [
        "~4 kB of data at most (an error at set, not a cookie silently dropped)",
        "A session cannot be ended before it expires (a stolen cookie stays good until then)",
        "A secret to set in production",
        "Its type declared by hand (`declare module`), where `locals` are inferred",
      ],
      cost: "Server only: one decryption per request that reads it (AES-GCM, microseconds), one encryption per change",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, security: 4, ops: 5 },
    },
    {
      id: "store",
      name: "An id in the cookie, the data on the server",
      summary: "The same `session()`, its data in a store: bun:sqlite by default (a file), or the app's (a function pair " +
        "get/set). The cookie holds a random id, signed.",
      code: `// the same API; the store chosen once (fk/routes)
export default sessions({ store: "sessions.sqlite" });

session().set({ userId: user.id });
session().clear(); // ended at once: its cookie, replayed, opens nothing`,
      pros: [
        "A session ended at once: a stolen id revoked (the user's other sessions, on other devices, go on)",
        "No size limit",
        "The data never leaves the server",
      ],
      cons: [
        "A store to keep, cleaned of expired sessions, shared by every machine (SQLite: one)",
        "A read per request that has a session",
        "A configuration where the other has none",
      ],
      cost: "Server only: a SQLite read per request with a session (~µs), a write per change",
      scores: { dx: 4, performance: 4, size: 5, effort: 3, familiar: 4, security: 5, ops: 3 },
    },
    {
      id: "signed-cookie",
      name: "A signed cookie (React Router's way)",
      summary: "The data readable in the cookie, signed with HMAC so a change is refused.",
      code: "session().set({ userId: user.id }); // base64 JSON + its HMAC",
      pros: ["The simplest code", "The data readable when debugging"],
      cons: [
        "The data readable by the browser and anything with the cookie",
        "The same size limit and no ending as the encrypted one",
      ],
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
      cons: [
        "Security copied by hand into every app: the mistake the feature exists to prevent",
        "No types, no errors with the fix",
      ],
      cost: "0",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, security: 2, ops: 5 },
    },
  ],
};

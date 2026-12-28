// Sessions: who a request is, kept between requests (routes/session.ts).
import type { Register } from "../router";
import { jarFor, loads, platformNow, runs, scope, sentCookies } from "./request";

/**
 * An app's own store for sessions (Redis, Postgres): each session's data
 * as a string by its id, until `expires`. Its methods may be async. The id
 * is the SHA-256 of the cookie's (43 characters): what is kept opens no session.
 */
export interface SessionStore {
  get(id: string): string | null | undefined | Promise<string | null | undefined>;
  set(id: string, value: string, expires: Date): unknown;
  delete(id: string): unknown;
  /**
   * Keeps `value` only if what it has for `id` is still `was`, and says
   * whether it did, in one step (SQL's `UPDATE … WHERE id = ? AND value = ?`):
   * a session ended while a request changes it stays ended. Optional: without
   * it, fk reads the session again just before it writes.
   */
  replace?(id: string, was: string, value: string, expires: Date): boolean | Promise<boolean>;
}

/** `store.replace`, or for a store without one a read, then a write. */
const swap = async (store: SessionStore, id: string, was: string, value: string, expires: Date): Promise<boolean> => {
  if (store.replace !== undefined) return store.replace(id, was, value, expires);
  if ((await store.get(id)) !== was) return false;
  await store.set(id, value, expires);
  return true;
};

/** How an app's sessions work (routes/session.ts): every field optional. */
export interface SessionsConfig<T> {
  /**
   * What seals them: one secret, or several to rotate (the first seals, each
   * opens). `SESSION_SECRET` by default. Needed with the data in the cookie
   * (no store); with a store, the cookie holds a random id and a secret, if
   * given, seals it too.
   */
  secret?: string | readonly (string | undefined)[];
  /** seconds a session lasts, unless `set` says otherwise: 7 days by default */
  maxAge?: number;
  /**
   * Whether a session in use lasts (true by default): one past half its
   * lifetime is renewed for its whole lifetime again by the next request
   * that reads it (one write per half-life, not one per request). False: it
   * ends `maxAge` after `set`, used or not.
   */
  rolling?: boolean;
  /** the cookie: its name ("session" by default), path ("/") and domain (`.example.com`: its subdomains too) */
  cookie?: { name?: string; path?: string; domain?: string };
  /**
   * Where the data lives: by default in the cookie, encrypted (~4 kB at
   * most), on every platform. A store keeps it on the server, and a session
   * can be ended at once: `sqliteStore("sessions.sqlite")` on Bun, or the
   * app's own `{ get, set, delete }` (`replace` too: see SessionStore; Redis, Postgres, Cloudflare's D1).
   */
  store?: SessionStore;
  /**
   * What is read checked (a session kept from before a deploy that changed
   * its fields): returns the data, or throws to drop it. Its return type is
   * the session's.
   */
  data?: (stored: unknown) => T;
}

declare const SESSION: unique symbol;
/** routes/session.ts's default export (see sessions): its data's type reaches every `session()` through fk's types. */
export interface Sessions<T> {
  readonly config: SessionsConfig<T>;
  readonly [SESSION]?: T;
}

/** A session's data, as routes/session.ts types it (`sessions<{ userId: string }>()`); without it, any object. */
export type SessionData = Register extends { session: Sessions<infer T> } ? T : Record<string, unknown>;

/** The current request's session (see session()). */
export interface Session<T> {
  /** its data, or undefined: none, expired, changed by hand, or dropped by `data` */
  readonly value: T | undefined;
  /** keeps `data` (a new seal, or a new id: never the one the request came with), for `maxAge` seconds or the app's */
  set(data: T, options?: { maxAge?: number }): void;
  /** changes some of its fields, keeping the others, its lifetime and, with a store, its id: an error with no session (`set` starts one) */
  update(fields: Partial<T>): void;
  /** ends it: the cookie removed, and with a store its data deleted, so the cookie, replayed from anywhere, opens nothing (the user's other sessions, on other devices, go on) */
  clear(): void;
}

/**
 * How an app's sessions work, as routes/session.ts exports it (optional:
 * without it, the defaults): `export default sessions<{ userId: string
 * }>({ maxAge: 86400, store: sqliteStore("sessions.sqlite") })`. Its type is every
 * `session()`'s.
 */
export function sessions<T = Record<string, unknown>>(config: SessionsConfig<T> = {}): Sessions<T> {
  return { config };
}

/** The app's sessions, resolved once (see configureSessions). */
interface Resolved {
  name: string;
  path: string;
  domain: string | undefined;
  maxAge: number;
  rolling: boolean;
  data: ((stored: unknown) => unknown) | undefined;
  /** the secrets given (the cookie needs one; a store's id is sealed only with one) */
  secrets: string[];
  keys: Buffer[] | undefined;
  store: SessionStore | undefined;
  /** the store as a promise, made once (the code that uses it awaits it) */
  opened: Promise<SessionStore> | undefined;
}
export let sess: Resolved | undefined;

/** The CLI's server: routes/session.ts's export, or none (the defaults). */
export function configureSessions(s?: Sessions<unknown>): void {
  const c = s?.config ?? {};
  if (typeof c.store === "string")
    throw new Error(
      `routes/session.ts: store: ${JSON.stringify(c.store)}, a string. fk expected a store object: sqliteStore(${JSON.stringify(c.store)}) from fk/routes for a SQLite file on Bun, or the app's own { get, set, delete }.`,
    );
  const given = c.secret === undefined ? [process.env.SESSION_SECRET] : typeof c.secret === "string" ? [c.secret] : c.secret;
  sess = {
    name: c.cookie?.name ?? "session",
    path: c.cookie?.path ?? "/",
    domain: c.cookie?.domain,
    maxAge: c.maxAge ?? 7 * 24 * 60 * 60,
    rolling: c.rolling ?? true,
    data: c.data,
    secrets: given.filter((x): x is string => typeof x === "string" && x !== ""),
    keys: undefined,
    store: c.store,
    opened: c.store === undefined ? undefined : Promise.resolve(c.store),
  };
}

/** Node's crypto in Bun, at run time (the browser's build bundles this module too): AES-GCM synchronous, ~1 µs a seal where Web Crypto's async one takes ~80. */
export const nodeCrypto = () => process.getBuiltinModule("node:crypto") as typeof import("node:crypto");

/**
 * The fewest characters a secret has: a key is its SHA-256, one hash, so a short
 * one is guessed from a cookie in moments, and with it any session written.
 * (`openssl rand -base64 32` makes 44.)
 */
const SECRET_MIN = 32;

/**
 * The keys that seal: one per secret (its SHA-256). None in development: one
 * made now, its sessions lasting until the server restarts; none in
 * production: an error naming what to set. A short secret: in production an
 * error, in development a warning.
 */
function keysOf(c: Resolved): Buffer[] {
  if (c.keys !== undefined) return c.keys;
  const crypto = nodeCrypto();
  if (c.secrets.length > 0) {
    const short = c.secrets.find((x) => x.length < SECRET_MIN);
    if (short !== undefined) {
      const why = `session(): a secret of ${short.length} characters. fk expected a long random string, ${SECRET_MIN} characters or more (\`openssl rand -base64 32\`): a short one is guessed from a cookie, and with it anyone's session written`;
      if (process.env.NODE_ENV === "production") throw new Error(why);
      console.warn(`\x1b[33mfk\x1b[0m ${why}`);
    }
    return (c.keys = c.secrets.map((x) => crypto.createHash("sha256").update(x).digest()));
  }
  if (process.env.NODE_ENV === "production")
    throw new Error(
      "session(): no secret to seal sessions with. fk expected SESSION_SECRET in the environment (or `secret` in routes/session.ts): a long random string, the same on every server (`openssl rand -base64 32`). With a store, none is needed.",
    );
  console.warn("\x1b[33mfk\x1b[0m sessions: no SESSION_SECRET, one made for this run (sessions end when the server restarts)");
  return (c.keys = [crypto.randomBytes(32)]);
}

/**
 * At the built server's start (routes/session.ts given): with the data in
 * the cookie and no secret, or with a short one, the error a first sign-in
 * would give, now, so a deploy fails at once and not at its first user. With
 * a store, no secret is needed: only one given is checked.
 */
export function checkSessions(): void {
  if (sess !== undefined && (sess.store === undefined || sess.secrets.length > 0)) keysOf(sess);
}

/** `text` encrypted and authenticated with the first key: "1." and the nonce, ciphertext and tag, base64url. */
function seal(c: Resolved, text: string): string {
  const crypto = nodeCrypto();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keysOf(c)[0]!, iv);
  return "1." + Buffer.concat([iv, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

/** What `seal` made, opened by any of the keys; undefined if none does (changed, another secret, not a seal). */
function unseal(c: Resolved, sealed: string): string | undefined {
  if (!sealed.startsWith("1.")) return undefined;
  const bytes = Buffer.from(sealed.slice(2), "base64url");
  if (bytes.length < 28) return undefined;
  const crypto = nodeCrypto();
  for (const key of keysOf(c))
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      d.setAuthTag(bytes.subarray(bytes.length - 16));
      return Buffer.concat([d.update(bytes.subarray(12, bytes.length - 16)), d.final()]).toString("utf8");
    } catch {}
  return undefined;
}

/**
 * Sessions in a SQLite file, on a server with a disk that lasts (Bun, a
 * container with a volume): `store: sqliteStore("sessions.sqlite")` in
 * routes/session.ts. The file is made when the first session is read or
 * written; an expired session is deleted as new ones come.
 */
export function sqliteStore(file: string): SessionStore {
  let swept = 0;
  type Queries = { get(id: string): string | undefined; put(id: string, value: string, expires: number): void; swap(id: string, was: string, value: string, expires: number): boolean; del(id: string): void };
  let q: Queries | undefined;
  let opening: Promise<Queries> | undefined;
  const open = async (): Promise<Queries> => {
    // (named at run time, joined so no build folds it: the browser's build, which bundles this module too, would refuse a Bun builtin)
    const sqlite = ["bun", "sqlite"].join(":");
    const { Database } = (await import(sqlite)) as typeof import("bun:sqlite");
    // made here, for its user only (0600; SQLite makes its journal alike): SQLite's own is readable by the whole
    // machine. One that is there keeps its permissions; one that cannot be made is SQLite's to say
    if (!/^(?:$|:memory:|file:)/.test(file))
      try {
        const { closeSync, openSync } = process.getBuiltinModule("node:fs");
        closeSync(openSync(file, "a", 0o600));
      } catch {}
    const db = new Database(file, { create: true });
    // (another process writing the file is waited for: SQLite's own wait is 0, an error at once. A few ms as a rule, the
    // whole server waiting; 5 s at most, as with 1 s two processes writing without a pause still met the error)
    db.run("PRAGMA busy_timeout = 5000");
    db.run("CREATE TABLE IF NOT EXISTS fk_sessions (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
    db.run(EXPIRES_INDEX);
    const get = db.query<{ value: string }, [string, number]>("SELECT value FROM fk_sessions WHERE id = ? AND expires > ?");
    const put = db.query("INSERT OR REPLACE INTO fk_sessions (id, value, expires) VALUES (?, ?, ?)");
    const change = db.query("UPDATE fk_sessions SET value = ?, expires = ? WHERE id = ? AND value = ?");
    const del = db.query("DELETE FROM fk_sessions WHERE id = ?");
    const expired = db.query("DELETE FROM fk_sessions WHERE expires <= ?");
    return (q = {
      get: (id) => get.get(id, Date.now())?.value,
      put: (id, value, expires) => {
        // the expired ones go as new ones come (by the index, a minute apart at most: not a scan per new session)
        const now = Date.now();
        if (now - swept >= SWEEP) (swept = now), expired.run(now);
        put.run(id, value, expires);
      },
      swap: (id, was, value, expires) => change.run(value, expires, id, was).changes > 0,
      del: (id) => void del.run(id),
    });
  };
  // (synchronous once open: a request with a session waits for no promise)
  // (one that fails is not kept: the next request opens it again)
  const ready = () => q ?? (opening ??= open().catch((e) => ((opening = undefined), Promise.reject(e))));
  return {
    get(id) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.get(id)) : r.get(id);
    },
    set(id, value, expires) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.put(id, value, expires.getTime())) : r.put(id, value, expires.getTime());
    },
    delete(id) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.del(id)) : r.del(id);
    },
    replace(id, was, value, expires) {
      const r = ready();
      return r instanceof Promise ? r.then((o) => o.swap(id, was, value, expires.getTime())) : r.swap(id, was, value, expires.getTime());
    },
  };
}

/** The stores fk dev keeps in memory for a platform's own (objectStore, d1Store, kvStore), by their name. */
const devStores = new Map<string, SessionStore>();

/**
 * A store the platform holds (`which` says it for an error): `own()` once
 * it serves; in fk dev on Bun, without it, one in memory (warned once: its
 * sessions end with the process); built for a server without it, an error.
 */
function platformStore(which: string, own: () => SessionStore | undefined, missing: string): SessionStore {
  const store = (): SessionStore => {
    const s = own();
    if (s !== undefined) return s;
    if (process.env.NODE_ENV === "production") throw new Error(`routes/session.ts: ${which}: ${missing}`);
    let m = devStores.get(which);
    if (m === undefined) {
      console.warn(`\x1b[33mfk\x1b[0m sessions: ${which} kept in memory in fk dev (they end when it restarts); built with fk build --target cloudflare, they are Cloudflare's`);
      const data = new Map<string, [string, number]>();
      devStores.set(
        which,
        (m = {
          get: (id) => {
            const v = data.get(id);
            return v !== undefined && v[1] > Date.now() ? v[0] : undefined;
          },
          set: (id, value, expires) => void data.set(id, [value, expires.getTime()]),
          delete: (id) => void data.delete(id),
        }),
      );
    }
    return m;
  };
  return { get: (id) => store().get(id), set: (id, value, expires) => store().set(id, value, expires), delete: (id) => store().delete(id), replace: (id, was, value, expires) => swap(store(), id, was, value, expires) };
}

/** A binding of the platform's (Cloudflare's env), by its name. */
const bindingOf = <T>(name: string): T | undefined => platformNow?.env?.[name] as T | undefined;

/**
 * Sessions in Cloudflare Durable Objects, one per session (fk build
 * --target cloudflare writes the class and its binding): read and written
 * where they are, consistent at once (a session ended is ended
 * everywhere), deleted when they expire. `store: objectStore()` in
 * routes/session.ts; in fk dev, in memory.
 */
export function objectStore(): SessionStore {
  return platformStore("objectStore()", () => platformNow?.sessions, "fk expected Cloudflare's Durable Objects (fk build --target cloudflare), and the server has none: on Bun, sqliteStore(file) keeps sessions in a file");
}

/** What fk uses of a D1 database (Cloudflare's), by its shape. */
interface D1Like {
  prepare(sql: string): { bind(...values: unknown[]): { first<T>(column: string): Promise<T | null>; run(): Promise<{ meta: { changes: number } }> } };
  exec(sql: string): Promise<unknown>;
}

/** The stores' index on when a session ends, and how far apart (ms) their expired are deleted at most. */
const EXPIRES_INDEX = "CREATE INDEX IF NOT EXISTS fk_sessions_expires ON fk_sessions (expires)";
const SWEEP = 60_000;

/**
 * Sessions in a Cloudflare D1 database, the binding named `binding` in the
 * app's wrangler.jsonc (`d1_databases`): a table fk makes (fk_sessions),
 * the expired deleted as new ones come. In fk dev, in memory.
 */
export function d1Store(binding: string): SessionStore {
  let made: Promise<unknown> | undefined;
  let swept = 0;
  const own = (): SessionStore | undefined => {
    const db = bindingOf<D1Like>(binding);
    if (db === undefined) return undefined;
    const ready = () => (made ??= db.exec("CREATE TABLE IF NOT EXISTS fk_sessions (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)").then(() => db.exec(EXPIRES_INDEX)).catch((e) => ((made = undefined), Promise.reject(e))));
    return {
      get: async (id) => (await ready(), (await db.prepare("SELECT value FROM fk_sessions WHERE id = ? AND expires > ?").bind(id, Date.now()).first<string>("value")) ?? undefined),
      set: async (id, value, expires) => {
        await ready();
        // the expired ones go as new ones come (by the index, a minute apart at most)
        const now = Date.now();
        if (now - swept >= SWEEP) (swept = now), await db.prepare("DELETE FROM fk_sessions WHERE expires <= ?").bind(now).run();
        await db.prepare("INSERT OR REPLACE INTO fk_sessions (id, value, expires) VALUES (?, ?, ?)").bind(id, value, expires.getTime()).run();
      },
      delete: async (id) => (await ready(), await db.prepare("DELETE FROM fk_sessions WHERE id = ?").bind(id).run()),
      replace: async (id, was, value, expires) =>
        (await ready(), (await db.prepare("UPDATE fk_sessions SET value = ?, expires = ? WHERE id = ? AND value = ?").bind(value, expires.getTime(), id, was).run()).meta.changes > 0),
    };
  };
  return platformStore(`d1Store("${binding}")`, own, `fk expected a D1 database bound as ${binding} (d1_databases in wrangler.jsonc, built with fk build --target cloudflare), and found none`);
}

/** What fk uses of a KV namespace (Cloudflare's), by its shape. */
interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options: { expiration: number }): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

/**
 * Sessions in a Cloudflare KV namespace, the binding named `binding` in
 * the app's wrangler.jsonc (`kv_namespaces`), each expiring with its
 * session. KV is eventually consistent: a session ended may still open for
 * up to a minute elsewhere (objectStore() is consistent). In fk dev, in memory.
 */
export function kvStore(binding: string): SessionStore {
  const own = (): SessionStore | undefined => {
    const kv = bindingOf<KVLike>(binding);
    if (kv === undefined) return undefined;
    return {
      get: async (id) => (await kv.get(id)) ?? undefined,
      // (KV's expiry: seconds, a minute ahead at least)
      set: (id, value, expires) => kv.put(id, value, { expiration: Math.max(Math.ceil(expires.getTime() / 1000), Math.ceil(Date.now() / 1000) + 60) }),
      delete: (id) => kv.delete(id),
    };
  };
  return platformStore(`kvStore("${binding}")`, own, `fk expected a KV namespace bound as ${binding} (kv_namespaces in wrangler.jsonc, built with fk build --target cloudflare), and found none`);
}

/** The store as a promise (the code that uses it awaits it), or none: the data in the cookie. */
const storeOf = (c: Resolved) => c.opened;

/** A request's session: what it came with, and the writes its answer waits for. */
interface SessionState {
  /** its cookie read (by openSession, or by session()'s first call) */
  read: boolean;
  value: unknown;
  /** with a store, the id its data is under */
  id: string | undefined;
  /** what the store has for that id, as this request read or wrote it (none for a session it has not kept yet) */
  kept: string | undefined;
  /** what update() changed since */
  fields: object;
  /** past half its lifetime, and not written since */
  old: boolean;
  /** its lifetime, in seconds (set's, or the app's) */
  maxAge: number;
  pending: Promise<unknown>[];
  /** its store's writes, one after another (the last is pending's last) */
  chain: Promise<unknown>;
  /** how many times it was written: a write sees whether a later one superseded it */
  writes: number;
  api: Session<unknown>;
}

/**
 * Opens the request's session before its middleware, loads and handlers run
 * (the CLI's server calls it first): its cookie opened, or its data read
 * from the store, so `session().value` is there at once. A request with no
 * session cookie costs a header read.
 */
export function openSession(request: Request): Promise<void> | undefined {
  const c = (sess ??= (configureSessions(), sess!));
  // no session cookie: nothing to read, nothing made (session(), if called, makes its state)
  if (!request.headers.get("cookie")?.includes(c.name + "=")) return undefined;
  return readSession(request, c);
}

/** A request's session state, made once: when its cookie is read, or when session() is first called. */
function stateOf(request: Request, c: Resolved): SessionState {
  let st = runs(request).get("session") as SessionState | undefined;
  if (st === undefined) {
    st = { read: false, value: undefined, id: undefined, kept: undefined, fields: {}, old: false, maxAge: c.maxAge, pending: [], chain: Promise.resolve(), writes: 0, api: null! };
    st.api = sessionApi(request, c, st);
    runs(request).set("session", st);
  }
  return st;
}

/** The session the request's cookie holds: opened, or read from the store. */
async function readSession(request: Request, c: Resolved): Promise<void> {
  const st = stateOf(request, c);
  st.read = true;
  const raw = sentCookies(request).get(c.name);
  if (raw === undefined || raw === "") return;
  let text: string | null | undefined;
  const store = storeOf(c);
  if (store !== undefined) {
    const id = c.secrets.length > 0 ? unseal(c, raw) : raw;
    // an id fk made (sessionId: 22 characters), or none: any other cookie of that
    // name (sent by hand, another app's on the domain) never reaches the store,
    // where it could fail (KV takes keys of 512 bytes at most: a 1101, every request)
    if (id === undefined || !SESSION_ID.test(id)) return;
    text = await (await store).get(keyOf(id));
    if (text != null) (st.id = id), (st.kept = text);
  } else text = unseal(c, raw);
  stored(c, st, text);
}

/**
 * The session in the request's cookie, opened now (synchronous: the data is
 * in the cookie): session()'s first call, in an app without routes/session.ts,
 * whose server does not open sessions before it answers (an app that never
 * calls session() carries none of this).
 */
function readCookie(request: Request, c: Resolved, st: SessionState): void {
  st.read = true;
  const raw = sentCookies(request).get(c.name);
  if (raw !== undefined && raw !== "") stored(c, st, unseal(c, raw));
}

/** A session's stored text read: its data (checked by `data`), its lifetime and its end; undefined for one that is over, or that `data` refuses. */
function parsed(c: Resolved, text: string): { d: unknown; e: number; m?: number } | undefined {
  try {
    const s = JSON.parse(text) as { d: unknown; e: number; m?: number };
    if (!(s.e > Date.now())) return undefined;
    return c.data === undefined ? s : { ...s, d: c.data(s.d) };
  } catch {
    return undefined;
  }
}

/** A session's stored text, into its state; past half its lifetime, to be renewed once it is read (see sessionApi's value). */
function stored(c: Resolved, st: SessionState, text: string | null | undefined): void {
  const s = text == null ? undefined : parsed(c, text);
  if (s === undefined) return;
  st.value = s.d;
  if (s.m !== undefined) st.maxAge = s.m;
  st.old = c.rolling && s.m !== undefined && s.e - Date.now() < (s.m * 1000) / 2;
}

/** The session's cookie, in the jar's `out` (see jarOf). */
const cookieKey = (c: Resolved) => `${c.name};${c.path};${c.domain ?? ""}`;

/** What sessionId makes: 16 bytes, base64url. */
const SESSION_ID = /^[\w-]{22}$/;

/** A new session id: 128 random bits, no one guesses it. */
const sessionId = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");

/**
 * What the store knows a session by: its id's SHA-256. The id itself is in the cookie alone, so what
 * reads the store (a backup, another user of the machine) opens no session with it (#479).
 */
const keyOf = (id: string) => nodeCrypto().createHash("sha256").update(id).digest("base64url");

/** The largest session cookie value browsers keep for sure (4 kB, with its name and attributes). */
const SESSION_MAX = 3800;

/** A store's write, after the session's earlier ones (a write then a delete of the same id, in order). */
function later(st: SessionState, work: () => Promise<unknown>): void {
  st.chain = st.chain.catch(() => {}).then(work);
  st.pending.push(st.chain);
}

/** Each session's last change in this process (by its store's key): over with what it left in the store, or null when that is to be read. */
const lines = new Map<string, Promise<string | null>>();
/** How long a change waits for the ones before it, and how many times it tries (see change). */
const LINE_WAIT = 5000;
const TRIES = 10;
const wait = (ms: number) => new Promise<null>((r) => setTimeout(r, ms, null));

/**
 * `work` after this process's earlier changes of the same session, given what the last one left (undefined: there
 * was none). N requests at once are N writes, not each trying again after every other's (#522). A wait only: `work`
 * is right without it, so one before that does not end (a Worker's request the browser left) does not hold it.
 */
async function inLine(key: string, work: (left: string | null | undefined) => Promise<string | null>): Promise<void> {
  const before = lines.get(key);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const turn = before === undefined ? Promise.resolve(undefined) : Promise.race([before, new Promise<null>((r) => (timer = setTimeout(r, LINE_WAIT, null)))]).finally(() => clearTimeout(timer));
  const mine = turn.then(work);
  const over = mine.catch(() => null);
  lines.set(key, over);
  try {
    await mine;
  } finally {
    if (lines.get(key) === over) lines.delete(key);
  }
}

function sessionApi(request: Request, c: Resolved, st: SessionState): Session<unknown> {
  const options = (maxAge: number) => ({ path: c.path, domain: c.domain, maxAge });
  /** The cookie of a session the store has: its id. */
  const cookieOf = (id: string) => (c.secrets.length > 0 ? seal(c, id) : id);
  /** Keeps `data` for `maxAge` seconds; `fresh`: a new session (a new id with a store, the old one deleted). */
  const write = (data: unknown, maxAge: number, fresh: boolean) => {
    const text = JSON.stringify({ d: data, e: Date.now() + maxAge * 1000, m: maxAge });
    const store = storeOf(c);
    // its sealed size known now: base64url of the nonce, the text and the tag
    if (store === undefined && Math.ceil(((28 + new TextEncoder().encode(text).length) * 4) / 3) + 2 > SESSION_MAX)
      throw new Error(
        `session(): its data is too big for a cookie (${new TextEncoder().encode(text).length} bytes; a browser keeps 4 kB with the seal). fk expected less: keep an id and read the rest from the database, or give routes/session.ts a store (\`store: sqliteStore("sessions.sqlite")\`).`,
      );
    const jar = jarFor(request).api;
    if (store === undefined) jar.set(c.name, seal(c, text), options(maxAge));
    else {
      const old = st.id;
      // a new session, a new id: a sign-in never keeps the id the request came with
      const id = fresh || old === undefined ? sessionId() : old;
      // set now, whole: an answer already sent is an error here, not lost later, and one that goes before the store
      // has the session has its cookie, never an empty one that signs the reader out (#529)
      jar.set(c.name, cookieOf(id), options(maxAge));
      st.id = id;
      st.kept = undefined;
      st.fields = {};
      const write = ++st.writes;
      st.old = false;
      later(st, async () => {
        const s = await store;
        if (old !== undefined && old !== id) await s.delete(keyOf(old));
        // a later set() or clear() in the same request (a renewal, then a sign-in or a sign-out): its data, not this
        if (write !== st.writes) return;
        await s.set(keyOf(id), text, new Date(Date.now() + maxAge * 1000));
        if (write === st.writes) st.kept = text;
      });
    }
    st.value = data;
    st.maxAge = maxAge;
  };
  /**
   * update() of a session the store has: `fields` changed in what it has as
   * this is written, only if it is there still. Another request may have
   * ended it since this one read it (a sign-out, a sign-in under a new id):
   * it stays ended, and no cookie is sent (#476). One of another process
   * may change it at the same time: read again and tried again, TRIES times.
   */
  const change = (fields: object, store: Promise<SessionStore>, id: string) => {
    const jar = jarFor(request);
    jar.api.set(c.name, cookieOf(id), options(st.maxAge));
    st.fields = { ...st.fields, ...fields };
    st.value = { ...(st.value as object), ...fields };
    const write = ++st.writes;
    st.old = false;
    later(st, async () => {
      const s = await store;
      const key = keyOf(id);
      // (a later write of this request does this one's too)
      if (write !== st.writes) return;
      await inLine(key, async (left) => {
        for (let tries = 1, was = left === undefined ? st.kept : (left ?? (await s.get(key))); write === st.writes; was = await s.get(key)) {
          const now = was == null ? undefined : parsed(c, was);
          if (was == null || now === undefined) {
            jar.out.delete(cookieKey(c));
            st.value = st.id = st.kept = undefined;
            return null;
          }
          const maxAge = now.m ?? st.maxAge;
          const data = { ...(now.d as object), ...st.fields };
          const text = JSON.stringify({ d: data, e: Date.now() + maxAge * 1000, m: maxAge });
          if (!(await swap(s, key, was, text, new Date(Date.now() + maxAge * 1000)))) {
            if (tries++ === TRIES)
              throw new Error(
                `session().update(): the session changed in its store each of the ${TRIES} times fk tried to write it. fk expected the store's replace(id, was, value, expires) to keep value and return true when it has was for that id: found it never did (is its return missing?), or other servers changing this session all along.`,
              );
            await wait(Math.random() * 2 ** Math.min(tries, 6));
            continue;
          }
          st.kept = text;
          if (write === st.writes) (st.value = data), (st.fields = {});
          return text;
        }
        return null;
      });
    });
  };
  return {
    get value() {
      // read: the answer is this visitor's, as one that reads cookies() is (see withCookies)
      const jar = jarFor(request);
      jar.seen = true;
      // in use past half its lifetime: renewed for all of it, its data and id the same. By a request that reads it: the
      // others' answers carry no cookie (#484); nor can one whose headers are sent (a part streamed late)
      if (st.old && !jar.sent) st.api.update({});
      return st.value;
    },
    set(data, o) {
      write(data, o?.maxAge ?? c.maxAge, true);
    },
    update(fields) {
      if (st.value === undefined) throw new Error("session().update(): no session to update. set() starts one (on sign-in), with all its data");
      const store = storeOf(c);
      if (store !== undefined && st.id !== undefined && st.kept !== undefined) change(fields, store, st.id);
      else write({ ...(st.value as object), ...fields }, st.maxAge, false);
    },
    clear() {
      jarFor(request).api.delete(c.name, { path: c.path, domain: c.domain });
      st.value = undefined;
      const store = storeOf(c);
      st.writes++;
      st.old = false;
      if (store !== undefined && st.id !== undefined) {
        const id = st.id;
        later(st, async () => (await store).delete(keyOf(id)));
      }
      st.id = st.kept = undefined;
      st.fields = {};
    },
  };
}

/**
 * On the server: the request's session (in a middleware, a load, an endpoint
 * or a server function): `session().value` (typed by routes/session.ts),
 * `session().set(data)`, `session().clear()`. Written as the request answers:
 * nothing to commit.
 */
export function session(): Session<SessionData> {
  const s = scope?.getStore();
  if (s === undefined) throw new Error("session(): fk expected a request to read it from (a middleware, a server function, a load or an endpoint, while it runs), and found none: call it inside one of those, not at a module's top level nor after an await outside it");
  const c = (sess ??= (configureSessions(), sess!));
  const st = stateOf(s.request, c);
  // not opened before the request's code ran (no routes/session.ts): its cookie, now
  if (!st.read) {
    // a store's is read before (openSession, async); with no cookie, there is none
    if (c.store === undefined) readCookie(s.request, c, st);
    else if (sentCookies(s.request).has(c.name)) throw new Error("session(): its store was not read for this request. fk expected the server it generates from routes/ (which reads it first) to answer the request");
    else st.read = true;
  }
  return st.api as Session<SessionData>;
}

/** The writes the request's session waits for (its store's), done before its cookies are: those made meanwhile too (a load under a Suspense). */
export async function sessionWrites(request: Request): Promise<void> {
  const st = loads.get(request)?.get("session") as SessionState | undefined;
  while (st !== undefined && st.pending.length > 0) await Promise.all(st.pending.splice(0));
}

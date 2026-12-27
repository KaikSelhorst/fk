// The fk CLI (bin/fk.ts) and plugin, run as real processes: sessions.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable } from "./cli-helpers";

describe("sessions", () => {
  const APP: Record<string, string> = {
    "app/routes/index.tsx": 'import { session } from "fk/routes";\nexport const load = () => ({ user: session().value?.user ?? "nobody" });\nexport default (p: { data: { user: string } }) => <p id="who">{p.data.user}</p>;\n',
    "app/routes/login.ts":
      'import { session } from "fk/routes";\nexport const POST = async ({ request }: { request: Request }) => {\n  const form = await request.formData();\n  session().set({ user: String(form.get("user")) }, form.has("remember") ? { maxAge: 2592000 } : undefined);\n  return { ok: true };\n};\n',
    "app/routes/me.ts": 'import { session } from "fk/routes";\nexport const GET = () => ({ user: session().value?.user ?? null });\n',
    "app/routes/logout.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().clear(), { ok: true });\n',
    "app/routes/big.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().set({ user: "x".repeat(5000) }), { ok: true });\n',
    "app/routes/prefs.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().update({ theme: "dark" }), { ok: true });\nexport const GET = () => session().value ?? null;\n',
  };
  // the data checked as it is read; two secrets, the first sealing
  // (secrets as long as fk takes: 32 characters or more)
  const OLD = "an old secret, long and random enough";
  const NEW = "a new secret, long and random enough";
  const COOKIE_CONFIG = 'import { sessions } from "fk/routes";\nexport default sessions({\n  secret: [process.env.KEY_NEW, process.env.KEY_OLD],\n  data: (raw) => {\n    const user = (raw as { user?: unknown }).user;\n    if (typeof user !== "string" || user === "drop") throw new Error("not a session");\n    return { user };\n  },\n});\n';
  const STORE_CONFIG = 'import { sessions, sqliteStore } from "fk/routes";\nexport default sessions<{ user: string }>({ store: sqliteStore("sessions.sqlite") });\n';
  // two seconds: renewed past one
  const SHORT_CONFIG = 'import { sessions } from "fk/routes";\nexport default sessions<{ user: string; theme?: string }>({ secret: "a secret of thirty-two characters or more", maxAge: 2 });\n';

  async function app(config: string | null, run: (dir: string) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-session-"));
    try {
      const files = { ...APP, ...(config === null ? {} : { "app/routes/session.ts": config }) };
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const dir = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      await run(dir);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  /** The built server with `env`; `stop` ends it. */
  async function serve(dir: string, env: Record<string, string | undefined>) {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, ...env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 100 && !(await reachable(`${base}/me`)); i++) await Bun.sleep(50);
    return { base, proc, stop: async () => (proc.kill(), await proc.exited) };
  }
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  /** The session cookie a response sets: its value and attributes. */
  const setCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("session=")) ?? "";
  const pair = (c: string) => c.split(";")[0]!;

  test("an encrypted cookie: set, read by a load and an endpoint, unreadable and unchangeable by hand, cleared; rotation; its size", async () => {
    await app(COOKIE_CONFIG, async (dir) => {
      // its type for every session(): the data function's
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('session: typeof import("../routes/session")["default"];');
      // routes/session.ts is not a page
      expect(readFileSync(join(dir, ".fk/server.ts"), "utf8")).toContain("configureSessions(sessions)");
      const s = await serve(dir, { KEY_OLD: OLD });
      try {
        const login = await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) });
        const c = setCookie(login);
        // (a build's server: Secure on localhost too, #264)
        expect(c).toMatch(/^session=1\.[\w-]+; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);
        // sealed: the data not in it
        expect(c).not.toContain("ada");
        const cookie = { cookie: pair(c) };
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        expect(await (await fetch(`${s.base}/`, { headers: cookie })).text()).toContain('<p id="who">ada</p>');
        // one character changed: no session
        const v = pair(c);
        const changed = v.slice(0, -2) + (v.at(-2) === "A" ? "B" : "A") + v.at(-1);
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: changed } })).json()).toEqual({ user: null });
        // "remember me": its own lifetime
        expect(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada", remember: "1" }) }))).toContain("Max-Age=2592000");
        // dropped by the data function
        const dropped = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "drop" }) })));
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: dropped } })).json()).toEqual({ user: null });
        // cleared: the cookie removed
        const out = setCookie(await fetch(`${s.base}/logout`, { method: "POST", headers: cookie }));
        expect(out).toContain("Max-Age=0");
        // too big for a cookie: an error that says what to do
        expect((await fetch(`${s.base}/big`, { method: "POST" })).status).toBe(500);
        await s.stop();
        const said = await new Response(s.proc.stderr).text();
        expect(said).toContain("too big for a cookie");
        // (a store it takes, not a string: #337)
        expect(said).toContain('store: sqliteStore("sessions.sqlite")');
        // a new secret first, the old one still opening what it sealed
        const r = await serve(dir, { KEY_NEW: NEW, KEY_OLD: OLD });
        try {
          expect(await (await fetch(`${r.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        } finally {
          await r.stop();
        }
        // the old one gone: what it sealed opens no more
        const n = await serve(dir, { KEY_NEW: NEW });
        try {
          expect(await (await fetch(`${n.base}/me`, { headers: cookie })).json()).toEqual({ user: null });
        } finally {
          await n.stop();
        }
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("in production with the data in the cookie and no secret: an error saying what to set", async () => {
    await app(null, async (dir) => {
      const s = await serve(dir, { SESSION_SECRET: undefined });
      try {
        expect((await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) })).status).toBe(500);
      } finally {
        await s.stop();
      }
      expect(await new Response(s.proc.stderr).text()).toContain("fk expected SESSION_SECRET in the environment");
    });
  }, 60000);

  test("an app that never calls session(), with no socket: neither's code in its built server; one that calls it: the session's", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-plain-"));
    try {
      mkdirSync(join(top, "routes"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <p>hi</p>;\n");
      writeFileSync(join(top, "routes/api.ts"), 'export const GET = () => new Response("ok");\n');
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const generated = readFileSync(join(top, ".fk/server.ts"), "utf8");
      expect(generated).not.toContain("openSession");
      expect(generated).not.toContain("handshakes");
      const built = readFileSync(join(top, "dist/server.js"), "utf8");
      expect(built).not.toContain("aes-256-gcm");
      expect(built).not.toContain('"expected a WebSocket handshake",{status:400}');
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
    // no routes/session.ts: session() opens its cookie itself
    await app(null, async (dir) => {
      expect(readFileSync(join(dir, ".fk/server.ts"), "utf8")).not.toContain("openSession");
      expect(readFileSync(join(dir, "dist/server.js"), "utf8")).toContain("aes-256-gcm");
    });
  }, 60000);

  test("a store (SQLite): no secret needed, the cookie a random id, a session ended everywhere at once", async () => {
    await app(STORE_CONFIG, async (dir) => {
      const s = await serve(dir, { SESSION_SECRET: undefined });
      try {
        const c = setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) }));
        expect(c).toMatch(/^session=[\w-]{22}; /);
        expect(existsSync(join(dir, "sessions.sqlite"))).toBe(true);
        const cookie = { cookie: pair(c) };
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        // a new sign-in: a new id, the old one gone
        const again = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", headers: cookie, body: form({ user: "bob" }) })));
        expect(again).not.toBe(pair(c));
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: null });
        // signed out: the same cookie, replayed, opens nothing
        await fetch(`${s.base}/logout`, { method: "POST", headers: { cookie: again } });
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: again } })).json()).toEqual({ user: null });
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("a session in use lasts (renewed past half its lifetime, not before); update() keeps the other fields", async () => {
    await app(SHORT_CONFIG, async (dir) => {
      const s = await serve(dir, {});
      try {
        const c = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) })));
        // fresh: read, not renewed
        const early = await fetch(`${s.base}/me`, { headers: { cookie: c } });
        expect(await early.json()).toEqual({ user: "ada" });
        expect(setCookie(early)).toBe("");
        await Bun.sleep(1200);
        // past half: renewed for its whole lifetime
        const late = await fetch(`${s.base}/me`, { headers: { cookie: c } });
        expect(await late.json()).toEqual({ user: "ada" });
        const renewed = setCookie(late);
        expect(renewed).toContain("Max-Age=2");
        await Bun.sleep(1200);
        // 2.4 s after the sign-in: the first cookie expired, the renewed one still good
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: c } })).json()).toEqual({ user: null });
        const now = { cookie: pair(renewed) };
        expect(await (await fetch(`${s.base}/me`, { headers: now })).json()).toEqual({ user: "ada" });
        // update: a field added, the others kept
        const updated = pair(setCookie(await fetch(`${s.base}/prefs`, { method: "POST", headers: now })));
        expect(await (await fetch(`${s.base}/prefs`, { headers: { cookie: updated } })).json()).toEqual({ user: "ada", theme: "dark" });
        // with no session, an error
        expect((await fetch(`${s.base}/prefs`, { method: "POST" })).status).toBe(500);
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("routes/session.ts with the data in the cookie and no secret: the built server does not start, saying what to set", async () => {
    await app('import { sessions } from "fk/routes";\nexport default sessions({ maxAge: 3600 });\n', async (dir) => {
      const r = Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, SESSION_SECRET: undefined, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).not.toBe(0);
      expect(r.stderr.toString()).toContain("fk expected SESSION_SECRET in the environment");
    });
  }, 60000);

  test("a short secret (one of a rotation's, a store's too): the built server does not start, saying how long one is (#78)", async () => {
    await app('import { sessions } from "fk/routes";\nexport default sessions({ secret: [process.env.KEY_NEW, process.env.KEY_OLD] });\n', async (dir) => {
      const start = (env: Record<string, string>) => Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, ...env, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe", timeout: 3000 });
      for (const env of [{ KEY_NEW: "abc" }, { KEY_NEW: NEW, KEY_OLD: "old-secret" }] as Record<string, string>[]) {
        const r = start(env);
        expect(r.exitCode).not.toBe(0);
        expect(r.stderr.toString()).toContain("characters. fk expected a long random string, 32 characters or more (`openssl rand -base64 32`)");
      }
      // a long one: it starts (and runs until stopped)
      const ok = start({ KEY_NEW: NEW });
      expect(ok.stderr.toString()).not.toContain("fk expected a long random string");
    });
    await app('import { sessions, sqliteStore } from "fk/routes";\nexport default sessions({ store: sqliteStore(":memory:"), secret: "abc" });\n', async (dir) => {
      const r = Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).not.toBe(0);
      expect(r.stderr.toString()).toContain("session(): a secret of 3 characters. fk expected a long random string");
    });
  }, 60000);
});

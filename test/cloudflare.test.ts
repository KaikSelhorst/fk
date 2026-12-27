// fk build --target cloudflare: what it writes and refuses, and the Worker run in Bun with Cloudflare's
// bindings faked (its logic; workerd's own behavior: FK_TEST_WRANGLER=1 runs it in wrangler dev, on Node)
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../bin/fk.ts");

const APP: Record<string, string> = {
  "package.json": `{ "name": "@me/shop-front", "private": true }`,
  "wrangler.jsonc": `{
    // the app's own: merged in
    "vars": { "GREETING": "hi, \\"you\\"", "PATTERN": "[a, b,] {c,} // d", /* the last */ },
    "routes": [{ "pattern": "shop.example.com", "custom_domain": true }],
    "d1_databases": [{ "binding": "DB", "database_name": "shop", "database_id": "x" }],
  }`,
  "routes/session.ts": `import { objectStore, sessions } from "fk/routes";
export default sessions<{ name: string }>({ store: objectStore() });
`,
  "routes/index.tsx": `import { cookies, session } from "fk/routes";
export const load = () => ({ seen: cookies().get("seen") ?? "never", who: session().value?.name ?? "nobody" });
export default (p: { data: { seen: string; who: string } }) => <main><p id="seen">{p.data.seen}</p><p id="who">{p.data.who}</p></main>;
`,
  "routes/about.tsx": `import { prerender } from "fk/routes";
export const paths = prerender();
export default () => <h1>about, written once</h1>;
`,
  "routes/middleware.ts": `import type { MiddlewareArgs } from "fk/routes";
export default ({ request }: MiddlewareArgs) => {
  if (request.headers.get("x-block") === "1") throw new Response("blocked", { status: 401 });
};
`,
  "routes/login.ts": `import { after, session } from "fk/routes";
export const POST = async ({ request }: { request: Request }) => {
  session().set({ name: await request.text() });
  after(() => console.log("after: signed in"));
  return Response.json({ ok: true });
};
export const DELETE = () => (session().clear(), Response.json({ ok: true }));
export const PUT = async ({ request }: { request: Request }) => {
  const name = await request.text();
  session().update({ name });
  return Response.json({ ok: true });
};
`,
  "routes/chat/[room]/socket.ts": `import type { Socket } from "fk/routes";
export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe("chat"); ws.send("hello " + ws.data.params.room); },
  message(ws, m) { ws.publish("chat", "said: " + m); },
};
`,
  "public/robots.txt": "User-agent: *\n",
};

/** An app written in test/ (fk resolves from the repository), built with `args`. */
function build(files: Record<string, string>, ...args: string[]) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-cf-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const r = Bun.spawnSync([process.execPath, CLI, "build", "--target", "cloudflare", ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
  return { top, out: r.stdout.toString(), err: r.stderr.toString(), code: r.exitCode };
}
const tops: string[] = [];
afterAll(() => {
  for (const t of tops) rmSync(t, { recursive: true, force: true });
});
const refused = (files: Record<string, string>, ...args: string[]) => {
  const b = build(files, ...args);
  tops.push(b.top);
  expect(b.code).toBe(1);
  return b.err;
};

describe("fk build --target cloudflare", () => {
  let top = "";
  let out = "";
  beforeAll(() => {
    const b = build(APP);
    top = b.top;
    out = b.out;
    tops.push(top);
    expect(b.err).toBe("");
    expect(b.code).toBe(0);
  });

  test("writes a Worker, its assets and wrangler.json (the app's merged in, fk's keys its own)", () => {
    const dist = join(top, "dist");
    expect(existsSync(join(dist, "worker.js"))).toBe(true);
    expect(existsSync(join(dist, "server.js"))).toBe(false);
    expect(existsSync(join(dist, "assets/robots.txt"))).toBe(true);
    // the static page among the assets, under the path only the Worker reaches; its manifest in the Worker
    expect(existsSync(join(dist, "assets/_fk/static/0.html"))).toBe(true);
    expect(existsSync(join(dist, "assets/_fk/static/manifest.json"))).toBe(false);
    // no compressed copies: Cloudflare compresses
    expect(existsSync(join(dist, "assets/_fk/static/0.html.br"))).toBe(false);
    // the worker: no Bun API, Cloudflare's module left to the platform
    const code = readFileSync(join(dist, "worker.js"), "utf8");
    expect(code).not.toMatch(/\bBun\./);
    expect(code).toContain('"cloudflare:workers"');
    expect(readFileSync(join(dist, "assets/_headers"), "utf8")).toBe("/_fk/*\n  Cache-Control: public, max-age=31536000, immutable\n");
    const config = JSON.parse(readFileSync(join(dist, "wrangler.json"), "utf8"));
    expect(config).toMatchObject({
      // package.json's name, as Workers name them
      name: "shop-front",
      main: "worker.js",
      compatibility_flags: ["nodejs_compat"],
      // (a string as written, what looks like a trailing comma or a comment in it too: #375)
      vars: { GREETING: 'hi, "you"', PATTERN: "[a, b,] {c,} // d" },
      routes: [{ pattern: "shop.example.com", custom_domain: true }],
      // a D1's migrations where the app keeps them (this file is in dist/)
      d1_databases: [{ binding: "DB", migrations_dir: "../migrations" }],
      assets: { directory: "assets", binding: "ASSETS", html_handling: "none", not_found_handling: "none", run_worker_first: ["/_fk/static/*"] },
      durable_objects: { bindings: [{ name: "FK_ROOMS", class_name: "FkRoom" }, { name: "FK_SESSIONS", class_name: "FkSession" }] },
      migrations: [{ tag: "fk-1", new_sqlite_classes: ["FkRoom", "FkSession"] }],
    });
    expect(out).toContain("wrangler deploy -c dist/wrangler.json");
    // built again after a deploy (wrangler wrote dist/.wrangler/): the folder is fk's
    mkdirSync(join(dist, ".wrangler/state"), { recursive: true });
    const again = Bun.spawnSync([process.execPath, CLI, "build", "--target", "cloudflare"], { cwd: top, stdout: "pipe", stderr: "pipe" });
    expect(again.stderr.toString()).toBe("");
  });

  test("an app importing CSS and an image builds again over its own dist/, and over one from fk 0.57.4 (#430)", () => {
    const b = build({
      "package.json": '{ "name": "shop" }',
      "routes/app.css": ".a { color: red }\n",
      "routes/photo.png": "\x01".repeat(200_000),
      "routes/index.tsx": 'import "./app.css";\nimport photo from "./photo.png";\nexport default () => <img class="a" src={photo} />;\n',
    });
    tops.push(b.top);
    const dist = join(b.top, "dist");
    const whole = ["assets", "worker.js", "worker.js.map", "wrangler.json"];
    expect([b.code, b.err, readdirSync(dist).sort()]).toEqual([0, "", whole]);
    // the image: the assets', at the URL the Worker's pages name
    const image = readdirSync(join(dist, "assets/_fk")).find((f) => f.endsWith(".png"))!;
    expect(readFileSync(join(dist, "worker.js"), "utf8")).toContain(`"/_fk/${image}"`);
    // what fk 0.57.4 left beside worker.js: the CSS's map, the Worker's copy of the image
    writeFileSync(join(dist, "worker.css.map"), "{}");
    mkdirSync(join(dist, "_fk"));
    writeFileSync(join(dist, "_fk", image), readFileSync(join(dist, "assets/_fk", image)));
    const again = Bun.spawnSync([process.execPath, CLI, "build", "--target", "cloudflare"], { cwd: b.top, stdout: "pipe", stderr: "pipe" });
    expect([again.exitCode, again.stderr.toString(), readdirSync(dist).sort()]).toEqual([0, "", whole]);
  });

  test("the Worker answers: pages, a static page after its middleware, objectStore() sessions, after()", async () => {
    const dist = join(top, "dist");
    const assets = join(dist, "assets");
    const waited: Promise<unknown>[] = [];
    const objects = new Map<string, any>();
    const mod: { default?: { fetch(r: Request): Promise<Response> }; FkSession?: any; FkRoom?: any } = {};
    // a Durable Object's storage, in memory
    const storage = () => {
      const m = new Map<string, unknown>();
      return {
        get: async (k: string) => m.get(k),
        put: async (k: string, v: unknown) => void m.set(k, v),
        deleteAll: async () => m.clear(),
        setAlarm: async () => {},
        deleteAlarm: async () => {},
      };
    };
    const env = {
      // the assets as Cloudflare's binding gives them in production: no ETag (the build makes the static pages')
      ASSETS: {
        failing: false,
        fetch: async (r: Request) => {
          if (env.ASSETS.failing) return new Response("asset error", { status: 500 });
          const path = join(assets, new URL(r.url).pathname);
          if (!existsSync(path)) return new Response("not found", { status: 404 });
          return new Response(Bun.file(path), { headers: { "cache-control": "public, max-age=0, must-revalidate" } });
        },
      },
      FK_SESSIONS: {
        idFromName: (name: string) => name,
        get: (id: string) => {
          let o = objects.get(id);
          if (o === undefined) objects.set(id, (o = new mod.FkSession!({ storage: storage() }, {})));
          return o;
        },
      },
    };
    Bun.plugin({
      name: "cloudflare:workers, faked",
      setup(b) {
        b.module("cloudflare:workers", () => ({
          loader: "object",
          exports: {
            env,
            waitUntil: (p: Promise<unknown>) => void waited.push(p),
            DurableObject: class {
              constructor(
                public ctx: unknown,
                public env: unknown,
              ) {}
            },
          },
        }));
      },
    });
    Object.assign(mod, await import(join(dist, "worker.js")));
    // (each answer read whole, as a platform sends it: after() runs once it is sent)
    const ask = async (path: string, init?: RequestInit) => {
      const r = await mod.default!.fetch(new Request("https://shop.example.com" + path, init));
      const body = await r.arrayBuffer();
      return new Response(r.status === 304 ? null : body, { status: r.status, headers: r.headers });
    };

    let res = await ask("/", { headers: { cookie: "seen=yes" } });
    expect(await res.text()).toContain('<p id="seen">yes</p>');
    // the static page: from the assets, as a page (its type, revalidated), a 304 when the browser has it
    res = await ask("/about");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toContain("about, written once");
    const tag = res.headers.get("etag")!;
    expect(tag).toMatch(/^W\/"[0-9a-z]+"$/);
    expect((await ask("/about", { headers: { "if-none-match": tag } })).status).toBe(304);
    expect((await ask("/about", { headers: { "if-none-match": `W/"a", ${tag}` } })).status).toBe(304);
    // the assets failing: their answer, not a 200 with the page's tag a browser would keep (#213)
    env.ASSETS.failing = true;
    res = await ask("/about");
    env.ASSETS.failing = false;
    expect([res.status, res.headers.get("etag"), await res.text()]).toEqual([500, null, "asset error"]);
    // its middleware first: a guard keeps it
    expect((await ask("/about", { headers: { "x-block": "1" } })).status).toBe(401);
    // a session in its own Durable Object: set, read, cleared
    res = await ask("/login", { method: "POST", body: "ada" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    expect(objects.size).toBe(1);
    expect(await (await ask("/", { headers: { cookie } })).text()).toContain('<p id="who">ada</p>');
    // changed where it is; one signed out while a request that read it waits for its body stays ended (#476)
    await ask("/login", { method: "PUT", headers: { cookie }, body: "ada l." });
    expect(await (await ask("/", { headers: { cookie } })).text()).toContain('<p id="who">ada l.</p>');
    let send!: ReadableStreamDefaultController;
    const late = ask("/login", { method: "PUT", headers: { cookie }, body: new ReadableStream({ start: (c) => void (send = c) }), duplex: "half" } as RequestInit);
    await Bun.sleep(20);
    await ask("/login", { method: "DELETE", headers: { cookie } });
    send.enqueue(new TextEncoder().encode("eve"));
    send.close();
    expect((await late).headers.get("set-cookie")).toBeNull();
    expect(await (await ask("/", { headers: { cookie } })).text()).toContain('<p id="who">nobody</p>');
    // a cookie of that name fk did not make (by hand, another app's): no session, never asked of the store (#66)
    const before = objects.size;
    for (const forged of ["x".repeat(600), "../x", "AAAA"]) {
      res = await ask("/", { headers: { cookie: "session=" + forged } });
      expect([res.status, (await res.text()).includes('<p id="who">nobody</p>')]).toEqual([200, true]);
    }
    expect(objects.size).toBe(before);
    // after(): given to the platform's waitUntil
    expect(waited.length).toBeGreaterThan(0);
    await Promise.all(waited);
    // a message past its socket's maxSize (1 MB by default): its connection closed, as on Bun; the socket's event not run (#483)
    const room = new mod.FkRoom!({ getTags: () => ["/chat/[room]/socket"], getWebSockets: () => [] }, {});
    const got: unknown[][] = [];
    const conn = { deserializeAttachment: () => ({ d: { params: { room: "lobby" }, locals: {} }, t: [] }), serializeAttachment() {}, send: (m: unknown) => got.push(["sent", m]), close: (...a: unknown[]) => got.push(a) };
    room.webSocketMessage(conn, "x".repeat(1024 * 1024 + 1));
    expect(got).toEqual([[1009, "message too big"]]);
    // the socket's path without a handshake, and no route
    expect((await ask("/chat/lobby/socket")).status).toBe(426);
    expect((await ask("/nope")).status).toBe(404);
    // (the Worker registered its static pages for the process: not for the tests after this one)
    delete (globalThis as Record<symbol, unknown>)[Symbol.for("fk.static")];
  });

  test.skipIf(!process.env.FK_TEST_WRANGLER)("in workerd (wrangler dev, on Node): sockets in rooms, publish, sessions", async () => {
    const port = 8790 + Math.floor(Math.random() * 100);
    const proc = Bun.spawn(["npx", "-y", "wrangler@4", "dev", "-c", "dist/wrangler.json", "--port", String(port), "--ip", "127.0.0.1"], { cwd: top, stdout: "pipe", stderr: "pipe" });
    const base = `http://127.0.0.1:${port}`;
    try {
      for (let i = 0; i < 240; i++) {
        if ((await fetch(base + "/robots.txt").catch(() => null))?.ok) break;
        await Bun.sleep(250);
      }
      const open = (room: string) =>
        new Promise<{ ws: WebSocket; got: string[] }>((ok, no) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/chat/${room}/socket`);
          const got: string[] = [];
          ws.onmessage = (e) => got.push(String(e.data));
          ws.onopen = () => ok({ ws, got });
          ws.onerror = () => no(new Error("not connected"));
        });
      const a = await open("lobby");
      const b = await open("lobby");
      const c = await open("other");
      await Bun.sleep(300);
      a.ws.send("hi");
      await Bun.sleep(500);
      expect(a.got).toEqual(["hello lobby"]);
      expect(b.got).toEqual(["hello lobby", "said: hi"]);
      expect(c.got).toEqual(["hello other"]);
      const res = await fetch(base + "/login", { method: "POST", body: "ada" });
      const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
      expect(await (await fetch(base + "/", { headers: { cookie } })).text()).toContain('<p id="who">ada</p>');
      expect((await fetch(base + "/_fk/static/0.html")).status).toBe(404);
      for (const x of [a, b, c]) x.ws.close();
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 120_000);
});

describe("fk build --target cloudflare refuses", () => {
  const base = { "package.json": `{ "name": "x" }`, "routes/index.tsx": "export default () => <p>hi</p>;\n" };

  test("fk's keys in the app's wrangler.jsonc, and its bindings' names", () => {
    expect(refused({ ...base, "wrangler.jsonc": `{ "main": "src/index.ts", "compatibility_date": "2024-01-01" }` })).toContain(
      "wrangler.jsonc: main, compatibility_date are fk's: fk build --target cloudflare writes them",
    );
    expect(refused({ ...base, "wrangler.jsonc": `{ "kv_namespaces": [{ "binding": "ASSETS", "id": "x" }] }` })).toContain("ASSETS: fk's bindings");
    expect(refused({ ...base, "wrangler.toml": `name = "x"\n` })).toContain("write it as wrangler.jsonc");
  });

  test("a Worker with no name, sessions in a file, Bun's modules and API", () => {
    expect(refused({ "package.json": "{}", "routes/index.tsx": base["routes/index.tsx"] })).toMatch(/the Worker needs a name: fk expected "name" in .*package\.json \(or in wrangler\.jsonc\)/);
    expect(
      refused({ ...base, "routes/session.ts": `import { sessions, sqliteStore } from "fk/routes";\nexport default sessions({ store: sqliteStore("s.sqlite") });\n` }),
    ).toContain("sqliteStore() keeps sessions in a SQLite file, and a Worker has no disk");
    expect(refused({ ...base, "routes/api.ts": `import { Database } from "bun:sqlite";\nexport const GET = () => Response.json(new Database(":memory:").query("select 1").get());\n` })).toContain(
      "a Worker does not run Bun",
    );
    expect(refused({ ...base, "routes/api.ts": `export const GET = () => new Response(Bun.file("x.txt"));\n` })).toMatch(/uses Bun\.file \(.*routes\/api\.ts\), and a Worker does not run Bun/);
  });

  test("the flag's other uses", () => {
    expect(refused(base, "--static")).toContain("--static and --target");
    const b = build(base);
    tops.push(b.top);
    const r = Bun.spawnSync([process.execPath, CLI, "build", "--target", "vercel"], { cwd: b.top, stderr: "pipe" });
    expect(r.stderr.toString()).toContain("--target vercel: fk expected cloudflare");
  });
});

// The fk CLI (bin/fk.ts) and plugin, run as real processes: WebSockets and after().
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable, dev } from "./cli-helpers";

describe("WebSockets", () => {
  const WS_APP: Record<string, string> = {
    "app/routes/index.tsx": "export default () => <p>home</p>;\n",
    // a socket behind its folder's middleware: who it is comes from the handshake's request
    "app/routes/chat/middleware.ts":
      'export default ({ url }: { url: URL }) => {\n  const user = url.searchParams.get("user");\n  if (!user) throw new Response("who?", { status: 401 });\n  return { user };\n};\n',
    // its topics are its room's (the path): "chat" in /chat/lobby/socket is not "chat" in /chat/other/socket
    "app/routes/chat/[room]/socket.ts":
      'import type { Socket } from "fk/routes";\n' +
      'export const socket: Socket<"/chat/[room]/socket"> = {\n' +
      '  open(ws) { ws.subscribe("chat"); ws.send(`hi ${ws.data.locals.user} in ${ws.data.params.room}`); },\n' +
      '  message(ws, text) {\n' +
      '    if (typeof text !== "string") return ws.send(`bytes ${text instanceof ArrayBuffer} ${text.byteLength}`);\n' +
      '    ws.publish("chat", `${ws.data.locals.user}: ${text}`);\n' +
      "  },\n" +
      "};\n",
    // publish() from an endpoint: the room by its socket's key and parameters
    "app/routes/announce.ts":
      'import { publish } from "fk/routes";\nexport const POST = async ({ request }: { request: Request }) => {\n  const q = new URL(request.url).searchParams;\n  const room = q.get("room") ?? "lobby";\n  const sub = q.get("sub");\n  const text = "announced: " + (await request.text());\n  if (sub !== null) publish("/chat/[room]/[sub]/socket", { params: { room, sub } }, "chat", text);\n  else publish("/chat/[room]/socket", { params: { room } }, "chat", text);\n  return { ok: true };\n};\n',
    // a room of a socket file deeper down: "a/b" is not the room "a%2Fb" of [room]
    "app/routes/chat/[room]/[sub]/socket.ts":
      'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/chat/[room]/[sub]/socket"> = { open(ws) { ws.subscribe("chat"); ws.send("sub"); } };\n',
    // who is refused in a room, by its name (#520)
    "app/routes/chat/[room]/middleware.ts":
      'import type { MiddlewareArgs } from "fk/routes";\nexport default ({ params, request }: MiddlewareArgs) => {\n  if (params.room === "lobby" && request.method === "POST") throw new Response("members only", { status: 403 });\n};\n',
    "app/routes/chat/[room]/say.ts":
      'import { publish } from "fk/routes";\nexport const POST = async ({ params, request }: { params: { room: string }; request: Request }) => {\n  try {\n    publish("/chat/[room]/socket", { params }, "chat", "said: " + (await request.text()));\n  } catch (e) {\n    return new Response((e as Error).message, { status: 400 });\n  }\n  return { ok: true };\n};\n',
    // the form publish() had: a path, the parameter in it (#530)
    "app/routes/chat/[room]/old.ts":
      'import { publish } from "fk/routes";\nexport const POST = async ({ params }: { params: { room: string } }) => {\n  try {\n    (publish as any)(`/chat/${params.room}/socket`, "chat", "old");\n  } catch (e) {\n    return new Response((e as Error).message, { status: 400 });\n  }\n  return "sent";\n};\n',
    // a middleware's locals that are no plain data: a connection could not keep them on every platform
    "app/routes/rich/middleware.ts": "export default () => ({ since: new Date(0) });\n",
    "app/routes/rich/socket.ts": 'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/rich/socket"> = { open(ws) { ws.send("rich"); } };\n',
    // a handler that throws, sync or async (#142)
    "app/routes/boom/socket.ts":
      'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/boom/socket"> = {\n  async message(ws, text) { if (text === "bad") throw new Error("message boom"); ws.send("echo " + text); },\n};\n',
    // a limit of its own on a message, below the default; the default elsewhere
    "app/routes/small/socket.ts":
      'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/small/socket"> = { maxSize: 100, message(ws, text) { ws.send(String((text as string).length)); } };\n',
    "app/routes/flood/socket.ts":
      'import { publish, type Socket } from "fk/routes";\nexport const socket: Socket<"/flood/socket"> = {\n  open(ws) { ws.subscribe("all"); },\n  message(ws, text) { publish("/flood/socket", "all", text); },\n  close(ws, code) { console.log("flood closed", code); },\n};\n',
    "app/routes/boom/open/socket.ts": 'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/boom/open/socket"> = { open() { throw new Error("open boom"); } };\n',
  };
  async function wsApp(run: (app: string) => Promise<void>, more: Record<string, string> = {}) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-ws-"));
    try {
      for (const [f, text] of Object.entries({ ...WS_APP, ...more })) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      await run(join(top, "app"));
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  /** A connection and its messages, one at a time; `failed` when the handshake is refused. */
  const connect = (url: string) =>
    new Promise<{ ws: WebSocket; next: () => Promise<string>; seen: () => string[] } | "failed">((ok) => {
      const ws = new WebSocket(url);
      const got: string[] = [];
      const waiting: ((m: string) => void)[] = [];
      ws.onmessage = (e) => (waiting.length > 0 ? waiting.shift()!(String(e.data)) : got.push(String(e.data)));
      ws.onerror = () => ok("failed");
      ws.onopen = () =>
        ok({
          ws,
          next: () => (got.length > 0 ? Promise.resolve(got.shift()!) : new Promise<string>((r) => waiting.push(r))),
          seen: () => got,
        });
    });
  async function checks(base: string, output: () => string, dev: boolean) {
    const ws = base.replace("http", "ws");
    // the folder's middleware first: no user, no connection
    expect(await connect(`${ws}/chat/lobby/socket`)).toBe("failed");
    const ada = await connect(`${ws}/chat/lobby/socket?user=ada`);
    const bob = await connect(`${ws}/chat/lobby/socket?user=bob`);
    const cy = await connect(`${ws}/chat/other/socket?user=cy`);
    if (ada === "failed" || bob === "failed" || cy === "failed") throw new Error("not connected");
    // its params and the middleware's locals in ws.data
    expect(await ada.next()).toBe("hi ada in lobby");
    expect(await bob.next()).toBe("hi bob in lobby");
    expect(await cy.next()).toBe("hi cy in other");
    // a message published to the room's topic: the others in the room get it (not the sender), not another room
    ada.ws.send("hello");
    expect(await bob.next()).toBe("ada: hello");
    // publish() from an endpoint: every connection on the topic in that room
    expect((await fetch(`${base}/announce`, { method: "POST", body: "news" })).status).toBe(200);
    expect(await ada.next()).toBe("announced: news");
    expect(await bob.next()).toBe("announced: news");
    // a room is its connections' parameters; a segment's %2F is not a /
    const dan = await connect(`${ws}/chat/caf%C3%A9/socket?user=dan`);
    const eve = await connect(`${ws}/chat/a%2Fb/socket?user=eve`);
    const fay = await connect(`${ws}/chat/a/b/socket?user=fay`);
    if (dan === "failed" || eve === "failed" || fay === "failed") throw new Error("not connected");
    expect(await dan.next()).toBe("hi dan in café");
    expect(await eve.next()).toBe("hi eve in a/b");
    expect(await fay.next()).toBe("sub");
    const announce = async (query: string, body: string) => expect((await fetch(`${base}/announce?${query}`, { method: "POST", body })).status).toBe(200);
    await announce(`room=${encodeURIComponent("café")}`, "un");
    expect(await dan.next()).toBe("announced: un");
    await announce("room=a&sub=b", "deeper");
    expect(await fay.next()).toBe("announced: deeper");
    await announce("room=a/b", "slash");
    expect(await eve.next()).toBe("announced: slash");
    // who is refused in "lobby" does not write in it by a name that reads as it once decoded again: another room, or an error (#520)
    const say = async (room: string) => (await fetch(`${base}/chat/${room}/say?user=mal`, { method: "POST", body: room })).status;
    expect(await Promise.all(["lobby", "lobby%2F", "%2Flobby", "%256Cobby", "a%2Fb"].map(say))).toEqual([403, 200, 200, 200, 200]);
    expect(await eve.next()).toBe("said: a%2Fb");
    // a path is an error on a built server too, whatever the parameter (#530)
    for (const room of ["lobby%2F", "%2Flobby", "%256Cobby", "a%2Fb", "other"]) {
      const old = await fetch(`${base}/chat/${room}/old?user=mal`, { method: "POST" });
      expect([old.status, await old.text()]).toEqual([400, expect.stringContaining("fk expected the key of a file that exports socket, its parameters apart")]);
    }
    await Bun.sleep(100);
    for (const c of [ada, bob, cy, dan, eve, fay]) expect(c.seen()).toEqual([]);
    for (const c of [dan, eve, fay]) c.ws.close();
    // bytes come as an ArrayBuffer, as on every platform
    ada.ws.send(new Uint8Array([1, 2, 3]));
    expect(await ada.next()).toBe("bytes true 3");
    // the other room heard nothing of the lobby's
    cy.ws.send("ping");
    await Bun.sleep(100);
    expect(cy.seen()).toEqual([]);
    // a handshake from another site's page (the reader's cookies with it): refused, as a write is; the site's own: opened
    const handshake = (origin: string) =>
      fetch(`${base}/chat/lobby/socket?user=eve`, { headers: { upgrade: "websocket", connection: "Upgrade", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-version": "13", origin } });
    for (const origin of ["https://evil.example", "null"]) expect((await handshake(origin)).status).toBe(403);
    expect((await handshake(base)).status).toBe(101);
    // the socket's path asked without a handshake
    const plain = await fetch(`${base}/chat/lobby/socket?user=ada`);
    expect(plain.status).toBe(426);
    // ws.data that is no plain data: refused in fk dev, with what to keep instead (a Durable Object could not keep it)
    if (dev) {
      expect(await connect(`${ws}/rich/socket`)).toBe("failed");
      for (let i = 0; i < 40 && !output().includes("fk expected plain data under 1.5 kB"); i++) await Bun.sleep(50);
      expect(output()).toContain("routes/rich/socket: a connection keeps its params and its middleware's locals (ws.data), and fk expected plain data under 1.5 kB");
    }
    for (const c of [ada, bob, cy]) c.ws.close();
    // a handler's error logged, the connection and the server kept (Bun stops the process on one let through: #142)
    const bad = await connect(`${ws}/boom/open/socket`);
    const boom = await connect(`${ws}/boom/socket`);
    if (bad === "failed" || boom === "failed") throw new Error("the boom socket refused a connection");
    boom.ws.send("bad");
    boom.ws.send("ok");
    expect(await boom.next()).toBe("echo ok");
    expect((await fetch(`${base}/`)).status).toBe(200);
    for (let i = 0; i < 50 && !output().includes("message boom"); i++) await Bun.sleep(20);
    expect(output()).toContain("open boom");
    expect(output()).toContain("message boom");
    // fk dev: where, as the overlay shows it, and in the assistant tools' errors
    if (dev) {
      expect(output()).toContain("WS /boom/socket, message");
      expect(JSON.stringify(await (await fetch(`${base}/__fk/dev/errors`)).json())).toContain("WS /boom/socket, message");
    } else expect(output()).toContain("fk: socket message:");
    for (const c of [bad, boom]) c.ws.close();
    await limits(ws, output, dev);
  }
  /** What a socket takes from a browser, and keeps for one that stopped reading (#483). */
  async function limits(ws: string, output: () => string, dev: boolean) {
    const small = await connect(`${ws}/small/socket`);
    const flood = await connect(`${ws}/flood/socket`);
    if (small === "failed" || flood === "failed") throw new Error("not connected");
    const closed = (c: { ws: WebSocket }) => new Promise<number>((ok) => (c.ws.onclose = (e) => ok(e.code)));
    // (bytes, not characters: 34 of 3 are 102)
    small.ws.send("x".repeat(100));
    expect(await small.next()).toBe("100");
    const over = closed(small);
    small.ws.send("€".repeat(34));
    expect(await over).toBe(1009);
    // (said as it closes: the line may come after the close does)
    for (let i = 0; dev && i < 50 && !output().includes("past its socket's maxSize"); i++) await Bun.sleep(20);
    if (dev) expect(output()).toContain("WS /small/socket: a message past its socket's maxSize (100)");
    // a reader that stops: closed once 1 MB waits for it, the others served
    const url = new URL(ws);
    const idle = await Bun.connect({
      hostname: url.hostname,
      port: Number(url.port),
      socket: { data() {}, open: (s) => void s.write(`GET /flood/socket HTTP/1.1\r\nHost: ${url.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`) },
    });
    await Bun.sleep(100);
    idle.pause();
    // (what the system's own buffers hold comes first: a few MB)
    for (let i = 0; i < 40 && !output().includes("flood closed"); i++) {
      flood.ws.send("y".repeat(900_000));
      expect((await flood.next()).length).toBe(900_000);
    }
    expect(output()).toContain("flood closed 1006");
    idle.resume();
    idle.end();
    // the default: 1 MB
    const big = closed(flood);
    flood.ws.send("z".repeat(1024 * 1024 + 1));
    expect(await big).toBe(1009);
  }
  /** A process's output so far (stdout and stderr), read as it comes. */
  const collect = (proc: ReturnType<typeof Bun.spawn>) => {
    let text = "";
    for (const s of [proc.stdout, proc.stderr] as ReadableStream<Uint8Array>[])
      (async () => {
        for await (const chunk of s) text += new TextDecoder().decode(chunk);
      })();
    return () => text;
  };

  test("fk build: a route's socket after its folder's middleware, its room's topics, publish() from an endpoint", async () => {
    await wsApp(async (app) => {
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(readFileSync(join(app, ".fk/server.ts"), "utf8")).toContain('export { serving } from "fk/internal/routes"');
      // nothing of it in the browser
      const client = readdirSync(join(app, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(app, "dist/client", f), "utf8")).join("\n");
      expect(client).not.toContain("upgrade");
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(app, "dist/server.js")], { cwd: tmpdir(), env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      const output = collect(proc);
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        await checks(base, output, false);
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("fk dev: the same, and ws.data checked as plain data", async () => {
    await wsApp(async (app) => {
      const port = freePort();
      const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: app, env: { ...process.env, FK_COMPILE: undefined }, stdout: "pipe", stderr: "pipe" });
      const output = collect(proc);
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        await checks(base, output, true);
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("a router's own websocket: the build says to use a socket file", async () => {
    await wsApp(
      async (app) => {
        const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
        expect(b.exitCode).toBe(0);
        expect(b.stdout.toString() + b.stderr.toString()).toContain(
          "routes/api/[...rest].ts: exports `websocket`, a router's own WebSocket handler, which fk no longer passes connections to (it works on Bun only). fk opens WebSockets through a socket file, the same on every platform: routes/api/socket.ts exporting `socket`",
        );
      },
      { "app/routes/api/[...rest].ts": 'export const websocket = {};\nexport const fetch = () => new Response("api");\n' },
    );
  }, 60000);

  test("an app without a socket: its server has no WebSocket code", async () => {
    await wsApp(async (app) => {
      for (const f of ["routes/chat", "routes/announce.ts", "routes/rich", "routes/boom", "routes/small", "routes/flood"]) rmSync(join(app, f), { recursive: true, force: true });
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      expect(readFileSync(join(app, ".fk/server.ts"), "utf8")).not.toContain("handshakes");
      const built = readFileSync(join(app, "dist/server.js"), "utf8");
      expect(built).not.toContain("binaryType");
    });
  }, 60000);
});

describe("publish()'s room (#520)", () => {
  test("the parameters as a connection's path has them: encoded once, never read as a path; one no connection has is an error", async () => {
    const { publish } = await import("../src/public/routes");
    const request = await import("../src/routes/request");
    const { pathKey } = await import("../src/routes/paths");
    const rooms: string[] = [];
    const before = request.platformNow;
    request.serving({ publish: (room: string) => void rooms.push(room) } as never);
    try {
      const to = (key: string, params: Record<string, string>) => (publish(key, { params }, "t", "m"), rooms.pop());
      for (const v of ["lobby", "café", "a/b", "lobby/", "/lobby", "%6Cobby", "%2F", "a b", "?x#y", "[room]"]) expect(to("/chat/[room]/socket", { room: v })).toBe(pathKey(`/chat/${encodeURIComponent(v)}/socket`));
      expect(to("/live/[...rest]", { rest: "a/b c" })).toBe("/live/a/b%20c");
      expect(to("/live/[...rest]", { rest: "" })).toBe("/live");
      expect(to("/live/[id].json", { id: "a.b" })).toBe(pathKey("/live/a.b.json"));
      publish("/live/socket", "t", "m");
      expect(rooms.pop()).toBe("/live/socket");
      // (no routes known yet: the server's first request)
      for (const key of ["/chat/board//socket", "/chat//board/socket", "chat/socket", "/chat/"]) expect(() => publish(key, "t", "m")).toThrow("found one with an empty part");
      expect(() => to("/chat/[room]/socket", { room: "" })).toThrow('fk/routes: publish("/chat/[room]/socket", …): fk expected the parameter room as a connection\'s path has it (a string, with no empty part), and found ""');
      expect(() => to("/chat/[room]/socket", {})).toThrow("found none");
      for (const rest of ["board/", "/board", "a//b"]) expect(() => to("/live/[...rest]", { rest })).toThrow("with no empty part");
      expect(rooms).toEqual([]);
    } finally {
      request.serving(before!);
    }
  });
});

describe("after()", () => {
  // each step written to a log file (LOG), in the order it ran
  const APP: Record<string, string> = {
    "app/routes/index.tsx": "export default () => <p>home</p>;\n",
    "app/routes/signup.ts":
      'import { after, cookies } from "fk/routes";\nimport { appendFileSync } from "node:fs";\nconst log = (s: string) => appendFileSync(process.env.LOG!, s + "\\n");\n' +
      "export const POST = () => {\n" +
      '  after(async () => { await Bun.sleep(300); log("mail " + cookies().get("who")); });\n' +
      '  after(() => { throw new Error("analytics down"); });\n' +
      '  after(() => cookies().set("late", "1"));\n' +
      "  return { ok: true };\n};\n",
    // a streamed answer: the work begins once its last part is sent
    "app/routes/stream.ts":
      'import { after } from "fk/routes";\nimport { appendFileSync } from "node:fs";\nconst log = (s: string) => appendFileSync(process.env.LOG!, s + "\\n");\n' +
      "export const GET = () => {\n" +
      '  after(() => log("after"));\n' +
      "  const body = new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(\"a\")); await Bun.sleep(200); log(\"end\"); c.enqueue(new TextEncoder().encode(\"b\")); c.close(); } });\n" +
      '  return new Response(body, { headers: { "content-type": "text/plain" } });\n};\n',
  };
  async function built(run: (app: string, log: string) => Promise<void>, files = APP) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-after-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const app = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      const log = join(top, "log.txt");
      writeFileSync(log, "");
      await run(app, log);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  const start = async (app: string, log: string) => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, join(app, "dist/server.js")], { cwd: tmpdir(), env: { ...process.env, PORT: String(port), HOST: "localhost", LOG: log }, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
    return { proc, base };
  };
  const lines = (log: string) => readFileSync(log, "utf8").split("\n").filter(Boolean);

  test("the answer does not wait; the work runs after it, with the request's cookies; an error logged, a cookie set refused", async () => {
    await built(async (app, log) => {
      const { proc, base } = await start(app, log);
      try {
        const t0 = performance.now();
        const r = await fetch(`${base}/signup`, { method: "POST", headers: { cookie: "who=ada", origin: base } });
        expect(await r.json()).toEqual({ ok: true });
        expect(performance.now() - t0).toBeLessThan(250);
        expect(r.headers.get("set-cookie")).toBeNull();
        expect(lines(log)).toEqual([]);
        for (let i = 0; i < 40 && lines(log).length === 0; i++) await Bun.sleep(50);
        expect(lines(log)).toEqual(["mail ada"]);
        // a streamed answer: its last part first, then the work
        expect(await (await fetch(`${base}/stream`)).text()).toBe("ab");
        for (let i = 0; i < 40 && lines(log).length < 3; i++) await Bun.sleep(50);
        expect(lines(log)).toEqual(["mail ada", "end", "after"]);
      } finally {
        proc.kill();
        await proc.exited;
      }
      const err = await new Response(proc.stderr).text();
      expect(err).toContain("analytics down");
      expect(err).toContain('cookies().set("late") in after(): the response is sent, its cookies with it');
    });
  }, 60000);

  test("a promise nothing waits for, that fails: logged, the server kept (#489)", async () => {
    await built(
      async (app, log) => {
        const { proc, base } = await start(app, log);
        for (const path of ["/late", "/data", "/late"]) expect((await fetch(base + path)).status).toBe(200);
        await Bun.sleep(100);
        expect([(await fetch(base)).status, proc.exitCode]).toEqual([200, null]);
        proc.kill();
        await proc.exited;
        const err = await new Response(proc.stderr).text();
        expect(err.match(/fk: a promise nothing waited for failed \(await it, or give it to after\(\)\):/g)).toHaveLength(3);
        expect(err).toContain("audit log is down");
        expect(err).toContain("left in the data");
      },
      {
        "app/routes/index.tsx": APP["app/routes/index.tsx"]!,
        "app/routes/late.tsx": 'const audit = async () => { await Bun.sleep(5); throw new Error("audit log is down"); };\nexport const load = () => { audit(); return 1; };\nexport default () => <main>ok</main>;\n',
        "app/routes/data.tsx": 'const slow = async () => { await Bun.sleep(5); throw new Error("left in the data"); };\nexport const load = () => ({ q: slow() });\nexport default () => <main>ok</main>;\n',
      },
    );
  }, 60000);

  test("SIGTERM: no new connection, the work after the responses finished, then out", async () => {
    await built(async (app, log) => {
      const { proc, base } = await start(app, log);
      expect((await fetch(`${base}/signup`, { method: "POST", headers: { cookie: "who=bob", origin: base } })).status).toBe(200);
      proc.kill("SIGTERM");
      expect(await proc.exited).toBe(0);
      expect(lines(log)).toEqual(["mail bob"]);
      expect(await new Response(proc.stdout).text()).toContain("fk: stopping (1 after() task running)");
    });
  }, 60000);

  test("an app that never calls after(): none of its code in the server", async () => {
    await built(
      async (app) => {
        const server = readFileSync(join(app, "dist/server.js"), "utf8");
        expect(server).not.toContain("after(): no request");
        expect(server).not.toContain("analytics");
      },
      { "app/routes/index.tsx": APP["app/routes/index.tsx"]! },
    );
  }, 60000);
});

// The fk CLI (bin/fk.ts), run as a real process: fk dev's tools for an AI assistant, over MCP
// (/__fk/mcp) and as JSON with a GET (/__fk/dev/<tool>). A page is played by a connection to the
// live channel that answers fk dev's question as the relay does (the relay itself: dev-relay.test.ts,
// and in Chrome and Firefox: bench/browser/dev-terminal.ts).
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { CLI, freePort, reachable } from "./cli-helpers";

const APP: Record<string, string> = {
  "routes/index.tsx": "export default () => <h1>Home</h1>;\n",
  "routes/layout.tsx": 'export default (p: { children: unknown }) => <main>{p.children}</main>;\n',
  "routes/posts/[slug].tsx": "export const load = ({ params }: { params: { slug: string } }) => ({ title: params.slug });\nexport default (p: { data: { title: string } }) => <h1>{p.data.title}</h1>;\n",
  "routes/api/items.ts": "export const GET = () => [1];\nexport const POST = () => ({ ok: true });\n",
  "routes/boom.tsx": 'export const load = () => {\n  throw new Error("the database is down");\n};\nexport default () => <h1>never</h1>;\n',
  // (a type annotation, type arguments: found as the compiler finds them)
  "lib/count.ts":
    'import { server as fn } from "fk/routes";\nexport const bump = fn(async (n: number) => n + 1);\nexport const reset: () => Promise<number> = fn(async () => 0);\nexport const named = fn<[string], string>(async (s) => s);\n',
  "routes/count.tsx": 'import { bump } from "../lib/count";\nexport default () => <button onClick={() => bump(1)}>+</button>;\n',
  // (a habit of React's, for the check tool)
  "routes/habit.tsx": '"use client";\nexport default () => <p>habit</p>;\n',
};

async function devApp(run: (base: string) => Promise<void>, args: string[] = []) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-assistant-"));
  for (const [f, text] of Object.entries(APP)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port), ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
  const base = `http://localhost:${port}`;
  try {
    for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(100);
    await run(base);
  } finally {
    proc.kill();
    await proc.exited;
    rmSync(top, { recursive: true, force: true });
  }
}

/** A page on the live channel: answers fk dev's "state <id>" with `state`, as the relay does. */
async function openPage(base: string, state: unknown) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/__fk/live`, { signal: ctl.signal });
  void (async () => {
    const reader = res.body!.getReader();
    let rest = "";
    for (;;) {
      const r = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (r.done) return;
      rest += new TextDecoder().decode(r.value);
      const parts = rest.split("\n\n");
      rest = parts.pop()!;
      for (const p of parts)
        if (p.startsWith("data: state ")) void fetch(`${base}/__fk/dev/state?id=${encodeURIComponent(p.slice(12))}`, { method: "POST", headers: { origin: base }, body: JSON.stringify(state) });
    }
  })();
  return () => ctl.abort();
}

const rpc = async (base: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}/__fk/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(body) });

describe("fk dev's assistant tools", () => {
  test("routes: each route's path, kind, file and exports; the server functions", async () => {
    await devApp(async (base) => {
      const r = await (await fetch(`${base}/__fk/dev/routes`)).json();
      expect(r.routes).toContainEqual({ path: "/posts/[slug]", kind: "page", file: "routes/posts/[slug].tsx", exports: ["load"] });
      expect(r.routes).toContainEqual({ path: "/api/items", kind: "endpoint", file: "routes/api/items.ts", exports: ["GET", "POST"] });
      expect(r.routes).toContainEqual({ path: "/", kind: "layout", file: "routes/layout.tsx", exports: [] });
      expect(r.serverFunctions).toEqual(["lib/count.ts#bump", "lib/count.ts#named", "lib/count.ts#reset"]);
    });
  }, 60000);

  test("errors and logs: a server error with the app's frames only, the terminal's lines", async () => {
    await devApp(async (base) => {
      expect((await (await fetch(`${base}/__fk/dev/errors`)).json()).note).toBe("No error since fk dev started.");
      await fetch(`${base}/boom`);
      const [e] = await (await fetch(`${base}/__fk/dev/errors?last=1`)).json();
      expect(e).toMatchObject({ title: "Server error", where: "GET /boom", message: "the database is down", file: "routes/boom.tsx", line: 2 });
      expect(e.stack.every((f: { app: boolean }) => f.app)).toBe(true);
      expect(e.otherFrames).toBeGreaterThan(0);
      expect(e.time).toMatch(/^\d{4}-\d\d-\d\dT/);
      const logs = await (await fetch(`${base}/__fk/dev/logs?last=20`)).text();
      expect(logs).toContain("✖ Server error · GET /boom");
      expect(logs).toContain("· GET /boom 500");
      // no color codes for the assistant
      expect(logs).not.toContain("\x1b[");
    });
  }, 60000);

  test("page: the open page's answer; none open: what to open", async () => {
    await devApp(async (base) => {
      const none = await (await fetch(`${base}/__fk/dev/page`)).json();
      expect(none.note).toBe(`No page of the app is open: open ${base}/ in a browser, then ask again.`);
      const state = { url: "/posts/a", routes: [{ route: "/posts/[slug]", params: { slug: "a" }, data: { title: "a" } }], signals: [{ name: "likes", at: "routes/posts/[slug].tsx:4", count: 1, values: [3] }] };
      const close = await openPage(base, state);
      try {
        expect(await (await fetch(`${base}/__fk/dev/page`)).json()).toEqual([state]);
      } finally {
        close();
      }
    });
  }, 60000);

  test("MCP: initialize, the tools, a tool called; another site's page refused", async () => {
    await devApp(async (base) => {
      const init = await (await rpc(base, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })).json();
      expect(init.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "fk-dev" }, capabilities: { tools: {} } });
      expect((await rpc(base, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
      const tools = await (await rpc(base, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
      expect(tools.result.tools.map((t: { name: string }) => t.name)).toEqual(["errors", "logs", "routes", "page", "check"]);
      const call = await (await rpc(base, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "routes", arguments: {} } })).json();
      expect(JSON.parse(call.result.content[0].text).serverFunctions).toEqual(["lib/count.ts#bump", "lib/count.ts#named", "lib/count.ts#reset"]);
      // fk check, run on the app's files from fk dev
      const checked = await (await rpc(base, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "check", arguments: {} } })).json();
      expect(JSON.parse(checked.result.content[0].text)).toMatchObject({ ok: true, errors: 0, warnings: 1, problems: [{ file: "routes/habit.tsx", line: 1, level: "warning" }] });
      // and with a GET, as every tool
      expect(await (await fetch(`${base}/__fk/dev/check`)).json()).toMatchObject({ ok: true, warnings: 1 });
      // a page of another site (a browser sends its Origin): no tool for it
      expect((await rpc(base, { jsonrpc: "2.0", id: 4, method: "tools/list" }, { origin: "https://evil.example" })).status).toBe(403);
      // the tools' requests are not the app's: no request line for them
      const logs = await (await fetch(`${base}/__fk/dev/logs`)).text();
      expect(logs).not.toContain("__fk/");
    });
  }, 60000);

  test("a page's answer: only to a question asked, from a page of the app", async () => {
    await devApp(async (base) => {
      expect((await fetch(`${base}/__fk/dev/state?id=nothing-asked`, { method: "POST", headers: { origin: base }, body: "{}" })).status).toBe(404);
      // no Origin: no page's, refused (#257)
      expect((await fetch(`${base}/__fk/dev/state?id=x`, { method: "POST", body: "{}" })).status).toBe(403);
      expect((await fetch(`${base}/__fk/dev/state?id=x`, { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" })).status).toBe(403);
    });
  }, 60000);

  test("the tools answer no page of another site (its Origin, or an <img>'s Sec-Fetch-Site), and this machine only, even with --host (#263)", async () => {
    // (an address of this machine on the network, if it has one)
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((a) => a !== undefined && a.family === "IPv4" && !a.internal)?.address;
    await devApp(async (base) => {
      expect((await fetch(`${base}/__fk/dev/routes`)).status).toBe(200);
      expect((await fetch(`${base}/__fk/dev/check`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
      expect((await fetch(`${base}/__fk/dev/check`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
      expect((await fetch(`${base}/__fk/mcp`, { method: "POST", headers: { "sec-fetch-site": "same-site" }, body: "{}" })).status).toBe(403);
      if (lan === undefined) return;
      const there = base.replace("localhost", lan);
      // the app: reachable; its tools: not
      expect((await fetch(`${there}/`)).status).toBe(200);
      for (const t of ["routes", "logs", "errors", "check"]) expect((await fetch(`${there}/__fk/dev/${t}`)).status).toBe(403);
      expect((await fetch(`${there}/__fk/mcp`, { method: "POST", body: "{}" })).status).toBe(403);
    }, ["--host"]);
  }, 60000);
});

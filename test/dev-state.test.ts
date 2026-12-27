// fk dev's assistant tools (src/dev/state.ts): the tools' answers, MCP over HTTP, the routes listed.
import { describe, expect, test } from "bun:test";
import { callTool, mcp, Ring, routesOf, TOOLS, type DevState } from "../src/dev/state";

const state = (over: Partial<DevState> = {}): DevState => {
  const errors = new Ring<any>(50);
  const logs = new Ring<string>(500);
  return { errors, logs, routes: () => ({ routes: [], serverFunctions: [] }), pages: async () => [], url: () => "http://localhost:3000/", check: async () => ({ ok: true, errors: 0, warnings: 0, problems: [] }), ...over };
};
const post = (body: unknown) => new Request("http://localhost:3000/__fk/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("fk dev's assistant tools", () => {
  test("a ring keeps the last ones, oldest first", () => {
    const r = new Ring<number>(3);
    for (let i = 1; i <= 5; i++) r.push(i);
    expect(r.list()).toEqual([3, 4, 5]);
    expect(r.list(2)).toEqual([4, 5]);
  });

  test("the routes from the server module fk writes: each one's path, kind, file and exports", () => {
    const source = 'import * as m0 from "/app/routes/index.tsx";\nimport * as m1 from "/app/routes/posts/[slug].tsx";\nimport * as m2 from "/app/routes/api/items.ts";\nimport * as m3 from "/app/routes/posts/layout.tsx";\n';
    const routes = routesOf(
      source,
      [
        { id: "0", kind: "page", dir: [], seg: "", mod: { default: () => null } },
        { id: "1", kind: "page", dir: ["posts"], seg: "[slug]", mod: { default: () => null, load: () => 1 } },
        { id: "2", kind: "endpoint", dir: ["api"], seg: "items", mod: { POST: () => 1, GET: () => 1 } },
        { id: "3", kind: "layout", dir: ["posts"], seg: "", mod: () => Promise.resolve({}) },
      ],
      (f) => f.replace("/app/", ""),
    );
    expect(routes).toEqual([
      { path: "/", kind: "page", file: "routes/index.tsx", exports: [] },
      { path: "/posts/[slug]", kind: "page", file: "routes/posts/[slug].tsx", exports: ["load"] },
      { path: "/api/items", kind: "endpoint", file: "routes/api/items.ts", exports: ["GET", "POST"] },
      { path: "/posts", kind: "layout", file: "routes/posts/layout.tsx", exports: [] },
    ]);
  });

  test("each tool's answer; none seen yet, none open: what to do", async () => {
    const s = state();
    expect(await callTool(s, "errors")).toEqual({ errors: [], note: "No error since fk dev started." });
    s.errors.push({ message: "a" } as never);
    s.errors.push({ message: "b" } as never);
    expect(await callTool(s, "errors", { last: 1 })).toEqual([{ message: "b" }]);
    // (under one: one, never every one)
    expect(await callTool(s, "errors", { last: 0.5 })).toEqual([{ message: "b" }]);
    for (let i = 0; i < 150; i++) s.logs.push(`line ${i}`);
    expect((await callTool(s, "logs")) as string).toStartWith("line 50\n");
    expect(await callTool(s, "logs", { last: 2 })).toBe("line 148\nline 149");
    expect(await callTool(s, "page")).toEqual({ pages: [], note: "No page of the app is open: open http://localhost:3000/ in a browser, then ask again." });
    expect(await callTool(state({ pages: async () => [{ url: "/" }] }), "page")).toEqual([{ url: "/" }]);
    expect(await callTool(s, "nothing")).toBeNull();
  });

  test("MCP: initialize in the client's version (or fk dev's latest), the tools listed, a tool called", async () => {
    const s = state({ pages: async () => [{ url: "/posts/a" }] });
    const init = await (await mcp(s, post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {} } }), "1.2.3")).json();
    expect(init).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "fk-dev", version: "1.2.3" } } });
    const newer = await (await mcp(s, post({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2099-01-01" } }), "1")).json();
    expect(newer.result.protocolVersion).toBe("2025-06-18");
    const list = await (await mcp(s, post({ jsonrpc: "2.0", id: 3, method: "tools/list" }), "1")).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(list.result.tools.every((t: { description: string; inputSchema: { type: string } }) => t.description.length > 40 && t.inputSchema.type === "object")).toBe(true);
    const call = await (await mcp(s, post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "page", arguments: {} } }), "1")).json();
    expect(JSON.parse(call.result.content[0].text)).toEqual([{ url: "/posts/a" }]);
    expect(await (await mcp(s, post({ jsonrpc: "2.0", id: 5, method: "ping" }), "1")).json()).toEqual({ jsonrpc: "2.0", id: 5, result: {} });
  });

  test("MCP: a notification answered 202, a batch answered in order, mistakes as JSON-RPC errors", async () => {
    const s = state();
    expect((await mcp(s, post({ jsonrpc: "2.0", method: "notifications/initialized" }), "1")).status).toBe(202);
    const batch = await (await mcp(s, post([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]), "1")).json();
    expect(batch.map((a: { id: number }) => a.id)).toEqual([1, 2]);
    const unknownTool = await (await mcp(s, post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "screenshot" } }), "1")).json();
    expect(unknownTool.error).toEqual({ code: -32602, message: 'fk dev: no tool "screenshot"; the tools are errors, logs, routes, page, check' });
    expect((await (await mcp(s, post({ jsonrpc: "2.0", id: 4, method: "resources/list" }), "1")).json()).error.code).toBe(-32601);
    expect((await (await mcp(s, post({ id: 5, method: "ping" }), "1")).json()).error.code).toBe(-32600);
    const bad = await mcp(s, post("{nope"), "1");
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe(-32700);
    expect((await mcp(s, new Request("http://localhost:3000/__fk/mcp"), "1")).status).toBe(405);
    expect((await mcp(s, new Request("http://localhost:3000/__fk/mcp", { method: "DELETE" }), "1")).status).toBe(204);
  });
});

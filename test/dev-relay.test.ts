// fk dev's relay (src/dev-relay.ts), in the browser: run from its source, as
// fk dev writes it into each page (so it uses nothing from outside itself),
// with the page's globals given: what it sends to fk dev's terminal (#137).
import { describe, expect, test } from "bun:test";
import { relay } from "../src/dev-relay";

class FakeNode {
  constructor(public nodeName: string) {}
}
class FakeElement extends FakeNode {
  constructor(
    public localName: string,
    public id = "",
  ) {
    super(localName.toUpperCase());
  }
}
class FakeErrorEvent {
  constructor(
    public error: unknown,
    public message = "",
    public filename = "",
    public lineno = 0,
    public colno = 0,
  ) {}
}

/** A page with the relay running: what it sent, the console it wrapped, its listeners, its clock. */
function page() {
  const sent: { level: string; args: string[]; stack?: string; page: string }[] = [];
  const shown: [string, unknown[]][] = [];
  const listeners = new Map<string, (e: any) => void>();
  const clock = { now: 1_000_000 };
  const fakeConsole: Record<string, (...a: unknown[]) => void> = {};
  for (const level of ["log", "info", "warn", "error", "debug"]) fakeConsole[level] = (...a: unknown[]) => shown.push([level, a]);
  const states: { url: string; body: any }[] = [];
  const fetch = (url: string, init: { method: string; body: string; keepalive: boolean }) => {
    expect(init.method).toBe("POST");
    if (url.startsWith("/__fk/dev/state")) states.push({ url, body: JSON.parse(init.body) });
    else {
      expect(url).toBe("/__fk/dev/log");
      expect(init.keepalive).toBe(true);
      sent.push(JSON.parse(init.body));
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  const globals = {
    location: { pathname: "/posts/a", search: "?tab=2", hash: "#c" },
    document: { title: "Post A", body: { innerText: "Post A\n\n\n\nhello" }, activeElement: new FakeElement("input", "q") },
    fetch,
    console: fakeConsole,
    addEventListener: (type: string, f: (e: any) => void) => listeners.set(type, f),
    // (the real Date, its clock the test's: a Date in the data is still one)
    Date: new Proxy(Date, { get: (t, k) => (k === "now" ? () => clock.now : Reflect.get(t, k)) }),
    Node: FakeNode,
    Element: FakeElement,
    ErrorEvent: FakeErrorEvent,
  };
  new Function(...Object.keys(globals), `(${relay.toString()})()`)(...Object.values(globals));
  return { sent, states, shown, listeners, clock, console: fakeConsole as unknown as Console };
}

describe("fk dev's relay", () => {
  test("each console level reaches fk dev, and the browser's console still shows it", () => {
    const p = page();
    for (const level of ["log", "info", "warn", "error", "debug"] as const) p.console[level](level + " text", 1);
    expect(p.sent.map((s) => [s.level, s.args, s.page])).toEqual(["log", "info", "warn", "error", "debug"].map((l) => [l, [l + " text", "1"], "/posts/a"]));
    expect(p.shown.map((s) => s[0])).toEqual(["log", "info", "warn", "error", "debug"]);
  });

  test("a warning and an error carry where they were logged; a log does not", () => {
    const p = page();
    p.console.log("a");
    p.console.warn("b");
    p.console.error("c");
    expect(p.sent[0]!.stack).toBeUndefined();
    expect(p.sent[1]!.stack).toContain("at ");
    expect(p.sent[2]!.stack).toContain("at ");
  });

  test("an Error given to console.error: its own stack, not console's", () => {
    const p = page();
    const e = new Error("db down");
    p.console.error("failed:", e);
    expect(p.sent[0]!.stack).toBe(e.stack);
    expect(p.sent[0]!.args[0]).toBe("failed:");
    expect(p.sent[0]!.args[1]).toContain("db down");
  });

  test("arguments as text: objects as JSON, a cycle, an element, a function, a bigint, undefined", () => {
    const p = page();
    const cycle: Record<string, unknown> = { a: 1 };
    cycle.self = cycle;
    p.console.log({ a: [1, "x"] }, cycle, new FakeElement("button", "save"), function save() {}, 10n, undefined, { el: new FakeElement("p"), n: 2n });
    expect(p.sent[0]!.args).toEqual(['{"a":[1,"x"]}', '{"a":1,"self":"[cycle]"}', "<button#save>", "[function save]", "10", "undefined", '{"el":"<p>","n":"2n"}']);
  });

  test("a long argument is cut", () => {
    const p = page();
    p.console.log("x".repeat(10_000));
    expect(p.sent[0]!.args[0]!.length).toBe(4000);
  });

  test("Bun's client saying it connected stays out of the terminal; its warnings do not", () => {
    const p = page();
    p.console.info("[Bun] Hot-module-reloading socket connected, waiting for changes...");
    p.console.warn("[Bun] something to fix");
    expect(p.sent.map((s) => s.level)).toEqual(["warn"]);
  });

  test("a loop that logs: 50 a second, then one line with how many were left out", () => {
    const p = page();
    for (let i = 0; i < 120; i++) p.console.log("tick", i);
    expect(p.sent).toHaveLength(50);
    // all still in the browser's console
    expect(p.shown).toHaveLength(120);
    p.clock.now += 1001;
    p.console.log("later");
    expect(p.sent[50]).toMatchObject({ level: "warn", args: ["70 more console messages in a second, not sent"] });
    expect(p.sent[51]!.args).toEqual(["later"]);
  });

  test("an uncaught error: its message and stack; a resource that failed to load (no ErrorEvent): nothing", () => {
    const p = page();
    const e = new Error("boom");
    p.listeners.get("error")!(new FakeErrorEvent(e, "Uncaught Error: boom"));
    p.listeners.get("error")!({ type: "error", target: {} });
    expect(p.sent).toEqual([{ level: "uncaught", args: ["boom"], stack: e.stack, page: "/posts/a" }]);
  });

  test("an uncaught value that is no Error (a cross-origin script's): its message, where the event says", () => {
    const p = page();
    p.listeners.get("error")!(new FakeErrorEvent(null, "Script error.", "http://x/a.js", 3, 9));
    expect(p.sent[0]).toMatchObject({ level: "uncaught", args: ["Script error."], stack: "    at http://x/a.js:3:9" });
  });

  test("a rejected promise nothing handled: an Error's message and stack, another value as text", () => {
    const p = page();
    const e = new Error("no network");
    p.listeners.get("unhandledrejection")!({ reason: e });
    p.listeners.get("unhandledrejection")!({ reason: { code: 7 } });
    expect(p.sent[0]).toMatchObject({ level: "rejection", args: ["no network"], stack: e.stack });
    expect(p.sent[1]).toMatchObject({ level: "rejection", args: ['{"code":7}'] });
    expect(p.sent[1]!.stack).toBeUndefined();
  });

  test("fk dev unreachable (fetch rejects or throws): the page goes on", () => {
    const globals = {
      location: { pathname: "/" },
      fetch: () => {
        throw new Error("offline");
      },
      console: { log() {}, info() {}, warn() {}, error() {}, debug() {} } as Record<string, (...a: unknown[]) => void>,
      addEventListener() {},
      Date,
      Node: FakeNode,
      Element: FakeElement,
      ErrorEvent: FakeErrorEvent,
    };
    new Function(...Object.keys(globals), `(${relay.toString()})()`)(...Object.values(globals));
    expect(() => globals.console.warn!("x")).not.toThrow();
  });

  test("fk dev asking what the page shows: its URL, title, routes and signals (fk's hooks), focus, text, sent as JSON can carry them", async () => {
    const p = page();
    const g = globalThis as unknown as Record<symbol, unknown>;
    const cycle: Record<string, unknown> = { n: 1 };
    cycle.self = cycle;
    g[Symbol.for("fk.devRoutes")] = () => [{ route: "/posts/[slug]", kind: "page", params: { slug: "a" }, data: { when: new Date(0), tags: new Set(["x"]), by: new Map([["k", 1]]), big: 2n, cycle, fn() {}, el: new FakeElement("p"), list: Array.from({ length: 60 }, (_, i) => i) } }];
    g[Symbol.for("fk.devSignals")] = () => [{ name: "count", at: "routes/a.tsx:3", count: 1, values: [undefined] }];
    try {
      p.listeners.get("fk:state")!({ detail: "q1" });
    } finally {
      delete g[Symbol.for("fk.devRoutes")];
      delete g[Symbol.for("fk.devSignals")];
    }
    expect(p.states).toHaveLength(1);
    expect(p.states[0]!.url).toBe("/__fk/dev/state?id=q1");
    const b = p.states[0]!.body;
    expect(b).toMatchObject({ url: "/posts/a?tab=2#c", title: "Post A", focused: "<input#q>", text: "Post A\n\nhello" });
    expect(b.signals).toEqual([{ name: "count", at: "routes/a.tsx:3", count: 1, values: ["undefined"] }]);
    const data = b.routes[0].data;
    expect(data).toMatchObject({ when: "1970-01-01T00:00:00.000Z", tags: ["x"], by: { k: 1 }, big: "2n", cycle: { n: 1, self: "[cycle]" }, fn: "[function fn]", el: "<p>" });
    expect(data.list).toHaveLength(51);
    expect(data.list[50]).toBe("… 10 more");
  });

  test("no fk hook (a page without routes/, or a hook that throws): said so, the rest sent", () => {
    const p = page();
    const g = globalThis as unknown as Record<symbol, unknown>;
    g[Symbol.for("fk.devSignals")] = () => {
      throw new Error("broken");
    };
    try {
      p.listeners.get("fk:state")!({ detail: "q2" });
    } finally {
      delete g[Symbol.for("fk.devSignals")];
    }
    expect(p.states[0]!.body).toMatchObject({ routes: "(not an app of routes/)", signals: "[threw: broken]", title: "Post A" });
  });
});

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
  const fetch = (url: string, init: { method: string; body: string; keepalive: boolean }) => {
    expect(url).toBe("/__fk/dev/log");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    sent.push(JSON.parse(init.body));
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  const globals = {
    location: { pathname: "/posts/a" },
    fetch,
    console: fakeConsole,
    addEventListener: (type: string, f: (e: any) => void) => listeners.set(type, f),
    Date: { now: () => clock.now },
    Node: FakeNode,
    Element: FakeElement,
    ErrorEvent: FakeErrorEvent,
  };
  new Function(...Object.keys(globals), `(${relay.toString()})()`)(...Object.values(globals));
  return { sent, shown, listeners, clock, console: fakeConsole as unknown as Console };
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
});

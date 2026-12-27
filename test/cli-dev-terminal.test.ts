// The fk CLI (bin/fk.ts), run as a real process: fk dev's terminal. What
// whoever reads it (a person, an AI assistant that sees only the terminal)
// learns of the app: each request, a server error as the overlay shows it,
// what the browser logs and throws, at the app's file and line (#137).
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLI, clientSrc, freePort, reachable } from "./cli-helpers";

const APP: Record<string, string> = {
  "routes/index.tsx": [
    'import { onMount } from "fk";',
    "",
    "export const load = () => ({ n: 1 });",
    "",
    "export default () => {",
    "  onMount(() => {",
    '    console.warn("TERMINAL_MARKER");',
    "  });",
    "  return <h1>Home</h1>;",
    "};",
    "",
  ].join("\n"),
  "routes/boom.tsx": 'export const load = () => {\n  throw new Error("the database is down");\n};\nexport default () => <h1>never</h1>;\n',
};

/** fk dev in a new app; what it writes to its terminal (stdout and stderr, colors taken out) as it comes. */
async function devTerminal(run: (base: string, terminal: () => string, top: string) => Promise<void>, files: Record<string, string> = {}) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-terminal-"));
  for (const [f, text] of Object.entries({ ...APP, ...files })) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
  let out = "";
  const read = async (s: ReadableStream<Uint8Array>) => {
    const text = new TextDecoder();
    for await (const chunk of s) out += text.decode(chunk);
  };
  void read(proc.stdout);
  void read(proc.stderr);
  const base = `http://localhost:${port}`;
  try {
    const deadline = Date.now() + 20000;
    while (!(await reachable(`${base}/`)) && Date.now() < deadline) await Bun.sleep(100);
    await run(base, () => out.replace(/\x1b\[[0-9;]*m/g, ""), top);
  } finally {
    proc.kill();
    await proc.exited;
    rmSync(top, { recursive: true, force: true });
  }
}

/** Waits until `f()` (up to 10 s), then says what never came. */
const until = async (f: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !f(); i++) await Bun.sleep(50);
  if (!f()) throw new Error(`fk dev's terminal: ${what} within 10 s`);
  // the rest of what it writes with it (an error's lines come one by one, through fk dev's own process)
  await Bun.sleep(150);
};

describe("fk dev's terminal", () => {
  test("a server error as the overlay shows it, once: the request, the message, the app's file and line, the code around it; then the request's line", async () => {
    await devTerminal(async (base, terminal) => {
      expect((await fetch(`${base}/boom`)).status).toBe(500);
      await until(() => terminal().includes("GET /boom 500"), "the request's line");
      const t = terminal();
      expect(t).toContain("✖ Server error · GET /boom");
      expect(t).toContain("routes/boom.tsx:2:");
      expect(t).toMatch(/> 2 │ {3}throw new Error\("the database is down"\);/);
      expect(t).toContain("at load (routes/boom.tsx:2:");
      // once: not again as Bun prints a thrown error, with fk's frames
      expect(t.split("the database is down").length - 1).toBe(2); // the message, the code's line
      expect(t).not.toMatch(/src[\\/]routes\.ts:\d+/);
      // its error printed before its line
      expect(t.indexOf("✖ Server error")).toBeLessThan(t.indexOf("GET /boom 500"));
    });
  }, 60000);

  test("each request on a line: a page, a navigation's data, a missing file", async () => {
    await devTerminal(async (base, terminal) => {
      await fetch(`${base}/`);
      await fetch(`${base}/nothing-here.png`);
      await until(() => terminal().includes("GET /nothing-here.png 404"), "the 404's line");
      expect(terminal()).toMatch(/· GET \/ 200 [\d.]+ ms/);
    });
  }, 60000);

  test("what the browser warns reaches the terminal, at the app's line (the dev bundle's mapped back): #137", async () => {
    await devTerminal(async (base, terminal) => {
      const page = await (await fetch(`${base}/`)).text();
      // the relay: a classic script, run as the page is read, before the app's modules (deferred: once it is read)
      expect(page).toMatch(/<script>\([^<]*\/__fk\/dev\/log/);
      expect(page).toContain('<script type="module"');
      // a stack as Chrome gives it, pointing into the bundle where the warning is
      const src = clientSrc(page);
      const bundle = (await (await fetch(base + src)).text()).split("\n");
      const line = bundle.findIndex((l) => l.includes("TERMINAL_MARKER"));
      expect(line).toBeGreaterThan(0);
      const column = bundle[line]!.indexOf("console.warn") + 1;
      const stack = `Error\n    at console.warn (${base}/:1:100)\n    at ${base}${src}:${line + 1}:${column}`;
      const sent = await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: JSON.stringify({ level: "warn", args: ["TERMINAL_MARKER"], stack, page: "/" }) });
      expect(sent.status).toBe(204);
      await until(() => terminal().includes("[browser] warn TERMINAL_MARKER"), "the warning");
      // the file's own line (7), not the line the transpiler printed it on (#138)
      expect(terminal()).toMatch(/\[browser\] warn TERMINAL_MARKER\n {2}at routes\/index\.tsx:7:5/);
    });
  }, 60000);

  test("an error thrown in the browser: as a server error's, with the app's code", async () => {
    await devTerminal(async (base, terminal) => {
      const page = await (await fetch(`${base}/`)).text();
      const src = clientSrc(page);
      const bundle = (await (await fetch(base + src)).text()).split("\n");
      const line = bundle.findIndex((l) => l.includes("TERMINAL_MARKER"));
      const stack = `Error: it broke\n    at ${base}${src}:${line + 1}:${bundle[line]!.indexOf("console") + 1}`;
      await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: JSON.stringify({ level: "uncaught", args: ["it broke"], stack, page: "/" }) });
      await until(() => terminal().includes("✖ Browser error · /"), "the error");
      expect(terminal()).toContain("routes/index.tsx:7:5");
      expect(terminal()).toMatch(/> 7 │ {5}console\.warn\("TERMINAL_MARKER"\);/);
    });
  }, 60000);

  test("a log from another site's page is refused", async () => {
    await devTerminal(async (base, terminal) => {
      const r = await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ level: "log", args: ["FOREIGN"], page: "/" }) });
      expect(r.status).toBe(403);
      await Bun.sleep(200);
      expect(terminal()).not.toContain("FOREIGN");
    });
  }, 60000);

  test("a navigation's data and a server function's call, each labeled", async () => {
    await devTerminal(
      async (base, terminal, top) => {
        const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
        const id = [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith("routes/index.tsx"))![1]!;
        expect((await fetch(`${base}/__fk/${id}.json`)).status).toBe(200);
        const call = await fetch(`${base}/__fk/fn/${encodeURIComponent("lib/count.ts#bump")}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-fk-call": "1", "x-fk-page": "/" },
          body: JSON.stringify([1]),
        });
        expect(call.status).toBe(200);
        await until(() => terminal().includes("fn lib/count.ts#bump 200"), "the call's line");
        expect(terminal()).toMatch(/· GET \/ \(data\) 200 [\d.]+ ms/);
      },
      {
        "lib/count.ts": 'import { server } from "fk/routes";\nexport const bump = server(async (n: number) => n + 1);\n',
        "routes/count.tsx": 'import { bump } from "../lib/count";\nexport default () => <button onClick={() => bump(1)}>+</button>;\n',
      },
    );
  }, 60000);

  test("a WebSocket: its handshake on a line, as the browser gets it (101)", async () => {
    await devTerminal(
      async (base, terminal) => {
        const ws = new WebSocket(`${base.replace("http", "ws")}/live/socket`);
        const got = await new Promise<string>((ok, no) => {
          ws.onmessage = (m) => ok(String(m.data));
          ws.onerror = () => no(new Error("the socket did not open"));
        });
        expect(got).toBe("hi");
        ws.close();
        await until(() => terminal().includes("WS /live/socket 101"), "the handshake's line");
        expect(terminal()).not.toContain("GET /live/socket");
      },
      { "routes/live/socket.ts": 'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/live/socket"> = { open(ws) { ws.send("hi"); } };\n' },
    );
  }, 60000);

  test("an after() callback that fails, once the response is sent: in the terminal then, with its request", async () => {
    await devTerminal(
      async (base, terminal) => {
        expect((await fetch(`${base}/later`)).status).toBe(200);
        await until(() => terminal().includes("✖ Server error"), "the after() error");
        expect(terminal()).toContain("GET /later, after its response");
        expect(terminal()).toContain("the audit log is full");
        expect(terminal()).toContain("routes/later.tsx:3:");
      },
      {
        "routes/later.tsx":
          'import { after } from "fk/routes";\nexport const load = () => {\n  after(() => { throw new Error("the audit log is full"); });\n  return {};\n};\nexport default () => <h1>later</h1>;\n',
      },
    );
  }, 60000);

  test("a promise nothing waits for, that fails: in the terminal as an error, the server kept (#489)", async () => {
    await devTerminal(
      async (base, terminal) => {
        expect((await fetch(`${base}/audit`)).status).toBe(200);
        await until(() => terminal().includes("✖ Server error"), "the promise's error");
        expect(terminal()).toContain("a promise nothing waited for (await it, or give it to after())");
        expect(terminal()).toContain("audit log is down");
        expect(terminal()).toContain("routes/audit.tsx:1:");
        expect((await fetch(`${base}/audit`)).status).toBe(200);
      },
      {
        "routes/audit.tsx": 'const audit = async () => { await Bun.sleep(5); throw new Error("audit log is down"); };\nexport const load = () => { audit(); return 1; };\nexport default () => <h1>audit</h1>;\n',
      },
    );
  }, 60000);

  test("a module's signal or store written for a request, which every reader's page has: said once a place, with its line (#492)", async () => {
    await devTerminal(
      async (base, terminal) => {
        for (let i = 0; i < 3; i++) expect((await fetch(`${base}/who?user=ada`)).status).toBe(200);
        await fetch(`${base}/visit`, { method: "POST", headers: { origin: base } });
        await until(() => terminal().includes("routes/visit.ts:2"), "the endpoint's");
        const said = terminal().split("\n").filter((l) => l.includes("is written while a request is answered"));
        expect(said.map((l) => /fk (\S+):/.exec(l)![1])).toEqual(["routes/who.tsx:7", "routes/who.tsx:8", "routes/who.tsx:9", "routes/visit.ts:2"]);
        expect(terminal()).toContain('user.value = url.searchParams.get("user");');
      },
      {
        "lib/user.ts": 'import { signal, store } from "fk";\nexport const user = signal<string | null>(null);\nexport const cart = store({ of: { name: "" }, rows: [] as string[] });\nuser.value = "nobody";\n',
        // the component's own signal and store, and what fk writes: nothing to say
        "routes/who.tsx":
          'import { signal, store } from "fk";\nimport type { LoadArgs } from "fk/routes";\nimport { cart, user } from "../lib/user";\nexport const load = ({ url }: LoadArgs<"/who">) => {\n  const own = signal(0);\n  own.value++;\n  user.value = url.searchParams.get("user");\n  cart.of.name = "ada" + Math.random();\n  cart.rows.push("a");\n  return {};\n};\n' +
          "export default () => {\n  const n = signal(1);\n  const s = store({ a: 1 });\n  n.value = 2;\n  s.a = 2;\n  return <h1>{user.value} {n} {s.a}</h1>;\n};\n",
        "routes/visit.ts": 'import { user } from "../lib/user";\nexport const POST = () => { user.value = "bob"; return { ok: true }; };\n',
      },
    );
  }, 60000);

  test("the server's code that fails to load, as it starts and after a save: as the overlay shows it", async () => {
    await devTerminal(
      async (base, terminal, top) => {
        await until(() => terminal().includes("✖ The server's code failed to load"), "the error as it starts");
        expect(terminal()).toContain("· starting");
        expect(terminal()).toContain("the config is missing");
        expect(terminal()).toContain("routes/bad.tsx:1:");
        // fixed, then broken again by a save
        writeFileSync(join(top, "routes/bad.tsx"), "export default () => <h1>fine</h1>;\n");
        await until(() => terminal().includes("GET / 200") || terminal().split("✖").length > 1, "a start");
        const before = terminal().length;
        await Bun.sleep(500);
        writeFileSync(join(top, "routes/index.tsx"), 'throw new Error("broken by a save");\nexport default () => <h1>x</h1>;\n');
        await until(() => terminal().slice(before).includes("broken by a save"), "the error after a save");
        const t = terminal().slice(before);
        expect(t).toContain("✖ The server's code failed to load · a save");
        expect(t).toContain("routes/index.tsx:1:");
      },
      { "routes/bad.tsx": 'throw new Error("the config is missing");\nexport default () => <h1>bad</h1>;\n' },
    );
  }, 60000);

  test("a log that is not one: too large (413) or not JSON (400), nothing written; none without the page's Origin, no file but the app's read (#257)", async () => {
    await devTerminal(async (base, terminal, top) => {
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: "x".repeat(70 * 1024) })).status).toBe(413);
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: "{not json" })).status).toBe(400);
      // its level goes to the terminal as it is: one of fk's, never an escape sequence (#491); its arguments, text
      const log = (body: object) => fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: JSON.stringify({ level: "log", args: ["a"], page: "/", ...body }) }).then((r) => r.status);
      expect(await Promise.all([log({ level: "\x1b]52;c;QUJD\x07" }), log({ args: [{}] }), log({ args: "a" }), log({ page: 1 }), log({ stack: {} }), log({})])).toEqual([400, 400, 400, 400, 400, 204]);
      // no Origin: no page's (a process of this machine, or of the network with --host), refused (#257)
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", body: "{}" })).status).toBe(403);
      // a stack naming a file that is not the app's: none of it read into the error (#257)
      const passwd = JSON.stringify({ level: "uncaught", args: ["y"], page: "/", stack: `Error: y\n    at f (${`${top}-secret.txt`}:1:1)` });
      writeFileSync(`${top}-secret.txt`, "SECRET_LINE\n");
      try {
        expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", headers: { origin: base }, body: passwd })).status).toBe(204);
        expect(await (await fetch(`${base}/__fk/dev/errors`)).text()).not.toContain("SECRET_LINE");
      } finally {
        rmSync(`${top}-secret.txt`, { force: true });
      }
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", body: JSON.stringify({ level: "log", args: ["SAME_ORIGIN"], page: "/" }), headers: { origin: base } })).status).toBe(204);
      await until(() => terminal().includes("[browser] SAME_ORIGIN"), "the log from the app's own page");
      expect(terminal()).not.toContain("[browser] x");
    });
  }, 60000);
});

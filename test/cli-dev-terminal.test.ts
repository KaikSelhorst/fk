// The fk CLI (bin/fk.ts), run as a real process: fk dev's terminal. What
// whoever reads it (a person, an AI assistant that sees only the terminal)
// learns of the app: what the browser logs and throws, at the app's file
// and line (#137).
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
};

describe("fk dev's terminal", () => {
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
      const sent = await fetch(`${base}/__fk/dev/log`, { method: "POST", body: JSON.stringify({ level: "warn", args: ["TERMINAL_MARKER"], stack, page: "/" }) });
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
      await fetch(`${base}/__fk/dev/log`, { method: "POST", body: JSON.stringify({ level: "uncaught", args: ["it broke"], stack, page: "/" }) });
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

  test("a log that is not one: too large (413) or not JSON (400), nothing written", async () => {
    await devTerminal(async (base, terminal) => {
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", body: "x".repeat(70 * 1024) })).status).toBe(413);
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", body: "{not json" })).status).toBe(400);
      expect((await fetch(`${base}/__fk/dev/log`, { method: "POST", body: JSON.stringify({ level: "log", args: ["SAME_ORIGIN"], page: "/" }), headers: { origin: base } })).status).toBe(204);
      await until(() => terminal().includes("[browser] SAME_ORIGIN"), "the log from the app's own page");
      expect(terminal()).not.toContain("[browser] x");
    });
  }, 60000);
});

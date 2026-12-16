// The fk CLI (bin/fk.ts), run as a real process: fk check on an app of routes/, a server entry and an
// index.html; its text and its JSON, its exit code. Its parts: check.test.ts; the tool fk dev gives an
// assistant: cli-dev-assistant.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLI } from "./cli-helpers";

function app(files: Record<string, string>) {
  // (inside the repo, so fk resolves)
  const top = mkdtempSync(join(import.meta.dir, ".fk-check-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  return top;
}
const check = (cwd: string, ...args: string[]) => {
  // (FK_COMPILE=0, for this suite's own files, is not the app's: fk check compiles it as fk build does)
  const p = Bun.spawnSync([process.execPath, CLI, "check", ...args], { cwd, env: { ...process.env, FK_COMPILE: undefined }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};

describe("fk check", () => {
  test("an app of routes/: the habits and the build's errors and warnings, each at its file and line; exit 1", () => {
    const top = app({
      "routes/index.tsx": 'import { useState } from "react";\nexport default () => <p>{String(useState)}</p>;\n',
      "routes/b.tsx": 'export default () => <label htmlFor="x">b</label>;\n',
      "routes/c.tsx": 'import { server } from "fk/routes";\nexport default () => { const f = server(async () => 1); return <p>{String(f)}</p>; };\n',
      "routes/d.tsx": 'import { nothing } from "./missing";\nexport default () => <p>{nothing}</p>;\n',
      "routes/e.tsx": 'import { signal } from "fk";\nconst on = signal(false);\nconst Card = ({ title }: { title: string }) => {\n  const upper = title.toUpperCase();\n  return <h2>{upper}</h2>;\n};\nexport default () => <Card title={on.value ? "a" : "b"} />;\n',
      "lib/server.ts": '"use server";\nexport const save = async () => 1;\n',
    });
    try {
      const r = check(top);
      expect(r.code).toBe(1);
      const lines = r.out.split("\n");
      expect(lines.filter((l) => /^\S/.test(l))).toEqual([
        'lib/server.ts:1:1  error  "use server" does nothing in fk: this code runs in the browser too',
        'routes/b.tsx:1  error  <label htmlFor>: use for instead of htmlFor',
        expect.stringMatching(/^routes\/c\.tsx:2  error  server\(\) is called here, not as `const name = server\(…\)`/),
        'routes/d.tsx:1  error  Could not resolve: "./missing"',
        expect.stringMatching(/^routes\/e\.tsx:4  warning  Card reads the prop `title` once/),
        'routes/index.tsx:1:26  error  an import from "react": React is not part of an fk app (useState)',
        "fk check: 5 errors, 1 warning",
      ]);
      expect(r.out).toContain("  fix: useState: const count = signal(0)");
      expect(r.out).toContain("  see https://fk.selhorst.dev/docs/ai/mistakes#state");
      // as JSON: the same list
      const j = check(top, "--json");
      expect(j.code).toBe(1);
      const json = JSON.parse(j.out);
      expect(json).toMatchObject({ ok: false, errors: 5, warnings: 1 });
      expect(json.problems[0]).toEqual({ file: "lib/server.ts", line: 1, column: 1, level: "error", message: '"use server" does nothing in fk: this code runs in the browser too', fix: expect.stringContaining("server()"), docs: "https://fk.selhorst.dev/docs/server-functions" });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("a route fk cannot read: one of its problems, not fk stopping; a clean app: exit 0, said so", () => {
    const top = app({ "routes/index.tsx": "export default () => <h1>Home</h1>;\n", "routes/blog/[slug.tsx": "export default () => <p>x</p>;\n" });
    try {
      const bad = check(top, "--json");
      expect(bad.code).toBe(1);
      expect(JSON.parse(bad.out).problems).toEqual([expect.objectContaining({ file: "routes/blog/[slug.tsx", level: "error", message: expect.stringContaining('"[slug"') })]);
      rmSync(join(top, "routes/blog"), { recursive: true });
      const ok = check(top);
      expect(ok.code).toBe(0);
      expect(ok.out).toMatch(/^fk check: no problem found \(\d+ms\)\n$/);
      expect(JSON.parse(check(top, "--json").out)).toEqual({ ok: true, errors: 0, warnings: 0, problems: [] });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("a server entry and an index.html: built as fk build builds them; a folder given; nothing to check: said what fk looks for", () => {
    const top = app({
      "own/server.tsx": 'import { renderToResponse } from "fk/server";\nimport { App } from "./App";\nexport default (request: Request) => renderToResponse(() => <App />, { request });\n',
      "own/App.tsx": 'export const App = () => <p className="x">own</p>;\n',
      "own/client.tsx": 'import { hydrate } from "fk";\nimport { App } from "./App";\nhydrate(() => <App />);\n',
      "page/index.html": '<!doctype html><div id="app"></div><script type="module" src="./main.tsx"></script>\n',
      "page/main.tsx": 'import { render } from "fk";\nimport { Show } from "fk";\nrender(() => <p>page</p>, document.getElementById("app")!);\n',
      "empty/readme.md": "nothing\n",
    });
    try {
      const own = check(top, "own/server.tsx", "--json");
      expect(JSON.parse(own.out).problems).toEqual([expect.objectContaining({ file: "App.tsx", line: 1, message: "<p className>: use class instead of className" })]);
      const page = check(join(top, "page"), "--json");
      expect(page.code).toBe(1);
      expect(JSON.parse(page.out).problems).toEqual([expect.objectContaining({ file: "main.tsx", line: 2, message: 'fk has no Show (imported from "fk")' })]);
      const none = check(join(top, "empty"));
      expect(none.code).toBe(1);
      expect(none.err).toContain("nothing to check in");
      // --json belongs to check
      expect(Bun.spawnSync([process.execPath, CLI, "build", "--json"], { cwd: top, env: { ...process.env, FK_COMPILE: undefined }, stderr: "pipe" }).stderr.toString()).toContain("--json is for fk check");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);
});

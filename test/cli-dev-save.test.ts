// The fk CLI (bin/fk.ts) and plugin, run as real processes: fk dev: a save, with a server.
import { describe, expect, test } from "bun:test";
import { fk } from "../src/build/plugin";
import { dev, devApp } from "./cli-helpers";

describe("fk dev: a save, with a server", () => {
  // a package that counts its evaluations, fk's identity, a module from
  // outside the app's folder (a monorepo's), one of the app's
  const ROUTES_APP: Record<string, string> = {
    "app/node_modules/counter-pkg/package.json": '{ "name": "counter-pkg", "type": "module", "main": "index.js" }\n',
    "app/node_modules/counter-pkg/index.js": "globalThis.pkgEvals = (globalThis.pkgEvals ?? 0) + 1;\nexport const evals = () => globalThis.pkgEvals;\n",
    "app/routes/index.tsx": [
      'import { signal } from "fk";',
      'import { evals } from "counter-pkg";',
      'import { word } from "../../shared/word";',
      'import { count } from "../count";',
      "const g = globalThis as { fkSignal?: unknown };",
      "g.fkSignal ??= signal;",
      "export const load = () => count;",
      "export default (p: { data: number }) => <h1>{word} {p.data} pkg:{evals()} fk:{String(g.fkSignal === signal)}</h1>;",
      "",
    ].join("\n"),
    "app/routes/plain.tsx": "export default () => <h1>static</h1>;\n",
    "app/count.ts": "export const count = 1;\n",
    "app/public/style.css": "h1 { color: red }\n",
    "app/public/note.txt": "a\n",
    "shared/word.ts": 'export const word = "one";\n',
  };
  const page = (word: string, count: number) => `${word} ${count} pkg:1 fk:true`;

  test("only the app's modules load again (a package and fk stay, evaluated once); one out of its folder too; the pages told", async () => {
    const app = await devApp(ROUTES_APP, "app");
    try {
      expect(await app.h1()).toBe(page("one", 1));
      let from = app.messages.length;
      app.write("app/count.ts", "export const count = 2;\n");
      expect(await app.until(page("one", 2))).toBe(page("one", 2));
      // the open pages load their routes' data again
      expect(await app.told("server", from)).toBe(true);
      from = app.messages.length;
      app.write("shared/word.ts", 'export const word = "two";\n');
      expect(await app.until(page("two", 2))).toBe(page("two", 2));
      expect(await app.told("server", from)).toBe(true);
      expect(app.statuses.every((s) => s === 200)).toBe(true);
    } finally {
      await app.stop();
    }
  }, 30000);

  test("saves in a row: one load again for those during it, the last one served, never an error between them", async () => {
    const app = await devApp(ROUTES_APP, "app");
    try {
      const from = app.messages.length;
      // a module slow to load (150 ms), saved every 20 ms: the four after the
      // first land while it loads
      const began = performance.now();
      for (let v = 10; v <= 14; v++) {
        app.write("app/count.ts", `await Bun.sleep(150);\nexport const count = ${v};\n`);
        await Bun.sleep(20);
      }
      const took = performance.now() - began;
      expect(await app.until(page("one", 14))).toBe(page("one", 14));
      for (let i = 0; i < 5; i++) expect(await app.h1()).toBe(page("one", 14));
      expect(app.statuses.every((s) => s === 200)).toBe(true);
      // five saves: the first, then one for the four made while it loaded (one each: five, each 150 ms)
      // (a busy machine writes them further apart: one more for each 150 ms they took)
      await Bun.sleep(400);
      const reloads = app.messages.slice(from).filter((m) => m === "server").length;
      expect(reloads).toBeGreaterThanOrEqual(1);
      expect(reloads).toBeLessThanOrEqual(2 + Math.floor(took / 150));
    } finally {
      await app.stop();
    }
  }, 30000);

  test("a module with an error keeps the last good code serving; fixed, the new one, a new file broken from its first load too", async () => {
    const app = await devApp(ROUTES_APP, "app");
    try {
      app.write("app/count.ts", "export const count = ;\n");
      await Bun.sleep(400);
      expect(await app.h1()).toBe(page("one", 1));
      app.write("app/count.ts", "export const count = 3;\n");
      expect(await app.until(page("one", 3))).toBe(page("one", 3));
      // a file never loaded, broken when first imported
      app.write("app/extra.ts", "export const extra = ;\n");
      app.write("app/count.ts", 'import { extra } from "./extra";\nexport const count = extra;\n');
      await Bun.sleep(400);
      expect(await app.h1()).toBe(page("one", 3));
      app.write("app/extra.ts", "export const extra = 7;\n");
      expect(await app.until(page("one", 7))).toBe(page("one", 7));
    } finally {
      await app.stop();
    }
  }, 30000);

  test("an error saved twice, then corrected while fk dev tries it in a new process: loaded here, no connection refused", async () => {
    const app = await devApp(ROUTES_APP, "app");
    try {
      // (the new process reads the code some 10 to 40 ms after the second save)
      for (const [i, gap] of [5, 15, 25, 35].entries()) {
        for (const wait of [300, gap]) {
          app.write("app/count.ts", "export const count = ;\n");
          await Bun.sleep(wait);
        }
        app.write("app/count.ts", `export const count = ${i + 3};\n`);
        // (h1 throws on a connection refused)
        expect(await app.until(page("one", i + 3))).toBe(page("one", i + 3));
        for (let n = 0; n < 15; n++) {
          await app.h1();
          await Bun.sleep(20);
        }
      }
      expect(app.statuses.every((s) => s === 200)).toBe(true);
    } finally {
      await app.stop();
    }
  }, 30000);

  test("a load added to a page works at once (the routes written again); public/ and files that are not code", async () => {
    const app = await devApp(ROUTES_APP, "app");
    try {
      expect(await app.h1("/plain")).toBe("static");
      app.write("app/routes/plain.tsx", 'export const load = () => "loaded";\nexport default (p: { data: string }) => <h1>{p.data}</h1>;\n');
      expect(await app.until("loaded", "/plain")).toBe("loaded");
      // public/: a stylesheet in place, anything else reloads the page
      let from = app.messages.length;
      app.write("app/public/style.css", "h1 { color: blue }\n");
      expect(await app.told("css", from)).toBe(true);
      from = app.messages.length;
      app.write("app/public/note.txt", "b\n");
      expect(await app.told("reload", from)).toBe(true);
      // a build fk wrote in the app (fk build --outdir build), there before: its server.js and client/, as fk tells one by
      app.write("app/build/server.js", "export {};\n");
      app.write("app/build/client/x.js", "export {};\n");
      // not code: nothing loads again
      await Bun.sleep(300);
      from = app.messages.length;
      app.write("app/notes.md", "# notes\n");
      app.write("app/logo.svg", "<svg></svg>\n");
      // the build written again: its code is not the app's (#252)
      app.write("app/build/server.js", "export { a };\n");
      app.write("app/build/client/x.js", "export { b };\n");
      await Bun.sleep(100);
      app.write("app/build/client/y.js", "export {};\n");
      app.write("app/.cache/z.js", "export {};\n");
      await Bun.sleep(400);
      expect(app.messages.slice(from)).toEqual([]);
      expect(await app.h1()).toBe(page("one", 1));
    } finally {
      await app.stop();
    }
  }, 30000);

  test("fk dev server.tsx: a save loads the app's modules again, the pages told", async () => {
    const app = await devApp(
      {
        "app/server.tsx": 'import { renderToResponse } from "fk/server";\nimport { App } from "./App";\nexport default (request: Request) => renderToResponse(() => <App />, { request });\n',
        "app/client.tsx": 'import { hydrate } from "fk";\nimport { App } from "./App";\nhydrate(() => <App />);\n',
        "app/App.tsx": 'import { msg } from "./msg";\nexport const App = () => <h1>{msg}</h1>;\n',
        "app/msg.ts": 'export const msg = "hello";\n',
      },
      "app",
      ["server.tsx"],
    );
    try {
      expect(await app.h1()).toBe("hello");
      const from = app.messages.length;
      app.write("app/msg.ts", 'export const msg = "bye";\n');
      expect(await app.until("bye")).toBe("bye");
      expect(await app.told("server", from)).toBe(true);
    } finally {
      await app.stop();
    }
  }, 30000);
});

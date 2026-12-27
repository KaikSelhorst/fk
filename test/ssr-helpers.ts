// Server rendering for the tests: a fixture built as an app's server is
// (Bun.build with the fk plugin's ssr option, which also loads the server's
// DOM layer), together with fk/server so both share one runtime.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../src/build/plugin";

const built = new Map<string, Promise<{ app: any; server: typeof import("../src/server") }>>();

/** The server build of `test/ssr/<name>.tsx`: its exports, and fk/server. */
export function serverBuild(name: string) {
  let b = built.get(name);
  if (b === undefined) {
    b = (async () => {
      const out = mkdtempSync(join(tmpdir(), "fk-ssr-"));
      const r = await Bun.build({
        entrypoints: [join(import.meta.dir, "ssr", `${name}.tsx`), join(import.meta.dir, "../src/server.ts")],
        outdir: out,
        target: "bun",
        splitting: true,
        naming: "[name].[ext]",
        // development's warnings (Bun.build writes "production" by default since Bun 1.5)
        define: { "process.env.NODE_ENV": '"development"' },
        plugins: [fk({ ssr: true })],
      });
      if (!r.success) throw new AggregateError(r.logs, `server build of ${name} failed`);
      return { app: await import(join(out, `${name}.js`)), server: await import(join(out, "server.js")) };
    })();
    built.set(name, b);
  }
  return b;
}

/** The markup the server renders for `code(app)` (code gets the fixture's server exports). */
export async function serverRender(name: string, code: (app: any) => any): Promise<string> {
  const { app, server } = await serverBuild(name);
  return server.renderToString(() => code(app));
}

/** The page `code(app)` streams (renderToStream), read piece by piece: `next()` resolves with what came since the last call. */
export async function serverStream(name: string, code: (app: any) => any, setup?: (app: any) => void) {
  const { app, server } = await serverBuild(name);
  setup?.(app);
  const reader = server.renderToStream(() => code(app), { prefix: "<!--start-->", suffix: "<!--end-->" }).getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let done = false;
  (async () => {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      buffer += decoder.decode(r.value);
    }
    done = true;
  })();
  const settle = () => new Promise((r) => setTimeout(r, 10));
  return {
    app,
    /** what came since the last call, once the stream has settled */
    async next() {
      await settle();
      const s = buffer;
      buffer = "";
      return s;
    },
    get done() {
      return done;
    },
  };
}

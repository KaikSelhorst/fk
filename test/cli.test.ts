// The fk CLI (bin/fk.ts) and plugin, run as real processes.
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { brotliDecompressSync, constants as zlibConstants, gunzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fk } from "../src/plugin";

const CLI = resolve(import.meta.dir, "../bin/fk.ts");
/** An app of one page (index.html), for fk dev and fk build without routes/. */
const EXAMPLE = resolve(import.meta.dir, "page-app");

const freePort = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  s.stop(true);
  return port;
};

/** A non-loopback IPv4 address of this machine, if it has one. */
const lanAddress = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a && a.family === "IPv4" && !a.internal)?.address;

const reachable = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(2000) }).then(
    (r) => r.ok,
    () => false,
  );

const devTemps = () => readdirSync(tmpdir()).filter((d) => d.startsWith("fk-dev-")).sort();

/** Starts `fk dev` in the example app and waits until it serves (the entry is explicit: these tests are about serving, not parsing). */
async function dev(...args: string[]) {
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", "index.html", ...args, "--port", String(port)], {
    cwd: EXAMPLE,
    stdout: "pipe",
    stderr: "pipe",
  });
  const deadline = Date.now() + 15000;
  while (!(await reachable(`http://localhost:${port}/`))) {
    if (Date.now() > deadline) throw new Error("fk dev did not start");
    await Bun.sleep(100);
  }
  return { proc, port };
}

describe("cli", () => {
  test("flags may come before the entry, or with no entry at all", async () => {
    const out = mkdtempSync(join(tmpdir(), "fk-cli-"));
    try {
      const r = Bun.spawnSync([process.execPath, CLI, "build", "--outdir", out], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(0);
      expect(existsSync(join(out, "index.html"))).toBe(true);
      // no source map beside a page's scripts, nor the comment asking for one
      const files = readdirSync(out);
      expect(files.filter((f) => f.endsWith(".map"))).toEqual([]);
      for (const f of files.filter((f) => f.endsWith(".js"))) expect(readFileSync(join(out, f), "utf8")).not.toContain("sourceMappingURL");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 30000);

  test("a missing value or an unknown option is an error with the usage", () => {
    for (const args of [["build", "--outdir"], ["build", "--outdir", "--port"], ["dev", "--nope"], ["build", "a.html", "b.html"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain("usage:");
    }
  });

  test("a command fk does not have is an error naming it; none, or help, is the usage (#30)", () => {
    for (const args of [["biuld"], ["serve", "--port", "3000"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain(`fk expected a command, dev, build or messages, and found ${args[0]}`);
    }
    for (const args of [[], ["help"], ["--help"], ["-h"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(0);
      expect(r.stdout.toString()).toContain("usage:");
    }
  });

  test("with nothing to run, fk says what it looks for (not a module error)", () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-cli-"));
    try {
      mkdirSync(join(dir, "src", "pages"), { recursive: true });
      for (const command of ["dev", "build"]) {
        const r = Bun.spawnSync([process.execPath, CLI, command], { cwd: dir });
        expect(r.exitCode).toBe(1);
        const err = r.stderr.toString();
        expect(err).toContain("looks for a routes/ folder or an index.html");
        expect(err).toContain("src/pages/ found");
        expect(err).not.toContain("Cannot find module");
      }
      const r = Bun.spawnSync([process.execPath, CLI, "dev", "app.html"], { cwd: dir });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain("app.html: fk expected a folder holding routes/, an index.html or a server's .tsx, and found nothing there");
      // not the command written wrong: no usage after it
      expect(r.stderr.toString()).not.toContain("usage:");
      // a folder given without routes/ in it
      const s = Bun.spawnSync([process.execPath, CLI, "dev", "./src/"], { cwd: dir });
      expect(s.exitCode).toBe(1);
      expect(s.stderr.toString()).toContain("has no routes/ folder");
      expect(s.stderr.toString()).toContain("src/pages/ found: fk's pages go in src/routes/");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fk dev serves this machine only; --host serves the network", async () => {
    const lan = lanAddress();
    const local = await dev();
    try {
      if (lan) expect(await reachable(`http://${lan}:${local.port}/`)).toBe(false);
    } finally {
      local.proc.kill("SIGINT");
      await local.proc.exited;
    }
    if (!lan) return; // no network address to check --host against
    const host = await dev("--host");
    try {
      expect(await reachable(`http://${lan}:${host.port}/`)).toBe(true);
    } finally {
      host.proc.kill("SIGINT");
      await host.proc.exited;
    }
  }, 40000);

  test("SIGTERM stops the server (no orphan on the port) and removes its temporary config", async () => {
    const before = devTemps();
    const { proc, port } = await dev();
    expect(devTemps().length).toBe(before.length + 1);
    proc.kill("SIGTERM");
    await proc.exited;
    expect(await reachable(`http://localhost:${port}/`)).toBe(false);
    expect(devTemps()).toEqual(before);
  }, 30000);

  test("the plugin skips node_modules with either path separator", async () => {
    // a backslash is a plain character in a Linux file name: this path reads
    // as a Windows one to the plugin's check
    const dir = mkdtempSync(join(tmpdir(), "fk-plugin-"));
    try {
      const nested = join(dir, "app\\node_modules\\lib");
      mkdirSync(nested, { recursive: true });
      const file = join(nested, "view.tsx");
      const source = "export const v = <p class=\"a\">x</p>;\n";
      writeFileSync(file, source);
      let onLoad: ((args: { path: string }) => Promise<{ contents: string }>) | undefined;
      fk().setup({ onLoad: (o: { filter: RegExp }, fn: typeof onLoad) => String(o.filter).includes("sx") && (onLoad = fn) } as any);
      expect((await onLoad!({ path: file })).contents).toBe(source);
      // the same file outside node_modules is compiled (unless FK_COMPILE=0
      // turns the compiler off everywhere: then its JSX goes to fk's runtime)
      const plain = join(dir, "view.tsx");
      writeFileSync(plain, source);
      const compiled = (await onLoad!({ path: plain })).contents;
      if (process.env.FK_COMPILE === "0") expect(compiled).toBe(`/** @jsxImportSource fk */ ${source}`);
      else expect(compiled).not.toContain('<p class="a">');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a CSS module run as it is (fk dev's server, tests) has the names a bundle gives it", async () => {
    // in the repo: the names come from the file's path, as in an app
    const dir = mkdtempSync(join(import.meta.dir, ".fk-css-"));
    try {
      writeFileSync(join(dir, "base.module.css"), ".base { margin: 0 }\n");
      writeFileSync(join(dir, "card.module.css"), '.card { padding: 1rem }\n.title { composes: base from "./base.module.css"; color: red }\n');
      writeFileSync(join(dir, "entry.ts"), 'export { default } from "./card.module.css";\n');
      // Bun.plugin(fk()) (test/preload.ts): Bun alone gives {}
      const ran = (await import(join(dir, "card.module.css"))).default;
      // the module as a bundle has it (its JavaScript run, not read)
      const built = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "bun", outdir: join(dir, "out") });
      expect(built.success).toBe(true);
      const bundled = (await import(join(dir, "out", "entry.js"))).default;
      expect(ran.card).toMatch(/^card_[\w-]+$/);
      expect(ran.title).toMatch(/^base_[\w-]+ title_[\w-]+$/);
      expect(ran).toEqual(bundled);
      // one naming a file of public/ (url(/img/bg.svg)): its names all the same (#68)
      writeFileSync(join(dir, "hero.module.css"), ".hero { background: url(/img/bg.svg) }\n.sub { background: url('/img/a b.svg') }\n");
      const hero = (await import(join(dir, "hero.module.css"))).default;
      expect(Object.keys(hero)).toEqual(["hero", "sub"]);
      expect(hero.hero).toMatch(/^hero_[\w-]+$/);
      // the names a bundle gives it (the browser's, its URL left to the page)
      writeFileSync(join(dir, "hero.ts"), 'export { default } from "./hero.module.css";\n');
      const heroBuilt = await Bun.build({ entrypoints: [join(dir, "hero.ts")], target: "bun", outdir: join(dir, "out2"), plugins: [{ name: "public", setup: (b) => void b.onResolve({ filter: /^\/img\// }, (a) => ({ path: a.path, external: true })) }] });
      expect(heroBuilt.success).toBe(true);
      expect(hero).toEqual((await import(join(dir, "out2", "hero.js"))).default);
      // a file Bun cannot bundle: its error, with the file
      writeFileSync(join(dir, "bad.module.css"), '.a { composes: b from "./missing.module.css" }\n');
      await expect(import(join(dir, "bad.module.css"))).rejects.toThrow("bad.module.css");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** The client's script in a page fk dev served (Bun's dev server's bundle). */
const clientSrc = (page: string) => /<script type="module" crossorigin src="([^"]+)" data-bun-dev-server-script>/.exec(page)![1]!;

describe("server rendering (a server entry)", () => {
  // a blog with a server entry (server.tsx) and its client
  const SSR = resolve(import.meta.dir, "ssr-app");
  // an app: fk dev and fk build compile it (FK_COMPILE=0, for this suite's own files, is not the app's)
  const appEnv = { ...process.env, FK_COMPILE: undefined };

  test("fk dev server.tsx renders on the server, serves the client and public/, and reloads the page", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "server.tsx", "--port", String(port)], { cwd: SSR, env: appEnv, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      const deadline = Date.now() + 15000;
      while (!(await reachable(`${base}/style.css`)) && Date.now() < deadline) await Bun.sleep(100);
      const page = await (await fetch(`${base}/`)).text();
      // the server's markup, with its head and data, the client's script, the reload's
      expect(page).toContain("<title>fk blog</title>");
      expect(page).toContain('<ul class="posts"><li>');
      expect(page).toContain('<script type="fk/data">');
      expect(page).toContain("/__fk/live");
      // the client, as Bun's dev server bundles it: with hot components
      const client = await fetch(base + clientSrc(page));
      expect(client.headers.get("content-type")).toContain("javascript");
      const code = await client.text();
      expect(code).toContain("hydrate");
      expect(code).toContain("import.meta.hot.accept");
      expect((await fetch(`${base}/nope`)).status).toBe(404);
      // a path that is not valid percent-encoding is no file: the page answers (404), not an error
      expect((await fetch(`${base}/a%zz`)).status).toBe(404);
      expect((await fetch(`${base}/style%2Ecss`)).ok).toBe(true);
      // nothing outside public/, written plainly or encoded
      expect(await (await fetch(`${base}/%2e%2e%2fserver.tsx`)).text()).not.toContain("import");
      // another site's name pointed at this machine (DNS rebinding): refused, saying why
      const rebound = await fetch(`${base}/`, { headers: { host: `evil.example:${port}` } });
      expect(rebound.status).toBe(403);
      expect(await rebound.text()).toContain('found one to "evil.example:' + port + '"');
      for (const host of [`127.0.0.1:${port}`, `app.localhost:${port}`, `[::1]:${port}`]) expect((await fetch(`${base}/`, { headers: { host } })).status).toBe(200);
      // a WebSocket from another site's page: refused
      const ws = (origin: string) => fetch(`${base}/`, { headers: { upgrade: "websocket", connection: "Upgrade", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-version": "13", origin } });
      expect((await ws("http://evil.example")).status).toBe(403);
      expect((await ws("null")).status).toBe(403);
      expect((await ws(base)).status).not.toBe(403);
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 30000);

  test("fk build server.tsx: dist/server.js serves the page and dist/client/ the client; built files immutable, public/ revalidated", async () => {
    const out = mkdtempSync(join(tmpdir(), "fk-ssr-build-"));
    try {
      const build = Bun.spawnSync([process.execPath, CLI, "build", "server.tsx", "--outdir", out], { cwd: SSR, env: appEnv, stdout: "pipe", stderr: "pipe" });
      expect(build.exitCode).toBe(0);
      expect(existsSync(join(out, "server.js"))).toBe(true);
      // the entry named by its content, as the chunks are
      const entry = readdirSync(join(out, "client")).find((f) => /^client-[a-z0-9]+\.js$/.test(f))!;
      expect(entry).toBeDefined();
      expect(existsSync(join(out, "client", "style.css"))).toBe(true);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(out, "server.js")], { env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        const deadline = Date.now() + 15000;
        while (!(await reachable(`${base}/style.css`)) && Date.now() < deadline) await Bun.sleep(100);
        const page = await (await fetch(`${base}/posts/signals`)).text();
        // streamed: the post's content after its fallback, put in place by the page's script
        expect(page).toContain("Loading the post…");
        expect(page).toContain('<template id="fk-b.0"><!--[--><article>');
        expect(page).toContain(`<script type="module" src="/${entry}"></script>`);
        // the page itself is never cached
        expect((await fetch(`${base}/posts/signals`)).headers.get("cache-control")).toBeNull();
        expect(page).not.toContain("/__fk/live");
        // a crawler gets it whole
        const bot = await (await fetch(`${base}/posts/signals`, { headers: { "user-agent": "Googlebot/2.1" } })).text();
        expect(bot).toContain("<title>Signals, not re-renders · fk blog</title>");
        expect(bot).not.toContain("fk-b");
        const js = await fetch(`${base}/${entry}`);
        expect(js.ok).toBe(true);
        expect(js.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        // public/: named by the app, revalidated: the same ETag is a 304
        const css = await fetch(`${base}/style.css`);
        expect(css.headers.get("cache-control")).toBe("no-cache");
        const etag = css.headers.get("etag")!;
        expect(etag).toMatch(/^W\/"/);
        const again = await fetch(`${base}/style.css`, { headers: { "if-none-match": etag } });
        expect(again.status).toBe(304);
        expect(await again.text()).toBe("");
        expect((await fetch(`${base}/style.css`, { headers: { "if-none-match": 'W/"other"' } })).status).toBe(200);
        // compressed at build time: brotli, else gzip, else as it is; the same bytes once decoded
        const plain = await (await fetch(`${base}/${entry}`, { headers: { "accept-encoding": "identity" }, decompress: false })).arrayBuffer();
        const br = await fetch(`${base}/${entry}`, { headers: { "accept-encoding": "gzip, deflate, br" }, decompress: false });
        expect(br.headers.get("content-encoding")).toBe("br");
        expect(br.headers.get("content-type")).toContain("javascript");
        expect(br.headers.get("vary")).toBe("accept-encoding");
        expect(br.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        const brBody = new Uint8Array(await br.arrayBuffer());
        expect(brBody.length).toBeLessThan(plain.byteLength / 2);
        expect(Buffer.from(brotliDecompressSync(brBody)).equals(Buffer.from(plain))).toBe(true);
        const gz = await fetch(`${base}/${entry}`, { headers: { "accept-encoding": "gzip" }, decompress: false });
        expect(gz.headers.get("content-encoding")).toBe("gzip");
        expect(Buffer.from(Bun.gunzipSync(new Uint8Array(await gz.arrayBuffer()))).equals(Buffer.from(plain))).toBe(true);
        // public/ too, each encoding its own ETag
        const cssBr = await fetch(`${base}/style.css`, { headers: { "accept-encoding": "br" }, decompress: false });
        expect(cssBr.headers.get("content-encoding")).toBe("br");
        const cssPlain = await fetch(`${base}/style.css`, { headers: { "accept-encoding": "identity" } });
        expect(cssPlain.headers.get("content-encoding")).toBeNull();
        expect(cssBr.headers.get("etag")).not.toBe(cssPlain.headers.get("etag"));
        expect((await fetch(`${base}/style.css`, { headers: { "accept-encoding": "br", "if-none-match": cssBr.headers.get("etag")! } })).status).toBe(304);
      } finally {
        proc.kill();
        await proc.exited;
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60000);
});

/**
 * An app written into a folder of its own (inside the repo, so `fk`
 * resolves), served by `fk dev`: its page's <h1>, and the messages the dev
 * server sends the open pages (`/__fk/live`).
 */
async function devApp(files: Record<string, string>, app: string, args: string[] = []) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const port = freePort();
  const proc = Bun.spawn([process.execPath, CLI, "dev", ...args, "--port", String(port)], { cwd: join(top, app), stdout: "pipe", stderr: "pipe" });
  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 15000;
  while (!(await reachable(`${base}/`)) && Date.now() < deadline) await Bun.sleep(100);
  // every answer while it reloads: none may fail
  const statuses: number[] = [];
  const h1 = async (path = "/") => {
    const r = await fetch(base + path);
    statuses.push(r.status);
    return (await r.text()).replace(/<!--[^>]*-->/g, "").match(/<h1>(.*?)<\/h1>/)?.[1];
  };
  const until = async (want: string, path = "/") => {
    for (let i = 0; i < 100 && (await h1(path)) !== want; i++) await Bun.sleep(50);
    return h1(path);
  };
  // the live messages, as a page gets them
  const messages: string[] = [];
  const reader = (await fetch(`${base}/__fk/live`)).body!.getReader();
  void (async () => {
    const text = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += text.decode(value);
        for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
          const event = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (event.startsWith("data: ")) messages.push(event.slice(6));
        }
      }
    } catch {}
  })();
  /** Whether `message` came after the first `from` messages (waits up to 5 s). */
  const told = async (message: string, from: number) => {
    for (let i = 0; i < 100 && !messages.slice(from).includes(message); i++) await Bun.sleep(50);
    return messages.slice(from).includes(message);
  };
  return {
    top,
    base,
    h1,
    until,
    statuses,
    messages,
    told,
    write: (f: string, text: string) => writeFileSync(join(top, f), text),
    async stop() {
      await reader.cancel().catch(() => {});
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    },
  };
}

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
      for (let v = 10; v <= 14; v++) {
        app.write("app/count.ts", `await Bun.sleep(150);\nexport const count = ${v};\n`);
        await Bun.sleep(20);
      }
      expect(await app.until(page("one", 14))).toBe(page("one", 14));
      for (let i = 0; i < 5; i++) expect(await app.h1()).toBe(page("one", 14));
      expect(app.statuses.every((s) => s === 200)).toBe(true);
      // five saves: the first, then one for the four made while it loaded
      // (one each: five, each 150 ms)
      await Bun.sleep(400);
      const reloads = app.messages.slice(from).filter((m) => m === "server").length;
      expect(reloads).toBeGreaterThanOrEqual(1);
      expect(reloads).toBeLessThanOrEqual(2);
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
      // not code: nothing loads again
      await Bun.sleep(300);
      from = app.messages.length;
      app.write("app/notes.md", "# notes\n");
      app.write("app/logo.svg", "<svg></svg>\n");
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

describe("file-based routing (a routes/ folder)", () => {
  const APP = resolve(import.meta.dir, "routes-app");

  /** Waits until the server answers. */
  const ready = async (base: string) => {
    const deadline = Date.now() + 15000;
    while (!(await reachable(`${base}/style.css`)) && Date.now() < deadline) await Bun.sleep(100);
  };

  test("fk dev: a page names the client's bundle as it is now (stale tags made Bun's client reload the page forever)", async () => {
    const port = freePort();
    const file = join(APP, "routes/about.tsx");
    const original = await Bun.file(file).text();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      await ready(base);
      const before = clientSrc(await (await fetch(`${base}/`)).text());
      // the client's code changes: Bun bundles it again, under a new version
      await Bun.write(file, original.replace("<h1>About</h1>", "<h1>About us</h1>"));
      let after = before;
      for (let i = 0; i < 100 && after === before; i++) {
        await Bun.sleep(50);
        after = clientSrc(await (await fetch(`${base}/`)).text());
      }
      expect(after).not.toBe(before);
      expect(after).toBe(clientSrc(await (await fetch(`${base}/__fk/shell`)).text()));
    } finally {
      await Bun.write(file, original);
      proc.kill();
      await proc.exited;
    }
  }, 30000);

  test("fk dev: a port that is not one, or in use, is said and fk dev stops, not left running (#31)", async () => {
    const bad = Bun.spawnSync([process.execPath, CLI, "dev", "--port", "abc"], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr.toString()).toContain("--port abc: fk expected a port number, 0 to 65535");
    // taken on every address, IPv4 and IPv6: where localhost is both (GitHub's runners), one alone leaves fk dev the other
    const taken = Bun.serve({ port: 0, hostname: "::", fetch: () => new Response() });
    try {
      for (const cwd of [APP, EXAMPLE]) {
        const proc = Bun.spawn([process.execPath, CLI, "dev", ...(cwd === EXAMPLE ? ["index.html"] : []), "--port", String(taken.port)], { cwd, stdout: "pipe", stderr: "pipe" });
        const code = await Promise.race([proc.exited, Bun.sleep(20000).then(() => "still running")]);
        if (code === "still running") proc.kill();
        const said = await new Response(proc.stderr).text();
        expect([code, said]).toEqual([1, expect.stringContaining(`port ${taken.port} is in use`)]);
      }
    } finally {
      taken.stop(true);
    }
  }, 60000);

  test("fk dev: each file a page with its load's data; a navigation's data; the status; load never in the browser", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      await ready(base);
      const home = await (await fetch(`${base}/`)).text();
      // the layout's data and the page's, in the page and sent for hydration
      expect(home).toContain('<a href="/" aria-current="page">routes app</a> <a href="/about">about</a>');
      expect(home).toContain('<li><a href="/posts/one">First post</a></li>');
      expect(home).toContain('<link data-fk="link:stylesheet /style.css" rel="stylesheet" href="/style.css">');
      expect(home).toContain('<script type="fk/data">{":0":{"site":"routes app"},":1":[');
      const post = await fetch(`${base}/posts/two`);
      expect(post.status).toBe(200);
      expect(await post.text()).toContain("<title>Second post</title>");
      expect((await fetch(`${base}/posts/nope`)).status).toBe(404);
      // a NUL in the path (%00) names no file in public/: the routes answer it, not a 500 (#37)
      expect((await fetch(`${base}/posts/a%00b`)).status).toBe(404);
      const missing = await fetch(`${base}/x/y`);
      expect(missing.status).toBe(404);
      expect((await missing.text()).replace(/<!--[^>]*-->/g, "")).toContain("<h1>Not found: /x/y</h1>");
      // a navigation's data: the route file's load, as JSON
      const data = await fetch(`${base}/posts/one`, { headers: { "x-fk-data": "6" } });
      expect(await data.json()).toEqual({ slug: "one", title: "First post", body: "The first." });
      // endpoints: a file's methods, and a router mounted under /api
      expect(await (await fetch(`${base}/api/posts/two`)).json()).toEqual({ slug: "two", title: "Second post", body: "The second." });
      expect((await fetch(`${base}/api/posts/nope`)).status).toBe(404);
      const liked = await fetch(`${base}/api/posts/one`, { method: "POST", body: "me" });
      expect(liked.status).toBe(201);
      expect(await liked.json()).toEqual({ liked: "one", by: "me" });
      expect((await fetch(`${base}/api/posts/one`, { method: "POST", headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
      expect((await fetch(`${base}/api/posts/one`, { method: "PUT" })).headers.get("allow")).toBe("GET, HEAD, POST, OPTIONS");
      expect(await (await fetch(`${base}/api/users/7`, { method: "DELETE" })).json()).toEqual({ router: "DELETE /api/users/7" });
      // the vault's middleware: before its page, the page's data and its endpoint
      const shut = await fetch(`${base}/vault`, { redirect: "manual" });
      expect(shut.headers.get("x-vault")).toBe("302");
      expect(shut.status).toBe(302);
      expect(shut.headers.get("location")).toBe("/about");
      const member = { cookie: "member=ada" };
      expect((await (await fetch(`${base}/vault`, { headers: member })).text()).replace(/<!--[^>]*-->/g, "")).toContain("<h1>Vault of ada</h1>");
      const nav = await fetch(`${base}/vault`, { headers: { "x-fk-data": "9" } });
      expect(nav.headers.get("x-fk-redirect")).toBe("/about");
      expect(await (await fetch(`${base}/vault`, { headers: { "x-fk-data": "9", ...member } })).json()).toEqual({ member: "ada" });
      expect((await fetch(`${base}/vault/data`, { redirect: "manual" })).status).toBe(302);
      expect(await (await fetch(`${base}/vault/data`, { headers: member })).json()).toEqual({ member: "ada" });
      expect((await fetch(`${base}/vault`, { headers: member })).headers.get("x-vault")).toBe("200");
      expect((await fetch(`${base}/about`)).headers.get("x-vault")).toBeNull();
      // the browser's code has no load, nor what only load imports
      const client = await (await fetch(base + clientSrc(home))).text();
      expect(client).toContain("preloadRoutes");
      expect(client).not.toContain("server-only-db-secret");
      expect(client).not.toContain("api/posts");
      expect(client).not.toContain("member=");
      // each page a module Bun's hot updates reach (a plugin hook on a module's path made them
      // hmr.require()s: every save then reloaded the page, #79)
      expect(client).toContain('hmr.dynamicImport("routes/index.tsx")');
      expect(client).not.toContain("hmr.require(");
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 30000);

  test("fk build empties only a folder it built: never the app, routes/, public/ or a folder with other files", () => {
    const build = (outdir: string) => Bun.spawnSync([process.execPath, CLI, "build", "--outdir", outdir], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    for (const [outdir, says] of [
      [".", "has files fk build did not write"],
      ["routes", "is inside routes/"],
      ["public", "is inside public/"],
      ["public/out", "is inside public/"],
    ] as const) {
      const r = build(outdir);
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain(says);
    }
    // the app as it was
    expect(existsSync(join(APP, "routes", "index.tsx"))).toBe(true);
    expect(existsSync(join(APP, "public", "style.css"))).toBe(true);
    expect(existsSync(join(APP, "public", "out"))).toBe(false);
    // a folder with your files: refused, kept; one fk built: built again
    const out = mkdtempSync(join(tmpdir(), "fk-outdir-"));
    try {
      writeFileSync(join(out, "notes.txt"), "mine");
      const refused = build(out);
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr.toString()).toContain("notes.txt");
      expect(readFileSync(join(out, "notes.txt"), "utf8")).toBe("mine");
      rmSync(join(out, "notes.txt"));
      expect(build(out).exitCode).toBe(0);
      expect(build(out).exitCode).toBe(0);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60000);

  test("fk build: dist/server.js answers pages and data; no load in dist/client/", async () => {
    const out = mkdtempSync(join(tmpdir(), "fk-routes-build-"));
    try {
      const build = Bun.spawnSync([process.execPath, CLI, "build", "--outdir", out], { cwd: APP, stdout: "pipe", stderr: "pipe" });
      expect(build.exitCode).toBe(0);
      const files = readdirSync(join(out, "client"));
      for (const f of files.filter((f) => f.endsWith(".js"))) expect(await Bun.file(join(out, "client", f)).text()).not.toContain("server-only-db-secret");
      // no CSS imported (public/'s is linked by hand): the client carries no code for the routes' CSS files
      expect(readFileSync(join(APP, ".fk", "client.ts"), "utf8")).not.toContain("routeStyles");
      // nor for view transitions: its CSS does not ask for them
      expect(readFileSync(join(APP, ".fk", "client.ts"), "utf8")).not.toContain("viewTransitions");
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(out, "server.js")], { env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        await ready(base);
        expect(await (await fetch(`${base}/posts/one`)).text()).toContain("<h1>First post</h1>");
        expect(await (await fetch(`${base}/`, { headers: { "x-fk-data": "4" } })).json()).toHaveLength(2);
        expect(await (await fetch(`${base}/api/posts/one`)).json()).toEqual({ slug: "one", title: "First post", body: "The first." });
        expect(await (await fetch(`${base}/api/x`, { method: "POST" })).json()).toEqual({ router: "POST /api/x" });
        const shut = await fetch(`${base}/vault`, { redirect: "manual" });
        expect([shut.status, shut.headers.get("x-vault")]).toEqual([302, "302"]);
        expect((await (await fetch(`${base}/vault`, { headers: { cookie: "member=ada" } })).text()).replace(/<!--[^>]*-->/g, "")).toContain("<h1>Vault of ada</h1>");
      } finally {
        proc.kill();
        await proc.exited;
      }
      // a PORT that is not a port: said as such, not Bun's RangeError (#31)
      const bad = Bun.spawnSync([process.execPath, join(out, "server.js")], { env: { ...process.env, PORT: "abc" }, stdout: "pipe", stderr: "pipe" });
      expect(bad.exitCode).not.toBe(0);
      expect(bad.stderr.toString()).toContain("PORT=abc: fk expected a port number, 0 to 65535");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60000);
});

describe("server functions: an app built and in fk dev", () => {
  // a module of them outside routes/, one in a page, one only the browser
  // imports (in a click), a secret only their code reads, and the middleware
  const FNS_APP: Record<string, string> = {
    "app/lib/secret.ts": 'export const secret = "TOP-SECRET-VALUE";\n',
    "app/lib/posts.ts":
      'import { error, locals, server } from "fk/routes";\nimport { secret } from "./secret";\n\nlet likes = 0;\n' +
      "export const like = server(async (slug: string, by: number) => {\n" +
      '  if (slug === "") throw error({ code: "EMPTY" }, 400);\n' +
      "  return { slug, likes: (likes += by), user: locals().user, key: secret.length };\n});\n" +
      "export const forget = server(async () => {});\n",
    "app/lib/late.ts": 'import { server } from "fk/routes";\nexport const late = server(async () => "late v1");\n',
    "app/lib/forms.ts":
      'import { error, server } from "fk/routes";\nexport const subscribe = server(async (form: FormData) => {\n  const email = String(form.get("email"));\n' +
      '  if (!email.includes("@")) return error({ email, message: "Invalid e-mail" }, 422);\n  return { email };\n});\n',
    "app/routes/news.tsx":
      'import { formResult } from "fk/routes";\nimport { subscribe } from "../lib/forms";\nexport default () => {\n  const r = formResult(subscribe);\n  return (\n' +
      '    <form method="post" action={subscribe.url}>\n      <p id="said">{r.value?.error?.message ?? (r.value?.data ? "Subscribed " + r.value.data.email : "")}</p>\n' +
      '      <input name="email" value={r.value?.error?.email ?? ""} />\n      <button>Subscribe</button>\n    </form>\n  );\n};\n',
    "app/routes/posts/[slug]/middleware.ts": "export default ({ params }: { params: { slug: string } }) => ({ slug: params.slug });\n",
    "app/routes/posts/[slug]/index.tsx":
      'import { locals, server } from "fk/routes";\nexport const which = server(async () => locals<"/posts/[slug]">());\nexport default () => <h1>Post</h1>;\n',
    "app/routes/middleware.ts":
      'import { cookies, type MiddlewareArgs } from "fk/routes";\nexport default ({ request, onResponse }: MiddlewareArgs) => {\n' +
      '  // a site that caches its pages\n  if (request.headers.has("x-cached")) onResponse((res) => res.headers.set("cache-control", "public, max-age=60"));\n' +
      '  return { user: request.headers.get("x-user") ?? cookies().get("user") ?? "anon" };\n};\n',
    "app/lib/auth.ts":
      'import { cookies, server } from "fk/routes";\nexport const login = server(async (form: FormData) => {\n  cookies().set("user", String(form.get("name")));\n});\n',
    "app/routes/login.tsx":
      'import { login } from "../lib/auth";\nexport default () => (\n  <form method="post" action={login.url}>\n    <input name="name" />\n  </form>\n);\n',
    "app/routes/admin/middleware.ts":
      'import { redirect } from "fk/routes";\nexport default ({ request }: { request: Request }) => {\n  if (!request.headers.has("x-admin")) throw redirect("/");\n  return { admin: true };\n};\n',
    "app/routes/admin/index.tsx":
      'import { locals, server } from "fk/routes";\nconst publish = server(async (id: string) => ({ id, ...locals<"/admin">() }));\nexport default () => <h1>Admin</h1>;\nexport const _keep = () => publish("x");\n',
    "app/routes/index.tsx":
      'import { like } from "../lib/posts";\n' +
      'export default () => (\n  <>\n    <h1>Likes</h1>\n    <button onClick={() => like("signals", 1)}>Like</button>\n' +
      '    <button onClick={async () => (await import("../lib/late")).late()}>Late</button>\n  </>\n);\n',
  };
  const call = (base: string, id: string, args: unknown[], headers: Record<string, string> = {}) =>
    fetch(`${base}/__fk/fn/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1", "x-fk-page": "/", ...headers }, body: JSON.stringify(args) });

  /** Checks the calls a built or a dev server answers. */
  const answers = async (base: string) => {
    expect(await (await call(base, "lib/posts.ts#like", ["signals", 2], { "x-user": "ada" })).json()).toEqual({ slug: "signals", likes: 2, user: "ada", key: 16 });
    const empty = await call(base, "lib/posts.ts#like", ["", 1]);
    expect([empty.status, await empty.json()]).toEqual([400, { code: "EMPTY" }]);
    expect((await call(base, "lib/posts.ts#forget", [])).status).toBe(204);
    // its folder's middleware first
    const out = await call(base, "routes/admin/index.tsx#publish", ["p"]);
    expect([out.status, out.headers.get("x-fk-redirect")]).toEqual([204, "/"]);
    expect(await (await call(base, "routes/admin/index.tsx#publish", ["p"], { "x-admin": "1" })).json()).toEqual({ id: "p", user: "anon", admin: true });
    // a form, rendered with its action, posted by the browser itself: the page again
    expect(await (await fetch(base + "/news")).text()).toContain('action="/__fk/fn/lib%2Fforms.ts%23subscribe"');
    const form = await fetch(`${base}/__fk/fn/${encodeURIComponent("lib/forms.ts#subscribe")}`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", referer: base + "/news" },
      body: "email=ada%40site.test",
    });
    expect([form.status, form.headers.get("location")]).toEqual([303, "/news"]);
    // what it gave goes back to the page in a cookie, read once there
    const post = (body: string, from = "/news?tab=2") =>
      fetch(`${base}/__fk/fn/${encodeURIComponent("lib/forms.ts#subscribe")}`, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", referer: base + from },
        body,
      });
    const refused = await post("email=nope");
    expect([refused.status, refused.headers.get("location")]).toEqual([303, "/news?tab=2"]);
    const set = refused.headers.getSetCookie();
    expect(set).toHaveLength(1);
    expect(set[0]).toMatch(/^fk-form=[\w-]+; Path=\/news; Max-Age=60; HttpOnly; SameSite=Lax$/);
    const flash = set[0]!.split(";")[0]!;
    const shown = await fetch(base + "/news?tab=2", { headers: { cookie: flash } });
    const html = await shown.text();
    expect(html).toContain('<p id="said">Invalid e-mail</p>');
    expect(html).toContain('value="nope"');
    // sent with the page for its hydration, and deleted on its answer
    expect(html).toContain('"error":{"email":"nope","message":"Invalid e-mail"},"status":422');
    expect(shown.headers.getSetCookie()).toEqual(["fk-form=; Path=/news; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax"]);
    // one user's page (what they typed): no cache keeps it for another
    expect(shown.headers.get("cache-control")).toBe("no-store");
    // whatever the site's own caching says, and among other cookies (one whose name ends as its own)
    const cached = await fetch(base + "/news", { headers: { cookie: `my-fk-form=1; ${flash}; theme=dark`, "x-cached": "1" } });
    expect([cached.headers.get("cache-control"), (await cached.text()).includes("Invalid e-mail")]).toEqual(["no-store", true]);
    expect((await fetch(base + "/news", { headers: { "x-cached": "1" } })).headers.get("cache-control")).toBe("public, max-age=60");
    // the page without it: nothing to show, nothing sent for it
    const plain = await (await fetch(base + "/news")).text();
    expect(plain).toContain('<p id="said"><!--$--></p>');
    expect(plain).not.toContain("fk/data");
    expect((await fetch(base + "/news")).headers.get("cache-control")).toBeNull();
    // a result, the same way
    const ok = (await post("email=ada%40site.test")).headers.getSetCookie()[0]!.split(";")[0]!;
    expect(await (await fetch(base + "/news", { headers: { cookie: ok } })).text()).toContain('<p id="said">Subscribed ada@site.test</p>');
    // another page leaves it alone
    expect((await fetch(base + "/login", { headers: { cookie: flash } })).headers.getSetCookie()).toEqual([]);
    // more than a browser keeps in a cookie: an error, not a result lost
    expect((await post("email=" + "x".repeat(5000))).status).toBe(500);
    // a login without JavaScript: the cookie on its 303, read by the middleware after
    const signed = await fetch(`${base}/__fk/fn/${encodeURIComponent("lib/auth.ts#login")}`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", referer: base + "/login" },
      body: "name=grace",
    });
    expect([signed.status, signed.headers.get("location"), signed.headers.getSetCookie()]).toEqual([303, "/login", ["user=grace; Path=/; HttpOnly; SameSite=Lax"]]);
    expect((await (await call(base, "lib/posts.ts#like", ["signals", 0], { cookie: "user=grace" })).json()).user).toBe("grace");
    // a folder with parameters: from the page the call comes from
    expect(await (await call(base, "routes/posts/[slug]/index.tsx#which", [], { "x-fk-page": "/posts/hello" })).json()).toEqual({ user: "anon", slug: "hello" });
    expect((await call(base, "routes/posts/[slug]/index.tsx#which", [], { "x-fk-page": "/news" })).status).toBe(400);
    // nothing else is callable: a module's other exports, another site
    expect((await call(base, "lib/secret.ts#secret", [])).status).toBe(404);
    expect((await call(base, "lib/posts.ts#like", ["a", 1], { origin: "https://evil.test" })).status).toBe(403);
  };

  test("fk build: the browser's code calls them and has none of theirs; the server answers, the browser-only module's too", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries(FNS_APP)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const app = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const files = readdirSync(join(app, "dist/client"));
      // no source map: it would serve the build machine's paths, and its code unminified
      expect(files.filter((f) => f.endsWith(".map"))).toEqual([]);
      const client = files
        .filter((f) => f.endsWith(".js"))
        .map((f) => readFileSync(join(app, "dist/client", f), "utf8"))
        .join("\n");
      expect(client).not.toContain("sourceMappingURL");
      expect(client).not.toContain(top);
      expect(client).toContain("/__fk/fn/lib%2Fposts.ts%23like");
      expect(client).toContain("/__fk/fn/lib%2Flate.ts%23late");
      expect(client).not.toContain("TOP-SECRET");
      expect(client).not.toContain("EMPTY");
      expect(readFileSync(join(app, "dist/server.js"), "utf8")).toContain("TOP-SECRET-VALUE");
      const port = freePort();
      server = Bun.spawn([process.execPath, "dist/server.js"], { cwd: app, env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      await answers(base);
      // a failure is a bare 500 whatever NODE_ENV is (here not "production"): no stack, no file's path nor code
      const failed = await fetch(`${base}/__fk/fn/${encodeURIComponent("lib/forms.ts#subscribe")}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-fk-call": "1" },
        body: '["not a form"]',
      });
      const said = await failed.text();
      expect(failed.status).toBe(500);
      expect(said).not.toContain("forms.ts");
      expect(said).not.toContain("form.get");
      expect(said).not.toContain(app);
      // imported by the browser only (no page imports it on the server): the build's server has it
      expect(await (await call(base, "lib/late.ts#late", [])).json()).toBe("late v1");
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  });

  test("a server of its own (server.tsx, no routes/): renderToResponse answers the calls, built and in fk dev", async () => {
    const OWN: Record<string, string> = {
      "own/lib/fns.ts": 'import { server } from "fk/routes";\nimport { secret } from "./secret";\nexport const hello = server(async (name: string) => `hello ${name} ${secret.length}`);\n',
      "own/lib/secret.ts": 'export const secret = "OWN-SECRET";\n',
      "own/App.tsx": 'import { hello } from "./lib/fns";\nexport const App = () => <button onClick={() => hello("ada")}>Hello</button>;\n',
      "own/server.tsx": 'import { renderToResponse } from "fk/server";\nimport { App } from "./App";\nexport default (request: Request) => renderToResponse(() => <App />, { request });\n',
      "own/client.tsx": 'import { hydrate } from "fk";\nimport { App } from "./App";\nhydrate(() => <App />);\n',
    };
    const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries(OWN)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      // built from the folder above: the ids are from the app's folder all the same
      const b = Bun.spawnSync([process.execPath, CLI, "build", "own/server.tsx", "--outdir", "own/dist"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const client = readdirSync(join(top, "own/dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(top, "own/dist/client", f), "utf8")).join("\n");
      expect(client).toContain("/__fk/fn/lib%2Ffns.ts%23hello");
      expect(client).not.toContain("OWN-SECRET");
      const port = freePort();
      server = Bun.spawn([process.execPath, "own/dist/server.js"], { cwd: top, env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      expect(await (await call(base, "lib/fns.ts#hello", ["ada"])).json()).toBe("hello ada 10");
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
    // from the folder above too: the browser's bundle calls the id the server has
    const dev = await devApp(OWN, ".", ["own/server.tsx"]);
    try {
      expect(await (await call(dev.base, "lib/fns.ts#hello", ["bob"])).json()).toBe("hello bob 10");
      const html = await (await fetch(dev.base + "/")).text();
      let client = "";
      for (const [, src] of html.matchAll(/<script[^>]*src="([^"]+)"/g)) client += await (await fetch(dev.base + src)).text();
      expect(client).toContain('"/__fk/fn/lib%2Ffns.ts%23hello"');
      expect(client).not.toContain("OWN-SECRET");
    } finally {
      await dev.stop();
    }
  });

  test("fk build fails on a server() that is not a module's const, saying where", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
    try {
      mkdirSync(join(top, "routes"), { recursive: true });
      writeFileSync(join(top, "routes/index.tsx"), 'import { server } from "fk/routes";\nexport default () => {\n  const like = server(async () => 1);\n  return <button onClick={() => like()}>Like</button>;\n};\n');
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr.toString() + b.stdout.toString()).toContain("routes/index.tsx:3: server() is called here, not as `const name = server(…)` at the module's top level");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });

  test("fk dev: answered, the browser's bundle without their code; a save runs the new code; the browser-only module once the browser has it", async () => {
    const dev = await devApp(FNS_APP, "app");
    try {
      await answers(dev.base);
      // the browser's bundle: calls by id, none of their code
      const html = await (await fetch(dev.base + "/")).text();
      let client = "";
      for (const [, src] of html.matchAll(/<script[^>]*src="([^"]+)"/g)) client += await (await fetch(dev.base + src)).text();
      expect(client).toContain("/__fk/fn/lib%2Fposts.ts%23like");
      expect(client).not.toContain("TOP-SECRET");
      // a save: the next call runs the new code; a function deleted answers no more
      const from = dev.messages.length;
      dev.write("app/lib/posts.ts", FNS_APP["app/lib/posts.ts"]!.replace("likes += by", "likes += by * 100").replace("export const forget = server(async () => {});\n", ""));
      expect(await dev.told("server", from)).toBe(true);
      expect((await (await call(dev.base, "lib/posts.ts#like", ["signals", 1])).json()).likes).toBe(100);
      expect((await call(dev.base, "lib/posts.ts#forget", [])).status).toBe(404);
      // imported by the browser only: callable once the browser's bundle has it (it has, above)
      expect(await (await call(dev.base, "lib/late.ts#late", [])).json()).toBe("late v1");
      dev.write("app/lib/late.ts", FNS_APP["app/lib/late.ts"]!.replace("late v1", "late v2"));
      await Bun.sleep(300);
      let late = "";
      for (let i = 0; i < 40 && late !== "late v2"; i++, await Bun.sleep(50)) late = await (await call(dev.base, "lib/late.ts#late", [])).json();
      expect(late).toBe("late v2");
    } finally {
      await dev.stop();
    }
  });
});

describe("typed routes (fk-env.d.ts and .fk/routes.d.ts)", () => {
  const TYPED = resolve(import.meta.dir, "typed-app");
  const TSC = resolve(import.meta.dir, "../node_modules/typescript/bin/tsc");
  const build = (app: string) => {
    const out = mkdtempSync(join(tmpdir(), "fk-typed-"));
    const r = Bun.spawnSync([process.execPath, CLI, "build", app, "--outdir", out], { stdout: "pipe", stderr: "pipe" });
    rmSync(out, { recursive: true, force: true });
    expect(r.exitCode).toBe(0);
  };
  const tsc = (app: string) => {
    const r = Bun.spawnSync([process.execPath, TSC, "-p", app], { stdout: "pipe", stderr: "pipe" });
    return { ok: r.exitCode === 0, out: r.stdout.toString() + r.stderr.toString() };
  };

  test("fk build writes the routes' types; links, navigate, loads and calls are checked against the files", () => {
    build(TYPED);
    expect(readFileSync(join(TYPED, "fk-env.d.ts"), "utf8")).toContain('/// <reference path="./.fk/routes.d.ts" />');
    expect(readFileSync(join(TYPED, ".fk/routes.d.ts"), "utf8")).toContain('"/posts/[slug]": { kind: "page"');
    // usage.tsx marks each misuse as an expected error: tsc passes only if each is one, and nothing else is
    const r = tsc(TYPED);
    expect(r.out).toBe("");
    expect(r.ok).toBe(true);
  }, 60000);

  test("a route file renamed ([slug] to [id]): every link, navigate, load and call that names it is an error", () => {
    // beside typed-app (its tsconfig extends the repo's); typed-app* is out of the repo's tsconfig
    const app = resolve(import.meta.dir, `typed-app-renamed-${process.pid}`);
    try {
      cpSync(TYPED, app, { recursive: true, filter: (f) => !f.includes(".fk") });
      renameSync(join(app, "routes/posts/[slug].tsx"), join(app, "routes/posts/[id].tsx"));
      renameSync(join(app, "routes/api/posts/[slug].ts"), join(app, "routes/api/posts/[id].ts"));
      build(app);
      const r = tsc(app);
      expect(r.ok).toBe(false);
      const at = (file: string) => r.out.split("\n").filter((l) => l.includes(`/${file}(`) || l.startsWith(`${file}(`)).length;
      // the files themselves name their old key
      expect(at("routes/posts/[id].tsx")).toBeGreaterThan(0);
      expect(at("routes/api/posts/[id].ts")).toBeGreaterThan(0);
      // the link on the home page, and the uses elsewhere: href, navigate, api, LoadArgs
      expect(at("routes/index.tsx")).toBeGreaterThan(0);
      expect(at("usage.tsx")).toBeGreaterThanOrEqual(6);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  }, 60000);
});


describe("static pages: prerender()", () => {
  // a blog: a static about page, posts listed (one left out, written after the
  // build), languages listed with only, a guarded page that is not static, a
  // counter of renders (the load) to see what the build rendered
  const BLOG: Record<string, string> = {
    "lib/db.ts": `export const renders: string[] = [];
export const posts: Record<string, string> = { hello: "Hello", world: "World", later: "Later" };
`,
    "routes/layout.tsx": `import type { PageProps } from "fk/routes";
export const load = () => ({ site: "blog" });
export default (p: PageProps<typeof load>) => <div><b>{p.data.site}</b>{p.children}</div>;
`,
    "routes/middleware.ts": `import type { MiddlewareArgs } from "fk/routes";
export default ({ onResponse }: MiddlewareArgs) => {
  onResponse((res) => res.headers.set("x-site", "blog"));
  return {};
};
`,
    "routes/about.tsx": `import { prerender } from "fk/routes";
export const paths = prerender();
export default () => <h1>About {String(Date.now()).length > 0 ? "us" : ""}</h1>;
`,
    "routes/posts/[slug].tsx": `import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";
import { posts } from "../../lib/db";
export const paths = prerender<"/posts/[slug]">(() => [{ slug: "hello" }, { slug: "world" }]);
export const load = ({ params }: LoadArgs<"/posts/[slug]">) => {
  const title = posts[params.slug];
  if (title === undefined) throw error({ message: "no post" }, 404);
  return { title, at: process.env.FK_STAMP || "server" };
};
export default (p: PageProps<typeof load>) => <article><h1>{p.data.title} ({p.data.at})</h1><p>{"words of a post ".repeat(200)}</p></article>;
`,
    "routes/[lang]/index.tsx": `import { prerender, type PageProps } from "fk/routes";
export const paths = prerender(() => [{ lang: "en" }, { lang: "pt" }], { only: true });
export default (p: PageProps) => <h1>lang {p.params.lang}</h1>;
`,
    "routes/index.tsx": `export default () => <h1>Home</h1>;
`,
  };

  const write = (top: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
  };

  test("fk build writes each listed page and its data; the server sends them after their middleware; outside the list rendered, or 404 with only", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      write(top, BLOG);
      // the build's renders say "build"; the server's, "server"
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, env: { ...process.env, FK_STAMP: "build" }, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(b.stdout.toString()).toMatch(/dist\/static routes\/posts\/\[slug\] +[\d.]+ kB  \(br [\d.]+ kB\)  2 pages, each/);
      expect(b.stdout.toString()).toMatch(/dist\/static routes\/about +[\d.]+ kB  \(br [\d.]+ kB\)  1 page\n/);
      // never among the client's files (served before any middleware)
      expect(existsSync(join(top, "dist/client/about/index.html"))).toBe(false);
      const m = JSON.parse(readFileSync(join(top, "dist/static/manifest.json"), "utf8"));
      expect(Object.keys(m.pages).sort()).toEqual(["/about", "/en", "/posts/hello", "/posts/world", "/pt"]);
      // the browser's build has neither prerender() nor its list
      const client = readdirSync(join(top, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(top, "dist/client", f), "utf8")).join("\n");
      expect(client).not.toContain('slug: "hello"');
      expect(client).not.toContain("fk.prerender");
      const port = freePort();
      server = Bun.spawn([process.execPath, "dist/server.js"], { cwd: top, env: { ...process.env, PORT: String(port), FK_STAMP: "" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      const strip = (s: string) => s.replace(/<!--[^>]*-->/g, "");
      // the file, with the middleware's onResponse
      const hello = await fetch(`${base}/posts/hello`);
      expect([hello.status, hello.headers.get("x-site"), hello.headers.get("content-type")]).toEqual([200, "blog", "text/html; charset=utf-8"]);
      expect(strip(await hello.text())).toContain("<h1>Hello (build)</h1>");
      // compressed as the browser takes it, with its ETag: a 304 when the browser has it
      const br = await fetch(`${base}/posts/hello`, { headers: { "accept-encoding": "br" }, decompress: false } as RequestInit);
      expect([br.headers.get("content-encoding"), br.headers.get("vary"), br.headers.get("cache-control")]).toEqual(["br", "accept-encoding", "no-cache"]);
      const tag = br.headers.get("etag")!;
      expect(tag).toMatch(/^W\/"/);
      const again = await fetch(`${base}/posts/hello`, { headers: { "if-none-match": tag } });
      expect([again.status, again.headers.get("x-site")]).toEqual([304, "blog"]);
      expect(existsSync(join(top, "dist/static", m.pages["/posts/hello"] + ".gz"))).toBe(true);
      // its data for a navigation, as the build wrote it
      const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
      const id = (file: string) => [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith(file))![1]!;
      expect(await (await fetch(`${base}/posts/hello`, { headers: { "x-fk-data": id("posts/[slug].tsx") } })).json()).toEqual({ title: "Hello", at: "build" });
      expect(await (await fetch(`${base}/posts/hello`, { headers: { "x-fk-data": id("routes/layout.tsx") } })).json()).toEqual({ site: "blog" });
      // outside the list: rendered on the request, its load's 404 its own
      expect(strip(await (await fetch(`${base}/posts/later`)).text())).toContain("<h1>Later (server)</h1>");
      expect(await (await fetch(`${base}/posts/later`, { headers: { "x-fk-data": id("posts/[slug].tsx") } })).json()).toEqual({ title: "Later", at: "server" });
      expect((await fetch(`${base}/posts/nope`)).status).toBe(404);
      // only: the list is all
      expect(strip(await (await fetch(`${base}/pt`)).text())).toContain("<h1>lang pt</h1>");
      const de = await fetch(`${base}/de`);
      expect([de.status, de.headers.get("x-site")]).toEqual([404, "blog"]);
      // a page with no prerender(): rendered as before
      expect(strip(await (await fetch(`${base}/`)).text())).toContain("<h1>Home</h1>");
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("fk build writes an endpoint with paths = prerender() once: the server sends its file with its headers, after its middleware; its other methods and the other endpoints run", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      write(top, {
        ...BLOG,
        "routes/sitemap.xml.ts": `import { prerender, sitemap } from "fk/routes";
export const paths = prerender();
export const GET = () => sitemap("https://acme.com");
`,
        "routes/api/[slug].ts": `import { prerender } from "fk/routes";
export const paths = prerender(() => [{ slug: "hello" }, { slug: "c++" }], { only: true });
export const GET = ({ params }: { params: { slug: string } }) =>
  new Response(JSON.stringify({ slug: params.slug, at: process.env.FK_STAMP || "server" }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=60" } });
export const POST = () => new Response("posted");
`,
        "routes/api/now.ts": `export const GET = () => ({ at: process.env.FK_STAMP || "server" });
`,
        // a sitemap made on each request, of many pages: gzipped as a page is
        "routes/all.xml.ts": `import { sitemap } from "fk/routes";
export const GET = () => sitemap("https://acme.com", Array.from({ length: 500 }, (_, i) => "/posts/p" + i));
`,
      });
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, env: { ...process.env, FK_STAMP: "build" }, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(b.stdout.toString()).toMatch(/dist\/static routes\/sitemap\.xml +[\d.]+ kB  \(br [\d.]+ kB\)  1 file\n/);
      const m = JSON.parse(readFileSync(join(top, "dist/static/manifest.json"), "utf8"));
      expect(Object.keys(m.files).sort()).toEqual(["/api/c%2B%2B", "/api/hello", "/sitemap.xml"]);
      const port = freePort();
      server = Bun.spawn([process.execPath, "dist/server.js"], { cwd: top, env: { ...process.env, PORT: String(port), FK_STAMP: "" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      // the file, as the build's GET answered it: its content type, the middleware's onResponse, a tag (a 304)
      const map = await fetch(`${base}/sitemap.xml`);
      expect([map.status, map.headers.get("content-type"), map.headers.get("x-site"), map.headers.get("cache-control")]).toEqual([200, "application/xml; charset=utf-8", "blog", "no-cache"]);
      const xml = await map.text();
      expect(xml).toContain("<loc>https://acme.com/posts/hello</loc>");
      expect(xml).toContain("<loc>https://acme.com/about</loc>");
      expect((await fetch(`${base}/sitemap.xml`, { headers: { "if-none-match": map.headers.get("etag")! } })).status).toBe(304);
      const head = await fetch(`${base}/sitemap.xml`, { method: "HEAD" });
      expect([head.status, head.headers.get("content-type"), await head.text()]).toEqual([200, "application/xml; charset=utf-8", ""]);
      // its own cache-control kept; written at the build
      const hello = await fetch(`${base}/api/hello`);
      expect([hello.headers.get("cache-control"), await hello.json()]).toEqual(["public, max-age=60", { slug: "hello", at: "build" }]);
      // a listed path as the browser writes it (c++) and as href() does (c%2B%2B): its file
      for (const p of ["/api/c++", "/api/c%2B%2B"]) expect(await (await fetch(base + p)).json()).toEqual({ slug: "c++", at: "build" });
      // outside the list with only: a 404; its POST runs; an endpoint without paths runs on each request
      expect((await fetch(`${base}/api/other`)).status).toBe(404);
      expect(await (await fetch(`${base}/api/hello`, { method: "POST", headers: { origin: base } })).text()).toBe("posted");
      expect(await (await fetch(`${base}/api/now`)).json()).toEqual({ at: "server" });
      const all = await fetch(`${base}/all.xml`, { headers: { "accept-encoding": "gzip" }, decompress: false } as RequestInit);
      expect([all.headers.get("content-encoding"), all.headers.get("content-type")]).toEqual(["gzip", "application/xml; charset=utf-8"]);
      expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await all.arrayBuffer())))).toContain("<loc>https://acme.com/posts/p499</loc>");
      expect((await (await fetch(`${base}/all.xml`, { headers: { "accept-encoding": "identity" } })).text()).length).toBeGreaterThan(20000);
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("fk dev: a sitemap listing a page whose noindex meta comes from a component is a warning naming the page's file", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    const port = freePort();
    write(top, {
      "routes/index.tsx": "export default () => <h1>Home</h1>;\n",
      "routes/_robots.tsx": 'export const NoIndex = () => <meta name="robots" content="noindex" />;\n',
      "routes/hidden.tsx": 'import { NoIndex } from "./_robots";\nexport default () => <><NoIndex /><h1>Hidden</h1></>;\n',
      "routes/sitemap.xml.ts": 'import { sitemap } from "fk/routes";\nexport const GET = () => sitemap("https://acme.com");\n',
    });
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      await (await fetch(`${base}/hidden`)).text();
      await (await fetch(`${base}/sitemap.xml`)).text();
      await Bun.sleep(200);
      proc.kill();
      const out = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
      expect(out).toContain('sitemap(): /hidden renders <meta name="robots" content="noindex"> from outside its file (a layout, a component) in fk dev');
      expect(out).toContain("write the meta in routes/hidden's own file");
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("fk dev: every page rendered, a path outside the list warned about once, or a 404 with only", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    const port = freePort();
    write(top, BLOG);
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      const strip = (s: string) => s.replace(/<!--[^>]*-->/g, "");
      expect(strip(await (await fetch(`${base}/posts/hello`)).text())).toContain("<h1>Hello (server)</h1>");
      expect(strip(await (await fetch(`${base}/posts/later`)).text())).toContain("<h1>Later (server)</h1>");
      await fetch(`${base}/posts/later`);
      expect((await fetch(`${base}/de`)).status).toBe(404);
      expect((await fetch(`${base}/en`)).status).toBe(200);
      proc.kill();
      const err = await new Response(proc.stderr).text();
      expect(err.split("/posts/later is not in routes/posts/[slug]'s prerender() list").length - 1).toBe(1);
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("a prerender() exported under another name is warned about: the build would write nothing", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    try {
      write(top, { "routes/about.tsx": `import { prerender } from "fk/routes";\nexport const path = prerender();\nexport default () => <h1>About</h1>;\n` });
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      expect(b.stderr.toString()).toContain("about.tsx: prerender() is exported as `path`: a static page's is `paths`");
      expect(existsSync(join(top, "dist/static"))).toBe(false);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 30000);

  test("fk build refuses a static page behind a guard, a page that does not answer 200, a list that does not fit the route", async () => {
    const cases: [Record<string, string>, string][] = [
      [
        {
          "routes/admin/middleware.ts": `import { redirect } from "fk/routes";\nexport default ({ request }: { request: Request }) => { if (!request.headers.get("cookie")) throw redirect("/login"); return {}; };\n`,
          "routes/admin/index.tsx": `import { prerender } from "fk/routes";\nexport const paths = prerender();\nexport default () => <h1>Admin</h1>;\n`,
        },
        "routes/admin: /admin: its middleware answered 302 (to /login) with no user, as a guard does: a page behind a guard cannot be a file",
      ],
      [
        { "routes/posts/[slug].tsx": `import { error, prerender } from "fk/routes";\nexport const paths = prerender(() => [{ slug: "gone" }]);\nexport const load = () => { throw error({}, 404); };\nexport default () => <h1>x</h1>;\n` },
        "routes/posts/[slug]: /posts/gone answered 404 when rendered for the build",
      ],
      [
        { "routes/posts/[slug].tsx": `import { prerender } from "fk/routes";\nexport const paths = prerender(() => [{ slg: "x" }] as never);\nexport default () => <h1>x</h1>;\n` },
        `routes/posts/[slug]: prerender()'s list gave {"slg":"x"} at 0: each item is the page's parameters, slug: a string`,
      ],
      [
        { "routes/posts/[slug].tsx": `import { prerender } from "fk/routes";\nexport const paths = prerender();\nexport default () => <h1>x</h1>;\n` },
        "routes/posts/[slug]: prerender() with no list, for a page with parameters (slug)",
      ],
    ];
    for (const [files, said] of cases) {
      const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
      try {
        write(top, files);
        const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
        expect(b.stderr.toString()).toContain(said);
        expect(b.exitCode).toBe(1);
      } finally {
        rmSync(top, { recursive: true, force: true });
      }
    }
  }, 60000);
});

describe("CSS imported from code: CSS modules and global CSS", () => {
  // a component's CSS module (composing another's), a layout's global CSS,
  // a page of its own with its module, a static page
  const APP: Record<string, string> = {
    "app/components/base.module.css": ".base { margin: 0 }\n",
    "app/components/card.module.css": '.card { padding: 1rem }\n.title { composes: base from "./base.module.css"; color: red }\n',
    "app/components/card.tsx": `import s from "./card.module.css";
export const Card = (p: { title: string }) => <div class={s.card}><h1 class={s.title}>{p.title}</h1></div>;
`,
    "app/routes/global.css": "body { font-family: sans-serif }\n",
    "app/routes/layout.tsx": `import "./global.css";
export default (p: { children?: unknown }) => <main>{p.children}</main>;
`,
    "app/routes/index.tsx": `import { Card } from "../components/card";
export default () => <Card title="home" />;
`,
    "app/routes/posts/post.module.css": ".post { color: blue }\n",
    "app/routes/posts/index.tsx": `import { prerender } from "fk/routes";
import s from "./post.module.css";
export const paths = prerender();
export default () => <h1 class={s.post}>posts</h1>;
`,
  };
  const classes = (page: string) => [...page.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
  const links = (page: string) => [...page.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]!);

  /** The app built with `files` over APP (without `drop`), and its server started: its pages, its client's files. */
  async function built(
    files: Record<string, string>,
    check: (app: { dir: string; page: (path: string) => Promise<string>; base: string }) => Promise<void>,
    entry: string[] = [],
    drop = "",
  ) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-css-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries({ ...APP, ...files })) {
        if (drop !== "" && f.startsWith(drop)) continue;
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const app = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build", ...entry], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      // no CSS of the server's
      expect(readdirSync(join(app, "dist")).filter((f) => f.endsWith(".css"))).toEqual([]);
      const port = freePort();
      server = Bun.spawn([process.execPath, join(app, "dist/server.js")], { env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      const deadline = Date.now() + 10000;
      while (!(await reachable(base + "/")) && Date.now() < deadline) await Bun.sleep(50);
      await check({ dir: join(app, "dist/client"), base, page: async (path) => (await fetch(base + path)).text() });
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }
  test("fk build: an image a route's CSS names is found from any page (its URL absolute in the CSS written in the page), and one under Bun's 128 kB a file of its own", async () => {
    // (large enough for Bun to write it as a file: up to 128 kB it writes it into the CSS, as a data: URL)
    const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(140 * 1024, 7)]);
    await built(
      {
        "app/routes/global.css": '.hero { background-image: url("./hero.png") }\n.card-bg { background-image: url("./card.jpg") }\n',
        "app/routes/hero.png": png as unknown as string,
        "app/routes/card.jpg": Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(100 * 1024, 9)]) as unknown as string, "app/routes/blog/post.tsx": 'export default () => <div class="hero">post</div>;\n' },
      async ({ base, page }) => {
        const post = await page("/blog/post");
        const url = /background-image:url\(([^)]+)\)/.exec(post)?.[1]?.replace(/["']/g, "");
        // (relative, a page at /blog/post would have asked for /blog/hero-….png)
        expect(url).toMatch(/^\/hero-[a-z0-9]+\.png$/);
        // an image Bun wrote into the CSS (under 128 kB): taken out, a file of its own, not in the page
        expect(post).not.toContain("data:image/jpeg");
        const card = /\.card-bg\{background-image:url\("?([^")]+)"?\)/.exec(post)?.[1];
        expect(card).toMatch(/^\/_fk\/asset\/image-[a-z0-9]+\.jpg$/);
        expect((await fetch(base + card)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        const res = await fetch(base + url);
        expect(res.status).toBe(200);
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(png));
      },
    );
  }, 60000);

  test("fk build: a route's CSS past 4 kB gzip is linked to its file (kept by the browser for every page), in the chain's order; the router counts it on the page", async () => {
    // (a large stylesheet: a font's hundreds of @font-face, a large Tailwind; here 400 distinct rules)
    const big = Array.from({ length: 400 }, (_, i) => `.r${i} { margin: ${i}px ${(i * 7) % 13}px; color: #${((i * 2654435761) >>> 8).toString(16).padStart(6, "0").slice(0, 6)}; }`).join("\n");
    await built({ "app/routes/global.css": "body { font-family: sans-serif }\n" + big }, async ({ dir, base, page }) => {
      const home = await page("/");
      const link = /<link rel="stylesheet" href="([^"]+\.css)">/.exec(home)?.[1];
      expect(link).toBeDefined();
      // linked before the page's own (small) CSS, written after it
      expect(home.indexOf(link!)).toBeLessThan(home.indexOf("<style>"));
      expect(home).not.toContain(".r399");
      expect(readFileSync(join(dir, link!.slice(1)), "utf8")).toContain(".r399");
      const res = await fetch(base + link);
      expect([res.status, res.headers.get("cache-control")]).toEqual([200, "public, max-age=31536000, immutable"]);
      // the router: the layout's CSS on the page, as a written one is (a navigation does not fetch it again)
      const [files, present] = JSON.parse(/<script type="application\/json" id="fk-css">([^<]*)<\/script>/.exec(home)![1]!) as [Record<string, string>, string[]];
      const layoutId = Object.entries(files).find(([, f]) => f === link)![0];
      expect(present).toContain(layoutId);
    });
  }, 60000);

  test("fk build: an @font-face's font a file of its own (not base64 in every page), its fallback fitted from its metrics, its regular face preloaded", async () => {
    const geist = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2"));
    const mono = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist-mono.woff2"));
    const css = `@font-face { font-family: Geist; src: url("./fonts/geist.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Geist Mono"; src: url("./fonts/geist-mono.woff2") format("woff2"); font-display: swap; }
@font-face { font-family: Geist; src: url("./fonts/geist.woff2") format("woff2"); font-style: italic; }
@font-face { font-family: Geist; src: url("./fonts/geist-cyrillic.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0400-045F; }
:root { --mono: "Geist Mono", monospace; }
body { font-family: Geist, system-ui, sans-serif; }
h1 { font: 700 2rem/1.2 Geist, sans-serif; }
`;
    // (a script's slice of it, another file: as a family split by unicode-range has)
    const cyrillic = Buffer.concat([geist, Buffer.from([0])]);
    await built({ "app/routes/global.css": css, "app/routes/fonts/geist.woff2": geist as unknown as string, "app/routes/fonts/geist-mono.woff2": mono as unknown as string, "app/routes/fonts/geist-cyrillic.woff2": cyrillic as unknown as string }, async ({ dir, base, page }) => {
      const home = await page("/");
      // the page carries no font: its CSS names the files
      expect(home).not.toContain("data:font");
      const cyr = readFileSync(join(dir, "..", "..", "routes", "fonts", "geist-cyrillic.woff2"));
      const all = readdirSync(join(dir, "_fk/font")).filter((f) => f.endsWith(".woff2")).sort();
      expect(all.length).toBe(3);
      // (the Cyrillic slice: written, never preloaded)
      const cyrFile = all.find((f) => new Uint8Array(readFileSync(join(dir, "_fk/font", f))).length === cyr.length)!;
      const files = all.filter((f) => f !== cyrFile);
      expect(files).toEqual([expect.stringMatching(/^geist-[a-z0-9]+\.woff2$/), expect.stringMatching(/^geist-mono-[a-z0-9]+\.woff2$/)]);
      // each family's fallbacks, fitted (Geist 2.8% wider than Arial and its twins, then Roboto's for Android; Geist Mono as
      // wide as Courier New), after it in each list
      expect(home).toMatch(/font-family:"Geist fallback";src:local\("Arial"\),local\("Helvetica"\),local\("Liberation Sans"\),local\("Arimo"\);size-adjust:102\.\d\d%;ascent-override:97\.\d\d%;descent-override:28\.\d\d%;line-gap-override:0\.00%/);
      expect(home).toContain('font-family:"Geist fallback android";src:local("Roboto")');
      expect(home).toContain('font-family:"Geist Mono fallback";src:local("Courier New"),local("Courier")');
      expect(home).toContain('font-family:Geist,"Geist fallback","Geist fallback android",system-ui');
      expect(home).toContain('--mono:"Geist Mono","Geist Mono fallback",monospace');
      expect(home).toMatch(/font:700 2rem\/1\.2 Geist,"Geist fallback","Geist fallback android",sans-serif/);
      // the Cyrillic slice's face (another script's) not in the head: in a stylesheet at the body's end, not holding
      // the first paint back; the Latin faces and the fallbacks in the head
      const head = home.slice(0, home.indexOf("</head>"));
      expect(head).not.toContain(cyrFile);
      const late = /<link rel="stylesheet" href="(\/_fk\/font\/late-[a-z0-9]+\.css)"><\/body>/.exec(home)?.[1];
      expect(late).toBeDefined();
      expect(readFileSync(join(dir, late!.slice(1)), "utf8")).toContain(cyrFile);
      expect((await fetch(base + late)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      // the regular faces preloaded (the italic one not, the Cyrillic slice not), each once
      const preloads = [...home.matchAll(/<link rel="preload" as="font" type="font\/woff2" crossorigin href="([^"]+)">/g)].map((m) => m[1]);
      expect(preloads).toEqual([`/_fk/font/${files[0]}`, `/_fk/font/${files[1]}`]);
      // sent as a built file: kept by the browser for good
      const res = await fetch(base + preloads[0]);
      expect([res.status, res.headers.get("cache-control"), res.headers.get("content-type")]).toEqual([200, "public, max-age=31536000, immutable", "font/woff2"]);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(geist));
    });
  }, 60000);

  test("fk build with routes/: CSS with `@view-transition { navigation: auto }` gets the router's navigations their view transitions", async () => {
    await built({ "app/routes/global.css": "body { font-family: sans-serif }\n@view-transition {\n  navigation: auto;\n}\n" }, async ({ dir, page }) => {
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("viewTransitions();");
      const js = readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      expect(js).toContain("startViewTransition");
      // its CSS reads no transition type: no code for one
      expect(js).not.toContain('add("layout")');
      // the rule reaches the page too: the browser's own, for a page load
      expect(await page("/")).toContain("@view-transition");
    });
    // in a stylesheet public/ has, linked by hand, reading the type `layout`: the layouts compared too
    await built({ "app/public/site.css": "@view-transition { navigation: auto }\n:active-view-transition-type(layout)::view-transition-old(root) { animation: none }\n" }, async ({ dir }) => {
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("viewTransitions(true, layoutTypes);");
      const js = readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      expect(js).toContain('add("layout")');
    });
  }, 60000);

  /** The <style> in a page's head (none: ""). */
  const headStyle = (page: string) => /<head>[^]*?<style>([^]*?)<\/style>[^]*?<\/head>/.exec(page)?.[1] ?? "";

  test("fk build with routes/: each page's head has its own CSS and its layouts'; each route file's CSS file for the next pages, none with every page's; one name for a class everywhere", async () => {
    // (rules enough for its file to be worth compressing)
    const rules = Array.from({ length: 20 }, (_, i) => `.r${i} { margin: ${i}px }\n`).join("");
    await built({ "app/routes/global.css": 'body { font-family: sans-serif }\n.quote::after { content: "</style><script>x()</script>" }\n' + rules, "app/routes/error.tsx": "export default () => <h1>gone</h1>;\n" }, async ({ dir, page, base }) => {
      // a CSS file per route file with CSS, for the navigations to it: none with every page's
      const css = readdirSync(dir).filter((f) => f.endsWith(".css"));
      const sheets = css.map((f) => readFileSync(join(dir, f), "utf8"));
      expect(sheets.some((t) => t.includes("post_") && t.includes("card_"))).toBe(false);
      const home = await page("/");
      // which file is each route file's, and which the page has written in it
      const map = (html: string) => JSON.parse(/<script type="application\/json" id="fk-css">([^<]*)<\/script>/.exec(html)![1]!) as [Record<string, string>, string[]];
      const [files, inHome] = map(home);
      // an app with CSS: the client links the next pages' files
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("styles: routeStyles");
      // its CSS does not ask for view transitions: no code for them
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).not.toContain("viewTransitions");
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) expect(readFileSync(join(dir, f), "utf8")).not.toContain("startViewTransition");
      expect(Object.values(files).map((u) => u.slice(1)).sort()).toEqual([...css].sort());
      const text = (id: string) => readFileSync(join(dir, files[id]!), "utf8");
      // the home's: the layout's and its own (with the card's module)
      expect(inHome).toHaveLength(2);
      expect(inHome.some((id) => text(id).includes("body{font-family:sans-serif}"))).toBe(true);
      expect(inHome.some((id) => text(id).includes("card_"))).toBe(true);
      const postsId = Object.keys(files).find((id) => text(id).includes("post_"))!;
      const sheet = text(postsId);
      const [card, title] = classes(home) as [string, string];
      expect(card).toMatch(/^card_[\w-]+$/);
      expect(title).toMatch(/^base_[\w-]+ title_[\w-]+$/);
      // the home's head: the layout's global CSS and the card's module, not the posts' module
      const style = headStyle(home);
      for (const name of [card, ...title.split(" ")]) expect(style).toContain(`.${name}{`);
      expect(style).toContain("body{font-family:sans-serif}");
      expect(style).not.toContain("post_");
      // a </style> in the CSS cannot end the element (escaped: CSS reads it the same)
      expect(style).toContain('content:"<\\/style><script>x()</script>"');
      expect(home.match(/<\/style>/g)).toHaveLength(1);
      // no stylesheet linked: the next pages' CSS comes with them
      expect(links(home)).toEqual([]);
      expect(home).toMatch(/<\/script><\/body><\/html>$/);
      expect(sheet).toMatch(/\.post_[\w-]+\{/);
      expect(sheet).not.toContain(card);
      // the browser's code names them as the server did (hydration)
      const scripts = readdirSync(dir).filter((f) => f.endsWith(".js"));
      expect(scripts.some((f) => readFileSync(join(dir, f), "utf8").includes(`"${card}"`))).toBe(true);
      const layoutId = inHome.find((id) => text(id).includes("body{"))!;
      const res = await fetch(base + files[layoutId], { headers: { "accept-encoding": "br" } });
      expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("content-type")).toStartWith("text/css");
      expect(res.headers.get("content-encoding")).toBe("br");
      // a static page: its own module and the layout's, not the card's
      const posts = await page("/posts");
      const postStyle = headStyle(posts);
      expect(postStyle).toContain(`.${classes(posts)[0]}{`);
      expect(postStyle).toContain("body{font-family:sans-serif}");
      expect(postStyle).not.toContain(card);
      expect(links(posts)).toEqual([]);
      expect(map(posts)[1]).toContain(postsId);
      expect(map(posts)[1]).not.toContain(inHome.find((id) => text(id).includes("card_")));
      // no page there: its error page's, inside the root layout
      const missing = headStyle(await page("/nothing"));
      expect(missing).toContain("body{font-family:sans-serif}");
      expect(missing).not.toContain(card);
      // the scripts each page needs, named in its head: fetched side by side, not each once the one before has loaded
      const preloads = (html: string) => [...html.matchAll(/<link rel="preload" as="script" crossorigin href="([^"]+)">/g)].map((m) => m[1]!);
      const homeJs = preloads(home);
      const postsJs = preloads(posts);
      const entry = /<script type="module" src="([^"]+)">/.exec(home)![1]!;
      expect(homeJs[0]).toBe(entry);
      expect(postsJs[0]).toBe(entry);
      for (const u of [...homeJs, ...postsJs]) expect(existsSync(join(dir, u))).toBe(true);
      // the same entry and layout, each its own page's chunk; every one once
      expect(new Set(homeJs).size).toBe(homeJs.length);
      const own = (a: string[], b: string[]) => a.filter((u) => !b.includes(u));
      expect(own(homeJs, postsJs)).toHaveLength(1);
      expect(own(postsJs, homeJs)).toHaveLength(1);
      expect(readFileSync(join(dir, own(homeJs, postsJs)[0]!), "utf8")).toContain(card);
      // in the head, before the page
      expect(home.indexOf('rel="preload"')).toBeLessThan(home.indexOf("</head>"));
    });
  }, 60000);

  // a server of its own (no routes/): the client's CSS as one stylesheet
  const OWN: Record<string, string> = {
    "app/server.tsx": `import { renderToResponse } from "fk/server";
import { App } from "./App";
export default (request: Request) => renderToResponse(() => <App />, { request });
`,
    "app/client.tsx": `import { hydrate } from "fk";
import { App } from "./App";
hydrate(() => <App />);
`,
    "app/App.tsx": `import "./routes/global.css";
import { Card } from "./components/card";
export const App = () => <Card title="home" />;
`,
  };

  test("fk build server.tsx: a small stylesheet (4 kB gzip at most) is written in each page's head, a larger one is a file each page links", async () => {
    await built(OWN, async ({ dir, page }) => {
      expect(readdirSync(dir).filter((f) => f.endsWith(".css"))).toEqual([]);
      const home = await page("/");
      expect(links(home)).toEqual([]);
      const [card] = classes(home) as [string];
      expect(headStyle(home)).toContain(`.${card}{`);
      expect(headStyle(home)).toContain("body{font-family:sans-serif}");
      // the client's script named in the head too
      const entry = /<script type="module" src="([^"]+)">/.exec(home)![1]!;
      expect(home).toContain(`<link rel="preload" as="script" crossorigin href="${entry}"></head>`);
    }, ["server.tsx"], "app/routes/layout");
    // ~6 kB gzip of rules, every one its own
    let big = "";
    for (let i = 0, x = 7; i < 400; i++) big += `.r${i} { color: #${(x = (x * 48271) % 2147483647).toString(16).slice(-6).padStart(6, "0")}; margin: ${x % 97}px ${x % 89}px }\n`;
    await built({ ...OWN, "app/routes/global.css": big }, async ({ dir, page }) => {
      const css = readdirSync(dir).filter((f) => f.endsWith(".css"));
      expect(css).toHaveLength(1);
      expect(Bun.gzipSync(readFileSync(join(dir, css[0]!))).length).toBeGreaterThan(4096);
      const home = await page("/");
      expect(home).toMatch(new RegExp(`<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/${css[0]!.replace(".", "\\.")}"><link rel="preload" as="script" crossorigin href="[^"]+"></head>`));
      expect(home).not.toContain("<style>");
    }, ["server.tsx"], "app/routes/layout");
  }, 60000);

  test("fk build server.tsx: a font's faces for other scripts at each page's end, its Latin face and fallbacks in the head (written or linked)", async () => {
    const geist = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2"));
    // (a Chinese slice of it, another file: as a font split by unicode-range has)
    const han = Buffer.concat([geist, Buffer.from([0])]);
    const css = `@font-face { font-family: Noto; src: url("./fonts/latin.woff2") format("woff2"); unicode-range: U+0000-00FF; }
@font-face { font-family: Noto; src: url("./fonts/han.woff2") format("woff2"); unicode-range: U+4E00-9FFF; }
body { font-family: Noto, sans-serif; }
`;
    const fonts = { "app/routes/fonts/latin.woff2": geist as unknown as string, "app/routes/fonts/han.woff2": han as unknown as string };
    const hanFile = (dir: string) => readdirSync(join(dir, "_fk/font")).find((f) => f.endsWith(".woff2") && readFileSync(join(dir, "_fk/font", f)).length === han.length)!;
    const check = async (dir: string, base: string, home: string) => {
      const head = home.slice(0, home.indexOf("</head>"));
      const file = hanFile(dir);
      // the Chinese face not in the head (the Latin one and its fallbacks there: written, or in its file below)
      expect(head).not.toContain(file);
      const late = /<link rel="stylesheet" href="(\/_fk\/font\/late-[a-z0-9]+\.css)"><\/body>/.exec(home)?.[1];
      expect(late).toBeDefined();
      expect(readFileSync(join(dir, late!.slice(1)), "utf8")).toContain(file);
      expect((await fetch(base + late)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      return head;
    };
    // small: written in the head
    await built({ ...OWN, "app/routes/global.css": css, ...fonts }, async ({ dir, base, page }) => {
      const head = await check(dir, base, await page("/"));
      expect(head).toContain("<style>");
      expect(head).toContain('font-family:"Noto fallback"');
    }, ["server.tsx"], "app/routes/layout");
    // past 4 kB gzip: what is left linked in the head, a file of its own without the Chinese face
    let big = "";
    for (let i = 0, x = 7; i < 400; i++) big += `.r${i} { color: #${(x = (x * 48271) % 2147483647).toString(16).slice(-6).padStart(6, "0")}; margin: ${x % 97}px ${x % 89}px }\n`;
    await built({ ...OWN, "app/routes/global.css": css + big, ...fonts }, async ({ dir, base, page }) => {
      const home = await page("/");
      const head = await check(dir, base, home);
      const link = /<link rel="stylesheet" href="(\/_fk\/font\/critical-[a-z0-9]+\.css)">/.exec(head)?.[1];
      expect(link).toBeDefined();
      const critical = readFileSync(join(dir, link!.slice(1)), "utf8");
      expect(critical).toContain(".r399");
      expect(critical).not.toContain(hanFile(dir));
      expect(critical).toContain('font-family:"Noto fallback"');
      expect(head).not.toContain("<style>");
    }, ["server.tsx"], "app/routes/layout");
  }, 60000);

  test("fk dev: the head links Bun's dev server's CSS, the server has the names; a class added to a module is there on the next page", async () => {
    const d = await devApp(APP, "app");
    try {
      const page = await (await fetch(d.base + "/")).text();
      const sheets = links(page);
      expect(sheets.length).toBeGreaterThan(0);
      expect(page).toMatch(/<head>.*<link rel="stylesheet" href="\/_bun\/asset\/[^"]+\.css">.*<\/head>/);
      const css = (await Promise.all(sheets.map(async (h) => (await fetch(d.base + h)).text()))).join("\n");
      const [card, title] = classes(page) as [string, string];
      for (const name of [card, ...title.split(" ")]) expect(css).toContain(`.${name} {`);
      // the browser's bundle has the names too, the server's (Bun's dev server drops a CSS module's
      // JavaScript: `s` was a binding never declared, a ReferenceError on hydrating)
      const scripts = [...page.matchAll(/src="(\/_bun\/client\/[^"]+\.js)"/g)].map((m) => m[1]!);
      const client = (await Promise.all(scripts.map(async (s) => (await fetch(d.base + s)).text()))).join("\n");
      expect(client).not.toContain("import_card_module");
      expect(client).toContain(JSON.stringify(card));
      expect(client).toContain(JSON.stringify(title));
      // the class used before it exists (undefined), then written into the module alone
      d.write("app/components/card.tsx", APP["app/components/card.tsx"]!.replace("class={s.card}", "class={`${s.card} ${s.wide}`}"));
      for (let i = 0; i < 100 && !classes(await (await fetch(d.base + "/")).text())[0]!.includes("undefined"); i++) await Bun.sleep(50);
      d.write("app/components/card.module.css", APP["app/components/card.module.css"] + ".wide { width: 100% }\n");
      let now = "";
      for (let i = 0; i < 100 && !/ wide_[\w-]+$/.test((now = classes(await (await fetch(d.base + "/")).text())[0]!)); i++) await Bun.sleep(50);
      expect(now).toBe(`${card} ${card.replace("card_", "wide_")}`);
    } finally {
      await d.stop();
    }
  }, 60000);
});

describe("the app's own Bun plugins (bunfig.toml): Tailwind", () => {
  /** An app in routes/ with `files`, built: its folder and the build's result. */
  async function built(files: Record<string, string>, run: (dir: string, b: { exitCode: number; stderr: string }) => void | Promise<void>) {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-plugins-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(dir, f, ".."), { recursive: true });
        writeFileSync(join(dir, f), text);
      }
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      await run(dir, { exitCode: b.exitCode, stderr: b.stderr.toString() });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const PAGE = 'import "./app.css";\nexport default () => <h1 class="title">hi</h1>;\n';
  const clientCss = (dir: string) => readdirSync(join(dir, "dist/client")).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dir, "dist/client", f), "utf8")).join("");

  test("bunfig.toml's [serve.static] plugins run in fk build, after fk's own", async () => {
    await built(
      {
        "bunfig.toml": '[serve.static]\nplugins = ["fk/plugin", "./css-plugin.ts"]\n',
        // a plugin of the app's: what Tailwind's does, CSS written into the app's
        "css-plugin.ts":
          'export default { name: "css", setup(build: any) { build.onLoad({ filter: /app\\.css$/ }, async ({ path }: any) => ({ contents: (await Bun.file(path).text()) + ".from-plugin{color:red}", loader: "css" })); } };\n',
        "routes/app.css": ".title{font-weight:700}\n",
        "routes/index.tsx": PAGE,
      },
      (dir, b) => {
        expect(b.stderr).toBe("");
        expect(b.exitCode).toBe(0);
        expect(clientCss(dir)).toContain(".from-plugin");
        expect(clientCss(dir)).toContain(".title");
      },
    );
  }, 60000);

  test("Tailwind imported with no plugin to make its classes: the build stops, saying what to add", async () => {
    await built({ "routes/app.css": '@import "tailwindcss";\n', "routes/index.tsx": PAGE }, (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain("routes/app.css imports Tailwind, but no plugin makes its classes");
      expect(b.stderr).toContain("bun add -d bun-plugin-tailwind");
      expect(b.stderr).toContain('plugins = ["bun-plugin-tailwind"]');
    });
  }, 60000);

  test("a plugin not installed, or not a plugin: the build says which", async () => {
    await built({ "bunfig.toml": '[serve.static]\nplugins = ["bun-plugin-nowhere"]\n', "routes/index.tsx": PAGE.replace('import "./app.css";\n', "") }, (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain('fk expected "bun-plugin-nowhere" installed');
      expect(b.stderr).toContain("bun add -d bun-plugin-nowhere");
    });
    await built({ "bunfig.toml": '[serve.static]\nplugins = ["./not-one.ts"]\n', "not-one.ts": "export default 42;\n", "routes/index.tsx": PAGE.replace('import "./app.css";\n', "") }, (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain("to export a Bun plugin (a { name, setup } object) and found number");
    });
  }, 60000);
});

describe("fk build: pages compressed per request", () => {
  const APP: Record<string, string> = {
    "routes/index.tsx": `export default () => <main><h1>Home</h1><p>${"words of a page ".repeat(200)}</p></main>;\n`,
    "routes/small.tsx": "export default () => <h1>Small</h1>;\n",
    // CSS in every page's start, with characters of more than a byte
    "routes/style.css": '.arrow::after { content: "→ ünïcødé ✓" }\n',
    "routes/layout.tsx": 'import "./style.css";\nexport default (p: { children?: unknown }) => <div>{p.children}</div>;\n',
    "routes/other.tsx": `export default () => <main><h1>Other</h1><p>${"other words ".repeat(200)}</p></main>;\n`,
    // the shell at once, the boundary 400 ms later
    "routes/slow.tsx": `import { resource, Suspense } from "fk";
const Late = () => {
  const r = resource(() => new Promise<string>((ok) => setTimeout(() => ok("late part"), 400)));
  return <p>{r.value}</p>;
};
export default () => (
  <main>
    <h1>Shell</h1>
    <p>${"words of the shell ".repeat(100)}</p>
    <Suspense fallback={<p>waiting</p>}><Late /></Suspense>
  </main>
);
`,
  };

  test("a page of 1,400 bytes or more (more than a packet) is gzipped for a browser that takes it, a smaller one sent as it is; a streamed page's shell arrives before its boundary", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-gzip-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries(APP)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      const port = freePort();
      server = Bun.spawn([process.execPath, join(top, "dist/server.js")], { env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      const deadline = Date.now() + 10000;
      while (!(await reachable(base + "/")) && Date.now() < deadline) await Bun.sleep(50);
      const raw = (path: string, encoding = "gzip, deflate, br") => fetch(base + path, { headers: { "accept-encoding": encoding }, decompress: false } as RequestInit);

      // the page: gzipped, the same markup as sent to a client that takes none
      const plain = await (await raw("/", "identity")).text();
      expect(plain.length).toBeGreaterThan(1400);
      const home = await raw("/");
      expect(home.headers.get("content-encoding")).toBe("gzip");
      expect(home.headers.get("vary")).toContain("accept-encoding");
      const zipped = new Uint8Array(await home.arrayBuffer());
      expect(zipped.length).toBeLessThan(plain.length / 4);
      expect(new TextDecoder().decode(gunzipSync(zipped))).toBe(plain);
      // its start (the head and its CSS) compressed once, the rest per request: the same page again, another page
      expect(plain).toContain("→ ünïcødé ✓");
      for (const path of ["/", "/other", "/", "/other"]) {
        const want = await (await raw(path, "identity")).text();
        const got = await raw(path);
        expect(got.headers.get("content-encoding")).toBe("gzip");
        expect(new TextDecoder().decode(gunzipSync(new Uint8Array(await got.arrayBuffer())))).toBe(want);
      }
      // a small page: as it is
      const small = await raw("/small");
      expect(small.headers.get("content-encoding")).toBeNull();
      expect(await small.text()).toContain("<h1>Small</h1>");

      // streamed: the shell readable before the boundary has loaded
      const t0 = performance.now();
      const slow = await raw("/slow");
      expect(slow.headers.get("content-encoding")).toBe("gzip");
      const reader = slow.body!.getReader();
      const parts: Uint8Array[] = [];
      let early = "";
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        parts.push(r.value);
        if (performance.now() - t0 < 300) early = new TextDecoder().decode(gunzipSync(Buffer.concat(parts), { finishFlush: zlibConstants.Z_SYNC_FLUSH }));
      }
      expect(early).toContain("<h1>Shell</h1>");
      expect(early).toContain("waiting");
      expect(early).not.toContain("late part");
      expect(new TextDecoder().decode(gunzipSync(Buffer.concat(parts)))).toContain("late part");
      expect(performance.now() - t0).toBeGreaterThan(380);
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);
});

describe("error pages: error.tsx", () => {
  const APP: Record<string, string> = {
    "routes/layout.tsx": `export default (p: { children?: unknown }) => <div class="site"><header>blog</header>{p.children}</div>;
`,
    "routes/error.tsx": `import type { ErrorProps } from "fk/routes";
export default (p: ErrorProps<{ message: string }>) => <section><title>{"Error " + p.status}</title><h1>{p.status}</h1><p>{p.body?.message ?? "none"}</p></section>;
`,
    "routes/index.tsx": `export default () => <h1>Home</h1>;
`,
    "routes/posts/[slug].tsx": `import { error, type LoadArgs, type PageProps } from "fk/routes";
export const load = ({ params }: LoadArgs<"/posts/[slug]">) => {
  if (params.slug === "missing") throw error({ message: "No such post" }, 404);
  if (params.slug === "boom") throw new Error("the database is down");
  return { title: params.slug };
};
export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
`,
    "routes/status.tsx": `import { Status } from "fk";
export default () => <><Status code={404} /><h1>gone</h1></>;
`,
    "routes/old.tsx": `import { Navigate } from "fk/router";
export default () => <Navigate href="/" />;
`,
    "routes/admin/middleware.ts": `import { error, type MiddlewareArgs } from "fk/routes";
export default ({ request }: MiddlewareArgs) => {
  if (!request.headers.get("cookie")?.includes("member")) throw error({ message: "Sign in" }, 401);
};
`,
    "routes/admin/layout.tsx": `import type { PageProps } from "fk/routes";
export const load = () => ({ secret: "admin data" });
export default (p: PageProps<typeof load>) => <div class="admin"><p>{p.data.secret}</p>{p.children}</div>;
`,
    "routes/admin/error.tsx": `import type { ErrorProps } from "fk/routes";
export default (p: ErrorProps) => <p>admin error {p.status}</p>;
`,
    "routes/admin/index.tsx": `import { error, type LoadArgs } from "fk/routes";
export const load = ({ url }: LoadArgs) => {
  if (url.searchParams.has("deny")) throw error({ message: "no" }, 403);
  return {};
};
export default () => <p>dashboard</p>;
`,
  };
  const write = (top: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
  };
  const strip = (s: string) => s.replace(/<!--[^>]*-->/g, "");
  const app = (s: string) => strip(/<div id="app">([^]*?)(<script type="fk\/data">|<\/div><script)/.exec(s)?.[1] ?? s);

  test("fk build: the nearest error page in the layouts that ran, with the status and body; the page's data says which, for hydration", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-errors-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      write(top, APP);
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      const port = freePort();
      server = Bun.spawn([process.execPath, "dist/server.js"], { cwd: top, env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      const get = async (path: string, headers: Record<string, string> = {}) => {
        const r = await fetch(base + path, { headers });
        return { status: r.status, type: r.headers.get("content-type"), html: await r.text() };
      };
      const member = { cookie: "member=ada" };
      // a load's error(): its body, in the layout
      const missing = await get("/posts/missing");
      expect([missing.status, missing.type]).toEqual([404, "text/html; charset=utf-8"]);
      expect(app(missing.html)).toBe('<div class="site"><header>blog</header><section><h1>404</h1><p>No such post</p></section></div>');
      expect(missing.html).toContain("<title>Error 404</title>");
      expect(missing.html).toMatch(/<script type="fk\/data">\{"!":\{"at":"\d+","status":404,"body":\{"message":"No such post"\}\}\}<\/script>/);
      // an Error: a 500, its message in the server's log only
      const boom = await get("/posts/boom");
      expect(boom.status).toBe(500);
      expect(app(boom.html)).toContain("<h1>500</h1><p>none</p>");
      expect(boom.html).not.toContain("database");
      // a path no page takes: the nearest error page's 404
      const nope = await get("/a/b/c");
      expect([nope.status, app(nope.html)]).toEqual([404, '<div class="site"><header>blog</header><section><h1>404</h1><p>none</p></section></div>']);
      const deep = await get("/admin/zzz", member);
      expect([deep.status, app(deep.html)]).toEqual([404, '<div class="site"><header>blog</header><div class="admin"><p>admin data</p><p>admin error 404</p></div></div>']);
      // a page's load under a folder: the folder's error page, inside its layout
      const denied = await get("/admin?deny", member);
      expect([denied.status, app(denied.html)]).toEqual([403, '<div class="site"><header>blog</header><div class="admin"><p>admin data</p><p>admin error 403</p></div></div>']);
      // its middleware's: the error page above it, its layout not rendered (it guards it)
      for (const path of ["/admin", "/admin/zzz"]) {
        const shut = await get(path);
        expect([shut.status, app(shut.html)]).toEqual([401, '<div class="site"><header>blog</header><section><h1>401</h1><p>Sign in</p></section></div>']);
        expect(shut.html).not.toContain("admin data");
      }
      // a navigation's data for a layout around a path no page takes
      const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
      const id = (file: string) => [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith(file))![1]!;
      expect(await (await fetch(`${base}/admin/zzz`, { headers: { "x-fk-data": id("admin/layout.tsx"), ...member } })).json()).toEqual({ secret: "admin data" });
      // a <Status> or a <Navigate> rendered in routes/: a 500 that says it is the load's
      expect((await get("/status")).status).toBe(500);
      const moved = await fetch(`${base}/old`, { redirect: "manual" });
      expect([moved.status, moved.headers.get("location")]).toEqual([500, null]);
      server.kill();
      const log = await new Response(server.stderr as ReadableStream).text();
      expect(log).toContain("the database is down");
      expect(log).toContain("routes/status: <Status code={404} /> in routes/ is not read: give the status from the page's load, `return error(body, 404)`");
      expect(log).toContain('routes/old: <Navigate href="/" /> in routes/ is not followed on the server: redirect from the page\'s load, `return redirect("/")`');
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("fk dev: no error page, a plain page with the status; a server function called while a page renders, said once", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-errors-"));
    const files = { ...APP };
    delete files["routes/error.tsx"];
    delete files["routes/admin/error.tsx"];
    files["lib/things.ts"] = `import { server } from "fk/routes";
export const thing = server(async (n: number) => ({ n }));
`;
    files["routes/res.tsx"] = `import { resource } from "fk";
import { thing } from "../lib/things";
export default () => { const t = resource(() => thing(1)); return <p>{t.value?.n}</p>; };
`;
    files["routes/loaded.tsx"] = `import type { PageProps } from "fk/routes";
import { thing } from "../lib/things";
export const load = async () => (await thing(2)).data;
export default (p: PageProps<typeof load>) => <p>{p.data.n}</p>;
`;
    write(top, files);
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
      const missing = await fetch(`${base}/posts/missing`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toContain("<title>404 Not Found</title></head><body><h1>404 Not Found</h1></body>");
      expect((await fetch(`${base}/admin`)).status).toBe(401);
      expect(strip(await (await fetch(`${base}/loaded`)).text())).toContain("<p>2</p>");
      expect(strip(await (await fetch(`${base}/res`)).text())).toContain("<p>1</p>");
      await fetch(`${base}/res`);
      proc.kill();
      const err = await new Response(proc.stderr).text();
      expect(err.split("thing() (lib/things.ts) is called while a page renders on the server").length - 1).toBe(1);
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);
});

describe("fk dev: the error overlay", () => {
  const write = (top: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
  };
  const APP: Record<string, string> = {
    "routes/index.tsx": "export default () => <h1>Home</h1>;\n",
    "routes/boom.tsx": 'export const load = () => {\n  throw new Error("the database is down");\n};\nexport default () => <h1>never</h1>;\n',
  };
  /** fk dev in a new app; its live channel's messages as they come. */
  async function devApp(files: Record<string, string>, run: (base: string, top: string, live: () => Promise<string[]>) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-overlay-"));
    write(top, files);
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    const ctl = new AbortController();
    try {
      for (let i = 0; i < 300 && !(await fetch(`${base}/__fk/live`, { method: "HEAD" }).then((r) => r.status === 204, () => false)); i++) await Bun.sleep(50);
      const messages: string[] = [];
      const stream = await fetch(`${base}/__fk/live`, { signal: ctl.signal });
      (async () => {
        const reader = stream.body!.getReader();
        let rest = "";
        for (;;) {
          const r = await reader.read().catch(() => ({ done: true, value: undefined }));
          if (r.done) return;
          rest += new TextDecoder().decode(r.value);
          const parts = rest.split("\n\n");
          rest = parts.pop()!;
          for (const p of parts) if (p.startsWith("data: ")) messages.push(p.slice(6));
        }
      })();
      await run(base, top, async () => messages);
    } finally {
      ctl.abort();
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }
  const sent = (html: string) => {
    const m = /<script type="application\/json" id="fk-error">(.*?)<\/script>/.exec(html);
    return m === null ? null : JSON.parse(m[1]!);
  };
  // (a restart of fk dev can take seconds on a slow CI runner: wait up to 20 s, and say what never came)
  const until = async (f: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 400; i++) {
      if (await f()) return;
      await Bun.sleep(50);
    }
    throw new Error(`fk dev: ${what} within 20 s`);
  };

  test("a page whose load throws carries its error for the overlay: fk's message, the file and line, the code around it; a page that renders, none", async () => {
    await devApp(APP, async (base) => {
      const res = await fetch(`${base}/boom`);
      expect(res.status).toBe(500);
      const html = await res.text();
      const e = sent(html);
      expect(e).toMatchObject({ kind: "request", title: "Server error", where: "GET /boom", message: "the database is down", file: "routes/boom.tsx", line: 2 });
      expect(e.frame.find((l: { at?: boolean }) => l.at).text).toBe('  throw new Error("the database is down");');
      expect(e.stack.filter((f: { app: boolean }) => f.app)[0].file).toBe("routes/boom.tsx");
      // the overlay's script, and a JSON that cannot end its element early
      expect(html).toContain("fk-error-overlay");
      expect(sent(await (await fetch(`${base}/`)).text())).toBeNull();
    });
  }, 60000);

  test("a navigation's data that fails reaches the open pages on the live channel", async () => {
    await devApp(APP, async (base, top, live) => {
      const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
      const id = [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith("boom.tsx"))![1]!;
      await fetch(`${base}/boom`, { headers: { "x-fk-data": id } });
      await until(async () => (await live()).some((m) => m.startsWith("error ")), "no error reached the live channel");
      const e = JSON.parse((await live()).find((m) => m.startsWith("error "))!.slice(6));
      expect(e).toMatchObject({ kind: "request", where: "GET /boom", message: "the database is down", file: "routes/boom.tsx" });
    });
  }, 60000);

  test("a route file added with an error: fk dev stays up, every page shows why, and the save that fixes it serves the app", async () => {
    await devApp(APP, async (base, top, live) => {
      writeFileSync(join(top, "routes/api.ts"), "export const GET = () => ({ ok: true }\n");
      // (a route added restarts the server; it answers again, with the error)
      let e: { kind: string; file?: string } | null = null;
      await until(async () => (e = sent(await fetch(`${base}/`).then((r) => r.text(), () => ""))) !== null, "/ did not carry the load error");
      expect(e).toMatchObject({ kind: "load", title: "The server's code failed to load", file: "routes/api.ts" });
      writeFileSync(join(top, "routes/api.ts"), "export const GET = () => ({ ok: true });\n");
      // (until the server that loaded it answers: during its restart, a 200 can still be a page)
      await until(async () => (await fetch(`${base}/api`).then((r) => (r.ok ? r.headers.get("content-type") : null), () => null))?.includes("json") === true, "/api did not answer with JSON");
      expect(await (await fetch(`${base}/api`)).json()).toEqual({ ok: true });
      expect(sent(await (await fetch(`${base}/`)).text())).toBeNull();
    });
  }, 90000);

  test("a route added whose import fails to load (a wrong named import): the save that fixes the imported file serves the app (#43)", async () => {
    await devApp(APP, async (base, top) => {
      mkdirSync(join(top, "lib"), { recursive: true });
      writeFileSync(join(top, "lib/likes.ts"), 'import { nothing } from "fk/routes";\nexport const likes = () => String(nothing ?? 3);\n');
      writeFileSync(join(top, "routes/likes.tsx"), 'import { likes } from "../lib/likes";\nexport default () => <p id="likes">{likes()}</p>;\n');
      await until(async () => (await fetch(`${base}/`).then((r) => r.status, () => 0)) === 500, "/ did not answer 500");
      writeFileSync(join(top, "lib/likes.ts"), "export const likes = () => String(3);\n");
      await until(async () => (await fetch(`${base}/likes`).then((r) => (r.ok ? r.text() : ""), () => "")).includes('<p id="likes">3</p>'), "/likes did not answer once fixed");
      expect((await fetch(`${base}/`)).status).toBe(200);
    });
  }, 90000);

  test("fk build: none of it in the server or the browser", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-overlay-"));
    try {
      write(top, APP);
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const server = readFileSync(join(top, "dist/server.js"), "utf8");
      expect(server).not.toContain("fk.devError");
      expect(server).not.toContain("fk-error-overlay");
      expect(server).not.toContain('id="fk-error"');
      const client = readdirSync(join(top, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(top, "dist/client", f), "utf8")).join("");
      expect(client).not.toContain("fk-error-overlay");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);
});

describe("environment variables", () => {
  const ENV_APP: Record<string, string> = {
    "app/.env": "PUBLIC_SITE=My site\nDATABASE_URL=postgres://ENV-SECRET\n",
    "app/lib/db.ts": 'export const dbUrl = () => "db:" + process.env.DATABASE_URL;\n',
    "app/routes/unset.tsx": "export default () => <p id=\"unset\">{process.env.PUBLIC_NOT_SET ?? \"none\"}</p>;\n",
    "app/routes/index.tsx":
      'import { dbUrl } from "../lib/db";\nexport const load = () => ({ db: dbUrl() });\n' +
      "// process.env.IN_A_COMMENT, and in a string below: not reads\n" +
      'export default (p: { data: { db: string } }) => <main title="process.env.IN_A_STRING"><p id="site">{process.env.PUBLIC_SITE}</p><p id="db">{p.data.db}</p><p id="mode">{process.env.NODE_ENV}</p></main>;\n',
  };
  async function envApp(files: Record<string, string>, run: (app: string) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-env-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      await run(join(top, "app"));
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  // (the app's .env only: none of this process's own)
  const env = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PUBLIC_") && k !== "DATABASE_URL"));

  test("fk build: PUBLIC_ variables written into the browser's bundle and the server's, the others read by the server when it runs", async () => {
    await envApp(ENV_APP, async (app) => {
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, env: env(), stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      const client = readdirSync(join(app, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(app, "dist/client", f), "utf8")).join("\n");
      expect(client).toContain("My site");
      expect(client).not.toContain("ENV-SECRET");
      expect(client).not.toContain("DATABASE_URL");
      // (a string in the page is not a read)
      expect(client).not.toMatch(/process\.env\.(?!IN_A_STRING)/);
      // a route file with a load: NODE_ENV the build's, not the process's (this test runs with "test")
      expect(client).toContain('"production"');
      expect(client).not.toContain('"test"');
      const server = readFileSync(join(app, "dist/server.js"), "utf8");
      expect(server).toContain("My site");
      expect(server).not.toContain("ENV-SECRET");
      // run elsewhere, with another secret: the server's is the one it runs with
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(app, "dist/server.js")], {
        cwd: tmpdir(),
        env: { ...env(), PORT: String(port), HOST: "localhost", DATABASE_URL: "postgres://RUNTIME", PUBLIC_SITE: "not this one", PUBLIC_NOT_SET: "not this one" },
        stdout: "pipe",
        stderr: "pipe",
      });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        const page = await (await fetch(`${base}/`)).text();
        expect(page).toContain('<p id="site">My site</p>');
        expect(page).toContain('<p id="db">db:postgres://RUNTIME</p>');
        expect(page).toContain('<p id="mode">production</p>');
        // a PUBLIC_ variable not set at the build: undefined, in both (the server's not read when it runs)
        expect(client).not.toContain("PUBLIC_NOT_SET");
        expect(await (await fetch(`${base}/unset`)).text()).toContain('<p id="unset">none</p>');
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("fk build: any other read in code that runs in the browser is a build error naming the variable, where it is and the fix", async () => {
    const fails = async (code: string, said: string[]) =>
      envApp({ ...ENV_APP, "app/routes/oops.tsx": code }, async (app) => {
        const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, env: env(), stdout: "pipe", stderr: "pipe" });
        expect(b.exitCode).toBe(1);
        const err = b.stderr.toString();
        for (const s of said) expect(err).toContain(s);
        expect(err).not.toContain("ENV-SECRET");
      });
    await fails("export default () => <p>{process.env.DATABASE_URL}</p>;\n", ["routes/oops.tsx:1: process.env.DATABASE_URL", "in the page's load or a server() function", "PUBLIC_DATABASE_URL"]);
    // a module the browser's code imports
    await fails('import { dbUrl } from "../lib/db";\nexport default () => <p>{dbUrl()}</p>;\n', ["lib/db.ts:1: process.env.DATABASE_URL"]);
    await fails("export default () => {\n  const { PUBLIC_SITE } = process.env;\n  return <p>{PUBLIC_SITE}</p>;\n};\n", ["routes/oops.tsx:2: process.env is read whole", "process.env.PUBLIC_NAME"]);
    await fails('export default () => <p>{process.env["PUBLIC_SITE"]}</p>;\n', ["routes/oops.tsx:1: process.env[…]", "written out"]);
    await fails("export default () => <p>{import.meta.env.PUBLIC_SITE}</p>;\n", ["import.meta.env.PUBLIC_SITE", "Write process.env.PUBLIC_SITE"]);
  }, 60000);
});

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
    // publish() from an endpoint: the room by its path
    "app/routes/announce.ts":
      'import { publish } from "fk/routes";\nexport const POST = async ({ request }: { request: Request }) => {\n  publish(`/chat/${new URL(request.url).searchParams.get("room") ?? "lobby"}/socket`, "chat", "announced: " + (await request.text()));\n  return { ok: true };\n};\n',
    // a room of a socket file deeper down: "a/b" is not the room "a%2Fb" of [room]
    "app/routes/chat/[room]/[sub]/socket.ts":
      'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/chat/[room]/[sub]/socket"> = { open(ws) { ws.subscribe("chat"); ws.send("sub"); } };\n',
    // a middleware's locals that are no plain data: a connection could not keep them on every platform
    "app/routes/rich/middleware.ts": "export default () => ({ since: new Date(0) });\n",
    "app/routes/rich/socket.ts": 'import type { Socket } from "fk/routes";\nexport const socket: Socket<"/rich/socket"> = { open(ws) { ws.send("rich"); } };\n',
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
    // a room's path as the browser opened it (encoded) and as written: one room; a segment's %2F is not a /
    const dan = await connect(`${ws}/chat/caf%C3%A9/socket?user=dan`);
    const eve = await connect(`${ws}/chat/a%2Fb/socket?user=eve`);
    const fay = await connect(`${ws}/chat/a/b/socket?user=fay`);
    if (dan === "failed" || eve === "failed" || fay === "failed") throw new Error("not connected");
    expect(await dan.next()).toBe("hi dan in café");
    expect(await eve.next()).toBe("hi eve in a/b");
    expect(await fay.next()).toBe("sub");
    for (const room of ["café", "caf%C3%A9"]) {
      expect((await fetch(`${base}/announce?room=${encodeURIComponent(room)}`, { method: "POST", body: room })).status).toBe(200);
      expect(await dan.next()).toBe("announced: " + room);
    }
    expect((await fetch(`${base}/announce?room=a/b`, { method: "POST", body: "deeper" })).status).toBe(200);
    expect(await fay.next()).toBe("announced: deeper");
    await Bun.sleep(100);
    expect(eve.seen()).toEqual([]);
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
      for (const f of ["routes/chat", "routes/announce.ts", "routes/rich"]) rmSync(join(app, f), { recursive: true, force: true });
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      expect(readFileSync(join(app, ".fk/server.ts"), "utf8")).not.toContain("handshakes");
      const built = readFileSync(join(app, "dist/server.js"), "utf8");
      expect(built).not.toContain("binaryType");
    });
  }, 60000);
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

describe("sessions", () => {
  const APP: Record<string, string> = {
    "app/routes/index.tsx": 'import { session } from "fk/routes";\nexport const load = () => ({ user: session().value?.user ?? "nobody" });\nexport default (p: { data: { user: string } }) => <p id="who">{p.data.user}</p>;\n',
    "app/routes/login.ts":
      'import { session } from "fk/routes";\nexport const POST = async ({ request }: { request: Request }) => {\n  const form = await request.formData();\n  session().set({ user: String(form.get("user")) }, form.has("remember") ? { maxAge: 2592000 } : undefined);\n  return { ok: true };\n};\n',
    "app/routes/me.ts": 'import { session } from "fk/routes";\nexport const GET = () => ({ user: session().value?.user ?? null });\n',
    "app/routes/logout.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().clear(), { ok: true });\n',
    "app/routes/big.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().set({ user: "x".repeat(5000) }), { ok: true });\n',
    "app/routes/prefs.ts": 'import { session } from "fk/routes";\nexport const POST = () => (session().update({ theme: "dark" }), { ok: true });\nexport const GET = () => session().value ?? null;\n',
  };
  // the data checked as it is read; two secrets, the first sealing
  // (secrets as long as fk takes: 32 characters or more)
  const OLD = "an old secret, long and random enough";
  const NEW = "a new secret, long and random enough";
  const COOKIE_CONFIG = 'import { sessions } from "fk/routes";\nexport default sessions({\n  secret: [process.env.KEY_NEW, process.env.KEY_OLD],\n  data: (raw) => {\n    const user = (raw as { user?: unknown }).user;\n    if (typeof user !== "string" || user === "drop") throw new Error("not a session");\n    return { user };\n  },\n});\n';
  const STORE_CONFIG = 'import { sessions, sqliteStore } from "fk/routes";\nexport default sessions<{ user: string }>({ store: sqliteStore("sessions.sqlite") });\n';
  // two seconds: renewed past one
  const SHORT_CONFIG = 'import { sessions } from "fk/routes";\nexport default sessions<{ user: string; theme?: string }>({ secret: "a secret of thirty-two characters or more", maxAge: 2 });\n';

  async function app(config: string | null, run: (dir: string) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-session-"));
    try {
      const files = { ...APP, ...(config === null ? {} : { "app/routes/session.ts": config }) };
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const dir = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      await run(dir);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  /** The built server with `env`; `stop` ends it. */
  async function serve(dir: string, env: Record<string, string | undefined>) {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, ...env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 100 && !(await reachable(`${base}/me`)); i++) await Bun.sleep(50);
    return { base, proc, stop: async () => (proc.kill(), await proc.exited) };
  }
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  /** The session cookie a response sets: its value and attributes. */
  const setCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("session=")) ?? "";
  const pair = (c: string) => c.split(";")[0]!;

  test("an encrypted cookie: set, read by a load and an endpoint, unreadable and unchangeable by hand, cleared; rotation; its size", async () => {
    await app(COOKIE_CONFIG, async (dir) => {
      // its type for every session(): the data function's
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('session: typeof import("../routes/session")["default"];');
      // routes/session.ts is not a page
      expect(readFileSync(join(dir, ".fk/server.ts"), "utf8")).toContain("configureSessions(sessions)");
      const s = await serve(dir, { KEY_OLD: OLD });
      try {
        const login = await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) });
        const c = setCookie(login);
        expect(c).toMatch(/^session=1\.[\w-]+; Path=\/; Max-Age=604800; HttpOnly; SameSite=Lax$/);
        // sealed: the data not in it
        expect(c).not.toContain("ada");
        const cookie = { cookie: pair(c) };
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        expect(await (await fetch(`${s.base}/`, { headers: cookie })).text()).toContain('<p id="who">ada</p>');
        // one character changed: no session
        const v = pair(c);
        const changed = v.slice(0, -2) + (v.at(-2) === "A" ? "B" : "A") + v.at(-1);
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: changed } })).json()).toEqual({ user: null });
        // "remember me": its own lifetime
        expect(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada", remember: "1" }) }))).toContain("Max-Age=2592000");
        // dropped by the data function
        const dropped = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "drop" }) })));
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: dropped } })).json()).toEqual({ user: null });
        // cleared: the cookie removed
        const out = setCookie(await fetch(`${s.base}/logout`, { method: "POST", headers: cookie }));
        expect(out).toContain("Max-Age=0");
        // too big for a cookie: an error that says what to do
        expect((await fetch(`${s.base}/big`, { method: "POST" })).status).toBe(500);
        await s.stop();
        expect(await new Response(s.proc.stderr).text()).toContain("too big for a cookie");
        // a new secret first, the old one still opening what it sealed
        const r = await serve(dir, { KEY_NEW: NEW, KEY_OLD: OLD });
        try {
          expect(await (await fetch(`${r.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        } finally {
          await r.stop();
        }
        // the old one gone: what it sealed opens no more
        const n = await serve(dir, { KEY_NEW: NEW });
        try {
          expect(await (await fetch(`${n.base}/me`, { headers: cookie })).json()).toEqual({ user: null });
        } finally {
          await n.stop();
        }
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("in production with the data in the cookie and no secret: an error saying what to set", async () => {
    await app(null, async (dir) => {
      const s = await serve(dir, { SESSION_SECRET: undefined });
      try {
        expect((await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) })).status).toBe(500);
      } finally {
        await s.stop();
      }
      expect(await new Response(s.proc.stderr).text()).toContain("fk expected SESSION_SECRET in the environment");
    });
  }, 60000);

  test("an app that never calls session(), with no socket: neither's code in its built server; one that calls it: the session's", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-plain-"));
    try {
      mkdirSync(join(top, "routes"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <p>hi</p>;\n");
      writeFileSync(join(top, "routes/api.ts"), 'export const GET = () => new Response("ok");\n');
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const generated = readFileSync(join(top, ".fk/server.ts"), "utf8");
      expect(generated).not.toContain("openSession");
      expect(generated).not.toContain("handshakes");
      const built = readFileSync(join(top, "dist/server.js"), "utf8");
      expect(built).not.toContain("aes-256-gcm");
      expect(built).not.toContain('"expected a WebSocket handshake",{status:400}');
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
    // no routes/session.ts: session() opens its cookie itself
    await app(null, async (dir) => {
      expect(readFileSync(join(dir, ".fk/server.ts"), "utf8")).not.toContain("openSession");
      expect(readFileSync(join(dir, "dist/server.js"), "utf8")).toContain("aes-256-gcm");
    });
  }, 60000);

  test("a store (SQLite): no secret needed, the cookie a random id, a session ended everywhere at once", async () => {
    await app(STORE_CONFIG, async (dir) => {
      const s = await serve(dir, { SESSION_SECRET: undefined });
      try {
        const c = setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) }));
        expect(c).toMatch(/^session=[\w-]{22}; /);
        expect(existsSync(join(dir, "sessions.sqlite"))).toBe(true);
        const cookie = { cookie: pair(c) };
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: "ada" });
        // a new sign-in: a new id, the old one gone
        const again = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", headers: cookie, body: form({ user: "bob" }) })));
        expect(again).not.toBe(pair(c));
        expect(await (await fetch(`${s.base}/me`, { headers: cookie })).json()).toEqual({ user: null });
        // signed out: the same cookie, replayed, opens nothing
        await fetch(`${s.base}/logout`, { method: "POST", headers: { cookie: again } });
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: again } })).json()).toEqual({ user: null });
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("a session in use lasts (renewed past half its lifetime, not before); update() keeps the other fields", async () => {
    await app(SHORT_CONFIG, async (dir) => {
      const s = await serve(dir, {});
      try {
        const c = pair(setCookie(await fetch(`${s.base}/login`, { method: "POST", body: form({ user: "ada" }) })));
        // fresh: read, not renewed
        const early = await fetch(`${s.base}/me`, { headers: { cookie: c } });
        expect(await early.json()).toEqual({ user: "ada" });
        expect(setCookie(early)).toBe("");
        await Bun.sleep(1200);
        // past half: renewed for its whole lifetime
        const late = await fetch(`${s.base}/me`, { headers: { cookie: c } });
        expect(await late.json()).toEqual({ user: "ada" });
        const renewed = setCookie(late);
        expect(renewed).toContain("Max-Age=2");
        await Bun.sleep(1200);
        // 2.4 s after the sign-in: the first cookie expired, the renewed one still good
        expect(await (await fetch(`${s.base}/me`, { headers: { cookie: c } })).json()).toEqual({ user: null });
        const now = { cookie: pair(renewed) };
        expect(await (await fetch(`${s.base}/me`, { headers: now })).json()).toEqual({ user: "ada" });
        // update: a field added, the others kept
        const updated = pair(setCookie(await fetch(`${s.base}/prefs`, { method: "POST", headers: now })));
        expect(await (await fetch(`${s.base}/prefs`, { headers: { cookie: updated } })).json()).toEqual({ user: "ada", theme: "dark" });
        // with no session, an error
        expect((await fetch(`${s.base}/prefs`, { method: "POST" })).status).toBe(500);
      } finally {
        await s.stop();
      }
    });
  }, 60000);

  test("routes/session.ts with the data in the cookie and no secret: the built server does not start, saying what to set", async () => {
    await app('import { sessions } from "fk/routes";\nexport default sessions({ maxAge: 3600 });\n', async (dir) => {
      const r = Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, SESSION_SECRET: undefined, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).not.toBe(0);
      expect(r.stderr.toString()).toContain("fk expected SESSION_SECRET in the environment");
    });
  }, 60000);

  test("a short secret (one of a rotation's, a store's too): the built server does not start, saying how long one is (#78)", async () => {
    await app('import { sessions } from "fk/routes";\nexport default sessions({ secret: [process.env.KEY_NEW, process.env.KEY_OLD] });\n', async (dir) => {
      const start = (env: Record<string, string>) => Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, ...env, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe", timeout: 3000 });
      for (const env of [{ KEY_NEW: "abc" }, { KEY_NEW: NEW, KEY_OLD: "old-secret" }] as Record<string, string>[]) {
        const r = start(env);
        expect(r.exitCode).not.toBe(0);
        expect(r.stderr.toString()).toContain("characters. fk expected a long random string, 32 characters or more (`openssl rand -base64 32`)");
      }
      // a long one: it starts (and runs until stopped)
      const ok = start({ KEY_NEW: NEW });
      expect(ok.stderr.toString()).not.toContain("fk expected a long random string");
    });
    await app('import { sessions, sqliteStore } from "fk/routes";\nexport default sessions({ store: sqliteStore(":memory:"), secret: "abc" });\n', async (dir) => {
      const r = Bun.spawnSync([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(freePort()) }, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).not.toBe(0);
      expect(r.stderr.toString()).toContain("session(): a secret of 3 characters. fk expected a long random string");
    });
  }, 60000);
});

describe("locales", () => {
  const APP: Record<string, string> = {
    "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"], timeZone: "UTC", origin: "https://acme.com" });\n',
    // one export per message; `unused` read by no page: never sent to a browser
    "app/messages/en.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Hello, ${name}`;\nexport const items = (n: number) => plural(n, { one: "1 item", other: `${n} items` });\nexport const unused = () => "NEVER_SENT_EN";\nexport const about = () => "About us";\n',
    "app/messages/pt.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Olá, ${name}`;\nexport const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} itens` });\nexport const unused = () => "NEVER_SENT_PT";\nexport const about = () => "Sobre nós";\n',
    // a static page: written once per locale
    "app/routes/about.tsx": 'import { prerender } from "fk/routes";\nimport { messages } from "fk/i18n";\nexport const paths = prerender();\nexport default () => <h1 id="about">{messages().about()}</h1>;\n',
    "app/routes/index.tsx":
      'import { href } from "fk/router";\nimport { alternate, format, locale, messages } from "fk/i18n";\n' +
      "export default () => {\n  const t = messages();\n  const other = locale() === \"en\" ? \"pt\" : \"en\";\n" +
      '  return (\n    <main>\n      <p id="hello">{t.hello("Ada")}</p>\n      <p id="items">{t.items(2)}</p>\n      <p id="date">{format.date(new Date(0), { dateStyle: "long" })}</p>\n      <a id="post" href={href("/posts/[slug]", { params: { slug: "x" } })}>post</a>\n      <a id="switch" href={alternate(other)} hreflang={other}>switch</a>\n    </main>\n  );\n};\n',
    "app/routes/posts/[slug].tsx":
      'import { type PageProps } from "fk/routes";\nimport { locale, messages } from "fk/i18n";\nexport const load = () => ({ l: locale(), m: messages().hello("load") });\nexport default (p: PageProps<typeof load>) => <p id="loaded">{p.data.l}: {p.data.m}</p>;\n',
  };
  async function app(files: Record<string, string>, run: (dir: string, build: { exitCode: number; stderr: Buffer }) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-i18n-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const dir = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      await run(dir, { exitCode: b.exitCode, stderr: b.stderr });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  const text = (html: string, id: string) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1];
  const attr = (html: string, id: string, name: string) => new RegExp(`id="${id}"[^>]*\\b${name}="([^"]*)"`).exec(html)?.[1] ?? new RegExp(`\\b${name}="([^"]*)"[^>]*id="${id}"`).exec(html)?.[1];

  test("the locale in the URL: its messages, plurals, dates, links and lang; the root sends a reader to theirs; hreflang; loads and data requests", async () => {
    await app(APP, async (dir, b) => {
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      // messages typed by the default locale's file
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('messages: typeof import("../messages/en");');
      // the browser's: a message no page reads is in no file; a locale's are never with another's
      const client = join(dir, "dist/client");
      const files = readdirSync(client).filter((f) => f.endsWith(".js"));
      const js = (f: string) => readFileSync(join(client, f), "utf8");
      expect(files.some((f) => js(f).includes("NEVER_SENT"))).toBe(false);
      const pt = files.filter((f) => js(f).includes("Olá"));
      expect(pt.length).toBeGreaterThan(0);
      for (const f of pt) expect(js(f)).not.toContain("Hello, ");
      // each locale's static page written
      const statics = JSON.parse(readFileSync(join(dir, "dist/static/manifest.json"), "utf8")).pages as Record<string, string>;
      expect(Object.keys(statics).sort()).toEqual(["/about", "/pt/about"]);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/posts/x`)); i++) await Bun.sleep(50);
        // (as a browser asks for a page: its root redirected, its locale remembered)
        const get = (path: string, headers: Record<string, string> = {}) => fetch(base + path, { headers: { accept: "text/html", ...headers }, redirect: "manual" });
        // the root: the reader's language
        const sent = await get("/", { "accept-language": "pt-BR,pt;q=0.9,en;q=0.5" });
        expect([sent.status, sent.headers.get("location")]).toEqual([302, "/pt"]);
        const en = await get("/", { "accept-language": "en-US" });
        expect(en.status).toBe(200);
        const page = await en.text();
        expect(page).toContain('<html lang="en">');
        expect([text(page, "hello"), text(page, "items"), text(page, "date")]).toEqual(["Hello, Ada", "2 items", "January 1, 1970"]);
        expect([attr(page, "post", "href"), attr(page, "switch", "href")]).toEqual(["/posts/x", "/pt"]);
        // hreflang: full URLs on the site's origin (locales({ origin })), never on a host the request names
        expect(page).toContain(`<link rel="alternate" hreflang="pt" href="https://acme.com/pt">`);
        expect(page).toContain(`<link rel="alternate" hreflang="x-default" href="https://acme.com/">`);
        const forwarded = await (await get("/", { "accept-language": "en-US", "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" })).text();
        expect(forwarded).not.toContain("evil.example");
        expect(forwarded).toContain(`<link rel="alternate" hreflang="pt" href="https://acme.com/pt">`);
        // a page in Portuguese: its messages, its plural, its date, its links under /pt; the choice remembered
        const pt = await get("/pt");
        const ptPage = await pt.text();
        expect(ptPage).toContain('<html lang="pt">');
        expect([text(ptPage, "hello"), text(ptPage, "items"), text(ptPage, "date")]).toEqual(["Olá, Ada", "2 itens", "1 de janeiro de 1970"]);
        expect([attr(ptPage, "post", "href"), attr(ptPage, "switch", "href")]).toEqual(["/pt/posts/x", "/"]);
        expect(pt.headers.getSetCookie().join()).toContain("locale=pt");
        // an endpoint or a call: no locale cookie, no redirect of the root
        expect((await fetch(`${base}/pt/posts/x`, { headers: { accept: "application/json" } })).headers.getSetCookie().join()).not.toContain("locale=");
        // each page announces its messages, in its locale only
        const announced = [...ptPage.matchAll(/<link rel="preload" as="script" crossorigin href="\/([^"]+)">/g)].map((m) => m[1]!);
        expect(announced.some((f) => js(f).includes("Olá"))).toBe(true);
        expect(announced.some((f) => js(f).includes("Hello, "))).toBe(false);
        // the static page, in each locale, its own file
        expect(await (await get("/about")).text()).toContain('<h1 id="about">About us</h1>');
        expect(await (await get("/pt/about")).text()).toContain('<h1 id="about">Sobre nós</h1>');
        // the root with the choice made: there, whatever Accept-Language says
        expect((await get("/", { cookie: "locale=pt", "accept-language": "en" })).headers.get("location")).toBe("/pt");
        // among others, with or without a space after ";" (not another cookie ending in "locale")
        expect((await get("/", { cookie: "a=b;locale=pt", "accept-language": "en" })).headers.get("location")).toBe("/pt");
        expect((await get("/", { cookie: "a=b; xlocale=pt", "accept-language": "en" })).headers.get("location")).toBeNull();
        // the default's prefix: the page without it
        const prefixed = await get("/en/posts/x");
        expect([prefixed.status, prefixed.headers.get("location")]).toEqual([301, "/posts/x"]);
        // its leading slashes one: a path on this site, never another's (//evil.com)
        for (const p of ["/en//evil.com/login", "/en///evil.com/login", "/en/\\evil.com/login", "/en/%5Cevil.com/login"])
          expect((await get(p)).headers.get("location")).toMatch(/^\/(?![/\\])/);
        expect((await get("/en//evil.com/login")).headers.get("location")).toBe("/evil.com/login");
        // a load: its page's locale, and so does a navigation's data request
        // (fk's markers between a text's parts left out)
        const postPage = (await (await get("/pt/posts/x")).text()).replace(/<!--[^>]*-->/g, "");
        expect(text(postPage, "loaded")).toBe("pt: Olá, load");
        const data = await (await get("/pt/posts/x", { "x-fk-data": readFileSync(join(dir, ".fk/server.ts"), "utf8").match(/id: "(\d+)", kind: "page", dir: \["posts"\]/)![1]! })).text();
        expect(data).toContain("Olá, load");
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("a variant's missing messages from its fallback; a right-to-left language's dir; the locales typed", async () => {
    const files = {
      "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["ar", "pt-BR", "pt-PT"], fallback: { "pt-PT": "pt-BR" } });\n',
      "app/messages/en.ts": 'export const hello = () => "Hello";\nexport const colour = () => "colour";\n',
      "app/messages/ar.ts": 'export const hello = () => "مرحبا";\nexport const colour = () => "لون";\n',
      "app/messages/pt-BR.ts": 'export const hello = () => "Olá";\nexport const colour = () => "cor";\n',
      // only what differs
      "app/messages/pt-PT.ts": 'export const colour = () => "cor (PT)";\n',
      "app/routes/index.tsx": 'import { messages } from "fk/i18n";\nexport default () => <p id="m">{messages().hello()} {messages().colour()}</p>;\n',
    };
    await app(files, async (dir, b) => {
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('locales: typeof import("../routes/i18n")["default"];');
      // the variant's page module: its own message, the rest from its fallback's file
      const own = readFileSync(join(dir, ".fk/messages/pt-PT/" + readdirSync(join(dir, ".fk/messages/pt-PT"))[0]), "utf8");
      expect(own).toContain("messages/pt-PT.ts");
      expect(own).toContain("messages/pt-BR.ts");
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        const page = async (p: string) => (await (await fetch(base + p, { headers: { accept: "text/html" } })).text()).replace(/<!--[^>]*-->/g, "");
        const pt = await page("/pt-PT");
        expect(text(pt, "m")).toBe("Olá cor (PT)");
        // no origin in routes/i18n.ts: hreflang links from the site's root
        expect(pt).toContain('<link rel="alternate" hreflang="ar" href="/ar">');
        const ar = await page("/ar");
        expect(ar).toContain('<html lang="ar" dir="rtl">');
        expect(await page("/")).toContain('<html lang="en">');
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    // without the fallback: the variant's missing message is the build's error, naming what to add
    await app({ ...files, "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["ar", "pt-BR", "pt-PT"] });\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr.toString()).toContain('messages/pt-PT.ts: fk expected `hello` (in messages/en.ts) and found none: add it, or a page in "pt-PT" shows nothing there (or name a fallback for "pt-PT" in routes/i18n.ts)');
    });
  }, 60000);

  test("fk messages export and import: the texts for a translator, written back with the default's parameters; logic left in the code", async () => {
    const files = {
      "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "app/messages/en.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Hello, ${name}`;\nexport const greet = () => "Welcome";\nexport const items = (n: number) => plural(n, { one: "1 item", other: `${n} items` });\n',
      "app/messages/pt.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Olá, ${name}`;\nexport const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} itens` });\n',
      "app/routes/index.tsx": 'import { messages } from "fk/i18n";\nexport default () => <p>{messages().hello("Ada")}</p>;\n',
    };
    await app(files, async (dir) => {
      const run = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "messages", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      const out = run("export");
      expect(out.exitCode).toBe(0);
      expect(out.stdout.toString()).toContain("translations/pt.json  2 messages, 1 to translate");
      expect(out.stdout.toString()).toContain("with logic, edited in messages/<locale>.ts: items");
      expect(JSON.parse(readFileSync(join(dir, "translations/en.json"), "utf8"))).toEqual({ hello: "Hello, {name}", greet: "Welcome" });
      expect(JSON.parse(readFileSync(join(dir, "translations/pt.json"), "utf8"))).toEqual({ hello: "Olá, {name}", greet: "" });
      // the translator's work, back
      writeFileSync(join(dir, "translations/pt.json"), JSON.stringify({ hello: "Oi, {name}", greet: "Bem-vindo", items: "x" }));
      const back = run("import", "translations/pt.json");
      expect(back.exitCode).toBe(0);
      expect(back.stderr.toString()).toContain("`items` has logic (a plural, JSX): edit it in messages/pt.ts");
      const pt = readFileSync(join(dir, "messages/pt.ts"), "utf8");
      expect(pt).toContain("export const hello = (name: string) => `Oi, ${name}`;");
      expect(pt).toContain("export const greet = () => `Bem-vindo`;");
      // its plural untouched
      expect(pt).toContain('plural(n, { one: `${n} item`, other: `${n} itens` })');
      // and the app builds with it
      expect(Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" }).exitCode).toBe(0);
      // a text with line breaks: escaped on one line, never code of its own, imported once and again
      const evil = 'Oi {name}\nrequire("fs").writeFileSync("PWNED","x");//\r\u2028`${1}\\';
      for (let i = 0; i < 2; i++) {
        writeFileSync(join(dir, "translations/pt.json"), JSON.stringify({ hello: evil }));
        expect(run("import", "translations/pt.json").exitCode).toBe(0);
      }
      const again = readFileSync(join(dir, "messages/pt.ts"), "utf8");
      expect(again.split("\n").filter((l) => l.includes("PWNED"))).toEqual(['export const hello = (name: string) => `Oi ${name}\\nrequire("fs").writeFileSync("PWNED","x");//\\r\\u2028\\`\\${1}\\\\`;']);
      expect(existsSync(join(dir, "PWNED"))).toBe(false);
      // and read back as the translator wrote it
      expect(run("export").exitCode).toBe(0);
      expect(JSON.parse(readFileSync(join(dir, "translations/pt.json"), "utf8")).hello).toBe(evil);
    });
  }, 60000);

  test("messages as a default export: the build stops, saying each message is an export of its own", async () => {
    await app({ ...APP, "app/messages/pt.ts": 'export default { hello: (n: string) => n };\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr.toString()).toContain("messages/pt.ts: fk expected each message as an export of its own");
    });
  }, 60000);

  test("a translation missing or with other parameters: the build stops, naming the key and the file", async () => {
    await app({ ...APP, "app/messages/pt.ts": 'export const hello = () => "Olá";\nexport const extra = () => "?";\nexport const unused = () => "";\nexport const about = () => "";\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      const err = b.stderr.toString();
      expect(err).toContain("messages/pt.ts: fk expected `items` (in messages/en.ts) and found none");
      expect(err).toContain("messages/pt.ts: `hello` takes 0 parameter(s) where messages/en.ts's takes 1");
      expect(err).toContain("messages/pt.ts: `extra` is not in messages/en.ts");
    });
  }, 60000);
});

describe("a site with no server (--static) and a deploy base (--base)", () => {
  /** An app with `files`, built with `args`: its folder, the build's output folder and result. */
  async function site(files: Record<string, string>, args: string[], run: (dir: string, out: string, b: { exitCode: number; stderr: string }) => void | Promise<void>) {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-site-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(dir, f, ".."), { recursive: true });
        writeFileSync(join(dir, f), text);
      }
      const b = Bun.spawnSync([process.execPath, CLI, "build", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      await run(dir, join(dir, "dist"), { exitCode: b.exitCode, stderr: b.stderr.toString() });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  /** A static host as GitHub Pages behaves: files only (x, x.html, x/index.html), else 404.html; under `base`. */
  function host(root: string, base: string) {
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const path = decodeURIComponent(new URL(req.url).pathname);
        if (path === base || path.startsWith(base + "/")) {
          const p = path.slice(base.length) || "/";
          for (const f of [p, p + ".html", join(p, "index.html")]) if (!f.endsWith("/") && (await Bun.file(join(root, f)).exists())) return new Response(Bun.file(join(root, f)));
        }
        return new Response(Bun.file(join(root, "404.html")), { status: 404, headers: { "content-type": "text/html" } });
      },
    });
    return { base: `http://localhost:${server.port}`, stop: () => server.stop(true) };
  }
  const APP: Record<string, string> = {
    "public/style.css": "p { color: red }\n",
    "routes/layout.tsx":
      'export default (p: { children?: any }) => (\n  <>\n    <link rel="stylesheet" href="/style.css" />\n    <nav><a href="/">home</a> <a href="/about">about</a> <a href="/posts/a">a</a></nav>\n    {p.children}\n  </>\n);\n',
    "routes/index.tsx": 'export default () => <h1 id="h">home</h1>;\n',
    "routes/about.tsx": 'export const load = () => ({ n: 7 });\nexport default (p: { data: { n: number } }) => <h1 id="h">about {p.data.n}</h1>;\n',
    "routes/posts/[slug].tsx":
      'import { prerender, type LoadArgs } from "fk/routes";\nexport const paths = prerender<"/posts/[slug]">(() => [{ slug: "a" }, { slug: "b" }]);\nexport const load = ({ params }: LoadArgs<"/posts/[slug]">) => ({ slug: params.slug });\nexport default (p: { data: { slug: string } }) => <h1 id="h">post {p.data.slug}</h1>;\n',
    "routes/error.tsx": 'export default (p: { status: number }) => <h1 id="h">not found {p.status}</h1>;\n',
  };
  const read = (f: string) => readFileSync(f, "utf8");
  /** A page's text, its reactive parts' markers left out. */
  const page = async (r: Response | Promise<Response>) => (await (await r).text()).replace(/<!--[^>]*-->/g, "");
  const files = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(dir.length + 1));

  test("--static: a parameter a URL encodes (c++, café) as the file a host finds, the host decoding the path as it does; a / in one, an error", async () => {
    const app = { ...APP, "routes/posts/[slug].tsx": APP["routes/posts/[slug].tsx"]!.replace('[{ slug: "a" }, { slug: "b" }]', '[{ slug: "c++" }, { slug: "café" }, { slug: "a b" }]') };
    await site(app, ["--static"], async (_dir, out, b) => {
      expect(b.stderr).toBe("");
      expect(b.exitCode).toBe(0);
      const written = files(out);
      for (const f of ["posts/c++.html", "posts/café.html", "posts/a b.html"]) expect(written).toContain(f);
      const h = host(out, "");
      try {
        for (const [path, slug] of [["/posts/c%2B%2B", "c++"], ["/posts/c++", "c++"], ["/posts/caf%C3%A9", "café"], ["/posts/a%20b", "a b"]]) {
          const r = await fetch(h.base + path);
          expect([path, r.status, await page(r)]).toEqual([path, 200, expect.stringContaining(`post ${slug}</h1>`)]);
        }
        // a navigation's data, beside its page
        expect((await fetch(`${h.base}/posts/c%2B%2B/__fk/${written.find((f) => f.startsWith("posts/c++/__fk/"))!.slice("posts/c++/__fk/".length)}`)).status).toBe(200);
      } finally {
        h.stop();
      }
    });
    const slash = { ...APP, "routes/posts/[slug].tsx": APP["routes/posts/[slug].tsx"]!.replace('[{ slug: "a" }, { slug: "b" }]', '[{ slug: "a/b" }]') };
    await site(slash, ["--static"], async (_dir, _out, b) => {
      expect(b.exitCode).toBe(1);
      expect(b.stderr).toContain('"a/b"');
    });
  }, 60000);

  test("--static --base: every page and its data as files at their paths, every URL under the base, served by a plain file host", async () => {
    const withRedirect = { ...APP, "routes/old.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => redirect("/about");\nexport default () => null;\n' };
    await site(withRedirect, ["--static", "--base", "/repo/"], async (_dir, out, b) => {
      expect(b.stderr).toBe("");
      expect(b.exitCode).toBe(0);
      const all = files(out);
      for (const f of ["index.html", "about.html", "posts/a.html", "posts/b.html", "404.html", ".nojekyll", "style.css"]) expect(all).toContain(f);
      // each data file where a navigation asks for it
      expect(all.some((f) => /^about\/__fk\/\w+\.json$/.test(f))).toBe(true);
      expect(all.some((f) => /^posts\/a\/__fk\/\w+\.json$/.test(f))).toBe(true);
      // a load's redirect: a page that sends the reader on (a static host sends no 302), no data file
      expect(read(join(out, "old.html"))).toContain('<meta http-equiv="refresh" content="0; url=/repo/about">');
      expect(all.some((f) => f.startsWith("old/"))).toBe(false);
      // no server, no compressed copies (the host compresses)
      expect(all.some((f) => f === "server.js" || f.endsWith(".br") || f.endsWith(".gz"))).toBe(false);
      // the URLs it writes: under the base, a hand-written link and stylesheet too
      const home = read(join(out, "index.html"));
      expect(home).toContain('href="/repo/about"');
      expect(home).toContain('href="/repo/posts/a"');
      expect(home).toMatch(/<link[^>]* rel="stylesheet" href="\/repo\/style\.css"/);
      expect(home).toMatch(/<script type="module" src="\/repo\/client-[\w-]+\.js"/);
      expect(home).not.toMatch(/(?:href|src)="\/(?!repo\/)[^/]/);
      // served as GitHub Pages does
      const h = host(out, "/repo");
      try {
        expect(await page(fetch(`${h.base}/repo/about`))).toContain("about 7");
        const aboutData = all.find((f) => /^about\/__fk\/\w+\.json$/.test(f))!;
        expect(await (await fetch(`${h.base}/repo/${aboutData}`)).json()).toEqual({ n: 7 });
        const postData = all.find((f) => /^posts\/b\/__fk\/\w+\.json$/.test(f))!;
        expect(await (await fetch(`${h.base}/repo/${postData}`)).json()).toEqual({ slug: "b" });
        const missing = await fetch(`${h.base}/repo/nowhere`);
        expect(missing.status).toBe(404);
        expect(await page(missing)).toContain("not found 404");
      } finally {
        h.stop();
      }
    });
  }, 60000);

  test("a stylesheet's url(/img/bg.svg): public/'s file, under the base; one public/ lacks, the build's error naming it (#68)", async () => {
    const css = {
      ...APP,
      "public/img/bg.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
      "routes/global.css": '.g { background: url(/img/bg.svg) } .q { background: url("/img/bg.svg?v=1#x") }\n',
      "routes/box.module.css": ".box { background-image: url('/img/bg.svg') }\n",
      "routes/layout.tsx": APP["routes/layout.tsx"]!.replace("export default", 'import "./global.css";\nimport s from "./box.module.css";\nexport default').replace("{p.children}", '<div id="box" class={s.box} />{p.children}'),
    };
    await site(css, ["--static", "--base", "/repo/"], async (_dir, out, b) => {
      expect(b.stderr).toBe("");
      expect(b.exitCode).toBe(0);
      const sheets = files(out).filter((f) => f.endsWith(".css") && f !== "style.css").map((f) => read(join(out, f))).join("");
      expect(sheets).toContain("url(/repo/img/bg.svg)");
      expect(sheets).toContain("url(/repo/img/bg.svg?v=1#x)");
      expect(sheets).not.toMatch(/url\(["']?\/img/);
      expect(read(join(out, "index.html"))).toMatch(/id="box" class="box_\w+"/);
    });
    await site({ ...css, "routes/global.css": ".g { background: url(/img/gone.svg) }\n" }, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).toBe(1);
      expect(b.stderr).toContain("routes/global.css: url(/img/gone.svg): fk expected a file of public/ at that path");
      expect(b.stderr).toContain("found no public/img/gone.svg");
    });
  }, 60000);

  test("a file the code imports (import logo from \"./logo.svg\"): one URL from the site's root, under the base, the same on a nested page and in the browser's bundle (#71)", async () => {
    const filesOf = files;
    const app = {
      ...APP,
      "routes/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
      "routes/posts/[slug].tsx": APP["routes/posts/[slug].tsx"]!.replace("export default", 'import logo from "../logo.svg";\nexport default').replace("<h1", '<><img id="logo" src={logo} /><h1').replace("</h1>;", "</h1></>;"),
    };
    await site(app, ["--static", "--base", "/repo/"], async (_dir, out, b) => {
      expect(b.stderr).toBe("");
      expect(b.exitCode).toBe(0);
      const src = /<img id="logo" src="([^"]+)"/.exec(read(join(out, "posts/a.html")))![1]!;
      expect(src).toMatch(/^\/repo\/logo-\w+\.svg$/);
      // the browser's code names it so too (a page it renders after a navigation)
      expect(filesOf(out).filter((f) => f.endsWith(".js")).some((f) => read(join(out, f)).includes(JSON.stringify(src)))).toBe(true);
      // and the host has it there
      const h = host(out, "/repo");
      try {
        expect((await fetch(h.base + src)).status).toBe(200);
      } finally {
        h.stop();
      }
    });
  }, 60000);

  test("public/'s hidden files (.env, .git/, .DS_Store) are not in the build, with a server or static; .well-known/ is (#73)", async () => {
    const app = { ...APP, "public/.env": "TOKEN=secret\n", "public/.git/config": "[remote]\n", "public/img/.DS_Store": "x", "public/img/a.txt": "a", "public/.well-known/acme-challenge/t": "ok" };
    await site(app, [], async (dir, out, b) => {
      expect(b.exitCode).toBe(0);
      const all = files(join(out, "client"));
      expect(all.filter((f) => f.includes("/.") || f.startsWith(".")).sort()).toEqual([".well-known/acme-challenge/t"]);
      expect(all).toContain("img/a.txt");
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/img/a.txt`)); i++) await Bun.sleep(50);
        for (const [path, status] of [["/.env", 404], ["/.git/config", 404], ["/img/.DS_Store", 404], ["/.well-known/acme-challenge/t", 200]] as const)
          expect([path, (await fetch(base + path)).status]).toEqual([path, status]);
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    await site(app, ["--static"], (_dir, out, b) => {
      expect(b.exitCode).toBe(0);
      expect(files(out).filter((f) => f.includes("/.") || f.startsWith(".")).sort()).toEqual([".nojekyll", ".well-known/acme-challenge/t"]);
    });
  }, 90000);

  test("public/'s links: what they name copied into the build as files, sent alike; one to nothing, the build's error naming it (#74)", async () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-site-"));
    try {
      for (const [f, text] of Object.entries({ ...APP, "outside/one.txt": "one", "outside/d/f.txt": "in a folder" })) {
        mkdirSync(join(dir, f, ".."), { recursive: true });
        writeFileSync(join(dir, f), text);
      }
      symlinkSync("../outside/one.txt", join(dir, "public/file.txt"));
      symlinkSync("../outside/d", join(dir, "public/dir"));
      const build = () => Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(build().exitCode).toBe(0);
      for (const [f, text] of [["file.txt", "one"], ["dir/f.txt", "in a folder"]] as const) {
        expect(lstatSync(join(dir, "dist/client", f)).isSymbolicLink()).toBe(false);
        expect(read(join(dir, "dist/client", f))).toBe(text);
      }
      expect(lstatSync(join(dir, "dist/client/dir")).isSymbolicLink()).toBe(false);
      symlinkSync("../nowhere", join(dir, "public/broken"));
      const b = build();
      expect(b.exitCode).toBe(1);
      expect(b.stderr.toString()).toContain("public/broken: a link to ../nowhere, and fk found nothing there");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  test("--static: what needs a server stops the build, naming it and the fix", async () => {
    // an endpoint's GET is a file; one that answers only a POST needs a server
    await site({ ...APP, "routes/api/likes.ts": 'export const POST = () => new Response("ok");\n' }, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain("routes/api/likes: /api/likes answered 405 to the build's GET: a static site writes each endpoint's GET as a file, and has no server to answer anything else");
      expect(b.stderr).toContain("build it for a server (fk build)");
    });
    await site({ ...APP, "routes/api/[id].ts": 'export const GET = () => new Response("x");\n' }, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain("routes/api/[id]: an endpoint with parameters, and fk build --static writes each endpoint's GET as a file: fk expected its paths and found none");
    });
    await site(
      { ...APP, "lib/like.ts": 'import { server } from "fk/routes";\nexport const like = server(async () => 1);\n', "routes/index.tsx": 'import { like } from "../lib/like";\nexport default () => <button onClick={() => like()}>like</button>;\n' },
      ["--static"],
      (_dir, _out, b) => {
        expect(b.exitCode).not.toBe(0);
        expect(b.stderr).toContain("lib/like.ts: server functions run on a server, and a static site has none");
      },
    );
    // a slug from data with a folder up: an error, nothing written out of the site's folder
    const up = { ...APP, "routes/docs/[...rest].tsx": 'import { prerender } from "fk/routes";\nexport const paths = prerender(() => [{ rest: "a/../../../../escaped" }]);\nexport default () => <h1>doc</h1>;\n' };
    await site(up, ["--static"], (dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain(`routes/docs/[...rest]: prerender()'s list gave {"rest":"a/../../../../escaped"} at 0: fk expected a path under the page's and found /docs/a/../../../../escaped, with a "." or ".." part (a folder up): take it out of the list`);
      expect(existsSync(join(dir, "..", "escaped.html"))).toBe(false);
    });
    const noList = { ...APP, "routes/posts/[slug].tsx": 'export default () => <h1>post</h1>;\n' };
    await site(noList, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain('routes/posts/[slug]: a page with parameters, and fk build --static writes every page as a file: fk expected its paths and found none. List them: export const paths = prerender<"/posts/[slug]">');
    });
  }, 90000);

  test("--static: an endpoint's GET as a file; a sitemap of the pages fk knows, noindex pages and redirects left out, under the base", async () => {
    const files = {
      ...APP,
      "routes/old.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => redirect("/about");\nexport default () => null;\n',
      "routes/private.tsx": 'export default () => (\n  <>\n    <meta name="robots" content="noindex" />\n    <p>private</p>\n  </>\n);\n',
      "routes/feed.json.ts": "export const GET = () => ({ items: 2 });\n",
      "routes/sitemap.xml.ts":
        'import { pages, sitemap } from "fk/routes";\nexport const GET = async () => sitemap("https://acme.com", [...(await pages()), { path: "/from/db?a&b", lastmod: "2026-12-01" }]);\n',
    };
    await site(files, ["--static", "--base", "/repo/"], async (dir, out, b) => {
      expect(b.stderr).toBe("");
      expect(b.exitCode).toBe(0);
      expect(JSON.parse(read(join(out, "feed.json")))).toEqual({ items: 2 });
      const xml = read(join(out, "sitemap.xml"));
      const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
      // the pages fk wrote, under the base, but the noindex one and the redirect; the app's own, escaped
      expect(locs.sort()).toEqual(
        ["/", "/about", "/posts/a", "/posts/b"].map((p) => "https://acme.com/repo" + p).concat("https://acme.com/repo/from/db?a&amp;b").sort(),
      );
      expect(xml).toContain("<lastmod>2026-12-01</lastmod>");
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
      // served as GitHub Pages does: XML by its extension
      const h = host(out, "/repo");
      try {
        expect((await fetch(`${h.base}/repo/sitemap.xml`)).headers.get("content-type")).toContain("xml");
      } finally {
        h.stop();
      }
      // built again into the same folder: fk's, emptied (it was refused, a static site's files not known)
      const again = Bun.spawnSync([process.execPath, CLI, "build", "--static", "--base", "/repo/"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(again.stderr.toString()).toBe("");
      expect(again.exitCode).toBe(0);
    });
  }, 90000);

  test("--static: sitemap()'s errors in full, though the build runs in production (FK_BUILD)", async () => {
    await site({ ...APP, "routes/sitemap.xml.ts": 'import { sitemap } from "fk/routes";\nexport const GET = () => sitemap("acme.com");\n' }, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain('sitemap(): fk expected the site\'s origin, as "https://acme.com", and found "acme.com"');
    });
  }, 90000);

  test("--static with locales: the sitemap lists each page once per locale, with its alternates (the build's FK_LOCALES)", async () => {
    const files = {
      ...APP,
      "routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "messages/en.ts": 'export const hi = "Hi";\n',
      "messages/pt.ts": 'export const hi = "Oi";\n',
      "routes/sitemap.xml.ts": 'import { sitemap } from "fk/routes";\nexport const GET = () => sitemap("https://acme.com", ["/about"]);\n',
    };
    await site(files, ["--static"], (_dir, out, b) => {
      // (the warning a static site with locales gets, alone)
      expect(b.stderr).not.toContain("sitemap");
      expect(b.exitCode).toBe(0);
      const xml = read(join(out, "sitemap.xml"));
      expect([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(["https://acme.com/about", "https://acme.com/pt/about"]);
      expect(xml).toContain('<xhtml:link rel="alternate" hreflang="pt" href="https://acme.com/pt/about"/><xhtml:link rel="alternate" hreflang="x-default" href="https://acme.com/about"/>');
    });
  }, 90000);

  test("--static: a page left out of the sitemap only by what fk cannot read in its code is an error with the fix, so a sitemap is the same with a server", async () => {
    const SITEMAP = 'import { sitemap } from "fk/routes";\nexport const GET = () => sitemap("https://acme.com");\n';
    // noindex from a component: fk dev and a server would list it
    const meta = { "routes/_robots.tsx": 'export const NoIndex = () => <meta name="robots" content="noindex" />;\n', "routes/hidden.tsx": 'import { NoIndex } from "./_robots";\nexport default () => <NoIndex />;\n' };
    // (under a base: the sitemap's URLs read back to the pages' paths)
    await site({ ...APP, ...meta, "routes/sitemap.xml.ts": SITEMAP }, ["--static", "--base", "/repo/"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain('routes/sitemap.xml: its sitemap lists /hidden, and routes/hidden: /hidden renders <meta name="robots" content="noindex">: a sitemap lists pages for search engines to index: write the meta in the page\'s own file');
    });
    // a load whose redirect depends on something
    const moved = { "routes/moved.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => (Date.now() > 0 ? redirect("/about") : 1);\nexport default () => null;\n' };
    await site({ ...APP, ...moved, "routes/sitemap.xml.ts": SITEMAP }, ["--static"], (_dir, _out, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr).toContain("routes/sitemap.xml: its sitemap lists /moved, and routes/moved: /moved redirects (to /about): a sitemap lists pages for search engines to index: have its load return redirect() at once");
    });
  }, 90000);

  test("--static and --base: for fk build and an app of routes/, a base from the root", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-site-"));
    try {
      mkdirSync(join(dir, "routes"));
      writeFileSync(join(dir, "routes/index.tsx"), "export default () => <p>x</p>;\n");
      const run = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" }).stderr.toString();
      expect(run("dev", "--static")).toContain("--static is for fk build: fk expected fk build [folder] --static, and found fk dev");
      expect(run("build", "--base", "repo")).toContain("--base repo: fk expected a path from the site's root");
      // a folder in the way, not the command written wrong: the problem and its fix, no usage
      mkdirSync(join(dir, "out"));
      writeFileSync(join(dir, "out/mine.txt"), "x");
      const outdir = run("build", "--outdir", "out");
      expect(outdir).toContain("--outdir out has files fk build did not write (mine.txt)");
      expect(outdir).not.toContain("usage:");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("--base with a server: pages, data by path, files and server functions under it; a redirect to it; outside it, a 404", async () => {
    const files = {
      ...APP,
      "lib/like.ts": 'import { server } from "fk/routes";\nexport const like = server(async () => ({ likes: 3 }));\n',
      "routes/like.tsx": 'import { like } from "../lib/like";\nexport default () => <form method="post" action={like.url}><button>like</button></form>;\n',
      "routes/old.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => redirect("/about");\nexport default () => null;\n',
    };
    await site(files, ["--base", "/repo"], async (dir, _out, b) => {
      expect(b.exitCode).toBe(0);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/repo/`)); i++) await Bun.sleep(50);
        const about = await page(fetch(`${base}/repo/about`, { headers: { accept: "text/html" } }));
        expect(about).toContain("about 7");
        // the link to the page shown: marked, as written under the base
        expect(about).toContain('<a href="/repo/about" aria-current="page">about</a>');
        const id = readFileSync(join(dir, ".fk/server.ts"), "utf8").match(/id: "(\d+)", kind: "page", dir: \[\], seg: "about"/)![1];
        expect(await (await fetch(`${base}/repo/about/__fk/${id}.json`)).json()).toEqual({ n: 7 });
        expect((await fetch(`${base}/repo/style.css`)).status).toBe(200);
        expect((await fetch(`${base}/about`, { headers: { accept: "text/html" } })).status).toBe(404);
        const old = await fetch(`${base}/repo/old`, { redirect: "manual", headers: { accept: "text/html" } });
        expect(old.headers.get("location")).toBe("/repo/about");
        // a server function's form: its action under the base, and its call answered there
        const like = await (await fetch(`${base}/repo/like`, { headers: { accept: "text/html" } })).text();
        const action = like.match(/action="([^"]+)"/)![1]!;
        expect(action.startsWith("/repo/__fk/fn/")).toBe(true);
        const call = await fetch(base + action.replace(/&amp;/g, "&"), { method: "POST", headers: { "x-fk-call": "1", "content-type": "application/json", origin: base }, body: "[]" });
        expect(await call.json()).toEqual({ likes: 3 });
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("locales: a link to the page shown marked under its prefix; a static build's hreflang links from the site's root", async () => {
    const files = {
      "routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "messages/en.ts": 'export const hi = () => "hi";\n',
      "messages/pt.ts": 'export const hi = () => "oi";\n',
      "routes/about.tsx": 'import { href } from "fk/router";\nexport default () => <a href={href("/about")}>about</a>;\n',
      "routes/index.tsx": "export default () => <p>home</p>;\n",
    };
    await site(files, [], async (dir, _out, b) => {
      expect(b.exitCode).toBe(0);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/about`)); i++) await Bun.sleep(50);
        expect(await (await fetch(`${base}/pt/about`, { headers: { accept: "text/html" } })).text()).toContain('<a href="/pt/about" aria-current="page">about</a>');
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    await site(files, ["--static"], (_dir, out, b) => {
      expect(b.exitCode).toBe(0);
      const pt = readFileSync(join(out, "pt/about.html"), "utf8");
      expect(pt).toContain('<link rel="alternate" hreflang="en" href="/about">');
      expect(pt).not.toContain("localhost");
    });
  }, 90000);

  test("locales under --base: each page in its locale, its messages its own, with a server and in a static build (#70)", async () => {
    const files = {
      "routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "messages/en.ts": 'export const hi = () => "hi";\n',
      "messages/pt.ts": 'export const hi = () => "oi";\n',
      "routes/index.tsx": 'import { locale, messages } from "fk/i18n";\nexport default () => <p id="hi">{locale()} {messages().hi()}</p>;\n',
    };
    const text = (html: string) => /<p id="hi">([^]*?)<\/p>/.exec(html.replace(/<!--[^>]*-->/g, ""))?.[1];
    await site(files, ["--base", "/repo"], async (dir, _out, b) => {
      expect(b.exitCode).toBe(0);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/repo/pt`)); i++) await Bun.sleep(50);
        for (const [path, shown] of [["/repo/", "en hi"], ["/repo/pt", "pt oi"]]) {
          const r = await fetch(base + path);
          expect([path, r.status, text(await r.text())]).toEqual([path, 200, shown]);
        }
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    await site(files, ["--static", "--base", "/repo/"], (_dir, out, b) => {
      expect(b.exitCode).toBe(0);
      expect([text(readFileSync(join(out, "index.html"), "utf8")), text(readFileSync(join(out, "pt.html"), "utf8"))]).toEqual(["en hi", "pt oi"]);
    });
  }, 90000);

  test("locales: a route importing a stylesheet, a CSS module, an image or JSON builds, its messages found in its code (#69)", async () => {
    const files = {
      "routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "messages/en.ts": 'export const hi = () => "hi";\n',
      "messages/pt.ts": 'export const hi = () => "oi";\n',
      "routes/a.module.css": ".title { color: red }\n",
      "routes/global.css": "p { margin: 0 }\n",
      "routes/data.json": '{ "n": 1 }\n',
      "routes/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
      "routes/index.tsx":
        'import "./global.css";\nimport s from "./a.module.css";\nimport data from "./data.json";\nimport logo from "./logo.svg";\nimport { messages } from "fk/i18n";\nexport default () => <p class={s.title} data-n={data.n} data-logo={logo}>{messages().hi()}</p>;\n',
    };
    await site(files, ["--static"], (_dir, out, b) => {
      expect(b.stderr).not.toContain("error");
      expect(b.exitCode).toBe(0);
      const pt = readFileSync(join(out, "pt.html"), "utf8").replace(/<!--[^>]*-->/g, "");
      const p = /<p ([^>]*)>oi<\/p>/.exec(pt)![1]!;
      expect(p).toMatch(/\bclass="title_[\w-]+"/);
      expect(p).toContain('data-n="1"');
      expect(p).toMatch(/\bdata-logo="[^"]+"/);
    });
  }, 90000);
});

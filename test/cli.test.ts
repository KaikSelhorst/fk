// The fk CLI (bin/fk.ts) and plugin, run as real processes.
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { brotliDecompressSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fk } from "../src/plugin";

const CLI = resolve(import.meta.dir, "../bin/fk.ts");
const EXAMPLE = resolve(import.meta.dir, "../example");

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
  while (!(await reachable(`http://127.0.0.1:${port}/`))) {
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
      expect(r.stderr.toString()).toContain("no such file or folder: app.html");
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
    expect(await reachable(`http://127.0.0.1:${port}/`)).toBe(false);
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
      fk().setup({ onLoad: (_: unknown, fn: typeof onLoad) => (onLoad = fn) } as any);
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

  test("with a server, CSS imported from code is warned about (once per file), not applied silently", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-css-"));
    const warn = console.warn;
    const said: string[] = [];
    console.warn = (m: string) => said.push(m);
    try {
      const file = join(dir, "page.tsx");
      writeFileSync(file, 'import "./page.css";\nimport styles from "./a.module.css";\nimport { x } from "./not-css";\nexport default () => <p>x</p>;\n');
      const loader = (options: Parameters<typeof fk>[0]) => {
        let onLoad: ((args: { path: string }) => Promise<unknown>) | undefined;
        fk(options).setup({ onLoad: (_: unknown, fn: typeof onLoad) => (onLoad = fn) } as any);
        return onLoad!;
      };
      // a single-page app: Bun links what its code imports
      await loader({})({ path: file });
      expect(said).toEqual([]);
      const load = loader({ warnCss: true });
      await load({ path: file });
      expect(said).toHaveLength(2);
      expect(said[0]).toContain('imports "./page.css"');
      expect(said[0]).toContain('<link rel="stylesheet" href="/page.css" />');
      expect(said[1]).toContain('imports "./a.module.css"');
      // loaded again (a save in fk dev): not said again
      await load({ path: file });
      expect(said).toHaveLength(2);
    } finally {
      console.warn = warn;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** The client's script in a page fk dev served (Bun's dev server's bundle). */
const clientSrc = (page: string) => /<script type="module" crossorigin src="([^"]+)" data-bun-dev-server-script>/.exec(page)![1]!;

describe("server rendering (a server entry)", () => {
  const SSR = resolve(import.meta.dir, "../example-ssr");

  test("fk dev server.tsx renders on the server, serves the client and public/, and reloads the page", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "server.tsx", "--port", String(port)], { cwd: SSR, stdout: "pipe", stderr: "pipe" });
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
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 30000);

  test("fk build server.tsx: dist/server.js serves the page and dist/client/ the client; built files immutable, public/ revalidated", async () => {
    const out = mkdtempSync(join(tmpdir(), "fk-ssr-build-"));
    try {
      const build = Bun.spawnSync([process.execPath, CLI, "build", "server.tsx", "--outdir", out], { cwd: SSR, stdout: "pipe", stderr: "pipe" });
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

  test("fk dev: a save loads the app's modules again in place, one from outside its folder too; a broken one keeps the last good code", async () => {
    // inside the repo, so `fk` resolves; shared/ out of the app's folder (a monorepo's)
    const top = mkdtempSync(join(import.meta.dir, ".fk-dev-"));
    const app = join(top, "app");
    const files: Record<string, string> = {
      "app/routes/index.tsx":
        'import { word } from "../../shared/word";\nimport { count } from "../count";\nexport const load = () => count;\nexport default (p: { data: number }) => <h1>{word} {p.data}</h1>;\n',
      "app/count.ts": "export const count = 1;\n",
      "shared/word.ts": 'export const word = "one";\n',
    };
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: app, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    const h1 = async () => (await (await fetch(`${base}/`)).text()).replace(/<!--[^>]*-->/g, "").match(/<h1>(.*?)<\/h1>/)?.[1];
    const until = async (want: string) => {
      for (let i = 0; i < 100 && (await h1()) !== want; i++) await Bun.sleep(50);
      return h1();
    };
    try {
      const deadline = Date.now() + 15000;
      while (!(await reachable(`${base}/`)) && Date.now() < deadline) await Bun.sleep(100);
      expect(await h1()).toBe("one 1");
      // a module of the app (not a route), then one from outside its folder
      writeFileSync(join(app, "count.ts"), "export const count = 2;\n");
      expect(await until("one 2")).toBe("one 2");
      writeFileSync(join(top, "shared/word.ts"), 'export const word = "two";\n');
      expect(await until("two 2")).toBe("two 2");
      // a syntax error: the last good code serves; fixed, the new one
      writeFileSync(join(app, "count.ts"), "export const count = ;\n");
      await Bun.sleep(300);
      expect(await h1()).toBe("two 2");
      writeFileSync(join(app, "count.ts"), "export const count = 3;\n");
      expect(await until("two 3")).toBe("two 3");
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 30000);

  test("fk dev: each file a page with its load's data; a navigation's data; the status; load never in the browser", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      await ready(base);
      const home = await (await fetch(`${base}/`)).text();
      // the layout's data and the page's, in the page and sent for hydration
      expect(home).toContain('<a href="/">routes app</a>');
      expect(home).toContain('<li><a href="/posts/one">First post</a></li>');
      expect(home).toContain('<link data-fk="link:stylesheet /style.css" rel="stylesheet" href="/style.css">');
      expect(home).toContain('<script type="fk/data">{":0":{"site":"routes app"},":1":[');
      const post = await fetch(`${base}/posts/two`);
      expect(post.status).toBe(200);
      expect(await post.text()).toContain("<title>Second post</title>");
      expect((await fetch(`${base}/posts/nope`)).status).toBe(404);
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
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60000);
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
      // the link on the home page, and the uses elsewhere: href, <A>, navigate, api, LoadArgs
      expect(at("routes/index.tsx")).toBeGreaterThan(0);
      expect(at("usage.tsx")).toBeGreaterThanOrEqual(6);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  }, 60000);
});


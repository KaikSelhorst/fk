// The fk CLI (bin/fk.ts) and plugin, run as real processes: a server entry, built and in fk dev: pages, compression, error pages, the app's Bun plugins.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { brotliDecompressSync, constants as zlibConstants, gunzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable, dev, clientSrc } from "./cli-helpers";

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
      expect(page).toContain('<title data-fk="title">fk blog</title>');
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

  test("fk dev server.tsx whose server stops with an error: fk dev exits with its code, its temporary config removed (#242)", async () => {
    const app = mkdtempSync(join(import.meta.dir, ".fk-bad-server-"));
    const tmp = mkdtempSync(join(tmpdir(), "fk-test-tmp-"));
    try {
      writeFileSync(join(app, "server.tsx"), "export default 42;\n");
      writeFileSync(join(app, "client.tsx"), "export {};\n");
      const proc = Bun.spawn([process.execPath, CLI, "dev", "server.tsx", "--port", String(freePort())], { cwd: app, env: { ...appEnv, TMPDIR: tmp }, stdout: "pipe", stderr: "pipe" });
      const code = await Promise.race([proc.exited, Bun.sleep(15000).then(() => (proc.kill(), "hung"))]);
      expect(code).not.toBe(0);
      expect(code).not.toBe("hung");
      expect(readdirSync(tmp).filter((d) => d.startsWith("fk-dev-"))).toEqual([]);
    } finally {
      rmSync(app, { recursive: true, force: true });
      rmSync(tmp, { recursive: true, force: true });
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
        expect(bot).toContain('<title data-fk="title">Signals, not re-renders · fk blog</title>');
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
        // a list of tags, compared weakly, or * (#223)
        expect((await fetch(`${base}/style.css`, { headers: { "if-none-match": `W/"other", ${etag.slice(2)}` } })).status).toBe(304);
        expect((await fetch(`${base}/style.css`, { headers: { "if-none-match": "*" } })).status).toBe(304);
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
        // one refused (q=0) is not sent (#376)
        for (const [accept, sent] of [["gzip;q=0, identity", null], ["br;q=0, gzip;q=1.0", "gzip"], ["br; q=0.000,gzip; q=0", null], ["br;q=0.5, gzip;q=0.05", "br"]] as const)
          expect([accept, (await fetch(`${base}/${entry}`, { headers: { "accept-encoding": accept }, decompress: false })).headers.get("content-encoding")]).toEqual([accept, sent]);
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
      expect((await raw("/", "gzip;q=0")).headers.get("content-encoding")).toBeNull();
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
    // its pages stream: what fails there does once the page's start is sent (#437)
    "routes/late/layout.tsx": `import { Suspense } from "fk";
export default (p: { children?: unknown }) => <main><Suspense fallback={<i>Loading</i>}>{p.children}</Suspense></main>;
`,
    "routes/late/[slug].tsx": `import { error, type LoadArgs, type PageProps } from "fk/routes";
export const load = async ({ params }: LoadArgs<"/late/[slug]">) => {
  if (params.slug === "now") return error({ message: "Not now" }, 404);
  await Bun.sleep(30);
  if (params.slug === "boom") throw new Error("the late database is down");
  if (params.slug === "missing") return error({ message: "No such late post" }, 404);
  return { title: params.slug };
};
export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
`,
    "routes/status.tsx": `import { Status } from "fk";
export default () => <><Status code={404} /><h1>gone</h1></>;
`,
    "routes/part.tsx": `import { ErrorBoundary, Status } from "fk";
const Part = () => { throw new Error("broke"); };
export default () => <ErrorBoundary fallback={<p>failed</p>}><Status code={404} /><Part /></ErrorBoundary>;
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
      expect(missing.html).toContain('<title data-fk="title">Error 404</title>');
      expect(missing.html).toMatch(/<script type="fk\/data">\{"!":\{"at":"\d+","status":404,"body":\{"message":"No such post"\}\}\}<\/script>/);
      // an Error: a 500, its message in the server's log only
      const boom = await get("/posts/boom");
      expect(boom.status).toBe(500);
      expect(app(boom.html)).toContain("<h1>500</h1><p>none</p>");
      expect(boom.html).not.toContain("database");
      // streamed (compressed, or not): the error page in the stream, which ends as any other
      for (const encoding of ["gzip", "identity"]) {
        const late = await get("/late/missing", { "accept-encoding": encoding });
        expect(late.status).toBe(200);
        expect(strip(late.html)).toContain('<template id="fk-p"><div class="site"><header>blog</header><section><h1>404</h1><p>No such late post</p></section></div></template>');
        expect(late.html).toContain('<title data-fk="title">Error 404</title>');
        expect(late.html).toMatch(/<script type="fk\/data">\{"!":\{"at":"\d+","status":404,"body":\{"message":"No such late post"\}\}\}<\/script><\/div><script type="module" src="[^"]+"><\/script><\/body><\/html>$/);
        const now = await get("/late/now", { "accept-encoding": encoding });
        expect([now.status, app(now.html)]).toEqual([404, '<div class="site"><header>blog</header><section><h1>404</h1><p>Not now</p></section></div>']);
      }
      const down = await get("/late/boom");
      expect(strip(down.html)).toContain("<section><h1>500</h1><p>none</p></section>");
      expect(down.html).not.toContain("database");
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
      expect(await (await fetch(`${base}/admin/zzz/__fk/${id("admin/layout.tsx")}.json`, { headers: { ...member } })).json()).toEqual({ secret: "admin data" });
      // a <Status> or a <Navigate> rendered in routes/: a 500 that says it is the load's
      expect((await get("/status")).status).toBe(500);
      // one in content that failed is not on the page: its ErrorBoundary's fallback, a 200 (#423)
      const part = await get("/part");
      expect([part.status, app(part.html)]).toEqual([200, '<div class="site"><header>blog</header><p>failed</p></div>']);
      const moved = await fetch(`${base}/old`, { redirect: "manual" });
      expect([moved.status, moved.headers.get("location")]).toEqual([500, null]);
      server.kill();
      const log = await new Response(server.stderr as ReadableStream).text();
      expect(log).toContain("the database is down");
      expect(log.split("error: the late database is down").length - 1).toBe(1);
      expect(log).not.toContain("No such late post");
      expect(log).toContain("routes/status: <Status code={404} /> in routes/ is not read: give the status from the page's load, `return error(body, 404)`");
      expect(log).toContain('routes/old: <Navigate href="/" /> in routes/ is not followed on the server: redirect from the page\'s load, `return redirect("/")`');
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("nonce(): the request's, on each inline script of a streamed page, the built server's and fk dev's (#494)", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-nonce-"));
    const part = (fails: string) => `import { ErrorBoundary, resource, Suspense } from "fk";
import { redirect } from "fk/routes";
const boom = (): string => { ${fails}; };
const Late = (p: { bad?: boolean }) => { const r = resource(async () => (await Bun.sleep(30), "late")); return <p>{r.value === undefined ? "" : p.bad ? boom() : r.value}</p>; };
`;
    write(top, {
      "routes/middleware.ts": `import { locals, nonce, type MiddlewareArgs } from "fk/routes";
export default ({ onResponse, url }: MiddlewareArgs<"/middleware">) => {
  // asked in the callback only, once the page's start is written: the same one; and the request's locals are there
  onResponse((r) => { r.headers.set("content-security-policy", "script-src 'self' 'nonce-" + nonce() + "'"); r.headers.set("x-locals", typeof locals()); });
};
`,
      "routes/index.tsx": part('throw new Error("broke")') + 'export default () => <><Suspense fallback={<i>wait</i>}><Late /></Suspense><ErrorBoundary fallback={<b>caught</b>}><Suspense fallback={<i>wait</i>}><Late bad /></Suspense></ErrorBoundary></>;\n',
      "routes/fails.tsx": part('throw new Error("broke")') + "export default () => <Suspense fallback={<i>wait</i>}><Late bad /></Suspense>;\n",
      "routes/away.tsx": part('throw redirect("/")') + "export default () => <Suspense fallback={<i>wait</i>}><Late bad /></Suspense>;\n",
    });
    const env = { ...process.env, PORT: String(freePort()) };
    const devPort = String(freePort());
    const procs: ReturnType<typeof Bun.spawn>[] = [];
    try {
      expect(Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "ignore", stderr: "pipe" }).stderr.toString()).toBe("");
      procs.push(Bun.spawn([process.execPath, "dist/server.js"], { cwd: top, env, stdout: "ignore", stderr: "ignore" }));
      procs.push(Bun.spawn([process.execPath, CLI, "dev", "--port", devPort], { cwd: top, stdout: "ignore", stderr: "ignore" }));
      for (const [port, tools] of [[env.PORT, 0], [devPort, 3]] as const) {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 200 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        const seen = new Set<string>();
        // what each has: the boundaries' script and each one's, the ErrorBoundary's; the error page's; the redirect's
        for (const [path, own, has] of [["/", 4, '$fke("'], ["/fails", 2, 'id="fk-p"'], ["/away", 2, 'location.replace("/")']] as const) {
          const r = await fetch(base + path);
          const given = /'nonce-([^']+)'/.exec(r.headers.get("content-security-policy")!)![1]!;
          expect(Buffer.from(given, "base64").length).toBe(16);
          seen.add(given);
          expect(r.headers.get("x-locals")).toBe("object");
          const html = await r.text();
          expect(html).toContain(has);
          // (a script with a src is the policy's 'self'; one with JSON does not run)
          const inline = [...html.matchAll(/<script(?![^>]*\b(?:src=|type="(?:fk\/data|application\/json)"))([^>]*)>/g)].map((m) => m[1]);
          expect(new Set(inline)).toEqual(new Set([` nonce="${given}"`]));
          expect(inline.length).toBeGreaterThanOrEqual(own + tools);
        }
        expect(seen.size).toBe(3);
      }
    } finally {
      for (const p of procs) p.kill();
      await Promise.all(procs.map((p) => p.exited));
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
      const late = await (await fetch(`${base}/late/missing`)).text();
      expect(late).toContain('<template id="fk-p"><h1>404 Not Found</h1></template>');
      expect(late).toContain("</script></div></body></html>");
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

describe("the app's own Bun plugins (bunfig.toml): Tailwind", () => {
  /** An app in routes/ with `files`, built: its folder and the build's result. */
  async function built(files: Record<string, string>, run: (dir: string, b: { exitCode: number | null; stderr: string }) => void | Promise<void>) {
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

  test("fk dev sub/index.html from the folder above: sub's bunfig.toml plugins run, as fk build reads them (#251)", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-dev-sub-"));
    const sub = join(top, "sub");
    mkdirSync(sub);
    writeFileSync(join(sub, "bunfig.toml"), '[serve.static]\nplugins = ["fk/plugin", "./word-plugin.ts"]\n');
    writeFileSync(join(sub, "word-plugin.ts"), 'export default { name: "word", setup(build: any) { build.onLoad({ filter: /\\.word$/ }, async ({ path }: any) => ({ contents: "export default " + JSON.stringify("from-plugin:" + (await Bun.file(path).text()).trim()), loader: "js" })); } };\n');
    writeFileSync(join(sub, "a.word"), "hello\n");
    writeFileSync(join(sub, "main.ts"), 'import w from "./a.word";\ndocument.title = w;\n');
    writeFileSync(join(sub, "index.html"), '<!doctype html><html><head></head><body><script type="module" src="./main.ts"></script></body></html>\n');
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "sub/index.html", "--port", String(port)], { cwd: top, env: { ...process.env, FK_COMPILE: undefined }, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      for (let i = 0; i < 150 && !(await reachable(`${base}/`)); i++) await Bun.sleep(100);
      const js = await (await fetch(base + clientSrc(await (await fetch(`${base}/`)).text()))).text();
      expect(js).toContain("from-plugin:hello");
    } finally {
      proc.kill("SIGINT");
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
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

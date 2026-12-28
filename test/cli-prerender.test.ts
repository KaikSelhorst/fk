// The fk CLI (bin/fk.ts) and plugin, run as real processes: static pages: prerender().
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable, dev } from "./cli-helpers";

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
      expect((await fetch(`${base}/posts/hello`, { headers: { "if-none-match": `"a", ${tag}` } })).status).toBe(304);
      expect(existsSync(join(top, "dist/static", m.pages["/posts/hello"] + ".gz"))).toBe(true);
      // its data for a navigation, as the build wrote it
      const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
      const id = (file: string) => [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith(file))![1]!;
      expect(await (await fetch(`${base}/posts/hello/__fk/${id("posts/[slug].tsx")}.json`)).json()).toEqual({ title: "Hello", at: "build" });
      expect(await (await fetch(`${base}/posts/hello/__fk/${id("routes/layout.tsx")}.json`)).json()).toEqual({ site: "blog" });
      // outside the list: rendered on the request, its load's 404 its own
      expect(strip(await (await fetch(`${base}/posts/later`)).text())).toContain("<h1>Later (server)</h1>");
      expect(await (await fetch(`${base}/posts/later/__fk/${id("posts/[slug].tsx")}.json`)).json()).toEqual({ title: "Later", at: "server" });
      expect((await fetch(`${base}/posts/nope`)).status).toBe(404);
      // only: the list is all
      expect(strip(await (await fetch(`${base}/pt`)).text())).toContain("<h1>lang pt</h1>");
      const de = await fetch(`${base}/de`);
      expect([de.status, de.headers.get("x-site")]).toEqual([404, "blog"]);
      // its data too: a layout's load not run for a path outside the list (#203)
      expect((await fetch(`${base}/de/__fk/${id("routes/layout.tsx")}.json`)).status).toBe(404);
      expect(await (await fetch(`${base}/pt/__fk/${id("routes/layout.tsx")}.json`)).json()).toEqual({ site: "blog" });
      // a page with no prerender(): rendered as before
      expect(strip(await (await fetch(`${base}/`)).text())).toContain("<h1>Home</h1>");
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("a page with a Suspense is written whole: its content in place, no inline script for a policy's nonce to refuse; under a locale's prefix and in a static site too (#523)", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-static-"));
    try {
      write(top, {
        "package.json": '{ "name": "app", "type": "module" }',
        "routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"], timeZone: "UTC", origin: "https://acme.com" });\n',
        "messages/en.ts": 'export const hi = () => "hi";\n',
        "messages/pt.ts": 'export const hi = () => "oi";\n',
        "routes/pre.tsx": `import { resource, Suspense } from "fk";
import { prerender } from "fk/routes";
const Late = () => {
  const r = resource(async () => (await Bun.sleep(20), "CONTENT"));
  return <p>{r.value}</p>;
};
export const paths = prerender();
export default () => <main><p>now</p><Suspense fallback={<i>wait</i>}><Late /></Suspense></main>;
`,
      });
      const pages = (dir: string): string[] => (readdirSync(join(top, dir), { recursive: true }) as string[]).filter((f) => f.endsWith(".html")).map((f) => readFileSync(join(top, dir, f), "utf8")).filter((h) => h.includes("now"));
      for (const [args, dir] of [[[], "dist/static"], [["--static", "--outdir", "site"], "site"]] as const) {
        const b = Bun.spawnSync([process.execPath, CLI, "build", ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
        expect(b.exitCode).toBe(0);
        const all = pages(dir);
        expect(all.length).toBeGreaterThanOrEqual(2);
        for (const html of all) {
          expect(/<main>([^]*)<\/main>/.exec(html)![1]!.replace(/<!--.*?-->/g, "")).toBe("<p>now</p><p>CONTENT</p>");
          expect(html).not.toContain("wait</i>");
          expect(html).not.toContain("nonce=");
          // what runs is the app's own files; the rest is data
          for (const [tag] of html.matchAll(/<script[^>]*>/g)) expect(tag).toMatch(/ src=| type="fk\/data"/);
        }
      }
    } finally {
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

// The fk CLI (bin/fk.ts) and plugin, run as real processes: a site with no server (--static) and a deploy base (--base).
import { describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable, dev } from "./cli-helpers";

describe("a site with no server (--static) and a deploy base (--base)", () => {
  /** An app with `files`, built with `args`: its folder, the build's output folder and result. */
  async function site(files: Record<string, string>, args: string[], run: (dir: string, out: string, b: { exitCode: number | null; stderr: string }) => void | Promise<void>) {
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

  test("a page without a load under a middleware: its navigation asks the server; in a static build, which has none, it asks nothing (#436)", async () => {
    const app = { ...APP, "routes/plain.tsx": 'export default () => <h1 id="h">plain</h1>;\n', "routes/middleware.ts": "export default () => ({ site: 1 });\n" };
    const marked = (out: string) => files(out).filter((f) => f.endsWith(".js") && /guarded:(!0|true)/.test(read(join(out, f)))).length;
    await site(app, ["--static"], (_dir, out, b) => {
      expect([b.exitCode, marked(out)]).toEqual([0, 0]);
    });
    await site(app, [], (_dir, out, b) => {
      expect([b.exitCode, marked(out)]).toEqual([0, 1]);
    });
  }, 60000);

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

  test("--static: a .nojekyll of your own is not fk's; one fk wrote lists what it built (#145)", async () => {
    await site({ ...APP, ".nojekyll": "", "mydocs/.nojekyll": "", "mydocs/handwritten.md": "mine" }, ["--static"], (dir, out, b) => {
      expect(b.exitCode).toBe(0);
      expect(read(join(out, ".nojekyll")).split("\n")).toContain("about.html");
      const again = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "build", "--static", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      // the app's folder and one with your files: refused, kept
      expect(again("--outdir", ".").exitCode).toBe(1);
      const mine = again("--outdir", "mydocs");
      expect(mine.exitCode).toBe(1);
      expect(mine.stderr.toString()).toContain("handwritten.md");
      expect(read(join(dir, "mydocs/handwritten.md"))).toBe("mine");
      expect(existsSync(join(dir, "routes/index.tsx"))).toBe(true);
      // one fk built: built again
      expect(again().exitCode).toBe(0);
    });
  }, 60000);

  test("--static and --base: for fk build and an app of routes/, a base from the root", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-site-"));
    try {
      mkdirSync(join(dir, "routes"));
      writeFileSync(join(dir, "routes/index.tsx"), "export default () => <p>x</p>;\n");
      const run = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" }).stderr.toString();
      expect(run("dev", "--static")).toContain("--static is for fk build: fk expected fk build [folder] --static, and found fk dev");
      expect(run("build", "--base", "repo")).toContain("--base repo: fk expected a path from the site's root");
      // another host's, protocol-relative: no path of this site (#248)
      expect(run("build", "--base", "//cdn.example")).toContain("--base //cdn.example: fk expected a path from the site's root");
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
      "routes/index.tsx": 'import { alternate, locale, messages } from "fk/i18n";\nexport default () => <><p id="hi">{locale()} {messages().hi()}</p><a href={alternate("en")}>en</a></>;\n',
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
          const html = await r.text();
          expect([path, r.status, text(html)]).toEqual([path, 200, shown]);
          // the default's home, from another locale: the link the server reads as the reader's choice (#435)
          expect(html).toContain(path === "/repo/" ? '<a href="/repo/" aria-current="page">en</a>' : '<a href="/repo/en/">en</a>');
        }
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    await site(files, ["--static", "--base", "/repo/"], (_dir, out, b) => {
      expect(b.exitCode).toBe(0);
      expect([text(readFileSync(join(out, "index.html"), "utf8")), text(readFileSync(join(out, "pt.html"), "utf8"))]).toEqual(["en hi", "pt oi"]);
      // (no server to read a choice: the page's own file)
      expect(readFileSync(join(out, "pt.html"), "utf8")).toContain('<a href="/repo/">en</a>');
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

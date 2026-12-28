// The fk CLI (bin/fk.ts) and plugin, run as real processes: file-based routing and server functions.
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, EXAMPLE, freePort, reachable, dev, clientSrc, devApp } from "./cli-helpers";

describe("file-based routing (a routes/ folder)", () => {
  const APP = resolve(import.meta.dir, "routes-app");

  /** Waits until the server answers. */
  const ready = async (base: string) => {
    const deadline = Date.now() + 15000;
    while (!(await reachable(`${base}/style.css`)) && Date.now() < deadline) await Bun.sleep(100);
  };

  test("fk dev: a page names the client's bundle as it is now (stale tags made Bun's client reload the page forever)", async () => {
    const port = freePort();
    // a copy of the app, changed (the app itself is shared: another run of the tests may be reading it)
    const app = mkdtempSync(join(import.meta.dir, ".fk-routes-"));
    cpSync(APP, app, { recursive: true });
    const file = join(app, "routes/about.tsx");
    const original = await Bun.file(file).text();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: app, stdout: "pipe", stderr: "pipe" });
    try {
      const base = `http://localhost:${port}`;
      await ready(base);
      const before = clientSrc(await (await fetch(`${base}/`)).text());
      // the client's code changes: Bun bundles it again, under a new version
      await Bun.write(file, original.replace("<h1>About</h1>", "<h1>About us</h1>"));
      let after = before;
      let now = "";
      // (one save may be two versions, a few ms apart, one of them between the two requests: they come to agree)
      for (let i = 0; i < 100 && (after === before || after !== now); i++) {
        await Bun.sleep(50);
        after = clientSrc(await (await fetch(`${base}/`)).text());
        now = clientSrc(await (await fetch(`${base}/__fk/shell`)).text());
      }
      expect(after).not.toBe(before);
      expect(after).toBe(now);
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(app, { recursive: true, force: true });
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
      expect(await post.text()).toContain('<title data-fk="title">Second post</title>');
      expect((await fetch(`${base}/posts/nope`)).status).toBe(404);
      // a NUL in the path (%00) names no file in public/: the routes answer it, not a 500 (#37)
      expect((await fetch(`${base}/posts/a%00b`)).status).toBe(404);
      const missing = await fetch(`${base}/x/y`);
      expect(missing.status).toBe(404);
      expect((await missing.text()).replace(/<!--[^>]*-->/g, "")).toContain("<h1>Not found: /x/y</h1>");
      // a navigation's data: the route file's load, as JSON
      const data = await fetch(`${base}/posts/one/__fk/6.json`);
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
      const nav = await fetch(`${base}/vault/__fk/9.json`);
      expect(nav.headers.get("x-fk-redirect")).toBe("/about");
      expect(await (await fetch(`${base}/vault/__fk/9.json`, { headers: { ...member } })).json()).toEqual({ member: "ada" });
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

  test("fk build empties only a folder it built: never the app or a folder holding it (#146), routes/, public/ or a folder with other files", () => {
    const build = (outdir: string) => Bun.spawnSync([process.execPath, CLI, "build", "--outdir", outdir], { cwd: APP, stdout: "pipe", stderr: "pipe" });
    for (const [outdir, says] of [
      [".", "is the app's folder"],
      ["..", "holds the app"],
      ["routes", "is inside routes/"],
      ["public", "is inside public/"],
      ["public/out", "is inside public/"],
    ] as const) {
      const r = build(outdir);
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain(says);
    }
    // a folder holding the app whose names are all ones fk build writes: refused, the app kept
    const mono = mkdtempSync(join(tmpdir(), "fk-mono-"));
    try {
      mkdirSync(join(mono, "client", "routes"), { recursive: true });
      writeFileSync(join(mono, "client", "routes", "index.tsx"), "export default () => <p>x</p>;\n");
      const r = Bun.spawnSync([process.execPath, CLI, "build", "client", "--outdir", "."], { cwd: mono, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain("--outdir . holds the app (client)");
      expect(existsSync(join(mono, "client", "routes", "index.tsx"))).toBe(true);
    } finally {
      rmSync(mono, { recursive: true, force: true });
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

  test("a failed fk build keeps the previous build in its place; a successful one replaces it (#147)", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-build-"));
    try {
      mkdirSync(join(top, "routes"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <p>one</p>;\n");
      const build = () => Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(build().exitCode).toBe(0);
      const before = readFileSync(join(top, "dist/server.js"), "utf8");
      writeFileSync(join(top, "routes/broken.tsx"), "export default () => <p>{</p>;\n");
      expect(build().exitCode).toBe(1);
      expect(readFileSync(join(top, "dist/server.js"), "utf8")).toBe(before);
      // nothing left beside it
      expect(readdirSync(top).filter((f) => f.includes("fk-previous"))).toEqual([]);
      rmSync(join(top, "routes/broken.tsx"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <p>two</p>;\n");
      expect(build().exitCode).toBe(0);
      expect(readFileSync(join(top, "dist/server.js"), "utf8")).toContain("two");
      expect(readdirSync(top).filter((f) => f.includes("fk-previous"))).toEqual([]);
    } finally {
      rmSync(top, { recursive: true, force: true });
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
        expect(await (await fetch(`${base}/__fk/4.json`)).json()).toHaveLength(2);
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
  /** (a build's server sets its cookies Secure on localhost too; fk dev over plain HTTP, not: #264) */
  const answers = async (base: string, built = false) => {
    const secure = built ? " Secure;" : "";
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
    const name = secure === "" ? "fk-form" : "__Host-fk-form";
    expect(set[0]).toMatch(new RegExp(`^${name}=[\\w-]+; Path=/; Max-Age=60; HttpOnly;${secure} SameSite=Lax$`));
    const flash = set[0]!.split(";")[0]!;
    const shown = await fetch(base + "/news?tab=2", { headers: { cookie: flash } });
    const html = await shown.text();
    expect(html).toContain('<p id="said">Invalid e-mail</p>');
    expect(html).toContain('value="nope"');
    // sent with the page for its hydration, and deleted on its answer
    expect(html).toContain('"error":{"email":"nope","message":"Invalid e-mail"},"status":422');
    expect(shown.headers.getSetCookie()).toEqual([`${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly;${secure} SameSite=Lax`]);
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
    // (its middleware read the user's cookie: that visitor's page, no shared cache's, #265)
    expect((await fetch(base + "/news")).headers.get("cache-control")).toBe("private");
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
    expect([signed.status, signed.headers.get("location"), signed.headers.getSetCookie()]).toEqual([303, "/login", [`user=grace; Path=/; HttpOnly;${secure} SameSite=Lax`]]);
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
      await answers(base, true);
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

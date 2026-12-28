// File-based routing: the scan of a routes/ folder (src/build/routes-scan.ts) and
// the matching fk/routes does with it. The app end to end (server, data,
// the browser's bundle) is in cli-routes.test.ts.
import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, chainOf, configureSessions, openSession, session, serving, sessions, sqliteStore, d1Store, cookies, dataResponse, endpointResponse, error, findPage, fnResponse, formFlash, handshakes, locals, middlewareResponse, pageResponse, pages, pathsOf, prerender, redirect, respond, server, serverLoad, sitemap, type MiddlewareArgs, type RouteEntry, type RouteModule, type SessionStore } from "../src/routes";
import "./dom-shim";
import { FkElement } from "../src/internal";
import { manifest, routeKey, routeTypes, scanRoutes } from "../src/build/routes-scan";

/** A routes/ folder with these files (path → content). */
function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "fk-routes-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const page = "export default () => null;";

describe("scanning routes/", () => {
  test("files and folders are routes; layout.tsx is a layout; _ and . files, tests and declarations are not", () => {
    const root = folder({
      "layout.tsx": "export const load = () => 1;\n" + page,
      "index.tsx": page,
      "about.tsx": "export async function load() { return 1 }\n" + page,
      "posts/layout.tsx": page,
      "posts/[slug].tsx": "const load = () => 1; export { load };\n" + page,
      "[...rest].tsx": page,
      "_helper.tsx": page,
      ".hidden.tsx": page,
      "about.test.tsx": page,
      "types.d.ts": "export {};",
      "styles.css": "",
      "layout/index.tsx": page,
    });
    try {
      const routes = scanRoutes(root, () => {});
      const shown = routes.map((r) => `${r.kind} /${[...r.dir, r.seg].join("/")} ${r.load ? "load" : ""}`.trim());
      expect(shown).toEqual(["page /[...rest]", "page /about load", "page /", "page /layout/", "layout / load", "page /posts/[slug] load", "layout /posts/"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a route file that answers nothing (no default export, no handler), and two files for one path, are reported (#209)", () => {
    const root = folder({
      "p/helpers.ts": "export const slugify = (s: string) => s;",
      "p/[slug].tsx": page,
      "about.tsx": page,
      "about/index.tsx": page,
      "u/[id].tsx": page,
      "u/[name].tsx": page,
      "feed.json.ts": "export const GET = () => 1;",
      "re.tsx": 'export { default } from "./about";',
    });
    const warnings: string[] = [];
    try {
      scanRoutes(root, (m) => warnings.push(m));
      expect(warnings).toEqual([
        "p/helpers.ts: has no default export (a page's component) and no GET, POST… or fetch (an endpoint's): as it is, /p/helpers answers an error. A module of helpers goes outside routes/, or in a file whose name starts with _ (p/_helpers.ts)",
        "about/index.tsx and about.tsx answer the same path (/about): only one of them is ever answered; keep one",
        "u/[id].tsx and u/[name].tsx answer the same path (/u/[name]): only one of them is ever answered; keep one",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("handlers and a load taken out of an object: seen by the names they are exported as (#359)", () => {
    const root = folder({
      "auth.ts": 'import { handlers } from "../auth";\nexport const { GET, POST } = handlers;',
      "named.ts": "export const {\n  list: GET,\n  add: POST = GET,\n} = api;",
      "page.tsx": `export const { load } = data;\n${page}`,
      "other.ts": "export const { GET: read } = handlers;",
    });
    const warnings: string[] = [];
    try {
      const routes = scanRoutes(root, (m) => warnings.push(m));
      expect(routes.map((r) => [r.seg, r.kind, r.load])).toEqual([["auth", "endpoint", false], ["named", "endpoint", false], ["other", "page", false], ["page", "page", true]]);
      expect(warnings.map((w) => w.split(":")[0])).toEqual(["other.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("an export list: a load by the name it is exported as, not by its local name (#210)", () => {
    const root = folder({
      "a.tsx": "const getData = () => 1; export { getData as load };\n" + page,
      "b.tsx": "const load = () => 1; export { load as getData };\n" + page,
      "c.tsx": "const x = 1, load = () => 1; export { x, load };\n" + page,
      "api/d.ts": "const handler = () => null; export { handler as GET };",
    });
    try {
      const routes = scanRoutes(root, () => {});
      expect(routes.filter((r) => r.load).map((r) => r.seg)).toEqual(["a", "c"]);
      expect(routes.find((r) => r.seg === "d")!.kind).toBe("endpoint");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a page whose own code asks not to be indexed, or whose load only redirects, is marked noindex (the manifest's), read from its code", () => {
    const meta = (attrs: string) => `export default () => <>\n  <meta ${attrs} />\n  <p>don't</p>\n</>;\n`;
    const root = folder({
      "a.tsx": meta('name="robots" content="noindex"'),
      "b.tsx": meta("content='noindex, follow' name='robots'"),
      "c.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => redirect("/a");\n' + page,
      "d.tsx": 'export const load = async ({ params }: { params: {} }): Promise<Response> => { return redirect("/a") };\n' + page,
      "e.tsx": 'export async function load() {\n  return redirect("/a");\n}\n' + page,
      // not: shown in an example, in a comment, another meta, a redirect that depends
      "f.tsx": 'const code = `<meta name="robots" content="noindex">`;\n// <meta name="robots" content="noindex">\nexport default () => <pre>{code}</pre>;\n',
      "g.tsx": meta('name="robots" content="index"'),
      "h.tsx": 'export const load = ({ url }) => (url.search ? redirect("/a") : 1);\n' + page,
      // marked: "none" is noindex too; not: a meta under a condition (the page's only sometimes)
      "i.tsx": meta('name="robots" content="none"'),
      "j.tsx": 'export default (p: { draft: boolean }) => <>{p.draft && <meta name="robots" content="noindex" />}<p /></>;\n',
      "k.tsx": 'export default (p: { draft: boolean }) => <>{p.draft ? (\n  <meta name="robots" content="noindex" />\n) : null}</>;\n',
    });
    try {
      const routes = scanRoutes(root, () => {});
      expect(routes.filter((r) => r.noindex).map((r) => r.seg)).toEqual(["a", "b", "c", "d", "e", "i"]);
      expect(manifest(routes, "server")).toContain('seg: "a", load: false, noindex: true, mod: m0 },');
      expect(manifest(routes, "server")).toContain('seg: "f", load: false, mod: m5 },');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a name that looks like a layout but is not one is reported", () => {
    const root = folder({ "Layout.tsx": page, "posts/layouts.tsx": page });
    const warnings: string[] = [];
    try {
      scanRoutes(root, (m) => warnings.push(m));
      expect(warnings.length).toBe(2);
      expect(warnings[0]).toContain("a layout is `layout`");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("error.tsx is its folder's error page, in the browser's manifest; one with a load, none or a name like it is reported", () => {
    const root = folder({ "error.tsx": page, "admin/error.tsx": "export const load = () => 1;\n" + page, "posts/error.tsx": "export const x = 1;", "Errors.tsx": page, "error/index.tsx": page });
    const warnings: string[] = [];
    try {
      const routes = scanRoutes(root, (m) => warnings.push(m));
      const shown = routes.map((r) => `${r.kind} /${[...r.dir, r.seg].join("/")}`);
      expect(shown).toEqual(["page /Errors", "error /admin/", "page /error/", "error /", "error /posts/"]);
      expect(manifest(routes, "client")).toContain(`kind: "error", dir: [], seg: "", load: false, mod: () => import(`);
      expect(warnings).toEqual([
        "Errors.tsx: an error page is `error` + its extension, in lowercase (this one is a page at /Errors)",
        expect.stringContaining("admin/error.tsx: an error page has no load"),
        expect.stringContaining("posts/error.tsx: an error page's default export is the component"),
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the manifest: the server imports every module, the browser each when needed", () => {
    const root = folder({ "index.tsx": page });
    try {
      const routes = scanRoutes(root);
      expect(manifest(routes, "server")).toContain(`import * as m0 from ${JSON.stringify(join(root, "index.tsx"))};`);
      expect(manifest(routes, "client")).toContain(`mod: () => import(${JSON.stringify(join(root, "index.tsx"))})`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("scanning routes/: exports read from code, not from strings and comments", () => {
  test("a page showing `export const load` or `export const GET` in an example has no load, and is no endpoint", () => {
    const root = folder({
      // a docs page: its examples in a template, a string, JSX text and a comment
      "guide.tsx":
        'const example = `export const load = () => db.posts();\nexport const GET = () => ({ ok: true });`;\n' +
        'const other = "export const POST = 1; export const paths = prerender();";\n' +
        "// export const socket = { open() {} };\n" +
        "export default () => <pre>{example}{other} export const load = 1</pre>;\n",
      // the real ones still found
      "posts.tsx": "export const load = () => 1;\n" + page,
      "api/likes.ts": "export const POST = () => ({ n: 1 });\n",
    });
    try {
      const routes = scanRoutes(root, () => {});
      const at = (seg: string) => routes.find((r) => r.seg === seg)!;
      expect([at("guide").kind, at("guide").load, at("guide").paths]).toEqual(["page", false, false]);
      expect([at("posts").kind, at("posts").load]).toEqual(["page", true]);
      expect(at("likes").kind).toBe("endpoint");
      const warned: string[] = [];
      scanRoutes(root, (m) => warned.push(m));
      expect(warned).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("scanning endpoints", () => {
  test("a file with GET, POST… or fetch and no default export is an endpoint, never in the browser's manifest", () => {
    const root = folder({
      "index.tsx": page,
      "api/likes.ts": "export const GET = () => 1;\nexport async function POST() {}",
      "api/[...rest].ts": "const app = { fetch: () => new Response() };\nexport const fetch = app.fetch;",
      "api/listed.ts": "const DELETE = () => null; export { DELETE };",
      "api/helper.ts": "export const GETTER = 1;\nexport default 2;",
    });
    try {
      const routes = scanRoutes(root, () => {});
      expect(routes.map((r) => `${r.kind} /${[...r.dir, r.seg].join("/")}`)).toEqual([
        "endpoint /api/[...rest]",
        "page /api/helper",
        "endpoint /api/likes",
        "endpoint /api/listed",
        "page /",
      ]);
      const client = manifest(routes, "client");
      expect(client).not.toContain("likes.ts");
      expect(client).not.toContain("[...rest].ts");
      expect(manifest(routes, "server")).toContain("likes.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a page that also exports GET is reported: it stays a page", () => {
    const root = folder({ "post.tsx": "export const POST = () => 1;\n" + page });
    const warnings: string[] = [];
    try {
      expect(scanRoutes(root, (m) => warnings.push(m))[0]!.kind).toBe("page");
      expect(warnings[0]).toContain("an endpoint is a file of its own");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("endpoints", () => {
  const e = (id: string, dir: string[], seg: string, mod: RouteModule): RouteEntry => ({ id, kind: "endpoint", dir, seg, load: false, mod });
  const seen: string[] = [];
  const routes: RouteEntry[] = [
    { id: "rest", kind: "page", dir: [], seg: "[...rest]", load: false, mod: { default: () => null } },
    { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => null } },
    e("likes", ["api", "posts"], "[slug]", {
      GET: ({ params }) => ({ slug: params.slug, likes: 3 }),
      POST: async ({ request, params }) => new Response(`liked ${params.slug} ${await request.text()}`, { status: 201 }),
      DELETE: () => undefined,
    }),
    e("open", ["api"], "open", { POST: () => "ok", origins: ["https://app.example"] }),
    // a router, mounted: everything else under /api
    e("router", ["api"], "[...rest]", {
      fetch: (request) => {
        seen.push(`${request.method} ${new URL(request.url).pathname}`);
        return new Response("from the router");
      },
    }),
  ];
  const call = (path: string, init?: RequestInit) => endpointResponse(routes, new Request("http://site.test" + path, init));

  test("each method its handler, with the path's params; data is sent as JSON, undefined as 204", async () => {
    const get = (await call("/api/posts/hello"))!;
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toContain("application/json");
    expect(await get.json()).toEqual({ slug: "hello", likes: 3 });
    const post = (await call("/api/posts/hello", { method: "POST", body: "twice" }))!;
    expect(post.status).toBe(201);
    expect(await post.text()).toBe("liked hello twice");
    expect((await call("/api/posts/hello", { method: "DELETE" }))!.status).toBe(204);
  });

  test("a method it does not answer: 405 with Allow; HEAD from GET, with no body; OPTIONS answered", async () => {
    const put = (await call("/api/posts/hello", { method: "PUT" }))!;
    expect(put.status).toBe(405);
    expect(put.headers.get("allow")).toBe("GET, HEAD, POST, DELETE, OPTIONS");
    const head = (await call("/api/posts/hello", { method: "HEAD" }))!;
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toContain("application/json");
    expect(await head.text()).toBe("");
    const options = (await call("/api/posts/hello", { method: "OPTIONS" }))!;
    expect(options.status).toBe(204);
    expect(options.headers.get("allow")).toContain("POST");
  });

  test("a write from another site is refused, unless the endpoint lists it; reads and requests with no Origin pass", async () => {
    const from = (origin: string, method = "POST", extra: Record<string, string> = {}) => call("/api/posts/x", { method, headers: { origin, ...extra } });
    expect((await from("https://evil.example"))!.status).toBe(403);
    expect((await from("https://evil.example", "GET"))!.status).toBe(200);
    expect((await from("http://site.test"))!.status).toBe(201);
    expect((await call("/api/posts/x", { method: "POST" }))!.status).toBe(201);
    // behind a proxy: the host the browser asked for
    expect((await from("https://public.example", "POST", { "x-forwarded-host": "public.example" }))!.status).toBe(201);
    const listed = (origin: string) => call("/api/open", { method: "POST", headers: { origin } });
    expect((await listed("https://app.example"))!.status).toBe(200);
    expect((await listed("https://other.example"))!.status).toBe(403);
  });

  test("a mounted router gets every request under its path, unchanged; a more specific file answers its own", async () => {
    seen.length = 0;
    expect(await (await call("/api/users/7?x=1", { method: "PATCH" }))!.text()).toBe("from the router");
    expect(seen).toEqual(["PATCH /api/users/7"]);
    // /api/posts/[slug] and /api/open are files of their own
    expect(await (await call("/api/posts/a"))!.json()).toEqual({ slug: "a", likes: 3 });
    expect(seen.length).toBe(1);
  });

  test("a path a page answers more specifically is the page's: null, the app renders it", async () => {
    expect(await call("/")).toBeNull();
    expect(await call("/about")).toBeNull();
  });
});

describe("redirect() and error(): Responses, returned or thrown", () => {
  test("redirect: a 302 to a key filled with its parameters (encoded), or to any path", () => {
    const r = redirect("/login");
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/login");
    expect(redirect("/posts/[slug]", { params: { slug: "a b" } }).headers.get("location")).toBe("/posts/a%20b");
    expect(redirect("/docs/[...rest]", { params: { rest: "a b/c" } }).headers.get("location")).toBe("/docs/a%20b/c");
  });

  test("redirect() to a javascript: URL (from data) is an error: a static build would write it as a link, a page would go there (#266)", () => {
    for (const to of ["javascript:alert(1)", " JavaScript:alert(1)", "java\tscript:alert(1)"])
      expect(() => redirect(to as "/")).toThrow("fk expected a path or a URL to send the reader to, and found a javascript: URL");
    expect(redirect("https://pay.example/checkout").headers.get("location")).toBe("https://pay.example/checkout");
    expect(redirect("/javascript:x" as "/").headers.get("location")).toBe("/javascript:x");
  });

  test("error: its body as JSON, with its status", async () => {
    const r = error({ code: "AUTH" }, 401);
    expect(r.status).toBe(401);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.json()).toEqual({ code: "AUTH" });
  });

  const e = (id: string, seg: string, mod: RouteModule): RouteEntry => ({ id, kind: "endpoint", dir: ["api"], seg, load: false, mod });
  const p = (id: string, seg: string, load: RouteModule["load"]): RouteEntry => ({ id, kind: "page", dir: [], seg, load: true, mod: { default: () => null, load } });
  const routes: RouteEntry[] = [
    e("thrown", "thrown", { GET: () => { throw redirect("/login"); }, POST: () => { throw error({ code: "AUTH" }, 401); } }),
    e("returned", "returned", { GET: () => redirect("/login") }),
    e("fails", "fails", { GET: () => { throw new Error("db down"); } }),
    p("goes", "goes", async () => { throw redirect("/login"); }),
    p("returns", "returns", () => redirect("/login")),
    p("denied", "denied", () => { throw error({ code: "FORBIDDEN" }, 403); }),
    p("fine", "fine", () => ({ ok: true })),
  ];
  const at = (path: string, init?: RequestInit) => new Request("http://site.test" + path, init);

  test("an endpoint that returns or throws a Response answers with it; any other error is the server's", async () => {
    for (const path of ["/api/thrown", "/api/returned"]) {
      const r = (await endpointResponse(routes, at(path)))!;
      expect([r.status, r.headers.get("location")]).toEqual([302, "/login"]);
    }
    const denied = (await endpointResponse(routes, at("/api/thrown", { method: "POST" })))!;
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ code: "AUTH" });
    expect(endpointResponse(routes, at("/api/fails"))).rejects.toThrow("db down");
  });

  test("a rest sent on from a request's URL stays on this site, whatever slashes are encoded in it (#415)", async () => {
    const old = e("old", "[...rest]", { GET: ({ params }: { params: Record<string, string> }) => redirect("/[...rest]" as "/", { params: { rest: params.rest! } } as {}) } as RouteModule);
    for (const path of ["/api/%2Fevil.com/x", "/api/%2F%2Fevil.com/x", "/api//evil.com/x"]) {
      const r = (await endpointResponse([old], at(path)))!;
      expect([r.status, r.headers.get("location")]).toEqual([302, "/evil.com/x"]);
    }
  });

  test("a navigation's data: a load's redirect, thrown or returned, tells where to go; another status is sent as it is", async () => {
    const data = (path: string, id: string) => dataResponse(routes, at(path, { headers: { "x-fk-data": id } }));
    for (const [path, id] of [["/goes", "goes"], ["/returns", "returns"]] as const) {
      const r = (await data(path, id))!;
      expect(r.status).toBe(204);
      expect(r.headers.get("x-fk-redirect")).toBe("/login");
    }
    const denied = (await data("/denied", "denied"))!;
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ code: "FORBIDDEN" });
    expect(await (await data("/fine", "fine"))!.json()).toEqual({ ok: true });
  });

  test("a navigation's data with parent(): the layout's load runs on the server, once; its redirect is the page's", async () => {
    let users = 0;
    const tree: RouteEntry[] = [
      { id: "account", kind: "layout", dir: ["account"], seg: "", load: true, mod: { load: async () => (users++, { user: "ada" }) } },
      { id: "posts", kind: "page", dir: ["account"], seg: "posts", load: true, mod: { load: async ({ parent }) => {
        const { user } = (await parent("/account/layout")) as { user: string };
        const again = (await parent("/account/layout")) as { user: string };
        return { posts: [`${user}'s`], same: again.user === user };
      } } },
      { id: "closed", kind: "layout", dir: ["closed"], seg: "", load: true, mod: { load: () => redirect("/login") } },
      { id: "inside", kind: "page", dir: ["closed"], seg: "inside", load: true, mod: { load: async ({ parent }) => parent("/closed/layout") } },
    ];
    const data = (path: string, id: string) => dataResponse(tree, at(path, { headers: { "x-fk-data": id } }));
    expect(await (await data("/account/posts", "posts"))!.json()).toEqual({ posts: ["ada's"], same: true });
    expect(users).toBe(1);
    const closed = (await data("/closed/inside", "inside"))!;
    expect(closed.status).toBe(204);
    expect(closed.headers.get("x-fk-redirect")).toBe("/login");
  });

  test("a navigation's data only for a file that renders the path: another route's load is not run", async () => {
    let runs = 0;
    const tree: RouteEntry[] = [
      { id: "root", kind: "layout", dir: [], seg: "", load: true, mod: { load: () => "root" } },
      { id: "home", kind: "page", dir: [], seg: "", load: true, mod: { load: () => "home" } },
      { id: "admin", kind: "layout", dir: ["admin"], seg: "", load: true, mod: { load: () => redirect("/login") } },
      { id: "secrets", kind: "page", dir: ["admin"], seg: "secrets", load: true, mod: { load: () => (runs++, { secret: 1 }) } },
    ];
    const data = (path: string, id: string) => dataResponse(tree, at(path, { headers: { "x-fk-data": id } }));
    // the path's own files answer: its page and the layouts around it
    expect(await (await data("/", "home"))!.json()).toBe("home");
    expect(await (await data("/admin/secrets", "root"))!.json()).toBe("root");
    // a page or layout of another path: 404, its load never run
    for (const [path, id] of [["/", "secrets"], ["/", "admin"], ["/admin/secrets", "home"], ["/nowhere/at/all", "secrets"]]) {
      const r = (await data(path!, id!))!;
      expect(r.status).toBe(404);
      expect(await r.text()).toBe("no such data");
    }
    expect(runs).toBe(0);
  });
});

describe("route keys and types", () => {
  test("a file's key is its path in routes/ without the extension; an index is its folder's", () => {
    const root = "/app/routes";
    expect(routeKey(root, "/app/routes/index.tsx")).toBe("/");
    expect(routeKey(root, "/app/routes/posts/index.tsx")).toBe("/posts");
    expect(routeKey(root, "/app/routes/posts/[slug].tsx")).toBe("/posts/[slug]");
    expect(routeKey(root, "/app/routes/docs/[...rest].tsx")).toBe("/docs/[...rest]");
    expect(routeKey(root, "/app/routes/posts/layout.tsx")).toBe("/posts/layout");
    expect(routeKey(root, "/app/routes/api/likes.ts")).toBe("/api/likes");
  });

  test("the types name each file's key, kind and module, relative to .fk/", () => {
    const root = folder({ "routes/index.tsx": page, "routes/posts/[slug].tsx": page, "routes/api/likes.ts": "export const GET = () => 1;" });
    try {
      const routes = scanRoutes(join(root, "routes"));
      const types = routeTypes(join(root, "routes"), routes, join(root, ".fk/routes.d.ts"));
      expect(types).toContain('declare module "fk/router"');
      expect(types).toContain('"/": { kind: "page"; module: typeof import("../routes/index") };');
      expect(types).toContain('"/posts/[slug]": { kind: "page"; module: typeof import("../routes/posts/[slug]") };');
      expect(types).toContain('"/api/likes": { kind: "endpoint"; module: typeof import("../routes/api/likes") };');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("matching", () => {
  const r = (id: string, kind: "page" | "layout", dir: string[], seg: string): RouteEntry => ({ id, kind, dir, seg, load: false, mod: { default: () => null } });
  const routes = [
    r("rest", "page", [], "[...rest]"),
    r("home", "page", [], ""),
    r("about", "page", [], "about"),
    r("root", "layout", [], ""),
    r("new", "page", ["posts"], "new"),
    r("post", "page", ["posts"], "[slug]"),
    r("posts", "layout", ["posts"], ""),
  ];

  test("the most specific page wins, as the router ranks: static, then a parameter, then the rest", () => {
    expect(findPage(routes, "/")?.page.id).toBe("home");
    expect(findPage(routes, "/about")?.page.id).toBe("about");
    expect(findPage(routes, "/posts/new")?.page.id).toBe("new");
    expect(findPage(routes, "/posts/hello")).toEqual({ page: routes[5]!, params: { slug: "hello" } });
    expect(findPage(routes, "/posts/a%20b")?.params).toEqual({ slug: "a b" });
    expect(findPage(routes, "/x/y")).toEqual({ page: routes[0]!, params: { rest: "x/y" } });
  });

  test("a page's chain: its layouts, outermost first, then it", () => {
    expect(chainOf(routes, routes[5]!).map((e) => e.id)).toEqual(["root", "posts", "post"]);
    expect(chainOf(routes, routes[2]!).map((e) => e.id)).toEqual(["root", "about"]);
  });
});

describe("a parameter with an extension ([slug].json, [...path].md)", () => {
  const e = (id: string, dir: string[], seg: string, mod: RouteModule): RouteEntry => ({ id, kind: "endpoint", dir, seg, load: false, mod });
  const routes: RouteEntry[] = [
    { id: "rest", kind: "page", dir: [], seg: "[...rest]", load: false, mod: { default: () => null } },
    { id: "doc", kind: "page", dir: ["docs"], seg: "[slug]", load: false, mod: { default: () => null } },
    { id: "intro", kind: "page", dir: ["docs"], seg: "introduction", load: false, mod: { default: () => null } },
    e("md", ["docs"], "[...path].md", { GET: ({ params }) => new Response(`# ${params.path}`) }),
    e("json", ["posts"], "[slug].json", { GET: ({ params }) => ({ slug: params.slug }) }),
    { id: "post", kind: "page", dir: ["posts"], seg: "[slug]", load: false, mod: { default: () => null } },
  ];
  const call = (path: string) => endpointResponse(routes, new Request("http://site.test" + path));

  test("the parameter is the segment without it; the rest's, the path without it, slashes kept", async () => {
    expect(await (await call("/docs/introduction.md"))!.text()).toBe("# introduction");
    expect(await (await call("/docs/deploy/docker.md"))!.text()).toBe("# deploy/docker");
    expect(await (await call("/posts/hello.json"))!.json()).toEqual({ slug: "hello" });
  });

  test("more specific than the same parameter without one; a path without the extension, or with nothing before it, is not its", async () => {
    // a page beside it ([slug], introduction) keeps its own paths
    expect(findPage(routes, "/docs/introduction")?.page.id).toBe("intro");
    expect(findPage(routes, "/docs/other")?.page.id).toBe("doc");
    expect(await call("/docs/introduction")).toBeNull();
    expect(await call("/docs/.md")).toBeNull();
    expect(await call("/docs/a/.md")).toBeNull();
    expect(await call("/docs.md")).toBeNull();
    expect(await call("/posts/hello")).toBeNull();
    expect(await call("/posts/.json")).toBeNull();
    expect(await call("/posts/a/b.json")).toBeNull();
  });

  test("prerender()'s list fills it as a link does: the extension after the value", async () => {
    const md = routes[3]!;
    expect(await pathsOf(md, prerender(() => [{ path: "introduction" }, { path: "deploy/docker" }]))).toEqual(["/docs/introduction.md", "/docs/deploy/docker.md"]);
  });

  test("a name with a [ or ] fk cannot read is an error that shows the ones it reads", () => {
    for (const [file, says] of [
      ["docs/[...path]x.ts", 'routes/docs/[...path]x.ts: fk reads a parameter in a route\'s name as the whole file name, and found "[...path]x"'],
      ["post-[slug].tsx", 'found "post-[slug]"'],
      ["[slug.tsx", 'found "[slug"'],
      ["[...all]/index.tsx", "A rest ([...name]) is the path's end: make it a file, [...all].tsx or .ts"],
      ["[id].json/index.tsx", "A folder is [name], with no extension after it: put the extension on the file inside ([name].json.ts)"],
    ] as const) {
      const root = folder({ [file]: page });
      try {
        expect(() => scanRoutes(root, () => {})).toThrow(says);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
    const root = folder({ "[slug].json.ts": "export const GET = () => 1;", "docs/[...path].md.ts": "export const GET = () => 1;", "[a]/[b].tsx": page, "feed.xml.ts": "export const GET = () => 1;" });
    try {
      expect(scanRoutes(root, () => {}).map((r) => [...r.dir, r.seg].join("/"))).toEqual(["[a]/[b]", "[slug].json", "docs/[...path].md", "feed.xml"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("middleware", () => {
  test("middleware.ts is a folder's middleware: never a page, never in the browser's manifest; its types list it above each file", () => {
    const root = folder({
      "middleware.ts": "export default () => ({ id: 1 });",
      "index.tsx": page,
      "admin/middleware.ts": "export default async () => {};",
      "admin/index.tsx": "export const load = () => 1;\n" + page,
      "admin/users/[id].tsx": page,
      "admin/api.ts": "export const GET = () => 1;",
      "middleware/index.tsx": page,
    });
    try {
      const routes = scanRoutes(root, () => {});
      expect(routes.map((r) => `${r.kind} /${[...r.dir, r.seg].join("/")}`)).toEqual([
        "endpoint /admin/api",
        "page /admin/",
        "middleware /admin/",
        "page /admin/users/[id]",
        "page /",
        "page /middleware/",
        "middleware /",
      ]);
      expect(routes.find((r) => r.kind === "middleware")!.load).toBe(false);
      const client = manifest(routes, "client");
      expect(client).not.toContain("middleware.ts");
      expect(client).toContain("middleware/index.tsx");
      expect(manifest(routes, "server")).toContain(JSON.stringify(join(root, "admin/middleware.ts")));
      const types = routeTypes(root, routes, join(root, "../.fk/routes.d.ts"));
      expect(types).toContain('"/admin/users/[id]": { kind: "page"; module: typeof import(');
      expect(types).toContain('[id]"); middleware: ["/middleware", "/admin/middleware"] };');
      expect(types).toMatch(/"\/admin\/middleware": \{ kind: "middleware"; module: typeof import\("[^"]+"\); middleware: \["\/middleware"\] \};/);
      expect(types).toMatch(/"\/middleware": \{ kind: "middleware"; module: typeof import\("[^"]+"\) \};/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reported: a middleware with no default export, a near name, a file beside its folder that it does not run for", () => {
    const root = folder({
      "admin/middleware.ts": "export const run = () => {};",
      "posts/Middleware.ts": "export default () => {};",
      "vault.tsx": page,
      "vault/middleware.ts": "export default () => {};",
      "vault/index.tsx": page,
    });
    const warnings: string[] = [];
    try {
      scanRoutes(root, (m) => warnings.push(m));
      expect(warnings).toEqual([
        "admin/middleware.ts: a middleware's default export is the function that runs before the routes of its folder; this file has none",
        "posts/Middleware.ts: a middleware is `middleware` + its extension, in lowercase (this one is a page at /posts/Middleware)",
        "vault.tsx: answers /vault without vault/middleware.ts, which runs only for its folder's files: move it to vault/index.tsx",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const at = (path: string, init?: RequestInit) => new Request("http://site.test" + path, init);
  /** A site whose /admin needs `cookie: user=…`; each middleware's runs counted. */
  const site = () => {
    const runs: string[] = [];
    const signed = ({ request }: MiddlewareArgs) => request.headers.get("cookie")?.match(/user=(\w+)/)?.[1];
    const tree: RouteEntry[] = [
      { id: "top", kind: "middleware", dir: [], seg: "", load: false, mod: { default: (() => (runs.push("top"), { site: "fk" })) as never } },
      { id: "home", kind: "page", dir: [], seg: "", load: true, mod: { load: ({ locals }) => locals } },
      { id: "admin", kind: "middleware", dir: ["admin"], seg: "", load: false, mod: { default: ((a: MiddlewareArgs) => {
        runs.push(`admin(${JSON.stringify(a.locals)})`);
        const user = signed(a);
        if (!user) throw redirect("/login");
        return user === "eve" ? new Response("no", { status: 403 }) : { user, site: "admin" };
      }) as never } },
      { id: "panel", kind: "layout", dir: ["admin"], seg: "", load: true, mod: { load: ({ locals }) => (runs.push("panel load"), locals) } },
      { id: "secrets", kind: "page", dir: ["admin"], seg: "[id]", load: true, mod: { load: async ({ locals, params, parent }) => {
        runs.push("secrets load");
        return { ...locals, id: params.id, panel: await parent("/admin/layout") };
      } } },
      { id: "api", kind: "endpoint", dir: ["admin"], seg: "api", load: false, mod: { GET: ({ locals }) => (runs.push("api GET"), locals), POST: () => (runs.push("api POST"), null) } },
      { id: "hono", kind: "endpoint", dir: ["admin", "hono"], seg: "[...rest]", load: false, mod: { fetch: (r) => (runs.push("hono"), new Response(new URL(r.url).pathname)) } },
    ];
    return { runs, tree };
  };

  test("a page: its folders' middleware run first, outermost first, each once; a Response one gives is the answer, the page never loads", async () => {
    const { runs, tree } = site();
    // stopped: no user, a 302; a user refused, its 403
    const out = (await middlewareResponse(tree, at("/admin/7")))!;
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe("/login");
    expect((await middlewareResponse(tree, at("/admin/7", { headers: { cookie: "user=eve" } })))!.status).toBe(403);
    expect(runs).toEqual(["top", 'admin({"site":"fk"})', "top", 'admin({"site":"fk"})']);
    runs.length = 0;
    // let through: the loads get the locals, merged (the inner one wins), the
    // middleware run once for the whole request (the page, the layout, parent())
    const request = at("/admin/7", { headers: { cookie: "user=ada" } });
    expect(await middlewareResponse(tree, request)).toBeNull();
    const params = { id: "7" };
    const url = new URL(request.url);
    const page = await serverLoad(tree, tree[4]!, params, url, request);
    expect(page).toEqual({ site: "admin", user: "ada", id: "7", panel: { site: "admin", user: "ada" } });
    expect(runs).toEqual(["top", 'admin({"site":"fk"})', "secrets load", "panel load"]);
    // a page outside the folder: only the root's
    runs.length = 0;
    expect(await middlewareResponse(tree, at("/"))).toBeNull();
    expect(runs).toEqual(["top"]);
  });

  test("a load whose middleware has not run (a server of one's own) waits for it, and its Response is the load's", async () => {
    const { runs, tree } = site();
    const request = at("/admin/7");
    const out = serverLoad(tree, tree[4]!, { id: "7" }, new URL(request.url), request) as Promise<unknown>;
    expect(out).rejects.toBeInstanceOf(Response);
    await out.catch(() => {});
    expect(runs).toEqual(["top", 'admin({"site":"fk"})']);
  });

  test("a navigation's data: the page's middleware run first, their redirect is the navigation's; the load does not run", async () => {
    const { runs, tree } = site();
    const data = (path: string, id: string, cookie = "") => dataResponse(tree, at(path, { headers: { "x-fk-data": id, cookie } }));
    for (const id of ["secrets", "panel"]) {
      const r = (await data("/admin/7", id))!;
      expect(r.status).toBe(204);
      expect(r.headers.get("x-fk-redirect")).toBe("/login");
    }
    expect((await data("/admin/7", "secrets", "user=eve"))!.status).toBe(403);
    expect(runs.filter((r) => r.endsWith("load"))).toEqual([]);
    expect(await (await data("/admin/7", "panel", "user=ada"))!.json()).toEqual({ site: "admin", user: "ada" });
  });

  test("a page without a load: its middleware's answer, `null` when it lets it through; under none, or from another path, a 404 as before (#436)", async () => {
    const { runs, tree } = site();
    tree.push(
      { id: "tools", kind: "page", dir: ["admin"], seg: "tools", load: false, mod: { default: () => null } },
      { id: "note", kind: "page", dir: ["admin", "notes"], seg: "[id]", load: false, mod: { default: () => null, paths: prerender(() => [{ id: "a" }], { only: true }) } as never },
      { id: "bare", kind: "layout", dir: ["admin", "notes"], seg: "", load: false, mod: { default: () => null } },
    );
    const data = (path: string, id: string, cookie = "", from = tree) => dataResponse(from, at(path, { headers: { "x-fk-data": id, cookie } }));
    const out = (await data("/admin/tools", "tools"))!;
    expect([out.status, out.headers.get("x-fk-redirect")]).toEqual([204, "/login"]);
    expect((await data("/admin/tools", "tools", "user=eve"))!.status).toBe(403);
    const ok = (await data("/admin/tools", "tools", "user=ada"))!;
    expect([ok.status, ok.headers.get("cache-control"), await ok.json()]).toEqual([200, "no-store", null]);
    // a path its prerender({ only: true }) lists, and one it does not
    expect((await data("/admin/notes/a", "note", "user=ada"))!.status).toBe(200);
    expect((await data("/admin/notes/z", "note", "user=ada"))!.status).toBe(404);
    // not the page there; a layout without a load; no middleware above it: nothing runs
    runs.length = 0;
    expect((await data("/", "tools", "user=ada"))!.status).toBe(404);
    expect((await data("/admin/notes/a", "bare", "user=ada"))!.status).toBe(404);
    expect((await data("/admin/tools", "tools", "", tree.filter((e) => e.kind !== "middleware").map((e) => ({ ...e }))))!.status).toBe(404);
    expect(runs).toEqual([]);
  });

  test("the browser's manifest marks the pages without a load under a middleware, and nothing else; none for a site with no server (#436)", () => {
    const root = folder({
      "index.tsx": page,
      "admin/middleware.ts": "export default () => {};",
      "admin/layout.tsx": page,
      "admin/error.tsx": page,
      "admin/index.tsx": page,
      "admin/data.tsx": "export const load = () => 1;\n" + page,
      "admin/users/[id].tsx": page,
    });
    try {
      const routes = scanRoutes(root, () => {});
      const marked = (code: string) => code.split("\n").filter((l) => l.includes("guarded: true")).map((l) => /seg: "([^"]*)"/.exec(l)![1]);
      expect(marked(manifest(routes, "client"))).toEqual(["", "[id]"]);
      expect(marked(manifest(routes, "client", undefined, false))).toEqual([]);
      expect(marked(manifest(routes, "server"))).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("an endpoint: a write from another site refused before any middleware; then its middleware, whose locals the handler gets; a router mounted too", async () => {
    const { runs, tree } = site();
    expect((await endpointResponse(tree, at("/admin/api", { method: "POST", headers: { origin: "https://evil.example" } })))!.status).toBe(403);
    expect(runs).toEqual([]);
    expect((await endpointResponse(tree, at("/admin/api", { method: "POST" })))!.status).toBe(302);
    expect(runs).toEqual(["top", 'admin({"site":"fk"})']);
    expect(await (await endpointResponse(tree, at("/admin/api", { headers: { cookie: "user=ada" } })))!.json()).toEqual({ site: "admin", user: "ada" });
    expect((await endpointResponse(tree, at("/admin/hono/x")))!.status).toBe(302);
    expect(runs).not.toContain("hono");
    expect(await (await endpointResponse(tree, at("/admin/hono/x", { headers: { cookie: "user=ada" } })))!.text()).toBe("/admin/hono/x");
    expect(runs.filter((r) => r === "api POST")).toEqual([]);
  });

  test("a mounted router: a write from another site refused as an endpoint's, before its middleware; its file's origins let some in (#262)", async () => {
    const got: string[] = [];
    const router = (origins?: readonly string[] | "*"): RouteEntry[] => [
      { id: "api", kind: "endpoint", dir: ["api"], seg: "[...rest]", load: false, mod: { fetch: (r: Request) => (got.push(r.method), new Response("ok")), ...(origins !== undefined ? { origins } : {}) } },
    ];
    const evil = { headers: { origin: "https://evil.example" } };
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await endpointResponse(router(), at("/api/transfer", { method, ...evil })))!.status).toBe(403);
    expect(got).toEqual([]);
    // a read, its own site's write, one with no Origin: the router's
    expect((await endpointResponse(router(), at("/api/transfer", evil)))!.status).toBe(200);
    expect((await endpointResponse(router(), at("/api/transfer", { method: "POST", headers: { origin: "http://site.test" } })))!.status).toBe(200);
    expect((await endpointResponse(router(), at("/api/transfer", { method: "POST" })))!.status).toBe(200);
    expect((await endpointResponse(router(["https://evil.example"]), at("/api/transfer", { method: "POST", ...evil })))!.status).toBe(200);
    expect((await endpointResponse(router("*"), at("/api/transfer", { method: "POST", ...evil })))!.status).toBe(200);
  });

  describe("onResponse", () => {
    /** /admin's middleware stamps the answer; the root's times it (outside) and turns an error into a 503. */
    const tree = (log: string[]): RouteEntry[] => [
      { id: "top", kind: "middleware", dir: [], seg: "", load: false, mod: { default: (({ onResponse }: MiddlewareArgs) => {
        onResponse((response, error) => {
          log.push(`top ${response.status} ${response.headers.get("x-admin")} ${error instanceof Error ? error.message : error}`);
          response.headers.set("server-timing", "app");
          if (error !== undefined) return new Response("down", { status: 503 });
        });
      }) as never } },
      { id: "admin", kind: "middleware", dir: ["admin"], seg: "", load: false, mod: { default: (({ request, onResponse }: MiddlewareArgs) => {
        onResponse((response) => {
          log.push(`admin ${response.status}`);
          response.headers.append("set-cookie", "session=renewed");
          response.headers.set("x-admin", "1");
        });
        if (!request.headers.has("cookie")) throw redirect("/login");
        return { user: "ada" };
      }) as never } },
      { id: "page", kind: "page", dir: ["admin"], seg: "", load: true, mod: { load: ({ locals }) => locals } },
      { id: "api", kind: "endpoint", dir: ["admin"], seg: "api", load: false, mod: { GET: ({ locals }) => locals, POST: () => { throw new Error("db"); } } },
      { id: "open", kind: "endpoint", dir: [], seg: "open", load: false, mod: { GET: () => "open", POST: () => { throw new Error("db"); } } },
      { id: "bare", kind: "endpoint", dir: ["bare"], seg: "api", load: false, mod: { POST: () => { throw new Error("db"); } } },
    ];
    // fk's generated server, with a page rendered as its data
    const serve = (routes: RouteEntry[], request: Request) =>
      respond(
        request,
        (async () =>
          (request.headers.has("x-fk-data") ? await dataResponse(routes, request) : null) ??
          (await endpointResponse(routes, request)) ??
          (await middlewareResponse(routes, request)) ??
          new Response("page"))(),
      );

    test("each runs on the way out, the innermost first, on the page, its data, an endpoint; a redirect's headers changed too", async () => {
      const log: string[] = [];
      const routes = tree(log);
      const signed = { headers: { cookie: "a=1" } };
      for (const r of [
        await serve(routes, at("/admin", signed)),
        await serve(routes, at("/admin", { headers: { cookie: "a=1", "x-fk-data": "page" } })),
        await serve(routes, at("/admin/api", signed)),
      ]) {
        expect(r.status).toBe(200);
        expect(r.headers.get("set-cookie")).toBe("session=renewed");
        expect(r.headers.get("server-timing")).toBe("app");
      }
      expect(log).toEqual(["admin 200", "top 200 1 undefined", "admin 200", "top 200 1 undefined", "admin 200", "top 200 1 undefined"]);
      // stopped by its own middleware: a 302 (immutable headers), a navigation's 204
      log.length = 0;
      const out = await serve(routes, at("/admin"));
      expect(out.status).toBe(302);
      expect(out.headers.get("location")).toBe("/login");
      expect(out.headers.get("set-cookie")).toBe("session=renewed");
      const nav = await serve(routes, at("/admin", { headers: { "x-fk-data": "page" } }));
      expect([nav.status, nav.headers.get("x-fk-redirect"), nav.headers.get("x-admin")]).toEqual([204, "/login", "1"]);
      expect(log).toEqual(["admin 302", "top 302 1 undefined", "admin 204", "top 204 1 undefined"]);
    });

    test("an error: given as a 500 with it; a Response returned answers instead, otherwise the error goes on", async () => {
      const log: string[] = [];
      const routes = tree(log);
      const r = await serve(routes, at("/admin/api", { method: "POST", headers: { cookie: "a=1" } }));
      expect([r.status, await r.text()]).toEqual([503, "down"]);
      expect(log).toEqual(["admin 500", "top 500 1 db"]);
      // only the root's, which replaces it
      expect((await serve(routes, at("/open", { method: "POST" }))).status).toBe(503);
      // no callback replaces it: thrown as before
      const quiet: RouteEntry[] = [
        { id: "m", kind: "middleware", dir: [], seg: "", load: false, mod: { default: (({ onResponse }: MiddlewareArgs) => onResponse(() => {})) as never } },
        routes[5]!,
      ];
      await expect(serve(quiet, at("/bare/api", { method: "POST" }))).rejects.toThrow("db");
    });

    test("no middleware calls it: the answer as it is, the same Response, an error thrown as before", async () => {
      const routes = tree([]).slice(4);
      const res = new Response("x");
      const request = at("/");
      expect(await respond(request, Promise.resolve(res))).toBe(res);
      await expect(respond(at("/"), Promise.reject(new Error("db")))).rejects.toThrow("db");
      expect(await (await serve(routes, at("/open"))).json()).toBe("open");
    });
  });

  test("an app with no middleware: nothing to run", async () => {
    const tree: RouteEntry[] = [{ id: "home", kind: "page", dir: [], seg: "", load: true, mod: { load: ({ locals }) => locals } }];
    expect(await middlewareResponse(tree, at("/"))).toBeNull();
    const request = at("/");
    expect(serverLoad(tree, tree[0]!, {}, new URL(request.url), request)).toEqual({});
  });
});


describe("server functions", () => {
  const at = (path: string, init?: RequestInit) => new Request("http://site.test" + path, init);
  /** A call from the browser, as fk/fn sends it. */
  const call = (id: string, args: unknown, headers: Record<string, string> = {}) =>
    at("/__fk/fn/" + encodeURIComponent(id), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1", "x-fk-page": "/", ...headers }, body: JSON.stringify(args) });
  /** The root's middleware names the user; /admin's sends who is not an admin to the login page. */
  const routes: RouteEntry[] = [
    { id: "top", kind: "middleware", dir: [], seg: "", load: false, mod: { default: (({ request }: MiddlewareArgs) => ({ user: request.headers.get("x-user") ?? "anon" })) as never } },
    { id: "admin", kind: "middleware", dir: ["admin"], seg: "", load: false, mod: { default: (({ request }: MiddlewareArgs) => {
      if (!request.headers.has("x-admin")) throw redirect("/login");
      return { admin: true };
    }) as never } },
  ];
  // as fk's plugin writes them on the server: each with its id
  let likes = 0;
  const reg = server as unknown as (id: string, fn: (...args: any[]) => unknown) => (...args: any[]) => unknown;
  const like = reg("lib/posts.ts#like", async (slug: string, by: number) => ({ slug, likes: (likes += by), user: locals<"/">().user }));
  reg("lib/posts.ts#nothing", async () => {});
  reg("lib/posts.ts#nil", async () => null);
  reg("lib/posts.ts#refuse", async (code: string) => {
    if (code === "throw") throw error({ code }, 409);
    return error({ code }, 422);
  });
  reg("lib/posts.ts#away", async () => {
    throw redirect("/elsewhere");
  });
  reg("lib/posts.ts#back", async () => redirect("/elsewhere"));
  reg("lib/posts.ts#broken", async () => {
    throw new Error("db down");
  });
  reg("routes/admin/_actions.ts#publish", async (id: string) => ({ id, ...locals<"/admin">() }));

  test("a call runs the function with its arguments, after the root's middleware: its result as JSON, nothing kept", async () => {
    likes = 0;
    const r = await fnResponse(routes, call("lib/posts.ts#like", ["signals", 2], { "x-user": "ada" }));
    expect(r!.status).toBe(200);
    expect(r!.headers.get("cache-control")).toBe("no-store");
    expect(await r!.json()).toEqual({ slug: "signals", likes: 2, user: "ada" });
    expect(await (await fnResponse(routes, call("lib/posts.ts#like", ["signals", 3])))!.json()).toEqual({ slug: "signals", likes: 5, user: "anon" });
    // on the server it is the function itself
    expect(typeof like).toBe("function");
  });

  test("nothing returned is a 204, null is null", async () => {
    const none = await fnResponse(routes, call("lib/posts.ts#nothing", []));
    expect(none!.status).toBe(204);
    expect(await (await fnResponse(routes, call("lib/posts.ts#nil", [])))!.json()).toBeNull();
  });

  test("a Response thrown or returned is the answer; a redirect, for the browser to follow; an Error goes on", async () => {
    // an error(): marked, the call's { error, status }
    const thrown = await fnResponse(routes, call("lib/posts.ts#refuse", ["throw"]));
    expect([thrown!.status, await thrown!.json(), thrown!.headers.get("x-fk-error")]).toEqual([409, { code: "throw" }, "1"]);
    const returned = await fnResponse(routes, call("lib/posts.ts#refuse", ["no"]));
    expect([returned!.status, await returned!.json(), returned!.headers.get("x-fk-error")]).toEqual([422, { code: "no" }, "1"]);
    // any other Response: as it is, unmarked (the call rejects with it)
    reg("lib/posts.ts#teapot", async () => new Response("teapot", { status: 418 }));
    expect((await fnResponse(routes, call("lib/posts.ts#teapot", [])))!.headers.has("x-fk-error")).toBe(false);
    for (const id of ["lib/posts.ts#away", "lib/posts.ts#back"]) {
      const away = await fnResponse(routes, call(id, []));
      expect([away!.status, away!.headers.get("x-fk-redirect")]).toEqual([204, "/elsewhere"]);
    }
    // (fk's server answers it with a 500, and logs it, as any route's)
    await expect(fnResponse(routes, call("lib/posts.ts#broken", []))).rejects.toThrow("db down");
  });

  test("the middleware of its file's folder runs first: its locals, its redirect", async () => {
    const out = await fnResponse(routes, call("routes/admin/_actions.ts#publish", ["p1"]));
    expect([out!.status, out!.headers.get("x-fk-redirect")]).toEqual([204, "/login"]);
    const ok = await fnResponse(routes, call("routes/admin/_actions.ts#publish", ["p1"], { "x-admin": "1", "x-user": "ada" }));
    expect(await ok!.json()).toEqual({ id: "p1", user: "ada", admin: true });
  });

  test("what its folder's middleware refuses is answered without reading its body (#477)", async () => {
    const send = (headers: Record<string, string>, type = "application/json") => {
      let read = 0;
      const body = new ReadableStream({ pull: (c) => (read++ === 0 ? c.enqueue(new TextEncoder().encode('["p1"]')) : c.close()) }, { highWaterMark: 0 });
      const request = at("/__fk/fn/" + encodeURIComponent("routes/admin/_actions.ts#publish"), { method: "POST", headers: { "content-type": type, "x-fk-call": "1", "x-fk-page": "/admin", ...headers }, body, duplex: "half" } as RequestInit);
      return fnResponse(routes, request).then((r) => [r!.status, r!.headers.get("x-fk-redirect"), read]);
    };
    expect(await send({})).toEqual([204, "/login", 0]);
    // (a form with no boundary: refused by the middleware, not for its body)
    expect(await send({}, "multipart/form-data")).toEqual([204, "/login", 0]);
    expect((await send({ "x-admin": "1" }))[0]).toBe(200);
  });

  test("refused: an unknown id, another site, a body that is not JSON nor an array; other requests are not its", async () => {
    const unknown = await fnResponse(routes, call("lib/secret.ts#key", []));
    expect([unknown!.status, await unknown!.text()]).toEqual([404, "no server function lib/secret.ts#key"]);
    expect((await fnResponse(routes, at("/__fk/fn/%E0%A4%A", { method: "POST" })))!.status).toBe(404);
    const foreign = await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { origin: "https://evil.test" }));
    expect(foreign!.status).toBe(403);
    // the site's own pages call it
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { origin: "http://site.test" })))!.status).toBe(200);
    // another site's call is refused before its id is looked up (it learns none); one that says it is
    // cross-site with no Origin too; the scheme counts where the server knows the one asked (#219)
    expect((await fnResponse(routes, call("lib/secret.ts#key", [], { origin: "https://evil.test" })))!.status).toBe(403);
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { "sec-fetch-site": "cross-site" })))!.status).toBe(403);
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { "sec-fetch-site": "same-origin" })))!.status).toBe(200);
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { origin: "http://site.test", "x-forwarded-proto": "https" })))!.status).toBe(403);
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { origin: "https://site.test", "x-forwarded-proto": "https" })))!.status).toBe(200);
    const form = at("/__fk/fn/" + encodeURIComponent("lib/posts.ts#like"), { method: "POST", headers: { "content-type": "text/plain" }, body: "[]" });
    expect((await fnResponse(routes, form))!.status).toBe(415);
    // a media type in any case is that type (#218)
    expect((await fnResponse(routes, call("lib/posts.ts#like", ["a", 1], { "content-type": "Application/JSON; charset=UTF-8" })))!.status).toBe(200);
    const upper = at("/__fk/fn/" + encodeURIComponent("lib/forms.ts#subscribe"), { method: "POST", headers: { "content-type": "Application/X-WWW-Form-Urlencoded", origin: "http://site.test" }, body: "email=a" });
    expect((await fnResponse(routes, upper))!.status).not.toBe(415);
    expect((await fnResponse(routes, call("lib/posts.ts#like", { slug: "a" })))!.status).toBe(400);
    const bad = at("/__fk/fn/" + encodeURIComponent("lib/posts.ts#like"), { method: "POST", headers: { "content-type": "application/json" }, body: "[" });
    expect((await fnResponse(routes, bad))!.status).toBe(400);
    expect(await fnResponse(routes, at("/__fk/fn/" + encodeURIComponent("lib/posts.ts#like")))).toBeNull();
    expect(await fnResponse(routes, at("/posts", { method: "POST" }))).toBeNull();
  });

  // a folder with parameters: its middleware gets them from the page the call comes from
  const posts: RouteEntry[] = [
    ...routes,
    { id: "post", kind: "middleware", dir: ["posts", "[slug]"], seg: "", load: false, mod: { default: (({ params }: MiddlewareArgs) => ({ slug: params.slug })) as never } },
  ];
  reg("routes/posts/[slug]/_fns.ts#which", async () => locals());
  const subscribeFn = reg("lib/forms.ts#subscribe", async (form: FormData) => {
    const email = String(form.get("email") ?? "");
    if (email === "") return error({ code: "EMAIL" }, 422);
    if (email === "admin") throw redirect("/admin");
    if (email === "moved") return redirect("/moved");
    return { email };
  });
  /** A form the browser posts itself (no JavaScript): urlencoded, from a page of the site. */
  const posted = (id: string, body: string, from: string | null) =>
    at("/__fk/fn/" + encodeURIComponent(id), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://site.test", ...(from === null ? {} : { referer: "http://site.test" + from }) },
      body,
    });

  test("a folder with parameters: its middleware gets them from the page the call comes from; from a page outside it, a 400 that says so", async () => {
    const ok = await fnResponse(posts, call("routes/posts/[slug]/_fns.ts#which", [], { "x-fk-page": "/posts/hello", "x-user": "ada" }));
    expect(await ok!.json()).toEqual({ user: "ada", slug: "hello" });
    // deeper in it too
    expect(await (await fnResponse(posts, call("routes/posts/[slug]/_fns.ts#which", [], { "x-fk-page": "/posts/hi/comments" })))!.json()).toEqual({ user: "anon", slug: "hi" });
    const outside = await fnResponse(posts, call("routes/posts/[slug]/_fns.ts#which", [], { "x-fk-page": "/about" }));
    expect([outside!.status, await outside!.text()]).toEqual([400, "server function routes/posts/[slug]/_fns.ts#which is called from /about, outside its folder: its middleware needs the folder's parameters"]);
    // a form posted by the browser: the page is its Referer
    const form = await fnResponse(posts, posted("routes/posts/[slug]/_fns.ts#which", "", "/posts/from-form"));
    expect([form!.status, form!.headers.get("location")]).toEqual([303, "/posts/from-form"]);
  });

  /** What a form's 303 takes back to the page, in its cookie. */
  const flashed = (r: Response) => {
    const c = r.headers.getSetCookie().find((c) => c.startsWith("__Host-fk-form="));
    if (c === undefined) return undefined;
    // (when it ends: a minute from now, checked here)
    const { t, ...f } = JSON.parse(Buffer.from(c.slice(15, c.indexOf(";")), "base64url").toString());
    expect(Math.abs(t - Date.now() - 60_000)).toBeLessThan(5000);
    return f;
  };

  test("a form's result signed with the sessions' secret: one without its signature, or with another's, is not taken", async () => {
    process.env.SESSION_SECRET = "a long random secret";
    try {
      const back = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=ada%40site.test", "/news"));
      const cookie = back!.headers.getSetCookie()[0]!.split(";")[0]!;
      expect(cookie).toMatch(/^__Host-fk-form=[\w-]+\.[\w-]{43}$/);
      const page = (cookie: string) => new Request("http://site.test/news", { headers: { cookie } });
      const app = new FkElement(() => "page", {});
      expect(formFlash(page(cookie), app)).not.toBe(app);
      // a sibling subdomain's own: its data as it wants it, unsigned or signed with what it guesses
      const data = cookie.slice("__Host-fk-form=".length, cookie.indexOf("."));
      for (const forged of [`__Host-fk-form=${data}`, `__Host-fk-form=${data}.${"A".repeat(43)}`, `__Host-fk-form=${data}.`]) expect(formFlash(page(forged), app)).toBe(app);
      // one the server signed for someone else, set by that subdomain: under the only name it can use (a browser refuses it __Host-) (#480)
      expect(formFlash(page(cookie.replace("__Host-", "")), app)).toBe(app);
      // and one kept past its minute, whatever the browser says
      const { now } = Date;
      Date.now = () => now() + 61_000;
      try {
        expect(formFlash(page(cookie), app)).toBe(app);
      } finally {
        Date.now = now;
      }
    } finally {
      delete process.env.SESSION_SECRET;
    }
  });

  test("a form the browser posts: the function gets its FormData; the page shown again (303 back) with what it gave, or the redirect it gave", async () => {
    const back = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=ada%40site.test", "/news?tab=2"));
    expect([back!.status, back!.headers.get("location")]).toEqual([303, "/news?tab=2"]);
    expect(flashed(back!)).toEqual({ i: "lib/forms.ts#subscribe", p: "/news", d: { email: "ada@site.test" } });
    expect(back!.headers.getSetCookie()[0]).toEndWith("; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax");
    // a redirect, thrown or returned: there, with no result to flash
    const away = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=admin", "/news"));
    expect([away!.status, away!.headers.get("location"), flashed(away!)]).toEqual([303, "/admin", undefined]);
    const moved = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=moved", "/news"));
    expect([moved!.status, moved!.headers.get("location"), flashed(moved!)]).toEqual([303, "/moved", undefined]);
    // an error(), returned or thrown: its body and status
    const bad = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=", "/news"));
    expect([bad!.status, bad!.headers.get("location"), flashed(bad!)]).toEqual([303, "/news", { i: "lib/forms.ts#subscribe", p: "/news", e: { code: "EMAIL" }, s: 422 }]);
    // nothing returned: nothing to take back
    expect(flashed((await fnResponse(routes, posted("lib/posts.ts#nothing", "", "/news")))!)).toBeUndefined();
    // a Response that is no error() (not JSON) is the answer as it is, as is any with no page to go back to
    reg("lib/forms.ts#raw", async () => new Response("teapot", { status: 418 }));
    const raw = await fnResponse(routes, posted("lib/forms.ts#raw", "", "/news"));
    expect([raw!.status, await raw!.text()]).toEqual([418, "teapot"]);
    const lost = await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=", null));
    expect([lost!.status, await lost!.json()]).toEqual([422, { code: "EMAIL" }]);
    // the page's path, never another site's URL: "//evil.test" and "/\\evil.test" in a Location would leave the site
    for (const from of ["//evil.test/x", "/\\evil.test/x", "///evil.test/x"])
      expect((await fnResponse(routes, posted("lib/posts.ts#nothing", "", from)))!.headers.get("location")).toBe("/evil.test/x");
    // behind a proxy that ends TLS: the request's URL is the server's own, the page's host the one the proxy passes on
    const proxied = (headers: Record<string, string>) =>
      new Request("http://10.0.0.5:3000/__fk/fn/" + encodeURIComponent("lib/forms.ts#subscribe"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://shop.test", referer: "https://shop.test/news?tab=2", ...headers },
        body: "email=",
      });
    for (const headers of [{ "x-forwarded-host": "shop.test" }, { host: "shop.test" }] as Record<string, string>[]) {
      const r = await fnResponse(routes, proxied(headers));
      expect([r!.status, r!.headers.get("location"), flashed(r!)?.p]).toEqual([303, "/news?tab=2", "/news"]);
    }
    // a host that only starts as the site's, or is its user name, is another site
    for (const referer of ["https://shop.test.evil.test/news", "https://shop.test@evil.test/news"])
      expect((await fnResponse(routes, proxied({ host: "shop.test", origin: "https://shop.test", referer })))!.status).toBe(422);
    // a path a cookie's Path cannot hold: "/" (the page's path is in it)
    expect((await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=", "/a;b")))!.headers.getSetCookie()[0]).toContain("; Path=/;");
    // more than a browser keeps of a cookie: an error that says so, not a result dropped without a word
    await expect(fnResponse(routes, posted("lib/forms.ts#subscribe", "email=" + "x".repeat(4000), "/news"))).rejects.toThrow(
      "server function lib/forms.ts#subscribe: what it gave a form posted without JavaScript goes back to the page in a cookie, and this is",
    );
    // no Referer, or another site's: the home
    expect((await fnResponse(routes, posted("lib/forms.ts#subscribe", "email=a", null)))!.headers.get("location")).toBe("/");
    const elsewhere = at("/__fk/fn/" + encodeURIComponent("lib/forms.ts#subscribe"), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", referer: "https://evil.test/x" },
      body: "email=a",
    });
    expect((await fnResponse(routes, elsewhere))!.headers.get("location")).toBe("/");
    // from another site (its Origin): refused, as any call
    const foreign = at("/__fk/fn/" + encodeURIComponent("lib/forms.ts#subscribe"), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.test" },
      body: "email=a",
    });
    expect((await fnResponse(routes, foreign))!.status).toBe(403);
    // fk's call with a FormData (multipart): its result
    const data = new FormData();
    data.set("email", "ada@site.test");
    const js = at("/__fk/fn/" + encodeURIComponent("lib/forms.ts#subscribe"), { method: "POST", headers: { "x-fk-call": "1", "x-fk-page": "/news" }, body: data });
    expect(await (await fnResponse(routes, js))!.json()).toEqual({ email: "ada@site.test" });
  });

  test("its url, a form's action; with no routes (a server of one's own), no middleware", async () => {
    expect((subscribeFn as unknown as { url: string }).url).toBe("/__fk/fn/lib%2Fforms.ts%23subscribe");
    expect(await (await fnResponse([], call("routes/posts/[slug]/_fns.ts#which", [], { "x-fk-page": "/posts/a" })))!.json()).toEqual({});
  });

  test("called on the server: what the browser would get, { data } (JSON: a Date a string) or { error, status }; a redirect thrown", async () => {
    const at = reg("lib/posts.ts#at", async (late: boolean) => (late ? error({ code: "LATE" }, 409) : { when: new Date(0), none: undefined, n: 1 }));
    expect(await at(false)).toEqual({ data: { when: "1970-01-01T00:00:00.000Z", n: 1 } });
    expect(await at(true)).toEqual({ error: { code: "LATE" }, status: 409 });
    // thrown, the same
    expect(await (reg("lib/posts.ts#late", async () => { throw error({ code: "LATE" }, 409); }) as () => Promise<unknown>)()).toEqual({ error: { code: "LATE" }, status: 409 });
    // a redirect: the answer of what called it
    const away = await (reg("lib/posts.ts#leave", async () => redirect("/x")) as () => Promise<unknown>)().catch((e: unknown) => e);
    expect([(away as Response).status, (away as Response).headers.get("location")]).toEqual([302, "/x"]);
    // nothing returned: undefined
    expect(await (reg("lib/posts.ts#quiet", async () => {}) as () => Promise<unknown>)()).toEqual({ data: undefined });
  });

  test("locals() in a load and in an endpoint (and the server functions they call): the request's, from their middleware", async () => {
    const who = reg("lib/posts.ts#who", async () => locals<"/">().user);
    const tree: RouteEntry[] = [
      ...routes,
      { id: "home", kind: "page", dir: [], seg: "", load: true, mod: { load: async () => ({ direct: locals().user, called: ((await who()) as { data: unknown }).data }) } },
      { id: "api", kind: "endpoint", dir: [], seg: "who", load: false, mod: { GET: async () => ({ called: ((await who()) as { data: unknown }).data }) } },
    ];
    const signed = { headers: { "x-user": "ada" } };
    expect(await serverLoad(tree, tree.find((r) => r.id === "home")!, {}, new URL("http://site.test/"), at("/", signed))).toEqual({ direct: "ada", called: "ada" });
    expect(await (await endpointResponse(tree, at("/who", signed)))!.json()).toEqual({ called: "ada" });
  });

  test("the first calls, together: each runs in its own scope (locals() works in all)", () => {
    // a process of its own: the first calls of a server
    const script = `
      const { fnResponse, locals, server } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      server("lib/x.ts#who", async () => { await Bun.sleep(10); return locals(); });
      const call = () => fnResponse([], new Request("http://s.test/__fk/fn/" + encodeURIComponent("lib/x.ts#who"), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1" }, body: "[]" }));
      const out = await Promise.all([call(), call(), call(), call()]);
      console.log(JSON.stringify(out.map((r) => r.status)));
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stdout.toString().trim()).toBe("[200,200,200,200]");
  });

  test("locals() outside a call is an error that says so; server() without its id, too", () => {
    expect(() => locals()).toThrow("locals(): fk expected a request whose middleware ran (a server function, a load or an endpoint, while it runs), and found none: call it inside one of those");
    expect(() => (server as any)(async () => 1)).toThrow("server(): fk's plugin did not give this server function its id");
  });
});

describe("cookies()", () => {
  const at = (url: string, init?: RequestInit) => new Request(url, init);
  const reg = server as unknown as (id: string, fn: (...args: any[]) => unknown) => (...args: any[]) => unknown;
  /** The root's middleware reads the session; a load and a server function set cookies. */
  const routes: RouteEntry[] = [
    { id: "top", kind: "middleware", dir: [], seg: "", load: false, mod: { default: (() => ({ session: cookies().get("session") ?? null })) as never } },
    { id: "home", kind: "page", dir: [], seg: "", load: true, mod: { load: () => {
      cookies().set("seen", "1", { maxAge: 60 });
      return { session: locals().session, seen: cookies().get("seen") };
    } } },
  ];
  reg("lib/auth.ts#login", async (form: FormData) => {
    if (form.get("password") !== "ok") return error({ code: "WRONG" }, 401);
    cookies().set("session", "s-1");
    return { name: "ada", session: cookies().get("session") };
  });
  reg("lib/auth.ts#logout", async () => {
    cookies().delete("session");
  });
  const form = (id: string, body: string, base = "https://site.test", headers: Record<string, string> = {}) =>
    at(`${base}/__fk/fn/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", referer: base + "/login", ...headers }, body });
  /** fk's generated server, its page as its data. */
  const serve = (request: Request) =>
    respond(request, (async () => (request.method === "POST" ? await fnResponse(routes, request) : null) ?? (await dataResponse(routes, request)) ?? new Response("page"))());

  test("a server function sets one on its answer, with safe defaults; the form posted without JavaScript gets it with its 303", async () => {
    const r = await serve(form("lib/auth.ts#login", "password=ok"));
    expect([r.status, r.headers.get("location")]).toEqual([303, "/login"]);
    // (and what it returned, for the page: see formResult)
    expect(r.headers.getSetCookie()[0]).toBe("session=s-1; Path=/; HttpOnly; Secure; SameSite=Lax");
    expect(r.headers.getSetCookie()[1]).toStartWith("__Host-fk-form=");
    // fk's call: the result, the cookie, and get() sees what was set
    const js = await serve(form("lib/auth.ts#login", "password=ok", "https://site.test", { "x-fk-call": "1" }));
    expect(await js.json()).toEqual({ name: "ada", session: "s-1" });
    expect(js.headers.getSetCookie()).toHaveLength(1);
    // refused: no cookie
    const wrong = await serve(form("lib/auth.ts#login", "password=no", "https://site.test", { "x-fk-call": "1" }));
    expect([wrong.status, wrong.headers.getSetCookie()]).toEqual([401, []]);
  });

  test("delete; on localhost not Secure; SameSite=None always Secure; a name that is no token is an error", async () => {
    const out = await serve(form("lib/auth.ts#logout", "", "http://localhost:3000", { "x-fk-call": "1" }));
    expect(out.headers.getSetCookie()).toEqual(["session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax"]);
    reg("lib/auth.ts#odd", async (kind: string) => {
      if (kind === "none") cookies().set("embed", "a b;c", { sameSite: "none", httpOnly: false, path: "/app", domain: "site.test" });
      else cookies().set("bad name", "x");
    });
    const call = (kind: string) =>
      at("http://localhost/__fk/fn/" + encodeURIComponent("lib/auth.ts#odd"), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1" }, body: JSON.stringify([kind]) });
    expect((await fnResponse(routes, call("none")))!.headers.getSetCookie()).toEqual(["embed=a%20b%3Bc; Path=/app; Domain=site.test; Secure; SameSite=None"]);
    await expect(fnResponse(routes, call("bad"))).rejects.toThrow('cookies().set("bad name"): not a cookie name');
    // a maxAge or an expires that is no time: an error, never an attribute the browser ignores (#45)
    reg("lib/auth.ts#when", async (kind: string) => {
      if (kind === "nan") cookies().set("remember", "t", { maxAge: Number(undefined) * 86400 });
      else if (kind === "infinite") cookies().set("remember", "t", { maxAge: Infinity });
      else if (kind === "date") cookies().set("remember", "t", { expires: new Date("soon") });
      else cookies().set("remember", "t", { maxAge: 90.5, expires: new Date(Date.UTC(2030, 0, 1)) });
    });
    const when = (kind: string) =>
      at("http://localhost/__fk/fn/" + encodeURIComponent("lib/auth.ts#when"), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1" }, body: JSON.stringify([kind]) });
    await expect(fnResponse(routes, when("nan"))).rejects.toThrow('cookies().set("remember"): maxAge NaN: fk expected seconds, a finite number');
    await expect(fnResponse(routes, when("infinite"))).rejects.toThrow('cookies().set("remember"): maxAge Infinity: fk expected seconds');
    await expect(fnResponse(routes, when("date"))).rejects.toThrow('cookies().set("remember"): expires Invalid Date: fk expected a Date that is a time');
    expect((await fnResponse(routes, when("ok")))!.headers.getSetCookie()).toEqual(["remember=t; Path=/; Max-Age=90; Expires=Tue, 01 Jan 2030 00:00:00 GMT; HttpOnly; SameSite=Lax"]);
    // a path or a domain from a request cannot add attributes of its own
    reg("lib/auth.ts#at", async (path: string, domain?: string) => cookies().set("x", "1", { path, domain }));
    const set = (...args: unknown[]) =>
      at("http://localhost/__fk/fn/" + encodeURIComponent("lib/auth.ts#at"), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1" }, body: JSON.stringify(args) });
    await expect(fnResponse(routes, set("/; Domain=evil.test; SameSite=None"))).rejects.toThrow('cookies().set("x"): its path or domain has a ";" or a control character: "/; Domain=evil.test; SameSite=None"');
    await expect(fnResponse(routes, set("/", "site.test; Path=/admin"))).rejects.toThrow('its path or domain has a ";"');
    expect((await fnResponse(routes, set("/app", "site.test")))!.headers.getSetCookie()).toEqual(["x=1; Path=/app; Domain=site.test; HttpOnly; SameSite=Lax"]);
  });

  test("read in the middleware, set in a load: on the page's answer (its data request too)", async () => {
    const page = at("https://site.test/", { headers: { cookie: "session=s-9; other=%C3%A9" } });
    const r = await respond(page, (async () => {
      const data = await serverLoad(routes, routes[1]!, {}, new URL(page.url), page);
      return Response.json(data);
    })());
    expect(await r.json()).toEqual({ session: "s-9", seen: "1" });
    expect(r.headers.getSetCookie()).toEqual(["seen=1; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax"]);
    const nav = await serve(at("https://site.test/", { headers: { "x-fk-data": "home", cookie: "session=s-9" } }));
    expect(nav.headers.getSetCookie()).toEqual(["seen=1; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax"]);
  });

  test("an answer made from the visitor's cookies (read or set): Cache-Control private and Vary: Cookie, unless the app said how it is cached (#265)", async () => {
    const tree: RouteEntry[] = [
      { id: "reads", kind: "endpoint", dir: [], seg: "reads", load: false, mod: { GET: () => cookies().get("session") ?? "anon" } },
      { id: "sets", kind: "endpoint", dir: [], seg: "sets", load: false, mod: { GET: () => (cookies().set("seen", "1"), "ok") } },
      { id: "own", kind: "endpoint", dir: [], seg: "own", load: false, mod: { GET: () => new Response(cookies().get("session") ?? "anon", { headers: { "cache-control": "public, max-age=60", vary: "Accept-Language, cookie" } }) } },
      { id: "plain", kind: "endpoint", dir: [], seg: "plain", load: false, mod: { GET: () => "same for all" } },
    ];
    const get = async (path: string) => {
      const request = at("https://site.test" + path, { headers: { cookie: "session=s-1" } });
      const r = await respond(request, (async () => (await endpointResponse(tree, request)) ?? new Response("none"))());
      return [r.headers.get("cache-control"), r.headers.get("vary")];
    };
    expect(await get("/reads")).toEqual(["private", "Cookie"]);
    expect(await get("/sets")).toEqual(["private", "Cookie"]);
    expect(await get("/own")).toEqual(["public, max-age=60", "Accept-Language, cookie"]);
    expect(await get("/plain")).toEqual([null, null]);
  });

  test("an answer made from session().value is the visitor's as one made from cookies() is, signed in or not; one that does not read it is not (#280)", async () => {
    const tree: RouteEntry[] = [
      { id: "reads", kind: "endpoint", dir: [], seg: "reads", load: false, mod: { GET: () => (session().value as { user: string } | undefined)?.user ?? "anon" } },
      { id: "plain", kind: "endpoint", dir: [], seg: "plain", load: false, mod: { GET: () => "same for all" } },
    ];
    const id = "b".repeat(22);
    const store = { get: () => JSON.stringify({ d: { user: "ada" }, e: Date.now() + 60_000, m: 60 }), set: () => {}, delete: () => {} };
    configureSessions(sessions({ store, maxAge: 60 }));
    try {
      const get = async (path: string, cookie?: string) => {
        const request = at("https://site.test" + path, { headers: cookie === undefined ? {} : { cookie } });
        // (opened before the request's code runs, as the CLI's server does)
        await openSession(request);
        const r = await respond(request, (async () => (await endpointResponse(tree, request)) ?? new Response("none"))());
        return [await r.json(), r.headers.get("cache-control"), r.headers.get("vary")];
      };
      expect(await get("/reads", `session=${id}`)).toEqual(["ada", "private", "Cookie"]);
      expect(await get("/reads")).toEqual(["anon", "private", "Cookie"]);
      expect(await get("/plain", `session=${id}`)).toEqual(["same for all", null, null]);
    } finally {
      configureSessions();
    }
  });

  test("Secure by the host the browser asked for: a proxy on this machine asks for http://localhost, the site's cookies still Secure", async () => {
    const login = (url: string, headers: Record<string, string>) =>
      fnResponse(routes, at(url + "/__fk/fn/" + encodeURIComponent("lib/auth.ts#login"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-fk-call": "1", ...headers }, body: "password=ok" }));
    const secure = async (url: string, headers: Record<string, string>) => (await login(url, headers))!.headers.getSetCookie()[0]!.includes("; Secure");
    // the proxy passes the site's host on, or says the browser came by HTTPS
    expect(await secure("http://localhost:3000", { "x-forwarded-host": "shop.test" })).toBe(true);
    expect(await secure("http://localhost:3000", { host: "shop.test" })).toBe(true);
    expect(await secure("http://localhost:3000", { host: "localhost:3000", "x-forwarded-proto": "https" })).toBe(true);
    expect(await secure("http://127.0.0.1:3000", { "x-forwarded-proto": "https, http" })).toBe(true);
    // this machine itself, in development
    expect(await secure("http://localhost:3000", {})).toBe(false);
    expect(await secure("http://localhost:3000", { host: "localhost:3000" })).toBe(false);
    expect(await secure("http://[::1]:3000", {})).toBe(false);
    // a host that only starts as it
    expect(await secure("http://localhost.evil.test", {})).toBe(true);
    // opened by the machine's IP (a phone on the network): Secure, outside fk dev
    expect(await secure("http://192.168.0.10:3000", { host: "192.168.0.10:3000" })).toBe(true);
  });

  test("a build's server: Secure on localhost too (nginx's proxy_pass http://localhost:3000 sends that Host and no X-Forwarded-Proto) (#264)", async () => {
    const login = (url: string) =>
      fnResponse(routes, at(url + "/__fk/fn/" + encodeURIComponent("lib/auth.ts#login"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-fk-call": "1" }, body: "password=ok" }));
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect((await login("http://localhost:3000"))!.headers.getSetCookie()[0]).toContain("; Secure");
      expect((await login("http://127.0.0.1:3000"))!.headers.getSetCookie()[0]).toContain("; Secure");
    } finally {
      if (env === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = env;
    }
  });

  test("under fk dev: plain HTTP by any host not Secure (the app opened from a phone keeps its sign-in); HTTPS still Secure", async () => {
    const login = (url: string, headers: Record<string, string>) =>
      fnResponse(routes, at(url + "/__fk/fn/" + encodeURIComponent("lib/auth.ts#login"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-fk-call": "1", ...headers }, body: "password=ok" }));
    const secure = async (url: string, headers: Record<string, string>) => (await login(url, headers))!.headers.getSetCookie()[0]!.includes("; Secure");
    process.env.FK_DEV = "1";
    try {
      expect(await secure("http://192.168.0.10:3000", { host: "192.168.0.10:3000" })).toBe(false);
      expect(await secure("http://192.168.0.10:3000", { host: "192.168.0.10:3000", "x-forwarded-proto": "https" })).toBe(true);
      expect(await secure("https://dev.test", { host: "dev.test" })).toBe(true);
    } finally {
      delete process.env.FK_DEV;
    }
  });

  test("a Response the app shares between requests never keeps one user's cookies", async () => {
    const shared = new Response(null, { status: 204 });
    const one = at("https://site.test/");
    await serverLoad(routes, routes[1]!, {}, new URL(one.url), one);
    const r = await respond(one, Promise.resolve(shared));
    expect(r.headers.getSetCookie()).toHaveLength(1);
    expect(shared.headers.getSetCookie()).toEqual([]);
    // another request answered with it: none of the first's
    expect((await respond(at("https://site.test/other"), Promise.resolve(shared))).headers.getSetCookie()).toEqual([]);
  });

  test("set once the answer has gone (a streamed page's part under Suspense): an error, not a cookie lost; outside a request, an error", async () => {
    const request = at("https://site.test/");
    const late = reg("lib/auth.ts#late", async () => cookies().set("late", "1"));
    await respond(request, Promise.resolve(new Response("shell")));
    // a load under Suspense, after: the request's scope, its answer gone
    const after: RouteEntry = { id: "late", kind: "page", dir: [], seg: "late", load: true, mod: { load: () => late() } };
    await expect(Promise.resolve(serverLoad([after], after, {}, new URL(request.url), request))).rejects.toThrow('cookies().set("late"): the answer\'s headers are sent');
    expect(() => cookies()).toThrow("cookies(): fk expected a request to read them from (a middleware, a server function, a load or an endpoint, while it runs), and found none: call it inside one of those");
  });
});

describe("a server function with a schema; a form's fields; files in a call", () => {
  const reg = server as unknown as (id: string, a: unknown, b?: unknown, c?: unknown) => (...args: any[]) => Promise<any>;
  /** A Standard Schema written by hand (what Zod, Valibot and ArkType implement): `check` gives the issues, `to` the output. */
  const schema = <O>(check: (v: any) => { message: string; path?: (string | number | { key: string })[] }[], to: (v: any) => O = (v) => v) => ({
    "~standard": { version: 1 as const, vendor: "test", validate: async (v: unknown) => { const issues = check(v); return issues.length > 0 ? { issues } : { value: to(v) }; } },
  });
  const Signin = schema(
    (v) => [
      ...(typeof v?.email === "string" && v.email.includes("@") ? [] : [{ message: "Invalid e-mail", path: ["email"] }]),
      ...(typeof v?.age === "string" && !/^\d+$/.test(v.age) ? [{ message: "Not a number", path: [{ key: "age" }] }] : []),
    ],
    (v) => ({ ...v, age: v.age === undefined ? undefined : Number(v.age) }),
  );
  let ran = 0;
  const signIn = reg("lib/auth.ts#signIn", Signin, async (input: { email: string; age?: number }) => {
    ran++;
    if (input.email === "busy@site.test") return error({ tag: "BUSY" }, 503, { headers: { "retry-after": "5" } });
    return input;
  });
  const call = (id: string, init: RequestInit & { headers?: Record<string, string> }) =>
    fnResponse([], new Request("http://site.test/__fk/fn/" + encodeURIComponent(id), { method: "POST", ...init, headers: { "x-fk-call": "1", ...init.headers } }));
  const json = (id: string, args: unknown) => call(id, { headers: { "content-type": "application/json" }, body: JSON.stringify(args) });

  test("its input checked before it runs: the schema's output given to it; a failure { issues } with a 422, the function not run", async () => {
    ran = 0;
    const ok = (await json("lib/auth.ts#signIn", [{ email: "ada@site.test", age: "36" }]))!;
    expect(await ok.json()).toEqual({ email: "ada@site.test", age: 36 });
    const bad = (await json("lib/auth.ts#signIn", [{ email: "ada", age: "x" }]))!;
    expect([bad.status, bad.headers.get("x-fk-error"), await bad.json()]).toEqual([
      422,
      "1",
      { issues: [{ message: "Invalid e-mail", path: ["email"] }, { message: "Not a number", path: ["age"] }] },
    ]);
    expect(ran).toBe(1);
    // an error() it returns, with its headers
    const busy = (await json("lib/auth.ts#signIn", [{ email: "busy@site.test" }]))!;
    expect([busy.status, busy.headers.get("retry-after"), await busy.json()]).toEqual([503, "5", { tag: "BUSY" }]);
    // called on the server: the same check, the same results
    expect(await signIn({ email: "ada" })).toEqual({ error: { issues: [{ message: "Invalid e-mail", path: ["email"] }] }, status: 422 });
    expect(await signIn({ email: "ada@site.test", age: "1" })).toEqual({ data: { email: "ada@site.test", age: 1 } });
  });

  test("not a schema: an error naming what it found", () => {
    expect(() => reg("lib/auth.ts#odd", { parse() {} }, async () => 1)).toThrow("server function lib/auth.ts#odd: server(schema, fn) takes a Standard Schema first (Zod, Valibot, ArkType…), and found object");
  });

  test("a form posted to it: its fields as the schema's object (dots nested, [] or repeated a list, empty absent, files as sent)", async () => {
    let got: unknown;
    reg("lib/forms.ts#save", schema(() => []), async (input: unknown) => ((got = input), null));
    const form = new FormData();
    for (const [k, v] of [["name", "Ada"], ["nickname", ""], ["address.street", "Main"], ["address.city", "Rio"], ["tags[]", "a"], ["roles", "x"], ["roles", "y"], ["items.0.name", "pen"], ["items.1.name", "ink"]] as const) form.append(k, v);
    const photo = new File(["png"], "p.png", { type: "image/png" });
    form.append("photo", photo);
    form.append("empty", new File([], "", { type: "application/octet-stream" }));
    expect((await call("lib/forms.ts#save", { body: form }))!.status).toBe(200);
    expect(got).toEqual({ name: "Ada", address: { street: "Main", city: "Rio" }, tags: ["a"], roles: ["x", "y"], items: [{ name: "pen" }, { name: "ink" }], photo: (got as { photo: File }).photo });
    expect([await (got as { photo: File }).photo.text(), (got as { photo: File }).photo.name]).toEqual(["png", "p.png"]);
    // a form without JavaScript: the same, as urlencoded
    const posted = await fnResponse([], new Request("http://site.test/__fk/fn/" + encodeURIComponent("lib/forms.ts#save"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", referer: "http://site.test/news" }, body: "a.b=1&c%5B%5D=2" }));
    expect(posted!.status).toBe(303);
    expect(got).toEqual({ a: { b: "1" }, c: ["2"] });
  });

  test("a list's indexes are its items' order: rows removed in the page (items.3, items.7) are [0] and [1], no holes, a large index one item (#38)", async () => {
    let got: unknown;
    reg("lib/forms.ts#rows", schema(() => []), async (input: unknown) => ((got = input), null));
    const send = async (fields: [string, string][]) => {
      const form = new FormData();
      for (const [k, v] of fields) form.append(k, v);
      expect((await call("lib/forms.ts#rows", { body: form }))!.status).toBe(200);
      return got;
    };
    // rows 0–2 removed: one row left, more index than fields
    expect(await send([["items.3.name", "pen"], ["items.3.qty", "2"]])).toEqual({ items: [{ name: "pen", qty: "2" }] });
    // out of order, skipping: packed in their indexes' order
    expect(await send([["i.7", "c"], ["i.0", "a"], ["i.3", "b"], ["title", "t"]])).toEqual({ i: ["a", "b", "c"], title: "t" });
    // a large index: one item, not a list of its length
    expect(await send([["items.99999999.name", "x"]])).toEqual({ items: [{ name: "x" }] });
    // nested lists
    expect(await send([["g.5.items.2", "b"], ["g.5.items.1", "a"], ["g.9.items.0", "c"]])).toEqual({ g: [{ items: ["a", "b"] }, { items: ["c"] }] });
    // "00" and "0": one index; a list sent with [] gone into by index keeps its items
    expect(await send([["i.00", "a"], ["i.0", "b"]])).toEqual({ i: ["b"] });
    expect(await send([["t[]", "x"], ["t[]", "y"], ["t.5", "z"]])).toEqual({ t: ["x", "y", "z"] });
  });

  test("a form's field that reaches a prototype: a 400, nothing set", async () => {
    reg("lib/forms.ts#any", schema(() => []), async () => null);
    for (const name of ["__proto__.admin", "a.constructor.prototype.admin", "items.0.__proto__.admin"]) {
      const form = new FormData();
      form.append(name, "1");
      const r = (await call("lib/forms.ts#any", { body: form }))!;
      expect(r.status).toBe(400);
      expect(await r.text()).toContain(`a form's field ${JSON.stringify(name)}`);
    }
    expect(({} as { admin?: unknown }).admin).toBeUndefined();
  });

  test("a list's part that is no index (tags.length): a 400, the list's length never set", async () => {
    let called = false;
    reg("lib/forms.ts#tags", schema(() => []), async () => ((called = true), null));
    for (const [second, value] of [["tags.length", "4294967295"], ["tags.length", "abc"], ["tags.length.x", "1"], ["tags.push", "1"]] as const) {
      const form = new FormData();
      form.append("tags.0", "x");
      form.append(second, value);
      const r = (await call("lib/forms.ts#tags", { body: form }))!;
      expect(r.status).toBe(400);
      expect(await r.text()).toContain(`a form's field ${JSON.stringify(second)}: fk expected an index after "tags"`);
    }
    expect(called).toBe(false);
  });

  test("a form of many fields is read in one pass; past maxFields (1000) a 413, a name past 32 parts a 400, the function not run (#256)", async () => {
    let called = 0;
    reg("lib/forms.ts#many", schema(() => []), async () => (called++, null));
    const form = (n: number) => {
      const f = new FormData();
      for (let i = 0; i < n; i++) f.append(`k${i}`, "v");
      return f;
    };
    expect((await call("lib/forms.ts#many", { body: form(1000) }))!.status).toBe(200);
    const big = (await call("lib/forms.ts#many", { body: form(1001) }))!;
    expect([big.status, await big.text()]).toEqual([413, "server function lib/forms.ts#many: a form of more than 1000 fields (a call's files count): fk refused it. To take more: server(fn, { maxFields: 5000 })"]);
    // its own limit
    reg("lib/forms.ts#more", schema(() => []), async () => (called++, null), { maxFields: 50000 });
    const t = performance.now();
    expect((await call("lib/forms.ts#more", { body: form(40000) }))!.status).toBe(200);
    // one pass: 40k distinct names in well under a second (one getAll per name took 4.5 s)
    expect(performance.now() - t).toBeLessThan(1500);
    const deep = new FormData();
    deep.append(Array(10000).fill("a").join("."), "1");
    expect((await call("lib/forms.ts#many", { body: deep }))!.status).toBe(400);
    expect(called).toBe(2);
  });

  test("a call's many files are placed in one pass over its form, not one for each (#475)", async () => {
    let got = 0;
    reg("lib/files.ts#many", async (files: File[]) => void (got = files.filter((f) => f instanceof File).length));
    const form = new FormData();
    form.append("args", JSON.stringify([Array.from({ length: 900 }, (_, i) => ({ "fk:file": i }))]));
    for (let i = 0; i < 900; i++) form.append(String(i), new File([], "f"));
    // get() scans the form from its start: 130,000 empty files, 9 MB, took the server 29 s
    const { get } = FormData.prototype;
    let scans = 0;
    FormData.prototype.get = function (name: string) {
      scans++;
      return get.call(this, name);
    };
    try {
      expect((await call("lib/files.ts#many", { headers: { "x-fk-files": "1" }, body: form }))!.status).toBe(204);
    } finally {
      FormData.prototype.get = get;
    }
    expect([got, scans]).toEqual([900, 0]);
    // past maxFields, refused: 1000 files are taken, 1001 are not (#485)
    for (const [n, status] of [[1000, 204], [1001, 413]] as const) {
      const f = new FormData();
      f.append("args", JSON.stringify([Array.from({ length: n }, (_, i) => ({ "fk:file": i }))]));
      for (let i = 0; i < n; i++) f.append(String(i), new File([], "f"));
      expect((await call("lib/files.ts#many", { headers: { "x-fk-files": "1" }, body: f }))!.status).toBe(status);
    }
  });

  test("files in a call's arguments: each put back in its place ({ \"fk:file\": n }); a number with no file, one used twice, a text: refused", async () => {
    let got: unknown;
    reg("lib/files.ts#upload", async (o: unknown, n: unknown) => ((got = [o, n]), 1));
    const form = (args: unknown, files: [string, Blob][]) => {
      const f = new FormData();
      f.append("args", JSON.stringify(args));
      for (const [n, b] of files) f.append(n, b);
      return call("lib/files.ts#upload", { headers: { "x-fk-files": "1" }, body: f });
    };
    const a = new File(["A"], "a.txt");
    expect((await form([{ doc: { "fk:file": 0 }, list: [{ "fk:file": 1 }, 2] }, 3], [["0", a], ["1", new Blob(["B"])]]))!.status).toBe(200);
    const [o, n] = got as [{ doc: File; list: [Blob, number] }, number];
    expect([await o.doc.text(), o.doc.name, await o.list[0].text(), o.list[1], n]).toEqual(["A", "a.txt", "B", 2, 3]);
    // a number with no file, a file placed twice, a text sent where a file goes, no JSON: 400
    for (const [args, files] of [
      [[{ doc: { "fk:file": 3 } }], [["0", a]]],
      [[{ a: { "fk:file": 0 }, b: { "fk:file": 0 } }], [["0", a]]],
      [[{ doc: { "fk:file": "x" } }], [["x", a]]],
      [[{ doc: { "fk:file": 0 } }], []],
    ] as [unknown, [string, Blob][]][]) {
      got = undefined;
      const r = (await form(args, files))!;
      expect([JSON.stringify(args), r.status, got]).toEqual([JSON.stringify(args), 400, undefined]);
    }
    const text = new FormData();
    text.append("args", '[{"doc":{"fk:file":0}}]');
    text.append("0", "not a file");
    expect((await call("lib/files.ts#upload", { headers: { "x-fk-files": "1" }, body: text }))!.status).toBe(400);
    // a "__proto__" key: left as JSON made it, the object's prototype untouched
    expect((await form(['{"__proto__":{"fk:file":0}}'], [["0", a]]))!.status).toBe(200);
    const raw = new FormData();
    raw.append("args", '[{"__proto__":{"fk:file":0}}]');
    raw.append("0", a);
    expect((await call("lib/files.ts#upload", { headers: { "x-fk-files": "1" }, body: raw }))!.status).toBe(200);
    expect(Object.getPrototypeOf((got as [object])[0])).toBe(Object.prototype);
  });
});

describe("a resource on the server fetching a server function (a direct call)", () => {
  test("its data; its error() the resource's error, as in the browser", async () => {
    const { resource } = await import("../src/resource");
    const reg = server as unknown as (id: string, fn: (...a: any[]) => unknown) => (...a: any[]) => Promise<unknown>;
    const count = reg("lib/direct.ts#count", async (slug: string) => (slug === "gone" ? error({ code: "GONE" }, 410) : { likes: 3 }));
    const ok = resource(() => "a", (slug) => count(slug));
    const gone = resource(() => "gone", (slug) => count(slug));
    await new Promise((r) => setTimeout(r));
    expect(ok.value).toEqual({ likes: 3 });
    expect([(gone.error as Response).status, await (gone.error as Response).json()]).toEqual([410, { code: "GONE" }]);
  });
});

describe("prerender()'s paths, by route", () => {
  test("one prerender() exported by two routes (a re-export): each gets its own path", async () => {
    const shared = prerender();
    const index: RouteEntry = { id: "1", kind: "page", dir: ["docs"], seg: "", load: false, mod: {} };
    const intro: RouteEntry = { id: "2", kind: "page", dir: ["docs"], seg: "intro", load: false, mod: {} };
    expect(await pathsOf(index, shared as never)).toEqual(["/docs"]);
    expect(await pathsOf(intro, shared as never)).toEqual(["/docs/intro"]);
    // asked again: the same, once each
    expect(await pathsOf(index, shared as never)).toEqual(["/docs"]);
  });
});

describe("pages() and sitemap()", () => {
  const page = (id: string, dir: string[], seg: string, mod: RouteModule = { default: () => null }): RouteEntry => ({ id, kind: "page", dir, seg, load: false, mod });
  const routes: RouteEntry[] = [
    page("0", [], ""),
    page("1", [], "about"),
    // with parameters: its list's paths; without a list, none (its paths are the app's)
    page("2", ["posts"], "[slug]", { default: () => null, paths: prerender(() => [{ slug: "a b" }, { slug: "c" }]) } as RouteModule),
    page("3", ["users"], "[id]"),
    // its own code asks not to be indexed (routes-scan's mark): left out, with a server and without
    { ...page("6", [], "private"), noindex: true },
    { id: "4", kind: "endpoint", dir: [], seg: "sitemap.xml", load: false, mod: { GET: () => sitemap("https://acme.com/") } as RouteModule },
    { id: "5", kind: "layout", dir: [], seg: "", load: false, mod: { default: () => null } },
  ];

  test("pages(): each page without parameters, each listed path; a sitemap of them, absolute and escaped", async () => {
    const res = (await endpointResponse(routes, new Request("http://localhost/sitemap.xml")))!;
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(await pages()).toEqual(["/", "/about", "/posts/a%20b", "/posts/c"]);
    const xml = await res.text();
    expect([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(["https://acme.com/", "https://acme.com/about", "https://acme.com/posts/a%20b", "https://acme.com/posts/c"]);
  });

  test("an endpoint with paths = prerender() and no files (fk dev): run on each request; outside its list with only, a 404", async () => {
    const api: RouteEntry = { id: "a", kind: "endpoint", dir: ["api"], seg: "[slug]", load: false, mod: { GET: ({ params }: { params: { slug: string } }) => ({ slug: params.slug }), paths: prerender(() => [{ slug: "x" }, { slug: "c++" }, { slug: "a:b" }], { only: true }) } as unknown as RouteModule };
    expect(await (await endpointResponse([api], new Request("http://localhost/api/x")))!.json()).toEqual({ slug: "x" });
    expect((await endpointResponse([api], new Request("http://localhost/api/y")))!.status).toBe(404);
    // a listed path however it is written: as the browser sends it, as href() writes it (#59)
    for (const [p, slug] of [["/api/c++", "c++"], ["/api/c%2B%2B", "c++"], ["/api/a:b", "a:b"], ["/api/a%3ab", "a:b"]])
      expect(await (await endpointResponse([api], new Request("http://localhost" + p)))!.json()).toEqual({ slug });
  });

  test("redirect() to a path with a space or letters past ASCII: its Location percent-encoded as UTF-8, a %2B already there kept (#62)", () => {
    expect(redirect("/café").headers.get("location")).toBe("/caf%C3%A9");
    expect(redirect("/日本?q=ação#a b").headers.get("location")).toBe("/%E6%97%A5%E6%9C%AC?q=a%C3%A7%C3%A3o#a%20b");
    expect(redirect("/tags/c%2B%2B?x=1&y=2").headers.get("location")).toBe("/tags/c%2B%2B?x=1&y=2");
    expect(redirect("https://exemplo.com/ação").headers.get("location")).toBe("https://exemplo.com/a%C3%A7%C3%A3o");
  });

  test("sitemap(): the app's own entries, lastmod as given or a Date's; escaped", async () => {
    const xml = await (await sitemap("https://acme.com", ["/x?a&b", { path: "/y", lastmod: new Date("2026-12-01T00:00:00Z") }, { path: "/z", lastmod: "2026-12" }])).text();
    expect(xml).toContain("<url><loc>https://acme.com/x?a&amp;b</loc></url>");
    expect(xml).toContain("<url><loc>https://acme.com/y</loc><lastmod>2026-12-01T00:00:00.000Z</lastmod></url>");
    expect(xml).toContain("<lastmod>2026-12</lastmod>");
  });

  test("fk dev: a listed page that answered a redirect fk could not read in its code is a warning, once", async () => {
    const moved = page("7", [], "moved");
    const res = await pageResponse([moved], new Request("http://localhost/moved"), async () => redirect("/about"));
    expect(res.status).toBe(302);
    const warned: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => warned.push(m);
    try {
      await sitemap("https://acme.com", ["/moved", "/about"]);
      await sitemap("https://acme.com", ["/moved"]);
    } finally {
      console.warn = warn;
    }
    expect(warned.length).toBe(1);
    expect(warned[0]).toContain("sitemap(): /moved answered a redirect (to /about) in fk dev, and a sitemap lists pages for search engines to index: have its load return redirect() at once");
  });

  test("plural(): a language's categories (0 is one in Portuguese, other in English); zero, given, an exact 0 in every language (#40)", () => {
    // a process of its own: routes/i18n.ts is the server's, once
    const script = `
      const { configureLocales, locales, plural } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "pt", others: [] }));
      const items = (n) => plural(n, { one: n + " item", other: n + " itens" });
      const counted = (n) => plural(n, { zero: "Nenhum item", one: n + " item", other: n + " itens" });
      console.log([items(0), items(1), items(1.5), items(2), counted(0), counted(1), counted(2)].join("|"));
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("0 item|1 item|1.5 item|2 itens|Nenhum item|1 item|2 itens\n");
  });

  test("the root sends a reader to their language by Accept-Language's weights: q=0 is not one, spaces and a Q in any case read (RFC 9110)", () => {
    // a process of its own: routes/i18n.ts is the server's, once
    const script = `
      const { configureLocales, locales, localize } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "en", others: ["pt"] }));
      const go = (al) => {
        const r = localize(new Request("http://site.test/", { headers: { accept: "text/html", "accept-language": al } }));
        return r instanceof Response ? r.headers.get("location") : "stays";
      };
      console.log(["pt;q=0, de", "de, pt; q=0.5", "de, pt ;q=0.5", "PT;Q=0.5", "fr;q=abc, pt;q=0.1", "pt-BR,en;q=0.9"].map(go).join("|"));
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("stays|/pt|/pt|/pt|/pt|/pt\n");
  });

  test("the root sends a reader to their language when the app names it with a region or a script (#404)", () => {
    // a process of its own: routes/i18n.ts is the server's, once
    const script = `
      const { configureLocales, locales, localize } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "en", others: ["pt-BR", "zh-Hans", "zh-Hant"] }));
      const go = (al) => {
        const r = localize(new Request("http://site.test/", { headers: { accept: "text/html", "accept-language": al } }));
        return r instanceof Response ? r.headers.get("location") : "stays";
      };
      console.log(["pt", "pt-PT,pt;q=0.9", "zh-Hant-TW", "zh-TW", "zh", "en-GB,pt;q=0.9", "*", "x_y, fr", ""].map(go).join("|"));
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("/pt-BR|/pt-BR|/zh-Hant|/zh-Hant|/zh-Hans|stays|stays|stays|stays\n");
  });
  test("the root reads a long Accept-Language for the price of a short one: its first tags, each locale's script worked out once (#478)", () => {
    const script = `
      const { configureLocales, locales, localize } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "en", others: ["pt-BR", "es", "fr", "de", "it", "ja", "ko", "zh-Hans", "zh-Hant", "ru"] }));
      let made = 0;
      Intl.Locale = class extends Intl.Locale { constructor(...a) { super(...a); made++; } };
      const go = (accept) => localize(new Request("https://s.test/", { headers: { accept: "text/html", "accept-language": accept } }))?.headers.get("location") ?? "stays";
      const tags = (n) => Array.from({ length: n }, (_, k) => String.fromCharCode(97 + (k % 26), 97 + (((k / 26) | 0) % 26)) + "x").join(",");
      console.log(go(tags(3876)), made);
      // the locales': not again; one tag of 15 kB: none
      made = 0;
      console.log(go("xx,pt-PT"), go("a-".repeat(7500) + "a"), made);
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("stays 31\n/pt-BR stays 2\n");
  });


  test("the default locale's prefix alone is the reader's choice of its home: remembered on the way to the root, never kept by a cache (#435)", () => {
    // a process of its own: the deploy base is read once, as is routes/i18n.ts
    const script = `
      process.env.FK_BASE = "/repo";
      const R = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      R.configureLocales(R.locales({ default: "en", others: ["pt"] }));
      const go = (path, headers = {}, method = "GET") => {
        const r = R.localize(R.baseRequest(new Request("http://site.test/repo" + path, { method, headers: { accept: "text/html", cookie: "locale=pt", ...headers } })));
        if (!(r instanceof Response)) return console.log("page");
        console.log(r.status, r.headers.get("location"), r.headers.get("cache-control"), r.headers.getSetCookie().map((c) => c.split(";")[0]).join());
      };
      go("/en/");
      go("/en?q=1&to=//evil.com");
      go("/en//");
      // the root, before and after it: the cookie's
      go("/");
      go("/", { cookie: "locale=en", "accept-language": "pt" });
      // cookies refused: the reader's language, and no loop
      go("/", { cookie: "", "accept-language": "pt" });
      // no page asked for, or none by the reader yet: no choice
      go("/en/", { accept: "*/*" });
      go("/en/", {}, "HEAD");
      go("/en/", { "sec-purpose": "prefetch;prerender" });
      // a page under it: moved for good
      go("/en/posts/x?q=1");
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString().split("\n").slice(0, -1)).toEqual([
      "302 /repo/ no-store locale=en",
      "302 /repo/?q=1&to=//evil.com no-store locale=en",
      "302 /repo/ no-store locale=en",
      "302 /repo/pt null ",
      "page",
      "302 /repo/pt null ",
      "302 /repo/ no-store ",
      "302 /repo/ no-store ",
      "503 null no-store ",
      "301 /repo/posts/x?q=1 null ",
    ]);
  });

  test("with locales, a call whose page header is no path nor URL: as one with none, never a 500", () => {
    // a process of its own: routes/i18n.ts is the server's, once
    const script = `
      const { configureLocales, locales, localize, localeBase } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "en", others: ["pt"] }));
      const call = (h) => localize(new Request("http://site.test/__fk/fn/x", { method: "POST", headers: h }));
      for (const h of [{ "x-fk-page": "abc" }, { referer: "::" }, { "x-fk-page": "http://[" }]) console.log(call(h) instanceof Request);
      // the page's locale; its header as sent (the routes read its path without the prefix)
      const r = call({ "x-fk-page": "http://site.test/pt/posts" });
      console.log(localeBase(r), r.headers.get("x-fk-page"));
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe("true\ntrue\ntrue\n/pt http://site.test/pt/posts\n");
  });

  test("under --base and a locale: a form posted without JavaScript goes back to its page (prefix and query), its result read there; a call from a folder with parameters is in it (#199, #200, #201)", () => {
    // a process of its own: the deploy base is read once, as is routes/i18n.ts
    const script = `
      process.env.FK_BASE = "/repo";
      const R = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      const { FkElement } = await import(${JSON.stringify(join(import.meta.dir, "../src/internal.ts"))});
      R.configureLocales(R.locales({ default: "en", others: ["pt"] }));
      // (formFlash renders the page's app: a document, after the locales are the server's)
      await import(${JSON.stringify(join(import.meta.dir, "dom-shim.ts"))});
      R.server("lib/forms.ts#name", async (form) => ({ name: form.get("name") }));
      R.server("routes/q/[slug]/_fns.ts#slug", async () => R.locals().slug);
      const routes = [{ id: "q", kind: "middleware", dir: ["q", "[slug]"], seg: "", load: false, mod: { default: ({ params }) => ({ slug: params.slug }) } }];
      // as fk's server: the base, then the locale
      const pipe = (req) => { const b = R.baseRequest(req); return b instanceof Response ? b : R.localize(b); };
      const fn = (id, headers, body) => R.fnResponse(routes, pipe(new Request("http://site.test/repo/__fk/fn/" + encodeURIComponent(id), { method: "POST", headers: { origin: "http://site.test", ...headers }, body })));
      for (const from of ["/repo/form", "/repo/pt/form?x=1"]) {
        const back = await fn("lib/forms.ts#name", { "content-type": "application/x-www-form-urlencoded", referer: "http://site.test" + from }, "name=bob");
        const cookie = back.headers.getSetCookie()[0];
        console.log(back.status, back.headers.get("location"), cookie.split("; ")[1]);
        const page = pipe(new Request("http://site.test" + from, { headers: { cookie: cookie.split(";")[0], accept: "text/html" } }));
        const app = new FkElement(() => "page", {});
        console.log(R.formFlash(page, app) !== app);
      }
      const call = await fn("routes/q/[slug]/_fns.ts#slug", { "content-type": "application/json", "x-fk-call": "1", "x-fk-page": "/repo/pt/q/abc" }, "[]");
      console.log(call.status, await call.text());
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    expect(r.stderr.toString()).toBe("");
    expect(r.stdout.toString()).toBe(["303 /repo/form Path=/", "true", "303 /repo/pt/form?x=1 Path=/", "true", '200 "abc"', ""].join("\n"));
  });

  test("sitemap() with locales: each page once per locale, under its prefix, each with every locale's version and x-default", () => {
    // a process of its own: routes/i18n.ts is the server's, once
    const script = `
      const { configureLocales, locales, sitemap } = await import(${JSON.stringify(join(import.meta.dir, "../src/routes.ts"))});
      configureLocales(locales({ default: "en", others: ["pt"] }));
      console.log(await (await sitemap("https://acme.com/", ["/", "/a&b"])).text());
    `;
    const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
    const alt = (en: string, pt: string) =>
      `<xhtml:link rel="alternate" hreflang="en" href="${en}"/><xhtml:link rel="alternate" hreflang="pt" href="${pt}"/><xhtml:link rel="alternate" hreflang="x-default" href="${en}"/>`;
    const home = alt("https://acme.com/", "https://acme.com/pt");
    const ab = alt("https://acme.com/a&amp;b", "https://acme.com/pt/a&amp;b");
    expect(r.stdout.toString()).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
        `<url><loc>https://acme.com/</loc>${home}</url>\n<url><loc>https://acme.com/pt</loc>${home}</url>\n` +
        `<url><loc>https://acme.com/a&amp;b</loc>${ab}</url>\n<url><loc>https://acme.com/pt/a&amp;b</loc>${ab}</url>\n</urlset>\n\n`,
    );
  });

  test("sitemap(): a path percent-encoded as the protocol takes it (an escape kept)", async () => {
    const xml = await (await sitemap("https://acme.com", ["/posts/olá mundo", "/a%20b", "/100%", "/q\"<x>", "/about", { path: "/about", lastmod: "2026" }])).text();
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://acme.com/posts/ol%C3%A1%20mundo", "https://acme.com/a%20b", "https://acme.com/100%25", "https://acme.com/q%22%3Cx%3E", "https://acme.com/about", "https://acme.com/about"]);
  });

  test("pages(): a prerender() list that fails is asked again, not failed for good (#372)", async () => {
    let down = true;
    const list = () => (down ? Promise.reject(new Error("db down")) : Promise.resolve([{ slug: "a" }]));
    const now: RouteEntry[] = [
      page("0", ["posts"], "[slug]", { default: () => null, paths: prerender(list) } as RouteModule),
      { id: "1", kind: "endpoint", dir: [], seg: "sitemap.xml", load: false, mod: { GET: () => sitemap("https://acme.com/") } as RouteModule },
    ];
    const ask = () => endpointResponse(now, new Request("http://localhost/sitemap.xml"));
    await expect(ask()).rejects.toThrow("db down");
    down = false;
    expect(await (await ask())!.text()).toContain("https://acme.com/posts/a");
  });

  test("pages(): a POST through renderToResponse (a server of one's own beside the routes) keeps the routes it lists (#299)", async () => {
    const { renderToResponse } = await import("../src/server");
    const tree: RouteEntry[] = [{ id: "about", kind: "page", dir: [], seg: "about", load: false, mod: { default: () => null } as never }];
    await fnResponse(tree, new Request("https://site.test/"));
    expect(await pages()).toEqual(["/about"]);
    const r = await renderToResponse(() => "x", { request: new Request("https://site.test/form", { method: "POST" }) });
    expect(r.status).toBe(200);
    expect(await pages()).toEqual(["/about"]);
  });

  test("pages(): requests at once share one pass of the middleware; the built server keeps it an hour, but not one a middleware failed in (#521)", async () => {
    const was = [process.env.NODE_ENV, Date.now] as const;
    let ran = 0;
    let answer: () => unknown = () => ({});
    const tree: RouteEntry[] = [
      { id: "m", kind: "middleware", dir: ["posts"], seg: "", load: false, mod: { default: (async () => (ran++, await Bun.sleep(1), answer())) as never } },
      page("p", ["posts"], "[slug]", { default: () => null, paths: prerender(() => Array.from({ length: 20 }, (_, i) => ({ slug: "p" + i }))) } as RouteModule),
      { id: "e", kind: "endpoint", dir: ["feed"], seg: "", load: false, mod: { GET: async () => (await pages()).length } as RouteModule },
    ];
    /** How many pages `n` requests at once got, and the middleware's runs. */
    const ask = async (n: number) => {
      ran = 0;
      const got = await Promise.all(Array.from({ length: n }, async () => (await (await endpointResponse(tree, new Request("http://localhost/feed")))!.json()) as number));
      return [[...new Set(got)], ran];
    };
    try {
      expect(await ask(10)).toEqual([[20], 20]);
      // in development, asked again
      expect(await ask(1)).toEqual([[20], 20]);
      process.env.NODE_ENV = "production";
      // a middleware down: what it lets through, not kept
      const real = answer;
      answer = () => (ran % 2 ? new Response("", { status: 503 }) : {});
      const [some, runs] = await ask(1);
      expect([(some as number[])[0]! < 20, runs]).toEqual([true, 20]);
      answer = real;
      expect(await ask(10)).toEqual([[20], 20]);
      expect(await ask(10)).toEqual([[20], 0]);
      // the list is the caller's to change
      (await pages()).length = 0;
      expect((await pages()).length).toBe(20);
      Date.now = () => was[1]() + 3601_000;
      expect(await ask(3)).toEqual([[20], 20]);
    } finally {
      process.env.NODE_ENV = was[0];
      Date.now = was[1];
    }
  });

  test("pages(): a page behind a middleware that answers a visitor with no cookie (a guard) is left out; one that only gives locals stays", async () => {
    const asked: string[] = [];
    const tree: RouteEntry[] = [
      page("p0", [], "about"),
      { id: "m1", kind: "middleware", dir: ["admin"], seg: "", load: false, mod: { default: (({ url, request }: MiddlewareArgs) => {
        asked.push(url.pathname);
        if (!request.headers.get("cookie")) throw redirect("/login");
        return { user: "ada" };
      }) as never } },
      page("p1", ["admin"], ""),
      page("p2", ["admin"], "users"),
      { id: "m2", kind: "middleware", dir: ["blog"], seg: "", load: false, mod: { default: (() => ({ theme: "dark" })) as never } },
      page("p3", ["blog"], ""),
      { id: "e", kind: "endpoint", dir: [], seg: "sitemap.xml", load: false, mod: { GET: () => sitemap("https://acme.com") } as RouteModule },
    ];
    const xml = await (await endpointResponse(tree, new Request("http://localhost/sitemap.xml")))!.text();
    expect([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual(["https://acme.com/about", "https://acme.com/blog"]);
    asked.length = 0;
    expect(await pages()).toEqual(["/about", "/blog"]);
    // each guarded path asked once per call, as a search engine would
    expect(asked).toEqual(["/admin", "/admin/users"]);
  });

  test("sitemap(): a Date's lastmod as toISOString writes it, across days, years, before 1970", async () => {
    const times = [0, -1, 5, Date.UTC(2026, 0, 1, 23, 59, 59, 999), Date.UTC(2026, 0, 2, 0, 0, 0, 10), Date.UTC(2026, 0, 2, 7, 5, 9, 120), Date.UTC(1969, 11, 31, 1), Date.UTC(10000, 0, 1), 8.64e15, -8.64e15];
    const xml = await (await sitemap("https://acme.com", times.map((t, i) => ({ path: "/d" + i, lastmod: new Date(t) })))).text();
    expect([...xml.matchAll(/<lastmod>([^<]+)</g)].map((m) => m[1])).toEqual(times.map((t) => new Date(t).toISOString()));
  });

  test("sitemap(): a lastmod that is no W3C date, or an invalid Date, is an error with the format", async () => {
    await expect(sitemap("https://acme.com", [{ path: "/x", lastmod: "yesterday" }])).rejects.toThrow('sitemap(): /x\'s lastmod: fk expected a Date or a W3C date ("2026-12-01", "2026-12-01T10:00:00Z"), and found "yesterday"');
    await expect(sitemap("https://acme.com", [{ path: "/x", lastmod: new Date("nope") }])).rejects.toThrow("and found an invalid Date");
    expect(await (await sitemap("https://acme.com", [{ path: "/x", lastmod: "2026-12-01T10:00:00-03:00" }])).text()).toContain("<lastmod>2026-12-01T10:00:00-03:00</lastmod>");
  });

  test("fk dev: a listed page that renders a noindex from outside its file is a warning, in either order; a page that answers 200 is none", async () => {
    // as renderToResponse gives a page rendered whole: its HTML under fk.page
    const html = (body: string) => {
      const res = new Response(body, { headers: { "content-type": "text/html" } });
      (res as unknown as Record<symbol, string>)[Symbol.for("fk.page")] = body;
      return res;
    };
    const NOINDEX = '<html><head><meta name="robots" content="noindex"></head><body>x</body></html>';
    const warned: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => warned.push(m);
    try {
      // a page that answers 200 (no noindex): nothing to say
      await pageResponse([page("d1", [], "fine")], new Request("http://localhost/fine"), async () => html("<html><body>ok</body></html>"));
      await sitemap("https://acme.com", ["/fine"]);
      expect(warned).toEqual([]);
      // rendered, then listed (its body as bytes, as a page read from its stream)
      await pageResponse([page("d2", [], "hidden")], new Request("http://localhost/hidden"), async () => {
        const bytes = new TextEncoder().encode(NOINDEX);
        const res = new Response(bytes, { headers: { "content-type": "text/html" } });
        (res as unknown as Record<symbol, Uint8Array>)[Symbol.for("fk.page")] = bytes;
        return res;
      });
      await sitemap("https://acme.com", ["/hidden"]);
      // listed, then rendered
      await sitemap("https://acme.com", ["/later"]);
      await pageResponse([page("d3", [], "later")], new Request("http://localhost/later"), async () => html(NOINDEX));
      // marked in its own file (left out of pages()): not this warning's
      await pageResponse([{ ...page("d4", [], "marked"), noindex: true }], new Request("http://localhost/marked"), async () => html(NOINDEX));
      await sitemap("https://acme.com", ["/marked"]);
    } finally {
      console.warn = warn;
    }
    expect(warned.length).toBe(2);
    expect(warned[0]).toContain('sitemap(): /hidden renders <meta name="robots" content="noindex"> from outside its file (a layout, a component) in fk dev, and a sitemap lists pages for search engines to index: write the meta in routes/hidden\'s own file');
    expect(warned[1]).toContain("sitemap(): /later renders");
  });

  test("sitemap(): the site's origin only, an entry a path, at most 50,000: each an error with the fix", async () => {
    await expect(sitemap("acme.com", [])).rejects.toThrow('sitemap(): fk expected the site\'s origin, as "https://acme.com", and found "acme.com"');
    await expect(sitemap("https://acme.com/blog", [])).rejects.toThrow("a path after it is the deploy base, which fk adds (fk build --base)");
    await expect(sitemap("https://acme.com", ["about"])).rejects.toThrow('fk expected each entry a page\'s path ("/posts/x") or { path, lastmod }, and found "about"');
    await expect(sitemap("https://acme.com", Array.from({ length: 50001 }, (_, i) => `/${i}`))).rejects.toThrow("sitemap(): 50001 URLs, and a sitemap holds 50,000 URLs and 50 MB at most: split the list");
  });
});

describe("a session renewed by its request (#151)", () => {
  /** A store whose writes are slower than its deletes. */
  const kept = new Map<string, string>();
  const store = {
    get: (id: string) => kept.get(id),
    set: async (id: string, text: string) => (await Bun.sleep(20), void kept.set(id, text)),
    delete: (id: string) => void kept.delete(id),
  };
  /** What the store has a session under: its id's SHA-256, the id in the cookie alone (#479). */
  const keyOf = (id: string) => new Bun.CryptoHasher("sha256").update(id).digest("base64url");
  const routes: RouteEntry[] = [
    { id: "logout", kind: "endpoint", dir: [], seg: "logout", load: false, mod: { POST: () => (session().value, session().clear(), { ok: true }) } as never },
    { id: "login", kind: "endpoint", dir: [], seg: "login", load: false, mod: { POST: () => (session().value, session().set({ user: "bob" }), { ok: true }) } as never },
    { id: "reads", kind: "endpoint", dir: [], seg: "reads", load: false, mod: { POST: () => session().value } as never },
    { id: "plain", kind: "endpoint", dir: [], seg: "plain", load: false, mod: { POST: () => new Response("same for all", { headers: { "cache-control": "public, s-maxage=300" } }) } as never },
  ];
  /** A request with a session past half its lifetime (10 s, 4 s left): it renews as it is read. */
  const call = async (path: string) => {
    const id = "a".repeat(22);
    kept.clear();
    kept.set(keyOf(id), JSON.stringify({ d: { user: "ada" }, e: Date.now() + 4000, m: 10 }));
    const request = new Request(`https://site.test${path}`, { method: "POST", headers: { cookie: `session=${id}`, origin: "https://site.test" } });
    await openSession(request);
    const r = await respond(request, (async () => (await endpointResponse(routes, request))!)());
    return { id, cookie: r.headers.getSetCookie().find((c) => c.startsWith("session="))! };
  };

  test("a sign-out deletes the cookie and the session; a sign-in keeps only the new id", async () => {
    configureSessions(sessions({ store, maxAge: 10 }));
    try {
      const out = await call("/logout");
      expect(out.cookie).toContain("Max-Age=0");
      expect(kept.size).toBe(0);
      const login = await call("/login");
      expect(kept.has(keyOf(login.id))).toBe(false);
      expect([...kept.values()].map((t) => JSON.parse(t).d)).toEqual([{ user: "bob" }]);
      expect(keyOf(/^session=([^;]*)/.exec(login.cookie)![1]!)).toBe([...kept.keys()][0]!);
    } finally {
      configureSessions();
    }
  });

  test("it is renewed by a request that reads it, not by one that does not: that one's answer has no cookie (#484)", async () => {
    try {
      for (const config of [{ store, maxAge: 10 }, { store, maxAge: 10, rolling: false }]) {
        configureSessions(sessions(config));
        const plain = await call("/plain");
        expect([plain.cookie, JSON.parse(kept.get(keyOf(plain.id))!).e < Date.now() + 5000]).toEqual([undefined!, true]);
        const read = await call("/reads");
        const renewed = config.rolling !== false;
        expect([read.cookie !== undefined, JSON.parse(kept.get(keyOf(read.id))!).e > Date.now() + 5000]).toEqual([renewed, renewed]);
      }
    } finally {
      configureSessions();
    }
  });

  test("fk dev: a cookie on an answer a shared cache may keep is said, once a path (#484)", async () => {
    const tree: RouteEntry[] = [{ id: "both", kind: "endpoint", dir: [], seg: "both", load: false, mod: { GET: () => (cookies().set("seen", "1"), new Response("x", { headers: { "cache-control": "public, max-age=60" } })) } as never }];
    const { warn } = console;
    const said: string[] = [];
    console.warn = (m: string) => void said.push(m);
    try {
      for (let i = 0; i < 2; i++) {
        const request = new Request("https://site.test/both");
        await respond(request, (async () => (await endpointResponse(tree, request))!)());
      }
    } finally {
      console.warn = warn;
    }
    expect(said.length).toBe(1);
    expect(said[0]).toContain('/both: its answer sets a cookie (seen) and says "cache-control: public, max-age=60"');
  });

  test("a server function that returns right after set() or update(): its cookie waits for the store (#481)", async () => {
    configureSessions(sessions({ store }));
    try {
      const signIn = (server as unknown as (id: string, fn: () => Promise<unknown>) => { url: string })("lib/s481.ts#signIn", async () => (session().set({ user: "ada" }), redirect("/")));
      const rename = (server as unknown as (id: string, fn: (name: string) => Promise<unknown>) => { url: string })("lib/s481.ts#rename", async (name: string) => (session().update({ user: name }), { ok: true }));
      const post = async (url: string, headers: Record<string, string>, body?: string) => {
        const request = new Request("https://site.test" + url, { method: "POST", headers: { origin: "https://site.test", ...headers }, body });
        await openSession(request);
        return await respond(request, (async () => (await fnResponse(routes, request))!)());
      };
      const json = { "content-type": "application/json", "x-fk-call": "1" };
      const byCode = await post(signIn.url, json, "[]");
      expect([byCode.status, byCode.headers.get("x-fk-redirect")]).toEqual([204, "/"]);
      const cookie = byCode.headers.getSetCookie()[0]!.split(";")[0]!;
      expect(kept.has(keyOf(cookie.slice("session=".length)))).toBe(true);
      // the form posted without JavaScript
      const form = await post(signIn.url, { "content-type": "application/x-www-form-urlencoded" }, "a=1");
      expect([form.status, form.headers.getSetCookie()[0]!.startsWith("session=")]).toEqual([303, true]);
      const renamed = await post(rename.url, { ...json, cookie }, '["bob"]');
      expect([renamed.status, renamed.headers.getSetCookie()[0]!.split(";")[0]!]).toEqual([200, cookie]);
      expect(JSON.parse(kept.get(keyOf(cookie.slice("session=".length)))!).d).toEqual({ user: "bob" });
    } finally {
      configureSessions();
      kept.clear();
    }
  });
});

describe("a session changed by two requests at once (#476)", () => {
  const dir = mkdtempSync(join(tmpdir(), "fk-sessions-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  /** An app's own store, with get, set and delete only. */
  const own = (): SessionStore => {
    const kept = new Map<string, string>();
    return { get: async (id) => kept.get(id), set: async (id, v) => void kept.set(id, v), delete: async (id) => void kept.delete(id) };
  };
  /** A D1 database's shape over SQLite. */
  const d1 = () => {
    const db = new Database(":memory:");
    return {
      exec: async (sql: string) => db.run(sql),
      prepare: (sql: string) => ({ bind: (...v: never[]) => ({ first: async (column: string) => (db.query(sql).get(...v) as Record<string, unknown> | null)?.[column] ?? null, run: async () => ({ meta: { changes: db.query(sql).run(...v).changes } }) }) }),
    };
  };
  for (const [name, make] of [["sqliteStore", () => sqliteStore(join(dir, "s.sqlite"))], ["d1Store", () => (serving({ env: { DB: d1() } } as never), d1Store("DB"))], ["an app's own, without replace", own]] as const)
    test(`${name}: one ended while a request changes it stays ended; a change keeps what another request wrote`, async () => {
      configureSessions(sessions({ store: make(), secret: "s".repeat(32) }));
      const S = session as unknown as () => { value: any; set(v: unknown): void; update(v: unknown): void; clear(): void };
      let open = () => {};
      const held = () => new Promise<void>((r) => (open = r));
      let gate = Promise.resolve();
      const get = (id: string, fn: () => unknown): RouteEntry => ({ id, kind: "endpoint", dir: [], seg: id, load: false, mod: { GET: fn } as never });
      const routes = [
        get("login", () => (S().set({ user: "ada", role: "admin" }), 1)),
        get("logout", () => (S().clear(), 1)),
        get("demote", () => (S().set({ user: "ada", role: "user" }), 1)),
        get("theme", () => (S().update({ theme: "dark" }), 1)),
        get("me", () => S().value ?? null),
        get("slow", async () => (await gate, S().update({ seen: 1 }), S().update({ twice: 2 }), 1)),
        get("both", () => (S().set({ user: "bob" }), S().update({ theme: "dark" }), 1)),
      ];
      const ask = async (path: string, cookie: string) => {
        const request = new Request("https://site.test/" + path, { headers: { cookie } });
        await openSession(request);
        const r = await respond(request, (async () => (await endpointResponse(routes, request))!)());
        return { body: await r.json(), set: r.headers.getSetCookie().map((c) => c.split(";")[0]!) };
      };
      const login = async () => (await ask("login", "")).set[0]!;
      /** `other` answered while /slow, which has read the session, waits. */
      const during = async (cookie: string, other: string) => {
        gate = held();
        const slow = ask("slow", cookie);
        await Bun.sleep(5);
        const o = await ask(other, cookie);
        open();
        return [o, await slow] as const;
      };
      try {
        // a sign-out
        let cookie = await login();
        const [, late] = await during(cookie, "logout");
        expect([late.set, (await ask("me", cookie)).body]).toEqual([[], null]);
        // a sign-in: the old id stays closed, the new session as it was set
        cookie = await login();
        const [demoted, after] = await during(cookie, "demote");
        expect([after.set, (await ask("me", cookie)).body]).toEqual([[], null]);
        expect((await ask("me", demoted.set[0]!)).body).toEqual({ user: "ada", role: "user" });
        // another change: both kept
        cookie = await login();
        await during(cookie, "theme");
        expect((await ask("me", cookie)).body).toEqual({ user: "ada", role: "admin", theme: "dark", seen: 1, twice: 2 });
        // in one request, set() then update(): a new session, whole
        const both = (await ask("both", cookie)).set;
        expect([both.length, (await ask("me", both[0]!)).body, (await ask("me", cookie)).body]).toEqual([1, { user: "bob", theme: "dark" }, null]);
      } finally {
        configureSessions();
        serving({});
      }
    });

  /** N requests of one session at once, each with a change of its own, on a store that takes its time. */
  const crowd = async (n: number, replace: ((was: boolean) => unknown) | undefined) => {
    const kept = new Map<string, string>();
    let calls = 0;
    const io = async <T,>(f: () => T) => (calls++, await Bun.sleep(1), f());
    const store: SessionStore = { get: (id) => io(() => kept.get(id)), set: (id, v) => io(() => void kept.set(id, v)), delete: (id) => io(() => void kept.delete(id)) };
    if (replace !== undefined) store.replace = (id, was, v) => io(() => replace(kept.get(id) === was && (kept.set(id, v), true)) as boolean);
    configureSessions(sessions({ store, secret: "s".repeat(32) }));
    const S = session as unknown as () => { value: any; set(v: unknown): void; update(v: unknown): void };
    const route = (id: string, fn: (a: { request: Request }) => unknown): RouteEntry => ({ id, kind: "endpoint", dir: [], seg: id, load: false, mod: { GET: fn } as never });
    const routes = [route("login", () => (S().set({ user: "ada" }), 1)), route("me", () => S().value ?? null), route("add", ({ request }) => (S().update({ ["k" + new URL(request.url).search.slice(1)]: 1 }), 1))];
    const ask = async (path: string, cookie: string) => {
      const request = new Request("https://site.test/" + path, { headers: { cookie } });
      await openSession(request);
      return respond(request, (async () => (await endpointResponse(routes, request))!)());
    };
    try {
      const cookie = (await ask("login", "")).headers.getSetCookie()[0]!.split(";")[0]!;
      calls = 0;
      const all = await Promise.allSettled(Array.from({ length: n }, (_, i) => ask("add?" + i, cookie)));
      const made = calls;
      return { made, failed: all.flatMap((a) => (a.status === "rejected" ? [String(a.reason)] : [])), me: (await (await ask("me", cookie)).json()) as object };
    } finally {
      configureSessions();
    }
  };
  for (const [name, replace, each] of [["with replace()", (ok: boolean) => ok, 2], ["without", undefined, 3]] as const)
    test(`many requests of one session at once are a write each, ${name}, and every change is kept (#522)`, async () => {
      const { made, failed, me } = await crowd(200, replace);
      expect([failed, Object.keys(me).length]).toEqual([[], 201]);
      expect(made).toBeLessThanOrEqual(200 * each);
    });

  test("a session written while the answer waits for the store, or as it goes: its cookie, never an empty one (#529)", async () => {
    const kept = new Map<string, string>();
    const io = async <T,>(f: () => T) => (await Bun.sleep(2), f());
    configureSessions(sessions({ store: { get: (id) => io(() => kept.get(id)), set: (id, v) => io(() => void kept.set(id, v)), delete: (id) => io(() => void kept.delete(id)) }, secret: "s".repeat(32) }));
    const S = session as unknown as () => { value: any; set(v: unknown): void; update(v: unknown): void };
    let work: () => unknown = () => 1;
    const routes = [["login", () => (S().set({ user: "ada" }), 1)], ["me", () => S().value ?? null], ["work", () => work()]].map(([id, GET]): RouteEntry => ({ id: id as string, kind: "endpoint", dir: [], seg: id as string, load: false, mod: { GET } as never }));
    const ask = async (path: string, cookie: string) => {
      const request = new Request("https://site.test/" + path, { headers: { cookie } });
      await openSession(request);
      return respond(request, (async () => (await endpointResponse(routes, request))!)());
    };
    const cookieOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]!);
    const errors: unknown[] = [];
    try {
      let cookie = cookieOf(await ask("login", ""))[0]!;
      const signedIn = async (r: Response) => {
        const [c, ...more] = cookieOf(r);
        expect(more).toEqual([]);
        // (none: what nothing waits for came after the answer)
        if (c !== undefined) expect(c).not.toBe("session=");
        return (await (await ask("me", c ?? cookie)).json()) as object;
      };
      // a write, then another while the first is waited for: both kept, one cookie
      work = () => (S().update({ first: 1 }), void Bun.sleep(1).then(() => S().update({ second: 2 })), 1);
      expect(await signedIn(await ask("work", cookie))).toEqual({ user: "ada", first: 1, second: 2 });
      // requests at once, their writes in line
      for (const r of await Promise.all(Array.from({ length: 10 }, () => ask("work", cookie)))) expect(await signedIn(r)).toEqual({ user: "ada", first: 1, second: 2 });
      // one nothing waits for, at each moment about the answer's (past it, the error that says the headers are sent)
      for (const write of [() => S().update({ third: 3 }), () => S().set({ user: "ada" })])
        for (let ticks = 0; ticks < 30; ticks++) {
          cookie = cookieOf(await ask("login", ""))[0]!;
          work = () => {
            void (async () => {
              for (let i = 0; i < ticks; i++) await null;
              write();
            })().catch((e) => errors.push(e));
            return 1;
          };
          const r = await ask("work", cookie);
          // (its store's writes over: two of 2 ms)
          await Bun.sleep(20);
          expect(await signedIn(r)).toMatchObject({ user: "ada" });
        }
      expect(errors.length).toBeGreaterThan(0);
      for (const e of errors) expect(String(e)).toContain("the answer's headers are sent");
    } finally {
      configureSessions();
    }
  });

  test("a store whose replace() never says true: an error that names it, not a request without an end (#522)", async () => {
    const { made, failed } = await crowd(1, () => undefined);
    expect(failed.length).toBe(1);
    expect(failed[0]).toContain("session().update(): the session changed in its store each of the 10 times fk tried to write it. fk expected the store's replace(id, was, value, expires) to keep value and return true");
    expect(made).toBeLessThan(25);
  });
});

describe("a server function's arguments", () => {
  test("undefined is undefined, not null: a default parameter applies, as when called on the server (#371)", async () => {
    const got: unknown[][] = [];
    const id = "lib/args.ts#args";
    const { remote, serverFns } = await import("../src/fn");
    serverFns().set(id, (a: unknown = "first", b: unknown = 20, ...rest: unknown[]) => void got.push([a, b, ...rest]));
    const was = [globalThis.fetch, globalThis.window, globalThis.dispatchEvent] as const;
    globalThis.window = { location: new URL("http://s.test/") } as never;
    globalThis.dispatchEvent = () => true;
    globalThis.fetch = (async (url: string, init: RequestInit) => (await fnResponse([], new Request("http://s.test" + url, init)))!) as never;
    try {
      const fn = remote("/__fk/fn/" + encodeURIComponent(id));
      await fn(undefined);
      await fn(undefined, undefined, 3);
      await fn("x", null, undefined, new Blob(["b"]));
      await fn(null, 1);
      expect(got.map((g) => g.map((v) => (v instanceof Blob ? "blob" : v)))).toEqual([["first", 20], ["first", 20, 3], ["x", null, undefined, "blob"], [null, 1]]);
      // a header by hand names only what was null
      await fnResponse([], new Request("http://s.test/__fk/fn/" + encodeURIComponent(id), { method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1", "x-fk-undefined": "0,length,9,__proto__" }, body: '["y"]' }));
      expect(got.at(-1)).toEqual(["y", 20]);
    } finally {
      Object.assign(globalThis, { fetch: was[0], window: was[1], dispatchEvent: was[2] });
      serverFns().delete(id);
    }
  });
});

describe("sqliteStore", () => {
  test("a store that fails to open the first time is opened by the next request; d1Store's too (#372)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-sqlite-"));
    try {
      const store = sqliteStore(join(dir, "volume", "sessions.sqlite"));
      await expect((async () => store.get("a"))()).rejects.toThrow("unable to open database file");
      mkdirSync(join(dir, "volume"));
      await store.set("a", "v", new Date(Date.now() + 60_000));
      expect(store.get("a")).toBe("v");
      let calls = 0;
      const query = { bind: () => ({ first: async () => "v", run: async () => {} }) };
      const DB = { exec: async () => void (++calls === 1 && (await Promise.reject(new Error("D1_ERROR")))), prepare: () => query };
      serving({ env: { DB } });
      const d1 = d1Store("DB");
      await expect((async () => d1.get("a"))()).rejects.toThrow("D1_ERROR");
      expect(await d1.get("a")).toBe("v");
      expect(await d1.get("a")).toBe("v");
      expect(calls).toBe(3);
    } finally {
      serving({});
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("sqliteStore's file is its user's only, and what is in it opens no session (#479)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-sqlite-"));
    try {
      const file = join(dir, "sessions.sqlite");
      configureSessions(sessions({ store: sqliteStore(file) }));
      const ask = async (path: string, cookie: string) => {
        const request = new Request("https://site.test/" + path, { headers: { cookie } });
        await openSession(request);
        const routes = [
          { id: "login", kind: "endpoint", dir: [], seg: "login", load: false, mod: { GET: () => (session().set({ user: "ada" }), 1) } as never },
          { id: "me", kind: "endpoint", dir: [], seg: "me", load: false, mod: { GET: () => session().value ?? null } as never },
        ] as RouteEntry[];
        return respond(request, (async () => (await endpointResponse(routes, request))!)());
      };
      const cookie = (await ask("login", "")).headers.getSetCookie()[0]!.split(";")[0]!;
      expect(await (await ask("me", cookie)).json()).toEqual({ user: "ada" });
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
      const db = new Database(file, { readonly: true });
      const { id } = db.query("SELECT id FROM fk_sessions").get() as { id: string };
      db.close();
      expect(cookie).not.toContain(id);
      for (const v of [id, id.slice(0, 22)]) expect(await (await ask("me", "session=" + v)).json()).toBeNull();
      // one there before keeps what it was given
      const other = join(dir, "other.sqlite");
      writeFileSync(other, "", { mode: 0o640 });
      await sqliteStore(other).get("x");
      if (process.platform !== "win32") expect(statSync(other).mode & 0o777).toBe(0o640);
    } finally {
      configureSessions();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a file another process is writing is waited for, as it is opened and after (#417)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-sqlite-"));
    const file = join(dir, "sessions.sqlite");
    /** Another process with the file locked, reads too, for 500 ms from when this resolves. */
    const locked = async () => {
      const code = `const db = new (require("bun:sqlite").Database)(${JSON.stringify(file)}, { create: true });
        db.run("PRAGMA busy_timeout = 5000");
        db.run("BEGIN EXCLUSIVE");
        require("node:fs").writeSync(1, "locked");
        Bun.sleepSync(500);
        db.run("COMMIT");`;
      const other = Bun.spawn([process.execPath, "-e", code], { stdout: "pipe", stderr: "inherit" });
      const { value } = await other.stdout.getReader().read();
      expect(new TextDecoder().decode(value)).toBe("locked");
      return other;
    };
    try {
      const store = sqliteStore(file);
      let other = await locked();
      await store.set("a", "v", new Date(Date.now() + 60_000));
      expect(await other.exited).toBe(0);
      other = await locked();
      expect(store.get("a")).toBe("v");
      expect(await other.exited).toBe(0);
      other = await locked();
      store.set("a", "w", new Date(Date.now() + 60_000));
      expect(await other.exited).toBe(0);
      expect(store.get("a")).toBe("w");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a session kept in a SQLite file, gone once deleted or expired; a store given as a string says what to write", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-sqlite-"));
    try {
      const store = sqliteStore(join(dir, "sessions.sqlite"));
      // the first call opens the file (a promise); after it, synchronous
      await store.set("a", '{"user":"ada"}', new Date(Date.now() + 60_000));
      expect(store.get("a")).toBe('{"user":"ada"}');
      store.set("old", "{}", new Date(Date.now() - 1));
      expect(store.get("old")).toBeUndefined();
      store.delete("a");
      expect(store.get("a")).toBeUndefined();
      // the expired deleted by an index on when they end, not a scan per new session (#267)
      const { Database } = await import("bun:sqlite");
      const db = new Database(join(dir, "sessions.sqlite"));
      expect(db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'fk_sessions'").all()).toContainEqual({ name: "fk_sessions_expires" });
      db.close();
      expect(() => configureSessions(sessions({ store: "sessions.sqlite" as never }))).toThrow(
        'routes/session.ts: store: "sessions.sqlite", a string. fk expected a store object: sqliteStore("sessions.sqlite") from fk/routes',
      );
    } finally {
      configureSessions();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("after()", () => {
  test("a platform's waitUntil gets the work while the request is answered; the work begins once the response is sent", async () => {
    const given: Promise<unknown>[] = [];
    serving({ waitUntil: (p) => given.push(p) });
    try {
      const ran: string[] = [];
      const routes: RouteEntry[] = [
        { id: "0", kind: "endpoint", dir: [], seg: "x", load: false, mod: { GET: () => (after(() => ran.push("after")), new Response("ok")) } },
      ];
      const request = new Request("http://site.test/x");
      const res = await respond(request, endpointResponse(routes, request).then((r) => r!));
      expect(given.length).toBe(1);
      expect(ran).toEqual([]);
      expect(await res.text()).toBe("ok");
      await given[0];
      expect(ran).toEqual(["after"]);
    } finally {
      serving({});
    }
  });

  test("outside a request: an error saying where it belongs", () => {
    expect(() => after(() => {})).toThrow("after(): no request being answered. fk expected it in a middleware, a load, an endpoint or a server function");
  });

  test("work that fails: the server's log, as it is (after(): and the error); in fk dev, its hook only (it writes it as the overlay shows it)", async () => {
    const given: Promise<unknown>[] = [];
    serving({ waitUntil: (p) => given.push(p) });
    const logged: unknown[][] = [];
    const error = console.error;
    console.error = (...a: unknown[]) => logged.push(a);
    const HOOK = Symbol.for("fk.devError");
    const g = globalThis as { [k: symbol]: unknown };
    try {
      const failure = new Error("analytics down");
      const routes: RouteEntry[] = [
        { id: "0", kind: "endpoint", dir: [], seg: "x", load: false, mod: { GET: () => (after(() => { throw failure; }), new Response("ok")) } },
      ];
      const answer = async () => {
        const request = new Request("http://site.test/x");
        await (await respond(request, endpointResponse(routes, request).then((r) => r!))).text();
        await given.pop();
      };
      await answer();
      expect(logged).toEqual([["after():", failure]]);
      logged.length = 0;
      const hooked: unknown[] = [];
      g[HOOK] = (e: unknown) => hooked.push(e);
      await answer();
      expect(hooked).toEqual([failure]);
      expect(logged).toEqual([]);
    } finally {
      console.error = error;
      delete g[HOOK];
      serving({});
    }
  });
});

test("a socket's locals in fk dev: undefined, and one object under two keys, are plain data; a cycle and a class instance are not (#329)", async () => {
  const entry = { dir: [], seg: "socket", mod: {} } as unknown as RouteEntry;
  const open = (params: Record<string, unknown>) => handshakes.socket(entry, params as never, [], "http://a/socket", "/socket", new Request("http://a/socket"), { socket: {} } as never);
  const user = { id: 1 };
  // (no platform to upgrade it: past the check, a 400)
  expect((await open({ user: undefined })).status).toBe(400);
  expect((await open({ user, author: user })).status).toBe(400);
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  for (const bad of [{ loop }, { at: new Date() }, { f() {} }]) expect(open(bad)).rejects.toThrow("fk expected plain data");
});

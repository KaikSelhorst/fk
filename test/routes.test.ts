// File-based routing: the scan of a routes/ folder (src/routes-scan.ts) and
// the matching fk/routes does with it. The app end to end (server, data,
// the browser's bundle) is in cli.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chainOf, dataResponse, endpointResponse, error, findPage, redirect, type RouteEntry, type RouteModule } from "../src/routes";
import { manifest, routeKey, routeTypes, scanRoutes } from "../src/routes-scan";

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
    e("fails", "fails", { GET: () => { throw new Error("db down"); } }),
    p("goes", "goes", async () => { throw redirect("/login"); }),
    p("returns", "returns", () => redirect("/login")),
    p("denied", "denied", () => { throw error({ code: "FORBIDDEN" }, 403); }),
    p("fine", "fine", () => ({ ok: true })),
  ];
  const at = (path: string, init?: RequestInit) => new Request("http://site.test" + path, init);

  test("an endpoint that throws a Response answers with it; any other error is the server's", async () => {
    const r = (await endpointResponse(routes, at("/api/thrown")))!;
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/login");
    const denied = (await endpointResponse(routes, at("/api/thrown", { method: "POST" })))!;
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ code: "AUTH" });
    expect(endpointResponse(routes, at("/api/fails"))).rejects.toThrow("db down");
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

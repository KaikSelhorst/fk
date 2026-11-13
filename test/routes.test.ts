// File-based routing: the scan of a routes/ folder (src/routes-scan.ts) and
// the matching fk/routes does with it. The app end to end (server, data,
// the browser's bundle) is in cli.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chainOf, endpointResponse, findPage, type RouteEntry, type RouteModule } from "../src/routes";
import { manifest, scanRoutes } from "../src/routes-scan";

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
      expect(shown).toEqual(["page /*rest", "page /about load", "page /", "page /layout/", "layout / load", "page /posts/:slug load", "layout /posts/"]);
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
        "endpoint /api/*rest",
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
    { id: "rest", kind: "page", dir: [], seg: "*rest", load: false, mod: { default: () => null } },
    { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => null } },
    e("likes", ["api", "posts"], ":slug", {
      GET: ({ params }) => ({ slug: params.slug, likes: 3 }),
      POST: async ({ request, params }) => new Response(`liked ${params.slug} ${await request.text()}`, { status: 201 }),
      DELETE: () => undefined,
    }),
    e("open", ["api"], "open", { POST: () => "ok", origins: ["https://app.example"] }),
    // a router, mounted: everything else under /api
    e("router", ["api"], "*rest", {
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
    // /api/posts/:slug and /api/open are files of their own
    expect(await (await call("/api/posts/a"))!.json()).toEqual({ slug: "a", likes: 3 });
    expect(seen.length).toBe(1);
  });

  test("a path a page answers more specifically is the page's: null, the app renders it", async () => {
    expect(await call("/")).toBeNull();
    expect(await call("/about")).toBeNull();
  });
});

describe("matching", () => {
  const r = (id: string, kind: "page" | "layout", dir: string[], seg: string): RouteEntry => ({ id, kind, dir, seg, load: false, mod: { default: () => null } });
  const routes = [
    r("rest", "page", [], "*rest"),
    r("home", "page", [], ""),
    r("about", "page", [], "about"),
    r("root", "layout", [], ""),
    r("new", "page", ["posts"], "new"),
    r("post", "page", ["posts"], ":slug"),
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

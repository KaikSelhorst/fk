// File-based routing: the scan of a routes/ folder (src/routes-scan.ts) and
// the matching fk/routes does with it. The app end to end (server, data,
// the browser's bundle) is in cli.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chainOf, findPage, type RouteEntry } from "../src/routes";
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

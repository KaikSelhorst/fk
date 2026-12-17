// A site with no server, and a deploy base (fk build --static, --base): the
// pieces apart (the base on a URL, a navigation's data by path, the compiler).
// The whole of it, built and served: cli-static.test.ts.
import { describe, expect, test } from "bun:test";
import { compile } from "../src/compiler/index";
import { baseUrl } from "../src/elements";
import { remote } from "../src/fn";
import { dataPath, dataRequest } from "../src/routes";

describe("a URL under the deploy base", () => {
  test("an app's absolute path gets it; any other URL stays as written", () => {
    const b = (v: string, name = "href") => baseUrl("/repo", name, v);
    expect(b("/docs/x")).toBe("/repo/docs/x");
    expect(b("/")).toBe("/repo/");
    expect(b("/style.css")).toBe("/repo/style.css");
    // already under it, or the base itself
    expect(b("/repo/docs")).toBe("/repo/docs");
    expect(b("/repo")).toBe("/repo");
    // a path that only begins with the base's letters is another path
    expect(b("/repository")).toBe("/repo/repository");
    // another site's, a protocol-relative one, relative ones, a hash, a mail
    for (const v of ["https://x.test/a", "//cdn.test/a.js", "docs/x", "./a", "#top", "?q=1", "mailto:a@b.test"]) expect(b(v)).toBe(v);
  });

  test("each of a srcset's candidates, a data: URI's commas kept", () => {
    expect(baseUrl("/repo", "srcset", "/a.png 1x, /b.png 2x")).toBe("/repo/a.png 1x, /repo/b.png 2x");
    expect(baseUrl("/repo", "srcset", "/a.png 480w,\n  /b.png 800w")).toBe("/repo/a.png 480w, /repo/b.png 800w");
    expect(baseUrl("/repo", "srcset", "data:image/png;base64,iVBOR,w0K 1x, /b.png 2x")).toBe("data:image/png;base64,iVBOR,w0K 1x, /repo/b.png 2x");
    // candidates with no space after the comma; a query or a fragment right after the base (#197)
    expect(baseUrl("/repo", "srcset", "/a.png 1x,/b.png 2x")).toBe("/repo/a.png 1x, /repo/b.png 2x");
    expect(baseUrl("/repo", "srcset", "/a.png,, /b.png 2x")).toBe("/repo/a.png, /repo/b.png 2x");
    expect([baseUrl("/repo", "href", "/repo?x=1"), baseUrl("/repo", "href", "/repo#h"), baseUrl("/repo", "href", "/repository")]).toEqual(["/repo?x=1", "/repo#h", "/repo/repository"]);
  });
});

describe("a navigation's data, by path", () => {
  test("the page's path and the route's id; its query kept", () => {
    expect(dataPath("/posts/x", "2")).toBe("/posts/x/__fk/2.json");
    expect(dataPath("/", "6")).toBe("/__fk/6.json");
    expect(dataPath("/repo/", "6")).toBe("/repo/__fk/6.json");
    expect(dataPath("/posts?tag=a", "3")).toBe("/posts/__fk/3.json?tag=a");
  });

  test("the server: a GET of it as its page's request, the id in x-fk-data; anything else as it is", () => {
    const r = dataRequest(new Request("http://x.test/posts/x/__fk/2.json?tag=a"));
    expect(r.url).toBe("http://x.test/posts/x?tag=a");
    expect(r.headers.get("x-fk-data")).toBe("2");
    expect(dataRequest(new Request("http://x.test/__fk/home.json")).url).toBe("http://x.test/");
    // not data: the same request, untouched
    for (const u of ["http://x.test/posts/x", "http://x.test/data.json", "http://x.test/__fk/fn/lib%2Fa.ts%23like", "http://x.test/a/__fk/2.json/more"]) {
      const same = new Request(u);
      expect(dataRequest(same)).toBe(same);
    }
    const post = new Request("http://x.test/posts/x/__fk/2.json", { method: "POST", body: "{}" });
    expect(dataRequest(post)).toBe(post);
  });
});

describe("the compiler, with a deploy base", () => {
  const src = `export const L = () => <><a href="/docs/x">d</a><link rel="stylesheet" href="/style.css" /><img src="/logo.svg" srcset="/a.png 1x, /b.png 2x" /><a href="https://x.test">e</a><a href="#top">t</a><form action="/login" /></>;`;

  test("the browser's templates: every absolute URL under it, the rest as written", () => {
    const out = compile(src, { base: "/repo" });
    for (const v of ["href=/repo/docs/x", "src=/repo/logo.svg", "/repo/a.png 1x, /repo/b.png 2x", "action=/repo/login", "href=https://x.test", "href=#top"]) expect(out).toContain(v);
    expect(compile(src)).toContain("href=/docs/x");
  });

  test("the server's templates too, and the link to the current page is checked as written", () => {
    const out = compile(src, { ssr: true, base: "/repo" });
    expect(out).toContain('<a href=\\"/repo/docs/x\\"');
    expect(out).toContain('_$scur("/repo/docs/x")');
    expect(out).toContain('<img src=\\"/repo/logo.svg\\"');
  });
});

describe("a server function's call, under the deploy base", () => {
  test("its URL (a form's action) and the call's fetch have the base", async () => {
    const real = globalThis.fetch;
    const before = process.env.FK_BASE;
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => (asked.push(String(input)), Response.json(1))) as typeof fetch;
    process.env.FK_BASE = "/repo";
    try {
      const like = remote("/__fk/fn/lib%2Flike.ts%23like") as unknown as { (): Promise<unknown>; url: string };
      expect(like.url).toBe("/repo/__fk/fn/lib%2Flike.ts%23like");
      // the browser's globals the call reads, for this test only (others check `typeof window`)
      const g = globalThis as Record<string, unknown>;
      const had = ["dispatchEvent", "CustomEvent", "window"].filter((k) => k in g);
      g.dispatchEvent ??= () => true;
      g.CustomEvent ??= class {};
      g.window ??= { location: { pathname: "/" } };
      try {
        await like();
      } finally {
        for (const k of ["dispatchEvent", "CustomEvent", "window"]) if (!had.includes(k)) delete g[k];
      }
      expect(asked).toEqual(["/repo/__fk/fn/lib%2Flike.ts%23like"]);
    } finally {
      globalThis.fetch = real;
      if (before === undefined) delete process.env.FK_BASE;
      else process.env.FK_BASE = before;
    }
  });
});

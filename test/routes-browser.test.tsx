// fk/routes in the browser: a navigation fetches the next page's data, and
// follows what the server answers for it (test/routes.test.ts is the server).
import { container, fire, history, window } from "./dom-shim";
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { ErrorBoundary, hydrate, render, resource, signal } from "fk";
import { $register } from "fk/internal/hot";
import { navigate } from "fk/router";
import { viewTransitions } from "../src/router";
import { errorPages, FileRouter, preloadRoutes, formResult, pending, progress, layoutData, type RouteEntry, type ServerFn } from "fk/internal/routes";
import { remote } from "../src/fn";
import { shared } from "../src/resource";

// fk/routes reads the page's location as a global, as in a browser
(globalThis as any).location = window.location;

const html = (root: Element) => root.innerHTML.replace(/<!---->/g, "");
const real = globalThis.fetch;
let unmount: (() => void) | null = null;
// at the app's home, wherever the tests before left the page
beforeAll(() => navigate("/", { replace: true }));
afterEach(() => {
  unmount?.();
  unmount = null;
  globalThis.fetch = real;
  navigate("/", { replace: true });
});

/** A data request's page and route, from its URL ("/dashboard/__fk/dashboard.json": "/dashboard", "dashboard"; see dataPath). */
const dataOf = (input: RequestInfo | URL) => {
  const m = /^(.*?)\/__fk\/([\w-]+)\.json(\?.*)?$/.exec(String(input));
  return m === null ? { path: String(input), id: null } : { path: (m[1] || "/") + (m[3] ?? ""), id: m[2]! };
};

/** fetch answering the data requests: the page's path → Response (each asked for recorded by its page's path). */
const answer = (by: Record<string, () => Response>) => {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const { path } = dataOf(input);
    asked.push(path);
    return by[path]!();
  }) as typeof fetch;
  return asked;
};

const routes: RouteEntry[] = [
  { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <a href="/dashboard">dashboard</a> } },
  { id: "login", kind: "page", dir: [], seg: "login", load: false, mod: { default: () => <p>login</p> } },
  { id: "dashboard", kind: "page", dir: [], seg: "dashboard", load: true, mod: { default: (p: { data: { n: number } }) => <p>dashboard {p.data.n}</p> } },
];

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a navigation's data", () => {
  test("a redirect from the load: the router goes there, replacing the entry; the page never shows", async () => {
    const asked = answer({ "/dashboard": () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/login" } }) });
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    expect(html(root)).toBe('<a href="/dashboard">dashboard</a>');
    navigate("/dashboard");
    await tick();
    expect(asked).toEqual(["/dashboard"]);
    expect(location.pathname).toBe("/login");
    expect(html(root)).toBe("<p>login</p>");
  });

  test("a slow answer for a page left since: its redirect is not followed, its failure reloads nothing (#202)", async () => {
    let release: (r: Response) => void = () => {};
    answer({ "/dashboard": () => new Promise<Response>((r) => (release = r)) as unknown as Response });
    const reloads: number[] = [];
    const reload = window.location.reload;
    window.location.reload = () => reloads.push(1);
    try {
      const root = container();
      unmount = render(() => FileRouter({ routes }), root);
      navigate("/dashboard");
      await tick();
      // the reader goes on to another page before the answer comes
      navigate("/login");
      await tick();
      expect(html(root)).toBe("<p>login</p>");
      release(new Response(null, { status: 204, headers: { "x-fk-redirect": "/" } }));
      await tick();
      expect([location.pathname, html(root)]).toEqual(["/login", "<p>login</p>"]);
      // a failure with no error page above it: the page is not loaded again where the reader is
      navigate("/dashboard");
      await tick();
      navigate("/login");
      await tick();
      release(new Response("down", { status: 500 }));
      await tick();
      expect([location.pathname, reloads]).toEqual(["/login", []]);
    } finally {
      window.location.reload = reload;
    }
  });

  test("data: the page shows with it", async () => {
    answer({ "/dashboard": () => Response.json({ n: 3 }) });
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    navigate("/dashboard");
    await tick();
    expect(html(root)).toBe("<p>dashboard 3</p>");
  });

  // an error page at the root: what shows when a route fails
  const failing: RouteEntry[] = [
    ...routes,
    { id: "error", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number; body?: { code: string } }) => <p>error {p.status} {p.body?.code}</p> } },
  ];

  test("another status: the nearest error page shows it, with its body; the next navigation renders the page there", async () => {
    answer({ "/dashboard": () => Response.json({ code: "FORBIDDEN" }, { status: 403 }) });
    const root = container();
    unmount = render(() => FileRouter({ routes: failing, errors: errorPages }), root);
    navigate("/dashboard");
    await tick();
    expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
    navigate("/login");
    await tick();
    expect(html(root)).toBe("<p>login</p>");
  });

  test("a path no page takes: the error page's 404", async () => {
    const root = container();
    unmount = render(() => FileRouter({ routes: failing, errors: errorPages }), root);
    navigate("/nope/deep");
    await tick();
    expect(html(root)).toBe("<p>error 404 </p>");
    navigate("/");
    await tick();
    expect(html(root)).toBe('<a href="/dashboard">dashboard</a>');
  });

  test("no error page: the browser loads the page, the server's answer", async () => {
    answer({ "/dashboard": () => Response.json({ code: "FORBIDDEN" }, { status: 403 }) });
    window.reloaded = 0;
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    navigate("/dashboard");
    await tick();
    expect(window.reloaded).toBe(1);
  });
});

describe("a load that failed, its data never read", () => {
  const error = (id: string, dir: string[] = []): RouteEntry => ({
    id, kind: "error", dir, seg: "", load: false, mod: { default: (p: { status: number; body?: { code: string } }) => <p>{id} {p.status} {p.body?.code}</p> },
  });
  const home: RouteEntry = { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>home</p> } };
  const unread: RouteEntry[] = [
    home,
    { id: "item", kind: "page", dir: ["item"], seg: "[id]", load: true, mod: { default: (p: { params: { id: string } }) => <p>item {p.params.id}</p> } },
    error("error"),
  ];
  const forbidden = () => Response.json({ code: "FORBIDDEN" }, { status: 403 });
  const go = async (path: string) => {
    navigate(path);
    await tick();
  };

  test("the error page shows, with the status and the body; a visit once access is granted shows the page (#425)", async () => {
    let allowed = false;
    const asked = answer({ "/item/1": () => (allowed ? Response.json(null) : forbidden()) });
    const root = container();
    unmount = render(() => FileRouter({ routes: unread, errors: errorPages }), root);
    await go("/item/1");
    expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
    await go("/");
    expect(html(root)).toBe("<p>home</p>");
    allowed = true;
    await go("/item/1");
    expect(html(root)).toBe("<p>item 1</p>");
    expect(asked).toEqual(["/item/1", "/item/1"]);
  });

  test("a load that threw an Error (a 500 with no body), a request the network refused", async () => {
    const logged = console.error;
    console.error = () => {};
    try {
      answer({
        "/item/1": () => new Response("Internal Server Error", { status: 500 }),
        "/item/2": () => {
          throw new TypeError("NetworkError");
        },
      });
      const root = container();
      unmount = render(() => FileRouter({ routes: unread, errors: errorPages }), root);
      await go("/item/1");
      expect(html(root)).toBe("<p>error 500 </p>");
      await go("/");
      await go("/item/2");
      expect(html(root)).toBe("<p>error 500 </p>");
    } finally {
      console.error = logged;
    }
  });

  test("a parameter changed on the page shown: the error page, then the page again when the next one's load passes", async () => {
    answer({ "/item/1": () => Response.json(null), "/item/2": () => Response.json({ code: "NONE" }, { status: 404 }), "/item/3": () => Response.json(null) });
    const root = container();
    unmount = render(() => FileRouter({ routes: unread, errors: errorPages }), root);
    await go("/item/1");
    expect(html(root)).toBe("<p>item 1</p>");
    await go("/item/2");
    expect(html(root)).toBe("<p>error 404 NONE</p>");
    await go("/item/3");
    expect(html(root)).toBe("<p>item 3</p>");
  });

  test("a layout's: the error page above its folder, neither the layout nor its page shown", async () => {
    answer({ "/admin": forbidden });
    const root = container();
    const admin: RouteEntry[] = [
      home,
      { id: "admin", kind: "layout", dir: ["admin"], seg: "", load: true, mod: { default: (p: { children?: any }) => <section>{p.children}</section> } },
      { id: "tools", kind: "page", dir: ["admin"], seg: "", load: false, mod: { default: () => <p>tools</p> } },
      error("error"),
      error("inner", ["admin"]),
    ];
    unmount = render(() => FileRouter({ routes: admin, errors: errorPages }), root);
    await go("/admin");
    expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
  });

  for (const read of [false, true])
    test(`a failure that comes once the reader has left for a page still loading: that page shows${read ? " (data read)" : ""}; back before it, the error page`, async () => {
      const release: Record<string, (r: Response) => void> = {};
      globalThis.fetch = ((input: RequestInfo | URL) => {
        const { path } = dataOf(input);
        return path.endsWith("/1") ? Promise.resolve(Response.json("one")) : new Promise<Response>((r) => (release[path] = r));
      }) as typeof fetch;
      const root = container();
      const slow: RouteEntry[] = [
        home,
        { id: "doc", kind: "page", dir: ["doc"], seg: "[id]", load: true, mod: { default: (p: { params: { id: string }; data: string }) => <p>doc {p.params.id}{read ? p.data : ""}</p> } },
        { id: "slow", kind: "page", dir: [], seg: "slow", load: true, mod: { default: () => <p>slow</p> } },
        error("error"),
      ];
      unmount = render(() => FileRouter({ routes: slow, errors: errorPages }), root);
      const one = `<p>doc 1${read ? "one" : ""}</p>`;
      await go("/doc/1");
      await go("/doc/2");
      await go("/slow");
      release["/doc/2"]!(forbidden());
      await tick();
      expect(html(root)).toBe(one);
      // on to a page whose load passes: the failure before it is not its own
      await go("/doc/1");
      expect(html(root)).toBe(one);
      await go("/doc/3");
      await go("/slow");
      release["/doc/3"]!(forbidden());
      await tick();
      await go("/doc/3");
      expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
      await go("/slow");
      release["/slow"]!(Response.json(null));
      await tick();
      await tick();
      expect(html(root)).toBe("<p>slow</p>");
    });
});

describe("a page that fails while a layout above it still loads (#426)", () => {
  let n = 0;
  /** /shop/x, its load a 404 at once, under a layout whose data comes with `release`; `errors`: the folders with an error page. */
  const shop = (errors: string[][], code?: Promise<void>) => {
    // (ids of their own: a route's module and data are kept by its id)
    const id = `shop${n++}`;
    let release: (r: Response) => void = () => {};
    globalThis.fetch = ((input: RequestInfo | URL) =>
      dataOf(input).id === id ? new Promise<Response>((r) => (release = r)) : Promise.resolve(Response.json({ code: "NONE" }, { status: 404 }))) as typeof fetch;
    const layout = { default: (p: { data: { name: string }; children?: any }) => <section><h2>{p.data.name}</h2>{p.children}</section> };
    const files: RouteEntry[] = [
      ...routes,
      { id, kind: "layout", dir: ["shop"], seg: "", load: true, mod: code === undefined ? layout : () => code.then(() => layout) },
      { id: id + "-item", kind: "page", dir: ["shop"], seg: "[id]", load: true, mod: { default: (p: { data: { id: string } }) => <p>item {p.data.id}</p> } },
      ...errors.map((dir): RouteEntry => ({
        id: [id, "error", ...dir].join("-"),
        kind: "error",
        dir,
        seg: "",
        load: false,
        mod: { default: (p: { status: number; body?: { code: string } }) => <p>{dir[0] ?? "root"} error {p.status} {p.body?.code}</p> },
      })),
    ];
    const root = container();
    unmount = render(() => FileRouter({ routes: files, errors: errorPages }), root);
    return { root, release: (r: Response) => release(r) };
  };
  const home = '<a href="/dashboard">dashboard</a>';

  for (const [name, errors, shown] of [
    ["the root's error page", [[]], "<p>root error 404 NONE</p>"],
    ["its folder's alone", [["shop"]], "<section><h2>fk shop</h2><p>shop error 404 NONE</p></section>"],
    ["the nearest of the two", [[], ["shop"]], "<section><h2>fk shop</h2><p>shop error 404 NONE</p></section>"],
  ] as [string, string[][], string][])
    test(`the layout's data comes later: the page left stays until then, then ${name} shows the 404`, async () => {
      const { root, release } = shop(errors);
      navigate("/shop/x");
      await tick();
      expect(html(root)).toBe(home);
      release(Response.json({ name: "fk shop" }));
      await tick();
      expect(html(root)).toBe(shown);
    });

  test("the layout's code comes later: the same", async () => {
    let came = () => {};
    const { root, release } = shop([["shop"]], new Promise<void>((r) => (came = r)));
    navigate("/shop/x");
    await tick();
    release(Response.json({ name: "fk shop" }));
    await tick();
    expect(html(root)).toBe(home);
    came();
    await tick();
    expect(html(root)).toBe("<section><h2>fk shop</h2><p>shop error 404 NONE</p></section>");
  });

  test("the layout fails later: its own status shows", async () => {
    const { root, release } = shop([[]]);
    navigate("/shop/x");
    await tick();
    expect(html(root)).toBe(home);
    release(Response.json({ code: "FORBIDDEN" }, { status: 403 }));
    await tick();
    expect(html(root)).toBe("<p>root error 403 FORBIDDEN</p>");
  });

  test("the layout redirects later: the router goes there, no error shown before", async () => {
    const { root, release } = shop([[]]);
    navigate("/shop/x");
    await tick();
    expect(html(root)).toBe(home);
    release(new Response(null, { status: 204, headers: { "x-fk-redirect": "/login" } }));
    await tick();
    expect([location.pathname, html(root)]).toEqual(["/login", "<p>login</p>"]);
  });

  test("in a view transition: it starts once the layout is there", async () => {
    const started: (() => void)[] = [];
    (document as any).startViewTransition = (update: () => void) => (started.push(update), {});
    viewTransitions();
    try {
      const { root, release } = shop([["shop"]]);
      navigate("/shop/x");
      await tick();
      expect(started.length).toBe(0);
      release(Response.json({ name: "fk shop" }));
      await tick();
      expect([started.length, html(root)]).toEqual([1, home]);
      started[0]!();
      expect(html(root)).toBe("<section><h2>fk shop</h2><p>shop error 404 NONE</p></section>");
    } finally {
      viewTransitions(false);
      delete (document as any).startViewTransition;
    }
  });
});

describe("a page without a load, under a middleware (#436)", () => {
  const files: RouteEntry[] = [
    { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <a href="/admin">admin</a> } },
    { id: "login", kind: "page", dir: [], seg: "login", load: false, mod: { default: () => <p>login</p> } },
    { id: "admin", kind: "page", dir: ["admin"], seg: "", load: false, guarded: true, mod: { default: (p: { data?: unknown }) => <p>admin {String(p.data)}</p> } },
    { id: "user", kind: "page", dir: ["admin"], seg: "[id]", load: false, guarded: true, mod: { default: (p: { params: { id: string } }) => <p>user {() => p.params.id}</p> } },
    { id: "oops", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number; body?: { code: string } }) => <p>error {p.status} {p.body?.code}</p> } },
  ];
  const pass = () => Response.json(null);
  const toLogin = () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/login" } });
  const forbidden = () => Response.json({ code: "FORBIDDEN" }, { status: 403 });
  const show = (routes = files) => {
    const root = container();
    unmount = render(() => FileRouter({ routes, errors: errorPages }), root);
    return root;
  };
  const go = async (path: string) => {
    navigate(path as "/");
    await tick();
  };

  test("its middleware's redirect: the router goes there, the page never shows; let through, it shows; each visit asks, a page under none does not", async () => {
    let signedIn = false;
    const asked = answer({ "/admin": () => (signedIn ? pass() : toLogin()) });
    const root = show();
    await go("/admin");
    expect([location.pathname, html(root)]).toEqual(["/login", "<p>login</p>"]);
    signedIn = true;
    await go("/admin");
    expect([location.pathname, html(root)]).toEqual(["/admin", "<p>admin undefined</p>"]);
    await go("/");
    // the session ended meanwhile
    signedIn = false;
    await go("/admin");
    expect([location.pathname, html(root)]).toEqual(["/login", "<p>login</p>"]);
    expect(asked).toEqual(["/admin", "/admin", "/admin"]);
  });

  test("its error(): the error page, with the status and the body; with no error page, the page loaded", async () => {
    answer({ "/admin": forbidden });
    const root = show();
    await go("/admin");
    expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
    await go("/");
    expect(html(root)).toBe('<a href="/admin">admin</a>');
    unmount!();
    window.reloaded = 0;
    unmount = render(() => FileRouter({ routes: files.filter((e) => e.kind !== "error") }), container());
    await go("/admin");
    expect(window.reloaded).toBe(1);
  });

  test("another parameter: asked for, the page shown kept until the answer; refused, the error page; back, asked again", async () => {
    const asked = answer({ "/admin/1": pass, "/admin/2": forbidden, "/admin/3": toLogin });
    const root = show();
    await go("/admin/1");
    expect(html(root)).toBe("<p>user 1</p>");
    await go("/admin/2");
    expect(html(root)).toBe("<p>error 403 FORBIDDEN</p>");
    history.back();
    await tick();
    await tick();
    expect(html(root)).toBe("<p>user 1</p>");
    await go("/admin/3");
    expect(html(root)).toBe("<p>login</p>");
    expect(asked).toEqual(["/admin/1", "/admin/2", "/admin/1", "/admin/3"]);
  });

  test("another query: asked for, as a load's data is, the page staying meanwhile; the same location, not", async () => {
    let signedIn = true;
    const answers = () => (signedIn ? pass() : toLogin());
    const asked = answer({ "/admin?tab=1": answers, "/admin?tab=2": answers, "/admin?tab=3": answers });
    const root = show();
    await go("/admin?tab=1");
    navigate("/admin?tab=2");
    expect(html(root)).toBe("<p>admin undefined</p>");
    await tick();
    await go("/admin?tab=2");
    expect(asked).toEqual(["/admin?tab=1", "/admin?tab=2"]);
    signedIn = false;
    await go("/admin?tab=3");
    expect(html(root)).toBe("<p>login</p>");
  });

  test("the page the server rendered is not asked for, also one a build wrote opened with a query; the next one is", async () => {
    // (no error page: its region's markup is not this test's)
    const routes = files.filter((e) => e.kind !== "error").map((e) => (e.id === "admin" ? { ...e, mod: { default: () => <p>admin</p> } } : e));
    const warned = console.warn;
    const warnings: unknown[] = [];
    console.warn = (m: unknown) => warnings.push(m);
    try {
      for (const path of ["/admin", "/admin?utm=1"]) {
        const asked = answer({ "/admin/2": pass });
        history.replaceState(null, "", path);
        const root = container();
        root.innerHTML = "<!--[--><p>admin</p><!---->";
        unmount = hydrate(() => FileRouter({ routes }), root);
        await tick();
        expect(asked).toEqual([]);
        await go("/admin/2");
        expect(asked).toEqual(["/admin/2"]);
        expect(html(root)).toContain("<p>user 2</p>");
        unmount();
        unmount = null;
      }
      expect(warnings).toEqual([]);
    } finally {
      console.warn = warned;
    }
  });

  test("a link pointed at: asked ahead of the click, which takes the answer", async () => {
    const asked = answer({ "/admin": pass });
    const root = show();
    const link = root.firstChild as unknown as Element;
    fire(link, "pointerdown", { button: 0 });
    await tick();
    expect(asked).toEqual(["/admin"]);
    fire(link, "click", { button: 0 });
    fire(link, "pointerup", { button: 0 });
    await tick();
    expect(html(root)).toBe("<p>admin undefined</p>");
    expect(asked).toEqual(["/admin"]);
  });

  // a layout with a load above it: its request runs the page's middleware
  const inLayout: RouteEntry[] = [...files, { id: "area", kind: "layout", dir: ["admin"], seg: "", load: true, mod: { default: (p: { children?: any }) => <section>{p.children}</section> } }];
  const ids = (reply: () => Response) => {
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { id, path } = dataOf(input);
      asked.push(`${id} ${path}`);
      return reply();
    }) as typeof fetch;
    return asked;
  };

  for (const how of ["a navigation", "a click, pressed before it"])
    test(`a layout's request for the same page, in ${how}: no second one; the next page of the folder has its own`, async () => {
      const asked = ids(pass);
      const root = show(inLayout);
      if (how === "a navigation") await go("/admin");
      else {
        const link = root.firstChild as unknown as Element;
        fire(link, "pointerdown", { button: 0 });
        await tick();
        fire(link, "click", { button: 0 });
        fire(link, "pointerup", { button: 0 });
        await tick();
      }
      expect(html(root)).toBe("<section><p>admin undefined</p></section>");
      expect(asked).toEqual(["area /admin"]);
      await go("/admin/2");
      expect(html(root)).toBe("<section><p>user 2</p></section>");
      expect(asked).toEqual(["area /admin", "user /admin/2"]);
    });

  test("a layout's request that is a redirect is no check of the page: the next visit asks", async () => {
    let reply = toLogin;
    const asked = ids(() => reply());
    const root = show(inLayout);
    await go("/admin");
    expect(html(root)).toBe("<p>login</p>");
    reply = pass;
    await go("/admin");
    expect(html(root)).toBe("<section><p>admin undefined</p></section>");
    expect(asked).toEqual(["area /admin", "area /admin"]);
  });

  test("a layout's request on its way for another page of the folder: the page asks for its own", async () => {
    const asked = ids(pass);
    const root = show(inLayout);
    navigate("/admin/1");
    navigate("/admin/2");
    await tick();
    expect(asked).toEqual(["area /admin/1", "user /admin/2"]);
    expect(html(root)).toBe("<section><p>user 2</p></section>");
  });
});

describe("data ahead of a click: never kept for later", () => {
  // the link on the home page; each answer counts, so a stale one shows
  const app = () => {
    let n = 0;
    const asked = answer({ "/dashboard": () => Response.json({ n: ++n }) });
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    return { root, asked, link: root.firstChild as unknown as Element };
  };

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  test("the mouse passing over a link loads no data", async () => {
    const { asked, link } = app();
    fire(link, "pointerover", { pointerType: "mouse" });
    await tick();
    fire(link, "pointerout", { pointerType: "mouse", relatedTarget: null });
    await wait(100);
    expect(asked).toEqual([]);
  });

  test("the mouse staying over a link: its data comes ahead of the click; the click uses it", async () => {
    const { root, asked, link } = app();
    fire(link, "pointerover", { pointerType: "mouse" });
    // onto the link's text: still over it, the wait goes on
    fire(link, "pointerout", { pointerType: "mouse", relatedTarget: link.firstChild });
    fire(link.firstChild, "pointerover", { pointerType: "mouse" });
    await wait(100);
    expect(asked).toEqual(["/dashboard"]);
    fire(link, "pointerdown", { button: 0 });
    fire(link, "pointerup", { button: 0 });
    fire(link, "click", { button: 0 });
    await tick();
    expect(asked).toEqual(["/dashboard"]);
    expect(html(root)).toBe("<p>dashboard 1</p>");
  });

  test("its data read as it came: the click shows the page in its own task", async () => {
    const { root, link } = app();
    fire(link, "pointerover", { pointerType: "mouse" });
    await wait(100);
    fire(link, "pointerdown", { button: 0 });
    fire(link, "pointerup", { button: 0 });
    fire(link, "click", { button: 0 });
    // (nothing awaited: no task between the click and the page)
    expect(html(root)).toBe("<p>dashboard 1</p>");
  });

  test("its data read, the link pointed at again and left without a click: not kept, a later click asks again", async () => {
    const { root, asked, link } = app();
    fire(link, "pointerover", { pointerType: "mouse" });
    await wait(100);
    // over it again (its code asked for, not its data taken), then released elsewhere
    fire(link, "pointerout", { pointerType: "mouse", relatedTarget: null });
    fire(link, "pointerover", { pointerType: "mouse" });
    fire(link, "pointerout", { pointerType: "mouse", relatedTarget: null });
    fire(document.body, "pointerup", { button: 0 });
    await wait(10);
    fire(link, "click", { button: 0 });
    await tick();
    expect(asked).toEqual(["/dashboard", "/dashboard"]);
    expect(html(root)).toBe("<p>dashboard 2</p>");
  });

  // an answer asked for over 3 s before: the press asks again, a click with
  // no press (Enter on the focused link) too; the click takes the new one
  for (const pressed of [true, false])
    test(`asked for over 3 s before the click${pressed ? ", pressed" : ""}: asked again`, async () => {
      const { root, asked, link } = app();
      const now = performance.now;
      try {
        fire(link, "pointerover", { pointerType: "mouse" });
        await wait(100);
        const t = now.call(performance) + 3500;
        performance.now = () => t;
        if (pressed) fire(link, "pointerdown", { button: 0 });
        fire(link, "click", { button: 0 });
        await tick();
      } finally {
        performance.now = now;
      }
      fire(link, "pointerup", { button: 0 });
      await tick();
      expect(asked).toEqual(["/dashboard", "/dashboard"]);
      expect(html(root)).toBe("<p>dashboard 2</p>");
    });

  test("a touch over a link asks for nothing until it presses", async () => {
    const { asked, link } = app();
    fire(link, "pointerover", { pointerType: "touch" });
    await wait(100);
    expect(asked).toEqual([]);
    fire(link, "pointerout", { pointerType: "touch", relatedTarget: null });
    await tick();
  });

  test("pressed, its data comes ahead of the click; the click uses it", async () => {
    const { root, asked, link } = app();
    fire(link, "pointerdown", { button: 0 });
    await tick();
    expect(asked).toEqual(["/dashboard"]);
    fire(link, "pointerup", { button: 0 });
    fire(link, "click", { button: 0 });
    await tick();
    expect(asked).toEqual(["/dashboard"]);
    expect(html(root)).toBe("<p>dashboard 1</p>");
  });

  test("pressed and not clicked: dropped, a later click loads it again", async () => {
    const { root, asked, link } = app();
    fire(link, "pointerdown", { button: 0 });
    fire(link, "pointerup", { button: 0 });
    await tick();
    fire(link, "click", { button: 0 });
    await tick();
    expect(asked).toEqual(["/dashboard", "/dashboard"]);
    expect(html(root)).toBe("<p>dashboard 2</p>");
  });

  // the link goes with its page, and no pointerout comes (Firefox); neither
  // answer leaves data in the cache, so the hover's wait would ask again
  for (const [what, first, shown] of [
    ["redirects", () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/login" } }), "<p>login</p>"],
    ["fails", () => new Response("down", { status: 500 }), "<p>error 500</p>"],
  ] as const)
    test(`clicked within the hover's wait, a load that ${what}: asked once, the next navigation asks again (#457)`, async () => {
      let n = 0;
      const asked = answer({ "/dashboard": () => (n++ === 0 ? first() : Response.json({ n })) });
      const error: RouteEntry = { id: "error", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number }) => <p>error {p.status}</p> } };
      const root = container();
      unmount = render(() => FileRouter({ routes: [...routes, error], errors: errorPages }), root);
      const link = root.firstChild as unknown as Element;
      fire(link, "pointerover", { pointerType: "mouse" });
      fire(link, "pointerdown", { button: 0 });
      await tick();
      fire(link, "pointerup", { button: 0 });
      fire(link, "click", { button: 0 });
      await wait(100);
      expect(html(root)).toBe(shown);
      expect(asked).toEqual(["/dashboard"]);
      navigate("/login");
      navigate("/dashboard");
      await tick();
      expect(asked).toEqual(["/dashboard", "/dashboard"]);
      expect(html(root)).toBe("<p>dashboard 2</p>");
    });
});

describe("data of a page left before it showed: never kept for a later visit (#429)", () => {
  // every request waits for its answer; a page shows the number of the request it is of
  const files: RouteEntry[] = [
    { id: "start", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>start</p> } },
    { id: "cart", kind: "page", dir: [], seg: "cart", load: true, mod: { default: (p: { data: { n: number } }) => <p>cart {p.data.n}</p> } },
    { id: "area", kind: "layout", dir: ["area"], seg: "", load: true, mod: { default: (p: { data: { n: number }; children?: any }) => <section>area {p.data.n} {p.children}</section> } },
    { id: "item", kind: "page", dir: ["area"], seg: "[id]", load: true, mod: { default: (p: { data: { n: number } }) => <p>item {() => p.data.n}</p> } },
    { id: "oops", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number }) => <p>error {p.status}</p> } },
  ];
  const app = () => {
    const sent: { of: string; answer: (r?: Response) => Promise<unknown> }[] = [];
    globalThis.fetch = ((input: RequestInfo | URL) =>
      new Promise<Response>((done) => {
        const { path, id } = dataOf(input);
        const n = sent.length + 1;
        sent.push({ of: `${id} ${path}`, answer: (r = Response.json({ n })) => (done(r), tick()) });
      })) as typeof fetch;
    const root = container();
    unmount = render(() => FileRouter({ routes: files, errors: errorPages }), root);
    const to = (path: string) => (navigate(path as "/"), tick());
    return { root, sent, to, asked: () => sent.map((s) => s.of) };
  };

  test("left before the answer: the next visit asks again, whether the answer came in between or not", async () => {
    const { root, sent, to, asked } = app();
    await to("/cart");
    await to("/");
    await sent[0]!.answer();
    await to("/cart");
    expect(asked()).toEqual(["cart /cart", "cart /cart"]);
    await to("/");
    // the second visit's still on its way: the third has its own
    await to("/cart");
    expect(asked().length).toBe(3);
    await sent[1]!.answer();
    expect(html(root)).toBe("<p>start</p>");
    await sent[2]!.answer();
    expect(html(root)).toBe("<p>cart 3</p>");
  });

  test("left and gone to again: the first visit's redirect is not followed", async () => {
    const { root, sent, to } = app();
    await to("/cart");
    await to("/");
    await to("/cart");
    await sent[0]!.answer(new Response(null, { status: 204, headers: { "x-fk-redirect": "/" } }));
    expect(location.pathname).toBe("/cart");
    await sent[1]!.answer();
    expect(html(root)).toBe("<p>cart 2</p>");
  });

  test("left by back, and gone to again by forward: asked again", async () => {
    const { root, sent, to, asked } = app();
    await to("/cart");
    history.back();
    await tick();
    expect(location.pathname).toBe("/");
    await sent[0]!.answer();
    history.forward();
    await tick();
    expect(asked()).toEqual(["cart /cart", "cart /cart"]);
    await sent[1]!.answer();
    expect(html(root)).toBe("<p>cart 2</p>");
  });

  test("left after its answer, while its layout's was on its way: both asked again", async () => {
    const { root, sent, to, asked } = app();
    await to("/area/x");
    const of = (id: string, from = 0) => sent.slice(from).find((s) => s.of.startsWith(id))!;
    await of("item").answer();
    expect(html(root)).toBe("<p>start</p>");
    await to("/");
    await of("area").answer();
    await to("/area/x");
    expect(asked().slice(2).sort()).toEqual(["area /area/x", "item /area/x"]);
    await of("area", 2).answer();
    await of("item", 2).answer();
    expect(html(root)).toMatch(/^<section>area [34] <p>item [34]<\/p><\/section>$/);
  });

  test("a load that failed once the reader had left: the next visit asks again, no error page", async () => {
    const { root, sent, to } = app();
    await to("/cart");
    await to("/");
    await sent[0]!.answer(new Response("down", { status: 503 }));
    await to("/cart");
    expect(html(root)).toBe("<p>start</p>");
    await sent[1]!.answer();
    expect(html(root)).toBe("<p>cart 2</p>");
  });

  // from the error page elsewhere and back, or to the same page again (signed in on it)
  for (const away of [true, false])
    test(`a layout that failed: its page's data goes with it, ${away ? "for a later visit" : "for the same page gone to again"}`, async () => {
      const { root, sent, to, asked } = app();
      await to("/area/x");
      await sent.find((s) => s.of.startsWith("item"))!.answer();
      await sent.find((s) => s.of.startsWith("area"))!.answer(new Response("no", { status: 401 }));
      expect(html(root)).toBe("<p>error 401</p>");
      if (away) await to("/");
      await to("/area/x");
      await tick();
      expect(asked().slice(2).sort()).toEqual(["area /area/x", "item /area/x"]);
      await sent[2]!.answer();
      await sent[3]!.answer();
      await tick();
      expect(html(root)).toMatch(/^<section>area [34] <p>item [34]<\/p><\/section>$/);
    });

  test("from one page of a folder to another before their layout's answer: one request of the layout's", async () => {
    const { root, sent, to, asked } = app();
    await to("/area/x");
    await to("/area/y");
    expect(asked().sort()).toEqual(["area /area/x", "item /area/x", "item /area/y"]);
    for (const s of sent) await s.answer();
    expect(html(root)).toMatch(/^<section>area [12] <p>item 3<\/p><\/section>$/);
  });

  test("the same route with another parameter, left before its answer: the page on screen keeps its data, the other is asked for again", async () => {
    const { root, sent, to, asked } = app();
    await to("/area/x");
    for (const s of [...sent]) await s.answer();
    const shown = html(root);
    await to("/area/y");
    await to("/area/x");
    await sent[2]!.answer();
    expect(html(root)).toBe(shown);
    expect(asked().length).toBe(3);
    await to("/area/y");
    expect(asked().slice(2)).toEqual(["item /area/y", "item /area/y"]);
    await sent[3]!.answer();
    expect(html(root)).toContain("<p>item 4</p>");
  });
});

describe("a click on a link", () => {
  test("its route's data and code are asked for before the history entry, once each", async () => {
    // where the page was when the data was asked for
    const at: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      at.push(location.pathname);
      // the data asked for by its path: the page's, then the route's id
      return input === "/dashboard/__fk/dashboard.json" ? Response.json({ n: 1 }) : new Response(null, { status: 404 });
    }) as typeof fetch;
    let imports = 0;
    const lazy: RouteEntry[] = routes.map((e) =>
      e.id === "dashboard" ? { ...e, mod: () => (imports++, Promise.resolve(e.mod as any)) } : e,
    );
    const root = container();
    unmount = render(() => FileRouter({ routes: lazy }), root);
    fire(root.firstChild as unknown as Element, "click", { button: 0 });
    await tick();
    expect(at).toEqual(["/"]);
    expect(imports).toBe(1);
    expect(html(root)).toBe("<p>dashboard 1</p>");
  });
});


describe("a route's code gone (a deploy since the page loaded)", () => {
  test("a navigation loads the page whole at its location, the page left kept meanwhile; a link pointed at does not (#63)", async () => {
    globalThis.fetch = (async () => Response.json({ n: 1 })) as unknown as typeof fetch;
    const gone: RouteEntry[] = routes.map((e) =>
      // (an id of its own: a route's module, once loaded, is kept by its id)
      e.id === "dashboard" ? { ...e, id: "gone", mod: () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /_fk/dashboard-old.js")) } : e,
    );
    const w = window as unknown as { reloaded?: number };
    const before = w.reloaded ?? 0;
    const root = container();
    unmount = render(() => FileRouter({ routes: gone }), root);
    // pointed at: its code asked for, failed, nothing more
    fire(root.firstChild as unknown as Element, "pointerover", {});
    await tick();
    expect(w.reloaded ?? 0).toBe(before);
    navigate("/dashboard");
    await tick();
    expect(location.pathname).toBe("/dashboard");
    expect(w.reloaded).toBe(before + 1);
    // no error page: the page left, until the load
    expect(html(root)).toBe('<a href="/dashboard" aria-current="page">dashboard</a>');
  });
});

describe("the first page's code gone (its HTML from one build, the files of the next)", () => {
  test("loaded again once, before hydrating; a second failure within 10 s is its error (#65)", async () => {
    const store = new Map<string, string>();
    (globalThis as any).sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const gone: RouteEntry[] = [{ id: "gone-home", kind: "page", dir: [], seg: "", load: false, mod: () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /_fk/index-old.js")) }];
    const w = window as unknown as { reloaded?: number };
    const before = w.reloaded ?? 0;
    let settled = false;
    preloadRoutes(gone, undefined, "/").then(() => (settled = true), () => (settled = true));
    await tick();
    expect(w.reloaded).toBe(before + 1);
    // waits for the load: no hydration of a page without its code
    expect(settled).toBe(false);
    // the page loaded again, its code still gone: the error, no second reload
    await expect(preloadRoutes(gone, undefined, "/")).rejects.toThrow("Failed to fetch dynamically imported module");
    expect(w.reloaded).toBe(before + 1);
    delete (globalThis as any).sessionStorage;
  });
});

describe("a layout's data below it", () => {
  test("a page reads it by the layout's key: the layout's request, not a second one", async () => {
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { id, path } = dataOf(input);
      asked.push(`${id} ${path}`);
      return Response.json(id === "team" ? { name: "fk team" } : null);
    }) as typeof fetch;
    const team: RouteEntry[] = [
      { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <a href="/team/member">member</a> } },
      { id: "team", kind: "layout", dir: ["team"], seg: "", load: true, mod: { default: (p: { children?: any }) => <section>{p.children}</section> } },
      {
        id: "member",
        kind: "page",
        dir: ["team"],
        seg: "member",
        load: false,
        mod: { default: () => <p>member of {(layoutData("/team/layout") as { value: { name: string } }).value.name}</p> },
      },
    ];
    const root = container();
    unmount = render(() => FileRouter({ routes: team }), root);
    fire(root.firstChild as unknown as Element, "click", { button: 0 });
    await tick();
    expect(asked).toEqual(["team /team/member"]);
    expect(html(root)).toBe("<section><p>member of fk team</p></section>");
  });
});

describe("a layout's data under a router's base (a locale's prefix, a deploy base)", () => {
  test("asked for once while the reader moves between its pages: its key is the routes' path, with or without the base", async () => {
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { id, path } = dataOf(input);
      asked.push(`${id} ${path}`);
      return Response.json(id === "team" ? { name: "fk team" } : { page: path });
    }) as typeof fetch;
    const team: RouteEntry[] = [
      { id: "team", kind: "layout", dir: ["team"], seg: "", load: true, mod: { default: (p: { data?: { name: string }; children?: any }) => <section>{p.data?.name}{p.children}</section> } },
      { id: "a", kind: "page", dir: ["team"], seg: "a", load: true, mod: { default: () => <a href="/pt/team/b">b</a> } },
      { id: "b", kind: "page", dir: ["team"], seg: "b", load: true, mod: { default: () => <a href="/pt/team/a">a</a> } },
    ];
    history.replaceState(null, "", "/pt/team/a");
    const root = container();
    unmount = render(() => FileRouter({ routes: team, base: "/pt" }), root);
    await tick();
    await tick();
    // the layout's data once, the first page's once
    expect(asked.filter((a) => a.startsWith("team "))).toEqual(["team /pt/team/a"]);
    // the page's one link, wherever it is in the tree
    const link = (n: any = root): Element => (n.nodeName === "A" ? n : [...(n.childNodes ?? [])].map((c) => link(c)).find(Boolean)!);
    fire(link(), "click", { button: 0 });
    await tick();
    await tick();
    fire(link(), "click", { button: 0 });
    await tick();
    await tick();
    // two navigations in its folder: each page's data, the layout's not again
    expect(asked.filter((a) => a.startsWith("team "))).toEqual(["team /pt/team/a"]);
    expect(asked.filter((a) => !a.startsWith("team "))).toEqual(["a /pt/team/a", "b /pt/team/b", "a /pt/team/a"]);
    // the browser's router is one for the page: its base back to none, for the tests after this one
    unmount();
    history.replaceState(null, "", "/");
    unmount = render(() => FileRouter({ routes: team }), container());
  });
});

describe("a layout that shows its children again: their data there first (#432)", () => {
  type D = { data: { n: number } };
  const open = signal(true);
  const wide = signal(false);
  const inner = signal(true);
  let boom = false;
  let resetIt = () => {};
  const Root = (p: { children?: any }) => (
    <main>{() => open.value ? (wide.value ? <div class="wide">{p.children}</div> : <div>{p.children}</div>) : <nav>menu</nav>}</main>
  );
  const Bounded = (p: { children?: any }) => (
    <ErrorBoundary fallback={(e: unknown, reset: () => void) => ((resetIt = reset), (<b>caught {e instanceof Response ? e.status : String(e)}</b>))}>{p.children}</ErrorBoundary>
  );
  // each answer is numbered: a page shows the number of the request it is of
  const page = (id: string, dir: string[], seg: string): RouteEntry => ({ id, kind: "page", dir, seg, load: true, mod: { default: (p: D) => <p>{id} {() => p.data.n}</p> } });
  const files: RouteEntry[] = [
    { id: "root", kind: "layout", dir: [], seg: "", load: false, mod: { default: Root } },
    { id: "plain", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>plain</p> } },
    page("one", [], "one"),
    page("two", [], "two"),
    page("item", ["item"], "[id]"),
    { id: "area", kind: "layout", dir: ["area"], seg: "", load: true, mod: { default: (p: D & { children?: any }) => <section>area {p.data.n} {() => inner.value ? p.children : "closed"}</section> } },
    page("deep", ["area"], "deep"),
    { id: "in", kind: "page", dir: ["area"], seg: "in", load: false, mod: { default: () => <p>in {(layoutData("/area/layout") as { value: { n: number } }).value.n}</p> } },
    { id: "bounded", kind: "layout", dir: ["bounded"], seg: "", load: false, mod: { default: Bounded } },
    {
      id: "risky",
      kind: "page",
      dir: ["bounded"],
      seg: "risky",
      load: true,
      mod: {
        default: (p: D) => {
          if (boom) throw "boom";
          return <p>risky {p.data.n}</p>;
        },
      },
    },
  ];
  const oops: RouteEntry = { id: "oops", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number }) => <p>error {p.status}</p> } };

  let release: (() => void)[] | null = null;
  const start = (path: string, by: Record<string, () => Response> = {}, routes = files) => {
    open.value = inner.value = true;
    wide.value = boom = false;
    release = null;
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { path, id } = dataOf(input);
      const n = asked.push(`${id} ${path}`);
      if (release !== null) await new Promise<void>((r) => release!.push(r));
      return by[path]?.() ?? Response.json({ n });
    }) as typeof fetch;
    history.replaceState(null, "", path);
    const root = container();
    const app = () => (unmount = render(() => FileRouter({ routes, errors: errorPages }), root));
    return { root, asked, app, to: (to: string) => (navigate(to as "/"), tick()) };
  };
  const opened = async (path: string, by?: Record<string, () => Response>, routes?: RouteEntry[]) => {
    const s = start(path, by, routes);
    s.app();
    await tick();
    await tick();
    return s;
  };
  /** The requests held until `answerAll()`. */
  const hold = () => (release = []);
  const answerAll = async () => {
    const r = release!;
    release = null;
    for (const f of r) f();
    await tick();
    await tick();
  };

  test("hidden and shown, its wrapper changed: at once, the data kept; a later visit asks again", async () => {
    const { root, asked, to } = await opened("/one");
    expect(html(root)).toBe("<main><div><p>one 1</p></div></main>");
    open.value = false;
    expect(html(root)).toBe("<main><nav>menu</nav></main>");
    open.value = true;
    expect(html(root)).toBe("<main><div><p>one 1</p></div></main>");
    wide.value = true;
    expect(html(root)).toBe('<main><div class="wide"><p>one 1</p></div></main>');
    expect(asked).toEqual(["one /one"]);
    await to("/two");
    expect(html(root)).toContain("two 2");
    await to("/one");
    expect(html(root)).toContain("one 3");
  });

  test("left while hidden: the data goes, a later visit asks again", async () => {
    const { root, asked, to } = await opened("/one");
    open.value = false;
    await to("/");
    open.value = true;
    expect(html(root)).toBe("<main><div><p>plain</p></div></main>");
    await to("/one");
    expect(asked).toEqual(["one /one", "one /one"]);
    expect(html(root)).toContain("one 2");
  });

  test("a menu closed by the click on its link: the page left stays, with its data, until the next one's is there", async () => {
    const { root, asked, to } = await opened("/one");
    open.value = false;
    hold();
    await to("/two");
    open.value = true;
    expect(html(root)).toBe("<main><div><p>one 1</p></div></main>");
    await answerAll();
    expect(html(root)).toBe("<main><div><p>two 2</p></div></main>");
    expect(asked).toEqual(["one /one", "two /two"]);
  });

  test("the query and the parameter changed while hidden: the data is the location's", async () => {
    const { root, asked, to } = await opened("/item/1");
    open.value = false;
    await to("/item/1?q=x");
    hold();
    open.value = true;
    // nothing until it is there, never `data` undefined
    expect(html(root)).toBe("<main><div></div></main>");
    await answerAll();
    expect(html(root)).toContain("item 2");
    open.value = false;
    await to("/item/2");
    open.value = true;
    expect(html(root)).toContain("item 3");
    expect(asked).toEqual(["item /item/1", "item /item/1?q=x", "item /item/2"]);
  });

  test("a layout that starts closed: its page's data asked for as it opens", async () => {
    const { root, asked, app } = start("/one");
    open.value = false;
    app();
    await tick();
    expect(asked).toEqual([]);
    open.value = true;
    expect(html(root)).toBe("<main><div></div></main>");
    await tick();
    expect(html(root)).toBe("<main><div><p>one 1</p></div></main>");
    expect(asked).toEqual(["one /one"]);
  });

  test("a nested layout with a load, and what reads its data below it", async () => {
    const { root, asked } = await opened("/area/deep");
    expect(html(root)).toBe("<main><div><section>area 1 <p>deep 2</p></section></div></main>");
    open.value = false;
    open.value = true;
    inner.value = false;
    expect(html(root)).toContain("closed");
    inner.value = true;
    expect(html(root)).toBe("<main><div><section>area 1 <p>deep 2</p></section></div></main>");
    expect(asked.length).toBe(2);
    unmount!();
    // closed at first: the layout's, then its page
    const closed = start("/area/in");
    open.value = false;
    closed.app();
    open.value = true;
    await tick();
    expect(html(closed.root)).toBe("<main><div><section>area 1 <p>in 1</p></section></div></main>");
  });

  test("a load that fails as it opens: the error page; one that redirects: the page it goes to", async () => {
    const by = {
      "/one": () => new Response("no", { status: 403 }),
      "/two": () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/" } }),
      // a guard on the layout, whose page is in its folder too
      "/area/deep": () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/area/in" } }),
    };
    for (const [path, shown] of [["/one", "<main><div><p>error 403</p></div></main>"], ["/two", "<main><div><p>plain</p></div></main>"], ["/area/deep", "<main><div><section>area 2 <p>in 2</p></section></div></main>"]] as const) {
      const { root, app } = start(path, by, [...files, oops]);
      open.value = false;
      app();
      open.value = true;
      await tick();
      await tick();
      expect(html(root)).toBe(shown);
      unmount!();
    }
  });

  test("the reader leaves before the data is there: its failure is not shown; back, asked again", async () => {
    let status = 403;
    const { root, app, to } = start("/one", { "/one": () => Response.json({ n: 9 }, { status }) }, [...files, oops]);
    open.value = false;
    app();
    hold();
    open.value = true;
    const [one] = release!;
    await to("/two");
    one!();
    await tick();
    expect(html(root)).toBe("<main><div></div></main>");
    await answerAll();
    expect(html(root)).toBe("<main><div><p>two 2</p></div></main>");
    status = 200;
    await to("/one");
    expect(html(root)).toBe("<main><div><p>one 9</p></div></main>");
  });

  test("an ErrorBoundary around the children: reset asks for a failed load again, and shows a page that threw with its data", async () => {
    let status = 500;
    const { root, asked, to } = await opened("/", { "/bounded/risky": () => (status === 200 ? Response.json({ n: 7 }) : new Response("down", { status })) }, [...files, oops]);
    await to("/bounded/risky");
    expect(html(root)).toContain("caught 500");
    resetIt();
    await tick();
    expect(html(root)).toContain("caught 500");
    status = 200;
    resetIt();
    await tick();
    expect(html(root)).toContain("risky 7");
    expect(asked.length).toBe(3);
    boom = true;
    wide.value = true;
    expect(html(root)).toContain("caught boom");
    boom = false;
    resetIt();
    expect(html(root)).toContain("risky 7");
    expect(asked.length).toBe(3);
  });

  test("an ErrorBoundary around the children: the page that failed left, the fallback stays until the next one's data is there, asked for once (#471)", async () => {
    let made = 0;
    const part: RouteEntry = {
      id: "part",
      kind: "page",
      dir: ["bounded"],
      seg: "[id]",
      load: true,
      mod: { default: (p: D & { params: { id: string } }) => (made++, <p>part {p.params.id} {() => p.data.n}</p>) },
    };
    const down = () => new Response("down", { status: 500 });
    const { root, asked, to } = await opened("/", { "/bounded/risky": down, "/bounded/b": down, "/bounded/c?q=bad": down }, [...files, oops, part]);
    const shows = (what: string) => expect(html(root)).toBe(`<main><div>${what}</div></main>`);
    const caught = "<b>caught 500</b>";
    /** Goes to `path`: `before` until the answer, then `after`; the requests it made. */
    const step = async (path: string, before: string, after: string) => {
      asked.length = 0;
      hold();
      await to(path);
      shows(before);
      await answerAll();
      shows(after);
      return asked.join();
    };
    expect(await step("/bounded/risky", "<p>plain</p>", caught)).toBe("risky /bounded/risky");
    expect(await step("/bounded/a", caught, "<p>part a 1</p>")).toBe("part /bounded/a");
    // the page on screen fails for its next parameter, before the router shows it: that page's fallback already
    expect(await step("/bounded/b", "<p>part a 1</p>", caught)).toBe("part /bounded/b");
    expect(await step("/bounded/c", caught, "<p>part c 1</p>")).toBe("part /bounded/c");
    expect(await step("/bounded/c?q=bad", "<p>part c 1</p>", caught)).toBe("part /bounded/c?q=bad");
    expect(await step("/bounded/c?q=bad#top", caught, caught)).toBe("");
    expect(await step("/bounded/c?q=good", caught, "<p>part c 1</p>")).toBe("part /bounded/c?q=good");
    expect(made).toBe(3);
  });

  test("an error page left for another page: that one is rendered once (#471)", async () => {
    let made = 0;
    const counted: RouteEntry = { id: "counted", kind: "page", dir: [], seg: "counted", load: true, mod: { default: (p: D) => (made++, <p>counted {p.data.n}</p>) } };
    const { root, asked, to } = await opened("/", { "/one": () => new Response("down", { status: 500 }) }, [...files, oops, counted]);
    await to("/one");
    expect(html(root)).toBe("<main><div><p>error 500</p></div></main>");
    await to("/counted");
    await tick();
    expect(html(root)).toBe("<main><div><p>counted 2</p></div></main>");
    expect([made, asked]).toEqual([1, ["one /one", "counted /counted"]]);
  });

  test("a layout saved in fk dev: its page stays, with its data, and with the new one once the server's load has changed", async () => {
    const Old = (p: { children?: any }) => <main>old {p.children}</main>;
    $register("/routes/layout.tsx", { Old });
    const { root } = await opened("/one", {}, [{ ...files[0]!, mod: { default: Old } }, ...files.slice(1)]);
    expect(html(root)).toBe("<main>old <p>one 1</p></main>");
    $register("/routes/layout.tsx", { Old: (p: { children?: any }) => <main>new {p.children}</main> });
    await Promise.resolve();
    expect(html(root)).toBe("<main>new <p>one 1</p></main>");
    // both at once, the page made again while its data loads
    dispatchEvent(new Event("fk:data"));
    $register("/routes/layout.tsx", { Old: (p: { children?: any }) => <main>newer {p.children}</main> });
    await tick();
    expect(html(root)).toBe("<main>newer <p>one 2</p></main>");
  });
});

describe("formResult in the browser", () => {
  test("what a call from code on the page gave: its data, its error()'s body and status; another function's not; none once the page is gone", async () => {
    let reply = () => Response.json({ email: "ada@site.test" });
    globalThis.fetch = (async () => reply()) as unknown as typeof fetch;
    const subscribe = remote("/__fk/fn/lib%2Fforms.ts%23subscribe") as unknown as ServerFn<[FormData], { email: string }>;
    const other = remote("/__fk/fn/lib%2Fforms.ts%23other");
    let r!: ReturnType<typeof formResult<typeof subscribe>>;
    const page = () => {
      r = formResult(subscribe);
      return <p>{() => JSON.stringify(r.value) ?? "none"}</p>;
    };
    const root = container();
    unmount = render(page, root);
    expect(html(root)).toBe("<p>none</p>");
    await subscribe(new FormData());
    expect(html(root)).toBe('<p>{"data":{"email":"ada@site.test"}}</p>');
    // an error() it gave (fk's server marks it)
    reply = () => Response.json({ email: "x", message: "Invalid e-mail" }, { status: 422, headers: { "x-fk-error": "1" } });
    expect(await subscribe(new FormData())).toEqual({ error: { email: "x", message: "Invalid e-mail" }, status: 422 });
    await tick();
    expect(r.value).toEqual({ error: { email: "x", message: "Invalid e-mail" }, status: 422 });
    // another function's call is not this one's
    reply = () => Response.json({ other: true });
    await other();
    expect(r.value?.status).toBe(422);
    // nothing returned: nothing to show
    reply = () => new Response(null, { status: 204 });
    await subscribe(new FormData());
    expect(html(root)).toBe("<p>none</p>");
    // its page gone: nothing heard
    unmount();
    unmount = null;
    reply = () => Response.json({ email: "late" });
    await subscribe(new FormData());
    expect(r.value).toBeUndefined();
  });
});

describe("progress in the browser", () => {
  test("a watched function's call sent by XMLHttpRequest: its bytes sent as they go, undefined once it has answered; its result as fetch's", async () => {
    const real = (globalThis as any).XMLHttpRequest;
    let sent: { headers: Record<string, string>; body: unknown } | null = null;
    let finish!: () => void;
    (globalThis as any).XMLHttpRequest = class {
      upload: { onprogress?: (e: { loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      status = 0;
      response: ArrayBuffer | null = null;
      responseType = "";
      private h: Record<string, string> = {};
      open() {}
      setRequestHeader(k: string, v: string) {
        this.h[k] = v;
      }
      getAllResponseHeaders() {
        return "content-type: application/json\r\nx-fk-error: 1\r\n";
      }
      send(body: unknown) {
        sent = { headers: this.h, body };
        this.upload.onprogress?.({ loaded: 50, total: 200 });
        finish = () => {
          this.upload.onprogress?.({ loaded: 200, total: 200 });
          this.status = 413;
          this.response = new TextEncoder().encode('{"tag":"BIG"}').buffer as ArrayBuffer;
          this.onload?.();
        };
      }
    };
    try {
      const upload = remote("/__fk/fn/lib%2Fup.ts%23upload") as unknown as ServerFn<[{ f: File }], number>;
      let p!: ReturnType<typeof progress>;
      const root = container();
      unmount = render(() => {
        p = progress(upload);
        return <p>{() => JSON.stringify(p.value) ?? "none"}</p>;
      }, root);
      expect(html(root)).toBe("<p>none</p>");
      const call = upload({ f: new File(["x".repeat(10)], "a.txt") });
      await tick();
      expect(html(root)).toBe('<p>{"loaded":50,"total":200}</p>');
      expect(sent!.headers).toMatchObject({ "x-fk-call": "1", "x-fk-files": "1" });
      expect(sent!.body).toBeInstanceOf(FormData);
      finish();
      // an error() it gave, as with fetch; the progress gone
      expect(await call).toEqual({ error: { tag: "BIG" }, status: 413 });
      expect(html(root)).toBe("<p>none</p>");
    } finally {
      (globalThis as any).XMLHttpRequest = real;
    }
  });
});

describe("pending in the browser", () => {
  test("true while a call is on its way (two at once: until both end), not for another function's, false again when the network fails", async () => {
    const answers: ((r: Response) => void)[] = [];
    globalThis.fetch = (() => new Promise<Response>((ok) => answers.push(ok))) as unknown as typeof fetch;
    const like = remote("/__fk/fn/lib%2Fposts.ts%23like") as unknown as ServerFn<[], { likes: number }>;
    const other = remote("/__fk/fn/lib%2Fposts.ts%23other") as unknown as ServerFn<[], null>;
    let busy!: ReturnType<typeof pending>;
    const root = container();
    unmount = render(() => {
      busy = pending(like);
      return <button disabled={() => busy.value}>{() => (busy.value ? "sending" : "like")}</button>;
    }, root);
    expect(html(root)).toBe("<button>like</button>");
    const a = like();
    const b = like();
    expect(html(root)).toBe("<button disabled>sending</button>");
    answers.shift()!(Response.json({ likes: 1 }));
    await a;
    expect(busy.value).toBe(true);
    answers.shift()!(Response.json({ likes: 2 }));
    await b;
    expect(html(root)).toBe("<button>like</button>");
    // another function's call
    const c = other();
    expect(busy.value).toBe(false);
    answers.shift()!(Response.json(null));
    await c;
    // the network fails: the call rejects, and it is no longer on its way
    globalThis.fetch = (async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;
    expect(like()).rejects.toThrow("network down");
    await tick();
    expect(busy.value).toBe(false);
  });

  test("false again after a call that redirects: the page that stays (a layout's button) no longer waits on it (#32)", async () => {
    const logout = remote("/__fk/fn/lib%2Fauth.ts%23logout") as unknown as ServerFn<[], null>;
    let out!: ReturnType<typeof pending>;
    unmount = render(() => ((out = pending(logout)), null), container());
    globalThis.fetch = (async () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/" } })) as unknown as typeof fetch;
    let settled = false;
    logout().then(() => (settled = true));
    await tick();
    expect([out.value, settled]).toEqual([false, false]);
  });

  test("an answer that is not JSON (a Response of its own: a CSV) rejects with the Response, and is no longer on its way (#33)", async () => {
    const csv = remote("/__fk/fn/lib%2Fauth.ts%23csv") as unknown as ServerFn<[], null>;
    let file!: ReturnType<typeof pending>;
    unmount = render(() => ((file = pending(csv)), null), container());
    globalThis.fetch = (async () => new Response("a,b\n1,2", { headers: { "content-type": "text/csv" } })) as unknown as typeof fetch;
    const r = await csv().catch((e: unknown) => e);
    expect(r).toBeInstanceOf(Response);
    expect(await (r as Response).text()).toBe("a,b\n1,2");
    expect(file.value).toBe(false);
    // JSON of its own: its data
    globalThis.fetch = (async () => Response.json([1, 2])) as unknown as typeof fetch;
    expect(await csv()).toEqual({ data: [1, 2] } as never);
    expect(file.value).toBe(false);
  });

  test("true from the submit of a form whose action is the function's (the browser posts it), not one the page sends itself; false when the page comes back", () => {
    const subscribe = remote("/__fk/fn/lib%2Fforms.ts%23subscribe") as unknown as ServerFn<[FormData], null>;
    let busy!: ReturnType<typeof pending>;
    unmount = render(() => ((busy = pending(subscribe)), null), container());
    // a submit event at the window, from a form (as a browser's bubbles there)
    const submit = (action: string | null, prevented = false, formaction?: string) => {
      const ev = new Event("submit", { cancelable: true });
      const form = { getAttribute: (k: string) => (k === "action" ? action : null) };
      const submitter = formaction === undefined ? null : { getAttribute: (k: string) => (k === "formaction" ? formaction : null) };
      Object.defineProperty(ev, "target", { value: form });
      Object.defineProperty(ev, "submitter", { value: submitter });
      if (prevented) ev.preventDefault();
      dispatchEvent(ev);
    };
    submit("/somewhere/else");
    submit(subscribe.url, true);
    expect(busy.value).toBe(false);
    submit(subscribe.url);
    expect(busy.value).toBe(true);
    // the back button brings the page back from the cache: nothing on its way
    const shown = new Event("pageshow");
    Object.defineProperty(shown, "persisted", { value: true });
    dispatchEvent(shown);
    expect(busy.value).toBe(false);
    // a button's own formaction
    submit("/somewhere/else", false, subscribe.url);
    expect(busy.value).toBe(true);
  });
});


describe("a resource fetching a server function", () => {
  test("holds its data; its error() the resource's error (a Response with its status and body); a fetcher's own value as it is", async () => {
    let reply = () => Response.json({ likes: 3 });
    globalThis.fetch = (async () => reply()) as unknown as typeof fetch;
    const count = remote("/__fk/fn/lib%2Fposts.ts%23count") as unknown as ServerFn<[string], { likes: number }>;
    const likes = resource(() => "a", (slug) => count(slug));
    await tick();
    expect(likes.value).toEqual({ likes: 3 });
    // written as async, the same
    const again = resource(async () => count("a"));
    await tick();
    expect(again.value).toEqual({ likes: 3 });
    // what the fetcher makes of the result is its own: not unwrapped
    const own = resource(async () => (await count("a")).data!.likes + 1);
    await tick();
    expect(own.value).toBe(4);
    // an error() it gave: the resource's error, as the call rejected with before
    reply = () => Response.json({ code: "GONE" }, { status: 410, headers: { "x-fk-error": "1" } });
    const gone = resource(() => count("b"));
    await tick();
    await tick();
    expect(gone.value).toBeUndefined();
    expect(gone.error).toBeInstanceOf(Response);
    expect([(gone.error as Response).status, await (gone.error as Response).json()]).toEqual([410, { code: "GONE" }]);
    // a call from code keeps its { data, error }
    expect(await count("b")).toEqual({ error: { code: "GONE" }, status: 410 });
  });
});

describe("fk dev: what the page shows, for the assistant tools", () => {
  test("the layouts and the page that render the location, outermost first: params, each load's data, a route without one", async () => {
    const shown: RouteEntry[] = [
      { id: "root", kind: "layout", dir: [], seg: "", load: true, mod: { default: (p: { children?: any }) => <main>{p.children}</main> } },
      { id: "posts", kind: "layout", dir: ["posts"], seg: "", load: false, mod: { default: (p: { children?: any }) => <div>{p.children}</div> } },
      { id: "post", kind: "page", dir: ["posts"], seg: "[slug]", load: true, mod: { default: (p: { data: { title: string } }) => <h1>{p.data.title}</h1> } },
      { id: "other", kind: "page", dir: [], seg: "about", load: false, mod: { default: () => <p>about</p> } },
    ];
    answer({ "/posts/hello": () => Response.json({ title: "Hello" }), "/posts": () => Response.json({}), "/": () => Response.json({ user: "ada" }) });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { id } = dataOf(input);
      return Response.json(id === "root" ? { user: "ada" } : { title: "Hello" });
    }) as typeof fetch;
    const root = container();
    unmount = render(() => FileRouter({ routes: shown }), root);
    navigate("/posts/hello");
    for (let i = 0; i < 20 && !html(root).includes("Hello"); i++) await tick();
    const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRoutes")] as () => unknown;
    expect(hook()).toEqual([
      { route: "/", kind: "layout", params: {}, data: { user: "ada" } },
      { route: "/posts", kind: "layout", params: {} },
      { route: "/posts/[slug]", kind: "page", params: { slug: "hello" }, data: { title: "Hello" } },
    ]);
  });

  test("a load that failed (its error page shown, the page's data gone with it), one not loaded yet: said so", async () => {
    // (an error page above it: the router shows it)
    const shown: RouteEntry[] = [
      { id: "item", kind: "page", dir: ["items"], seg: "[id]", load: true, mod: { default: (p: { data: { id: string } }) => <p>item {p.data.id}</p> } },
      { id: "oops", kind: "error", dir: [], seg: "", load: false, mod: { default: (p: { status: number }) => <p>error {p.status}</p> } },
    ];
    globalThis.fetch = (async (input: RequestInfo | URL) => (dataOf(input).path === "/items/1" ? Response.json({ id: "1" }) : new Response("nope", { status: 404 }))) as typeof fetch;
    const root = container();
    unmount = render(() => FileRouter({ routes: shown, errors: errorPages }), root);
    navigate("/items/1");
    for (let i = 0; i < 20 && !html(root).includes("item 1"); i++) await tick();
    const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRoutes")] as () => Record<string, unknown>[];
    expect(hook()[0]!.data).toEqual({ id: "1" });
    navigate("/items/2");
    for (let i = 0; i < 20 && !html(root).includes("error 404"); i++) await tick();
    // the failure, while the page still holds it; once its error page took its place (the order its cleanup runs in), none
    const h = hook()[0]!;
    expect(h).toMatchObject({ route: "/items/[id]", kind: "page", params: { id: "2" } });
    expect(h.failed === "a Response, status 404" || h.data === "(none held: not loaded yet, or an error page shows instead)").toBe(true);
  });
});

describe("fk dev: an error page at a save that loads (#434)", () => {
  // a layout with a state of its own around the error page; its folder's pages fail and are fixed
  const Shell = (p: { children?: any }) => {
    const n = signal(0);
    return <main><button onClick={() => n.value++}>{() => n.value}</button>{p.children}</main>;
  };
  const Broken = (): any => {
    throw new Error("render broke");
  };
  const Page = () => Broken();
  const files: RouteEntry[] = [
    { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>home</p> } },
    { id: "shell", kind: "layout", dir: ["area"], seg: "", load: false, mod: { default: Shell } },
    { id: "oops", kind: "error", dir: ["area"], seg: "", load: false, mod: { default: (p: { status: number }) => <p>error {p.status}</p> } },
    { id: "item", kind: "page", dir: ["area"], seg: "item", load: true, mod: { default: (p: { data: { n: number } }) => <p>item {p.data.n}</p> } },
    { id: "drawn", kind: "page", dir: ["area"], seg: "drawn", load: false, mod: { default: Page } },
  ];
  // what fk dev tells the page (LIVE in src/cli/dev/page.ts), and what a component's new code does (src/dev/hot.ts)
  const save = async () => {
    dispatchEvent(new Event("fk:data"));
    await tick();
  };
  const open = async (path: string) => {
    const root = container();
    unmount = render(() => FileRouter({ routes: files, errors: errorPages }), root);
    navigate(path as "/");
    await tick();
    // (none yet: its load is on its way)
    const button = root.querySelector("button");
    if (button !== null) fire(button, "click");
    return root;
  };

  test("a load fixed: the page shows with its data, the layout around it keeps its state; still failing, the error page, one request a save", async () => {
    let fixed = false;
    const asked = answer({ "/area/item": () => (fixed ? Response.json({ n: 1 }) : new Response("no", { status: 500 })) });
    const root = await open("/area/item");
    expect(html(root)).toBe("<main><button>1</button><p>error 500</p></main>");
    await save();
    await tick();
    expect(html(root)).toBe("<main><button>1</button><p>error 500</p></main>");
    expect(asked.length).toBe(2);
    fixed = true;
    await save();
    expect(html(root)).toBe("<main><button>1</button><p>item 1</p></main>");
    expect(asked.length).toBe(3);
  });

  test("the error page the server sent: the same", async () => {
    answer({ "/area/item": () => Response.json({ n: 1 }) });
    navigate("/area/item" as "/");
    shared.data = { "!": { at: "oops", status: 500, body: undefined } };
    const root = container();
    try {
      unmount = render(() => FileRouter({ routes: files, errors: errorPages }), root);
    } finally {
      shared.data = null;
    }
    expect(html(root)).toBe("<main><button>0</button><p>error 500</p></main>");
    fire(root.querySelector("button")!, "click");
    await save();
    expect(html(root)).toBe("<main><button>1</button><p>item 1</p></main>");
  });

  test("a save while the one before is still answered: its own answer is the one shown, once", async () => {
    const sent: ((r: Response) => void)[] = [];
    globalThis.fetch = (() => new Promise<Response>((r) => sent.push(r))) as unknown as typeof fetch;
    const root = await open("/area/item");
    expect(html(root)).toBe("<p>home</p>");
    sent[0]!(new Response("no", { status: 500 }));
    await tick();
    fire(root.querySelector("button")!, "click");
    await save();
    await save();
    expect(sent.length).toBe(3);
    sent[1]!(new Response("no", { status: 500 }));
    await tick();
    sent[2]!(Response.json({ n: 2 }));
    await tick();
    expect(html(root)).toBe("<main><button>1</button><p>item 2</p></main>");
  });

  test("the reader gone before its answer: they stay where they went", async () => {
    let release: (r: Response) => void = () => {};
    let first = true;
    globalThis.fetch = (() => (first ? ((first = false), Promise.resolve(new Response("no", { status: 500 }))) : new Promise<Response>((r) => (release = r)))) as unknown as typeof fetch;
    const root = await open("/area/item");
    await save();
    navigate("/");
    await tick();
    release(Response.json({ n: 1 }));
    await tick();
    expect(html(root)).toBe("<p>home</p>");
  });

  test("a component that threw: its new code shows, though it comes after the server's", async () => {
    const logged = console.error;
    console.error = () => {};
    try {
      $register("/app/drawn.tsx", { Page });
      const root = await open("/area/drawn");
      expect(html(root)).toBe("<main><button>1</button><p>error 500</p></main>");
      await save();
      expect(html(root)).toBe("<main><button>1</button><p>error 500</p></main>");
      $register("/app/drawn.tsx", { Page: () => <p>drawn</p> });
      await tick();
      expect(html(root)).toBe("<main><button>1</button><p>drawn</p></main>");
    } finally {
      console.error = logged;
    }
  });

  test("a path no page takes: its 404 stays as it is", async () => {
    const root = await open("/area/nowhere");
    const shown = root.querySelector("p");
    expect(html(root)).toBe("<main><button>1</button><p>error 404</p></main>");
    await save();
    expect(root.querySelector("p")).toBe(shown);
  });
});

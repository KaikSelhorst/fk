// fk/routes in the browser: a navigation fetches the next page's data, and
// follows what the server answers for it (test/routes.test.ts is the server).
import { container, fire, window } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { ErrorBoundary, render } from "fk";
import { navigate } from "fk/router";
import { FileRouter, formResult, useLayoutData, type RouteEntry, type ServerFn } from "fk/routes";
import { remote } from "../src/fn";

// fk/routes reads the page's location as a global, as in a browser
(globalThis as any).location = window.location;

const html = (root: Element) => root.innerHTML.replace(/<!---->/g, "");
const real = globalThis.fetch;
let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
  globalThis.fetch = real;
  navigate("/", { replace: true });
});

/** fetch answering the data requests: path → Response. */
const answer = (by: Record<string, () => Response>) => {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input);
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

  test("data: the page shows with it", async () => {
    answer({ "/dashboard": () => Response.json({ n: 3 }) });
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    navigate("/dashboard");
    await tick();
    expect(html(root)).toBe("<p>dashboard 3</p>");
  });

  test("another status: the nearest ErrorBoundary gets the Response", async () => {
    answer({ "/dashboard": () => Response.json({ code: "FORBIDDEN" }, { status: 403 }) });
    const root = container();
    unmount = render(
      () => (
        <ErrorBoundary fallback={(e: unknown) => <p>{e instanceof Response ? `status ${e.status}` : "other"}</p>}>
          {FileRouter({ routes })}
        </ErrorBoundary>
      ),
      root,
    );
    navigate("/dashboard");
    await tick();
    expect(html(root)).toBe("<p>status 403</p>");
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

  test("the pointer over a link loads no data", async () => {
    const { asked, link } = app();
    fire(link, "pointerover");
    await tick();
    expect(asked).toEqual([]);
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
});

describe("a click on a link", () => {
  test("its route's data and code are asked for before the history entry, once each", async () => {
    // where the page was when the data was asked for
    const at: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      at.push(location.pathname);
      return input === "/dashboard" ? Response.json({ n: 1 }) : new Response(null, { status: 404 });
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


describe("a layout's data below it", () => {
  test("a page reads it by the layout's key: the layout's request, not a second one", async () => {
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const id = new Headers(init?.headers).get("x-fk-data");
      asked.push(`${id} ${String(input)}`);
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
        mod: { default: () => <p>member of {(useLayoutData("/team/layout") as { value: { name: string } }).value.name}</p> },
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
    reply = () => Response.json({ email: "x", message: "Invalid e-mail" }, { status: 422 });
    await subscribe(new FormData()).catch(() => {});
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

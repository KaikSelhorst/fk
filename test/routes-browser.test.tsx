// fk/routes in the browser: a navigation fetches the next page's data, and
// follows what the server answers for it (test/routes.test.ts is the server).
import { container, window } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { ErrorBoundary, render } from "fk";
import { navigate } from "fk/router";
import { FileRouter, type RouteEntry } from "fk/routes";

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
  { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>home</p> } },
  { id: "login", kind: "page", dir: [], seg: "login", load: false, mod: { default: () => <p>login</p> } },
  { id: "dashboard", kind: "page", dir: [], seg: "dashboard", load: true, mod: { default: (p: { data: { n: number } }) => <p>dashboard {p.data.n}</p> } },
];

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a navigation's data", () => {
  test("a redirect from the load: the router goes there, replacing the entry; the page never shows", async () => {
    const asked = answer({ "/dashboard": () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/login" } }) });
    const root = container();
    unmount = render(() => FileRouter({ routes }), root);
    expect(html(root)).toBe("<p>home</p>");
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

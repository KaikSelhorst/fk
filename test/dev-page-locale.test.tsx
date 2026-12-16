// fk dev's `page` tool in an app with locales: the routes that render "/pt/about" are /about's,
// as the router sees it (a file of its own: configureLocales is the whole process's).
import { container, history, window } from "./dom-shim";
import { afterAll, expect, test } from "bun:test";
import { render } from "fk";
import { configureLocales, FileRouter, locales, type RouteEntry } from "fk/internal/routes";

(globalThis as any).location = window.location;

test("a locale's prefix left out: the page that renders, not none", () => {
  configureLocales(locales({ default: "en", others: ["pt"] }), { en: {}, pt: {} });
  const routes: RouteEntry[] = [
    { id: "root", kind: "layout", dir: [], seg: "", load: false, mod: { default: (p: { children?: any }) => <main>{p.children}</main> } },
    { id: "about", kind: "page", dir: [], seg: "about", load: false, mod: { default: () => <p>about</p> } },
  ];
  history.replaceState(null, "", "/pt/about");
  const unmount = render(() => FileRouter({ routes, base: "/pt" }), container());
  afterAll(unmount);
  const hook = (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devRoutes")] as () => unknown;
  expect(hook()).toEqual([
    { route: "/", kind: "layout", params: {} },
    { route: "/about", kind: "page", params: {} },
  ]);
});

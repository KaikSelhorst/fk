import { container, document, fire, history, lost, window } from "./dom-shim";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ErrorBoundary, For, hydrate, lazy, onCleanup, render, signal, Suspense, type Children } from "fk";
import { href, Navigate, navigate, Route, Router, setSearch, url, match, navigating, params, search } from "fk/router";
import { remote } from "../src/fn";
import { layoutTypes, otherDocuments, viewTransitions } from "../src/router";

const html = (root: Element) => root.innerHTML.replace(/<!---->/g, "");
const compiled = process.env.FK_COMPILE !== "0";

// the location is global (one router per page): each test unmounts its app
// and starts again from "/"
let unmount: (() => void) | null = null;
const mount = (code: any) => {
  const root = container();
  unmount = render(code, root);
  return root;
};
beforeEach(() => navigate("/", { replace: true }));
afterEach(() => {
  unmount?.();
  unmount = null;
});

const Home = () => <p>home</p>;
const About = () => <p>about</p>;
const NotFound = () => <p>404</p>;

describe("Router", () => {
  test("renders the route that matches, and the next one after navigate()", () => {
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
        <Route path="/[...rest]" component={NotFound} />
      </Router>,
    );
    expect(html(root)).toBe("<p>home</p>");
    navigate("/about");
    expect(html(root)).toBe("<p>about</p>");
    expect(window.location.pathname).toBe("/about");
    navigate("/nope/deeper");
    expect(html(root)).toBe("<p>404</p>");
  });

  test("nothing matches: renders nothing", () => {
    const root = mount(
      <Router>
        <Route path="/about" component={About} />
      </Router>,
    );
    expect(html(root)).toBe("");
    navigate("/about");
    expect(html(root)).toBe("<p>about</p>");
  });

  test("the most specific route wins, whatever the order", () => {
    const New = () => <p>new</p>;
    const User = () => {
      const p = params();
      return <p>user {() => p.value.id}</p>;
    };
    const Files = () => {
      const p = params();
      return <p>files {() => p.value.rest}</p>;
    };
    const root = mount(
      <Router>
        <Route path="/[...rest]" component={NotFound} />
        <Route path="/users/[id]" component={User} />
        <Route path="/users/new" component={New} />
        <Route path="/users/[...rest]" component={Files} />
      </Router>,
    );
    navigate("/users/new");
    expect(html(root)).toBe("<p>new</p>");
    navigate("/users/42");
    expect(html(root)).toBe("<p>user 42</p>");
    navigate("/users/42/a/b");
    expect(html(root)).toBe("<p>files 42/a/b</p>");
    navigate("/other");
    expect(html(root)).toBe("<p>404</p>");
  });

  test("parameters are decoded; a splat may be empty; trailing slashes do not count", () => {
    const Show = () => {
      const p = params();
      return <p>{() => JSON.stringify(p.value)}</p>;
    };
    const root = mount(
      <Router>
        <Route path="/f/[name]" component={Show} />
        <Route path="/all/[...all]" component={Show} />
      </Router>,
    );
    navigate("/f/a%20b/");
    expect(html(root)).toBe('<p>{"name":"a b"}</p>');
    navigate("/f/%E0%A4%A");
    expect(html(root)).toBe('<p>{"name":"%E0%A4%A"}</p>');
    navigate("/all");
    expect(html(root)).toBe('<p>{"all":""}</p>');
  });

  test("a parameter with an extension: the value without it, ranked before the same parameter without one", () => {
    const Show = (p: { kind: string }) => {
      const ps = params();
      return <p>{p.kind} {() => JSON.stringify(ps.value)}</p>;
    };
    const root = mount(
      <Router>
        <Route path="/f/[name]" component={() => <Show kind="page" />} />
        <Route path="/f/[name].json" component={() => <Show kind="json" />} />
        <Route path="/docs/[...path].md" component={() => <Show kind="md" />} />
      </Router>,
    );
    navigate("/f/a.json");
    expect(html(root)).toBe('<p>json {"name":"a"}</p>');
    navigate("/f/a");
    expect(html(root)).toBe('<p>page {"name":"a"}</p>');
    navigate("/docs/deploy/docker.md");
    expect(html(root)).toBe('<p>md {"path":"deploy/docker"}</p>');
    expect(href("/docs/[...path].md", { params: { path: "deploy/docker" } } as never)).toBe("/docs/deploy/docker.md");
  });

  test("a parameter followed by a static name ranks before a rest with an extension; a last parameter after it (#205)", () => {
    const root = mount(
      <Router>
        <Route path="/[...path].md" component={() => <p>md</p>} />
        <Route path="/[user]/readme.md" component={() => <p>readme</p>} />
        <Route path="/[slug]" component={() => <p>slug</p>} />
      </Router>,
    );
    navigate("/bob/readme.md");
    expect(html(root)).toBe("<p>readme</p>");
    navigate("/a.md");
    expect(html(root)).toBe("<p>md</p>");
    navigate("/a");
    expect(html(root)).toBe("<p>slug</p>");
  });

  test("a route stays mounted while it matches: only its parameters change", () => {
    let mounts = 0;
    let cleanups = 0;
    const User = () => {
      mounts++;
      onCleanup(() => cleanups++);
      const p = params();
      return <p>user {() => p.value.id}</p>;
    };
    const root = mount(
      <Router>
        <Route path="/users/[id]" component={User} />
        <Route path="/" component={Home} />
      </Router>,
    );
    navigate("/users/1");
    navigate("/users/2");
    expect(html(root)).toBe("<p>user 2</p>");
    expect(mounts).toBe(1);
    navigate("/users/2?tab=1");
    expect(mounts).toBe(1);
    navigate("/");
    expect(cleanups).toBe(1);
  });

  test.if(compiled)("as written in an app (compiled): parameters and the location read in JSX stay live", () => {
    const User = () => {
      const p = params();
      const loc = url();
      return (
        <p>
          {p.value.id} {loc.value.search}
        </p>
      );
    };
    const root = mount(
      <Router>
        <Route path="/users/[id]" component={User} />
      </Router>,
    );
    navigate("/users/1");
    expect(html(root)).toBe("<p>1 </p>");
    navigate("/users/2?tab=3");
    expect(html(root)).toBe("<p>2 ?tab=3</p>");
  });

  test("nested routes: the layout stays while its child changes", () => {
    let layouts = 0;
    const Users = (props: { children?: any }) => {
      layouts++;
      return <section>{props.children}</section>;
    };
    const List = () => <p>list</p>;
    const User = () => {
      const p = params();
      return <p>user {() => p.value.id}</p>;
    };
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/users" component={Users}>
          <Route path="/" component={List} />
          <Route path="[id]" component={User} />
        </Route>
      </Router>,
    );
    navigate("/users");
    expect(html(root)).toBe("<section><p>list</p></section>");
    navigate("/users/7");
    expect(html(root)).toBe("<section><p>user 7</p></section>");
    navigate("/users/8");
    expect(html(root)).toBe("<section><p>user 8</p></section>");
    expect(layouts).toBe(1);
    navigate("/");
    expect(html(root)).toBe("<p>home</p>");
  });

  test("a route without a component groups its children under its path", () => {
    const Settings = () => <p>settings</p>;
    const root = mount(
      <Router>
        <Route path="/admin">
          <Route path="/settings" component={Settings} />
        </Route>
      </Router>,
    );
    navigate("/admin/settings");
    expect(html(root)).toBe("<p>settings</p>");
    // a group (or a layout) matches only through a child
    navigate("/admin");
    expect(html(root)).toBe("");
  });

  test("back and forward (popstate) follow the history", () => {
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );
    navigate("/about");
    history.back();
    expect(html(root)).toBe("<p>home</p>");
    history.forward();
    expect(html(root)).toBe("<p>about</p>");
  });

  test("an entry that the browser has lost, whose `currentEntry` is null: its page shows, scrolled as it was, and the links work (#709)", () => {
    const root = mount(
      <Router>
        <Route path="/" component={() => <a href="/about">home</a>} />
        <Route path="/about" component={() => <a href="/list">about</a>} />
        <Route path="/list" component={() => <a href="/">list</a>} />
      </Router>,
    );
    const scroll = (y: number) => (window.scrollTo(0, y), fire(window, "scroll", { bubbles: false }));
    const now = () => [window.location.pathname, root.textContent, window.scrollY];
    const link = () => fire(root.querySelector("a"), "click", { button: 0 });
    const lose = () => lost.add(window.navigation.currentEntry.key);
    try {
      scroll(300);
      link();
      scroll(500);
      lose();
      link();
      scroll(700);
      lose();
      expect(window.navigation.currentEntry).toBe(null);
      history.back();
      expect(now()).toEqual(["/about", "about", 500]);
      history.back();
      expect(now()).toEqual(["/", "home", 300]);
      history.forward();
      expect(now()).toEqual(["/about", "about", 500]);
      history.forward();
      expect(now()).toEqual(["/list", "list", 700]);
      // scrolled there, and left by a link: kept too
      scroll(800);
      link();
      expect(now()).toEqual(["/", "home", 0]);
      history.back();
      expect(now()).toEqual(["/list", "list", 800]);
    } finally {
      lost.clear();
    }
  });

  test("back and forward put each entry's scroll back once its page is drawn, not over the page still showing (#133)", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/page" component={Page} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const scroll = (y: number) => (window.scrollTo(0, y), fire(window, "scroll", { bubbles: false }));
    scroll(300);
    navigate("/page");
    // the page loading (the one it leaves on screen): scrolled in it
    scroll(900);
    navigate("/about");
    expect(history.scrollRestoration).toBe("manual");
    expect(window.scrollY).toBe(0);
    history.back();
    // /page has not loaded: the scroll waits for it, the page showing left where it is
    expect(html(root)).toBe("<p>about</p>");
    expect(window.scrollY).toBe(0);
    resolve({ default: () => <p>page</p> });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<p>page</p>");
    expect(window.scrollY).toBe(900);
    // drawn at once: at once
    history.back();
    expect([html(root), window.scrollY]).toEqual(["<p>home</p>", 300]);
    history.forward();
    expect([html(root), window.scrollY]).toEqual(["<p>page</p>", 900]);
    // a navigation meanwhile: its own scroll (the top), not back's
    history.forward();
    navigate("/");
    expect(window.scrollY).toBe(0);
    // an entry never scrolled (no scroll event): back to its top
    navigate("/about");
    scroll(700);
    history.back();
    expect([html(root), window.scrollY]).toEqual(["<p>home</p>", 0]);
    // an anchor the browser went to (a new entry, its popstate in Firefox): left where the browser scrolled
    window.scrollTo(0, 450);
    history.pushState(null, "", "/#x");
    fire(window, "popstate", { bubbles: false });
    expect(window.scrollY).toBe(450);
    // leaving the page: the browser's own again (a reload restores it)
    fire(window, "pagehide", { bubbles: false });
    expect(history.scrollRestoration).toBe("auto");
    // back from the back/forward cache (kept, not loaded): fk's again, not the browser's too (#231)
    fire(window, "pageshow", { bubbles: false, persisted: false });
    expect(history.scrollRestoration).toBe("auto");
    fire(window, "pageshow", { bubbles: false, persisted: true });
    expect(history.scrollRestoration).toBe("manual");
  });

  test("back to an entry never scrolled, left for a #hash of its page: its top, not the section the browser scrolled to (#753)", async () => {
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const scroll = (y: number) => (window.scrollTo(0, y), fire(window, "scroll", { bubbles: false }));
    scroll(300);
    navigate("/about");
    // (a link to it, or the app: the browser goes there itself)
    window.location.hash = "#install";
    scroll(3000);
    history.back();
    expect([window.location.hash, html(root), window.scrollY]).toEqual(["", "<p>about</p>", 0]);
    history.forward();
    expect([window.location.hash, window.scrollY]).toEqual(["#install", 3000]);
    history.back();
    // left by back, never scrolled: forward to it is at its top too, whatever the page before was scrolled to since
    history.back();
    expect([html(root), window.scrollY]).toEqual(["<p>home</p>", 300]);
    scroll(700);
    history.forward();
    expect([html(root), window.scrollY]).toEqual(["<p>about</p>", 0]);
    history.back();
    expect(window.scrollY).toBe(700);
  });

  test("a link to the #hash the page is at, followed again once scrolled away: the browser's scroll to it is left alone; back and forward put theirs (#791)", () => {
    mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const scroll = (y: number) => (window.scrollTo(0, y), fire(window, "scroll", { bubbles: false }), (window.scrolledTo = null));
    const style = document.documentElement.style as any;
    navigate("/about");
    style.scrollBehavior = "";
    window.scrolledTo = null;
    const seen: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      window.location.hash = "#install";
      // (an app's `scroll-behavior: smooth` is for these)
      seen.push(window.scrolledTo, style.scrollBehavior || "slides");
      scroll(3000);
      scroll(200);
    }
    expect(seen).toEqual([null, "slides", null, "slides"]);
    const entries = history.length;
    window.location.hash = "#install";
    expect([window.scrolledTo, history.length]).toEqual([null, entries]);
    scroll(3000);
    history.back();
    expect([window.location.hash, window.scrollY, style.scrollBehavior]).toEqual(["", 0, "auto"]);
    history.forward();
    expect([window.location.hash, window.scrollY]).toEqual(["#install", 3000]);
    style.scrollBehavior = "";
  });

  test("back twice, the page between still loading: that entry keeps its own scroll, not that of the page on screen (#753)", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/page" component={Page} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const scroll = (y: number) => (window.scrollTo(0, y), fire(window, "scroll", { bubbles: false }));
    navigate("/page");
    scroll(900);
    navigate("/about");
    scroll(200);
    history.back();
    // (/page has not loaded: /about on screen, at 200)
    history.back();
    expect(html(root)).toBe("<p>home</p>");
    resolve({ default: () => <p>page</p> });
    await new Promise((r) => setTimeout(r, 0));
    history.forward();
    await new Promise((r) => setTimeout(r, 0));
    expect([html(root), window.scrollY]).toEqual(["<p>page</p>", 900]);
  });

  test("back puts the page where it was at once: an app's smooth scrolling is held while the browser restores it", async () => {
    mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const style = (document as any).documentElement.style;
    navigate("/");
    navigate("/about");
    history.back();
    // instant while the browser restores the scroll, the app's own after
    expect(style.scrollBehavior).toBe("auto");
    await new Promise((r) => setTimeout(r, 320));
    expect(style.scrollBehavior || "").toBe("");
    // an app's own inline scroll-behavior is left as it is
    style.scrollBehavior = "smooth";
    history.forward();
    expect(style.scrollBehavior).toBe("smooth");
    style.scrollBehavior = "";
  });

  test("navigate: replace, state, the same URL adds no entry, relative paths, scrolling", () => {
    const root = mount(
      <Router>
        <Route path="/[...rest]" component={Home} />
      </Router>,
    );
    const n = history.length;
    navigate("/a");
    navigate("/a");
    expect(history.length).toBe(n + 1);
    navigate("/b", { replace: true, state: { from: "a" } });
    expect(history.length).toBe(n + 1);
    expect(url().value.state).toEqual({ from: "a" });
    navigate("/dir/page");
    navigate("other?x=1");
    expect(window.location.pathname).toBe("/dir/other");
    expect(url().value.search).toBe("?x=1");
    // to the top at once, as a page load does: an app's `scroll-behavior: smooth` would slide it during the transition
    expect([window.scrolledTo, window.scrollBehavior]).toEqual([[0, 0], "instant"]);
    const target = document.createElement("h2");
    target.setAttribute("id", "part 2");
    document.body.appendChild(target);
    navigate("#part%202");
    expect([window.scrolledTo, window.scrollBehavior]).toEqual([target, "instant"]);
    // a `%` that starts no escape: the id as written, no URIError (#34)
    target.setAttribute("id", "100%");
    expect(() => navigate("/d#100%")).not.toThrow();
    expect([window.location.pathname, window.scrolledTo]).toEqual(["/d", target]);
    document.body.removeChild(target);
    window.scrolledTo = null;
    navigate("/c", { scroll: false });
    expect(window.scrolledTo).toBe(null);
    navigate("https://example.com/x");
    expect(window.assigned).toBe("https://example.com/x");
    expect(html(root)).toBe("<p>home</p>");
    // a URL that is no page (from a user: a `?next=`) would run as this page's code: it goes nowhere
    const at = window.location.pathname;
    for (const to of ["javascript:alert(1)", " JavaScript:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x"]) navigate(to);
    expect([window.assigned, window.location.pathname]).toEqual(["https://example.com/x", at]);
  });

  test("<Navigate> redirects once rendered", async () => {
    const Login = () => <p>login</p>;
    const root = mount(
      <Router>
        <Route path="/private" component={() => <Navigate href="/login" />} />
        <Route path="/login" component={Login} />
      </Router>,
    );
    navigate("/private");
    const n = history.length;
    await Promise.resolve();
    expect(html(root)).toBe("<p>login</p>");
    // it replaced the entry
    expect(history.length).toBe(n);
  });

  test("a lazy first page shows the Suspense's fallback while it loads", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    navigate("/page");
    const root = mount(
      <Suspense fallback={<p>loading</p>}>
        <Router>
          <Route path="/" component={Home} />
          <Route path="/page" component={Page} />
        </Router>
      </Suspense>,
    );
    expect(html(root)).toBe("<p>loading</p>");
    resolve({ default: () => <p>page</p> });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<p>page</p>");
  });

  test("a lazy route keeps the page it leaves on screen until it has loaded", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    let busy!: { value: boolean };
    const App = (p: { children?: any }) => {
      busy = navigating();
      return p.children;
    };
    const root = mount(
      <Suspense fallback={<p>loading</p>}>
        <Router>
          <Route component={App}>
            <Route path="/" component={Home} />
            <Route path="/page" component={Page} />
            <Route path="/about" component={About} />
          </Route>
        </Router>
      </Suspense>,
    );
    expect(busy.value).toBe(false);
    navigate("/page");
    expect(html(root)).toBe("<p>home</p>");
    expect(busy.value).toBe(true);
    expect(url().value.pathname).toBe("/page");
    resolve({ default: () => <p>page</p> });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<p>page</p>");
    expect(busy.value).toBe(false);
    // loaded: no wait the next time
    navigate("/");
    navigate("/page");
    expect(html(root)).toBe("<p>page</p>");
  });

  test("a navigation to a lazy route's #hash, the page it leaves with an element of that id: the new page's is scrolled to (#766)", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Guide = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={() => <h2 id="install">home</h2>} />
        <Route path="/guide" component={Guide} />
      </Router>,
    );
    document.body.appendChild(root as never);
    const at = () => ((window.scrolledTo as any)?.textContent ?? window.scrolledTo) as unknown;
    window.scrolledTo = null;
    navigate("/guide#install");
    // (at the top meanwhile, as with a page that has none)
    expect(at()).toEqual([0, 0]);
    resolve({ default: () => <h2 id="install">guide</h2> });
    await new Promise((r) => setTimeout(r, 0));
    expect(at()).toBe("guide");
    // in the page on screen, at once
    window.scrolledTo = null;
    navigate("#install");
    expect(at()).toBe("guide");
    // loaded already: at once too
    navigate("/");
    navigate("/guide#install");
    expect(at()).toBe("guide");
    document.body.removeChild(root as never);
  });

  test("a link to a lazy route's #hash clicked twice as it loads: its target all the same, one history entry (#773)", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Guide = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const Install = () => <a href="/guide#install">install</a>;
    const root = mount(
      <Router>
        <Route path="/" component={Install} />
        <Route path="/guide" component={Guide} />
      </Router>,
    );
    document.body.appendChild(root as never);
    // (left to the browser: it scrolls to the target if the page has it, and fires popstate, as Chrome and Firefox do)
    const click = () => {
      const left = !fire(root.querySelector("a"), "click", { button: 0 }).defaultPrevented;
      if (left) fire(window, "popstate", { bubbles: false });
      return left;
    };
    const entries = history.length;
    expect([click(), click()]).toEqual([false, false]);
    expect([window.location.pathname + window.location.hash, history.length]).toEqual(["/guide#install", entries + 1]);
    resolve({ default: () => <><h2 id="install">guide</h2><Install /></> });
    await new Promise((r) => setTimeout(r, 0));
    expect((window.scrolledTo as any)?.textContent).toBe("guide");
    // the page on screen: the browser's, as before
    expect(click()).toBe(true);
    document.body.removeChild(root as never);
  });

  test("a navigation to a lazy route's #hash: its target scrolled to once the page shows, not left at the top (#72)", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/long" component={Page} />
      </Router>,
    );
    // (in the document, where getElementById finds the target)
    document.body.appendChild(root as never);
    navigate("/long#part");
    // not on the page yet: the top, for now
    expect(window.scrolledTo).toEqual([0, 0]);
    resolve({ default: () => <h2 id="part">part</h2> });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe('<h2 id="part">part</h2>');
    expect([window.scrolledTo, window.scrollBehavior]).toEqual([document.getElementById("part"), "instant"]);
    // gone elsewhere before it showed: no scroll to it later
    navigate("/");
    navigate("/long#part");
    navigate("/");
    window.scrolledTo = null;
    await new Promise((r) => setTimeout(r, 0));
    expect(window.scrolledTo).toBe(null);
    document.body.removeChild(root as never);
  });

  test("a navigation away while a lazy route loads: the lazy one never shows", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/page" component={Page} />
        <Route path="/about" component={About} />
      </Router>,
    );
    navigate("/page");
    navigate("/about");
    expect(html(root)).toBe("<p>about</p>");
    resolve({ default: () => <p>page</p> });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<p>about</p>");
  });

  test("a lazy route that fails to load shows, and throws to the ErrorBoundary", async () => {
    const Page = lazy(() => Promise.reject(new Error("offline")));
    const root = mount(
      <ErrorBoundary fallback={(e: Error) => <p>{e.message}</p>}>
        <Router>
          <Route path="/" component={Home} />
          <Route path="/page" component={Page} />
        </Router>
      </ErrorBoundary>,
    );
    navigate("/page");
    expect(html(root)).toBe("<p>home</p>");
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<p>offline</p>");
  });
});

describe("a page that failed under a layout's ErrorBoundary, left for another (#471)", () => {
  /** What rendered, in order. */
  let made: string[] = [];
  let count!: { value: number };
  const Chart = () => {
    made.push("chart");
    throw new Error("no chart");
  };
  // (no `reset` in its fallback)
  const Layout = (p: { children?: Children }) => {
    made.push("layout");
    count = signal(0);
    return (
      <main>
        <b>{() => count.value}</b>
        <ErrorBoundary fallback={<i>chart failed</i>}><Chart /></ErrorBoundary>
        <ErrorBoundary fallback={(e: Error) => <p>caught {e.message}</p>}>{p.children}</ErrorBoundary>
      </main>
    );
  };
  const page = (name: string, bad: () => unknown = () => false) => () => {
    made.push(name);
    if (bad()) throw new Error(name);
    return <h1>{name}</h1>;
  };
  const shows = (what: string, n = 0) => `<main><b>${n}</b><i>chart failed</i>${what}</main>`;
  /** What rendered since the last call. */
  const since = () => made.splice(0).join();
  const Item = () => {
    const id = params<string>().value.id!;
    return page(id, () => id.startsWith("bad"))();
  };
  const Query = () => {
    const q = search().value.q ?? "none";
    return page(q, () => q.startsWith("bad"))();
  };
  const app = (more?: any) => {
    made = [];
    return mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/in" component={Layout}>
          <Route path="/ok" component={page("ok")} />
          <Route path="/bad" component={page("bad", () => true)} />
          <Route path="/worse" component={page("worse", () => true)} />
          <Route path="/item/[id]" component={Item} />
          <Route path="/query" component={Query} />
          {more}
        </Route>
      </Router>,
    );
  };

  test("the next page shows, rendered once; the layout, its state and its other boundary stay; the next one fails too: its own error", () => {
    const root = app();
    navigate("/in/bad");
    count.value = 1;
    expect(html(root)).toBe(shows("<p>caught bad</p>", 1));
    expect(since()).toBe("layout,chart,bad");
    navigate("/in/ok");
    expect(html(root)).toBe(shows("<h1>ok</h1>", 1));
    navigate("/in/bad");
    navigate("/in/worse");
    expect(html(root)).toBe(shows("<p>caught worse</p>", 1));
    navigate("/in/ok");
    expect(html(root)).toBe(shows("<h1>ok</h1>", 1));
    expect(since()).toBe("ok,bad,worse,ok");
  });

  test("another parameter, another query; a hash, or the same URL, changes nothing", () => {
    const root = app();
    navigate("/in/item/bad");
    expect(html(root)).toBe(shows("<p>caught bad</p>"));
    navigate("/in/item/bad#top");
    navigate("/in/item/bad#top");
    expect(since()).toBe("layout,chart,bad");
    navigate("/in/item/good");
    expect(html(root)).toBe(shows("<h1>good</h1>"));
    navigate("/in/query?q=bad");
    navigate("/in/query?q=bad#top");
    expect(since()).toBe("good,bad");
    navigate("/in/query?q=bad2");
    expect(html(root)).toBe(shows("<p>caught bad2</p>"));
    navigate("/in/query?q=fine");
    expect(html(root)).toBe(shows("<h1>fine</h1>"));
    expect(since()).toBe("bad2,fine");
    // a page that shows is not made again
    navigate("/in/query?q=other");
    expect(since()).toBe("");
  });

  test("a lazy page: the fallback until its code is there; gone back before it, the page that failed is tried again", async () => {
    let arrive!: (m: { default: () => any }) => void;
    const Slow = lazy(() => new Promise<{ default: () => any }>((r) => (arrive = r)));
    const root = app(<Route path="/slow" component={Slow} />);
    navigate("/in/bad");
    navigate("/in/slow");
    expect(html(root)).toBe(shows("<p>caught bad</p>"));
    navigate("/in/bad");
    expect(since()).toBe("layout,chart,bad,bad");
    navigate("/in/slow");
    expect(html(root)).toBe(shows("<p>caught bad</p>"));
    arrive({ default: page("slow") });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe(shows("<h1>slow</h1>"));
    expect(since()).toBe("slow");
  });

  test("a page whose data depends on the query: waited for at each query, navigating() true meanwhile", async () => {
    // its data by path, as a file route's (see fk/routes)
    const asked: string[] = [];
    const has = new Set<string>();
    const arrive: (() => void)[] = [];
    const loaded = (name: string) =>
      Object.assign(() => page(name, () => search().peek().q === "bad" && name === "f")(), {
        ready: (path: string) => has.has(path),
        preload: (path: string) => (asked.push(path), new Promise<void>((r) => arrive.push(() => (has.add(path), r())))),
      });
    let busy!: { value: boolean };
    const Busy = () => ((busy = navigating()), null);
    const root = app([<Route path="/f" component={loaded("f") as any} />, <Route path="/g" component={(() => { const g = loaded("g"); return Object.assign(() => (made.push(`at ${search().peek().q}`), g()), g); })() as any} />]);
    render(() => <Busy />, container());
    const come = async () => {
      arrive.splice(0).forEach((r) => r());
      await new Promise((r) => setTimeout(r, 0));
    };
    navigate("/in/f?q=bad");
    expect(busy.value).toBe(true);
    await come();
    expect(html(root)).toBe(shows("<p>caught f</p>"));
    expect(busy.value).toBe(false);
    asked.length = 0;
    // to a query and back to the first one's before it came: each asked for, the last one shown once it is there
    navigate("/in/g?q=2");
    navigate("/in/g?q=2#top");
    navigate("/in/g?q=bad");
    expect(asked).toEqual(["/in/g?q=2", "/in/g?q=bad"]);
    arrive.shift()!();
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe(shows("<p>caught f</p>"));
    await come();
    expect(html(root)).toBe(shows("<h1>g</h1>"));
    expect(busy.value).toBe(false);
    navigate("/in/f?q=bad");
    await come();
    navigate("/in/f?q=ok");
    expect(html(root)).toBe(shows("<p>caught f</p>"));
    expect(busy.value).toBe(true);
    await come();
    expect(html(root)).toBe(shows("<h1>f</h1>"));
    expect(busy.value).toBe(false);
  });

  test("the fallback of the boundary that took it fails too: the one around it, reset as well; out of the layout, nothing in it rendered", () => {
    made = [];
    const Nested = (p: { children?: Children }) => (
      <ErrorBoundary fallback={(e: Error) => <p>outer {e.message}</p>}>
        <ErrorBoundary fallback={(e: Error) => { throw new Error(`again ${e.message}`); }}>{p.children}</ErrorBoundary>
      </ErrorBoundary>
    );
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/in" component={Nested}>
          <Route path="/ok" component={page("ok")} />
          <Route path="/bad" component={page("bad", () => true)} />
        </Route>
      </Router>,
    );
    navigate("/in/bad");
    expect(html(root)).toBe("<p>outer again bad</p>");
    navigate("/in/ok");
    expect(html(root)).toBe("<h1>ok</h1>");
    navigate("/in/bad");
    navigate("/");
    expect(html(root)).toBe("<p>home</p>");
    expect(since()).toBe("bad,ok,bad");
  });
});

describe("read before the Router", () => {
  test("params() in a header above the Router: the route's once it is there, then on each navigation (#228)", () => {
    const Header = () => {
      const p = params();
      return <header>{() => p.value.id ?? "none"}</header>;
    };
    const root = mount(
      <div>
        <Header />
        <Router>
          <Route path="/" component={() => <p>home</p>} />
          <Route path="/u/[id]" component={() => <p>user</p>} />
        </Router>
      </div>,
    );
    expect(html(root)).toBe("<div><header>none</header><p>home</p></div>");
    navigate("/u/42");
    expect(html(root)).toBe("<div><header>42</header><p>user</p></div>");
  });
});

describe("search", () => {
  test("search() follows the query string; setSearch() changes some keys and keeps the others", () => {
    let q!: { value: Partial<Record<"tab" | "q", string>> };
    const Page = () => {
      q = search<"tab" | "q">();
      return <p>{() => q.value.tab ?? "-"}</p>;
    };
    navigate("/?tab=1&q=x&q=y");
    const root = mount(
      <Router>
        <Route path="/" component={Page} />
      </Router>,
    );
    expect(q.value).toEqual({ tab: "1", q: "x" });
    expect(html(root)).toBe("<p>1</p>");
    const before = q.value;
    navigate("/?q=x&tab=1#top");
    // the same values: the same object, no update
    expect(q.value).toBe(before);
    const n = history.length;
    setSearch({ tab: 2, q: null });
    expect(window.location.search).toBe("?tab=2");
    expect(history.length).toBe(n + 1);
    expect(html(root)).toBe("<p>2</p>");
    setSearch({ tab: false }, { replace: true });
    expect(window.location.search).toBe("");
    expect(history.length).toBe(n + 1);
    expect(html(root)).toBe("<p>-</p>");
  });
});

describe("preload", () => {
  test("the pointer over a link (or the focus on it) to a lazy route starts its load", async () => {
    let loads = 0;
    const Page = lazy(() => {
      loads++;
      return Promise.resolve({ default: () => <p>page</p> });
    });
    const root = mount(
      <div>
        <a id="page" href="/page">
          <b>page</b>
        </a>
        <a id="about" href="/about">about</a>
        <Router>
          <Route path="/" component={Home} />
          <Route path="/about" component={About} />
          <Route path="/page" component={Page} />
        </Router>
      </div>,
    );
    const link = (id: string) => [...root.firstChild!.childNodes].find((n: any) => n.getAttribute?.("id") === id);
    fire(link("about"), "pointerover");
    expect(loads).toBe(0);
    fire(link("page")!.firstChild, "pointerover");
    expect(loads).toBe(1);
    fire(link("page"), "focusin");
    expect(loads).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    // loaded before the click: it shows at once
    fire(link("page"), "click", { button: 0 });
    expect(html(root).endsWith("<p>page</p></div>")).toBe(true);
  });
});

describe("links", () => {
  const app = () =>
    mount(
      <div>
        <a id="plain" href="/about">
          <b>about</b>
        </a>
        <a id="new-tab" href="/about" target="_blank">x</a>
        <a id="download" href="/about" download>x</a>
        <a id="external" href="/about" rel="noopener external">x</a>
        <a id="other" href="https://example.com/about">x</a>
        <a id="hash" href="#top">x</a>
        <a id="nohref">x</a>
        <Router>
          <Route path="/" component={Home} />
          <Route path="/about" component={About} />
        </Router>
      </div>,
    );
  const link = (root: Element, id: string) => [...root.firstChild!.childNodes].find((n: any) => n.getAttribute?.("id") === id);

  test("a click on a plain link navigates without a page load, from any element inside it", () => {
    const root = app();
    const e = fire(link(root, "plain")!.firstChild, "click", { button: 0 });
    expect(e.defaultPrevented).toBe(true);
    expect(html(root)).toContain("<p>about</p>");
  });

  test("a link in an open shadow root is taken too: the event's path, not its target at the window (the host) (#229)", () => {
    const root = app();
    const host = document.createElement("div");
    root.firstChild!.appendChild(host as any);
    const a = document.createElement("a");
    a.setAttribute("href", "/about");
    host.attachShadow({ mode: "open" }).appendChild(a);
    // (a click is composed: it leaves the shadow root, as the browser sends it)
    expect(fire(a, "click", { button: 0, composed: true }).defaultPrevented).toBe(true);
    expect(html(root)).toContain("<p>about</p>");
  });

  test("an SVG <a>, whose nodeName is lowercase in a browser, is taken (#230)", () => {
    const root = app();
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const a = document.createElementNS("http://www.w3.org/2000/svg", "a");
    // as the browser gives it (the shim writes it in uppercase)
    Object.defineProperty(a, "nodeName", { value: "a" });
    a.setAttribute("href", "/about");
    svg.appendChild(a);
    root.firstChild!.appendChild(svg as any);
    expect(fire(a, "click", { button: 0 }).defaultPrevented).toBe(true);
    expect(html(root)).toContain("<p>about</p>");
  });

  test("not with a modifier key, another button, a target, download, rel=external, another origin, a hash only", () => {
    const root = app();
    const clicks: [string, Record<string, unknown>][] = [
      ["plain", { button: 0, ctrlKey: true }],
      ["plain", { button: 0, metaKey: true }],
      ["plain", { button: 0, shiftKey: true }],
      ["plain", { button: 1 }],
      ["new-tab", { button: 0 }],
      ["download", { button: 0 }],
      ["external", { button: 0 }],
      ["other", { button: 0 }],
      ["hash", { button: 0 }],
      ["nohref", { button: 0 }],
    ];
    for (const [id, init] of clicks) expect(fire(link(root, id), "click", init).defaultPrevented).toBe(false);
    expect(html(root)).toContain("<p>home</p>");
  });

  test("not to another document of the site (another locale's page, fk/i18n), with or without hreflang", () => {
    otherDocuments((p) => p === "/pt" || p.startsWith("/pt/"));
    try {
      const root = mount(
        <div>
          <a id="pt" href="/pt/about">x</a>
          <a id="en" href="/about">x</a>
          <Router>
            <Route path="/" component={Home} />
            <Route path="/about" component={About} />
          </Router>
        </div>,
      );
      expect(fire(link(root, "pt"), "click", { button: 0 }).defaultPrevented).toBe(false);
      expect(fire(link(root, "en"), "click", { button: 0 }).defaultPrevented).toBe(true);
    } finally {
      otherDocuments(() => false);
    }
  });

  test("not when a handler already prevented it", () => {
    const root = mount(
      <div>
        <a href="/about" onClick={(e: Event) => e.preventDefault()}>
          x
        </a>
        <Router>
          <Route path="/" component={Home} />
          <Route path="/about" component={About} />
        </Router>
      </div>,
    );
    fire(root.firstChild!.firstChild, "click", { button: 0 });
    expect(html(root)).toContain("<p>home</p>");
  });

  test("a link to the current page gets aria-current, on each navigation; a section is a match()", () => {
    const users = match("/users", false);
    const root = mount(
      <nav>
        <a href="/">home</a>
        <a href="/users" class={{ nav: true, on: users.value }} title="Users">
          users
        </a>
        <a href="/users?tab=2">tab</a>
        <a href="https://example.com/">away</a>
        <Router>
          <Route path="/[...rest]" component={() => null} />
        </Router>
      </nav>,
    );
    const links = [...root.firstChild!.childNodes].filter((n) => n.nodeName === "A") as unknown as Element[];
    const current = () => links.map((a) => a.getAttribute("aria-current") === "page");
    navigate("/");
    expect(current()).toEqual([true, false, false, false]);
    navigate("/users/3");
    expect(current()).toEqual([false, false, false, false]);
    // (a live class object: compiled JSX, as every app is)
    if (process.env.FK_COMPILE !== "0") expect(links[1]!.getAttribute("class")).toBe("nav on");
    navigate("/users");
    expect(current()).toEqual([false, true, true, false]);
  });

  test("a link whose href changes on the same page is marked again", async () => {
    const to = signal("/a");
    const root = mount(
      <div>
        <a href={() => to.value}>x</a>
        <Router>
          <Route path="/[...rest]" component={() => null} />
        </Router>
      </div>,
    );
    navigate("/b");
    const a = root.firstChild!.firstChild as unknown as Element;
    expect(a.getAttribute("aria-current")).toBe(null);
    to.value = "/b";
    await Promise.resolve();
    expect(a.getAttribute("aria-current")).toBe("page");
  });

  test("links made later on the current page: a branch's, a list's (#5)", () => {
    const shown = signal(false);
    const root = mount(
      <div>
        <Router>
          <Route path="/[...rest]" component={() => null} />
        </Router>
        {() => shown.value && <a href="/menu">late</a>}
        {() => shown.value && <nav><For each={["/menu", "/other"]}>{(h: string) => <a href={h}>{h}</a>}</For></nav>}
      </div>,
    );
    navigate("/menu");
    shown.value = true;
    expect(html(root)).toBe('<div><a href="/menu" aria-current="page">late</a><nav><a href="/menu" aria-current="page">/menu</a><a href="/other">/other</a></nav></div>');
  });

  test("a link made after the navigation, and one whose page it leaves", () => {
    const more = signal(false);
    const root = mount(
      <div>
        {() => (more.value ? <a href="/later">later</a> : null)}
        <Router>
          <Route path="/[...rest]" component={() => null} />
        </Router>
      </div>,
    );
    navigate("/later");
    more.value = true;
    expect(html(root)).toBe('<div><a href="/later" aria-current="page">later</a></div>');
    navigate("/other");
    expect(html(root)).toBe('<div><a href="/later">later</a></div>');
  });

  test("match", () => {
    mount(
      <Router>
        <Route path="/[...rest]" component={() => null} />
      </Router>,
    );
    const exact = match("/users/[id]");
    const below = match("/users", false);
    navigate("/users/5");
    expect(exact.value).toEqual({ id: "5" });
    expect(below.value).toEqual({});
    navigate("/users/5/edit");
    expect(exact.value).toBe(null);
    navigate("/team");
    expect(below.value).toBe(null);
  });
});

describe("route keys: href and params", () => {
  test("href fills a key's parameters, encoded; a rest keeps its slashes", () => {
    expect(href("/posts/[slug]", { params: { slug: "a b" } })).toBe("/posts/a%20b");
    expect(href("/docs/[...rest]", { params: { rest: "guide/a b" } })).toBe("/docs/guide/a%20b");
    expect(href("/about")).toBe("/about");
    // the path's only: a query's and a hash's brackets are their own (#226)
    expect(href("/posts/[slug]?filter[tag]=js#a[b]" as "/posts/[slug]", { params: { slug: "a" } })).toBe("/posts/a?filter[tag]=js#a[b]");
  });

  test("a link to a key goes through href(); navigate takes a key and its params", () => {
    const User = () => <p>user {() => params().value.id}</p>;
    const root = mount(
      <Router>
        <Route path="/" component={() => <a href={href("/users/[id]", { params: { id: "7" } })}>seven</a>} />
        <Route path="/users/[id]" component={User} />
      </Router>,
    );
    expect(html(root)).toBe('<a href="/users/7">seven</a>');
    navigate("/users/[id]", { params: { id: "a b" } });
    expect(window.location.pathname).toBe("/users/a%20b");
    expect(html(root)).toBe("<p>user a b</p>");
  });

  test("<Navigate href params> goes to the key filled, replacing the entry", async () => {
    const before = history.length;
    mount(
      <Router>
        <Route path="/" component={() => <Navigate href="/users/[id]" params={{ id: "3" }} />} />
        <Route path="/users/[id]" component={() => <p>user</p>} />
      </Router>,
    );
    await Promise.resolve();
    expect(window.location.pathname).toBe("/users/3");
    expect(history.length).toBe(before);
  });
});

describe("base", () => {
  afterEach(() => {
    // the next Router resets it; until then, links outside /app are ignored
    unmount?.();
    unmount = null;
    mount(<Router>{[]}</Router>);
  });

  test("routes match without the base; navigate() and href() add it, once; links outside it load the page", () => {
    navigate("/app/about");
    const Page = (p: { children?: Children }) => (
      <>
        <a href={href("/")}>home</a>
        {p.children}
      </>
    );
    const root = mount(
      <div>
        <a href="/elsewhere">x</a>
        <Router base="/app/">
          <Route path="/" component={() => <Page><p>home</p></Page>} />
          <Route path="/about" component={() => <Page><p>about</p></Page>} />
        </Router>
      </div>,
    );
    expect(html(root)).toBe('<div><a href="/elsewhere">x</a><a href="/app">home</a><p>about</p></div>');
    expect(url().value.pathname).toBe("/about");
    navigate("/");
    expect(window.location.pathname).toBe("/app");
    expect(html(root)).toContain("<p>home</p>");
    expect(fire(root.firstChild!.firstChild, "click", { button: 0 }).defaultPrevented).toBe(false);
    navigate(href("/about"));
    expect(window.location.pathname).toBe("/app/about");
    fire(root.firstChild!.childNodes[1], "click", { button: 0 });
    expect(window.location.pathname).toBe("/app");
  });

  test("a protocol-relative URL (//host) is another site's: no base added (#225)", () => {
    const root = mount(
      <Router base="/app">
        <Route path="/" component={() => <a href={href("//cdn.example.com/lib.js")}>cdn</a>} />
      </Router>,
    );
    expect(html(root)).toBe('<a href="//cdn.example.com/lib.js">cdn</a>');
  });

  test("a rest that starts with / is this site's: the base added (#415)", () => {
    const Link = () => <a href={(href as (key: string, o: object) => string)("/[...rest]", { params: { rest: "/evil.com" } })}>x</a>;
    const root = mount(
      <Router base="/app">
        <Route path="/" component={Link} />
      </Router>,
    );
    expect(html(root)).toBe('<a href="/app/evil.com">x</a>');
  });
});

describe("on the server: <Router url>", () => {
  test("renders that URL with its own state, and leaves the page's location alone", () => {
    navigate("/about");
    const n = history.length;
    const User = () => {
      const p = params();
      const loc = url();
      return (
        <p>
          {() => p.value.id} {() => loc.value.search}
        </p>
      );
    };
    const root = mount(
      <Router url="https://example.com/shop/users/7?x=1#ignored" base="/shop">
        <Route path="/users/[id]" component={User} />
      </Router>,
    );
    expect(html(root)).toBe("<p>7 ?x=1</p>");
    expect(window.location.pathname).toBe("/about");
    expect(history.length).toBe(n);
  });

  test("a link whose href no URL can be (from data): rendered, not current, never the render's error; a click on it is the browser's (#224)", () => {
    const root = mount(
      <Router url="https://example.com/">
        <Route path="/" component={() => <a href="http://exa mple.com/">bad</a>} />
      </Router>,
    );
    expect(html(root)).toBe('<a href="http://exa mple.com/">bad</a>');
    const page = mount(
      <Router>
        <Route path="/" component={() => <a href="http://exa mple.com/">bad</a>} />
      </Router>,
    );
    expect(fire(page.firstChild, "click", { button: 0 }).defaultPrevented).toBe(false);
  });

  test("two requests at once: each Router follows its own URL", () => {
    const Page = () => {
      const p = params();
      return (
        <p>
          <a href={href(`/p/${p.value.id}`)}>{() => p.value.id}</a>
        </p>
      );
    };
    const app = (url: string) => (
      <Router url={url} base="/b">
        <Route path="/p/[id]" component={Page} />
      </Router>
    );
    const a = container();
    const b = container();
    const ua = render(app("/b/p/1"), a);
    const ub = render(app("/b/p/2"), b);
    expect(html(a)).toBe('<p><a href="/b/p/1" aria-current="page">1</a></p>');
    expect(html(b)).toBe('<p><a href="/b/p/2" aria-current="page">2</a></p>');
    ua();
    ub();
  });

  test("<Navigate> hands the redirect to onRedirect (with the base), and does not navigate", async () => {
    const redirects: string[] = [];
    const root = mount(
      <Router url="/app/private" base="/app" onRedirect={(href) => redirects.push(href)}>
        <Route path="/private" component={() => <Navigate href="/login" />} />
      </Router>,
    );
    await Promise.resolve();
    expect(redirects).toEqual(["/app/login"]);
    expect(window.location.pathname).toBe("/");
    expect(html(root)).toBe("");
  });
});

describe("a server function's call, in the browser", () => {
  test("a POST of its arguments as JSON; { data }, undefined for a 204; an error() { error, status }; another failure rejected; a redirect a navigation in the app", async () => {
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );
    const real = globalThis.fetch;
    const sent: [string, RequestInit][] = [];
    let answer = () => Response.json({ likes: 1 });
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.push([url, init]);
      return answer();
    }) as typeof fetch;
    try {
      const fn = remote("/__fk/fn/lib%2Fposts.ts%23like");
      expect(fn.url).toBe("/__fk/fn/lib%2Fposts.ts%23like");
      expect(await fn("signals", 2)).toEqual({ data: { likes: 1 } });
      expect(sent[0]![0]).toBe("/__fk/fn/lib%2Fposts.ts%23like");
      // fk's call (not a form the browser posts), from this page (its folder's parameters)
      expect(sent[0]![1]).toMatchObject({ method: "POST", headers: { "content-type": "application/json", "x-fk-call": "1", "x-fk-page": "/" }, body: '["signals",2]' });
      // a FormData: the form's body, its content type the browser's
      const data = new FormData();
      data.set("email", "ada@site.test");
      await fn(data);
      expect(sent[1]![1].body).toBe(data);
      expect(sent[1]![1].headers).toEqual({ "x-fk-call": "1", "x-fk-page": "/" });
      answer = () => new Response(null, { status: 204 });
      expect(await fn()).toEqual({ data: undefined });
      // an error() the function gave (fk's server marks it): resolved, typed by the caller
      answer = () => Response.json({ code: "LONG" }, { status: 422, headers: { "x-fk-error": "1" } });
      expect(await fn()).toEqual({ error: { code: "LONG" }, status: 422 });
      // anything else (a bug's 500, a 404, a proxy's page): rejected with the Response
      for (const status of [500, 404, 422]) {
        answer = () => new Response("no", { status });
        const r = await fn().catch((e: unknown) => e);
        expect(r).toBeInstanceOf(Response);
        expect((r as Response).status).toBe(status);
      }
      // a redirect: the router goes there (no page load), the call never settles
      answer = () => new Response(null, { status: 204, headers: { "x-fk-redirect": "/about" } });
      let settled = false;
      const assigned = window.assigned;
      fn().then(() => (settled = true));
      await Bun.sleep(5);
      expect([window.location.pathname, html(root), settled, window.assigned]).toEqual(["/about", "<p>about</p>", false, assigned]);
      // the link it clicked is not left in the page
      expect(document.body.childNodes.some((n: any) => n.localName === "a")).toBe(false);
      // a redirect that is no page (a `javascript:` URL from a user's `?next=`): never clicked
      let clicked = 0;
      const made = document.createElement.bind(document);
      (document as any).createElement = (tag: string) => {
        const el = made(tag);
        if (tag === "a") clicked++;
        return el;
      };
      try {
        for (const to of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,<script>alert(1)</script>"]) {
          answer = () => new Response(null, { status: 204, headers: { "x-fk-redirect": to } });
          fn();
          await Bun.sleep(2);
        }
      } finally {
        (document as any).createElement = made;
      }
      expect([clicked, window.location.pathname, window.assigned]).toEqual([0, "/about", assigned]);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("a File or Blob in its arguments: multipart, the JSON with its place ({ \"fk:file\": n }), each file by its number", async () => {
    const real = globalThis.fetch;
    const sent: RequestInit[] = [];
    globalThis.fetch = (async (_: string, init: RequestInit) => (sent.push(init), Response.json(1))) as typeof fetch;
    try {
      const fn = remote("/__fk/fn/lib%2Fp.ts%23save");
      const avatar = new File(["png"], "a.png", { type: "image/png" });
      const doc = new Blob(["pdf"]);
      await fn({ name: "Ada", avatar, docs: [doc, { at: new Date(0) }] }, "x");
      const body = sent[0]!.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      expect(sent[0]!.headers).toEqual({ "x-fk-call": "1", "x-fk-page": window.location.pathname, "x-fk-files": "1" });
      expect(JSON.parse(body.get("args") as string)).toEqual([{ name: "Ada", avatar: { "fk:file": 0 }, docs: [{ "fk:file": 1 }, { at: "1970-01-01T00:00:00.000Z" }] }, "x"]);
      expect([...body.keys()]).toEqual(["args", "0", "1"]);
      expect([await (body.get("0") as File).text(), await (body.get("1") as Blob).text()]).toEqual(["png", "pdf"]);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("view transitions", () => {
  // (the browser's document.startViewTransition, its callback run when the test says)
  const pending: (() => void)[] = [];
  const types: Set<string>[] = [];
  const tick = () => new Promise((r) => setTimeout(r));
  beforeEach(() => {
    pending.length = 0;
    types.length = 0;
    (document as any).startViewTransition = (update: () => void) => {
      pending.push(update);
      const t = { types: new Set<string>() };
      types.push(t.types);
      return t;
    };
    viewTransitions();
  });
  afterEach(() => {
    viewTransitions(false);
    delete (document as any).startViewTransition;
  });
  const app = () =>
    mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/about" component={About} />
      </Router>,
    );

  test("the new page shows in the transition's callback, the old one captured first; the page scrolls with it", async () => {
    const root = app();
    expect(html(root)).toBe("<p>home</p>");
    window.scrolledTo = null;
    navigate("/about");
    // the location is the new one at once, the page on screen the old one until the callback
    expect(url().value.pathname).toBe("/about");
    expect(html(root)).toBe("<p>home</p>");
    expect(window.scrolledTo).toBe(null);
    await tick();
    expect(pending.length).toBe(1);
    pending[0]!();
    expect(html(root)).toBe("<p>about</p>");
    expect(window.scrolledTo).toEqual([0, 0]);
  });

  test("the first page, a query change and the same page again show at once, with no transition", async () => {
    const root = app();
    expect(html(root)).toBe("<p>home</p>");
    setSearch({ q: "1" });
    await tick();
    expect(pending.length).toBe(0);
    // a navigation overtaken by one back to the page on screen: that one at once, the first one dropped
    window.scrolledTo = null;
    navigate("/about");
    navigate("/");
    expect(html(root)).toBe("<p>home</p>");
    expect(window.scrolledTo).toEqual([0, 0]);
    await tick();
    expect(pending.length).toBe(0);
  });

  test("a lazy route loads first, then shows in the transition", async () => {
    let resolve!: (m: { default: () => any }) => void;
    const Page = lazy(() => new Promise<{ default: () => any }>((r) => (resolve = r)));
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/lazy" component={Page} />
      </Router>,
    );
    navigate("/lazy");
    await tick();
    expect(pending.length).toBe(0);
    resolve({ default: () => <p>lazy</p> });
    await tick();
    expect(html(root)).toBe("<p>home</p>");
    expect(pending.length).toBe(1);
    pending[0]!();
    expect(html(root)).toBe("<p>lazy</p>");
  });

  test("with layoutTypes, a change of layout has the type `layout`; pages in the same one, or a group without a component, do not", async () => {
    viewTransitions(true, layoutTypes);
    const Docs = (p: { children?: any }) => <section>{p.children}</section>;
    const Guide = () => <p>guide</p>;
    const Blog = () => <p>blog</p>;
    const root = mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/docs" component={Docs}>
          <Route path="/" component={Guide} />
          <Route path="[slug]" component={Guide} />
        </Route>
        <Route path="/blog">
          <Route path="/" component={Blog} />
        </Route>
      </Router>,
    );
    const go = async (to: string) => {
      navigate(to);
      await tick();
      pending.shift()!();
      return [...types.shift()!];
    };
    expect(await go("/docs/a")).toEqual(["layout"]);
    expect(html(root)).toBe("<section><p>guide</p></section>");
    expect(await go("/docs")).toEqual([]);
    expect(await go("/")).toEqual(["layout"]);
    expect(await go("/blog")).toEqual([]);
  });

  test("without layoutTypes, no transition has a type", async () => {
    const Docs = (p: { children?: any }) => <section>{p.children}</section>;
    mount(
      <Router>
        <Route path="/" component={Home} />
        <Route path="/docs" component={Docs}>
          <Route path="/" component={About} />
        </Route>
      </Router>,
    );
    navigate("/docs");
    await tick();
    pending.shift()!();
    expect([...types.shift()!]).toEqual([]);
  });

  test("a page that failed under a layout's ErrorBoundary: its fallback stays until the callback (#471)", async () => {
    const Bad = () => {
      throw new Error("bad");
    };
    const root = mount(
      <Router>
        <Route path="/" component={(p: { children?: Children }) => <ErrorBoundary fallback={(e: Error) => <p>caught {e.message}</p>}>{p.children}</ErrorBoundary>}>
          <Route path="/" component={Bad} />
          <Route path="/about" component={About} />
        </Route>
      </Router>,
    );
    navigate("/about");
    await tick();
    expect(html(root)).toBe("<p>caught bad</p>");
    pending.shift()!();
    expect(html(root)).toBe("<p>about</p>");
  });

  test("without document.startViewTransition, the page shows without one", async () => {
    delete (document as any).startViewTransition;
    const root = app();
    navigate("/about");
    await tick();
    expect(html(root)).toBe("<p>about</p>");
  });
});

// (leave is the compiler's)
describe.skipIf(!compiled)("a page's elements written with leave (#637)", () => {
  const out: string[] = [];
  let end: () => void = () => {};
  const leave = (el: Element) => (out.push(el.textContent!), new Promise<void>((r) => (end = r)));
  beforeEach(() => void (out.length = 0));
  const tick = () => new Promise((r) => setTimeout(r));
  const [saved, open] = [signal(true), signal(true)];
  beforeEach(() => void (saved.value = open.value = true));
  const Root = () => <main leave={leave}>A</main>;
  const Fragment = () => (
    <>
      <h1>B</h1>
      {saved.value && <p leave={leave}>Saved</p>}
    </>
  );
  const Layout = ({ children }: { children?: Children }) => (
    <>
      <nav leave={leave}>nav</nav>
      <ErrorBoundary fallback={<p>failed</p>}>{open.value ? children : <b leave={leave}>hidden</b>}</ErrorBoundary>
    </>
  );
  const app = () => (
    <Router>
      <Route path="/" component={Home} />
      <Route path="/a" component={Root} />
      <Route path="/b" component={Fragment} />
      <Route path="/in" component={Layout}>
        <Route path="/a" component={Root} />
        <Route path="/b" component={Fragment} />
        <Route path="/c" component={About} />
        <Route path="/g">
          <Route path="/a" component={Root} />
          <Route path="/b" component={Fragment} />
        </Route>
      </Route>
      <Route path="/plain" component={({ children }: { children?: Children }) => <main>{children}</main>}>
        <Route path="/a" component={Root} />
        <Route path="/b" component={Fragment} />
      </Route>
      <Route path="/x">
        <Route path="/a" component={Root} />
        <Route path="/b" component={Fragment} />
      </Route>
      <Route path="/y">
        <Route path="/a" component={Root} />
      </Route>
    </Router>
  );

  test("another page, or none, in its place: they go with it at once", async () => {
    const root = mount(app);
    for (const [from, page, to, next] of [
      ["/a", "<main>A</main>", "/", "<p>home</p>"],
      ["/b", "<h1>B</h1><p>Saved</p>", "/a", "<main>A</main>"],
      ["/a", "<main>A</main>", "/nowhere", ""],
      ["/in/a", "<nav>nav</nav><main>A</main>", "/in/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>"],
      ["/in/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>", "/in/c", "<nav>nav</nav><p>about</p>"],
      ["/in/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>", "/", "<p>home</p>"],
      ["/plain/a", "<main><main>A</main></main>", "/plain/b", "<main><h1>B</h1><p>Saved</p></main>"],
      ["/plain/b", "<main><h1>B</h1><p>Saved</p></main>", "/plain/nowhere", ""],
      // (a route with no component groups its pages)
      ["/x/a", "<main>A</main>", "/x/b", "<h1>B</h1><p>Saved</p>"],
      ["/x/b", "<h1>B</h1><p>Saved</p>", "/y/a", "<main>A</main>"],
      ["/in/g/a", "<nav>nav</nav><main>A</main>", "/in/g/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>"],
      ["/in/g/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>", "/in/a", "<nav>nav</nav><main>A</main>"],
      ["/in/a", "<nav>nav</nav><main>A</main>", "/in/g/b", "<nav>nav</nav><h1>B</h1><p>Saved</p>"],
    ] as const) {
      navigate(from);
      expect([from, html(root)]).toEqual([from, page]);
      navigate(to);
      expect([from, to, html(root)]).toEqual([from, to, next]);
      await tick();
      expect([from, to, html(root), out]).toEqual([from, to, next, []]);
    }
  });

  test("the first page, the server's: the same", async () => {
    navigate("/a", { replace: true });
    const root = container();
    root.innerHTML = "<!--[--><main>A</main><!---->";
    const main = root.querySelector("main");
    unmount = hydrate(app, root);
    expect(root.querySelector("main")).toBe(main);
    navigate("/");
    expect([root.querySelector("main"), root.textContent, out]).toEqual([null, "home", []]);
  });

  test("a branch in a page, or one that hides it, is waited for as ever", async () => {
    const root = mount(app);
    navigate("/b");
    saved.value = false;
    await tick();
    expect([html(root), out]).toEqual(['<h1>B</h1><p data-leaving>Saved</p>', ["Saved"]]);
    end();
    await tick();
    expect(html(root)).toBe("<h1>B</h1>");
    // a layout's branch in the place of its page (<Login />), and the page again; the same under a route with no component
    for (const path of ["/in/a", "/in/g/a"]) {
      navigate(path);
      out.length = 0;
      open.value = false;
      await tick();
      expect([path, html(root), out]).toEqual([path, "<nav>nav</nav><main data-leaving>A</main><b>hidden</b>", ["A"]]);
      end();
      await tick();
      expect([path, html(root)]).toEqual([path, "<nav>nav</nav><b>hidden</b>"]);
      open.value = true;
      await tick();
      expect([path, html(root), out]).toEqual([path, "<nav>nav</nav><b data-leaving>hidden</b><main>A</main>", ["A", "hidden"]]);
      end();
      await tick();
      expect([path, html(root)]).toEqual([path, "<nav>nav</nav><main>A</main>"]);
    }
    navigate("/in/c");
    expect([html(root), out.length]).toEqual(["<nav>nav</nav><p>about</p>", 2]);
  });
});

test("a parameter of . or .. is an error, in a rest's parts too: a URL would read another path (#331)", () => {
  const to = href as (key: string, o: object) => string;
  for (const id of [".", ".."]) expect(() => to("/users/[id]", { params: { id } })).toThrow("a route's parameter has the segment");
  expect(() => to("/docs/[...path]", { params: { path: "a/../b" } })).toThrow("a route's parameter has the segment");
  expect(to("/users/[id]", { params: { id: "..." } })).toBe("/users/...");
  expect(to("/docs/[...path]", { params: { path: "a/.b/c..d" } })).toBe("/docs/a/.b/c..d");
});

test("a key and its parameters never go to another site: a rest's leading slashes dropped, an empty parameter an error (#415)", () => {
  const to = href as (key: string, o: object) => string;
  for (const rest of ["/evil.com/x", "//evil.com/x"]) {
    expect(to("/[...rest]", { params: { rest } })).toBe("/evil.com/x");
    expect(to("/docs/[...rest]", { params: { rest } })).toBe("/docs/evil.com/x");
  }
  expect(() => to("/[...rest]", { params: { rest: "/../x" } })).toThrow("a route's parameter has the segment");
  expect(() => to("/[lang]/[slug]", { params: { lang: "", slug: "evil.com" } })).toThrow('a route\'s parameter has the segment "", which a URL reads as another path (/posts/ is /posts)');
  expect(() => to("/posts/[slug]", { params: { slug: "" } })).toThrow("a route's parameter has the segment");
  // a rest may be empty, and its other slashes stay
  expect(to("/[...rest]", { params: { rest: "" } })).toBe("/");
  expect(to("/docs/[...rest]", { params: { rest: "" } })).toBe("/docs/");
  expect(to("/docs/[...rest]", { params: { rest: "a//b/" } })).toBe("/docs/a//b/");
});

test("search() has the keys named as Object's own, the first value of each (#335)", () => {
  navigate("/?toString=1&constructor=2&q=3&toString=4");
  expect(Object.entries(search().value)).toEqual([["toString", "1"], ["constructor", "2"], ["q", "3"]]);
});

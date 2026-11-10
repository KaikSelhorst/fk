import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { hydrate } from "fk";
import { serverRender, serverStream } from "./ssr-helpers";
import { navigate } from "fk/router";
import * as basic from "./ssr/basic";
import * as control from "./ssr/control";
import * as data from "./ssr/data";
import * as lazy from "./ssr/lazy";
import * as routes from "./ssr/routes";
import * as stores from "./ssr/stores";
import * as stream from "./ssr/stream";

const strip = (s: string) => s.replace(/<!--[^>]*-->/g, "");
const html = (root: Element) => strip(root.innerHTML);

/**
 * The elements and texts of `root`, in order: hydration must take over all
 * of them and create none (it only turns `<!--$-->` markers into the empty
 * text nodes the client keeps).
 */
function nodes(root: Node): Node[] {
  const out: Node[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c !== null; c = c.nextSibling) {
      if (c.nodeType === 1 || (c.nodeType === 3 && (c as Text).data !== "")) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * Hydrates `code` over `markup`, checking that the server's nodes were taken
 * over: all still in the page, in order, and no element created (a text the
 * HTML parser merged, `Hello {name}!` without the compiler, is split).
 */
function takeOver(markup: string, code: () => any): HTMLElement {
  const root = container();
  root.innerHTML = markup;
  // the data script is read and removed by hydrate()
  const script = root.lastChild?.nodeName === "SCRIPT" ? root.lastChild : null;
  const before = nodes(root).filter((n) => n !== script && n.parentNode !== script);
  hydrate(code, root);
  const after = nodes(root);
  const kept = after.filter((n) => before.includes(n));
  expect(kept).toEqual(before);
  expect(after.filter((n) => n.nodeType === 1).length).toBe(before.filter((n) => n.nodeType === 1).length);
  return root;
}

describe("server rendering and hydration", () => {
  test("templates, holes, a Show, a list and a component: taken over, then live", async () => {
    const markup = await serverRender("basic", (app) => app.Basic({ title: "fk & co" }));
    // escaped as the browser would read it
    expect(markup).toContain('id="fk &amp; co"');
    expect(markup).toContain("fk &amp; co");
    const root = takeOver(markup, () => basic.Basic({ title: "fk & co" }));
    expect(html(root)).toBe('<div class="app" id="fk & co"><h1>Hello fk & co!</h1><p>count: 1 and 2</p><button>+</button><i>off</i><ul><li>a</li><li>b</li></ul><span>x</span>small</div>');
    basic.count.value = 3;
    basic.on.value = true;
    basic.items.value = ["a", "b", "c"];
    expect(html(root)).toBe('<div class="app" id="fk & co"><h1>Hello fk & co!</h1><p>count: 3 and 6</p><button>+</button><b>on</b><ul><li>a</li><li>b</li><li>c</li></ul><span>x</span><em>big</em></div>');
  });
});

const compiled = process.env.FK_COMPILE !== "0";

describe("control flow", () => {
  test("Switch, keyed Show, For with fallback, Index, Dynamic, a Provider, an ErrorBoundary, texts, a Portal", async () => {
    const markup = await serverRender("control", (app) => app.Control());
    // the Portal writes nothing on the server
    expect(markup).not.toContain("portal");
    const portal = container();
    control.target.el = portal;
    const root = takeOver(markup, () => control.Control());
    expect(html(root)).toBe(
      "<main><p>mode a</p><p>hi ana</p><ol><li>empty</li></ol><b>1</b><b>2</b><em>A1</em><b>tag</b><span>dark</span><span>fine</span>xy<i>1</i>twothree</main>",
    );
    // created in the browser, where it mounts
    expect(html(portal)).toBe("<p>portal</p>");
    control.mode.value = "b";
    control.user.value = { name: "bo" };
    control.list.value = ["x", "y"];
    control.nums.value = [3];
    control.tag.value = "i";
    control.fail.value = true;
    expect(html(root)).toBe("<main><p>mode b</p><p>hi bo</p><ol><li>x</li><li>y</li></ol><b>3</b><strong>B1</strong><i>tag</i><span>dark</span><p>error: boom</p>xy<i>1</i>two</main>");
    control.list.value = [];
    expect(html(root)).toContain("<ol><li>empty</li></ol>");
  });
});

describe("data", () => {
  test("a resource loads on the server, and the browser starts with its value", async () => {
    const markup = await serverRender("data", (app) => app.Data());
    expect(markup).toContain("<h2>user 1</h2>");
    // the value follows the markup, safe inside a script
    expect(markup).toContain('<script type="fk/data">');
    expect(markup).not.toContain("<b>");
    data.loads.n = 0;
    const root = takeOver(markup, () => data.Data());
    expect(root.lastChild!.nodeName).not.toBe("SCRIPT");
    expect(html(root)).toBe("<div><section><h2>user 1</h2><p>a,&lt;b&gt;</p></section></div>".replace("&lt;b&gt;", "<b>"));
    // not loaded again in the browser
    expect(data.loads.n).toBe(0);
    // later changes load as usual
    data.id.value = 2;
    await new Promise((r) => setTimeout(r, 20));
    expect(data.loads.n).toBe(1);
    expect(html(root)).toContain("<h2>user 2</h2>");
  });
});

describe("lazy", () => {
  test("rendered on the server; in the browser, its markup stays until it arrives", async () => {
    const markup = await serverRender("lazy", (app) => app.Page());
    expect(strip(markup)).toContain("<figure>chart 7</figure>");
    lazy.hold.on = true;
    const root = container();
    root.innerHTML = markup;
    const figure = root.firstChild!.lastChild!.previousSibling!;
    hydrate(() => lazy.Page(), root);
    // still the server's figure while the module loads
    expect(html(root)).toBe("<article><h3>page</h3><figure>chart 7</figure></article>");
    lazy.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<article><h3>page</h3><figure>chart 7</figure></article>");
    void figure;
  });

  test("already loaded in the browser: taken over", async () => {
    const markup = await serverRender("lazy", (app) => app.Page());
    lazy.hold.on = false;
    await lazy.preload();
    takeOver(markup, () => lazy.Page());
  });
});

describe("router", () => {
  test("rendered for a URL on the server, hydrated at it in the browser", async () => {
    const markup = await serverRender("routes", (app) => app.App({ url: "/users/2" }));
    expect(markup).toContain('href="/users/1"');
    expect(strip(markup)).toContain("user 2");
    navigate("/users/2");
    const root = takeOver(markup, () => routes.App({}));
    expect(html(root)).toBe('<div><nav><a href="/">home</a><a href="/users/1">one</a></nav><p>user 2</p></div>');
    navigate("/users/1");
    expect(html(root)).toBe('<div><nav><a href="/">home</a><a href="/users/1" class="active" aria-current="page">one</a></nav><p>user 1</p></div>');
    navigate("/");
  });
});

describe("stores", () => {
  test.if(compiled)("a store's texts, taken over as its sinks", async () => {
    const markup = await serverRender("stores", (app) => app.Rows());
    const root = takeOver(markup, () => stores.Rows());
    stores.state.rows[1]!.label = "TWO";
    stores.state.title = "rows";
    expect(html(root)).toBe("<table><caption>rows</caption><tbody><tr><td>1</td><td>one</td></tr><tr><td>2</td><td>TWO</td></tr></tbody></table>");
  });
});

/**
 * What the stream's script does in the browser (the shim runs no script):
 * each boundary's template takes its fallback's place, and the scripts and
 * markers that did it leave.
 */
function swapAll(root: Element) {
  const comments: Comment[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c !== null; c = c.nextSibling) {
      if (c.nodeType === 8) comments.push(c as Comment);
      walk(c);
    }
  };
  for (;;) {
    const t = [...root.childNodes].find((n: any) => n.nodeName === "TEMPLATE") as Element | undefined;
    if (t === undefined) break;
    const id = t.getAttribute("id")!.slice(4);
    comments.length = 0;
    walk(root);
    const start = comments.find((c) => c.data === `fk-b${id}`)!;
    let n = start.nextSibling!;
    while (!(n.nodeType === 8 && (n as Comment).data === `/fk-b${id}`)) {
      const next = n.nextSibling!;
      n.parentNode!.removeChild(n);
      n = next;
    }
    // the shim keeps a parsed template's children on the element (a browser, in .content)
    const content = t.childNodes.length > 0 ? t : (t as any).content;
    for (const c of [...content.childNodes]) start.parentNode!.insertBefore(c, start);
    start.parentNode!.removeChild(start);
    n.parentNode!.removeChild(n);
    t.parentNode!.removeChild(t);
  }
  for (const s of [...root.childNodes]) if (s.nodeName === "SCRIPT" && (s as Element).getAttribute("type") !== "fk/data") root.removeChild(s);
}

describe("streaming", () => {
  test("the shell once what is outside a Suspense loaded, each boundary when its loads end, then hydrated", async () => {
    const s = await serverStream("stream", (app) => app.Page(), (app) => (app.control.gated = true));
    // the prefix at once; the shell waits for the resource outside any Suspense
    expect(await s.next()).toBe("<!--start-->");
    s.app.gates.head();
    const shell = await s.next();
    expect(strip(shell)).toContain("<h1>head data</h1><p>loading outer</p>");
    expect(shell).not.toContain("outer data");
    // the outer boundary, with the inner one still waiting inside it
    s.app.gates.outer();
    const outer = await s.next();
    expect(outer).toContain('<template id="fk-b.0">');
    expect(strip(outer)).toContain("<b>outer data</b><p>loading inner</p>");
    expect(s.done).toBe(false);
    s.app.gates.inner();
    const inner = await s.next();
    expect(strip(inner)).toContain("<b>inner data</b>");
    // the values of every resource, then the suffix
    expect(inner).toContain('<script type="fk/data">');
    expect(inner.endsWith("<!--end-->")).toBe(true);
    expect(s.done).toBe(true);
    // in the browser, once the swaps ran: the page renderToString writes, hydrated
    const root = container();
    root.innerHTML = (shell + outer + inner).replace("<!--end-->", "");
    swapAll(root);
    // the page and, last, the resources' values for hydrate()
    expect(html(root)).toBe(
      '<main><h1>head data</h1><div><b>outer data</b><div><b>inner data</b></div></div></main><script type="fk/data">{":0":"head data",".0:0":"outer data",".0.0:0":"inner data"}</script>',
    );
    const markup = root.innerHTML;
    const kept = takeOver(markup, () => stream.Page());
    expect(html(kept)).toBe("<main><h1>head data</h1><div><b>outer data</b><div><b>inner data</b></div></div></main>");
  });
});

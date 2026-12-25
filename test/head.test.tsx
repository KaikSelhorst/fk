// <title>, <meta> and <link> written anywhere go to the document's head, <html lang> to its <html> (src/head.ts).
import { container, document } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { render, signal } from "fk";

const head = () => (document.head as any).childNodes as any[];
const tags = () => head().map((n) => `${n.localName}:${n.getAttribute("name") ?? n.getAttribute("rel")}=${n.getAttribute("content") ?? n.getAttribute("href")}`);
// (each also has its key in data-fk: see src/head.ts)

describe("the document's head", () => {
  test("a <title> follows its text; the one it replaced is back when it goes", () => {
    document.title = "app";
    const page = signal("one");
    const on = signal(true);
    const dispose = render(
      <div>
        {() => ((on.value) ? <>
          <title>{() => page.value} · site</title>
        </> : null)}
        <p>body</p>
      </div>,
      container(),
    );
    expect(document.title).toBe("one · site");
    page.value = "two";
    expect(document.title).toBe("two · site");
    on.value = false;
    expect(document.title).toBe("app");
    dispose();
  });

  test("nothing is rendered where it is written, and a hidden branch's do nothing", () => {
    document.title = "app";
    const root = container();
    const dispose = render(
      <section>
        {() => (false ? <>
          <title>hidden</title>
        </> : null)}
        <meta name="x" content="y" />
        <h1>page</h1>
      </section>,
      root,
    );
    expect(root.innerHTML.replace(/<!--[^>]*-->/g, "")).toBe("<section><h1>page</h1></section>");
    expect(document.title).toBe("app");
    dispose();
    expect(head().length).toBe(0);
  });

  test("<html lang> sets the document's language, live, dir=\"rtl\" with one written right to left, and gives back what was there", () => {
    const html = document.documentElement as any;
    html.setAttribute("lang", "en");
    const lang = signal("pt");
    const root = container();
    const dispose = render(
      <main>
        <html lang={() => lang.value} />
        <p>page</p>
      </main>,
      root,
    );
    expect(root.innerHTML.replace(/<!--[^>]*-->/g, "")).toBe("<main><p>page</p></main>");
    expect(html.getAttribute("lang")).toBe("pt");
    expect(html.getAttribute("dir")).toBe(null);
    lang.value = "ar";
    expect(html.getAttribute("dir")).toBe("rtl");
    lang.value = "pt";
    expect(html.getAttribute("dir")).toBe(null);
    dispose();
    expect(html.getAttribute("lang")).toBe("en");
    html.removeAttribute("lang");
  });

  test("several <html>: the latest with each attribute has it, whichever goes first; then what the page had (#355)", () => {
    const html = document.documentElement as any;
    html.setAttribute("lang", "fr");
    const on = [signal(true), signal(true), signal(false)];
    const dispose = render(
      <div>
        {() => (on[0]!.value ? <html lang="ar" class="a" /> : null)}
        {() => (on[1]!.value ? <html lang="pt" /> : null)}
        {() => (on[2]!.value ? <html data-x="1" lang={null} /> : null)}
      </div>,
      container(),
    );
    const now = () => ["lang", "dir", "class", "data-x"].map((k) => html.getAttribute(k));
    expect(now()).toEqual(["pt", null, "a", null]);
    on[0]!.value = false;
    expect(now()).toEqual(["pt", null, null, null]);
    on[0]!.value = true;
    expect(now()).toEqual(["ar", "rtl", "a", null]);
    on[2]!.value = true;
    expect(now()).toEqual([null, null, "a", "1"]);
    on[2]!.value = false;
    on[0]!.value = false;
    on[1]!.value = false;
    expect(now()).toEqual(["fr", null, null, null]);
    on[1]!.value = true;
    dispose();
    expect(now()).toEqual(["fr", null, null, null]);
    html.removeAttribute("lang");
  });

  test("<html> with children: an error that says fk writes the document", () => {
    expect(() =>
      render(
        <html lang="en">
          <p>a document of its own</p>
        </html>,
        container(),
      ),
    ).toThrow("fk: <html> takes attributes only (lang, dir…), and this one has children");
  });

  test("<meta> and <link> are added with live attributes, and removed", () => {
    const summary = signal("a page");
    const on = signal(true);
    const dispose = render(
      <>{() => ((on.value) ? <>
        <meta name="description" content={() => summary.value} />
        <link rel="canonical" href="/x" />
      </> : null)}</>,
      container(),
    );
    expect(tags()).toEqual(["meta:description=a page", "link:canonical=/x"]);
    summary.value = "another";
    expect(tags()).toEqual(["meta:description=another", "link:canonical=/x"]);
    on.value = false;
    expect(tags()).toEqual([]);
    dispose();
  });

  test("two hreflang links to one URL are both there (#330)", () => {
    const dispose = render(
      <>
        <link rel="alternate" hreflang="en" href="https://a.com/" />
        <link rel="alternate" hreflang="x-default" href="https://a.com/" />
      </>,
      container(),
    );
    expect(tags()).toEqual(["link:alternate=https://a.com/", "link:alternate=https://a.com/"]);
    dispose();
    expect(tags()).toEqual([]);
  });

  test.skipIf(process.env.FK_COMPILE === "0")("a <meta> with a spread of an expression: its attributes come and go (#422)", () => {
    const on = signal(false);
    const root = container();
    const dispose = render(<div><meta name="robots" content="all" {...(on.value ? { content: "noindex", lang: "en" } : {})} /></div>, root);
    const shown = () => {
      const m = document.head.querySelector('meta[name="robots"]')!;
      return [m.getAttribute("content"), m.getAttribute("lang")];
    };
    const seen = [shown()];
    for (const v of [true, false]) (on.value = v), seen.push(shown());
    expect(seen).toEqual([["all", null], ["noindex", "en"], ["all", null]]);
    dispose();
  });

  test("icons of other sizes or types, metas for other media, are each their own; a stylesheet's live href moves it to its new key (#195)", () => {
    const css = signal("/a.css");
    const dispose = render(
      <>
        <link rel="icon" type="image/svg+xml" href="/icon.svg" />
        <link rel="icon" sizes="32x32" type="image/png" href="/icon-32.png" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="white" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="black" />
        <link rel="stylesheet" href={() => css.value} />
      </>,
      container(),
    );
    expect(tags()).toEqual(["link:icon=/icon.svg", "link:icon=/icon-32.png", "meta:theme-color=white", "meta:theme-color=black", "link:stylesheet=/a.css"]);
    css.value = "/b.css";
    const other = render(<link rel="stylesheet" href="/b.css" />, container());
    expect(tags().filter((t) => t.startsWith("link:stylesheet"))).toEqual(["link:stylesheet=/b.css"]);
    other();
    expect(tags().filter((t) => t.startsWith("link:stylesheet"))).toEqual(["link:stylesheet=/b.css"]);
    dispose();
    expect(tags()).toEqual([]);
  });

  test("a layout's and its page's meta of one key: the page's shown, and none left once both are gone, whatever order they go in (#39)", () => {
    const Page = () => <meta name="description" content="post" />;
    const Layout = (p: { children: any }) => (
      <>
        <meta name="description" content="site" />
        {p.children}
      </>
    );
    const shown = signal(true);
    const dispose = render(<>{() => (shown.value ? <Layout><Page /></Layout> : null)}</>, container());
    expect(tags()).toEqual(["meta:description=post"]);
    shown.value = false;
    expect(tags()).toEqual([]);
    dispose();
  });

  test("a title or a meta that goes before a later one: the later one stays shown, and none comes back once gone (#39)", () => {
    const a = signal(true);
    const b = signal(true);
    const before = document.title;
    const da = render(<>{() => a.value && <><title>A</title><meta name="description" content="dA" /></>}</>, container());
    const db = render(<>{() => b.value && <><title>B</title><meta name="description" content="dB" /></>}</>, container());
    expect([document.title, ...tags()]).toEqual(["B", "meta:description=dB"]);
    // A goes while B is shown: B stays
    a.value = false;
    expect([document.title, ...tags()]).toEqual(["B", "meta:description=dB"]);
    // B goes: what was there before either, not A's
    b.value = false;
    expect([document.title, ...tags()]).toEqual([before]);
    // A again, then B, then B goes: A's
    a.value = true;
    b.value = true;
    b.value = false;
    expect([document.title, ...tags()]).toEqual(["A", "meta:description=dA"]);
    // a live one under a later one changes nothing shown until it is on top
    da();
    db();
    expect([document.title, ...tags()]).toEqual([before]);
  });

  test("an element already in the head (the page's own, with its key) is taken over, and given back as it was", () => {
    const own = document.createElement("meta");
    own.setAttribute("data-fk", "meta:description");
    own.setAttribute("name", "description");
    own.setAttribute("content", "the site");
    document.head.appendChild(own);
    const on = signal(true);
    const dispose = render(
      <>{() => ((on.value) ? <>
        <meta name="description" content="a post" />
      </> : null)}</>,
      container(),
    );
    expect(head()).toEqual([own]);
    expect(own.getAttribute("content")).toBe("a post");
    on.value = false;
    // as it was
    expect(tags()).toEqual(["meta:description=the site"]);
    dispose();
    head()[0].remove();
  });
});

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

// Security: what an attacker controls (data rendered, spread or sent in the
// page; requests to the server) never becomes code or reaches what it should
// not. Elsewhere: a write from another site refused (routes.test.ts, "a write
// from another site"), a navigation's data only for its path's files
// (routes.test.ts), fk dev's public files and an encoded `../`
// (cli-server.test.ts), fk build's --outdir (cli-routes.test.ts).
import { container } from "./dom-shim";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Dynamic, ErrorBoundary, hydrate, render, signal } from "fk";
import { serverBuild, serverRender } from "./ssr-helpers";
import * as page from "./ssr/security";

const compiled = process.env.FK_COMPILE !== "0";

/** Keys and values an attacker could put in an object the app spreads. */
const EVIL: Record<string, unknown> = JSON.parse(
  JSON.stringify({
    title: "ok",
    onclick: "alert(1)",
    onMouseOver: "alert(2)",
    // HTML names are case-insensitive: these are onclick and onerror too
    ONCLICK: "alert(7)",
    Onerror: "alert(8)",
    'x" autofocus onfocus="alert(3)': "1",
    "data-a><img src=x onerror=alert(4)>": "2",
    "a=b": "3",
    "a/b": "4",
    "a\tb": "5",
  }),
);
/** What is said of EVIL's keys that are no attribute's name. */
const NO_NAMES = ['x" autofocus onfocus="alert(3)', "data-a><img src=x onerror=alert(4)>", "a=b", "a/b", "a\tb"].map((k) => `fk: ${JSON.stringify(k)} is not an attribute name: left out`);
const PAYLOAD = `"'><script>alert(5)</script>&amp;\u2028\u2029`;
/** javascript: URLs as a browser still runs them: any case, spaces and control characters before, tabs and line breaks inside. */
const SCRIPT_URLS = ["javascript:alert(1)", "JavaScript:alert(1)", " \x01javascript:alert(1)", "java\tscr\nipt:alert(1)", "\x00javascript:alert(1)"];

let warn: ReturnType<typeof spyOn<Console, "warn">>;
beforeEach(() => {
  warn = spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("on the server", () => {
  test("a spread's keys that are no attribute name are left out; event props never written", async () => {
    const html = await serverRender("security", (app) => app.Spread({ props: EVIL }));
    expect(html).toBe('<div title="ok">x</div>');
    // each one named in development
    expect(warn.mock.calls.map((c) => c[0])).toEqual(NO_NAMES);
  });

  test("a value in an object style sets its own property or none, as in the browser (#416)", async () => {
    const style = async (style: Record<string, unknown>) =>
      (await serverRender("security", (app) => app.ObjectStyle({ style }))).replace(/^<p style="(.*)">x<\/p>$/s, "$1").replaceAll("&quot;", '"');
    const left: Record<string, string>[] = [
      { color: "red;position:fixed;inset:0" },
      { color: "red !important" },
      { "--c": "red;position:fixed" },
      { "color:red;position": "fixed" },
      { "color:red;--c": "x" },
      // not closed: they would take the properties after them
      { color: "'" },
      { color: '"a' },
      { color: "red/*" },
      { color: "rgb(1,2,3" },
      { color: "red\\" },
      { "--c": "{" },
      // closed only as it looks: CSS ends a string at a line break, a url( at its first `)`
      { content: '"\n;position:fixed;"' },
      { backgroundImage: "url(x');position:fixed;x:')" },
      { backgroundImage: "\\75rl(x');position:fixed;x:')" },
      { color: "a);position:fixed;(" },
      // CSS starts a new property after a block
      { color: "{}position:fixed" },
    ];
    for (const s of left) expect([s, await style(s)]).toEqual([s, "z-index:7"]);
    // each one named in development
    expect(warn.mock.calls).toHaveLength(left.length);
    expect(warn.mock.calls[0]![0]).toStartWith(`fk: style's "color": "red;position:fixed;inset:0" is not one CSS property and its value: left out of the HTML`);

    warn.mockClear();
    const kept: [string, string, string][] = [
      ["backgroundImage", "background-image", 'url("data:image/svg+xml;utf8,<svg/>")'],
      ["backgroundImage", "background-image", "url(data:image/png;base64,iVBO/*Rw0KGgo=)"],
      ["backgroundImage", "background-image", "URL( '/a.png' ), linear-gradient(rgb(0 0 0 / 50%), var(--x, red))"],
      ["content", "content", '"a;b"'],
      ["content", "content", `"it's \\"!important\\" /* ("`],
      ["fontFamily", "font-family", `"Inter", 'Open Sans', sans-serif`],
      ["width", "width", "calc((100% - 2 * 3px) / 2)"],
      ["gridTemplateColumns", "grid-template-columns", "[a] 1fr [b]"],
      ["color", "color", "red /* ; */"],
      ["animationName", "animation-name", "a\\;b"],
      ["--c", "--c", "{ a: b; c: [d] }"],
    ];
    for (const [key, name, value] of kept) expect(await style({ [key]: value })).toBe(`${name}:${value.replace(/</g, "&lt;").replace(/>/g, "&gt;")};z-index:7`);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a style's or a script's text in a <noscript>, which the browser reads as text, does not close it (#632)", async () => {
    const ends = ["noscript", "NoScript", "noembed", "noframes", "iframe", "xmp", "textarea", "style", "script"];
    for (const end of ends) {
      const css = `.a { color: red }</${end}><img src=x onerror=alert(1)>`;
      const html = await serverRender("security", (app) => app.InText({ css }));
      // each of the closing tags is the template's own
      const own = await serverRender("security", (app) => app.InText({ css: "" }));
      const count = (s: string) => s.toLowerCase().split(`</${end.toLowerCase()}`).length;
      expect([end, count(html)]).toEqual([end, count(own)]);
      expect(html.split(`<\\/${end}>`).length - 1).toBe(10);
    }
    // the CSS and the JSON are the same as read, and another tag in them is as it came
    const css = `.a { background: url("data:image/svg+xml,<svg></svg>") }`;
    expect((await serverRender("security", (app) => app.InText({ css }))).split(css).length - 1).toBe(10);
  });

  test("text, attribute values and a textarea's value are escaped", async () => {
    const html = await serverRender("security", (app) => app.Text({ s: PAYLOAD }));
    expect(html).not.toContain("<script>");
    expect(html).toContain(`title="&quot;'&gt;&lt;script&gt;alert(5)&lt;/script&gt;&amp;amp;\u2028\u2029"`);
    expect(html).toContain(`>&quot;'&gt;&lt;script&gt;alert(5)&lt;/script&gt;&amp;amp;\u2028\u2029</p>`.replace("&quot;", '"'));
    expect(html).toContain(`"'&gt;&lt;script&gt;alert(5)&lt;/script&gt;&amp;amp;\u2028\u2029</textarea>`);
  });

  test("the head: a title's text and a meta's values escaped, its bad names left out", async () => {
    const { app, server } = await serverBuild("security");
    const page = await (await server.renderToResponse(() => app.Head({ s: PAYLOAD, props: EVIL }), { stream: false })).text();
    const head = page.slice(page.indexOf("<head>"), page.indexOf("</head>"));
    expect(head).not.toContain("<script>");
    expect(head).toContain(`<title data-fk="title">"'&gt;&lt;script&gt;alert(5)&lt;/script&gt;&amp;amp;\u2028\u2029</title>`);
    expect(head).not.toContain("onfocus");
    expect(head).not.toContain("onerror");
    expect(head).not.toContain("onclick");
  });

  test("a javascript: URL from data is left out of a link's, a frame's and a form's URL; the JSX's own stays", async () => {
    for (const url of SCRIPT_URLS) {
      const html = await serverRender("security", (app) => app.Urls({ url }));
      // (the JSX's own: written in the compiled template; without the compiler it is a value as any other)
      expect(html.match(/href=|src=|action=/g)).toEqual(compiled ? ["href="] : null);
      if (compiled) expect(html).toContain('<a href="javascript:void 0">own</a>');
      // in another attribute, text
      expect(html).toContain(" title=");
    }
    // a URL that only looks like one: kept
    expect(await serverRender("security", (app) => app.Urls({ url: "/javascript:x" }))).toContain('<iframe src="/javascript:x">');
  });

  test("a spread's __proto__ (JSON.parse keeps it) brings back no markup (#255)", async () => {
    const data = JSON.parse('{"srcdoc":"x","__proto__":{"innerHTML":"<img src=x onerror=alert(1)>","textContent":"<b>t</b>"}}');
    const html = await serverRender("security", (app) => app.ProtoSpread({ data }));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
  });

  test("a javascript: URL that is not a string (an array from JSON, a URL object) is left out all the same, in the head too (#254)", async () => {
    const { app, server } = await serverBuild("security");
    for (const url of [["javascript:alert(1)"], new URL("javascript:alert(1)"), { toString: () => "javascript:alert(1)" }]) {
      const page = await (await server.renderToResponse(() => app.NotStrings({ url }), { stream: false })).text();
      expect(page).not.toContain("javascript:");
    }
  });

  test("an attribute's name in any case (HREF, Src, SRCDOC), as HTML reads it: a javascript: URL and a spread's markup left out all the same (#76)", async () => {
    for (const url of SCRIPT_URLS) {
      const html = await serverRender("security", (app) => app.Cased({ url, html: "<script>alert(1)</script>" }));
      expect(html).not.toMatch(/="[^"]*javascript/i);
      // (without the compiler a spread is merged with the JSX's props: no telling them apart)
      if (compiled) expect(html).not.toMatch(/srcdoc=/i);
    }
  });

  test("a javascript: URL from data is left out of an SVG animation's values (set to, animate values/from/by) and an object's data (#75)", async () => {
    for (const url of SCRIPT_URLS) {
      const html = await serverRender("security", (app) => app.Animated({ url }));
      expect(html).not.toMatch(/ (to|from|by|values|data)="[^"]*j[^"]*a/i);
      // an animation's own values stay
      expect(html).toContain('values="0;1"');
    }
  });

  test("markup from a spread (innerHTML, srcdoc) is left out; written in the JSX beside one, it stays", async () => {
    // (without the compiler a spread is merged with the JSX's props: no telling them apart)
    if (!compiled) return;
    const props = { innerHTML: "<img src=x onerror=alert(9)>", srcdoc: "<script>alert(10)</script>", title: "t" };
    const html = await serverRender("security", (app) => app.Markup({ props, html: "<b>own</b>" }));
    expect(html).not.toContain("alert(");
    expect(html).toContain('<div title="t"><b>own</b></div>');
    expect(html).toContain('<iframe title="t" srcdoc="&lt;b&gt;own&lt;/b&gt;"></iframe>');
    expect(warn.mock.calls.map((c) => c[0])).toContain("fk: innerHTML from a spread ({...props}) is left out: it would write its markup as it is. Write innerHTML={…} on the element, with markup you trust");
  });

  test("Dynamic with a spread leaves its markup (innerHTML, srcdoc) out, as the browser does (#149)", async () => {
    const props = { innerHTML: "<img src=x onerror=alert(9)>", srcdoc: "<script>alert(10)</script>", title: "t" };
    const html = await serverRender("security", (app) => app.DynamicSpread({ tag: "div", props }));
    expect(html).not.toContain("alert(");
    expect(html).toContain('<div title="t"></div>');
  });

  test("a tag from data that is no tag name is an error, never markup", async () => {
    for (const tag of ["img src=x onerror=alert(1)", "a>b", 'x"', "1a", ""])
      await expect(serverRender("security", (app) => app.Tag({ tag }))).rejects.toThrow(`fk: fk expected a tag name (div, my-element) and found ${JSON.stringify(tag)}`);
    expect(await serverRender("security", (app) => app.Tag({ tag: "my-element" }))).toContain("<my-element>x</my-element>");
  });

  test("Dynamic's tag from data as a <script> (any case) is an error, never a script that runs its text (#77)", async () => {
    for (const tag of ["script", "SCRIPT", "Script"])
      await expect(serverRender("security", (app) => app.Tag({ tag }))).rejects.toThrow(`fk: <Dynamic component=${JSON.stringify(tag)}>: fk expected a tag that is no <script>`);
    // a name that only starts so: a tag as any
    expect(await serverRender("security", (app) => app.Tag({ tag: "script-x" }))).toContain("<script-x>x</script-x>");
  });

  test("Dynamic's tag from data as a <base>, <meta>, <link>, <style>, <plaintext>, <iframe>… is an error too (#260)", async () => {
    for (const tag of ["base", "META", "link", "style", "plaintext", "xmp", "noscript", "iframe", "frame", "object", "embed"])
      await expect(serverRender("security", (app) => app.Tag({ tag }))).rejects.toThrow(`fk: <Dynamic component=${JSON.stringify(tag)}>: fk expected a tag that is no <${tag.toLowerCase()}>`);
    expect(await serverRender("security", (app) => app.Tag({ tag: "h2" }))).toContain("<h2>x</h2>");
  });

  test("data in a script's text never puts the parser in its escaped state (<!--<script>): the page after it stays the page (#150)", async () => {
    const data = { name: "<!--<script> </SCRIPT> <!-- x" };
    const html = await serverRender("security", (app) => app.Script({ data }));
    const text = html.slice(html.indexOf("<script"), html.indexOf("</script>"));
    expect(text.slice(text.indexOf(">") + 1)).not.toMatch(/<(!--|script|\/script)/i);
    // the same JSON once parsed
    expect(JSON.parse(text.slice(text.indexOf(">") + 1))).toEqual(data);
    expect(html).toContain('<p id="after">after</p>');
  });

  test("a style's text is written as it is (a>b, &), never able to close its element", async () => {
    const html = await serverRender("security", (app) => app.Style({ css: 'a>b::after{content:"&"}' }));
    expect(html).toContain('<style>a>b::after{content:"&"}</style>');
    expect(html).toContain('<style>a>b{color:red}a>b::after{content:"&"}</style>');
    const closing = await serverRender("security", (app) => app.Style({ css: "a{}</STYLE><script>alert(11)</script>" }));
    // its own closing tag no end: the two styles' ends the only ones, the rest their text
    expect(closing.match(/<\/style/gi)).toEqual(["</style", "</style"]);
    expect(closing).toContain("<style>a{}<\\/STYLE><script>alert(11)<\\/script></style>");
  });

  test("a style's or a script's text in an <svg> or a <math> is escaped: the parser reads tags there (#617)", async () => {
    const css = 'a>b::after{content:"&lt;"}</style><img src=x onerror=alert(12)>';
    const text = 'a&gt;b::after{content:"&amp;lt;"}&lt;/style&gt;&lt;img src=x onerror=alert(12)&gt;';
    const raw = 'a>b::after{content:"&lt;"}<\\/style><img src=x onerror=alert(12)>';
    const keys = async (of: "Foreign" | "Again") => Object.keys((await serverBuild("security")).app[of]);
    const read = async (of: "Foreign" | "Again", k: string) => [...(await serverRender("security", (app) => app[of][k]({ css }))).replace(/<!--[^>]*-->/g, "").matchAll(/<(?:style|script)[^>]*>(.*?)<\/(?:style|script)>/g)].map((m) => m[1]);
    for (const k of await keys("Foreign")) expect([k, await read("Foreign", k)]).toEqual([k, [`${k === "several texts" ? "a{}" : ""}${text}`]]);
    for (const k of await keys("Again")) expect([k, await read("Again", k)]).toEqual([k, k === "a foreignObject" || k === "a component in a foreignObject" ? [raw] : [raw, raw]]);
  });

  test("data sent in the page cannot close its script, nor break it with a line separator", async () => {
    const html = await serverRender("security", (app) => app.Data({ s: "</script><script>alert(6)</script>\u2028\u2029" }));
    const script = html.slice(html.indexOf('<script type="fk/data">'));
    // one script: the value's own tags are <, the separators escaped
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).not.toContain("<script>alert");
    expect(script).not.toMatch(/[\u2028\u2029]/);
    const json = script.slice('<script type="fk/data">'.length, script.indexOf("</script>"));
    expect(Object.values(JSON.parse(json))).toEqual(["</script><script>alert(6)</script>\u2028\u2029"]);
  });
});

describe("in the browser", () => {
  test("an event prop from data that is not a function is ignored, never an inline handler", () => {
    const root = container();
    render(() => <div {...EVIL} />, root);
    const div = root.firstChild as Element;
    expect(div.getAttribute("onclick")).toBeNull();
    expect(div.getAttribute("onmouseover")).toBeNull();
    expect(div.getAttribute("title")).toBe("ok");
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      "fk: onclick takes a function, got string: ignored (a string is never set as an inline handler)",
      "fk: onMouseOver takes a function, got string: ignored (a string is never set as an inline handler)",
      "fk: ONCLICK takes a function, got string: ignored (a string is never set as an inline handler)",
      "fk: Onerror takes a function, got string: ignored (a string is never set as an inline handler)",
      ...NO_NAMES,
    ]);
    expect(div.getAttribute("onerror")).toBeNull();
    expect(root.innerHTML).not.toMatch(/alert\([78]\)/);
  });

  test("a javascript: URL from data is never set where a click or a frame runs it; another attribute keeps it as text", () => {
    for (const url of SCRIPT_URLS) {
      const root = container();
      const link = signal("/ok");
      render(() => (
        <div>
          <a href={url}>a</a>
          <iframe src={url} />
          <form action={url} />
          <a title={url} />
          <a href={() => link.value} />
          <a {...{ href: url }} />
        </div>
      ), root);
      const [a, frame, form, titled, live, spread] = [...(root.firstChild as Element).childNodes] as Element[];
      expect([a!.getAttribute("href"), frame!.getAttribute("src"), form!.getAttribute("action"), spread!.getAttribute("href")]).toEqual([null, null, null, null]);
      expect(titled!.getAttribute("title")).toBe(url);
      // a live one: removed when it turns into one
      expect(live!.getAttribute("href")).toBe("/ok");
      link.value = url;
      expect(live!.getAttribute("href")).toBeNull();
    }
    expect(warn.mock.calls[0]![0]).toBe('fk: href="javascript:alert(1)" is a javascript: URL: left out (one from data would run as code on a click; write a handler, onClick)');
  });

  test("a javascript: URL that is not a string (an array from JSON, a URL object) is never set, in the head too (#254)", () => {
    for (const url of [["javascript:alert(1)"], new URL("javascript:alert(1)")]) {
      const root = container();
      render(() => (
        <div>
          <a href={url as unknown as string}>a</a>
          <iframe src={url as unknown as string} />
          <a {...({ href: url } as {})}>s</a>
          <link rel="canonical" href={url as unknown as string} />
        </div>
      ), root);
      expect(root.innerHTML).not.toContain("javascript:");
      expect(document.head.innerHTML).not.toContain("javascript:");
    }
  });

  test("an attribute's name in any case (HREF, Src, SRCDOC), as HTML reads it: a javascript: URL and a spread's markup never set (#76)", () => {
    for (const url of SCRIPT_URLS) {
      const root = container();
      render(() => (
        <div>
          <a {...({ HREF: url } as any)} />
          <a {...({ Href: url } as any)} />
          <iframe {...({ SRC: url } as any)} />
          <form {...({ ACTION: url } as any)} />
          <iframe {...({ SRCDOC: "<script>alert(1)</script>", srcDoc: "<script>alert(1)</script>" } as any)} />
          <svg><set {...({ TO: url, Values: "0;" + url } as any)} /></svg>
        </div>
      ), root);
      const attrs = [...(root.firstChild as Element).childNodes].flatMap((e: any) => [e, ...e.childNodes]).flatMap((e: any) => (e.getAttributeNames ? e.getAttributeNames() : []));
      expect(attrs).toEqual(compiled ? [] : ["SRCDOC", "srcDoc"]);
    }
  });

  test("a javascript: URL from data is never set where an SVG animation writes it into a link's href, nor an object's data (#75)", () => {
    for (const url of SCRIPT_URLS) {
      const root = container();
      render(() => (
        <svg>
          <a>
            <set attributeName="href" to={url} />
            <animate attributeName="href" values={"#a;" + url} from={url} by={url} />
            <animate attributeName="opacity" values="0;1" />
          </a>
          <object data={url} />
        </svg>
      ), root);
      const [a, obj] = [...(root.firstChild as Element).childNodes] as Element[];
      const [set, anim, own] = [...a!.childNodes] as Element[];
      expect([set!.getAttribute("to"), anim!.getAttribute("values"), anim!.getAttribute("from"), anim!.getAttribute("by"), obj!.getAttribute("data")]).toEqual([null, null, null, null, null]);
      expect(own!.getAttribute("values")).toBe("0;1");
    }
  });

  test("markup from a spread (innerHTML, srcdoc) is left out; written in the JSX beside one, it stays", () => {
    // (without the compiler a spread is merged with the JSX's props: no telling them apart)
    if (!compiled) return;
    const root = container();
    const props: Record<string, unknown> = { innerHTML: "<img src=x onerror=alert(9)>", srcdoc: "<script>alert(10)</script>", title: "t" };
    const own = signal("<b>own</b>");
    render(() => (
      <section>
        <div {...props} />
        <iframe {...props} />
        <div {...props} innerHTML={own.value} />
        <iframe srcdoc={own.value} {...props} />
      </section>
    ), root);
    const [div, frame, ownDiv, ownFrame] = [...(root.firstChild as Element).childNodes] as Element[];
    expect(div!.innerHTML).toBe("");
    expect(frame!.getAttribute("srcdoc")).toBeNull();
    expect(div!.getAttribute("title")).toBe("t");
    expect(warn.mock.calls.map((c) => c[0])).toContain("fk: srcdoc from a spread ({...props}) is left out: it would write its markup as it is. Write srcdoc={…} on the element, with markup you trust");
    expect(ownDiv!.innerHTML).toBe("<b>own</b>");
    expect(ownFrame!.getAttribute("srcdoc")).toBe("<b>own</b>");
    own.value = "<i>again</i>";
    expect(ownDiv!.innerHTML).toBe("<i>again</i>");
  });

  test("Dynamic's tag from data as a <script> (any case) is an error, never a script that runs its text (#77)", () => {
    for (const tag of ["script", "SCRIPT"]) {
      const root = container();
      const errors: unknown[] = [];
      render(() => (
        <ErrorBoundary fallback={(e: unknown) => (errors.push(e), <p>no</p>)}>
          <Dynamic component={tag}>alert(1)</Dynamic>
        </ErrorBoundary>
      ), root);
      expect(String(errors[0])).toContain(`fk: <Dynamic component=${JSON.stringify(tag)}>: fk expected a tag that is no <script>`);
      expect(root.firstChild!.nodeName.toLowerCase()).toBe("p");
    }
  });

  test("Dynamic's tag from data as a <base>, <meta>, <link>, <style>, <iframe>… is an error too (#260)", () => {
    for (const tag of ["base", "Meta", "link", "style", "iframe", "embed"]) {
      const root = container();
      const errors: unknown[] = [];
      render(() => (
        <ErrorBoundary fallback={(e: unknown) => (errors.push(e), <p>no</p>)}>
          <Dynamic component={tag} href="https://evil.example/" />
        </ErrorBoundary>
      ), root);
      expect(String(errors[0])).toContain(`fk: <Dynamic component=${JSON.stringify(tag)}>: fk expected a tag that is no <${tag.toLowerCase()}>`);
      expect(root.firstChild!.nodeName.toLowerCase()).toBe("p");
    }
  });

  test("an event prop that is null, undefined or false sets nothing and warns of nothing", () => {
    const root = container();
    const off: Record<string, unknown> = { onClick: undefined, onInput: null, onKeyDown: false }; // as data would have them
    render(() => <input {...off} />, root);
    expect(root.innerHTML).not.toContain("on");
    expect(warn).not.toHaveBeenCalled();
  });

  test("text and attribute values from data stay text", () => {
    const root = container();
    render(() => <p title={PAYLOAD}>{PAYLOAD}</p>, root);
    const p = root.firstChild as Element;
    expect(p.childNodes.length).toBe(1);
    expect(p.textContent).toBe(PAYLOAD);
    expect(p.getAttribute("title")).toBe(PAYLOAD);
  });

  /** Keys from data: a CMS's, one a person typed. */
  const KEYS = { title: "Chair", "seat height": "45 cm", 'a"b': "1", "a=b": "2", "a/b": "3", "a>b": "4", "": "5", "data-x": "6", "@type": "7" };
  const CSS = JSON.parse('{"color":"teal","cssText":"position:fixed","length":"1","parentRule":"x","0":"y","setProperty":"z","removeProperty":"z","item":"z","getPropertyValue":"z","__proto__":{"margin":"0"},"--x":"1px"}');

  /** The attributes of each element of Keys: the head's two, then the page's, in order. */
  const written = (root: Element) =>
    [document.head.querySelector('meta[name="keys"]')!, document.head.querySelector('link[rel="keys"]')!, ...root.querySelectorAll("p,svg,title")].map((e) =>
      Object.fromEntries(e.getAttributeNames().filter((k) => k !== "data-fk" && k !== "style").map((k) => [k, e.getAttribute(k)])),
    );
  const styles = (root: Element) => [...root.querySelectorAll("p")].slice(3).map((e) => e.style.cssText);
  const props = { attrs: KEYS, css: CSS };

  test("a spread's key that is no attribute's name, and a style's that is no CSS property, are left out: loaded or reached by a link (#619, #620)", async () => {
    const markup = await serverRender("security", (app) => app.Keys(props));
    for (const loaded of [true, false]) {
      page.shown.value = true;
      const root = container();
      warn.mockClear();
      if (loaded) root.innerHTML = markup;
      const dispose = (loaded ? hydrate : render)(() => page.Keys(props), root);
      const own = { title: "Chair", "data-x": "6", "@type": "7" };
      expect(written(root)).toEqual([{ name: "keys", ...own }, { rel: "keys", ...own }, own, own, own, own, own, {}, {}, {}, {}]);
      for (const css of styles(root)) expect(css.split(/; ?/).filter(Boolean).sort()).toEqual(["--x: 1px", "color: teal"]);
      // each named in development
      const said = new Set(warn.mock.calls.map((c) => c[0]));
      for (const k of ["seat height", 'a"b', "a=b", "a/b", "a>b", ""]) expect(said).toContain(`fk: ${JSON.stringify(k)} is not an attribute name: left out`);
      for (const k of ["cssText", "length", "parentRule", "0", "setProperty"]) expect(said).toContain(`fk: style's ${JSON.stringify(k)} is not a CSS property: left out`);
      // the live ones go and come back (a spread is live by the compiler)
      page.shown.value = false;
      expect(written(root)[3]).toEqual(compiled ? {} : own);
      expect(styles(root)[3]).toBe("");
      page.shown.value = true;
      expect(written(root)[3]).toEqual(own);
      expect(styles(root)[3]).toContain("color: teal");
      dispose();
    }
  });

  test("a name that HTML reads and the browser's setAttribute refuses, as older ones do, is left out too (#619)", () => {
    const create = spyOn(document, "createAttribute").mockImplementation((k: string) => {
      if (!/^[a-z_:][-\w:.]*$/i.test(k)) throw new DOMException(`'${k}' is not a valid attribute name.`, "InvalidCharacterError");
      return null as unknown as Attr;
    });
    try {
      const root = container();
      const dispose = render(() => page.Keys(props), root);
      expect(written(root)[2]).toEqual({ title: "Chair", "data-x": "6" });
      dispose();
    } finally {
      create.mockRestore();
    }
  });
});

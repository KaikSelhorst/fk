import { container, document, fire, window } from "./dom-shim";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { hydrate, render } from "fk";
import * as early from "./ssr/early";
import { serverBuild, serverRender, serverStream } from "./ssr-helpers";
import { navigate, url } from "fk/router";
import * as basic from "./ssr/basic";
import * as caught from "./ssr/caught";
import * as control from "./ssr/control";
import * as data from "./ssr/data";
import * as lazy from "./ssr/lazy";
import * as routes from "./ssr/routes";
import * as stores from "./ssr/stores";
import * as stream from "./ssr/stream";
import * as heads from "./ssr/heads";
import * as headItems from "./ssr/head-items";
import * as headLazy from "./ssr/head-lazy";
import * as htmlLang from "./ssr/html-lang";
import * as mismatch from "./ssr/mismatch";
import * as virtual from "./ssr/virtual";
import * as layouts from "./ssr/layouts";
import * as branches from "./ssr/branches";
import * as boundary from "./ssr/boundary";
import * as selects from "./ssr/select";
import * as writes from "./ssr/writes";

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

/** The apps takeOver hydrated, unmounted once the file's tests are done (a router's listens to the page's location). */
const hydrated: (() => void)[] = [];
afterAll(() => {
  for (const u of hydrated) u();
});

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
  hydrated.push(hydrate(code, root));
  const after = nodes(root);
  const kept = after.filter((n) => before.includes(n));
  expect(kept).toEqual(before);
  expect(after.filter((n) => n.nodeType === 1).length).toBe(before.filter((n) => n.nodeType === 1).length);
  return root;
}

describe("a page that renders something else while it renders (#663)", () => {
  test("renderToString in a load before its first await: the page goes on with its own data, head, status and boundaries", async () => {
    const { app, server } = await serverBuild("nested");
    const render = server.renderToString;
    const prefix = "<html><head></head><body>";
    const page = await render(() => app.Page({ render }), { prefix });
    const body = strip(page);
    expect(body).toMatch(/^<html><head><title[^>]*>Page<\/title><\/head><body><main><pre>&lt;/);
    expect(body).toContain("Ada&lt;/h2");
    expect(body).toContain("role of Ada");
    expect(body).toContain("<p>after</p>");
    expect(body).toMatch(/<b>.*late.* last<\/b>/);
    // streamed, the same: what is in it is what is written at once
    const chunks = await new Response(server.renderToStream(() => app.Page({ render }), { prefix })).text();
    expect(chunks).toMatch(/<head><title[^>]*>Page<\/title><\/head>/);
    expect(strip(chunks)).toContain("<p>after</p>");
    expect(strip(chunks)).toMatch(/<b>.*late.* last<\/b>/);
    const r = await server.renderToResponse(() => app.Page({ render }), { stream: false } as never);
    expect(r.status).toBe(200);
  });

  test("in an <svg>, what it renders is a page of its own", async () => {
    const { app, server } = await serverBuild("nested");
    const alone = await server.renderToString(() => app.Svg({ render: async () => "" }));
    const html = await server.renderToString(() => app.Svg({ render: server.renderToString }));
    expect(strip(html)).toContain("&lt;style&gt;a &gt; b {}&lt;/style&gt;");
    expect(strip(html)).toContain("<title>mine</title></svg>");
    expect(strip(alone)).toContain("<title>mine</title></svg>");
  });

  test("two pages streamed at the same time: each takes its own ErrorBoundary's markers out at the end", async () => {
    const { app, server } = await serverBuild("nested");
    const read = (code: () => unknown) => new Response(server.renderToStream(code)).text();
    const alone = await read(() => app.Caught());
    const [first, second] = await Promise.all([read(() => app.Caught()), read(() => app.Plain())]);
    const scripts = (s: string) => s.match(/<script>/g)?.length ?? 0;
    expect(alone).toMatch(/<!--fk-e\d+-->/);
    expect([scripts(first), scripts(second)]).toEqual([scripts(alone), 0]);
  });
});

describe("server rendering and hydration", () => {
  describe("what the reader did before the script ran (#625)", () => {
    const compiled = process.env.FK_COMPILE !== "0";
    /** The form as the server writes it, changed by `act`, then hydrated; its fields' state, the signals and the events the app had. */
    const after = async (act: (field: (id: string) => any) => void, own: (s: early.State) => void = () => {}) => {
      const markup = await serverRender("early", (app) => app.Form({ s: app.state() }));
      const root = container();
      root.innerHTML = markup;
      document.body.appendChild(root as never);
      const field = (id: string) => root.querySelector(`#${id}`) as any;
      act(field);
      const s = early.state();
      own(s);
      const stop = hydrate(() => <early.Form s={s} />, root);
      hydrated.push(() => (stop(), root.remove()));
      await Bun.sleep(5);
      return { field, s };
    };

    test("stays, and the app's handlers get the events they missed", async () => {
      const { field, s } = await after((f) => {
        f("text").value = "typed";
        f("free").value = "free";
        f("news").checked = true;
        f("red").checked = false;
        f("green").checked = true;
        f("city").value = "b";
        f("own").value = "b";
        f("size").value = "m";
        f("at").value = "20";
        f("bio").value = "long";
      });
      expect(["text", "free", "city", "own", "size", "at", "bio"].map((id) => field(id).value)).toEqual(["typed", "free", "b", "b", "m", "20", "long"]);
      expect(["news", "red", "green"].map((id) => field(id).checked)).toEqual([true, false, true]);
      // (a radio left is told nothing, as in the browser)
      expect(s.told).toEqual(["text input", "text change", "news change", "green change", "city change"]);
      expect([s.text, s.free, s.city, s.own, s.size, s.at, s.bio, s.news, s.color].map((x) => x.value)).toEqual(["typed", "free", "b", "b", "m", 20, "long", true, "green"]);
      // live after
      s.text.value = "app's";
      s.city.value = "a";
      if (compiled) expect([field("text").value, field("city").value]).toEqual(["app's", "a"]);
    });

    test("a field still typed in gets no change yet: the browser's own comes as it is left", async () => {
      const { field, s } = await after((f) => ((f("text").value = "ty"), f("text").focus()));
      expect(field("text").value).toBe("ty");
      expect(s.told).toEqual(["text input"]);
      field("text").blur();
    });

    test("nothing done: nothing told; a value the app has given since wins over what was typed", async () => {
      const none = await after(() => {});
      expect(none.s.told).toEqual([]);
      const { field, s } = await after(
        (f) => ((f("text").value = "typed"), (f("news").checked = true)),
        (s) => (s.text.value = "stored"),
      );
      expect([field("text").value, s.text.value]).toEqual(["stored", "stored"]);
      expect([field("news").checked, s.news.value]).toEqual([true, true]);
      expect(s.told).toEqual(["news change"]);
    });

    test("a page come back to, or loaded again: what the browser filled in is told to nobody, and the signals win", async () => {
      for (const type of ["back_forward", "reload"]) {
        const entries = spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
        try {
          const { field, s } = await after((f) => ((f("city").value = "b"), (f("text").value = "filled"), (f("news").checked = true)));
          expect([type, field("city").value, field("text").value, field("news").checked, s.told]).toEqual([type, "a", "was", false, []]);
        } finally {
          entries.mockRestore();
        }
      }
    });

    test.skipIf(!compiled)("a <details> opened or closed stays so, and its signal follows; one the app holds open in the browser only is opened", async () => {
      const { field, s } = await after((f) => {
        for (const id of ["more", "two"]) f(id).setAttribute("open", "");
        f("less").removeAttribute("open");
      });
      expect(["more", "less", "one", "two"].map((id) => field(id).hasAttribute("open") || field(id).open === true)).toEqual([true, false, false, true]);
      expect([s.more.value, s.less.value, s.section.value]).toEqual([true, false, "two"]);
      const own = await after(() => {}, (s) => (s.more.value = true));
      expect([own.field("more").open, own.s.more.value]).toEqual([true, true]);
      expect(own.field("less").hasAttribute("data-fk")).toBe(false);
    });
  });
  test("a media element's properties with no attribute write none (written, or spread from data)", async () => {
    expect(await serverRender("media", (app) => app.Written())).toBe('<audio src="/a.mp3" muted="" loop=""></audio>');
    const spread = await serverRender("media", (app) => app.Spread({ props: { src: "/v.mp4", volume: 0.5, playbackRate: 2, currentTime: 3, srcObject: {}, preservesPitch: true } }));
    expect(spread).toBe('<video src="/v.mp4"></video>');
  });

  test("cssFloat is float, a vendor's key in lowercase is prefixed with - (#220)", async () => {
    expect(await serverRender("basic", (app) => app.StyledVendors())).toBe('<p style="float:left;-webkit-line-clamp:2;-moz-appearance:none">a</p>');
  });

  test("an object style's camelCase keys are written as CSS names, written or spread (#25)", async () => {
    expect(await serverRender("basic", (app) => app.Styled())).toBe(
      '<p style="font-size:20px;background-color:red;z-index:2;--x:1;-webkit-line-clamp:2;-ms-flex:1;color:blue">a</p>',
    );
    expect(await serverRender("basic", (app) => app.SpreadInput({ props: { style: { marginTop: "4px" } } }))).toBe('<input style="margin-top:4px">');
  });

  test("defaultValue and defaultChecked from a spread are the value and checked attributes, the value itself winning (#28)", async () => {
    const input = (props: Record<string, unknown>) => serverRender("basic", (app) => app.SpreadInput({ props }));
    expect(await input({ defaultValue: "dv" })).toBe('<input value="dv">');
    expect(await input({ type: "checkbox", defaultChecked: true })).toBe('<input type="checkbox" checked="">');
    expect(await input({ defaultValue: "dv", value: "v" })).toBe('<input value="v">');
    expect(await serverRender("basic", (app) => app.SpreadTextarea({ props: { defaultValue: "a < b" } }))).toContain(">a &lt; b</textarea>");
  });

  test("defaultValue and defaultChecked written on the element, as from a spread (#356)", async () => {
    const page = (name: string, props: Record<string, unknown>) => serverRender("basic", (app) => app[name](props)).then(strip);
    // (without the compiler, also as an attribute, which a textarea ignores)
    expect(await page("DefaultNote", { text: "a < b" })).toEndWith(">a &lt; b</textarea>");
    expect(await page("DefaultNote", { text: "\nfoo" })).toEndWith(">\n\nfoo</textarea>");
    expect(await page("DefaultAndValue", { value: "v" })).toMatch(/^<form><input value="v"><input type="checkbox"><textarea[^>]*>v<\/textarea><\/form>$/);
  });

  test("a textarea's or a style's only child: a list its items, true and false nothing, as in the browser (#357)", async () => {
    const show = async (v: unknown) => strip(await serverRender("basic", (app) => app.TextTags({ v })));
    expect(await show(["a", ["b<"], null])).toBe("<div><textarea>ab&lt;</textarea><style>ab<</style><textarea>- ab&lt;</textarea></div>");
    for (const v of [true, false, null, undefined]) expect(await show(v)).toBe("<div><textarea></textarea><style></style><textarea>- </textarea></div>");
    expect(await show(() => ["x", 0])).toBe("<div><textarea>x0</textarea><style>x0</style><textarea>- x0</textarea></div>");
  });

  test("what waits in an async function's JSX: found where it is written, not by its text; in a component's props too (#351)", async () => {
    const { app, server } = await serverBuild("awaits");
    const show = async (name: string) => {
      const made = await app[name]();
      return strip(await server.renderToString(() => made));
    };
    expect(await show("prefix")).toBe("<div>12</div>");
    // no element around it: a getter cannot wait
    expect(await show("component")).toBe("132");
    expect(await show("inside")).toBe("3<p>1</p>");
    expect(await show("own")).toBe("<div>1<li>4</li><li>5</li></div>");
    expect(await show("comment")).toBe('<p title="1">2</p>');
  });

  test.skipIf(process.env.FK_COMPILE === "0")("a value that shows nothing at first (null, true, false, \"\"): hydrated without a warning, live after; one the server did show, warned (#370)", async () => {
    const markup = await serverRender("basic", (app) => app.Nothing({}));
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const root = container();
    root.innerHTML = markup;
    const { blank, Nothing } = basic;
    try {
      const dispose = hydrate(() => <Nothing />, root);
      const shown = () => [...root.querySelectorAll("p")].map((p: any) => p.textContent);
      expect(shown()).toEqual(["", "|", "1 ", "a"]);
      expect(warn).not.toHaveBeenCalled();
      blank.value = "x";
      expect(shown()).toEqual(["x", "x|x", "1 x", "akk"]);
      dispose();
      // the browser shows nothing where the server wrote a text
      root.innerHTML = markup.replace("<p></p>", "<p>old</p>");
      blank.value = null;
      hydrate(() => <Nothing />, root)();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      blank.value = null;
      warn.mockRestore();
    }
  });

  test.skipIf(process.env.FK_COMPILE === "0")("a spread of an expression: hydrated without a warning, live after, its children too (#422)", async () => {
    const markup = await serverRender("basic", (app) => app.LiveSpread());
    expect(strip(markup)).toBe('<p><b class="x" title="a">kid</b><i lang="en" title="a" class="x">kid</i></p>');
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const { spread, LiveSpread } = basic;
    const first = spread.peek();
    try {
      const root = takeOver(markup, () => <LiveSpread />);
      expect(warn).not.toHaveBeenCalled();
      spread.value = { id: "b", children: "other" };
      expect(html(root)).toBe('<p><b class="base" id="b">other</b><i lang="en" id="b">other</i></p>');
      spread.value = null;
      expect(html(root)).toBe('<p><b class="base"></b><i lang="en"></i></p>');
    } finally {
      spread.value = first;
      warn.mockRestore();
    }
  });

  test.skipIf(process.env.FK_COMPILE === "0")("live children right inside a context provider, an ErrorBoundary, a Suspense: updated, rendered in the browser or hydrated (#396)", async () => {
    const markup = await serverRender("basic", (app) => app.Inside({}));
    const { shown, Inside } = basic;
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const made = container();
    const stop = render(<Inside />, made);
    const roots = [takeOver(markup, () => <Inside />), made];
    try {
      const input = roots.map((r) => r.querySelector("input"));
      expect(roots.map((r) => r.textContent)).toEqual(["1 items102", "1 items102"]);
      shown.value = 5;
      expect(roots.map((r) => r.textContent)).toEqual(["5 itemsmany26", "5 itemsmany26"]);
      expect(roots.map((r) => r.querySelector("input"))).toEqual(input);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      shown.value = 1;
      stop();
      warn.mockRestore();
    }
  });

  test("a pre's or a textarea's content starting with a line feed: one more written before it, which the HTML parser drops (#35)", async () => {
    const page = (name: string, props: Record<string, unknown>) => serverRender("basic", (app) => app[name](props)).then(strip);
    expect(await page("Code", { code: "\nfoo" })).toBe("<pre>\n\nfoo</pre>");
    expect(await page("Code", { code: "foo" })).toBe("<pre>foo</pre>");
    // (its value as content; without the compiler, also as an attribute, which a textarea ignores)
    expect(await page("Note", { text: "\nfoo" })).toEndWith(">\n\nfoo</textarea>");
    expect(await page("Note", { text: "foo" })).toEndWith(">foo</textarea>");
    expect(await page("NoteChild", { text: "\nfoo" })).toBe("<textarea>\n\nfoo</textarea>");
    expect(await page("Fixed", {})).toBe("<pre>\n\nx</pre>");
    expect(await page("Made", { code: "\nfoo" })).toBe("<pre>\n\nfoo</pre>");
    expect(await serverRender("basic", (app) => app.SpreadTextarea({ props: { defaultValue: "\nfoo" } }))).toContain(">\n\nfoo</textarea>");
  });

  test("rows a list puts right in a <table>, which the browser's parser puts in a <tbody>: the warning names it and the fix (#36)", async () => {
    const markup = await serverRender("basic", (app) => app.Rows({ rows: ["a"] }));
    // the page as the browser parses it: the rows in a <tbody> of its own
    const parsed = markup.replace("<table>", "<table><tbody>").replace("</table>", "</tbody></table>");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const root = container();
      root.innerHTML = parsed;
      hydrated.push(hydrate(() => basic.Rows({ rows: ["a"] }), root));
      expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).toContain("put the server's rows in a <tbody>: write the <tbody> around the rows");
    } finally {
      warn.mockRestore();
    }
  });

  test("a <select value>: its option selected in the HTML, no value attribute; taken over with it (#4)", async () => {
    const written = await serverRender("select", (app) => app.Written());
    expect(strip(written)).toBe('<select name="size"><option value="s">Small</option><option value="m" selected="">Medium</option></select>');
    expect(strip(await serverRender("select", (app) => app.Listed({ options: ["x", "y"] })))).toBe('<select><option value="x">x</option><option value="y" selected="">y</option></select>');
    expect(strip(await serverRender("select", (app) => app.Spread({ props: { value: "a & b" } })))).toBe('<select><option selected="">a &amp; b</option><option>c</option></select>');
    const root = takeOver(written, () => selects.Written());
    expect((root.firstChild as HTMLSelectElement).value).toBe("m");
  });

  test("a <select value> given none: its option of \"\" selected in the HTML, unless another is written so (#769)", async () => {
    const selected = (html: string) => html.split("</select>").slice(0, -1).map((s) => [...s.matchAll(/<option([^>]*)>([^<]*)/g)].filter((m) => m[1]!.includes(' selected=""')).map((m) => m[2]));
    const written = await serverRender("select", (app) => app.Unset({ props: { value: undefined } }));
    expect(selected(written)).toEqual([["Choose a plan"], ["Team"], ["Choose a plan"]]);
    expect(selected(await serverRender("select", (app) => app.Unset({ value: "Free", props: { value: "Free" } })))).toEqual([["Free"], [], ["Free"]]);
    // a spread with no `value` in it: the HTML as written
    expect(selected(await serverRender("select", (app) => app.Unset({ props: {} })))[2]).toEqual([]);
    const root = takeOver(written, () => selects.Unset({ props: { value: undefined } }));
    expect([...root.querySelectorAll("select")].map((el) => (el as HTMLSelectElement).value)).toEqual(["", "Team", ""]);
    // the options given in the spread too
    expect(selected(await serverRender("select", (app) => app.Wrapped({})))).toEqual([["Choose a plan"]]);
    expect(selected(await serverRender("select", (app) => app.Wrapped({ value: "Free" })))).toEqual([["Free"]]);
  });

  test("a <select value> whose option's value has > in it: that option selected, the markup whole (#215)", async () => {
    // each option whole, with its value as written (escaped), and the one selected
    const options = async (v: string) => [...strip(await serverRender("select", (app) => app.Arrows({ v }))).matchAll(/<option value="([^"]*)"( selected="")?>/g)].map((m) => [m[1], m[2] !== undefined]);
    expect(await options("a>b")).toEqual([["a", false], ["a&gt;b", true], ["b&quot;&gt;a&gt;b", false]]);
    expect(await options('b">a>b')).toEqual([["a", false], ["a&gt;b", false], ["b&quot;&gt;a&gt;b", true]]);
  });

  test("a carriage return in a text or an attribute stays one, before a line feed too: taken over, no mismatch (#420)", async () => {
    const text = "a\r\nb\rc";
    const markup = await serverRender("basic", (app) => app.Breaks({ text }));
    expect(markup).not.toContain("\r");
    expect(strip(markup)).toContain('<div title="a&#13;\nb&#13;c"><p>a&#13;\nb&#13;c</p>');
    // what the parser reads, before anything hydrates
    const parsed = container();
    parsed.innerHTML = markup;
    const [p, b, input, i] = [...parsed.firstElementChild!.children];
    expect([p!.textContent, b!.textContent, i!.textContent]).toEqual([text, "- " + text, text]);
    expect([parsed.firstElementChild!, i!].map((e) => e.getAttribute("title"))).toEqual([text, text]);
    expect(input!.getAttribute("value")).toBe(text);
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      takeOver(markup, () => basic.Breaks({ text }));
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
    // a style's text is raw, no reference is read in it: written as it is
    expect(strip(await serverRender("basic", (app) => app.TextTags({ v: text })))).toBe(`<div><textarea>a&#13;\nb&#13;c</textarea><style>${text}</style><textarea>- a&#13;\nb&#13;c</textarea></div>`);
  });

  test("a <select value> with a carriage return: the option of that value, or of that text, selected (#420)", async () => {
    expect(strip(await serverRender("select", (app) => app.Breaks({ v: "a\r\nb" })))).toBe(
      '<div><select><option value="x">x</option><option value="a&#13;\nb" selected="">a&#13;\nb</option></select><select><option>x</option><option selected="">a&#13;\nb</option></select></div>',
    );
  });

  test("templates, holes, a branch, a list and a component: taken over, then live", async () => {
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

describe("Dynamic with a tag name", () => {
  test("its children are taken over: a change replaces the server's text, not added next to it", async () => {
    const markup = await serverRender("control", (app) => app.DynamicText());
    const root = takeOver(markup, () => control.DynamicText());
    expect(html(root)).toBe('<div><h1 id="a">before</h1><h2 id="b">before</h2><h3 id="c" class="x">before</h3></div>');
    control.heading.value = "after";
    expect(html(root)).toBe('<div><h1 id="a">after</h1><h2 id="b">after</h2><h3 id="c" class="x">after</h3></div>');
  });
});

describe.skipIf(!compiled)("conditional children", () => {
  test("a ternary and && rendered on the server: taken over, then their branches kept", async () => {
    const markup = await serverRender("branches", (app) => app.Branches());
    const root = takeOver(markup, () => branches.Branches());
    expect(markup).toContain('<p class="count">');
    expect(html(root)).toBe('<div><b>Ada</b><p class="count">0</p><ul><li>a</li><li>b</li></ul><ol><i>1</i><i>2</i></ol><small>few</small></div>');
    expect(branches.made).toBe(1);
    branches.user.value = { name: "Grace" };
    branches.n.value = 2;
    branches.n.value = 3;
    expect(html(root)).toBe('<div><b>Grace</b><p class="count some"><em>3</em></p><ul><li>a</li><li>b</li></ul><ol><b>1</b><b>2</b></ol><strong>many</strong></div>');
    expect(branches.made).toBe(1);
    // the server's <li> for "a", kept and moved by the For the .map became
    const ul = [...root.firstChild!.childNodes].find((n) => n.nodeName === "UL")!;
    const items = () => [...ul.childNodes].filter((n) => n.nodeName === "LI");
    const a = items()[0];
    branches.tags.value = ["c", ...branches.tags.value];
    expect(items()[1]).toBe(a!);
    branches.user.value = null;
    expect(html(root)).toBe('<div><i>sign in</i><p class="count some"><em>3</em></p><ul><li>c</li><li>a</li><li>b</li></ul><ol><b>1</b><b>2</b></ol><strong>many</strong></div>');
  });

  test("a returned ternary with a comment in it, or in two pairs of parentheses: taken over, then live (#421)", async () => {
    const root = takeOver(await serverRender("branches", (app) => app.Details()), () => branches.Details());
    expect(html(root)).toBe(`<div>${"<i>off</i>".repeat(3)}</div>`);
    branches.open.value = true;
    expect(html(root)).toBe(`<div>${"<b>on</b>".repeat(3)}</div>`);
    });

  test("a branch in parentheses, then a fallback or a test: the server writes it, and it is taken over (#424)", async () => {
    const markup = await serverRender("branches", (app) => app.Fallbacks());
    const root = takeOver(markup, () => branches.Fallbacks());
    const shown = "<div><p><i>out</i></p><p>no</p><p></p><ul><li>-</li><li>-</li></ul><i>shut</i></div>";
    expect(markup.replace(/<!--.*?-->/g, "")).toContain(shown);
    expect(html(root)).toBe(shown);
    branches.signedIn.value = true;
    expect(html(root)).toBe("<div><p><b>in</b></p><p>yes</p><p><em>both</em></p><ul><li>1</li><li>2</li></ul><i>shut</i></div>");
    branches.signedIn.value = false;
    expect(html(root)).toBe(shown);
  });
});

describe("control flow", () => {
  test("Switch, keyed branch, For with fallback, Index, Dynamic, a Provider, an ErrorBoundary, texts, a Portal", async () => {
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

// (production trusts the server's markup, with no tag checked: what the content took over differs)
describe.each(["development", "production"])("an ErrorBoundary whose content fails while hydrating, in %s (#427)", (mode) => {
  const env = process.env.NODE_ENV;
  const { fails, clicks, pages } = boundary;
  let warn: ReturnType<typeof spyOn>;
  beforeEach(() => {
    process.env.NODE_ENV = mode;
    warn = spyOn(console, "warn").mockImplementation(() => {});
    fails.now = true;
    clicks.length = 0;
  });
  afterEach(() => {
    warn.mockRestore();
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
  });
  /** The page the server wrote, its Fails throwing there or not; hydrated, it throws. */
  const open = async (onServer: boolean, code: (app: any) => any) => {
    const { app } = await serverBuild("boundary");
    app.fails.now = onServer;
    const root = container();
    root.innerHTML = await serverRender("boundary", code);
    const around = [...root.querySelectorAll("b")];
    hydrated.push(hydrate(() => code(boundary), root));
    // what is outside the boundary is the server's
    expect([...root.querySelectorAll("b")]).toEqual(around);
    return root;
  };

  for (const onServer of [true, false])
    for (const name of Object.keys(pages))
      test(`${name}, ${onServer ? "failed on the server too" : "in the browser only"}: the fallback alone, its own listeners, then reset`, async () => {
        const root = await open(onServer, (app) => app.pages[name]());
        const [before, after] = name === "only" ? ["", ""] : ["<b>before</b>", "<b>after</b>"];
        const failed = `<main>${before}<button>Try again</button>${after}</main>`;
        expect(html(root)).toBe(failed);
        expect(warn).not.toHaveBeenCalled();
        // failing again, then not: nothing left of either
        fire(root.querySelector("button")!, "click");
        expect(clicks).toEqual(["retry"]);
        expect(html(root)).toBe(failed);
        fails.now = false;
        fire(root.querySelector("button")!, "click");
        expect(clicks).toEqual(["retry", "retry"]);
        const made = container();
        const unmount = render(pages[name]!, made);
        expect(html(root)).toBe(html(made));
        unmount();
      });

  test("a fallback that fails too: the outer boundary's, alone", async () => {
    for (const onServer of [true, false]) expect(html(await open(onServer, (app) => app.Nested()))).toBe("<main><p>outer: fallback</p><b>after</b></main>");
    expect(warn).not.toHaveBeenCalled();
  });

  test("a list's row: its own boundary's, moved and removed with it", async () => {
    for (const onServer of [true, false]) {
      const root = await open(onServer, (app) => app.Rows());
      expect(html(root)).toBe("<ul><li>row 1</li><li>row 2 failed</li><li>row 3</li></ul>");
      boundary.rows.value = [3, 2, 1];
      expect(html(root)).toBe("<ul><li>row 3</li><li>row 2 failed</li><li>row 1</li></ul>");
      boundary.rows.value = [3, 1];
      expect(html(root)).toBe("<ul><li>row 3</li><li>row 1</li></ul>");
      boundary.rows.value = [1, 2, 3];
    }
    expect(warn).not.toHaveBeenCalled();
  });

  test.skipIf(!compiled)("in a branch: the whole fallback goes with it", async () => {
    for (const onServer of [true, false]) {
      const root = await open(onServer, (app) => app.Toggled());
      expect(html(root)).toBe("<main><p>one</p><p>two</p></main>");
      boundary.shown.value = false;
      expect(html(root)).toBe("<main><p>off</p></main>");
      boundary.shown.value = true;
    }
  });

  test("resources in the content, the fallback and after: each its own value, none loaded again", async () => {
    boundary.loads.n = 0;
    const root = await open(true, (app) => app.Resources());
    expect(html(root)).toBe("<main><p>loaded</p><p>loaded</p></main>");
    expect(boundary.loads.n).toBe(0);
  });

  test("content that does not fail: what differs from the server's is still said (in development)", async () => {
    boundary.where.client = true;
    await open(false, (app) => app.Differs());
    boundary.where.client = false;
    expect(warn).toHaveBeenCalledTimes(mode === "production" ? 0 : 1);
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

  test("a boundary waiting on its first run while hydrating (a resource only the browser has) keeps the server's content, no fallback beside it (#193)", async () => {
    data.browserOnly.on = false;
    const markup = await serverRender("data", (app) => app.Waits());
    data.browserOnly.on = true;
    const root = container();
    root.innerHTML = markup;
    const warn = console.warn;
    console.warn = () => {};
    try {
      hydrated.push(hydrate(() => data.Waits(), root));
    } finally {
      console.warn = warn;
    }
    expect(html(root)).toBe("<div><b>server</b></div>");
    data.browserOnly.resolve("browser");
    await new Promise((r) => setTimeout(r, 5));
    expect(html(root)).toBe("<div><b>browser</b></div>");
    data.browserOnly.on = false;
  });

  test("a value JSON changes (a Date, a Map) renders on the server as the browser hydrates it; a BigInt is an error that says so (#214)", async () => {
    const markup = await serverRender("data", (app) => app.Typed());
    expect(strip(markup)).toContain("<p>string object</p>");
    const root = takeOver(markup, () => data.Typed());
    expect(html(root)).toBe("<p>string object</p>");
    // (the resource's error, not the page's 500)
    expect(await serverRender("data", (app) => app.BigValue())).toContain("fk: a resource's value goes to the browser as JSON, and this one cannot");
  });
});

describe("lazy", () => {
  test("rendered on the server; in the browser, its markup stays until it arrives", async () => {
    const markup = await serverRender("lazy", (app) => app.Page());
    expect(strip(markup)).toContain("<figure>chart 7</figure>");
    lazy.hold.on = true;
    const root = container();
    root.innerHTML = markup;
    const figure = [...root.firstChild!.childNodes].find((n: any) => n.nodeName === "FIGURE");
    hydrate(() => lazy.Page(), root);
    // still the server's figure while the module loads
    expect(html(root)).toBe("<article><h3>page</h3><figure>chart 7</figure></article>");
    lazy.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<article><h3>page</h3><figure>chart 7</figure></article>");
    // taken over in place when it arrived: the server's node, not a new one
    const after = [...root.firstChild!.childNodes].find((n: any) => n.nodeName === "FIGURE");
    expect(after).toBe(figure);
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
    expect(markup).not.toContain("aria-current");
    expect(strip(markup)).toContain("user 2");
    // the link to the page rendered: aria-current in the HTML, before any script
    const one = await serverRender("routes", (app) => app.App({ url: "/users/1" }));
    expect(one).toContain('<a href="/users/1" aria-current="page">one</a>');
    // the same path written another way (a percent-encoded character): the same page
    expect(await serverRender("routes", (app) => app.App({ url: "/users/%31" }))).toContain('<a href="/users/1" aria-current="page">one</a>');
    navigate("/users/2");
    const warn = spyOn(console, "warn");
    const root = takeOver(markup, () => routes.App({}));
    // no mismatch: each row's link (its elements inside) taken over, not the next one looked for inside it
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    // links with elements inside, in a list: taken over too
    expect(html(root)).toBe('<div><nav><a href="/">home</a><a href="/users/1">one</a></nav><ul><a href="/items/a" class="card"><b>a</b><i>item</i></a><a href="/items/b" class="card"><b>b</b><i>item</i></a></ul><p>user 2</p></div>');
    navigate("/users/1");
    expect(html(root)).toBe('<div><nav><a href="/">home</a><a href="/users/1" aria-current="page">one</a></nav><ul><a href="/items/a" class="card"><b>a</b><i>item</i></a><a href="/items/b" class="card"><b>b</b><i>item</i></a></ul><p>user 1</p></div>');
    navigate("/");
  });

  test("a query and a hash the HTML was not rendered with (a page written once by the build; a hash, never sent): hydrated, then shown (#67)", async () => {
    const page = (root: Element) => html(root).match(/<p>[^<]*<\/p>/)![0];
    for (const [rendered, at, shown] of [
      ["/", "/?q=hello#top", "<p>home hello #top</p>"],
      ["/?q=hello", "/?q=hello", "<p>home hello -</p>"],
      ["/?q=hello", "/?q=bye", "<p>home bye -</p>"],
    ] as const) {
      const markup = await serverRender("routes", (app) => app.App({ url: rendered }));
      navigate(at);
      const warn = spyOn(console, "warn");
      const root = takeOver(markup, () => routes.App({}));
      // taken over as the server wrote it: no mismatch
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
      await Promise.resolve();
      expect([at, page(root)]).toEqual([at, shown]);
      navigate("/");
    }
  });

  test("a page that navigates while it hydrates at a URL with a hash: its location stays the one history has (#227)", async () => {
    const markup = await serverRender("routes", (app) => app.Docs({ url: "/docs" }));
    navigate("/docs#intro");
    routes.paging.on = true;
    try {
      const root = takeOver(markup, () => routes.Docs({}));
      await Promise.resolve();
      expect([window.location.search, url().value.search, html(root)]).toEqual(["?page=1", "?page=1", "<p>docs 1</p>"]);
    } finally {
      routes.paging.on = false;
      navigate("/");
    }
  });
});

describe("memos", () => {
  test("true/false on an enumerated attribute is its word, not \"\" (draggable, aria-*, translate)", async () => {
    const markup = await serverRender("basic", (app) => app.Enumerated());
    expect(markup).toContain('<div draggable="true" spellcheck="false" translate="no" aria-hidden="true" aria-expanded="false" hidden="" contenteditable="true">');
  });

  test("a memo next to other content, never read before: its text taken over, then updated", async () => {
    const markup = await serverRender("basic", (app) => app.MemoText());
    const warn = spyOn(console, "warn");
    const root = takeOver(markup, () => basic.MemoText());
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(html(root)).toBe("<p><b>n</b> 3</p>");
    basic.base.value = 7;
    expect(html(root)).toBe("<p><b>n</b> 21</p>");
  });
});

describe("virtual", () => {
  test("a VirtualList's first rows, rendered on the server and taken over", async () => {
    const markup = await serverRender("virtual", (app) => app.List());
    expect(markup).toContain('id="list"');
    expect(markup).toContain("transform:translateY(60px)");
    expect(strip(markup)).not.toContain("row 8");
    const warn = spyOn(console, "warn");
    const root = takeOver(markup, () => virtual.List());
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    const scroller = root.firstChild as any;
    const rows = () => [...scroller.firstChild.childNodes].filter((n: any) => n.nodeType === 1).map((r: any) => r.textContent);
    expect(rows()).toEqual(["0 row 0", "1 row 1", "2 row 2", "3 row 3", "4 row 4", "5 row 5", "6 row 6", "7 row 7"]);
    virtual.items.value = virtual.items.value.map((t) => t.toUpperCase());
    expect(rows()[3]).toBe("3 ROW 3");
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

  test("the client gone before a boundary's data comes: it is not rendered, nothing more written, the page's owner disposed (#222)", async () => {
    const { app, server } = await serverBuild("stream");
    app.control.gated = true;
    const reader = server.renderToStream(() => app.Left(), { prefix: "<!--start-->", suffix: "<!--end-->" }).getReader();
    await reader.read(); // the prefix
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("<p>loading</p>");
    const cleaned = app.gone.cleaned;
    await reader.cancel();
    expect(app.gone.cleaned).toBeGreaterThan(cleaned);
    const rendered = app.gone.rendered;
    app.gates.gone();
    await new Promise((r) => setTimeout(r, 10));
    expect(app.gone.rendered).toBe(rendered);
    // a Response's body, as a server sends it: the same when its client goes
    const res = await server.renderToResponse(() => app.Left(), { client: [] });
    const before = app.gone.cleaned;
    await res.body!.cancel();
    expect(app.gone.cleaned).toBeGreaterThan(before);
  });

  test("a boundary that fails once its ErrorBoundary shows its fallback already: the page's script does nothing (#354)", async () => {
    const s = await serverStream("stream", (app) => app.BrokenTwice(), (app) => ((app.control.gated = true), (app.breaking.mode = "error")));
    const shell = (await s.next()) + (await s.next());
    expect(strip(shell)).toContain("<main><p>failed: at once</p></main>");
    s.app.gates.breaks();
    const rest = await s.next();
    const code = /\$fke=(function.*?);document\.currentScript\.remove\(\)<\/script>/.exec(shell + rest)![1]!;
    const removed: string[] = [];
    const page = { getElementById: (id: string) => ({ remove: () => removed.push(id) }), createTreeWalker: () => ({ nextNode: () => null }), currentScript: { remove: () => removed.push("script") } };
    new Function("document", `(${code})("9")`)(page);
    expect(removed).toEqual(["fk-e9", "script"]);
  });

  test("a boundary that throws once its data is there: its ErrorBoundary's fallback streamed in place of its content; a redirect, the browser sent there (#212)", async () => {
    stream.breaking.mode = "error";
    const s = await serverStream("stream", (app) => app.Broken(), (app) => ((app.control.gated = true), (app.breaking.mode = "error")));
    const shell = (await s.next()) + (await s.next());
    expect(shell).toMatch(/<!--fk-e\d+-->/);
    s.app.gates.breaks();
    const rest = await s.next();
    expect(s.done).toBe(true);
    expect(rest.endsWith("<!--end-->")).toBe(true);
    expect(strip(rest)).toMatch(/<template id="fk-e\d+"><p>failed: broke<\/p><\/template><script>\$fke\("\d+"\)<\/script>/);
    // as a page written at once shows it
    const { app, server } = await serverBuild("stream");
    app.control.gated = false;
    app.breaking.mode = "error";
    expect(strip(await server.renderToString(() => app.Broken()))).toContain("<main><p>failed: broke</p></main>");
    // a redirect thrown then
    const r = await serverStream("stream", (app) => app.Broken(), (app) => ((app.control.gated = true), (app.breaking.mode = "redirect")));
    await r.next();
    r.app.gates.breaks();
    expect(await r.next()).toContain('<script>location.replace("/login")</script>');
    expect(r.done).toBe(true);
    // one to a javascript: URL (from data): never written as a script that runs it, an error as any other (#274)
    const x = await serverStream("stream", (app) => app.Broken(), (app) => ((app.control.gated = true), (app.breaking.mode = "script")));
    await x.next();
    x.app.gates.breaks();
    const refused = await x.next();
    expect(refused).not.toContain("location.replace");
    expect(refused).not.toContain("alert(1)");
    expect(strip(refused)).toContain("<p>failed: a redirect to a javascript: URL");
    expect(x.done).toBe(true);
  });
});

describe("a streamed boundary that fails with no ErrorBoundary around it (#437)", () => {
  for (const [mode, says] of [["error", "500 Internal Server Error"], ["load", "500 Internal Server Error"], ["missing", "404 Not Found"]] as const)
    test(`${mode}: the status in its place, what is beside it, the data and the client's script still sent; the browser renders it again`, async () => {
      const log = spyOn(console, "error").mockImplementation(() => {});
      const s = await serverStream("stream", (app) => app.Unguarded(), (app) => ((app.control.gated = true), (app.breaking.mode = mode)));
      const shell = (await s.next()) + (await s.next());
      s.app.gates.breaks();
      const failed = await s.next();
      expect(failed).toContain(`<template id="fk-b.0">${says}</template>`);
      s.app.gates.beside();
      const rest = await s.next();
      expect(s.done).toBe(true);
      expect(strip(rest)).toContain("<b>beside data</b>");
      expect(rest.endsWith("<!--end-->")).toBe(true);
      // an Error in the server's log, once; an answer is none
      expect(log.mock.calls.length).toBe(mode === "missing" ? 0 : 1);
      log.mockRestore();
      const root = container();
      root.innerHTML = (shell + failed + rest).replace("<!--start-->", "").replace("<!--end-->", "");
      swapAll(root);
      expect(html(root)).toStartWith(`<main>${says}<div><b>beside data</b></div></main>`);
      // in the browser it does not fail
      stream.breaking.mode = "none";
      stream.control.gated = true;
      const beside = root.querySelector("b");
      hydrated.push(hydrate(() => stream.Unguarded(), root));
      // (its value sent, unless it is the load that failed: loaded there, as any Suspense shows it)
      if (mode === "load") {
        expect(html(root)).toBe("<main><p>loading</p><div><b>beside data</b></div></main>");
        stream.gates.breaks!();
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(html(root)).toBe("<main><p>x</p><div><b>beside data</b></div></main>");
      expect(root.querySelector("b")).toBe(beside);
      stream.control.gated = false;
    });

  test("the ErrorBoundary's fallback fails too: the next one's shows", async () => {
    const s = await serverStream("stream", (app) => app.FallbackFails(), (app) => ((app.control.gated = true), (app.breaking.mode = "error")));
    await s.next();
    s.app.gates.breaks();
    expect(strip(await s.next())).toContain("<p>outer: the fallback broke</p>");
    expect(s.done).toBe(true);
  });

  test("a load that fails with nothing to wait for fails the page, before its start is sent", async () => {
    const { app, server } = await serverBuild("stream");
    expect(server.renderToResponse(() => app.FailsNow(), { client: [] })).rejects.toThrow("at once");
  });
});

describe("a route's load that fails once the page's start is streamed (#437)", () => {
  const get = async (path: string, withError: boolean) => {
    const { app, server } = await serverBuild("layouts");
    app.loads.n = 0;
    const log = spyOn(console, "error").mockImplementation(() => {});
    const res = await app.answer(new Request("http://localhost" + path), server.renderToResponse, withError ? [...app.routes, app.lateError] : app.routes);
    const text = await res.text();
    const logged = log.mock.calls.map((c) => c[0]);
    log.mockRestore();
    return { status: res.status, text, logged, loads: app.loads.n };
  };

  test("the error page in place of the page sent, its title in the head; hydrated, its nodes taken over and no data asked for", async () => {
    for (const [path, says, body] of [["/late/nope", "404 No such post", { message: "No such post" }], ["/late/boom", "500 ", undefined]] as const) {
      const r = await get(path, true);
      expect([r.status, r.loads]).toEqual([200, 1]);
      expect(strip(r.text)).toContain("<i>Loading…</i>");
      // an Error in the log, once; a 404 is not one
      expect(r.logged.map((e) => (e as Error).message)).toEqual(body === undefined ? ["the database is down"] : []);
      // the tags only the page sent had go, the error page's come
      expect(/<template id="fk-o">(.*?)<\/template>/.exec(r.text)![1]).toBe('<title data-fk="title">Late</title>');
      expect(/<template id="fk-n">(.*?)<\/template>/.exec(r.text)![1]).toContain(`<title data-fk="title">Error ${says.slice(0, 3)}</title>`);
      const [, page, , after] = /<template id="fk-p">([^]*)<\/template><script nonce="[^"]+">\((function[^]*?)<\/script>([^]*)$/.exec(r.text)!;
      expect(after).toBe(`<script type="fk/data">${JSON.stringify({ "!": { at: "late-error", status: Number(says.slice(0, 3)), body } })}</script></div><script type="module" src="/client.js"></script></body></html>`);
      const real = globalThis.fetch;
      const asked: unknown[] = [];
      globalThis.fetch = ((url: unknown) => (asked.push(url), new Promise(() => {}))) as unknown as typeof fetch;
      navigate(path, { replace: true });
      try {
        const root = takeOver(page + after!.slice(0, after!.indexOf("</div>")), () => layouts.App(undefined, undefined, [...layouts.routes, layouts.lateError]));
        await new Promise((r) => setTimeout(r, 5));
        expect(html(root)).toBe(`<div class="page"><header><a href="/">blog</a></header><main><section class="late"><p class="error">${says}</p></section></main></div>`);
        expect(asked).toEqual([]);
      } finally {
        // (off the page before the location changes)
        hydrated.pop()?.();
        globalThis.fetch = real;
        navigate("/", { replace: true });
      }
    }
  });

  test("a load that fails with nothing to wait for: the page answers with its status", async () => {
    const r = await get("/late/now", true);
    expect([r.status, r.loads]).toEqual([404, 1]);
    expect(r.text).toContain('<title data-fk="title">Error 404</title>');
    expect(r.text).not.toContain("Loading…");
  });

  test("no error page: the status in place of the page, and no script of the client's to render it again", async () => {
    const r = await get("/late/nope", false);
    expect(r.status).toBe(200);
    expect(r.text).toContain('<template id="fk-p"><h1>404 Not Found</h1></template>');
    expect(r.text).toContain("<title>404 Not Found</title>");
    expect(r.text).toEndWith("</script></div></body></html>");
    expect(r.text).not.toContain("/client.js");
  });

  test("a page whose load does not fail is streamed as before", async () => {
    const r = await get("/late/ok", true);
    expect(strip(r.text)).toContain("<h1>Signals</h1></template>");
    expect(r.text).not.toContain("fk-p");
  });
});

describe("head and status", () => {
  test("renderToResponse: the whole document, its head, the status; a crawler gets it at once", async () => {
    const { app, server } = await serverBuild("heads");
    app.control.gated = false;
    const res = await server.renderToResponse(() => app.Page({ missing: true }), { client: "/client.js", lang: "en", stream: false });
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("text/html");
    const page = await res.text();
    expect(page.startsWith('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport"')).toBe(true);
    expect(page).toContain('<title data-fk="title">Post &amp; co</title><meta data-fk="meta:description" name="description" content="a post"><meta data-fk="meta:late" name="late" content="late"></head><body><div id="app">');
    expect(page.endsWith('</div><script type="module" src="/client.js"></script></body></html>')).toBe(true);
    // a crawler is never streamed: everything, at once
    app.control.gated = true;
    const bot = server.renderToResponse(() => app.Page({}), {
      request: new Request("http://x/", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } }),
      client: "/client.js",
    });
    // it waits for the boundary's data before answering
    await new Promise((r) => setTimeout(r, 10));
    app.control.open();
    const text = await (await bot).text();
    expect(text).toContain('<meta data-fk="meta:late" name="late" content="late"></head>');
    expect(text).not.toContain("fk-b");
  });

  test("a prefix of one's own with no </head>: the status is still the page's, an error and a redirect too (#298)", async () => {
    const { app, server } = await serverBuild("heads");
    for (const prefix of ["<!--start-->", "", "<head></head><!--start-->"]) {
      const get = (then: string) => server.renderToResponse(() => app.Slow({ then }), { prefix, suffix: "<!--end-->" });
      const res = await get("missing");
      expect(res.status).toBe(404);
      const text = (await res.text()).replace(/<!--\$?-->/g, "");
      expect(text.startsWith(prefix + "<p>")).toBe(true);
      expect(text).toContain("here</p>");
      expect(text.endsWith("<!--end-->")).toBe(true);
      const to = await get("redirects");
      expect([to.status, to.headers.get("location")]).toEqual([303, "/login"]);
      expect(get("throws")).rejects.toThrow("broke");
    }
  });

  test("streamed: the head of the first part at once, a boundary's head tags with its content", async () => {
    const { app, server } = await serverBuild("heads");
    app.control.gated = true;
    const res = await server.renderToResponse(() => app.Page({ missing: true }), { client: "/client.js" });
    // the status, from the page's first part
    expect(res.status).toBe(404);
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('<title data-fk="title">Post &amp; co</title>');
    expect(first).not.toContain('name="late"');
    app.control.open();
    let rest = "";
    for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value);
    expect(rest).toContain('<template id="fk-h.0"><meta data-fk="meta:late" name="late" content="late"></template>');
  });

  test("content that failed leaves no head tag, <html> attribute nor status: those from before it are back (#423)", async () => {
    const { app, server } = await serverBuild("heads");
    for (const stream of [false, true]) {
      const get = async (name: string) => {
        const res = await server.renderToResponse(() => app[name](), { client: [], stream });
        const text = await res.text();
        return { status: res.status, start: text.slice(0, text.indexOf("<body>")), body: strip(text.slice(text.indexOf("<body>"))) };
      };
      // the page as if the content had never been there: its tags in their order too
      const page = await get("Failed");
      expect(page.status).toBe(203);
      expect(page.start).toContain('<html lang="en">');
      expect(page.start).toContain('<title data-fk="title">Shop</title>');
      for (const name of ["Fails", "FailsInSuspense", "SuspenseFails", "FailsTwice"]) expect([name, await get(name)]).toEqual([name, page]);
      // the fallback's own stay, and those of what holds around it
      const own = await get("FallbackTags");
      expect(own.status).toBe(503);
      expect(own.start).toContain('<html lang="pt">');
      expect(own.start).toContain('<title data-fk="title">Failed: broke</title><meta data-fk="meta:outer" name="outer" content="1"></head>');
      // content that does not fail: its tags, its attributes, its status
      const holds = await get("Holds");
      expect(holds.status).toBe(404);
      expect(holds.start).toContain('<html lang="fr" class="order">');
      expect(holds.start).toContain('<title data-fk="title">Order 42</title>');
      expect(holds.start).toContain('content="noindex"');
    }
  });

  test("head tags without a key: each kept, in its order, in and out of a Suspense, whole and streamed (#428)", async () => {
    const { app, server } = await serverBuild("heads");
    app.control.gated = false;
    const items = (s: string) => [...s.matchAll(/<meta data-fk itemprop="(\w+)" content="x">/g)].map((m) => m[1]).join(" ");
    for (const stream of [false, true]) {
      const get = async (code: () => unknown) => {
        const page = await (await server.renderToResponse(code, { stream })).text();
        return page.slice(0, page.indexOf("</head>"));
      };
      expect(items(await get(() => app.One()))).toBe("name price");
      // siblings, one in another; those with a key are still one each, the latest's
      const head = await get(() => app.Items());
      expect(items(head)).toBe("a b c d e f g");
      expect(head.match(/<title[^>]*>.*?<\/title>/g)).toEqual(['<title data-fk="title">Inside</title>']);
      expect(head.match(/<meta data-fk="meta:description"[^>]*>/g)).toEqual(['<meta data-fk="meta:description" name="description" content="latest">']);
    }
    // boundaries ready inside one that waits
    const whole = await (await server.renderToResponse(() => app.LateItems(), { stream: false })).text();
    expect(items(whole.slice(0, whole.indexOf("</head>")))).toBe("a b c d e");
    app.control.gated = true;
    const reader = (await server.renderToResponse(() => app.LateItems())).body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(items(first)).toBe("a");
    app.control.open();
    let rest = "";
    for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value);
    expect(items(rest.match(/<template id="fk-h\.0">(.*?)<\/template>/)![1]!)).toBe("b c d e");
  });

  test("hydrated: the server's head tags taken over, the title live", async () => {
    const { app, server } = await serverBuild("heads");
    app.control.gated = false;
    const page = await (await server.renderToResponse(() => app.Page({}), { stream: false })).text();
    const head = page.slice(page.indexOf("<head>") + 6, page.indexOf("</head>"));
    (document.head as any).innerHTML = head;
    const meta = [...(document.head as any).childNodes].find((n: any) => n.getAttribute?.("name") === "description");
    const body = page.slice(page.indexOf('<div id="app">') + 14, page.lastIndexOf("</div>"));
    takeOver(body, () => heads.Page({}));
    expect([...(document.head as any).childNodes].filter((n: any) => n.getAttribute?.("name") === "description")).toEqual([meta]);
    expect(document.title).toBe("Post & co");
    heads.title.value = "Other";
    expect(document.title).toBe("Other & co");
    (document.head as any).innerHTML = "";
  });

  test("a <title> a component puts in an <svg> is the SVG element's own, rendered and hydrated there, not the document's (#192)", async () => {
    document.title = "app";
    const { app, server } = await serverBuild("heads");
    const page = await (await server.renderToResponse(() => app.Svg(), { stream: false })).text();
    const body = page.slice(page.indexOf('<div id="app">') + 14, page.lastIndexOf("</div>"));
    expect(strip(body)).toContain("<div><svg><title>Inner</title></svg><svg><title>Close</title></svg></div>");
    expect(page.slice(0, page.indexOf("</head>"))).not.toContain("Inner");
    const root = takeOver(body, () => heads.Svg());
    expect(document.title).toBe("app");
    const t = root.querySelectorAll("title");
    expect([...t].map((x: any) => [x.namespaceURI, x.textContent])).toEqual([
      ["http://www.w3.org/2000/svg", "Inner"],
      ["http://www.w3.org/2000/svg", "Close"],
    ]);
    // rendered on the client alone too
    const fresh = container();
    hydrated.push(render(() => heads.Svg(), fresh));
    expect(html(fresh)).toBe("<div><svg><title>Inner</title></svg><svg><title>Close</title></svg></div>");
    expect(document.title).toBe("app");
  });
});

test.skipIf(!compiled)("a component's <title> in an <svg> follows its text and its attributes", () => {
  const root = container();
  hydrated.push(render(() => heads.SvgLive(), root));
  const t: any = root.querySelector("title");
  const now = () => [t.textContent, t.getAttribute("id"), t.getAttribute("aria-hidden")];
  expect(now()).toEqual(["Close it", "Close", null]);
  heads.tip.value = "Open";
  expect(now()).toEqual(["Open it", "Open", null]);
  heads.tip.value = null;
  expect(now()).toEqual([" it", null, ""]);
  heads.tip.value = "Close";
});

describe("hydrated: head tags without a key (<meta itemprop>)", () => {
  const items = () => [...(document.head as any).childNodes].map((n: any) => `${n.getAttribute("itemprop")}=${n.getAttribute("content")}`);
  /** The server's page: its head in the document's, after the page's own tag, and its body. */
  async function open(code: (app: any) => any): Promise<{ own: any; tags: any[]; body: string }> {
    const { app, server } = await serverBuild("head-items");
    const own = '<meta itemprop="name" content="Chair">';
    const page = await (await server.renderToResponse(() => code(app), { head: own, client: [], stream: false })).text();
    const at = page.indexOf(own);
    (document.head as any).innerHTML = page.slice(at, page.indexOf("</head>"));
    const [first, ...tags] = [...(document.head as any).childNodes];
    return { own: first, tags, body: page.slice(page.indexOf('<div id="app">') + 14, page.lastIndexOf("</div>")) };
  }
  const reset = () => {
    headItems.price.value = "42";
    headItems.extra.value = false;
    headItems.server.value = headItems.shown.value = true;
  };

  test("the server's taken over, each once, then live and gone with what rendered them; the page's own stays (#431)", async () => {
    reset();
    const { own, tags, body } = await open((app) => app.Page());
    expect(tags.length).toBe(5);
    takeOver(body, () => headItems.Page());
    expect([...(document.head as any).childNodes]).toEqual([own, ...tags]);
    expect(items()).toEqual(["name=Chair", "name=Chair", "image=/a.png", "image=/a.png", "price=42", "server=x"]);
    expect((document.head as any).innerHTML).not.toContain("data-fk");
    headItems.price.value = "43";
    headItems.server.value = false;
    expect(items()).toEqual(["name=Chair", "name=Chair", "image=/a.png", "image=/a.png", "price=43"]);
    hydrated.pop()!();
    expect([...(document.head as any).childNodes]).toEqual([own]);
    (document.head as any).innerHTML = "";
  });

  test("rendered otherwise in the browser (another value, one more, one less): the browser's, none of the server's left (#431)", async () => {
    reset();
    const { own, body } = await open((app) => app.Page());
    headItems.price.value = "browser";
    headItems.extra.value = true;
    headItems.server.value = false;
    const root = container();
    root.innerHTML = body;
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const dispose = hydrate(() => headItems.Page(), root);
    warn.mockRestore();
    expect(items().sort()).toEqual(["extra=x", "image=/a.png", "image=/a.png", "name=Chair", "name=Chair", "price=browser"]);
    dispose();
    expect([...(document.head as any).childNodes]).toEqual([own]);
    (document.head as any).innerHTML = "";
  });

  test("a lazy component's stay until it arrives, then are its own; gone if it goes before (#431)", async () => {
    reset();
    const { own, tags, body } = await open((app) => app.Lazy());
    expect(tags.length).toBe(3);
    headItems.hold.on = true;
    const mount = () => {
      const root = container();
      root.innerHTML = body;
      return hydrate(() => headItems.Lazy(), root);
    };
    const gone = mount();
    expect([...(document.head as any).childNodes]).toEqual([own, ...tags]);
    headItems.shown.value = false;
    await Promise.resolve();
    expect([...(document.head as any).childNodes]).toEqual([own, tags[0]]);
    gone();

    reset();
    const again = await open((app) => app.Lazy());
    const dispose = mount();
    // (its price another in the browser)
    headItems.price.value = "43";
    expect([...(document.head as any).childNodes]).toEqual([again.own, ...again.tags]);
    headItems.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(items()).toEqual(["name=Chair", "name=Chair", "offer=1", "price=43"]);
    expect([...(document.head as any).childNodes].slice(0, 3)).toEqual([again.own, ...again.tags.slice(0, 2)]);
    dispose();
    expect([...(document.head as any).childNodes]).toEqual([again.own]);
    (document.head as any).innerHTML = "";
  });

  test("a streamed boundary's are marked as fk's too, and the script puts them in the head (#431)", async () => {
    const s = await serverStream("head-items", (app) => app.Streamed());
    let page = await s.next();
    while (!s.done) page += await s.next();
    expect(page).toContain('<template id="fk-h.0"><meta data-fk itemprop="late" content="late"></template>');
  });
});

describe("hydrated: the head tags of a lazy component the server rendered (#433)", () => {
  const { shown, dialog, hold, release, fail } = headLazy;
  /** (its data too, Streamed's) */
  const settled = () => new Promise((r) => setTimeout(r, 15));
  /** The document's title, as a browser has it: its element's in the head. */
  const titled = Object.getOwnPropertyDescriptor(document, "title")!;
  const titleOf = () => (document.head as any).querySelector("title");
  beforeEach(() => {
    Object.defineProperty(document, "title", {
      configurable: true,
      get: () => titleOf()?.textContent ?? "",
      set: (v: string) => ((titleOf() ?? document.head.appendChild(document.createElement("title"))).textContent = v),
    });
    shown.value = hold.on = true;
    dialog.value = false;
  });
  let dispose = () => {};
  // (their titles would be under these)
  beforeAll(() => hydrated.splice(0).forEach((u) => u()));
  afterEach(async () => {
    dispose();
    await settled();
    (document.head as any).innerHTML = "";
    Object.defineProperty(document, "title", titled);
  });
  /** What the head has: its title, then its tags. */
  const head = () => [document.title, ...[...(document.head as any).childNodes].filter((n: any) => n.localName !== "title").map((n: any) => n.getAttribute("content") ?? n.getAttribute("href"))];
  const CHAIR = ["chair", "/chair", "chair"];

  /** The server's page `name`, its head after `own` in the document's, hydrated. */
  async function open(name: "Page" | "Layout" | "Left" | "Fails" | "Dialog" | "Nested" | "Streamed" | "Waits" | "Two", own = ""): Promise<void> {
    const { app, server } = await serverBuild("head-lazy");
    const page = await (await server.renderToResponse(() => app[name](), { prefix: `<head>${own}</head><div>`, suffix: "</div>", stream: name === "Streamed" })).text();
    const root = container();
    root.innerHTML = page.slice(page.indexOf("<div>") + 5, page.lastIndexOf("</div>")).replace(/<!--\/?fk-e\d+-->/g, "");
    (document.head as any).innerHTML = page.slice(6, page.indexOf("</head>"));
    if (name === "Streamed") {
      // as the page's own scripts leave it: the boundary's tags in the head, its content in place
      const tags = /<template id="fk-h[^>]*>(.*?)<\/template>/.exec(page)![1]!;
      (document.head as any).innerHTML += tags;
      for (const n of [...root.childNodes]) if (n.nodeName === "SCRIPT" && (n as Element).getAttribute("type") !== "fk/data") (n as Element).remove();
      for (const n of [...root.childNodes]) if (n.nodeName === "TEMPLATE" && (n as Element).id.startsWith("fk-h")) (n as Element).remove();
      swapAll(root);
    }
    dispose = hydrate(() => headLazy[name](), root);
  }

  for (const name of ["Page", "Streamed", "Nested"] as const)
    test(`${name}: taken over once it arrives, gone with it`, async () => {
      await open(name);
      expect(head()).toEqual(CHAIR);
      const before = [...document.head.childNodes];
      for (let i = 0; i < 2; i++) {
        release();
        await settled();
      }
      expect([...document.head.childNodes]).toEqual(before);
      expect(head()).toEqual(CHAIR);
      shown.value = false;
      expect(head()).toEqual([""]);
      // nor back after another with the same
      dialog.value = true;
      expect(head()).toEqual(["dialog", "/dialog", "dialog"]);
      dialog.value = false;
      expect(head()).toEqual([""]);
    });

  test("arrived, and gone before its data is there: its tags go", async () => {
    await open("Waits");
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(head()).toEqual(CHAIR);
    shown.value = false;
    await settled();
    expect(head()).toEqual([""]);
  });

  test("a layout's are back when it goes, and go with the layout", async () => {
    await open("Layout");
    release();
    await settled();
    expect(head()).toEqual(CHAIR);
    shown.value = false;
    expect(head()).toEqual(["shop", "/shop", "shop"]);
    dispose();
    expect(head()).toEqual([""]);
  });

  test("gone before it arrives, or its load failed: its tags go, the page's own stay", async () => {
    const own = '<title>App</title><meta name="author" content="me">';
    await open("Left", own);
    expect(head()).toEqual(["App", "me", "/chair", "chair"]);
    shown.value = false;
    await settled();
    expect(head()).toEqual(["App", "me"]);

    dispose();
    shown.value = true;
    await open("Fails", own);
    fail();
    await settled();
    expect(head()).toEqual(["App", "me"]);
  });

  test("another component with the same tags, before it arrives: takes them over, none back", async () => {
    await open("Dialog");
    dialog.value = true;
    expect(head()).toEqual(["dialog", "/dialog", "dialog"]);
    dialog.value = false;
    expect(head()).toEqual([""]);
    release();
    await settled();
    expect(head()).toEqual(CHAIR);
    shown.value = false;
    expect(head()).toEqual([""]);
  });

  test("one gone while another waits: the other's stay for it", async () => {
    await open("Two");
    expect(head()).toEqual(["stays", "gone", "/stays", "stays"]);
    const [, , ...stays] = [...document.head.childNodes];
    shown.value = false;
    await settled();
    release();
    await settled();
    expect(head()).toEqual(["stays", "/stays", "stays"]);
    expect([...document.head.childNodes].slice(1)).toEqual(stays);
  });
});

describe("<html lang> written in a component", () => {
  test("on the document's <html>: over the lang option, dir=\"rtl\" with a language written right to left", async () => {
    const { app, server } = await serverBuild("html-lang");
    app.lang.value = "en";
    const page = await (await server.renderToResponse(() => app.Page(), { client: [], lang: "he", stream: false })).text();
    expect(page.startsWith('<!doctype html><html lang="en"><head>')).toBe(true);
    app.lang.value = "ar";
    const streamed = await (await server.renderToResponse(() => app.Page(), { client: [] })).text();
    expect(streamed.startsWith('<!doctype html><html lang="ar" dir="rtl"><head>')).toBe(true);
    // a prefix of one's own (renderToString): its <html> too, its other attributes kept
    app.lang.value = "pt-BR";
    const html = await server.renderToString(() => app.Page(), { prefix: '<!doctype html><html class="x"><head></head><body>', suffix: "</body></html>" });
    expect(html.startsWith('<!doctype html><html class="x" lang="pt-BR"><head><title data-fk="title">Page</title></head><body>')).toBe(true);
    // its attributes as written there: escaped once, single quotes and bare values kept (#217)
    const own = await server.renderToString(() => app.Page(), { prefix: `<!doctype html><html data-a="a&amp;b" class='y z' hidden lang=en><head></head><body>`, suffix: "</body></html>" });
    expect(own.startsWith(`<!doctype html><html data-a="a&amp;b" class='y z' hidden lang="pt-BR"><head>`)).toBe(true);
  });

  test("with children: an error that says fk writes the document", async () => {
    const { app, server } = await serverBuild("html-lang");
    expect(server.renderToString(() => app.WithChildren())).rejects.toThrow("fk: <html> takes attributes only (lang, dir…), and this one has children");
  });

  test("hydrated: the document's lang live, and as it was when it goes", async () => {
    const { app, server } = await serverBuild("html-lang");
    app.lang.value = "en";
    const page = await (await server.renderToResponse(() => app.Page(), { client: [], stream: false })).text();
    const html = document.documentElement as any;
    html.setAttribute("lang", "en");
    const body = page.slice(page.indexOf('<div id="app">') + 14, page.lastIndexOf("</div>"));
    htmlLang.lang.value = "en";
    takeOver(body, () => htmlLang.Page());
    expect(html.getAttribute("lang")).toBe("en");
    htmlLang.lang.value = "fa";
    expect(html.getAttribute("lang")).toBe("fa");
    expect(html.getAttribute("dir")).toBe("rtl");
    htmlLang.lang.value = "de";
    expect(html.getAttribute("dir")).toBe(null);
    hydrated.pop()!();
    expect(html.getAttribute("lang")).toBe("en");
    html.removeAttribute("lang");
  });
});

describe("hydration mismatches", () => {
  test("in development, a warning names what differs; the browser's is used", async () => {
    const markup = await serverRender("mismatch", (app) => app.Page());
    // the browser renders other data than the server
    mismatch.label.value = "browser";
    mismatch.flag.value = true;
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => warnings.push(m);
    const root = container();
    root.innerHTML = markup;
    try {
      hydrate(() => mismatch.Page(), root);
    } finally {
      console.warn = warn;
    }
    expect(html(root)).toContain("<p>browser</p>");
    expect(html(root)).toContain("<b>yes</b>");
    expect(warnings.some((w) => w.includes('the text "browser" expected, the text "server" found in <p>: set'))).toBe(true);
    expect(warnings.some((w) => w.includes("<b> expected, <i> found"))).toBe(true);
    // and it stays live
    mismatch.flag.value = false;
    expect(html(root)).toContain("<i>no</i>");
  });

  test("an element where the server wrote another replaces it: the server's is not left in the page (#194)", async () => {
    mismatch.where.client = false;
    const markup = await serverRender("mismatch", (app) => app.Swap());
    mismatch.where.client = true;
    const warn = console.warn;
    const warnings: string[] = [];
    console.warn = (m: string) => warnings.push(m);
    const root = container();
    root.innerHTML = markup;
    try {
      hydrated.push(hydrate(() => mismatch.Swap(), root));
    } finally {
      console.warn = warn;
      mismatch.where.client = false;
    }
    expect(html(root)).toBe("<section><span>client</span><div><em>client</em></div></section>");
    expect(warnings.some((w) => w.includes("<span> expected, <p> found"))).toBe(true);
  });
});

describe("a route's load that fails", () => {
  const req = (path: string) => new Request("http://localhost" + path);
  // a page rendered with no data, answered 200, was the bug
  for (const stream of [true, false]) {
    test(`fails the page, thrown at once or later, and is called once (${stream ? "streamed" : "at once"})`, async () => {
      const { app, server } = await serverBuild("file-routes");
      app.calls.now = app.calls.later = 0;
      // one request per page, as fk's server renders it
      const render = (path: string) => {
        const request = req(path);
        return server.renderToResponse(() => app.App(request), { request, stream });
      };
      expect(render("/now")).rejects.toThrow("not signed in");
      expect(render("/later")).rejects.toThrow("no database");
      await Bun.sleep(20);
      expect(app.calls).toMatchObject({ now: 1, later: 1 });
      // a page reading data.title at once: its first pass fails for the lack of
      // the data, and the page renders once the load ends (it answered 500)
      const direct = await render("/direct");
      expect(direct.status).toBe(200);
      expect(strip(await direct.text())).toContain("<h1>Signals</h1>");
      expect(render("/throws")).rejects.toThrow("a bug");
      const ok = await render("/fine");
      expect(ok.status).toBe(200);
      expect(strip(await ok.text())).toContain("<h1>data ok</h1>");
    });
  }
});

describe("a layout's data, read below it (layoutData)", () => {
  for (const stream of [true, false]) {
    test(`by its key, through a layout with no load; a layout not around throws (${stream ? "streamed" : "at once"})`, async () => {
      const { app, server } = await serverBuild("file-routes");
      const render = (path: string) => {
        const request = new Request("http://localhost" + path);
        return server.renderToResponse(() => app.App(request), { request, stream });
      };
      const member = strip(await (await render("/team/inner/member")).text());
      expect(member).toContain('<section data-team="fk team"><div class="inner"><h1>member of fk team</h1></div></section>');
      expect(render("/team/stray")).rejects.toThrow('layoutData("/elsewhere/layout"): no such layout around this component (around it: /team/layout)');
    });
  }
});

describe("a layout's data in a page's load (parent)", () => {
  for (const stream of [true, false]) {
    test(`typed by its key, the layout's load run once; not above: an error; a redirect: followed (${stream ? "streamed" : "at once"})`, async () => {
      const { app, server } = await serverBuild("file-routes");
      const render = (path: string) => {
        const request = new Request("http://localhost" + path);
        return server.renderToResponse(() => app.App(request), { request, stream });
      };
      app.calls.team = 0;
      const stats = await render("/team/stats");
      expect(strip(await stats.text())).toContain('<section data-team="fk team"><h1>data fk team stats</h1></section>');
      // the layout's own data and the page's parent(): one load
      expect(app.calls.team).toBe(1);
      expect(render("/team/lost")).rejects.toThrow('parent("/guarded/layout"): no such layout above this route (above it: /team/layout)');
      const gate = await render("/gate/inside");
      expect(gate.status).toBe(302);
      expect(gate.headers.get("location")).toBe("/login");
    });
  }
});

describe("a Response a route's load throws or returns", () => {
  for (const stream of [true, false]) {
    test(`is the answer, even under an ErrorBoundary; an Error is the boundary's (${stream ? "streamed" : "at once"})`, async () => {
      const { app, server } = await serverBuild("file-routes");
      const render = (path: string) => {
        const request = new Request("http://localhost" + path);
        return server.renderToResponse(() => app.App(request), { request, stream });
      };
      for (const path of ["/guarded/throws", "/guarded/returns"]) {
        const r = await render(path);
        expect(r.status).toBe(302);
        expect(r.headers.get("location")).toBe("/login");
      }
      const navigates = await render("/guarded/navigates");
      expect(navigates.status).toBe(302);
      expect(navigates.headers.get("location")).toBe("/posts/a%20b");
      // a page that does not read its data: its load's Response or Error all the same
      for (const path of ["/unread/now", "/unread/later"]) {
        const r = await render(path);
        expect(r.status).toBe(404);
        expect(await r.json()).toEqual({ missing: true });
      }
      expect(render("/unread/error")).rejects.toThrow("db down, unread");
      const denied = await render("/guarded/denied");
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ code: "FORBIDDEN" });
      const broken = await render("/guarded/broken");
      expect(broken.status).toBe(200);
      expect(strip(await broken.text())).toContain("<p>caught</p>");
    });
  }
});

describe("a route's load that fails under a layout's ErrorBoundary, no error page (#458)", () => {
  (globalThis as { location?: unknown }).location = window.location;
  const w = window as unknown as { reloaded?: number };
  const tick = () => new Promise((r) => setTimeout(r, 5));
  /** A streamed page once its scripts have run: each template's content in place of what waited for it. */
  const settled = (page: string) => {
    for (const [, id] of page.matchAll(/<script>\$fk[es]\("([^"]+)"\)<\/script>/g)) {
      const name = id!.startsWith(".") ? `fk-b${id}` : `fk-e${id}`;
      const [whole, content] = new RegExp(`<template id="${name}">([^]*?)</template>`).exec(page)!;
      page = page.replace(whole!, "").replace(new RegExp(`<!--${name}-->[^]*?<!--/${name}-->`), () => content!);
    }
    return page.replace(/<script>[^]*?<\/script>/g, "").replace(/<!--\/?fk-e\d+-->/g, "");
  };
  /** The server's page at `path`, hydrated: what it logged, and the data asked for (`answer`: what the server says to that). */
  async function open(path: string, stream: boolean, answer: () => Response) {
    const { app, server } = await serverBuild("caught");
    app.seen.server = true;
    const request = new Request("http://localhost" + path);
    const logged = spyOn(console, "error").mockImplementation(() => {});
    const res = await server.renderToResponse(() => app.App(request), { request, stream, prefix: "", suffix: "" });
    const sent = await res.text();
    const errors = logged.mock.calls.map((c) => (c[0] as Error).message);
    logged.mockRestore();
    const asked: string[] = [];
    const before = hydrated.length;
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => (asked.push(String(url)), answer())) as unknown as typeof fetch;
    navigate(path, { replace: true });
    w.reloaded = 0;
    caught.seen.after = 0;
    const page = settled(sent);
    return { res, sent, page, errors, asked, done: () => (hydrated.splice(before).forEach((u) => u()), (globalThis.fetch = real), navigate("/", { replace: true })) };
  }
  const down = () => new Response("down", { status: 500 });

  for (const stream of [true, false])
    for (const path of ["plain", "inside", "around", "lazy", "nested"].flatMap((l) => ["sync", "later", "unread"].map((p) => `/${l}/${p}`)))
      test(`${path}: the server's fallback stays, its message with it; nothing loaded, no reload (${stream ? "streamed" : "at once"})`, async () => {
        const { res, sent, page, errors, asked, done } = await open(path, stream, down);
        try {
          const message = path.startsWith("/nested") ? "again, db down" : "db down";
          expect(res.status).toBe(200);
          const root = takeOver(page, () => caught.App());
          const shown = `<main><section><p>Failed: ${message}</p><button>0</button><button>again</button></section><em>after</em></main>`;
          expect(html(root)).toBe(shown);
          await tick();
          expect(html(root)).toBe(shown);
          expect([asked, w.reloaded, caught.seen.after]).toEqual([[], 0, 0]);
          // it is live
          fire(root.querySelectorAll("button")[0]!, "click");
          expect(html(root)).toContain("<button>1</button>");
          // the server's log has the error, once; the page's data nothing of it
          expect(errors).toEqual(["db down"]);
          expect(/<script type="fk\/data">.*?<\/script>/.exec(sent)![0]).not.toContain("down");
        } finally {
          done();
        }
      });

  test("reset asks for the data again: a success shows the page, a failure loads the document once", async () => {
    let answer = () => Response.json({ title: "back" });
    const { page, asked, done } = await open("/plain/later", false, () => answer());
    try {
      const again = (root: Element) => fire(root.querySelectorAll("button")[1]!, "click");
      const root = takeOver(page, () => caught.App());
      again(root);
      expect((caught.seen.errors.pop() as Error).message).toBe("fk: a load failed on the server, whose log has its error");
      await tick();
      expect(asked).toEqual(["/plain/later/__fk/plain-later.json"]);
      expect(html(root)).toBe("<main><h2>Title</h2><h1>back</h1><em>after</em></main>");
      expect(w.reloaded).toBe(0);
      hydrated.pop()!();
      answer = down as () => Response;
      again(takeOver(page, () => caught.App()));
      await tick();
      expect([asked.length, w.reloaded]).toEqual([2, 1]);
    } finally {
      done();
    }
  });

  test("a page written without its query, opened with one: the server's fallback stays (#471)", async () => {
    const { page, asked, done } = await open("/plain/later", false, down);
    try {
      navigate("/plain/later?utm=1#top", { replace: true });
      const root = takeOver(page, () => caught.App());
      await tick();
      expect(html(root)).toContain("Failed: db down");
      expect([asked, w.reloaded]).toEqual([[], 0]);
      // another query from there is another page
      navigate("/plain/later?utm=2");
      await tick();
      expect(asked).toEqual(["/plain/later/__fk/plain-later.json?utm=2"]);
    } finally {
      done();
    }
  });

  test("a fallback that failed to hydrate goes with the next page of the layout (#471)", async () => {
    const r = await bounded("/field/own", false);
    try {
      expect(r.shown).toContain("<b>ECONN</b>");
      navigate("/field/fine");
      await tick();
      expect(html(r.root)).toBe("<main><u>before</u><h1>fine</h1><em>after</em></main>");
    } finally {
      r.done();
    }
  });

  test("another page of the layout: it shows in place of the server's fallback, its data asked for once (#471)", async () => {
    const { page, asked, done } = await open("/plain/later", false, () => Response.json({ title: "next" }));
    try {
      const root = takeOver(page, () => caught.App());
      navigate("/plain/later#top");
      expect(html(root)).toContain("Failed: db down");
      navigate("/plain/sync");
      expect(html(root)).toContain("Failed: db down");
      await tick();
      expect(html(root)).toBe("<main><h2>Title</h2><h1>next</h1><em>after</em></main>");
      expect([asked, w.reloaded]).toEqual([["/plain/sync/__fk/plain-sync.json"], 0]);
    } finally {
      done();
    }
  });

  test("a load the browser asks for as it hydrates fails: the document is not loaded again; a navigation's failure loads it, once", async () => {
    const { page, asked, done } = await open("/plain/empty", false, down);
    try {
      takeOver(page, () => caught.App());
      await tick();
      expect([asked, w.reloaded]).toEqual([["/plain/empty/__fk/plain-empty.json"], 0]);
      navigate("/plain/later");
      await tick();
      expect([asked.length, w.reloaded]).toEqual([2, 1]);
    } finally {
      done();
    }
  });

  /** A layout of bounded()'s, its page's load failed: hydrated, what it shows, what it warned of and loaded. */
  async function bounded(path: string, stream: boolean) {
    const o = await open(path, stream, down);
    const warned = spyOn(console, "warn").mockImplementation(() => {});
    const said = spyOn(console, "error").mockImplementation(() => {});
    caught.seen.loads.length = 0;
    try {
      const root = container();
      root.innerHTML = o.page;
      hydrated.push(hydrate(() => caught.App(), root));
      await tick();
      return { root, sent: strip(o.page), shown: html(root), loaded: [...caught.seen.loads, caught.seen.after], asked: o.asked, warned: warned.mock.calls.map(String), said: said.mock.calls.map(String), done: o.done };
    } finally {
      warned.mockRestore();
      said.mockRestore();
    }
  }

  for (const stream of [true, false])
    for (const [w, s] of [["", ""], ["-wait", " around a Suspense"]] as const) {
      const how = `${s} (${stream ? "streamed" : "at once"})`;
      // [layout, what the fallback shows]
      for (const [l, shown] of [
        ["res", "<p>db down<u>own</u></p>"],
        ["lazyres", "<p>Lazy: db down<u>own</u></p>"],
        ["box", "<div>db down (try again)</div>"],
      ] as const)
        test(`${l}: the page's own resource, the fallback's and what follows each keep their data, nothing loaded again${how}`, async () => {
          const r = await bounded(`/${l}${w}/own`, stream);
          try {
            const page = `<main><u>before</u>${shown}<em>after</em></main>`;
            expect(r.sent).toStartWith(page);
            expect(r.shown).toBe(page);
            // (a lazy fallback's code may come once the page is hydrated: it loads its own then)
            expect([r.loaded.filter((n) => l !== "lazyres" || n !== "own"), r.asked, r.warned]).toEqual([[0], [], []]);
          } finally {
            r.done();
          }
        });

      test(`a fallback that needs what only the server's error has stays as sent, the rest of the page live${how}`, async () => {
        const r = await bounded(`/field${w}/own`, stream);
        try {
          expect(r.shown).toBe("<main><u>before</u><p><b>ECONN</b><button>again</button></p><em>after</em></main>");
          expect(r.said.length).toBe(1);
          expect([r.loaded, r.asked]).toEqual([[0], []]);
          navigate("/");
          await tick();
          expect(html(r.root)).toBe("<p>home</p>");
        } finally {
          r.done();
        }
      });

      test(`an empty message stays empty; a signal's text is the browser's${how}`, async () => {
        const r = await bounded(`/box${w}/blank`, stream);
        expect(r.shown).toContain("<div> (try again)</div>");
        r.done();
        const plain = await bounded("/plain/blank", stream);
        expect(plain.shown).toContain("<p>Failed: </p>");
        plain.done();
        caught.zone.value = "browser";
        const live = await bounded(`/live${w}/later`, stream);
        expect(live.sent).toContain("db down in server, server!");
        // (without the compiler, `{zone.value}` is a value read once, not a live text)
        const once = (v: string) => (process.env.FK_COMPILE === "0" ? "server" : v);
        expect(live.shown).toContain(`<p>db down in browser, ${once("browser")}!</p>`);
        caught.zone.value = "later";
        expect(html(live.root)).toContain(`<p>db down in later, ${once("later")}!</p>`);
        live.done();
      });
    }

  test("back at the page first opened, its load failing now: the document is loaded, once", async () => {
    let answer = () => Response.json({ title: "2" });
    const { page, done } = await open("/posts/1", false, () => answer());
    try {
      const root = takeOver(page, () => caught.App());
      expect(html(root)).toBe("<h1>1</h1>");
      navigate("/posts/2");
      await tick();
      expect(html(root)).toBe("<h1>2</h1>");
      answer = down as () => Response;
      navigate("/posts/1");
      await tick();
      expect(w.reloaded).toBe(1);
    } finally {
      done();
    }
  });

  test("an error that is no load's: the browser runs the content, which may work there", async () => {
    const { page, errors, done } = await open("/plain/server-only", false, down);
    const warned = spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(errors).toEqual([]);
      expect(strip(page)).toContain("Failed: not here");
      const root = container();
      root.innerHTML = page;
      hydrated.push(hydrate(() => caught.App(), root));
      expect(html(root)).toContain("<h1>in the browser</h1>");
    } finally {
      warned.mockRestore();
      done();
    }
  });
});


describe("pages inside layouts (fk/routes), hydrated", () => {
  // fk/routes reads the page's location as a global, as in a browser
  (globalThis as { location?: unknown }).location = window.location;
  for (const path of ["/", "/posts/signals"]) {
    test(`${path}: the server's nodes taken over where the layout put them, none created`, async () => {
      const { app, server } = await serverBuild("layouts");
      const request = new Request("http://localhost" + path);
      const res = await server.renderToResponse(() => app.App(request), { request, stream: false, prefix: "", suffix: "" });
      navigate(path, { replace: true });
      const root = takeOver(await res.text(), () => layouts.App());
      // the page in the layout's <main>, once
      const out = html(root);
      expect(out.match(/<h1>/g)).toHaveLength(1);
      // the home link is the page's on / only
      expect(out).toStartWith(`<div class="page"><header><a href="/"${path === "/" ? ' aria-current="page"' : ""}>blog</a></header><main>`);
      expect(out).toMatch(/<main>(<section class="posts">)?(<h1>Posts<\/h1>|<article><h1>Signals<\/h1>)/);
      // the location as the next tests expect it
      navigate("/", { replace: true });
    });
  }

  test("an error page the server rendered (fk's server, with what failed): its nodes taken over in the layout, the page's not created", async () => {
    const { app, server } = await serverBuild("layouts");
    const path = "/posts/nope";
    const request = new Request("http://localhost" + path);
    const failure = { at: "error", status: 404, body: { message: "No such post" } };
    const res = await server.renderToResponse(() => app.App(request, failure), { request, stream: false, prefix: "", suffix: "" });
    expect(res.status).toBe(404);
    navigate(path, { replace: true });
    const root = takeOver(await res.text(), () => layouts.App());
    expect(html(root)).toBe('<div class="page"><header><a href="/">blog</a></header><main><section class="posts"><p class="error">404 No such post</p></section></main></div>');
    navigate("/", { replace: true });
  });
});

// (production trusts the server's markup, with no tag checked: what a wrong place takes over differs)
describe.each(["development", "production"])("a component that writes, while hydrating, what is already shown, in %s (#455)", (mode) => {
  const env = process.env.NODE_ENV;
  const { kept, loads, log, pages } = writes;
  let warn: ReturnType<typeof spyOn>;
  beforeEach(() => {
    process.env.NODE_ENV = mode;
    warn = spyOn(console, "warn").mockImplementation(() => {});
    kept.now = true;
  });
  afterEach(() => {
    kept.now = false;
    warn.mockRestore();
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
  });
  /** The server's page, in a container. */
  const served = async (code: (app: any) => any) => {
    const root = container();
    root.innerHTML = await serverRender("writes", code);
    return root;
  };

  for (const name of Object.keys(pages))
    test(`${name}: as rendered in the browser, the writer's nodes the server's`, async () => {
      const root = await served((app) => app.pages[name]()());
      const last = root.firstChild!.lastChild;
      hydrated.push(hydrate(pages[name]!(), root));
      const made = container();
      hydrated.push(render(pages[name]!(), made));
      expect(html(root)).toBe(html(made));
      expect(root.firstChild!.lastChild).toBe(last);
      expect(warn).not.toHaveBeenCalled();
    });

  test("what a write shows loads its own resource, and takes no value the server sent another", async () => {
    loads.n = 0;
    const root = await served((app) => app.Resources());
    hydrated.push(hydrate(writes.Resources, root));
    await new Promise((r) => setTimeout(r));
    expect(html(root)).toBe("<main><i>branch</i><i>text</i><b>Cart</b><i>own</i></main>");
    expect(loads.n).toBe(2);
  });

  test("the effects of a write run before hydrate() returns, onMount after", async () => {
    const root = await served((app) => app.Order());
    log.length = 0;
    hydrated.push(hydrate(writes.Order, root));
    expect(log).toEqual(["effect false", "effect true"]);
    expect(html(root)).toBe("<main><u>Saved</u><b>Cart</b></main>");
    await Promise.resolve();
    expect(log).toEqual(["effect false", "effect true", "mounted true"]);
  });

  test("an error in the middle: thrown by hydrate(), what was written before it shown", async () => {
    const root = await served((app) => app.Throws());
    writes.saved.value = false;
    expect(() => hydrate(writes.Throws, root)).toThrow("no data");
    expect(html(root)).toBe("<main><u>Saved</u><b>Cart</b><p>end</p></main>");
    // and hydration is over: what is rendered next is created
    const made = container();
    render(() => <p>new</p>, made)();
    expect(html(made)).toBe("");
  });
});

test("a lazy component taken over after the page hydrated, that writes what it shows (#455)", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const { kept } = writes;
  try {
    const root = container();
    root.innerHTML = await serverRender("writes", (app) => app.Late());
    const figure = root.querySelector("figure");
    kept.now = true;
    hydrated.push(hydrate(writes.Late, root));
    expect(html(root)).toBe("<main><figure><i>Not saved</i>a t<b>Cart</b><p>end</p></figure><p>after</p></main>");
    writes.release();
    await new Promise((r) => setTimeout(r));
    expect(html(root)).toBe("<main><figure><u>Saved</u><u>el</u> t<b>Cart</b><p>end</p></figure><p>after</p></main>");
    expect(root.querySelector("figure")).toBe(figure);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    kept.now = false;
    warn.mockRestore();
  }
});

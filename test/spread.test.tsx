// Spread props stay live (compiled only: through the runtime, Bun's JSX
// spreads the props object, which reads every getter once).
import { container, fire, document } from "./dom-shim";
import { describe, expect, spyOn, test } from "bun:test";
import { batch, Dynamic, For, Match, memo, render, signal, store, Switch } from "fk";
import { VirtualList } from "fk/virtual";

const compiled = process.env.FK_COMPILE !== "0";
const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

describe.skipIf(!compiled)("spread props", () => {
  test("on an element: live props stay live, later props win", () => {
    const root = container();
    const title = signal("a");
    function Field(props: { title?: string; id?: string }) {
      return <input {...props} id="fixed" />;
    }
    render(<Field title={title.value} id="ignored" />, root);
    expect(html(root)).toBe('<input title="a" id="fixed"></input>');
    title.value = "b";
    expect(html(root)).toBe('<input title="b" id="fixed"></input>');
  });

  test("an earlier prop is overridden by the spread", () => {
    const root = container();
    const props: Record<string, string> = { class: "from-spread" };
    render(<p class="written" {...props}>x</p>, root);
    expect(html(root)).toBe('<p class="from-spread">x</p>');
  });

  test("events, ref and children through a spread", () => {
    const root = container();
    let clicks = 0;
    let el = null as Element | null;
    const label = signal("go");
    function Button(props: { onClick: () => void; ref: (e: Element) => void; children?: any }) {
      return <button {...props} />;
    }
    render(
      <Button onClick={() => clicks++} ref={(e) => (el = e)}>
        {label.value}
      </Button>,
      root,
    );
    expect(html(root)).toBe("<button>go</button>");
    expect(el).toBe(root.firstChild as Element);
    fire(root.firstChild!, "click");
    expect(clicks).toBe(1);
    label.value = "went";
    expect(html(root)).toBe("<button>went</button>");
  });

  test("JSX children win over a spread's children", () => {
    const root = container();
    const props = { children: "from props" };
    render(<div {...props}>written</div>, root);
    expect(html(root)).toBe("<div>written</div>");
  });

  test("on a component: getters forwarded, later props win", () => {
    const root = container();
    const n = signal(1);
    function Show2(props: { n: number; label: string }) {
      return (
        <b>
          {props.label}:{props.n}
        </b>
      );
    }
    function Wrapper(props: { n: number }) {
      return <Show2 label="x" {...props} />;
    }
    render(<Wrapper n={n.value} />, root);
    expect(html(root)).toBe("<b>x:1</b>");
    n.value = 2;
    expect(html(root)).toBe("<b>x:2</b>");
    const over = container();
    render(<Show2 {...{ label: "a", n: 0 }} label="b" />, over);
    expect(html(over)).toBe("<b>b:0</b>");
  });
});

describe.skipIf(!compiled)("text-only tags", () => {
  test("a title with text and a live part (the document's); a textarea's value", () => {
    const root = container();
    const page = signal("home");
    const text = signal("a");
    const dispose = render(
      <div>
        <title>App - {() => page.value}</title>
        <textarea value={text.value} />
      </div>,
      root,
    );
    // a <title> goes to the document's head (see head.test.tsx)
    expect(html(root)).toBe("<div><textarea>a</textarea></div>");
    expect(document.title).toBe("App - home");
    page.value = "about";
    expect(document.title).toBe("App - about");
    const ta = root.firstChild!.lastChild as unknown as { value: string };
    expect(ta.value).toBe("a");
    text.value = "b";
    expect(ta.value).toBe("b");
    // (its title out of the document's head: another test's comes after)
    dispose();
  });
});

describe.skipIf(!compiled)("spread children", () => {
  test("{...items} shows the items, live", () => {
    const root = container();
    const items = signal(["a", "b"]);
    render(<p>{...items.value}</p>, root);
    expect(html(root)).toBe("<p>ab</p>");
    items.value = ["c"];
    expect(html(root)).toBe("<p>c</p>");
  });
});

describe.skipIf(!compiled)("...rest props", () => {
  test("the other props stay live and can be spread", () => {
    const root = container();
    const title = signal("t1");
    const label = signal("x");
    function Input({ label, ...rest }: { label: string; title: string; id: string }) {
      return (
        <label>
          {label}
          <input {...rest} />
        </label>
      );
    }
    render(<Input label={label.value} title={title.value} id="i" />, root);
    expect(html(root)).toBe('<label>x<input title="t1" id="i"></input></label>');
    title.value = "t2";
    label.value = "y";
    expect(html(root)).toBe('<label>y<input title="t2" id="i"></input></label>');
  });

  test("rest leaves out the named props and keeps the read lazy", () => {
    let reads = 0;
    let seen: string[] = [];
    function C({ a, ...rest }: { a: number; b: number; c: number }) {
      seen = Object.keys(rest);
      return <i>{a}</i>;
    }
    render(
      <C
        a={1}
        b={(reads++, 2)}
        c={3}
      />,
      container(),
    );
    expect(seen).toEqual(["b", "c"]);
    expect(reads).toBe(0);
  });
});

describe.skipIf(!compiled)("a spread of an expression is live (#422)", () => {
  const Kid = (p: any) => <u>{p.v ?? "none"}</u>;
  /** What `code` shows, before and after `change`. */
  const shown = (code: () => any, change: () => void) => {
    const root = container();
    render(code, root);
    const before = html(root);
    change();
    return [before, html(root)];
  };

  test("a condition, an object of live values, a prop that holds one, on an element and on a component", () => {
    const on = signal(false);
    const label = signal("a");
    const Item = (p: { on: boolean; label: string; attrs: object }) => (
      <>
        <a {...(p.on ? { "aria-current": "page" } : {})}>1</a>
        <b {...{ title: p.label }}>2</b>
        <i {...p.attrs}>3</i>
        <Kid {...(p.on ? { v: p.label } : {})} />
      </>
    );
    const [before, after] = shown(
      () => <Item on={on.value} label={label.value} attrs={{ title: label.value }} />,
      () => batch(() => ((on.value = true), (label.value = "b"))),
    );
    expect(before).toBe('<a>1</a><b title="a">2</b><i title="a">3</i><u>none</u>');
    expect(after).toBe('<a aria-current="page">1</a><b title="b">2</b><i title="b">3</i><u>b</u>');
  });

  test("&&, a memo's object, a function's, a destructured prop, a store in a prop changed for another", () => {
    const on = signal(false);
    const title = signal("a");
    const attrs = memo(() => ({ title: title.value }));
    const given = () => ({ title: title.value });
    const from = signal(store({ title: "a" }));
    const Own = ({ attrs }: { attrs: object }) => <i {...attrs} />;
    const [before, after] = shown(
      () => (
        <p>
          <a {...(on.value && { id: "x" })} />
          <b {...attrs.value} />
          <s {...given()} />
          <Own attrs={{ title: title.value }} />
          <Own attrs={from.value} />
        </p>
      ),
      () => ((on.value = true), (title.value = "b"), (from.value = store({ title: "c" })), (from.value.title = "d")),
    );
    expect(before).toBe('<p><a></a><b title="a"></b><s title="a"></s><i title="a"></i><i title="a"></i></p>');
    expect(after).toBe('<p><a id="x"></a><b title="b"></b><s title="b"></s><i title="b"></i><i title="d"></i></p>');
  });

  test("in rows and in a live branch, their elements kept", () => {
    const on = signal(false);
    const list = signal([1, 2]);
    const root = container();
    render(
      <div>
        {list.value.map((n) => <i {...(on.value ? { id: "r" + n } : {})}>{n}</i>)}
        {list.value.length > 1 ? <Kid {...(on.value ? { v: "x" } : {})} /> : null}
      </div>,
      root,
    );
    const before = [...root.firstChild!.childNodes].filter((n) => n.nodeType === 1);
    on.value = true;
    expect(html(root)).toBe('<div><i id="r1">1</i><i id="r2">2</i><u>x</u></div>');
    expect([...root.firstChild!.childNodes].filter((n) => n.nodeType === 1)).toEqual(before);
  });

  test("a key gone: removed, or as an earlier source has it; there and undefined, it is unset; one written after wins", () => {
    const step = signal(0);
    const root = container();
    render(<a title="base" {...[{}, { title: "x", id: "i", lang: "fr" }, { title: undefined }, {}][step.value]} lang="pt" />, root);
    const seen = [html(root)];
    for (const n of [1, 2, 3]) {
      step.value = n;
      seen.push(html(root));
    }
    expect(seen).toEqual([
      '<a title="base" lang="pt"></a>',
      '<a title="x" lang="pt" id="i"></a>',
      '<a lang="pt"></a>',
      '<a lang="pt" title="base"></a>',
    ]);
  });

  test("properties, class and style: back to what they were, a string after an object and an object after a string", () => {
    const step = signal(0);
    const root = container();
    const values = [{}, { class: "a b", style: "color:red", checked: true }, { class: { c: true, d: false }, style: { width: "1px" } }, {}];
    render(<input type="checkbox" class="base" {...values[step.value]} />, root);
    const el = root.firstChild as any;
    const seen = [];
    for (const n of [0, 1, 2, 3]) {
      step.value = n;
      seen.push([el.className, el.style.color ?? "", el.style.width ?? "", !!el.checked]);
    }
    expect(seen).toEqual([
      ["base", "", "", false],
      ["a b", "red", "", true],
      ["c", "", "1px", false],
      ["base", "", "", false],
    ]);
  });

  test("on a component: a key that comes later is read, listed and `in` its props; gone, an earlier one is back", () => {
    const on = signal(false);
    let props = {} as any;
    const has = [] as boolean[];
    const C = (p: any) => {
      props = p;
      return <b title={String("v" in p)}>{p.v}</b>;
    };
    const root = container();
    render(<C w={1} {...(on.value ? { v: "x", w: 2 } : {})} z={3} />, root);
    const state = () => (has.push("v" in props), [html(root), Object.keys(props), { ...props }]);
    expect(state()).toEqual(['<b title="false"></b>', ["w", "z"], { w: 1, z: 3 }]);
    on.value = true;
    expect(state()).toEqual(['<b title="true">x</b>', ["w", "v", "z"], { w: 2, v: "x", z: 3 }]);
    on.value = false;
    expect(state()).toEqual(['<b title="false"></b>', ["w", "z"], { w: 1, z: 3 }]);
    expect(has).toEqual([false, true, false]);
  });

  test("given on: {...p}, {...rest}, beside others, through Dynamic, a key that comes later too", () => {
    const on = signal(false);
    const All = (p: any) => <a {...p} />;
    const Rest = ({ own, ...rest }: any) => <b {...rest} lang={own} />;
    const Twice = ({ own, ...rest }: any) => <Rest own="en" {...rest} />;
    const Tag = (p: any) => <Dynamic component="s" {...p} />;
    const extra = () => (on.value ? { title: "t", own: "o", id: "i" } : {});
    const [before, after] = shown(
      () => (
        <p>
          <All {...extra()} />
          <Rest {...extra()} />
          <Twice {...extra()} />
          <Rest {...extra()} own="last" />
          <Dynamic component="i" {...extra()} />
          <Dynamic component={Rest} {...extra()} />
          <Tag {...extra()} />
        </p>
      ),
      () => (on.value = true),
    );
    expect(before).toBe('<p><a></a><b></b><b lang="en"></b><b lang="last"></b><i></i><b></b><s></s></p>');
    expect(after).toBe(
      '<p><a title="t" own="o" id="i"></a><b lang="o" title="t" id="i"></b><b lang="en" title="t" id="i"></b><b lang="last" title="t" id="i"></b><i title="t" own="o" id="i"></i><b lang="o" title="t" id="i"></b><s title="t" own="o" id="i"></s></p>',
    );
  });

  test("a signal or a function as a value is read, in a class or a style too", () => {
    const on = signal(false);
    const text = signal("a");
    const [before, after] = shown(
      () => (
        <p>
          <a {...(on.value ? { title: text, id: () => text.value + "!" } : { title: text })} />
          <b {...(on.value ? {} : { class: { x: () => text.value === "b", y: true }, style: { color: text } })} />
        </p>
      ),
      () => (text.value = "b"),
    );
    expect(before).toBe('<p><a title="a"></a><b class="y" style="color: a;"></b></p>');
    expect(after).toBe('<p><a title="b"></a><b class="x y" style="color: b;"></b></p>');
  });

  test("a handler is one listener, calling what the spread gives as the event comes; a ref is called once", () => {
    const n = signal(0);
    const log: string[] = [];
    const root = container();
    const refs: unknown[] = [];
    render(
      <button
        {...(n.value < 3
          ? { title: String(n.value), ref: (el: Element) => refs.push(el), onClick: () => log.push("click" + n.value), onMouseEnter: () => log.push("enter" + n.value) }
          : {})}
      />,
      root,
    );
    const el = root.firstChild as any;
    const added = spyOn(el, "addEventListener");
    for (const v of [1, 2, 3]) {
      fire(el, "click");
      fire(el, "mouseenter");
      n.value = v;
    }
    // gone: nothing is called
    fire(el, "click");
    fire(el, "mouseenter");
    expect(log).toEqual(["click0", "enter0", "click1", "enter1", "click2", "enter2"]);
    expect(added).not.toHaveBeenCalled();
    expect(refs).toEqual([el]);
  });

  test("a handler and a ref that come later", () => {
    const on = signal(false);
    let clicks = 0;
    let el: Element | null = null;
    const root = container();
    render(<button {...(on.value ? { onClick: () => clicks++, ref: (e: Element) => (el = e) } : {})} />, root);
    fire(root.firstChild!, "click");
    expect([clicks, el]).toEqual([0, null]);
    on.value = true;
    fire(root.firstChild!, "click");
    expect(clicks).toBe(1);
    expect(el as unknown).toBe(root.firstChild);
  });

  test("children are made again only as they change, not as another key does", () => {
    const busy = signal(false);
    const text = signal("a");
    let made = 0;
    const Icon = () => (made++, (<i>{text.value}</i>));
    const Button = (p: any) => <button {...p} {...(busy.value ? { "aria-busy": "true" } : {})} />;
    const Box = (p: any) => <div>{p.children}</div>;
    const Forward = (p: any) => <Box {...p} {...(busy.value ? { id: "x" } : {})} />;
    const root = container();
    render(
      <>
        <Button>
          <Icon />
          {text.value}
        </Button>
        <Forward>
          <Icon />
        </Forward>
        <p {...{ title: String(busy.value), children: "own" }}>
          <Icon />
        </p>
      </>,
      root,
    );
    busy.value = true;
    text.value = "b";
    expect(html(root)).toBe('<button aria-busy="true"><i>b</i>b</button><div><i>b</i></div><p title="true"><i>b</i></p>');
    expect(made).toBe(3);
  });

  test("a key whose value did not change is not written again: what was typed stays", () => {
    const title = signal("a");
    const root = container();
    render(<input {...{ value: "x", title: title.value }} />, root);
    const input = root.firstChild as HTMLInputElement;
    input.value = "typed";
    title.value = "b";
    expect([input.value, input.getAttribute("title")]).toEqual(["typed", "b"]);
  });

  test("what a spread may not set is left out on every change", () => {
    const on = signal(false);
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const root = container();
    try {
      render(
        <div>
          <a {...(on.value ? { href: "javascript:alert(1)", onclick: "alert(2)" } : { href: "/a" })} />
          <div {...(on.value ? { innerHTML: "<b>x</b>" } : {})} />
          <iframe {...(on.value ? { srcdoc: "<b>x</b>" } : {})} />
        </div>,
        root,
      );
      expect(html(root)).toBe('<div><a href="/a"></a><div></div><iframe></iframe></div>');
      on.value = true;
      expect(html(root)).toBe("<div><a></a><div></div><iframe></iframe></div>");
      expect(warn).toHaveBeenCalledTimes(4);
    } finally {
      warn.mockRestore();
    }
  });

  test("what is written beside one keeps its form: a Match's callback, a list's row, a component's attribute", () => {
    const on = signal(false);
    const view = signal("a");
    const Tab = (p: any) => <button {...p} />;
    const [before, after] = shown(
      () => (
        <div>
          <Switch>
            <Match {...(on.value ? { when: "y" } : { when: "x" })}>{(v: string) => <b>{v}</b>}</Match>
          </Switch>
          <For {...(on.value ? { each: [1, 2] } : { each: [1] })}>{(n: any) => <i>{n}</i>}</For>
          <Tab tab={view} value="a" {...(on.value ? { title: "t" } : {})} />
        </div>
      ),
      () => (on.value = true),
    );
    expect(before).toContain("<div><b>x</b><i>1</i><button");
    expect(after).toContain("<div><b>y</b><i>1</i><i>2</i><button");
    expect(after).toMatch(/<button[^>]* role="tab"[^>]* title="t"/);
    expect(after).not.toContain(' tab="');
  });

  test("a VirtualList's handler from one", () => {
    const on = signal(true);
    let clicks = 0;
    const root = container();
    render(
      <VirtualList each={[1]} rowHeight={10} height={50} {...(on.value ? { onClick: () => clicks++ } : {})}>
        {(n: any) => <p>{n}</p>}
      </VirtualList>,
      root,
    );
    fire(root.firstChild!, "click");
    expect(clicks).toBe(1);
  });

  test("a store's key added later, beside one; an object changed in place and written again", () => {
    const on = signal(false);
    const state = store<Record<string, string>>({ title: "a" });
    const same: Record<string, string> = { id: "a" };
    const again = signal(same, { equals: false });
    const root = container();
    render(
      <p>
        <a {...state} {...(on.value ? { lang: "en" } : {})} />
        <b {...again.value} />
      </p>,
      root,
    );
    state.title = "b";
    state.id = "new";
    same.id = "b";
    again.value = same;
    expect(html(root)).toBe('<p><a title="b" id="new"></a><b id="b"></b></p>');
  });

  test("disposed with what shows it", () => {
    const shows = signal(true);
    const on = signal(false);
    let runs = 0;
    const root = container();
    render(<div>{shows.value ? <Kid {...(runs++, on.value ? { v: 1 } : {})} /> : null}</div>, root);
    shows.value = false;
    const before = runs;
    on.value = true;
    expect(runs).toBe(before);
  });
});

// Runs in both modes (compiled by test/preload.ts, or FK_COMPILE=0): the same
// JSX must produce the same DOM through templates and through the runtime.
import { container, document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { For, memo, render, signal, store } from "fk";
import { FkElement, FkTemplate } from "fk/internal";

const compiled = process.env.FK_COMPILE !== "0";
const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

describe(`JSX (${compiled ? "compiled" : "runtime"})`, () => {
  test("the right path is in use", () => {
    const el = <div>x</div>;
    expect(el instanceof (compiled ? FkTemplate : FkElement)).toBe(true);
  });

  test("static markup, attributes and entities", () => {
    const root = container();
    render(
      <section class="a" data-x="1">
        <label for="i" class="l">Name &amp; age</label>
        <input id="i" disabled />
      </section>,
      root,
    );
    expect(html(root)).toBe('<section class="a" data-x="1"><label for="i" class="l">Name & age</label><input id="i" disabled></input></section>');
  });

  test("true/false on an enumerated attribute is its word, not \"\" (draggable, aria-*, translate)", () => {
    const root = container();
    const open = signal(true);
    render(<div draggable={true} spellcheck={false} translate={true} aria-expanded={() => open.value} hidden={true} contenteditable>x</div>, root);
    const el = root.firstChild as Element;
    expect([el.getAttribute("draggable"), el.getAttribute("spellcheck"), el.getAttribute("translate"), el.getAttribute("aria-expanded"), el.getAttribute("hidden"), el.getAttribute("contenteditable")]).toEqual(["true", "false", "yes", "true", "", "true"]);
    open.value = false;
    expect(el.getAttribute("aria-expanded")).toBe("false");
  });

  test("a media element's volume, rates, pitch and time are set as properties (HTML has no attribute for them)", () => {
    const root = container();
    const volume = signal<number | null>(0.3);
    const rate = signal<number | null>(1.5);
    const time = signal<number | null>(2);
    render(
      <>
        <audio src="/a.mp3" volume={() => volume.value} playbackRate={() => rate.value} defaultPlaybackRate={2} preservesPitch={false} currentTime={() => time.value} />
        <video {...{ volume: 0.5, playbackRate: 0.5 }} />
      </>,
      root,
    );
    const [a, v] = [...root.childNodes].filter((n: any) => n.nodeType === 1) as any[];
    expect([a.volume, a.playbackRate, a.defaultPlaybackRate, a.preservesPitch, a.currentTime]).toEqual([0.3, 1.5, 2, false, 2]);
    expect([v.volume, v.playbackRate]).toEqual([0.5, 0.5]);
    for (const n of ["volume", "playbackrate", "defaultplaybackrate", "preservespitch", "currenttime"]) {
      expect(a.hasAttribute(n)).toBe(false);
      expect(v.hasAttribute(n)).toBe(false);
    }
    volume.value = 0.8;
    rate.value = 0.5;
    time.value = 7;
    expect([a.volume, a.playbackRate, a.currentTime]).toEqual([0.8, 0.5, 7]);
    // null: as the element starts (volume and rate 1), and no seek
    volume.value = null;
    rate.value = null;
    time.value = null;
    expect([a.volume, a.playbackRate, a.currentTime]).toEqual([1, 1, 7]);
  });

  test("dynamic attributes, text and siblings stay reactive", () => {
    const root = container();
    const n = signal(1);
    render(
      <p title={() => `t${n.value}`}>
        a {n} b {() => n.value * 2}
      </p>,
      root,
    );
    n.value = 2;
    expect(html(root)).toBe('<p title="t2">a 2 b 4</p>');
  });

  test("a read in JSX is live when compiled, read once by the runtime", () => {
    const root = container();
    const n = signal(1);
    let runs = 0;
    render(<div>{() => (runs++, <span>{n.value}</span>)}</div>, root);
    n.value = 2;
    expect(html(root)).toBe("<div><span>2</span></div>");
    // compiled, `{n.value}` is its own binding: the outer function never re-runs;
    // through the runtime it is read once, so the outer function re-runs instead
    expect(runs).toBe(compiled ? 1 : 2);
  });

  test("events, classes and attributes behave the same", () => {
    const root = container();
    const on = signal(false);
    const log: string[] = [];
    const maybe: any = undefined;
    render(
      <div>
        <button class={() => (on.value ? "on" : "off")} onClick={() => on.value = !on.value} title={() => String(on.value)}>
          b
        </button>
        <span onClick={maybe} onMouseEnter={() => log.push("enter")} on:custom={() => log.push("custom")} />
        <svg class={() => (on.value ? "s-on" : "s-off")} />
      </div>,
      root,
    );
    const [button, span, svg] = (root.firstChild as any).childNodes;
    fire(button, "click");
    fire(span, "click"); // no handler: nothing happens
    fire(span, "mouseenter");
    fire(span, "custom");
    expect(button.className).toBe("on");
    expect(button.getAttribute("title")).toBe("true");
    expect(svg.getAttribute("class")).toBe("s-on");
    expect(log).toEqual(["enter", "custom"]);
  });

  test("an only child switches between text, nothing and elements", () => {
    const root = container();
    const v = signal<any>("a");
    render(<p>{v}</p>, root);
    expect(html(root)).toBe("<p>a</p>");
    v.value = null;
    expect(html(root)).toBe("<p></p>");
    v.value = <b>x</b>;
    expect(html(root)).toBe("<p><b>x</b></p>");
    v.value = 5;
    expect(html(root)).toBe("<p>5</p>");
    const empty = container();
    render(<p>{null}</p>, empty);
    expect(html(empty)).toBe("<p></p>");
    const el = container();
    render(<p>{<i>static</i>}</p>, el);
    expect(html(el)).toBe("<p><i>static</i></p>");
  });

  test("a binding on a signal keeps tracking when the value stops being primitive", () => {
    const root = container();
    const s = signal<any>("a");
    const n = signal(1);
    render(<p>{s}</p>, root);
    s.value = "b";
    expect(html(root)).toBe("<p>b</p>");
    s.value = () => `n=${n.value}`; // now a getter: its reads must be tracked
    expect(html(root)).toBe("<p>n=1</p>");
    n.value = 2;
    expect(html(root)).toBe("<p>n=2</p>");
    s.value = <b>bold</b>;
    expect(html(root)).toBe("<p><b>bold</b></p>");
    s.value = 7;
    expect(html(root)).toBe("<p>7</p>");
    n.value = 3; // no longer a dependency
    expect(html(root)).toBe("<p>7</p>");
  });

  test("a binding on a memo updates after the memo", () => {
    const root = container();
    const a = signal(2);
    const double = memo(() => a.value * 2);
    render(<p title={double}>{double}</p>, root);
    a.value = 5;
    expect(html(root)).toBe('<p title="10">10</p>');
  });

  test("refs run after their children, deepest first", () => {
    const order: string[] = [];
    render(
      <div ref={() => order.push("div")}>
        <span ref={() => order.push("span")}>
          <b ref={() => order.push("b")} />
        </span>
        <i ref={() => order.push("i")} />
      </div>,
      container(),
    );
    expect(order).toEqual(["b", "span", "i", "div"]);
  });

  test("a void element's ref runs (#2)", () => {
    const got: Element[] = [];
    const root = container();
    render(<div><input ref={(el) => got.push(el)} /><img ref={(el) => got.push(el)} /></div>, root);
    expect(got.map((el) => el.nodeName)).toEqual(["INPUT", "IMG"]);
  });

  test("a ref gets an element of the page's document: its URLs resolved before it is in the page", () => {
    const got: string[] = [];
    const root = container();
    render(<div><a href="/docs/x?q=1" ref={(a) => got.push(a.pathname, String(a.ownerDocument === (document as unknown)))} /></div>, root);
    expect(got).toEqual(["/docs/x", "true"]);
  });

  test("destructured props beside a label, a method of the same name and a spread render as without the compiler (#41)", () => {
    const Box = ({ style, close }: { style: { margin: string }; close: string }) => {
      const api = { close() { return "api"; } };
      const s = { ...style, color: "red" };
      let found = "";
      close: for (const c of ["a", "b"]) {
        found = c;
        break close;
      }
      return <p title={s.color}>{s.margin}|{api.close()}|{close}|{found}</p>;
    };
    const root = container();
    render(<Box style={{ margin: "1px" }} close="prop" />, root);
    expect(html(root)).toBe('<p title="red">1px|api|prop|a</p>');
  });

  test("a tab inside a line of text is kept, as Bun's JSX keeps it; lines are trimmed of tabs where they break", () => {
    const root = container();
    render(
      () => (
        <div>
          <pre>a	b</pre>
          <pre>	c	d	
		e</pre>
          <p>{"f"}	{"g"}</p>
        </div>
      ),
      root,
    );
    expect(html(root)).toBe("<div><pre>a\tb</pre><pre>\tc\td e</pre><p>f\tg</p></div>");
  });

  test("a table's rows in a <tbody>: the same tree from a template and from HTML (#36)", () => {
    const root = container();
    render(
      <table>
        <tbody>
          <tr>
            <td>cell</td>
          </tr>
        </tbody>
      </table>,
      root,
    );
    expect(html(root)).toBe("<table><tbody><tr><td>cell</td></tr></tbody></table>");
  });

  test("ambiguous tags take the namespace of where they render", () => {
    const Link = () => <a href="#">x</a>;
    const root = container();
    render(
      <div>
        <Link />
        <svg>
          <Link />
        </svg>
      </div>,
      root,
    );
    const div = root.firstChild as any;
    expect(div.firstChild.namespaceURI).not.toBe("http://www.w3.org/2000/svg");
    expect(div.lastChild.firstChild.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });
  test("an optional .map over a live list ({items?.map(…)}) renders its rows, none while it is undefined (#154)", () => {
    const root = container();
    const items = signal<string[] | undefined>(undefined);
    const props: { items?: string[] } = { items: ["p"] };
    render(
      <div>
        <ul>{items.value?.map((x) => <li>{x}</li>)}</ul>
        <ol>{props.items?.map((x) => <li>{x}</li>)}</ol>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><ul></ul><ol><li>p</li></ol></div>");
    // (without the compiler a child read once: a function of its own is live)
    if (!compiled) return;
    items.value = ["a", "b"];
    expect(html(root)).toBe("<div><ul><li>a</li><li>b</li></ul><ol><li>p</li></ol></div>");
  });
  test("a destructured prop used as a tag (({ icon: Icon }) => <Icon />, <Tag.Item />) renders that component (#153)", () => {
    const root = container();
    const Star = (p: { children?: any }) => <i>*{p.children}</i>;
    const Kit = { Item: (p: { children?: any }) => <b>{p.children}</b> };
    const Btn = ({ icon: Icon, as: Tag, label }: { icon: typeof Star; as: typeof Kit; label: string }) => (
      <button>
        <Icon />
        {label}
        <Tag.Item>x</Tag.Item>
      </button>
    );
    render(<Btn icon={Star} as={Kit} label="go" />, root);
    expect(html(root)).toBe("<button><i>*</i>go<b>x</b></button>");
  });
  test("a ternary or && with JSX in a handler (onClick, ref) runs as written, not as a rendered branch (#152)", () => {
    const root = container();
    const calls: string[] = [];
    const Dialog = () => <dialog />;
    let open = false;
    const show = (x: unknown) => calls.push(x === null ? "none" : "show");
    const close = () => calls.push("close");
    const setup = (el: Element, tip: unknown) => calls.push(`setup ${el.nodeName} ${tip !== undefined}`);
    render(
      <button
        onClick={() => (open ? close() : show(<Dialog />))}
        onKeyDown={(e: KeyboardEvent) => {
          return e.key === "x" ? close() : show(<Dialog />);
        }}
        ref={(el) => el && setup(el, <Dialog />)}
      >
        x
      </button>,
      root,
    );
    const button = root.firstChild as HTMLElement;
    fire(button, "click");
    open = true;
    fire(button, "click");
    fire(button, "keydown", { key: "x" });
    expect(calls).toEqual(["setup BUTTON true", "show", "close", "close"]);
  });
  test("a component with type arguments (<List<Item>>) is compiled with its children (#156)", () => {
    const root = container();
    type Item = { id: string };
    const List = <T,>(p: { items: T[]; children?: any }) => (
      <section>
        {p.children}
        {p.items.length}
      </section>
    );
    render(
      <div>
        <List<Item> items={[{ id: "a" }]}>
          <b>header</b>
        </List>
        <List<{ id: string; n: number }> items={[]} />
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><section><b>header</b>1</section><section>0</section></div>");
  });
  test("a .map whose rows read a signal outside their JSX updates when it changes (#157)", () => {
    const root = container();
    const items = signal(["a", "b"]);
    const suffix = signal("!");
    render(
      <div>
        <p>{() => items.value.map((x) => x + suffix.value)}</p>
        <ul>
          {() =>
            items.value.map((x) => {
              const l = x + suffix.value;
              return <li>{l}</li>;
            })
          }
        </ul>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><p>a!b!</p><ul><li>a!</li><li>b!</li></ul></div>");
    suffix.value = "?";
    expect(html(root)).toBe("<div><p>a?b?</p><ul><li>a?</li><li>b?</li></ul></div>");
    if (!compiled) return;
    // written as a plain child, as the issue does: the compiler keeps it live too
    const root2 = container();
    render(<p>{items.value.map((x) => x + suffix.value)}</p>, root2);
    suffix.value = "!";
    expect(html(root2)).toBe("<p>a!b!</p>");
  });
  test.skipIf(!compiled)("a .map whose rows spread a prop, a store or its item outside their JSX updates when it changes (#720)", () => {
    const root = container();
    const names = signal(["x"]);
    const st = store({ rows: [{ id: 1, name: "a" }], names: ["y"] });
    const Rows = (p: { names: string[] }) => (
      <main>
        <ul>{st.rows.map((r) => { const all = [...p.names].join("-"); return <li>{all}</li>; })}</ul>
        <ul>{st.rows.map((r) => { const all = [...st.names].join("-"); return <li>{all}</li>; })}</ul>
        <ul>{st.rows.map((r) => { const own = { ...r }; return <li>{own.name}</li>; })}</ul>
      </main>
    );
    render(() => <Rows names={names.value} />, root);
    const texts = () => [...root.querySelectorAll("li")].map((li) => li.textContent);
    expect(texts()).toEqual(["x", "y", "a"]);
    names.value = ["x", "z"];
    st.names.push("w");
    st.rows[0]!.name = "b";
    expect(texts()).toEqual(["x-z", "y-w", "b"]);
  });
  test.skipIf(!compiled)("an await in a function inside JSX is the function's: what is around it stays live, a row's variable its own (#350)", async () => {
    const open = signal(false);
    const list = signal([{ id: 1 }]);
    const done: number[] = [];
    const save = async (n: number) => void done.push(n);
    const Row = (p: { children?: any }) => <b>{p.children}</b>;
    const root = container();
    render(
      () => (
        <main>
          <p>{open.value && <button onClick={async () => { await save(0); }}>save</button>}</p>
          <ul>{list.value.map((t) => <li><button onClick={async () => { if (t.id > 0) { await save(t.id); } }}>x</button></li>)}</ul>
          <ol><For each={list}>{(t) => <li><button onClick={async () => await save(t.id * 10)}>x</button></li>}</For></ol>
          <Row>{open.value ? "on" : "off"}<button onClick={{ handleEvent: null, async go(): Promise<void> { await save(9); } }.go}>y</button></Row>
        </main>
      ),
      root,
    );
    expect(root.querySelector("p")!.textContent).toBe("");
    expect(root.querySelector("b")!.textContent).toBe("offy");
    open.value = true;
    list.value = [...list.value, { id: 2 }];
    expect(root.querySelector("p")!.textContent).toBe("save");
    expect(root.querySelector("b")!.textContent).toBe("ony");
    expect([root.querySelectorAll("ul li").length, root.querySelectorAll("ol li").length]).toEqual([2, 2]);
    for (const b of root.querySelectorAll("button")) (b as any).click();
    await Promise.resolve();
    expect(done).toEqual([0, 1, 2, 10, 20, 9]);
  });

  test("a textarea's or a style's several children: false, true, null and undefined are nothing, an array its items (#161)", () => {
    const root = container();
    const a = "x";
    const cond = false as boolean;
    render(
      <div>
        <textarea>
          {a} {cond && "y"}
          {null}
          {["1", "2"]}
        </textarea>
        <style>
          {a}
          {cond && "b{}"}
          {true}
        </style>
      </div>,
      root,
    );
    const [textarea, style] = [...(root.firstChild as Element).children] as HTMLElement[];
    expect(textarea!.textContent).toBe("x 12");
    expect(style!.textContent).toBe("x");
  });
  test("a textarea's or a style's several children: a function or a signal among them is read, live (#357)", () => {
    const root = container();
    const n = signal("1");
    render(
      <div>
        <textarea>a {() => n.value}</textarea>
        <textarea>b {n as any}</textarea>
        <style>c {() => [n.value, true, "x"]}</style>
      </div>,
      root,
    );
    const shown = () => [...(root.firstChild as Element).children].map((e) => e.textContent);
    expect(shown()).toEqual(["a 1", "b 1", "c 1x"]);
    n.value = "2";
    expect(shown()).toEqual(["a 2", "b 2", "c 2x"]);
  });
  test.skipIf(!compiled)("JSX in a destructured prop's default: compiled, live (#384)", () => {
    const n = signal(1);
    const Card = ({
      icon = <b>{n.value}</b>, // a comment, with <i>
      /* another */ show = () => (n.value > 1 ? <i>big</i> : <i>small</i>),
      ...rest
    }: any) => (
      <p {...rest}>
        {icon}
        {show}
      </p>
    );
    const root = container();
    render(
      <div>
        <Card id="c" />
        <Card icon="own" />
      </div>,
      root,
    );
    expect(html(root)).toBe('<div><p id="c"><b>1</b><i>small</i></p><p>own<i>small</i></p></div>');
    n.value = 2;
    expect(html(root)).toBe('<div><p id="c"><b>2</b><i>big</i></p><p>own<i>big</i></p></div>');
  });
  test("an element as an attribute's value, without braces (#385)", () => {
    const n = signal(1);
    const Card = (p: { icon: any; title: any; id: string }) => <p id={p.id}>{p.icon}{p.title}</p>;
    const root = container();
    render(<div><Card icon=<b>{() => n.value}</b> title=<>a<i /></> id="c" /></div>, root);
    expect(html(root)).toBe('<div><p id="c"><b>1</b>a<i></i></p></div>');
    n.value = 2;
    expect(html(root)).toBe('<div><p id="c"><b>2</b>a<i></i></p></div>');
  });
  test.skipIf(!compiled)("a component inside another, both with their props destructured: each reads its own, live (#386)", () => {
    const Outer = ({ title, rows, mark = "k" }: any) => {
      const Row = ({ item, end = title.toUpperCase(), ...rest }: any) => {
        const Cell = ({ n, tag = <i>{title}</i> }: any) => <td>{n}{item}{tag}{end}</td>;
        return <tr {...rest}><Cell n={() => title.length} /></tr>;
      };
      return <table title={title}><tbody>{rows.map((r: string) => <Row item={r} class={mark} />)}</tbody></table>;
    };
    const After = ({ title }: any) => <p>{title}</p>;
    const title = signal("ab");
    const rows = signal(["x", "y"]);
    const root = container();
    render(<div><Outer title={title.value} rows={rows.value} mark="m" /><After title="z" /></div>, root);
    const row = (t: string, r: string) => `<tr class="m"><td>${t.length}${r}<i>${t}</i>AB</td></tr>`;
    expect(html(root)).toBe(`<div><table title="ab"><tbody>${row("ab", "x")}${row("ab", "y")}</tbody></table><p>z</p></div>`);
    title.value = "abc";
    rows.value = ["y"];
    expect(html(root)).toBe(`<div><table title="abc"><tbody>${row("abc", "y")}</tbody></table><p>z</p></div>`);
  });
  test.skipIf(!compiled)("a default with another prop's name in it (a text, a key, a property, a tag), not read: every prop live (#390)", () => {
    const config = { open: "c" };
    const Badge = ({ open, q, state = "open", box = { open: 1 }, of = config.open, icon = <q>i</q> }: any) => (
      <p title={open}>{open}{q}{state}{box.open}{of}{icon}</p>
    );
    const n = signal(1);
    const root = container();
    render(<div><Badge open={n.value} q={n.value + 1} /></div>, root);
    expect(html(root)).toBe('<div><p title="1">12open1c<q>i</q></p></div>');
    n.value = 5;
    expect(html(root)).toBe('<div><p title="5">56open1c<q>i</q></p></div>');
  });
  test.skipIf(!compiled)("an element beside a live expression in a component's children is made once (#397)", () => {
    const n = signal(1);
    let made = 0;
    const Field = () => (made++, <input />);
    const Card = ({ children }: any) => <section>{children}</section>;
    const root = container();
    render(
      <div>
        <Card>
          <Field />
          {n.value} left{n.value > 1 ? <i>many</i> : null}
        </Card>
        <Card>{n.value > 0 && <Field />}{n.value}</Card>
        <Card>{n.value} text</Card>
      </div>,
      root,
    );
    const input = root.querySelector("input");
    n.value = 2;
    n.value = 3;
    expect(html(root).replaceAll("</input>", "")).toBe("<div><section><input>3 left<i>many</i></section><section><input>3</section><section>3 text</section></div>");
    expect([made, root.querySelector("input") === input]).toEqual([2, true]);
    // its text alone: still values, for a component that reads them
    const Join = (p: { children?: any }) => <b>{(p.children as unknown[]).join("")}</b>;
    const other = container();
    render(<Join>{n.value} left</Join>, other);
    n.value = 4;
    expect(html(other)).toBe("<b>4 left</b>");
  });
  test.skipIf(!compiled)("a tag's name as a component: the error says to write Dynamic (#401)", () => {
    const Heading = ({ as: T = "h2", children }: { as?: "h1" | "h2"; children?: any }) => <T>{children}</T>;
    expect(() => render(<Heading>a</Heading>, container())).toThrow('holds the tag name "h2" and no component: write <Dynamic component={T}>');
  });
  test.skipIf(!compiled)("a .map() over a store of the module keeps its rows (#403)", () => {
    const state = store({ rows: [{ t: "a" }, { t: "b" }, { t: "c" }], end: "." });
    const root = container();
    render(
      <ul>
        {state.rows.map((r) => (
          <li>{r.t}</li>
        ))}
      </ul>,
      root,
    );
    const lis = () => [...root.querySelectorAll("li")];
    const [a, b, c] = lis();
    state.rows.push({ t: "d" });
    expect(lis().slice(0, 3)).toEqual([a!, b!, c!]);
    state.rows.reverse();
    expect(lis().slice(1)).toEqual([c!, b!, a!]);
    state.rows[3]!.t = "A";
    expect(a!.textContent).toBe("A");
    expect(root.textContent).toBe("dcbA");
  });

  test.skipIf(!compiled)("a store's row that reads its item, or the store, outside its JSX is never stale (#403)", () => {
    const state = store({ rows: [{ t: "a" }, { t: "b" }], end: "." });
    const root = container();
    render(
      <ul>
        {state.rows.map(({ t }) => (
          <li>{t}</li>
        ))}
        {state.rows.map((r) => {
          const t = r.t;
          return <li>{t}</li>;
        })}
        {state.rows.map((r) => r.t + state.end)}
      </ul>,
      root,
    );
    state.rows[0]!.t = "x";
    state.end = "!";
    expect(root.textContent).toBe("xbxbx!b!");
  });
  test("a spread child with // or /* in a string is its items as written (#162)", () => {
    const root = container();
    const a = "y";
    render(<p>{/* items */ ...["http://x", a, "/*z*/"]}</p>, root);
    expect(html(root)).toBe("<p>http://xy/*z*/</p>");
  });
  test("a signal given to style is bound: its value set, and set again when it changes (#185)", () => {
    const root = container();
    const s = signal<string | Record<string, string>>("color: red");
    render(<p style={s}>y</p>, root);
    expect(html(root)).toBe('<p style="color: red;">y</p>');
    s.value = { color: "blue" };
    expect(html(root)).toBe('<p style="color: blue;">y</p>');
  });
  test("class={false}, true, null or undefined is no class, as on the server (#186)", () => {
    const root = container();
    const on = signal(false);
    render(
      <div>
        <p class={on.value && "x"}>a</p>
        <p class={() => on.value && "x"}>b</p>
        <svg class={() => on.value && "x"} />
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><p>a</p><p>b</p><svg></svg></div>");
    on.value = true;
    expect(html(root)).toContain('<p class="x">b</p><svg class="x"></svg>');
    on.value = false;
    expect(html(root)).toContain("<p>b</p><svg></svg>");
  });
  test("a live class or style object: the keys the last one had and this one has not are removed (#187)", () => {
    const root = container();
    const c = signal("a");
    const on = signal(true);
    const css = signal<string | Record<string, string>>("margin: 1px");
    render(
      <div>
        {/* (compiled, an object in place is live; without the compiler, a function of it) */}
        {compiled ? <p class={{ [c.value]: true }}>a</p> : <p class={() => ({ [c.value]: true })}>a</p>}
        <p style={() => (on.value ? { color: "red" } : { background: "blue" })}>b</p>
        <p style={css}>c</p>
      </div>,
      root,
    );
    c.value = "b";
    on.value = false;
    css.value = { color: "red" };
    expect(html(root)).toBe('<div><p class="b">a</p><p style="background: blue;">b</p><p style="color: red;">c</p></div>');
  });
  test("children spread on an <svg> are SVG elements (#191)", () => {
    const root = container();
    const Icon = (p: any) => <svg {...p} />;
    render(<Icon><a href="#x"><text>t</text></a></Icon>, root);
    const a = root.querySelector("a")!;
    const svg = "http://www.w3.org/2000/svg";
    expect([a.namespaceURI, a.firstElementChild!.namespaceURI]).toEqual([svg, svg]);
  });
  test("a class object's key with spaces is each of its classes, live or not (#198)", () => {
    const root = container();
    const on = signal(true);
    const list = new Set<string>();
    render(
      <div>
        <p class={{ "btn primary": on.value, " x ": true }}>a</p>
        {/* (compiled, live as written; without the compiler, a function) */}
        {compiled ? <p class={{ "y  z": on.value }}>b</p> : <p class={{ "y  z": () => on.value }}>b</p>}
      </div>,
      root,
    );
    // (the browser's DOMTokenList takes no space in a token, nor an empty one)
    const ps = root.querySelectorAll("p");
    for (const p of ps) for (const c of p.classList) list.add(c);
    expect([...list].sort()).toEqual(["btn", "primary", "x", "y", "z"]);
    on.value = false;
    expect(ps[1]!.className).toBe("");
    if (compiled) expect(ps[0]!.className).toBe("x");
  });
  test("a branch in parentheses, then a fallback or a comparison: read by its value (#424)", () => {
    const root = container();
    const on = signal(false);
    const Status = (p: { on: boolean }) => <p>{(p.on && <b>in</b>) || <i>out</i>}</p>;
    const Panel = (p: { open: boolean }) => (p.open ? <b>open</b> : null) ?? <i>shut</i>;
    function Returned(p: { on: boolean }) {
      return (p.on && <b>on</b>) || <i>off</i>;
    }
    render(
      <div>
        <Status on={false} />
        <Panel open={false} />
        <Panel open />
        <Returned on={false} />
        {() => (on.value && <b>yes</b>) || <i>no</i>}
        {() => ((on.value && <b />) ? "yes" : "no")}
        {() => (on.value ? <b /> : null) === null && <u>null</u>}
        <For each={[true, false]}>{(v) => (v && <b>row</b>) || <i>none</i>}</For>
        {[true, false].map((v) => (v && <b>row</b>) || <i>none</i>)}
      </div>,
      root,
    );
    const rows = "<b>row</b><i>none</i>".repeat(2);
    const first = "<p><i>out</i></p><i>shut</i><b>open</b><i>off</i>";
    expect(html(root)).toBe(`<div>${first}<i>no</i>no<u>null</u>${rows}</div>`);
    on.value = true;
    expect(html(root)).toBe(`<div>${first}<b>yes</b>yes${rows}</div>`);
    on.value = false;
    expect(html(root)).toBe(`<div>${first}<i>no</i>no<u>null</u>${rows}</div>`);
  });
});

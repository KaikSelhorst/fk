// Spread props stay live (compiled only: through the runtime, Bun's JSX
// spreads the props object, which reads every getter once).
import { container, fire, document } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { render, signal } from "fk";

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
    expect(html(root)).toBe("<div><textarea></textarea></div>");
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

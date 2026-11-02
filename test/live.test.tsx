// Every JSX expression stays live (compiled only: through the runtime, JSX is
// plain JavaScript and `{x.value}` is read once).
import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { For, memo, onCleanup, render, resolve, resource, selector, Show, signal, Suspense } from "fk";

const compiled = process.env.FK_COMPILE !== "0";
const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

describe.skipIf(!compiled)("live expressions", () => {
  test("in every position: text, attributes, properties, classes, mixed children", () => {
    const root = container();
    const n = signal(1);
    const m = memo(() => n.value * 10);
    const sig = signal("s1");
    const box = { value: "plain" };
    const holder = { sig };
    const on = signal(false);
    const sel = selector(n);
    render(
      <div title={`t${n.value}`} class={sel(2) ? "two" : "x"}>
        <p>{n.value * 2}</p><p>{m.value}</p><p>{holder.sig.value}</p><p>{box.value}</p>
        <p>a {n.value} b {on.value ? <b>yes</b> : "no"}</p>
        <input value={sig.value} />
      </div>,
      root,
    );
    expect(html(root)).toBe('<div title="t1" class="x"><p>2</p><p>10</p><p>s1</p><p>plain</p><p>a 1 b no</p><input></input></div>');
    n.value = 2;
    sig.value = "s2";
    on.value = true;
    expect(html(root)).toBe('<div title="t2" class="two"><p>4</p><p>20</p><p>s2</p><p>plain</p><p>a 2 b <b>yes</b></p><input></input></div>');
    expect(((root.firstChild as any).lastChild as HTMLInputElement).value).toBe("s2");
  });

  test("style and classList objects stay live per key", () => {
    const root = container();
    const on = signal(false);
    render(<p style={{ color: on.value ? "red" : "blue" }} classList={{ active: on.value }}>x</p>, root);
    const p = root.firstChild as HTMLElement;
    expect(p.style.color).toBe("blue");
    on.value = true;
    expect(p.style.color).toBe("red");
    expect(p.className).toBe("active");
  });

  test("an expression that reads nothing is not kept as a binding", () => {
    const root = container();
    const row = { id: 7, label: signal("a") };
    const sel = signal(0);
    const isSel = selector(sel);
    let cleaned = 0;
    const Cell = (p: { c: any }) => (onCleanup(() => cleaned++), <i>{p.c}</i>);
    const dispose = render(
      <tr class={isSel(row.id) ? "on" : ""}>
        <td>{row.id}</td>
        <td>{row.label.value}</td>
        <td>{[1, 2].map((c) => <Cell c={c} />)}</td>
      </tr>,
      root,
    );
    row.label.value = "b";
    sel.value = 7;
    expect(html(root)).toBe('<tr class="on"><td>7</td><td>b</td><td><i>1</i><i>2</i></td></tr>');
    dispose();
    expect(cleaned).toBe(2); // what a static expression creates still belongs to its owner
  });

  test("component props and children are read where they are used", () => {
    const root = container();
    const user = signal<{ name: string } | null>(null);
    const n = signal(1);
    let runs = 0;
    const Title = (p: { text: string; children?: any }) => (runs++, <h1 title={p.text}>{p.children}</h1>);
    render(
      <div>
        <Show when={user.value} fallback={<p>loading</p>}>
          <Title text={user.value!.name}>{user.value!.name.toUpperCase()}</Title>
        </Show>
        <Title text={`n=${n.value}`}>{n.value * 2}</Title>
        <>{n.value} and {"static"}</>
      </div>,
      root,
    );
    expect(html(root)).toBe('<div><p>loading</p><h1 title="n=1">2</h1>1 and static</div>');
    user.value = { name: "ana" };
    n.value = 2;
    expect(html(root)).toBe('<div><h1 title="ana">ANA</h1><h1 title="n=2">4</h1>2 and static</div>');
    user.value = { name: "bia" };
    expect(html(root)).toBe('<div><h1 title="bia">BIA</h1><h1 title="n=2">4</h1>2 and static</div>');
    expect(runs).toBe(2); // each component ran once: only its bindings updated
  });

  test("lists and keyed Show callbacks", () => {
    const root = container();
    const list = signal(["a", "b"]);
    const sel = signal<string | null>("a");
    render(
      <ul>
        <For each={list}>{(x) => <li>{x}{sel.value === x ? "*" : ""}</li>}</For>
        <Show when={sel.value}>{(v) => <b>{v}</b>}</Show>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><li>a*</li><li>b</li><b>a</b></ul>");
    sel.value = "b";
    expect(html(root)).toBe("<ul><li>a</li><li>b*</li><b>b</b></ul>");
  });

  test("destructured props stay live, defaults included", () => {
    function Badge({ label, count = 0, tone: color }: { label: string; count?: number; tone?: string }) {
      const text = () => `${label}: ${count}`;
      return <span class={color}>{text()} {count > 9 ? "many" : "few"}</span>;
    }
    const Wrap = ({ children, title }: { children?: any; title: string }) => <div title={title}>{children}</div>;
    const root = container();
    const n = signal<number | undefined>(1);
    const tone = signal("blue");
    render(<Wrap title={`w${n.value}`}><Badge label="items" count={n.value} tone={tone.value} /></Wrap>, root);
    expect(html(root)).toBe('<div title="w1"><span class="blue">items: 1 few</span></div>');
    n.value = 12;
    tone.value = "red";
    expect(html(root)).toBe('<div title="w12"><span class="red">items: 12 many</span></div>');
    n.value = undefined; // the default applies again
    expect(html(root)).toBe('<div title="wundefined"><span class="red">items: 0 few</span></div>');
  });

  test("an awaited expression is read once; the rest stays live", async () => {
    const root = container();
    const n = signal(1);
    const load = async () => "loaded";
    const view = async () => <p>{await load()} {n.value}</p>;
    render(await view(), root);
    expect(html(root)).toBe("<p>loaded 1</p>");
    n.value = 2;
    expect(html(root)).toBe("<p>loaded 2</p>");
  });

  test("an expression that wires a template right away (a probe inside a probe) stays live", () => {
    const root = container();
    const a = signal(1);
    const c = signal(10);
    const n = signal(1);
    const sel = selector(n);
    render(
      <p>
        <i>{(resolve(<b>{c.value}</b>), a.value + c.value)}</i>
        <u>{(sel(1) ? "one" : "other") + (resolve(<b>{c.value}</b>), "")}</u>
      </p>,
      root,
    );
    expect(html(root)).toBe("<p><i>11</i><u>one</u></p>");
    c.value = 11; // read by the outer expressions after the inner probe
    expect(html(root)).toBe("<p><i>12</i><u>one</u></p>");
    n.value = 2; // the selector read before the inner probe
    expect(html(root)).toBe("<p><i>12</i><u>other</u></p>");
  });

  test("an expression that starts empty shows its value later", () => {
    const root = container();
    const user = signal<{ name: string } | null>(null);
    const on = signal<boolean | string>(false);
    render(<p><b>{user.value?.name}</b><i>{on.value}</i></p>, root);
    expect(html(root)).toBe("<p><b></b><i></i></p>");
    user.value = { name: "Ada" };
    on.value = "yes";
    expect(html(root)).toBe("<p><b>Ada</b><i>yes</i></p>");
    user.value = null;
    on.value = true;
    expect(html(root)).toBe("<p><b></b><i></i></p>");
  });

  test("an expression among siblings runs once on creation, and can change kind", () => {
    const root = container();
    const n = signal(1);
    const user = signal<{ name: string } | null>(null);
    let runs = 0;
    const count = () => (runs++, n.value);
    render(<p>a {count()} b {user.value?.name} c {n.value > 2 ? <i>big</i> : n.value}</p>, root);
    expect(html(root)).toBe("<p>a 1 b  c 1</p>");
    expect(runs).toBe(1);
    n.value = 2;
    user.value = { name: "Ada" };
    expect(html(root)).toBe("<p>a 2 b Ada c 2</p>");
    expect(runs).toBe(2);
    n.value = 3; // text → element
    expect(html(root)).toBe("<p>a 3 b Ada c <i>big</i></p>");
    n.value = 1; // and back
    user.value = null;
    expect(html(root)).toBe("<p>a 1 b  c 1</p>");
    expect(runs).toBe(4);
  });

  test("a signal among siblings: text bound directly, and can change kind", () => {
    const root = container();
    const s = signal<any>("x");
    render(<p>a {s.value} b</p>, root);
    expect(html(root)).toBe("<p>a x b</p>");
    s.value = 2;
    expect(html(root)).toBe("<p>a 2 b</p>");
    s.value = <i>el</i>;
    expect(html(root)).toBe("<p>a <i>el</i> b</p>");
    s.value = null;
    expect(html(root)).toBe("<p>a  b</p>");
    s.value = "y";
    expect(html(root)).toBe("<p>a y b</p>");
  });

  test("resources: `.value` reads inside Suspense suspend it", async () => {
    const root = container();
    let done!: (v: { name: string }) => void;
    const App = () => {
      const user = resource(() => new Promise<{ name: string }>((r) => (done = r)));
      return (
        <Suspense fallback={<i>loading</i>}>
          <h1>{user.value?.name}</h1>
          <p>{user.loading ? "…" : "ready"}</p>
        </Suspense>
      );
    };
    render(<App />, root);
    expect(html(root)).toBe("<i>loading</i>");
    done({ name: "Ada" });
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("<h1>Ada</h1><p>ready</p>");
  });
});

// Every JSX expression stays live (compiled only: through the runtime, JSX is
// plain JavaScript and `{x.value}` is read once).
import { container, document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { effect, ErrorBoundary, For, Match, memo, onCleanup, onMount, Portal, render, resolve, resource, selector, signal, Suspense, Switch, type Children } from "fk";
import { VirtualList } from "fk/virtual";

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
    expect(html(root)).toBe('<div title="t1" class="x"><p>2</p><p>10</p><p>s1</p><p>plain</p><p>a 1 b no</p><input value="s1"></input></div>');
    n.value = 2;
    sig.value = "s2";
    on.value = true;
    expect(html(root)).toBe('<div title="t2" class="two"><p>4</p><p>20</p><p>s2</p><p>plain</p><p>a 2 b <b>yes</b></p><input value="s1"></input></div>');
    expect(((root.firstChild as any).lastChild as HTMLInputElement).value).toBe("s2");
  });

  test("style and class objects stay live per key", () => {
    const root = container();
    const on = signal(false);
    render(<p style={{ color: on.value ? "red" : "blue" }} class={{ card: true, active: on.value }}>x</p>, root);
    const p = root.firstChild as HTMLElement;
    expect(p.style.color).toBe("blue");
    expect(p.className).toBe("card");
    on.value = true;
    expect(p.style.color).toBe("red");
    expect(p.className).toBe("card active");
    on.value = false;
    expect(p.className).toBe("card");
  });

  test("class: a string or nothing computed, an object written in place; on SVG too", () => {
    const root = container();
    const text = signal<string | null>("a b");
    const on = signal(true);
    render(
      <div>
        <p class={text.value} />
        <b class={{ c: on.value, d: !on.value }} />
        <svg>
          <circle class={{ dot: on.value }} />
        </svg>
      </div>,
      root,
    );
    const [p, b, svg] = [...root.firstChild!.childNodes] as Element[];
    expect(p!.className).toBe("a b");
    expect(b!.className).toBe("c");
    expect((svg!.firstChild as Element).getAttribute("class")).toBe("dot");
    text.value = null;
    on.value = false;
    expect(p!.className).toBe("");
    expect(b!.className).toBe("d");
    expect((svg!.firstChild as Element).getAttribute("class")).toBe("");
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
        {() => (user.value ? <>
          <Title text={user.value!.name}>{user.value!.name.toUpperCase()}</Title>
        </> : <p>loading</p>)}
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

  test("lists and keyed callbacks", () => {
    const root = container();
    const list = signal(["a", "b"]);
    const sel = signal<string | null>("a");
    render(
      <ul>
        <For each={list}>{(x) => <li>{x}{sel.value === x ? "*" : ""}</li>}</For>
        {() => { const v = sel.value; return v ? ((v) => <b>{v}</b>)(v) : null; }}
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

  test("a signal as an element's only child: its text node, written by the signal", () => {
    const root = container();
    const s = signal<any>(1);
    render(<p>{s}</p>, root);
    const t = root.firstChild!.firstChild;
    s.value = 2;
    expect(html(root)).toBe("<p>2</p>");
    expect(root.firstChild!.firstChild).toBe(t); // the same node
    s.value = null;
    expect(html(root)).toBe("<p></p>");
    s.value = <i>el</i>; // not text anymore: a region takes over
    expect(html(root)).toBe("<p><i>el</i></p>");
    s.value = "back";
    expect(html(root)).toBe("<p>back</p>");
  });

  test("a sink that stops holding text: the region taking over runs once", () => {
    const root = container();
    const s = signal<any>("text");
    render(<p>{s}</p>, root);
    let runs = 0;
    s.value = () => (runs++, "made");
    expect(html(root)).toBe("<p>made</p>");
    expect(runs).toBe(1);
  });

  test("signals shown by rows: removed rows stop being written", () => {
    const root = container();
    const shared = signal("s");
    const cells = [signal(1), signal(2), signal(3)];
    const rows = signal(cells);
    render(
      <ul>
        <For each={rows}>{(c) => <li>{c} {shared.value}</li>}</For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><li>1 s</li><li>2 s</li><li>3 s</li></ul>");
    const sinks = (x: unknown) => (x as { sinks: unknown[] | null }).sinks?.length ?? 0;
    expect(sinks(shared)).toBe(6); // [text, owner] per row
    const removed = root.firstChild!.firstChild!;
    rows.value = cells.slice(1);
    expect(sinks(cells[0])).toBe(0);
    expect(sinks(shared)).toBe(4);
    cells[0]!.value = 10;
    shared.value = "t";
    expect(removed.textContent).toBe("1 s");
    expect(html(root)).toBe("<ul><li>2 t</li><li>3 t</li></ul>");
    rows.value = [];
    expect(sinks(shared)).toBe(0);
  });

  test("a signal shown by many rows: its sinks are indexed, removal and handover still work", () => {
    const root = container();
    const shared = signal<any>("s");
    const ids = Array.from({ length: 100 }, (_, i) => i);
    const rows = signal(ids);
    render(
      <ul>
        <For each={rows}>{(i) => <li>{i}{shared.value}</li>}</For>
      </ul>,
      root,
    );
    const sinks = () => (shared as unknown as { sinks: unknown[] | null }).sinks;
    expect(sinks()!.length).toBe(200); // [text, owner] per row
    rows.value = ids.filter((i) => i < 3 || i % 10 === 5); // removals from the start and the middle
    expect(sinks()!.length).toBe(2 * 13);
    shared.value = "u";
    expect(root.textContent).toBe(ids.filter((i) => i < 3 || i % 10 === 5).map((i) => i + "u").join(""));
    rows.value = ids.slice(0, 3);
    expect(sinks()!.length).toBe(6);
    shared.value = "t";
    expect(html(root)).toBe("<ul><li>0t</li><li>1t</li><li>2t</li></ul>");
    let runs = 0;
    shared.value = () => (runs++, "x");
    expect(html(root)).toBe("<ul><li>0x</li><li>1x</li><li>2x</li></ul>");
    expect(runs).toBe(3);
    expect(sinks()).toBe(null);
  });

  test("a sink inside a branch that is replaced is dropped with it", () => {
    const root = container();
    const on = signal(true);
    const s = signal("a");
    render(<div>{() => (on.value ? <><b>{s}</b></> : null)}</div>, root);
    expect(html(root)).toBe("<div><b>a</b></div>");
    on.value = false;
    expect((s as unknown as { sinks: unknown[] }).sinks.length).toBe(0);
    s.value = "b";
    on.value = true;
    expect(html(root)).toBe("<div><b>b</b></div>");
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

  test("what the app sets on a list while its Suspense waits (an effect of its own, run after it) is its place; a virtual list too, with a row in view (#752)", async () => {
    const top: Record<string, (e: any) => void> = {
      "scrollTop = 0": (e) => (e.scrollTop = 0),
      "scrollTo(0, 0)": (e) => e.scrollTo(0, 0),
      "scrollTo({ top })": (e) => e.scrollTo({ top: 0, behavior: "smooth" }),
      "scroll(0, 400)": (e) => e.scroll(0, 400),
      "+= 40": (e) => (e.scrollTop += 40),
      nothing: () => {},
    };
    for (const [how, to] of [["scrollTop = 0", 0], ["scrollTo(0, 0)", 0], ["scrollTo({ top })", 0], ["scroll(0, 400)", 400], ["+= 40", 4040], ["nothing", 4000]] as const) {
      const root = document.body.appendChild(container() as any) as any;
      const done: ((v: string) => void)[] = [];
      const picked = signal(0);
      let [log, list]: any[] = [];
      const About = () => {
        const text = resource(() => new Promise<string>((r) => done.push(r)));
        return <p>{text.value}</p>;
      };
      const stop = render(() => {
        onMount(() => {
          effect(() => {
            if (picked.value > 0) top[how]!(log), top[how]!(list);
          });
        });
        return (
          <Suspense fallback={<i>loading</i>}>
            <ul ref={(e) => (log = e)}><li>a</li></ul>
            <VirtualList ref={(e) => (list = e)} each={Array.from({ length: 1000 }, (_, i) => `User ${i}`)} rowHeight={40} height={200}>
              {(user) => <button>{user}</button>}
            </VirtualList>
            {picked.value > 0 && <About />}
          </Suspense>
        );
      }, root);
      await new Promise((r) => setTimeout(r, 0));
      for (const e of [log, list]) (e.scrollTop = 4000), fire(e, "scroll", { bubbles: false });
      expect(list.textContent).toContain("User 101");
      picked.value = 1;
      expect([how, html(root), log.scrollTop, list.scrollTop]).toEqual([how, "<i>loading</i>", to, to]);
      done[0]!("About");
      await new Promise((r) => setTimeout(r, 0));
      // (the browser's event for one that moves)
      if (to > 0) fire(list, "scroll", { bubbles: false });
      expect([how, log.scrollTop, list.scrollTop, list.textContent.includes(`User ${to / 40 + 1}User`)]).toEqual([how, to, to, true]);
      // the browser's own again
      expect([log, list].map((e) => Object.keys(Object.getOwnPropertyDescriptors(e)).filter((k) => /^scroll(Top|Left|To)?$/.test(k)))).toEqual([[], []]);
      stop();
      root.remove();
    }
  });

  test("a scrolled element of the app's own, taken away while its Suspense waits and put back later by a branch: the browser's own scroll again (#752)", async () => {
    const root = document.body.appendChild(container() as any) as any;
    const done: ((v: string) => void)[] = [];
    const [picked, shown] = [signal(0), signal(true)];
    const About = () => {
      const text = resource(() => new Promise<string>((r) => done.push(r)));
      return <p>{text.value}</p>;
    };
    const list = document.createElement("ul") as any;
    const stop = render(() => <Suspense fallback={<i>loading</i>}>{shown.value ? list : "none"}{picked.value > 0 && <About />}</Suspense>, root);
    await new Promise((r) => setTimeout(r, 0));
    list.scrollTop = 300;
    picked.value = 1;
    shown.value = false;
    done[0]!("About");
    await new Promise((r) => setTimeout(r, 0));
    expect(html(root)).toBe("none<p>About</p>");
    shown.value = true;
    // at its top, as the browser has it
    expect(list.scrollTop).toBe(0);
    list.scrollTop = 50;
    expect([list.isConnected, list.scrollTop, Object.hasOwn(list, "scrollTop"), Object.hasOwn(list, "scrollTo")]).toEqual([true, 50, false, false]);
    stop();
    root.remove();
  });

  test("a Suspense in another, both waiting again: what is scrolled in each is where it was, whichever is ready first (#752)", async () => {
    for (const order of [["in", "out"], ["out", "in"]]) {
      const root = document.body.appendChild(container() as any) as any;
      const done: Record<string, (v: string) => void> = {};
      const picked = signal(0);
      const About = (p: { name: string }) => {
        const text = resource(() => new Promise<string>((r) => (done[p.name] = r)));
        return <p>{text.value}</p>;
      };
      const stop = render(
        () => (
          <Suspense fallback={<i>out</i>}>
            <ul id="a"><li>a</li></ul>
            {picked.value > 0 && <About name="out" />}
            <Suspense fallback={<i>in</i>}>
              <ul id="b"><li>b</li></ul>
              {picked.value > 0 && <About name="in" />}
            </Suspense>
          </Suspense>
        ),
        root,
      );
      await new Promise((r) => setTimeout(r, 0));
      const [a, b] = ["a", "b"].map((id) => (document as any).getElementById(id));
      [a.scrollTop, b.scrollTop] = [30, 40];
      picked.value = 1;
      expect([html(root), a.scrolledAt, b.scrolledAt]).toEqual(["<i>out</i>", [0, 0], [0, 0]]);
      for (const name of order) {
        done[name]!(name);
        await new Promise((r) => setTimeout(r, 0));
      }
      expect([html(root), a.scrollTop, b.scrollTop]).toEqual(['<ul id="a"><li>a</li></ul><p>out</p><ul id="b"><li>b</li></ul><p>in</p>', 30, 40]);
      stop();
      root.remove();
    }
  });

  test("what is scrolled in a Suspense, and in a Portal of it, is where it was once it has waited again: a list, a virtual one (#752)", async () => {
    const root = document.body.appendChild(container() as any) as any;
    const done: ((v: string) => void)[] = [];
    const picked = signal(0);
    const About = (p: { id: number }) => {
      const text = resource(() => p.id, () => new Promise<string>((r) => done.push(r)));
      return <p id="about">{text.value}</p>;
    };
    const stop = render(
      () => (
        <Suspense fallback={<i>loading</i>}>
          <div id="log"><p>one</p></div>
          <VirtualList id="users" each={Array.from({ length: 1000 }, (_, i) => `User ${i}`)} rowHeight={40} height={200}>
            {(user) => <button>{user}</button>}
          </VirtualList>
          <Portal><aside id="drawer"><ul id="links"><li>a</li></ul></aside></Portal>
          <section>{picked.value > 0 && <About id={picked.value} />}</section>
        </Suspense>
      ),
      root,
    );
    await new Promise((r) => setTimeout(r, 0));
    const $ = (id: string) => (document as any).getElementById(id);
    const list = $("users");
    list.scrollTop = 4000;
    fire(list, "scroll", { bubbles: false });
    const rows = () => list.textContent;
    const before = rows();
    expect(before).toContain("User 101");
    $("log").scrollTop = 30;
    $("log").scrollLeft = 7;
    $("links").scrollTop = 12;
    const [log, links] = [$("log"), $("links")];
    picked.value = 1;
    expect([html(root), $("links"), list.scrolledAt, log.scrolledAt]).toEqual(["<i>loading</i>", null, [0, 0], [0, 0]]);
    done[0]!("About 1");
    await new Promise((r) => setTimeout(r, 0));
    expect($("about").textContent).toBe("About 1");
    // at once, not sliding there
    expect([list.scrollTop, rows(), log.scrollTop, log.scrollLeft, log.scrolledHow, links.scrollTop]).toEqual([4000, before, 30, 7, "instant", 12]);
    // scrolled since, and waiting again: where it is now
    log.scrollTop = log.scrollLeft = 0;
    links.scrollTop = 20;
    picked.value = 0;
    picked.value = 2;
    expect(html(root)).toBe("<i>loading</i>");
    done[1]!("About 2");
    await new Promise((r) => setTimeout(r, 0));
    expect([list.scrollTop, log.scrollTop, log.scrollLeft, links.scrollTop]).toEqual([4000, 0, 0, 20]);
    stop();
    root.remove();
  });
});

// `{a ? <X /> : <Y />}` and `{a && <X />}` compile to $if: the
// branch is made again only when the condition turns truthy or falsy
describe.skipIf(!compiled)("conditional children", () => {
  const counted = () => {
    const made: Record<string, number> = {};
    const C = (p: { k: string; children?: Children }) => {
      made[p.k] = (made[p.k] ?? 0) + 1;
      return <p>{p.children}</p>;
    };
    return { made, C };
  };

  test("a ternary keeps its branch while the condition stays truthy or falsy", () => {
    const { made, C } = counted();
    const user = signal<{ name: string } | null>({ name: "Ada" });
    const root = container();
    render(<div>{user.value ? <C k="in">{user.value.name}</C> : <C k="out">sign in</C>}</div>, root);
    user.value = { name: "Grace" };
    expect(html(root)).toBe("<div><p>Grace</p></div>");
    expect(made).toEqual({ in: 1 });
    user.value = null;
    expect(html(root)).toBe("<div><p>sign in</p></div>");
    user.value = { name: "Ada" };
    expect(html(root)).toBe("<div><p>Ada</p></div>");
    expect(made).toEqual({ in: 2, out: 1 });
  });

  test("&& keeps its branch, and shows a falsy value as JavaScript gives it", () => {
    const { made, C } = counted();
    const n = signal(1);
    const root = container();
    render(<div>{n.value && <C k="n">{n.value}</C>}</div>, root);
    n.value = 2;
    n.value = 3;
    expect(html(root)).toBe("<div><p>3</p></div>");
    expect(made).toEqual({ n: 1 });
    n.value = 0;
    expect(html(root)).toBe("<div>0</div>");
    n.value = 4;
    expect(made).toEqual({ n: 2 });
  });

  test("a chain of ternaries, among siblings and as a component's children", () => {
    const { made, C } = counted();
    const tab = signal("a");
    const v = signal(1);
    const Box = (p: { children?: Children }) => <section>{p.children}</section>;
    const root = container();
    render(
      <div>
        <b>tab</b>
        {tab.value === "a" ? <C k="a">{v.value}</C> : tab.value === "b" ? <C k="b">{v.value}</C> : <C k="c">c</C>}
        <Box>{v.value > 0 && <C k="box">{v.value}</C>}</Box>
      </div>,
      root,
    );
    v.value = 2;
    expect(made).toEqual({ a: 1, box: 1 });
    tab.value = "b";
    v.value = 3;
    tab.value = "c";
    expect(html(root)).toBe("<div><b>tab</b><p>c</p><section><p>3</p></section></div>");
    expect(made).toEqual({ a: 1, b: 1, c: 1, box: 1 });
  });

  test("the branch's own state survives what the condition reads", () => {
    const items = signal([1]);
    let mounted = 0;
    const List = () => {
      mounted++;
      return <ul>{items.value.map((i) => <li>{i}</li>)}</ul>;
    };
    const root = container();
    render(<div>{items.value.length > 0 ? <List /> : <p>empty</p>}</div>, root);
    items.value = [1, 2];
    expect(html(root)).toBe("<div><ul><li>1</li><li>2</li></ul></div>");
    expect(mounted).toBe(1);
    items.value = [];
    expect(html(root)).toBe("<div><p>empty</p></div>");
  });

  test("returned by an arrow function: map, For, Index, a keyed branch, Switch, an ErrorBoundary's fallback, a VirtualList", () => {
    const { made, C } = counted();
    const users = [signal<string | null>("a"), signal<string | null>("b")];
    const on = signal(1);
    const who = signal<string | null>("x");
    const fail = signal(false);
    const Boom = () => {
      if (fail.value) throw new Error("no");
      return <span>ok</span>;
    };
    const root = container();
    render(
      <div>
        <ul>{users.map((u) => (u.value ? <C k="map">{u.value}</C> : <i>-</i>))}</ul>
        <For each={users}>{(u) => u.value && <C k="for">{u.value}</C>}</For>
        <For by="index" each={users}>{(u) => (u.value.value ? <C k="index">{u.value.value}</C> : null)}</For>
        {() => { const v = who.value; return v ? ((w) => (on.value > 0 ? <C k="show">{w}{on.value}</C> : <i>off</i>))(v) : null; }}
        <Switch>
          <Match when={who.value}>{(w) => on.value > 0 && <C k="match">{w}</C>}</Match>
        </Switch>
        <ErrorBoundary fallback={(e: Error) => (on.value > 0 ? <C k="fallback">{e.message}</C> : null)}>{() => (fail.value ? <Boom /> : <Boom />)}</ErrorBoundary>
        <VirtualList each={users} rowHeight={10} height={100}>{(u) => (on.value > 0 ? <C k="virtual">{u.value.value}</C> : null)}</VirtualList>
      </div>,
      root,
    );
    users[0]!.value = "c";
    on.value = 2;
    on.value = 3;
    expect(made).toEqual({ map: 2, for: 2, index: 2, show: 1, match: 1, virtual: 2 });
    expect(html(root)).toContain("<ul><p>c</p><p>b</p></ul><p>c</p><p>b</p><p>c</p><p>b</p><p>x3</p><p>x</p><span>ok</span>");
    users[1]!.value = null;
    expect(html(root)).toContain("<ul><p>c</p><i>-</i></ul><p>c</p><p>c</p><p>x3</p>");
    fail.value = true;
    on.value = 4;
    expect(html(root)).toContain("<p>no</p>");
    expect(made.fallback).toBe(1);
  });

  test("a component that returns a ternary or &&: live, its branch kept (arrow, return, export default)", () => {
    const { made, C } = counted();
    const session = signal<{ name: string } | null>({ name: "ada" });
    const Gate = () => (session.value ? <C k="in">{session.value.name}</C> : <C k="out">login</C>);
    function Gate2() {
      const label = "x";
      if (!label) {
        return <p>never</p>;
      }
      return session.value && <C k="two">{label}</C>;
    }
    const root = container();
    render(
      <div>
        <Gate />
        <Gate2 />
      </div>,
      root,
    );
    session.value = { name: "grace" };
    expect(html(root)).toBe("<div><p>grace</p><p>x</p></div>");
    expect(made).toEqual({ in: 1, two: 1 });
    session.value = null;
    expect(html(root)).toBe("<div><p>login</p></div>");
  });

  test("a returned ternary with a comment in it, or in more parentheses, is live as any other (#421)", () => {
    type P = { open: boolean };
    const Inside = (p: P) => {
      return (
        // the details, once open
        p.open ? <b>on</b> : <i>off</i>
      );
    };
    const InBranch = (p: P) => {
      return p.open ? ( // the details
        <b>on</b>
      ) : (
        <i>off</i>
      );
    };
    const Pairs = (p: P) => {
      return ((p.open ? <b>on</b> : <i>off</i>));
    };
    const Cast = (p: P) => {
      return ((p.open ? <b>on</b> : <i>off</i>) as any);
    };
    const Before = (p: P) => {
      return /* the details */ (p.open ? <b>on</b> : <i>off</i>);
    };
    const Concise = ({ open }: P) => ( // the details
      open ? <b>on</b> : <i>off</i> // or not
    );
    const open = signal(false);
    const root = container();
    render(
      <div>
        <Inside open={open.value} />
        <InBranch open={open.value} />
        <Pairs open={open.value} />
        <Cast open={open.value} />
        <Before open={open.value} />
        <Concise open={open.value} />
        <For each={[1]}>{() => ( // a row
          open.value ? <b>on</b> : <i>off</i>
        )}</For>
      </div>,
      root,
    );
    expect(html(root)).toBe(`<div>${"<i>off</i>".repeat(7)}</div>`);
    open.value = true;
    expect(html(root)).toBe(`<div>${"<b>on</b>".repeat(7)}</div>`);
    open.value = false;
    expect(html(root)).toBe(`<div>${"<i>off</i>".repeat(7)}</div>`);
  });

  test("&& in two pairs of parentheses, then ||: its fallback is shown (#421)", () => {
    const on = signal(false);
    const root = container();
    render(<div>{((on.value && <b>on</b>)) || <i>off</i>}</div>, root);
    expect(html(root)).toBe("<div><i>off</i></div>");
    on.value = true;
    expect(html(root)).toBe("<div><b>on</b></div>");
  });

  test("a list over the component's props, kept as p: a For; a block arrow's return in JSX: kept", () => {
    type Item = { id: number; on: ReturnType<typeof signal<boolean>> };
    const a: Item = { id: 1, on: signal(true) };
    const b: Item = { id: 2, on: signal(false) };
    const items = signal<Item[]>([a]);
    let made = 0;
    const Row = (p: { n: number }) => (made++, <li>{p.n}</li>);
    const List = (p: { items: Item[] }) => (
      <ul>
        {p.items.map((it) => {
          const n = it.id;
          return it.on.value ? <Row n={n} /> : <s>{n}</s>;
        })}
      </ul>
    );
    const root = container();
    render(<List items={items.value} />, root);
    items.value = [a, b];
    a.on.value = true;
    expect(made).toBe(1);
    expect(html(root)).toBe("<ul><li>1</li><s>2</s></ul>");
    b.on.value = true;
    expect(html(root)).toBe("<ul><li>1</li><li>2</li></ul>");
    expect(made).toBe(2);
  });

  test("an arrow's ternary without JSX, with await, or outside JSX stays as written", () => {
    const pick = (u: boolean) => (u ? <b>yes</b> : <i>no</i>);
    expect(typeof pick(true)).toBe("object");
    const root = container();
    const on = signal(true);
    render(<div>{[1, 2].map((n) => (on.value ? n : -n)).join(",")}</div>, root);
    on.value = false;
    expect(html(root)).toBe("<div>-1,-2</div>");
  });

  test("a .map over a live list is a For: rows kept and moved, with their state", () => {
    type Todo = { text: string };
    const a: Todo = { text: "a" }, b: Todo = { text: "b" }, c: Todo = { text: "c" };
    const todos = signal<Todo[]>([a, b]);
    let made = 0;
    const Row = (p: { todo: Todo }) => (made++, <li>{p.todo.text}</li>);
    const List = ({ items }: { items: Todo[] }) => <ol>{items.map((t) => <Row todo={t} />)}</ol>;
    const root = container();
    render(
      <div>
        <ul>{todos.value.map((t) => <Row todo={t} />)}</ul>
        <List items={todos.value} />
      </div>,
      root,
    );
    expect(made).toBe(4);
    todos.value = [c, ...todos.value];
    todos.value = [todos.value[2]!, todos.value[0]!, todos.value[1]!];
    expect(html(root)).toBe("<div><ul><li>b</li><li>c</li><li>a</li></ul><ol><li>b</li><li>c</li><li>a</li></ol></div>");
    expect(made).toBe(6);
  });

  test("a .map over a fixed array, with an index, or with more after it stays a map", () => {
    const LINKS = ["x", "y"];
    const items = signal(["p", "q"]);
    const root = container();
    render(
      <div>
        {LINKS.map((l) => <a>{l}</a>)}
        <i>{items.value.map((t, i) => `${i}:${t}`).join(",")}</i>
        {items.value.map((t, i) => <b>{i}{t}</b>)}
      </div>,
      root,
    );
    items.value = ["r"];
    expect(html(root)).toBe("<div><a>x</a><a>y</a><i>0:r</i><b>0r</b></div>");
  });

  test("conditions without JSX, `||`, `??` and other shapes stay as written", () => {
    const on = signal(true);
    const name = signal<string | null>(null);
    const root = container();
    render(
      <div>
        {on.value ? "on" : "off"}|{name.value ?? <i>anon</i>}|{on.value || <i>off</i>}|{(on.value, <b>x</b>)}
      </div>,
      root,
    );
    on.value = false;
    name.value = "Ada";
    expect(html(root)).toBe("<div>off|Ada|<i>off</i>|<b>x</b></div>");
  });
});

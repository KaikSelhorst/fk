import { document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { Dynamic, For, hydrate, render, signal } from "fk";
import * as ssrPage from "./ssr/motion";
import { VirtualList } from "fk/virtual";
import { serverRender } from "./ssr-helpers";

const html = (root: Element) => root.innerHTML.replace(/<!---->/g, "");
const tick = () => new Promise((r) => setTimeout(r));
const mount = (code: () => unknown) => {
  const root = document.createElement("div") as unknown as Element;
  render(code, root);
  return root;
};

// the CSS's animations, as the test says (the shim computes no style): the
// element's animations once data-leaving is set, each finished when resolved
const Proto = Object.getPrototypeOf(document.createElement("div"));
let pending: (() => void)[] = [];
let animated = true;
/** What the browser says of an animation that just started (no frame drawn yet), of 200 ms. */
const fresh = { pending: true, playState: "running", currentTime: 0, timeline: {} as unknown, endTime: 200 as unknown };
/** Web Animations started on an element (el.animate), as the browser lists them. */
const started = new Map<Element, (Partial<typeof fresh> & { finished: Promise<void> })[]>();
/** The CSS's transitions, per element: one once data-leaving is set. */
const css = new Map<Element, { finished: Promise<void> }>();
// the document's animations: each with its element (fk reads them once per change)
(document as any).getAnimations = () => {
  const all: unknown[] = [];
  const add = (el: Element, x: Partial<typeof fresh> & { finished: Promise<void> }) => {
    const { endTime, ...a } = { ...fresh, ...x };
    all.push({ ...a, effect: { target: el, getComputedTiming: () => ({ endTime }) } });
  };
  for (const [el, list] of started) for (const x of list) add(el, x);
  for (const el of leavingNow()) {
    if (!animated) continue;
    if (!css.has(el)) css.set(el, { finished: new Promise<void>((r) => pending.push(r)) });
    add(el, css.get(el)!);
  }
  return all;
};
/** The elements given data-leaving (the shim has no selectors to find them). */
const marked = new Set<Element>();
const setAttribute = Proto.setAttribute;
Proto.setAttribute = function (this: Element, name: string, value: string) {
  if (name === "data-leaving") marked.add(this);
  return setAttribute.call(this, name, value);
};
const leavingNow = () => [...marked];
Proto.getAnimations = function (this: Element) {
  const own = started.get(this) ?? [];
  // (the CSS's transition to data-leaving: only once it is set)
  if (!animated || this.getAttribute("data-leaving") === null) return own;
  return [{ finished: new Promise<void>((r) => pending.push(r)) }];
};

/** A `leave` whose animation ends when the test says. */
const controlled = () => {
  const calls: [Element, boolean][] = [];
  const ends: (() => void)[] = [];
  const fn = (el: Element, leaving: boolean) => {
    calls.push([el, leaving]);
    return new Promise<void>((r) => ends.push(r));
  };
  return { fn, calls, ends };
};

/** The errors given to `reportError` meanwhile. */
const catches = () => {
  const real = globalThis.reportError;
  const errors: unknown[] = [];
  globalThis.reportError = (e: unknown) => void errors.push(e);
  return Object.assign(errors, { stop: () => void (globalThis.reportError = real) });
};

// enter and leave are the compiler's (the JSX runtime warns and skips them): compiled only
const compiled = process.env.FK_COMPILE !== "0";

describe.skipIf(!compiled)("leave", () => {
  test("a branch's element stays, marked data-leaving, until its animation ends; the new one goes in beside it at once", async () => {
    const show = signal(true);
    const out = controlled();
    const root = mount(() => (
      <div>
        a{show.value ? <p leave={out.fn}>x</p> : <span>y</span>}b
      </div>
    ));
    expect(html(root)).toBe("<div>a<p>x</p>b</div>");
    show.value = false;
    expect(out.calls.length).toBe(1);
    expect(out.calls[0]![1]).toBe(true);
    expect(html(root)).toBe("<div>a<p>x</p><span>y</span>b</div>");
    await tick();
    expect(html(root)).toBe("<div>a<p data-leaving>x</p><span>y</span>b</div>");
    out.ends[0]!();
    await tick();
    expect(html(root)).toBe("<div>a<span>y</span>b</div>");
  });

  test("one that throws animates nothing: the element goes, the others too, and the error is reported; an enter's too (#786)", async () => {
    const reported = catches();
    try {
      const rows = signal([1, 2, 3]);
      const show = signal(true);
      const out = controlled();
      const came: number[] = [];
      const fails = (i: number) => (el: Element, leaving: boolean) => (i === 2 ? (el.querySelector(".card") as HTMLElement).animate([], 200) : leaving ? out.fn(el, leaving) : came.push(i));
      const root = mount(() => (
        <div>
          <ul>{rows.value.map((i) => <li enter={fails(i)} leave={fails(i)}>{i}</li>)}</ul>
          {show.value && <p leave={fails(2)}>x</p>}
        </div>
      ));
      await tick();
      expect([came, reported.length]).toEqual([[1, 3], 1]);
      rows.value = [];
      show.value = false;
      await tick();
      expect(html(root)).toBe("<div><ul><li data-leaving>1</li><li data-leaving>3</li></ul></div>");
      for (const end of out.ends) end();
      await tick();
      expect([html(root), reported.length]).toEqual(["<div><ul></ul></div>", 3]);
    } finally {
      reported.stop();
    }
  });

  test("the only child of its element (a branch written alone in it): the same", async () => {
    const show = signal(true);
    const out = controlled();
    const root = mount(() => <div>{show.value && <p leave={out.fn}>x</p>}</div>);
    show.value = false;
    expect(html(root)).toBe("<div><p>x</p></div>");
    out.ends[0]!();
    await tick();
    expect(html(root)).toBe("<div></div>");
  });

  test("a text takes its place, in an element that holds nothing else: it stays until it has animated, the text after it, which goes on (#644)", async () => {
    const on = signal(true);
    const word = signal("Save");
    const list = signal([1, 2]);
    const out = controlled();
    const ways: Record<string, [() => any, string, string]> = {
      "a ternary": [() => <button>{on.value ? <b leave={out.fn}>x</b> : word.value}</button>, "<b>x</b>", "Save"],
      "a template": [() => <button>{on.value ? <b leave={out.fn}>x</b> : `${word.value}…`}</button>, "<b>x</b>", "Save…"],
      "an empty text": [() => <button>{on.value ? <b leave={out.fn}>x</b> : ""}</button>, "<b>x</b>", ""],
      "a list": [() => <button>{on.value ? list.value.map((i) => <b leave={out.fn}>{i}</b>) : word.value}</button>, "<b>1</b><b>2</b>", "Save"],
      "one without it beside": [() => <button>{on.value ? <><i>i</i><b leave={out.fn}>x</b></> : word.value}</button>, "<i>i</i><b>x</b>", "Save"],
    };
    for (const [name, [way, shown, text]] of Object.entries(ways)) {
      on.value = true;
      word.value = "Save";
      const root = mount(() => <main>{way()}</main>);
      expect([name, html(root)]).toEqual([name, `<main><button>${shown}</button></main>`]);
      on.value = false;
      await tick();
      const leaving = shown.replace("<i>i</i>", "").replaceAll("<b>", "<b data-leaving>");
      expect([name, html(root)]).toEqual([name, `<main><button>${leaving}${text}</button></main>`]);
      // the text changed meanwhile
      word.value = "Saved";
      const next = text.replace("Save", "Saved");
      expect([name, html(root)]).toEqual([name, `<main><button>${leaving}${next}</button></main>`]);
      for (const end of out.ends.splice(0)) end();
      await tick();
      expect([name, html(root)]).toEqual([name, `<main><button>${next}</button></main>`]);
      word.value = "Save";
      expect([name, html(root)]).toEqual([name, `<main><button>${text}</button></main>`]);
      // and shown again, and gone while it leaves
      on.value = true;
      expect([name, html(root)]).toEqual([name, `<main><button>${shown}</button></main>`]);
      on.value = false;
      on.value = true;
      on.value = false;
      for (const end of out.ends.splice(0)) end();
      await tick();
      expect([name, html(root)]).toEqual([name, `<main><button>${text}</button></main>`]);
    }
  });

  test("its branch, or the condition around it, changed again while it leaves: its exit goes on, started once (#636)", async () => {
    const saved = signal(true);
    const around = signal(true);
    for (const before of ["", "a"]) for (const [name, way] of Object.entries({
      "a branch": (l: any) => (saved.value ? <b leave={l}>x</b> : <i>y</i>),
      "an &&": (l: any) => saved.value && <b leave={l}>x</b>,
      "a condition around": (l: any) => around.value && <>{saved.value ? <b leave={l}>x</b> : <i>y</i>}</>,
    })) {
      saved.value = around.value = true;
      const out = controlled();
      const root = mount(() => (before ? <p>a{way(out.fn)}</p> : <p>{way(out.fn)}</p>));
      const el = root.querySelector("b");
      saved.value = false;
      await tick();
      if (name === "a condition around") around.value = false;
      else for (const v of [true, false, true]) (saved.value = v), await tick();
      expect([before, name, out.calls.filter(([x]) => x === el).length, root.contains(el)]).toEqual([before, name, 1, true]);
      for (const end of out.ends) end();
      await tick();
      expect([name, root.contains(el)]).toEqual([name, false]);
    }
    // the same element shown again: it leaves again
    saved.value = true;
    const out = controlled();
    const root = mount(() => {
      const b = <b leave={out.fn}>x</b>;
      return <p>a{saved.value && b}</p>;
    });
    for (const n of [1, 2]) {
      saved.value = false;
      expect([n, out.calls.length, html(root)]).toEqual([n, n, "<p>a<b>x</b></p>"]);
      out.ends[n - 1]!();
      await tick();
      expect(html(root)).toBe("<p>a</p>");
      saved.value = true;
      expect(root.querySelector("b")).not.toBe(null);
      root.querySelector("b")!.removeAttribute("data-leaving");
    }
  });

  test("a list's rows: only those written with leave wait; a row removed, the list cleared", async () => {
    const items = signal([1, 2, 3]);
    const out = controlled();
    const root = mount(() => (
      <ul>
        <For each={items.value}>{(i: number) => (i === 2 ? <li leave={out.fn}>{i}</li> : <li>{i}</li>)}</For>
      </ul>
    ));
    items.value = [1, 3];
    expect(html(root)).toBe("<ul><li>1</li><li>2</li><li>3</li></ul>");
    out.ends[0]!();
    await tick();
    expect(html(root)).toBe("<ul><li>1</li><li>3</li></ul>");
    items.value = [1, 2, 3];
    items.value = [];
    // the cleared list: the others at once, the one with leave once animated
    expect(html(root)).toBe("<ul><li>2</li></ul>");
    out.ends[1]!();
    await tick();
    expect(html(root)).toBe("<ul></ul>");
  });

  test("written alone: data-leaving set, removed once the element's CSS animations end, or at once without any", async () => {
    pending = [];
    const show = signal(true);
    const root = mount(() => <div>{show.value && <p class="toast" leave>x</p>}</div>);
    show.value = false;
    // its transition still running: still there
    await tick();
    expect(html(root)).toBe('<div><p class="toast" data-leaving>x</p></div>');
    for (const end of pending) end();
    await tick();
    expect(html(root)).toBe("<div></div>");
    animated = false;
    marked.clear();
    show.value = true;
    show.value = false;
    await tick();
    expect(html(root)).toBe("<div></div>");
    animated = true;
  });

  test("written alone: what is not its exit is not waited for: a spinner in it, a paused bar, one that counts down or follows the scroll (#600)", async () => {
    const never = new Promise<void>(() => {});
    const inside = {
      "a spinner": { pending: false, endTime: Infinity },
      "a spinner just made": { endTime: Infinity },
      "a paused bar": { pending: false, playState: "paused" },
      "a bar just made, paused": { playState: "paused" },
      "a countdown": { pending: false, currentTime: 900, endTime: 5000 },
      "one scheduled for later": { pending: false, currentTime: -5000, endTime: 5000 },
      "one on a timeline that is not in the page (pending for good in Chrome)": { timeline: null, endTime: 1000 },
      "a bar that follows the scroll": { endTime: { value: 100, unit: "percent" } },
    };
    for (const [name, a] of Object.entries(inside)) {
      pending = [];
      const show = signal(true);
      const root = mount(() => <div>{show.value && <p leave>x<i /></p>}</div>);
      started.set(root.querySelector("i")!, [{ ...a, finished: never }]);
      show.value = false;
      await tick();
      expect([name, html(root)]).toEqual([name, "<div><p data-leaving>x<i></i></p></div>"]);
      // its own transition ended: gone
      for (const end of pending) end();
      await tick();
      expect([name, html(root)]).toEqual([name, "<div></div>"]);
      started.clear();
    }
  });

  test("written alone, removed while it still enters: its exit is waited for, not pending in Chrome as it takes the entry's place (#600)", async () => {
    for (const currentTime of [0, 1.8e-12, -1.8e-12]) {
      const show = signal(true);
      const root = mount(() => <div>{show.value && <p leave>x</p>}</div>);
      let end!: () => void;
      animated = false;
      started.set(root.querySelector("p")!, [{ pending: false, currentTime, finished: new Promise<void>((r) => (end = r)) }]);
      show.value = false;
      await tick();
      expect([currentTime, html(root)]).toEqual([currentTime, "<div><p data-leaving>x</p></div>"]);
      end();
      await tick();
      expect([currentTime, html(root)]).toEqual([currentTime, "<div></div>"]);
      started.clear();
      animated = true;
    }
  });

  test("given to a component that spreads its props, or to Dynamic: the element's, as its onClick is; the component's own ref called too (#643)", async () => {
    const Card = (p: any) => <p {...p} />;
    const Titled = ({ title, ...rest }: any) => <p {...rest}>{title}</p>;
    const Deep = (p: any) => <Card {...p} leave={p.leave} />;
    const calls: string[] = [];
    let end!: () => void;
    const enter = (el: Element) => void calls.push(`enter ${el.localName}`);
    const leave = (el: Element, leaving: boolean) => (calls.push(`leave ${el.localName} ${leaving}`), new Promise<void>((r) => (end = r)));
    const ref = (el: Element) => void calls.push(`ref ${el.localName}`);
    const ways: Record<string, () => any> = {
      Card: () => <Card enter={enter} leave={leave} ref={ref}>x</Card>,
      Titled: () => <Titled title="x" enter={enter} leave={leave} ref={ref} />,
      Deep: () => <Deep enter={enter} leave={leave} ref={ref}>x</Deep>,
      "Dynamic, a tag": () => <Dynamic component="p" enter={enter} leave={leave} ref={ref}>x</Dynamic>,
      "Dynamic, a component": () => <Dynamic component={Card} enter={enter} leave={leave} ref={ref}>x</Dynamic>,
    };
    for (const [name, way] of Object.entries(ways)) {
      const show = signal(false);
      const root = mount(() => <div>{show.value && way()}</div>);
      show.value = true;
      await tick();
      expect([name, html(root), calls.splice(0)]).toEqual([name, "<div><p>x</p></div>", ["ref p", "enter p"]]);
      show.value = false;
      await tick();
      expect([name, html(root), calls.splice(0)]).toEqual([name, "<div><p data-leaving>x</p></div>", ["leave p true"]]);
      end();
      await tick();
      expect([name, html(root)]).toEqual([name, "<div></div>"]);
    }
  });

  test("a component that writes on its element the `enter` and `leave` it is given: each played once; with its own there, its own (#643)", async () => {
    const calls: string[] = [];
    const say = (what: string) => () => void calls.push(what);
    const Hand = ({ enter, leave, ...rest }: any) => <p enter={enter} leave={leave} {...rest} />;
    const Props = (p: any) => <p {...p} enter={p.enter} leave={p.leave} />;
    const Own = (p: any) => <p enter={say("own enter")} leave={say("own leave")} {...p} />;
    for (const [C, played] of [[Hand, ["enter", "leave"]], [Props, ["enter", "leave"]], [Own, ["own enter", "own leave"]]] as const) {
      const show = signal(true);
      mount(() => <div>{show.value && <C enter={say("enter")} leave={say("leave")} />}</div>);
      await tick();
      show.value = false;
      await tick();
      expect(calls.splice(0)).toEqual([...played]);
    }
  });

  for (const mode of ["development", "production"])
    test(`in an object spread on the element: not run, the element there and gone as any other, in ${mode} (#643)`, async () => {
      const said: string[] = [];
      const warn = console.warn;
      const env = process.env.NODE_ENV;
      console.warn = (m: string) => said.push(m);
      process.env.NODE_ENV = mode;
      try {
        const calls: unknown[] = [];
        const given = { title: "t", leave: (el: Element) => void calls.push(el.localName), enter: (el: Element) => void calls.push(el.localName) };
        const Card = (p: any) => <p {...p} />;
        const on = signal(true);
        const n = signal(0);
        for (const way of [() => <p {...given} />, () => <p {...(n.value > -1 ? given : {})} />, () => <Card {...given} />, () => <Card {...(n.value > -1 ? given : {})} />]) {
          on.value = true;
          const root = mount(() => <div>{on.value && way()}</div>);
          await tick();
          n.value++;
          expect(html(root)).toBe('<div><p title="t"></p></div>');
          on.value = false;
          await tick();
          expect(html(root)).toBe("<div></div>");
        }
        expect(calls).toEqual([]);
      } finally {
        console.warn = warn;
        if (env === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env;
      }
      if (mode === "production") expect(said).toEqual([]);
      else expect(said[0]).toStartWith("fk: <p leave> does not animate: leave came in an object spread on it");
    });

  test("given to a component whose element has a `ref` of its own: played, and that `ref` called, whichever comes first (#643)", async () => {
    const calls: string[] = [];
    const say = (what: string) => () => void calls.push(what);
    const own = say("own");
    const n = signal(0);
    const After = (p: any) => <p {...p} ref={own} />;
    const Before = (p: any) => <p ref={own} {...p} />;
    const LiveAfter = (p: any) => <p {...(n.value > -1 ? p : {})} ref={own} />;
    const LiveBefore = (p: any) => <p ref={own} {...(n.value > -1 ? p : {})} />;
    const TagAfter = (p: any) => <Dynamic component="p" {...p} ref={own} />;
    const TagBefore = (p: any) => <Dynamic component="p" ref={own} {...p} />;
    const ListAfter = (p: any) => <VirtualList each={[1]} rowHeight={10} height={10} {...p} ref={own}>{(i: any) => <i>{i}</i>}</VirtualList>;
    const ListBefore = (p: any) => <VirtualList each={[1]} rowHeight={10} height={10} ref={own} {...p}>{(i: any) => <i>{i}</i>}</VirtualList>;
    const all = { After, Before, LiveAfter, LiveBefore, TagAfter, TagBefore, ListAfter, ListBefore };
    for (const [name, C] of Object.entries(all))
      for (const given of [undefined, say("given")]) {
        const show = signal(true);
        mount(() => <div>{show.value && (given ? <C enter={say("enter")} leave={say("leave")} ref={given} /> : <C enter={say("enter")} leave={say("leave")} />)}</div>);
        await tick();
        show.value = false;
        await tick();
        // (of two refs on one element, the last wins, as any prop)
        expect([name, given !== undefined, calls.splice(0)]).toEqual([name, given !== undefined, [name.endsWith("Before") && given ? "given" : "own", "enter", "leave"]]);
      }
  });

  test("a component that takes the `ref` out and gives it itself, before the spread or after: tied all the same (#643)", async () => {
    const calls: string[] = [];
    const [enter, leave, given] = ["enter", "leave", "ref"].map((what) => () => void calls.push(what)) as [() => void, () => void, () => void];
    const n = signal(0);
    const Card = (p: any) => <p {...p} />;
    const ways: Record<string, (p: any) => any> = {
      before: ({ ref, ...rest }) => <p ref={ref} {...rest} />,
      after: ({ ref, ...rest }) => <p {...rest} ref={ref} />,
      "before, called by its own": ({ ref, ...rest }) => <p ref={(el: Element) => ref(el)} {...rest} />,
      "before a live spread": ({ ref, ...rest }) => <p ref={ref} {...(n.value > -1 ? rest : {})} />,
      "to a component": ({ ref, ...rest }) => <Card ref={ref} {...rest} />,
      "to Dynamic": ({ ref, ...rest }) => <Dynamic component="p" ref={ref} {...rest} />,
    };
    for (const [name, Way] of Object.entries(ways)) {
      const show = signal(true);
      mount(() => <div>{show.value && <Way enter={enter} leave={leave} ref={given} />}</div>);
      await tick();
      show.value = false;
      await tick();
      expect([name, calls.splice(0)]).toEqual([name, ["ref", "enter", "leave"]]);
    }
  });

  test("a component's own `enter` and `leave`, with another meaning: given to it as they are, through a spread and Dynamic too, on the server and as it hydrates; its own callbacks not called as an animation (#643)", async () => {
    const calls: string[] = [];
    const [enter, leave] = ["enter", "leave"].map((what) => () => void calls.push(what)) as [() => void, () => void];
    const sections = '<section class="fade-in fade-out">a</section><section class="fade-in fade-out">b</section><section class="9h 17h">c</section><section class="9h 17h">d</section>';
    const said: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => said.push(m);
    try {
      const markup = await serverRender("motion", (app) => app.Own({}));
      expect(markup.replace(/<!--.*?-->/g, "")).toContain(sections);
      for (const how of ["hydrated", "made"]) {
        const show = signal(true);
        const page = () => show.value && <ssrPage.Own enter={enter} leave={leave} />;
        const root = document.createElement("div") as unknown as Element;
        document.body.append(root as any);
        let stop: () => void;
        if (how === "hydrated") {
          root.innerHTML = markup;
          stop = hydrate(() => <ssrPage.Own enter={enter} leave={leave} />, root);
        } else stop = render(page, root);
        await tick();
        expect([how, html(root).replace(/<!--.*?-->/g, "").includes(sections), calls.splice(0)]).toEqual([how, true, []]);
        for (const id of ["door", "hall", "dynamic"]) {
          const door = root.querySelector("#" + id) as any;
          fire(door, "mouseenter");
          fire(door, "mouseleave");
          expect([how, id, calls.splice(0)]).toEqual([how, id, ["enter", "leave"]]);
        }
        show.value = false;
        await tick();
        expect([how, calls.splice(0)]).toEqual([how, []]);
        stop();
        root.remove();
      }
      expect(said).toEqual([]);
    } finally {
      console.warn = warn;
    }
  });

  test("on the server: neither run nor written, however they are given (#643)", async () => {
    expect((await serverRender("motion", (app) => app.App())).replace(/<!--.*?-->/g, "")).toBe(
      '<main><section>a</section><section class="card">b</section><section class="card">c</section><section data-t="t">d</section><p>e</p><section class="card">f</section><p>g</p><section>h</section></main>',
    );
  });

  test("`leave` alone given to a component, for an exit in its CSS (#643)", async () => {
    const Card = (p: any) => <p {...p} />;
    const show = signal(true);
    pending = [];
    const root = mount(() => <div>{show.value && <Card class="c" leave>x</Card>}</div>);
    expect(html(root)).toBe('<div><p class="c">x</p></div>');
    show.value = false;
    await tick();
    expect(html(root)).toBe('<div><p class="c" data-leaving>x</p></div>');
    for (const done of pending) done();
    await tick();
    expect(html(root)).toBe("<div></div>");
  });

  test("an Animation returned (Web Animations, a preset): fk waits for its finished", async () => {
    const show = signal(true);
    let end!: () => void;
    const animation = { finished: new Promise<void>((r) => (end = r)) };
    // (as el.animate does: the element lists it, and returns it)
    const animate = (el: Element) => (started.set(el, [animation]), animation);
    const root = mount(() => <div>{show.value && <p leave={animate}>x</p>}</div>);
    show.value = false;
    await tick();
    expect(html(root)).toBe("<div><p data-leaving>x</p></div>");
    end();
    await tick();
    expect(html(root)).toBe("<div></div>");
  });

  test("with a spread on the element: the same", async () => {
    const show = signal(true);
    const out = controlled();
    const props = { class: "a" };
    const root = mount(() => <div>{show.value && <p {...props} leave={out.fn}>x</p>}</div>);
    show.value = false;
    expect(out.calls.length).toBe(1);
    out.ends[0]!();
    await tick();
    expect(html(root)).toBe("<div></div>");
  });
});

describe.skipIf(!compiled)("on a void element (#3)", () => {
  test("enter runs, and leave is waited for", async () => {
    const show = signal(false);
    const entered: Element[] = [];
    const out = controlled();
    const root = mount(() => <div>{show.value && <img src="/a.png" enter={(el: Element) => entered.push(el)} leave={out.fn} />}</div>);
    show.value = true;
    await tick();
    expect(entered.map((el) => el.nodeName)).toEqual(["IMG"]);
    show.value = false;
    await tick();
    expect(html(root)).toBe('<div><img src="/a.png" data-leaving></img></div>');
    out.ends[0]!();
    await tick();
    expect(html(root)).toBe("<div></div>");
  });
});

describe.skipIf(!compiled)("enter", () => {
  test("runs once the element is in the page, with leaving false", async () => {
    const show = signal(false);
    const calls: [boolean, boolean][] = [];
    const root = mount(() => <div>{show.value && <p enter={(el: Element, leaving: boolean) => calls.push([el.parentNode !== null, leaving])}>x</p>}</div>);
    show.value = true;
    expect(calls).toEqual([]);
    await tick();
    expect(calls).toEqual([[true, false]]);
    expect(html(root)).toBe("<div><p>x</p></div>");
  });
});

describe.skipIf(compiled)("enter and leave through the JSX runtime", () => {
  test("not run, and said in development: the element's tag, the prop, the fix", async () => {
    const said: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => said.push(m);
    try {
      const root = mount(() => <p leave={() => null}>x</p>);
      expect(html(root)).toBe("<p>x</p>");
      await tick();
    } finally {
      console.warn = warn;
    }
    expect(said).toEqual(["fk: <p leave> does not animate: leave came in an object spread on it, or through the JSX runtime. Write leave on the element or its component, in a module built with fk's plugin (fk dev, fk build; in tests, its preload)"]);
  });
});

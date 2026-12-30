import { document } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { For, render, signal } from "fk";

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
  test("not run, and said in development: the element's tag, the prop, the fix", () => {
    const said: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => said.push(m);
    try {
      const root = mount(() => <p leave={() => null}>x</p>);
      expect(html(root)).toBe("<p>x</p>");
    } finally {
      console.warn = warn;
    }
    expect(said).toEqual(["fk: <p leave> went through the JSX runtime, not the compiler: its animation does not run. Build the module with fk's plugin (fk dev, fk build; in tests, its preload)"]);
  });
});

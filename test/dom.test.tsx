import { container, document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { batch, context, Dynamic, effect, For, render, signal, onCleanup, untrack } from "fk";
import type { Children } from "fk";

describe("dom", () => {
  test("a child's effect that writes what the region around it read, as it is made: shown (#275)", () => {
    const title = signal("loading");
    const Child = () => (effect(() => void (title.value = "ready")), (<i>c</i>));
    const root = container();
    const stop = render(<div>{() => <p>{String(title.value)}<Child /></p>}</div>, root);
    expect(root.textContent).toBe("readyc");
    // written in the component's body
    const name = signal("a");
    const Names = () => ((name.value = "b"), (<i>c</i>));
    const other = container();
    render(<div><b />{() => <p>{String(name.value)}<Names /></p>}</div>, other);
    expect(other.textContent).toBe("bc");
    stop();
    // a list's row that adds one
    const items = signal(["a"]);
    const Row = (p: { item: string }) => (effect(() => void (untrack(() => items.value.length) < 2 && (items.value = [...untrack(() => items.value), "b"]))), (<i>{p.item}</i>));
    const stopList = render(<div><For each={items}>{(item: string) => <Row item={item} />}</For></div>, root);
    expect(root.textContent).toBe("ab");
    stopList();
  });
  test("a range's value is held to its own min, max and step, not to those it had as it was set (#623)", () => {
    const at = signal({ value: 150, max: 200, min: -50, low: -20, half: 1.5, step: 0.5, type: "range" });
    const given = { value: 150, max: 200, type: "range" };
    let seen = "";
    const Slider = (p: Record<string, unknown>) => <input type="range" {...p} />;
    const root = container();
    const stop = render(
      <main>
        <input type="range" value={at.value.value} max={at.value.max} ref={(el) => void (seen = el.value)} />
        <input type="range" value={at.value.low} min={at.value.min} />
        <input type="range" value={at.value.half} step={at.value.step} />
        <input value={at.value.value} max={at.value.max} type={at.value.type as "range"} />
        <input type="range" value="150" max={at.value.max} />
        <input {...given} />
        <Slider value={at.value.value} max={at.value.max} />
      </main>,
      root,
    );
    const values = () => [...root.querySelectorAll("input")].map((el) => el.value).join(" ");
    expect(values()).toBe("150 -20 1.5 150 150 150 150");
    expect(seen).toBe("150");
    // all of them changed at once (with no compiler, `at.value.max` is read once)
    at.value = { ...at.value, value: 350, max: 400, low: -90, min: -100, half: 0.25, step: 0.25 };
    if (process.env.FK_COMPILE !== "0") expect(values()).toBe("350 -90 0.25 350 150 150 350");
    stop();
  });
  test("a range's max that comes after its value gives back what was cut, not what the reader chose (#623)", () => {
    const value = signal(150), max = signal(100);
    const root = container();
    const stop = render(<p><input type="range" value={value} max={max} /><input type="range" value={value} max={max} /></p>, root);
    const [a, b] = [...root.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
    expect(a.value).toBe("100");
    b.value = "70";
    max.value = 200;
    expect([a.value, b.value]).toEqual(["150", "70"]);
    max.value = 100;
    batch(() => {
      value.value = 180;
      max.value = 300;
    });
    expect([a.value, b.value]).toEqual(["180", "180"]);
    // the reader stops at the end, where the value was cut to: their number, not what is left of the app's
    max.value = 100;
    expect([a.value, b.value]).toEqual(["100", "100"]);
    for (const at of ["60", "100"]) (b.value = at), fire(b, "input");
    max.value = 200;
    expect([a.value, b.value]).toEqual(["180", "100"]);
    // until the app gives another
    value.value = 190;
    max.value = 100;
    max.value = 200;
    expect([a.value, b.value]).toEqual(["190", "190"]);
    stop();
  });
  test("an onInput that gives a range its value back keeps what it gave, cut or not (#623)", () => {
    const value = signal(150), max = signal(100);
    const root = container();
    const stop = render(<input type="range" value={value} max={max} onInput={(e) => (value.value = Number(e.currentTarget.value) + 80)} />, root);
    const el = root.querySelector("input") as HTMLInputElement;
    (el.value = "90"), fire(el, "input");
    expect([value.value, el.value]).toEqual([170, "100"]);
    max.value = 200;
    expect(el.value).toBe("170");
    stop();
  });
  test("an <input>'s props are read in the order written, its value too (#623)", () => {
    const Fields = () => {
      let n = 0;
      const next = () => "x" + ++n;
      const q = [150, 200];
      const Dyn = (p: Record<string, unknown>) => <input {...p} />;
      return (
        <main>
          <input value={next()} placeholder={next()} />
          <input {...{}} value={next()} placeholder={next()} />
          <Dyn value={next()} placeholder={next()} />
          <input type="range" value={q.shift()} max={q.shift()} />
        </main>
      );
    };
    const root = container();
    const stop = render(<Fields />, root);
    const read = [...root.querySelectorAll("input")].map((el) => el.value + "/" + (el.getAttribute("placeholder") ?? el.getAttribute("max")));
    expect(read).toEqual(["x1/x2", "x3/x4", "x5/x6", "150/200"]);
    stop();
  });
  test("a form's reset goes back to what its fields came with, made in the browser too (#624)", () => {
    const name = signal("Ada"), city = signal("b"), options = signal<string[]>([]);
    const props: Record<string, unknown> = { value: "spread" };
    const root = container();
    const stop = render(
      <form>
        <input value={name.value} />
        <input value={name} />
        <input type="checkbox" checked={name.peek() === "Ada"} />
        <input type="checkbox" />
        <input {...props} />
        <input value="Ada" defaultValue="its own" />
        <textarea value={name.value} />
        <select value={city.value}><option value="a">A</option><option value="b">B</option></select>
        <select><option value="a">A</option><option value="b" selected={city.peek() === "b"}>B</option></select>
        <select value={city.value}>{() => options.value.map((o) => <option value={o}>{o}</option>)}</select>
      </form>,
      root,
    );
    const form = root.querySelector("form")! as HTMLFormElement;
    const fields = () => [...form.querySelectorAll<HTMLInputElement>("input, textarea, select")];
    const values = () => fields().map((el) => (el.getAttribute("type") === "checkbox" ? el.checked : el.value)).join(" ");
    // (the last one's options come after it)
    options.value = ["a", "b"];
    expect(values()).toBe("Ada Ada true false spread Ada Ada b b b");
    // changed by the app, then by the reader
    name.value = "Bob";
    city.value = "a";
    for (const el of fields()) el.getAttribute("type") === "checkbox" ? (el.checked = !el.checked) : (el.value = el.nodeName === "SELECT" ? "a" : "typed");
    form.reset();
    expect(values()).toBe("Ada Ada true false spread its own Ada b b b");
    stop();
  });
  test("a reset goes back to a default written with the value, an empty one too, and to nothing that came later (#624)", () => {
    const on = signal(false);
    const Field = (p: Record<string, unknown>) => <input {...p} />;
    const root = container();
    document.body.appendChild(root as never);
    const stop = render(
      <form>
        <input defaultValue="" value="q" />
        <input value="q" defaultValue="" />
        <Field defaultValue="" value="q" />
        <textarea defaultValue="" value="q" />
        <input type="checkbox" defaultChecked={false} checked={!on.peek()} />
        <Field type="checkbox" defaultChecked={false} checked />
        <input type="checkbox" defaultValue="" value="v" checked={!on.peek()} />
        <input {...(on.value ? { value: "later" } : {})} />
        <input type="checkbox" {...(on.value ? { checked: true } : {})} />
        <select {...(on.value ? { value: "b" } : {})}><option value="a">A</option><option value="b">B</option></select>
      </form>,
      root,
    );
    const form = root.querySelector("form")! as HTMLFormElement;
    const values = () => [...form.querySelectorAll<HTMLInputElement>("input, textarea, select")].map((el) => (el.getAttribute("type") === "checkbox" ? el.checked : el.value));
    expect(values()).toEqual(["q", "q", "q", "q", true, true, true, "", false, "a"]);
    on.value = true;
    if (process.env.FK_COMPILE !== "0") expect(values().slice(7)).toEqual(["later", true, "b"]);
    form.reset();
    expect(values()).toEqual(["", "", "", "", false, false, true, "", false, "a"]);
    stop();
    root.remove();
  });
  test("a field being typed in is not written what it has: \"-\" and a date half typed have no value yet (#767)", () => {
    const text = signal("10"), number = signal(10), form = signal({ price: "10" });
    const root = container();
    document.body.appendChild(root as never);
    const stop = render(
      <form>
        <input type="number" value={text} onInput={(e) => (text.value = e.currentTarget.value)} />
        <input type="number" value={number} onInput={(e) => (number.value = Number(e.currentTarget.value || NaN))} />
        <input type="number" value={() => form.value.price} onInput={(e) => (form.value = { price: e.currentTarget.value })} />
      </form>,
      root,
    );
    const [a, b, c] = [...root.querySelectorAll("input")] as (HTMLInputElement & { shown: string })[];
    // each key as the reader presses it, after what is shown by then
    const type = (el: typeof a, keys: string) => {
      el!.focus();
      el!.shown = "";
      return [...keys].map((k) => ((el!.shown += k), fire(el as never, "input"), el!.shown));
    };
    expect(type(a, "-0.5")).toEqual(["-", "-0", "-0.", "-0.5"]);
    expect(type(b, "-0.5")).toEqual(["-", "-0", "-0.", "-0.5"]);
    expect(type(c, "1e3")).toEqual(["1", "1e", "1e3"]);
    expect([text.value, number.value, form.value.price]).toEqual(["-0.5", -0.5, "1e3"]);
    // another value than the one typed is written, and so is "" once the reader is elsewhere (a "Clear" button)
    text.value = "7";
    type(c, "1e");
    a!.focus();
    form.value = { price: "" };
    expect([a!.shown, c!.shown]).toEqual(["7", ""]);
    stop();
    root.remove();
  });
  test("a field typed in, in a shadow root: as in the page (#767)", () => {
    const price = signal("10");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const stop = render(<input type="number" value={price} onInput={(e) => (price.value = e.currentTarget.value)} />, root as never);
    const el = root.querySelector("input") as unknown as HTMLInputElement & { shown: string };
    el.focus();
    el.shown = "-";
    fire(el as never, "input");
    expect([price.value, el.shown]).toEqual(["", "-"]);
    stop();
    host.remove();
  });
  test("no value given is none, not an empty one: what the server's HTML has (#769)", () => {
    const text = signal<string | undefined>(undefined), done = signal<number | null>(null);
    const Check = (p: { type: "checkbox" | "radio"; value?: string }) => <input type={p.type} value={p.value} />;
    const Pick = (p: { value?: string; multiple?: boolean; size?: number }) => (
      <select value={p.value} multiple={p.multiple} size={p.size}><option value={undefined}>S</option><option>M</option></select>
    );
    const root = container();
    const stop = render(
      <form>
        <Check type="checkbox" /><Check type="radio" /><input type="checkbox" value={text} /><input type="submit" value={text} /><input {...{ type: "checkbox", value: null }} />
        <Pick /><Pick multiple /><Pick size={3} />
        <select value={text}><option disabled>a</option><option value="b">B</option><option value="c">C</option></select>
        <progress value={done} /><li value={done}>one</li>
      </form>,
      root,
    );
    const inputs = () => [...root.querySelectorAll("input")].map((el) => el.value);
    const selects = () => [...root.querySelectorAll("select")].map((el) => (el.selectedIndex < 0 ? null : el.value));
    const others = () => [...root.querySelectorAll("progress, li, [type=submit]")].map((el) => el.getAttribute("value"));
    const none = [["on", "on", "on", "", "on"], ["S", null, null, "b"], [null, null, null]];
    expect([inputs(), selects(), others()]).toEqual(none);
    text.value = "c";
    expect(selects()).toEqual(["S", null, null, "c"]);
    text.value = "b";
    done.value = 0;
    expect([inputs(), selects(), others()]).toEqual([["on", "on", "b", "b", "on"], ["S", null, null, "b"], ["b", "0", "0"]]);
    text.value = undefined;
    done.value = null;
    expect([inputs(), selects(), others()]).toEqual(none);
    stop();
  });
  test("no value given to an app's own element: its property is emptied, as before (#769)", () => {
    const text = signal<string | undefined>("a");
    const root = container();
    const stop = render(<Dynamic component="my-field" value={text} />, root);
    const el = root.querySelector("my-field") as HTMLInputElement;
    expect(el.value).toBe("a");
    text.value = undefined;
    expect(el.value).toBe("");
    stop();
  });
  test("a list <select> made here has none chosen, its options before its `multiple` or `size` (#769)", () => {
    const Pick = (p: { multiple?: boolean; size?: number; pick?: string }) => (
      <select multiple={p.multiple} size={p.size}>{["S", "M"].map((o) => <option selected={o === p.pick}>{o}</option>)}</select>
    );
    const root = container();
    const stop = render(<form><Pick /><Pick multiple /><Pick size={3} /><Pick multiple pick="M" /></form>, root);
    expect([...root.querySelectorAll("select")].map((el) => (el.selectedIndex < 0 ? null : el.value))).toEqual(["S", null, null, "M"]);
    stop();
  });
  test("a <select> given no value has the options written `selected`, as the server's HTML (#769)", () => {
    const value = signal<string | undefined>(undefined);
    const Pick = (p: { value?: string; multiple?: boolean; size?: number; children?: Children }) => <select value={p.value} multiple={p.multiple} size={p.size}>{p.children}</select>;
    const plans = signal(["Free", "Team"]);
    const root = container();
    const stop = render(
      <form>
        <Pick><option>Free</option><option selected>Team</option><option>Company</option></Pick>
        <Pick><option value="">Choose one</option><option selected>Team</option></Pick>
        <Pick multiple><option selected>a</option><option>b</option><option selected>c</option></Pick>
        <Pick size={3}><option>a</option><option selected>b</option></Pick>
        <select value={value}><option>a</option><option selected>b</option><option>c</option></select>
        <Pick>{() => plans.value.map((p) => <option selected={p === "Team"}>{p}</option>)}</Pick>
        <Pick value="Company"><option>Free</option><option selected>Team</option><option>Company</option></Pick>
      </form>,
      root,
    );
    const selects = [...root.querySelectorAll("select")] as HTMLSelectElement[];
    const chosen = () => selects.map((el) => [...el.selectedOptions].map((o) => o.value).join());
    expect(chosen()).toEqual(["Team", "Team", "a,c", "b", "b", "Team", "Company"]);
    // given one, then none again: the first, the app has none for it now
    value.value = "c";
    expect(chosen()[4]).toBe("c");
    value.value = undefined;
    expect(chosen()[4]).toBe("a");
    stop();
  });
  test("a <select> given no value shows its option of \"\", a disabled one too, unless another is written `selected` (#769)", () => {
    const value = signal<string | undefined>(undefined);
    const late = signal<string[]>([]);
    const all = signal<string[]>([]);
    const Pick = (p: { value?: string; size?: number; children?: Children }) => <select value={p.value} size={p.size}>{p.children}</select>;
    const Given = (p: Record<string, unknown>) => <select {...p} />;
    const Choose = () => <option value="" disabled>Choose a plan</option>;
    const root = container();
    const stop = render(
      <form>
        <Pick><option value="" disabled>Choose a plan</option><option>Free</option></Pick>
        <Pick><option>Free</option><option value="" disabled>Choose a plan</option></Pick>
        <Pick><Choose /><option selected>Team</option></Pick>
        <Pick size={3}><option value="">Any</option><option>Free</option></Pick>
        <select value={value}><option value="" disabled>Choose a plan</option><option>Free</option></select>
        <Pick><Choose />{() => late.value.map((p) => <option>{p}</option>)}</Pick>
        <Pick>{() => all.value.map((p) => <option value={p} disabled={p === ""}>{p}</option>)}</Pick>
        <Given value={undefined}><option value="" disabled>Choose a plan</option><option>Free</option></Given>
        <Given><option value="" disabled>Choose a plan</option><option>Free</option></Given>
        <Given value="Free"><option>Team</option><option>Free</option></Given>
      </form>,
      root,
    );
    const selects = [...root.querySelectorAll("select")] as HTMLSelectElement[];
    const chosen = () => selects.map((el) => (el.selectedIndex < 0 ? null : el.value));
    // (the last but one has no `value` written: the browser's, which passes over a disabled one)
    expect(chosen()).toEqual(["", "", "Team", "", "", "", null, "", "Free", "Free"]);
    batch(() => ((late.value = ["Free", "Team"]), (all.value = ["", "Free"])));
    expect(chosen()).toEqual(["", "", "Team", "", "", "", "", "", "Free", "Free"]);
    // what a reset goes back to
    expect(selects.map((el) => [...el.options].filter((o) => o.defaultSelected).map((o) => o.value))).toEqual([[""], [""], ["Team"], [""], [""], [""], [""], [""], [], ["Free"]]);
    value.value = "Free";
    expect(chosen()[4]).toBe("Free");
    value.value = undefined;
    expect(chosen()[4]).toBe("");
    // the reader's pick stays as the options change
    selects[6]!.value = "Free";
    selects[6]!.dispatchEvent(new Event("change"));
    all.value = ["", "Free", "Team"];
    expect(chosen()[6]).toBe("Free");
    stop();
  });
  test("a <select> with options that come before one of its template's has the browser's choice of them all (#789)", () => {
    const list = signal(["x", "y"]);
    const on = signal(true);
    const Opt = (p: { selected?: boolean; disabled?: boolean; children?: Children }) => <option selected={p.selected} disabled={p.disabled}>{p.children}</option>;
    const Sel = (p: { value?: string; children?: Children }) => <select value={p.value}>{p.children}<option>o</option></select>;
    const root = container();
    const stop = render(
      <form>
        <select><For each={list}>{(x) => <option>{x}</option>}</For><option>o</option></select>
        <select>{list.value.map((x) => <option>{x}</option>)}<option>o</option></select>
        <select>{on.value && <option>x</option>}<option>o</option></select>
        <select><Opt>x</Opt><option>o</option></select>
        <select><optgroup label="g">{list.value.map((x) => <option>{x}</option>)}</optgroup><option>o</option></select>
        <select><Opt disabled>x</Opt><Opt>y</Opt><option>o</option></select>
        <select><option disabled={on.value}>x</option><option>o</option></select>
        <select><Opt selected>x</Opt><option>o</option><Opt>z</Opt></select>
        <select><Opt selected>x</Opt><option selected>o</option></select>
        <select size={3}><Opt>x</Opt><option>o</option></select>
        <select size="3"><Opt>x</Opt><option selected>o</option></select>
        <select multiple><Opt selected>x</Opt><option>o</option><option selected>p</option></select>
        <Sel><Opt>x</Opt></Sel>
        <Sel value="o"><Opt>x</Opt></Sel>
        <Sel value={undefined}><option value="">Choose</option></Sel>
        <select><option>a</option><Opt>x</Opt></select>
      </form>,
      root,
    );
    const chosen = () => [...root.querySelectorAll("select")].map((el) => [...(el as HTMLSelectElement).selectedOptions].map((o) => o.textContent).join());
    const first = ["x", "x", "x", "x", "x", "y", "o", "x", "o", "", "o", "x,p", "x", "o", "Choose", "a"];
    expect(chosen()).toEqual(first);
    // options that come later change no choice
    list.value = ["w", "x", "y"];
    expect(chosen()).toEqual(first);
    stop();
  });
  test("a server function given as a value is never called: a form's action is its URL (#490)", () => {
    let calls = 0;
    const fn = Object.assign(async () => void calls++, { url: "/__fk/fn/lib%2Ff.ts%23wipe" });
    const on = signal(false);
    const yes = signal(true);
    const Passed = (p: { action: typeof fn }) => <form action={p.action} />;
    const root = container();
    render(
      <div>
        <form action={fn}>
          <button formaction={() => (on.value ? fn : undefined)} />
          <button formaction={yes.value ? fn : undefined} />
        </form>
        <form {...{ action: fn }} />
        <Passed action={fn} />
        <p>{fn as never}</p>
        <p>a {() => (on.value ? (fn as never) : "b")}</p>
      </div>,
      root,
    );
    on.value = true;
    expect([...root.querySelectorAll("form")].map((f) => f.getAttribute("action"))).toEqual([fn.url, fn.url, fn.url]);
    expect([...root.querySelectorAll("button")].map((b) => b.getAttribute("formaction"))).toEqual([fn.url, fn.url]);
    expect([...root.querySelectorAll("p")].map((p) => p.textContent)).toEqual([fn.url, "a " + fn.url]);
    expect(calls).toBe(0);
  });
  test("unmounting takes out the app's own nodes, not the container's others (#374)", () => {
    const root = container();
    root.innerHTML = "<header></header>text";
    const on = signal(false);
    const items = signal([1]);
    const a = render(() => [() => (on.value ? <b>first</b> : null), <p>a</p>, <For each={items}>{(n: number) => <i>{n}</i>}</For>], root);
    const b = render(<u>b</u>, root);
    const none = render(null, root);
    // its ends changed since it was made
    on.value = true;
    items.value = [1, 2, 3];
    expect(root.textContent).toBe("textfirsta123b");
    a();
    none();
    expect(root.innerHTML).toBe("<header></header>text<u>b</u>");
    b();
    expect(root.innerHTML).toBe("<header></header>text");
    // a node its own cleanup took out, or moved elsewhere
    const c = render(() => { const el = document.createElement("em"); onCleanup(() => el.remove()); return [el, <s>s</s>]; }, root);
    c();
    expect(root.innerHTML).toBe("<header></header>text");
  });
  test("static elements and attributes", () => {
    const root = container();
    render(
      <div id="a" class="box" hidden>
        hi <b>world</b>
      </div>,
      root,
    );
    expect(root.innerHTML).toBe('<div id="a" class="box" hidden>hi <b>world</b></div>');
  });

  test("reactive text and attribute update the same node", () => {
    const root = container();
    const n = signal(1);
    render(<p title={() => `t${n.value}`}>{n}</p>, root);
    const p = root.firstChild!;
    const txt = p.firstChild;
    n.value = 2;
    expect(root.innerHTML).toBe('<p title="t2">2</p>');
    expect(p.firstChild).toBe(txt); // same text node
  });

  test("effects run after the DOM is updated", () => {
    const root = container();
    const count = signal(0);
    const other = signal("a");
    let p: any;
    const seen: string[] = [];
    const App = () => {
      effect(() => {
        const c = count.value;
        if (p) seen.push(`count=${c} dom=${p.textContent}`);
        if (c === 2) other.value = "b"; // a write from an effect updates the DOM before the next effect
      });
      effect(() => {
        const o = other.value;
        if (p) seen.push(`other=${o} dom=${p.lastChild.textContent}`);
      });
      return (
        <p ref={(e) => (p = e)}>
          {count}
          <b>{other}</b>
        </p>
      );
    };
    render(<App />, root);
    count.value = 1;
    batch(() => (count.value = 2));
    expect(seen).toEqual(["count=1 dom=1a", "count=2 dom=2a", "other=b dom=b"]);
  });

  test("components run only once", () => {
    const root = container();
    const n = signal(0);
    let runs = 0;
    const C = () => (runs++, <span>{n}</span>);
    render(<C />, root);
    n.value = 1;
    n.value = 2;
    expect(runs).toBe(1);
    expect(root.innerHTML).toBe("<span>2</span>");
  });

  test("delegated events", () => {
    const root = container();
    const n = signal(0);
    render(<button onClick={() => n.value = ((x) => x + 1)(n.value)}>{n}</button>, root);
    fire(root.firstChild, "click");
    fire(root.firstChild, "click");
    expect(root.textContent).toBe("2");
  });

  test("delegated events in a shadow root fk renders in: its handlers run, once each, stopPropagation holds; not composed ones too", () => {
    const counts: Record<string, number> = {};
    const hit = (k: string) => () => (counts[k] = (counts[k] ?? 0) + 1);
    // fk outside, around the host
    const outside = container();
    document.body.appendChild(outside as any);
    render(<div onClick={hit("wrap")} />, outside);
    const host = (outside.firstChild as any).appendChild(document.createElement("div"));
    const root = host.attachShadow({ mode: "open" });
    render(
      <div onClick={hit("parent")}>
        <button onClick={hit("in")}>in</button>
        <button onClick={(e: Event) => (e.stopPropagation(), hit("stop")())}>stop</button>
        <input onChange={hit("change")} />
      </div>,
      root,
    );
    const [inside, stop, input] = root.firstChild.childNodes;
    inside.click();
    stop.click();
    // a change does not leave its shadow root
    fire(input, "change");
    expect(counts).toEqual({ in: 1, parent: 1, wrap: 1, stop: 1, change: 1 });
    document.body.removeChild(outside as any);
  });

  test("non-delegated and custom events run batched handlers", () => {
    const root = container();
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    render(
      <div
        onMouseEnter={() => (a.value = ((x) => x + 1)(a.value), b.value = ((x) => x + 1)(b.value))}
        on:custom={function (this: Element) { a.value = this === root.firstChild ? 10 : -1; }}
      >
        {() => (runs++, `${a.value}-${b.value}`)}
      </div>,
      root,
    );
    fire(root.firstChild, "mouseenter");
    expect(root.textContent).toBe("1-1");
    expect(runs).toBe(2); // one initial run + one batched update
    fire(root.firstChild, "custom");
    expect(root.textContent).toBe("10-1");
  });

  test("dynamic region between siblings", () => {
    const root = container();
    const items = signal(["a", "b"]);
    render(
      <ul>
        <li>start</li>
        {() => items.value.map((x) => <li>{x}</li>)}
        <li>end</li>
      </ul>,
      root,
    );
    // compiled templates anchor regions on a comment marker; ignore it here
    const html = () => root.innerHTML.replace(/<!---->/g, "");
    items.value = ["c"];
    expect(html()).toBe("<ul><li>start</li><li>c</li><li>end</li></ul>");
    items.value = [];
    expect(html()).toBe("<ul><li>start</li><li>end</li></ul>");
  });

  test("a branch toggles and disposes the inactive branch", () => {
    const root = container();
    const on = signal(false);
    let cleanups = 0;
    const Child = () => {
      onCleanup(() => cleanups++);
      return <b>yes</b>;
    };
    render(
      <div>
        {() => (on.value ? <>
          <Child />
        </> : <i>no</i>)}
      </div>,
      root,
    );
    expect(root.innerHTML).toBe("<div><i>no</i></div>");
    on.value = true;
    expect(root.innerHTML).toBe("<div><b>yes</b></div>");
    on.value = false;
    expect(cleanups).toBe(1);
    expect(root.innerHTML).toBe("<div><i>no</i></div>");
  });

  test("Context respects parent → child order", () => {
    const root = container();
    const Ctx = context("default");
    const Read = () => <span>{Ctx.value}</span>;
    render(
      <div>
        <Read />
        <Ctx value="injected">
          <p>
            <Read />
          </p>
        </Ctx>
      </div>,
      root,
    );
    expect(root.innerHTML).toBe("<div><span>default</span><p><span>injected</span></p></div>");
  });

  // (live through the compiler: the JSX runtime reads a prop once)
  test.skipIf(process.env.FK_COMPILE === "0")("a provider's value stays live, nested ones the nearest", () => {
    const root = container();
    const Theme = context("light");
    const theme = signal("dark");
    const Read = () => <i>{Theme.value}</i>;
    render(
      <div>
        <Read />
        <Theme value={theme.value}>
          <Read />
          <Theme value="blue">
            <Read />
          </Theme>
        </Theme>
      </div>,
      root,
    );
    expect(root.innerHTML.replace(/<!---->/g, "")).toBe("<div><i>light</i><i>dark</i><i>blue</i></div>");
    theme.value = "dim";
    expect(root.innerHTML.replace(/<!---->/g, "")).toBe("<div><i>light</i><i>dim</i><i>blue</i></div>");
  });

  test("SVG uses the correct namespace", () => {
    const root = container();
    render(
      <svg>
        <circle r="5" />
      </svg>,
      root,
    );
    const circle = root.firstChild!.firstChild as any;
    expect(circle.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  test("reactive style and class objects", () => {
    const root = container();
    const on = signal(false);
    render(<div class={{ a: on }} style={{ color: () => (on.value ? "red" : undefined) }} />, root);
    on.value = true;
    expect(root.innerHTML).toBe('<div class="a" style="color: red;"></div>');
  });

  test("two copies of fk on a page (a widget built apart): each handler runs once, in its own batch, and no id is given twice (#659)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-copies-"));
    try {
      const copies = [];
      for (const naming of ["a.js", "b.js"]) {
        const r = await Bun.build({ entrypoints: [join(import.meta.dir, "copies/app.tsx")], outdir: dir, target: "browser", naming, plugins: [fk()] });
        expect(r.success).toBe(true);
        const root = container();
        document.body.appendChild(root as never);
        copies.push({ root, ...((await import(join(dir, naming))) as typeof import("./copies/app")).start(root) });
      }
      await Bun.sleep(1);
      for (const { root } of copies) for (const button of root.querySelectorAll("button")) fire(button, "click");
      expect(copies.map(({ n, seen }) => [n.value, seen])).toEqual([[1, ["00", "11"]], [1, ["00", "11"]]]);
      // (the components are the compiler's)
      if (process.env.FK_COMPILE !== "0") {
        const lists = copies.map(({ root }) => root.querySelector("ul")!);
        for (const list of lists) list.focus(), fire(list, "keydown", { key: "ArrowDown" });
        const active = lists.map((l) => l.getAttribute("aria-activedescendant"));
        expect(active.map((id, i) => lists[i]!.contains(document.getElementById(id!) as never))).toEqual([true, true]);
        expect(new Set(active).size).toBe(2);
      }
      for (const { root, stop } of copies) stop(), root.remove();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("what is in a shadow root's slot: its handlers run once, then those around the slot, then the page's (#677)", () => {
    for (const inner of ["open", "closed"] as const)
      for (const outer of ["open", "closed"] as const) {
        const seen: string[] = [];
        const host = (mode: "open" | "closed", content: () => unknown) => (el: Element) => void render(content, el.attachShadow({ mode }) as unknown as Element);
        const root = container();
        document.body.appendChild(root as never);
        // a card in the shadow root of another, its slot in that one's
        const card = host(inner, () => <section onClick={() => seen.push("inner")} onChange={() => seen.push("changed")}><slot /></section>);
        const stop = render(
          () => (
            <main onClick={() => seen.push("page")}>
              <div ref={host(outer, () => <article onClick={() => seen.push("outer")}><div ref={card}><slot /></div></article>)}>
                <button onClick={() => seen.push("button")}>B</button>
                <i onClick={(e) => (e.stopPropagation(), seen.push("stopped"))} />
                <input onChange={() => seen.push("input")} />
              </div>
            </main>
          ),
          root,
        );
        const [button, i, input] = ["button", "i", "input"].map((t) => root.querySelector(t)!);
        const click = new Event("click", { bubbles: true, composed: true });
        const sent = (el: Element, e: Event) => ((seen.length = 0), el.dispatchEvent(e), seen.join());
        // the same event, twice
        expect([sent(button!, click), sent(button!, click)]).toEqual(Array(2).fill("button,inner,outer,page"));
        expect([sent(i!, click), sent(input!, new Event("change", { bubbles: true }))]).toEqual(["stopped", "input,changed"]);
        // what the slot is in, clicked itself
        expect(sent(root.querySelector("div")!, click)).toBe("page");
        stop();
        root.remove();
      }
  });

  test("an event sent again runs the handlers each time, at another element too (a script that fills in a form)", () => {
    const seen: string[] = [];
    const root = container();
    document.body.appendChild(root as never);
    const stop = render(() => <form><input id="a" onInput={(e) => seen.push(e.currentTarget.id)} /><input id="b" onInput={(e) => seen.push(e.currentTarget.id)} /></form>, root);
    const input = new Event("input", { bubbles: true });
    for (const field of [...root.querySelectorAll("input"), ...root.querySelectorAll("input")]) field.dispatchEvent(input);
    expect(seen).toEqual(["a", "b", "a", "b"]);
    stop();
    root.remove();
  });

  test("after a delegated click, a window listener sees the window as currentTarget (#189)", () => {
    const root = container();
    let seen: unknown = null;
    const onWindow = (e: Event) => void (seen = e.currentTarget);
    (globalThis as any).window.addEventListener("click", onWindow);
    try {
      render(<button onClick={() => {}}>x</button>, root);
      fire(root.firstChild, "click");
      expect(seen).toBe((globalThis as any).window);
    } finally {
      (globalThis as any).window.removeEventListener("click", onWindow);
    }
  });
});

describe("For by=\"index\"", () => {
  test("rows by position: a row keeps its element (an input its focus) while its value changes", () => {
    const names = signal(["ada", "grace"]);
    let made = 0;
    const root = container();
    render(
      <div>
        <For each={names} by="index">
          {(name, i) => (made++, <input data-i={i} value={() => name.value} />)}
        </For>
      </div>,
      root,
    );
    const first = root.firstChild!.firstChild as HTMLInputElement;
    names.value = ["adal", "grace"];
    names.value = ["adal", "grace", "linus"];
    expect(root.firstChild!.firstChild).toBe(first);
    expect(first.value).toBe("adal");
    expect(made).toBe(3);
    names.value = ["x"];
    expect(root.firstChild!.firstChild).toBe(first);
    expect(first.value).toBe("x");
    expect([...root.firstChild!.childNodes].filter((n) => n.nodeName === "INPUT").length).toBe(1);
  });
});

describe("For", () => {
  const setup = () => {
    const root = container();
    const list = signal<string[]>([]);
    let created = 0;
    render(
      <ul>
        <For each={list} fallback={<li>empty</li>}>
          {(x, i) => (created++, <li>{() => `${i.value}:${x}`}</li>)}
        </For>
      </ul>,
      root,
    );
    const ul = root.firstChild!;
    const lis = () => [...(ul as any).childNodes].filter((n: any) => n.nodeType === 1);
    return { root, list, lis, created: () => created };
  };

  test("fallback, insertion and removal", () => {
    const { root, list } = setup();
    expect(root.textContent).toBe("empty");
    list.value = ["a", "b", "c"];
    expect(root.innerHTML).toBe("<ul><li>0:a</li><li>1:b</li><li>2:c</li></ul>");
    list.value = ["a", "c"];
    expect(root.innerHTML).toBe("<ul><li>0:a</li><li>1:c</li></ul>");
    list.value = [];
    expect(root.textContent).toBe("empty");
  });

  test("reordering preserves nodes and does not recreate rows", () => {
    const { list, lis, created } = setup();
    list.value = ["a", "b", "c", "d", "e"];
    const [a, b, c, d, e] = lis();
    list.value = ["e", "b", "c", "d", "a"]; // swap the ends
    expect(lis()).toEqual([e, b, c, d, a]);
    list.value = ["b", "c", "d", "a", "e"].reverse();
    expect(lis()).toEqual([e, a, d, c, b]);
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:e", "1:a", "2:d", "3:c", "4:b"]);
    expect(created()).toBe(5);
  });

  test("swapping rows keeps every node and fixes indices", () => {
    const { list, lis, created } = setup();
    const items = "abcdefgh".split("");
    list.value = items;
    const nodes = lis();
    list.value = ["a", "g", "c", "d", "e", "f", "b", "h"]; // swap 1 and 6
    expect(lis()).toEqual([nodes[0], nodes[6], nodes[2], nodes[3], nodes[4], nodes[5], nodes[1], nodes[7]]);
    list.value = ["h", "g", "f", "e", "d", "c", "b", "a"]; // nested swaps (full reverse)
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:h", "1:g", "2:f", "3:e", "4:d", "5:c", "6:b", "7:a"]);
    expect(created()).toBe(8);
  });

  test("indices stay correct after inserting and removing in the middle", () => {
    const { list, lis } = setup();
    const texts = () => lis().map((n: any) => n.textContent);
    list.value = ["a", "b", "c", "d"];
    list.value = ["a", "x", "b", "c", "d"];
    expect(texts()).toEqual(["0:a", "1:x", "2:b", "3:c", "4:d"]);
    list.value = ["a", "c", "d"];
    expect(texts()).toEqual(["0:a", "1:c", "2:d"]);
    list.value = ["a", "c", "d", "e"];
    expect(texts()).toEqual(["0:a", "1:c", "2:d", "3:e"]);
  });

  test("mix of insertions, removals and moves", () => {
    const { list, lis } = setup();
    list.value = ["a", "b", "c", "d"];
    const [, b, , d] = lis();
    list.value = ["x", "d", "b", "y"];
    const now = lis();
    expect(now.map((n: any) => n.textContent)).toEqual(["0:x", "1:d", "2:b", "3:y"]);
    expect(now[1]).toBe(d);
    expect(now[2]).toBe(b);
  });

  test("replacing every item clears in bulk and keeps sibling content", () => {
    const { list, lis, created } = setup();
    list.value = ["a", "b", "c"];
    list.value = ["x", "y"];
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:x", "1:y"]);
    expect(created()).toBe(5);

    const root = container();
    const items = signal(["a", "b"]);
    render(
      <ul>
        <li>head</li>
        <For each={items}>{(x) => <li>{x}</li>}</For>
        <li>tail</li>
      </ul>,
      root,
    );
    items.value = ["c", "d", "e"];
    expect(root.innerHTML).toBe("<ul><li>head</li><li>c</li><li>d</li><li>e</li><li>tail</li></ul>");
    items.value = ["f"];
    expect(root.innerHTML).toBe("<ul><li>head</li><li>f</li><li>tail</li></ul>");
  });

  test("row cleanups run on removal, replacement and unmount", () => {
    const root = container();
    const list = signal(["a", "b", "c"]);
    const cleaned: string[] = [];
    const unmount = render(
      <ul>
        <For each={list}>
          {(x) => {
            onCleanup(() => cleaned.push(x));
            return <li>{x}</li>;
          }}
        </For>
      </ul>,
      root,
    );
    list.value = ["a", "c"];
    expect(cleaned).toEqual(["b"]);
    list.value = ["x"];
    expect(cleaned.sort()).toEqual(["a", "b", "c"]);
    unmount();
    expect(cleaned).toContain("x");
  });

  test("duplicate items and multi-node rows", () => {
    const root = container();
    const list = signal(["a", "a", "b"]);
    render(
      <div>
        <For each={list}>{(x) => [<i>{x}</i>, <b>!</b>]}</For>
      </div>,
      root,
    );
    expect(root.textContent).toBe("a!a!b!");
    list.value = ["b", "a"];
    expect(root.textContent).toBe("b!a!");
    list.value = ["a", "b", "a", "a"];
    expect(root.textContent).toBe("a!b!a!a!");
  });

  test("randomized test against the expected result", () => {
    const { list, lis } = setup();
    const pool = "abcdefghijklmnop".split("");
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let round = 0; round < 300; round++) {
      const next = pool.filter(() => rand() > 0.4).sort(() => rand() - 0.5);
      list.value = next;
      const got = lis().map((n: any) => n.textContent);
      const want = next.length ? next.map((x, i) => `${i}:${x}`) : ["empty"];
      expect(got).toEqual(want);
    }
  });
});

describe("For: removals and insertions at one place (rows array updated in place)", () => {
  test("randomized removals and insertions keep rows, order and indexes right", () => {
    const root = container();
    const list = signal<string[]>([]);
    let created = 0;
    render(
      <ul>
        <For each={list}>{(x: string, i: { value: number }) => (created++, <li>{() => `${i.value}:${x}`}</li>)}</For>
      </ul>,
      root,
    );
    const texts = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1).map((n: any) => n.textContent);
    let seed = 7;
    const rand = (k: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * k);
    let items: string[] = ["a0", "a1", "a2"];
    list.value = items;
    let id = 0;
    for (let round = 0; round < 400; round++) {
      const at = rand(items.length + 1);
      const count = 1 + rand(3);
      if (rand(2) === 0 && items.length > 0) items = [...items.slice(0, at), ...items.slice(at + count)];
      else items = [...items.slice(0, at), ...Array.from({ length: count }, () => `n${id++}`), ...items.slice(at)];
      const before = created;
      list.value = items;
      expect(texts()).toEqual(items.map((x, i) => `${i}:${x}`));
      // only the new items made rows
      expect(created - before).toBeLessThanOrEqual(count);
    }
  });
});

describe("For with by (key function)", () => {
  interface Item { id: number; name: string }
  const setup = () => {
    const root = container();
    const list = signal<Item[]>([]);
    let created = 0;
    render(
      <ul>
        <For each={list} by={(r: Item) => r.id}>
          {(item: { value: Item }) => (created++, <li>{() => item.value.name}</li>)}
        </For>
      </ul>,
      root,
    );
    const lis = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1);
    return { list, lis, created: () => created };
  };

  test("rows survive new objects with the same key and show the new data", () => {
    const { list, lis, created } = setup();
    list.value = [{ id: 1, name: "a" }, { id: 2, name: "b" }, { id: 3, name: "c" }];
    const before = lis();
    // a refetch: every object is new, ids are the same, one name changed
    list.value = [{ id: 1, name: "a" }, { id: 2, name: "B" }, { id: 3, name: "c" }];
    expect(lis()).toEqual(before);
    expect(lis().map((n: any) => n.textContent)).toEqual(["a", "B", "c"]);
    expect(created()).toBe(3);
  });

  test("reorders, inserts and removes by key", () => {
    const { list, lis, created } = setup();
    list.value = [1, 2, 3, 4].map((id) => ({ id, name: `n${id}` }));
    const [a, b, , d] = lis();
    list.value = [4, 2, 5, 1].map((id) => ({ id, name: `m${id}` }));
    const now = lis();
    expect(now.map((n: any) => n.textContent)).toEqual(["m4", "m2", "m5", "m1"]);
    expect(now[0]).toBe(d);
    expect(now[1]).toBe(b);
    expect(now[3]).toBe(a);
    expect(created()).toBe(5);
  });
});

describe("Index", () => {
  test("rows stay at their position and only their item changes", () => {
    const root = container();
    const list = signal(["a", "b", "c"]);
    let created = 0;
    render(
      <ul>
        <For by="index" each={list}>{(item, i) => (created++, <li>{() => `${i}:${item.value}`}</li>)}</For>
      </ul>,
      root,
    );
    const lis = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1);
    const before = lis();
    list.value = ["c", "b", "a"];
    expect(lis()).toEqual(before); // same nodes, nothing moved
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:c", "1:b", "2:a"]);
    list.value = ["x", "y", "z", "w"];
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:x", "1:y", "2:z", "3:w"]);
    list.value = ["x"];
    expect(lis().map((n: any) => n.textContent)).toEqual(["0:x"]);
    expect(created).toBe(4);
  });

  test("fallback and cleanup of removed positions", () => {
    const root = container();
    const list = signal<string[]>([]);
    const cleaned: number[] = [];
    render(
      <ul>
        <For by="index" each={list} fallback={<li>empty</li>}>
          {(item, i) => {
            onCleanup(() => cleaned.push(i));
            return <li>{item}</li>;
          }}
        </For>
      </ul>,
      root,
    );
    expect(root.textContent).toBe("empty");
    list.value = ["a", "b", "c"];
    expect(root.textContent).toBe("abc");
    list.value = ["a"];
    expect(cleaned).toEqual([1, 2]);
    list.value = [];
    expect(root.textContent).toBe("empty");
    expect(cleaned).toEqual([1, 2, 0]);
  });
});

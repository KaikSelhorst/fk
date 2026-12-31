// An element's `value`, what it stands for in its component's signal, follows the props of the component it is in (#640).
import { document, fire, key, rightClick, tap } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { batch, Dynamic, For, hydrate, signal } from "fk";
import { VirtualList } from "fk/virtual";
import * as ssrPage from "./ssr/components";
import { serverRender } from "./ssr-helpers";

const tick = () => new Promise((r) => setTimeout(r));
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick();
};
const compiled = process.env.FK_COMPILE !== "0";
let host: any;
let stop: (() => void) | undefined;
const page = async (code: () => unknown) => {
  const { render } = await import("fk");
  host = document.body.appendChild(document.createElement("div") as any);
  stop = render(code, host);
  await tick();
};
const $ = (id: string): any => document.getElementById(id);
const attr = (id: string, name: string) => $(id).getAttribute(name);
const shown = (id: string) => $(id).matches(":popover-open");
const active = () => (document.activeElement as any).id;
afterEach(async () => {
  stop?.();
  host?.remove();
  (document.activeElement as any).blur();
  await settle();
});
type User = { id: number };

describe.skipIf(!compiled)("a component's value follows its props (#640)", () => {
  test("however the prop is written: p.x, nested, destructured, a default, a template string, a function, a spread, <Dynamic>, a component's own button", async () => {
    const user = signal<User>({ id: 1 });
    const edit = signal<unknown>(null);
    const Plain = (p: { id: number }) => <button id="plain" opens={edit} value={p.id}>{p.id}</button>;
    const Nested = (p: { user: User }) => <button id="nested" opens={edit} value={p.user.id}>{p.user.id}</button>;
    const Taken = ({ user }: { user: User }) => <button id="taken" opens={edit} value={user.id}>{user.id}</button>;
    const Default = ({ id = 7 }: { id?: number }) => <button id="default" opens={edit} value={id}>{id}</button>;
    const Text = (p: { id: number }) => <button id="text" opens={edit} value={`u${p.id}`}>{`u${p.id}`}</button>;
    const Fn = (p: { id: number }) => {
      const id = () => p.id * 10;
      return <button id="fn" opens={edit} value={id()}>{id()}</button>;
    };
    const Rest = ({ id, ...rest }: { id: number; title: string }) => <button id="rest" opens={edit} value={id} {...rest}>{id}</button>;
    const Dyn = (p: { id: number }) => <Dynamic component="button" id="dyn" opens={edit} value={p.id}>{p.id}</Dynamic>;
    const Button = (p: any) => <button {...p} />;
    const Own = (p: { id: number }) => <Button id="own" opens={edit} value={p.id}>{p.id}</Button>;
    const Inner = (p: { id: number }) => <button id="through" opens={edit} value={p.id}>{p.id}</button>;
    const Through = (p: { id: number }) => <Inner {...p} />;
    await page(() => (
      <main>
        <Plain id={user.value.id} /><Nested user={user.value} /><Taken user={user.value} />
        <Default id={user.value.id === 1 ? undefined : user.value.id} /><Text id={user.value.id} /><Fn id={user.value.id} />
        <Rest id={user.value.id} title="t" /><Dyn id={user.value.id} /><Own id={user.value.id} /><Through id={user.value.id} />
      </main>
    ));
    const ids = ["plain", "nested", "taken", "default", "text", "fn", "rest", "dyn", "own", "through"];
    // each one's text, and what a click on it sets: the same
    const wrong = async () => {
      const got: string[] = [];
      for (const id of ids) {
        edit.value = null;
        await tap($(id));
        if (String(edit.value) !== $(id).textContent) got.push(`${id}: ${$(id).textContent}, sets ${edit.value}`);
      }
      return got;
    };
    expect(await wrong()).toEqual([]);
    user.value = { id: 57 };
    await tick();
    expect(ids.map((id) => $(id).textContent)).toEqual(["57", "57", "57", "57", "u57", "570", "57", "57", "57", "57"]);
    expect(await wrong()).toEqual([]);
  });

  test("in a list: a row given another item (<For by>), VirtualList", async () => {
    const users = signal<User[]>([{ id: 1 }, { id: 2 }]);
    const edit = signal<number | null>(null);
    const Row = (p: { user: User; at: string }) => <button id={p.at} opens={edit} value={p.user.id}>{p.user.id}</button>;
    await page(() => (
      <main>
        <For each={users.value} by="index">{(u, i) => <Row user={u.value} at={`r${i}`} />}</For>
        <VirtualList each={users} rowHeight={40} height={200}>{(u, i) => <Row user={u.value} at={`v${i.value}`} />}</VirtualList>
      </main>
    ));
    users.value = [{ id: 8 }, { id: 9 }];
    await tick();
    const got: unknown[] = [];
    for (const id of ["r0", "r1", "v0", "v1"]) {
      await tap($(id));
      got.push(edit.value);
      edit.value = null;
    }
    expect(got).toEqual([8, 9, 8, 9]);
  });

  test("a menu open for 9 whose row becomes 57's closes, the focus on its button, the signal still 9; its button opens it for 57; 9 again, it is open", async () => {
    const user = signal<User>({ id: 9 });
    const open = signal<number | null>(null);
    const Row = (p: { user: User }) => (
      <li>
        <button id="b" opens={open} value={p.user.id}>{p.user.id}</button>
        <div id="m" menu={open} value={p.user.id}><button id="i">Edit {p.user.id}</button></div>
      </li>
    );
    await page(() => <ul><Row user={user.value} /></ul>);
    await tap($("b"));
    await settle();
    expect([open.value, shown("m"), active()]).toEqual([9, true, "i"]);
    user.value = { id: 57 };
    await settle();
    expect([open.value, shown("m"), active()]).toEqual([9, false, "b"]);
    await tap($("b"));
    await settle();
    expect([open.value, shown("m"), $("b").popoverTargetElement === $("m"), attr("b", "aria-haspopup")]).toEqual([57, true, true, "menu"]);
    // the same item, a new object: nothing moves
    user.value = { id: 57 };
    await settle();
    expect([open.value, shown("m"), active()]).toEqual([57, true, "i"]);
    await tap($("i"));
    await settle();
    expect([open.value, shown("m")]).toEqual([null, false]);
    open.value = 9;
    await settle();
    expect(shown("m")).toBe(false);
    user.value = { id: 9 };
    await settle();
    expect([open.value, shown("m")]).toEqual([9, true]);
  });

  test("two rows that swap their items in one change: each button its own popover; a button away from the popover goes with its value", async () => {
    const at = signal([1, 2]);
    const one = signal(1);
    const open = signal<number | null>(null);
    const Row = (p: { id: number; at: string }) => <li><button id={`b${p.at}`} opens={open} value={p.id}>{p.id}</button><div id={`m${p.at}`} popover={open} value={p.id}>{p.id}</div></li>;
    const Far = (p: { id: number }) => <button id="far" opens={open} value={p.id}>{p.id}</button>;
    await page(() => <ul><Row id={at.value[0]!} at="x" /><Row id={at.value[1]!} at="y" /><Far id={one.value} /></ul>);
    const to = () => ["bx", "by", "far"].map((id) => $(id).popoverTargetElement?.id ?? null);
    expect(to()).toEqual(["mx", "my", "mx"]);
    at.value = [2, 1];
    await settle();
    expect(to()).toEqual(["mx", "my", "my"]);
    one.value = 2;
    await settle();
    expect(to()).toEqual(["mx", "my", "mx"]);
    await tap($("far"));
    await settle();
    expect([open.value, shown("mx"), shown("my")]).toEqual([2, true, false]);
    // to a value that no popover has: a button of nothing
    one.value = 5;
    at.value = [3, 4];
    await settle();
    expect([to(), open.value, shown("mx"), attr("far", "aria-haspopup")]).toEqual([["mx", "my", null], 2, false, null]);
  });

  test("tabs: the selected one, its panel, and their ties, as each is given another value", async () => {
    const names = signal(["a", "b"]);
    const view = signal("a");
    const Tab = (p: { v: string; n: string }) => <button id={`t${p.n}`} tab={view} value={p.v}>{p.v}</button>;
    const Panel = (p: { v: string; n: string }) => <div id={`p${p.n}`} tabpanel={view} value={p.v}>{p.v}</div>;
    await page(() => (
      <main>
        <div><Tab n="0" v={names.value[0]!} /><Tab n="1" v={names.value[1]!} /></div>
        <Panel n="0" v={names.value[0]!} /><Panel n="1" v={names.value[1]!} />
      </main>
    ));
    const state = () => ["0", "1"].map((n) => [attr(`t${n}`, "aria-selected"), $(`t${n}`).tabIndex, attr(`t${n}`, "aria-controls") === `p${n}`, $(`p${n}`).hidden, attr(`p${n}`, "aria-labelledby") === `t${n}`]);
    expect(state()).toEqual([["true", 0, true, false, true], ["false", -1, true, true, true]]);
    names.value = ["b", "a"];
    await settle();
    expect([view.value, state()]).toEqual(["a", [["false", -1, true, true, true], ["true", 0, true, false, true]]]);
    await tap($("t0"));
    expect(view.value).toBe("b");
    // none selected: the first in the Tab order
    names.value = ["x", "y"];
    await settle();
    expect([view.value, state().map((x) => x.slice(0, 2))]).toEqual(["b", [["false", 0], ["false", -1]]]);
    $("t0").focus();
    await key("ArrowRight");
    expect(view.value).toBe("y");
  });

  test("options: the chosen one, what the list points at, a click and the keys, as each is given another value", async () => {
    const names = signal(["a", "b", "c"]);
    const size = signal("a");
    const Opt = (p: { v: string; n: number }) => <li id={`o${p.n}`} option={size} value={p.v}>{p.v}</li>;
    await page(() => <ul id="l" listbox={size}>{[0, 1, 2].map((n) => <Opt n={n} v={names.value[n]!} />)}</ul>);
    const state = () => [size.value, attr("l", "aria-activedescendant"), [0, 1, 2].filter((n) => attr(`o${n}`, "aria-selected") === "true")];
    expect(state()).toEqual(["a", "o0", [0]]);
    names.value = ["b", "c", "a"];
    await settle();
    expect(state()).toEqual(["a", "o2", [2]]);
    $("l").focus();
    await key("ArrowUp");
    expect(state()).toEqual(["c", "o1", [1]]);
    await tap($("o0"));
    expect(state()).toEqual(["b", "o0", [0]]);
    names.value = ["x", "y", "z"];
    await settle();
    expect(state()).toEqual(["b", null, []]);
  });

  test("tabs with none selected, given other values: one is in the Tab order", async () => {
    const [view, names] = [signal("a"), signal(["d", "e"])];
    const One = (p: { v: string; n: number }) => <button id={`t${p.n}`} tab={view} value={p.v}>{p.v}</button>;
    await page(() => <div>{[0, 1].map((n) => <One n={n} v={names.value[n]!} />)}</div>);
    const stops = () => [$("t0").tabIndex, $("t1").tabIndex];
    expect(stops()).toEqual([0, -1]);
    names.value = ["f", "g"];
    await settle();
    expect(stops()).toEqual([0, -1]);
    view.value = "b";
    await settle();
    expect(stops()).toEqual([0, -1]);
    names.value = ["f", "b"];
    await settle();
    expect(stops()).toEqual([-1, 0]);
    names.value = ["f", "g"];
    await settle();
    expect(stops()).toEqual([0, -1]);
  });

  test("an option that becomes the active one's in the change that sets the signal: pointed at, whichever is written first", async () => {
    for (const first of ["the signal", "the options"]) {
      const [active, people, size, there] = [signal(1), signal([1, 2]), signal(1), signal(true)];
      const Opt = (p: { id: number; at: number; of: any; name: string }) => <li id={`${p.name}${p.at}`} option={p.of} value={p.id}>{p.id}</li>;
      await page(() => (
        <main>
          <input id="i" combobox={active} />
          <ul>{people.value.map((id, n) => <Opt name="o" at={n} id={id} of={active} />)}</ul>
          <ul id="l" listbox={size}>{there.value && [0, 1].map((n) => <Opt name="s" at={n} id={people.value[n]!} of={size} />)}</ul>
        </main>
      ));
      const state = () => [attr("i", "aria-activedescendant"), attr("l", "aria-activedescendant"), ...["o0", "o1", "s0", "s1"].filter((o) => $(o) && attr(o, "aria-selected") === "true")];
      const both = async (v: number, ids: number[]) => {
        const steps = [() => (active.value = size.value = v), () => (people.value = ids)];
        batch(() => { for (const step of first === "the signal" ? steps : steps.reverse()) step(); });
        await settle();
        return state();
      };
      expect([first, ...state()]).toEqual([first, "o0", "s0", "o0", "s0"]);
      expect([first, ...(await both(3, [3, 4]))]).toEqual([first, "o0", "s0", "o0", "s0"]);
      expect([first, ...(await both(5, [6, 5]))]).toEqual([first, "o1", "s1", "o1", "s1"]);
      // the two swapped, the same one active; and none
      expect([first, ...(await both(5, [5, 6]))]).toEqual([first, "o0", "s0", "o0", "s0"]);
      expect([first, ...(await both(9, [7, 8]))]).toEqual([first, null, null]);
      expect([first, ...(await both(8, [7, 8]))]).toEqual([first, "o1", "s1", "o1", "s1"]);
      // the active one gone
      there.value = false;
      await settle();
      expect(state()).toEqual(["o1", null, "o1"]);
      stop!();
      host.remove();
    }
  });

  test("toggle, closes, dialog, contextmenu, tip: the value of now", async () => {
    const user = signal<User>({ id: 1 });
    const on = signal<number[]>([1]);
    const [dlg, ctx, tip] = [signal<number | null>(null), signal<number | null>(null), signal<number | null>(null)];
    const Row = (p: { user: User }) => (
      <div>
        <button id="t" toggle={on} value={p.user.id}>Star</button>
        <button id="o" opens={dlg} value={p.user.id}>Edit</button>
        <dialog id="d" modal={dlg} value={p.user.id}>{p.user.id}<button id="c" closes={dlg} value={p.user.id}>Close</button></dialog>
        <p id="area" contextmenu={ctx} value={p.user.id}>row</p><div id="cm" menu={ctx} value={p.user.id}><button>Copy</button></div>
        <button id="s" shows={tip} value={p.user.id}>?</button><span id="tip" tooltip={tip} value={p.user.id}>{p.user.id}</span>
        <button id="s2" shows={tip} value={p.user.id === 1 ? 1 : 99} aria-describedby="mine">?</button>
      </div>
    );
    await page(() => <Row user={user.value} />);
    expect([attr("t", "aria-pressed"), attr("s", "aria-describedby"), attr("s2", "aria-describedby")]).toEqual(["true", "tip", "mine tip"]);
    await tap($("o"));
    await settle();
    expect([dlg.value, $("d").open]).toEqual([1, true]);
    user.value = { id: 2 };
    await settle();
    expect([dlg.value, $("d").open, on.value, attr("t", "aria-pressed"), attr("s", "aria-describedby"), attr("s2", "aria-describedby")]).toEqual([1, false, [1], "false", "tip", "mine"]);
    await tap($("o"));
    await settle();
    expect([dlg.value, $("d").open]).toEqual([2, true]);
    await tap($("c"));
    await settle();
    expect([dlg.value, $("d").open]).toEqual([null, false]);
    await tap($("t"));
    expect([on.value, attr("t", "aria-pressed")]).toEqual([[1, 2], "true"]);
    await rightClick($("area"), { clientX: 5, clientY: 5 }, "down");
    await settle();
    expect([ctx.value, shown("cm")]).toEqual([2, true]);
  });

  test("a tip shown by the hover of its button, whose item changes: closed, its signal off; one the app opened: its signal as it was", async () => {
    const [user, tip] = [signal<User>({ id: 1 }), signal<number | null>(null)];
    const far = signal(1);
    const Row = (p: { user: User }) => <div><button id="s" shows={tip} value={p.user.id}>?</button><span id="tip" tooltip={tip} value={p.user.id} data-delay="0">{p.user.id}</span></div>;
    const Far = (p: { id: number }) => <button id="far" shows={tip} value={p.id}>?</button>;
    await page(() => <main><Row user={user.value} /><Far id={far.value} /></main>);
    const hover = async (id: string) => {
      fire($(id), "pointerenter", { pointerType: "mouse" });
      await settle();
    };
    const state = () => [tip.value, shown("tip")];
    await hover("s");
    expect(state()).toEqual([1, true]);
    user.value = { id: 2 };
    await settle();
    expect(state()).toEqual([null, false]);
    // the button alone is another's now, its tip as it was
    far.value = 2;
    await settle();
    await hover("far");
    expect(state()).toEqual([2, true]);
    far.value = 3;
    await settle();
    expect(state()).toEqual([null, false]);
    // hovered before, and opened by the app since: the app's
    far.value = 2;
    await settle();
    await hover("far");
    fire($("far"), "pointerleave", { pointerType: "mouse" });
    await new Promise((r) => setTimeout(r, 130));
    expect(state()).toEqual([null, false]);
    tip.value = 2;
    await settle();
    far.value = 3;
    await settle();
    expect(state()).toEqual([2, true]);
    user.value = { id: 5 };
    await settle();
    expect(state()).toEqual([2, false]);
  });

  test("a row behind a condition, its item gone while its menu, its dialog, its tip are open: closed, their signals off, nothing read of it", async () => {
    const user = signal<User | null>({ id: 1 });
    const [open, dlg, tip, pick, view, on] = [signal<number | null>(1), signal<number | null>(null), signal<number | null>(null), signal(1), signal(1), signal(1)];
    const errors: string[] = [];
    const heard = (e: any) => errors.push(String(e.error ?? e.reason ?? e.message));
    process.on("uncaughtException", heard);
    const Row = (p: { user: User }) => (
      <div>
        <button id="b" opens={open} value={p.user.id}>{p.user.id}</button><div id="m" menu={open} value={p.user.id}><button>{p.user.id}</button></div>
        <button opens={dlg} value={p.user.id}>d</button><dialog id="d" modal={dlg} value={p.user.id}>{p.user.id}</dialog>
        <button id="s" shows={tip} value={p.user.id}>?</button><span id="tip" tooltip={tip} value={p.user.id} data-delay="0">tip</span>
        <ul><li option={pick} value={p.user.id}>o</li></ul><button tab={view} value={p.user.id}>t</button><p tabpanel={view} value={p.user.id}>p</p>
        <button toggle={on} value={p.user.id}>x</button><p toast={on} value={p.user.id} data-duration="20">toast</p>
      </div>
    );
    for (const s of [open, dlg, tip]) {
      user.value = { id: 1 };
      open.value = null;
      s.value = 1;
      await page(() => <main>{user.value && <Row user={user.value} />}</main>);
      if (s === tip) fire($("s"), "pointerenter", { pointerType: "mouse" });
      await settle();
      expect(shown("m") || $("d").open || shown("tip")).toBe(true);
      user.value = null;
      await new Promise((r) => setTimeout(r, 150));
      expect([$("b"), s.value]).toEqual([null, null]);
      stop!();
      host.remove();
    }
    process.off("uncaughtException", heard);
    expect(errors).toEqual([]);
  });

  test("a button clicked in the batch its item changes in (a handler that does both), before the page follows: no error, and the item of now is what opens", async () => {
    const user = signal<User>({ id: 1 });
    const [open, dlg] = [signal<number | null>(null), signal<number | null>(null)];
    const errors: string[] = [];
    const heard = (e: any) => errors.push(String(e.error ?? e.reason ?? e.message ?? e));
    process.on("uncaughtException", heard);
    const Row = (p: { user: User }) => (
      <div>
        <button id="b" opens={open} value={p.user.id}>{p.user.id}</button><div id="m" menu={open} value={p.user.id}><button>{p.user.id}</button></div>
        <button id="e" opens={dlg} value={p.user.id}>d</button><dialog id="d" modal={dlg} value={p.user.id}>{p.user.id}</dialog>
      </div>
    );
    await page(() => <main><Row user={user.value} /></main>);
    batch(() => ((user.value = { id: 2 }), $("b").click()));
    await settle();
    expect([open.value, shown("m")]).toEqual([2, true]);
    open.value = null;
    await settle();
    batch(() => ((user.value = { id: 3 }), $("e").click()));
    await settle();
    expect([dlg.value, $("d").open]).toEqual([3, true]);
    process.off("uncaughtException", heard);
    expect(errors).toEqual([]);
  });

  test("a list whose items are signals (`value={c.value}`): followed, beside a tip or alone, on a component too; an item's own `value` is as it is", async () => {
    const signals = [signal(1), signal(2)];
    const [tip, open] = [signal<number | null>(null), signal<number | null>(null)];
    const Btn = (p: any) => <button {...p} />;
    const items = signal([{ value: 7 }, { value: 8 }]);
    const pick = signal(8);
    await page(() => (
      <main>
        {signals.map((c, i) => <><button id={`s${i}`} shows={tip} value={c.value}>?</button><Btn id={`o${i}`} opens={open} value={c.value}>open</Btn></>)}
        <span id="tip" tooltip={tip} value={9} data-delay="0">nine</span>
        <div id="m" menu={open} value={9}><button>nine</button></div>
        <ul>{items.value.map((o) => <li id={`p${o.value}`} option={pick} value={o.value}>{o.value}</li>)}</ul>
      </main>
    ));
    expect([$("s1").getAttribute("aria-describedby"), $("o1").getAttribute("aria-haspopup")]).toEqual([null, null]);
    signals[1]!.value = 9;
    await settle();
    expect([$("s1").getAttribute("aria-describedby"), $("o1").getAttribute("aria-haspopup"), $("o0").getAttribute("aria-haspopup")]).toEqual(["tip", "menu", null]);
    await tap($("o1"));
    await settle();
    expect([open.value, shown("m")]).toEqual([9, true]);
    expect([$("p7").getAttribute("aria-selected"), $("p8").getAttribute("aria-selected")]).toEqual(["false", "true"]);
  });

  test("an accordion's section, open while the signal's list has its value of now; a value that comes to be none", async () => {
    const user = signal<{ id?: number }>({ id: 1 });
    const sections = signal<unknown>([1, 3]);
    const flag = signal<unknown>(true);
    // (one that is a component's: its value comes with the spread, #699)
    const Section = (q: any) => <details {...q}><summary>{q.value}</summary>…</details>;
    const Row = (p: { user: { id?: number } }) => (
      <div>
        <details id="d" open={sections} value={p.user.id}><summary>{p.user.id}</summary>…</details>
        <Section id="c" open={sections} value={p.user.id} />
        <button id="f" toggle={flag} value={p.user.id}>{p.user.id}</button>
      </div>
    );
    await page(() => <Row user={user.value} />);
    expect([$("d").open, $("c").open, attr("f", "aria-pressed")]).toEqual([true, true, "false"]);
    user.value = { id: 2 };
    await settle();
    expect([$("d").open, $("c").open, sections.value]).toEqual([false, false, [1, 3]]);
    user.value = { id: 3 };
    await settle();
    expect([$("d").open, $("c").open, sections.value]).toEqual([true, true, [1, 3]]);
    user.value = {};
    await settle();
    expect(attr("f", "aria-pressed")).toBe("true");
    await tap($("f"));
    expect(flag.value).toBe(false);
  });

  test("a page of the server's, hydrated: the same", async () => {
    const [user, open, view] = [signal<User>({ id: 1 }), signal<number | null>(null), signal(1)];
    host = document.body.appendChild(document.createElement("div") as any);
    host.innerHTML = await serverRender("components", (app) => app.Follows({ user: { value: { id: 1 } }, open: null, view: { value: 1 } }));
    const b = $("b");
    stop = hydrate(() => ssrPage.Follows({ user, open, view }), host) as unknown as () => void;
    await settle();
    expect([$("b") === b, attr("t", "aria-selected"), $("p").hidden]).toEqual([true, "true", false]);
    user.value = { id: 2 };
    await settle();
    expect([$("b") === b, attr("t", "aria-selected"), $("p").hidden, attr("t", "aria-controls"), attr("p", "aria-labelledby")]).toEqual([true, "false", true, "p", "t"]);
    await tap($("b"));
    await settle();
    expect([open.value, shown("m")]).toEqual([2, true]);
  });
});

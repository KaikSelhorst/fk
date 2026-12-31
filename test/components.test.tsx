// The components' attributes (src/components/, GUIDELINES.md "Components"): compiled only (an app is
// compiled; FK_COMPILE=0 leaves them as attributes). Gone through as a user does (taps, keys, the
// focus, popovers, dialogs): components-page.test.tsx.
import { document, fire, key } from "./dom-shim";
import { describe, expect, spyOn, test } from "bun:test";
import { Dynamic, Dynamic as Tag, For, hydrate, render, signal } from "fk";
import * as ssrPage from "./ssr/components";
import { serverRender } from "./ssr-helpers";

const tick = () => new Promise((r) => setTimeout(r));
const compiled = process.env.FK_COMPILE !== "0";
const mount = async (code: () => unknown) => {
  const { render } = await import("fk");
  const root = document.createElement("div") as unknown as Element;
  render(code, root);
  await tick();
  return root;
};
const byId = (root: Element, id: string): any => root.querySelector(`#${id}`);

describe.skipIf(!compiled)("components", () => {
  test("tab and tabpanel: roles, the selected one, its panel shown, a click selecting another", async () => {
    const view = signal("code");
    const root = await mount(() => (
      <div>
        <div>
          <button id="a" tab={view} value="code">Code</button>
          <button id="b" tab={view} value="preview">Preview</button>
        </div>
        <section id="pa" tabpanel={view} value="code">…</section>
        <section id="pb" tabpanel={view} value="preview">…</section>
      </div>
    ));
    const [a, b, pa, pb] = ["a", "b", "pa", "pb"].map((id) => byId(root, id));
    expect(a.parentNode.getAttribute("role")).toBe("tablist");
    expect([a.getAttribute("role"), a.getAttribute("type"), pa.getAttribute("role")]).toEqual(["tab", "button", "tabpanel"]);
    expect([a.getAttribute("aria-selected"), b.getAttribute("aria-selected"), a.tabIndex, b.tabIndex]).toEqual(["true", "false", 0, -1]);
    expect([pa.hidden, pb.hidden]).toEqual([false, true]);
    // a panel in the Tab order, reached from its tab with nothing to focus in it (#102)
    expect([pa.tabIndex, pb.tabIndex]).toEqual([0, 0]);
    // each tab tied to its panel, both ways
    expect(a.getAttribute("aria-controls")).toBe(pa.getAttribute("id"));
    expect(pb.getAttribute("aria-labelledby")).toBe(b.getAttribute("id"));
    b.click();
    await tick();
    expect(view.value).toBe("preview");
    expect([a.getAttribute("aria-selected"), b.getAttribute("aria-selected"), pa.hidden, pb.hidden]).toEqual(["false", "true", true, false]);
    // the signal set by the app: the same
    view.value = "code";
    await tick();
    expect([a.getAttribute("aria-selected"), pa.hidden]).toEqual(["true", false]);
  });

  test("tabs and options in a wrapper each (a <li>): the list holds them all, the wrappers get role=none (#88)", async () => {
    const view = signal("a");
    const active = signal("x");
    const root = await mount(() => (
      <div>
        <ul id="tabs">
          <li id="la"><button id="a" tab={view} value="a">A</button></li>
          <li><button tab={view} value="b">B</button></li>
        </ul>
        <input id="in" combobox={active} />
        <div id="list">
          <div id="g" role="group"><li id="lx" option={active} value="x">X</li></div>
          <div role="group"><li option={active} value="y">Y</li></div>
        </div>
      </div>
    ));
    await tick();
    expect([byId(root, "tabs").getAttribute("role"), byId(root, "la").getAttribute("role")]).toEqual(["tablist", "none"]);
    expect([byId(root, "list").getAttribute("role"), byId(root, "g").getAttribute("role")]).toEqual(["listbox", "group"]);
    expect(byId(root, "in").getAttribute("aria-controls")).toBe(byId(root, "list").getAttribute("id"));
  });

  test("a list the app wrote (role=tablist) is kept, each of its tabs in it", async () => {
    const view = signal("a");
    const root = await mount(() => (
      <nav id="nav">
        <div id="top" role="tablist"><span id="w"><button tab={view} value="a">A</button></span></div>
        <div id="bottom" role="tablist"><button tab={view} value="b">B</button></div>
      </nav>
    ));
    await tick();
    expect([byId(root, "nav").getAttribute("role"), byId(root, "w").getAttribute("role")]).toEqual([null, null]);
  });

  test("a panel gone (behind a condition): its tab no longer names it; back, named again", async () => {
    const view = signal("a");
    const shown = signal(true);
    const root = await mount(() => (
      <div>
        <div>
          <button id="a" tab={view} value="a">A</button>
        </div>
        {shown.value ? <section tabpanel={view} value="a">…</section> : null}
      </div>
    ));
    const a = byId(root, "a");
    expect(a.getAttribute("aria-controls")).toMatch(/^fk-/);
    shown.value = false;
    await tick();
    expect(a.getAttribute("aria-controls")).toBe(null);
    shown.value = true;
    await tick();
    expect(a.getAttribute("aria-controls")).toMatch(/^fk-/);
  });

  test("a component's value is not the element's: an <li>'s would number it in its <ol>, a spread's would set it", async () => {
    const active = signal("b");
    const view = signal("x");
    const Tab = (p: any) => <button {...p} />;
    const root = await mount(() => (
      <ol>
        <li id="a" option={active} value="b">B</li>
        <Tab id="t" tab={view} value="x">X</Tab>
      </ol>
    ));
    const [li, t] = [byId(root, "a"), byId(root, "t")];
    expect([li.getAttribute("value"), li.value === "b", t.getAttribute("value"), t.value === "x"]).toEqual([null, false, null, false]);
    expect([li.getAttribute("aria-selected"), t.getAttribute("aria-selected")]).toEqual(["true", "true"]);
  });

  test("toggle: a boolean flipped, or one value of a group set", async () => {
    const sound = signal(false);
    const layout = signal("side");
    const root = await mount(() => (
      <div>
        <button id="s" toggle={sound}>Sound</button>
        <button id="x" toggle={layout} value="side">Side</button>
        <button id="y" toggle={layout} value="tabs">Tabs</button>
      </div>
    ));
    const [s, x, y] = ["s", "x", "y"].map((id) => byId(root, id));
    expect([s.getAttribute("aria-pressed"), x.getAttribute("aria-pressed"), y.getAttribute("aria-pressed")]).toEqual(["false", "true", "false"]);
    s.click();
    y.click();
    await tick();
    expect([sound.value, layout.value]).toEqual([true, "tabs"]);
    expect([s.getAttribute("aria-pressed"), x.getAttribute("aria-pressed"), y.getAttribute("aria-pressed")]).toEqual(["true", "false", "true"]);
    // pressed again: a group's value stays (a radio's way), a boolean flips back
    y.click();
    s.click();
    await tick();
    expect([sound.value, layout.value]).toEqual([false, "tabs"]);
  });

  test("combobox and option: roles, the active option, the input pointing at it", async () => {
    const active = signal(0);
    const items = signal(["a", "b", "c"]);
    const root = await mount(() => (
      <div>
        <input id="in" combobox={active} />
        <ul id="list">
          {items.value.map((t, i) => (
            <li option={active} value={i}>{t}</li>
          ))}
        </ul>
      </div>
    ));
    const input = byId(root, "in");
    const list = byId(root, "list");
    const options = [...list.childNodes].filter((n: any) => n.tagName === "LI") as any[];
    expect([input.getAttribute("role"), list.getAttribute("role"), options[0].getAttribute("role")]).toEqual(["combobox", "listbox", "option"]);
    expect(input.getAttribute("aria-controls")).toBe(list.getAttribute("id"));
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0].getAttribute("id"));
    active.value = 2;
    await tick();
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "false", "true"]);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[2].getAttribute("id"));
    // new options (another search): the active one's id given to the input again
    items.value = ["x", "y", "z"];
    await tick();
    const fresh = [...list.childNodes].filter((n: any) => n.tagName === "LI") as any[];
    expect(input.getAttribute("aria-activedescendant")).toBe(fresh[2].getAttribute("id"));
  });

  test("opens and closes: a dialog's buttons set the signal to their value and off", async () => {
    const dialog = signal<string | null>(null);
    const root = await mount(() => (
      <div>
        <button id="o" opens={dialog} value="prefs">Preferences</button>
        <button id="c" closes={dialog}>Close</button>
      </div>
    ));
    byId(root, "o").click();
    expect(dialog.value).toBe("prefs");
    byId(root, "c").click();
    expect(dialog.value).toBe(null);
    expect(byId(root, "o").getAttribute("type")).toBe("button");
  });

  test("a button's onClick runs before its component's change: it reads the state the click was on (#96)", async () => {
    const removing = signal<string | null>("ada");
    const which = signal<string | null>(null);
    const view = signal("a");
    const bold = signal(false);
    const seen: unknown[] = [];
    const root = await mount(() => (
      <div>
        <button id="c" closes={removing} onClick={() => seen.push(removing.value)}>Remove</button>
        <button id="o" opens={which} value="x" onClick={() => seen.push(which.value)}>Open</button>
        <button id="t" tab={view} value="b" onClick={() => seen.push(view.value)}>B</button>
        <button id="g" toggle={bold} onClick={() => seen.push(bold.value)}>Bold</button>
      </div>
    ));
    for (const id of ["c", "o", "t", "g"]) byId(root, id).click();
    expect(seen).toEqual(["ada", null, "a", false]);
    expect([removing.value, which.value, view.value, bold.value]).toEqual([null, "x", "b", true]);
  });

  test("a dialog or a popover that takes the place of an open one of the same signal stays open; one that goes alone turns it off (#353)", async () => {
    for (const kind of ["modal", "popover"]) {
      const open = signal(false);
      const step = signal(1);
      const root = document.createElement("div") as unknown as Element;
      document.body.appendChild(root as any);
      const { render } = await import("fk");
      const dispose = render(
        () =>
          kind === "modal" ? (
            <main>{step.value === 0 ? null : step.value === 1 ? <dialog id="one" modal={open}>one</dialog> : <dialog id="two" modal={open}>two</dialog>}</main>
          ) : (
            <main>{step.value === 0 ? null : step.value === 1 ? <div id="one" popover={open}>one</div> : <div id="two" popover={open}>two</div>}</main>
          ),
        root,
      );
      const shown = (id: string) => byId(root, id)?.matches(kind === "modal" ? "[open]" : ":popover-open");
      open.value = true;
      await tick();
      expect([kind, shown("one")]).toEqual([kind, true]);
      step.value = 2;
      await tick();
      await tick();
      expect([kind, shown("two"), open.value]).toEqual([kind, true, true]);
      step.value = 0;
      await tick();
      await tick();
      expect([kind, open.value]).toEqual([kind, false]);
      dispose();
      root.remove();
    }
  });

  test("a menu, a dialog, a context menu, tabs, a toast in a list's row: gone with the row, nothing of it is kept (#603)", async () => {
    const { render } = await import("fk");
    const s = signal<unknown>(null);
    type R = { id: number };
    const rows: Record<string, (r: R) => import("fk").Children> = {
      menu: (r) => <li><button opens={s} value={r}>⋯</button><div menu={s} value={r}><button>Rename</button></div></li>,
      modal: (r) => <li><button opens={s} value={r}>Edit</button><dialog modal={s} value={r}><button closes={s} value={r}>x</button></dialog></li>,
      contextmenu: (r) => <li><span contextmenu={s} value={r}>a</span><div menu={s} value={r}><button>Rename</button></div></li>,
      tabs: (r) => <li><button tab={s} value={r}>t</button><p tabpanel={s} value={r}>p</p></li>,
      toast: (r) => <li toast={s} value={r} data-duration={0}>t<button closes={s} value={r}>x</button></li>,
    };
    for (const [name, row] of Object.entries(rows)) {
      const list = signal<R[]>([]);
      const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
      const dispose = render(() => <ul>{list.value.map((r) => row(r))}</ul>, root);
      const refs: WeakRef<R>[] = [];
      for (let i = 0; i < 20; i++) {
        list.value = Array.from({ length: 10 }, (_, k) => ({ id: i * 10 + k }));
        for (const r of list.value) refs.push(new WeakRef(r));
        await tick();
      }
      list.value = [];
      const kept = () => refs.filter((r) => r.deref() !== undefined).length;
      // (a few may still be on the stack)
      for (let i = 0; i < 50 && kept() > 10; i++) await tick(), Bun.gc(true);
      expect([name, kept() <= 10]).toEqual([name, true]);
      dispose();
      root.remove();
    }
  });

  test("a dialog made a moment after the open one of its signal and value went, with no button in the page: it stays open (#603)", async () => {
    const { render } = await import("fk");
    const open = signal(true);
    const shown = signal(true);
    const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
    const dispose = render(() => <main>{shown.value ? <dialog id="d" modal={open}>d</dialog> : null}</main>, root);
    await tick();
    expect(byId(root, "d").open).toBe(true);
    shown.value = false;
    // (after the change, before the gone one's close event)
    for (let i = 0; i < 5; i++) await null;
    shown.value = true;
    await tick();
    await tick();
    expect([byId(root, "d").open, open.value]).toEqual([true, true]);
    // gone alone: off
    shown.value = false;
    await tick();
    await tick();
    expect(open.value).toBe(false);
    dispose();
    root.remove();
  });

  test("a leave that throws, or an enter: a dialog, a popover and a menu close all the same, with no animation, and open again (#786)", async () => {
    const real = globalThis.reportError;
    const errors: string[] = [];
    globalThis.reportError = (e: unknown) => void errors.push((e as Error).message);
    const [d, p, m] = [signal(false), signal(false), signal(false)];
    const fails = () => {
      throw new Error("no .card");
    };
    const root = await mount(() => (
      <div>
        <dialog id="d" aria-label="Hi" modal={d} enter={fails} leave={fails}><button>x</button></dialog>
        <div id="p" popover={p} enter={fails} leave={fails}>p</div>
        <div id="m" menu={m} enter={fails} leave={fails}><button>x</button></div>
      </div>
    ));
    document.body.appendChild(root as any);
    try {
      for (const [id, open] of [["d", d], ["p", p], ["m", m]] as const) {
        const el = byId(root, id);
        const now = () => [id, id === "d" ? el.open : el.matches(":popover-open"), el.hasAttribute("data-closing"), errors.splice(0)];
        for (let i = 0; i < 2; i++) {
          open.value = true;
          await tick();
          expect(now()).toEqual([id, true, false, ["no .card"]]);
          open.value = false;
          await tick();
          expect(now()).toEqual([id, false, false, ["no .card"]]);
          // (a dialog's `close` event comes after)
          await tick();
        }
      }
    } finally {
      globalThis.reportError = real;
      document.body.removeChild(root as any);
    }
  });

  test("modal with enter and leave: enter plays as it opens, each time; leave as it closes, what it returns waited for before close() (#97)", async () => {
    const open = signal(false);
    const calls: string[] = [];
    let finish = () => {};
    const root = await mount(() => (
      <dialog
        id="d"
        aria-label="Hi"
        modal={open}
        enter={() => calls.push("enter")}
        leave={() => (calls.push("leave"), new Promise<void>((r) => (finish = r)))}
      >
        <h2>Hi</h2>
      </dialog>
    ));
    document.body.appendChild(root as any);
    try {
      const d = byId(root, "d");
      // made closed: its enter waits for it to open
      expect(calls).toEqual([]);
      open.value = true;
      await tick();
      expect([d.open, calls]).toEqual([true, ["enter"]]);
      open.value = false;
      await tick();
      // still open while its leave plays
      expect([d.open, d.hasAttribute("data-closing"), calls]).toEqual([true, true, ["enter", "leave"]]);
      finish();
      await tick();
      expect([d.open, d.hasAttribute("data-closing")]).toEqual([false, false]);
      // opened again while it closes: enter again, and it stays open
      open.value = true;
      await tick();
      open.value = false;
      await tick();
      open.value = true;
      await tick();
      finish();
      await tick();
      expect([d.open, d.hasAttribute("data-closing"), calls]).toEqual([true, false, ["enter", "leave", "enter", "leave", "enter"]]);
    } finally {
      document.body.removeChild(root as any);
    }
  });

  test("listbox: chosen from in a dialog written in a popover, both stay open; a select in the dialog closes its own list (#734)", async () => {
    const { render } = await import("fk");
    const [account, choosing, pick] = [signal(false), signal(false), signal(false)];
    const language = signal("en");
    const size = signal("s");
    const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
    const dispose = render(
      () => (
        <main>
          <button id="account" opens={account}>Account</button>
          <div id="p" popover={account}>
            <button id="choose" opens={choosing}>Language…</button>
            <dialog modal={choosing} aria-label="Language">
              <ul id="l" listbox={language} aria-label="Language">
                <li option={language} value="en">English</li>
                <li id="pt" option={language} value="pt">Português</li>
              </ul>
              <button id="pick" opens={pick}>{size}</button>
              <ul id="sizes" popover={pick} listbox={size} aria-label="Size">
                <li option={size} value="s">S</li>
                <li id="m" option={size} value="m">M</li>
              </ul>
            </dialog>
          </div>
        </main>
      ),
      root,
    );
    const now = () => [account.value, byId(root, "p").matches(":popover-open"), choosing.value, language.value, pick.value, size.value];
    byId(root, "account").click();
    await tick();
    byId(root, "choose").click();
    await tick();
    byId(root, "pt").click();
    await tick();
    expect(now()).toEqual([true, true, true, "pt", false, "s"]);
    // by the keys
    byId(root, "l").focus();
    await key("ArrowUp");
    await key("Enter");
    await tick();
    expect(now()).toEqual([true, true, true, "en", false, "s"]);
    expect(document.activeElement === byId(root, "l")).toBe(true);
    byId(root, "pick").click();
    await tick();
    expect([pick.value, document.activeElement === byId(root, "sizes")]).toEqual([true, true]);
    byId(root, "m").click();
    await tick();
    expect(now()).toEqual([true, true, true, "en", false, "m"]);
    dispose();
    root.remove();
  });

  test("a dialog, a popover, a menu behind a condition on its signal: its exit plays with it still open, then it goes (#735)", async () => {
    const { render } = await import("fk");
    for (const kind of ["modal", "popover", "menu"] as const)
      for (const way of kind === "modal" ? ["signal", "Escape"] : ["signal", "Escape", "hidePopover()"]) {
        const open = signal(false);
        const ends: (() => void)[] = [];
        const leave = () => new Promise<void>((r) => ends.push(r));
        const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
        const dispose = render(
          () => (
            <main>
              <button id="b" opens={open}>Edit</button>
              {open.value &&
                (kind === "modal" ? (
                  <dialog id="d" modal={open} leave={leave}><button>x</button></dialog>
                ) : kind === "popover" ? (
                  <div id="d" popover={open} leave={leave}><button>x</button></div>
                ) : (
                  <div id="d" menu={open} leave={leave}><button>x</button></div>
                ))}
            </main>
          ),
          root,
        );
        const shown = (e: any) => e.matches(kind === "modal" ? "[open]" : ":popover-open");
        const close = (d: any) => (way === "signal" ? (open.value = false) : way === "Escape" ? key("Escape") : d.hidePopover());
        const at = [kind, way];
        byId(root, "b").focus();
        byId(root, "b").click();
        await tick();
        const d = byId(root, "d");
        expect([at, shown(d)]).toEqual([at, true]);
        await close(d);
        await tick();
        await tick();
        // still open, once, its signal off
        expect([at, d.isConnected, shown(d), d.hasAttribute("data-closing"), d.hasAttribute("data-leaving"), ends.length, open.value]).toEqual([at, true, true, true, true, 1, false]);
        // its button clicked meanwhile: another one, which that one's end leaves open
        byId(root, "b").click();
        await tick();
        const two = root.querySelectorAll("#d")[1] as any;
        expect([at, shown(two), open.value]).toEqual([at, true, true]);
        ends[0]!();
        await tick();
        await tick();
        expect([at, d.isConnected, shown(d), shown(two), open.value]).toEqual([at, false, false, true, true]);
        // and that one, the same: the focus back on the button
        await close(two);
        await tick();
        await tick();
        ends[1]!();
        await tick();
        await tick();
        expect([at, root.querySelectorAll("#d").length, open.value, ends.length]).toEqual([at, 0, false, 2]);
        expect([at, document.activeElement === byId(root, "b")]).toEqual([at, true]);
        dispose();
        root.remove();
      }
  });

  test("a popover, a menu, a dialog with a leave, gone with the element around it: the focus goes back to its button; not from where the app put it (#735)", async () => {
    const { render } = await import("fk");
    for (const kind of ["popover", "menu", "modal"] as const)
      for (const how of ["an item", "the signal", "the app's focus"]) {
        const open = signal(false);
        const leave = () => new Promise<void>(() => {});
        const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
        const dispose = render(
          () => (
            <main>
              <button id="b" opens={open}>Actions</button>
              <button id="other">Other</button>
              {open.value && (
                <div id="layer">
                  {kind === "popover" ? (
                    <div id="d" popover={open} leave={leave}><button id="x" closes={open}>Close</button></div>
                  ) : kind === "menu" ? (
                    <div id="d" menu={open} leave={leave}><button id="x">Rename</button></div>
                  ) : (
                    <dialog id="d" modal={open} leave={leave}><button id="x" closes={open}>Close</button></dialog>
                  )}
                </div>
              )}
            </main>
          ),
          root,
        );
        const at = [kind, how];
        byId(root, "b").focus();
        byId(root, "b").click();
        await tick();
        byId(root, "x").focus();
        if (how === "an item") byId(root, "x").click();
        else open.value = false;
        if (how === "the app's focus") byId(root, "other").focus();
        await tick();
        await tick();
        expect([at, byId(root, "layer"), open.value, (document.activeElement as any)?.id]).toEqual([at, null, false, how === "the app's focus" ? "other" : "b"]);
        dispose();
        root.remove();
      }
  });

  test("a popover, a menu open in a row that goes from the list: its signal off, not open as the row is back (#737)", async () => {
    const { render } = await import("fk");
    for (const kind of ["popover", "menu", "modal"] as const) {
      const open = signal<number | null>(null);
      const ids = signal([1, 2, 3]);
      const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
      const dispose = render(
        () => (
          <ul>
            <For each={ids}>
              {(id) => (
                <li>
                  <button id={`b${id}`} opens={open} value={id}>⋯</button>
                  {kind === "popover" ? <div id={`d${id}`} popover={open} value={id}>x</div> : kind === "menu" ? <div id={`d${id}`} menu={open} value={id}><button>x</button></div> : <dialog id={`d${id}`} modal={open} value={id}>x</dialog>}
                </li>
              )}
            </For>
          </ul>
        ),
        root,
      );
      byId(root, "b2").click();
      await tick();
      expect([kind, open.value]).toEqual([kind, 2]);
      // another row gone: it stays open
      ids.value = [1, 2];
      await tick();
      expect([kind, open.value]).toEqual([kind, 2]);
      ids.value = [1];
      await tick();
      expect([kind, open.value]).toEqual([kind, null]);
      ids.value = [1, 2];
      await tick();
      expect([kind, open.value, byId(root, "d2").matches(kind === "modal" ? "[open]" : ":popover-open")]).toEqual([kind, null, false]);
      dispose();
      root.remove();
    }
  });

  test("in a shadow root, open or closed: a component's click acts, once, after the app's onClick (#101)", async () => {
    const { render } = await import("fk");
    for (const mode of ["open", "closed"]) {
      const on = signal(false);
      const seen: unknown[] = [];
      const host: any = document.body.appendChild(document.createElement("div") as any);
      const root = host.attachShadow({ mode });
      render(() => <button toggle={on} onClick={() => seen.push(on.value)}>T</button>, root);
      await tick();
      root.firstChild.click();
      expect([mode, on.value, seen]).toEqual([mode, true, [false]]);
      document.body.removeChild(host);
    }
  });

  test("a click's event sent again acts again; one in a shadow root acts there and on what the host is in, once each", async () => {
    const { render } = await import("fk");
    for (const mode of ["open", "closed"] as const) {
      const [inner, outer] = [signal(false), signal(false)];
      const root = await mount(() => <button toggle={outer}><i id="host" /></button>);
      const shadow = byId(root, "host").attachShadow({ mode });
      const stop = render(() => <button toggle={inner}>T</button>, shadow);
      await tick();
      const click = new Event("click", { bubbles: true, composed: true });
      const seen = [1, 2, 3].map(() => (shadow.firstChild.dispatchEvent(click), [inner.value, outer.value]));
      expect(seen).toEqual([[true, true], [false, false], [true, true]]);
      stop();
      root.remove();
    }
  });

  test("a toggle in a shadow root's slot acts once, after the page's handlers: taken out by its own, or stopped there, too (#677)", async () => {
    const { render } = await import("fk");
    for (const mode of ["open", "closed"] as const) {
      const on = { a: signal(false), gone: signal(false), stop: signal(false), kept: signal(false) };
      const seen: unknown[] = [];
      const root = await mount(() => (
        <main onClick={(e) => (seen.push(on.a.value), (e.target as Element).id === "kept" && e.preventDefault())}>
          <div id="host">
            <button id="a" toggle={on.a}>A</button>
            <button id="gone" toggle={on.gone} onClick={(e) => e.currentTarget.remove()}>B</button>
            <button id="stop" toggle={on.stop} onClick={(e) => e.stopPropagation()}>C</button>
            <button id="kept" toggle={on.kept}>D</button>
          </div>
        </main>
      ));
      document.body.appendChild(root as never);
      const stop = render(() => <section onClick={() => seen.push("card")}><slot /></section>, byId(root, "host").attachShadow({ mode }));
      await tick();
      for (const id of ["a", "gone", "stop", "kept"]) byId(root, id).click();
      expect([mode, ...Object.values(on).map((s) => s.value)]).toEqual([mode, true, true, true, false]);
      expect(seen).toEqual(["card", false, "card", true, "card", true]);
      stop();
      root.remove();
    }
  });

  test("in another document, a window's that the app opened or an iframe's: handlers and components act there, once (#657)", async () => {
    const { Portal, render } = await import("fk");
    const other = () => new (document.constructor as unknown as new () => Document)();
    const [popup, second] = [other(), other()];
    const on = signal(false);
    const place = signal<Node | null>(null);
    const seen: unknown[] = [];
    const Panel = () => <button toggle={on} onClick={() => seen.push(on.value)}>T</button>;
    const button = (d: { body: unknown }) => (d.body as HTMLElement).querySelector("button")!;
    const root = await mount(() => (
      <main>
        <Portal mount={popup.body}><Panel /><input onInput={(e) => seen.push(e.currentTarget.value)} /></Portal>
        <Portal mount={place}><Panel /></Portal>
      </main>
    ));
    await tick();
    button(popup).click();
    expect([on.value, seen]).toEqual([true, [false]]);
    fire(Object.assign(popup.body.querySelector("input")!, { value: "typed" }), "input");
    expect(seen).toEqual([false, "typed"]);
    // one whose mount goes to it later
    button(document).click();
    place.value = second.body;
    await tick();
    button(second).click();
    expect([on.value, seen]).toEqual([true, [false, "typed", true, false]]);
    // rendered in it
    const stop = render(() => <Panel />, second.body);
    (second.body.lastElementChild as HTMLButtonElement).click();
    expect([on.value, seen.length]).toEqual([false, 5]);
    stop();
    root.remove();
  });

  test("an onClick that calls preventDefault() keeps the state; one that stops the event still lets it change (#96)", async () => {
    const open = signal(true);
    const other = signal(true);
    const root = await mount(() => (
      <div>
        <button id="p" closes={open} onClick={(e) => e.preventDefault()}>Save</button>
        <button id="s" closes={other} onClick={(e) => e.stopPropagation()}>Close</button>
      </div>
    ));
    byId(root, "p").click();
    byId(root, "s").click();
    expect([open.value, other.value]).toEqual([true, false]);
  });

  test("given to a component beside a spread that brings a ref: that ref is called too (#643)", async () => {
    const Base = (p: any) => <button {...p} />;
    const open = signal(false);
    const seen: string[] = [];
    const Opener = (p: any) => <Base {...p} opens={open} />;
    const root = await mount(() => <Opener id="b" ref={(el: Element) => seen.push(el.id)}>Open</Opener>);
    expect(seen).toEqual(["b"]);
    byId(root, "b").click();
    expect(open.value).toBe(true);
  });

  test("given to a component, its spread on its element ties it the same", async () => {
    const view = signal("a");
    const Tab = (p: any) => <button class="tab" {...p} />;
    const root = await mount(() => (
      <div>
        <Tab id="t1" tab={view} value="a">A</Tab>
        <Tab id="t2" tab={view} value="b">B</Tab>
      </div>
    ));
    const t2 = byId(root, "t2");
    expect([t2.getAttribute("role"), t2.getAttribute("aria-selected"), t2.getAttribute("tab")]).toEqual(["tab", "false", null]);
    t2.click();
    expect(view.value).toBe("b");
  });

  test("a component's own prop of the same name (not a signal) stays its own, and nothing is tied", async () => {
    const Card = (p: any) => <article class="card" {...p}>{p.option.name}</article>;
    const root = await mount(() => <Card id="c" option={{ name: "Attributes" }} />);
    const c = byId(root, "c");
    expect(c.textContent).toBe("Attributes");
    expect([c.getAttribute("role"), c.getAttribute("option")]).toEqual([null, null]);
  });

  test("written on the element and given through a spread too: tied once", async () => {
    const on = signal(false);
    const Toggle = (p: any) => <button {...p} toggle={p.toggle} />;
    const root = await mount(() => <Toggle id="t" toggle={on}>T</Toggle>);
    byId(root, "t").click();
    await tick();
    expect(on.value).toBe(true);
  });

  test("toggle with a list: each button adds or removes its value", async () => {
    const formats = signal<string[]>(["bold"]);
    const root = await mount(() => (
      <div>
        <button id="b" toggle={formats} value="bold">B</button>
        <button id="i" toggle={formats} value="italic">I</button>
      </div>
    ));
    const [b, i] = ["b", "i"].map((id) => byId(root, id));
    expect([b.getAttribute("aria-pressed"), i.getAttribute("aria-pressed")]).toEqual(["true", "false"]);
    i.click();
    await tick();
    expect(formats.value).toEqual(["bold", "italic"]);
    b.click();
    await tick();
    expect(formats.value).toEqual(["italic"]);
    expect([b.getAttribute("aria-pressed"), i.getAttribute("aria-pressed")]).toEqual(["false", "true"]);
  });

  test("open on a details: a signal (one value: an accordion; a list: any), or the attribute", async () => {
    const faq = signal<string | null>("a");
    const many = signal<string[]>([]);
    const plain = signal(true);
    const root = await mount(() => (
      <div>
        <details id="a" open={faq} value="a"><summary>A</summary></details>
        <details id="b" open={faq} value="b"><summary>B</summary></details>
        <details id="m" open={many} value="m"><summary>M</summary></details>
        <details id="p" open={plain.value}><summary>P</summary></details>
      </div>
    ));
    const [a, b, m, p] = ["a", "b", "m", "p"].map((id) => byId(root, id));
    expect([a.open, b.open, m.open, p.open]).toEqual([true, false, false, true]);
    faq.value = "b";
    many.value = ["m"];
    plain.value = false;
    await tick();
    expect([a.open, b.open, m.open, p.open]).toEqual([false, true, true, false]);
  });

  test("open on a component whose <details> has its spread: a signal ties it, with its value; any other is the attribute (#699)", async () => {
    const [faq, many, plain, whole] = [signal<string | null>("a"), signal<string[]>([]), signal(true), signal(false)];
    const Rest = ({ title, ...p }: any) => <details class="card" {...p}><summary>{title}</summary></details>;
    const All = (p: any) => <details {...p} />;
    const After = (p: any) => <details {...p} class="mine"><summary>after</summary></details>;
    const Named = ({ open, name }: any) => <details open={open} value={name}><summary>named</summary></details>;
    const given = { id: "o", open: whole };
    const none: any = null;
    const root = await mount(() => (
      <div>
        <Rest id="a" title="A" open={faq} value="a" />
        <Rest id="b" title="B" open={faq} value="b" data-x="1" />
        <All id="m" open={many} value="m" />
        <After id="w" class="theirs" open={whole} />
        <details {...given} /><details id="n" {...none} />
        <All id="p" open={plain.value} title={faq.value} /><All id="t" open /><All id="f" open={false} />
        <section id="s"><Named open={faq} name="b" /></section>
        <Dynamic component="details" id="d" open={faq} value="b" class="card"><summary>D</summary></Dynamic><Tag component="details" id="e" {...{ title: "E" }} open={many} value="m" />
        <Dynamic component="details" id="g" open={plain.value} />
      </div>
    ));
    const ids = ["a", "b", "m", "w", "o", "n", "p", "t", "f", "d", "e", "g"];
    const now = () => ids.filter((id) => byId(root, id).open).join(" ");
    expect(now()).toBe("a p t g");
    expect(["d", "e"].map((id) => [byId(root, id).getAttribute("value"), byId(root, id).getAttribute("open")])).toEqual([[null, null], [null, null]]);
    expect([byId(root, "d").className, byId(root, "e").getAttribute("title")]).toEqual(["card", "E"]);
    const b = byId(root, "b");
    expect([b.getAttribute("value"), b.getAttribute("open"), b.getAttribute("class"), b.getAttribute("data-x"), byId(root, "w").getAttribute("class"), byId(root, "p").getAttribute("title")]).toEqual([null, null, "card", "1", "mine", "a"]);
    faq.value = "b";
    many.value = ["m"];
    plain.value = false;
    whole.value = true;
    await tick();
    expect([now(), byId(root, "s").firstChild.open, byId(root, "p").getAttribute("title")]).toEqual(["b m w o t d e", true, "b"]);
    // by its summary: the signal follows, and the other closes
    byId(root, "a").open = true;
    byId(root, "a").dispatchEvent(new Event("toggle"));
    byId(root, "m").open = false;
    byId(root, "m").dispatchEvent(new Event("toggle"));
    await tick();
    expect([faq.value, many.value, now()]).toEqual(["a", [], "a w o t"]);
  });

  test("open on a component's <details>, the server's page: taken over as it is, one the reader opened before the script stays so (#699)", async () => {
    const server = await serverRender("components", (app) => app.Sections({ faq: { peek() {}, value: "a" } }));
    expect(server).toContain('<details class="card" id="a" open data-fk><summary>A</summary></details>');
    for (const read of [false, true]) {
      const faq = signal<string | null>("a");
      const root = document.createElement("div") as any;
      root.innerHTML = server;
      const [a, b] = [byId(root, "a"), byId(root, "b")];
      if (read) b.open = true;
      hydrate(() => ssrPage.Sections({ faq }), root);
      await tick();
      expect([read, byId(root, "a") === a, byId(root, "b") === b, faq.value, a.open, b.open, a.hasAttribute("data-fk")]).toEqual([read, true, true, read ? "b" : "a", !read, read, false]);
      faq.value = null;
      await tick();
      expect([a.open, b.open]).toEqual([false, false]);
    }
  });

  test("toast: off after its duration (out of its list), a sticky one stays", async () => {
    const a = { text: "Saved", duration: 20 };
    const b = { text: "Offline", duration: 0 };
    const toasts = signal([a, b]);
    const root = await mount(() => (
      <ol>
        <li id="a" toast={toasts} value={a} data-duration={a.duration}>{a.text}</li>
        <li id="b" toast={toasts} value={b} data-duration={b.duration}>{b.text}</li>
      </ol>
    ));
    expect(byId(root, "a")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 60));
    expect(toasts.value).toEqual([b]);
  });

  test("toast: held just as its time is up (the page busy, its timer late), it still goes once let go (#292)", async () => {
    const toasts = signal(["saved"]);
    const root = await mount(() => <li id="t" toast={toasts} value="saved" data-duration={20}>saved</li>);
    const busy = Date.now();
    while (Date.now() - busy < 40);
    const el = byId(root, "t");
    el.dispatchEvent(new Event("pointerenter"));
    await new Promise((r) => setTimeout(r, 40));
    expect(toasts.value).toEqual(["saved"]);
    el.dispatchEvent(new Event("pointerleave"));
    await new Promise((r) => setTimeout(r, 40));
    expect(toasts.value).toEqual([]);
  });

  test("toast: one that leaves, its exit playing, holds the others no more: the pointer off it or on it, the focus out of it (#622)", async () => {
    const send = (id: string, type: string) => byId(root, id).dispatchEvent(new Event(type));
    const after = async (ms: number) => (await new Promise((r) => setTimeout(r, ms)), toasts.value);
    let toasts = signal<string[]>([]);
    let root: Element;
    const ends: (() => void)[] = [];
    for (const [before, during] of [["pointerenter", "pointerleave"], ["focusin", "focusout"], [null, "pointerenter"], [null, "focusin"]] as const) {
      toasts = signal<string[]>(["one"]);
      root = await mount(() => (
        <ol>
          <For each={toasts.value}>
            {(t) => (
              <li id={t} toast={toasts} value={t} data-duration={t === "one" ? 0 : 20} leave={() => new Promise<void>((r) => ends.push(r))}>{t}</li>
            )}
          </For>
        </ol>
      ));
      if (before) send("one", before);
      toasts.value = [];
      await tick();
      // still in the page, its exit playing
      expect(byId(root, "one").hasAttribute("data-leaving")).toBe(true);
      send("one", during);
      // the next ones: held while the pointer is on one, gone after their time once it is not
      for (const next of ["two", "three"]) {
        toasts.value = [next];
        await tick();
        send(next, "pointerenter");
        expect([during, await after(50)]).toEqual([during, [next]]);
        send(next, "pointerleave");
        expect([during, await after(50)]).toEqual([during, []]);
      }
      for (const end of ends.splice(0)) end();
      await tick();
    }
  });

  test("toast: its time written on it (data-duration), its value any (#89)", async () => {
    const toasts = signal(["Saved", "Offline"]);
    await mount(() => (
      <ol>
        <li toast={toasts} value="Saved" data-duration={20}>Saved</li>
        <li toast={toasts} value="Offline" data-duration={0}>Offline</li>
      </ol>
    ));
    await new Promise((r) => setTimeout(r, 60));
    expect(toasts.value).toEqual(["Offline"]);
  });

  test("toast: one gone before it was made leaves no time running, to take a later toast's value out (#232)", async () => {
    const { render } = await import("fk");
    const toasts = signal(["saved"]);
    const a = document.createElement("div") as unknown as Element;
    render(() => <li toast={toasts} value="saved" data-duration={50}>saved</li>, a)();
    await mount(() => <li toast={toasts} value="saved" data-duration={0}>saved</li>);
    await new Promise((r) => setTimeout(r, 120));
    expect(toasts.value).toEqual(["saved"]);
  });

  test("toast: a data-duration that is no number warns, naming what it got", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const toasts = signal(["Saved"]);
    await mount(() => <li toast={toasts} value="Saved" data-duration="5s">Saved</li>);
    expect(warn.mock.calls[0]?.[0]).toContain('data-duration is its time in ms (a number, 0 or Infinity to stay), and got "5s"');
    warn.mockRestore();
  });

  test("a value that changes (a row's index) is refused at build time, with the fix", async () => {
    const { compile } = await import("../src/compiler");
    const src = `export const L = () => <For each={rows.value}>{(r, i) => <li option={active} value={i.value}>{r.name}</li>}</For>;`;
    expect(() => compile(src)).toThrow("value={i.value} on <li> (line 1) reads a signal, and option takes what the element stands for: the item or its id");
    expect(() => compile(src.replace("value={i.value}", "value={r}"))).not.toThrow();
  });

  test("a key named `value` is no signal's read: an item's in a list, a prop; a signal's in either is (#697)", async () => {
    const { compile } = await import("../src/compiler");
    const said = (code: string) => {
      try {
        compile(`import { For, For as Each } from "fk";\nexport const L = ${code};`);
        return "";
      } catch (e) {
        return /value=\{.*?\} on <\w+> \(line \d+\) reads a signal/.exec(String(e))?.[0] ?? String(e);
      }
    };
    const li = (value: string) => `<li option={s} value={${value}}>x</li>`;
    for (const code of [
      `() => <ul>{xs.map((c) => ${li("c.value")})}</ul>`, `() => <ul>{xs.map(c => ${li("c.value")})}</ul>`, `() => <ul>{xs.map(function (c) { return ${li("c.value")}; })}</ul>`, `() => <ul>{xs.map((c: { value: string }, i) => { const n = f(i); return ${li("c.value")}; })}</ul>`,
      `() => { const all = xs.map((c) => ${li("c.value")}); return <ul>{all}</ul>; }`, `() => <ul>{xs.map((c) => <li><b>Don't</b><i option={s} value={c.value + "-x"}>x</i></li>)}</ul>`, `() => <ul>{xs.map((c) => ${li("c.value.id")})}</ul>`,
      // (the innermost that gives the name says; not one in a comment)
      `() => <ul><For each={xs} by="id">{(c) => <b>{c.value.all.map((c) => ${li("c.value")})}</b>}</For></ul>`, `() => { { const c = signal(1); f(c); } return <ul>{xs.map((c) => ${li("c.value")})}</ul>; }`,
      `() => <ul>{xs.flatMap((c) => ${li("c.value")})}</ul>`, `() => <ul>{Array.from(xs.filter((x) => x.on), (c) => ${li("c.value")})}</ul>`, `() => <ul><For<Item> each={xs}>{(c) => ${li("c.value")}}</For></ul>`,
      `() => <ul><For each={xs}>{(c) => ${li("c.value")}}</For></ul>`, `() => <ul><Each each={xs.filter((x) => x.on)}>{(c, i) => ${li("c.value")}}</Each></ul>`,
      `(p) => <button tab={p.of} value={p.value}>x</button>`, `({ of, value }) => <button tab={of} value={value}>x</button>`, `({ open, value }) => <details open={open} value={value}><summary>x</summary></details>`,
    ])
      expect([code, said(code)]).toEqual([code, ""]);
    for (const [value, code] of [
      ["i.value", `() => <ul>{xs.map((c, i) => ${li("i.value")})}</ul>`], ["c.value", `() => <ul><For each={xs} by="id">{(c) => ${li("c.value")}}</For></ul>`], ["c.value", `() => <ul>{xs.map((c) => <li>{c.id}</li>)}${li("c.value")}</ul>`],
      ["c.value.value", `() => <ul>{xs.map((c) => ${li("c.value.value")})}</ul>`], ["c.sel.value", `() => <ul>{xs.map((c) => ${li("c.sel.value")})}</ul>`], ["c.value + user.value", `() => <ul>{xs.map((c) => ${li("c.value + user.value")})}</ul>`],
      ["user.value.id", `() => <ul>${li("user.value.id")}</ul>`], ["p.sel.value", `(p) => ${li("p.sel.value")}`],
      ["c.value", `() => <ul>{xs.map((c) => <li><For each={c.items} by="id">{(c) => ${li("c.value")}}</For></li>)}</ul>`], ["c.value", `() => <ul>{xs.map((c) => { { const c = signal(1); return ${li("c.value")}; } })}</ul>`],
      ["c.value", `() => { /* xs.map((c */ return <ul>${li("c.value")}</ul>; }`], ["c.value", `() => <ul>{xs.map((c) => <Index each={c.items}>{(c) => ${li("c.value")}}</Index>)}</ul>`],
      // (as it is written, not as it is read)
      ["sel.value", `({ sel }) => ${li("sel.value")}`],
    ] as const)
      expect(said(code)).toBe(`value={${value}} on <li> (line 2) reads a signal`);
  });

  test("a field's value is its own with a tip or a context menu: as it opens, live, through a component, in the server's HTML; not one that another component has (#692)", async () => {
    const own = { in: "Lisbon", menu: "Menu", live: "Porto", box: "weekly", combo: "Porto", do: "publish", rest: "rest", given: "Given", "given-live": "Porto", "given-combo": "Pear", made: "$ 12", "made-last": "$ Porto", "made-in": "$ 7", act: "item-7", "act-live": "item-Porto", "act-same": "7", "act-given": "7" };
    const ids = [...Object.keys(own), "b", "t", "s", "li", "li-live", "li-nth", "li-same"];
    const has = (root: Element) => Object.fromEntries(ids.map((id) => [id, (/^(li|button)$/.test(byId(root, id).localName) ? byId(root, id).getAttribute("value") : byId(root, id).value) ?? ""]));
    const want = { ...own, b: "", t: "", s: "", li: "", "li-live": "", "li-nth": "", "li-same": "" };
    // (made in the browser: an <li> has the number its component writes, and a button that may get a `name` yet its value)
    const made = { ...want, s: "s", "li-nth": "3", "li-same": "5" };
    const html = await serverRender("components", (app) => app.Fields({ city: { value: "Porto" } }));
    const written = (id: string) => /\svalue="([^"]*)"/.exec(new RegExp(`<\\w+[^>]*\\sid="${id}"[^>]*>`).exec(html)![0])?.[1] ?? "";
    expect(Object.fromEntries(ids.map((id) => [id, written(id)]))).toEqual(want);
    const city = signal("Porto");
    const root = await mount(() => <ssrPage.Fields city={city} />);
    expect(has(root)).toEqual(made);
    // (the tip of each goes by its signal alone, a `name` after the spread or not)
    for (const id of ["in", "do", "made", "act", "act-same", "act-given"]) expect([id, byId(root, id).getAttribute("aria-describedby")]).toEqual([id, "tip"]);
    city.value = "Faro";
    await tick();
    expect(has(root)).toEqual({ ...made, live: "Faro", combo: "Faro", "given-live": "Faro", "made-last": "$ Faro", "act-live": "item-Faro" });
    // hydrated, as made
    const at = document.createElement("div") as unknown as Element;
    at.innerHTML = html;
    city.value = "Porto";
    const stop = hydrate(() => ssrPage.Fields({ city }), at);
    await tick();
    expect(has(at)).toEqual(made);
    stop();
  });

  test("a button with a tip and another component's attribute has one value for both: warned where a signal of one holds a boolean (#691)", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const [bold, open, more] = [signal(false), signal(true), signal(false)];
    const [tip, row, many, plain] = [signal<string | null>(null), signal<string | null>(null), signal<string[]>([]), signal(false)];
    await mount(() => (
      <form>
        <button toggle={bold} shows={tip} value="bold">B</button>
        <button closes={open} shows={tip} value="close">x</button>
        <button shows={tip} opens={more} value="more">more</button>
        <button toggle={row} shows={plain} value="tip">its tip has none</button>
        <button toggle={row} shows={tip} value="row">right</button>
        <button toggle={many} shows={tip} value="many">right</button>
        <button toggle={bold} shows={plain}>right</button>
        <button toggle={plain} value={true}>right</button>
        <button toggle={bold} value="alone">no tip</button>
      </form>
    ));
    const said = warn.mock.calls.map(([m]) => String(m));
    warn.mockRestore();
    expect(said.map((m) => /^fk: <button (.*?) value=…>: .*, and (\w+)'s signal holds (\w+), a boolean, which is never ("\w+")/.exec(m)?.slice(1))).toEqual([
      ["toggle shows", "toggle", "false", '"bold"'],
      ["closes shows", "closes", "true", '"close"'],
      ["shows opens", "opens", "false", '"more"'],
      ["toggle shows", "shows", "false", '"tip"'],
    ]);
  });

  test("listbox and option: roles, one Tab stop, the chosen one pointed at, a click choosing (a disabled one not)", async () => {
    const fruit = signal("pear");
    const root = await mount(() => (
      <ul id="box" listbox={fruit}>
        <li id="a" option={fruit} value="apple">Apple</li>
        <li id="p" option={fruit} value="pear">Pear</li>
        <li id="k" option={fruit} value="kiwi" aria-disabled="true">Kiwi</li>
      </ul>
    ));
    const [box, a, p, k] = ["box", "a", "p", "k"].map((id) => byId(root, id));
    expect([box.getAttribute("role"), box.tabIndex, a.getAttribute("role")]).toEqual(["listbox", 0, "option"]);
    expect([a.getAttribute("aria-selected"), p.getAttribute("aria-selected")]).toEqual(["false", "true"]);
    expect(box.getAttribute("aria-activedescendant")).toBe(p.getAttribute("id"));
    a.click();
    await tick();
    expect(fruit.value).toBe("apple");
    expect(box.getAttribute("aria-activedescendant")).toBe(a.getAttribute("id"));
    k.click();
    expect(fruit.value).toBe("apple");
    // a combobox's options are made active by the pointer; a listbox's are not
    fire(p, "mousemove");
    expect(fruit.value).toBe("apple");
  });

  test("listbox: the keys go on from a chosen option that is disabled; at an end, it stays (#391)", async () => {
    const fruit = signal("b");
    const root = await mount(() => (
      <ul id="box" listbox={fruit}>
        <li option={fruit} value="first" aria-disabled="true">First</li>
        <li option={fruit} value="a">Apple</li>
        <li option={fruit} value="b" aria-disabled="true">Pear</li>
        <li option={fruit} value="c">Plum</li>
        <li option={fruit} value="last" aria-disabled="true">Last</li>
      </ul>
    ));
    const box = byId(root, "box");
    const from = (value: string, key: string) => ((fruit.value = value), fire(box, "keydown", { key }), fruit.value);
    expect([from("b", "ArrowDown"), from("b", "ArrowUp"), from("b", "p")]).toEqual(["c", "a", "c"]);
    expect([from("last", "ArrowDown"), from("last", "ArrowUp"), from("first", "ArrowUp"), from("first", "ArrowDown")]).toEqual(["last", "c", "first", "a"]);
    expect([from("none", "ArrowDown"), from("c", "ArrowDown"), from("a", "ArrowUp")]).toEqual(["a", "c", "a"]);
  });

  test("in an object spread on an element they do nothing, and development says so: not of one given to a component, or of a value that is no signal (#701)", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const view = signal("code");
    const tabOf = (value: string): any => ({ tab: view, value });
    const live = signal<any>({ toggle: view });
    const tag = "details" as string;
    const Tab = (p: any) => <button {...p} />;
    const Mine = ({ option, ...rest }: any) => <i {...rest}>{option.name}</i>;
    await mount(() => (
      <main>
        <button {...tabOf("log")}>Log</button>
        <b {...{ get shows() { return view; } }}>live</b>
        <i {...live.value}>a spread that changes</i>
        <Tab {...tabOf("code")}>through a component</Tab>
        <Tab tab={view} value="log">right</Tab>
        <div {...{ popover: "auto", menu: "file" } as any}>HTML's own, and text</div>
        <Mine option={{ name: "the component's own" }} />
        <Dynamic component={tag} open={view} value="log" /><Dynamic component={tag} open={true} />
        <Dynamic component="details" open={view} value="log" />
        <Dynamic component="dialog" open={view as any} />
      </main>
    ));
    const said = warn.mock.calls.map(([m]) => String(m));
    warn.mockRestore();
    expect(said.map((m) => /^fk: <(\w+ \w+)> does nothing: (\w+) came in an object spread on it, .* Write (\w+)=\{…\} on the element or its component/.exec(m)?.slice(1))).toEqual([
      ["button tab", "tab", "tab"], ["b shows", "shows", "shows"], ["i toggle", "toggle", "toggle"], ["button tab", "tab", "tab"], ["details open", "open", "open"],
    ]);
  });

  test("role=\"toolbar\" compiles to its keys, written as is or given to a component; any other role does not", async () => {
    const { compile } = await import("../src/compiler");
    expect(compile(`export const T = () => <div role="toolbar"><button>B</button></div>;`)).toContain("_$toolbar(");
    expect(compile(`export const T = () => <Bar role="toolbar"><button>B</button></Bar>;`)).toContain("_$toolbar(_el)");
    expect(compile(`export const T = () => <div role="group"><button>B</button></div>;`)).not.toContain("_$toolbar(");
    // role="menubar" too, with its own keys
    expect(compile(`export const T = () => <div role="menubar"><button>B</button></div>;`)).toContain("_$menubar(");
    expect(compile(`export const T = () => <Bar role="menubar" />;`)).toContain("_$menubar(_el)");
    // contextmenu={signal}: the component's attribute, not the element's
    const cm = compile(`export const T = () => <section contextmenu={ctx}>a</section>;`);
    expect(cm).toContain("_$contextmenu(");
    expect(cm).not.toContain('"contextmenu"');
  });

  test("tabs with none selected: the first one stays in the Tab order", async () => {
    const view = signal<string | null>(null);
    const root = await mount(() => (
      <div>
        <button id="a" tab={view} value="a">A</button>
        <button id="b" tab={view} value="b">B</button>
      </div>
    ));
    await tick();
    expect([byId(root, "a").tabIndex, byId(root, "b").tabIndex]).toEqual([0, -1]);
  });

  test("hydrated, the server's ids and lists are kept; a tie to a panel never written is left out", async () => {
    const markup = await serverRender("components", (app) => app.Tabs());
    const root = document.createElement("div") as unknown as Element;
    root.innerHTML = markup;
    const unmount = hydrate(() => ssrPage.Tabs(), root);
    await tick();
    const html = root.innerHTML.replace(/<!--[^>]*-->/g, "");
    // the server's list and ids, kept: the first tab and its panel tied as written
    expect(html).toContain('<div role="tablist"><button type="button" role="tab" aria-selected="true" tabindex="0" id="fk-s1-code-t"');
    expect(byId(root, "fk-s1-code-t").getAttribute("aria-controls")).toBe("fk-s1-code-p");
    expect(html).toContain('<section role="tabpanel" tabindex="0" id="fk-s1-code-p" aria-labelledby="fk-s1-code-t"');
    // tabs with no panel written: their tie left out
    expect(html).toContain('<button type="button" role="tab" aria-selected="false" tabindex="-1" id="fk-s1-preview-t">');
    expect(html).toContain('id="fk-s1-spread-t"');
    expect(html).toMatch(/<ul role="tablist"><li role="none">/);
    expect(html).toContain('<button id="two" type="button" role="tab" aria-selected="false" tabindex="-1">');
    expect(html).not.toContain("<main role");
    unmount();
  });

  test("tabs and options in a list's rows or in a component's element, and options all in one role=group: the same lists hydrated and made in the browser (#601, #613)", async () => {
    const html = await serverRender("components", (app) => app.Rows());
    // the server's: no row a list, the group's in the element around it
    expect(html).not.toMatch(/<(li|span)[^>]* role="(tablist|listbox)"/);
    expect(html).toContain('<div id="group" role="listbox"><div role="group">');
    expect(html).toContain('<div id="groups" role="listbox"><div role="group">');
    // (a form is no list)
    expect(html).toContain('<form id="form"><div role="group">');
    const roles = (root: Element) => ["rows", "wrapped", "foods", "alone", "some", "group", "groups", "form"].map((id) => `${id} ${byId(root, id).getAttribute("role")} ${[...root.querySelectorAll(`#${id} [role=tablist], #${id} [role=listbox]`)].length} ${[...root.querySelectorAll(`#${id} li`)].map((l) => l.getAttribute("role"))}`);
    const expected = ["rows tablist 0 none,none,none", "wrapped tablist 0 ", "foods listbox 0 none,none,none", "alone tablist 0 ", "some tablist 0 ", "group listbox 0 ", "groups listbox 0 ", "form null 0 "];
    for (const how of ["hydrated", "made"]) {
      const root = document.createElement("div") as unknown as Element;
      document.body.append(root as any);
      let stop: () => void;
      if (how === "hydrated") {
        root.innerHTML = html;
        stop = hydrate(() => ssrPage.Rows(), root);
      } else stop = render(() => ssrPage.Rows(), root);
      await tick();
      expect([how, ...roles(root)]).toEqual([how, ...expected]);
      const tabs = (id: string) => [...root.querySelectorAll<HTMLElement>(`#${id} [role=tab]`)];
      const chosen = (id: string) => [...root.querySelectorAll(`#${id} [aria-selected=true]`)].map((o) => o.textContent).join();
      for (const id of ["rows", "wrapped"]) {
        fire(tabs(id)[1], "keydown", { key: "ArrowRight" });
        expect([how, id, chosen(id)]).toEqual([how, id, "three"]);
      }
      const inputs = [...root.querySelectorAll("input")];
      for (const [i, id, next] of [[0, "foods", "date"], [1, "group", "Pear"]] as const) {
        fire(inputs[i], "keydown", { key: "ArrowDown" });
        expect([how, id, chosen(id), inputs[i]!.getAttribute("aria-controls")]).toEqual([how, id, next, id]);
      }
      stop();
      root.remove();
    }
  });

  test("two pages of renderToString in one: hydrated, no id is there twice, and each panel has its own tab's name (#662)", async () => {
    const names = ["chart", "table"];
    const roots: Element[] = [];
    for (const name of names) {
      const root = document.body.appendChild(document.createElement("div") as any) as unknown as Element;
      root.innerHTML = await serverRender("components", (app) => app.Install({ name }));
      roots.push(root);
    }
    // the last one first: the one that keeps the server's ids is the first on the page
    const stops = [1, 0].map((i) => hydrate(() => ssrPage.Install({ name: names[i]! }), roots[i]!));
    await tick();
    const ids = roots.flatMap((r) => [...r.querySelectorAll("[id]")].map((e) => e.id));
    expect([ids.length, new Set(ids).size, ids[0]]).toEqual([8, 8, "fk-s1-bun-t"]);
    roots.forEach((r, i) => {
      const [tab] = r.querySelectorAll("[role=tab]");
      const [panel] = r.querySelectorAll("[role=tabpanel]");
      expect(document.getElementById(panel!.getAttribute("aria-labelledby")!)!.textContent).toBe(`${names[i]} with Bun`);
      expect(document.getElementById(tab!.getAttribute("aria-controls")!) as unknown).toBe(panel);
    });
    for (const stop of stops) stop();
    for (const r of roots) r.remove();
  });

  test("a form as a panel, with a field named id: its tabs work (form.id is the field)", async () => {
    const view = signal("a");
    const root = await mount(() => (
      <main>
        <button tab={view} value="a">A</button>
        <button tab={view} value="b">B</button>
        <form tabpanel={view} value="a"><input name="id" /></form>
      </main>
    ));
    const [a, b] = root.querySelectorAll("button");
    const form = root.querySelector("form")!;
    expect(a!.getAttribute("aria-controls")).toBe(form.getAttribute("id"));
    b!.click();
    await tick();
    expect(form.hidden).toBe(true);
  });

  test("a tab's value with half an emoji: the page is written, with an id for each value (#618)", async () => {
    const html = await serverRender("components", (app) => app.Halves());
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect([ids.length, new Set(ids).size]).toEqual([10, 10]);
    // a whole one as before
    expect(ids).toContain("fk-s1-%F0%9F%8E%89-t");
  });

  test("a <button> given its attribute through a spread submits no form before it hydrates, and gets one type", async () => {
    const html = await serverRender("components", (app) => app.Buttons());
    expect(html).toContain('<button class="tab" type="button">Spread</button>');
    expect(html).toContain('<button class="tab" type="submit">Own type</button>');
    expect(html).toContain('<button type="button" aria-pressed="false">Two</button>');
    // not an option's: only the browser knows whether the form is its list's or in it, and with no script one in it is sent (#695)
    expect(html).toContain('<button role="option" aria-selected="false">Small</button>');
  });

  test("the server writes the state: roles, the selected tab, the other panels hidden, the pressed button", async () => {
    const html = await serverRender("components", (app) => app.Page());
    // the list around the tabs, each tab and its panel tied by ids made from the signal and the value
    expect(html).toContain('<div role="tablist"><button type="button" role="tab" aria-selected="true" tabindex="0" id="fk-s1-code-t" aria-controls="fk-s1-code-p">Code</button>');
    expect(html).toContain('<button type="button" role="tab" aria-selected="false" tabindex="-1" id="fk-s1-preview-t" aria-controls="fk-s1-preview-p">Preview</button>');
    expect(html).toContain('<section role="tabpanel" tabindex="0" id="fk-s1-code-p" aria-labelledby="fk-s1-code-t">code</section>');
    expect(html).toContain('<section role="tabpanel" tabindex="0" hidden id="fk-s1-preview-p" aria-labelledby="fk-s1-preview-t">preview</section>');
    // a wrapper each (#88): the list holds them all, the wrappers role=none; a tab's own id kept
    expect(html).toMatch(/<ul role="tablist"><li role="none"><button type="button" role="tab" [^>]*>One<\/button><\/li><li role="none"><button id="two" type="button" role="tab" aria-selected="false" tabindex="-1" aria-controls="fk-s\d+-two-p"/);
    // options in groups: the element around the groups is the listbox
    expect(html).toContain('<div role="listbox"><div role="group"><li role="option" aria-selected="true">X</li></div>');
    expect(html).toContain('<button type="button" aria-pressed="true">Side</button>');
    expect(html).toContain('<button type="button">Open</button>');
    expect(html).toContain('<div popover="">menu</div>');
    expect(html).toContain('<dialog>prefs</dialog>');
    // given to a component, through its spread: the same
    expect(html).toContain('<button class="tab" type="button" role="tab" aria-selected="false" tabindex="-1" id="fk-s1-spread-t" aria-controls="fk-s1-spread-p">Spread</button>');
    expect(html).toContain('<div role="menu" popover=""><button>Copy</button></div>');
    expect(html).toContain('<span role="tooltip" popover="hint">Saves</span>');
    expect(html).toContain('<details open data-fk><summary>Shipping</summary></details>');
    // a listbox: its role and Tab stop written once (not the list role the options give too), its options' state
    expect(html).toContain('<ul popover="" role="listbox" tabindex="0"><li role="option" aria-selected="false">Apple</li><li role="option" aria-selected="true">Pear</li></ul>');
    expect(html).toContain('<div role="toolbar"><button>B</button></div>');
    // a menubar's role as written; a context menu's signal is no attribute
    expect(html).toContain('<div role="menubar"><button type="button">File</button></div>');
    expect(html).toContain("<section>area</section>");
    // one that stays open on a click outside: popover="manual", its menu's too
    expect(html).toContain('<div popover="manual" data-popover="manual">pinned</div>');
    expect(html).toContain('<div role="menu" popover="manual" data-popover="manual"><button>Pinned</button></div>');
    // its own tabindex written: kept, fk's left out (#102)
    expect(html).toContain('<section tabindex="-1" role="tabpanel" hidden id="fk-s1-own-p" aria-labelledby');
    expect(html).toContain('<details><summary>Returns</summary></details>');
    // through a component's spread, the same: no `value`, and the signal's text is no attribute (#699)
    for (const section of ['<details class="card" open data-fk><summary>Shipping', '<details class="card"><summary>Returns', '<details class="card" open=""><summary>Plain']) expect(html).toContain(section);
    expect(html).toContain('<button type="button" aria-pressed="true">B</button>');
    expect(html).toContain('<button type="button" aria-pressed="false">I</button>');
    expect(html).not.toMatch(/ (tab|tabpanel|toggle|modal|opens|menu|tooltip)=/);
    // a component's value is what the element stands for in its signal, never its attribute
    expect(html).not.toContain(" value=");
  });
});

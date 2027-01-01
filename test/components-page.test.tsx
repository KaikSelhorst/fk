// The components in the page, as a user goes through them: taps, keys, the focus, popovers and dialogs
// (test/dom-shim.ts does these as Edge does). Before the shim had them, these were checked in Edge only.
import { document, fire, history, key, resized, rightClick, scrolledTo, tab, tap, window } from "./dom-shim";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { Dynamic, For, onCleanup, onMount, render, signal, type Signal } from "fk";
import { VirtualList } from "fk/virtual";

const tick = () => new Promise((r) => setTimeout(r));
/** a few turns: an exit waited for (a promise), then a dialog's close event (a task) */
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
const active = () => (document.activeElement as any).id || document.activeElement.localName;
const shown = (id: string) => $(id).matches(":popover-open");
/** Where a context menu's `inset` puts it, in a window of that size: "<top> <left>" (its limits are CSS, so it follows the window). */
const placed = (id: string, w = innerWidth, h = innerHeight) =>
  [...$(id).style.inset.matchAll(/max\(0px, min\((-?[\d.]+)px, 100% - ([\d.]+)px\)\)/g)].map(([, at, size], i) => Math.max(0, Math.min(+at, (i ? w : h) - +size))).join(" ");
afterEach(async () => {
  stop?.();
  host?.remove();
  (document.activeElement as any).blur();
  await settle();
});

describe.skipIf(!compiled)("components in the page", () => {
  test("tabs: the arrow keys select and focus (a disabled one skipped, round the end), Tab goes on to the panel shown (#102)", async () => {
    const view = signal("a");
    await page(() => (
      <main>
        <button id="before">before</button>
        <div>
          <button id="a" tab={view} value="a">A</button>
          <button id="b" tab={view} value="b">B</button>
          <button id="c" tab={view} value="c" disabled>C</button>
        </div>
        <section id="pa" tabpanel={view} value="a">a</section>
        <section id="pb" tabpanel={view} value="b">b</section>
        <section id="pc" tabpanel={view} value="c">c</section>
      </main>
    ));
    $("before").focus();
    expect(await tab()).toBe($("a"));
    await key("ArrowRight");
    expect([active(), view.value]).toEqual(["b", "b"]);
    await key("ArrowRight");
    expect([active(), view.value]).toEqual(["a", "a"]);
    await key("End");
    await tick();
    expect(await tab()).toBe($("pb"));
    expect(await tab(true)).toBe($("b"));
  });

  test("tabs: none selected, however many times the signal changes, one is in the Tab order: the first not disabled; then the selected one", async () => {
    const view = signal("home");
    const off = signal(false);
    await page(() => (
      <main>
        <button id="before">before</button>
        <div>{["home", "billing", "team"].map((n) => <button id={n} tab={view} value={n} disabled={n === "home" && off.value}>{n}</button>)}</div>
        <button id="after">after</button>
      </main>
    ));
    const stops = () => ["home", "billing", "team"].map((n) => $(n).tabIndex).join();
    const to = async (v: string) => ((view.value = v), await tick(), stops());
    expect([stops(), await to("help"), await to("about"), await to("help")]).toEqual(["0,-1,-1", "0,-1,-1", "0,-1,-1", "0,-1,-1"]);
    $("before").focus();
    expect(await tab()).toBe($("home"));
    // two changes before the page is looked at
    view.value = "more";
    expect(await to("about")).toBe("0,-1,-1");
    off.value = true;
    await tick();
    expect([stops(), await to("help")]).toEqual(["-1,0,-1", "-1,0,-1"]);
    expect([await to("team"), await to("home"), await to("about")]).toEqual(["-1,-1,0", "-1,0,-1", "-1,0,-1"]);
    off.value = false;
    await tick();
    expect([stops(), await to("billing"), await to("home")]).toEqual(["0,-1,-1", "-1,0,-1", "0,-1,-1"]);
  });

  test("tabs: the selected one disabled, the first one not disabled is in the Tab order; the selected one again once enabled (#407)", async () => {
    const view = signal("b");
    const off = signal(false);
    const names = signal(["b", "c"]);
    await page(() => (
      <main>
        <button id="before">before</button>
        <div>
          <For each={names.value}>
            {(n) => (
              <button id={n} tab={view} value={n} disabled={n === "b" && off.value}>
                {n}
              </button>
            )}
          </For>
        </div>
      </main>
    ));
    const stops = () => names.value.map((n) => n + $(n).tabIndex).join(" ");
    expect(stops()).toBe("b0 c-1");
    off.value = true;
    await tick();
    expect(stops()).toBe("b-1 c0");
    $("before").focus();
    expect(await tab()).toBe($("c"));
    off.value = false;
    await tick();
    expect(stops()).toBe("b0 c-1");
    // none selected: the first on the page, not the first made
    names.value = ["a", "b", "c"];
    view.value = "none";
    await tick();
    expect(stops()).toBe("a0 b-1 c-1");
  });

  test("menu: its button opens it, the focus on its first item; ↑ ↓ Home End and a letter move; Esc closes it, the focus back", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy">Copy</button>
          <button id="soon" aria-disabled="true">Soon</button>
          <button id="paste">Paste</button>
          <button id="cut">Cut</button>
        </div>
        <p id="out">out</p>
      </main>
    ));
    await tap($("m"));
    await tick();
    expect([open.value, shown("menu"), active()]).toEqual([true, true, "copy"]);
    await key("ArrowDown");
    expect(active()).toBe("paste");
    await key("End");
    expect(active()).toBe("cut");
    await key("ArrowDown");
    expect(active()).toBe("copy");
    await key("p");
    expect(active()).toBe("paste");
    await key("Escape");
    expect([open.value, shown("menu"), active()]).toEqual([false, false, "m"]);
    // a tap outside closes it; its button again, too
    await tap($("m"));
    await tap($("out"));
    expect([open.value, shown("menu")]).toEqual([false, false]);
    await tap($("m"));
    await tick();
    // its button again: closed through the signal, the platform's show cancelled (with no exit, it is
    // hidden within the click: the show would open it again, #98, #121)
    await tap($("m"));
    expect([open.value, shown("menu")]).toEqual([false, false]);
  });

  test("menu: from a disabled item focused by a tap, ↑ and ↓ go to its neighbours (#234)", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="alpha">Alpha</button>
          <button id="beta">Beta</button>
          <button id="soon" aria-disabled="true">Soon</button>
          <button id="gamma">Gamma</button>
          <button id="delta">Delta</button>
        </div>
      </main>
    ));
    await tap($("m"));
    await tick();
    await tap($("soon"));
    expect(active()).toBe("soon");
    await key("ArrowUp");
    expect(active()).toBe("beta");
    await tap($("soon"));
    await key("ArrowDown");
    expect(active()).toBe("gamma");
  });

  for (const how of ["as Firefox does, after", "as Chrome does, at once"])
    test(`menu: an item disabled while it has the focus gives it to the menu: the keys go on from there, Esc closes it (the browser takes the focus from it ${how}, #706)`, async () => {
      const [open, wrap, saving, gone] = [signal(false), signal(false), signal(false), signal(false)];
      await page(() => (
        <main>
          <button id="view" opens={open}>View</button>
          <div id="menu" menu={open}>
            <button id="new">New</button>
            {!gone.value && <button id="wrap" toggle={wrap} disabled={saving.value} onClick={() => ((saving.value = true), how.includes("Chrome") && $("wrap").blur())}>Wrap lines</button>}
            <button id="full">Full screen</button>
            <button id="close">Close</button>
          </div>
        </main>
      ));
      const save = async () => {
        await tap($("view"));
        await settle();
        await key("ArrowDown");
        expect(active()).toBe("wrap");
        await tap($("wrap"));
        await settle();
        expect([wrap.value, open.value, active()]).toEqual([true, true, "menu"]);
        wrap.value = false;
      };
      for (const [k, to] of [["ArrowDown", "full"], ["ArrowUp", "new"], ["c", "close"]] as const) {
        await save();
        await key(k);
        expect([k, active()]).toEqual([k, to]);
        await key("Escape");
        await settle();
        saving.value = false;
        await settle();
      }
      // saved: enabled again, from the same item
      await save();
      saving.value = false;
      await settle();
      await key("ArrowDown");
      expect(active()).toBe("full");
      await key("Escape");
      await settle();
      // Esc from the menu itself
      await save();
      await key("Escape");
      await settle();
      expect([open.value, active()]).toEqual([false, "view"]);
      saving.value = false;
      // that item gone since: the one in its place has the focus (#648)
      for (const [k, to] of [["ArrowDown", "close"], ["ArrowUp", "new"]] as const) {
        await save();
        gone.value = true;
        await settle();
        expect(active()).toBe("full");
        await key(k);
        expect([k, active()]).toEqual([k, to]);
        await key("Escape");
        saving.value = gone.value = false;
        await settle();
      }
    });

  test("menu: items that come after it opens, made again, or gone: the focus is on the one in their place; none, on the menu (#648)", async () => {
    const [open, all, off, sub, again, deep] = [signal(false), signal<{ id: string }[]>([]), signal(false), signal(false), signal(false), signal<string[]>(["x"])];
    const items = (...ids: string[]) => ids.map((id) => ({ id }));
    await page(() => (
      <main>
        <button id="b" opens={open}>Actions</button>
        <div id="m" menu={open}>{all.value.map((i) => <button id={i.id} disabled={off.value}>{i.id}</button>)}</div>
        <button id="c" opens={sub}>More</button>
        <div id="n" menu={sub}>
          <button id="first">First</button>
          <button id="to" opens={again}>To</button>
          <div id="s" menu={again}>{deep.value.map((id) => <button id={id}>{id}</button>)}</div>
        </div>
      </main>
    ));
    $("b").focus();
    await key("Enter");
    await settle();
    expect([open.value, active()]).toEqual([true, "m"]);
    // (no item yet: no key scrolls the page)
    for (const k of ["ArrowDown", "ArrowUp", "Home", "End"]) expect([k, (await key(k)).defaultPrevented]).toEqual([k, true]);
    all.value = items("rename", "share", "delete");
    await settle();
    expect(active()).toBe("rename");
    await key("ArrowDown");
    // the list fetched again, as new elements
    all.value = items("rename", "share", "delete");
    await settle();
    expect(active()).toBe("share");
    // emptied first
    all.value = [];
    await settle();
    expect(active()).toBe("m");
    all.value = items("rename", "share", "delete");
    await settle();
    expect(active()).toBe("share");
    // the one with the focus gone: the next one, the last one if none is after it
    all.value = all.value.filter((i) => i.id !== "share");
    await settle();
    expect(active()).toBe("delete");
    all.value = all.value.filter((i) => i.id !== "delete");
    await settle();
    expect(active()).toBe("rename");
    // others come: it stays
    all.value = [...items("new"), ...all.value];
    await settle();
    expect(active()).toBe("rename");
    // closed: nothing takes the focus; opened again: the first, all disabled until loaded
    await key("Escape");
    await settle();
    all.value = items("a", "b2");
    await settle();
    expect(active()).toBe("b");
    off.value = true;
    await key("Enter");
    await settle();
    expect(active()).toBe("m");
    off.value = false;
    await settle();
    expect(active()).toBe("a");
    await key("Escape");
    await settle();
    // a submenu the pointer opened: the focus stays on its item as what is in it changes
    await tap($("c"));
    await settle();
    await key("ArrowDown");
    fire($("to"), "pointermove", { pointerType: "mouse" });
    await new Promise((r) => setTimeout(r, 180));
    expect([again.value, active()]).toEqual([true, "to"]);
    deep.value = ["y", "z"];
    await settle();
    expect(active()).toBe("to");
    await key("ArrowRight");
    expect(active()).toBe("y");
    deep.value = ["w"];
    await settle();
    expect(active()).toBe("w");
  });

  test("menu: a letter with Ctrl, Meta or Alt is the page's shortcut, not the menu's typeahead (#235)", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy">Copy</button>
          <button id="find">Find</button>
        </div>
      </main>
    ));
    await tap($("m"));
    await tick();
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
      await key("f", { [mod]: true });
      expect(active()).toBe("copy");
    }
    await key("f");
    expect(active()).toBe("find");
  });

  test("menu: an item chosen closes it; an aria-disabled one leaves it open (#104); Tab closes it", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="soon" aria-disabled="true">Soon</button>
          <button id="copy">Copy</button>
        </div>
      </main>
    ));
    await tap($("m"));
    await tick();
    await tap($("soon"));
    await settle();
    expect([open.value, shown("menu")]).toEqual([true, true]);
    await tap($("copy"));
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
    await tap($("m"));
    await tick();
    await key("Tab");
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
  });

  test("a dialog opened from a menu's item: the focus in it; closed (Esc or its button), back on the menu's button (#100)", async () => {
    const actions = signal(false);
    const renaming = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={actions}>Actions</button>
        <div id="menu" menu={actions}>
          <button id="rename" opens={renaming}>Rename…</button>
        </div>
        <dialog id="d" modal={renaming} aria-label="Rename">
          <input id="name" />
          <button id="close" closes={renaming}>Close</button>
        </dialog>
      </main>
    ));
    for (const how of ["Escape", "button"]) {
      await tap($("m"));
      await tick();
      await key("Enter");
      await settle();
      expect([renaming.value, $("d").open, actions.value, shown("menu"), active()]).toEqual([true, true, false, false, "name"]);
      how === "Escape" ? await key("Escape") : await tap($("close"));
      await settle();
      expect([renaming.value, $("d").open, active()]).toEqual([false, false, "m"]);
    }
  });

  for (const how of ["moveBefore", "insertBefore, where a browser has no moveBefore"])
    test(`a list's rows in another order, a row's dialog, menu or field in use: it stays so, with ${how} (#602)`, async () => {
      const proto = Object.getPrototypeOf(Object.getPrototypeOf($("body") ?? document.createElement("p")));
      const { moveBefore } = proto;
      const moves = how === "moveBefore";
      if (!moves) delete proto.moveBefore;
      try {
        for (const kind of ["dialog", "menu", "field"]) {
          const on = signal<number | null>(null);
          const rows = signal([1, 2, 3]);
          await page(() => (
            <ul>
              {rows.value.map((r) => (
                <>
                  <li>
                    <button opens={on} value={r}>Edit</button>
                    {kind === "dialog" ? <dialog id={`x${r}`} modal={on} value={r}><input id={`i${r}`} /></dialog> : kind === "menu" ? <div id={`x${r}`} menu={on} value={r}><button id={`i${r}`}>Rename</button></div> : <input id={`i${r}`} />}
                  </li>
                  <li class="more">{r}</li>
                </>
              ))}
            </ul>
          ));
          if (kind !== "field") on.value = 1;
          await settle();
          $("i1").focus();
          for (const next of [[3, 2, 1], [1, 3, 2], [2, 3, 1]]) {
            rows.value = next;
            await settle();
            expect([...host.querySelectorAll(".more")].map((l: any) => Number(l.textContent))).toEqual(next);
          }
          const open = kind === "dialog" ? $("x1").matches(":modal") : kind === "menu" ? shown("x1") : true;
          // (out of the page and back: what the browser does is no worse than before)
          expect([kind, on.value, moves ? open : true, moves ? active() : "i1"]).toEqual([kind, kind === "field" ? null : 1, true, "i1"]);
          stop!();
          host.remove();
        }
      } finally {
        if (!moves) proto.moveBefore = moveBefore;
      }
    });

  for (const browser of ["Chrome", "Firefox"])
    test(`a list's row that moves with the focus in it does not take the page to it, in ${browser}; its style is as it was after (#602)`, async () => {
      const proto = Object.getPrototypeOf(document.createElement("p"));
      const { scrollIntoViewIfNeeded } = proto;
      if (browser === "Firefox") delete proto.scrollIntoViewIfNeeded;
      try {
        const rows = signal([1, 2, 3, 4]);
        let fail = false;
        const Row = (p: { r: number }) => {
          if (fail && p.r === 9) throw new Error("row 9");
          return <li><button id={`b${p.r}`} style={p.r === 2 ? "scale: 1.1; transition: scale 1s" : undefined}>{p.r}</button></li>;
        };
        await page(() => <ul>{rows.value.map((r) => <Row r={r} />)}</ul>);
        const own = $("b2").style.cssText;
        scrolledTo.length = 0;
        for (const id of [1, 2])
          for (const next of [[4, 3, 2, 1], [1, 2, 3, 4], [2, 1, 4, 3, 5], [5, 1, 6, 2]]) {
            $(`b${id}`).focus();
            rows.value = next;
            // (put back at once, not a frame later)
            expect([id, next, $("b1").style.cssText, $("b2").style.cssText]).toEqual([id, next, "", own]);
            await settle();
            expect([id, next, active(), scrolledTo.length]).toEqual([id, next, `b${id}`, 0]);
          }
        // a row that throws in the same change
        rows.value = [1, 2, 3];
        $("b1").focus();
        fail = true;
        expect(() => (rows.value = [9, 2, 3, 1])).toThrow("row 9");
        expect($("b1")?.style.cssText ?? "").toBe("");
      } finally {
        proto.scrollIntoViewIfNeeded = scrollIntoViewIfNeeded;
      }
    });

  test("a list's row that moves with the focus in the shadow root of a web component of it: the page stays there too (#602)", async () => {
    const rows = signal([1, 2, 3, 4]);
    // two deep, as a component in a component's
    const like = (host: any) => {
      const inner = document.createElement("div") as any;
      host.attachShadow({ mode: "open" }).append(inner);
      const button = document.createElement("button") as any;
      inner.attachShadow({ mode: "open" }).append(button);
      host.button = button;
    };
    await page(() => <ul>{rows.value.map((r) => <li><div id={`h${r}`} ref={like} /></li>)}</ul>);
    const { button } = $("h1") as any;
    button.focus();
    scrolledTo.length = 0;
    for (const next of [[4, 3, 2, 1], [1, 2, 3, 4], [5, 1, 6, 2]]) {
      rows.value = next;
      expect([next, button.style.cssText, $("h1").style.cssText]).toEqual([next, "", ""]);
      await settle();
      expect([next, button.getRootNode().activeElement === button, scrolledTo.length]).toEqual([next, true, 0]);
    }
  });

  test("a list in a row made as the one with the focus moves: the layout is asked for once all the rows are there (#602)", async () => {
    const rows = signal([1, 2, 3]);
    const seen: [number, boolean][] = [];
    const Row = (p: { r: number }) => {
      if (p.r > 3) seen.push([p.r, parseFloat($("b1").style.scale) > 1e3]);
      return <li><button id={`b${p.r}`}>{p.r}</button><For each={rows.value.slice(0, 2)}>{(i) => <b>{i}</b>}</For></li>;
    };
    await page(() => <ul>{rows.value.map((r) => <Row r={r} />)}</ul>);
    $("b1").focus();
    rows.value = [2, 3, 8, 9, 1];
    expect([seen, $("b1").style.cssText, active()]).toEqual([[[9, true], [8, true]], "", "b1"]);
  });

  test("a list's row that something else took out of the page, or put elsewhere, then moved: put back, and the list goes on (#602)", async () => {
    const rows = signal<string[]>([]);
    const lists: Record<string, () => any> = {
      elements: () => <ul id="list">{rows.value.map((r) => <li>{r}</li>)}</ul>,
      texts: () => <ul id="list">{rows.value.map((r) => r)}</ul>,
      For: () => <ul id="list"><For each={rows.value}>{(r) => <li>{r}</li>}</For></ul>,
    };
    for (const [kind, made] of Object.entries(lists))
      for (const how of ["removed", "in a <font>, translated", "elsewhere"]) {
        rows.value = ["a", "b", "c"];
        await page(() => <main>{made()}<p id="other" /></main>);
        const list = $("list");
        const first = [...list.childNodes].find((n: any) => n.textContent === "a") as any;
        // what the translation leaves in its place
        const font = document.createElement("font") as any;
        if (how === "in a <font>, translated") list.insertBefore(font, first);
        how === "elsewhere" ? $("other").appendChild(first) : list.removeChild(first);
        const read = () => [...list.childNodes].filter((n) => n !== font).map((n: any) => (n.nodeType === 8 ? "" : n.textContent)).join("");
        for (const [next, text] of [[["b", "c", "a"], "bca"], [["b", "c", "a", "d"], "bcad"], [["c", "a", "d"], "cad"]] as const) {
          rows.value = [...next];
          expect([kind, how, read()]).toEqual([kind, how, text]);
        }
        stop!();
        host.remove();
      }
  });

  test("a menu with two buttons: closed, the focus goes back to the one that opened it (#605)", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="top" opens={open}>Actions</button>
        <button id="bottom" opens={open}>Actions</button>
        <div id="menu" menu={open}><button id="a">Rename</button></div>
      </main>
    ));
    for (const b of ["top", "bottom", "top"])
      for (const by of ["Escape", "Enter"]) {
        await tap($(b));
        await settle();
        expect([b, by, active()]).toEqual([b, by, "a"]);
        await key(by);
        await settle();
        expect([b, by, open.value, active()]).toEqual([b, by, false, b]);
      }
  });

  test("a menu opened by a right click, or by code, with a button too: closed, the focus goes back to what had it, not to the button (#605)", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="b" opens={open}>⋯</button>
        <div id="area" tabindex="0" contextmenu={open}>a file</div>
        <p id="plain" contextmenu={open}>another</p>
        <input id="field" />
        <div id="menu" menu={open}><button id="a">Rename</button></div>
      </main>
    ));
    const esc = async () => {
      await settle();
      expect([open.value, active()]).toEqual([true, "a"]);
      await key("Escape");
      await settle();
      expect(open.value).toBe(false);
      return active();
    };
    await rightClick($("area"), { clientX: 40, clientY: 30 }, "down");
    expect(await esc()).toBe("area");
    // nothing had it: nowhere, and the page is not scrolled to a button not used
    await rightClick($("plain"), { clientX: 40, clientY: 30 }, "up");
    expect(await esc()).toBe("body");
    $("field").focus();
    open.value = true;
    expect(await esc()).toBe("field");
    await tap($("b"));
    expect(await esc()).toBe("b");
  });

  test("a menu's button made again while it is open: closed, the focus goes to the new one", async () => {
    const open = signal(false);
    const saved = signal(false);
    await page(() => (
      <main>
        {saved.value ? <button id="b" opens={open}>Saved</button> : <button id="b" opens={open}>Save</button>}
        <div id="menu" menu={open}><button id="a">Rename</button></div>
      </main>
    ));
    await tap($("b"));
    await settle();
    saved.value = true;
    await settle();
    await key("Escape");
    await settle();
    expect([open.value, active()]).toEqual([false, "b"]);
  });

  test("a dialog opened from a submenu's item, a context menu's, or by an item's onClick: closed, the focus goes back past the menus closed since (#606)", async () => {
    const [file, share, more] = [signal(false), signal(false), signal(false)];
    const form = signal(false);
    const item = signal<string | null>(null);
    await page(() => (
      <main>
        <button id="file" opens={file}>File</button>
        <div menu={file}>
          <button id="edit" onClick={() => (item.value = "x")}>Edit…</button>
          <button id="share" opens={share}>Share</button>
          <div menu={share}><button id="mail" opens={form}>By mail…</button></div>
        </div>
        <div id="area" tabindex="0" contextmenu={more}>a file</div>
        <div menu={more}><button id="cmail" opens={form}>By mail…</button></div>
        <dialog id="d" modal={form}><button id="close" closes={form}>Close</button></dialog>
        <dialog id="i" modal={item}><button id="iclose" closes={item}>Close</button></dialog>
      </main>
    ));
    const from: Record<string, [() => Promise<unknown>, string, string]> = {
      "a submenu's item, the keyboard": [async () => (await tap($("file")), await settle(), await key("ArrowDown"), await key("ArrowRight"), await settle(), await key("Enter")), "d", "file"],
      "a submenu's item, tapped": [async () => (await tap($("file")), await settle(), await tap($("share")), await settle(), await tap($("mail"))), "d", "file"],
      "a context menu's item": [async () => (await rightClick($("area"), { clientX: 40, clientY: 30 }, "down"), await settle(), await tap($("cmail"))), "d", "area"],
      "an item's onClick": [async () => (await tap($("file")), await settle(), await tap($("edit"))), "i", "file"],
    };
    for (const [name, [open, dialog, back]] of Object.entries(from))
      for (const how of ["Escape", "button"]) {
        await open();
        await settle();
        expect([name, how, $(dialog).open, file.value, share.value, more.value]).toEqual([name, how, true, false, false, false]);
        how === "Escape" ? await key("Escape") : await tap($(dialog === "d" ? "close" : "iclose"));
        await settle();
        expect([name, how, $(dialog).open, active()]).toEqual([name, how, false, back]);
      }
  });

  test("a dialog that takes the place of the one its button is in: closed, the focus goes back to the first one's button", async () => {
    const which = signal<string | null>(null);
    await page(() => (
      <main>
        <button id="b" opens={which} value="one">Open</button>
        <dialog modal={which} value="one"><button id="next" opens={which} value="two">Next</button></dialog>
        <dialog modal={which} value="two"><button id="close" closes={which} value="two">Close</button></dialog>
      </main>
    ));
    await tap($("b"));
    await settle();
    await tap($("next"));
    await settle();
    expect([which.value, active()]).toEqual(["two", "close"]);
    await key("Escape");
    await settle();
    expect([which.value, active()]).toEqual([null, "b"]);
  });

  test("dialog: Esc or a tap behind it (closedby=any) closes it; the page behind is out of the Tab order meanwhile", async () => {
    const prefs = signal(false);
    await page(() => (
      <main>
        <button id="o" opens={prefs}>Prefs</button>
        <p id="behind">behind</p>
        <dialog id="d" modal={prefs} aria-label="Prefs">
          <button id="x" closes={prefs}>Close</button>
        </dialog>
      </main>
    ));
    await tap($("o"));
    await tick();
    expect([prefs.value, $("d").open, active()]).toEqual([true, true, "x"]);
    expect(await tab()).toBe(null);
    await key("Escape");
    await settle();
    expect([prefs.value, $("d").open, active()]).toEqual([false, false, "o"]);
    await tap($("o"));
    await tick();
    await tap($("behind"));
    await settle();
    expect([prefs.value, $("d").open]).toEqual([false, false]);
  });

  test("dialog: its heading names it each time it opens, one made again too; the name the app gave it is kept (#612)", async () => {
    const person = signal<{ name: string } | null>(null), own = signal(false), label = signal(false);
    await page(() => (
      <main>
        <dialog id="d" modal={person}>{person.value && <><h2>{person.value.name}</h2><button>Close</button></>}</dialog>
        <h2 id="mine">Mine</h2>
        <dialog id="o" modal={own} aria-labelledby="mine">{own.value && <h2>Its own</h2>}</dialog>
        <dialog id="l" modal={label} aria-label="Named">{label.value && <h2>Heading</h2>}</dialog>
      </main>
    ));
    const name = (id: string) => document.getElementById($(id).getAttribute("aria-labelledby"))?.textContent ?? null;
    for (const who of ["Ada", "Grace", "Ada"]) {
      person.value = { name: who };
      await settle();
      expect([who, $("d").open, name("d")]).toEqual([who, true, who]);
      person.value = null;
      await settle();
    }
    for (const n of [1, 2]) {
      own.value = label.value = true;
      await settle();
      expect([n, name("o"), $("l").getAttribute("aria-labelledby")]).toEqual([n, "Mine", null]);
      own.value = label.value = false;
      await settle();
    }
  });

  test("dialog: a file input's cancel in it (its picker dismissed) closes only the picker; Esc still closes the dialog (#604)", async () => {
    for (const closedby of ["any", "none"] as const) {
      const open = signal(false);
      await page(() => (
        <main>
          <button id="o" opens={open}>Edit</button>
          <dialog id="d" modal={open} closedby={closedby}>
            <input id="f" type="file" />
          </dialog>
        </main>
      ));
      await tap($("o"));
      await tick();
      // (a file input's bubbles, a dialog's own does not)
      fire($("f"), "cancel", { bubbles: true, cancelable: false });
      await settle();
      expect([closedby, open.value, $("d").open]).toEqual([closedby, true, true]);
      await key("Escape");
      await settle();
      expect([closedby, open.value, $("d").open]).toEqual([closedby, closedby === "none", closedby === "none"]);
      stop!();
      host.remove();
    }
  });

  test("popovers of one signal: another's button closes the first and opens its own (#81); one made again keeps its button (#85)", async () => {
    const which = signal<string | null>(null);
    const made = signal(true);
    await page(() => (
      <main>
        <button id="ba" opens={which} value="a">A</button>
        {made.value && <div id="pa" popover={which} value="a">a</div>}
        <button id="bb" opens={which} value="b">B</button>
        <div id="pb" popover={which} value="b">b</div>
      </main>
    ));
    await tap($("ba"));
    expect([which.value, shown("pa"), shown("pb")]).toEqual(["a", true, false]);
    await tap($("bb"));
    expect([which.value, shown("pa"), shown("pb")]).toEqual(["b", false, true]);
    await tap($("bb"));
    await settle();
    expect([which.value, shown("pb")]).toEqual([null, false]);
    made.value = false;
    await tick();
    made.value = true;
    await tick();
    await tap($("ba"));
    expect([which.value, shown("pa")]).toEqual(["a", true]);
    await tap($("ba"));
    await settle();
    expect([which.value, shown("pa")]).toEqual([null, false]);
  });

  test("toolbar: one Tab stop, the arrow keys round it, Home and End; its stop disabled (an Undo used), the next one's (#99)", async () => {
    const undone = signal(false);
    await page(() => (
      <main>
        <button id="before">before</button>
        <div role="toolbar" aria-label="Edit">
          <button id="undo" disabled={undone.value} onClick={() => (undone.value = true)}>Undo</button>
          <button id="bold">B</button>
          <input id="size" />
          <button id="italic">I</button>
        </div>
        <button id="after">after</button>
      </main>
    ));
    $("before").focus();
    expect(await tab()).toBe($("undo"));
    await key("ArrowLeft");
    expect(active()).toBe("italic");
    await key("Home");
    await key("ArrowRight");
    expect(active()).toBe("bold");
    // a field keeps its arrows (the caret): past it, and Tab goes to it
    await key("ArrowRight");
    expect(active()).toBe("italic");
    await key("ArrowLeft");
    expect(await tab()).toBe($("size"));
    await key("ArrowRight");
    expect(active()).toBe("size");
    expect(await tab()).toBe($("after"));
    expect(await tab(true)).toBe($("size"));
    // in the field, Home is the caret's
    await key("Home");
    expect(active()).toBe("size");
    $("undo").focus();
    await key("Enter");
    await tick();
    expect(undone.value).toBe(true);
    $("before").focus();
    expect(await tab()).toBe($("bold"));
    expect(await tab()).toBe($("size"));
    expect(await tab()).toBe($("after"));
  });

  test("toolbar: a select or a text field in it is a stop of its own, first, between or last; every control is reached both ways (#716)", async () => {
    await page(() => (
      <main>
        <button id="before">before</button>
        <div role="toolbar"><button id="bold">B</button><select id="font"><option>Sans</option></select><button id="italic">I</button></div>
        <button id="between">between</button>
        <div role="toolbar"><input id="find" type="search" /><button id="next">Next</button><input id="all" type="checkbox" /><button id="close">Close</button><textarea id="note" /></div>
        <button id="after">after</button>
      </main>
    ));
    const walk = async (from: string, back: boolean) => {
      $(from).focus();
      const ids: string[] = [];
      while (ids.length < 12 && !["before", "after"].includes(ids.at(-1)!)) ids.push(((await tab(back)) as any).id);
      return ids.join(" ");
    };
    expect(await walk("before", false)).toBe("bold font between find next note after");
    // the last control focused is the toolbar's stop, whatever fields the focus went through since
    $("bold").focus();
    await key("ArrowRight");
    expect(active()).toBe("italic");
    $("next").focus();
    await key("ArrowRight");
    expect(active()).toBe("all");
    await key("End");
    expect(active()).toBe("close");
    expect(await walk("before", false)).toBe("font italic between find close note after");
    expect(await walk("after", true)).toBe("note close find between italic font before");
  });

  test("toolbar, menubar: a dialog's controls in one are the dialog's, a popover's in a menubar the popover's (#717)", async () => {
    const [link, about, tip] = [signal(false), signal(false), signal(false)];
    await page(() => (
      <main>
        <div role="toolbar">
          <button id="bold">B</button>
          <button id="link" opens={link}>Link…</button>
          <dialog id="d" modal={link}><input id="url" /><button id="cancel" closes={link}>Cancel</button><button id="insert" closes={link}>Insert</button></dialog>
          <button id="undo">Undo</button>
        </div>
        <div role="menubar">
          <button id="file">File</button>
          <button id="open" opens={about}>About</button>
          <dialog modal={about}><button id="ok" closes={about}>OK</button><button id="copy">Copy</button></dialog>
          <button id="what" opens={tip}>What</button>
          <div popover={tip}><button id="more">More</button></div>
          <button id="help">Help</button>
        </div>
      </main>
    ));
    $("link").focus();
    await key("Enter");
    await settle();
    expect(active()).toBe("url");
    expect(await tab()).toBe($("cancel"));
    // the arrows are not the toolbar's there
    await key("ArrowRight");
    expect(active()).toBe("cancel");
    expect(await tab()).toBe($("insert"));
    await key("Escape");
    await settle();
    expect(active()).toBe("link");
    await key("ArrowRight");
    expect(active()).toBe("undo");
    expect(["file", "open", "ok", "copy", "what", "more", "help"].filter((id) => $(id).getAttribute("role") === "menuitem")).toEqual(["file", "open", "what", "help"]);
    $("open").focus();
    await key("Enter");
    await settle();
    expect(active()).toBe("ok");
    expect(await tab()).toBe($("copy"));
    await key("Escape");
    await settle();
    await key("ArrowRight");
    await key("ArrowRight");
    expect(active()).toBe("help");
  });

  test("a select: its button opens the list, focused; ↑ ↓ and letters move the choice; Enter chooses, closes, the focus back", async () => {
    const fruit = signal("pear");
    const picking = signal(false);
    await page(() => (
      <main>
        <button id="s" opens={picking}>{fruit.value}</button>
        <ul id="list" popover={picking} listbox={fruit} aria-label="Fruit">
          <li id="apple" option={fruit} value="apple">Apple</li>
          <li id="pear" option={fruit} value="pear">Pear</li>
          <li option={fruit} value="plum" aria-disabled="true">Plum</li>
          <li id="kiwi" option={fruit} value="kiwi">Kiwi</li>
        </ul>
      </main>
    ));
    $("s").focus();
    await key("Enter");
    await tick();
    expect([picking.value, shown("list"), active(), $("list").getAttribute("aria-activedescendant")]).toEqual([true, true, "list", "pear"]);
    await key("ArrowDown");
    expect(fruit.value).toBe("kiwi");
    await key("ArrowDown");
    expect(fruit.value).toBe("kiwi");
    await key("a");
    expect(fruit.value).toBe("apple");
    await key("Enter");
    await settle();
    expect([fruit.value, picking.value, shown("list"), active(), $("s").textContent]).toEqual(["apple", false, false, "s", "apple"]);
    // a tap on an option chooses it
    await tap($("s"));
    await tick();
    await tap($("kiwi"));
    await settle();
    expect([fruit.value, shown("list")]).toEqual(["kiwi", false]);
  });

  test("a select whose exit plays: the focus stays where the click or Esc left it, what is typed does not choose; opened again meanwhile, it has the focus (#611)", async () => {
    const open = signal(false);
    const size = signal("m");
    let done = () => {};
    await page(() => (
      <main>
        <input id="name" />
        <button id="b" opens={open}>Size</button>
        <ul id="list" popover={open} listbox={size} leave={() => new Promise<void>((r) => (done = r))}>
          <li option={size} value="s">Small</li>
          <li option={size} value="m">Medium</li>
        </ul>
      </main>
    ));
    const leaving = () => $("list").hasAttribute("data-closing");
    for (const [close, focus] of [[() => tap($("name")), "name"], [() => key("Escape"), "b"]] as const) {
      await tap($("b"));
      await settle();
      expect([shown("list"), active()]).toEqual([true, "list"]);
      await close();
      await settle();
      expect([leaving(), active()]).toEqual([true, focus]);
      if (focus === "name") await key("s");
      expect(size.value).toBe("m");
      done();
      await settle();
      expect([shown("list"), active()]).toEqual([false, focus]);
    }
    // its button pressed again before the exit ends: open, the keys its own
    await tap($("b"));
    await settle();
    await key("Escape");
    await settle();
    await tap($("b"));
    await settle();
    expect([open.value, shown("list"), leaving(), active()]).toEqual([true, true, false, "list"]);
    done();
  });

  test("a combobox: ↑ ↓ skip a disabled option, Enter does not click one (#236)", async () => {
    const act = signal<string | null>("a");
    const clicked: string[] = [];
    await page(() => (
      <main>
        <input id="in" combobox={act} />
        <ul>
          <li option={act} value="a" onClick={() => clicked.push("a")}>A</li>
          <li id="b" option={act} value="b" aria-disabled="true" onClick={() => clicked.push("b")}>B</li>
          <li option={act} value="c" onClick={() => clicked.push("c")}>C</li>
        </ul>
      </main>
    ));
    $("in").focus();
    await key("ArrowDown");
    expect(act.value).toBe("c");
    await key("ArrowUp");
    expect(act.value).toBe("a");
    // the pointer made the disabled one active: Enter clicks nothing, the keys go on from it
    act.value = "b";
    await key("Enter");
    expect(clicked).toEqual([]);
    await key("ArrowDown");
    expect(act.value).toBe("c");
  });

  test("listbox: a select in a <label> with its button: a click in the list does not click the button too; a combobox's gives the focus to its input (#694)", async () => {
    const [picking, size, food, other] = [signal(false), signal("s"), signal("fig"), signal("s")];
    let clicks = 0;
    await page(() => (
      <main>
        <label>
          Size <button id="pick" opens={picking} onClick={() => clicks++}>{size.value}</button>
          <ul id="list" popover={picking} listbox={size}>
            <li id="head" role="presentation">Sizes</li>
            <li id="small" option={size} value="s">Small</li>
            <li id="large" option={size} value="l">Large</li>
            <li id="none" option={size} value="n" aria-disabled="true">None</li>
            <li option={size} value="a"><a id="link" href="#about">About</a></li>
          </ul>
        </label>
        <label>
          Food <input combobox={food} />
          <ul listbox={food}>
            <li id="kiwi" option={food} value="kiwi">Kiwi</li>
          </ul>
        </label>
        <ul listbox={other}>
          <li id="out" option={other} value="s">Small</li>
        </ul>
      </main>
    ));
    // what the browser does next, if nothing prevents it: a click on the label's button
    const goes = (id: string) => !fire($(id), "click", { bubbles: true, cancelable: true }).defaultPrevented;
    for (const [id, chosen, open, on] of [["large", "l", false, false], ["none", "l", true, false], ["head", "l", true, false], ["link", "a", false, true]] as const) {
      if (!picking.value) await tap($("pick"));
      await settle();
      const at = clicks;
      expect([id, goes(id), size.value, picking.value, clicks]).toEqual([id, on, chosen, open, at]);
    }
    expect([goes("kiwi"), goes("out")]).toEqual([true, true]);
  });

  test("listbox, combobox: a disabled <button option> is passed over by the keys, and chosen by none (#705)", async () => {
    const [size, food] = [signal("s"), signal<string | null>(null)];
    const none = signal(true);
    let kiwi = 0;
    await page(() => (
      <main>
        <div id="sizes" listbox={size}>
          <button option={size} value="s">S</button>
          <button id="m" option={size} value="m" disabled>M (sold out)</button>
          <button option={size} value="l">L</button>
        </div>
        <input id="food" combobox={food} />
        <div>
          <button id="kiwi" option={food} value="kiwi" disabled={none.value} onClick={() => kiwi++}>Kiwi</button>
          <button option={food} value="fig">Fig</button>
        </div>
      </main>
    ));
    await tap($("sizes"));
    $("sizes").focus();
    for (const [k, to] of [["ArrowDown", "l"], ["ArrowUp", "s"], ["m", "s"], ["End", "l"]] as const) {
      await key(k);
      expect([k, size.value]).toEqual([k, to]);
    }
    await tap($("m"));
    expect(size.value).toBe("l");
    $("food").focus();
    await key("ArrowDown");
    expect(food.value).toBe("fig");
    // active by the pointer, or disabled since
    food.value = "kiwi";
    await key("Enter");
    expect(kiwi).toBe(0);
    none.value = false;
    await key("Enter");
    expect(kiwi).toBe(1);
  });

  test("listbox: the ContextMenu key on the list opens the menu of the chosen option, under it, or the list's; each handler called once, the pointer's left alone (#708)", async () => {
    const [file, menu, whole, bare] = [signal("a"), signal<string | null>(null), signal(false), signal("x")];
    const said: string[] = [];
    await page(() => (
      <main onContextMenu={(e) => said.push("main " + (e.target as Element).id)}>
        <ul id="files" listbox={file}>
          {["a", "b"].map((f) => <li id={f} option={file} value={f} contextmenu={menu} onContextMenu={() => said.push(f)}>{f}</li>)}
        </ul>
        {["a", "b"].map((f) => <div id={"m" + f} menu={menu} value={f}><button id={"del" + f}>Delete {f}</button></div>)}
        <ul id="ws" listbox={file} contextmenu={whole}>
          <li id="c" option={file} value="c">c</li>
        </ul>
        <div id="wm" menu={whole}><button id="all">All</button></div>
        <ul id="bare" listbox={bare}>
          <li id="x" option={bare} value="x">x</li>
        </ul>
      </main>
    ));
    $("b").getBoundingClientRect = () => ({ left: 40, bottom: 90, right: 80, top: 70, width: 40, height: 20 });
    // (as Chrome sends it)
    const menuKey = (id: string, init = {}) => fire($(id), "contextmenu", { bubbles: true, cancelable: true, button: -1, pointerType: "mouse", clientX: 5, clientY: 5, ...init });
    $("files").focus();
    await key("ArrowDown");
    const e = menuKey("files");
    await settle();
    expect([e.defaultPrevented, menu.value, shown("mb"), placed("mb"), active(), said.splice(0)]).toEqual([true, "b", true, "90 40", "delb", ["b", "main b"]]);
    await key("Escape");
    await settle();
    expect([menu.value, active()]).toEqual([null, "files"]);
    // a handler of its own that stops the event: the same
    $("b").addEventListener("contextmenu", (e: Event) => e.stopPropagation(), { once: true });
    expect(menuKey("files").defaultPrevented).toBe(true);
    await settle();
    expect([menu.value, shown("mb"), placed("mb")]).toEqual(["b", true, "90 40"]);
    await key("Escape");
    await settle();
    // on the list itself
    file.value = "c";
    menuKey("ws");
    await settle();
    expect([whole.value, active()]).toEqual([true, "all"]);
    await key("Escape");
    await settle();
    said.length = 0;
    // none: the browser's own, the handlers told once
    expect([menuKey("bare").defaultPrevented, said.splice(0)]).toEqual([false, ["main x"]]);
    // a right click, ctrl and a click on a Mac, a long press, in the list and on none of its options
    file.value = "b";
    for (const init of [{ button: 2 }, { button: 0, ctrlKey: true }, { button: 0, pointerType: "touch" }]) expect([menuKey("files", init).defaultPrevented, menu.value, said.splice(0)]).toEqual([false, null, ["main files"]]);
    // the chosen one not in the list
    file.value = "z";
    expect([menuKey("files").defaultPrevented, menu.value]).toEqual([false, null]);
  });

  test("a combobox: Enter while an IME composes is the IME's, no option clicked (#237)", async () => {
    const act = signal<string | null>("a");
    const clicked: string[] = [];
    await page(() => (
      <main>
        <input id="in" combobox={act} />
        <ul>
          <li option={act} value="a" onClick={() => clicked.push("a")}>A</li>
        </ul>
      </main>
    ));
    $("in").focus();
    await key("Enter", { isComposing: true } as never);
    expect(clicked).toEqual([]);
    await key("Enter");
    expect(clicked).toEqual(["a"]);
  });

  test("combobox: a press on its list leaves the focus in the input: a list shown while the input has it is there for the click; ↓ goes on (#667)", async () => {
    const at = signal<string | null>("Apple"), open = signal(false), chosen = signal<string[]>([]), size = signal("s");
    await page(() => (
      <main>
        <input id="i" combobox={at} onFocus={() => (open.value = true)} onBlur={() => (open.value = false)} />
        {open.value && (
          <ul id="l">
            <li id="head">Fruit</li>
            {["Apple", "Banana", "Cherry"].map((f) => <li id={f} option={at} value={f} onClick={() => (chosen.value = [...chosen.value, f])}>{f}</li>)}
            <li><input id="own" /></li>
          </ul>
        )}
        <button id="b">b</button>
        <ul id="sizes" listbox={size}><li id="s" option={size} value="s">S</li><li id="m" option={size} value="m">M</li></ul>
      </main>
    ));
    $("i").focus();
    await settle();
    for (const f of ["Cherry", "Banana"]) {
      await tap($(f));
      await settle();
      expect([f, chosen.value.at(-1), active(), open.value]).toEqual([f, f, "i", true] as any);
    }
    // a heading, too; a field in the list takes it
    await tap($("head"));
    expect(document.activeElement).toBe($("i"));
    // a listbox takes the focus itself
    $("b").focus();
    await tap($("m"));
    expect([size.value, (document.activeElement as any).id]).toEqual(["m", "sizes"]);
  });

  test("combobox: its list in a popover that is closed: Enter is the form's, ↓ and ↑ open it with the active option as it was (#649)", async () => {
    const at = signal<string | null>("Apple"), open = signal(true), log: string[] = [];
    await page(() => (
      <main>
        <input id="i" combobox={at} />
        <ul id="l" popover={open}>{["Apple", "Apricot", "Banana"].map((f) => <li option={at} value={f} onClick={() => (log.push(f), (open.value = false))}>{f}</li>)}</ul>
      </main>
    ));
    const down = async (key: string) => {
      const e = fire($("i"), "keydown", { key, cancelable: true });
      await settle();
      return [key, e.defaultPrevented, log.splice(0).join(), at.value, shown("l")];
    };
    $("i").focus();
    expect(await down("ArrowDown")).toEqual(["ArrowDown", true, "", "Apricot", true]);
    expect(await down("Enter")).toEqual(["Enter", true, "Apricot", "Apricot", false]);
    // closed: Enter sends the form, as many times as it is pressed
    for (let i = 0; i < 2; i++) expect(await down("Enter")).toEqual(["Enter", false, "", "Apricot", false]);
    for (const k of ["ArrowDown", "ArrowUp"]) {
      expect(await down(k)).toEqual([k, true, "", "Apricot", true]);
      expect(open.value).toBe(true);
      await key("Escape");
      await settle();
      expect([open.value, active()]).toEqual([false, "i"]);
      expect(await down("Enter")).toEqual(["Enter", false, "", "Apricot", false]);
    }
  });

  test("combobox: an input made after its options, or made again, points to the active one (#724)", async () => {
    const at = signal<string | null>("b"), search = signal(true);
    await page(() => (
      <main>
        <ul><li option={at} value="a">Ann</li><li id="bob" option={at} value="b">Bob</li></ul>
        {search.value && <input id="i" combobox={at} />}
      </main>
    ));
    for (const n of [1, 2]) {
      expect([n, $("i").getAttribute("aria-activedescendant")]).toEqual([n, "bob"]);
      search.value = false;
      await settle();
      search.value = true;
      await settle();
    }
  });

  test("a combobox: no active option, no aria-activedescendant (#238)", async () => {
    const act = signal<string | null>("a");
    await page(() => (
      <main>
        <input id="in" combobox={act} />
        <ul>
          <li id="oa" option={act} value="a">A</li>
        </ul>
      </main>
    ));
    expect($("in").getAttribute("aria-activedescendant")).toBe("oa");
    act.value = null;
    await tick();
    expect($("in").hasAttribute("aria-activedescendant")).toBe(false);
  });

  test("toast: read out where the page is not inert, the modal dialog on top; as that one closes, once it is closed (#615)", async () => {
    const [edit, sure] = [signal(false), signal(false)];
    const toasts = signal<string[]>([]);
    let done = () => {};
    const say = (t: string) => (toasts.value = [...toasts.value, t]);
    await page(() => (
      <main>
        <dialog id="sure" modal={sure}>
          <form>
            <p>Sure?</p>
            <button id="yes" type="button" onClick={() => say("Deleted")}>Yes</button>
          </form>
        </dialog>
        <button id="open" opens={edit}>Edit</button>
        <dialog id="edit" modal={edit} leave={() => new Promise<void>((r) => (done = r))}>
          <button id="save" onClick={() => say("Not saved")}>Save</button>
          <button id="ask" opens={sure}>Delete</button>
          <button id="close" onClick={() => (say("Saved"), (edit.value = false))}>Done</button>
        </dialog>
        <ol>{toasts.value.map((t) => <li toast={toasts} value={t} data-duration="0">{t}</li>)}</ol>
      </main>
    ));
    // where they are read out, and the last one
    const read = async () => {
      await new Promise((r) => setTimeout(r, 330));
      const r = document.querySelector("[role=status]")!;
      // in a dialog, never its first child, nor its last (`:last-child`, `* + *`), nor its form's
      const all = [...(r.parentNode as any).children];
      if (r.parentNode !== (document.body as any)) expect(all.indexOf(r)).toBe(all.length - 2);
      return [r.closest("dialog")?.id ?? (r.parentNode as any).localName, r.lastElementChild!.textContent];
    };
    say("Welcome");
    expect(await read()).toEqual(["body", "Welcome"]);
    await tap($("open"));
    await tap($("save"));
    expect(await read()).toEqual(["edit", "Not saved"]);
    // one opened from it, written before it in the page
    await tap($("ask"));
    await tap($("yes"));
    expect(await read()).toEqual(["sure", "Deleted"]);
    sure.value = false;
    await settle();
    // closing, its exit still playing: said once it is closed
    await tap($("close"));
    expect(await read()).toEqual(["sure", "Deleted"]);
    done();
    expect(await read()).toEqual(["body", "Saved"]);
    toasts.value = [];
  });

  test("tooltip: made with its signal on, shown once it is in the page (#233)", async () => {
    const tip = signal(true);
    await page(() => (
      <main>
        <button id="t" shows={tip}>Save</button>
        <span id="tip" tooltip={tip}>Saves</span>
      </main>
    ));
    expect([tip.value, shown("tip")]).toEqual([true, true]);
  });

  test("tooltip: focused from the keyboard, its tip shown; not from a tap; its trigger gone while shown, closed (#103)", async () => {
    const tip = signal(false);
    const row = signal(true);
    await page(() => (
      <main>
        <button id="before">before</button>
        {row.value && <button id="t" shows={tip}>Save</button>}
        <span id="tip" tooltip={tip}>Saves</span>
      </main>
    ));
    await tap($("t"));
    await tick();
    expect([tip.value, shown("tip")]).toEqual([false, false]);
    $("before").focus();
    await key("Tab");
    await tick();
    expect([active(), tip.value, shown("tip")]).toEqual(["t", true, true]);
    row.value = false;
    await settle();
    expect([tip.value, shown("tip")]).toEqual([false, false]);
  });

  test("tooltip: a row that goes with the focus on its button, with its tip, or that is made again: its signal off, and no tip as it comes back (#787)", async () => {
    const all = [{ id: 1 }, { id: 2 }, { id: 3 }];
    for (const way of ["values", "no value"]) {
      const [items, tip, one] = [signal(all), signal<number | boolean | null>(null), signal(false)];
      await page(() => (
        <main>
          <button id="before">before</button>
          <ul>{items.value.map((i) => way === "values"
            ? <li><button id={`x${i.id}`} shows={tip} value={i.id}>x</button><span id={`t${i.id}`} tooltip={tip} value={i.id}>Delete</span></li>
            : i.id === 2 && <li><button id="x2" shows={one}>x</button><span id="t2" tooltip={one}>Delete</span></li>)}</ul>
        </main>
      ));
      const now = () => [way, tip.value, one.value, [1, 2, 3].filter((n) => $(`t${n}`) && shown(`t${n}`))];
      const off = [way, null, false, []];
      const on = way === "values" ? [way, 2, false, [2]] : [way, null, true, [2]];
      const focus = async () => ($("before").focus(), await key("ArrowDown"), $("x2").focus(), await settle(), now());
      expect(await focus()).toEqual(on);
      items.value = all.filter((i) => i.id !== 2);
      await settle();
      expect(now()).toEqual(off);
      items.value = all;
      await settle();
      expect(now()).toEqual(off);
      // fetched again: the rows made again, the focus gone with its button
      expect(await focus()).toEqual(on);
      items.value = all.map((i) => ({ ...i }));
      await settle();
      expect(now()).toEqual(off);
      stop!(), host.remove();
    }
  });

  describe("tooltip: the button a tip is at", () => {
    const tip = signal(false);
    const over = (id: string) => fire($(id), "pointerenter", { bubbles: false, pointerType: "mouse" });
    const out = (id: string) => fire($(id), "pointerleave", { bubbles: false, pointerType: "mouse" });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    /** the button that the tip is at (what it was shown with last), or none */
    let at: string | undefined;
    const seen = () => (shown("tip") ? at : "none");
    const open = async () => {
      // (one page at a time)
      stop?.();
      host?.remove();
      tip.value = false;
      at = undefined;
      await page(() => (
        <main>
          <button id="before">before</button>
          <button id="a" shows={tip}>Export</button>
          <button id="b" shows={tip}>Import</button>
          <button id="after">after</button>
          <span id="tip" tooltip={tip} data-delay="0">On the Pro plan</span>
        </main>
      ));
      const show = $("tip").showPopover;
      $("tip").showPopover = function (o: { source?: { id: string } }) {
        at = o?.source?.id;
        show.call(this, o);
      };
    };

    test("it goes to the one that has the pointer, or the focus, now; its signal stays on (#693)", async () => {
      await open();
      let offs = 0;
      const { effect } = await import("fk");
      const stop = effect(() => void (tip.value || offs++));
      over("a");
      await wait(5);
      expect([seen(), offs]).toEqual(["a", 1]);
      for (const [from, to] of [["a", "b"], ["b", "a"]] as const) {
        out(from);
        over(to);
        await wait(5);
        expect([seen(), offs]).toEqual([to, 1]);
      }
      out("a");
      await wait(120);
      expect([seen(), tip.value, offs]).toEqual(["none", false, 2]);
      $("before").focus();
      for (const id of ["a", "b"]) {
        await key("Tab");
        await wait(5);
        expect([active(), seen(), offs]).toEqual([id, id, 2]);
      }
      await key("Tab");
      await wait(5);
      expect([active(), seen()]).toEqual(["after", "none"]);
      (stop as unknown as () => void)?.();
    });

    test("the keyboard's focus keeps it as the pointer leaves the button, the tip or another button; Esc and a press hide it for good (#702)", async () => {
      await open();
      const focus = async () => {
        $("before").focus();
        await key("Tab");
        await wait(5);
        expect([active(), seen()]).toEqual(["a", "a"]);
      };
      await focus();
      for (const id of ["a", "tip"]) {
        over(id);
        await wait(5);
        out(id);
        await wait(120);
        expect([id, seen()]).toEqual([id, "a"]);
      }
      // at another button while the pointer is there, then back
      over("b");
      await wait(5);
      expect(seen()).toBe("b");
      out("b");
      await wait(120);
      expect(seen()).toBe("a");
      // the focus gone, the pointer at another: it stays there, until the pointer leaves
      over("b");
      await wait(5);
      $("a").blur();
      await wait(5);
      expect(seen()).toBe("b");
      out("b");
      await wait(120);
      expect(seen()).toBe("none");
      for (const hide of [() => key("Escape"), () => tap($("a")), () => (tip.value = false)]) {
        await focus();
        over("a");
        await wait(5);
        await hide();
        await wait(5);
        expect(seen()).toBe("none");
        out("a");
        await wait(120);
        expect([seen(), tip.value]).toEqual(["none", false]);
      }
    });

    test("its row goes from under the pointer, a list in another order, and it closes: the browser sends no pointerleave, only a pointerover to what is there now (#732)", async () => {
      const over2 = (n: any) => fire(n, "pointerover", { composed: true, pointerType: "mouse" });
      // (the pointer on the button; and on the tip, which it went to)
      for (const on of ["a", "tip"]) {
        await open();
        over("a");
        await wait(5);
        if (on === "tip") out("a"), over("tip");
        // still there
        over2($(on));
        await wait(120);
        expect([on, seen()]).toEqual([on, "a"]);
        over2($("after"));
        await wait(120);
        expect([on, seen(), tip.value]).toEqual([on, "none", false]);
      }
      // not shown yet: it does not come later
      await open();
      $("tip").setAttribute("data-delay", "60");
      over("a");
      await wait(5);
      over2($("after"));
      await wait(120);
      expect(seen()).toBe("none");
      // the focus on another: back to that one, as with a pointerleave
      await open();
      $("before").focus();
      await key("Tab");
      over("b");
      await wait(5);
      expect(seen()).toBe("b");
      over2($("after"));
      await wait(120);
      expect([active(), seen()]).toEqual(["a", "a"]);
      // once closed, what the pointer does elsewhere closes no other: one that the app opens
      await key("Escape");
      over("a");
      await wait(5);
      out("a");
      await wait(120);
      tip.value = true;
      over2($("before"));
      await wait(120);
      expect(tip.value).toBe(true);
    });

    test("in a closed shadow root, the pointer from one thing in its button to another leaves it shown (#732)", async () => {
      const { render } = await import("fk");
      const host = document.body.appendChild(document.createElement("div") as any) as any;
      const root = host.attachShadow({ mode: "closed" });
      const stop = render(
        () => (
          <main>
            <button id="a" shows={tip}><i id="i">+</i><b id="n">Add</b></button>
            <span id="t" tooltip={tip} data-delay="0">Adds one</span>
          </main>
        ),
        root,
      );
      const $$ = (id: string) => root.querySelector(`#${id}`);
      fire($$("a"), "pointerenter", { bubbles: false, pointerType: "mouse" });
      await wait(5);
      expect($$("t").matches(":popover-open")).toBe(true);
      fire($$("n"), "pointerover", { composed: true, pointerType: "mouse" });
      await wait(120);
      expect($$("t").matches(":popover-open")).toBe(true);
      stop();
      host.remove();
      tip.value = false;
    });

    test("one that no button shows, which the app opens, is seen at the button last hovered, focused or pressed, by a tap too (#693)", async () => {
      const [hint, copied] = [signal(false), signal(false)];
      const gone = signal(false);
      let at: string | undefined;
      await page(() => (
        <main>
          {() => !gone.value && <button id="a" shows={hint} onClick={() => (copied.value = true)}>Copy</button>}
          <button id="b" shows={hint} onClick={() => (copied.value = true)}>Copy too</button>
          <span id="hint" tooltip={hint} data-delay="0">Copy</span>
          <span id="copied" tooltip={copied}>Copied!</span>
        </main>
      ));
      const show = $("copied").showPopover;
      $("copied").showPopover = function (o: { source?: { id: string } }) {
        at = o?.source?.id;
        show.call(this, o);
      };
      /** the button it is at, opened after `act` */
      const after = async (act: () => unknown) => {
        copied.value = false;
        at = "none";
        await act();
        // (the button's own tip is shown, if it is)
        await wait(5);
        copied.value = true;
        await wait(5);
        return shown("copied") ? at : "none";
      };
      expect(await after(() => {})).toBeUndefined();
      expect(await after(() => tap($("a")))).toBe("a");
      expect(await after(() => tap($("b")))).toBe("b");
      expect(await after(() => over("a"))).toBe("a");
      expect(await after(async () => (await key("Tab"), $("b").focus()))).toBe("b");
      expect(await after(() => (over("a"), (gone.value = true)))).toBeUndefined();
    });
  });

  test("tooltip: a text field focused by a tap, on it or by what a tap runs, shows no tip; from the keyboard it does, and Esc hides it (#651)", async () => {
    const tip = signal(false);
    await page(() => (
      <main>
        <button id="go" onClick={() => $("t").focus()}>Rename</button>
        <input id="t" shows={tip} />
        <span id="tip" tooltip={tip}>Lower-case letters</span>
      </main>
    ));
    for (const id of ["t", "go"]) {
      await tap($(id));
      await tick();
      expect([id, active(), tip.value, shown("tip")]).toEqual([id, "t", false, false]);
      $("t").blur();
    }
    $("go").focus();
    await key("Tab");
    await tick();
    expect([active(), shown("tip")]).toEqual(["t", true]);
    await key("Escape");
    await tick();
    expect([active(), shown("tip")]).toEqual(["t", false]);
  });

  test("tooltip: the window left for an iframe, a Tab out of it shows the tip; for another window, the field it gives the focus back to does not (#651)", async () => {
    const tip = signal(false);
    await page(() => (
      <main>
        <button id="go">Before</button>
        <input id="t" shows={tip} />
        <span id="tip" tooltip={tip}>Lower-case letters</span>
      </main>
    ));
    const leave = () => fire(window, "blur");
    // what is done in the iframe is not heard in the page
    await tap($("go"));
    $("go").blur();
    leave();
    $("t").focus();
    await tick();
    expect(shown("tip")).toBe(true);
    // the focus stays the field's as the window is left
    $("t").blur();
    await tap($("t"));
    for (let i = 0; i < 2; i++) {
      fire($("t"), "blur");
      leave();
      fire($("t"), "focus");
      await tick();
      expect([active(), shown("tip")]).toEqual(["t", false]);
    }
    await tab();
    $("t").blur();
    $("t").focus();
    await tick();
    expect(shown("tip")).toBe(true);
  });

  test("tooltip: its id goes after those of the app's aria-describedby, a field's error, and comes back when it changes (#607)", async () => {
    const tip = signal(false);
    const bad = signal(true);
    await page(() => (
      <main>
        <button id="before">before</button>
        <input id="t" aria-describedby={bad.value ? "err" : undefined} shows={tip} />
        <p id="err">This address is taken.</p>
        <span id="tip" tooltip={tip}>We never share it.</span>
        <input id="named" aria-describedby="tip err" shows={tip} />
      </main>
    ));
    const by = (id = "t") => $(id).getAttribute("aria-describedby");
    expect([by(), by("named")]).toEqual(["err tip", "tip err"]);
    for (const [is, said] of [[true, "err tip"], [false, "tip"], [true, "err tip"]] as const) {
      bad.value = is;
      await tick();
      $("before").focus();
      await key("Tab");
      await tick();
      expect([shown("tip"), by()]).toEqual([true, said]);
    }
  });

  test("dialog: one open inside another, or in a popover, closes with it, whatever its closedby, its exit playing too; the page answers, the focus on the button that opened the first (#703)", async () => {
    const [edit, sure, more] = [signal(false), signal(false), signal(false)];
    const [pop, asking] = [signal(false), signal(false)];
    const by = signal<"any" | "none">("any");
    await page(() => (
      <main>
        <button id="edit" opens={edit}>Edit</button>
        <dialog id="outer" modal={edit}>
          <button id="del" opens={sure}>Delete…</button>
          <dialog id="inner" modal={sure} closedby={by.value}>
            <button id="yes" closes={edit}>Delete</button>
            <button id="no" closes={sure}>No</button>
            <button id="more" opens={more}>More</button>
            <dialog id="deep" modal={more}>
              <button id="all" closes={edit}>All</button>
            </dialog>
          </dialog>
        </dialog>
        <button id="bpop" opens={pop}>Pop</button>
        <div id="pop" popover={pop}>
          <button id="ask" opens={asking}>Ask</button>
          <dialog id="asked" modal={asking}>
            <button id="away" closes={pop}>Yes</button>
          </dialog>
        </div>
      </main>
    ));
    const now = () => [edit.value, sure.value, more.value, ...["outer", "inner", "deep"].map((id) => ($(id) as any).open), active()];
    const none = [false, false, false, false, false, false, "edit"];
    for (const closedby of ["any", "none"] as const) {
      by.value = closedby;
      for (const close of [() => tap($("yes")), () => (edit.value = false), () => ($("outer") as any).close()]) {
        await tap($("edit"));
        await tap($("del"));
        await settle();
        expect([closedby, ...now().slice(0, 5)]).toEqual([closedby, true, true, false, true, true]);
        await close();
        await settle();
        expect([closedby, ...now()]).toEqual([closedby, ...none]);
      }
    }
    // both their exits
    await tap($("edit"));
    await tap($("del"));
    edit.value = false;
    expect([sure.value, $("outer").hasAttribute("data-closing"), $("inner").hasAttribute("data-closing")]).toEqual([false, true, true]);
    await settle();
    // three deep
    for (const id of ["edit", "del", "more"]) await tap($(id));
    await settle();
    await tap($("all"));
    await settle();
    expect(now()).toEqual(none);
    // in a popover, closed by its signal, a button in the dialog, the platform
    for (const close of [() => (pop.value = false), () => tap($("away")), () => $("pop").hidePopover()]) {
      await tap($("bpop"));
      await tap($("ask"));
      await settle();
      expect([pop.value, asking.value, shown("pop"), ($("asked") as any).open]).toEqual([true, true, true, true]);
      await close();
      await settle();
      expect([pop.value, asking.value, shown("pop"), ($("asked") as any).open, active()]).toEqual([false, false, false, false, "bpop"]);
    }
    // the inner one alone
    await tap($("edit"));
    await tap($("del"));
    await tap($("no"));
    await settle();
    expect(now()).toEqual([true, false, false, true, false, false, "del"]);
  });

  test("popover: its closes button, or its opens button while open, plays its exit before it hides; opened again meanwhile, it stays (#98)", async () => {
    const help = signal(false);
    let done = () => {};
    const leaving: string[] = [];
    const leave = (el: Element) => (leaving.push(el.id), new Promise<void>((r) => (done = r)));
    await page(() => (
      <main>
        <button id="q" opens={help}>?</button>
        <div id="p" popover={help} leave={leave}>
          <button id="got" closes={help}>Got it</button>
        </div>
      </main>
    ));
    for (const by of ["got", "q"]) {
      await tap($("q"));
      await tick();
      await tap($(by));
      await tick();
      // its exit playing: still shown, data-closing on it, the signal already off
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([false, true, true]);
      done();
      await settle();
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing"), active()]).toEqual([false, false, false, "q"]);
    }
    expect(leaving).toEqual(["p", "p"]);
    // opened again while its exit plays: it stays open
    await tap($("q"));
    await tick();
    await tap($("got"));
    await tick();
    await tap($("q"));
    done();
    await settle();
    expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([true, true, false]);
  });

  test("popover: Esc, a click outside and hidePopover() play its exit too: shown again at once, hidden once it ends; another popover opening hides it at once (#98)", async () => {
    const help = signal(false);
    const other = signal(false);
    let done = () => {};
    const leaving: string[] = [];
    const leave = (el: Element) => (leaving.push(el.id), new Promise<void>((r) => (done = r)));
    await page(() => (
      <main>
        <button id="q" opens={help}>?</button>
        <div id="p" popover={help} leave={leave}>
          <button id="in">in</button>
        </div>
        <button id="o" opens={other}>other</button>
        <div id="op" popover={other}>other</div>
        <p id="out">out</p>
      </main>
    ));
    const exits = async (close: () => Promise<unknown>, focus: string) => {
      await tap($("q"));
      await tick();
      $("in").focus();
      await close();
      // its exit playing: shown again, data-closing on it, the signal off
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([false, true, true]);
      done();
      await settle();
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing"), active()]).toEqual([false, false, false, focus]);
    };
    await exits(() => key("Escape"), "q");
    await exits(() => tap($("out")), "body");
    await exits(async () => $("p").hidePopover(), "q");
    expect(leaving).toEqual(["p", "p", "p"]);
    // Esc, then opened again during its exit: it stays
    await tap($("q"));
    await tick();
    await key("Escape");
    await tap($("q"));
    done();
    await settle();
    expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([true, true, false]);
    // another popover opened (from code): this one hidden at once, the other left open
    $("op").showPopover();
    await settle();
    expect([help.value, shown("p"), other.value, shown("op")]).toEqual([false, false, true, true]);
  });

  test("dialog, popover, menu: with a spinner in it (or a paused bar, a countdown, one that follows the scroll) it closes, once its own exit ends (#600)", async () => {
    // what plays in it, as the browser lists it (the shim computes no style)
    const animation = (a: object, endTime: unknown = Infinity, finished = new Promise<void>(() => {})) => ({
      pending: false, playState: "running", ...a, finished, effect: { getComputedTiming: () => ({ endTime }) },
    });
    const inside = [
      animation({}), animation({ playState: "paused" }, 5000), animation({ currentTime: 900 }, 5000), animation({ pending: true }), animation({ pending: true }, { value: 100, unit: "percent" }),
      // scheduled for later; on a named timeline that is not in the page (Chrome: pending for good)
      animation({ currentTime: -5000 }, 5000), animation({ pending: true, currentTime: 0, timeline: null }, 1000),
    ];
    for (const kind of ["modal", "popover", "menu"]) {
      for (const by of ["signal", "Escape"]) {
        const open = signal(false);
        await page(() => (
          <main>
            <button id="b" opens={open}>Open</button>
            {kind === "modal" ? <dialog id="x" modal={open}>Saving</dialog> : kind === "popover" ? <div id="x" popover={open}>Loading</div> : <div id="x" menu={open}><button>Copy</button></div>}
          </main>
        ));
        const up = () => (kind === "modal" ? $("x").open : shown("x"));
        const close = () => (by === "signal" ? void (open.value = false) : key("Escape"));
        // a bar that counts 5 s down, started again as it is shown again for its exit
        const again = animation({ pending: true }, 5000);
        $("x").getAnimations = () => (by === "Escape" && kind !== "modal" ? [...inside, again] : inside);
        await tap($("b"));
        await tick();
        expect([kind, by, up()]).toEqual([kind, by, true]);
        await close();
        await settle();
        expect([kind, by, up(), $("x").hasAttribute("data-closing")]).toEqual([kind, by, false, false]);
        // with an exit of its own: that one waited for (one that takes the place of its entry, still
        // playing, is not pending in Chrome: at its 0, or next to it)
        for (const started of [{ pending: true }, { currentTime: 0 }, { currentTime: -1.8e-12 }]) {
          let end = () => {};
          const exit = animation(started, 200, new Promise<void>((r) => (end = r)));
          $("x").getAnimations = () => ($("x").hasAttribute("data-closing") ? [...inside, exit] : inside);
          await tap($("b"));
          await tick();
          await close();
          await settle();
          expect([kind, by, started, up(), $("x").hasAttribute("data-closing")]).toEqual([kind, by, started, true, true]);
          end();
          await settle();
          expect([kind, by, started, up(), $("x").hasAttribute("data-closing")]).toEqual([kind, by, started, false, false]);
        }
        stop!();
        host.remove();
      }
    }
  });

  test("dialog, popover, menu: what its exit left on it is taken back once closed, or opened again; what plays in it besides is left (#682)", async () => {
    for (const kind of ["modal", "popover", "menu"]) {
      const open = signal(false);
      const log: string[] = [];
      let ends: (() => void)[] = [];
      const plays: object[] = [];
      /** an animation, as the browser lists it */
      const animation = (name: string, more: object = {}) => {
        const a = { pending: true, playState: "running", timeline: {}, finished: new Promise<void>((r) => ends.push(r)), effect: { getComputedTiming: () => ({ endTime: 200 }) }, cancel: () => log.push(`${name} cancelled`), ...more };
        plays.push(a);
        return a;
      };
      /** a library's: it says itself how it is undone */
      const tween = (name: string) => ({ then: (done: () => void) => void ends.push(done), revert: () => log.push(`${name} reverted`), cancel: () => log.push(`${name} cancelled`) });
      let leave: () => unknown = () => (animation("inner"), animation("css", { transitionProperty: "opacity" }), animation("css", { animationName: "out" }), animation("exit"));
      const enter = () => (log.push("enter"), tween("entry"));
      await page(() => (
        <main>
          {kind === "modal" ? <dialog id="x" modal={open} enter={enter} leave={() => leave()}>x</dialog> : kind === "popover" ? <div id="x" popover={open} enter={enter} leave={() => leave()}>x</div> : <div id="x" menu={open} enter={enter} leave={() => leave()}><button>Copy</button></div>}
        </main>
      ));
      const up = () => (kind === "modal" ? $("x").open : shown("x"));
      const set = async (on: boolean) => ((open.value = on), await settle(), log.splice(0));
      // the app's own in it, held at its end
      animation("app's", { pending: false, currentTime: 900 });
      $("x").getAnimations = () => [...plays];
      const took = ["exit cancelled", "inner cancelled", "exit cancelled", "entry reverted"];
      expect([kind, await set(true)]).toEqual([kind, ["enter"]]);
      expect([kind, await set(false), up()]).toEqual([kind, [], true]);
      ends.splice(0).forEach((end) => end());
      await settle();
      expect([kind, log.splice(0), up()]).toEqual([kind, took, false]);
      // opened again while a library's exit plays: taken back first, and that one's end closes nothing after
      plays.length = 1;
      leave = () => tween("exit");
      expect(await set(true)).toEqual(["enter"]);
      ends = [];
      await set(false);
      expect([kind, await set(true), up(), $("x").hasAttribute("data-closing")]).toEqual([kind, ["exit reverted", "entry reverted", "enter"], true, false]);
      await set(false);
      expect(ends.length).toBe(2);
      ends[0]!();
      await settle();
      expect([kind, log.splice(0), up(), $("x").hasAttribute("data-closing")]).toEqual([kind, [], true, true]);
      ends[1]!();
      await settle();
      expect([kind, log.splice(0), up(), $("x").hasAttribute("data-closing")]).toEqual([kind, ["exit reverted", "entry reverted"], false, false]);
      stop!();
      host.remove();
    }
  });

  test("menu: a dialog written in it, beside its item: the menu stays open under it and closes with it; its keys and its buttons are the dialog's (#718)", async () => {
    const [help, about, more, deep, bar, n] = [signal(false), signal(false), signal(false), signal(false), signal(false), signal(0)];
    const keys: string[] = [];
    await page(() => (
      <main>
        <div role="menubar"><button id="bar" opens={bar}>File</button><button id="next">Next</button>
          <div menu={bar}><button id="rename" opens={deep}>Rename…</button><dialog id="r" modal={deep}><input id="name" onKeyDown={(e) => keys.push(e.key + e.defaultPrevented)} /></dialog></div>
        </div>
        <button id="help" opens={help}>Help</button>
        <div id="m" menu={help}>
          <button id="docs">Docs</button>
          <button id="item" opens={about}>About</button>
          <dialog id="d" modal={about}><h2>About</h2><button id="copy" onClick={() => n.value++}>Copy</button><button id="close" closes={about}>Close</button></dialog>
          <button id="last">Last</button>
          <button id="more" opens={more}>More</button>
          <div id="sub" menu={more}><button id="in" opens={deep}>Deep</button></div>
        </div>
        <button id="count" onClick={() => n.value++}>Count</button>
      </main>
    ));
    const now = () => [help.value, about.value, shown("m"), $("d").open, active()];
    const open = async () => (await tap($("help")), await settle(), await tap($("item")), await settle());
    await open();
    expect(now()).toEqual([true, true, true, true, "copy"]);
    // the dialog's: no items of the menu's, their clicks leave both, and the keys are not taken
    expect(["docs", "item", "copy", "close", "last"].map((id) => $(id).getAttribute("role"))).toEqual(["menuitem", "menuitem", null, null, "menuitem"]);
    await tap($("copy"));
    await settle();
    expect([n.value, ...now()]).toEqual([1, true, true, true, true, "copy"]);
    for (const k of ["ArrowDown", "Home", "l"]) expect([k, (await key(k)).defaultPrevented, active()]).toEqual([k, false, "copy"]);
    expect(await tab()).toBe($("close"));
    expect(now()).toEqual([true, true, true, true, "close"]);
    // closed, each way: the menu with it, the focus on the menu's button, the page answering
    for (const how of ["Esc", "its button", "a click outside", "its signal"]) {
      if (!help.value) await open();
      if (how === "Esc") await key("Escape");
      else if (how === "its button") await tap($("close"));
      else if (how === "a click outside") await tap(document.body);
      else about.value = false;
      await settle();
      expect([how, ...now()]).toEqual([how, false, false, false, false, "help"]);
      const before = n.value;
      await tap($("count"));
      expect([how, n.value]).toEqual([how, before + 1]);
    }
    // the menu again, its items as before; ↓ goes past the closed dialog's buttons
    await tap($("help"));
    await settle();
    await key("ArrowDown");
    await key("ArrowDown");
    expect(active()).toBe("last");
    await tap($("docs"));
    await settle();
    expect(now().slice(0, 4)).toEqual([false, false, false, false]);
    // in a menubar's menu: ← and → in the dialog's field are the field's
    await tap($("bar"));
    await settle();
    await tap($("rename"));
    await settle();
    expect([bar.value, deep.value, active()]).toEqual([true, true, "name"]);
    await key("ArrowRight");
    expect([keys.join(), bar.value, deep.value, active()]).toEqual(["ArrowRightfalse", true, true, "name"]);
    await key("Escape");
    await settle();
    expect([bar.value, deep.value, active()]).toEqual([false, false, "bar"]);
  });

  test("menu: a dialog in it behind a condition, made as its item opens it (`opens`, `onClick`), in a component, a submenu, a menubar: shown, the menu open under it, and both closed each way (#718)", async () => {
    const signals = { a: signal(false), b: signal(false), c: signal(false), e: signal(false) };
    const About = ({ id, open, set = false }: { id: string; open: Signal<boolean>; set?: boolean }) => (
      <>
        {set ? <button id={id} onClick={() => (open.value = true)}>About</button> : <button id={id} opens={open}>About</button>}
        {open.value && (
          <dialog id={`d-${id}`} modal={open}><button id={`in-${id}`}>Copy</button><button id={`x-${id}`} closes={open}>Close</button></dialog>
        )}
      </>
    );
    const [help, more, bar, kept] = [signal(false), signal(false), signal(false), signal(false)];
    await page(() => (
      <main>
        <div role="menubar"><button id="file" opens={bar}>File</button><button id="next">Next</button><div id="fm" menu={bar}><About id="c" open={signals.c} /></div></div>
        <button id="help" opens={help}>Help</button>
        <div id="m" menu={help}>
          <button id="docs">Docs</button>
          <About id="a" open={signals.a} />
          <About id="b" open={signals.b} set />
          <button id="more" opens={more}>More</button>
          <div id="sub" menu={more}><About id="e" open={signals.e} /></div>
        </div>
        <button id="alone" opens={kept}>Alone</button>
        <div id="k" menu={kept}><button id="plain">Plain</button><dialog modal={signal(false)}>never opened</dialog></div>
      </main>
    ));
    for (const [id, button, menu, s] of [["a", "help", "m", help], ["b", "help", "m", help], ["e", "help", "sub", help], ["c", "file", "fm", bar]] as const)
      for (const how of ["Esc", "its button", "a click outside", "its signal"]) {
        await tap($(button));
        await settle();
        if (id === "e") await tap($("more")), await settle();
        await tap($(id));
        await settle();
        const now = () => [id, how, s.value, shown(menu), signals[id].value, !!$(`d-${id}`)?.open, active()];
        expect(now()).toEqual([id, how, true, true, true, true, `in-${id}`]);
        if (how === "Esc") await key("Escape");
        else if (how === "its button") await tap($(`x-${id}`));
        else if (how === "a click outside") await tap(document.body);
        else signals[id].value = false;
        await settle();
        expect(now()).toEqual([id, how, false, false, false, false, button]);
        expect(shown("sub")).toBe(false);
      }
    // a dialog that is in the menu, not opened: another item chosen closes the menu as ever
    await tap($("alone"));
    await settle();
    await tap($("plain"));
    await settle();
    expect([kept.value, shown("k"), active()]).toEqual([false, false, "alone"]);
  });

  test("dialog: a function that asks twice in a row with one dialog: the second question stays, however long it waits before it (#774)", async () => {
    const asking = signal(false);
    const question = signal("");
    let answer = (_: boolean) => {};
    const ask = (text: string) => ((question.value = text), (asking.value = true), new Promise<boolean>((done) => (answer = done)));
    const reply = (yes: boolean) => ((asking.value = false), answer(yes));
    let remove = async () => {};
    await page(() => (
      <main>
        <button id="b" onClick={() => remove()}>Delete…</button>
        <dialog id="d" modal={asking}>
          <h2>{question.value}</h2>
          <button id="yes" onClick={() => reply(true)}>Yes</button>
        </dialog>
      </main>
    ));
    for (const waits of [0, 1, 2, 3, 4, 8, 20]) {
      let said = "";
      remove = async () => {
        if (!(await ask("Delete it?"))) return;
        for (let i = 0; i < waits; i++) await null;
        if (await ask("Its files too?")) said = "deleted";
      };
      const now = () => [waits, $("d").matches(":modal"), asking.value, question.value, active(), said];
      const after = async () => (await settle(), await Bun.sleep(2), await settle());
      await tap($("b"));
      await after();
      expect(now()).toEqual([waits, true, true, "Delete it?", "yes", ""]);
      await tap($("yes"));
      await after();
      expect(now()).toEqual([waits, true, true, "Its files too?", "yes", ""]);
      await tap($("yes"));
      await after();
      expect(now()).toEqual([waits, false, false, "Its files too?", "b", "deleted"]);
    }
  });

  test("dialog: one written in another opens over it, whichever signal is on first; with the other closed, not yet (#770)", async () => {
    for (const how of ["both as the page is made", "the inner one first", "the outer one first", "the inner one alone"]) {
      const [edit, sure, last] = [signal(false), signal(false), signal(false)];
      if (how === "both as the page is made") edit.value = sure.value = last.value = true;
      await page(() => (
        <main>
          <button id="b" opens={edit}>Edit</button>
          <dialog id="edit" modal={edit}>
            <input id="name" />
            <section>
              <dialog id="sure" modal={sure}><button id="no" closes={sure}>No</button><dialog id="last" modal={last}><button id="yes">Yes</button></dialog></dialog>
            </section>
          </dialog>
        </main>
      ));
      const now = () => [how, ...["edit", "sure", "last"].map((id) => $(id).matches(":modal")), active()];
      if (how === "the inner one first") (last.value = true), (sure.value = true), (edit.value = true);
      if (how === "the outer one first") (edit.value = true), (sure.value = true), (last.value = true);
      if (how === "the inner one alone") {
        sure.value = true;
        await settle();
        // nothing yet, and the page answers; its signal stays on
        expect([...now(), sure.value]).toEqual([how, false, false, false, "body", true]);
        await tap($("b"));
        await settle();
        expect(now()).toEqual([how, true, true, false, "no"]);
        last.value = true;
      }
      await settle();
      expect(now()).toEqual([how, true, true, true, "yes"]);
      last.value = false;
      await settle();
      expect(now()).toEqual([how, true, true, false, "no"]);
      sure.value = false;
      await settle();
      expect(now().slice(0, 4)).toEqual([how, true, false, false]);
      stop!(), host.remove();
      await settle();
    }
  });

  test("dialog: in a menu (or a submenu, a popover) that has closed, or is closing, it is seen, the menu not; closed, all is as it was (#723)", async () => {
    const [help, about, more, info, sure, by] = [signal(false), signal<string | null>(null), signal(false), signal(false), signal(false), signal(false)];
    await page(() => (
      <main>
        <button id="help" opens={help}>Help</button>
        <div id="m" menu={help}>
          <button id="docs">Docs</button>
          <dialog id="d" modal={about} closedby="none"><p>{about.value}</p><button id="close" closes={about}>Close</button><dialog id="in" modal={sure}><button id="yes">Yes</button></dialog></dialog>
          <dialog id="by" modal={by}><button id="bye">Bye</button></dialog>
          <button id="more" opens={more}>More</button>
          <div id="sub" menu={more}><button id="deep">Deep</button><dialog id="s" modal={info}><button id="ok" closes={info}>OK</button></dialog></div>
        </div>
      </main>
    ));
    const look = (id: string) => [shown(id), $(id).style.display ?? "", $(id).style.visibility ?? "", $(id).hasAttribute("data-closing")];
    const none = [false, "", "", false], held = [false, "block", "hidden", false];
    // the menu closed since
    await tap($("help"));
    await tap($("docs"));
    await settle();
    expect([help.value, look("m"), active()]).toEqual([false, none, "help"]);
    about.value = "1.2.3";
    await settle();
    expect([$("d").open, $("d").style.visibility, look("m"), help.value, active()]).toEqual([true, "visible", held, false, "close"]);
    await tap($("close"));
    await settle();
    expect([$("d").open, look("m"), help.value, active()]).toEqual([false, none, false, "help"]);
    // its button opens it as before
    await tap($("help"));
    await settle();
    expect([look("m"), active()]).toEqual([[true, "", "", false], "docs"]);
    // in the middle of its exit: that ends there, and does not take the dialog with it
    let end!: () => void;
    const finished = new Promise<void>((r) => (end = r));
    $("m").getAnimations = () => ($("m").hasAttribute("data-closing") ? [{ pending: true, timeline: {}, playState: "running", finished, finish() {}, effect: { getComputedTiming: () => ({ endTime: 1 }) } }] : []);
    await tap($("docs"));
    await settle();
    expect([help.value, look("m")]).toEqual([false, [true, "", "", true]]);
    about.value = "1.2.4";
    await settle();
    end();
    await settle();
    expect([$("d").open, look("m"), active()]).toEqual([true, held, "close"]);
    // the menu opened by code meanwhile: seen once the dialog closes
    help.value = true;
    await settle();
    expect([$("d").open, shown("m")]).toEqual([true, true]);
    about.value = null;
    await settle();
    expect([$("d").open, look("m"), help.value]).toEqual([false, [true, "", "", false], true]);
    delete $("m").getAnimations;
    help.value = false;
    await settle();
    expect(look("m")).toEqual(none);
    // another dialog in it, or beside it, meanwhile: the menu goes with the last one
    for (const [second, id] of [[sure, "in"], [by, "by"]] as const)
      for (const first of [false, true]) {
        about.value = "1.2.5";
        await settle();
        second.value = true;
        await settle();
        expect([id, $("d").open, $(id).open, $(id).style.visibility, look("m")]).toEqual([id, true, true, "visible", held]);
        if (first) about.value = null;
        else second.value = false;
        await settle();
        // (the one inside goes with the outer one, #703)
        const left = first ? id === "by" : true;
        expect([id, first, $("d").open, $(id).open, look("m")]).toEqual([id, first, !first, first && left, left ? held : none]);
        about.value = null;
        second.value = false;
        await settle();
        expect([id, look("m")]).toEqual([id, none]);
      }
    // in a submenu: both
    info.value = true;
    await settle();
    expect([$("s").open, look("m"), look("sub"), active()]).toEqual([true, held, held, "ok"]);
    await key("Escape");
    await settle();
    expect([$("s").open, look("m"), look("sub"), help.value, more.value]).toEqual([false, none, none, false, false]);
  });

  test("dialog: in a menu that has closed, taken out of the page while it is open: the menu is seen as it opens again (#723)", async () => {
    const [help, about, there] = [signal(false), signal(false), signal(true)];
    await page(() => (
      <main>
        <button id="help" opens={help}>Help</button>
        <div id="m" menu={help}>
          <button id="docs">Docs</button>
          {there.value && <dialog id="d" modal={about}><button id="close" closes={about}>Close</button></dialog>}
        </div>
      </main>
    ));
    about.value = true;
    await settle();
    expect([$("d").open, $("m").style.visibility]).toEqual([true, "hidden"]);
    there.value = false;
    await settle();
    await tap($("help"));
    await settle();
    expect([$("d"), shown("m"), $("m").style.visibility ?? "", $("m").style.display ?? "", active()]).toEqual([null, true, "", "", "docs"]);
  });

  test("dialogs of one signal: another opened while one's exit plays: that exit is played once, to its end (#600)", async () => {
    const which = signal<string | null>(null);
    const ends: (() => void)[] = [];
    await page(() => (
      <main>
        <dialog id="a" modal={which} value="a" leave={() => new Promise<void>((r) => ends.push(r))}>a</dialog>
        <dialog id="b" modal={which} value="b">b</dialog>
      </main>
    ));
    which.value = "a";
    await tick();
    which.value = null;
    await tick();
    which.value = "b";
    await settle();
    expect([$("a").open, $("b").open, ends.length]).toEqual([true, true, 1]);
    ends[0]!();
    await settle();
    expect([$("a").open, $("b").open, which.value]).toEqual([false, true, "b"]);
  });

  test("listbox: Tab closes a select and goes on from its button, Shift+Tab before it; in a panel of its own, it goes on there (#668)", async () => {
    const [size, open, filters] = [signal("s"), signal(false), signal(false)];
    await page(() => (
      <form>
        <input id="name" />
        <button id="b" opens={open}>{size.value}</button>
        <ul id="l" popover={open} listbox={size}>{["s", "m"].map((x) => <li option={size} value={x}>{x}</li>)}</ul>
        <input id="street" />
        <button id="f" opens={filters}>Filters</button>
        <div id="panel" popover={filters}><ul id="in" listbox={size}><li option={size} value="m">m</li></ul><button id="apply">Apply</button></div>
        <input id="city" />
      </form>
    ));
    for (const [back, to] of [[false, "street"], [true, "name"]] as const) {
      size.value = "s";
      await tap($("b"));
      await settle();
      expect([shown("l"), active()]).toEqual([true, "l"]);
      await key("ArrowDown");
      expect(await tab(back)).toBe($(to));
      await settle();
      expect([open.value, shown("l"), size.value, active()]).toEqual([false, false, "m", to]);
    }
    await tap($("f"));
    await settle();
    $("in").focus();
    expect(await tab()).toBe($("apply"));
    expect([filters.value, shown("panel")]).toEqual([true, true]);
  });

  test("listbox: options that come once a select is open: the chosen one is put in view; a list on the page is left where it is (#655)", async () => {
    const [size, open, all] = [signal(3), signal(false), signal<number[]>([])];
    await page(() => (
      <main>
        <button id="b" opens={open}>Size</button>
        <ul id="l" popover={open} listbox={size}>{all.value.map((n) => <li id={"o" + n} option={size} value={n}>{n}</li>)}</ul>
      </main>
    ));
    await tap($("b"));
    await settle();
    window.scrolledTo = null;
    all.value = [1, 2, 3, 4];
    await settle();
    expect(window.scrolledTo).toBe($("o3"));
    // closed, others come: nothing is scrolled
    open.value = false;
    await settle();
    window.scrolledTo = null;
    all.value = [];
    all.value = [3, 4, 5];
    await settle();
    expect(window.scrolledTo).toBe(null);
  });

  test("data-activation on an element around the list: the arrows select as they move, and a warning in development says where it goes", async () => {
    const view = signal("a");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    await page(() => (
      <main data-activation="manual">
        <div>
          <button id="a" tab={view} value="a">A</button>
          <button id="b" tab={view} value="b">B</button>
        </div>
      </main>
    ));
    $("a").focus();
    await key("ArrowRight");
    expect(view.value).toBe("b");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("data-activation goes on the list that holds the tabs"), expect.anything());
    // once a list, not once a key
    await key("ArrowLeft");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test("tabs: an address that names what is in a panel (#api-keys) selects its tab, in tabs in tabs too: a link, the page opened at it, once as the panels are made again (#707)", async () => {
    const [tab, inner, again] = [signal("general"), signal("x"), signal(0)];
    const app = () => (
      <main>
        <div>
          {[again.value].map(() => (
            <section>
              <button tab={tab} value="general">General</button>
              <button tab={tab} value="security">Security</button>
              <div tabpanel={tab} value="general"><h2 id="name">Name</h2></div>
              <div tabpanel={tab} value="security">
                <h2 id="ação">API keys</h2>
                <button tab={inner} value="x">X</button>
                <button tab={inner} value="y">Y</button>
                <p tabpanel={inner} value="x">x</p>
                <p tabpanel={inner} value="y"><b id="deep">Deep</b></p>
              </div>
            </section>
          ))}
        </div>
      </main>
    );
    const now = () => [tab.value, inner.value, (window.scrolledTo as any)?.id ?? ""];
    // (the browser: a link's address, then its popstate)
    const link = async (hash: string) => {
      history.pushState(null, "", hash);
      fire(window, "popstate");
      await tick();
    };
    const from = window.location.href;
    try {
      // opened at it
      history.pushState(null, "", "/settings#a%C3%A7%C3%A3o");
      window.scrolledTo = null;
      await page(app);
      expect(now()).toEqual(["security", "x", "ação"]);
      // another tab chosen, the list made again: the reader stays there
      tab.value = "general";
      again.value++;
      await settle();
      expect(now()).toEqual(["general", "x", "ação"]);
      // the same link again, one into the tabs in it
      window.scrolledTo = null;
      await link("#a%C3%A7%C3%A3o");
      expect(now()).toEqual(["security", "x", "ação"]);
      tab.value = "general";
      window.scrolledTo = null;
      await link("#deep");
      expect([tab.value, inner.value, window.scrolledTo]).toEqual(["security", "y", $("deep")]);
      // what is shown already, what is not there, or no name an id can have: nothing to do
      window.scrolledTo = null;
      for (const hash of ["#deep", "#nowhere", "#100%", "?a=1"]) await link(hash);
      expect(now()).toEqual(["security", "y", ""]);
      // away, and back to the address by a link
      history.pushState(null, "", "/settings#deep");
      tab.value = "general";
      history.pushState(null, "", "/other");
      stop!();
      host.remove();
      history.pushState(null, "", "/settings#deep");
      await page(app);
      expect([tab.value, inner.value, window.scrolledTo]).toEqual(["security", "y", $("deep")]);
    } finally {
      history.pushState(null, "", from);
    }
  });

  test("tabs: a form stopped by a field in a panel not shown: the panel is selected, the focus on the field; a checkValidity() changes no tab (#650)", async () => {
    const tab = signal("profile"), inner = signal("home");
    await page(() => (
      <main>
        <form>
          <input id="top" />
          <button tab={tab} value="profile">Profile</button><button tab={tab} value="address">Address</button><button tab={tab} value="card">Card</button>
          <div id="p1" tabpanel={tab} value="profile"><input id="name" /></div>
          <div id="p2" tabpanel={tab} value="address">
            <button tab={inner} value="home">Home</button><button tab={inner} value="work">Work</button>
            <div tabpanel={inner} value="home"><input id="street" /></div>
            <div id="work" tabpanel={inner} value="work"><input id="city" /></div>
          </div>
          <div id="p3" tabpanel={tab} value="card"><input id="number" /></div>
          <button id="save">Save</button>
        </form>
      </main>
    ));
    const frames: (() => void)[] = [];
    const was = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((f: () => void) => frames.push(f)) as any;
    // what the browser does with a form's fields to correct: `invalid` to each, then the focus to the first that takes it
    const check = async (ids: string[], report = true) => {
      const left = ids.filter((id) => !fire($(id), "invalid", { bubbles: false, cancelable: true }).defaultPrevented);
      if (report) left.some((id) => ($(id).focus(), active() === id));
      for (const f of frames.splice(0)) f();
      await settle();
      return [active(), tab.value, inner.value, ...["p1", "p2", "work", "p3"].filter((id) => !$(id).hidden)];
    };
    try {
      $("save").focus();
      expect(await check(["city", "number"], false)).toEqual(["save", "profile", "home", "p1"]);
      // a field before them, on the page or in the panel shown, has it
      expect(await check(["top", "city", "number"])).toEqual(["top", "profile", "home", "p1"]);
      expect(await check(["name", "city", "number"])).toEqual(["name", "profile", "home", "p1"]);
      // in tabs in a panel: both are selected
      expect(await check(["city", "number"])).toEqual(["city", "address", "work", "p2", "work"]);
      expect(await check(["number"])).toEqual(["number", "card", "work", "work", "p3"]);
      // the app says what is wrong itself
      $("city").addEventListener("invalid", (e: Event) => e.preventDefault());
      $("save").focus();
      expect(await check(["city"])).toEqual(["save", "card", "work", "work", "p3"]);
      // and a tab chosen after goes as before
      tab.value = "profile";
      $("name").focus();
      await settle();
      expect([tab.value, $("p1").hidden, $("p2").hidden, $("p3").hidden]).toEqual(["profile", false, true, true]);
    } finally {
      globalThis.requestAnimationFrame = was;
    }
  });

  test("data-activation on the list itself with another value (an expression): the arrows select, and no warning", async () => {
    const view = signal("a");
    const mode = signal("auto");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    await page(() => (
      <main>
        <div data-activation={mode.value as any}>
          <button id="a" tab={view} value="a">A</button>
          <button id="b" tab={view} value="b">B</button>
        </div>
      </main>
    ));
    $("a").focus();
    await key("ArrowRight");
    expect([view.value, warn.mock.calls.length]).toEqual(["b", 0]);
    mode.value = "manual";
    await tick();
    await key("ArrowLeft");
    expect([active(), view.value]).toEqual(["a", "b"]);
    warn.mockRestore();
  });

  test("tabs: a change looks at the signal's tabs once, not once per tab (#126)", async () => {
    const s = signal(0);
    const all = Array.from({ length: 50 }, (_, i) => i);
    await page(() => (
      <main>
        <div>
          <For each={all}>{(i) => <button id={`t${i}`} tab={s} value={i}>{i}</button>}</For>
        </div>
      </main>
    ));
    const queued = spyOn(globalThis, "queueMicrotask");
    s.value = 7;
    await settle();
    expect(queued.mock.calls.length).toBeLessThan(5);
    queued.mockRestore();
    expect([$("t7").tabIndex, $("t0").tabIndex]).toEqual([0, -1]);
  });

  test("an item on its way out (`leave`) is no item for the keys: tabs, a combobox, a listbox, a menu, a toolbar, a menubar; one that leaves with the focus is where they go on from (#736)", async () => {
    const names = signal(["a", "b", "c"]);
    const ends: (() => void)[] = [];
    const leave = () => new Promise<void>((r) => ends.push(r));
    const at = signal<string>("a");
    const typed = signal<string | null>(null);
    const open = signal(false);
    const said: string[] = [];
    const Row = ({ children }: { children: (n: string) => unknown }) => <For each={names}>{(n: string) => children(n)}</For>;
    const cases: Record<string, [code: () => unknown, key: string, first: string]> = {
      tabs: [() => <main><div>{<Row>{(n) => <button id={n} tab={at} value={n} leave={leave}>{n}</button>}</Row>}</div><Row>{(n) => <p tabpanel={at} value={n}>{n}</p>}</Row></main>, "ArrowRight", "a"],
      toolbar: [() => <div role="toolbar"><Row>{(n) => <button id={n} leave={leave}>{n}</button>}</Row></div>, "ArrowRight", "a"],
      menubar: [() => <div role="menubar"><Row>{(n) => <button id={n} leave={leave}>{n}</button>}</Row></div>, "ArrowRight", "a"],
      menu: [() => <main><button id="more" opens={open}>More</button><div id="m" menu={open}><Row>{(n) => <button id={n} leave={leave}>{n}</button>}</Row></div></main>, "ArrowDown", "a"],
      listbox: [() => <ul id="list" listbox={at}><Row>{(n) => <li id={n} option={at} value={n} leave={leave}>{n}</li>}</Row></ul>, "ArrowDown", "list"],
      combobox: [() => <main><input id="field" combobox={typed} /><ul><Row>{(n) => <li id={n} option={typed} value={n} leave={leave} onClick={() => said.push(n)}>{n}</li>}</Row></ul></main>, "ArrowDown", "field"],
    };
    for (const [name, [code, k, first]] of Object.entries(cases)) {
      (names.value = ["a", "b", "c"]), (at.value = "a"), (typed.value = null);
      await page(code);
      if (name === "menu") (open.value = true), await settle();
      $(first).focus();
      if (name === "combobox") await key(k);
      names.value = ["a", "c"];
      await tick();
      expect([name, $("b").hasAttribute("data-leaving")]).toEqual([name, true]);
      await key(k);
      const now = () => (name === "listbox" ? at.value : name === "combobox" ? typed.value : active());
      expect([name, now()]).toEqual([name, "c"]);
      if (name === "tabs") expect(at.value).toBe("c");
      if (name === "combobox") await key("Enter"), expect(said).toEqual(["c"]);
      // the one with the focus leaves: the key goes on from its place
      if (first === "a") {
        ends.splice(0).forEach((end) => end());
        await settle();
        names.value = ["a", "d", "b", "e"];
        await tick();
        $("b").focus();
        names.value = ["a", "d", "e"];
        await tick();
        expect([name, active()]).toEqual([name, "b"]);
        await key(k);
        expect([name, active()]).toEqual([name, "e"]);
      }
      open.value = false;
      ends.splice(0).forEach((end) => end());
      await settle();
      stop!(), host.remove();
      ends.splice(0).forEach((end) => end());
      await settle();
    }
  });

  test("an item that is not drawn (`hidden`, or by the CSS) is no item for the keys, nor the Tab stop: a menu, a toolbar, a menubar, tabs, a listbox (#609)", async () => {
    const no = signal(true);
    const open = signal(false);
    const view = signal("a");
    const size = signal("a");
    const small = { display: "none" } as const;
    await page(() => (
      <main>
        <button id="more" opens={open}>More</button>
        <div id="m" menu={open}>
          <button id="edit" hidden={no.value}>Edit</button>
          <button id="copy">Copy</button>
          <button id="cut" style={small}>Cut</button>
          <button id="del">Delete</button>
        </div>
        <div role="toolbar">
          <button id="bold" hidden={no.value}>B</button>
          <button id="italic">I</button>
          <button id="under" style={small}>U</button>
          <button id="strike">S</button>
        </div>
        <div role="menubar">
          <button id="file" hidden={no.value}>File</button>
          <button id="view">View</button>
          <button id="help">Help</button>
        </div>
        <div>
          <button id="ta" tab={view} value="a">A</button>
          <button id="tb" tab={view} value="b" hidden={no.value}>B</button>
          <button id="tc" tab={view} value="c">C</button>
        </div>
        <ul id="sizes" listbox={size}>
          <li option={size} value="a">a</li>
          <li option={size} value="b" hidden={no.value}>b</li>
          <li option={size} value="c">c</li>
        </ul>
      </main>
    ));
    $("more").focus();
    await key("Enter");
    await settle();
    expect(active()).toBe("copy");
    await key("ArrowDown");
    expect(active()).toBe("del");
    await key("Escape");
    await settle();
    // Tab: the first one drawn; and what the arrows go to
    expect(await tab()).toBe($("italic"));
    await key("ArrowRight");
    expect(active()).toBe("strike");
    expect(await tab()).toBe($("view"));
    await key("ArrowLeft");
    expect(active()).toBe("help");
    expect(await tab()).toBe($("ta"));
    await key("ArrowRight");
    expect([active(), view.value]).toEqual(["tc", "c"]);
    expect(await tab()).toBe($("sizes"));
    await key("ArrowDown");
    expect(size.value).toBe("c");
    // shown again: an item like the others
    no.value = false;
    await tick();
    await key("ArrowUp");
    expect(size.value).toBe("b");
    expect(["bold", "italic", "strike"].map((id) => $(id).tabIndex)).toEqual([-1, -1, 0]);
    $("strike").focus();
    await key("Home");
    expect(active()).toBe("bold");
    // the one in the Tab order hidden: another one is
    no.value = true;
    await tick();
    expect(["bold", "italic", "strike"].map((id) => $(id).tabIndex)).toEqual([-1, 0, -1]);
  });

  test("options that are rows of a grid (`display: contents`), or in a list the app shows once one is active: the keys go to them, but not to one hidden by itself (#609)", async () => {
    const [at, size, no, all] = [signal<string | null>(null), signal<string | null>(null), signal(true), signal(false)];
    const Rows = ({ of, id, row }: { of: any; id: string; row?: boolean }) => (
      <>
        <div id={id + "a"} option={of} value="a" hidden={no.value}>a</div>
        {["b", "c"].map((v) => <div id={id + v} option={of} value={v} style={{ display: all.value ? "none" : row ? "contents" : "block" }}><span>{v}</span></div>)}
        <div id={id + "d"} option={of} value="d" style={{ visibility: "hidden" }}>d</div>
      </>
    );
    const go = async (field: string, of: any) => {
      of.value = null;
      await tick();
      $(field).focus();
      const said = [];
      for (const k of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"]) await key(k), said.push(of.value);
      return said;
    };
    const lists: Record<string, () => unknown> = {
      "a combobox's grid": () => <main><input id="f" combobox={at} /><div style={{ display: "grid" }}><Rows of={at} id="o" row /></div></main>,
      "its list hidden until one is active": () => <main><input id="f" combobox={at} /><div hidden={at.value === null}><Rows of={at} id="o" /></div></main>,
      "in something hidden until then": () => <main><input id="f" combobox={at} /><div hidden={at.value === null}><h2>Cities</h2><div><Rows of={at} id="o" /></div></div></main>,
      "in a list of the app's": () => <main><input id="f" combobox={at} /><div role="listbox"><div hidden={at.value === null}><Rows of={at} id="o" /></div></div></main>,
    };
    for (const [name, code] of Object.entries(lists)) {
      await page(code);
      expect([name, ...(await go("f", at))]).toEqual([name, "b", "c", "b", "c"]);
      // filtered to none: nothing to go to, nor to choose
      at.value = null;
      all.value = true;
      expect([name, ...(await go("f", at))]).toEqual([name, null, null, null, null]);
      all.value = false;
      stop!(), host.remove();
    }
    await page(() => <div id="f" listbox={size} style={{ display: "grid" }}><Rows of={size} id="o" row /></div>);
    expect(await go("f", size)).toEqual(["b", "c", "c", "b"]);
  });

  test("tabs with the first one hidden, none selected, or the selected one hidden: the Tab stop is one on the screen (#609)", async () => {
    const [view, no, shut] = [signal("none"), signal(true), signal(false)];
    await page(() => (
      <main>
        <button id="before">before</button>
        <div hidden={shut.value}>
          <button id="a" tab={view} value="a" hidden={no.value}>A</button>
          <button id="b" tab={view} value="b">B</button>
          <button id="c" tab={view} value="c" style={{ display: "none" }}>C</button>
        </div>
      </main>
    ));
    const stops = async () => (await tick(), ["a", "b", "c"].filter((id) => $(id).tabIndex === 0).join());
    const to = (v: string) => ((view.value = v), stops());
    expect([await stops(), await to("other"), await to("a"), await to("b"), await to("c"), await to("a")]).toEqual(["b", "b", "b", "b", "b", "b"]);
    $("before").focus();
    expect(await tab()).toBe($("b"));
    // shown again: the selected one; hidden again, with all of them out of sight, and shown
    no.value = false;
    expect(await stops()).toBe("a");
    shut.value = no.value = true;
    expect([await stops(), await to("none")]).toEqual(["b", "b"]);
    shut.value = false;
    expect(await stops()).toBe("b");
  });

  test("a toolbar in a panel that is not shown yet, or with less room: once it is drawn, the Tab stop is one that is (#609)", async () => {
    const view = signal("a");
    await page(() => (
      <main>
        <div>
          <button id="ta" tab={view} value="a">A</button>
          <button id="tb" tab={view} value="b">B</button>
        </div>
        <p tabpanel={view} value="a">a</p>
        <div tabpanel={view} value="b">
          <div id="bar" role="toolbar">
            <button id="edit" hidden>Edit</button>
            <button id="copy">Copy</button>
            <button id="cut">Cut</button>
          </div>
        </div>
      </main>
    ));
    view.value = "b";
    await tick();
    resized($("bar"));
    expect(["edit", "copy", "cut"].map((id) => $(id).tabIndex)).toEqual([-1, 0, -1]);
    $("copy").style.display = "none";
    resized($("bar"));
    expect(["edit", "copy", "cut"].map((id) => $(id).tabIndex)).toEqual([-1, -1, 0]);
  });

  test("a list of menus: what each does once it is in the page runs in one microtask for all, not one each", async () => {
    const open = signal<number | null>(null);
    const all = Array.from({ length: 50 }, (_, i) => i);
    const queued = spyOn(globalThis, "queueMicrotask");
    await page(() => (
      <main>
        <For each={all}>
          {(i) => (
            <div>
              <button id={`b${i}`} opens={open} value={i}>…</button>
              <div menu={open} value={i}>
                <button>Edit</button>
              </div>
            </div>
          )}
        </For>
      </main>
    ));
    const n = queued.mock.calls.length;
    queued.mockRestore();
    expect(n).toBeLessThan(10);
    expect([$("b0").getAttribute("aria-haspopup"), $("b49").getAttribute("aria-haspopup")]).toEqual(["menu", "menu"]);
  });

  test("tabs with data-activation=\"manual\": the arrows move the focus only; Enter or Space selects", async () => {
    const view = signal("a");
    await page(() => (
      <main>
        <div data-activation="manual">
          <button id="a" tab={view} value="a">A</button>
          <button id="b" tab={view} value="b">B</button>
        </div>
        <section tabpanel={view} value="a">a</section>
        <section tabpanel={view} value="b">b</section>
      </main>
    ));
    $("a").focus();
    await key("ArrowRight");
    expect([active(), view.value]).toEqual(["b", "a"]);
    await key("Enter");
    expect(view.value).toBe("b");
    await key("ArrowLeft");
    await key(" ");
    expect([active(), view.value]).toEqual(["a", "a"]);
  });

  test("a listbox with aria-orientation=\"horizontal\": ← → move the choice, ↑ ↓ do not", async () => {
    const size = signal("m");
    await page(() => (
      <ul id="l" listbox={size} aria-orientation="horizontal" aria-label="Size">
        <li option={size} value="s">S</li>
        <li option={size} value="m">M</li>
        <li option={size} value="l">L</li>
      </ul>
    ));
    $("l").focus();
    await key("ArrowRight");
    expect(size.value).toBe("l");
    await key("ArrowDown");
    expect(size.value).toBe("l");
    await key("ArrowLeft");
    await key("ArrowLeft");
    expect(size.value).toBe("s");
  });

  test("a popover with data-popover=\"manual\": a click outside and Esc leave it open; its buttons and its signal close it", async () => {
    const pinned = signal(false);
    await page(() => (
      <main>
        <button id="o" opens={pinned}>Pin</button>
        <div id="p" popover={pinned} data-popover="manual">
          <button id="x" closes={pinned}>Unpin</button>
        </div>
        <p id="out">out</p>
      </main>
    ));
    expect($("p").getAttribute("popover")).toBe("manual");
    await tap($("o"));
    await tap($("out"));
    await key("Escape");
    expect([pinned.value, shown("p")]).toEqual([true, true]);
    await tap($("x"));
    await settle();
    expect([pinned.value, shown("p")]).toEqual([false, false]);
  });

  test("tooltip: data-delay is its wait on hover in ms; one that is no number warns, naming what it got, and waits 600", async () => {
    const quick = signal(false);
    const odd = signal(false);
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    await page(() => (
      <main>
        <button id="q" shows={quick}>Quick</button>
        <span id="tq" tooltip={quick} data-delay="0">now</span>
        <button id="w" shows={odd}>Odd</button>
        <span id="tw" tooltip={odd} data-delay={"soon" as any}>later</span>
      </main>
    ));
    fire($("q"), "pointerenter", { pointerType: "mouse", bubbles: false });
    await tick();
    expect([quick.value, shown("tq")]).toEqual([true, true]);
    fire($("q"), "pointerleave", { bubbles: false });
    // past the 300 ms after a tip closed (100 ms after the pointer left) where the next one shows at once
    await new Promise((r) => setTimeout(r, 700));
    fire($("w"), "pointerenter", { pointerType: "mouse", bubbles: false });
    await tick();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tooltip\'s data-delay is its wait on hover in ms (a number, 0 or more, under 2³¹: about 24 days), and got "soon"'));
    expect(odd.value).toBe(false);
    // Infinity (from an expression) is no number of ms either: a timer past 2³¹ ms would show it at once
    fire($("w"), "pointerleave", { bubbles: false });
    $("tw").setAttribute("data-delay", "Infinity");
    fire($("w"), "pointerenter", { pointerType: "mouse", bubbles: false });
    await tick();
    expect(odd.value).toBe(false);
    $("tw").setAttribute("data-delay", "soon");
    // once a tip, not once a hover
    fire($("w"), "pointerleave", { bubbles: false });
    fire($("w"), "pointerenter", { pointerType: "mouse", bubbles: false });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test("a menu with data-popover=\"manual\": a click outside and Esc leave it open; an item chosen and Tab still close it", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open} data-popover="manual">
          <button id="copy">Copy</button>
        </div>
        <p id="out">out</p>
      </main>
    ));
    expect($("menu").getAttribute("popover")).toBe("manual");
    await tap($("m"));
    await tap($("out"));
    await key("Escape");
    expect([open.value, shown("menu")]).toEqual([true, true]);
    await tap($("copy"));
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
    // the focus on its first item once it is open (its toggle event, a task later)
    await tap($("m"));
    await settle();
    expect(document.activeElement).toBe($("copy"));
    await key("Tab");
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
  });

  /** A menu with a submenu: Copy, Share (its submenu: Email, Link), Delete. */
  const withSub = async () => {
    const open = signal(false);
    const share = signal(false);
    const chosen: string[] = [];
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy" onClick={() => chosen.push("copy")}>Copy</button>
          <button id="share" opens={share}>Share</button>
          <div id="sub" menu={share}>
            <button id="email" onClick={() => chosen.push("email")}>Email</button>
            <button id="link">Link</button>
          </div>
          <button id="delete">Delete</button>
        </div>
        <p id="out">out</p>
      </main>
    ));
    return { open, share, chosen };
  };

  test("submenu: its item a menuitem with aria-haspopup; → opens it (its first item focused), ← closes it (the focus back), Esc closes it alone", async () => {
    const { open, share } = await withSub();
    await tap($("m"));
    await tick();
    expect([$("share").getAttribute("role"), $("share").getAttribute("aria-haspopup"), $("sub").getAttribute("role")]).toEqual(["menuitem", "menu", "menu"]);
    // the parent's keys pass over the submenu's items
    await key("ArrowDown");
    expect(active()).toBe("share");
    await key("ArrowDown");
    expect(active()).toBe("delete");
    await key("ArrowUp");
    await key("ArrowRight");
    await settle();
    expect([share.value, shown("sub"), active()]).toEqual([true, true, "email"]);
    // its own keys: the parent's stay where they were
    await key("ArrowDown");
    expect(active()).toBe("link");
    await key("ArrowLeft");
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub"), active()]).toEqual([true, false, true, false, "share"]);
    // → again, then Esc: the submenu closes, the menu stays
    await key("ArrowRight");
    await settle();
    await key("Escape");
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub"), active()]).toEqual([true, false, true, false, "share"]);
    // → on an item with no submenu: nothing
    await key("ArrowDown");
    await key("ArrowRight");
    expect([share.value, active()]).toEqual([false, "delete"]);
  });

  test("a right-to-left page: ← goes to the next tab, control or menu and into a submenu, → back (#408)", async () => {
    const view = signal("a");
    const file = signal(false);
    const edit = signal(false);
    const share = signal(false);
    await page(() => (
      <main dir="rtl">
        <div>
          <button id="a" tab={view} value="a">A</button>
          <button id="b" tab={view} value="b">B</button>
        </div>
        <div role="toolbar">
          <button id="t1">1</button>
          <button id="t2">2</button>
          <button id="t3">3</button>
        </div>
        <div role="menubar">
          <button id="file" opens={file}>File</button>
          <button id="edit" opens={edit}>Edit</button>
          <button id="help">Help</button>
        </div>
        <div menu={file}>
          <button id="more" opens={share}>Share</button>
          <div menu={share}>
            <button id="email">Email</button>
          </div>
        </div>
        <div menu={edit}>
          <button id="undo">Undo</button>
        </div>
      </main>
    ));
    const keys = async (from: string, ...ks: string[]) => {
      $(from).focus();
      const out: string[] = [];
      for (const k of ks) {
        await key(k);
        await tick();
        out.push(active());
      }
      return out.join(" ");
    };
    expect(await keys("a", "ArrowLeft", "ArrowRight")).toBe("b a");
    expect(await keys("t1", "ArrowLeft", "ArrowLeft", "ArrowRight")).toBe("t2 t3 t2");
    expect(await keys("file", "ArrowLeft", "ArrowRight")).toBe("edit file");
    expect(await keys("file", "ArrowDown", "ArrowLeft", "ArrowRight")).toBe("more email more");
  });

  test("a right-to-left page: ← chooses the next option of a horizontal listbox, → the one before; a vertical one keeps ↑ ↓ (#419)", async () => {
    const size = signal("m");
    const city = signal("rio");
    await page(() => (
      <main dir="rtl">
        <ul id="size" listbox={size} aria-orientation="horizontal" aria-label="Size">
          <li option={size} value="s">S</li>
          <li option={size} value="m">M</li>
          <li option={size} value="l">L</li>
        </ul>
        <ul id="city" listbox={city} aria-label="City">
          <li option={city} value="lima">Lima</li>
          <li option={city} value="rio">Rio</li>
        </ul>
      </main>
    ));
    const keys = async (list: string, s: { value: string }, ...ks: string[]) => {
      $(list).focus();
      const out: string[] = [];
      for (const k of ks) {
        await key(k);
        out.push(s.value);
      }
      return out.join(" ");
    };
    expect(await keys("size", size, "ArrowLeft", "ArrowLeft", "ArrowRight", "ArrowRight", "ArrowDown")).toBe("l l m s s");
    expect(await keys("city", city, "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown")).toBe("rio rio lima rio");
  });

  test("submenu: its item clicked opens it, the menu stays; an item chosen in it closes every menu, the focus back on the first button", async () => {
    const { open, share, chosen } = await withSub();
    await tap($("m"));
    await tick();
    await tap($("share"));
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub")]).toEqual([true, true, true, true]);
    await tap($("email"));
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub"), chosen]).toEqual([false, false, false, false, ["email"]]);
    expect(active()).toBe("m");
  });

  test("submenu: an item chosen while the pointer's wait to open it runs: no submenu opens after, alone (found in Edge)", async () => {
    const { open, share } = await withSub();
    await tap($("m"));
    await tick();
    // the pointer on its way: over Share, clicked, then Email clicked, within the wait
    fire($("share"), "pointermove", { pointerType: "mouse" });
    await tap($("share"));
    await settle();
    await tap($("email"));
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub")]).toEqual([false, false, false, false]);
  });

  test("menu, option: a button in a form does not send it, nor does Enter in a field choose it; one with a type, a name or a formaction stays as written (#654, #695)", async () => {
    const [more, picking] = [signal(false), signal(false)];
    const size = signal("Large");
    const late = signal(false);
    await page(() => (
      <form id="form">
        <button id="m" opens={more}>⋯</button>
        <div menu={more}>
          <button id="delete" onClick={() => {}}>Delete</button>
          <button id="send" type="submit">Send</button>
          <button id="named" name="do" value="x">Do</button>
          <button id="to" formaction="/x">To</button>
          <button id="other" {...{ form: "f2" }}>Other</button>
          <a id="link" href="#x">Link</a>
          {late.value && <button id="late">Late</button>}
        </div>
        <button id="s" opens={picking}>{size.value}</button>
        <div id="list" popover={picking} listbox={size} aria-label="Size">
          <button id="small" option={size} value="Small">Small</button>
          <button id="large" option={size} value="Large" type="submit">Large</button>
          <div id="div" option={size} value="None">None</div>
        </div>
      </form>
    ));
    late.value = true;
    await settle();
    const types = ["delete", "send", "named", "to", "other", "link", "late", "small", "large", "div"].map((id) => `${id} ${$(id).getAttribute("type")}`);
    expect(types).toEqual(["delete button", "send submit", "named null", "to null", "other null", "link null", "late button", "small button", "large submit", "div null"]);
  });

  test("menu, option: a button in a form of its own in the list sends it: in a menu, a submenu, a form around that one, a list of options; loaded and hydrated (#654, #695)", async () => {
    const [more, sub, deep, far, inner] = [signal(false), signal(false), signal(false), signal(false), signal(false)];
    const [size, city, none, late] = [signal("s"), signal<string | null>(null), signal<string | null>(null), signal(false)];
    const Out = ({ id }: { id: string }) => <form class={"f-" + id}><button id={id}>Log out</button></form>;
    const Sub = () => <div menu={deep}><button id="around">Log out</button></div>;
    await page(() => (
      <main>
        <button id="m" opens={more}>⋯</button>
        <div menu={more}>
          <button id="plain">Profile</button>
          <form><button id="own">Log out</button></form>
          <Out id="comp" />
          {late.value && <Out id="late" />}
          <button opens={sub}>More</button>
          <div menu={sub}><form><button id="insub">Log out</button></form></div>
          <form><button opens={deep}>Around</button><Sub /></form>
          <dialog><form><button opens={inner}>In a dialog</button><div menu={inner}><button id="indialog">Copy</button></div></form></dialog>
        </div>
        <form><button opens={far}>In a form</button><div menu={far}><button id="outer">Copy</button></div>
          <ul listbox={size}><li><button id="small" option={size} value="s">S</button></li><li><button id="named" name="size" option={size} value="m">M</button></li></ul>
          <div role="group"><button id="nolist" option={none} value="x">X</button></div></form>
        <ul id="cities">{["rio", "sp"].map((v) => <li><form><button id={v} option={city} value={v}>{v}</button></form></li>)}</ul>
        <ul listbox={size}><li><form><button id="big" option={size} value="l">L</button></form></li></ul>
      </main>
    ));
    late.value = true;
    await settle();
    const of = (type: string | null, ...ids: string[]) => expect(ids.filter((id) => $(id).getAttribute("type") !== type)).toEqual([]);
    of(null, "own", "comp", "late", "insub", "around", "rio", "sp", "big", "named");
    of("button", "plain", "outer", "small", "indialog", "nolist");
  });

  test("menu: a click outside leaves the focus where it went, not back on its button; Esc gives it back (found in Edge)", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy">Copy</button>
        </div>
        <p id="out">out</p>
        <button id="else">else</button>
      </main>
    ));
    await tap($("m"));
    await tick();
    await tap($("out"));
    await settle();
    expect([open.value, active()]).toEqual([false, "body"]);
    await tap($("m"));
    await tick();
    await tap($("else"));
    await settle();
    expect([open.value, active()]).toEqual([false, "else"]);
    await tap($("m"));
    await tick();
    await key("Escape");
    await settle();
    expect([open.value, active()]).toEqual([false, "m"]);
  });

  for (const how of ["always there", "made while it is open"])
    test(`popover, listbox: one inside another, ${how}: closed by a choice, Esc or its closes button, the focus goes back to its own button (#683)`, async () => {
      const [filters, picking, more] = [signal(false), signal(false), signal(false)];
      const size = signal("Small");
      const kept = how === "always there";
      const list = () => (
        <ul id="list" popover={picking} listbox={size} aria-label="Size">
          <li id="small" option={size} value="Small">Small</li>
          <li id="large" option={size} value="Large">Large</li>
        </ul>
      );
      const box = () => (
        <div id="box" popover={more} data-popover="manual">
          <input id="name" />
          <button id="done" closes={more}>Done</button>
        </div>
      );
      const auto = () => (
        <div id="box" popover={more}>
          <input id="name" />
        </div>
      );
      await page(() => (
        <main>
          <button id="f" opens={filters}>Filters</button>
          <div id="panel" popover={filters}>
            <button id="size" opens={picking}>{size.value}</button>
            {(kept || picking.value) && list()}
            <button id="more" opens={more}>More</button>
            {kept ? auto() : more.value && box()}
          </div>
        </main>
      ));
      const press = async (id: string) => ($(id).focus(), await key("Enter"), await settle());
      await press("f");
      for (const [what, close] of [["Enter", () => key("Enter")], ["a click", () => tap($("large"))], ["Esc", () => key("Escape")]] as const) {
        await press("size");
        expect([what, picking.value, $("list").contains(document.activeElement as any)]).toEqual([what, true, true]);
        await close();
        await settle();
        expect([what, picking.value, active()]).toEqual([what, false, "size"]);
      }
      await press("more");
      $("name").focus();
      if (kept) await key("Escape");
      else await tap($("done"));
      await settle();
      expect([more.value, filters.value, active()]).toEqual([false, true, "more"]);
      // the focus elsewhere by then: left there
      await press("more");
      $("size").focus();
      more.value = false;
      await settle();
      expect(active()).toBe("size");
      await key("Escape");
      await settle();
      expect([filters.value, active()]).toEqual([false, "f"]);
    });

  test("menu: Esc with a submenu that the pointer opened, or a tip on its item, closes that alone: the focus stays in the menu, whose keys go on; Esc again gives it to the menu's button (#666)", async () => {
    const [open, share, more, tip] = [signal(false), signal(false), signal(false), signal(false)];
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy" shows={tip}>Copy</button>
          <button id="share" opens={share}>Share</button>
          <div id="sub" menu={share}>
            <button id="email">Email</button>
            <button id="more" opens={more}>More</button>
            <div id="subsub" menu={more}>
              <button id="fax">Fax</button>
            </div>
          </div>
          <button id="delete">Delete</button>
        </div>
        <span id="tip" tooltip={tip}>Ctrl+C</span>
      </main>
    ));
    // (over it, and moved on it)
    const rest = async (id: string) => {
      for (const type of ["pointerover", "pointermove"]) fire($(id), type, { pointerType: "mouse" });
      await new Promise((r) => setTimeout(r, 200));
      await settle();
    };
    const now = () => [shown("menu"), shown("sub"), shown("subsub"), tip.value, active()];
    const esc = async () => (await key("Escape"), await settle());
    await tap($("m"));
    await tick();
    await key("ArrowDown");
    await rest("share");
    await rest("more");
    expect(now()).toEqual([true, true, true, false, "share"]);
    await esc();
    expect(now()).toEqual([true, true, false, false, "share"]);
    await esc();
    expect(now()).toEqual([true, false, false, false, "share"]);
    await key("ArrowDown");
    expect(active()).toBe("delete");
    // the focus in the submenu: back on its item
    await key("ArrowUp");
    await key("ArrowRight");
    await settle();
    expect(now()).toEqual([true, true, false, false, "email"]);
    await esc();
    expect(now()).toEqual([true, false, false, false, "share"]);
    // the tip
    await key("ArrowUp");
    await settle();
    expect(now()).toEqual([true, false, false, true, "copy"]);
    await esc();
    expect(now()).toEqual([true, false, false, false, "copy"]);
    await esc();
    expect(now()).toEqual([false, false, false, false, "m"]);
  });

  test("submenu: Tab in it closes every menu", async () => {
    const { open, share } = await withSub();
    await tap($("m"));
    await tick();
    await key("ArrowDown");
    await key("ArrowRight");
    await settle();
    await key("Tab");
    await settle();
    expect([open.value, share.value, shown("menu"), shown("sub")]).toEqual([false, false, false, false]);
  });

  test("submenu: the pointer resting on its item opens it, the focus left where it is; on another item, it closes (a touch does neither)", async () => {
    const { share } = await withSub();
    await tap($("m"));
    await tick();
    const rest = () => new Promise((r) => setTimeout(r, 200));
    fire($("share"), "pointermove", { pointerType: "mouse" });
    await rest();
    await settle();
    expect([share.value, shown("sub"), active()]).toEqual([true, true, "copy"]);
    // crossing an item on the way, back on its own within the wait: it stays
    fire($("delete"), "pointermove", { pointerType: "mouse" });
    fire($("share"), "pointermove", { pointerType: "mouse" });
    await rest();
    expect(shown("sub")).toBe(true);
    fire($("copy"), "pointermove", { pointerType: "mouse" });
    await rest();
    await settle();
    expect([share.value, shown("sub")]).toEqual([false, false]);
    fire($("share"), "pointermove", { pointerType: "touch" });
    await rest();
    expect(shown("sub")).toBe(false);
  });

  test("submenu: one that covers its item stays closed after ← or Esc, with the pointer still on it; it opens again as the pointer comes back (#684)", async () => {
    const { share } = await withSub();
    const rest = () => new Promise((r) => setTimeout(r, 200));
    const move = (id: string) => fire($(id), "pointermove", { pointerType: "mouse" });
    await tap($("m"));
    await tick();
    for (const [k, inSub] of [["ArrowLeft", false], ["Escape", true]] as const) {
      move("share");
      await rest();
      // (what the browser sends as the submenu covers the item; then the pointer moved on it, or not)
      fire($("email"), "pointerover", { pointerType: "mouse" });
      if (inSub) move("email");
      await key("ArrowDown");
      await key("ArrowRight");
      await settle();
      expect([k, share.value, active()]).toEqual([k, true, "email"]);
      await key(k);
      // (and as the item is under the pointer again, that did not move)
      fire($("share"), "pointerover", { pointerType: "mouse" });
      await rest();
      await settle();
      expect([k, share.value, shown("sub"), active()]).toEqual([k, false, false, "share"]);
      // left, and back on it: open again
      fire($("menu"), "pointerleave", { pointerType: "mouse", bubbles: false });
      move("share");
      await rest();
      await settle();
      expect([k, share.value]).toEqual([k, true]);
      move("copy");
      await rest();
      await settle();
      $("copy").focus();
    }
    // the menu closed with the pointer on the item, and opened again: the item's as the pointer moves
    move("share");
    await rest();
    share.value = false;
    await key("Escape");
    await settle();
    await tap($("m"));
    await settle();
    move("share");
    await rest();
    await settle();
    expect(share.value).toBe(true);
  });

  test("submenu: open, the pointer in it after it crossed another item: it stays open; at rest on that item, it closes (#685)", async () => {
    const { share } = await withSub();
    const rest = () => new Promise((r) => setTimeout(r, 200));
    const move = (id: string) => fire($(id), "pointermove", { pointerType: "mouse" });
    await tap($("m"));
    await tick();
    move("share");
    await rest();
    move("delete");
    move("email");
    await rest();
    await settle();
    expect([share.value, shown("sub")]).toEqual([true, true]);
    move("delete");
    await rest();
    await settle();
    expect([share.value, shown("sub")]).toEqual([false, false]);
  });

  test("submenu: a popover opened from a menu's item is no submenu (choosing that item closes the menu)", async () => {
    const open = signal(false);
    const info = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="i" opens={info}>Info</button>
        </div>
        <div id="p" popover={info}>info</div>
      </main>
    ));
    await tap($("m"));
    await tick();
    expect(active()).toBe("i");
    await key("ArrowRight");
    expect(info.value).toBe(false);
    await tap($("i"));
    await settle();
    expect([open.value, info.value]).toEqual([false, true]);
  });

  /** A menubar: File (New, Open), Edit (Undo), Help (no menu). */
  const bar = async () => {
    const file = signal(false);
    const edit = signal(false);
    await page(() => (
      <main>
        <div id="bar" role="menubar">
          <button id="f" opens={file}>File</button>
          <div id="fm" menu={file}>
            <button id="new">New</button>
            <button id="open">Open</button>
          </div>
          <button id="e" opens={edit}>Edit</button>
          <div id="em" menu={edit}>
            <button id="undo">Undo</button>
          </div>
          <button id="h">Help</button>
        </div>
        <button id="after">After</button>
      </main>
    ));
    return { file, edit };
  };

  test("menubar: its items one Tab stop, menuitems; ← → Home End move between them, wrapping", async () => {
    await bar();
    await tick();
    expect(["f", "e", "h"].map((i) => [$(i).getAttribute("role"), $(i).tabIndex])).toEqual([
      ["menuitem", 0],
      ["menuitem", -1],
      ["menuitem", -1],
    ]);
    expect(["new", "undo"].map((i) => $(i).getAttribute("role"))).toEqual(["menuitem", "menuitem"]);
    $("f").focus();
    await key("ArrowRight");
    expect(active()).toBe("e");
    await key("End");
    expect(active()).toBe("h");
    await key("ArrowRight");
    expect(active()).toBe("f");
    await key("ArrowLeft");
    expect(active()).toBe("h");
    await key("Home");
    expect(active()).toBe("f");
    // the last one focused is its Tab stop
    await key("ArrowRight");
    expect([$("e").tabIndex, $("f").tabIndex]).toEqual([0, -1]);
    expect((await tab())?.id).toBe("after");
    expect((await tab(true))?.id).toBe("e");
  });

  test("menubar: ↓ opens an item's menu, its first item focused; in it, → and ← go to the next item's menu; to an item with none, the menu closes", async () => {
    const { file, edit } = await bar();
    await tick();
    $("f").focus();
    await key("ArrowDown");
    await settle();
    expect([file.value, active()]).toEqual([true, "new"]);
    await key("ArrowRight");
    await settle();
    expect([file.value, edit.value, shown("fm"), shown("em"), active()]).toEqual([false, true, false, true, "undo"]);
    await key("ArrowLeft");
    await settle();
    expect([file.value, edit.value, active()]).toEqual([true, false, "new"]);
    await key("ArrowLeft");
    await settle();
    expect([file.value, edit.value, active()]).toEqual([false, false, "h"]);
  });

  test("menubar: with a menu open, ← → on its items and the pointer on another item open that one's", async () => {
    const { file, edit } = await bar();
    await tick();
    await tap($("f"));
    await settle();
    expect(file.value).toBe(true);
    fire($("e"), "pointerover", { pointerType: "mouse" });
    await settle();
    expect([file.value, edit.value, active()]).toEqual([false, true, "undo"]);
    // with none open, the pointer opens nothing
    await key("Escape");
    await settle();
    fire($("f"), "pointerover", { pointerType: "mouse" });
    await settle();
    expect([file.value, edit.value]).toEqual([false, false]);
  });

  test("context menu: of areas one in another, the innermost's; none where the app keeps the click with preventDefault() (#608)", async () => {
    const folder = signal(false), file = signal<string | null>(null);
    await page(() => (
      <main>
        <div id="area" contextmenu={folder}>
          <div id="a" contextmenu={file} value="a">a.txt</div>
          <p id="own" onContextMenu={(e) => e.preventDefault()}>its own menu</p>
          <p id="plain">plain</p>
        </div>
        <div id="cm" menu={folder}><button id="new">New folder</button></div>
        <div id="fm" menu={file} value="a"><button id="rename">Rename a.txt</button></div>
      </main>
    ));
    const at = async (id: string) => {
      const e = fire($(id), "contextmenu", { clientX: 40, clientY: 30, cancelable: true });
      await settle();
      const now = [id, folder.value, file.value, shown("cm"), shown("fm"), e.defaultPrevented];
      await key("Escape");
      await settle();
      return now;
    };
    expect(await at("a")).toEqual(["a", false, "a", false, true, true]);
    expect(await at("plain")).toEqual(["plain", true, null, true, false, true]);
    expect(await at("own")).toEqual(["own", false, null, false, false, true]);
    // stopped before it comes to an area, by an element's own listener: the platform's menu, none of fk's
    $("plain").addEventListener("contextmenu", (e: Event) => e.stopPropagation());
    expect(await at("plain")).toEqual(["plain", false, null, false, false, false]);
  });

  test("context menu: a handler that stops the event, wherever it is, leaves the area its menu; with preventDefault() beside it, none (#608)", async () => {
    const folder = signal(false), file = signal<string | null>(null);
    const got: string[] = [];
    const stop = (e: Event) => (e.stopPropagation(), got.push((e.currentTarget as Element).id));
    // (a library's, not fk's: on the element itself)
    const own = (el: HTMLElement) => el.addEventListener("contextmenu", stop);
    const both = (e: Event) => (e.stopPropagation(), e.preventDefault());
    const Shadow = (p: { mode: "open" | "closed" }) => {
      let host!: HTMLElement;
      onMount(() => {
        const root = host.attachShadow({ mode: p.mode });
        onCleanup(render(() => <p contextmenu={file} value={p.mode} onContextMenu={stop}>in the root</p>, root as unknown as Element));
        (host as any).inner = root.firstChild;
      });
      return <div id={p.mode} ref={(el) => (host = el)} />;
    };
    await page(() => (
      <main id="up">
        <div id="area" contextmenu={folder}>
          <div id="a" contextmenu={file} value="a" onContextMenu={stop}>a.txt</div>
          <div id="b" contextmenu={file} value="b" ref={own}>b.txt</div>
          <div id="c" contextmenu={file} value="c" onContextMenu={both}>c.txt</div>
          <p id="in" onContextMenu={stop}>in the area</p>
          <p id="both" onContextMenu={both}>its own menu</p>
        </div>
        <section id="s" ref={own}><p id="d" contextmenu={file} value="d">in a section that stops it</p></section>
        <Shadow mode="open" /><Shadow mode="closed" />
        <div id="cm" menu={folder}><button>New folder</button></div>
        {["a", "b", "c", "d", "open", "closed"].map((v) => <div id={"m-" + v} menu={file} value={v}><button>Rename</button></div>)}
      </main>
    ));
    const at = async (id: string, el = $(id)) => {
      got.length = 0;
      const e = fire(el, "contextmenu", { clientX: 40, clientY: 30, cancelable: true, composed: true });
      await settle();
      const now = [id, folder.value, file.value, [...document.querySelectorAll("[role=menu]")].filter((m: any) => shown(m.id)).map((m) => m.id).join(), e.defaultPrevented, got.length];
      await key("Escape");
      await settle();
      return now;
    };
    expect(await at("a")).toEqual(["a", false, "a", "m-a", true, 1]);
    expect(await at("b")).toEqual(["b", false, "b", "m-b", true, 1]);
    expect(await at("c")).toEqual(["c", false, null, "", true, 0]);
    expect(await at("in")).toEqual(["in", true, null, "cm", true, 1]);
    expect(await at("both")).toEqual(["both", false, null, "", true, 0]);
    expect(await at("d")).toEqual(["d", false, "d", "m-d", true, 1]);
    for (const mode of ["open", "closed"]) expect(await at(mode, $(mode).inner)).toEqual([mode, false, mode, "m-" + mode, true, 1]);
  });

  test("context menu: taller than the window it scrolls; under a CSS zoom it is where the pointer is; opened by its button, nothing of it is left (#652)", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>area</section>
        <div id="cm" menu={ctx}><button id="rename">Rename</button></div>
        <button id="b" opens={ctx}>More</button>
      </main>
    ));
    const style = () => ["maxHeight", "boxSizing", "overflowY"].map((k) => $("cm").style[k] ?? "");
    const open = async (clientX: number, clientY: number) => (fire($("area"), "contextmenu", { clientX, clientY, cancelable: true }), await settle());
    Object.assign($("cm"), { offsetWidth: 100, offsetHeight: 300 });
    await open(200, 100);
    expect([placed("cm"), ...style()]).toEqual(["100 200", "", "", ""]);
    await key("Escape");
    await settle();
    // the px written are multiplied by the zoom once more; its own size is in those px
    $("cm").currentCSSZoom = 2;
    await open(200, 100);
    expect([placed("cm"), ...style()]).toEqual(["50 100", "", "", ""]);
    await key("Escape");
    await settle();
    // 400 px at 2: past the 768 of the window
    $("cm").offsetHeight = 400;
    await open(200, 100);
    expect(style()).toEqual(["100%", "border-box", "auto"]);
    await key("Escape");
    await settle();
    await tap($("b"));
    await settle();
    expect([shown("cm"), $("cm").style.inset ?? "", ...style()]).toEqual([true, "", "", "", ""]);
  });

  test("context menu: a right click opens the menu where the pointer is, its first item focused; closed, it is where its CSS puts it", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>
          area
        </section>
        <div id="cm" menu={ctx}>
          <button id="rename">Rename</button>
        </div>
        <button id="b" opens={ctx}>More</button>
      </main>
    ));
    const e = fire($("area"), "contextmenu", { clientX: 40, clientY: 30, cancelable: true });
    await settle();
    expect(e.defaultPrevented).toBe(true);
    expect([ctx.value, shown("cm"), active()]).toEqual([true, true, "rename"]);
    expect([$("cm").style.position, placed("cm")]).toEqual(["fixed", "30 40"]);
    await tap($("rename"));
    await settle();
    // closed: where it was (an exit may play there, #98); opened by its button after: no place of the
    // pointer's (the shim deletes a style property set to "", the browser reads "")
    expect([ctx.value, shown("cm"), placed("cm")]).toEqual([false, false, "30 40"]);
    await tap($("b"));
    await settle();
    expect([shown("cm"), $("cm").style.position ?? "", $("cm").style.inset ?? ""]).toEqual([true, "", ""]);
    await tap($("b"));
    await settle();
    // near the window's corner (1024 × 768 in the shim), kept on the screen: moved back by its size
    Object.assign($("cm"), { offsetWidth: 100, offsetHeight: 50 });
    // (what a scale of its enter makes of it: no matter)
    $("cm").getBoundingClientRect = () => ({ width: 80, height: 40 });
    fire($("area"), "contextmenu", { clientX: 1000, clientY: 760, cancelable: true });
    await settle();
    expect(placed("cm")).toBe("718 924");
    // the window made narrower while it is open (#652)
    expect(placed("cm", 400, 300)).toBe("250 300");
    await key("Escape");
    await settle();
    // from the keyboard (the ContextMenu key, Shift+F10: no pointer), under the focused element's corner
    $("area").getBoundingClientRect = () => ({ left: 8, bottom: 120 });
    fire($("area"), "contextmenu", { clientX: 0, clientY: 0, cancelable: true });
    await settle();
    expect([shown("cm"), placed("cm")]).toEqual([true, "120 8"]);
  });

  test("context menu: a menu made only while open opens again where the pointer is, not its first, gone, element (#239)", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>
          area
        </section>
        {ctx.value && (
          <div id="cm" menu={ctx}>
            <button id="rename">Rename</button>
          </div>
        )}
      </main>
    ));
    ctx.value = true;
    await settle();
    ctx.value = false;
    await settle();
    expect($("cm")).toBe(null);
    const e = fire($("area"), "contextmenu", { clientX: 40, clientY: 30, cancelable: true });
    await settle();
    expect(e.defaultPrevented).toBe(true);
    expect([ctx.value, shown("cm"), active(), placed("cm")]).toEqual([true, true, "rename", "30 40"]);
  });

  test("context menu: a right click opens it whether contextmenu fires as the button is pressed (Firefox, macOS, Linux) or released (Windows): the release's light dismiss does not close it (#129)", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>
          area
        </section>
        <div id="cm" menu={ctx}>
          <button id="rename">Rename</button>
        </div>
      </main>
    ));
    for (const fires of ["down", "up"] as const) {
      const e = await rightClick($("area"), { clientX: 40, clientY: 30 }, fires);
      await settle();
      expect([fires, e.defaultPrevented, ctx.value, shown("cm"), active(), placed("cm")]).toEqual([fires, true, true, true, "rename", "30 40"]);
      await key("Escape");
      await settle();
      expect([ctx.value, shown("cm")]).toEqual([false, false]);
    }
  });

  test("context menu: Esc plays its exit where it is, not where its CSS puts it (#98)", async () => {
    const ctx = signal(false);
    let done = () => {};
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>
          area
        </section>
        <div id="cm" menu={ctx} leave={() => new Promise<void>((r) => (done = r))}>
          <button id="rename">Rename</button>
        </div>
      </main>
    ));
    fire($("area"), "contextmenu", { clientX: 40, clientY: 30, cancelable: true });
    await settle();
    await key("Escape");
    await settle();
    expect([ctx.value, shown("cm"), $("cm").hasAttribute("data-closing"), placed("cm")]).toEqual([false, true, true, "30 40"]);
    done();
    await settle();
    expect([shown("cm"), placed("cm")]).toEqual([false, "30 40"]);
  });

  test("context menu: two areas of one menu, each placing it where the pointer is (found in Edge: the first's reset undid the second's place)", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="a1" contextmenu={ctx}>one</section>
        <section id="a2" contextmenu={ctx}>two</section>
        <div id="cm" menu={ctx}>
          <button id="rename">Rename</button>
        </div>
      </main>
    ));
    fire($("a1"), "contextmenu", { clientX: 10, clientY: 20, cancelable: true });
    await settle();
    await key("Escape");
    await settle();
    fire($("a2"), "contextmenu", { clientX: 300, clientY: 200, cancelable: true });
    await settle();
    expect([shown("cm"), $("cm").style.position, placed("cm")]).toEqual([true, "fixed", "200 300"]);
  });

  // found sweeping #125 for bugs: a menu or a submenu whose exit plays is closed, not open
  const exiting = async () => {
    const open = signal(false);
    const share = signal(false);
    const file = signal(false);
    const ends: (() => void)[] = [];
    const leave = () => new Promise<void>((r) => ends.push(r));
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open}>
          <button id="copy">Copy</button>
          <button id="share" opens={share}>Share</button>
          <div id="sub" menu={share} leave={leave}>
            <button id="email">Email</button>
          </div>
        </div>
        <div role="menubar">
          <button id="f" opens={file}>File</button>
          <div id="fm" menu={file} leave={leave}>
            <button id="new">New</button>
          </div>
          <button id="h">Help</button>
        </div>
      </main>
    ));
    return { open, share, file, end: () => ends.splice(0).forEach((r) => r()) };
  };

  test("submenu: → on its item while its exit plays opens it again, the focus on its first item", async () => {
    const { share, end } = await exiting();
    await tap($("m"));
    await tick();
    await key("ArrowDown");
    await key("ArrowRight");
    await settle();
    await key("ArrowLeft");
    await settle();
    expect([share.value, shown("sub"), $("sub").hasAttribute("data-closing"), active()]).toEqual([false, true, true, "share"]);
    await key("ArrowRight");
    await settle();
    expect([share.value, active()]).toEqual([true, "email"]);
    end();
    await settle();
    expect([shown("sub"), $("sub").hasAttribute("data-closing")]).toEqual([true, false]);
  });

  test("submenu: the pointer back on its item while its exit plays opens it again, the focus left where it is", async () => {
    const { share, end } = await exiting();
    await tap($("m"));
    await tick();
    const rest = () => new Promise((r) => setTimeout(r, 200));
    fire($("share"), "pointermove", { pointerType: "mouse" });
    await rest();
    fire($("copy"), "pointermove", { pointerType: "mouse" });
    await rest();
    await settle();
    expect([share.value, $("sub").hasAttribute("data-closing")]).toEqual([false, true]);
    fire($("share"), "pointermove", { pointerType: "mouse" });
    await rest();
    await settle();
    expect([share.value, active()]).toEqual([true, "copy"]);
    end();
    await settle();
    expect(shown("sub")).toBe(true);
  });

  test("menubar: a menu whose exit plays is closed: → after Esc moves on without opening the next one; ↓ opens it again", async () => {
    const { file, end } = await exiting();
    await tap($("f"));
    await tick();
    await key("Escape");
    await settle();
    expect([file.value, $("fm").hasAttribute("data-closing"), active()]).toEqual([false, true, "f"]);
    await key("ArrowDown");
    await settle();
    expect([file.value, active()]).toEqual([true, "new"]);
    await key("Escape");
    await settle();
    await key("ArrowRight");
    await settle();
    end();
    await settle();
    expect([file.value, shown("fm"), active()]).toEqual([false, false, "h"]);
  });

  test("menu: Esc in one of data-popover=\"manual\" leaves it open and the focus in it", async () => {
    const open = signal(false);
    await page(() => (
      <main>
        <button id="m" opens={open}>Actions</button>
        <div id="menu" menu={open} data-popover="manual">
          <button id="copy">Copy</button>
        </div>
      </main>
    ));
    await tap($("m"));
    await tick();
    await key("Escape");
    await settle();
    expect([open.value, shown("menu"), active()]).toEqual([true, true, "copy"]);
  });

  test("context menu: opened again while open (a right click does not close it): moved, the focus on its first item again", async () => {
    const ctx = signal(false);
    await page(() => (
      <main>
        <section id="area" contextmenu={ctx}>area</section>
        <div id="cm" menu={ctx}>
          <button id="rename">Rename</button>
        </div>
      </main>
    ));
    fire($("area"), "contextmenu", { clientX: 40, clientY: 30, cancelable: true });
    await settle();
    (document.activeElement as unknown as HTMLElement).blur();
    fire($("area"), "contextmenu", { clientX: 200, clientY: 100, cancelable: true });
    await settle();
    expect([shown("cm"), placed("cm"), active()]).toEqual([true, "100 200", "rename"]);
  });

  test("given to a component whose element has a `ref` of its own, or that gives its button a tip: tied all the same, once the element has its id and the rest (#698)", async () => {
    const [bold, italic, more, tip, help, dialog] = [signal(false), signal(false), signal(false), signal(false), signal(false), signal(false)];
    const view = signal("code");
    const own: string[] = [];
    const ref = (el: Element) => void own.push(el.id);
    const Button = (p: any) => <button {...p} />;
    const Chip = (p: any) => <button {...p} ref={ref} />;
    const First = (p: any) => <button ref={ref} {...p} />;
    const IconButton = ({ tip: text, ...p }: any) => (
      <>
        <Button {...p} shows={tip} />
        <span id="tip" tooltip={tip}>{text}</span>
      </>
    );
    const Panel = (p: any) => <div {...p} id={`panel-${p.value}`} />;
    const Help = (p: any) => <div {...p} data-popover="manual" />;
    const Box = (p: any) => <dialog {...p} ref={ref} />;
    // each way a component gives its props on: a live spread, Dynamic, VirtualList
    const n = signal(0);
    const made: string[] = [];
    const its = (el: Element) => void made.push(el.localName);
    const ways: Record<string, (p: any) => any> = {
      liveAfter: (p) => <button {...(n.value > -1 ? p : {})} ref={its} />,
      liveBefore: (p) => <button ref={its} {...(n.value > -1 ? p : {})} />,
      tagAfter: (p) => <Dynamic component="button" {...p} ref={its} />,
      tagBefore: (p) => <Dynamic component="button" ref={its} {...p} />,
    };
    const lists: Record<string, (p: any) => any> = {
      listAfter: (p) => <VirtualList each={[1]} rowHeight={10} height={10} {...p} ref={its}>{(i: any) => <i>{i}</i>}</VirtualList>,
      listBefore: (p) => <VirtualList each={[1]} rowHeight={10} height={10} ref={its} {...p}>{(i: any) => <i>{i}</i>}</VirtualList>,
    };
    const pressed = signal<string[]>([]);
    await page(() => (
      <main>
        <Chip id="bold" toggle={bold}>Bold</Chip>
        <First id="italic" toggle={italic}>Italic</First>
        <IconButton id="dots" tip="More actions" opens={more}>⋯</IconButton>
        <div id="menu" menu={more}><button>Archive</button></div>
        <div>
          <Chip id="t" tab={view} value="code">Code</Chip>
        </div>
        <Panel tabpanel={view} value="code">…</Panel>
        <button id="ask" opens={help}>?</button>
        <Help id="help" popover={help}>…</Help>
        <Box id="box" modal={dialog}>…</Box>
        <p id="out">out</p>
        {Object.entries(ways).map(([id, Way]) => <Way id={id} toggle={pressed} value={id}>{id}</Way>)}
        {Object.entries(lists).map(([id, List]) => <List id={id} tabpanel={view} value={id} />)}
      </main>
    ));
    expect(made).toEqual(["button", "button", "button", "button", "div", "div"]);
    for (const id of Object.keys(ways)) await tap($(id));
    n.value++;
    await settle();
    expect([pressed.value, Object.keys(ways).map((id) => $(id).getAttribute("aria-pressed"))]).toEqual([Object.keys(ways), ["true", "true", "true", "true"]]);
    expect(Object.keys(lists).map((id) => [$(id).getAttribute("role"), $(id).hidden])).toEqual([["tabpanel", true], ["tabpanel", true]]);
    view.value = "listAfter";
    expect(Object.keys(lists).map((id) => $(id).hidden)).toEqual([false, true]);
    view.value = "code";
    // (each where it is written: the one before the spread, with no id yet)
    expect(own).toEqual(["bold", "", "t", "box"]);
    await tap($("bold"));
    await tap($("italic"));
    expect([bold.value, $("bold").getAttribute("aria-pressed"), $("bold").getAttribute("type"), italic.value]).toEqual([true, "true", "button", true]);
    await tap($("dots"));
    await settle();
    expect([more.value, shown("menu"), $("dots").getAttribute("aria-describedby")]).toEqual([true, true, "tip"]);
    await key("Escape");
    expect([$("t").getAttribute("aria-controls"), $("panel-code").getAttribute("role")]).toEqual(["panel-code", "tabpanel"]);
    await tap($("ask"));
    await settle();
    await tap($("out"));
    await settle();
    expect([help.value, shown("help")]).toEqual([true, true]);
    dialog.value = true;
    await settle();
    expect(($("box") as any).open).toBe(true);
  });

  test("popover: shown again for its exit from where it was shown (its anchor), the focus not taken by an autofocus in it", async () => {
    const open = signal(false);
    let done = () => {};
    await page(() => (
      <main>
        <button id="q" opens={open}>Help</button>
        <div id="p" popover={open} leave={() => new Promise<void>((r) => (done = r))}>
          <input id="in" autofocus />
        </div>
        <button id="out">out</button>
      </main>
    ));
    const shows: unknown[] = [];
    const show = $("p").showPopover;
    $("p").showPopover = function (o?: { source?: HTMLElement }) {
      shows.push(o?.source?.id);
      show.call(this, o);
      // (the shim has no autofocus: the browser's, as it shows it)
      $("in").focus();
    };
    await tap($("q"));
    await tick();
    $("out").focus();
    $("p").hidePopover();
    await settle();
    expect([open.value, shown("p"), active(), shows.at(-1)]).toEqual([false, true, "out", "q"]);
    done();
    await settle();
    expect([shown("p"), active()]).toEqual([false, "out"]);
  });
});

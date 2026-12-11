// The components in the page, as a user goes through them: taps, keys, the focus, popovers and dialogs
// (test/dom-shim.ts does these as Edge does). Before the shim had them, these were checked in Edge only.
import { document, key, tab, tap } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { signal } from "fk";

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
    expect(tab()).toBe($("a"));
    key("ArrowRight");
    expect([active(), view.value]).toEqual(["b", "b"]);
    key("ArrowRight");
    expect([active(), view.value]).toEqual(["a", "a"]);
    key("End");
    await tick();
    expect(tab()).toBe($("pb"));
    expect(tab(true)).toBe($("b"));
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
    tap($("m"));
    await tick();
    expect([open.value, shown("menu"), active()]).toEqual([true, true, "copy"]);
    key("ArrowDown");
    expect(active()).toBe("paste");
    key("End");
    expect(active()).toBe("cut");
    key("ArrowDown");
    expect(active()).toBe("copy");
    key("p");
    expect(active()).toBe("paste");
    key("Escape");
    expect([open.value, shown("menu"), active()]).toEqual([false, false, "m"]);
    // a tap outside closes it; its button again, too
    tap($("m"));
    tap($("out"));
    expect([open.value, shown("menu")]).toEqual([false, false]);
    tap($("m"));
    await tick();
    tap($("m"));
    // closed through the signal: its exit (none here) waited for
    expect([open.value, shown("menu")]).toEqual([false, true]);
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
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
    tap($("m"));
    await tick();
    tap($("soon"));
    await settle();
    expect([open.value, shown("menu")]).toEqual([true, true]);
    tap($("copy"));
    await settle();
    expect([open.value, shown("menu")]).toEqual([false, false]);
    tap($("m"));
    await tick();
    key("Tab");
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
      tap($("m"));
      await tick();
      key("Enter");
      await settle();
      expect([renaming.value, $("d").open, actions.value, shown("menu"), active()]).toEqual([true, true, false, false, "name"]);
      how === "Escape" ? key("Escape") : tap($("close"));
      await settle();
      expect([renaming.value, $("d").open, active()]).toEqual([false, false, "m"]);
    }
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
    tap($("o"));
    await tick();
    expect([prefs.value, $("d").open, active()]).toEqual([true, true, "x"]);
    expect(tab()).toBe(null);
    key("Escape");
    await settle();
    expect([prefs.value, $("d").open, active()]).toEqual([false, false, "o"]);
    tap($("o"));
    await tick();
    tap($("behind"));
    await settle();
    expect([prefs.value, $("d").open]).toEqual([false, false]);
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
    tap($("ba"));
    expect([which.value, shown("pa"), shown("pb")]).toEqual(["a", true, false]);
    tap($("bb"));
    expect([which.value, shown("pa"), shown("pb")]).toEqual(["b", false, true]);
    tap($("bb"));
    await settle();
    expect([which.value, shown("pb")]).toEqual([null, false]);
    made.value = false;
    await tick();
    made.value = true;
    await tick();
    tap($("ba"));
    expect([which.value, shown("pa")]).toEqual(["a", true]);
    tap($("ba"));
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
    expect(tab()).toBe($("undo"));
    key("ArrowLeft");
    expect(active()).toBe("italic");
    key("Home");
    key("ArrowRight");
    expect(active()).toBe("bold");
    key("ArrowRight");
    // a field keeps its arrows (the caret)
    key("ArrowRight");
    expect(active()).toBe("size");
    expect(tab()).toBe($("after"));
    expect(tab(true)).toBe($("size"));
    // in the field, Home is the caret's
    key("Home");
    expect(active()).toBe("size");
    $("undo").focus();
    key("Enter");
    await tick();
    expect(undone.value).toBe(true);
    $("before").focus();
    expect(tab()).toBe($("bold"));
    expect(tab()).toBe($("after"));
    expect(tab(true)).toBe($("bold"));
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
    key("Enter");
    await tick();
    expect([picking.value, shown("list"), active(), $("list").getAttribute("aria-activedescendant")]).toEqual([true, true, "list", "pear"]);
    key("ArrowDown");
    expect(fruit.value).toBe("kiwi");
    key("ArrowDown");
    expect(fruit.value).toBe("kiwi");
    key("a");
    expect(fruit.value).toBe("apple");
    key("Enter");
    await settle();
    expect([fruit.value, picking.value, shown("list"), active(), $("s").textContent]).toEqual(["apple", false, false, "s", "apple"]);
    // a tap on an option chooses it
    tap($("s"));
    await tick();
    tap($("kiwi"));
    await settle();
    expect([fruit.value, shown("list")]).toEqual(["kiwi", false]);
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
    tap($("t"));
    await tick();
    expect([tip.value, shown("tip")]).toEqual([false, false]);
    $("before").focus();
    key("Tab");
    await tick();
    expect([active(), tip.value, shown("tip")]).toEqual(["t", true, true]);
    row.value = false;
    await settle();
    expect([tip.value, shown("tip")]).toEqual([false, false]);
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
      tap($("q"));
      await tick();
      tap($(by));
      await tick();
      // its exit playing: still shown, data-closing on it, the signal already off
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([false, true, true]);
      done();
      await settle();
      expect([help.value, shown("p"), $("p").hasAttribute("data-closing"), active()]).toEqual([false, false, false, "q"]);
    }
    expect(leaving).toEqual(["p", "p"]);
    // opened again while its exit plays: it stays open
    tap($("q"));
    await tick();
    tap($("got"));
    await tick();
    tap($("q"));
    done();
    await settle();
    expect([help.value, shown("p"), $("p").hasAttribute("data-closing")]).toEqual([true, true, false]);
    // Esc and a click outside are the platform's light dismiss, which cannot wait: hidden at once (#98 stays open for them)
    key("Escape");
    expect([help.value, shown("p")]).toEqual([false, false]);
  });
});

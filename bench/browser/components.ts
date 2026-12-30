// The /components pages of the docs, as a user goes through them, in Chrome and Firefox (drivers.ts):
// the same clicks and keys, the same checks, a table of what each browser did; anything that goes wrong
// in the page meanwhile (an exception, a console error, a request that failed) fails the check too.
// test/dom-shim.ts does these as Edge does; this is where the browsers themselves are compared.
//
//   bun components.ts                    # Chrome and Firefox, the versions of browsers.json (downloaded once)
//   bun components.ts --browser firefox  # one of them: chromium, firefox, or edge (Windows', from WSL)
//   bun components.ts --only menu,tabs   # some pages
import { arg, docs, drive, type Driver } from "./drivers.ts";

// ---------------------------------------------------------------- the page's side
// Q: a demo by its index on the page, an element in it by its text or label, what has the focus
const HELPERS = `window.Q = {
  demo: (i) => document.querySelectorAll("figure.ui-demo")[i],
  state: (i) => Q.demo(i).querySelector("figcaption code")?.textContent ?? "",
  name: (e) => (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").trim(),
  el(i, t) {
    const all = [...Q.demo(i).querySelectorAll("button, summary, li, a, input, [option], [role=option], [popover], dialog, [tabpanel], details, .area, .tip, .menu, .popover")];
    const e = all.find((e) => Q.name(e) === t) ?? all.find((e) => Q.name(e).startsWith(t));
    if (!e) throw new Error("no element " + JSON.stringify(t) + " in demo " + i);
    return e;
  },
  // scrolled into view, then where it is once drawn (an anchored popover placed again a frame later)
  async at(e) {
    e.scrollIntoView({ block: "center", behavior: "instant" });
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  },
  box(e) { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; },
  focused: () => { const a = document.activeElement; return !a || a === document.body ? "body" : Q.name(a).slice(0, 40) || a.localName; },
  shown: (e) => { e = e.closest("[popover], dialog") ?? e; return e.matches(":popover-open") || (e.localName === "dialog" && e.open); },
  // an exit (data-closing; a toast's leave: data-leaving) followed frame by frame until it ends: the most
  // animations seen meanwhile, one number per exit (0: skipped, the element hidden at once)
  watch(e, attr = "data-closing") {
    e.$exits = [];
    let most = -1;
    const tick = () => {
      if (e.isConnected && e.hasAttribute(attr)) (most = Math.max(most, e.getAnimations({ subtree: true }).length)), requestAnimationFrame(tick);
      else e.$exits.push(most), (most = -1);
    };
    new MutationObserver(() => e.hasAttribute(attr) && most < 0 && ((most = 0), tick())).observe(e, { attributes: true, attributeFilter: [attr] });
    return true;
  },
}`;

type Ctx = {
  d: Driver;
  /** an element's center, scrolled into view */
  at(i: number, t: string): Promise<{ x: number; y: number }>;
  click(i: number, t: string, button?: number): Promise<void>;
  hover(i: number, t: string): Promise<void>;
  key(k: string, mods?: string[]): Promise<void>;
  state(i: number): Promise<string>;
  focused(): Promise<string>;
  shown(i: number, t: string): Promise<boolean>;
  q<T = any>(expr: string): Promise<T>;
  /** clicks a spot of the page away from the demos (its left margin, at mid height) */
  outside(): Promise<void>;
  /** a check: the value it saw and the one it wanted */
  is(what: string, got: unknown, want: unknown): void;
  ok(what: string, cond: boolean, saw?: unknown): void;
  /** the exits of the element `el` (an expression) watched by Q.watch: each played, none skipped */
  played(what: string, el: string): Promise<void>;
};
const wait = (ms: number) => Bun.sleep(ms);

/** A check: a page, what it does, and the steps. */
type Check = { page: string; name: string; run: (c: Ctx) => Promise<void> };
const checks: Check[] = [];
const check = (page: string, name: string, run: Check["run"]) => checks.push({ page, name, run });

// ---------------------------------------------------------------- popover
check("popover", "opens under its button; a click outside closes it, its exit played", async (c) => {
  await c.q(`Q.watch(Q.el(0, "A popover"))`);
  await c.click(0, "What is this?");
  await wait(300);
  c.ok("open", await c.shown(0, "A popover"));
  const [b, p] = await c.q<any[]>(`[Q.box(Q.el(0, "What is this?")), Q.box(Q.el(0, "A popover"))]`);
  c.ok("under its button (anchor positioning)", p.top >= b.bottom - 1 && p.top - b.bottom < 40, { button: b, popover: p });
  await c.outside();
  await wait(500);
  c.ok("closed", !(await c.shown(0, "A popover")));
  await c.played("its exit played", `Q.el(0, "A popover")`);
  c.is("signal", await c.state(0), "info.value = false");
});
check("popover", "Esc closes it, its exit played, the focus on its button", async (c) => {
  await c.q(`Q.watch(Q.el(0, "A popover"))`);
  await c.click(0, "What is this?");
  await wait(300);
  await c.key("Escape");
  await wait(500);
  c.ok("closed", !(await c.shown(0, "A popover")));
  await c.played("its exit played", `Q.el(0, "A popover")`);
  c.is("focus", await c.focused(), "What is this?");
});
check("popover", "one signal: the other button shows the other popover", async (c) => {
  await c.click(1, "Price");
  await wait(300);
  await c.click(1, "Delivery");
  await wait(500);
  c.ok("price closed", !(await c.shown(1, "Taxes")));
  c.ok("delivery open", await c.shown(1, "Two days"));
  c.is("signal", await c.state(1), `help.value = "delivery"`);
});

// ---------------------------------------------------------------- dialog
check("dialog", "opens modal with the focus in it; Esc closes it, the focus back on its button", async (c) => {
  await c.click(0, "Edit profile");
  await wait(400);
  c.ok("modal", await c.q(`Q.demo(0).querySelector("dialog").matches(":modal")`));
  c.ok("focus in it", await c.q(`Q.demo(0).querySelector("dialog").contains(document.activeElement)`), await c.focused());
  await c.key("Escape");
  await wait(500);
  c.ok("closed", !(await c.q(`Q.demo(0).querySelector("dialog").open`)));
  c.is("focus", await c.focused(), "Edit profile");
  c.is("signal", await c.state(0), "editing.value = false");
});
check("dialog", "a click outside closes it (closedby=any)", async (c) => {
  await c.click(0, "Edit profile");
  await wait(400);
  await c.d.click(8, 8);
  await wait(500);
  c.ok("closed", !(await c.q(`Q.demo(0).querySelector("dialog").open`)));
  c.is("signal", await c.state(0), "editing.value = false");
});
check("dialog", "closedby=none: Esc and a click outside leave it open, its button closes it", async (c) => {
  await c.click(3, "Leave the page");
  await wait(400);
  await c.key("Escape");
  await wait(300);
  c.ok("open after Esc", await c.q(`Q.demo(3).querySelector("dialog").open`));
  await c.d.click(8, 8);
  await wait(300);
  c.ok("open after a click outside", await c.q(`Q.demo(3).querySelector("dialog").open`));
  await c.click(3, "Stay");
  await wait(500);
  c.ok("closed by Stay", !(await c.q(`Q.demo(3).querySelector("dialog").open`)));
  c.is("signal", await c.state(3), "leaving.value = false");
});

// ---------------------------------------------------------------- menu
check("menu", "a click opens it, the arrows, Home and End move the focus, Enter picks and closes", async (c) => {
  await c.click(0, "Actions");
  await wait(300);
  c.ok("open", await c.shown(0, "Rename"));
  await c.key("ArrowDown");
  const first = await c.focused();
  await c.key("End");
  c.is("End", await c.focused(), "Archive");
  await c.key("Home");
  c.is("Home", await c.focused(), "Rename");
  await c.key("ArrowDown");
  c.is("ArrowDown", await c.focused(), "Duplicate");
  await c.key("Enter");
  await wait(500);
  c.ok("closed", !(await c.shown(0, "Rename")));
  c.ok("picked", (await c.state(0)).includes("last: Duplicate"), await c.state(0));
  c.is("focus", await c.focused(), "Actions ▾");
  c.ok("the first arrow on an item", ["Rename", "Duplicate"].includes(first), first);
});
check("menu", "from its button by the keys: Enter opens it on its first item, Esc gives the focus back", async (c) => {
  await c.q(`Q.el(0, "Actions").focus()`);
  await c.key("Enter");
  await wait(300);
  c.ok("open", await c.shown(0, "Rename"));
  c.is("focus", await c.focused(), "Rename");
  await c.key("Escape");
  await wait(500);
  c.ok("closed", !(await c.shown(0, "Rename")));
  c.is("focus", await c.focused(), "Actions ▾");
});
check("menu", "from its button, Space opens it on its first item too; Tab shows a focus ring", async (c) => {
  await c.q(`Q.el(0, "Actions").focus()`);
  await c.key(" ");
  await wait(300);
  c.ok("open", await c.shown(0, "Rename"));
  c.is("focus", await c.focused(), "Rename");
  await c.key("Escape");
  await wait(500);
  c.is("focus back", await c.focused(), "Actions ▾");
  // the next stop by Tab: :focus-visible, and a ring the reader sees
  await c.key("Tab");
  const ring = await c.q<any>(`(() => { const e = document.activeElement, s = getComputedStyle(e); return { on: Q.name(e), visible: e.matches(":focus-visible"), outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0, shadow: s.boxShadow !== "none" }; })()`);
  c.ok("focus-visible", ring.visible, ring);
  c.ok("a ring drawn", ring.outline || ring.shadow, ring);
});
check("menu", "a disabled item is skipped", async (c) => {
  await c.q(`Q.el(1, "Account").focus()`);
  await c.key("Enter");
  await wait(300);
  await c.key("ArrowDown");
  await c.key("ArrowDown");
  c.is("after Settings", await c.focused(), "Sign out");
});
check("menu", "a submenu: ArrowRight opens it on its first item, ArrowLeft closes it", async (c) => {
  await c.q(`Q.el(3, "More").focus()`);
  await c.key("Enter");
  await wait(300);
  await c.key("ArrowDown");
  c.is("on Share", await c.focused(), "Share ▸");
  await c.key("ArrowRight");
  await wait(300);
  c.ok("submenu open", await c.shown(3, "Email"));
  c.is("focus", await c.focused(), "Email");
  const [item, sub] = await c.q<any[]>(`[Q.box(Q.el(3, "Share")), Q.box(Q.el(3, "Email").parentElement)]`);
  c.ok("beside its item", sub.left >= item.right - 8, { item, sub });
  await c.key("ArrowLeft");
  await wait(400);
  c.ok("submenu closed", !(await c.shown(3, "Email")));
  c.ok("menu open", await c.shown(3, "Duplicate"));
  c.is("focus", await c.focused(), "Share ▸");
  await c.key("Escape");
  await wait(400);
});
check("menu", "a submenu by the pointer: hovering its item opens it, a click on an item picks and closes all", async (c) => {
  await c.click(3, "More");
  await wait(300);
  await c.hover(3, "Share");
  await wait(600);
  c.ok("submenu open", await c.shown(3, "Email"));
  await c.click(3, "Copy link");
  await wait(500);
  c.ok("all closed", !(await c.shown(3, "Email")) && !(await c.shown(3, "Duplicate")));
  c.ok("picked", (await c.state(3)).includes("last: Copy link"), await c.state(3));
});
check("menu", "a menubar: ArrowRight goes to the next menu, open", async (c) => {
  await c.click(4, "File");
  await wait(300);
  c.ok("File open", await c.shown(4, "New"));
  await c.key("ArrowRight");
  await wait(400);
  c.ok("File closed", !(await c.shown(4, "New")));
  c.ok("Edit open", await c.shown(4, "Undo"));
  await c.key("Escape");
  await wait(400);
  c.is("focus", await c.focused(), "Edit");
});
check("menu", "a context menu: opened where the pointer was, Esc closes it", async (c) => {
  const a = await c.at(5, "Right click here");
  const x = a.x - 40, y = a.y + 5;
  await c.d.click(x, y, 2);
  await wait(400);
  c.ok("open", await c.shown(5, "Rename"));
  const m = await c.q(`Q.box(Q.el(5, "Rename").parentElement)`);
  c.ok("at the pointer", Math.abs(m.left - x) < 12 && Math.abs(m.top - y) < 12, { pointer: { x, y }, menu: m });
  c.is("focus", await c.focused(), "Rename");
  await c.key("Escape");
  await wait(500);
  c.ok("closed", !(await c.shown(5, "Rename")));
});

// ---------------------------------------------------------------- tooltip
check("tooltip", "hover shows it above its button after a wait; the next one at once", async (c) => {
  await c.hover(0, "Bold");
  await wait(100);
  c.ok("not yet", !(await c.shown(0, "Bold (Ctrl+B)")));
  await wait(1200);
  c.ok("shown", await c.shown(0, "Bold (Ctrl+B)"));
  const [b, t] = await c.q<any[]>(`[Q.box(Q.el(0, "Bold")), Q.box(Q.el(0, "Bold (Ctrl+B)"))]`);
  c.ok("above its button (anchor positioning)", t.bottom <= b.top + 1 && b.top - t.bottom < 20 && t.right > b.left && t.left < b.right, { button: b, tip: t });
  await c.hover(0, "Italic");
  await wait(150);
  c.ok("the next at once", await c.shown(0, "Italic (Ctrl+I)"));
  c.ok("the first hidden", !(await c.shown(0, "Bold (Ctrl+B)")));
  const [i, t2] = await c.q<any[]>(`[Q.box(Q.el(0, "Italic")), Q.box(Q.el(0, "Italic (Ctrl+I)"))]`);
  c.ok("above its own button", t2.bottom <= i.top + 1 && t2.right > i.left && t2.left < i.right, { button: i, tip: t2 });
  await c.key("Escape");
  await wait(300);
  c.ok("Esc hides it", !(await c.shown(0, "Italic (Ctrl+I)")));
});
check("tooltip", "keyboard focus shows it", async (c) => {
  await c.d.move(5, 5);
  await c.q(`Q.el(1, "Publish").scrollIntoView({ block: "center" })`);
  await c.q(`(Q.el(0, "Link").focus(), true)`);
  for (let i = 0; i < 8 && (await c.focused()) !== "Publish"; i++) await c.key("Tab");
  await wait(400);
  c.is("focus", await c.focused(), "Publish");
  c.ok("shown", await c.shown(1, "Everyone"));
  await c.key("Escape");
});

// ---------------------------------------------------------------- toast
check("toast", "shown, then dismissed by its button", async (c) => {
  await c.click(0, "Save");
  await wait(400);
  c.ok("shown", await c.q(`[...Q.demo(0).querySelectorAll("li")].some((l) => l.textContent.startsWith("Saved") && l.getBoundingClientRect().height > 0)`));
  await c.click(0, "Dismiss");
  await wait(800);
  c.is("gone", await c.q(`Q.demo(0).querySelectorAll("li").length`), 0);
});

// ---------------------------------------------------------------- tabs
check("tabs", "a click selects; the arrows select and focus, round the end; Tab goes to the panel", async (c) => {
  await c.click(0, "Password");
  await wait(100);
  c.is("signal", await c.state(0), `tab.value = "password"`);
  c.ok("its panel only", await c.q(`[...Q.demo(0).querySelectorAll("[role=tabpanel]")].map((p) => !p.hidden).join() === "false,true,false"`));
  await c.key("ArrowRight");
  await c.key("ArrowRight");
  await wait(100);
  c.is("round the end", await c.focused(), "Account");
  c.is("selected", await c.state(0), `tab.value = "account"`);
  await c.key("Tab");
  c.is("Tab to the panel", await c.focused(), "Your name, email and photo.");
});
check("tabs", "vertical: ArrowDown; a disabled tab skipped", async (c) => {
  await c.click(2, "General");
  await c.key("ArrowDown");
  await wait(100);
  c.is("vertical", await c.state(2), `side.value = "privacy"`);
  await c.click(4, "Shipping");
  await c.key("ArrowRight");
  await wait(100);
  c.is("disabled skipped", await c.state(4), `step.value = "cart"`);
});

// ---------------------------------------------------------------- toggle, toolbar, accordion
check("toggle", "pressed alone, one of a group, several of a group", async (c) => {
  await c.click(0, "Bold");
  await c.click(0, "Center");
  await c.click(0, "Right");
  await c.click(0, "I");
  await c.click(0, "U");
  await wait(100);
  c.is("signal", await c.state(0), `bold.value = true · align.value = "right" · marks.value = ["bold","italic","underline"]`);
  c.is("aria-pressed", await c.q(`Q.el(0, "Bold").getAttribute("aria-pressed")`), "true");
});
check("toolbar", "one stop in Tab, the arrows move the focus, Home and End", async (c) => {
  await c.click(0, "Italic");
  await c.key("ArrowRight");
  c.is("ArrowRight", await c.focused(), "Left");
  await c.key("End");
  c.is("End", await c.focused(), "Zoom in");
  await c.key("Home");
  c.is("Home", await c.focused(), "Bold");
  await c.key("Enter");
  await wait(100);
  c.ok("Enter presses", (await c.state(0)).startsWith("bold.value = true"), await c.state(0));
});
check("accordion", "one open at a time; Enter on a summary", async (c) => {
  await c.click(0, "Returns");
  await wait(200);
  c.is("signal", await c.state(0), `faq.value = "returns"`);
  c.is("open", await c.q(`[...Q.demo(0).querySelectorAll("details")].map((d) => d.open).join()`), "false,true,false");
  await c.key("Tab");
  await c.key("Enter");
  await wait(200);
  c.is("Enter on the next", await c.state(0), `faq.value = "warranty"`);
});

// ---------------------------------------------------------------- combobox, listbox
check("combobox", "typing filters, the arrows move the active option, Enter picks", async (c) => {
  await c.click(0, "Fruit");
  await c.d.type("an");
  await wait(200);
  const n = await c.q<number>(`Q.demo(0).querySelectorAll("li").length`);
  c.ok("filtered", n > 0 && n < 10, n);
  await c.key("ArrowDown");
  await wait(100);
  const s = await c.state(0);
  c.ok("an active option", /active.value = "\w+"/.test(s), s);
  c.ok("aria-activedescendant", await c.q(`!!Q.el(0, "Fruit").getAttribute("aria-activedescendant")`));
  await c.key("Enter");
  await wait(100);
  c.ok("chosen", (await c.state(0)).includes("chosen:"), await c.state(0));
});
check("listbox", "a select: opens on its option, the arrows and Enter pick, closed with the focus back", async (c) => {
  const before = await c.state(0);
  await c.click(0, "Pick a fruit");
  await wait(300);
  c.ok("open", await c.q(`Q.demo(0).querySelector("ul").matches(":popover-open")`));
  c.ok("focus in it", await c.q(`Q.demo(0).querySelector("ul").contains(document.activeElement)`), await c.focused());
  await c.key("ArrowDown");
  await c.key("Enter");
  await wait(500);
  c.ok("closed", !(await c.q(`Q.demo(0).querySelector("ul").matches(":popover-open")`)));
  c.ok("picked another", (await c.state(0)) !== before, await c.state(0));
  c.ok("focus on its button", await c.q(`document.activeElement === Q.demo(0).querySelector("button")`), await c.focused());
});
check("listbox", "a select: Space picks too", async (c) => {
  const before = await c.state(0);
  await c.click(0, "Pick a fruit");
  await wait(300);
  await c.key("ArrowDown");
  await c.key(" ");
  await wait(500);
  c.ok("closed", !(await c.q(`Q.demo(0).querySelector("ul").matches(":popover-open")`)));
  c.ok("picked another", (await c.state(0)) !== before, await c.state(0));
});
check("listbox", "a select with an exit, closed by a click in a field: the field has the focus and what is typed (#611)", async (c) => {
  // (the demo's list has no exit of its own, and its page no field)
  await c.q(`(document.head.append(Object.assign(document.createElement("style"), { textContent: ".select-list { transition: opacity .4s, display .4s allow-discrete, overlay .4s allow-discrete } .select-list[data-closing] { opacity: 0 }" })), Q.demo(0).prepend(Object.assign(document.createElement("input"), { placeholder: "A field" })), true)`);
  await c.click(0, "Pick a fruit");
  await wait(300);
  await c.click(0, "A field");
  await wait(100);
  const list = `Q.demo(0).querySelector("ul")`;
  c.ok("its exit playing", await c.q(`${list}.matches("[data-closing]:popover-open")`));
  c.is("focus", await c.focused(), "A field");
  const before = await c.state(0);
  await c.key("b");
  await wait(600);
  c.ok("closed", !(await c.q(`${list}.matches(":popover-open")`)));
  c.is("typed", await c.q(`document.activeElement.value`), "b");
  c.is("signal", await c.state(0), before);
});
check("listbox", "a list: the arrows select", async (c) => {
  await c.click(1, "Small");
  await c.key("ArrowDown");
  await wait(100);
  c.is("signal", await c.state(1), `size.value = "m"`);
});

// ---------------------------------------------------------------- every other demo, and every exit
const dialog = (i: number, n = 0) => `Q.demo(${i}).querySelectorAll("dialog")[${n}]`;
check("dialog", "its exit plays on Esc and on its button", async (c) => {
  await c.q(`Q.watch(${dialog(0)})`);
  await c.click(0, "Edit profile");
  await wait(400);
  await c.key("Escape");
  await wait(600);
  await c.click(0, "Edit profile");
  await wait(400);
  await c.click(0, "Cancel");
  await wait(600);
  c.ok("closed", !(await c.q(`${dialog(0)}.open`)));
  await c.played("its exits played", dialog(0));
});
// a spinner in it (#600): an animation with no end, not its exit's
const spin = (el: string) => `(${el}.append(Object.assign(document.createElement("i"), { textContent: "◌" })), ${el}.lastChild.animate([{ rotate: "0deg" }, { rotate: "360deg" }], { duration: 1000, iterations: Infinity }), true)`;
check("dialog", "with a spinner in it: its button closes it, its exit played (#600)", async (c) => {
  await c.q(`Q.watch(${dialog(0)})`);
  await c.click(0, "Edit profile");
  await wait(400);
  await c.q(spin(dialog(0)));
  await wait(100);
  await c.click(0, "Cancel");
  await wait(600);
  c.ok("closed", !(await c.q(`${dialog(0)}.open`)));
  await c.played("its exit played", dialog(0));
});
check("popover", "with a spinner in it: Esc closes it, its exit played (#600)", async (c) => {
  await c.q(`Q.watch(Q.el(0, "A popover"))`);
  await c.click(0, "What is this?");
  await wait(400);
  await c.q(spin(`Q.el(0, "A popover")`));
  await wait(100);
  await c.key("Escape");
  await wait(600);
  c.ok("closed", !(await c.shown(0, "A popover")));
  await c.played("its exit played", `Q.el(0, "A popover")`);
});
check("toast", "with a spinner in it: dismissed, it goes once its exit played (#600)", async (c) => {
  await c.click(0, "Go offline");
  await wait(400);
  await c.q(`Q.watch(window.$t = Q.demo(0).querySelector(".toasts li"), "data-leaving")`);
  await c.q(spin("$t"));
  await wait(100);
  await c.click(0, "Dismiss");
  await wait(700);
  c.ok("gone", !(await c.q(`$t.isConnected`)));
  await c.played("its exit played", "$t");
});
// closed before its entry has ended (#600): from the page, as soon as the entry is under way. How each
// animation of its exit ended: "fulfilled", or "rejected" when it was cut, the element hidden before
// (Q.watch counts those that start: a cut exit has them too)
const early = (open: string, el: string, close: string, attr: string) => `(async () => {
  ${open}.click();
  for (let i = 0; i < 60; i++) {
    await new Promise(requestAnimationFrame);
    const e = (window.$early = ${el});
    if (!e?.getAnimations().some((a) => a.playState === "running" && a.currentTime > 20)) continue;
    const exit = new Promise((r) => {
      new MutationObserver(() => r(e.getAnimations({ subtree: true }))).observe(e, { attributeFilter: ["${attr}"] });
      setTimeout(r, 1000, []);
    });
    ${close}.click();
    return (await Promise.allSettled((await exit).map((a) => a.finished))).map((x) => x.status);
  }
  return ["never under way"];
})()`;
for (const [page, open, el, close, attr] of [
  ["dialog", `Q.el(0, "Edit profile")`, dialog(0), `Q.el(0, "Cancel")`, "data-closing"],
  ["popover", `Q.el(0, "What is this?")`, `Q.el(0, "A popover").closest("[popover]")`, `Q.el(0, "What is this?")`, "data-closing"],
  ["toast", `Q.el(0, "Go offline")`, `Q.demo(0).querySelector(".toasts li")`, `Q.el(0, "Dismiss")`, "data-leaving"],
] as const)
  check(page, "closed while it still opens: its exit plays to its end (#600)", async (c) => {
    const ends = await c.q<string[]>(early(open, el, close, attr));
    c.ok("its exit's animations played to their end", ends.length > 0 && ends.every((e) => e === "fulfilled"), ends);
    await wait(100);
    c.ok("gone", await c.q(`!$early.isConnected || !Q.shown($early)`));
  });
check("dialog", "one signal, two dialogs: each button opens its own", async (c) => {
  await c.click(1, "Delete…");
  await wait(400);
  c.is("open", await c.q(`[${dialog(1, 0)}.open, ${dialog(1, 1)}.open]`), [false, true]);
  c.is("signal", await c.state(1), `which.value = "delete"`);
  await c.click(1, "Keep it");
  await wait(500);
  await c.click(1, "Profile");
  await wait(400);
  c.is("the other", await c.q(`[${dialog(1, 0)}.open, ${dialog(1, 1)}.open]`), [true, false]);
  await c.key("Escape");
  await wait(500);
  c.is("signal", await c.state(1), "which.value = null");
});
check("dialog", "opened by data: its content is the signal's, Close clears it", async (c) => {
  await c.click(2, "Alan Turing");
  await wait(400);
  c.ok("open", await c.q(`${dialog(2)}.open`));
  c.ok("its content", (await c.q<string>(`${dialog(2)}.textContent`)).includes("Alan Turing"));
  await c.click(2, "Close");
  await wait(500);
  c.ok("closed", !(await c.q(`${dialog(2)}.open`)));
  c.is("signal", await c.state(2), "person.value = null");
});
check("dialog", "a drawer at the right edge; Close closes it", async (c) => {
  await c.click(4, "Menu");
  await wait(500);
  const r = await c.q(`Q.box(${dialog(4)})`);
  const w = await c.q<number>(`document.documentElement.clientWidth`);
  c.ok("at the right edge", Math.abs(r.right - w) < 2 && r.top < 2, { box: r, width: w });
  await c.click(4, "Close");
  await wait(600);
  c.ok("closed", !(await c.q(`${dialog(4)}.open`)));
});
check("dialog", "enter and leave in JavaScript (Web Animations): both play", async (c) => {
  await c.q(`Q.watch(${dialog(5)})`);
  await c.click(5, "Open");
  await wait(50);
  c.ok("its enter playing", (await c.q<number>(`${dialog(5)}.getAnimations().length`)) > 0);
  await wait(800);
  await c.click(5, "Close");
  await wait(1000);
  c.ok("closed", !(await c.q(`${dialog(5)}.open`)));
  await c.played("its leave played", dialog(5));
});

check("menu", "its exit plays on Esc, on an item chosen and on a click outside", async (c) => {
  const menu = `Q.el(0, "Rename").parentElement`;
  await c.q(`Q.watch(${menu})`);
  for (const close of [() => c.key("Escape"), () => c.click(0, "Rename"), () => c.outside()]) {
    await c.click(0, "Actions");
    await wait(400);
    await close();
    await wait(500);
  }
  c.ok("closed", !(await c.shown(0, "Rename")));
  await c.played("its exits played", menu);
  c.is("three exits", (await c.q<number[]>(`${menu}.$exits`)).length, 3);
});
check("menu", "a link is an item: Enter follows it and closes the menu", async (c) => {
  await c.q(`Q.el(1, "Account").focus()`);
  await c.key("Enter");
  await wait(300);
  c.is("on Profile", await c.focused(), "Profile");
  await c.key("Enter");
  await wait(500);
  c.ok("followed", (await c.q<string>(`location.hash`)) === "#links-and-a-disabled-item", await c.q(`location.hash`));
  c.ok("closed", !(await c.shown(1, "Profile")));
});
check("menu", "a toggle in a menu is a checkbox: it stays open, checked", async (c) => {
  await c.click(2, "View");
  await wait(300);
  c.is("role", await c.q(`Q.el(2, "Search").getAttribute("role")`), "menuitemcheckbox");
  await c.click(2, "Search");
  await wait(300);
  c.ok("still open", await c.shown(2, "Search"));
  c.is("checked", await c.q(`Q.el(2, "Search").getAttribute("aria-checked")`), "true");
  c.is("signal", await c.state(2), `panels.value = ["files","search"]`);
});

check("tooltip", "the pointer moving onto the tip keeps it; leaving both hides it", async (c) => {
  await c.hover(0, "Bold");
  await wait(1300);
  c.ok("shown", await c.shown(0, "Bold (Ctrl+B)"));
  await c.hover(0, "Bold (Ctrl+B)");
  await wait(400);
  c.ok("kept on the tip", await c.shown(0, "Bold (Ctrl+B)"));
  await c.d.move(5, 5);
  await wait(500);
  c.ok("hidden", !(await c.shown(0, "Bold (Ctrl+B)")));
});

check("toast", "it leaves by itself after its time, its leave played; the pointer on it holds it", async (c) => {
  await c.click(0, "Save");
  await wait(300);
  await c.q(`Q.watch(Q.demo(0).querySelector("li"), "data-leaving")`);
  await c.q(`(window.$t = Q.demo(0).querySelector("li"), true)`);
  await c.hover(0, "Saved");
  await wait(5000);
  c.ok("held while the pointer is on it", await c.q(`$t.isConnected`));
  await c.d.move(5, 5);
  await wait(5000);
  c.ok("gone", !(await c.q(`$t.isConnected`)));
  await c.played("its leave played", `$t`);
});
check("toast", "dismissed, the pointer off it while its exit plays: the next one is still held while hovered, and goes after (#622)", async (c) => {
  await c.click(0, "Save");
  await wait(400);
  await c.click(0, "Dismiss");
  await wait(50);
  c.ok("its exit playing", await c.q(`!!Q.demo(0).querySelector("li[data-leaving]")`));
  await c.d.move(5, 5);
  await wait(600);
  await c.click(0, "Save");
  await wait(300);
  await c.q(`(window.$t = Q.demo(0).querySelector("li"), true)`);
  await c.hover(0, "Saved");
  await wait(5000);
  c.ok("held while the pointer is on it", await c.q(`$t.isConnected`));
  await c.d.move(5, 5);
  await wait(5000);
  c.ok("gone", !(await c.q(`$t.isConnected`)));
});
check("toast", "Undo dismisses it; one without a time stays", async (c) => {
  await c.click(0, "Delete");
  await c.click(0, "Go offline");
  await wait(400);
  c.is("two", await c.q(`Q.demo(0).querySelectorAll("li").length`), 2);
  await c.click(0, "Undo");
  await wait(800);
  c.is("Undo dismissed its own", await c.q(`[...Q.demo(0).querySelectorAll("li")].map((l) => l.firstChild.textContent.trim())`), ["You are offline"]);
  await wait(6500);
  c.is("the offline one stays", await c.q(`Q.demo(0).querySelectorAll("li").length`), 1);
});
check("toast", "the focus on its Undo holds it past its time; gone once the focus leaves", async (c) => {
  await c.click(0, "Delete");
  await wait(300);
  await c.q(`(window.$t = Q.demo(0).querySelector("li"), Q.el(0, "Undo").focus(), true)`);
  c.is("focus", await c.focused(), "Undo");
  await wait(7000);
  c.ok("held (6 s) while it has the focus", await c.q(`$t.isConnected`));
  await c.q(`(Q.el(0, "Save").focus(), true)`);
  await wait(7000);
  c.ok("gone", !(await c.q(`$t.isConnected`)));
});

check("tabs", "tabs in a list; a tab added is a tab, its panel tied", async (c) => {
  await c.click(3, "Yearly");
  await wait(100);
  c.is("in a list", await c.state(3), `plan.value = "yearly"`);
  c.is("its panel", await c.q(`[...Q.demo(3).querySelectorAll("[role=tabpanel]")].map((p) => !p.hidden).join()`), "false,true");
  const before = await c.q<number>(`Q.demo(5).querySelectorAll("[role=tab]").length`);
  await c.click(5, "Add a file");
  await wait(200);
  const tabs = await c.q<string[]>(`[...Q.demo(5).querySelectorAll("[role=tab]")].map((t) => t.textContent.trim())`);
  c.is("one more tab", tabs.length, before + 1);
  await c.click(5, tabs.at(-1)!);
  await wait(100);
  c.is("its panel shown", await c.q(`[...Q.demo(5).querySelectorAll("[role=tabpanel]")].filter((p) => !p.hidden).length`), 1);
  c.ok("selected", (await c.q<string>(`Q.demo(5).querySelector("[aria-selected=true]").textContent`)).trim() === tabs.at(-1));
});

check("accordion", "several open at once; one alone; opened from outside", async (c) => {
  // Shipping open as it starts
  await c.click(1, "Returns");
  await wait(200);
  c.is("several", await c.q(`[...Q.demo(1).querySelectorAll("details")].map((d) => d.open).join()`), "true,true");
  c.is("their signal", await c.state(1), `many.value = ["shipping","returns"]`);
  await c.click(3, "Show more");
  await wait(200);
  c.is("alone", await c.state(3), "more.value = true");
  await c.click(2, "How long is the warranty?");
  await wait(200);
  c.is("from outside", await c.q(`[...Q.demo(0).querySelectorAll("details")].map((d) => d.open).join()`), "false,false,true");
});

check("combobox", "options in groups: the arrows go through them all", async (c) => {
  await c.click(1, "Food");
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) await c.key("ArrowDown"), seen.push(await c.state(1));
  c.is("through the groups", seen, [`food.value = "leek"`, `food.value = "fig"`, `food.value = "kiwi"`]);
});

check("listbox", "letters typed go to the option they start", async (c) => {
  await c.click(1, "Small");
  await c.key("l");
  await wait(100);
  c.is("l", await c.state(1), `size.value = "l"`);
  await wait(600);
  await c.key("m");
  await wait(100);
  c.is("m", await c.state(1), `size.value = "m"`);
});

check("index", "the toggle of the overview", async (c) => {
  await c.click(0, "L");
  await wait(100);
  c.is("signal", await c.state(0), `size.value = "l"`);
});

// ---------------------------------------------------------------- run
const only = arg("only")?.split(",");
const which = arg("browser");
const browsers = which ? [which] : ["chromium", "firefox"];

const base = await docs(3931);

const list = checks.filter((k) => !only || only.includes(k.page));
const results: Record<string, Record<string, string[]>> = {};
const names: string[] = [];
for (const b of browsers) {
  const d = await drive(b);
  names.push(d.name);
  console.log(`\n${d.name}`);
  for (const k of list) {
    const fails: string[] = [];
    await d.navigate(`${base}/components${k.page === "index" ? "" : `/${k.page}`}`);
    await d.eval(`(${HELPERS}, true)`);
    // the page's own scripts in place (components set up in a microtask, the fonts)
    await wait(400);
    const c: Ctx = {
      d,
      at: (i, t) => d.eval(`Q.at(Q.el(${i}, ${JSON.stringify(t)}))`),
      async click(i, t, button) {
        const p = await c.at(i, t);
        await d.click(p.x, p.y, button);
      },
      async hover(i, t) {
        const p = await c.at(i, t);
        await d.move(p.x, p.y);
      },
      key: async (k, m) => void (await d.key(k, m)),
      async played(what, el) {
        const exits = await d.eval<number[]>(`${el}.$exits`);
        c.ok(what, exits.length > 0 && exits.every((n) => n > 0), exits);
      },
      state: (i) => d.eval(`Q.state(${i})`),
      focused: () => d.eval(`Q.focused()`),
      shown: (i, t) => d.eval(`Q.shown(Q.el(${i}, ${JSON.stringify(t)}))`),
      q: (e) => d.eval(e),
      outside: async () => void (await d.click(8, 450)),
      is: (what, got, want) => void (JSON.stringify(got) !== JSON.stringify(want) && fails.push(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)),
      ok: (what, cond, saw) => void (!cond && fails.push(saw === undefined ? what : `${what} (${JSON.stringify(saw)})`)),
    };
    try {
      await k.run(c);
    } catch (e) {
      fails.push(`threw: ${(e as Error).message}`);
    }
    // anything that went wrong in the page meanwhile: an exception, a console error, a request that failed
    fails.push(...d.errors.map((e) => `page: ${e}`));
    ((results[`${k.page}: ${k.name}`] ??= {})[d.name] = fails);
    console.log(`  ${fails.length ? "✗" : "✓"} ${k.page}: ${k.name}${fails.map((f) => `\n      ${f}`).join("")}`);
  }
  await d.close();
}

if (names.length > 1) {
  const differ = Object.entries(results).filter(([, r]) => names.some((n) => (r[n]?.length ?? 0) !== (r[names[0]!]?.length ?? 0)));
  console.log(`\n${list.length} checks; ${differ.length} where ${names.join(" and ")} differ${differ.length ? ":" : ""}`);
  for (const [k, r] of differ) console.log(`  ${k}\n${names.map((n) => `    ${n}: ${r[n]!.length ? r[n]!.join("; ") : "ok"}`).join("\n")}`);
}
// a check failed in some browser: exit 1, for CI
process.exit(Object.values(results).some((r) => Object.values(r).some((f) => f.length)) ? 1 : 0);

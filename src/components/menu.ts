// menu (compiled, see GUIDELINES.md, "Components"): a popover of actions, open while its signal holds its
// `value`; `opens` on its button. fk gives the roles, the keys (↑ ↓ Home End, a letter), the focus on its
// first item, and the close once an item is chosen; a `toggle` in it is a checkbox of the menu's. A menu
// written in a menu, opened by one of its items, is a submenu: → opens it, ← and Esc close it, the
// pointer resting on its item opens it, and an item chosen in it closes every menu it is in.
import { $popover, backOf } from "./popup";
import { across, click, later, off, on, reachable, tied, unsent, type State } from "./shared";

type Menu = HTMLElement & { $r?: HTMLElement; $i?: () => HTMLElement[]; $q?: boolean; $f?: () => void; $p?: () => void };

/** Open, not closing (its exit playing, #98). */
export const open = ":popover-open:not([data-closing])";

/** A submenu's item: its submenu, opened or not (the platform's invoker of a menu; another popover is no submenu). */
const subOf = (i: Element | null) => {
  const m = (i as HTMLButtonElement | null)?.popoverTargetElement as Menu | null | undefined;
  return m?.getAttribute("role") === "menu" ? m : null;
};

/** `menu={signal}` (compiled): a menu while the signal holds its `value` (is truthy, with none). */
export function $menu(el: Menu, s: State, value?: unknown) {
  if (tied(el, "menu")) return;
  if (!el.hasAttribute("role")) el.setAttribute("role", "menu");
  $popover(el, s, value);
  // its own items, not a menu's or a dialog's in it: each given its role and out of the Tab order (one added while it
  // is open too); the keys move through those not disabled
  const own = () => [...el.querySelectorAll<HTMLElement>("button,a[href],[role^=menuitem]")].filter((i) => i.closest("[role=menu],dialog") === el);
  // which of them send a form (see unsent): one in this menu, or in the menu it is a submenu of (once it is in it)
  const forms = () => {
    let top: Element = el;
    for (let p: Element | null | undefined = el; p?.getAttribute("role") === "menu"; p = p.parentElement?.closest("[popover],dialog")) top = p;
    for (const i of own()) unsent(i, top);
  };
  const prepare = () => {
    later(forms);
    for (const i of own()) {
      i.tabIndex = -1;
      if (i.hasAttribute("role")) continue;
      const pressed = i.getAttribute("aria-pressed");
      i.setAttribute("role", pressed === null ? "menuitem" : "menuitemcheckbox");
      if (pressed !== null) i.setAttribute("aria-checked", pressed), i.removeAttribute("aria-pressed");
    }
  };
  // the pointer resting on an item (a mouse's, a pen's): its submenu opens, another's closes; a moment
  // later, so the pointer can cross the items on its way into the submenu (none once it closed)
  let rest: ReturnType<typeof setTimeout> | undefined;
  /** the item under the pointer as it last moved */
  let over: Element | null | undefined;
  const items = (el.$i = () => own().filter((i) => !i.matches(":disabled") && i.getAttribute("aria-disabled") !== "true" && reachable(i)));
  prepare();
  // an item disabled while it has the focus (a toggle being saved): the browser gives the focus to <body>
  // (Chrome before this is called, Firefox after), where no key gets to the menu. The menu takes it, and the
  // keys go on from that item (#706)
  // The item gone with the focus (the list fetched again), or none yet as it opened: the menu takes it too, and
  // once there are items, the one in its place (#648)
  let was: HTMLElement | undefined;
  let place = 0;
  el.addEventListener("focusin", (e) => {
    const i = own().indexOf(e.target as HTMLElement);
    if (i >= 0) (was = e.target as HTMLElement), (place = i);
  });
  const take = () => ((el.tabIndex = -1), el.focus({ preventScroll: true }));
  const give = () => {
    const mine = own();
    const all = items();
    all.length > 0 ? (all.find((i) => mine.indexOf(i) >= place) ?? all.at(-1)!).focus() : take();
  };
  new MutationObserver(() => {
    prepare();
    const a = document.activeElement;
    if ((a !== el && a !== was && a !== document.body) || !el.matches(open)) return;
    if (!own().includes(was!)) give();
    else if (a !== el && was!.matches(":disabled")) take();
  }).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  // opened: the focus on its first item, unless the pointer opened it as a submenu (the focus stays);
  // closed with the focus still in it (a submenu the pointer left, one hidden by code), back on the
  // button that opened it; a click outside leaves it where it went
  el.$f = () => {
    was = undefined;
    place = 0;
    el.$q ? (el.$q = false) : give();
  };
  el.addEventListener("toggle", (e) => {
    const a = document.activeElement;
    // (shown again for its exit, #98: not opened, the focus left where it is)
    if ((e as ToggleEvent).newState === "open") el.hasAttribute("data-closing") || el.$f!();
    // (a submenu the pointer was about to open stays closed: an item chosen meanwhile)
    else if ((clearTimeout(rest), (over = undefined), (el.$q = false), a && el.contains(a))) backOf(el)?.focus();
  });
  el.addEventListener("keydown", (e) => {
    const k = e.key;
    // a dialog's keys, written in it, are the dialog's (#718)
    const d = (e.target as Element).closest("dialog");
    if (d && el.contains(d)) return;
    // Tab, from it or a submenu: every menu it is in closes
    if (k === "Tab") return on(s, value, false) && off(s, value);
    // a submenu's keys are its own
    if ((e.target as Element).closest("[role=menu]") !== el) return;
    const all = items();
    const n = all.length;
    const a = document.activeElement as HTMLElement;
    const at = a === el && was ? was : a;
    let i = all.indexOf(at);
    // the focus on a disabled item (a tap's): the keys go on from where it is, among the others
    if (i < 0 && el.contains(a)) {
      const mine = own();
      const p = mine.indexOf(at);
      const before = all.filter((x) => mine.indexOf(x) < p).length;
      i = k === "ArrowUp" ? before : before - 1;
    }
    const sub = subOf(at);
    // (in a right-to-left page a submenu is at the left: ← opens it, → closes it)
    const [into, back] = across(el);
    // → on a submenu's item: it opens (its first item focused), or the focus goes in
    // (one whose exit plays is opened again)
    if (k === into && sub) return e.preventDefault(), sub.matches(open) ? sub.$i?.()[0]?.focus() : at.click();
    // ← in a submenu: it closes, the focus back on its item
    if (k === back && el.parentElement?.closest("[role=menu]")) return e.preventDefault(), on(s, value, false) && off(s, value), backOf(el)?.focus();
    let to =
      k === "ArrowDown" ? (i + 1) % n : k === "ArrowUp" ? (i - 1 + n) % n : k === "Home" ? 0 : k === "End" ? n && n - 1 : -1;
    // a letter: the next item it starts (with Ctrl, Meta or Alt: the page's shortcut, as a listbox leaves it)
    if (k.length === 1 && k !== " " && !e.ctrlKey && !e.metaKey && !e.altKey)
      for (let j = 1; j <= n && to < 0; j++)
        if (all[(i + j) % n]!.textContent!.trim().toLowerCase().startsWith(k.toLowerCase())) to = (i + j) % n;
    if (to < 0) return;
    e.preventDefault();
    all[to]?.focus();
  });
  el.addEventListener("pointerleave", () => (over = undefined));
  // (its moves: a pointerover comes to a pointer that is still too, as a submenu closes over its item. ← and
  // Esc in it closed it, and it opened again, #684)
  el.addEventListener("pointermove", (e) => {
    const t = e.target as Element;
    if (e.pointerType === "touch") return;
    // (in a submenu: it got there, whatever items it crossed, #685)
    if (t.closest("[role=menu]") !== el) return (over = undefined), clearTimeout(rest);
    const item = t.closest("[role^=menuitem]");
    if (item === over) return;
    over = item;
    if (!item) return;
    clearTimeout(rest);
    rest = setTimeout(() => {
      const m = subOf(item);
      // its submenu shown (another of this menu's closes, as the platform closes any auto popover not
      // its own), or the one open closed
      // (one whose exit plays opened again, without a click: none of the item's own)
      if (el.matches(open))
        m
          ? m.matches(open) || item.matches(":disabled") || ((m.$q = true), m.hasAttribute("data-closing") ? m.$p!() : m.showPopover({ source: item as HTMLElement }), (m.$r = item as HTMLElement))
          : el.querySelector<HTMLElement>(`[role=menu]${open}`)?.hidePopover();
    }, 150);
  });

  // an item chosen, in it or a submenu: it closes (a checkbox's stays, a submenu's item opens its
  // submenu; a disabled one is not chosen, #104)
  click(el, (e) => {
    const item = (e.target as Element).closest("[role^=menuitem]");
    if (!item || !el.contains(item) || subOf(item) || item.getAttribute("role") === "menuitemcheckbox" || item.getAttribute("aria-disabled") === "true") return;
    const close = () => on(s, value, false) && off(s, value);
    // a dialog written in it, that this item opened: hidden with the menu, it would be open unseen. The menu
    // stays under it, and closes once it has (#718)
    const wait = () => {
      const d = el.querySelector("dialog:modal");
      d ? d.addEventListener("close", close, { once: true }) : close();
    };
    // (one behind a condition was made just now, and is shown in a microtask: see $modal)
    el.querySelector("dialog:not(:modal)") ? queueMicrotask(wait) : wait();
  });
}

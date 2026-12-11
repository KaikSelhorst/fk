// menu (compiled, see GUIDELINES.md, "Components"): a popover of actions, open while its signal holds its
// `value`; `opens` on its button. fk gives the roles, the keys (↑ ↓ Home End, a letter), the focus on its
// first item, and the close once an item is chosen; a `toggle` in it is a checkbox of the menu's.
import { $popover } from "./popup";
import { off, on, tied, type State } from "./shared";

/** `menu={signal}` (compiled): a menu while the signal holds its `value` (is truthy, with none). */
export function $menu(el: HTMLElement, s: State, value?: unknown) {
  if (tied(el, "menu")) return;
  if (!el.hasAttribute("role")) el.setAttribute("role", "menu");
  $popover(el, s, value);
  // its own items, not a menu's in it
  const items = () =>
    [...el.querySelectorAll<HTMLElement>("button:not(:disabled),a[href],[role^=menuitem]")].filter((i) => i.closest("[role=menu]") === el);
  el.addEventListener("toggle", (e) => {
    if ((e as ToggleEvent).newState !== "open") return;
    const all = items();
    for (const i of all) {
      i.tabIndex = -1;
      if (i.hasAttribute("role")) continue;
      const pressed = i.getAttribute("aria-pressed");
      i.setAttribute("role", pressed === null ? "menuitem" : "menuitemcheckbox");
      if (pressed !== null) i.setAttribute("aria-checked", pressed), i.removeAttribute("aria-pressed");
    }
    all[0]?.focus();
  });
  el.addEventListener("keydown", (e) => {
    const all = items();
    const n = all.length;
    const i = all.indexOf(document.activeElement as HTMLElement);
    const k = e.key;
    if (k === "Tab") return on(s, value, false) && off(s, value);
    let to =
      k === "ArrowDown" ? (i + 1) % n : k === "ArrowUp" ? (i - 1 + n) % n : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
    // a letter: the next item it starts
    if (k.length === 1 && k !== " ")
      for (let j = 1; j <= n && to < 0; j++)
        if (all[(i + j) % n]!.textContent!.trim().toLowerCase().startsWith(k.toLowerCase())) to = (i + j) % n;
    if (to < 0 || n === 0) return;
    e.preventDefault();
    all[to]!.focus();
  });
  // an item chosen: the menu closes (a checkbox's stays)
  el.addEventListener("click", (e) => {
    const item = (e.target as Element).closest("[role^=menuitem]");
    if (item?.closest("[role=menu]") === el && item.getAttribute("role") !== "menuitemcheckbox" && on(s, value, false)) off(s, value);
  });
}

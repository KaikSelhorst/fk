// menubar (compiled, see GUIDELINES.md, "Components"): `role="menubar"` written in the JSX, ARIA's own
// attribute, as a toolbar's. Its items (buttons, each `opens` a `menu`) are one stop in the Tab order
// (the last one focused); ← → Home End move between them, ↓ opens an item's menu, and with a menu
// open, ← → (in it, where no submenu takes them) and the pointer go to the next item's menu. No
// signal: a menubar has no state of its own, its menus have theirs.
import { open } from "./menu";
import { across, reachable, tied } from "./shared";

type Item = HTMLButtonElement & { popoverTargetElement: HTMLElement | null };

/** `role="menubar"` (compiled): its items, one Tab stop, moved through with the arrow keys, opening their menus. */
export function $menubar(bar: HTMLElement) {
  if (tied(bar, "menubar")) return;
  // its own items: not a menu's, a popover's or a dialog's in it (#717), nor a disabled one
  const own = () => [...bar.querySelectorAll<Item>("button,a[href],[role^=menuitem]")].filter((i) => !i.matches(":disabled") && i.parentElement!.closest("[role=menubar],[role=menu],[popover],dialog") === bar);
  let at: HTMLElement | undefined;
  const rove = (to?: HTMLElement) => {
    const all = own();
    const seen = all.filter(reachable);
    const from = seen.length > 0 ? seen : all;
    at = to ?? (at !== undefined && from.includes(at as Item) ? at : from[0]);
    for (const i of all) (i.tabIndex = i === at ? 0 : -1), i.hasAttribute("role") || i.setAttribute("role", "menuitem");
  };
  queueMicrotask(() => rove());
  new MutationObserver(() => rove()).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
  // (as a toolbar's, #609)
  new ResizeObserver(() => rove()).observe(bar);
  bar.addEventListener("focusin", (e) => own().includes(e.target as Item) && rove(e.target as HTMLElement));
  /** The item whose menu is open, if one is (not closing: its exit playing). */
  const opened = () => own().find((i) => i.popoverTargetElement?.matches(open));
  /** The focus on `to`, its menu opened (again, while its exit plays) if `show`; the one open before closed. */
  const go = (to: Item, show: boolean) => {
    const o = opened();
    if (o && o !== to) o.popoverTargetElement!.hidePopover();
    to.focus();
    if (show && to.popoverTargetElement && !to.popoverTargetElement.matches(open)) to.click();
  };
  bar.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    const all = own().filter(reachable);
    const n = all.length;
    const k = e.key;
    const t = e.target as Element;
    // a dialog's keys, written in a menu of the bar's, are the dialog's (#718)
    const d = t.closest("dialog");
    if (d && bar.contains(d)) return;
    // in a menu of the bar's (its own keys taken first: a submenu's → and ←): ← → to the next item's menu
    const menu = t.closest("[role=menu]");
    const item = menu ? opened() : (t as Item);
    const i = all.indexOf(item!);
    if (i < 0) return;
    const [next, before] = across(bar);
    const step = k === next ? 1 : k === before ? -1 : 0;
    if (menu) {
      // (a submenu's ← closes it, before: here, its → where no submenu of its own opens)
      if (step === 0) return;
      e.preventDefault();
      return go(all[(i + step + n) % n]!, true);
    }
    const to = step ? (i + step + n) % n : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
    if (to >= 0) return e.preventDefault(), go(all[to]!, opened() !== undefined);
    // ↓: its menu opens, the focus on its first item
    if (k === "ArrowDown" && item!.popoverTargetElement) e.preventDefault(), go(item!, true);
  });
  // a menu open: the pointer on another item opens that one's
  bar.addEventListener("pointerover", (e) => {
    const o = opened();
    const to = (e.target as Element).closest<Item>("button,a[href],[role^=menuitem]");
    if (e.pointerType !== "touch" && o && to && to !== o && own().includes(to)) go(to, true);
  });
}

// toolbar (compiled, see GUIDELINES.md, "Components"): `role="toolbar"` written in the JSX, ARIA's own
// attribute. Its controls are one stop in the Tab order (the last one focused, the first at first); the
// arrow keys (↑ ↓ with aria-orientation="vertical"), Home and End move the focus between them. A text
// field or a select in it needs those keys: it is a stop of its own. No
// signal: a toolbar has no state of its own, its buttons have theirs (`toggle`, `opens`).
import { across, reachable, tied } from "./shared";

const CONTROLS = "button,input,a[href],[tabindex]";
/** Its arrows are its own (the caret, a select's options): Tab goes to it and out of it, or no key would (#716). */
const FIELD = "input:not([type=button],[type=checkbox],[type=radio]),select,textarea";

/** `role="toolbar"` (compiled): the toolbar's controls, one Tab stop, moved through with the arrow keys. */
export function $toolbar(bar: HTMLElement) {
  if (tied(bar, "toolbar")) return;
  // its own: not those of a dialog (#717), popover, menu or list in it (their keys are theirs), nor a field or a disabled one
  const own = () =>
    [...bar.querySelectorAll<HTMLElement>(CONTROLS)].filter(
      (c) => !c.matches(`:disabled,${FIELD}`) && c.parentElement!.closest("[role=toolbar],dialog,[popover],[role=menu],[role=listbox],[role=tablist]") === bar,
    );
  // the one in the Tab order: the given one, else the one that was (still there), else the first; one drawn, if the bar is
  let at: HTMLElement | undefined;
  const rove = (to?: HTMLElement) => {
    const all = own();
    const seen = all.filter(reachable);
    const from = seen.length > 0 ? seen : all;
    at = to ?? (at !== undefined && from.includes(at) ? at : from[0]);
    for (const c of all) c.tabIndex = c === at ? 0 : -1;
  };
  // once its controls are in the page, and again as they change: one added or gone, one disabled (an
  // Undo once used: the one in the Tab order, Tab would skip the toolbar) or enabled again (#99)
  queueMicrotask(() => rove());
  new MutationObserver(() => rove()).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
  // drawn at last (in a tab's panel), or with less room, where the CSS leaves a control out (#609)
  new ResizeObserver(() => rove()).observe(bar);
  bar.addEventListener("focusin", (e) => own().includes(e.target as HTMLElement) && rove(e.target as HTMLElement));
  bar.addEventListener("keydown", (e) => {
    const all = own().filter(reachable);
    const i = all.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    const n = all.length;
    const [next, before] = bar.getAttribute("aria-orientation") === "vertical" ? ["ArrowDown", "ArrowUp"] : across(bar);
    const k = e.key;
    const to = k === next ? (i + 1) % n : k === before ? (i - 1 + n) % n : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to]!.focus();
  });
}

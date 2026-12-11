// toolbar (compiled, see GUIDELINES.md, "Components"): `role="toolbar"` written in the JSX, ARIA's own
// attribute. Its controls are one stop in the Tab order (the last one focused, the first at first); the
// arrow keys (↑ ↓ with aria-orientation="vertical"), Home and End move the focus between them. No
// signal: a toolbar has no state of its own, its buttons have theirs (`toggle`, `opens`).
import { tied } from "./shared";

const CONTROLS = "button,input,select,textarea,a[href],[tabindex]";

/** `role="toolbar"` (compiled): the toolbar's controls, one Tab stop, moved through with the arrow keys. */
export function $toolbar(bar: HTMLElement) {
  if (tied(bar, "toolbar")) return;
  // its own: not those of a popover, menu or list in it (their keys are theirs), nor a disabled one
  const own = () =>
    [...bar.querySelectorAll<HTMLElement>(CONTROLS)].filter(
      (c) => !c.matches(":disabled") && c.parentElement!.closest("[role=toolbar],[popover],[role=menu],[role=listbox],[role=tablist]") === bar,
    );
  // the one in the Tab order: the given one, else the one that was (still there), else the first
  let at: HTMLElement | undefined;
  const rove = (to?: HTMLElement) => {
    const all = own();
    at = to ?? (at !== undefined && all.includes(at) ? at : all[0]);
    for (const c of all) c.tabIndex = c === at ? 0 : -1;
  };
  // once its controls are in the page, and again as they change: one added or gone, one disabled (an
  // Undo once used: the one in the Tab order, Tab would skip the toolbar) or enabled again (#99)
  queueMicrotask(() => rove());
  new MutationObserver(() => rove()).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  bar.addEventListener("focusin", (e) => own().includes(e.target as HTMLElement) && rove(e.target as HTMLElement));
  bar.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    // a field's arrows are its own (the caret, a select's options)
    if (t.matches("input:not([type=button],[type=checkbox],[type=radio]),select,textarea")) return;
    const all = own();
    const i = all.indexOf(t);
    if (i < 0) return;
    const n = all.length;
    const vertical = bar.getAttribute("aria-orientation") === "vertical";
    const k = e.key;
    const to =
      k === (vertical ? "ArrowDown" : "ArrowRight") ? (i + 1) % n : k === (vertical ? "ArrowUp" : "ArrowLeft") ? (i - 1 + n) % n : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to]!.focus();
  });
}

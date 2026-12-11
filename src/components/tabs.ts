// tab and tabpanel (compiled, see GUIDELINES.md, "Components"): a button per tab and a panel per tab,
// each naming the signal and its `value`. The signal says which tab is selected; fk gives the roles,
// aria-selected, aria-controls, the panels' `hidden`, one tab in the Tab order and the arrow keys.
import { effect, onCleanup } from "../reactive";
import { idOf, listsOf, plain, tied, type State } from "./shared";

/** Per signal, per value: its tab and its panel, to tie together (aria-controls, aria-labelledby). */
const pairs = new WeakMap<object, Map<unknown, [Element?, Element?]>>();

function pair(s: State, value: unknown, el: Element, at: 0 | 1) {
  const m = pairs.get(s) ?? (pairs.set(s, new Map()), pairs.get(s)!);
  const p = m.get(value) ?? (m.set(value, []), m.get(value)!);
  p[at] = el;
  // gone (a panel behind a condition): the other no longer names it
  onCleanup(() => {
    if (p[at] !== el) return;
    p[at] = undefined;
    const other = p[at === 0 ? 1 : 0];
    const name = at === 0 ? "aria-labelledby" : "aria-controls";
    if (other !== undefined && other.getAttribute(name) === el.getAttribute("id")) other.removeAttribute(name);
  });
  const [tab, panel] = p;
  if (tab !== undefined && panel !== undefined) {
    tab.setAttribute("aria-controls", idOf(panel));
    panel.setAttribute("aria-labelledby", idOf(tab));
  }
  // hydrated, the server's tie to one never written (a panel behind a condition) left out
  else queueMicrotask(() => {
    const [t, q] = p;
    if (t !== undefined && q === undefined && t.getAttribute("aria-controls")?.startsWith("fk-s")) t.removeAttribute("aria-controls");
    if (q !== undefined && t === undefined && q.getAttribute("aria-labelledby")?.startsWith("fk-s")) q.removeAttribute("aria-labelledby");
  });
}

/** The arrow keys (Up and Down in a vertical list), Home and End: the next tab focused and selected. */
function keys(e: KeyboardEvent) {
  const tab = e.currentTarget as HTMLElement;
  const list = tab.closest("[role=tablist]");
  if (list === null) return;
  const tabs = [...list.querySelectorAll<HTMLElement>("[role=tab]")].filter((t) => t.closest("[role=tablist]") === list && !t.matches(":disabled"));
  const n = tabs.length;
  const vertical = list.getAttribute("aria-orientation") === "vertical";
  let i = tabs.indexOf(tab);
  if (e.key === (vertical ? "ArrowDown" : "ArrowRight")) i = (i + 1) % n;
  else if (e.key === (vertical ? "ArrowUp" : "ArrowLeft")) i = (i - 1 + n) % n;
  else if (e.key === "Home") i = 0;
  else if (e.key === "End") i = n - 1;
  else return;
  e.preventDefault();
  tabs[i]!.focus();
  tabs[i]!.click();
}

/** With no tab selected (none yet, or its tab gone), the first of the signal's tabs not disabled stays in the Tab order. */
const reach = (s: State) =>
  queueMicrotask(() => {
    const tabs = [...(pairs.get(s)?.values() ?? [])].map((p) => p[0] as HTMLButtonElement | undefined).filter((t) => t !== undefined);
    const first = tabs.find((t) => !t.disabled);
    if (first !== undefined && !tabs.some((t) => t.tabIndex === 0)) first.tabIndex = 0;
  });

/** `tab={signal}` (compiled): a tab of the list that holds the signal's tabs, selected while the signal holds its `value`. */
export function $tab(b: HTMLElement, s: State, value: unknown) {
  if (tied(b, "tab")) return;
  plain(b);
  b.setAttribute("role", "tab");
  b.addEventListener("click", () => (s.value = value));
  b.addEventListener("keydown", keys);
  pair(s, value, b, 0);
  const m = pairs.get(s)!;
  listsOf(m, () => [...m.values()].map((p) => p[0]).filter((t) => t !== undefined), "tablist");
  effect(() => {
    const selected = s.value === value;
    b.setAttribute("aria-selected", String(selected));
    // one tab in the Tab order: the selected one; the arrows move between them
    b.tabIndex = selected ? 0 : -1;
    if (!selected) reach(s);
  });
  onCleanup(() => reach(s));
}

/** `tabpanel={signal}` (compiled): the panel of the tab of the same `value`, hidden while another is selected. */
export function $tabpanel(p: HTMLElement, s: State, value: unknown) {
  if (tied(p, "tabpanel")) return;
  p.setAttribute("role", "tabpanel");
  pair(s, value, p, 1);
  effect(() => (p.hidden = s.value !== value));
}

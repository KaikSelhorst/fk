// tab and tabpanel (compiled, see GUIDELINES.md, "Components"): a button per tab and a panel per tab,
// each naming the signal and its `value`. The signal says which tab is selected; fk gives the roles,
// aria-selected, aria-controls, the panels' `hidden`, one tab in the Tab order and the arrow keys.
import { decodedHash } from "../elements";
import { effect, onCleanup } from "../reactive";
import { across, click, idOf, keyed, listsOf, now, plain, reachable, tied, type State } from "./shared";

/** Per signal, per value: its tab and its panel, to tie together (aria-controls, aria-labelledby). */
const pairs = new WeakMap<object, Map<unknown, [Element?, Element?]>>();

/** Names `other` (its id) while it is there; else its tie, fk's or the server's (`fk-…`), goes: a panel behind a condition, gone or never written. */
const tie = (el: Element | undefined, name: string, other: Element | undefined) =>
  el && (other ? el.setAttribute(name, idOf(other)) : el.getAttribute(name)?.startsWith("fk-") && el.removeAttribute(name));

function pair(s: State, of: unknown, el: Element, at: 0 | 1) {
  const m = pairs.get(s) ?? (pairs.set(s, new Map()), pairs.get(s)!);
  // the server's id, already another's: each `renderToString` counts from 1, and the page has two of them (#662)
  const id = el.getAttribute("id");
  if (id?.startsWith("fk-s") && ((el.getRootNode() as Partial<Document>).getElementById?.(id) ?? el) !== el) el.removeAttribute("id");
  keyed(of, (value) => {
    const p = m.get(value) ?? (m.set(value, []), m.get(value)!);
    p[at] = el;
    const sync = () => (tie(p[0], "aria-controls", p[1]), tie(p[1], "aria-labelledby", p[0]));
    sync();
    onCleanup(() => {
      if (p[at] !== el) return;
      p[at] = undefined;
      sync();
      // both gone (a list's row): its value not kept (#603)
      if (!p[0] && !p[1] && m.get(value) === p) m.delete(value);
    });
  });
}

/** Lists already warned of a data-activation around them (development only: none in production): once each. */
const warned = process.env.NODE_ENV !== "production" ? new WeakSet<Element>() : null;

/** The arrow keys (Up and Down in a vertical list), Home and End: the next tab focused and selected. */
function keys(e: KeyboardEvent) {
  const tab = e.currentTarget as HTMLElement;
  const list = tab.closest("[role=tablist]");
  if (list === null) return;
  const tabs = [...list.querySelectorAll<HTMLElement>("[role=tab]")].filter((t) => t.closest("[role=tablist]") === list && !t.matches(":disabled") && reachable(t));
  const n = tabs.length;
  const [next, before] = list.getAttribute("aria-orientation") === "vertical" ? ["ArrowDown", "ArrowUp"] : across(list);
  let i = tabs.indexOf(tab);
  if (e.key === next) i = (i + 1) % n;
  else if (e.key === before) i = (i - 1 + n) % n;
  else if (e.key === "Home") i = 0;
  else if (e.key === "End") i = n - 1;
  else return;
  e.preventDefault();
  tabs[i]!.focus();
  // manual activation (data-activation="manual" on the list): the arrows move the focus, Enter or Space selects
  if (process.env.NODE_ENV !== "production" && !list.hasAttribute("data-activation") && list.parentElement?.closest("[data-activation]:not([role=tablist])") && !warned!.has(list) && warned!.add(list))
    console.warn("fk: data-activation goes on the list that holds the tabs (role=\"tablist\"), and is on an element around it: the arrows select as they move", list);
  if (list.getAttribute("data-activation") !== "manual") tabs[i]!.click();
}

/** The signal's tabs, in the order they were made. */
const tabsOf = (s: State) => [...(pairs.get(s)?.values() ?? [])].map((p) => p[0] as HTMLButtonElement | undefined).filter((t) => t !== undefined);

/** Signals whose tabs are looked at in the next microtask (once each: a list of n tabs made, n calls). */
const due = new Set<State>();
/** Not hidden itself (#609), whether its list is on the screen by now or not. */
const shown = (t: Element) => getComputedStyle(t).display !== "none";
/** The signal's one tab in the Tab order: the selected one; disabled or hidden, or with none selected (none yet, or its tab gone), the first on the page that is neither. */
const reach = (s: State) =>
  due.has(s) ||
  (due.add(s),
  queueMicrotask(() => {
    due.delete(s);
    const tabs = tabsOf(s);
    const on = tabs.filter((t) => !t.disabled);
    if (on.length === 0) return;
    const at = on.find((t) => t.getAttribute("aria-selected") === "true" && shown(t)) ?? [...(on[0]!.getRootNode() as ParentNode).querySelectorAll<HTMLButtonElement>("[role=tab]")].find((t) => on.includes(t) && shown(t)) ?? on[0];
    for (const t of tabs) t.tabIndex = t === at ? 0 : -1;
  }));

/** `tab={signal}` (compiled): a tab of the list that holds the signal's tabs, selected while the signal holds its `value`. */
export function $tab(b: HTMLElement, s: State, value: unknown) {
  if (tied(b, "tab")) return;
  plain(b);
  b.setAttribute("role", "tab");
  click(b, () => (s.value = now(value)));
  b.addEventListener("keydown", keys);
  pair(s, value, b, 0);
  listsOf(pairs.get(s)!, () => tabsOf(s), "tablist");
  let was: boolean | undefined;
  effect(() => {
    const selected = s.value === now(value, true);
    // (as it was: where `reach` left it, which may be the way in with none selected)
    if (selected === was) return;
    b.setAttribute("aria-selected", String((was = selected)));
    // one tab in the Tab order: the selected one; the arrows move between them
    b.tabIndex = selected ? 0 : -1;
    reach(s);
  });
  // disabled or enabled again (as a toolbar's controls, #99), hidden or shown again (#609)
  new MutationObserver(() => reach(s)).observe(b, { attributes: true, attributeFilter: ["disabled", "hidden"] });
  onCleanup(() => reach(s));
}

/** The field to correct that a panel is shown for (see $tabpanel), until the page is drawn. */
let wrong: EventTarget | null = null;

/** The address whose `#id` was found in a panel as it was made: once, or a list made again would take the reader back there. */
let went: string | undefined;

/** `tabpanel={signal}` (compiled): the panel of the tab of the same `value`, hidden while another is selected. */
export function $tabpanel(p: HTMLElement, s: State, value: unknown) {
  if (tied(p, "tabpanel")) return;
  p.setAttribute("role", "tabpanel");
  // in the Tab order, so a panel with nothing to focus in it is reached from its tab (the APG's), unless the app said
  if (!p.hasAttribute("tabindex")) p.tabIndex = 0;
  pair(s, value, p, 1);
  effect(() => (p.hidden = s.value !== now(value, true)));
  const show = () => (s.value = now(value));
  // the address names what is in it (`#api-keys`): selected, as the browser opens a <details>, for a link clicked (its
  // popstate comes before the browser scrolls there), and as the panel is made, for a page opened at it (#707)
  const w = window;
  const look = (e?: Event) => {
    const { href, hash } = w.location;
    const el = document.getElementById(decodedHash(hash));
    if ((!e && went === href) || !p.contains(el)) return;
    // (after the panels around, made with it)
    queueMicrotask(() => (went = href));
    if (p.hidden) show(), el!.scrollIntoView();
  };
  queueMicrotask(look);
  w.addEventListener("popstate", look);
  onCleanup(() => {
    w.removeEventListener("popstate", look);
    // another address: looked for again when the reader comes back
    if (went !== w.location.href) went = "";
  });
  // a field in it stops the form it is in: the browser gives the first one the focus and its message, and gives up
  // on one that is hidden. The panel is shown for it to try, and selected if the focus came; if not (a field before
  // it, a checkValidity()), hidden again before the page is drawn (#650). Not only in its own signal's panel: in
  // each one around the field
  p.addEventListener(
    "invalid",
    (e) => {
      if (!p.hidden || (wrong ??= e.target) !== e.target) return;
      p.hidden = false;
      p.addEventListener("focusin", show, { once: true });
      requestAnimationFrame(() => {
        wrong = null;
        p.removeEventListener("focusin", show);
        p.hidden = s.peek() !== now(value);
      });
    },
    true,
  );
}

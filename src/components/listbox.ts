// combobox, listbox and option (compiled, see GUIDELINES.md, "Components"): options, each naming the
// signal and its `value`, moved through from an input (combobox: the signal is the active option, Enter
// clicks it, its link or button, or itself) or from their list (listbox: the signal is the chosen one,
// a click or Enter chooses it and closes the popover it is in). fk gives the roles, aria-selected and
// aria-activedescendant (a screen reader says the option while focus stays where it is), and scrolls
// the active one into view.
import type { Asked } from "./popup";
import { effect, onCleanup } from "../reactive";
import { across, click, idOf, keyed, later, listsOf, now, seen, tied, unsent, type State } from "./shared";

type Option = HTMLElement & { $v?: unknown };
/** Per signal: its input (a combobox's) or its listbox, its list, its options by value, and how one is chosen (a listbox's). */
const lists = new WeakMap<
  object,
  { input?: HTMLInputElement; box?: HTMLElement; list?: HTMLElement; options: Map<unknown, Option>; pick?: (o: Option) => void }
>();
const of = (s: State) => lists.get(s) ?? (lists.set(s, { options: new Map() }), lists.get(s)!);

/** The input and the list tied (aria-controls), once both are known. */
function tie(l: ReturnType<typeof of>) {
  if (l.input !== undefined && l.list !== undefined) l.input.setAttribute("aria-controls", idOf(l.list));
}

/** `combobox={signal}` (compiled): the input of the options of that signal; ↑ and ↓ move the active one, Enter clicks it. */
export function $combobox(input: HTMLInputElement, s: State) {
  if (tied(input, "combobox")) return;
  const l = of(s);
  l.input = input;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  tie(l);
  // its options made first, or it is made again: the active one pointed at now (made later, each points itself)
  const now = l.options.get(s.peek());
  if (now !== undefined) input.setAttribute("aria-activedescendant", idOf(now));
  input.addEventListener("keydown", (e) => {
    // an IME composing (Enter commits its text): its keys, not the list's
    if (e.isComposing || e.keyCode === 229) return;
    const active = l.options.get(s.peek());
    // its list in a popover that is closed: Enter is the form's, and ↓ and ↑ open it (#649)
    const pop = l.list?.closest<HTMLElement & { $p?: () => void }>("[popover]");
    const closed = pop != null && !pop.matches(":popover-open:not([data-closing])");
    if (e.key === "Enter") {
      if (closed) return;
      // (a disabled one is not chosen)
      if (active === undefined || disabled(active)) return;
      e.preventDefault();
      ((active.querySelector("a[href], button") as HTMLElement | null) ?? active).click();
      return;
    }
    const down = e.key === "ArrowDown";
    if (!down && e.key !== "ArrowUp") return;
    e.preventDefault();
    // in the page's order, whatever order they were made in; those not disabled
    const all = l.list === undefined ? [] : enabled(l.list);
    if (all.length === 0) return;
    if (closed) return pop.$p ? pop.$p() : pop.showPopover();
    let i = active === undefined ? -1 : all.indexOf(active);
    // none active, or a disabled one (the pointer's): from the start, or from where it is among the others
    if (i < 0) i = active === undefined || l.list === undefined ? (down ? -1 : 0) : around(l.list, all, active, down);
    s.value = all[(i + (down ? 1 : -1) + all.length) % all.length]!.$v;
  });
}

/** An option not to choose: `aria-disabled`, or a <button> with `disabled`. */
const disabled = (o: Option) => o.matches(":disabled,[aria-disabled=true]");

/** The options of a list a key can move to: in the page's order, those not disabled, nor left out by the CSS (#609), nor on their way out (#736). */
const enabled = (list: HTMLElement) => seen([...list.querySelectorAll<Option>("[role=option]:not([data-leaving],[data-leaving] *)")].filter((o) => "$v" in o && !disabled(o)));

/** Where a disabled option is among those a key moves to: the index a step down (or up) goes on from. */
function around(list: HTMLElement, all: Option[], o: Option, down: boolean) {
  const every = [...list.querySelectorAll<Option>("[role=option]")];
  const p = every.indexOf(o);
  const before = all.filter((x) => every.indexOf(x) < p).length;
  return down ? before - 1 : before;
}

/**
 * `listbox={signal}` (compiled): a list to choose from, the signal its chosen option's `value`. Focused
 * (one stop in the Tab order), ↑ ↓ Home End move the choice, letters typed go to the option they start;
 * Enter, Space or a click chooses and closes the popover it is in (a select: `opens` on its button),
 * which gives it the focus as it opens.
 */
export function $listbox(box: HTMLElement, s: State) {
  if (tied(box, "listbox")) return;
  const l = of(s);
  l.box = l.list = box;
  box.setAttribute("role", "listbox");
  if (!box.hasAttribute("tabindex")) box.tabIndex = 0;
  // its options made first: the chosen one pointed at now (made later, each points itself)
  const chosen = l.options.get(s.peek());
  if (chosen !== undefined) box.setAttribute("aria-activedescendant", idOf(chosen));
  // the popover it is in; in a dialog, that is what it is in, whatever popover the dialog is written in (#734)
  const pop = () => {
    const p = box.closest<HTMLElement>("[popover],dialog");
    return p?.hasAttribute("popover") ? p : null;
  };
  l.pick = (o) => {
    if (disabled(o)) return;
    s.value = o.$v;
    const p = pop();
    if (p?.matches(":popover-open")) p.hidePopover();
  };
  // an option clicked (its own, after the app's onClick)
  click(box, (e) => {
    const t = e.target as Element;
    // in a <label> with the button that opens it: the browser clicks that too, for a click on what is no
    // control itself, and the list would open again (#694). (A combobox's gives the focus to its input)
    if (l.input === undefined && box.closest("label") && !t.closest("a[href],button,input,select,textarea")) e.preventDefault();
    const o = t.closest<Option>("[role=option]");
    if (o !== null && "$v" in o && box.contains(o)) l.pick!(o);
  });
  // its popover, once it is in the page: as it opens, or opens again while its exit plays (`$f`, see
  // popup.ts), the focus on the list, its chosen option in view
  later(() => {
    const p = pop() as (HTMLElement & { $f?: () => void }) | null;
    if (p === null) return;
    const shown = () => {
      box.focus();
      l.options.get(s.peek())?.scrollIntoView({ block: "nearest" });
    };
    p.$f = shown;
    // (shown again for its exit, #98: not opened, the focus left where it went, #611)
    p.addEventListener("toggle", (e) => (e as ToggleEvent).newState === "open" && !p.hasAttribute("data-closing") && shown());
  });
  // the ContextMenu key, Shift+F10: the browser sends its event to the list, which has the focus. To the
  // chosen option in its place, under its corner, as a right click there: its `contextmenu`, or the list's (#708).
  // (Not a pointer's: its right button, Ctrl and a click on a Mac, a long press. The key's is a "mouse" in Chrome)
  box.addEventListener(
    "contextmenu",
    (e) => {
      const o = l.options.get(s.peek());
      if (e.target !== box || e.button === 2 || e.ctrlKey || /touch|pen/.test((e as PointerEvent).pointerType) || o === undefined || !box.contains(o)) return;
      e.stopImmediatePropagation();
      const { left, bottom } = o.getBoundingClientRect();
      const asked: Asked = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left, clientY: bottom });
      const free = o.dispatchEvent(asked);
      // (an area not answered yet: a handler stopped the event, and its microtask is too late for the key's own)
      if (free) asked.$area?.();
      if (!free || asked.$area) e.preventDefault();
    },
    true,
  );
  let typed = "";
  let at = -1e9;
  box.addEventListener("keydown", (e) => {
    const k = e.key;
    // a select's: closed (by its signal: its exit plays), and on to the next field from its button (#668)
    if (k === "Tab") return (box as HTMLElement & { $c?: () => void }).$c?.();
    const all = enabled(box);
    const n = all.length;
    // letters typed half a second apart at most are one search; a space then is one of them
    const going = e.timeStamp - at < 500;
    if (k === "Enter" || (k === " " && !going)) {
      e.preventDefault();
      const o = l.options.get(s.peek());
      if (o !== undefined) l.pick!(o);
      return;
    }
    // a horizontal list (aria-orientation): ← → in place of ↑ ↓
    const [after, before] = box.getAttribute("aria-orientation") === "horizontal" ? across(box) : ["ArrowDown", "ArrowUp"];
    const next = k === after;
    const prev = k === before;
    const chosen = l.options.get(s.peek());
    let i = chosen === undefined ? -1 : all.indexOf(chosen);
    // the chosen one disabled: from where it is among the others (none past it that way: it stays)
    if (i < 0 && chosen !== undefined) {
      i = around(box, all, chosen, !prev);
      if ((next && i === n - 1) || (prev && i === 0)) return e.preventDefault();
    }
    let to = next ? Math.min(i + 1, n - 1) : prev ? Math.max(i - 1, 0) : k === "Home" ? 0 : k === "End" ? n - 1 : -1;
    // letters typed: the next option they start; one letter again and again goes through those it starts
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typed = (going ? typed : "") + k.toLowerCase();
      at = e.timeStamp;
      const q = /^(.)\1*$/.test(typed) ? typed[0]! : typed;
      for (let j = q.length === 1 ? 1 : 0; j <= n && to < 0; j++) {
        const o = all[(i + j + n) % n];
        if (o?.textContent!.trim().toLowerCase().startsWith(q)) to = (i + j + n) % n;
      }
    }
    if (to < 0 || n === 0) return;
    e.preventDefault();
    s.value = all[to]!.$v;
  });
}

/** `option={signal}` (compiled): an option of the list that holds the signal's options, active while the signal holds its `value`. */
export function $option(o: Option, s: State, value: unknown) {
  if (tied(o, "option")) return;
  const l = of(s);
  o.setAttribute("role", "option");
  idOf(o);
  keyed(value, (v) => {
    l.options.set((o.$v = v), o);
    // (run before `$v` is the next one)
    onCleanup(() => void (l.options.get(o.$v) === o && l.options.delete(o.$v)));
  });
  // gone: pointed at no more (given another value, the effect below says it, and may have by now)
  onCleanup(() => {
    const owner = l.input ?? l.box;
    if (owner?.getAttribute("aria-activedescendant") === idOf(o)) owner.removeAttribute("aria-activedescendant");
  });
  // a combobox's: the pointer makes it active (a listbox's: a click chooses it, see $listbox)
  o.addEventListener("mousemove", () => l.input !== undefined && s.peek() !== o.$v && (s.value = o.$v));
  let last: unknown = o;
  listsOf(l, () => l.options.values(), "listbox", (p, i) => {
    unsent(i, p ?? i);
    if (p === null) return;
    l.list = p as HTMLElement;
    tie(l);
    // a press on it: the focus stays in the input (on an option, a heading, its scrollbar), or the browser takes it to
    // <body>, and a list shown while the input has it is gone before the click (#667)
    if (!tied(p, "press")) p.addEventListener("mousedown", (e) => l.input?.matches(":focus") && !(e.target as Element).closest("input,select,textarea") && e.preventDefault());
  });
  effect(() => {
    const v = now(value, true);
    const active = s.value === v;
    o.setAttribute("aria-selected", String(active));
    const owner = l.input ?? l.box;
    if (active) {
      owner?.setAttribute("aria-activedescendant", idOf(o));
      // into view when it becomes active, not as the list is made, or as this one becomes the active one's; but in a
      // popover that is open, its options come after it (loaded as it opens, #655)
      const seen = () => o.scrollIntoView({ block: "nearest" });
      if (last === v) seen();
      else if (last === o) later(() => l.box?.closest("[popover]")?.matches(":popover-open") && seen());
    }
    // no longer: pointed at no more (unless another took it already)
    else if (owner?.getAttribute("aria-activedescendant") === idOf(o)) owner.removeAttribute("aria-activedescendant");
    last = v;
  });
}

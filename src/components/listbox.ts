// combobox and option (compiled, see GUIDELINES.md, "Components"): an input whose arrow keys move
// through options, each naming the signal and its `value`. The signal is the active option; Enter
// clicks it (its link or button, or itself). fk gives the roles, aria-selected and aria-activedescendant
// (a screen reader says the option while focus stays in the input), and scrolls the active one into view.
import { effect, onCleanup } from "../reactive";
import { idOf, listsOf, tied, type State } from "./shared";

type Option = HTMLElement & { $v?: unknown };
/** Per signal: its input, and its options by value. */
const lists = new WeakMap<object, { input?: HTMLInputElement; list?: HTMLElement; options: Map<unknown, Option> }>();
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
  input.addEventListener("keydown", (e) => {
    const active = l.options.get(s.peek());
    if (e.key === "Enter") {
      if (active === undefined) return;
      e.preventDefault();
      ((active.querySelector("a[href], button") as HTMLElement | null) ?? active).click();
      return;
    }
    const down = e.key === "ArrowDown";
    if (!down && e.key !== "ArrowUp") return;
    e.preventDefault();
    // in the page's order, whatever order they were made in
    const all = l.list === undefined ? [] : [...l.list.querySelectorAll<Option>("[role=option]")].filter((o) => "$v" in o);
    if (all.length === 0) return;
    const i = active === undefined ? (down ? -1 : 0) : all.indexOf(active);
    s.value = all[(i + (down ? 1 : -1) + all.length) % all.length]!.$v;
  });
}

/** `option={signal}` (compiled): an option of the list that holds the signal's options, active while the signal holds its `value`. */
export function $option(o: Option, s: State, value: unknown) {
  if (tied(o, "option")) return;
  const l = of(s);
  o.$v = value;
  o.setAttribute("role", "option");
  idOf(o);
  l.options.set(value, o);
  o.addEventListener("mousemove", () => s.peek() !== value && (s.value = value));
  let first = true;
  listsOf(l, () => l.options.values(), "listbox", (p) => {
    l.list = p as HTMLElement;
    tie(l);
  });
  effect(() => {
    const active = s.value === value;
    o.setAttribute("aria-selected", String(active));
    if (active) {
      l.input?.setAttribute("aria-activedescendant", idOf(o));
      // into view when it becomes active, not as the list is made
      if (!first) o.scrollIntoView({ block: "nearest" });
    }
    first = false;
  });
  onCleanup(() => {
    if (l.options.get(value) === o) l.options.delete(value);
    if (l.input?.getAttribute("aria-activedescendant") === idOf(o)) l.input.removeAttribute("aria-activedescendant");
  });
}

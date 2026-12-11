// open on a <details> (compiled, see GUIDELINES.md, "Components"): given a signal, open while it holds the
// element's `value` (a list: has it; truthy, with none), and opened or closed by its summary, the signal
// follows. One value for several: an accordion, one open; a list: any open. Any other value: the attribute.
import { effect, untrack } from "../reactive";
import { off, on, put, tied, type State } from "./shared";

/** `open={signal}` on a <details> (compiled; `get` reads what is written). */
export function $open(d: HTMLDetailsElement, get: () => unknown, value?: unknown) {
  const s = untrack(get) as State | null;
  if ((s as { peek?: unknown } | null)?.peek === undefined) return void effect(() => (d.open = !!get()));
  if (tied(d, "open")) return;
  d.addEventListener("toggle", () => (d.open ? on(s!, value, false) || put(s!, value) : on(s!, value, false) && off(s!, value)));
  effect(() => (d.open = on(s!, value)));
}

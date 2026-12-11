// toggle (compiled, see GUIDELINES.md, "Components"): a button pressed while its signal holds its `value`.
// Without one, a boolean flipped; with one, the button sets it (several buttons of one signal: a group).
import { effect } from "../reactive";
import { on, plain, tied, type State } from "./shared";

/** `toggle={signal}` (compiled): aria-pressed while the signal holds its `value` (is true, with none); a click sets it (flips it). */
export function $toggle(b: HTMLElement, s: State, value?: unknown) {
  if (tied(b, "toggle")) return;
  plain(b);
  b.addEventListener("click", () => (s.value = value === undefined ? !s.peek() : value));
  effect(() => b.setAttribute("aria-pressed", String(on(s, value))));
}

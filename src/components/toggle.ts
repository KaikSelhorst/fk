// toggle (compiled, see GUIDELINES.md, "Components"): a button pressed while its signal holds its `value`.
// Without one, a boolean flipped; with one, the button sets it (several buttons of one signal: a group);
// a signal holding a list: each button adds or removes its value.
import { effect } from "../reactive";
import { click, now, off, on, oneValue, plain, put, tied, type State } from "./shared";

/** `toggle={signal}` (compiled): aria-pressed while the signal holds its `value` (is true, with none); a click sets it (flips it). */
export function $toggle(b: HTMLElement, s: State, value?: unknown) {
  if (tied(b, "toggle")) return;
  if (process.env.NODE_ENV !== "production") oneValue(b, "toggle", s, now(value));
  plain(b);
  // a list: each its own (bold, italic); one value: a group, one pressed
  click(b, () =>
    now(value) === undefined ? (s.value = !s.peek()) : Array.isArray(s.peek()) && on(s, value, false) ? off(s, value) : put(s, value),
  );
  // in a menu, a checkbox of its (see menu.ts)
  effect(() => b.setAttribute(b.getAttribute("role") === "menuitemcheckbox" ? "aria-checked" : "aria-pressed", String(on(s, value))));
}

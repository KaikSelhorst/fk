// open on a <details> (compiled, see GUIDELINES.md, "Components"): given a signal, open while it holds the
// element's `value` (a list: has it; truthy, with none), and opened or closed by its summary, the signal
// follows. One value for several: an accordion, one open; a list: any open. Any other value: the attribute.
import { $rest, hydrating } from "../dom";
import { effect, untrack } from "../reactive";
import { off, on, put, tied, type State } from "./shared";

/**
 * What a `<details {...p}>` is given (compiled), for its spread: an accordion's section that is a component. An `open`
 * that is a signal ties it, with its `value`, and the spread has the others (#699).
 */
export function $details(d: HTMLDetailsElement, p: Record<string, unknown> | null | undefined) {
  if ((untrack(() => p?.open) as { peek?: unknown } | null | undefined)?.peek === undefined) return p;
  // (its `value` read each time: it follows the props, as one written on the element does, #640)
  tie(d, () => p!.open, () => p!.value);
  return $rest(p!, ["open", "value"]);
}

/** `open={signal}` on a <details> (compiled; `get` reads what is written). */
export const $open = (d: HTMLDetailsElement, get: () => unknown, value?: unknown) => tie(d, get, () => value);

function tie(d: HTMLDetailsElement, get: () => unknown, value: () => unknown) {
  const s = untrack(get) as State | null;
  const signal = (s as { peek?: unknown } | null)?.peek !== undefined;
  // opened or closed by the reader before the script ran (the server marks those it writes open): it stays so,
  // unless the app has since said otherwise, and the `toggle` they missed is sent once the page is hydrated
  const sent = d.hasAttribute("data-fk");
  d.removeAttribute("data-fk");
  let stays = hydrating() && d.open !== sent && (signal ? on(s!, untrack(value), false) : !!s) === sent;
  if (stays) queueMicrotask(() => d.dispatchEvent(new ToggleEvent("toggle", { oldState: sent ? "open" : "closed", newState: sent ? "closed" : "open" })));
  const set = (open: boolean) => (stays ? (stays = false) : (d.open = open));
  if (!signal) return void effect(() => void set(!!get()));
  if (tied(d, "open")) return;
  d.addEventListener("toggle", () => (d.open ? on(s!, value(), false) || put(s!, value()) : on(s!, value(), false) && off(s!, value())));
  effect(() => void set(on(s!, value())));
}

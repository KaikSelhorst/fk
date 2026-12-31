// The `value` of an element in a component's body that reads its props (`<button opens={edit} value={p.user.id}>`): it
// follows them, as the text beside it does (#640). What the element is tied by moves with it (`keyed`), and the signal
// stays as it was. Imported where the compiler finds such a value only (see $val).
import { effect, memo, probe, probeDrop, probeLive, untrack, type ReadonlySignal } from "../reactive";
import type { Slot } from "./popup";
import { follow } from "./shared";

class Live {
  constructor(readonly at: ReadonlySignal<unknown>) {}
}

const now = (value: unknown, read?: boolean): unknown => (value instanceof Live ? (read ? value.at.value : value.at.peek()) : value);
const keyed = (value: unknown, fn: (value: unknown) => Slot | void, el?: Element): void => {
  if (!(value instanceof Live)) return void fn(value);
  let t: Slot | void;
  effect(() => {
    const v = value.at.value;
    untrack(() => {
      // a popup out of its slot: its buttons open nothing, until one comes to it; a button: the same
      if (t && t.el === el) (t.el = undefined), t.buttons.forEach(([b]) => unlink(b));
      else if (t) unlink(el as HTMLButtonElement);
      t = fn(v);
    });
  });
};
const unlink = (b: HTMLButtonElement) => ((b.popoverTargetElement = null), b.removeAttribute("aria-haspopup"));

/** `values(i)`, an element's `value` (compiled): itself, unless it read something live. */
export const $val = (values: (i: number) => unknown, i = 0): unknown => {
  const v = probe(values, i, undefined);
  if (!probeLive()) return v;
  probeDrop();
  // (at the first one: no code that runs as the module loads)
  follow(now, keyed);
  return new Live(memo(() => values(i)));
};

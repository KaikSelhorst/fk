// What fk's components share (src/components/*, see GUIDELINES.md, "Components"):
// a signal the app owns, and the value an element stands for in it.
import type { Signal } from "../reactive";

/** The signal a component is tied to: any value (which tab, which dialog), or a boolean. */
export type State = Signal<unknown>;

/** Whether `s` holds the element's value (a list: has it); with none given, whether it is truthy (`modal={editing}`). */
export const on = (s: State, value: unknown, read = true): boolean => {
  const v = read ? s.value : s.peek();
  return value === undefined ? !!v : Array.isArray(v) ? v.includes(value) : v === value;
};

/** `s` holds `value` (true, with none); a list gets it added. */
export const put = (s: State, value: unknown) => {
  const v = s.peek();
  s.value = value === undefined ? true : Array.isArray(v) ? (v.includes(value) ? v : [...v, value]) : value;
};

/** `s` off: false for a boolean, null for any other value (a name, an item); a list loses `value`. */
export const off = (s: State, value: unknown) => {
  const v = s.peek();
  s.value = Array.isArray(v) ? v.filter((x) => x !== value) : value === undefined && typeof v === "boolean" ? false : null;
};

let ids = 0;
/** The element's id, given one if it has none (for aria-controls, aria-labelledby, aria-activedescendant). */
export const idOf = (el: Element) => {
  let id = el.getAttribute("id");
  if (!id) el.setAttribute("id", (id = `fk-${++ids}`));
  return id;
};

/** A button that submits no form, unless its type is written. */
export const plain = (b: Element) => b.hasAttribute("type") || b.setAttribute("type", "button");

/**
 * The element around `el`, given `role` unless the app wrote one: after the
 * change that made `el`, which is in the page by then (a list's row is made
 * before it is put in).
 */
export const around = (el: Element, role: string, then?: (p: Element) => void) =>
  queueMicrotask(() => {
    const p = el.parentNode as Element | null;
    if (p?.setAttribute === undefined) return;
    if (!p.hasAttribute("role")) p.setAttribute("role", role);
    then?.(p);
  });

/** Whether `el` is already tied as `name` (written on it and given through a spread too): each once. */
export const tied = (el: Element, name: string) => {
  const done = ((el as Element & { $ui?: Set<string> }).$ui ??= new Set());
  return done.has(name) || (done.add(name), false);
};

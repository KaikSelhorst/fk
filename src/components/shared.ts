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
/** The element's id, given one if it has none (for aria-controls, aria-labelledby, aria-activedescendant): `fk-<n>`, never the server's (`fk-s…`). */
export const idOf = (el: Element) => {
  let id = el.getAttribute("id");
  if (!id) el.setAttribute("id", (id = `fk-${++ids}`));
  return id;
};

/** A button that submits no form, unless its type is written. */
export const plain = (b: Element) => b.hasAttribute("type") || b.setAttribute("type", "button");

/** The elements around `el`, nearest first (parentNode: the test's DOM has no parentElement). */
const up = (el: Element) => {
  const all: Element[] = [];
  for (let p = el.parentNode as Element | null; p?.getAttribute !== undefined; p = p.parentNode as Element | null) all.push(p);
  return all;
};
/** The lists fk gave a role to, per group of items; and the groups whose lists are found in the next microtask. */
const made = new WeakMap<object, Element[]>();
const due = new Set<object>();

/**
 * The lists of a group of items (a signal's tabs, its options), after the
 * change that made them, which are in the page by then (a list's row is made
 * before it is put in). An item inside an element with `role`, written by the
 * app, is in that one; the others are in the element that holds all of them
 * (one item: the element right around it), given `role`. Between a list and
 * its items, an element with a role of its own in HTML (a <li>) gets
 * role="none", so the list's children are its items.
 */
export const listsOf = (key: object, items: () => Iterable<Element>, role: string, then?: (list: Element) => void) => {
  if (due.has(key)) return;
  due.add(key);
  queueMicrotask(() => {
    due.delete(key);
    const ours = made.get(key) ?? [];
    for (const l of ours) if (l.getAttribute("role") === role) l.removeAttribute("role");
    const found = new Map<Element, Element[]>();
    const rest: [Element, Element[]][] = [];
    for (const i of items()) {
      const a = up(i);
      if (a.length === 0) continue;
      const written = a.find((p) => p.getAttribute("role") === role);
      if (written === undefined) rest.push([i, a]);
      else found.set(written, [...(found.get(written) ?? []), i]);
    }
    const now: Element[] = [];
    if (rest.length > 0) {
      const common = rest[0]![1].find((p) => rest.every(([, a]) => a.includes(p)));
      if (common !== undefined && !common.hasAttribute("role")) common.setAttribute("role", role), now.push(common);
      if (common !== undefined) found.set(common, rest.map(([i]) => i));
    }
    made.set(key, now);
    for (const [list, its] of found) {
      for (const i of its) for (const p of up(i)) {
        if (p === list) break;
        if (!p.hasAttribute("role") && (p.localName === "li" || p.localName === "ul" || p.localName === "ol")) p.setAttribute("role", "none");
      }
      then?.(list);
    }
  });
};

/** Whether `el` is already tied as `name` (written on it and given through a spread too): each once. */
export const tied = (el: Element, name: string) => {
  const done = ((el as Element & { $ui?: Set<string> }).$ui ??= new Set());
  return done.has(name) || (done.add(name), false);
};

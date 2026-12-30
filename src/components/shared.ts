// What fk's components share (src/components/*, see GUIDELINES.md, "Components"):
// a signal the app owns, and the value an element stands for in it.
import { $delegate } from "../dom";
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

/** The last id given, the page's: another copy of fk on it (a widget built apart) goes on from there. */
const page = () => document as Document & { $ids?: number };
/** The element's id, given one if it has none (for aria-controls, aria-labelledby, aria-activedescendant): `fk-<n>`, never the server's (`fk-s…`). */
export const idOf = (el: Element) => {
  let id = el.getAttribute("id");
  if (!id) el.setAttribute("id", (id = `fk-${(page().$ids = (page().$ids ?? 0) + 1)}`));
  return id;
};

type Acting = EventTarget & { $act?: (e: MouseEvent) => void };
/** The roots listened on: the document, and the shadow roots fk's components are in. */
const roots = new WeakSet<object>();

/** Each element's click, the innermost first, once per click (`$fk`: acted on), unless the app called `preventDefault()`. */
const act = (e: Event & { $fk?: true }) => {
  if (e.$fk || e.defaultPrevented) return;
  e.$fk = true;
  for (const n of e.composedPath() as Acting[]) n.$act?.(e as MouseEvent);
};

/** Listens on `root` for clicks, after fk's own delegated listener there (installed first). */
const listen = (root: Node) => roots.has(root) || (roots.add(root), $delegate("click"), root.addEventListener("click", act));

/**
 * `fn` on a click on `el` or inside it, after the app's own handlers: a delegated `onClick` runs from
 * the document, so a listener on the element ran first, and the handler read the state the click had
 * already changed (#96). The document's listener, added after fk's (a page's module loaded later
 * delegates its clicks first), runs after them, even past one that stopped the event going up (both
 * are on the document). One that calls `preventDefault()` keeps the state, as the platform's
 * invokers do. In a shadow root its root listens too, as fk's delegation does (`listenIn`): seen
 * from the document, a closed one's nodes are not in the event's path (#101).
 */
export const click = (el: Element, fn: (e: MouseEvent) => void) => {
  const a = el as Acting;
  const prev = a.$act;
  a.$act = prev ? (e) => (prev(e), fn(e)) : fn;
  listen(document);
  // its root once it is in it (a template's element is put in after it is tied)
  later(() => {
    const r = el.getRootNode() as Node & { host?: Element };
    if (r.host !== undefined) listen(r);
  });
};

/** What runs once the change that made the elements is done: one microtask for all (a list of a thousand rows, not a thousand). */
const queue: (() => void)[] = [];
export const later = (fn: () => void) =>
  queue.push(fn) === 1 &&
  // (taken out first: one that throws leaves none behind, one queued meanwhile gets its own microtask)
  queueMicrotask(() => {
    for (const f of queue.splice(0)) f();
  });

/** The arrow to the next item of a row and to the one before: → and ←, in a right-to-left page ← and → (the next one is at the left). */
export const across = (el: Element): [next: string, before: string] =>
  getComputedStyle(el).direction === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];

/** A button that submits no form, unless its type is written. */
export const plain = (b: Element) => b.hasAttribute("type") || b.setAttribute("type", "button");

/** The list fk gave a role to, per group of items; and the groups whose lists are found in the next microtask. */
const made = new WeakMap<object, Element>();
const due = new Set<object>();

/**
 * The lists of a group of items (a signal's tabs, its options), after the
 * change that made them, which are in the page by then (a list's row is made
 * before it is put in). An item inside an element with `role`, written by the
 * app, is in that one; the others are in the element that holds all of them
 * (one item: the element right around it), given `role`. Between a list and
 * its items, a <li>, <ul> or <ol> gets role="none", so the list's children
 * are its items.
 */
export const listsOf = (key: object, items: () => Iterable<Element>, role: string, then?: (list: Element) => void) =>
  due.has(key) ||
  (due.add(key),
  queueMicrotask(() => {
    due.delete(key);
    const sel = `[role=${role}]`;
    made.get(key)?.removeAttribute("role");
    const all = [...items()].filter((i) => i.parentElement);
    let common: Element | null = null;
    for (const i of all) if (!i.parentElement!.closest(sel)) for (common ??= i.parentElement; common && !common.contains(i); ) common = common.parentElement;
    if (common?.hasAttribute("role") === false) common.setAttribute("role", role), made.set(key, common);
    for (const i of all) {
      const list = i.parentElement!.closest(sel);
      if (list === null) continue;
      for (let p = i.parentElement!; p !== list; p = p.parentElement!) /^(li|ul|ol)$/.test(p.localName) && !p.hasAttribute("role") && p.setAttribute("role", "none");
      then?.(list);
    }
  }));

/** Whether `el` is already tied as `name` (written on it and given through a spread too): each once. */
export const tied = (el: Element, name: string) => {
  const done = ((el as Element & { $ui?: Set<string> }).$ui ??= new Set());
  return done.has(name) || (done.add(name), false);
};

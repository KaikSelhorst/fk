// What fk's components share (src/components/*, see GUIDELINES.md, "Components"):
// a signal the app owns, and the value an element stands for in it.
import { $below, $delegate, $hear, $listenIn, $prop, type Crossing, type Root } from "../dom";
import { BESIDE, ownsValue } from "../elements";
import type { Signal } from "../reactive";
import type { Slot } from "./popup";

/** The signal a component is tied to: any value (which tab, which dialog), or a boolean. */
export type State = Signal<unknown>;

/**
 * An element's `value` as it is now; `read`: read as a signal is, by an effect that follows it. One that reads its
 * component's props (`value={p.user.id}`) follows them: live.ts, which an app with none of those does not have.
 */
export let now = (value: unknown, _read?: boolean): unknown => value;
/** `fn` with the value, and again with each it comes to be: for what is kept by value (an entry of a Map), taken back by its onCleanup; and, of a popup or its button (`el`), the slot they are in (see popup.ts). */
export let keyed = (value: unknown, fn: (value: unknown) => Slot | void, _el?: Element): void => void fn(value);
export const follow = (a: typeof now, b: typeof keyed) => ((now = a), (keyed = b));

/** Whether `s` holds the element's value (a list: has it); with none given, whether it is truthy (`modal={editing}`). */
export const on = (s: State, value: unknown, read = true): boolean => {
  const v = read ? s.value : s.peek();
  value = now(value, read);
  return value === undefined ? !!v : Array.isArray(v) ? v.includes(value) : v === value;
};

/** `s` holds `value` (true, with none); a list gets it added. */
export const put = (s: State, value: unknown) => {
  const v = s.peek();
  value = now(value);
  s.value = value === undefined ? true : Array.isArray(v) ? (v.includes(value) ? v : [...v, value]) : value;
};

/** `s` off: false for a boolean, null for any other value (a name, an item); a list loses `value`. */
export const off = (s: State, value: unknown) => {
  const v = s.peek();
  value = now(value);
  s.value = Array.isArray(v) ? v.filter((x) => x !== value) : value === undefined && typeof v === "boolean" ? false : null;
};

/**
 * The `value` given with a tip or a context menu alone to what may be a field, known only here (a component's
 * element, a <button> whose `name` a spread may have): the field's own then, and none is the tip's.
 * `given`: the props that a component's element was given, all written on it by now, its own `value` or the spread's.
 */
export const $value = (el: Element, value: () => unknown, given?: object): unknown => {
  if (ownsValue(el.localName, el.hasAttribute("name"))) return given ? undefined : $prop(el, "value", value, false);
  const v = value();
  // an <li>'s would number it: off it where the spread wrote that one, and the component no other (nor that one after it)
  const li = el as HTMLLIElement;
  const keys = given ? Object.keys(given) : [];
  const had = li.localName === "li" && keys.indexOf("value") < keys.indexOf("$tie") ? li.getAttribute("value") : null;
  if (had !== null) {
    li.value = v as number;
    if (had !== li.getAttribute("value")) li.setAttribute("value", had);
    else {
      li.removeAttribute("value");
      // (a live one is written again as it changes)
      Object.defineProperty(li, "value", { value: 0, writable: true });
    }
  }
  return v;
};

/** The last id given, the page's: another copy of fk on it (a widget built apart) goes on from there. */
const page = () => document as Document & { $ids?: number };
/** The element's id, given one if it has none (for aria-controls, aria-labelledby, aria-activedescendant): `fk-<n>`, never the server's (`fk-s…`). */
export const idOf = (el: Element) => {
  let id = el.getAttribute("id");
  if (!id) el.setAttribute("id", (id = `fk-${(page().$ids = (page().$ids ?? 0) + 1)}`));
  return id;
};

type Acting = Root & { $act?: (e: MouseEvent) => void };
/** The key of the components' clicks at a root (see Root in src/dom.ts), and whether they are listened to. */
const ACT = "$click";
let acting = false;

/**
 * Each element's click, the innermost first, unless the app called `preventDefault()`. A shadow root's listener leaves
 * what is in its slots to the root that one is in, whose handlers are still to run; not when the event stops there.
 */
function act(this: Node, e: Crossing) {
  if (e.defaultPrevented) return;
  for (const n of $below(this, e) as Acting[]) {
    const root = e.$by?.get(n);
    if (root === null || (root !== this && this.nodeType === 11 && !e.cancelBubble)) continue;
    e.$by?.set(n, null);
    n.$act?.(e as MouseEvent);
  }
}

/**
 * `fn` on a click on `el` or inside it, after the app's own handlers: a delegated `onClick` runs from
 * the document, so a listener on the element ran first, and the handler read the state the click had
 * already changed (#96). The document's listener, added after fk's (a page's module loaded later
 * delegates its clicks first), runs after them, even past one that stopped the event going up (both
 * are on the document). One that calls `preventDefault()` keeps the state, as the platform's
 * invokers do. In a shadow root or another document its root listens too, as fk's delegation does
 * (`$listenIn`): seen from the document, a closed one's nodes are not in the event's path (#101).
 */
export const click = (el: Element, fn: (e: MouseEvent) => void) => {
  const a = el as Acting;
  const prev = a.$act;
  a.$act = prev ? (e) => (prev(e), fn(e)) : fn;
  if (!acting) (acting = true), $delegate("click"), $hear(ACT, "click", act);
  // its root once it is in it (a template's element is put in after it is tied)
  later(() => $listenIn(el));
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

/** On the screen, for all that is said by the CSS (`hidden`, `display: none`, `visibility: hidden`): what focus() does nothing on is not. */
const drawn = (el: Element) => el.checkVisibility({ visibilityProperty: true });

/**
 * Whether a key can go to an item: not to one that is not drawn (#609), nor to one on its way out (its component is
 * gone, #736), but for the one with the focus: the key goes on from it.
 */
export const reachable = (el: HTMLElement) => drawn(el) && (el.matches(":focus") || el.closest("[data-leaving]") === null);

const css = (el: Element) => getComputedStyle(el);
/** An element with no box of its own (`display: contents`, a row of a grid) is on the screen as what it is in. */
const there = (el: Element | null): boolean => el !== null && (drawn(el) || (css(el).display === "contents" && there(el.parentElement)));
/** Of these, those on the screen; none (what holds them is not drawn, yet: a list shown once one is active), those not hidden by themselves. */
export const seen = <T extends Element>(all: T[]): T[] => {
  const on = all.filter(there);
  return on.length > 0 ? on : all.filter((el) => css(el).display !== "none" && css(el).visibility === css(el.parentElement!).visibility);
};

/**
 * What has the focus, none being <body>: asked where `el` is, its shadow root (the page says its host only, #704) and
 * its document (a window or an iframe that a <Portal> goes to, #628).
 */
export const focused = (el: Element): HTMLElement | null => {
  const doc = el.ownerDocument;
  const a = ((el.getRootNode() as Partial<Document>).activeElement ?? doc.activeElement) as HTMLElement | null;
  return a === doc.body ? null : a;
};

/** A button that submits no form, unless its type is written. */
export const plain = (b: Element) => b.hasAttribute("type") || b.setAttribute("type", "button");

/**
 * An item of a menu, or an option, on a <button>: it does not send the form its list is in, and Enter in a field of that
 * form does not choose it (#654, #695). One that is there to send a form stays as written: it has a type, a name, a
 * `form` or a `formaction`, or its form is in the list (`<form action="/logout"><button>Log out</button></form>`).
 */
export const unsent = (i: Element, list: Element) => i.matches("button:not([name],[form],[formaction])") && !list.contains((i as HTMLButtonElement).form) && plain(i);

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
export const listsOf = (key: object, items: () => Iterable<Element>, role: string, then?: (list: Element | null, item: Element) => void) =>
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
      then?.(list, i);
      if (list === null) continue;
      for (let p = i.parentElement!; p !== list; p = p.parentElement!) /^(li|ul|ol)$/.test(p.localName) && !p.hasAttribute("role") && p.setAttribute("role", "none");
    }
  }));

/** Whether `el` is already tied as `name` (written on it and given through a spread too): each once. */
export const tied = (el: Element, name: string) => {
  const done = ((el as Element & { $ui?: Set<string> }).$ui ??= new Set());
  return done.has(name) || (done.add(name), false);
};

/**
 * Development: an element with a tip or a context menu beside another component's attribute has one `value` for both.
 * `s` holds a boolean, so it is never that value: `toggle` never turns off, `closes` does nothing (#691). Said once.
 */
export const oneValue = (el: Element, name: string, s: State, value: unknown) =>
  value !== undefined &&
  typeof value !== "boolean" &&
  later(() => {
    const ui = (el as Element & { $ui: Set<string> }).$ui;
    const all = [...ui].filter((a) => /^(?:toggle|opens|closes|shows|contextmenu)$/.test(a));
    const v = s.peek();
    if (typeof v !== "boolean" || all.length < 2 || !all.some((a) => BESIDE.has(a)) || ui.has("value")) return;
    ui.add("value");
    const it = typeof value === "string" ? JSON.stringify(value) : "its value";
    console.warn(
      `fk: <${el.localName} ${all.join(" ")} value=…>: the value is for each of them, and ${name}'s signal holds ${v}, a boolean, which is never ${it}. ` +
        `Give each a signal of its own and no value, or ${name} one that holds the value (null for none)`,
    );
  });

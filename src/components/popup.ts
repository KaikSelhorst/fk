// modal, popover, opens and closes (compiled, see GUIDELINES.md, "Components"):
// a <dialog> or a popover open while its signal holds its value (truthy, with none), and the buttons that
// open and close it. The platform does the rest: the top layer, focus, Esc, a click outside.
import { effect, onCleanup } from "../reactive";
import { click, idOf, off, on, plain, put, tied, type State } from "./shared";

type Button = [HTMLButtonElement, boolean];
/** Per signal, per value: its element (the last made), its buttons, tied again to each element made, and the one that opened it last. */
const targets = new WeakMap<object, Map<unknown, { el?: HTMLElement; buttons: Button[]; from?: HTMLButtonElement }>>();
const slot = (s: State, value: unknown) => {
  const m = targets.get(s) ?? (targets.set(s, new Map()), targets.get(s)!);
  return m.get(value) ?? (m.set(value, { buttons: [] }), m.get(value)!);
};

function tie(s: State, value: unknown, el: HTMLElement) {
  const t = slot(s, value);
  t.el = el;
  for (const [b, opens] of t.buttons) link(b, el, opens);
}

/**
 * A button and its popup: a popover's opening one, the platform's own invoker, to show it only (no light
 * dismiss on its click, aria-expanded); closing it goes through the signal, so its exit plays (#98). A
 * dialog's, aria-haspopup.
 */
function link(b: HTMLButtonElement, el: HTMLElement, opens: boolean) {
  if (opens && el.localName !== "dialog") (b.popoverTargetElement = el), (b.popoverTargetAction = "show");
  // a popover's button, for the focus to go back to (see $modal)
  if (opens) (el as Moving).$b = b;
  // what it opens, once the template is wired: its role may come after its popover (`<ul popover={open} listbox={choice}>`)
  if (opens)
    queueMicrotask(() => {
      const r = el.localName === "dialog" ? "dialog" : el.getAttribute("role");
      if (r === "dialog" || r === "menu" || r === "listbox") b.setAttribute("aria-haspopup", r);
    });
}

function button(b: HTMLButtonElement, s: State, value: unknown, opens: boolean) {
  plain(b);
  // a dialog's button sets the signal; a popover's opening one is the platform's invoker (popoverTargetElement),
  // which shows it: clicked while it is open, the signal turns off (its exit plays, #98), and the platform's
  // show is cancelled (with no exit to wait for, it is hidden by then: it would open it again); while it
  // closes, on again
  const t = slot(s, value);
  click(b, (e) => {
    if (b.popoverTargetElement) return on(s, value, false) ? (e.preventDefault(), off(s, value)) : t.el?.hasAttribute("data-closing") && put(s, value);
    if (opens) (t.from = b), put(s, value);
    else if (on(s, value, false)) off(s, value);
  });
  const own: Button = [b, opens];
  t.buttons.push(own);
  onCleanup(() => t.buttons.splice(t.buttons.indexOf(own) >>> 0, 1));
  if (t.el !== undefined) link(b, t.el, opens);
}

/** `opens={signal}` (compiled): the button sets the signal to its `value` (true, with none), or toggles its popover. */
export function $opens(b: HTMLButtonElement, s: State, value?: unknown) {
  if (tied(b, "opens")) return;
  button(b, s, value, true);
}

/** `closes={signal}` (compiled): the button turns the signal off (false, or null), when it holds its `value`. */
export function $closes(b: HTMLButtonElement, s: State, value?: unknown) {
  if (tied(b, "closes")) return;
  button(b, s, value, false);
}

/** A dialog or a popover written with `enter` and `leave` (see $enter, $leave in dom.ts): it plays them as it opens and closes. */
type Moving = HTMLElement & { $e?: (el: Element, leaving: boolean) => unknown; $l?: ((el: Element, leaving: boolean) => unknown) | true; $o?: true; $b?: HTMLButtonElement };

/** Its `enter` as it opens; opened again while it closed, again, from where its exit got (a tween left its end on the element). */
const enter = (el: Moving) => el.$e?.(el, false);

/**
 * `el` closed once its exit ends: `data-closing` set, its `leave` played (any library's call, `el.animate()`),
 * and what it returns waited for (a promise, an Animation, a tween), with its CSS's animations.
 */
function shut(el: Moving, s: State, value: unknown, done: () => void) {
  el.setAttribute("data-closing", "");
  const end = () => {
    el.removeAttribute("data-closing");
    // opened again while it closed: it stays
    if (!on(s, value, false)) done();
  };
  const r = typeof el.$l === "function" ? el.$l(el, true) : undefined;
  Promise.all([(r as Animation | null)?.finished ?? r, ...el.getAnimations({ subtree: true }).map((a) => a.finished)]).then(end, end);
}

/** `modal={signal}` (compiled): a modal <dialog> while the signal holds its `value`; Esc, a click outside and `close()` turn it off. */
export function $modal(d: HTMLDialogElement, s: State, value?: unknown) {
  if (tied(d, "modal")) return;
  tie(s, value, d);
  // its enter plays as it opens, not once it is in the page
  (d as Moving).$o = true;
  if (!d.hasAttribute("closedby")) d.setAttribute("closedby", "any");
  // Esc, a click outside: the signal says, and the exit plays while it is still modal; another
  // dialog of the same signal opened meanwhile is left alone
  const close = () => on(s, value, false) && off(s, value);
  // Esc, unless closedby="none" is written (a browser without closedby, Safari, sends it anyway)
  d.addEventListener("cancel", (e) => (e.preventDefault(), d.getAttribute("closedby") !== "none" && close()));
  // closed, the focus back where it was; with nowhere to go (still in the dialog, or on <body>: the
  // button that opened it is a menu's item, in a popover closed since), to the button of that popover (#100)
  const t = slot(s, value);
  d.addEventListener("close", () => {
    close();
    const a = document.activeElement;
    if (!a || a === document.body || d.contains(a)) t.from?.closest<Moving>("[popover]")?.$b?.focus();
  });
  // no closedby (Safari): a click on the backdrop, while closedby is "any"
  if (!("closedBy" in d))
    (d as HTMLDialogElement).addEventListener("click", (e) => {
      const r = (d as HTMLDialogElement).getBoundingClientRect();
      if (e.target === d && (d as HTMLDialogElement).getAttribute("closedby") === "any" && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
    });
  const show = () => {
    if (!on(s, value, false)) return;
    if (d.open) return void (d.hasAttribute("data-closing") && enter(d));
    // made with its signal on: open once it is in the page (the change that made it puts it in)
    if (!d.isConnected) return void queueMicrotask(() => d.isConnected && show());
    // its first heading names it, unless the app named it
    const h = d.hasAttribute("aria-labelledby") || d.hasAttribute("aria-label") ? null : d.querySelector("h1,h2,h3,h4,h5,h6");
    if (h !== null) d.setAttribute("aria-labelledby", idOf(h));
    d.showModal();
    enter(d);
  };
  effect(() => (on(s, value) ? show() : d.open && shut(d, s, value, () => d.close())));
  onCleanup(() => d.open && d.close());
}

/** `popover={signal}` (compiled): a popover while the signal holds its `value`; a click outside and Esc turn it off. Any other value: the attribute. */
export function $popover(el: HTMLElement, s: unknown, value?: unknown) {
  if (typeof s !== "object" || s === null) {
    if (s != null && s !== false) el.setAttribute("popover", s === true ? "" : String(s));
    return;
  }
  if (tied(el, "popover")) return;
  const st = s as State;
  tie(st, value, el);
  (el as Moving).$o = true;
  // one that stays open on a click outside: data-popover="manual" (popover holds the signal)
  if (!el.hasAttribute("popover")) el.popover = el.getAttribute("data-popover") === "manual" ? "manual" : "auto";
  // the platform opening or closing it (its button, a click outside, Esc, another popover): the signal
  // follows at once, in the order the platform goes (toggle comes later, after the next one opened),
  // and the effect leaves it to the platform
  let platform = false;
  el.addEventListener("beforetoggle", (e) => {
    platform = true;
    // its enter once it is shown (later in this task: showPopover() goes on after this event)
    if ((e as ToggleEvent).newState === "open") on(st, value, false) || put(st, value), queueMicrotask(() => enter(el));
    else if (on(st, value, false)) off(st, value);
    platform = false;
  });
  const show = () => {
    if (!on(st, value, false)) return;
    if (el.matches(":popover-open")) return void (el.hasAttribute("data-closing") && enter(el));
    // made with its signal on: open once it is in the page
    if (!el.isConnected) return void queueMicrotask(() => el.isConnected && show());
    el.showPopover();
  };
  effect(() => {
    if (on(st, value)) platform || show();
    else if (!platform && el.matches(":popover-open")) shut(el, st, value, () => el.hidePopover());
  });
  onCleanup(() => el.matches(":popover-open") && el.hidePopover());
}

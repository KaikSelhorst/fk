// modal, popover, opens and closes (compiled, see GUIDELINES.md, "Components"; docs/lab/dialog-popover.ts):
// a <dialog> or a popover open while its signal holds its value (truthy, with none), and the buttons that
// open and close it. The platform does the rest: the top layer, focus, Esc, a click outside.
import { effect, onCleanup } from "../reactive";
import { idOf, off, on, plain, put, tied, type State } from "./shared";

type Waiting = [HTMLButtonElement, boolean];
/** Per signal, per value: its element, or, until it is made, the buttons waiting for it. */
const targets = new WeakMap<object, Map<unknown, HTMLElement | Waiting[]>>();
const slot = (s: State) => targets.get(s) ?? (targets.set(s, new Map()), targets.get(s)!);

function tie(s: State, value: unknown, el: HTMLElement) {
  const m = slot(s);
  const waiting = m.get(value);
  m.set(value, el);
  if (Array.isArray(waiting)) for (const [b, opens] of waiting) link(b, el, opens);
}

/** A button and its popup: a popover's, the platform's own invoker (no light dismiss on its click, aria-expanded); a dialog's, aria-haspopup. */
function link(b: HTMLButtonElement, el: HTMLElement, opens: boolean) {
  if (el.localName !== "dialog") (b.popoverTargetElement = el), (b.popoverTargetAction = opens ? "toggle" : "hide");
  if (opens && (el.localName === "dialog" || el.getAttribute("role") === "menu")) b.setAttribute("aria-haspopup", el.localName === "dialog" ? "dialog" : "menu");
}

function button(b: HTMLButtonElement, s: State, value: unknown, opens: boolean) {
  plain(b);
  // a dialog's button sets the signal; a popover's is the platform's invoker (popoverTargetElement)
  b.addEventListener("click", () => {
    if (b.popoverTargetElement) return;
    if (opens) put(s, value);
    else if (on(s, value, false)) off(s, value);
  });
  const m = slot(s);
  const el = m.get(value);
  if (el === undefined) m.set(value, [[b, opens]]);
  else if (Array.isArray(el)) el.push([b, opens]);
  else link(b, el, opens);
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

/** `el` closed once its exit ends: `data-closing` set, its animations (the app's CSS, or `el.animate()`) waited for. */
function shut(el: HTMLElement, s: State, value: unknown, done: () => void) {
  el.setAttribute("data-closing", "");
  const end = () => {
    el.removeAttribute("data-closing");
    // opened again while it closed: it stays
    if (!on(s, value, false)) done();
  };
  Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(end, end);
}

/** `modal={signal}` (compiled): a modal <dialog> while the signal holds its `value`; Esc, a click outside and `close()` turn it off. */
export function $modal(d: HTMLDialogElement, s: State, value?: unknown) {
  if (tied(d, "modal")) return;
  tie(s, value, d);
  if (!d.hasAttribute("closedby")) d.setAttribute("closedby", "any");
  // Esc, a click outside: the signal says, and the exit plays while it is still modal; another
  // dialog of the same signal opened meanwhile is left alone
  const close = () => on(s, value, false) && off(s, value);
  d.addEventListener("cancel", (e) => (e.preventDefault(), close()));
  d.addEventListener("close", close);
  // no closedby (Safari): a click on the backdrop
  if (!("closedBy" in d))
    (d as HTMLDialogElement).addEventListener("click", (e) => {
      const r = (d as HTMLDialogElement).getBoundingClientRect();
      if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
    });
  const show = () => {
    if (d.open || !on(s, value, false)) return;
    // made with its signal on: open once it is in the page (the change that made it puts it in)
    if (!d.isConnected) return void queueMicrotask(() => d.isConnected && show());
    // its first heading names it, unless the app named it
    const h = d.hasAttribute("aria-labelledby") || d.hasAttribute("aria-label") ? null : d.querySelector("h1,h2,h3,h4,h5,h6");
    if (h !== null) d.setAttribute("aria-labelledby", idOf(h));
    d.showModal();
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
  if (!el.hasAttribute("popover")) el.popover = "auto";
  // the platform opening or closing it (its button, a click outside, Esc, another popover): the signal
  // follows at once, in the order the platform goes (toggle comes later, after the next one opened),
  // and the effect leaves it to the platform
  let platform = false;
  el.addEventListener("beforetoggle", (e) => {
    platform = true;
    if ((e as ToggleEvent).newState === "open") on(st, value, false) || put(st, value);
    else if (on(st, value, false)) off(st, value);
    platform = false;
  });
  const show = () => {
    if (!on(st, value, false) || el.matches(":popover-open")) return;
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

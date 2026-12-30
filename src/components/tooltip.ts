// tooltip and shows (compiled, see GUIDELINES.md, "Components"): a tip shown while its signal holds its
// `value`; `shows` on what it describes opens it on hover (after a wait, none while another was just seen)
// and on keyboard focus. fk gives role="tooltip", aria-describedby, Esc, and a tip the pointer can reach.
import { effect, onCleanup } from "../reactive";
import { idOf, later, off, on, oneValue, put, tied, type State } from "./shared";

type Tip = { el: HTMLElement; set: (open: boolean, wait: number) => void };
/** Per signal, per value: its tip. */
const tips = new WeakMap<object, Map<unknown, Tip>>();
/** What the tip opening describes (its anchor), and when a tip was last seen (Infinity: one is). */
let source: HTMLElement | undefined;
let seen = 0;
let esc: (() => void) | undefined;
/** Whether the reader's last act was a pointer's: a focus that comes of it (a tap's on a field, on its label, one the app gives) shows no tip. An element: the one it gave the focus to, as the window was left for another, which gives it back. */
let pointed: boolean | Element = false;
/** The documents listened to for it, and for Esc. */
const heard = new WeakSet<Document>();
function hear(d: Document) {
  if (heard.has(d)) return;
  heard.add(d);
  d.addEventListener("pointerdown", () => (pointed = true), true);
  // (to an iframe too: what is done in it is not heard here, and a Tab may come out of it)
  d.defaultView?.addEventListener("blur", () => pointed === true && (pointed = false));
  d.addEventListener("keydown", (e) => {
    pointed = false;
    // anywhere, hides the tip seen (a hint's own Esc, where hint is unknown)
    if (e.key === "Escape") esc?.();
  }, true);
}

/** `tooltip={signal}` (compiled): a hint popover while the signal holds its `value` (is truthy, with none). */
export function $tooltip(el: HTMLElement, s: State, value?: unknown) {
  if (tied(el, "tooltip")) return;
  if (!el.hasAttribute("role")) el.setAttribute("role", "tooltip");
  // a hint does not close an open menu; where hint is unknown, the same as manual
  if (!el.hasAttribute("popover")) el.setAttribute("popover", "hint");
  let t: ReturnType<typeof setTimeout>;
  const set = (open: boolean, wait: number) => {
    clearTimeout(t);
    t = setTimeout(() => (open ? on(s, value, false) || put(s, value) : on(s, value, false) && off(s, value)), wait);
  };
  const m = tips.get(s) ?? (tips.set(s, new Map()), tips.get(s)!);
  m.set(value, { el, set });
  // the pointer on its way to the tip keeps it
  el.addEventListener("pointerenter", () => clearTimeout(t));
  el.addEventListener("pointerleave", () => set(false, 100));
  // closed by the platform (a hint's Esc, another hint shown): the signal follows, the effect leaves it be
  let platform = false;
  el.addEventListener("beforetoggle", (e) => {
    if ((e as ToggleEvent).newState === "open") return;
    seen = Date.now();
    platform = true;
    on(s, value, false) && off(s, value);
    platform = false;
  });
  later(() => hear(el.ownerDocument));
  const show = () => {
    if (el.matches(":popover-open") || !on(s, value, false)) return;
    // made with its signal on: shown once it is in the page (the change that made it puts it in), as a popover is
    if (!el.isConnected) return void queueMicrotask(() => el.isConnected && show());
    esc = () => set(false, 0);
    seen = Infinity;
    (el.showPopover as (o?: { source?: HTMLElement }) => void)({ source });
  };
  effect(() => {
    if (on(s, value)) show();
    else if (el.matches(":popover-open") && !platform) el.hidePopover();
  });
  onCleanup(() => {
    clearTimeout(t);
    m.get(value)?.el === el && m.delete(value);
    el.matches(":popover-open") && el.hidePopover();
  });
}

/** Tips already warned of their data-delay (development only: none in production): once each. */
const warned = process.env.NODE_ENV !== "production" ? new WeakSet<Element>() : null;
/** A tip's data-delay that is no wait fk can keep (development): warned once. */
function badDelay(el: Element) {
  if (!warned!.has(el) && warned!.add(el))
    console.warn(`fk: tooltip's data-delay is its wait on hover in ms (a number, 0 or more, under 2³¹: about 24 days), and got ${JSON.stringify(el.getAttribute("data-delay"))}: it waits 600`);
}

/** `shows={signal}` (compiled): hovered (a mouse's, a pen's) or focused from the keyboard, shows the tip of its `value`. */
export function $shows(b: HTMLElement, s: State, value?: unknown) {
  if (tied(b, "shows")) return;
  if (process.env.NODE_ENV !== "production") oneValue(b, "shows", s, value);
  const tip = () => tips.get(s)?.get(value);
  // the tip's id, after those the app wrote (a field's error), in place of the tip's before it
  let mine: string | undefined;
  const describe = (x = tip()) => {
    if (x === undefined) return;
    const id = idOf(x.el);
    const all = (b.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((i) => i && i !== mine);
    if (!all.includes(id)) all.push((mine = id));
    b.setAttribute("aria-describedby", all.join(" "));
  };
  const open = (hover?: boolean) => {
    const x = tip();
    if (x === undefined) return;
    describe(x);
    source = b;
    // its wait on hover: data-delay in ms (600), under 2³¹ (a timer past it, Infinity's too, fires at once)
    const ms = +(x.el.getAttribute("data-delay") ?? 600);
    const ok = ms >= 0 && ms < 2 ** 31;
    if (process.env.NODE_ENV !== "production" && !ok) badDelay(x.el);
    x.set(true, !hover || Date.now() - seen < 300 ? 0 : ok ? ms : 600);
  };
  const close = (wait: number) => tip()?.set(false, wait);
  b.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && open(true));
  b.addEventListener("pointerleave", () => close(100));
  // (:focus-visible: a field of text is, however its focus came)
  b.addEventListener("focus", () => pointed !== true && pointed !== b && b.matches(":focus-visible") && open());
  b.addEventListener("blur", () => {
    // (still the root's: the window is left, before its own blur)
    if (pointed === true && (b.getRootNode() as Document).activeElement === b) pointed = b;
    close(0);
  });
  b.addEventListener("pointerdown", () => close(0));
  later(() => (hear(b.ownerDocument), describe()));
  // gone while its tip is shown (or about to be): no pointerleave or blur will come, so the tip closes (#103)
  onCleanup(() => source === b && ((source = undefined), close(0)));
}

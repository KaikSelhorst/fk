// tooltip and shows (compiled, see GUIDELINES.md, "Components"): a tip shown while its signal holds its
// `value`; `shows` on what it describes opens it on hover (after a wait, none while another was just seen)
// and on keyboard focus. fk gives role="tooltip", aria-describedby, Esc, and a tip the pointer can reach.
import { effect, onCleanup } from "../reactive";
import { idOf, keyed, later, now, off, on, oneValue, put, tied, type State } from "./shared";

type Tip = {
  el: HTMLElement;
  /** What the pointer or the focus shows it of (its anchor), or is about to; none once it closes. */
  of?: HTMLElement;
  /** What the keyboard's focus shows it of: a pointer that leaves does not hide it. */
  held?: HTMLElement;
  set: (open: boolean, wait: number) => void;
};
/** Per signal, per value: its tip. */
const tips = new WeakMap<object, Map<unknown, Tip>>();
/** The button last used: a tip that none `shows`, which the app opens as it is pressed ("Copied!"), is seen at it. */
let source: HTMLElement | undefined;
/** When a tip was last seen (Infinity: one is). */
let seen = 0;
let esc: (() => void) | undefined;
/** Whether the reader's last act was a pointer's: a focus that comes of it (a tap's on a field, on its label, one the app gives) shows no tip. An element: the one it gave the focus to, as the window was left for another, which gives it back. */
let pointed: boolean | Element = false;
/** What the pointer is at, a tip or what shows it, and that tip. */
let under: [HTMLElement, Tip] | undefined;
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
  // a list in another order takes its row from under the pointer: no browser sends it a pointerleave, only a
  // pointerover to what is there now (#732). In a closed shadow root, all that is seen of here is its host
  d.addEventListener("pointerover", (e) => {
    if (under === undefined) return;
    const p = e.composedPath();
    const [b, x] = under;
    p.includes(b) || p.includes(x.el) || p[0] === (b.getRootNode() as ShadowRoot).host || left(x);
  }, true);
}

/** The pointer leaves a tip, or what it is of: it hides, or goes back to what has the focus. */
function left(x: Tip) {
  if (under?.[1] === x) under = undefined;
  if (x.held) x.of = x.held;
  x.set(!!x.held, 100);
}

/** `tooltip={signal}` (compiled): a hint popover while the signal holds its `value` (is truthy, with none). */
export function $tooltip(el: HTMLElement, s: State, value?: unknown) {
  if (tied(el, "tooltip")) return;
  if (!el.hasAttribute("role")) el.setAttribute("role", "tooltip");
  // a hint does not close an open menu; where hint is unknown, the same as manual
  if (!el.hasAttribute("popover")) el.setAttribute("popover", "hint");
  let t: ReturnType<typeof setTimeout>;
  // what it is seen at
  let at: HTMLElement | undefined;
  let moves = false;
  const set = (open: boolean, wait: number) => {
    clearTimeout(t);
    if (!open) x.held = undefined;
    t = setTimeout(() => {
      if (!open) (x.of = undefined), on(s, value, false) && off(s, value);
      else if (!on(s, value, false)) put(s, value);
      else if (at !== x.of && el.matches(":popover-open")) {
        // seen at another: an open popover keeps its anchor (Firefox, until its layout is read without it)
        moves = true;
        el.hidePopover();
        moves = false;
        void el.offsetWidth;
        show();
      }
    }, wait);
  };
  const x: Tip = { el, set };
  const m = tips.get(s) ?? (tips.set(s, new Map()), tips.get(s)!);
  keyed(value, (v) => {
    m.set(v, x);
    onCleanup(() => m.get(v) === x && m.delete(v));
  });
  // the pointer on its way to the tip keeps it
  el.addEventListener("pointerenter", () => (clearTimeout(t), (under = [el, x])));
  el.addEventListener("pointerleave", () => left(x));
  // closed by the platform (a hint's Esc, another hint shown): the signal follows, the effect leaves it be
  let platform = false;
  el.addEventListener("beforetoggle", (e) => {
    if ((e as ToggleEvent).newState === "open" || moves) return;
    seen = Date.now();
    x.of = x.held = undefined;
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
    (el.showPopover as (o?: { source?: HTMLElement }) => void)({ source: (at = x.of ?? source) });
  };
  effect(() => {
    if (on(s, value)) show();
    else if (el.matches(":popover-open") && !platform) el.hidePopover();
  });
  onCleanup(() => {
    clearTimeout(t);
    if (under?.[1] === x) under = undefined;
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
  if (process.env.NODE_ENV !== "production") oneValue(b, "shows", s, now(value));
  const tip = () => tips.get(s)?.get(now(value));
  // the tip's id, after those the app wrote (a field's error), in place of the tip's before it
  let mine: string | undefined;
  // the tip it showed last
  let last: Tip | undefined;
  const describe = (x = tip()) => {
    // (none for its value of now: the one before goes)
    if (!x && !mine) return;
    const id = x && idOf(x.el);
    const all = (b.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((i) => i && i !== mine);
    if (id && !all.includes(id)) all.push((mine = id));
    b.setAttribute("aria-describedby", all.join(" "));
  };
  const open = (hover?: boolean) => {
    const x = tip();
    if (x === undefined) return;
    describe((last = x));
    source = x.of = b;
    if (hover) under = [b, x];
    else x.held = b;
    // its wait on hover: data-delay in ms (600), under 2³¹ (a timer past it, Infinity's too, fires at once)
    const ms = +(x.el.getAttribute("data-delay") ?? 600);
    const ok = ms >= 0 && ms < 2 ** 31;
    if (process.env.NODE_ENV !== "production" && !ok) badDelay(x.el);
    x.set(true, !hover || Date.now() - seen < 300 ? 0 : ok ? ms : 600);
  };
  const close = () => tip()?.set(false, 0);
  b.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && open(true));
  b.addEventListener("pointerleave", () => {
    const x = tip();
    x && left(x);
  });
  // (:focus-visible: a field of text is, however its focus came)
  b.addEventListener("focus", () => pointed !== true && pointed !== b && b.matches(":focus-visible") && open());
  b.addEventListener("blur", () => {
    // (still the root's: the window is left, before its own blur)
    if (pointed === true && (b.getRootNode() as Document).activeElement === b) pointed = b;
    // (one that the pointer has at another button stays there)
    const x = tip();
    if (x?.held === b) x.held = undefined;
    if (x?.of === b) close();
  });
  // (a tap too, which opens none)
  b.addEventListener("pointerdown", () => ((source = b), close()));
  keyed(value, (v) => {
    later(() => (hear(b.ownerDocument), describe()));
    // gone, or another item's now, while its tip is shown (or about to be): no pointerleave or blur will come, so
    // the tip closes (#103); that of the item it was of, which may be another's by then too
    onCleanup(() => {
      if (source === b) source = undefined;
      if (under?.[0] === b) under = undefined;
      const x = last;
      if (x?.held === b) x.held = undefined;
      if (x?.of !== b) return;
      x.set(!!(x.of = x.held), 0);
      x.of || later(() => on(s, v, false) && off(s, v));
    });
  });
}

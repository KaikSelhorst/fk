// modal, popover, opens and closes (compiled, see GUIDELINES.md, "Components"):
// a <dialog> or a popover open while its signal holds its value (truthy, with none), and the buttons that
// open and close it. The platform does the rest: the top layer, focus, Esc, a click outside.
import { $exits, $plays } from "../dom";
import { effect, onCleanup } from "../reactive";
import { click, idOf, keyed, later, now, off, on, oneValue, plain, put, tied, type State } from "./shared";

type Button = [HTMLButtonElement, boolean];
/** What a signal and a value open: its element (the last made), its buttons, tied again to each element made, the one just clicked to open it, and how many of these (and context menu areas) are in the page. */
export type Slot = { el?: HTMLElement; buttons: Button[]; from?: HTMLButtonElement; n: number };
const targets = new WeakMap<object, Map<unknown, Slot>>();
/**
 * The slot of a signal and a value, for as long as what asked for it is there: with none left once the
 * change is done, it goes (a list's row, its menu and its buttons: kept, each row that ever was, #603).
 */
const slot = (s: State, value: unknown): Slot => {
  const m = targets.get(s) ?? (targets.set(s, new Map()), targets.get(s)!);
  const t = m.get(value) ?? { buttons: [], n: 0 };
  m.set(value, t);
  t.n++;
  // (after the change: one made in the place of another, #353, keeps it)
  onCleanup(() => --t.n || later(() => t.n || (m.get(value) === t && m.delete(value))));
  return t;
};

/**
 * `el` in the slot of its value, its buttons tied to it; `set` is told which slot (its value may come to be another:
 * see keyed). It keeps that one: in a batch its value is ahead of the page, and the slot of it not made yet.
 */
const tie = (s: State, value: unknown, el: HTMLElement, set: (t: Slot) => void) =>
  keyed(value, (v) => {
    const t = slot(s, v);
    set(t);
    t.el = el;
    for (const [b, opens] of t.buttons) link(b, el, opens);
    return t;
  }, el);

/**
 * A button and its popup: a popover's opening one, the platform's own invoker, to show it only (no light
 * dismiss on its click, aria-expanded); closing it goes through the signal, so its exit plays (#98). A
 * dialog's, aria-haspopup.
 */
function link(b: HTMLButtonElement, el: HTMLElement, opens: boolean) {
  if (opens && el.localName !== "dialog") (b.popoverTargetElement = el), (b.popoverTargetAction = "show");
  if (opens) (el as Moving).$b = b;
  // what it opens, once the template is wired: its role may come after its popover (`<ul popover={open} listbox={choice}>`)
  if (opens)
    later(() => {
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
  let t: Slot;
  click(b, (e) => {
    if (b.popoverTargetElement) return on(s, value, false) ? (e.preventDefault(), off(s, value)) : ((t.from = b), t.el?.hasAttribute("data-closing") && (opened(t.el, t), put(s, value)));
    if (opens) (t.from = b), put(s, value);
    else if (on(s, value, false)) off(s, value);
  });
  const own: Button = [b, opens];
  keyed(value, (v) => {
    t = slot(s, v);
    t.buttons.push(own);
    // (run before `t` is the next one)
    onCleanup(() => t.buttons.splice(t.buttons.indexOf(own) >>> 0, 1));
    if (t.el !== undefined) link(b, t.el, opens);
    return t;
  }, b);
}

/** `opens={signal}` (compiled): the button sets the signal to its `value` (true, with none), or toggles its popover. */
export function $opens(b: HTMLButtonElement, s: State, value?: unknown) {
  if (tied(b, "opens")) return;
  if (process.env.NODE_ENV !== "production") oneValue(b, "opens", s, now(value));
  button(b, s, value, true);
}

/** `closes={signal}` (compiled): the button turns the signal off (false, or null), when it holds its `value`. */
export function $closes(b: HTMLButtonElement, s: State, value?: unknown) {
  if (tied(b, "closes")) return;
  if (process.env.NODE_ENV !== "production") oneValue(b, "closes", s, now(value));
  button(b, s, value, false);
}

/** A dialog or a popover written with `enter` and `leave` (see $enter, $leave in dom.ts): it plays them as it opens and closes. */
type Moving = HTMLElement & {
  $e?: (el: Element, leaving: boolean) => unknown;
  $l?: ((el: Element, leaving: boolean) => unknown) | true;
  $o?: true;
  $b?: HTMLButtonElement;
  /** A menu's, a select's: opened, or opened again while its exit played (the focus on its first item, on its list). */
  $f?: () => void;
  /** A popover's: its signal on (a submenu's, opened again by the pointer). */
  $p?: () => void;
  /** What its `enter` returned as it opened; and what takes back its exit, and that (see shut). */
  $n?: unknown;
  $x?: () => void;
  /** Its signal off, if it is what holds it open. */
  $c?: () => void;
  /** A dialog's: opens it, if its signal is on. */
  $s?: () => void;
  /** A dialog's: the closed popovers laid out while it is open (see under). */
  $u?: Moving[];
  /** What the focus goes back to once it closes (see opened); `$b` is its button, the last one tied. */
  $r?: HTMLElement;
};

/** A context menu being placed where the pointer is (one at a time, whichever area of the page it is opened from). */
let placing = false;

/**
 * `el` opens: the focus goes back, once it closes, to the button clicked to open it (of several, that one:
 * #605), else to what has the focus now (a context menu's area, a field a shortcut was pressed in), else
 * to a popover's button. With the focus in one on its way out of the page: to what that one gives it back to.
 */
function opened(el: Moving, t: Slot) {
  let a = document.activeElement as HTMLElement | null;
  const out = a?.closest<Moving>("[data-closing][data-leaving]");
  if (out) a = backOf(out) ?? null;
  if (!el.contains(a)) el.$r = t.from ?? (a !== null && a !== document.body ? a : placing || el.localName === "dialog" ? undefined : el.$b);
  t.from = undefined;
}

/** What the focus goes back to from `el`; a popover's button made again meanwhile: that one. */
export function backOf({ $r, $b, localName }: Moving) {
  return $r?.isConnected === false ? (localName === "dialog" ? undefined : $b) : $r;
}

/** Its `enter` as it opens. */
const enter = (el: Moving) => (el.$n = el.$e && $plays(el.$e, el, false));

/** Opened again while its exit played: that taken back, and its `enter` again. */
const again = (el: Moving) => el.hasAttribute("data-closing") && (el.removeAttribute("data-closing"), el.$x!(), enter(el), true);

/** What an animation left on the element, taken off by its own means: a library's `revert()` (anime.js, GSAP: the `style` it wrote), `cancel()` (an Animation, Motion). */
const undo = (r: unknown) => {
  const a = r as { revert?(): void; cancel?(): void } | null | undefined;
  a?.revert ? a.revert() : a?.cancel?.();
};

/**
 * `el` closed once its exit ends: `data-closing` set, its `leave` played (any library's call, `el.animate()`),
 * and what it returns waited for (a promise, an Animation, a tween), with the animations that start with it
 * (`shown`: those that only start again as it is shown again for its exit). `kept`: its signal is on again.
 */
function shut(el: Moving, kept: () => boolean, done: () => void, shown: Animation[] = []) {
  // closing already (its signal went on to another value): that exit closes it
  if (el.hasAttribute("data-closing")) return;
  const all = () => el.getAnimations({ subtree: true });
  const leave = typeof el.$l === "function" && el.$l;
  // (what plays in it before is the app's)
  const had = leave ? all() : [];
  el.setAttribute("data-closing", "");
  const r = leave ? $plays(leave, el, true) : undefined;
  const plays = all();
  // an exit holds its last frame, as an element that is removed needs: this one is the same the next
  // time, and would open unseen (#682). The CSS's go with data-closing
  const back = (el.$x = () => {
    el.$x = undefined;
    undo(r);
    if (leave) for (const a of plays) had.includes(a) || (a as CSSTransition).transitionProperty || (a as CSSAnimation).animationName || a.cancel();
    undo(el.$n);
  });
  const end = () => {
    // opened again while it closed: it stays
    if (el.$x !== back) return;
    el.removeAttribute("data-closing");
    if (!kept()) done();
    back();
  };
  Promise.all([(r as Animation | null)?.finished ?? r, ...plays.filter((a) => $exits(a) && !shown.includes(a)).map((a) => a.finished)]).then(end, end);
}

/**
 * `el`, open, goes from the page (`{open.value && <dialog modal={open} leave={fade}>}`): what removes an element plays its
 * `leave` and waits for it (see $leave), so its exit is played there, `el` still open, as with no condition around it; or
 * `later`, which keeps what lets it go. With no `leave`, or gone with what is around it, it is closed at once (`now`).
 */
function goes(el: Moving & { $w?: unknown[] }, now: () => void, later?: (end: () => void) => unknown) {
  const l = el.$l;
  if (!l || el.hasAttribute("data-closing")) return now();
  // (a list's row, out of its place before this: its `leave` plays by now)
  if (el.$w) return queueMicrotask(() => Promise.all(el.$w!).then(now, now));
  let asked = false;
  // gone with what is around it, it is out of the page by the time it is closed, and the focus that was in it on <body>
  const had = el.contains((el.getRootNode() as Document).activeElement);
  el.$l = () =>
    new Promise<void>((end) => {
      asked = true;
      el.$l = l;
      el.setAttribute("data-leaving", "");
      later?.(end) || shut(el, () => false, () => (now(), end()));
    });
  queueMicrotask(() => {
    if (asked) return;
    now();
    if (had && document.activeElement === document.body) backOf(el)?.focus({ preventScroll: true });
  });
}

/**
 * `el` closes: the dialogs open in it too, their signals off (their exits play with its own); `now`, it is closed.
 * They would stay modal, unseen, with the page inert around them (#703).
 */
const inside = (el: Element, now?: true) => {
  for (const d of el.querySelectorAll<Moving & HTMLDialogElement>("dialog:modal")) now ? d.close() : d.$c?.();
};

/**
 * The dialog `d` opens in a popover that has closed, or is closing (a menu's, its item opening this once something
 * has loaded): the browser draws nothing of a closed popover, and it would be open, modal and unseen. Until it closes,
 * that popover is laid out, itself unseen: closed all the same, and out of the page's flow (#723).
 */
const under = (d: Moving) => {
  d.$u = [];
  for (let p: Moving | null | undefined = d; (p = p.parentElement?.closest<Moving>("[popover]")); ) {
    if (p.matches(":popover-open:not([data-closing])")) continue;
    // its exit ends here
    if (p.$x) p.$x(), p.hidePopover(), p.removeAttribute("data-closing");
    p.style.display = "block";
    p.style.visibility = "hidden";
    d.style.visibility = "visible";
    d.$u.push(p);
  }
};
/** `d` closed, or gone from the page: what was laid out for it as it was, unless for another dialog too. */
const over = (d: Moving) => {
  for (const p of d.$u ?? []) if (!p.querySelector("dialog:modal")) p.style.display = p.style.visibility = "";
};

/** `modal={signal}` (compiled): a modal <dialog> while the signal holds its `value`; Esc, a click outside and `close()` turn it off. */
export function $modal(d: HTMLDialogElement, s: State, value?: unknown) {
  if (tied(d, "modal")) return;
  let t!: Slot;
  tie(s, value, d, (x) => (t = x));
  // its enter plays as it opens, not once it is in the page
  (d as Moving).$o = true;
  if (!d.hasAttribute("closedby")) d.setAttribute("closedby", "any");
  // Esc, a click outside: the signal says, and the exit plays while it is still modal; another
  // dialog of the same signal opened meanwhile is left alone
  const close = ((d as Moving).$c = () => void (on(s, value, false) && off(s, value)));
  // Esc, unless closedby="none" is written (a browser without closedby, Safari, sends it anyway); its own
  // cancel only: a file input's in it, its picker dismissed, goes up to it (#604)
  d.addEventListener("cancel", (e) => e.target === d && (e.preventDefault(), d.getAttribute("closedby") !== "none" && close()));
  // closed, the focus back where it was; with nowhere to go (still in the dialog, or on <body>: the
  // button that opened it is a menu's item, in a popover closed since), to where that popover gives it
  // back (#100), or the one that one is in: a submenu's (#606); a dialog this one took the place of, too
  d.addEventListener("close", () => {
    // (the event comes in a task of its own: open again by then, it is about before, #774)
    if (d.open) return;
    inside(d, true);
    over(d);
    // (gone, another dialog of its signal and value made in its place: the signal is that one's, #353)
    if ((targets.get(s)?.get(now(value))?.el ?? d) === d) close();
    const a = document.activeElement;
    if (a && a !== document.body && !d.contains(a)) return;
    let b = backOf(d);
    for (let p, n = 0; n < 9 && (p = b?.closest<HTMLElement>("[popover]:not(:popover-open),dialog:not([open])")); n++) b = backOf(p);
    b?.focus();
  });
  // no closedby (Safari): a click on the backdrop, while closedby is "any"
  if (!("closedBy" in d))
    (d as HTMLDialogElement).addEventListener("click", (e) => {
      const r = (d as HTMLDialogElement).getBoundingClientRect();
      if (e.target === d && (d as HTMLDialogElement).getAttribute("closedby") === "any" && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
    });
  /** The heading's id fk named it by; null, none yet. */
  let named: string | null = null;
  let asked = false;
  const show = () => {
    if (!on(s, value, false)) return;
    if (d.open) return void again(d);
    // made with its signal on: open once it is in the page (the change that made it puts it in)
    if (!d.isConnected) return void queueMicrotask(() => d.isConnected && show());
    // written in a dialog that is closed: it opens once that one has, over it (#770). It would be modal and unseen, or
    // under it. (As the page is made, that one is tied after this one)
    const around = d.parentElement?.closest<Moving>("dialog:not([open])");
    if (around?.$s) return;
    if (around && !asked) return void ((asked = true), queueMicrotask(show));
    // its first heading names it, unless the app named it; one made again since (its content behind a condition), too (#612)
    const h = d.getAttribute("aria-labelledby") !== named || d.hasAttribute("aria-label") ? null : d.querySelector("h1,h2,h3,h4,h5,h6");
    if (h !== null) d.setAttribute("aria-labelledby", (named = idOf(h)));
    opened(d, t);
    under(d);
    d.showModal();
    enter(d);
    for (const i of d.querySelectorAll<Moving>("dialog:not([open])")) i.$s?.();
  };
  (d as Moving).$s = show;
  effect(() => {
    if (on(s, value)) return show();
    if (!d.open) return;
    inside(d);
    shut(d, () => on(s, value, false), () => d.close());
  });
  onCleanup(() => {
    if (d.open) goes(d, () => (d.close(), over(d)));
  });
}

/** `popover={signal}` (compiled): a popover while the signal holds its `value`; a click outside and Esc turn it off. Any other value: the attribute. */
export function $popover(el: Moving, s: unknown, value?: unknown) {
  if (typeof s !== "object" || s === null) {
    if (s != null && s !== false) el.setAttribute("popover", s === true ? "" : String(s));
    return;
  }
  if (tied(el, "popover")) return;
  const st = s as State;
  let t!: Slot;
  tie(st, value, el, (x) => (t = x));
  (el as Moving).$o = true;
  // one that stays open on a click outside: data-popover="manual" (popover holds the signal)
  if (!el.hasAttribute("popover")) el.popover = el.getAttribute("data-popover") === "manual" ? "manual" : "auto";
  // the platform opening or closing it (its button, a click outside, Esc, another popover): the signal
  // follows at once, in the order the platform goes (toggle comes later, after the next one opened),
  // and the effect leaves it to the platform
  let platform = false;
  // its cleanup run while open; hidden by the platform, its exit to come (`exit`), and what lets it go from the page then
  let gone = false;
  let hid = false;
  let left: (() => void) | undefined;
  // what it was shown from, its anchor (a browser without ToggleEvent's source: its button), for its exit
  let from: HTMLElement | undefined;
  (el as Moving).$p = () => put(st, value);
  (el as Moving).$c = () => void (on(st, value, false) && off(st, value));
  const hide = () => (el.hidePopover(), inside(el, true));
  el.addEventListener("beforetoggle", (e) => {
    // closing with the focus in it: back where it was. The platform does it for the first one open alone, not
    // for one in another (a select in a panel, #683; a submenu, #124) nor a manual one, and does not scroll to it
    // either. Not at Esc's keydown: what it closes may be another, with the focus not in it (a tip, #666)
    if ((e as ToggleEvent).newState === "closed" && el.contains((el.getRootNode() as Document).activeElement)) backOf(el)?.focus({ preventScroll: true });
    // shown again by fk for its exit, or hidden during it: fk's own, not the platform's
    if (gone || el.hasAttribute("data-closing")) return;
    platform = true;
    // its enter once it is shown (later in this task: showPopover() goes on after this event)
    if ((e as ToggleEvent).newState === "open")
      (from = "source" in e ? ((e.source as HTMLElement) ?? undefined) : (t.from ?? (el as Moving).$b)), opened(el, t), on(st, value, false) || put(st, value), queueMicrotask(() => enter(el));
    else if (on(st, value, false)) {
      hid = true;
      off(st, value);
      inside(el);
      // hidden by the platform (Esc, a click outside, hidePopover()): shown again before the page is drawn
      // for its exit, then hidden; not when another popover opening hid it, which it would close (#98).
      // Once it is hidden: in a user's event the browser runs the microtasks after this listener, before
      // it hides it; then in the frame's callbacks, still before the page is drawn
      const exit = () => {
        const end = left;
        const kept = () => !end && on(st, value, false);
        if (!kept() && el.isConnected && el.matches(":popover-open")) return void requestAnimationFrame(exit);
        hid = false;
        if (kept() || !el.isConnected) return;
        for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) if (p.popover === "auto" && !p.contains(el)) return end?.();
        // data-closing first: shown again for its exit, not opened; where it was (its anchor), the
        // focus left where it went (not taken by an autofocus in it)
        el.setAttribute("data-closing", "");
        el.removeAttribute("data-leaving");
        const a = document.activeElement as HTMLElement | null;
        el.showPopover({ source: from });
        if (document.activeElement !== a) (document.activeElement as HTMLElement).blur(), a?.focus();
        // its exit from its open look: a browser that styled it hidden meanwhile (Firefox, hit testing
        // a click's pointerup) shows it from its @starting-style, which its entry's transitions end
        el.removeAttribute("data-closing");
        const shown = el.getAnimations({ subtree: true });
        for (const t of shown) (t as CSSTransition).transitionProperty && t.finish();
        if (end) el.setAttribute("data-leaving", "");
        shut(el, kept, () => (hide(), end?.()), shown);
      };
      queueMicrotask(exit);
    }
    platform = false;
  });
  const show = () => {
    if (!on(st, value, false)) return;
    // opened again while its exit played: open at once (its CSS back, the platform's closes its own
    // again), no toggle: a menu's focus, a select's, given here
    if (el.matches(":popover-open")) return void (again(el) && (el as Moving).$f?.());
    // made with its signal on: open once it is in the page
    if (!el.isConnected) return void queueMicrotask(() => el.isConnected && show());
    el.showPopover();
  };
  effect(() => {
    if (on(st, value)) platform || show();
    else if (!platform && el.matches(":popover-open")) inside(el), shut(el, () => on(st, value, false), hide);
  });
  onCleanup(() => {
    // (a list takes its row from the page first: the browser hid it by then, with no event, #737)
    if (!el.matches(":popover-open") && !hid && (el.isConnected || !on(st, value, false))) return;
    gone = true;
    // (it stays for its exit: no button's any more, or a click there would show it and not the one made in its place)
    for (const [b] of t.buttons) if (b.popoverTargetElement === el) b.popoverTargetElement = null;
    // (hidden by the platform: its exit played once it is shown again, by `exit`)
    goes(el, hide, (end) => hid && (left = end));
    // the signal off, unless another popover of it was made in its place by this change (#353)
    queueMicrotask(() => t.el === el && on(st, value, false) && off(st, value));
  });
}

/** A context menu opened another way after (its button, code): where its CSS puts it; shown again for its exit (#98), where it was. */
const reset = (e: Event) => {
  const el = e.target as HTMLElement;
  if ((e as ToggleEvent).newState !== "open" || placing || el.hasAttribute("data-closing")) return;
  el.removeEventListener("beforetoggle", reset);
  for (const k of ["position", "margin", "inset", "maxHeight", "boxSizing", "overflowY"] as const) el.style[k] = "";
};

/**
 * A `contextmenu` event, with what the innermost area it came to does of it. Done from the window, the last it comes to:
 * after the app's own handlers, delegated from the document. One that calls preventDefault() has a menu of its own (#608).
 * One that stops the event keeps it from the window: done as soon as it has returned (a microtask, which the browser
 * runs before the next listener).
 */
export type Asked = Event & { $area?: () => void };
const answer = (e: Asked) => e.defaultPrevented || e.$area?.();

/**
 * `contextmenu={signal}` (compiled; HTML's old attribute, a menu's id once): a right click, a long press,
 * the ContextMenu key or Shift+F10 in the element opens the menu (or popover) of the same signal and
 * `value` where the pointer is, kept on the screen (of areas one in another, the innermost's); opened
 * another way after, it is where its CSS puts it.
 */
export function $contextmenu(area: HTMLElement, s: State, value?: unknown) {
  if (tied(area, "contextmenu")) return;
  if (process.env.NODE_ENV !== "production") oneValue(area, "contextmenu", s, now(value));
  let t!: Slot;
  keyed(value, (v) => void (t = slot(s, v)));
  // a pointer pressed in it, not yet released (its release found anywhere: it may leave the area), and
  // the menu to open once it is
  let held = false;
  let then: (() => void) | undefined;
  const ends = ["pointerup", "pointercancel"];
  const up = () => {
    held = false;
    for (const t of ends) document.removeEventListener(t, up, true);
    // after the platform's light dismiss for this release, which would close it
    if (then) setTimeout(then), (then = undefined);
  };
  area.addEventListener("pointerdown", () => {
    held = true;
    for (const t of ends) document.addEventListener(t, up, true);
  });
  area.addEventListener("contextmenu", (e: MouseEvent & Asked) => {
    if (t.el === undefined || e.$area) return;
    // (stopped already by another listener of the element, or on its way up)
    const stopped = () => e.cancelBubble && queueMicrotask(() => answer(e));
    for (const k of ["stopPropagation", "stopImmediatePropagation"] as const) {
      const stop = e[k];
      e[k] = () => (stop.call(e), stopped());
    }
    stopped();
    // (the same function: there once, whatever the areas)
    area.ownerDocument.defaultView?.addEventListener("contextmenu", answer);
    // from the keyboard, no pointer: under the focused element's corner
    let { clientX: x, clientY: y } = e;
    if (!x && !y) ({ left: x, bottom: y } = (e.target as Element).getBoundingClientRect());
    // the menu in the page; one made only while open (behind a condition), gone since: the signal makes
    // it again, placed once it is in the page (in this task's microtasks, before the page is drawn)
    const open = (n = 4) =>
      t.el!.isConnected ? place(t.el!, x, y) : n === 4 ? (put(s, value), queueMicrotask(() => open(n - 1))) : n > 0 && queueMicrotask(() => open(n - 1));
    // fired as the button is pressed (Firefox, every browser on macOS and Linux, a long press): opened
    // once it is released (#129)
    e.$area = () => (e.preventDefault(), held ? (then = open) : open());
  });
  const place = (el: HTMLElement, x: number, y: number) => {
    const st = el.style;
    st.position = "fixed";
    st.margin = "0";
    st.inset = "0 auto auto 0";
    el.addEventListener("beforetoggle", reset);
    placing = true;
    // open already (a right click does not close it): moved, a menu's focus given again (the click took it)
    if (on(s, value, false)) opened(el, t), (el as Moving).$f?.();
    put(s, value);
    placing = false;
    // on the screen: taller than it, it scrolls; moved back by what goes past the right or bottom edge, in CSS, so
    // it follows the window (#652). Its size as it is laid out, with no scale of its enter; in the px of its `zoom`
    const z = (el as { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    if (el.offsetHeight * z > innerHeight) (st.maxHeight = "100%"), (st.boxSizing = "border-box"), (st.overflowY = "auto");
    const at = (n: number, size: number) => `max(0px, min(${n / z}px, 100% - ${size}px))`;
    st.inset = `${at(y, el.offsetHeight)} auto auto ${at(x, el.offsetWidth)}`;
  };
}

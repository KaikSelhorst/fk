// toast (compiled, see GUIDELINES.md, "Components"): a message shown while its signal holds its `value`
// (a list of them: has it), gone after its time: `data-duration` in ms (5000; 0 or Infinity: it stays).
// The time waits while the pointer or the focus is on one of the signal's toasts (the stack holds still)
// and while the page is hidden. Read out by a screen reader, its buttons' text left out, and again once its text changes.
import { onCleanup } from "../reactive";
import { later, now, off, on, tied, type State } from "./shared";

/** Per signal: its toasts' syncs, each with its value, and how many of them have the pointer or the focus. */
const groups = new WeakMap<object, { held: number; all: Map<(ms?: unknown) => void, unknown>; said?: boolean }>();

/** Where toasts are read out: there before they come, as a live region must be. */
let region: HTMLElement | undefined;
/** What is not inert: the modal dialog on top, where the focus is (else the last one), or the body. */
function top(doc: Document, root: Document | ShadowRoot): Element {
  const modal = "dialog:modal";
  return root.activeElement?.closest(modal) ?? doc.activeElement?.closest(modal) ?? [...doc.querySelectorAll(modal), ...root.querySelectorAll(modal)].at(-1) ?? doc.body;
}
/**
 * The region in a dialog: neither the first child nor the last, which the app's CSS has rules for
 * (`:last-child`, `* + *`: the dialog changed its size); in what holds all of it, a `<form>`, when it is the only one.
 */
function put(r: HTMLElement, to: Element, body: Element) {
  while (to !== body && to.childElementCount === 1 && /^(?:div|form|section|article|main)$/.test(to.firstElementChild!.localName)) to = to.firstElementChild!;
  to.insertBefore(r, to === body ? null : to.lastElementChild);
}
/** What is read of a toast: its text and its images' `alt`, without its buttons nor what is hidden, a space where a line ends (#794). */
const words = (n: Node): string =>
  [...n.childNodes]
    .map((c) => {
      if (c.nodeType !== 1) return c.nodeType === 3 ? c.textContent : "";
      const e = c as HTMLImageElement;
      const { display } = getComputedStyle(e);
      if (display === "none" || e.matches("button,[aria-hidden=true]")) return "";
      return display === "inline" && !e.matches("br,img") ? words(e) : ` ${e.alt ?? words(e)} `;
    })
    .join("");
function announce(el: HTMLElement, text: string) {
  if (region === undefined) {
    region = document.createElement("div");
    region.setAttribute("role", "status");
    // (a status is read whole each time: "Saved", then "Saved Copied")
    region.setAttribute("aria-atomic", "false");
    region.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
  }
  const r = region;
  const doc = el.ownerDocument;
  const root = el.getRootNode() as Document | ShadowRoot;
  // each its own line, added (several at once are each read), gone once read
  const line = document.createElement("p");
  line.textContent = text;
  // (the toast itself is not kept meanwhile)
  const say = (there?: boolean) => {
    const to = top(doc, root);
    // a dialog whose exit plays ("Saved", as it closes) takes what is in it along: once it is closed
    const closing = to.hasAttribute("data-closing");
    if (!closing && (r.closest("dialog") ?? r.parentNode) !== to) r.replaceChildren(), put(r, to, doc.body), (there = false);
    if (closing || !there) return void setTimeout(say, 100, true);
    r.append(line);
    setTimeout(() => line.remove(), 7000);
  };
  say();
}

/** `toast={signal}` (compiled): turns the signal off (out of its list) once its time ends. */
export function $toast(el: HTMLElement, s: State, value?: unknown) {
  if (tied(el, "toast")) return;
  const g = groups.get(s) ?? (groups.set(s, { held: 0, all: new Map() }), groups.get(s)!);
  // its time, read once it is made (its attributes written) and as it changes: none yet, so nothing runs out before
  let left = Infinity;
  let start = 0;
  let t: ReturnType<typeof setTimeout>;
  let paused = true;
  let over = false;
  let inside = false;
  let gone = false;
  // (`ms`: its time, given or given again)
  const sync = (ms?: unknown) => {
    if (typeof ms === "number") clearTimeout(t), (paused = true), (left = ms > 0 && ms < 1e9 ? ms : Infinity);
    const p = g.held > 0 || document.hidden;
    if (p === paused || left > 1e9) return;
    paused = p;
    // (held past its time, its timer late: none left, so it goes as soon as it is let go)
    if (p) clearTimeout(t), (left = Math.max(0, left - (Date.now() - start)));
    else (start = Date.now()), (t = setTimeout(() => on(s, value, false) && off(s, value), left));
  };
  // this toast holds the stack while the pointer or the focus is on it
  // (not once it is gone: its exit playing, it is still in the page, and it was counted out)
  const hold = (set: () => void) => {
    if (gone) return;
    const was = over || inside;
    set();
    if ((over || inside) === was) return;
    g.held += was ? -1 : 1;
    g.all.forEach((_, f) => f());
  };
  el.addEventListener("pointerenter", () => hold(() => (over = true)));
  el.addEventListener("pointerleave", () => hold(() => (over = false)));
  el.addEventListener("focusin", () => hold(() => (inside = true)));
  el.addEventListener("focusout", (e) => hold(() => (inside = el.contains(e.relatedTarget as Node))));
  g.all.set(sync, value);
  document.addEventListener("visibilitychange", sync);
  let ms: string | null | undefined;
  let text: string | undefined;
  let wait: ReturnType<typeof setTimeout>;
  // as it is made, and as it changes ("Uploading…", then "Uploaded"): its time starts again, and it is read again (#793)
  const look = () => {
    const d = el.getAttribute("data-duration");
    if (d !== ms) {
      const n = (ms = d) === null ? 5000 : +d!;
      // not a number of ms: it would stay for ever, unsaid
      if (process.env.NODE_ENV !== "production" && !(n >= 0))
        console.warn(`fk: toast's data-duration is its time in ms (a number, 0 or Infinity to stay), and got ${JSON.stringify(d)}: it stays until its signal leaves it out`);
      // for those of its value too: two equal strings are one message, out of the list together (#792)
      g.all.forEach((v, f) => now(v) === now(value) && f(n));
    }
    const was = text;
    if (was === (text = words(el).replace(/\s+/g, " ").trim())) return;
    clearTimeout(wait);
    // (once it stays: not at each step of a percentage or a countdown)
    wait = setTimeout(() => text && el.isConnected && announce(el, text), was === undefined ? 0 : 1200);
  };
  const changes = new MutationObserver(look);
  onCleanup(() => {
    gone = true;
    clearTimeout(t);
    clearTimeout(wait);
    changes.disconnect();
    g.all.delete(sync);
    if (over || inside) (g.held--, g.all.forEach((_, f) => f()));
    document.removeEventListener("visibilitychange", sync);
  });
  later(() => {
    // (gone before it was made: no time of its own left running, to take a later toast's value out)
    if (gone) return;
    look();
    if (process.env.NODE_ENV !== "production" && now(value) !== undefined && !g.said && [...g.all].some(([f, v]) => f !== sync && now(v) === now(value))) {
      g.said = true;
      console.warn(`fk: two toasts of one signal have the same value (${typeof now(value) === "string" ? JSON.stringify(now(value)) : "the same item"}): they are one message, and go together. Give each its own: an object per message, { text: "Saved" }`);
    }
    changes.observe(el, { attributes: true, characterData: true, childList: true, subtree: true });
  });
}

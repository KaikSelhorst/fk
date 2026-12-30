// toast (compiled, see GUIDELINES.md, "Components"): a message shown while its signal holds its `value`
// (a list of them: has it), gone after its time: `data-duration` in ms (5000; 0 or Infinity: it stays).
// The time waits while the pointer or the focus is on one of the signal's toasts (the stack holds still)
// and while the page is hidden. Read out by a screen reader, its buttons' text left out.
import { onCleanup } from "../reactive";
import { later, off, on, tied, type State } from "./shared";

/** Per signal: its toasts' syncs, and how many of them have the pointer or the focus. */
const groups = new WeakMap<object, { held: number; all: Set<() => void> }>();

/** Where toasts are read out: there before they come, as a live region must be. */
let region: HTMLElement | undefined;
function announce(el: HTMLElement) {
  if (region === undefined) {
    region = document.createElement("div");
    region.setAttribute("role", "status");
    region.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)";
    document.body.append(region);
  }
  const copy = el.cloneNode(true) as HTMLElement;
  for (const b of copy.querySelectorAll("button")) b.remove();
  // each its own line, added (several at once are each read), gone once read
  const line = document.createElement("p");
  line.textContent = copy.textContent!.trim();
  setTimeout(() => region!.append(line), 100);
  setTimeout(() => line.remove(), 7000);
}

/** `toast={signal}` (compiled): turns the signal off (out of its list) once its time ends. */
export function $toast(el: HTMLElement, s: State, value?: unknown) {
  if (tied(el, "toast")) return;
  const g = groups.get(s) ?? (groups.set(s, { held: 0, all: new Set() }), groups.get(s)!);
  // its time, read once it is made (its attributes written): none yet, so nothing runs out before
  let left = 0;
  let timed = false;
  let start = 0;
  let t: ReturnType<typeof setTimeout>;
  let paused = true;
  let over = false;
  let inside = false;
  let gone = false;
  const sync = () => {
    const p = g.held > 0 || document.hidden;
    if (p === paused || !timed) return;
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
    for (const f of g.all) f();
  };
  el.addEventListener("pointerenter", () => hold(() => (over = true)));
  el.addEventListener("pointerleave", () => hold(() => (over = false)));
  el.addEventListener("focusin", () => hold(() => (inside = true)));
  el.addEventListener("focusout", (e) => hold(() => (inside = el.contains(e.relatedTarget as Node))));
  g.all.add(sync);
  document.addEventListener("visibilitychange", sync);
  onCleanup(() => {
    gone = true;
    clearTimeout(t);
    g.all.delete(sync);
    if (over || inside) (g.held--, g.all.forEach((f) => f()));
    document.removeEventListener("visibilitychange", sync);
  });
  later(() => {
    // (gone before it was made: no time of its own left running, to take a later toast's value out)
    if (gone) return;
    const d = el.getAttribute("data-duration");
    left = d === null ? 5000 : +d;
    timed = left > 0 && left < 1e9;
    // not a number of ms: it would stay for ever, unsaid
    if (process.env.NODE_ENV !== "production" && !(left >= 0))
      console.warn(`fk: toast's data-duration is its time in ms (a number, 0 or Infinity to stay), and got ${JSON.stringify(d)}: it stays until its signal leaves it out`);
    sync();
    el.isConnected && announce(el);
  });
}

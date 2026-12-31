// fk/virtual: a list that renders only the rows in view.
//
//   <VirtualList each={items} rowHeight={32} height={600}>
//     {(item, index) => <div class="row">{index.value}: {item.value.name}</div>}
//   </VirtualList>
//
// - A pool of rows: as many as fit in the viewport, plus `overscan` on each
//   side. A row keeps its item while that one is in the window, and then shows
//   one that came in: scrolling by one row changes one row, none is created.
// - The rows are in the document in the list's order (what Tab, a screen
//   reader and a copy follow, #638): the one that changes ends is moved.
// - The row with the focus, or with something open in it (a dialog, a popover),
//   keeps its item, out of the window too, one more row made meanwhile: a key
//   pressed after a scroll (#639), or after an item came in above (#733), acts on
//   what the reader focused, not on the item that took its place. The item is
//   found by its identity, or by its key with `by`: in a list fetched again (#759).
// - Rows have one height, `rowHeight` (px). `height` sets the viewport's
//   height; without it the element's own (from CSS) is measured.
// - `item` and `index` are signals: a row of the pool shows another item as
//   the list scrolls. A store array works as with `<For by="index">`.
// - On the server, the first rows are rendered (those of `height`, or the
//   overscan without it); hydration takes them over.
// - A list taller than MAX px (browsers cap an element's height: Chromium at
//   2^25 px, Firefox at about 17.9M) is scaled: the scroller's content is MAX
//   px, a scroll position is the same fraction of the list, and the rows are
//   placed from there (row by row as tall as written, the scrollbar faster).
//
// It is its own entry point: apps that do not import it pay nothing for it.
import { $attr, $child, $el, $ref, FkElement, For, onMount } from "./dom";
import { access, memo, onCleanup, renderEffect, signal, untrack, type Reactive, type ReadonlySignal } from "./reactive";

export interface VirtualListProps<T> {
  /** the items: an array, a signal or a store array */
  each: Reactive<readonly T[] | null | undefined>;
  /** each row's height, in px (read once) */
  rowHeight: number;
  /** the viewport's height, in px; left out: the element's own, measured */
  height?: number;
  /** the key of an item, as `<For by>`'s: by it the row with the focus, or a dialog open, finds its item in a list fetched again; left out, by the item itself (read once) */
  by?: (item: T) => unknown;
  /** rows rendered past each edge of the viewport (3) */
  overscan?: number;
  class?: string;
  style?: string;
  /** the scroller, once made (its scrollTop, to go to a row) */
  ref?: (el: HTMLElement) => void;
  /** a row: its item and its index in the list, as signals (a row shows another item as the list scrolls) */
  children: (item: ReadonlySignal<T>, index: ReadonlySignal<number>) => any;
  [key: string]: any;
}

const OWN = new Set(["each", "rowHeight", "height", "by", "overscan", "class", "style", "children"]);
/** The tallest the scroller's content is made, in px: under every engine's limit (see above). */
const MAX = 15_000_000;

/** A row of the pool: its element, once made, and the key of the item it shows. */
type Row = { el?: Element; key?: unknown };
/** What is open in a row (in `:is()`, a browser that does not know one leaves it out). */
const OPEN = ":is(:popover-open,dialog[open])";

/** Where the item of `key`, which was at `i`, is now: the nearest one (as near, the one below: more came in above), or -1. */
function whereIs<T>(list: readonly T[], by: (item: T) => unknown, key: unknown, i: number) {
  for (let d = 0; d <= i || i + d < list.length; d++) {
    if (i + d < list.length && by(list[i + d]!) === key) return i + d;
    if (d <= i && i - d < list.length && by(list[i - d]!) === key) return i - d;
  }
  return -1;
}

/** A scrolling list that renders only the rows in view (and `overscan` around them), from a pool of rows. */
export function VirtualList<T>(props: VirtualListProps<T>): Element {
  const h = untrack(() => props.rowHeight);
  const by = untrack(() => props.by) ?? ((item: T): unknown => item);
  const top = signal(0);
  const measured = signal(0);
  const viewport = memo(() => props.height ?? measured.value);
  const list = () => access(props.each) ?? [];
  const total = memo(() => list().length);
  // the content's height, at most MAX; the list's offset at the viewport's top (past MAX, the scroll
  // position's fraction of the list), and how far the rows are drawn from it (0 below MAX)
  const height = memo(() => Math.min(total.value * h, MAX));
  const offset = memo(() => {
    const full = total.value * h;
    if (full <= MAX) return top.value;
    const room = MAX - viewport.value;
    return room > 0 ? Math.min(1, top.value / room) * (full - viewport.value) : 0;
  });
  const shift = memo(() => offset.value - top.value);
  // rows in the pool: those that fit (one more when the top one is cut), and the overscan
  const size = memo(() => Math.min(total.value, Math.ceil(viewport.value / h) + 1 + 2 * (props.overscan ?? 3)));
  // the window's first index, kept inside the list
  const start = memo(() => Math.max(0, Math.min(Math.floor(offset.value / h) - (props.overscan ?? 3), total.value - size.value)));
  // what has the focus in the list, as its rows change
  let focused: HTMLElement | null = null;
  // the pool, in the list's order, and the index that each row shows
  const pool = memo<Map<Row, number>>((rows = new Map()) => {
    const s = start.value;
    const n = size.value;
    const l = list();
    const count = l.length;
    // (which may be in a shadow root; not asked as the list is made)
    const a = typeof document !== "undefined" && rows.size > 0 ? ((outer.getRootNode() as Document).activeElement as HTMLElement | null) : null;
    focused = a != null && a !== outer && outer.contains(a) ? a : null;
    const busy: Element[] = rows.size > 0 && typeof document !== "undefined" ? [...outer.querySelectorAll(OPEN)] : [];
    if (focused !== null) busy.push(focused);
    // those rows, by index: each where its item is now; then, one whose item is gone, where it was (a list fetched
    // again: another object, the same place), if there is such a place, or it goes
    const held = new Map<number, Row>();
    const gone = new Map<Row, number>();
    if (busy.length > 0) {
      for (const [r, i] of rows)
        if (busy.some((e) => r.el?.contains(e))) {
          const to = untrack(() => whereIs(l, by, r.key, i));
          to < 0 || held.has(to) ? gone.set(r, i) : held.set(to, r);
          rows.delete(r);
        }
      for (const [r, i] of gone) i < count && !held.has(i) && held.set(i, r);
    }
    // the others (scrolling, nearly always all of them): each where it is, if that is in the window and free
    const kept: Row[] = [];
    const free: Row[] = [];
    for (const [r, i] of rows)
      if (i >= s && i < s + n && !(held.size > 0 && held.has(i))) kept[i - s] = r;
      else free.push(r);
    const next = new Map<Row, number>();
    // (its key read here, tracked: a store's item that is given another's values is another item)
    const put = (r: Row, i: number) => ((r.key = by(l[i]!)), next.set(r, i));
    const out = held.size > 0 ? [...held].filter(([i]) => i < s || i >= s + n).sort((a, b) => a[0] - b[0]) : [];
    for (const [i, r] of out) i < s && put(r, i);
    for (let i = s, f = 0; i < s + n; i++) put(kept[i - s] ?? held.get(i) ?? free[f++] ?? {}, i);
    for (const [i, r] of out) i >= s && put(r, i);
    return next;
  });

  const row = (r: Row) => {
    // (one that the pool is about to drop may run once more: it keeps its index, and its item)
    let was = 0;
    const index = memo(() => (was = pool.value.get(r) ?? was));
    let last: T;
    const item = memo(() => {
      const l = list();
      const i = index.value;
      return i < l.length ? (last = l[i]!) : last;
    });
    const el = (r.el = $el("div"));
    // (the row with the focus, far below in a list past MAX: the content's last, not making it taller)
    $attr(el, "style", () => `position:absolute;top:0;left:0;right:0;height:${h}px;transform:translateY(${Math.min(index.value * h - shift.value, height.value - h)}px)`);
    $child(el, props.children(item, index), false);
    return el;
  };

  // made inside the scroller's $child: hydrating, each $el takes the next element in place
  const Inner = () => {
    const inner = $el("div");
    $attr(inner, "style", () => `position:relative;height:${height.value}px`);
    $child(inner, new FkElement(For, { each: () => [...pool.value.keys()], children: row }), false);
    return inner;
  };

  const outer = $el("div") as HTMLElement;
  $attr(outer, "class", () => props.class ?? null);
  $attr(outer, "style", () => (props.height !== undefined ? `height:${props.height}px;` : "") + "overflow-y:auto;" + (props.style ?? ""));
  // the other props: attributes (live when they are getters) and `on…` handlers
  for (const k of Object.keys(props)) {
    if (OWN.has(k) || k === "$tie") continue;
    // (noted for `$tie`, as any element's: see setProp)
    if (k === "enter" || k === "leave") {
      (outer as unknown as Record<string, unknown>)["$$" + k] = true;
      continue;
    }
    if (k === "ref") {
      $ref(outer, props.ref);
      continue;
    }
    const d = Object.getOwnPropertyDescriptor(props, k)!;
    // on…, any case: a handler, read once, or nothing (a string would be an inline handler)
    if (/^on/i.test(k)) {
      const f = props[k];
      if (typeof f === "function") outer.addEventListener(k.charCodeAt(2) === 58 /* on:name, as written */ ? k.slice(3) : k.slice(2).toLowerCase(), f as EventListener);
    } else $attr(outer, k, d.get !== undefined ? () => props[k] : d.value);
  }
  $ref(outer, props.$tie);
  outer.addEventListener("scroll", () => (top.value = outer.scrollTop), { passive: true });
  $child(outer, new FkElement(Inner, {}), false);
  // the rows moved (the For is done with this change), in a browser with no moveBefore(): it took the focus off
  // the row that had it, given back at once, so what the app does with the focus next is what stays
  renderEffect(() => {
    pool.value;
    const a = focused;
    focused = null;
    // (nothing has it: asked of the page, as a shadow root says nothing of what has it outside)
    if (a?.isConnected && (document.activeElement ?? document.body) === document.body) untrack(() => a.focus({ preventScroll: true }));
  });

  let ro: ResizeObserver | undefined;
  onMount(() => {
    // a page restored scrolled (hydration, back navigation)
    top.value = outer.scrollTop || 0;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(() => (measured.value = outer.clientHeight || 0));
      ro.observe(outer);
    } else measured.value = outer.clientHeight || 0;
  });
  onCleanup(() => ro?.disconnect());
  return outer;
}

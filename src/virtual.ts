// fk/virtual: a list that renders only the rows in view.
//
//   <VirtualList each={items} rowHeight={32} height={600}>
//     {(item, index) => <div class="row">{index.value}: {item.value.name}</div>}
//   </VirtualList>
//
// - A fixed pool of rows: as many as fit in the viewport, plus `overscan` on
//   each side. Row k shows the item i of the window with i % pool === k, so
//   scrolling by one row moves one row (its item and position change);
//   nothing is created or disposed while scrolling.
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
import { $attr, $child, $el, $ref, FkElement, Index, onMount } from "./dom";
import { access, memo, onCleanup, signal, untrack, type Reactive, type ReadonlySignal } from "./reactive";

export interface VirtualListProps<T> {
  /** the items: an array, a signal or a store array */
  each: Reactive<readonly T[] | null | undefined>;
  /** each row's height, in px (read once) */
  rowHeight: number;
  /** the viewport's height, in px; left out: the element's own, measured */
  height?: number;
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

const OWN = new Set(["each", "rowHeight", "height", "overscan", "class", "style", "children"]);
/** The tallest the scroller's content is made, in px: under every engine's limit (see above). */
const MAX = 15_000_000;

/** A scrolling list that renders only the rows in view (and `overscan` around them), from a fixed pool of rows. */
export function VirtualList<T>(props: VirtualListProps<T>): Element {
  const h = untrack(() => props.rowHeight);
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
  const pool = memo(() => Array.from({ length: size.value }, (_, k) => k));

  const row = (slot: ReadonlySignal<number>) => {
    const k = slot.peek();
    const index = memo(() => {
      const s = start.value;
      const n = size.value;
      return s + ((k - (s % n) + n) % n);
    });
    // a row the pool is about to drop may run once more past the end: it keeps its item
    let last: T;
    const item = memo(() => {
      const l = list();
      const i = index.value;
      return i < l.length ? (last = l[i]!) : last;
    });
    const el = $el("div");
    $attr(el, "style", () => `position:absolute;top:0;left:0;right:0;height:${h}px;transform:translateY(${index.value * h - shift.value}px)`);
    $child(el, props.children(item, index), false);
    return el;
  };

  // made inside the scroller's $child: hydrating, each $el takes the next element in place
  const Inner = () => {
    const inner = $el("div");
    $attr(inner, "style", () => `position:relative;height:${height.value}px`);
    $child(inner, new FkElement(Index, { each: pool, children: row }), false);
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

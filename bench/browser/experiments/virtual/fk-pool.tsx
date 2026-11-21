// A virtual list in fk with a fixed pool of rows: row k shows the item i in
// the window with i % P === k. When the window moves by one row, one row
// changes its item and position; nothing is created or disposed.
import { memo, render, signal, type Reactive } from "fk";

// a value or something live, read the same way
const read = <T,>(v: Reactive<T>): T => (typeof v === "function" ? (v as () => T)() : v !== null && typeof v === "object" && "value" in v ? (v as { value: T }).value : v);

function VirtualList<T>(props: {
  each: Reactive<readonly T[]>;
  rowHeight: number;
  height: number;
  overscan?: number;
  children: (item: { readonly value: T }, index: () => number) => any;
}) {
  const top = signal(0);
  const overscan = props.overscan ?? 5;
  const h = props.rowHeight;
  const P = Math.ceil(props.height / h) + 2 * overscan;
  const total = memo(() => read(props.each).length);
  // the first index of the window, kept inside the list
  const start = memo(() => Math.max(0, Math.min(Math.floor(top.value / h) - overscan, total.value - P)));
  const rows = [];
  for (let k = 0; k < P; k++) {
    // the index this row shows: changes only when the window passes it
    const i = memo(() => {
      const s = start.value;
      return s + ((k - (s % P) + P) % P);
    });
    rows.push(
      <div style={`position:absolute;top:0;left:0;width:100%;transform:translateY(${i.value * h}px);display:${i.value < total.value ? "block" : "none"}`}>
        {props.children(
          {
            get value() {
              return read(props.each)[i.value]!;
            },
          },
          () => i.value,
        )}
      </div>,
    );
  }
  return (
    <div id="scroller" style={`height:${props.height}px;overflow:auto`} onScroll={(e: Event) => (top.value = (e.currentTarget as HTMLElement).scrollTop)}>
      <div style={`position:relative;height:${total.value * h}px`}>{rows}</div>
    </div>
  );
}

const items = signal<string[]>([]);
render(
  <VirtualList each={items} rowHeight={30} height={600}>
    {(item) => (
      <div class="row" style="height:30px">
        {item.value ?? ""}
      </div>
    )}
  </VirtualList>,
  document.getElementById("main")!,
);
(window as any).ops = {
  prepare: (n: number) => ((window as any).data = Array.from({ length: n }, (_, i) => `row ${i}`)),
  mount: () => (items.value = (window as any).data),
};

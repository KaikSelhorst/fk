// A virtual list in fk (prototype): only the visible rows (plus an overscan)
// are in the DOM. Rows are keyed by item index and each one is placed on its
// own: crossing a row boundary creates the row that enters and disposes the
// one that leaves; the others are not touched.
import { For, memo, render, signal, type Reactive } from "fk";

// a value or something live, read the same way
const read = <T,>(v: Reactive<T>): T => (typeof v === "function" ? (v as () => T)() : v !== null && typeof v === "object" && "value" in v ? (v as { value: T }).value : v);

function VirtualList<T>(props: {
  each: Reactive<readonly T[]>;
  rowHeight: number;
  height: number;
  overscan?: number;
  children: (item: { readonly value: T }, index: number) => any;
}) {
  const top = signal(0);
  const overscan = props.overscan ?? 5;
  const total = memo(() => read(props.each).length);
  // the indexes to render; a new array only when a row boundary is crossed
  const first = memo(() => Math.floor(top.value / props.rowHeight));
  const indexes = memo(() => {
    const f = first.value;
    const start = Math.max(0, f - overscan);
    const end = Math.min(total.value, f + Math.ceil(props.height / props.rowHeight) + overscan);
    const out: number[] = [];
    for (let i = start; i < end; i++) out.push(i);
    return out;
  });
  return (
    <div
      id="scroller"
      style={`height:${props.height}px;overflow:auto`}
      onScroll={(e: Event) => (top.value = (e.currentTarget as HTMLElement).scrollTop)}
    >
      <div style={`position:relative;height:${total.value * props.rowHeight}px`}>
        <For each={indexes}>
          {(i: number) => (
            <div style={`position:absolute;top:0;left:0;width:100%;transform:translateY(${i * props.rowHeight}px)`}>
              {props.children(
                {
                  get value() {
                    return read(props.each)[i]!;
                  },
                },
                i,
              )}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

const items = signal<string[]>([]);
render(
  <VirtualList each={items} rowHeight={30} height={600}>
    {(item) => (
      <div class="row" style="height:30px">
        {item.value}
      </div>
    )}
  </VirtualList>,
  document.getElementById("main")!,
);
(window as any).ops = {
  prepare: (n: number) => ((window as any).data = Array.from({ length: n }, (_, i) => `row ${i}`)),
  mount: () => (items.value = (window as any).data),
};

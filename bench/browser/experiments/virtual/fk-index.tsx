// A virtual list in fk, rows recycled by position (For by="index"): scrolling keeps the
// rows and changes the item each one shows, so every row rewrites its text
// when a row boundary is crossed. Kept for comparison with fk.tsx.
import { For, memo, render, signal, type Reactive, type ReadonlySignal } from "fk";

// a value or something live, read the same way
const read = <T,>(v: Reactive<T>): T => (typeof v === "function" ? (v as () => T)() : v !== null && typeof v === "object" && "value" in v ? (v as { value: T }).value : v);

function VirtualList<T>(props: {
  each: Reactive<readonly T[]>;
  rowHeight: number;
  height: number;
  overscan?: number;
  children: (item: ReadonlySignal<T>, index: () => number) => any;
}) {
  const top = signal(0);
  const overscan = props.overscan ?? 5;
  const total = memo(() => read(props.each).length);
  // the first visible row changes only when a row boundary is crossed
  const shown = memo(() => Math.floor(top.value / props.rowHeight));
  const first = memo(() => Math.max(0, shown.value - overscan));
  const visible = memo(() => read(props.each).slice(first.value, shown.value + Math.ceil(props.height / props.rowHeight) + overscan));
  return (
    <div
      id="scroller"
      style={`height:${props.height}px;overflow:auto`}
      onScroll={(e: Event) => (top.value = (e.currentTarget as HTMLElement).scrollTop)}
    >
      <div style={`position:relative;height:${total.value * props.rowHeight}px`}>
        <div style={`transform:translateY(${first.value * props.rowHeight}px)`}>
          <For each={visible} by="index">{(item, i) => props.children(item, () => first.value + i)}</For>
        </div>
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

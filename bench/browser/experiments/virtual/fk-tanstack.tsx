// fk with TanStack Virtual's framework-agnostic core (@tanstack/virtual-core),
// wired the way its official Solid adapter is: the virtualizer computes the
// visible items, a signal tells fk when they change, and rows are keyed by
// index (rows that leave are disposed, rows that enter are created).
import { Virtualizer, elementScroll, observeElementOffset, observeElementRect, type VirtualItem } from "@tanstack/virtual-core";
import { For, memo, onCleanup, onMount, render, signal } from "fk";

const items = signal<string[]>([]);

function List() {
  let scroller: HTMLDivElement | undefined;
  const version = signal(0);
  const v = new Virtualizer<HTMLDivElement, Element>({
    count: 0,
    getScrollElement: () => scroller ?? null,
    estimateSize: () => 30,
    overscan: 5,
    scrollToFn: elementScroll,
    observeElementOffset,
    observeElementRect,
    onChange: () => version.value++,
  });
  onMount(() => {
    const cleanup = v._didMount();
    v._willUpdate();
    onCleanup(cleanup);
  });
  const rows = memo<VirtualItem[]>(() => {
    v.setOptions({ ...v.options, count: items.value.length });
    v._willUpdate();
    version.value;
    return v.getVirtualItems();
  });
  const total = memo(() => (rows.value, v.getTotalSize()));
  return (
    <div id="scroller" ref={(el: HTMLDivElement) => (scroller = el)} style="height:600px;overflow:auto">
      <div style={`position:relative;height:${total.value}px`}>
        <For each={rows} by={(r: VirtualItem) => r.index}>
          {(r: { value: VirtualItem }) => (
            <div class="row" style={`position:absolute;top:0;left:0;width:100%;height:30px;transform:translateY(${r.value.start}px)`}>
              {items.peek()[r.value.index]}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

render(<List />, document.getElementById("main")!);
(window as any).ops = {
  prepare: (n: number) => ((window as any).data = Array.from({ length: n }, (_, i) => `row ${i}`)),
  mount: () => (items.value = (window as any).data),
};

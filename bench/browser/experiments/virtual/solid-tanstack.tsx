// Solid with TanStack Virtual's official adapter (@tanstack/solid-virtual),
// as its documentation writes a fixed-size list.
import { createVirtualizer } from "@tanstack/solid-virtual";
import { createSignal, For } from "solid-js";
import { render } from "solid-js/web";

const [items, setItems] = createSignal<string[]>([]);

function List() {
  let scroller!: HTMLDivElement;
  const v = createVirtualizer({
    get count() {
      return items().length;
    },
    getScrollElement: () => scroller,
    estimateSize: () => 30,
    overscan: 5,
  });
  return (
    <div id="scroller" ref={scroller} style="height:600px;overflow:auto">
      <div style={{ position: "relative", height: `${v.getTotalSize()}px` }}>
        <For each={v.getVirtualItems()}>
          {(r) => (
            <div
              class="row"
              style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "30px", transform: `translateY(${r.start}px)` }}
            >
              {items()[r.index]}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

render(() => <List />, document.getElementById("main")!);
(window as any).ops = {
  prepare: (n: number) => ((window as any).data = Array.from({ length: n }, (_, i) => `row ${i}`)),
  mount: () => setItems((window as any).data),
};

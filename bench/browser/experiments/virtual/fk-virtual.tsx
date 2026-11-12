// fk/virtual, as an app writes it.
import { render, signal } from "fk";
import { VirtualList } from "fk/virtual";

const items = signal<string[]>([]);
render(
  <VirtualList id="scroller" each={items} rowHeight={30} height={600} overscan={5}>
    {(item) => (
      <div class="row" style="height:30px">
        {item}
      </div>
    )}
  </VirtualList>,
  document.getElementById("main")!,
);
(window as any).ops = {
  prepare: (n: number) => ((window as any).data = Array.from({ length: n }, (_, i) => `row ${i}`)),
  mount: () => (items.value = (window as any).data),
};

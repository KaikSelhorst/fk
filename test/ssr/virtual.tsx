// fk/virtual for test/ssr.test.tsx: its first rows rendered on the server, hydrated.
import { signal } from "fk";
import { VirtualList } from "fk/virtual";

export const items = signal(Array.from({ length: 100 }, (_, i) => `row ${i}`));
export const List = () => (
  <VirtualList each={items} rowHeight={10} height={50} overscan={1} id="list">
    {(item: any, index: any) => (
      <p>
        <b>{index}</b> {item}
      </p>
    )}
  </VirtualList>
);

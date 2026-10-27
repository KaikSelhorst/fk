// The same table rendered by For (identity), For with `by` and Index, driven
// with refetch-like updates (new objects, same ids). Mode comes from ?mode=.
import { For, Index, render, signal } from "fk";

interface Row { id: number; label: string }
const make = (n: number, change = (i: number) => false): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i, label: change(i) ? `row ${i} !!!` : `row ${i}` }));

const data = signal<Row[]>([]);
const mode = new URLSearchParams(location.search).get("mode") ?? "identity";

const Table = () => (
  <table>
    <tbody>
      {mode === "identity" ? (
        <For each={data}>
          {(row: Row) => (
            <tr>
              <td>{row.id}</td>
              <td>{row.label}</td>
            </tr>
          )}
        </For>
      ) : mode === "by" ? (
        <For each={data} by={(r: Row) => r.id}>
          {(row: () => Row) => (
            <tr>
              <td>{() => row.value.id}</td>
              <td>{() => row.value.label}</td>
            </tr>
          )}
        </For>
      ) : (
        <Index each={data}>
          {(row) => (
            <tr>
              <td>{() => row.value.id}</td>
              <td>{() => row.value.label}</td>
            </tr>
          )}
        </Index>
      )}
    </tbody>
  </table>
);

render(<Table />, document.getElementById("main")!);

(window as any).ops = {
  load: () => (data.value = make(1000)),
  clear: () => (data.value = []),
  "refetch, unchanged": () => (data.value = make(1000)),
  "refetch, 1 in 10 changed": () => (data.value = make(1000, (i) => i % 10 === 0)),
  "refetch, reversed": () => (data.value = make(1000).reverse()),
};

// Idiomatic Solid: a signal per cell.
import { batch, createSignal, For } from "solid-js";
import { render } from "solid-js/web";
import { changes, grid, type DashboardApp, prepare } from "../shared";

interface Cell { get: () => number; set: (v: number) => void }
interface Row { id: number; cells: Cell[] }
const [rows, setRows] = createSignal<Row[]>([]);

render(
  () => (
    <table>
      <tbody>
        <For each={rows()}>{(row) => <tr>{row.cells.map((cell) => <td>{cell.get()}</td>)}</tr>}</For>
      </tbody>
    </table>
  ),
  document.getElementById("main")!,
);

const app: DashboardApp = {
  prepare,
  create() {
    setRows(
      grid().map((values, id) => ({
        id,
        cells: values.map((v) => {
          const [get, set] = createSignal(v);
          return { get, set };
        }),
      })),
    );
  },
  tick(t) {
    const ch = changes(t);
    const r = rows();
    batch(() => {
      for (let i = 0; i < ch.length; i += 3) r[ch[i]!]!.cells[ch[i + 1]!]!.set(ch[i + 2]!);
    });
  },
  clear() {
    setRows([]);
  },
};
(window as any).app = app;

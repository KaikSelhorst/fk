// Idiomatic fk: a signal per cell.
import { batch, For, render, signal, type Signal } from "fk";
import { changes, COLS, grid, type DashboardApp, prepare } from "../shared";

interface Row { id: number; cells: Signal<number>[] }
const rows = signal<Row[]>([]);

render(
  <table>
    <tbody>
      <For each={rows}>
        {(row: Row) => <tr>{row.cells.map((cell) => <td>{cell}</td>)}</tr>}
      </For>
    </tbody>
  </table>,
  document.getElementById("main")!,
);

const app: DashboardApp = {
  prepare,
  create() {
    rows.value = grid().map((values, id) => ({ id, cells: values.map((v) => signal(v)) }));
  },
  tick(t) {
    const ch = changes(t);
    const r = rows.value;
    batch(() => {
      for (let i = 0; i < ch.length; i += 3) r[ch[i]!]!.cells[ch[i + 1]!]!.value = ch[i + 2]!;
    });
  },
  clear() {
    rows.value = [];
  },
};
(window as any).app = app;
void COLS;

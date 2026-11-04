// fk with a store: rows are plain objects, mutated in place.
import { store, selector, render, For, batch } from "fk";
import { buildLabels } from "../../shared/data";

interface Row { id: number; label: string }
const state = store({ rows: [] as Row[], selected: -1 });
const isSelected = selector(() => state.selected);

const actions = {
  run: () => (state.rows = buildLabels(1000)),
  runlots: () => (state.rows = buildLabels(10000)),
  add: () => state.rows.push(...buildLabels(1000)),
  update: () => batch(() => {
    const rows = state.rows;
    for (let i = 0; i < rows.length; i += 10) rows[i]!.label += " !!!";
  }),
  clear: () => (state.rows = []),
  swaprows: () => {
    const rows = state.rows;
    if (rows.length > 998) {
      const t = rows[1]!;
      rows[1] = rows[998]!;
      rows[998] = t;
    }
  },
};
const remove = (row: Row) => {
  const rows = state.rows;
  rows.splice(rows.indexOf(row), 1);
};

const Button = (p: { id: keyof typeof actions; text: string }) => (
  <button id={p.id} onClick={actions[p.id]}>{p.text}</button>
);

const App = () => (
  <div class="container">
    <div class="jumbotron">
      <h1>fk-store</h1>
      <Button id="run" text="Create 1,000 rows" />
      <Button id="runlots" text="Create 10,000 rows" />
      <Button id="add" text="Append 1,000 rows" />
      <Button id="update" text="Update every 10th row" />
      <Button id="clear" text="Clear" />
      <Button id="swaprows" text="Swap Rows" />
    </div>
    <table class="table">
      <tbody>
        <For each={state.rows}>
          {(row) => (
            <tr class={isSelected(row.id) ? "danger" : ""}>
              <td class="col-md-1">{row.id}</td>
              <td class="col-md-4"><a onClick={() => (state.selected = row.id)}>{row.label}</a></td>
              <td class="col-md-1">
                <a onClick={() => remove(row)}><span class="glyphicon glyphicon-remove" aria-hidden="true" /></a>
              </td>
              <td class="col-md-6" />
            </tr>
          )}
        </For>
      </tbody>
    </table>
  </div>
);

render(<App />, document.getElementById("main")!);

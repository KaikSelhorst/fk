// Idiomatic fk, using only the framework's current API.
import { signal, selector, render, For, batch, type Signal } from "fk";
import { buildLabels } from "../../shared/data";

interface Row { id: number; label: Signal<string> }
const build = (n: number): Row[] => buildLabels(n).map((d) => ({ id: d.id, label: signal(d.label) }));

const data = signal<Row[]>([]);
const selected = signal(-1);
const isSelected = selector(selected);

const actions = {
  run: () => (data.value = build(1000)),
  runlots: () => (data.value = build(10000)),
  add: () => (data.value = [...data.value, ...build(1000)]),
  update: () => batch(() => {
    const d = data.value;
    for (let i = 0; i < d.length; i += 10) d[i]!.label.value += " !!!";
  }),
  clear: () => (data.value = []),
  swaprows: () => {
    const d = data.value.slice();
    if (d.length > 998) {
      const t = d[1]!;
      d[1] = d[998]!;
      d[998] = t;
      data.value = d;
    }
  },
};
const remove = (id: number) => (data.value = data.value.filter((r) => r.id !== id));

const Button = (p: { id: keyof typeof actions; text: string }) => (
  <button id={p.id} onClick={actions[p.id]}>{p.text}</button>
);

const App = () => (
  <div class="container">
    <div class="jumbotron">
      <h1>fk</h1>
      <Button id="run" text="Create 1,000 rows" />
      <Button id="runlots" text="Create 10,000 rows" />
      <Button id="add" text="Append 1,000 rows" />
      <Button id="update" text="Update every 10th row" />
      <Button id="clear" text="Clear" />
      <Button id="swaprows" text="Swap Rows" />
    </div>
    <table class="table">
      <tbody>
        <For each={data}>
          {(row) => (
            <tr class={() => (isSelected(row.id) ? "danger" : "")}>
              <td class="col-md-1">{row.id}</td>
              <td class="col-md-4"><a onClick={() => (selected.value = row.id)}>{row.label}</a></td>
              <td class="col-md-1">
                <a onClick={() => remove(row.id)}><span class="glyphicon glyphicon-remove" aria-hidden="true" /></a>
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

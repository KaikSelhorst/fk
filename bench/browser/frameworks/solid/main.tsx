// Idiomatic Solid (same as the official js-framework-benchmark implementation).
import { createSignal, createSelector, batch, For, type Signal } from "solid-js";
import { render } from "solid-js/web";
import { buildLabels } from "../../shared/data";

interface Row { id: number; label: () => string; setLabel: (v: string) => void }
const build = (n: number): Row[] =>
  buildLabels(n).map((d) => {
    const [label, setLabel] = createSignal(d.label);
    return { id: d.id, label, setLabel };
  });

const Button = (p: { id: string; text: string; fn: () => void }) => (
  <button id={p.id} onClick={p.fn}>{p.text}</button>
);

const App = () => {
  const [data, setData] = createSignal<Row[]>([]);
  const [selected, setSelected] = createSignal(-1);
  const isSelected = createSelector(selected);
  const run = () => setData(build(1000));
  const runLots = () => setData(build(10000));
  const add = () => setData((d) => [...d, ...build(1000)]);
  const update = () => batch(() => {
    const d = data();
    for (let i = 0; i < d.length; i += 10) d[i]!.setLabel(d[i]!.label() + " !!!");
  });
  const swapRows = () => {
    const d = data().slice();
    if (d.length > 998) {
      const t = d[1]!;
      d[1] = d[998]!;
      d[998] = t;
      setData(d);
    }
  };
  const clear = () => setData([]);
  const remove = (id: number) => setData((d) => d.filter((r) => r.id !== id));

  return (
    <div class="container">
      <div class="jumbotron">
        <h1>solid</h1>
        <Button id="run" text="Create 1,000 rows" fn={run} />
        <Button id="runlots" text="Create 10,000 rows" fn={runLots} />
        <Button id="add" text="Append 1,000 rows" fn={add} />
        <Button id="update" text="Update every 10th row" fn={update} />
        <Button id="clear" text="Clear" fn={clear} />
        <Button id="swaprows" text="Swap Rows" fn={swapRows} />
      </div>
      <table class="table">
        <tbody>
          <For each={data()}>
            {(row) => (
              <tr class={isSelected(row.id) ? "danger" : ""}>
                <td class="col-md-1" textContent={row.id} />
                <td class="col-md-4"><a onClick={() => setSelected(row.id)} textContent={row.label()} /></td>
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
};

render(() => <App />, document.getElementById("main")!);

/** @jsxImportSource react */
// Idiomatic React with hooks (same as the "react-hooks" js-framework-benchmark implementation).
import { memo, useReducer } from "react";
import { createRoot } from "react-dom/client";
import { buildLabels } from "../../shared/data";

interface Row { id: number; label: string }
interface State { data: Row[]; selected: number }
type Action = { type: "RUN" | "RUN_LOTS" | "ADD" | "UPDATE" | "CLEAR" | "SWAP_ROWS" } | { type: "REMOVE" | "SELECT"; id: number };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "RUN": return { data: buildLabels(1000), selected: 0 };
    case "RUN_LOTS": return { data: buildLabels(10000), selected: 0 };
    case "ADD": return { data: s.data.concat(buildLabels(1000)), selected: s.selected };
    case "UPDATE": {
      const d = s.data.slice();
      for (let i = 0; i < d.length; i += 10) d[i] = { ...d[i]!, label: d[i]!.label + " !!!" };
      return { data: d, selected: s.selected };
    }
    case "CLEAR": return { data: [], selected: 0 };
    case "SWAP_ROWS": {
      if (s.data.length <= 998) return s;
      const d = s.data.slice();
      const t = d[1]!;
      d[1] = d[998]!;
      d[998] = t;
      return { data: d, selected: s.selected };
    }
    case "REMOVE": return { data: s.data.filter((r) => r.id !== a.id), selected: s.selected };
    case "SELECT": return { data: s.data, selected: a.id };
  }
}

const RowView = memo(({ item, selected, dispatch }: { item: Row; selected: boolean; dispatch: (a: Action) => void }) => (
  <tr className={selected ? "danger" : ""}>
    <td className="col-md-1">{item.id}</td>
    <td className="col-md-4"><a onClick={() => dispatch({ type: "SELECT", id: item.id })}>{item.label}</a></td>
    <td className="col-md-1">
      <a onClick={() => dispatch({ type: "REMOVE", id: item.id })}><span className="glyphicon glyphicon-remove" aria-hidden="true" /></a>
    </td>
    <td className="col-md-6" />
  </tr>
));

const Button = ({ id, text, fn }: { id: string; text: string; fn: () => void }) => (
  <button id={id} onClick={fn}>{text}</button>
);

const Jumbotron = memo(({ dispatch }: { dispatch: (a: Action) => void }) => (
  <div className="jumbotron">
    <h1>react</h1>
    <Button id="run" text="Create 1,000 rows" fn={() => dispatch({ type: "RUN" })} />
    <Button id="runlots" text="Create 10,000 rows" fn={() => dispatch({ type: "RUN_LOTS" })} />
    <Button id="add" text="Append 1,000 rows" fn={() => dispatch({ type: "ADD" })} />
    <Button id="update" text="Update every 10th row" fn={() => dispatch({ type: "UPDATE" })} />
    <Button id="clear" text="Clear" fn={() => dispatch({ type: "CLEAR" })} />
    <Button id="swaprows" text="Swap Rows" fn={() => dispatch({ type: "SWAP_ROWS" })} />
  </div>
), () => true);

function App() {
  const [{ data, selected }, dispatch] = useReducer(reducer, { data: [], selected: 0 });
  return (
    <div className="container">
      <Jumbotron dispatch={dispatch} />
      <table className="table">
        <tbody>
          {data.map((item) => <RowView key={item.id} item={item} selected={selected === item.id} dispatch={dispatch} />)}
        </tbody>
      </table>
    </div>
  );
}

createRoot(document.getElementById("main")!).render(<App />);

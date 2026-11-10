// The page (Solid), rendered by app.* on the server and hydrated by client.*.
import { For } from "solid-js";
import type { PageProps, Row as R } from "../shared";

const Row = (p: { row: R; selected: boolean }) => (
  <tr class={p.selected ? "danger" : ""}>
    <td class="col-md-1">{p.row.id}</td>
    <td class="col-md-4">
      <a>{p.row.label}</a>
    </td>
    <td class="col-md-1">
      <button onClick={() => {}}>x</button>
    </td>
  </tr>
);

export const App = (p: PageProps) => (
  <div class="page">
    <header>
      <h1>{p.title}</h1>
      <p>{p.rows.length} rows</p>
    </header>
    <table class="table">
      <tbody>
        <For each={p.rows}>{(row) => <Row row={row} selected={row.id === p.selected} />}</For>
      </tbody>
    </table>
  </div>
);


/** @jsxImportSource react */
// The page (React), rendered by app.* on the server and hydrated by client.*.
import type { PageProps, Row as R } from "../shared";

const Row = (p: { row: R; selected: boolean }) => (
  <tr className={p.selected ? "danger" : ""}>
    <td className="col-md-1">{p.row.id}</td>
    <td className="col-md-4">
      <a>{p.row.label}</a>
    </td>
    <td className="col-md-1">
      <button onClick={() => {}}>x</button>
    </td>
  </tr>
);

export const App = (p: PageProps) => (
  <div className="page">
    <header>
      <h1>{p.title}</h1>
      <p>{p.rows.length} rows</p>
    </header>
    <table className="table">
      <tbody>
        {p.rows.map((row) => (
          <Row key={row.id} row={row} selected={row.id === p.selected} />
        ))}
      </tbody>
    </table>
  </div>
);


/** @jsxImportSource react */
// Idiomatic React: the grid is state; each tick replaces the rows it touches,
// memoized rows and cells skip the rest.
import { memo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { changes, grid, type DashboardApp, prepare } from "../shared";

const Cell = memo(({ v }: { v: number }) => <td>{v}</td>);
const Row = memo(({ cells }: { cells: number[] }) => (
  <tr>
    {cells.map((v, c) => (
      <Cell key={c} v={v} />
    ))}
  </tr>
));

let setGrid: (g: number[][]) => void = () => {};
let current: number[][] = [];

function App() {
  const [g, set] = useState<number[][]>([]);
  setGrid = (next) => {
    current = next;
    set(next);
  };
  return (
    <table>
      <tbody>
        {g.map((cells, id) => (
          <Row key={id} cells={cells} />
        ))}
      </tbody>
    </table>
  );
}

createRoot(document.getElementById("main")!).render(<App />);

const app: DashboardApp = {
  prepare,
  create() {
    flushSync(() => setGrid(grid()));
  },
  tick(t) {
    const ch = changes(t);
    const next = current.slice();
    const copied = new Set<number>();
    for (let i = 0; i < ch.length; i += 3) {
      const r = ch[i]!;
      if (!copied.has(r)) {
        next[r] = next[r]!.slice();
        copied.add(r);
      }
      next[r]![ch[i + 1]!] = ch[i + 2]!;
    }
    flushSync(() => setGrid(next));
  },
  clear() {
    flushSync(() => setGrid([]));
  },
};
(window as any).app = app;

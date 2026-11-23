/** @jsxImportSource react */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ids, type AnimateApp } from "../shared";

let set: (rows: number[]) => void = () => {};
function App() {
  const [rows, setRows] = useState<number[]>([]);
  set = setRows;
  return <ul>{rows.map((i) => <li key={i} className="row">{i}</li>)}</ul>;
}
createRoot(document.getElementById("main")!).render(<App />);
(window as any).app = { show: () => flushSync(() => set(ids)), hide: () => flushSync(() => set([])) } satisfies AnimateApp;

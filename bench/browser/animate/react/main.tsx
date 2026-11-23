/** @jsxImportSource react */
// Idiomatic React 19: Motion's AnimatePresence (React has nothing for an exit).
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { DURATION, ids, type AnimateApp } from "../shared";

let set: (rows: number[]) => void = () => {};
function App() {
  const [rows, setRows] = useState<number[]>([]);
  set = setRows;
  return (
    <ul>
      <AnimatePresence>
        {rows.map((i) => (
          <motion.li key={i} className="row" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: DURATION / 1000, ease: "easeInOut" }}>
            {i}
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
createRoot(document.getElementById("main")!).render(<App />);
(window as any).app = { show: () => flushSync(() => set(ids)), hide: () => flushSync(() => set([])) } satisfies AnimateApp;

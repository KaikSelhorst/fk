/** @jsxImportSource react */
// Idiomatic React 19: a component held in a variable, createPortal per item,
// React.lazy in one Suspense.
import { lazy, Suspense, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { type ControlApp, ids, load, portalTarget, respond } from "../shared";

const A = ({ i }: { i: number }) => <span className="a">{i}</span>;
const B = ({ i }: { i: number }) => <b className="b">{i}</b>;
const L = ({ i }: { i: number }) => <i className="l">{i}</i>;

const target = portalTarget();
type State = { mode: string; which: number; View: ComponentType<{ i: number }>; Lazy: ComponentType<{ i: number }> | null };
let state: State = { mode: "", which: 0, View: A, Lazy: null };
let set: (s: State) => void = () => {};

function App() {
  const [s, setS] = useState(state);
  set = (next) => {
    state = next;
    setS(next);
  };
  if (s.mode === "dynamic") {
    const View = s.View;
    return <>{ids.map((i) => <View key={i} i={i} />)}</>;
  }
  if (s.mode === "switch")
    return (
      <>
        {ids.map((i) =>
          s.which === 0 ? (
            <span key={i} className="sa">
              {i}
            </span>
          ) : s.which === 1 ? (
            <b key={i} className="sb">
              {i}
            </b>
          ) : (
            <i key={i} className="sc">
              {i}
            </i>
          ),
        )}
      </>
    );
  if (s.mode === "portal") return <>{ids.map((i) => createPortal(<p className="p">{i}</p>, target, String(i)))}</>;
  if (s.mode === "lazy") {
    const Lazy = s.Lazy!;
    return (
      <Suspense fallback={<p className="loading">loading</p>}>
        {ids.map((i) => (
          <Lazy key={i} i={i} />
        ))}
      </Suspense>
    );
  }
  return null;
}

createRoot(document.getElementById("main")!).render(<App />);

const app: ControlApp = {
  dynamicMount: () => set({ ...state, mode: "dynamic", View: A }),
  dynamicSwitch: () => set({ ...state, View: B }),
  dynamicUnmount: () => set({ ...state, mode: "" }),
  switchMount: () => set({ ...state, mode: "switch", which: 0 }),
  switchChange: () => set({ ...state, which: 1 }),
  switchUnmount: () => set({ ...state, mode: "" }),
  portalMount: () => set({ ...state, mode: "portal" }),
  portalUnmount: () => set({ ...state, mode: "" }),
  lazyMount: () => set({ ...state, mode: "lazy", Lazy: lazy(() => load({ default: L })) }),
  lazyUnmount: () => set({ ...state, mode: "", Lazy: null }),
};
Object.assign(window, { app, respond });

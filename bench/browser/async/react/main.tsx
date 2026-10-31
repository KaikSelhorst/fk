/** @jsxImportSource react */
// Idiomatic React 19: `use(promise)` per card, one Suspense around the list;
// a refetch is a transition, so the content stays while the cards reload.
// Promises are cached outside render, as React requires for use(): a component
// that suspends while mounting loses its state (useMemo included).
import { memo, Suspense, startTransition, use, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, type AsyncApp, type Item, ids, respond } from "../shared";

let cacheVersion = -1;
let cache: Promise<Item>[] = [];
function fetchItem(id: number, version: number): Promise<Item> {
  if (version !== cacheVersion) {
    cacheVersion = version;
    cache = [];
  }
  return (cache[id] ??= api(id, version));
}

const Card = memo(({ id, version }: { id: number; version: number }) => {
  const item: Item = use(fetchItem(id, version));
  return (
    <div className="card">
      <b className="name">{item.name}</b> <i>{item.score}</i>
    </div>
  );
});

let set: (s: { mounted: boolean; version: number }) => void = () => {};
let state = { mounted: false, version: 0 };

function App() {
  const [s, setS] = useState(state);
  set = (next) => {
    state = next;
    setS(next);
  };
  if (!s.mounted) return null;
  return (
    <Suspense fallback={<p className="loading">loading</p>}>
      {ids.map((id) => (
        <Card key={id} id={id} version={s.version} />
      ))}
    </Suspense>
  );
}

createRoot(document.getElementById("main")!).render(<App />);

const app: AsyncApp = {
  mount: () => set({ ...state, mounted: true }),
  refetch: () => startTransition(() => set({ ...state, version: state.version + 1 })),
  unmount: () => {
    cache = []; // what the cards loaded goes with them, as in the other implementations
    cacheVersion = -1;
    set({ ...state, mounted: false });
  },
};
Object.assign(window, { app, respond });

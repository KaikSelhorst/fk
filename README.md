# fk

A reactive, **Virtual DOM-free** web framework built for Bun. Zero dependencies:
Bun itself transpiles the JSX, serves it in development (with HMR) and produces
the production build.

```bash
bun run dev     # development server at http://localhost:3000
bun run build   # minified build in dist/
bun test        # tests
bun run bench   # reactive core benchmark
```

## How it works

Unlike React, **a component runs only once**. It creates real DOM, and each
reactive value (signal) is bound directly to the node that uses it. When the
signal changes, only that node is updated. There is no re-render, no diffing
and no VDOM.

```tsx
import { signal, memo, render, Show, For } from "fk";

function Counter() {
  const count = signal(0);
  const double = memo(() => count() * 2);
  return (
    <div>
      <p>{count} × 2 = {double}</p>
      <button onClick={() => count.update((n) => n + 1)}>+1</button>
      <Show when={() => count() > 5}>
        <b>over 5!</b>
      </Show>
    </div>
  );
}

render(<Counter />, document.getElementById("app")!);
```

### The one rule: reactive things are *functions*

Bun compiles `{x}` into a plain call, so the value is read right away. To make
something update on its own, pass a function:

| You write | Result |
| --- | --- |
| `{count}` | reactive (a signal is already a function) |
| `{() => count() * 2}` | reactive |
| `{count()}` | **static**: read only once |
| `class={() => (on() ? "a" : "b")}` | reactive attribute |
| `when={() => n() > 5}` | reactive condition |

## API

**Reactivity** (`src/reactive.ts`)
- `signal(v)` returns a getter `s()` with the methods `s.set(v)`, `s.update(fn)` and `s.peek()`
- `memo(fn)` creates a lazy, cached derived value
- `effect(fn)` creates a side effect and returns its `dispose` function
- `batch(fn)` groups writes; event handlers already run inside a batch
- `selector(source)` returns `isSelected(key)`, which only re-runs the readers of the
  previous and the next key (O(1) selection in large lists)
- `untrack(fn)`, `onCleanup(fn)`, `createRoot(fn)`, `access(v)`

**DOM** (`src/dom.ts`)
- `render(<App />, el)` mounts the app and returns a function that unmounts it
- `<Show when fallback>` renders conditionally and disposes the inactive branch
- `<For each fallback>{(item, index) => ...}</For>` is a keyed list
- `createContext(defaultValue)`, `<Ctx.Provider value>`, `useContext(Ctx)`
- `onMount(fn)` and `ref={(el) => ...}`
- Special props: `onClick` (delegated), `on:event` (direct listener),
  `classList={{ active: signal }}`, `style={{ color: () => ... }}`

## Why it is fast

- **No VDOM**: an update costs the same as touching `textContent` or an
  attribute by hand.
- **Push-pull reactive core** (CLEAN/CHECK/DIRTY): glitch-free, lazy memos, and
  propagation stops when a value does not change.
- **Stable dependencies cost nothing**: on re-run, only the part that changed
  is re-subscribed. Removing observers is O(1).
- **Ancestors before children**: no "zombie child" ever reads invalid state.
- **Event delegation**: one listener per event type on `document`.
- **LIS-based `For`**: reuses nodes and makes the minimum number of DOM moves,
  with fast paths for inserting or removing at the ends and for clearing.
- **Small**: the whole example, framework included, is ~5 kB gzipped.

See `bench/browser/` for a comparison against vanilla JS, Solid, React, Svelte
and Vue, and `OPTIMIZATIONS.md` for what can still be improved.

## Layout

```
src/reactive.ts      signals, memos, effects, ownership, context
src/dom.ts           renderer, events, Show, For, render
src/jsx-runtime.ts   JSX runtime used by Bun (jsxImportSource: "fk")
bin/fk.ts            CLI: dev (Bun.serve + HMR) and build (Bun.build)
example/             example app
test/                tests with a custom minimal DOM (no jsdom)
bench/               reactive core benchmark and browser benchmark
```

## Using it in another project

In the project's `tsconfig.json`:

```json
{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "fk" } }
```

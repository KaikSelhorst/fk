# fk

A reactive, **Virtual DOM-free** web framework built for Bun. Zero dependencies:
Bun itself transpiles the JSX, serves it in development (with HMR) and produces
the production build.

```bash
bun run dev     # development server at http://localhost:3000
bun run build   # minified build in dist/
bun run test    # tests, compiled and uncompiled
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
  const double = memo(() => count.value * 2);
  return (
    <div>
      <p>{count} × 2 = {double}</p>
      <button onClick={() => count.value++}>+1</button>
      <Show when={() => count.value > 5}>
        <b>over 5!</b>
      </Show>
    </div>
  );
}

render(<Counter />, document.getElementById("app")!);
```

### The one rule: pass the signal, or a function

Bun compiles `{x}` into a plain expression, so it is evaluated right away. To
make something update on its own, pass the signal itself or a function:

| You write | Result |
| --- | --- |
| `{count}` | reactive (the signal itself) |
| `{() => count.value * 2}` | reactive |
| `{count.value}` | **static**: read only once |
| `class={() => (on.value ? "a" : "b")}` | reactive attribute |
| `when={() => n.value > 5}` | reactive condition |

## Compiler

`fk dev` and `fk build` run a small JSX compiler (a Bun plugin) that turns the
static parts of your JSX into templates: the HTML is parsed once and cloned
with `cloneNode`, and only the dynamic parts are wired afterwards.

```tsx
<tr class={cls}><td class="col-md-1">{row.id}</td>...</tr>
// becomes (roughly) one cloned <tr> plus a few bindings:
_$tpl(_tmpl$1, _wire$1, [cls, row.id])
```

- **Same semantics** as plain JSX: expressions are evaluated where they are
  written; only DOM creation is deferred and done by cloning.
- **Safe by default**: anything it cannot compile (spread props, nesting the
  HTML parser would restructure such as `<tr>` directly in `<table>`, parse
  errors) is left as plain JSX and goes through the runtime as before.
- **Optional**: without the plugin everything still works through the JSX
  runtime. Set `FK_COMPILE=0` to turn it off.

Using it in your own setup:

```ts
import { fk } from "fk/plugin";
await Bun.build({ entrypoints: ["index.html"], outdir: "dist", plugins: [fk()] });
```

```toml
# bunfig.toml (Bun's dev server and tests)
[serve.static]
plugins = ["fk/plugin"]
```

## API

**Reactivity** (`src/reactive.ts`)
- `signal(v)` returns a signal: `s.value` reads (and tracks), `s.value = x` writes,
  `s.peek()` reads without tracking. The signal is the reactive node itself (one object)
- `memo(fn)` creates a lazy, cached derived value, read with `m.value` (read-only)
- `isSignal(v)` tells signals and memos apart from other values
- `effect(fn)` creates a side effect and returns its `dispose` function
- `batch(fn)` groups writes; event handlers already run inside a batch
- `selector(source)` returns `isSelected(key)`, which only re-runs the readers of the
  previous and the next key (O(1) selection in large lists)
- `untrack(fn)`, `onCleanup(fn)`, `createRoot(fn)`, `access(v)`

**DOM** (`src/dom.ts`)
- `render(<App />, el)` mounts the app and returns a function that unmounts it
- `<Show when fallback>` renders conditionally and disposes the inactive branch
- `<For each fallback>{(item, index) => ...}</For>` is a keyed list (by item identity);
  `index` is a signal (`index.value`)
- `<For each by={(item) => item.id}>{(item, index) => ...}</For>` matches rows by key;
  `item` is then a signal (`item.value`), updated when a row gets a new object with the same key
- `<Index each>{(item, i) => ...}</Index>` is a list by position; `item` is a signal
- `createContext(defaultValue)`, `<Ctx.Provider value>`, `useContext(Ctx)`
- `onMount(fn)` and `ref={(el) => ...}`
- Special props: `onClick` (delegated), `on:event` (direct listener),
  `classList={{ active: signal }}`, `style={{ color: () => ... }}`

## Choosing a list

| | use it when | cost |
|---|---|---|
| `For` | you keep the same objects and change the list (add, remove, reorder) | fastest to create rows |
| `For by` | data arrives as new objects with stable ids (APIs, immutable updates) and rows have their own state | rows survive refetches; reordering moves them |
| `Index` | lists of primitives, or where the position matters, not the identity | nothing ever moves; only changed positions update |

Measured on 1,000 rows (CPU 4x, `bench/browser/lists.ts`): refetching the same
data as new objects takes 26 ms with `For`, which recreates every row, and
7.6 ms with `For by` or `Index`; creating the rows costs more with them
(15–16 ms vs 11 ms), since each row gets a signal for its item.

## Performance tips

- **Pass signals, not reads.** `{count}` binds the signal directly, the cheapest
  update path; `{() => count.value}` works too but goes through a getter.
- **Write fixed columns out in JSX.** `<tr>{row.cells.map((c) => <td>{c}</td>)}</tr>`
  becomes one template per cell, because the compiler cannot know how many
  there are. With a fixed number of columns, `<tr><td>{row.cells[0]}</td>…</tr>`
  is a single template per row: creating a 1,000 × 10 grid is ~15% faster
  (`bench/browser/dashboard.ts`).
- **Pick the list that fits the data** (see "Choosing a list").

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
src/compiler.ts      JSX → template compiler
src/plugin.ts        Bun plugin running the compiler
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

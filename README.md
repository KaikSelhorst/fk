# fk

A reactive, **Virtual DOM-free** web framework built for Bun, with no
dependencies. A component runs once: each signal is bound straight to the node
that reads it, so a change updates only that node. No re-render, no diffing.

**Documentation: [fk.selhorst.dev](https://fk.selhorst.dev)**

```tsx
import { signal, memo, render } from "fk";

function Counter() {
  const count = signal(0);
  const double = memo(() => count.value * 2);
  return (
    <div>
      <p>{count.value} × 2 = {double.value}</p>
      <button onClick={() => count.value++}>+1</button>
    </div>
  );
}

render(<Counter />, document.getElementById("app")!);
```

## Installation

fk runs on Bun (tested with 1.4.5). It is not on npm: add it from its Git
repository, at a release tag.

```bash
bun add git+ssh://git@github.com/KaikSelhorst/fk.git#v0.56.0
bunx fk dev      # a routes/ folder or an index.html in the current folder
bunx fk build    # production build (--target cloudflare, --static)
bunx fk check    # what is wrong, at its file and line, without running the app
```

In `tsconfig.json`:

```json
{ "compilerOptions": { "lib": ["ESNext", "DOM", "DOM.Iterable"], "jsx": "react-jsx", "jsxImportSource": "fk", "module": "Preserve", "moduleResolution": "bundler", "types": ["bun"] } }
```

Everything else (routing, server rendering, data, deploy, components) is in
the [documentation](https://fk.selhorst.dev).

## Working on fk

```bash
bun run dev     # the docs site (docs/, made with fk) at http://localhost:3000
bun run test    # tests, compiled and uncompiled
bun run bench   # reactive core against Solid, Preact, alien-signals and Vue
```

- `GUIDELINES.md`: the rules every API is judged by
- `ARCHITECTURE.md`: how fk works inside, and why
- `OPTIMIZATIONS.md`: every optimization measured, kept or dropped
- `CHANGELOG.md`: what changed in each release
- `bench/`: the benchmarks against other frameworks (`bash bench/all.sh <name>`)

# fk architecture

How fk turns JSX into DOM that updates itself, and why the code looks the way
it does. Most of the unusual code exists for a measured reason; this document
names it and points to the measurement in `OPTIMIZATIONS.md` (as "§ 12.1").

```
your .tsx ──► compiler (Bun plugin) ──► JavaScript with templates and getters
                                              │
                                              ▼ at runtime
                 signals (reactive.ts) ◄──► bindings (dom.ts) ──► DOM nodes
```

## Files

| file | role |
|---|---|
| `src/reactive.ts` | signals, memos, effects, ownership, the scheduler, probing |
| `src/dom.ts` | the renderer: inserting values, bindings, templates, `Show`, `Suspense`, `ErrorBoundary`, `For`, `Index`, events |
| `src/resource.ts` | `resource()`: async data as a signal (bundled only when used) |
| `src/store.ts` | `store()`: plain objects and arrays, reactive per property (bundled only when used) |
| `src/compiler/` | the JSX compiler (see its `index.ts` for the map of its files) |
| `src/plugin.ts` | runs the compiler on `.tsx`/`.jsx` files in `Bun.build`, the dev server and tests |
| `src/jsx-runtime.ts` | the JSX runtime, for JSX the compiler leaves alone |
| `bin/fk.ts` | the `fk dev` and `fk build` commands |

## 1. The reactive core (`src/reactive.ts`)

Three classes, one inheritance line:

- **`Source`**: a signal. Holds a value (`val`) and its observers. `.value`
  reads and subscribes the running computation; `.value = x` writes and
  schedules the observers; `peek()` reads without subscribing.
- **`Computation`** (extends `Source`): a memo or an effect. Has a function,
  the sources it read last time, and owns what it creates (child
  computations, cleanups).
- **`Binding`** (extends `Computation`): an effect that writes one thing into
  the DOM. It stores its target (`el`), what it reads (`src`), a `key`, and
  runs a *shared* update function with `this` = the binding, so a binding
  allocates no closure (§ 7.2).

**Propagation is push-pull** (CLEAN / CHECK / DIRTY): a write marks direct
observers DIRTY and their dependents CHECK; effects are queued and run after
the write (or the batch). A memo only recomputes when read and when a source
really changed, so updates stop where values stop changing.

**Dependencies are kept stable**: a run re-reads its sources in order; while
they match the previous run nothing is allocated, and only a changed tail is
re-subscribed (§ 9.1). Sources and observers are stored as interleaved arrays
`[node, slot, node, slot…]`, where `slot` is the position of the other side,
so unsubscribing is an O(1) swap-remove (§ 8.4).

**Ownership**: everything created while a computation runs belongs to it and
is disposed when it re-runs or is disposed. `runTop()` runs dirty owners first,
so a child never runs with state its parent is about to replace.

**The direct path** (§ 12.2, § 13.2): most DOM updates are a binding reading
one signal that holds a primitive (`<td>{cell.value}</td>`). `flush()` runs
those through `direct()`, which skips dependency bookkeeping and the owner
walk; `directRun` tells the update function to read the signal with `peek()`.

**Probing** (§ 14.4): `probe(fn)` evaluates an expression under a fixed
listener that only records what it reads, creating nothing. `promote()` then
turns that record into a binding's subscriptions. This is how compiled
expressions become bindings only when they read a signal (section 3).

`selector(source)` gives O(1) selection in lists: each key has its own
readers, so changing the selection re-runs only the old and the new row.
Its subscriptions are stored as `(selector, key)` pairs in the reader's
cleanups, with no closure per reader (§ 8.3).

## 2. The compiler (`src/compiler/`)

The compiler runs on source text. fk uses only Bun, which compiles JSX but
exposes no syntax tree, so the compiler scans the code itself:

1. **`scanner.ts`** copies JS/TS through, tracking strings, comments, regexes,
   template literals and brackets just well enough to find where JSX starts
   and ends, and parses each JSX tree (`jsx.ts`). Expressions inside JSX are
   scanned recursively, so JSX nested in expressions is compiled too.
2. **`codegen.ts`** turns each tree into JavaScript:
   - an HTML/SVG element becomes a **template**: its static HTML is parsed once
     (`$template`) and cloned for every instance; a generated `wire` function
     finds the dynamic nodes by walking `firstChild`/`nextSibling` and calls
     one helper per dynamic part (`$child`, `$class`, `$attr`…). The kind of
     each prop is resolved at compile time (§ 7.1).
   - its values come from **one getter per instance**,
     `(i) => i === 0 ? … : i === 1 ? … : …` (§ 14.3), evaluated when the
     template is materialized.
   - a component becomes `$c(Component, props)`, with its live props as
     getters; a fragment becomes its children.
   - an element with spread props keeps its tag and children in the
     template; its props, in order, go to `$spread` (with `$merge` when there
     are several sources), which binds the live ones (getters) like written
     props. A component's spreads become `$c(C, $merge(…))`: getters are
     forwarded, never read early.
   - markup the HTML parser would restructure (`<tr>` directly in `<table>`)
     becomes a template of its own, inserted at runtime; text-only tags
     (`textarea`, `title`, `style`) hold one text, static or one live
     expression. What a template cannot hold (`<script>`, `<html>`,
     `<template>`…) stays JSX for Bun's JSX runtime.
3. **`live.ts`** decides which expressions are live: anything but literals,
   plain names and functions. `x.value` is passed as `x` with a flag, so a
   signal is bound directly and keeps the direct path.
4. **`props.ts`** rewrites destructured component props
   (`function User({ name })`) as reads of the props object (`_$p.name`), so
   they stay live. It works on the scanner's tokens with heuristics, and is
   the most delicate part of the compiler. `...rest` becomes a second
   parameter with a default, `rest = $rest(_$p, ["name"])`, an object that
   keeps the other props' getters. Whenever it cannot be sure (a
   redeclared or reassigned name, nested patterns) it leaves the
   component as written and prints a warning. It also warns about a prop read
   once in the body (outside JSX and functions), erring on the side of
   silence.
5. **`html.ts`** knows what the HTML parser does with markup: which elements
   can be nested in a template as written, SVG namespaces, JSX whitespace.

When the compiler cannot handle something, it leaves it as JSX: the runtime
renders it correctly, only without templates.

## 3. The renderer (`src/dom.ts`)

**Descriptors.** JSX produces descriptors, not DOM: `FkTemplate` (compiled
HTML), and `FkElement` for components (`$c`) and for elements built through
the JSX runtime or `h()`. `insert(parent, value)` turns any value into DOM:
descriptors, text, arrays, nodes, and reactive values (signals and
functions), which get a *region*, an effect that replaces its content when
the value changes.

**Two ways to build an element.** Compiled JSX clones templates; JSX the
compiler leaves alone (markup a template cannot hold, such as `<script>`, or
no compiler at all) goes through `createElement`, which applies props one by
one (`setProp`). `insert()` does not reference `createElement`: the JSX
runtime and `h()` install it (`useElements`) the first time they build an
element, so a compiled app that never needs it does not include it (§ 15.1).

**Compiled live expressions.** For each live expression, the helpers in the
"Live expressions" block:

1. probe it (`probeValue`);
2. if it read a signal and its value is plain, create its binding from the
   probe (`bindLive`) and apply the value: it does not run twice;
3. otherwise take the plain path (`plainValue`): the value itself if it read
   nothing, as if written without a getter (`{row.id}` becomes plain text, and
   a signal returned as is is bound directly), or a getter.

So writing everything without `() =>` costs nothing at runtime (§ 14).
Text and class bindings keep no closure: they call the values getter with
their index, stored in `key` (§ 14.5).

**Bindings' update functions** (`updateChild`, `updateClassName`…) are shared
by every binding of their kind and use the binding's fields:

- `updateChild` keeps the text node it wrote (`text`, § 12.1) and returns the
  string it wrote, which the next run gets as `prev` to skip equal writes
  (§ 9.3). To insert non-text content it passes the value through the
  binding's `val` field, to avoid allocating a closure.
- `setClassName` skips writes of an unchanged class (§ 7.3).

**Events** are delegated: one listener per event type on `document`; the
handler is stored on the element (`el.$$click`) and found by walking up from
the target. `on:event` adds a listener to the element itself.

**Lists.** `For` matches rows by item (or by key with `by`) and reconciles
with the fewest DOM moves: fast paths for appending, removing and clearing,
for swaps and single moves (§ 4.1), then a longest increasing subsequence for
the rest. Each row is an owner, disposed when the row goes away. `Index`
keeps rows by position and updates the item signal of the positions that
changed. A row built from a template is placed without reading the DOM back
(§ 13.1).

**`Show`** keeps its condition in a memo and only switches branches when the
condition's truthiness changes; it reads its children only when shown, so
`<Show when={user.value}>{user.value.name}</Show>` never reads a missing user.

**`store`.** A store is a `Proxy` over the plain object. Its proxy lives on
the object under a hidden symbol, and its nodes (`StoreNode`, a `Source`) on
the proxy's own handler, created only when a computation reads a property:
a read outside one costs a property lookup. An array has a single node for
its contents (any index and the length); its mutating methods run on the raw
array and notify once. Two hooks connect it to the renderer without making
apps that use no store pay for it: `list()` reads `each.length` while
tracked, which subscribes a store array through its proxy, and diffs
`each[Symbol.for("fk.raw")]` when present; and the compiler marks member
paths (`{row.label}`, deref 2), so `$child`/`$insert` ask `storeText` (a
no-op until the first store exists) whether the probe read exactly one store
property and got its value as is, in which case the text node becomes that
node's sink, as a signal's would.

**`ErrorBoundary`.** It is a region (a getter, like `Show`) that creates its
children inside an owner whose context holds its error handler. An error
while creating them is caught there, with a `try`, and what was created
before it is disposed. An error in a later update surfaces in `flush`, which
catches each node's error: the first boundary registers (`catchErrors`) a
function that walks up the failing node's owners to the nearest boundary's
handler, which bumps a signal so the region shows the fallback and disposes
the children. Unhandled errors are still thrown by `flush`, as before. Apps
without a boundary keep only the `null` check in `flush`.

**`resource` and `Suspense`.** A resource is a `Source` subclass, so its
`.value` is a plain signal read and binds directly. While its first load is
pending, a read also registers it with the nearest `Suspense` (found through
context from the reading computation's owner), which counts what it waits
for. `Suspense` renders its children once, between two markers, and moves
those nodes into a detached fragment while the count is above zero: their
bindings keep running there, and the nodes come back unchanged.

## 4. Changing fk safely

- `bun run test` runs every test twice: compiled and through the runtime
  (`FK_COMPILE=0`). Tests of the live rule only run compiled
  (`test/live.test.tsx`).
- Compiler changes: `test/compiler.test.ts` checks generated code; for a pure
  refactor, compare the output of the old and the new compiler on every
  `.tsx` file of the repository: it must be identical.
- Performance: measure before keeping a change. `bench/browser/` has the table
  benchmark (`run.ts`), CPU profiles (`prof.ts`), memory (`memory.ts`),
  allocation and GC (`gc.ts`), a live dashboard (`dashboard.ts`), lists and
  startup; `bash full.sh <folder>` runs them all. Compare against the previous
  version in the same session (results between sessions vary), alternate
  which version runs first in each round (the second one tends to be slower,
  § 14.8), and record what was kept and what was dropped in `OPTIMIZATIONS.md`.

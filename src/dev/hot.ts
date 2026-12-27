// Hot components, in development (`fk dev`): when a component's module is
// saved, its instances on the page are rendered again with the new code, in
// place; signals and stores made elsewhere keep their values, and the page
// does not reload.
//
// The fk plugin (its `hot` option, which fk dev turns on) ends each module
// that defines components with `$register(file, { Counter, … })` and, when
// every export of the module is a component, `import.meta.hot.accept()`
// (Bun's hot module replacement runs the module again). A module that
// exports anything else (a signal, a store) does not accept its update:
// Bun passes it on, up to a reload of the page.
import { useHot, type AnyComponent, type HotComponent } from "../dom";
import { Computation, getOwner, onCleanup, signal, untrack, type Signal } from "../reactive";

interface Hot {
  /** the component's latest code */
  impl: AnyComponent;
  /** bumped when the code changes: its instances render again */
  version: Signal<number>;
}

/** The registered components, by file and name. */
const registry = new Map<string, Hot>();

// a registered component is mounted as a region that reads its version. Its
// output in an array: a region reads a lone getter through, in its own effect
// (the compiled `<>{x}</>`), and would run the component again as `x` changes
// (#271); in an array it gets a region of its own, as without hot components
useHot((type, props) => {
  const hot = registry.get((type as HotComponent).$hot!)!;
  return () => {
    hot.version.value;
    const impl = hot.impl;
    return [untrack(() => impl(props as never))];
  };
});

/** Registers a module's components (its new code, when it runs again on an update). */
export function $register(file: string, components: Record<string, unknown>): void {
  for (const name of Object.keys(components)) {
    const c = components[name];
    if (typeof c !== "function") continue;
    const id = file + "#" + name;
    // a component another module exports again (`export default Home`): its
    // own module registered it first (imports run first), and keeps it
    if ((c as HotComponent).$hot !== undefined && (c as HotComponent).$hot !== id) continue;
    (c as HotComponent).$hot = id;
    const hot = registry.get(id);
    if (hot === undefined) registry.set(id, { impl: c as AnyComponent, version: signal(0) });
    else if (hot.impl !== c) {
      hot.impl = c as AnyComponent;
      // after the module has run (and Bun has applied the update): its
      // instances render again outside the update; one that threw has none
      // left: the error page in its place tries again (see fk/routes, retry)
      queueMicrotask(() => {
        hot.version.value++;
        if (typeof window !== "undefined") dispatchEvent(new Event("fk:hot"));
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Named signals, for fk dev's assistant tools (see src/dev/state.ts): the
// compiler, in fk dev only, writes `const count = $named(signal(0), "count",
// "routes/index.tsx:6")`; an assistant asking what the page holds gets each
// signal alive by its name and file. Nothing of it in a build.
// ---------------------------------------------------------------------------

interface Named {
  ref: WeakRef<object>;
  name: string;
  at: string;
  /** gone from the page, though not collected yet: its owner disposed (a page left, a component saved), its module run again */
  gone?: true;
}
/** The signals named, alive or collected: pruned as it grows (a WeakRef each: 56–120 ns a signal, measured for GUIDELINES.md, Tooling). */
let named: Named[] = [];
let prune = 1024;

/** The module-level signals, by file and name: a module run again (saved) makes them anew. */
const tops = new Map<string, Named>();

const pruned = () => {
  named = named.filter((n) => n.gone !== true && n.ref.deref() !== undefined);
  prune = Math.max(1024, named.length * 2);
};

/**
 * `s`, named `name` (its declaration's) at `at` (its file and line): what the
 * compiler writes in fk dev; `top`, a declaration of the module's own level.
 */
export function $named<T>(s: T, name: string, at: string, top?: 1): T {
  if (typeof s !== "object" || s === null) return s;
  const n: Named = { ref: new WeakRef(s), name, at };
  if (top === 1) {
    // a module-level one: its module's earlier run's, if any, is gone (the file saved)
    const key = at.slice(0, at.lastIndexOf(":")) + " " + name;
    const was = tops.get(key);
    if (was !== undefined) was.gone = true;
    tops.set(key, n);
  } else if (getOwner() !== null) onCleanup(() => (n.gone = true));
  named.push(n);
  if (named.length > prune) pruned();
  return s;
}

/** A signal's value (a store: itself), read without subscribing; what reading it threw, as text. */
const valueOf = (s: object): unknown => {
  // a memo nothing has read since it changed (or ever: CHECK, DIRTY): reading it would run it, and
  // asking must not change the page (one that threw is read again: what it throws is the answer)
  if (s instanceof Computation && (s as { state: number }).state > 0) return "(not computed: nothing has read it since it changed)";
  try {
    return untrack(() => ("value" in s ? (s as { value: unknown }).value : s));
  } catch (e) {
    return `[threw: ${e instanceof Error ? e.message : String(e)}]`;
  }
};

/**
 * The named signals alive on the page, one entry a declaration: its name, its
 * file and line, how many are alive (a row's signal: one a row), the values of
 * the first few.
 */
export function namedSignals(): { name: string; at: string; count: number; values: unknown[] }[] {
  pruned();
  const by = new Map<string, { name: string; at: string; count: number; values: unknown[] }>();
  for (const n of named) {
    const s = n.gone === true ? undefined : n.ref.deref();
    if (s === undefined) continue;
    const key = n.at + " " + n.name;
    let e = by.get(key);
    if (e === undefined) by.set(key, (e = { name: n.name, at: n.at, count: 0, values: [] }));
    e.count++;
    if (e.values.length < 3) e.values.push(valueOf(s));
  }
  return [...by.values()];
}

if (typeof window !== "undefined") (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devSignals")] = namedSignals;

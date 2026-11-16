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
import { useHot, type AnyComponent, type Component, type HotComponent } from "./dom";
import { signal, untrack, type Signal } from "./reactive";

interface Hot {
  /** the component's latest code */
  impl: AnyComponent;
  /** bumped when the code changes: its instances render again */
  version: Signal<number>;
}

/** The registered components, by file and name. */
const registry = new Map<string, Hot>();

// a registered component is mounted as a region that reads its version
useHot((type, props) => {
  const hot = registry.get((type as HotComponent).$hot!)!;
  return () => {
    hot.version.value;
    const impl = hot.impl;
    return untrack(() => impl(props as never));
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
      // instances render again outside the update
      queueMicrotask(() => hot.version.value++);
    }
  }
}

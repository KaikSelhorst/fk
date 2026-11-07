// Control-flow scenario shared by every implementation: N slots rendered
// through the framework's dynamic component (fk Dynamic, Solid Dynamic,
// Vue <component :is>, a component held in a variable in React and Svelte),
// N switches (fk/Solid Switch, Vue v-if/v-else-if, Svelte {#if}{:else if},
// React ternaries), N portals into one target (fk/Solid Portal, Vue Teleport, React
// createPortal; Svelte has none), and N instances of a lazy component in one
// Suspense (fk/Solid/React lazy, Vue defineAsyncComponent). The lazy module
// "arrives" when the harness calls respond(), so loading takes no network time.
export const N = 1000;
export const ids = Array.from({ length: N }, (_, i) => i);

let pending: (() => void)[] = [];

/** A module load that resolves to `value` when the harness responds. */
export function load<T>(value: T): Promise<T> {
  return new Promise((resolve) => pending.push(() => resolve(value)));
}

/** Resolves every load made so far; returns how many there were. */
export function respond(): number {
  const list = pending;
  pending = [];
  for (const f of list) f();
  return list.length;
}

/** The portals' target, after #main. */
export function portalTarget(): HTMLElement {
  const t = document.createElement("div");
  t.id = "target";
  document.body.appendChild(t);
  return t;
}

/** What every implementation exposes on window.app (a missing one is skipped). */
export interface ControlApp {
  /** N slots showing component A (`<span class="a">i</span>`) */
  dynamicMount(): void;
  /** every slot switches to component B (`<b class="b">i</b>`) */
  dynamicSwitch(): void;
  dynamicUnmount(): void;
  /** N switches with two cases and a fallback, all showing case A (`<span class="sa">i</span>`) */
  switchMount?(): void;
  /** every switch moves to case B (`<b class="sb">i</b>`) */
  switchChange?(): void;
  switchUnmount?(): void;
  /** N portals (`<p class="p">i</p>`) into #target */
  portalMount?(): void;
  portalUnmount?(): void;
  /** N instances of a new lazy component (`<i class="l">i</i>`) in one Suspense, loading */
  lazyMount?(): void;
  lazyUnmount?(): void;
}

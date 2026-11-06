// Idiomatic fk: Dynamic, Portal and lazy.
import { Dynamic, For, lazy, Portal, render, Show, signal, Suspense, type Component } from "fk";
import { type ControlApp, ids, load, portalTarget, respond } from "../shared";

const A = (p: { i: number }) => <span class="a">{p.i}</span>;
const B = (p: { i: number }) => <b class="b">{p.i}</b>;
const L = (p: { i: number }) => <i class="l">{p.i}</i>;

const target = portalTarget();
const mode = signal("");
const view = signal<Component<{ i: number }>>(A);
let Lazy = lazy(() => load(L));

render(
  <>
    <Show when={mode.value === "dynamic"}>
      <For each={ids}>{(i: number) => <Dynamic component={view} i={i} />}</For>
    </Show>
    <Show when={mode.value === "portal"}>
      <For each={ids}>
        {(i: number) => (
          <Portal mount={target}>
            <p class="p">{i}</p>
          </Portal>
        )}
      </For>
    </Show>
    <Show when={mode.value === "lazy"}>
      <Suspense fallback={<p class="loading">loading</p>}>
        <For each={ids}>{(i: number) => <Lazy i={i} />}</For>
      </Suspense>
    </Show>
  </>,
  document.getElementById("main")!,
);

const app: ControlApp = {
  dynamicMount: () => {
    view.value = A;
    mode.value = "dynamic";
  },
  dynamicSwitch: () => (view.value = B),
  dynamicUnmount: () => (mode.value = ""),
  portalMount: () => (mode.value = "portal"),
  portalUnmount: () => (mode.value = ""),
  lazyMount: () => {
    Lazy = lazy(() => load(L));
    mode.value = "lazy";
  },
  lazyUnmount: () => (mode.value = ""),
};
Object.assign(window, { app, respond });

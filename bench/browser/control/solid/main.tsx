// Idiomatic Solid: Dynamic, Portal (it wraps its content in a <div>) and lazy.
import { createSignal, For, lazy, Show, Suspense, type Component } from "solid-js";
import { Dynamic, Portal, render } from "solid-js/web";
import { type ControlApp, ids, load, portalTarget, respond } from "../shared";

const A = (p: { i: number }) => <span class="a">{p.i}</span>;
const B = (p: { i: number }) => <b class="b">{p.i}</b>;
const L = (p: { i: number }) => <i class="l">{p.i}</i>;

const target = portalTarget();
const [mode, setMode] = createSignal("");
const [view, setView] = createSignal<Component<{ i: number }>>(A);
let Lazy = lazy(() => load({ default: L }));

render(
  () => (
    <>
      <Show when={mode() === "dynamic"}>
        <For each={ids}>{(i) => <Dynamic component={view()} i={i} />}</For>
      </Show>
      <Show when={mode() === "portal"}>
        <For each={ids}>
          {(i) => (
            <Portal mount={target}>
              <p class="p">{i}</p>
            </Portal>
          )}
        </For>
      </Show>
      <Show when={mode() === "lazy"}>
        <Suspense fallback={<p class="loading">loading</p>}>
          <For each={ids}>{(i) => <Lazy i={i} />}</For>
        </Suspense>
      </Show>
    </>
  ),
  document.getElementById("main")!,
);

const app: ControlApp = {
  dynamicMount: () => {
    setView(() => A);
    setMode("dynamic");
  },
  dynamicSwitch: () => setView(() => B),
  dynamicUnmount: () => setMode(""),
  portalMount: () => setMode("portal"),
  portalUnmount: () => setMode(""),
  lazyMount: () => {
    Lazy = lazy(() => load({ default: L }));
    setMode("lazy");
  },
  lazyUnmount: () => setMode(""),
};
Object.assign(window, { app, respond });

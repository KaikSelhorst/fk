// Idiomatic Solid: createResource per card, one Suspense around the list;
// `latest` keeps the content while reloading (no fallback on refetch).
import { createResource, createSignal, For, Show, Suspense } from "solid-js";
import { render } from "solid-js/web";
import { api, type AsyncApp, ids, respond } from "../shared";

const [version, setVersion] = createSignal(0);
const [mounted, setMounted] = createSignal(false);

function Card(props: { id: number }) {
  const [item] = createResource(version, (v) => api(props.id, v));
  return (
    <div class="card">
      <b class="name">{item.latest?.name}</b> <i>{item.latest?.score}</i>
    </div>
  );
}

render(
  () => (
    <Show when={mounted()}>
      <Suspense fallback={<p class="loading">loading</p>}>
        <For each={ids}>{(id) => <Card id={id} />}</For>
      </Suspense>
    </Show>
  ),
  document.getElementById("main")!,
);

const app: AsyncApp = {
  mount: () => setMounted(true),
  refetch: () => setVersion(version() + 1),
  unmount: () => setMounted(false),
};
Object.assign(window, { app, respond });

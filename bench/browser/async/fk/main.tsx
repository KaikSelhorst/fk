// Idiomatic fk: a resource per card, one Suspense around the list.
import { For, render, resource, signal, Suspense } from "fk";
import { api, type AsyncApp, ids, respond } from "../shared";

const version = signal(0);
const mounted = signal(false);

function Card({ id }: { id: number }) {
  const item = resource(version, (v) => api(id, v));
  return (
    <div class="card">
      <b class="name">{item.value?.name}</b> <i>{item.value?.score}</i>
    </div>
  );
}

render(
  <>{mounted.value ? <>
    <Suspense fallback={<p class="loading">loading</p>}>
      <For each={ids}>{(id: number) => <Card id={id} />}</For>
    </Suspense>
  </> : null}</>,
  document.getElementById("main")!,
);

const app: AsyncApp = {
  mount: () => (mounted.value = true),
  refetch: () => (version.value = version.peek() + 1),
  unmount: () => (mounted.value = false),
};
Object.assign(window, { app, respond });

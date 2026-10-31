// Type-level checks of the public API: `bun run typecheck` fails if they
// break. The runtime part only makes sure the file is valid.
import { expect, test } from "bun:test";
import { For, Index, memo, Show, signal, type Reactive, type ReadonlySignal } from "fk";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const is = <T extends true>() => {};

test("public types", () => {
  const user = signal<{ name: string } | null>(null);
  const list = signal(["a", "b"]);
  const n = memo(() => list.value.length);

  // Show: `when` takes a value, a signal or a getter; a callback gets the truthy value
  <Show when={user}>{(u) => (is<Equal<typeof u, { name: string }>>(), u.name)}</Show>;
  <Show when={() => user.value}>{(u) => (is<Equal<typeof u, { name: string }>>(), u.name)}</Show>;
  <Show when={user.value} fallback="none">{(u) => u.name}</Show>;
  <Show when={n}>
    <p>static</p>
  </Show>;

  // For and Index: `each` takes an array, a signal or a getter of one
  <For each={list}>{(x) => (is<Equal<typeof x, string>>(), x)}</For>;
  <For each={() => list.value}>{(x, i) => (is<Equal<typeof i, ReadonlySignal<number>>>(), x)}</For>;
  <For each={["x"]} by={(x) => x}>{(x) => (is<Equal<typeof x, ReadonlySignal<string>>>(), x.value)}</For>;
  <Index each={list}>{(x) => (is<Equal<typeof x, ReadonlySignal<string>>>(), x.value)}</Index>;

  // attributes take values, signals and getters
  <p class={() => "a"} classList={{ on: signal(true) }} style={{ color: signal("red") }} />;

  const r: Reactive<number> = n;
  expect(r).toBe(n);
});

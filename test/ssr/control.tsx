// Control flow for test/ssr.test.tsx (live reads as functions: see basic.tsx).
import { createContext, Dynamic, ErrorBoundary, For, Index, Match, memo, Portal, Show, signal, Switch, useContext } from "fk";

export const mode = signal("a");
export const user = signal<{ name: string } | null>({ name: "ana" });
export const list = signal<string[]>([]);
export const nums = signal([1, 2]);
export const tag = signal<"b" | "i">("b");
export const fail = signal(false);
export const target = { el: null as Element | null };

const Theme = createContext("light");
const Themed = () => <span>{useContext(Theme)}</span>;
const A = (p: { n: number }) => <em>A{p.n}</em>;
const B = (p: { n: number }) => <strong>B{p.n}</strong>;
const view = memo(() => (mode.value === "a" ? A : B));
// throws in a live expression: an update, caught by the boundary
const Bad = () => (
  <span>
    {() => {
      if (fail.value) throw new Error("boom");
      return "fine";
    }}
  </span>
);

export const Control = () => (
  <main>
    <Switch fallback={<p>none</p>}>
      <Match when={() => mode.value === "a"}>
        <p>mode a</p>
      </Match>
      <Match when={() => mode.value === "b"}>
        <p>mode b</p>
      </Match>
    </Switch>
    <Show when={() => user.value}>{(u: { name: string }) => <p>hi {u.name}</p>}</Show>
    <ol>
      <For each={list} fallback={<li>empty</li>}>
        {(s: string) => <li>{s}</li>}
      </For>
    </ol>
    <Index each={nums}>{(n: { value: number }) => <b>{() => n.value}</b>}</Index>
    <Dynamic component={view} n={1} />
    <Dynamic component={tag}>tag</Dynamic>
    <Theme.Provider value="dark">
      <Themed />
    </Theme.Provider>
    <ErrorBoundary fallback={(e: Error) => <p>error: {e.message}</p>}>
      <Bad />
    </ErrorBoundary>
    {"x"}
    {"y"}
    {() => [<i>1</i>, "two", () => (mode.value === "a" ? "three" : null)]}
    <Portal mount={target.el ?? undefined}>
      <p>portal</p>
    </Portal>
  </main>
);

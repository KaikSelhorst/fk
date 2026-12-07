// Control flow for test/ssr.test.tsx (live reads as functions: see basic.tsx).
import { context, Dynamic, ErrorBoundary, For, Match, memo, Portal, signal, Switch } from "fk";

export const mode = signal("a");
export const user = signal<{ name: string } | null>({ name: "ana" });
export const list = signal<string[]>([]);
export const nums = signal([1, 2]);
export const tag = signal<"b" | "i">("b");
export const fail = signal(false);
export const target = { el: null as Element | null };

const Theme = context("light");
const Themed = () => <span>{Theme.value}</span>;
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
    {() => { const v = (user.value); return v ? ((u: { name: string }) => <p>hi {u.name}</p>)(v) : null; }}
    <ol>
      <For each={list} fallback={<li>empty</li>}>
        {(s: string) => <li>{s}</li>}
      </For>
    </ol>
    <For by="index" each={nums}>{(n: { value: number }) => <b>{() => n.value}</b>}</For>
    <Dynamic component={view} n={1} />
    <Dynamic component={tag}>tag</Dynamic>
    <Theme value="dark">
      <Themed />
    </Theme>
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

// a Dynamic with a tag name, its children live: the server's text taken over
export const heading = signal("before");
export const DynamicText = () => (
  <div>
    <Dynamic component="h1" id="a">{() => heading.value}</Dynamic>
    <Dynamic component="h2" {...{ id: "b" }}>{() => heading.value}</Dynamic>
    <h3 id="c" {...{ class: "x" }}>{() => heading.value}</h3>
  </div>
);

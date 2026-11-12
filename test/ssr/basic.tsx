// Fixtures for test/ssr.test.tsx: rendered on the server (a server build) and
// hydrated in the browser shim. Live reads are written as functions: the
// suite also runs without the compiler (FK_COMPILE=0).
import { For, memo, Show, signal } from "fk";

export const count = signal(1);
export const items = signal(["a", "b"]);
export const on = signal(false);

export const Basic = (props: { title: string }) => (
  <div class="app" id={props.title}>
    <h1>Hello {props.title}!</h1>
    <p>count: {() => count.value} and {() => count.value * 2}</p>
    <button onClick={() => count.value++}>+</button>
    <Show when={() => on.value} fallback={<i>off</i>}>
      <b>on</b>
    </Show>
    <ul>
      <For each={items}>{(it: string) => <li>{it}</li>}</For>
    </ul>
    <Child label="x" />
    {() => (count.value > 2 ? <em>big</em> : "small")}
  </div>
);

const Child = (p: { label: string }) => <span>{p.label}</span>;

// a memo shown next to other content, never read before hydration
export const base = signal(1);
export const tripled = memo(() => base.value * 3);
export const MemoText = () => (
  <p>
    <b>n</b> {tripled}
  </p>
);

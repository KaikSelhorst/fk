import { signal, memo, render, For, Show, createContext, useContext, type Signal } from "fk";

const Theme = createContext("light");

function Counter() {
  const count = signal(0);
  const double = memo(() => count.value * 2);
  console.log("Counter ran (only once!)");
  return (
    <section class="card">
      <h2>Counter</h2>
      {/* every expression stays live: only these two texts update, the component never re-runs */}
      <p>
        Value: <b>{count.value}</b> · double: <b>{double.value}</b>
      </p>
      <button onClick={() => count.value++}>+1</button>
      <button onClick={() => (count.value = 0)}>reset</button>
      <Show when={count.value >= 5} fallback={<small>get to 5…</small>}>
        <small class="ok">🎉 reached 5!</small>
      </Show>
    </section>
  );
}

interface Todo {
  id: number;
  text: string;
  done: Signal<boolean>;
  toggle: () => void;
}

let nextId = 1;
function makeTodo(text: string): Todo {
  const done = signal(false);
  return { id: nextId++, text, done, toggle: () => (done.value = !done.value) };
}

function Todos() {
  const theme = useContext(Theme);
  const todos = signal<Todo[]>([makeTodo("Learn signals"), makeTodo("Build with Bun")]);
  const draft = signal("");
  const remaining = memo(() => todos.value.filter((t) => !t.done.value).length);

  const add = (e: SubmitEvent) => {
    e.preventDefault();
    const text = draft.value.trim();
    if (!text) return;
    todos.value = [...todos.value, makeTodo(text)];
    draft.value = "";
  };

  return (
    <section class="card">
      <h2>Todos <small>(theme: {theme})</small></h2>
      <form onSubmit={add}>
        <input
          placeholder="new todo"
          value={draft.value}
          onInput={(e: InputEvent) => (draft.value = (e.currentTarget as HTMLInputElement).value)}
        />
        <button>add</button>
      </form>
      <ul>
        <For each={todos} fallback={<li class="muted">nothing here</li>}>
          {(todo, i) => (
            <li classList={{ done: todo.done.value }}>
              <span class="muted">{i.value + 1}.</span>
              <label>
                <input type="checkbox" checked={todo.done.value} onChange={todo.toggle} /> {todo.text}
              </label>
              <button onClick={() => (todos.value = todos.value.filter((t) => t !== todo))}>×</button>
            </li>
          )}
        </For>
      </ul>
      <p class="muted">{remaining.value} remaining</p>
      <button onClick={() => (todos.value = [...todos.value].reverse())}>reverse</button>
    </section>
  );
}

function App() {
  return (
    <main>
      <h1>fk</h1>
      <Counter />
      <Theme.Provider value="dark">
        <Todos />
      </Theme.Provider>
    </main>
  );
}

render(<App />, document.getElementById("app")!);

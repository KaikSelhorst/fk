// /docs/stores: the Stores guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "store() makes an object or an array reactive per property: write it as usual, and only what read that property updates.";

export default () => <GuidePage slug="stores" description={description} Page={Store} />;

const Store = () => (
  <>
    <h1>Stores</h1>
    <p>
      <code>store()</code> makes a plain object or array reactive per property: write it as usual, and only what read that property updates.
      Only bundled when used.
    </p>
    <Code>{`
      import { store } from "fk";

      const state = store({ todos: [{ text: "Write docs", done: false }] });

      state.todos.push({ text: "Ship", done: false }); // the list adds one row
      state.todos[0].done = true;                       // one checkbox updates
    `}</Code>
    <h2>In a list</h2>
    <p>
      <code>{"<For each={state.todos}>"}</code> follows <code>push</code>, <code>splice</code>, <code>sort</code>, index writes and the other
      array methods, each one notifying once; each row reads its own item, so a change to one item updates that row alone.
    </p>
    <Code title="Todos.tsx">{`
      import { For, store } from "fk";

      const state = store({ todos: [{ text: "Write docs", done: false }], filter: "all" });

      export const Todos = () => (
        <ul>
          <For each={state.todos}>
            {(todo) => (
              <li class={todo.done ? "done" : ""}>
                <input type="checkbox" checked={todo.done} onChange={() => (todo.done = !todo.done)} />
                {todo.text}
              </li>
            )}
          </For>
          <button onClick={() => state.todos.push({ text: "New", done: false })}>Add</button>
          <button onClick={() => state.todos.sort((a, b) => Number(a.done) - Number(b.done))}>Done last</button>
        </ul>
      );
    `}</Code>
    <h2>Writing it</h2>
    <p>
      A property added or deleted notifies its readers, and so does an object replaced whole: what read <code>state.user.name</code> reads
      the new object's. A change of several steps (a swap: two writes) is two updates, unless it is inside <code>batch()</code>, as an event
      handler already is.
    </p>
    <Code>{`
      state.user.nickname = "ada";      // a new property: what read it updates
      delete state.user.nickname;       // and again
      state.user = { name: "Grace" };   // a new object: every reader of state.user.* sees it

      batch(() => {                     // a swap: one update, not two
        const first = state.todos[0];
        state.todos[0] = state.todos[2];
        state.todos[2] = first;
      });
    `}</Code>
    <h2>What stays as it is</h2>
    <p>
      Plain objects and arrays become reactive, all the way down. Class instances, dates, maps, sets and frozen objects are kept as they
      are: their own methods change them without telling anyone. Replace them instead.
    </p>
    <Code>{`
      const state = store({ when: new Date(), seen: new Map<string, number>() });

      state.when.setTime(0);                                // nothing updates: a Date is kept as it is
      state.when = new Date(0);                              // its readers update
      state.seen = new Map(state.seen).set("post-1", Date.now()); // a new Map: its readers update
    `}</Code>
    <h2>Sending it elsewhere</h2>
    <p>
      A store is a Proxy, which <code>structuredClone</code>, <code>postMessage</code> and IndexedDB cannot clone (a{" "}
      <code>DataCloneError</code>). <code>unwrap(state)</code> gives the plain object inside: not a copy, and its reads are not tracked.
    </p>
    <Code>{`
      import { store, unwrap } from "fk";

      worker.postMessage(unwrap(state.todos));           // the plain array
      await db.put("draft", structuredClone(unwrap(state))); // a copy for IndexedDB
      localStorage.setItem("todos", JSON.stringify(state.todos)); // JSON reads through the Proxy: fine as it is
    `}</Code>
    <h2>A store or signals</h2>
    <p>
      Signals are the clearest for separate values: a count, a selected id, an open menu. A store is the simplest for nested data you change
      in place: a form, a document, a list of objects with their own fields. A store is only bundled when an app imports it.
    </p>
    <p>
      One made at a module's top level is shared by every reader while the server renders: a request's data does not go in it (see{" "}
      <a href="/docs/server#shared">Server rendering</a>).
    </p>
    <Code>{`
      // separate values: a signal each
      const open = signal(false);
      const selected = signal<string | null>(null);

      // nested data changed in place: a store
      const order = store({ customer: { name: "", email: "" }, items: [] as { sku: string; qty: number }[] });
      order.customer.email = "ada@site.test";   // only what reads the e-mail updates
      order.items.push({ sku: "pen", qty: 2 });
    `}</Code>
  </>
);

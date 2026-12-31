// /docs/lists: the Lists guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Lists in fk are a .map(): rows moved with the fewest moves when the list changes, keyed or by index, and virtual lists for thousands of rows.";

export default () => <GuidePage slug="lists" description={description} Page={Lists} />;

const Lists = () => (
  <>
    <h1>Lists</h1>
    <p>
      A list is a <code>.map()</code>. Over something live (a signal's <code>.value</code>, props, or a store made in the same file), the
      compiler makes it a <code>For</code>: one row per item. A store imported from another file needs the <code>For</code> written. When the list changes, rows are moved instead of made again, with the fewest moves, so they keep
      their state: where the browser has <code>moveBefore()</code>, the focus in a row and a dialog or a menu open in it too. Over a fixed array it stays a plain <code>.map()</code>, and costs nothing. So does a row that reads a signal outside its
      JSX (<code>{"(x) => x + suffix.value"}</code>): the whole list is made again when that signal changes, so the row is never stale.
    </p>
    <Code>{`
      <ul>{todos.value.map((todo) => <Todo todo={todo} />)}</ul>

      // a fixed array: a plain map
      <nav>{LINKS.map((l) => <a href={l.href}>{l.label}</a>)}</nav>
    `}</Code>
    <p>
      Write <code>For</code> when the list needs what a <code>.map()</code> has no place for: a <code>fallback</code> while it is empty, the
      row's position as a signal, or <code>by</code>, how rows are matched to items. By default a row is its item; <code>by</code> takes a key
      (<code>{"by={(r) => r.id}"}</code>, for data refetched as new objects) or <code>"index"</code>: a row per position, which keeps its
      elements while the value there changes. With <code>by</code>, a row's item is a signal (<code>row.value</code>).
    </p>
    <Code>{`
      <For each={todos.value} fallback={<p>Nothing to do</p>}>
        {(todo, i) => <li>{i.value + 1}. {todo.text}</li>}
      </For>

      // data refetched as new objects: match rows by id
      <For each={rows.value} by={(r) => r.id}>{(row) => <Row row={row.value} />}</For>

      // rows by position: an input keeps its focus while you type (i is a number)
      <For each={names.value} by="index">
        {(name, i) => <input value={name.value} onInput={(e) => rename(i, e.currentTarget.value)} />}
      </For>
    `}</Code>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>use it when</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>.map()</code>
          </td>
          <td>a list: kept by item when it is live, plain when it is fixed</td>
        </tr>
        <tr>
          <td>
            <code>For</code>
          </td>
          <td>the same, with a fallback or the row's index as a signal</td>
        </tr>
        <tr>
          <td>
            <code>For by</code>
          </td>
          <td>data arrives as new objects with stable ids</td>
        </tr>
        <tr>
          <td>
            <code>For by="index"</code>
          </td>
          <td>rows tied to a position: primitives, inputs editing a list</td>
        </tr>
        <tr>
          <td>
            <code>VirtualList</code>
          </td>
          <td>thousands of rows of one height, in a scrolling box</td>
        </tr>
      </tbody>
    </table>
    <h2>Virtual lists</h2>
    <p>
      <code>VirtualList</code>, from <code>fk/virtual</code>, renders only the rows in view and <code>overscan</code> rows (3) on each side. They
      come from a pool: scrolling moves rows and changes what they show, it creates none. They are in the document in the list's order, so
      Tab goes through all of the list. Only bundled when imported.
    </p>
    <Code>{`
      import { VirtualList } from "fk/virtual";

      <VirtualList each={users} rowHeight={40} height={600}>
        {(user, index) => <div class="user">{index.value + 1}. {user.value.name}</div>}
      </VirtualList>
    `}</Code>
    <ul>
      <li>
        Rows have one height, <code>rowHeight</code> (px). Without <code>height</code>, the element's own height (from CSS) is measured, and
        measured again when it changes.
      </li>
      <li>
        <code>item</code> and <code>index</code> are signals: a row of the pool shows another item as the list scrolls. <code>each</code> takes an
        array, a signal or a store array.
      </li>
      <li>
        What a row holds has to come from its item (<code>value={"{user.value.note}"}</code>): a text typed in a field, or an open{" "}
        <code>&lt;details&gt;</code>, stays with the row, which is another item's after a scroll. The row with the focus, or with a dialog or
        a popover open in it, is the exception: it keeps its item, out of view and as the list changes, until the focus leaves it or that
        closes. The item is found by its identity; for a list fetched again, whose objects are new, <code>by</code> takes its key, as in a{" "}
        <code>For</code> (<code>{"by={(user) => user.id}"}</code>).
      </li>
      <li>
        <code>class</code>, <code>style</code> and other props (<code>id</code>, <code>onScroll</code>…) go to the scrolling element.
      </li>
      <li>On the server, the first rows are rendered; hydration takes them over.</li>
    </ul>
    <Code title="Inbox.tsx">{`
      import { store } from "fk";
      import { VirtualList } from "fk/virtual";

      const inbox = store({ messages: [] as { subject: string; read: boolean }[] });

      // no height: the box's own, from the CSS (.inbox { height: calc(100vh - 4rem) }), measured again when it changes
      <VirtualList class="inbox" each={inbox.messages} rowHeight={56}>
        {(m) => (
          <article class={m.value.read ? "read" : ""} onClick={() => (m.value.read = true)}>
            {m.value.subject}
          </article>
        )}
      </VirtualList>
    `}</Code>
    <p>
      100,000 rows, CPU 4×: mounted in 11 ms and scrolled at 280 µs per row step; Solid with TanStack Virtual takes 17 ms and 570 µs.
    </p>
  </>
);

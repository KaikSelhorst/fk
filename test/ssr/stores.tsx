// store() for test/ssr.test.tsx: text sinks of store properties.
import { For, store } from "fk";

export const state = store({ title: "list", rows: [{ id: 1, label: "one" }, { id: 2, label: "two" }] });

export const Rows = () => (
  <table>
    <caption>{state.title}</caption>
    <tbody>
      <For each={state.rows}>
        {(r: { id: number; label: string }) => (
          <tr>
            <td>{r.id}</td>
            <td>{r.label}</td>
          </tr>
        )}
      </For>
    </tbody>
  </table>
);

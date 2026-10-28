<script>
  // Idiomatic Svelte 5: a $state field per cell.
  import { flushSync } from "svelte";
  import { changes, grid, prepare } from "../shared.ts";

  class Cell {
    v = $state(0);
    constructor(v) { this.v = v; }
  }
  let rows = $state.raw([]);

  window.app = {
    prepare,
    create() {
      rows = grid().map((values, id) => ({ id, cells: values.map((v) => new Cell(v)) }));
      flushSync();
    },
    tick(t) {
      const ch = changes(t);
      for (let i = 0; i < ch.length; i += 3) rows[ch[i]].cells[ch[i + 1]].v = ch[i + 2];
      flushSync();
    },
    clear() {
      rows = [];
      flushSync();
    },
  };
</script>

<table>
  <tbody>
    {#each rows as row (row.id)}
      <tr>
        {#each row.cells as cell}
          <td>{cell.v}</td>
        {/each}
      </tr>
    {/each}
  </tbody>
</table>

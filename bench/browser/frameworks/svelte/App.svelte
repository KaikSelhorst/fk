<script>
  // Idiomatic Svelte 5 with runes (like the official js-framework-benchmark implementation).
  import { buildLabels } from "../../shared/data.ts";

  class Row {
    id;
    label = $state("");
    constructor(d) { this.id = d.id; this.label = d.label; }
  }
  const build = (n) => buildLabels(n).map((d) => new Row(d));

  let data = $state.raw([]);
  let selected = $state(-1);

  const run = () => (data = build(1000));
  const runLots = () => (data = build(10000));
  const add = () => (data = [...data, ...build(1000)]);
  const update = () => { for (let i = 0; i < data.length; i += 10) data[i].label += " !!!"; };
  const clear = () => (data = []);
  const swapRows = () => {
    if (data.length > 998) {
      const d = data.slice();
      const t = d[1]; d[1] = d[998]; d[998] = t;
      data = d;
    }
  };
  const remove = (row) => (data = data.filter((r) => r !== row));
</script>

<div class="container">
  <div class="jumbotron">
    <h1>svelte</h1>
    <button id="run" onclick={run}>Create 1,000 rows</button>
    <button id="runlots" onclick={runLots}>Create 10,000 rows</button>
    <button id="add" onclick={add}>Append 1,000 rows</button>
    <button id="update" onclick={update}>Update every 10th row</button>
    <button id="clear" onclick={clear}>Clear</button>
    <button id="swaprows" onclick={swapRows}>Swap Rows</button>
  </div>
  <table class="table">
    <tbody>
      {#each data as row (row)}
        <tr class={selected === row.id ? "danger" : ""}>
          <td class="col-md-1">{row.id}</td>
          <td class="col-md-4"><a onclick={() => (selected = row.id)}>{row.label}</a></td>
          <td class="col-md-1"><a onclick={() => remove(row)}><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td>
          <td class="col-md-6"></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

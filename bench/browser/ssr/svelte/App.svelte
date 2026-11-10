<script lang="ts">
  import Row from "./Row.svelte";
  let { title, rows, selected }: { title: string; rows: { id: number; label: string }[]; selected: number } = $props();
</script>

<div class="page">
  <header>
    <h1>{title}</h1>
    <p>{rows.length} rows</p>
  </header>
  <table class="table">
    <tbody>
      {#each rows as row (row.id)}
        <Row {row} selected={row.id === selected} />
      {/each}
    </tbody>
  </table>
</div>

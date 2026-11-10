<script lang="ts">
  let { row, selected }: { row: { id: number; label: string }; selected: boolean } = $props();
</script>

<tr class={selected ? "danger" : ""}>
  <td class="col-md-1">{row.id}</td>
  <td class="col-md-4"><a>{row.label}</a></td>
  <td class="col-md-1"><button onclick={() => {}}>x</button></td>
</tr>
